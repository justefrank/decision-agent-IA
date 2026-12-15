import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError } from '@/api/client';
import { Button, Dialog, DialogClose, Field } from '@/shared/ui';

import { TempPasswordNotice } from './TempPasswordNotice';
import { createUser, ROLE_OPTIONS, usersKey, type NewUser } from './usersApi';

const EMPTY: NewUser = { email: '', role: 'decideur', first_name: '', last_name: '' };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface UserCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserCreateDialog({ open, onOpenChange }: UserCreateDialogProps) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<NewUser>(EMPTY);
  const [emailError, setEmailError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (u: NewUser) => createUser(u),
    onSuccess: () => void qc.invalidateQueries({ queryKey: usersKey }),
  });
  const close = () => {
    setDraft(EMPTY);
    setEmailError(null);
    create.reset();
    onOpenChange(false);
  };
  const submit = () => {
    const email = draft.email.trim();
    if (!EMAIL_RE.test(email)) {
      setEmailError('Saisissez une adresse électronique valide.');
      return;
    }
    setEmailError(null);
    create.mutate({ ...draft, email });
  };
  const role = ROLE_OPTIONS.find((r) => r.value === draft.role);
  const conflict = create.error instanceof ApiError && create.error.status === 409;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Ajouter un utilisateur"
      description="Le compte est créé dans Keycloak avec un mot de passe temporaire."
    >
      {create.isSuccess ? (
        <TempPasswordNotice email={draft.email.trim()} password={create.data.temporary_password} onDone={close} />
      ) : (
        <form
          className="adm-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Adresse électronique" error={emailError}>
            {(p) => (
              <input
                className="ui-input"
                type="email"
                autoComplete="off"
                required
                {...p}
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            )}
          </Field>
          <div className="adm-form-row">
            <Field label="Prénom">
              {(p) => <input className="ui-input" {...p} value={draft.first_name} onChange={(e) => setDraft({ ...draft, first_name: e.target.value })} />}
            </Field>
            <Field label="Nom">
              {(p) => <input className="ui-input" {...p} value={draft.last_name} onChange={(e) => setDraft({ ...draft, last_name: e.target.value })} />}
            </Field>
          </div>
          <Field label="Rôle" help={role?.help}>
            {(p) => (
              <select className="ui-select" {...p} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as NewUser['role'] })}>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {create.isError ? (
            <p className="ui-error" role="alert">
              {conflict ? 'Un compte existe déjà avec cette adresse.' : 'La création n’a pas abouti. Réessayez.'}
            </p>
          ) : null}
          <div className="ui-dialog-actions">
            <DialogClose asChild>
              <Button variant="secondary" type="button">
                Annuler
              </Button>
            </DialogClose>
            <Button type="submit" disabled={create.isPending}>
              Créer le compte
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
