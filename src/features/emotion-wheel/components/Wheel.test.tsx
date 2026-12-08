import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')),
  useBlocker: () => ({ state: 'unblocked' }),
}));
import { useAuthStore } from '@/features/auth/stores/authStore';
import { renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { Wheel } from './Wheel';

const baseUser = {
  id: 'user-a',
  email: 'user-a@example.com',
  journalConsent: 'notGranted' as const,
};
const session = {
  accessToken: 'access-token',
  expiresAt: '2099-01-01T00:00:00.000Z',
  email: baseUser.email,
};

function setupAuthenticatedUser() {
  useAuthStore.setState({ user: baseUser, session, authStatus: 'authenticated' });
}

function setupBackend() {
  server.use(
    http.get('*/emotions.json', () =>
      HttpResponse.json({
        success: true,
        data: [{ id: 'joy', label: 'Joy', color: '#f8c94a', children: [] }],
      }),
    ),
    http.get('*/api/emotion-entries/summary', () =>
      HttpResponse.json({ success: true, data: { totalEntries: 1 } }),
    ),
    http.get('*/api/agreements/journal-consent/statement', () =>
      HttpResponse.json({
        consentId: 'journal',
        consentVersion: 'v1',
        contentHash: 'hash',
        checkboxLabel: 'I agree to store entries.',
        statement: 'HeartLog stores your journal entries.',
      }),
    ),
  );
}

describe('Wheel journal privacy behavior', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    useAuthStore.setState({ user: null, session: null, authStatus: 'anonymous' });
  });

  it('does not persist selections while composing', async () => {
    const user = userEvent.setup();
    setupAuthenticatedUser();
    setupBackend();
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.getItem('pending-auth-emotion-selection')).toBeNull();
  });

  it('opens consent before creating the first entry', async () => {
    const user = userEvent.setup();
    const submittedEntries: unknown[] = [];
    setupAuthenticatedUser();
    setupBackend();
    server.use(
      http.post('*/api/agreements/journal-consent', () => HttpResponse.json({ success: true })),
      http.post('*/api/emotion-entries', async ({ request }) => {
        submittedEntries.push(await request.json());
        return HttpResponse.json({ success: true, data: { entryId: 'entry-1' } });
      }),
    );
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('checkbox');
    expect(submittedEntries).toEqual([]);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /accept and save entry/i }));
    await waitFor(() => expect(submittedEntries).toHaveLength(1));
  });
});
