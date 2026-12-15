"""Rapports enregistrés : copie figée d'une réponse (bilan) par son auteur.

Révision : 0002
Précédente : 0001
La copie survit à la suppression de la conversation d'origine (lien mis à NULL).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE TABLE app.report (
    id                 uuid PRIMARY KEY,
    user_id            text NOT NULL,                  -- claim sub (Keycloak) de l'auteur, sans FK
    title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    question           text NOT NULL,
    message            jsonb NOT NULL,                 -- AssistantMessage complet (filtré à la lecture)
    source_message_id  uuid REFERENCES app.message (id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_user_created_idx ON app.report (user_id, created_at DESC);
REVOKE ALL ON app.report FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.report TO app_rw
"""

DOWNGRADE = r"""
DROP TABLE IF EXISTS app.report
"""


def _run(script: str) -> None:
    # asyncpg prépare chaque requête : une instruction par appel.
    for statement in script.split(";\n"):
        if statement.strip():
            op.execute(statement)


def upgrade() -> None:
    _run(UPGRADE)


def downgrade() -> None:
    _run(DOWNGRADE)
