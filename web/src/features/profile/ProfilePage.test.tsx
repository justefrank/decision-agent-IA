import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';

import { AuthContext, type AuthState } from '@/auth/AuthProvider';
import { applyTheme } from '@/shared/theme';

import { ProfilePage } from './ProfilePage';

function renderAs(role: 'decideur' | 'analyste' | 'admin') {
  const auth = {
    status: 'authenticated',
    me: { sub: 's1', name: 'Awa Ndiaye', email: 'awa@flexia.sn', roles: [role], role },
    logout: async () => undefined,
  } as unknown as AuthState;
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

afterEach(() => applyTheme('system'));

describe('Profil', () => {
  it('montre l’identité, le rôle et ce qu’il permet', () => {
    renderAs('analyste');
    const id = screen.getByRole('region', { name: 'Identité' });
    expect(within(id).getByText('Awa Ndiaye')).toBeInTheDocument();
    expect(within(id).getByText('Analyste')).toBeInTheDocument();
    expect(within(id).getByText(/voir le SQL exécuté/)).toBeInTheDocument();
  });

  it('dit si un code de vérification est exigé et renvoie à la console de compte', () => {
    renderAs('admin');
    const sec = screen.getByRole('region', { name: 'Sécurité du compte' });
    expect(within(sec).getByText(/code de vérification/)).toBeInTheDocument();
    const link = within(sec).getByRole('link', { name: /Changer mon mot de passe/ });
    expect(link).toHaveAttribute('href', expect.stringMatching(/\/realms\/decision\/account\/$/));
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('change le thème de toute la page', async () => {
    const user = userEvent.setup();
    renderAs('decideur');
    await user.click(screen.getByRole('button', { name: 'Sombre' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: 'Selon le système' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('mène à l’historique et aux rapports', () => {
    renderAs('decideur');
    const data = screen.getByRole('region', { name: 'Mes données' });
    expect(within(data).getByRole('link', { name: 'Mon historique de questions' })).toHaveAttribute('href', '/historique');
    expect(within(data).getByRole('link', { name: 'Mes rapports enregistrés' })).toHaveAttribute('href', '/rapports');
  });
});
