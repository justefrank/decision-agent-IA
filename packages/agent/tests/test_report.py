"""Réponses de type tableau de bord : volets multiples et pistes d'action fondées sur les faits."""

from __future__ import annotations

from datetime import date

from decision_agent import Agent, FakeToolClient, ScriptedClient, periods
from decision_agent.llm import tool_step
from decision_agent.report import cited_facts
from decision_agent.testing import compare_result, kpi_result, qm_input, submit


async def _answer(agent, question, role="decideur"):
    return await agent.answer(question, history=[], state=None, role=role, trace_id="t-r")


def _report_agent(semantic, settings, final_steps):
    """Deux résultats : volume et frais des paiements, comparés à la période précédente."""
    llm = ScriptedClient(
        [
            tool_step(
                ("query_metric", qm_input(["volume_transactions"], compare_to="previous_period")),
                ("query_metric", qm_input(["revenus_frais"], compare_to="previous_period")),
            ),
            *final_steps,
        ]
    )
    tools = FakeToolClient(
        {
            "query_metric": [
                compare_result({"volume_transactions": 900}, {"volume_transactions": 1000}),
                compare_result({"revenus_frais": 1_100_000}, {"revenus_frais": 1_000_000}),
            ]
        }
    )
    return Agent(llm, tools, semantic, settings), llm


def test_last_three_months_is_three_calendar_months():
    p = periods.resolve_relative("3_derniers_mois", date(2026, 9, 30))
    assert (p.start, p.end) == (date(2026, 7, 1), date(2026, 9, 30))
    assert periods.resolve_relative("6_derniers_mois", date(2026, 9, 30)).start == date(2026, 4, 1)


def test_cited_facts_keeps_order_without_duplicates():
    assert cited_facts("{{d2}} puis {{f1}}, encore {{d2:abs}} et {{l:A3}}") == ["d2", "f1"]


async def test_report_has_one_panel_per_result_and_grounded_recommendations(semantic, settings):
    agent, _ = _report_agent(
        semantic,
        settings,
        [
            tool_step(
                submit(
                    "Le volume des paiements recule de {{d2:abs}} ; les frais progressent de {{d4}}.",
                    ["r1", "r2"],
                    recommendations=["Analyser le parcours de paiement : le volume recule de {{d2:abs}}."],
                )
            )
        ],
    )
    msg = await _answer(agent, "Performances des paiements sur les trois derniers mois ?")
    assert msg.kind == "answer", msg.text
    # deux totaux comparés : deux cartes indicateurs, aucun graphique (pas de série ni de découpage)
    assert msg.panels == []
    vol, fees = msg.kpis
    assert (vol.label, vol.value, vol.previous) == ("Volume de transactions", "900", "1\u202f000")
    assert (vol.delta, vol.trend, vol.tone) == ("\u221210,0\u202f%", "baisse", "defavorable")
    assert (fees.trend, fees.tone) == ("hausse", "favorable")
    [rec] = msg.recommendations
    assert rec.sources == ["d2"]
    assert "{{" not in rec.text and "10,0\u202f%" in rec.text
    assert {f.id for f in msg.facts} >= {"d2", "d4"}


async def test_recommendation_without_cited_fact_is_rejected_then_dropped(semantic, settings):
    agent, llm = _report_agent(
        semantic,
        settings,
        [
            tool_step(
                submit(
                    "Le volume des paiements recule de {{d2:abs}}.",
                    ["r1", "r2"],
                    recommendations=["Lancer une campagne marketing nationale."],
                )
            ),
            tool_step(submit("Le volume des paiements recule de {{d2:abs}}.", ["r1", "r2"])),
        ],
    )
    msg = await _answer(agent, "Performances des paiements ?")
    assert msg.kind == "answer"
    assert msg.recommendations == []
    feedback = str(llm.requests[2].messages[-1])
    assert "sans fait cité" in feedback


async def test_recommendation_with_literal_number_or_cause_is_rejected(semantic, settings):
    agent, llm = _report_agent(
        semantic,
        settings,
        [
            tool_step(
                submit(
                    "Le volume recule de {{d2:abs}}.",
                    ["r1", "r2"],
                    recommendations=[
                        "Viser 15 % de hausse : le volume recule de {{d2:abs}}.",
                        "Le volume recule de {{d2:abs}} à cause des pannes : renforcer le support.",
                    ],
                )
            ),
            tool_step(submit("Le volume recule de {{d2:abs}}.", ["r1", "r2"])),
        ],
    )
    msg = await _answer(agent, "Performances des paiements ?")
    feedback = str(llm.requests[2].messages[-1])
    assert "recommandation 1" in feedback and "recommandation 2" in feedback
    assert msg.recommendations == []


async def test_single_result_answer_has_no_panels(semantic, settings):
    llm = ScriptedClient(
        [
            tool_step(("query_metric", qm_input(["revenus_frais"]))),
            tool_step(submit("Les revenus de frais s'élèvent à {{f1}}.", ["r1"])),
        ]
    )
    tools = FakeToolClient({"query_metric": kpi_result({"revenus_frais": 1_000_000})})
    msg = await _answer(Agent(llm, tools, semantic, settings), "Revenus de frais ?")
    assert msg.panels == [] and msg.recommendations == []


async def test_failure_rate_rise_is_unfavourable_and_series_become_panels(semantic, settings):
    from decision_agent.testing import group_result

    llm = ScriptedClient(
        [
            tool_step(
                ("query_metric", qm_input(["taux_echec"], compare_to="previous_period")),
                ("query_metric", qm_input(["revenus_frais"], group_by=["type"])),
            ),
            tool_step(submit("Le taux d'échec passe à {{f1}}.", ["r1", "r2"])),
        ]
    )
    tools = FakeToolClient(
        {
            "query_metric": [
                compare_result({"taux_echec": 0.104}, {"taux_echec": 0.084}),
                group_result("type", "revenus_frais", {"paiement": 10, "retrait": 20}),
            ]
        }
    )
    msg = await _answer(Agent(llm, tools, semantic, settings), "Bilan ?")
    [tile] = msg.kpis
    assert (tile.value, tile.delta, tile.trend, tile.tone) == (
        "10,4\u202f%",
        "+2,0\u202fpts",
        "hausse",
        "defavorable",
    )
    [panel] = msg.panels
    assert panel.title.startswith("Revenus de frais par type") and panel.chart is not None


async def test_multi_metric_series_gives_one_chart_per_metric(semantic, settings):
    from decision_core.models import ColumnInfo, ToolResult

    series = ToolResult(
        tool="query_metric",
        ok=True,
        columns=[
            ColumnInfo(name="mois", type="date", role="time", unit="date"),
            ColumnInfo(name="volume_transactions", type="bigint", role="measure", unit="count"),
            ColumnInfo(name="revenus_frais", type="numeric", role="measure", unit="xof"),
        ],
        rows=[["2026-07-01", 363, 76030], ["2026-08-01", 367, 51945], ["2026-09-01", 359, 57500]],
        row_count=3,
        certified=True,
        params={"metrics": ["volume_transactions", "revenus_frais"], "grain": "month"},
    )
    llm = ScriptedClient(
        [
            tool_step(
                ("query_metric", qm_input(["volume_transactions"], compare_to="previous_period")),
                ("query_metric", qm_input(["volume_transactions", "revenus_frais"], grain="month")),
            ),
            tool_step(submit("Le volume atteint {{f1}}.", ["r1", "r2"])),
        ]
    )
    tools = FakeToolClient(
        {
            "query_metric": [
                compare_result({"volume_transactions": 1089}, {"volume_transactions": 1047}),
                series,
            ]
        }
    )
    msg = await _answer(Agent(llm, tools, semantic, settings), "Bilan ?")
    assert [p.title for p in msg.panels] == ["Volume de transactions par mois", "Revenus de frais par mois"]
    assert [[c.name for c in p.table.columns] for p in msg.panels] == [
        ["mois", "volume_transactions"],
        ["mois", "revenus_frais"],
    ]
