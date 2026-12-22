import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { act, renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { legalRelease } from '@/lib/legal';
import { apiClient } from '@/lib/api-client';
import { useAuthStore } from '@/features/auth/stores/authStore';
import {
  AGREEMENT_EVENT_COOLDOWN_MS,
  AGREEMENT_INACTIVITY_MS,
  checkMyAgreements,
} from '@/features/auth/agreementState';
import { AgreementUpdateGate, AgreementUpdateLayout } from './AgreementUpdateGate';

const documents = (required = false) => [
  { key: 'terms', ...legalRelease.items.terms, url: '/terms', actionRequired: required },
  {
    key: 'privacyPolicy',
    ...legalRelease.items.privacy,
    url: '/privacy-policy',
    actionRequired: required,
  },
];
let now: number;
function Navigation() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate('/emotion-wheel')}>Wheel</button>
      <button onClick={() => navigate('/account')}>Account</button>
    </>
  );
}
function renderSession(path = '/emotion-wheel') {
  return renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AgreementUpdateLayout />}>
          <Route
            path="/emotion-wheel"
            element={
              <>
                <Navigation />
                <p>Public wheel</p>
              </>
            }
          />
          <Route path="/account" element={<Navigation />} />
          <Route path="/privacy-policy" element={<p>Privacy document</p>} />
          <Route path="/terms" element={<p>Terms document</p>} />
          <Route
            path="/entries"
            element={
              <AgreementUpdateGate inline>
                <p>Private journal</p>
              </AgreementUpdateGate>
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}
function fire(target: Window | Document, event: string) {
  act(() => {
    target.dispatchEvent(new Event(event));
  });
}

beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  useAuthStore
    .getState()
    .setAuth(
      { id: 'session-user', email: 'session@example.com', journalConsent: 'granted' },
      { email: 'session@example.com', accessToken: 'token', expiresAt: '2099-01-01T00:00:00Z' },
    );
});
afterEach(() => vi.restoreAllMocks());

describe('event-driven agreement enforcement', () => {
  it('coalesces focus, visibility and inactivity triggers and shows confirmed updates on the wheel', async () => {
    let required = false;
    let release: (() => void) | undefined;
    const checks = vi.fn(async () => {
      if (required)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return HttpResponse.json(documents(required));
    });
    server.use(http.get('*/api/agreements/me', checks));
    renderSession();
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(1));
    await act(() => checkMyAgreements(true).then(() => undefined));
    fire(window, 'focus');
    fire(document, 'visibilitychange');
    expect(checks).toHaveBeenCalledTimes(1);
    required = true;
    now += AGREEMENT_INACTIVITY_MS;
    fire(window, 'focus');
    fire(document, 'visibilitychange');
    fire(window, 'pointerdown');
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => release?.());
    await screen.findByRole('checkbox');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Return to wheel' })).not.toBeInTheDocument();
  });

  it('checks once on resumed activity after inactivity and never polls during ordinary activity', async () => {
    const checks = vi.fn(() => HttpResponse.json(documents()));
    server.use(http.get('*/api/agreements/me', checks));
    renderSession();
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(1));
    await act(() => checkMyAgreements(true).then(() => undefined));
    for (let i = 0; i < 5; i++) {
      now += 1_000;
      fire(window, 'pointerdown');
      fire(window, 'keydown');
    }
    expect(checks).toHaveBeenCalledTimes(1);
    now += AGREEMENT_INACTIVITY_MS;
    expect(checks).toHaveBeenCalledTimes(1);
    fire(window, 'keydown');
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(2));
    fire(window, 'pointerdown');
    expect(checks).toHaveBeenCalledTimes(2);
  });

  it('rechecks when visible or online and leaves an unavailable wheel unobstructed', async () => {
    let available = false;
    const checks = vi.fn(() =>
      available ? HttpResponse.json(documents(true)) : new HttpResponse(null, { status: 503 }),
    );
    server.use(http.get('*/api/agreements/me', checks));
    renderSession();
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(1));
    await act(async () => {
      await checkMyAgreements(true).catch(() => undefined);
    });
    expect(screen.getByText('Public wheel')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    now += AGREEMENT_EVENT_COOLDOWN_MS;
    fire(document, 'visibilitychange');
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(2));
    await act(async () => {
      await checkMyAgreements(true).catch(() => undefined);
    });
    available = true;
    fire(window, 'online');
    await screen.findByRole('checkbox');
    expect(checks).toHaveBeenCalledTimes(3);
  });

  it.each(['/privacy-policy', '/terms', '/account'])('preserves the %s exemption', async (path) => {
    const checks = vi.fn(() => HttpResponse.json(documents(true)));
    server.use(http.get('*/api/agreements/me', checks));
    renderSession(path);
    fire(window, 'focus');
    fire(window, 'online');
    fire(document, 'visibilitychange');
    expect(checks).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deduplicates page verification with background checks and hides private content on failure', async () => {
    const checks = vi.fn(() => new HttpResponse(null, { status: 503 }));
    server.use(http.get('*/api/agreements/me', checks));
    renderSession('/entries');
    await screen.findByRole('alert');
    expect(checks).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Private journal')).not.toBeInTheDocument();
    server.use(http.get('*/api/agreements/me', () => HttpResponse.json(documents())));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Private journal');
  });

  it.each(['agreements_required', 'legal_content_outdated'])(
    'rechecks on a journal API %s response',
    async (code) => {
      let required = false;
      const checks = vi.fn(() => HttpResponse.json(documents(required)));
      server.use(
        http.get('*/api/agreements/me', checks),
        http.get('*/api/emotion-entries/summary', () =>
          HttpResponse.json({ code }, { status: 403 }),
        ),
      );
      renderSession();
      await act(() => checkMyAgreements().then(() => undefined));
      required = true;
      await act(async () => {
        await apiClient.get('/api/emotion-entries/summary').catch(() => undefined);
      });
      await screen.findByRole('checkbox');
      expect(useAuthStore.getState().authStatus).toBe('authenticated');
    },
  );

  it('does not treat journal-consent legal_content_outdated as an agreement change', async () => {
    const checks = vi.fn(() => HttpResponse.json(documents()));
    server.use(
      http.get('*/api/agreements/me', checks),
      http.post('*/api/agreements/journal-consent', () =>
        HttpResponse.json({ code: 'legal_content_outdated' }, { status: 403 }),
      ),
    );
    renderSession();
    await act(() => checkMyAgreements().then(() => undefined));
    await act(async () => {
      await apiClient.post('/api/agreements/journal-consent', {}).catch(() => undefined);
    });
    expect(checks).toHaveBeenCalledTimes(1);
  });

  it('rechecks cross-tab acceptance, deduplicates signals, and never trusts the signal as acceptance', async () => {
    let available = true;
    let required = true;
    const checks = vi.fn(() =>
      available ? HttpResponse.json(documents(required)) : new HttpResponse(null, { status: 503 }),
    );
    server.use(http.get('*/api/agreements/me', checks));
    renderSession();
    await screen.findByRole('checkbox');
    const signal = (id: string) =>
      act(() =>
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'heartlog:auth-session-change',
            newValue: JSON.stringify({ type: 'heartlog:agreement-acceptance-change', id }),
          }),
        ),
      );
    available = false;
    signal('failed');
    signal('failed');
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(2));
    await act(async () => {
      await checkMyAgreements(true).catch(() => undefined);
    });
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
    available = true;
    required = false;
    signal('confirmed');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(checks).toHaveBeenCalledTimes(3);
  });
  it('hides an already-open journal and offers retry when event verification fails', async () => {
    let available = true;
    server.use(
      http.get('*/api/agreements/me', () =>
        available ? HttpResponse.json(documents()) : new HttpResponse(null, { status: 503 }),
      ),
    );
    renderSession('/entries');
    await screen.findByText('Private journal');
    available = false;
    fire(window, 'online');
    await screen.findByRole('alert');
    expect(screen.queryByText('Private journal')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });

  it('always verifies freshly for protected operations despite the event cooldown', async () => {
    const checks = vi.fn(() => HttpResponse.json(documents()));
    server.use(http.get('*/api/agreements/me', checks));
    await checkMyAgreements();
    await checkMyAgreements(true);
    expect(checks).toHaveBeenCalledTimes(1);
    await checkMyAgreements();
    expect(checks).toHaveBeenCalledTimes(2);
  });

  it('rejects verification belonging to a session that has ended', async () => {
    let release!: () => void;
    let requested!: () => void;
    const started = new Promise<void>((resolve) => {
      requested = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/agreements/me', async () => {
        requested();
        await pending;
        return HttpResponse.json(documents());
      }),
    );
    const result = checkMyAgreements().catch((error) => error);
    await started;
    useAuthStore.getState().clearAuth();
    release();
    expect(await result).toBeInstanceOf(Error);
  });
});
