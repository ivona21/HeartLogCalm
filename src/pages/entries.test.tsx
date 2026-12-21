import { AgreementUpdateGate } from '@/features/auth/components/AgreementUpdateGate';
import { legalRelease } from '@/lib/legal';
import { emotionEntriesQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntries';
import { beforeEach, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { createTestQueryClient, renderWithProviders, screen, userEvent } from '@/test/render';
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

const legalStatus = (actionRequired: boolean) => [
  { key: 'terms', ...legalRelease.items.terms, url: '/terms', actionRequired },
  { key: 'privacyPolicy', ...legalRelease.items.privacy, url: '/privacy-policy', actionRequired },
];

it('hides cached journal content while verification is slow or unavailable and permits retry', async () => {
  const client = createTestQueryClient();
  client.setQueryData(
    [...emotionEntriesQueryKey, 'a'],
    [
      {
        id: 'secret',
        comment: 'Cached private journal',
        selectedEmotions: [],
        occurredAt: '2026-01-01T00:00:00Z',
      },
    ],
  );
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entries = vi.fn(() => HttpResponse.json({ success: true, data: [] }));
  server.use(
    http.get('*/api/agreements/me', async () => {
      await pending;
      return new HttpResponse(null, { status: 503 });
    }),
    http.get('*/emotions.json', () => HttpResponse.json({ success: true, data: [] })),
    http.get('*/api/emotion-entries', entries),
  );
  renderWithProviders(
    <>
      <a href="/emotion-wheel">Wheel navigation</a>
      <AgreementUpdateGate inline>
        <EntriesPage />
      </AgreementUpdateGate>
    </>,
    { route: '/entries', queryClient: client },
  );
  expect(screen.queryByText('Cached private journal')).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Wheel navigation' })).toBeVisible();
  release();
  await screen.findByRole('alert');
  expect(screen.queryByText('Cached private journal')).not.toBeInTheDocument();
  expect(entries).not.toHaveBeenCalled();
  server.use(http.get('*/api/agreements/me', () => HttpResponse.json(legalStatus(false))));
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText('No entries yet');
});

it('does not request journal content until outstanding agreements are confirmed', async () => {
  let accepted = false;
  const entries = vi.fn(() => HttpResponse.json({ success: true, data: [] }));
  server.use(
    http.get('*/api/agreements/me', () => HttpResponse.json(legalStatus(!accepted))),
    http.post('*/api/agreements/me', () => {
      accepted = true;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/emotion-entries', entries),
    http.get('*/emotions.json', () => HttpResponse.json({ success: true, data: [] })),
  );
  renderWithProviders(
    <AgreementUpdateGate inline>
      <EntriesPage />
    </AgreementUpdateGate>,
    { route: '/entries' },
  );
  await screen.findByRole('checkbox');
  expect(entries).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: 'Continue', exact: true }));
  await screen.findByText('No entries yet');
  expect(entries).toHaveBeenCalledTimes(1);
});
