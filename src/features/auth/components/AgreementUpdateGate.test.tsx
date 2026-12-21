import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { useAuthStore } from '@/features/auth/stores/authStore';
import { AgreementUpdateGate, AgreementUpdateLayout } from './AgreementUpdateGate';
import { legalRelease } from '@/lib/legal';
import { MemoryRouter, Routes, Route, useNavigate, type NavigateFunction } from 'react-router-dom';
import PrivacyPolicyPage from '@/pages/privacy-policy';
import TermsPage from '@/pages/terms';
import AccountPage from '@/pages/account';
import { ProtectedRoute } from '@/shared/routing/ProtectedRoute';

const documents = [
  {
    key: 'terms',
    version: legalRelease.items.terms.version,
    sha256: legalRelease.items.terms.sha256,
    url: 'https://heartlog.me/terms',
    statement: 'Review terms',
    acceptedVersion: null,
    action: null,
    actionRequired: true,
  },
  {
    key: 'privacyPolicy',
    version: legalRelease.items.privacy.version,
    sha256: legalRelease.items.privacy.sha256,
    url: 'https://heartlog.me/privacy-policy',
    statement: 'Review privacy',
    acceptedVersion: null,
    action: null,
    actionRequired: true,
  },
];

describe('agreement update gate', () => {
  function renderRoutes(path: string) {
    let navigate: NavigateFunction;
    function TestRoutes() {
      navigate = useNavigate();
      return (
        <Routes>
          <Route element={<AgreementUpdateLayout />}>
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route
              path="/account"
              element={
                <ProtectedRoute>
                  <AccountPage />
                </ProtectedRoute>
              }
            />
            <Route path="/dashboard" element={<div>Protected application</div>} />
            <Route path="/login" element={<div>Login</div>} />
          </Route>
        </Routes>
      );
    }
    renderWithProviders(
      <MemoryRouter initialEntries={[path]}>
        <TestRoutes />
      </MemoryRouter>,
    );
    const router = {
      navigate: (target: string | number) => {
        if (typeof target === 'number') navigate(target);
        else navigate(target);
      },
    };
    return router;
  }

  it.each(['/privacy-policy', '/terms', '/account'])(
    'allows direct access to %s and rechecks on return',
    async (path) => {
      const check = vi.fn(() => HttpResponse.json(documents));
      const submit = vi.fn(() => new HttpResponse(null, { status: 204 }));
      server.use(http.get('*/api/agreements/me', check), http.post('*/api/agreements/me', submit));
      const router = renderRoutes(path);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(check).not.toHaveBeenCalled();
      if (path === '/account') {
        await userEvent.click(
          await screen.findByRole('button', { name: 'Withdraw consent', exact: true }),
        );
        expect(screen.getByRole('alertdialog')).toHaveTextContent('Withdraw consent');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
        await userEvent.click(screen.getByRole('button', { name: 'Delete account', exact: true }));
        expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete your account?');
        await userEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
      }
      await act(async () => router.navigate('/dashboard'));
      await screen.findByRole('checkbox');
      expect(check).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('link', { name: 'Manage account' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await act(async () => router.navigate(-1));
      await screen.findByRole('checkbox');
      expect(check).toHaveBeenCalledTimes(2);
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it('allows account access after status failure and retries when navigating back', async () => {
    const submit = vi.fn();
    server.use(
      http.get('*/api/agreements/me', () => new HttpResponse(null, { status: 500 })),
      http.post('*/api/agreements/me', submit),
    );
    const router = renderRoutes('/dashboard');
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('link', { name: 'Manage account' }));
    expect(
      await screen.findByRole('heading', { name: 'Account', exact: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => router.navigate(-1));
    await screen.findByRole('alert');
    expect(submit).not.toHaveBeenCalled();
  });

  it('preserves authentication requirements for Account', async () => {
    useAuthStore.getState().clearAuth();
    renderRoutes('/account');
    await screen.findByText('Login');
    expect(screen.queryByRole('heading', { name: 'Account', exact: true })).not.toBeInTheDocument();
  });

  it.each(['version', 'sha256'])('blocks confirmation when bundled %s differs', async (field) => {
    const submit = vi.fn();
    server.use(
      http.get('*/api/agreements/me', () =>
        HttpResponse.json(documents.map((item) => ({ ...item, [field]: 'different' }))),
      ),
      http.post('*/api/agreements/me', submit),
    );
    renderWithProviders(<AgreementUpdateGate />, { route: '/dashboard' });
    await screen.findByRole('alert');
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/privacy-policy',
    );
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(submit).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    server.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json({
          success: true,
          data: { id: 'a', email: 'a@example.com', journalConsent: { status: 'granted' } },
        }),
      ),
    );
    useAuthStore
      .getState()
      .setAuth(
        { id: 'a', email: 'a@example.com', journalConsent: 'granted' },
        { email: 'a@example.com', accessToken: 'token', expiresAt: '2099-01-01T00:00:00Z' },
      );
  });

  it('requires a combined choice, submits current hashes, and closes after refreshed confirmation', async () => {
    let saved = false;
    let submission: unknown;
    server.use(
      http.get('*/api/agreements/me', () =>
        HttpResponse.json(documents.map((item) => ({ ...item, actionRequired: !saved }))),
      ),
      http.post('*/api/agreements/me', async ({ request }) => {
        submission = await request.json();
        saved = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgreementUpdateGate />, { route: '/dashboard' });
    await screen.findByRole('dialog');
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );
    const button = screen.getByRole('button', { name: 'Continue', exact: true });
    expect(button).toBeDisabled();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    await user.click(
      screen.getByRole('checkbox', {
        name: 'I agree to the Terms of Service and acknowledge the Privacy Policy',
      }),
    );
    await user.click(button);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(submission).toEqual({
      submissionId: expect.any(String),
      items: documents.map((item) => ({
        key: item.key,
        version: item.version,
        contentHash: item.sha256,
      })),
    });
  });

  it('shows the combined choice for a privacy-only update and preserves it on failure', async () => {
    server.use(
      http.get('*/api/agreements/me', () =>
        HttpResponse.json(
          documents.map((item) => ({ ...item, actionRequired: item.key === 'privacyPolicy' })),
        ),
      ),
      http.post('*/api/agreements/me', () => new HttpResponse(null, { status: 500 })),
    );
    const user = userEvent.setup();
    renderWithProviders(<AgreementUpdateGate />, { route: '/dashboard' });
    const checkbox = await screen.findByRole('checkbox');
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: 'Continue', exact: true }));
    await screen.findByRole('alert');
    expect(checkbox).toBeChecked();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows a retryable error for an invalid response instead of treating it as accepted', async () => {
    server.use(http.get('*/api/agreements/me', () => HttpResponse.json([])));
    renderWithProviders(<AgreementUpdateGate />, { route: '/dashboard' });
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
