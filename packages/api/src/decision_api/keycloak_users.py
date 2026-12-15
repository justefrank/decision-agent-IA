"""Gestion des utilisateurs du realm applicatif par l'API d'administration de Keycloak.

Le compte de service (`decision-api-admin`) n'a que les rôles `view-users`, `query-users`,
`manage-users` et `view-clients` du realm applicatif : il ne peut ni administrer le realm ni toucher au
realm master. Les rôles applicatifs sont les rôles du client `decision-web` (decideur, analyste, admin).
"""

from __future__ import annotations

import secrets
import string
import time
from dataclasses import dataclass
from typing import Any, Literal

import httpx

from decision_api.errors import ApiError

ROLES = ("decideur", "analyste", "admin")
Role = Literal["decideur", "analyste", "admin"]
MAX_USERS = 500


def temp_password(n: int = 20) -> str:
    """Mot de passe temporaire : majuscule, minuscule, chiffre et symbole garantis."""
    alphabet = string.ascii_letters + string.digits
    core = [secrets.choice(string.ascii_uppercase), secrets.choice(string.ascii_lowercase)]
    core += [secrets.choice(string.digits), secrets.choice("-_.!")]
    core += [secrets.choice(alphabet) for _ in range(n - len(core))]
    secrets.SystemRandom().shuffle(core)
    return "".join(core)


@dataclass
class KcUser:
    id: str
    email: str
    first_name: str
    last_name: str
    enabled: bool
    created_at_ms: int | None
    role: str | None
    otp: bool


class KeycloakUsers:
    def __init__(
        self,
        *,
        base_url: str,
        realm: str,
        client_id: str,
        secret_provider: Any,
        app_client_id: str,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self.base = base_url.rstrip("/")
        self.realm = realm
        self.client_id = client_id
        self._secret = secret_provider  # callable () -> str | None (relu à chaque connexion)
        self.app_client_id = app_client_id
        self.http = http or httpx.AsyncClient(timeout=10.0)
        self._token: str | None = None
        self._token_exp = 0.0
        self._app_client_uuid: str | None = None

    # --- bas niveau -------------------------------------------------------------------------------
    async def _auth(self) -> dict[str, str]:
        if self._token is None or time.monotonic() > self._token_exp:
            secret = self._secret()
            if not secret:
                raise ApiError(503, "users_not_configured", "Gestion des utilisateurs non configurée.")
            resp = await self.http.post(
                f"{self.base}/realms/{self.realm}/protocol/openid-connect/token",
                data={
                    "grant_type": "client_credentials",
                    "client_id": self.client_id,
                    "client_secret": secret,
                },
            )
            if resp.status_code != 200:
                raise ApiError(
                    502, "keycloak_unavailable", "Keycloak a refusé la connexion du compte de service."
                )
            body = resp.json()
            self._token = body["access_token"]
            self._token_exp = time.monotonic() + max(10, int(body.get("expires_in", 60)) - 10)
        return {"Authorization": f"Bearer {self._token}"}

    async def _call(self, method: str, path: str, *, ok: tuple[int, ...] = (200, 201, 204), **kw: Any) -> Any:
        try:
            resp = await self.http.request(
                method, f"{self.base}/admin/realms/{self.realm}{path}", headers=await self._auth(), **kw
            )
        except httpx.HTTPError as exc:
            raise ApiError(502, "keycloak_unavailable", "Keycloak est injoignable.") from exc
        if resp.status_code == 404:
            raise ApiError(404, "not_found", "Utilisateur introuvable.")
        if resp.status_code == 409:
            raise ApiError(409, "conflict", "Un compte existe déjà avec cette adresse.")
        if resp.status_code not in ok:
            raise ApiError(502, "keycloak_error", f"Keycloak a répondu {resp.status_code}.")
        return (
            resp.json()
            if resp.content and resp.headers.get("content-type", "").startswith("application/json")
            else None
        )

    async def _client_uuid(self) -> str:
        if self._app_client_uuid is None:
            found = await self._call("GET", "/clients", params={"clientId": self.app_client_id})
            if not found:
                raise ApiError(502, "keycloak_error", f"Client {self.app_client_id} introuvable.")
            self._app_client_uuid = found[0]["id"]
        return self._app_client_uuid

    async def _role_repr(self, role: str) -> dict[str, Any]:
        cid = await self._client_uuid()
        return await self._call("GET", f"/clients/{cid}/roles/{role}")

    # --- opérations -------------------------------------------------------------------------------
    async def list_users(self) -> list[KcUser]:
        cid = await self._client_uuid()
        role_of: dict[str, str] = {}
        for role in ROLES:  # du plus faible au plus fort : le rôle le plus fort l'emporte
            members = await self._call("GET", f"/clients/{cid}/roles/{role}/users", params={"max": MAX_USERS})
            for u in members or []:
                role_of[u["id"]] = role
        users = await self._call("GET", "/users", params={"max": MAX_USERS, "briefRepresentation": "false"})
        out = []
        for u in users or []:
            if str(u.get("username", "")).startswith("service-account-"):
                continue  # comptes de service : pas des personnes
            out.append(
                KcUser(
                    id=u["id"],
                    email=u.get("email") or u.get("username", ""),
                    first_name=u.get("firstName") or "",
                    last_name=u.get("lastName") or "",
                    enabled=bool(u.get("enabled", True)),
                    created_at_ms=u.get("createdTimestamp"),
                    role=role_of.get(u["id"]),
                    otp=bool(u.get("totp")),
                )
            )
        return sorted(out, key=lambda x: x.email.lower())

    async def create_user(
        self, *, email: str, role: Role, first_name: str, last_name: str
    ) -> tuple[str, str]:
        await self._call(
            "POST",
            "/users",
            json={
                "username": email,
                "email": email,
                "emailVerified": True,
                "enabled": True,
                "firstName": first_name,
                "lastName": last_name,
                "requiredActions": ["UPDATE_PASSWORD"],
            },
        )
        found = await self._call("GET", "/users", params={"email": email, "exact": "true"})
        if not found:
            raise ApiError(502, "keycloak_error", "Compte créé mais introuvable.")
        uid = found[0]["id"]
        password = await self.reset_password(uid)
        await self.set_role(uid, role)
        return uid, password

    async def set_role(self, uid: str, role: Role) -> None:
        cid = await self._client_uuid()
        current = await self._call("GET", f"/users/{uid}/role-mappings/clients/{cid}") or []
        stale = [r for r in current if r.get("name") in ROLES and r.get("name") != role]
        if stale:
            await self._call("DELETE", f"/users/{uid}/role-mappings/clients/{cid}", json=stale)
        if not any(r.get("name") == role for r in current):
            await self._call(
                "POST", f"/users/{uid}/role-mappings/clients/{cid}", json=[await self._role_repr(role)]
            )

    async def set_enabled(self, uid: str, enabled: bool) -> None:
        await self._call("PUT", f"/users/{uid}", json={"enabled": enabled})

    async def reset_password(self, uid: str) -> str:
        password = temp_password()
        await self._call(
            "PUT",
            f"/users/{uid}/reset-password",
            json={"type": "password", "value": password, "temporary": True},
        )
        return password

    async def aclose(self) -> None:
        await self.http.aclose()
