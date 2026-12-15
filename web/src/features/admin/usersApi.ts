import { api } from '@/api/client';
import type { components } from '@/api/schema';

export type ManagedUser = components['schemas']['UserOut'];
export type TempPassword = components['schemas']['TempPassword'];
export type AppRole = 'decideur' | 'analyste' | 'admin';

export interface NewUser {
  email: string;
  role: AppRole;
  first_name: string;
  last_name: string;
}

export const usersKey = ['admin', 'users'] as const;

export const listUsers = () => api<ManagedUser[]>('/admin/users');
export const createUser = (u: NewUser) => api<TempPassword>('/admin/users', { method: 'POST', json: u });
export const updateUser = (id: string, patch: { role?: AppRole; enabled?: boolean }) =>
  api<void>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', json: patch });
export const resetPassword = (id: string) =>
  api<TempPassword>(`/admin/users/${encodeURIComponent(id)}/reset-password`, { method: 'POST' });

export const ROLE_OPTIONS: { value: AppRole; label: string; help: string }[] = [
  { value: 'decideur', label: 'Décideur', help: 'Questions, indicateurs et rapports. Jamais de SQL.' },
  { value: 'analyste', label: 'Analyste', help: 'En plus : SQL, administration en lecture. Code OTP obligatoire.' },
  { value: 'admin', label: 'Administrateur', help: 'Tout, y compris sécurité, paramètres et utilisateurs. Code OTP obligatoire.' },
];
