import { beforeEach, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, screen, userEvent } from '@/test/render';
import { server } from '@/test/msw/server';
import { useAuthStore } from '@/features/auth/stores/authStore';
import EntriesPage from './entries';

beforeEach(() => {
  useAuthStore
    .getState()
    .setAuth(
      { id: 'a', email: 'a@example.com', journalConsent: 'unknown' },
      { email: 'a@example.com', accessToken: 'token', expiresAt: '2099-01-01T00:00:00Z' },
    );
});

it('offers consent review for journal_consent_required and reloads entries after acceptance', async () => {
  let granted = false;
  let created = 0;
  server.use(
    http.get('*/emotions.json', () => HttpResponse.json({ success: true, data: [] })),
    http.get('*/api/emotion-entries', () =>
      granted
        ? HttpResponse.json({ success: true, data: [] })
        : HttpResponse.json(
            {
              code: 'journal_consent_required',
              message: 'Journal processing consent is required.',
            },
            { status: 403 },
          ),
    ),
    http.get('*/api/agreements/journal-consent/statement', () =>
      HttpResponse.json({
        consentId: 'journal',
        consentVersion: 'v1',
        contentHash: 'hash',
        statement: 'Store journal entries.',
        checkboxLabel: 'I consent to journal processing.',
      }),
    ),
    http.post('*/api/agreements/journal-consent', async ({ request }) => {
      expect(await request.json()).toMatchObject({
        submissionId: expect.any(String),
        journalProcessingConsent: true,
        contentHash: 'hash',
      });
      granted = true;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/emotion-entries', () => {
      created++;
      return new HttpResponse(null, { status: 500 });
    }),
  );
  const user = userEvent.setup();
  renderWithProviders(<EntriesPage />, { route: '/entries' });
  await screen.findByText('Your consent is needed to view and save entries.');
  expect(screen.queryByText('Unable to load entries')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Review consent' }));
  await screen.findByText('Store journal entries.');
  const accept = screen.getByRole('button', { name: 'Accept and continue' });
  expect(accept).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(accept);
  await screen.findByText('No entries yet');
  expect(useAuthStore.getState().user?.journalConsent).toBe('granted');
  expect(created).toBe(0);
});
