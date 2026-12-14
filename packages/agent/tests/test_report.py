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
    assert len(msg.panels) == 2
    assert msg.panels[0].title.startswith("Volume de transactions")
    assert msg.panels[1].title.startswith("Revenus de frais")
    assert all(p.chart is not None and p.table is not None and p.evidence for p in msg.panels)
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
