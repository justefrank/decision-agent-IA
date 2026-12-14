import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CONVERSATIONS } from './fixtures';
import { HistoryPage } from './HistoryPage';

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

describe('Page Historique', () => {
  it('liste les conversations sous un seul titre et mène à chacune', async () => {
    server.use(http.get('/api/conversations', () => HttpResponse.json(CONVERSATIONS)));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <HistoryPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getAllByRole('heading', { name: 'Historique' })).toHaveLength(1);
    const nav = screen.getByRole('navigation', { name: 'Historique des conversations' });
    const first = CONVERSATIONS[0]!;
    const link = await within(nav).findByRole('link', { name: new RegExp(first.title ?? 'Conversation sans titre') });
    expect(link).toHaveAttribute('href', `/questions/${first.id}`);
    expect(screen.getByRole('link', { name: 'Nouvelle question' })).toHaveAttribute('href', '/questions');
  });
});
