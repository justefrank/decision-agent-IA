"""Rapports enregistrés (bilans) : copie figée d'une réponse, visible par son seul auteur.

Le contenu est copié côté serveur depuis le message d'origine (jamais envoyé par le client) : un rapport
ne peut contenir que ce que l'agent a réellement validé. Le SQL est retiré à la lecture pour le décideur.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from decision_core.models import AssistantMessage
from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import delete, insert, select

from decision_api import models as m
from decision_api.deps import SessionDep, UserDep
from decision_api.errors import ApiError

router = APIRouter(prefix="/reports", tags=["rapports"])

MAX_REPORTS_PER_USER = 200


class ReportCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message_id: uuid.UUID
    title: str | None = Field(default=None, min_length=1, max_length=200)


class ReportSummary(BaseModel):
    id: uuid.UUID
    title: str
    question: str
    created_at: datetime
    period_label: str | None = None
    indicators: int = 0
    recommendations: int = 0


class ReportDetail(ReportSummary):
    message: AssistantMessage


def _parse(raw: Any) -> AssistantMessage:
    try:
        return AssistantMessage.model_validate(raw)
    except ValidationError as exc:
        raise ApiError(500, "report_corrupted", "Rapport illisible.") from exc


def _summary(row: Any, msg: AssistantMessage) -> dict[str, Any]:
    return {
        "id": row.id,
        "title": row.title,
        "question": row.question,
        "created_at": row.created_at,
        "period_label": msg.period.label if msg.period else None,
        "indicators": len(msg.kpis) or len(msg.panels) or (1 if msg.chart else 0),
        "recommendations": len(msg.recommendations),
    }


@router.post("", status_code=201, response_model=ReportSummary)
async def create_report(body: ReportCreate, user: UserDep, session: SessionDep) -> Any:
    target = (
        await session.execute(
            select(
                m.message.c.id,
                m.message.c.conversation_id,
                m.message.c.created_at,
                m.message.c.structured_json,
            )
            .select_from(m.message.join(m.conversation, m.message.c.conversation_id == m.conversation.c.id))
            .where(
                m.message.c.id == body.message_id,
                m.message.c.role == "assistant",
                m.conversation.c.user_id == user.sub,
            )
        )
    ).first()
    if target is None or target.structured_json is None:
        raise ApiError(404, "not_found", "Réponse introuvable.")
    msg = _parse(target.structured_json)
    if msg.kind != "answer":
        raise ApiError(
            422, "not_an_answer", "Seule une réponse chiffrée peut être enregistrée comme rapport."
        )
    question = (
        await session.execute(
            select(m.message.c.content)
            .where(
                m.message.c.conversation_id == target.conversation_id,
                m.message.c.role == "user",
                m.message.c.created_at <= target.created_at,
            )
            .order_by(m.message.c.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none() or ""
    count = (
        await session.execute(
            select(m.report.c.id).where(m.report.c.user_id == user.sub).limit(MAX_REPORTS_PER_USER)
        )
    ).all()
    await session.rollback()
    if len(count) >= MAX_REPORTS_PER_USER:
        raise ApiError(409, "too_many_reports", f"{MAX_REPORTS_PER_USER} rapports au plus : supprimez-en un.")
    title = (body.title or question or "Rapport").strip()[:200] or "Rapport"
    rid = uuid.uuid4()
    async with session.begin():
        row = (
            await session.execute(
                insert(m.report)
                .values(
                    id=rid,
                    user_id=user.sub,
                    title=title,
                    question=question,
                    message=target.structured_json,
                    source_message_id=target.id,
                )
                .returning(m.report)
            )
        ).one()
    return _summary(row, msg)


@router.get("", response_model=list[ReportSummary])
async def list_reports(user: UserDep, session: SessionDep) -> Any:
    rows = (
        await session.execute(
            select(m.report).where(m.report.c.user_id == user.sub).order_by(m.report.c.created_at.desc())
        )
    ).all()
    return [_summary(r, _parse(r.message)) for r in rows]


@router.get("/{report_id}", response_model=ReportDetail)
async def get_report(report_id: uuid.UUID, user: UserDep, session: SessionDep) -> Any:
    row = (
        await session.execute(
            select(m.report).where(m.report.c.id == report_id, m.report.c.user_id == user.sub)
        )
    ).first()
    if row is None:
        raise ApiError(404, "not_found", "Rapport introuvable.")
    msg = _parse(row.message)
    return {**_summary(row, msg), "message": msg.for_role(user.role)}  # SQL retiré pour le décideur


@router.delete("/{report_id}", status_code=204)
async def delete_report(report_id: uuid.UUID, user: UserDep, session: SessionDep) -> Response:
    async with session.begin():
        result = await session.execute(
            delete(m.report).where(m.report.c.id == report_id, m.report.c.user_id == user.sub)
        )
    if result.rowcount == 0:
        raise ApiError(404, "not_found", "Rapport introuvable.")
    return Response(status_code=204)
