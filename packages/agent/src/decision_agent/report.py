"""Réponses de type tableau de bord : volets multi-indicateurs et pistes d'action fondées sur les faits.

Une piste d'action (recommandation) n'est acceptée que si elle cite au moins un fait du registre, sans
nombre en clair ni cause affirmée : le code, pas le modèle, garantit qu'elle repose sur les données.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from decision_core.models import Panel, Recommendation

from decision_agent.facts import FactRegistry, ResultEntry, is_ranking
from decision_agent.formatting import (
    TEMPLATE_RE,
    choose_chart,
    evidence_chain,
    render_text,
    table_from_entry,
)
from decision_agent.validator import causal_violations, sql_leak_violations, validate_text

MAX_RECOMMENDATIONS = 3
MAX_RECOMMENDATION_CHARS = 300
MAX_PANELS = 4

_GRAIN_LABEL = {"day": "par jour", "week": "par semaine", "month": "par mois", "quarter": "par trimestre"}
_COMPARE_LABEL = {
    "previous_period": "comparés à la période précédente",
    "previous_year": "comparés à l'année précédente",
}


def cited_facts(text: str) -> list[str]:
    """Identifiants de faits (f…, d…) cités dans un texte à gabarits, dans l'ordre, sans doublon."""
    return list(dict.fromkeys(m.group(3) for m in TEMPLATE_RE.finditer(text) if m.group(3)))


def validate_recommendations(
    recs: list[str],
    registry: FactRegistry,
    *,
    used: Iterable[ResultEntry],
    role: str | None,
    **text_rules: Any,
) -> list[str]:
    """Erreurs à renvoyer au modèle (vide si les pistes sont valides). `text_rules` : mêmes tolérances
    (années, comptages, numéros de période) que pour le texte de la réponse."""
    errs: list[str] = []
    if len(recs) > MAX_RECOMMENDATIONS:
        errs.append(f"trop de recommandations ({len(recs)}) : {MAX_RECOMMENDATIONS} au plus.")
    if recs and any(e.result.ok and e.result.row_count == 0 for e in used):
        errs.append("résultat vide : aucune recommandation n'est possible, laisse la liste vide.")
    for i, rec in enumerate(recs, start=1):
        where = f"recommandation {i}"
        if len(rec) > MAX_RECOMMENDATION_CHARS:
            errs.append(f"{where} trop longue ({MAX_RECOMMENDATION_CHARS} caractères au plus).")
        known = [fid for fid in cited_facts(rec) if registry.exists(fid)]
        if not known:
            errs.append(
                f"{where} sans fait cité : chaque piste d'action doit citer au moins un fait {{{{f…}}}} ou "
                "{{d…}} qui la justifie ; sinon retire-la (ne jamais recommander sans élément analytique)."
            )
        errs += [f"{where} : {e}" for e in validate_text(rec, registry, allow_hypothesis=False, **text_rules)]
        errs += [f"{where} : {e}" for e in causal_violations(rec, allow_hypothesis=False)]
        if role == "decideur":
            errs += [f"{where} : {e}" for e in sql_leak_violations(rec)]
    return list(dict.fromkeys(errs))


def render_recommendations(recs: list[str], registry: FactRegistry) -> list[Recommendation]:
    out = []
    for rec in recs:
        sources = [fid for fid in cited_facts(rec) if registry.exists(fid)]
        if sources:
            out.append(Recommendation(text=render_text(registry.deopaque(rec), registry), sources=sources))
    return out


def panel_title(entry: ResultEntry, semantic: Any) -> str:
    """Titre lisible d'un volet : KPI, découpage, grain et comparaison (jamais de SQL)."""
    params = entry.result.params or {}
    metrics = params.get("metrics") or []
    if not metrics:
        purpose = str(params.get("purpose") or "").strip()
        return purpose[:120] or "Calcul ad hoc"
    labels = [str(semantic.metrics.get(m, {}).get("label") or m) for m in metrics]
    title = ", ".join(labels)
    title = title[:1].upper() + title[1:]
    dims = semantic.kpis.get("dimensions") or {}
    groups = []
    for g in params.get("group_by") or []:
        label = str((dims.get(g) or {}).get("label") or g).replace("_", " ")
        groups.append(label[:1].lower() + label[1:])
    if groups:
        title += " par " + " et ".join(groups)
    grain = _GRAIN_LABEL.get(str(params.get("grain") or ""))
    if grain:
        title += " " + grain
    compare = _COMPARE_LABEL.get(str(params.get("compare_to") or ""))
    if compare:
        title += " " + compare
    return title


def build_panels(entries: list[ResultEntry], semantic: Any) -> list[Panel]:
    """Un volet par résultat de données utilisé ; aucun volet s'il n'y en a qu'un (réponse simple)."""
    data = [e for e in entries if e.result.ok and e.result.tool in ("query_metric", "run_query")]
    if len(data) < 2:
        return []
    panels = []
    for e in data[:MAX_PANELS]:
        res = e.result
        metrics = (res.params or {}).get("metrics") or []
        additive = bool(metrics) and all(semantic.metrics.get(m, {}).get("additive") for m in metrics)
        panels.append(
            Panel(
                title=panel_title(e, semantic),
                period=e.period,
                chart=choose_chart(
                    res.columns, res.rows, additive=additive, truncated=res.truncated, ranking=is_ranking(res)
                ),
                table=table_from_entry(e),
                truncated=res.truncated,
                certified=res.certified,
                evidence=evidence_chain(e, semantic),
            )
        )
    return panels
