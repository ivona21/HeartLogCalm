import { beforeEach, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { EntryPrivacyCard } from './EntryPrivacyCard';
import { useAuthStore } from '@/features/auth/stores/authStore';
import {
  saveAuthenticatedEntryDraft,
  readAuthenticatedEntryDraft,
} from '@/features/emotion-wheel/stores/authenticatedEntryDraftStorage';
import { emotionEntriesQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntries';
import { emotionEntrySummaryQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntrySummary';
import { AuthBootstrap } from './AuthBootstrap';
import { clearJournalData } from '@/features/auth/journalConsentState';
import { broadcastJournalConsentChange } from '@/features/auth/authSessionCoordinator';

const { notify } = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('@/shared/hooks/use-toast', () => ({ toast: notify }));

let consent: string;
let withdrawalCount: number;
beforeEach(() => {
  consent = 'granted';
  withdrawalCount = 0;
  notify.mockClear();
  sessionStorage.clear();
  useAuthStore
    .getState()
    .setAuth(
      { id: 'a', email: 'a@example.com', journalConsent: 'granted' },
      { email: 'a@example.com', accessToken: 'token', expiresAt: '2099-01-01T00:00:00Z' },
    );
  server.use(
    http.get('*/api/auth/me', () =>
      HttpResponse.json({
        success: true,
        data: { id: 'a', email: 'a@example.com', journalConsent: { status: consent } },
      }),
    ),
    http.post('*/api/agreements/journal-consent/withdraw', async ({ request }) => {
      withdrawalCount++;
      expect(await request.json()).toEqual({
        submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      });
      consent = 'withdrawn';
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/agreements/journal-consent/statement', () =>
      HttpResponse.json({
        consentId: 'entry-consent',
        consentVersion: 'v2',
        contentHash: 'current-hash',
        statement: 'Please review journal processing.',
        checkboxLabel: 'I consent to journal processing.',
      }),
    ),
  );
});

function renderCard() {
  return renderWithProviders(<EntryPrivacyCard />, { route: '/account' });
}

it('loads backend consent instead of briefly displaying inactive copy', async () => {
  let release!: () => void;
  const deferred = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get('*/api/auth/me', async () => {
      await deferred;
      return HttpResponse.json({
        id: 'a',
        email: 'a@example.com',
        journalConsent: { status: 'granted' },
      });
    }),
  );
  renderCard();
  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.queryByText(/You haven’t given consent/)).not.toBeInTheDocument();
  release();
  await screen.findByRole('button', { name: 'Withdraw consent', exact: true });
});

it('opens the dialog without withdrawing and cancellation preserves consent', async () => {
  const user = userEvent.setup();
  renderCard();
  await user.click(await screen.findByRole('button', { name: 'Withdraw consent', exact: true }));
  expect(withdrawalCount).toBe(0);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(withdrawalCount).toBe(0);
  expect(useAuthStore.getState().user?.journalConsent).toBe('granted');
});

it('withdraws with the generated operation, clears entries and drafts, and stays signed in', async () => {
  const user = userEvent.setup();
  const { queryClient } = renderCard();
  queryClient.setQueryData([...emotionEntriesQueryKey, 'a'], [{ comment: 'private' }]);
  queryClient.setQueryData([...emotionEntrySummaryQueryKey, 'a'], { totalEntries: 1 });
  saveAuthenticatedEntryDraft('a', { emotionIds: ['joy'], comment: 'private draft' });
  await user.click(await screen.findByRole('button', { name: 'Withdraw consent', exact: true }));
  await user.click(screen.getByRole('button', { name: 'Withdraw consent and delete entries' }));
  await screen.findByRole('button', { name: 'Review consent' });
  expect(withdrawalCount).toBe(1);
  expect(queryClient.getQueryData([...emotionEntriesQueryKey, 'a'])).toBeUndefined();
  expect(queryClient.getQueryData([...emotionEntrySummaryQueryKey, 'a'])).toBeUndefined();
  expect(readAuthenticatedEntryDraft('a')).toBeNull();
  expect(useAuthStore.getState().user?.journalConsent).toBe('withdrawn');
  expect(useAuthStore.getState().authStatus).toBe('authenticated');
  expect(notify).toHaveBeenCalledWith({
    description: 'Consent withdrawn. Your saved entries have been deleted.',
  });
});

it('prevents duplicate submissions and cancellation during withdrawal', async () => {
  let release!: () => void;
  const deferred = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('*/api/agreements/journal-consent/withdraw', async () => {
      withdrawalCount++;
      await deferred;
      consent = 'withdrawn';
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderCard();
  await user.click(await screen.findByRole('button', { name: 'Withdraw consent', exact: true }));
  await user.dblClick(screen.getByRole('button', { name: 'Withdraw consent and delete entries' }));
  expect(screen.getByRole('button', { name: 'Withdrawing consent…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(withdrawalCount).toBe(1);
  release();
  await screen.findByRole('button', { name: 'Review consent' });
});

it('shows a withdrawal failure without claiming success and reconciles backend status', async () => {
  server.use(
    http.post(
      '*/api/agreements/journal-consent/withdraw',
      () => new HttpResponse(null, { status: 500 }),
    ),
  );
  const user = userEvent.setup();
  renderCard();
  await user.click(await screen.findByRole('button', { name: 'Withdraw consent', exact: true }));
  await user.click(screen.getByRole('button', { name: 'Withdraw consent and delete entries' }));
  await screen.findByRole('alert');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Withdraw consent and delete entries' }),
    ).toBeEnabled(),
  );
  expect(notify).not.toHaveBeenCalled();
  expect(useAuthStore.getState().user?.journalConsent).toBe('granted');
});

it('requires explicit review confirmation and submits the current legal metadata', async () => {
  consent = 'notGranted';
  let grants = 0;
  server.use(
    http.post('*/api/agreements/journal-consent', async ({ request }) => {
      expect(await request.json()).toMatchObject({
        consentId: 'entry-consent',
        consentVersion: 'v2',
        contentHash: 'current-hash',
        journalProcessingConsent: true,
      });
      grants++;
      consent = 'granted';
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderCard();
  await screen.findByText(
    'You haven’t given consent to save entries. You can still explore emotions without saving.',
  );
  await user.click(screen.getByRole('button', { name: 'Review consent' }));
  await screen.findByText('Please review journal processing.');
  expect(grants).toBe(0);
  const confirm = screen.getByRole('button', { name: 'Continue' });
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  await user.click(confirm);
  await screen.findByRole('button', { name: 'Withdraw consent', exact: true });
  expect(grants).toBe(1);
});

it('preserves a separate review-required status without claiming no saved entries', async () => {
  consent = 'outdated';
  renderCard();
  await screen.findByText('Please review the current entry consent before saving new entries.');
  expect(screen.queryByText(/You haven’t given consent/)).not.toBeInTheDocument();
  expect(useAuthStore.getState().user?.journalConsentStatus).toBe('outdated');
});

it('renders retry on a status error instead of inactive copy', async () => {
  server.use(http.get('*/api/auth/me', () => new HttpResponse(null, { status: 500 })));
  renderCard();
  await screen.findByRole('button', { name: 'Retry' });
  expect(screen.queryByText(/You haven’t given consent/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Withdraw consent', exact: true }),
  ).not.toBeInTheDocument();
});

it('cancels in-flight entry reads so a late response cannot repopulate deleted data', async () => {
  const { queryClient } = renderCard();
  let release!: (value: unknown[]) => void;
  const response = new Promise<unknown[]>((resolve) => {
    release = resolve;
  });
  let signal: AbortSignal | undefined;
  const key = [...emotionEntriesQueryKey, 'a'];
  const request = queryClient
    .fetchQuery({
      queryKey: key,
      queryFn: (context) => {
        signal = context.signal;
        return response;
      },
    })
    .catch(() => undefined);
  await clearJournalData(queryClient);
  expect(signal?.aborted).toBe(true);
  release([{ comment: 'stale private entry' }]);
  await request;
  expect(queryClient.getQueryData(key)).toBeUndefined();
});

it('synchronizes a withdrawal from another tab without removing the auth session', async () => {
  const session = useAuthStore.getState().session;
  const { queryClient } = renderWithProviders(
    <>
      <AuthBootstrap />
      <EntryPrivacyCard />
    </>,
    { route: '/account' },
  );
  await screen.findByRole('button', { name: 'Withdraw consent', exact: true });
  queryClient.setQueryData([...emotionEntriesQueryKey, 'a'], [{ comment: 'cached' }]);
  consent = 'withdrawn';
  broadcastJournalConsentChange();
  // Replay the existing storage fallback as it would arrive in another tab.
  const key = 'heartlog:auth-session-change';
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await screen.findByRole('button', { name: 'Review consent' });
  expect(queryClient.getQueryData([...emotionEntriesQueryKey, 'a'])).toBeUndefined();
  expect(useAuthStore.getState().user?.journalConsent).toBe('withdrawn');
  expect(useAuthStore.getState().session).toBe(session);
  expect(useAuthStore.getState().authStatus).toBe('authenticated');
});
