import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { useAuthStore } from '@/features/auth/stores/authStore';
import { AgreementUpdateGate } from './AgreementUpdateGate';

const documents = [
  {
    key: 'terms',
    version: 'draft-v1',
    sha256: 'terms-hash',
    url: 'https://heartlog.me/terms',
    statement: 'Review terms',
    acceptedVersion: null,
    action: null,
    actionRequired: true,
  },
  {
    key: 'privacyPolicy',
    version: 'draft-v1',
    sha256: 'privacy-hash',
    url: 'https://heartlog.me/privacy-policy',
    statement: 'Review privacy',
    acceptedVersion: null,
    action: null,
    actionRequired: true,
  },
];

describe('agreement update gate', () => {
  beforeEach(() => {
    useAuthStore
      .getState()
      .setAuth(
        { id: 'a', email: 'a@example.com', journalConsent: 'unknown' },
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
    renderWithProviders(<AgreementUpdateGate />);
    await screen.findByRole('dialog');
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      documents[0].url,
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
    renderWithProviders(<AgreementUpdateGate />);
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
    renderWithProviders(<AgreementUpdateGate />);
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
