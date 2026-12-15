/**
 * Administration › Utilisateurs (admin seulement) : comptes Keycloak du realm applicatif. Rôle, activation
 * et mot de passe temporaire ; chaque action est inscrite au journal d'audit par l'API. Votre propre
 * compte n'est pas modifiable ici (pas de perte d'accès par erreur).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { fmtDate } from '@/shared/format';
import { Button, Dialog, DialogClose, EmptyState, PageHead, announce, scrollable } from '@/shared/ui';

import { Loaded, Mark } from './common';
import { TempPasswordNotice } from './TempPasswordNotice';
import { UserCreateDialog } from './UserCreateDialog';
import { listUsers, resetPassword, ROLE_OPTIONS, updateUser, usersKey, type AppRole, type ManagedUser } from './usersApi';

const fullName = (u: ManagedUser) => [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email;

function NotConfigured() {
  return (
    <EmptyState title="Gestion des utilisateurs non configurée">
      Sur le serveur, lancez <code>make dc-users-setup</code> (compte de service Keycloak limité à la gestion des
      utilisateurs), puis rechargez la page.
    </EmptyState>
  );
}

function UserRow({ u, self, onReset }: { u: ManagedUser; self: boolean; onReset: (u: ManagedUser) => void }) {
  const qc = useQueryClient();
  const upd = useMutation({
    mutationFn: (patch: { role?: AppRole; enabled?: boolean }) => updateUser(u.id, patch),
    onSuccess: (_d, patch) => {
      void qc.invalidateQueries({ queryKey: usersKey });
      announce(patch.role ? `Rôle de ${u.email} modifié.` : `Compte ${u.email} ${patch.enabled ? 'réactivé' : 'désactivé'}.`);
    },
    onError: () => announce('La modification n’a pas abouti.'),
  });
  return (
    <tr data-disabled={!u.enabled || undefined}>
      <th scope="row">
        <span className="adm-user-name">{fullName(u)}</span>
        <span className="adm-note">
          {u.email}
          {self ? ' · vous' : ''}
        </span>
      </th>
      <td>
        <select
          className="ui-select"
          aria-label={`Rôle de ${u.email}`}
          value={u.role ?? ''}
          disabled={self || upd.isPending}
          onChange={(e) => upd.mutate({ role: e.target.value as AppRole })}
        >
          {u.role ? null : <option value="">Aucun rôle</option>}
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </td>
      <td>{u.otp ? <Mark kind="ok">Enrôlé</Mark> : u.role === 'decideur' ? <span className="adm-note">Non requis</span> : <Mark kind="warn">À la connexion</Mark>}</td>
      <td>{u.enabled ? <Mark kind="ok">Actif</Mark> : <Mark kind="bad">Désactivé</Mark>}</td>
      <td className="num">{u.created_at ? fmtDate(u.created_at) : '—'}</td>
      <td className="adm-user-actions">
        <Button variant="ghost" size="sm" disabled={self || upd.isPending} onClick={() => upd.mutate({ enabled: !u.enabled })}>
          {u.enabled ? 'Désactiver' : 'Réactiver'}
        </Button>
        <Button variant="ghost" size="sm" disabled={self} onClick={() => onReset(u)}>
          Nouveau mot de passe
        </Button>
      </td>
    </tr>
  );
}

export function AdminUsersPage() {
  const { me } = useAuth();
  const q = useQuery({ queryKey: usersKey, queryFn: listUsers, retry: false });
  const [creating, setCreating] = useState(false);
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const reset = useMutation({ mutationFn: (id: string) => resetPassword(id) });
  const closeReset = () => {
    setResetTarget(null);
    reset.reset();
  };
  const notConfigured = q.error instanceof ApiError && q.error.status === 503;

  return (
    <div className="adm-page">
      <PageHead
        title="Utilisateurs"
        description="Comptes de l’application et leur rôle. Chaque modification est inscrite au journal d’audit."
        actions={
          notConfigured ? null : (
            <Button icon="plus" onClick={() => setCreating(true)}>
              Ajouter un utilisateur
            </Button>
          )
        }
      />
      {notConfigured ? (
        <NotConfigured />
      ) : (
        <Loaded query={q} rows={5}>
          {(users) =>
            users.length === 0 ? (
              <EmptyState title="Aucun utilisateur">Ajoutez le premier compte avec « Ajouter un utilisateur ».</EmptyState>
            ) : (
              <div className="ui-table-wrap" {...scrollable('Utilisateurs de l’application')}>
                <table className="ui-table">
                  <caption className="sr-only">Utilisateurs de l’application</caption>
                  <thead>
                    <tr>
                      <th scope="col">Utilisateur</th>
                      <th scope="col">Rôle</th>
                      <th scope="col">Code OTP</th>
                      <th scope="col">État</th>
                      <th scope="col">Créé le</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <UserRow key={u.id} u={u} self={u.id === me?.sub} onReset={setResetTarget} />
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loaded>
      )}

      <UserCreateDialog open={creating} onOpenChange={setCreating} />

      <Dialog
        open={resetTarget !== null}
        onOpenChange={(o) => (o ? undefined : closeReset())}
        title="Nouveau mot de passe temporaire ?"
        description={`L’ancien mot de passe de ${resetTarget?.email ?? ''} ne fonctionnera plus.`}
      >
        {reset.isSuccess && resetTarget ? (
          <TempPasswordNotice email={resetTarget.email} password={reset.data.temporary_password} onDone={closeReset} />
        ) : (
          <>
            {reset.isError ? (
              <p className="ui-error" role="alert">
                La réinitialisation n’a pas abouti. Réessayez.
              </p>
            ) : null}
            <div className="ui-dialog-actions">
              <DialogClose asChild>
                <Button variant="secondary">Annuler</Button>
              </DialogClose>
              <Button disabled={reset.isPending} onClick={() => resetTarget && reset.mutate(resetTarget.id)}>
                Générer un mot de passe
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  );
}
