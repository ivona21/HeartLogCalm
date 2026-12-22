import * as SaveEmotionModalModule from './SaveEmotionModal';
import { legalRelease } from '@/lib/legal';
import { AgreementUpdateLayout } from '@/features/auth/components/AgreementUpdateGate';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-router-dom', async () => ({
  ...(await vi.importActual<typeof import('react-router-dom')>('react-router-dom')),
  useBlocker: () => ({ state: 'unblocked' }),
}));
import { useAuthStore } from '@/features/auth/stores/authStore';
import { act, renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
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

const agreements = (actionRequired = false) => [
  { key: 'terms', ...legalRelease.items.terms, url: '/terms', actionRequired },
  { key: 'privacyPolicy', ...legalRelease.items.privacy, url: '/privacy-policy', actionRequired },
];
function setupBackend() {
  server.use(
    http.get('*/api/agreements/me', () => HttpResponse.json(agreements())),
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
  afterEach(() => vi.restoreAllMocks());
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
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Preserve my reflection');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('checkbox');
    expect(submittedEntries).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue(
      'Preserve my reflection',
    );
    expect(screen.getByText('Selected emotions: Joy')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save entry', exact: true }));
    await screen.findByRole('checkbox');
    expect(screen.getByRole('checkbox')).not.toBeChecked();

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /^save entry$/i }));
    await waitFor(() => expect(submittedEntries).toHaveLength(1));
  });
  it.each(['/', '/emotion-wheel'])(
    'keeps %s interactive when the backend and summary fail',
    async (path) => {
      setupAuthenticatedUser();
      setupBackend();
      const submitted = vi.fn();
      server.use(
        http.get('*/api/agreements/me', () => new HttpResponse(null, { status: 503 })),
        http.get('*/api/emotion-entries/summary', () =>
          HttpResponse.json({ code: 'agreements_required' }, { status: 403 }),
        ),
        http.post('*/api/agreements/me', submitted),
      );
      renderWithProviders(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AgreementUpdateLayout />}>
              <Route path={path} element={<Wheel />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /joy/i }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(screen.getByLabelText(/continue with selected emotions/i));
      await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'A private reflection');
      await user.click(screen.getByRole('button', { name: /save entry/i }));
      await screen.findByRole('alert');
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Discard' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await user.click(screen.getByLabelText(/continue with selected emotions/i));
      expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue(
        'A private reflection',
      );
      expect(submitted).not.toHaveBeenCalled();
      expect(useAuthStore.getState().authStatus).toBe('authenticated');
    },
  );

  it('allows cancelling a slow agreement check without losing the draft', async () => {
    setupAuthenticatedUser();
    setupBackend();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/agreements/me', async () => {
        await pending;
        return HttpResponse.json(agreements(true));
      }),
    );
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Keep this');
    const reflectionDialog = screen.getByRole('dialog');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
    await screen.findByText('Saving...');
    expect(screen.getByRole('dialog')).toBe(reflectionDialog);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue('Keep this');
    expect(screen.queryByText('Check agreements before saving')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close', exact: true }));
    release();
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue('Keep this');
  });

  it('confirms agreements then journal consent and saves the preserved draft once', async () => {
    setupAuthenticatedUser();
    setupBackend();
    let accepted = false;
    const submitted = vi.fn();
    const agreed = vi.fn(() => {
      accepted = true;
      return new HttpResponse(null, { status: 204 });
    });
    server.use(
      http.get('*/api/agreements/me', () => HttpResponse.json(agreements(!accepted))),
      http.post('*/api/agreements/me', agreed),
      http.post('*/api/agreements/journal-consent', () => new HttpResponse(null, { status: 204 })),
      http.post('*/api/emotion-entries', async ({ request }) => {
        submitted(await request.json());
        return HttpResponse.json({ success: true, data: { entryId: 'entry-1' } });
      }),
    );
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Keep my draft');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('checkbox');
    await user.click(screen.getByRole('button', { name: 'Return to wheel' }));
    expect(agreed).not.toHaveBeenCalled();
    expect(submitted).not.toHaveBeenCalled();
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue('Keep my draft');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await user.click(await screen.findByRole('checkbox'));
    await user.dblClick(screen.getByRole('button', { name: 'Continue', exact: true }));
    await screen.findByText('HeartLog stores your journal entries.');
    expect(submitted).not.toHaveBeenCalled();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /^save entry$/i }));
    await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
    expect(agreed).toHaveBeenCalledTimes(1);
    expect(submitted.mock.calls[0][0]).toMatchObject({ comment: 'Keep my draft' });
  });
  it('retries unavailable verification before saving and prevents duplicate saves', async () => {
    setupAuthenticatedUser();
    setupBackend();
    useAuthStore.setState({ user: { ...baseUser, journalConsent: 'granted' } });
    let available = false;
    const saved = vi.fn(() => HttpResponse.json({ success: true, data: { entryId: 'entry-1' } }));
    server.use(
      http.get('*/api/agreements/me', () =>
        available ? HttpResponse.json(agreements()) : new HttpResponse(null, { status: 503 }),
      ),
      http.post('*/api/emotion-entries', saved),
    );
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Retry this draft');
    await user.dblClick(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('alert');
    expect(saved).not.toHaveBeenCalled();
    available = true;
    await user.dblClick(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  });
  it('ignores a queued Retry callback after success and allows saving a new draft', async () => {
    setupAuthenticatedUser();
    setupBackend();
    useAuthStore.setState({ user: { ...baseUser, journalConsent: 'granted' } });
    let available = false;
    const saved = vi.fn(() => HttpResponse.json({ success: true, data: { entryId: 'entry-1' } }));
    server.use(
      http.get('*/api/agreements/me', () =>
        available ? HttpResponse.json(agreements()) : new HttpResponse(null, { status: 503 }),
      ),
      http.post('*/api/emotion-entries', saved),
    );
    const OriginalSaveModal = SaveEmotionModalModule.SaveEmotionModal;
    let queuedRetry!: Parameters<typeof OriginalSaveModal>[0]['onConfirm'];
    vi.spyOn(SaveEmotionModalModule, 'SaveEmotionModal').mockImplementation((props) => {
      if (props.agreementCheck === 'error') queuedRetry = props.onConfirm;
      return <OriginalSaveModal {...props} />;
    });
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Retry this draft');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('alert');
    available = true;
    // Deliver both click callbacks before React commits closing the old dialog.
    await act(async () => {
      await queuedRetry('Retry this draft');
      await queuedRetry('Retry this draft');
    });
    expect(saved).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'A new draft');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  });
  it.each(['agreements_required', 'legal_content_outdated'])(
    'keeps the draft and authentication after a save returns %s',
    async (code) => {
      setupAuthenticatedUser();
      setupBackend();
      useAuthStore.setState({ user: { ...baseUser, journalConsent: 'granted' } });
      server.use(
        http.post('*/api/emotion-entries', () =>
          HttpResponse.json({ code, message: 'Review required' }, { status: 403 }),
        ),
      );
      renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /joy/i }));
      await user.click(screen.getByLabelText(/continue with selected emotions/i));
      await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Preserved reflection');
      await user.click(screen.getByRole('button', { name: /save entry/i }));
      await screen.findByRole('alert');
      expect(useAuthStore.getState().authStatus).toBe('authenticated');
      expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue(
        'Preserved reflection',
      );
      server.use(http.get('*/api/agreements/me', () => HttpResponse.json(agreements(true))));
      await user.click(screen.getByRole('button', { name: /save entry/i }));
      await screen.findByRole('checkbox');
      expect(screen.getByRole('link', { name: 'Terms of Service' })).toBeInTheDocument();
    },
  );
  it('keeps the reflection dialog open from verification through saving', async () => {
    setupAuthenticatedUser();
    setupBackend();
    useAuthStore.setState({ user: { ...baseUser, journalConsent: 'granted' } });
    let verify!: () => void;
    let save!: () => void;
    const verification = new Promise<void>((resolve) => {
      verify = resolve;
    });
    const saving = new Promise<void>((resolve) => {
      save = resolve;
    });
    server.use(
      http.get('*/api/agreements/me', async () => {
        await verification;
        return HttpResponse.json(agreements());
      }),
      http.post('*/api/emotion-entries', async () => {
        await saving;
        return HttpResponse.json({ success: true, data: { entryId: 'entry-1' } });
      }),
    );
    renderWithProviders(<Wheel />, { route: '/emotion-wheel' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'Stay open');
    const dialog = screen.getByRole('dialog');
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByText('Saving...');
    expect(screen.getByRole('dialog')).toBe(dialog);
    verify();
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    await screen.findByRole('button', { name: 'Saving...' });
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog).toHaveAttribute('data-state', 'open');
    expect(screen.getByRole('textbox', { name: 'Reflection' })).toHaveValue('Stay open');
    save();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('uses one mandatory dialog for a newly discovered update and resumes the pending save', async () => {
    setupAuthenticatedUser();
    setupBackend();
    useAuthStore.setState({ user: { ...baseUser, journalConsent: 'granted' } });
    let required = false;
    const checks = vi.fn(() => HttpResponse.json(agreements(required)));
    const saved = vi.fn(() => HttpResponse.json({ success: true, data: { entryId: 'entry-1' } }));
    server.use(
      http.get('*/api/agreements/me', checks),
      http.post('*/api/agreements/me', () => {
        required = false;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/emotion-entries', saved),
    );
    renderWithProviders(
      <MemoryRouter initialEntries={['/emotion-wheel']}>
        <Routes>
          <Route element={<AgreementUpdateLayout />}>
            <Route path="/emotion-wheel" element={<Wheel />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(1));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /joy/i }));
    await user.click(screen.getByLabelText(/continue with selected emotions/i));
    await user.type(screen.getByRole('textbox', { name: 'Reflection' }), 'My preserved draft');
    required = true;
    await user.click(screen.getByRole('button', { name: /save entry/i }));
    await screen.findByRole('checkbox');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Return to wheel' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Continue', exact: true }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(useAuthStore.getState().authStatus).toBe('authenticated');
    expect(JSON.parse(localStorage.getItem('heartlog:auth-session-change') ?? '{}').type).toBe(
      'heartlog:agreement-acceptance-change',
    );
    expect(checks).toHaveBeenCalledTimes(3);
  });
});
