"""Administration › Utilisateurs : comptes Keycloak du realm applicatif (admin seulement).

Chaque écriture est inscrite au journal d'audit (`app.audit_access_log`) avant la réponse. Un mot de
passe temporaire n'est renvoyé qu'une fois, jamais journalisé. Un administrateur ne peut ni désactiver
son propre compte ni changer son propre rôle (pas de perte d'accès par erreur).
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from decision_api.deps import AdminDep, SessionDep
from decision_api.errors import ApiError
from decision_api.keycloak_users import KeycloakUsers, Role
from decision_api.routes.admin import audit_access

router = APIRouter(prefix="/admin/users", tags=["utilisateurs"])


def _kc(request: Request) -> KeycloakUsers:
    kc = getattr(request.app.state, "kc_users", None)
    if kc is None:
        raise ApiError(
            503,
            "users_not_configured",
            "Gestion des utilisateurs non configurée : lancer « make dc-users-setup ».",
        )
    return kc


KcDep = Annotated[KeycloakUsers, Depends(_kc)]


class UserOut(BaseModel):
    id: str
    email: str
    first_name: str
    last_name: str
    enabled: bool
    created_at: datetime | None
    role: str | None
    otp: bool


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    role: Role
    first_name: str = Field(default="", max_length=100)
    last_name: str = Field(default="", max_length=100)


class UserUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role | None = None
    enabled: bool | None = None


class TempPassword(BaseModel):
    id: str
    temporary_password: str = Field(description="Affiché une seule fois ; à changer à la première connexion.")


@router.get("", response_model=list[UserOut])
async def list_users(user: AdminDep, kc: KcDep) -> Any:
    rows = await kc.list_users()
    return [
        UserOut(
            id=u.id,
            email=u.email,
            first_name=u.first_name,
            last_name=u.last_name,
            enabled=u.enabled,
            created_at=datetime.fromtimestamp(u.created_at_ms / 1000, UTC) if u.created_at_ms else None,
            role=u.role,
            otp=u.otp,
        )
        for u in rows
    ]


@router.post("", status_code=201, response_model=TempPassword)
async def create_user(body: UserCreate, user: AdminDep, kc: KcDep, session: SessionDep) -> Any:
    uid, password = await kc.create_user(
        email=body.email.strip().lower(),
        role=body.role,
        first_name=body.first_name.strip(),
        last_name=body.last_name.strip(),
    )
    await audit_access(session, user, "user_create", details={"user_id": uid, "role": body.role})
    return TempPassword(id=uid, temporary_password=password)


@router.patch("/{user_id}", status_code=204)
async def update_user(
    user_id: str, body: UserUpdate, user: AdminDep, kc: KcDep, session: SessionDep
) -> Response:
    if body.role is None and body.enabled is None:
        raise ApiError(422, "nothing_to_update", "Rien à modifier.")
    if user_id == user.sub:
        raise ApiError(
            409, "self_change", "Vous ne pouvez pas modifier votre propre rôle ni désactiver votre compte."
        )
    if body.role is not None:
        await kc.set_role(user_id, body.role)
    if body.enabled is not None:
        await kc.set_enabled(user_id, body.enabled)
    await audit_access(
        session, user, "user_update", details={"user_id": user_id, "role": body.role, "enabled": body.enabled}
    )
    return Response(status_code=204)


@router.post("/{user_id}/reset-password", response_model=TempPassword)
async def reset_password(user_id: str, user: AdminDep, kc: KcDep, session: SessionDep) -> Any:
    password = await kc.reset_password(user_id)
    await audit_access(session, user, "user_reset_password", details={"user_id": user_id})
    return TempPassword(id=user_id, temporary_password=password)
