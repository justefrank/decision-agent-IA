import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { reportAnswer } from '@/features/conversation/fixtures';
import { LiveRegion } from '@/shared/ui';

import { ReportsPage } from './ReportsPage';
import { ReportViewPage } from './ReportViewPage';

const server = setupServer();
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === 'string' && input.startsWith('/') ? `http://localhost${input}` : input, init)) as typeof fetch;
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
  globalThis.fetch = realFetch;
});

const SUMMARY = {
  id: 'rep-1',
  title: 'Performances des paiements',
  question: 'Quelles sont les performances de nos services de paiement ?',
  created_at: '2026-10-24T10:00:00Z',
  period_label: 'Juillet à septembre 2026',
  indicators: 2,
  recommendations: 1,
};

function mockReports(initial = [SUMMARY]) {
  let list = [...initial];
  const deleted: string[] = [];
  server.use(
    http.get('/api/reports', () => HttpResponse.json(list)),
    http.get('/api/reports/:id', ({ params }) =>
      params.id === 'rep-1' ? HttpResponse.json({ ...SUMMARY, message: reportAnswer }) : HttpResponse.json({ detail: 'introuvable' }, { status: 404 }),
    ),
    http.delete('/api/reports/:id', ({ params }) => {
      deleted.push(String(params.id));
      list = list.filter((r) => r.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return deleted;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <LiveRegion />
        <Routes>
          <Route path="/rapports" element={<ReportsPage />} />
          <Route path="/rapports/:reportId" element={<ReportViewPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Rapports', () => {
  it('liste les rapports avec leur période et leur contenu, et les supprime après confirmation', async () => {
    const deleted = mockReports();
    const user = userEvent.setup();
    renderAt('/rapports');
    const list = await screen.findByRole('list', { name: 'Rapports enregistrés' });
    expect(within(list).getByRole('link', { name: /Performances des paiements/ })).toHaveAttribute('href', '/rapports/rep-1');
    expect(within(list).getByText('2 indicateurs · 1 piste d’action')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'Supprimer le rapport « Performances des paiements »' }));
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer ce rapport ?' });
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(deleted).toEqual(['rep-1']));
    expect(await screen.findByText('Aucun rapport pour l’instant')).toBeInTheDocument();
  });

  it('ouvre un rapport en lecture seule, exportable, sans actions de conversation', async () => {
    mockReports();
    renderAt('/rapports/rep-1');
    expect(await screen.findByRole('heading', { name: 'Performances des paiements', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Indicateurs clés' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exporter en PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signaler la réponse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer comme rapport' })).not.toBeInTheDocument();
  });
});
