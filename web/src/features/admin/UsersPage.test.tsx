import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { AuthContext, type AuthState } from '@/auth/AuthProvider';
import { LiveRegion } from '@/shared/ui';

import { A, renderAt, server, setupMsw } from './testUtils';
import { AdminUsersPage } from './UsersPage';
import type { ManagedUser } from './usersApi';

setupMsw();

const USERS: ManagedUser[] = [
  { id: 'root', email: 'admin@flexia.sn', first_name: 'Aïssatou', last_name: 'Diop', enabled: true, created_at: '2026-10-01T09:00:00Z', role: 'admin', otp: true },
  { id: 'u2', email: 'moussa@flexia.sn', first_name: '', last_name: '', enabled: true, created_at: null, role: 'decideur', otp: false },
];

function page() {
  const auth = { status: 'authenticated', me: { sub: 'root', role: 'admin' } } as unknown as AuthState;
  return renderAt(
    <AuthContext.Provider value={auth}>
      <LiveRegion />
      <AdminUsersPage />
    </AuthContext.Provider>,
  );
}

function mockUsers() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const record = async (request: Request) => {
    const text = await request.text();
    calls.push({ method: request.method, path: new URL(request.url).pathname, body: text ? JSON.parse(text) : null });
  };
  server.use(
    http.get(A('users'), () => HttpResponse.json(USERS)),
    http.post(A('users'), async ({ request }) => {
      await record(request);
      return HttpResponse.json({ id: 'u3', temporary_password: 'Tmp-Pass-123' }, { status: 201 });
    }),
    http.patch(A('users/:id'), async ({ request }) => {
      await record(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(A('users/:id/reset-password'), async ({ request, params }) => {
      await record(request);
      return HttpResponse.json({ id: String(params.id), temporary_password: 'Nouveau-Pass-9' });
    }),
  );
  return calls;
}

describe('Utilisateurs', () => {
  it('liste les comptes ; le vôtre n’est pas modifiable', async () => {
    mockUsers();
    page();
    const table = await screen.findByRole('table', { name: 'Utilisateurs de l’application' });
    const mine = within(table).getByRole('row', { name: /Aïssatou Diop/ });
    expect(within(mine).getByText(/· vous/)).toBeInTheDocument();
    expect(within(mine).getByRole('combobox', { name: 'Rôle de admin@flexia.sn' })).toBeDisabled();
    expect(within(mine).getByRole('button', { name: 'Désactiver' })).toBeDisabled();
    const other = within(table).getByRole('row', { name: /moussa@flexia.sn/ });
    expect(within(other).getByText('Non requis')).toBeInTheDocument(); // pas d'OTP exigé d'un décideur
  });

  it('change le rôle et désactive un compte', async () => {
    const calls = mockUsers();
    const user = userEvent.setup();
    page();
    const other = await screen.findByRole('row', { name: /moussa@flexia.sn/ });
    await user.selectOptions(within(other).getByRole('combobox', { name: 'Rôle de moussa@flexia.sn' }), 'analyste');
    await user.click(within(other).getByRole('button', { name: 'Désactiver' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls).toEqual([
      { method: 'PATCH', path: '/api/admin/users/u2', body: { role: 'analyste' } },
      { method: 'PATCH', path: '/api/admin/users/u2', body: { enabled: false } },
    ]);
  });

  it('crée un compte et montre une seule fois le mot de passe temporaire', async () => {
    const calls = mockUsers();
    const user = userEvent.setup();
    page();
    await user.click(await screen.findByRole('button', { name: 'Ajouter un utilisateur' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ajouter un utilisateur' });
    await user.type(within(dialog).getByLabelText('Adresse électronique'), 'pas-une-adresse');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    expect(within(dialog).getByText('Saisissez une adresse électronique valide.')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await user.clear(within(dialog).getByLabelText('Adresse électronique'));
    await user.type(within(dialog).getByLabelText('Adresse électronique'), 'fatou@flexia.sn');
    await user.selectOptions(within(dialog).getByLabelText('Rôle'), 'analyste');
    await user.click(within(dialog).getByRole('button', { name: 'Créer le compte' }));
    expect(await within(dialog).findByText('Tmp-Pass-123')).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ method: 'POST', body: { email: 'fatou@flexia.sn', role: 'analyste' } });
    await user.click(within(dialog).getByRole('button', { name: 'J’ai transmis le mot de passe' }));
    await waitFor(() => expect(screen.queryByText('Tmp-Pass-123')).not.toBeInTheDocument());
  });

  it('génère un nouveau mot de passe après confirmation', async () => {
    const calls = mockUsers();
    const user = userEvent.setup();
    page();
    const other = await screen.findByRole('row', { name: /moussa@flexia.sn/ });
    await user.click(within(other).getByRole('button', { name: 'Nouveau mot de passe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nouveau mot de passe temporaire ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Générer un mot de passe' }));
    expect(await within(dialog).findByText('Nouveau-Pass-9')).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/admin/users/u2/reset-password' });
  });

  it('explique comment activer la page si le compte de service manque', async () => {
    server.use(
      http.get(A('users'), () =>
        HttpResponse.json({ error: { code: 'users_not_configured', message: 'non configurée' } }, { status: 503 }),
      ),
    );
    page();
    expect(await screen.findByText('Gestion des utilisateurs non configurée')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter un utilisateur' })).not.toBeInTheDocument();
  });
});
