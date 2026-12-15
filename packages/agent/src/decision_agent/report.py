"""Réponses de type tableau de bord : volets multi-indicateurs et pistes d'action fondées sur les faits.

Une piste d'action (recommandation) n'est acceptée que si elle cite au moins un fait du registre, sans
nombre en clair ni cause affirmée : le code, pas le modèle, garantit qu'elle repose sur les données.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from decision_core.models import KpiTile, Panel, Recommendation, TableData

from decision_agent.facts import FactRegistry, ResultEntry, is_ranking
from decision_agent.formatting import (
    TEMPLATE_RE,
    choose_chart,
    evidence_chain,
    format_value,
    render_text,
)
from decision_agent.validator import causal_violations, sql_leak_violations, validate_text

MAX_RECOMMENDATIONS = 3
MAX_RECOMMENDATION_CHARS = 300
MAX_PANELS = 4
MAX_TILES = 6
# En deçà de cette variation relative (ou de cet écart en points pour un taux), la tendance est « stable ».
STABLE_PCT = 0.5
STABLE_PTS = 0.1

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


def panel_title(entry: ResultEntry, semantic: Any, metrics: list[str] | None = None) -> str:
    """Titre lisible d'un volet : KPI, découpage, grain et comparaison (jamais de SQL)."""
    params = entry.result.params or {}
    metrics = metrics if metrics is not None else params.get("metrics") or []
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


def _is_data(e: ResultEntry) -> bool:
    return e.result.ok and e.result.tool in ("query_metric", "run_query")


def _tile_rows(e: ResultEntry) -> tuple[list[Any], list[Any] | None] | None:
    """(ligne courante, ligne de comparaison) d'un total sans découpage ni série ; None sinon."""
    res = e.result
    params = res.params or {}
    if res.tool != "query_metric" or params.get("group_by") or params.get("grain") not in (None, "none"):
        return None
    period_col = next((j for j, c in enumerate(res.columns) if c.role == "period"), None)
    if period_col is None:
        return (res.rows[0], None) if len(res.rows) == 1 else None
    by = {str(r[period_col]): r for r in res.rows}
    return (by["courante"], by.get("comparaison")) if "courante" in by else None


def _tile(metric: str, col_idx: int, cur: list[Any], prev: list[Any] | None, semantic: Any) -> KpiTile:
    d = semantic.metrics.get(metric, {})
    unit = str(d.get("unit") or "count")
    v, p = cur[col_idx], (prev[col_idx] if prev is not None else None)
    tile = KpiTile(metric=metric, label=str(d.get("label") or metric), value=format_value(v, unit))
    if p is None or v is None:
        return tile
    tile.previous = format_value(p, unit)
    if unit in ("ratio", "pct"):
        pts = (float(v) - float(p)) * (100 if unit == "ratio" else 1)
        tile.delta = format_value(pts, "pp", signed=True)
        stable = abs(pts) < STABLE_PTS
        diff = pts
    elif float(p) != 0:
        pct = (float(v) - float(p)) / abs(float(p)) * 100
        tile.delta = format_value(pct, "pct", signed=True)
        stable = abs(pct) < STABLE_PCT
        diff = pct
    else:
        return tile
    tile.trend = "stable" if stable else ("hausse" if diff > 0 else "baisse")
    if not stable:
        good = (diff > 0) == bool(d.get("higher_is_better", True))
        tile.tone = "favorable" if good else "defavorable"
    return tile


def build_kpi_tiles(entries: list[ResultEntry], semantic: Any) -> tuple[list[KpiTile], set[str]]:
    """Cartes indicateurs depuis les totaux (comparés ou non) ; renvoie aussi les résultats ainsi couverts."""
    tiles: list[KpiTile] = []
    covered: set[str] = set()
    seen: set[str] = set()
    for e in entries:
        if not _is_data(e):
            continue
        rows = _tile_rows(e)
        if rows is None:
            continue
        cur, prev = rows
        for metric in (e.result.params or {}).get("metrics") or []:
            j = next((k for k, c in enumerate(e.result.columns) if c.name == metric), None)
            if j is None or metric in seen or len(tiles) >= MAX_TILES:
                continue
            seen.add(metric)
            tiles.append(_tile(metric, j, cur, prev, semantic))
        covered.add(e.result_id)
    return tiles, covered


def _panel(
    e: ResultEntry, semantic: Any, metrics: list[str], cols: list[Any], rows: list[list[Any]]
) -> Panel:
    res = e.result
    additive = bool(metrics) and all(semantic.metrics.get(m, {}).get("additive") for m in metrics)
    return Panel(
        title=panel_title(e, semantic, metrics if metrics else None),
        period=e.period,
        chart=choose_chart(cols, rows, additive=additive, truncated=res.truncated, ranking=is_ranking(res)),
        table=TableData(columns=cols, rows=rows),
        truncated=res.truncated,
        certified=res.certified,
        evidence=evidence_chain(e, semantic),
    )


def panels_per_metric(e: ResultEntry, semantic: Any) -> list[Panel]:
    """Un graphique par KPI d'un résultat : des unités ou des ordres de grandeur différents (volume,
    montants, taux) ne partagent jamais un axe."""
    res = e.result
    names = {c.name for c in res.columns}
    metrics = [m for m in (res.params or {}).get("metrics") or [] if m in names]
    if len(metrics) < 2:
        return [_panel(e, semantic, metrics, list(res.columns), [list(r) for r in res.rows])]
    out = []
    for m in metrics:
        keep = [j for j, c in enumerate(res.columns) if c.role != "measure" or c.name == m]
        cols = [res.columns[j] for j in keep]
        rows = [[r[j] for j in keep] for r in res.rows]
        out.append(_panel(e, semantic, [m], cols, rows))
    return out


def build_panels(entries: list[ResultEntry], semantic: Any) -> list[Panel]:
    """Graphiques d'un bilan (séries, découpages ; les totaux vont dans les cartes), quatre au plus."""
    panels = [p for e in entries if _is_data(e) for p in panels_per_metric(e, semantic)]
    return panels[:MAX_PANELS]


def build_report(entries: list[ResultEntry], semantic: Any) -> tuple[list[KpiTile], list[Panel]]:
    """Mise en forme de tableau de bord dès que la réponse repose sur au moins deux résultats de données ;
    une réponse simple (un seul résultat) garde son affichage habituel."""
    data = [e for e in entries if _is_data(e)]
    if len(data) < 2:
        return [], []
    tiles, covered = build_kpi_tiles(data, semantic)
    return tiles, build_panels([e for e in data if e.result_id not in covered], semantic)
