"""Administration › Utilisateurs : client Keycloak (faux serveur) et routes (droits, protections, audit)."""

from __future__ import annotations

import json
from typing import Any

import asyncpg
import httpx
import pytest
from decision_api.errors import ApiError
from decision_api.keycloak_users import KeycloakUsers, temp_password

ADM, ANA, DEC = ["admin"], ["analyste"], ["decideur"]
BASE = "http://kc/auth"
ADMIN = "http://kc/auth/admin/realms/decision"


class FakeKeycloak:
    """Serveur Keycloak minimal : jeton, client decision-web, rôles, utilisateurs."""

    def __init__(self) -> None:
        self.users: dict[str, dict[str, Any]] = {
            "u1": {
                "id": "u1",
                "username": "awa@flexia.sn",
                "email": "awa@flexia.sn",
                "enabled": True,
                "totp": True,
            },
            "sa": {"id": "sa", "username": "service-account-decision-api-admin", "enabled": True},
        }
        self.roles: dict[str, set[str]] = {"u1": {"analyste"}}
        self.passwords: dict[str, dict[str, Any]] = {}
        self.token_calls = 0

    def handler(self, req: httpx.Request) -> httpx.Response:
        path, method = req.url.path, req.method
        if path.endswith("/protocol/openid-connect/token"):
            self.token_calls += 1
            form = dict(x.split("=") for x in req.content.decode().split("&"))
            if form.get("client_secret") != "s3cret":
                return httpx.Response(401)
            return httpx.Response(200, json={"access_token": "tok", "expires_in": 300})
        assert req.headers["Authorization"] == "Bearer tok"
        rel = path.removeprefix("/auth/admin/realms/decision")
        if rel == "/clients":
            return httpx.Response(200, json=[{"id": "web", "clientId": "decision-web"}])
        if rel.startswith("/clients/web/roles/") and rel.endswith("/users"):
            role = rel.split("/")[4]
            return httpx.Response(200, json=[{"id": u} for u, r in self.roles.items() if role in r])
        if rel.startswith("/clients/web/roles/"):
            return httpx.Response(
                200, json={"id": "r-" + rel.rsplit("/", 1)[1], "name": rel.rsplit("/", 1)[1]}
            )
        if rel == "/users" and method == "GET":
            email = req.url.params.get("email")
            users = [u for u in self.users.values() if email is None or u.get("email") == email]
            return httpx.Response(200, json=users)
        if rel == "/users" and method == "POST":
            body = json.loads(req.content)
            if any(u.get("email") == body["email"] for u in self.users.values()):
                return httpx.Response(409)
            uid = f"u{len(self.users) + 1}"
            self.users[uid] = {"id": uid, **body}
            return httpx.Response(201)
        uid = rel.split("/")[2] if rel.startswith("/users/") else None
        if uid is not None and uid not in self.users:
            return httpx.Response(404)
        if rel.endswith("/reset-password"):
            self.passwords[uid] = json.loads(req.content)
            return httpx.Response(204)
        if rel.endswith("/role-mappings/clients/web"):
            current = self.roles.setdefault(uid, set())
            if method == "GET":
                return httpx.Response(200, json=[{"name": r} for r in current])
            names = {r["name"] for r in json.loads(req.content)}
            if method == "POST":
                current |= names
            else:
                current -= names
            return httpx.Response(204)
        if method == "PUT" and uid:
            self.users[uid].update(json.loads(req.content))
            return httpx.Response(204)
        return httpx.Response(500, text=f"non simulé : {method} {rel}")


def make_client(fake: FakeKeycloak, secret: str | None = "s3cret") -> KeycloakUsers:  # noqa: S107 - secret de test
    return KeycloakUsers(
        base_url=BASE,
        realm="decision",
        client_id="decision-api-admin",
        secret_provider=lambda: secret,
        app_client_id="decision-web",
        http=httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)),
    )


def test_temp_password_has_every_character_class():
    p = temp_password()
    assert len(p) == 20
    assert any(c.isupper() for c in p) and any(c.islower() for c in p) and any(c.isdigit() for c in p)
    assert any(c in "-_.!" for c in p)


async def test_list_hides_service_accounts_and_reads_roles():
    fake = FakeKeycloak()
    users = await make_client(fake).list_users()
    assert [(u.email, u.role, u.otp) for u in users] == [("awa@flexia.sn", "analyste", True)]
    await make_client(fake).list_users()
    assert fake.token_calls == 2  # un jeton par client ; réutilisé entre appels d'un même client


async def test_create_sets_temporary_password_and_single_role():
    fake = FakeKeycloak()
    kc = make_client(fake)
    uid, password = await kc.create_user(
        email="moussa@flexia.sn", role="decideur", first_name="M", last_name="D"
    )
    assert fake.passwords[uid] == {"type": "password", "value": password, "temporary": True}
    assert fake.users[uid]["requiredActions"] == ["UPDATE_PASSWORD"]
    assert fake.roles[uid] == {"decideur"}
    with pytest.raises(ApiError) as e:
        await kc.create_user(email="moussa@flexia.sn", role="decideur", first_name="", last_name="")
    assert e.value.status == 409


async def test_set_role_replaces_previous_role():
    fake = FakeKeycloak()
    await make_client(fake).set_role("u1", "admin")
    assert fake.roles["u1"] == {"admin"}


async def test_missing_secret_or_refused_login():
    with pytest.raises(ApiError) as e:
        await make_client(FakeKeycloak(), secret=None).list_users()
    assert e.value.status == 503
    with pytest.raises(ApiError) as e:
        await make_client(FakeKeycloak(), secret="faux").list_users()  # noqa: S106 - secret de test
    assert e.value.status == 502


# --- Routes (base réelle pour le journal d'audit) ------------------------------------------------


async def test_routes_admin_only_with_audit_and_self_protection(ctx):
    fake = FakeKeycloak()
    ctx.app.state.kc_users = make_client(fake)
    adm = ctx.h("root", ADM)
    for roles in (DEC, ANA):
        assert (await ctx.client.get("/api/admin/users", headers=ctx.h("x", roles))).status_code == 403
    listed = (await ctx.client.get("/api/admin/users", headers=adm)).json()
    assert [(u["email"], u["role"]) for u in listed] == [("awa@flexia.sn", "analyste")]
    # Création : mot de passe temporaire renvoyé une fois ; adresse invalide refusée
    bad = await ctx.client.post(
        "/api/admin/users", json={"email": "pas-une-adresse", "role": "decideur"}, headers=adm
    )
    assert bad.status_code == 422
    r = await ctx.client.post(
        "/api/admin/users", json={"email": "Fatou@Flexia.sn", "role": "decideur"}, headers=adm
    )
    assert r.status_code == 201
    created = r.json()
    assert fake.users[created["id"]]["email"] == "fatou@flexia.sn"
    assert fake.passwords[created["id"]]["value"] == created["temporary_password"]
    # Rôle, désactivation, réinitialisation
    assert (
        await ctx.client.patch("/api/admin/users/u1", json={"role": "admin"}, headers=adm)
    ).status_code == 204
    assert fake.roles["u1"] == {"admin"}
    assert (
        await ctx.client.patch("/api/admin/users/u1", json={"enabled": False}, headers=adm)
    ).status_code == 204
    assert fake.users["u1"]["enabled"] is False
    reset = await ctx.client.post("/api/admin/users/u1/reset-password", headers=adm)
    assert reset.json()["temporary_password"] == fake.passwords["u1"]["value"]
    # Jamais sur soi-même ; utilisateur inconnu : 404
    selfie = await ctx.client.patch("/api/admin/users/root", json={"enabled": False}, headers=adm)
    assert selfie.status_code == 409
    assert (
        await ctx.client.patch("/api/admin/users/zz", json={"role": "admin"}, headers=adm)
    ).status_code == 404
    # Journal d'audit : chaque écriture, sans mot de passe
    conn = await asyncpg.connect(ctx.pg["owner"])
    try:
        rows = await conn.fetch(
            "SELECT action, details FROM app.audit_access_log WHERE actor_sub = 'root' ORDER BY id"
        )
    finally:
        await conn.close()
    actions = [r["action"] for r in rows]
    assert actions == ["user_create", "user_update", "user_update", "user_reset_password"]
    assert all("temporary_password" not in (r["details"] or "") for r in rows)


async def test_routes_unconfigured_is_503(ctx):
    ctx.app.state.kc_users = None
    r = await ctx.client.get("/api/admin/users", headers=ctx.h("root", ADM))
    assert r.status_code == 503 and r.json()["error"]["code"] == "users_not_configured"
