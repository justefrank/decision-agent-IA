/**
 * Profil : identité et rôle (lus dans le jeton, jamais modifiables ici), sécurité du compte (console
 * Keycloak : mot de passe, vérification en deux étapes), préférence d'affichage et accès à ses données.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';

import type { Role } from '@/api/types';
import { authMode, oidcConfig } from '@/auth/config';
import { useAuth } from '@/auth/useAuth';
import { useTheme, type Theme } from '@/shared/theme';
import { Button, Icon, PageHead, Segmented } from '@/shared/ui';

import './profile.css';

const ROLE_TEXT: Record<Role, { label: string; can: string }> = {
  decideur: { label: 'Décideur', can: 'Poser des questions, consulter le tableau de bord, enregistrer et exporter des rapports.' },
  analyste: {
    label: 'Analyste',
    can: 'En plus du décideur : voir le SQL exécuté et consulter l’administration (journal, évaluation, signalements).',
  },
  admin: { label: 'Administrateur', can: 'Tout, y compris la sécurité, les paramètres et la gestion des utilisateurs.' },
};

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
  { value: 'system', label: 'Selon le système' },
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pf-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ProfilePage() {
  const { me, logout } = useAuth();
  const [theme, setTheme] = useTheme();
  if (!me) return null;
  const role = ROLE_TEXT[me.role];
  const mfa = me.role !== 'decideur';
  const accountUrl = `${oidcConfig.authority.replace(/\/$/, '')}/account/`;

  return (
    <div className="pf">
      <PageHead title="Mon profil" description="Vos informations de compte, telles que les transmet la connexion." />

      <section className="pf-card" aria-labelledby="pf-identite">
        <h2 id="pf-identite">Identité</h2>
        <dl>
          <Row label="Nom">{me.name ?? '—'}</Row>
          <Row label="Adresse électronique">{me.email ?? '—'}</Row>
          <Row label="Rôle">
            <strong>{role.label}</strong>
            <span className="pf-help">{role.can}</span>
          </Row>
        </dl>
        <p className="pf-help">Le nom et le rôle sont gérés par un administrateur (Administration › Utilisateurs).</p>
      </section>

      <section className="pf-card" aria-labelledby="pf-securite">
        <h2 id="pf-securite">Sécurité du compte</h2>
        <p>
          {mfa
            ? 'Votre rôle exige un mot de passe et un code de vérification (application d’authentification) à chaque connexion.'
            : 'Votre rôle exige un mot de passe à chaque connexion.'}
        </p>
        {authMode === 'oidc' ? (
          <a className="pf-external" href={accountUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="external" size={16} />
            Changer mon mot de passe ou mon application d’authentification
            <span className="sr-only"> (ouvre un nouvel onglet)</span>
          </a>
        ) : (
          <p className="pf-help">Mode développement : connexion par jeton local, sans compte Keycloak.</p>
        )}
      </section>

      <section className="pf-card" aria-labelledby="pf-affichage">
        <h2 id="pf-affichage">Affichage</h2>
        <Segmented label="Thème" value={theme} options={THEMES} onChange={setTheme} />
        <p className="pf-help">Préférence enregistrée dans ce navigateur seulement.</p>
      </section>

      <section className="pf-card" aria-labelledby="pf-donnees">
        <h2 id="pf-donnees">Mes données</h2>
        <ul className="pf-links">
          <li>
            <Link to="/historique">Mon historique de questions</Link>
          </li>
          <li>
            <Link to="/rapports">Mes rapports enregistrés</Link>
          </li>
        </ul>
        <p className="pf-help">
          Les journaux techniques ne contiennent jamais le texte de vos questions, et votre identité y est
          pseudonymisée ; ils sont supprimés après 90 jours.
        </p>
      </section>

      <div>
        <Button variant="secondary" icon="logout" onClick={() => void logout()}>
          Se déconnecter
        </Button>
      </div>
    </div>
  );
}
