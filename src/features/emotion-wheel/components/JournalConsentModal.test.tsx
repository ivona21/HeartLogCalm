import { describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { renderWithProviders, screen, userEvent, waitFor } from '@/test/render';
import { server } from '@/test/msw/server';
import { grantJournalConsent } from '@/features/auth/api/journal-consent.api';
import { JournalConsentModal } from './JournalConsentModal';

const statement = {
  consentId: 'journal',
  consentVersion: 'current-version',
  contentHash: 'exact-content-hash',
  statement: 'The exact backend consent statement.',
  checkboxLabel: 'The exact backend consent statement.',
  explanation: 'The backend explanation.',
  withdrawal: 'The backend withdrawal information.',
};
const defaults = {
  open: true,
  statement,
  isLoading: false,
  isSubmitting: false,
  error: null,
  onAccept: vi.fn(async () => undefined),
  onClose: vi.fn(),
};

describe('journal consent modal', () => {
  it('displays identical consent text only once and orders the content before the actions', () => {
    renderWithProviders(<JournalConsentModal {...defaults} />, { route: '/emotion-wheel' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Save to your journal?');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(statement.checkboxLabel);
    expect(screen.getAllByText(statement.statement, { exact: true })).toHaveLength(1);
    const checkbox = screen.getByRole('checkbox', { name: statement.checkboxLabel });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeDisabled();
    const explanation = screen.getByText(statement.explanation);
    const withdrawal = screen.getByText(statement.withdrawal);
    const policy = screen.getByRole('link', { name: 'Privacy Policy' });
    for (const [first, second] of [
      [checkbox, explanation],
      [explanation, withdrawal],
      [withdrawal, policy],
    ]) {
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(explanation).toHaveClass('text-xs', 'text-muted-foreground');
    expect(withdrawal).toHaveClass('text-xs', 'text-muted-foreground');
    expect(policy).toHaveAttribute('href', '/privacy-policy');
    expect(policy).toHaveAttribute('target', '_blank');
    expect(policy).toHaveAttribute('rel', 'noreferrer');
    expect(screen.getByRole('button', { name: 'Not now' })).toBeEnabled();
  });

  it('keeps a distinct full statement visible and submits the exact backend values after explicit consent', async () => {
    const backend = { ...statement, checkboxLabel: 'A different checkbox label.' };
    let submission: unknown;
    server.use(
      http.post('*/api/agreements/journal-consent', async ({ request }) => {
        submission = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithProviders(
      <JournalConsentModal
        {...defaults}
        statement={backend}
        onAccept={() => grantJournalConsent(backend)}
      />,
      { route: '/emotion-wheel' },
    );
    expect(screen.getByText(backend.statement)).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(backend.statement);
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox', { name: backend.checkboxLabel }));
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() =>
      expect(submission).toEqual({
        submissionId: expect.any(String),
        journalProcessingConsent: true,
        statement: backend.statement,
        consentId: backend.consentId,
        consentVersion: backend.consentVersion,
        contentHash: backend.contentHash,
      }),
    );
  });

  it('dismisses without acceptance and resets the checkbox on reopening or changing documents', async () => {
    const onAccept = vi.fn(async () => undefined);
    const onClose = vi.fn();
    const { rerender } = renderWithProviders(
      <JournalConsentModal {...defaults} onAccept={onAccept} onClose={onClose} />,
      { route: '/emotion-wheel' },
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
    rerender(<JournalConsentModal {...defaults} open={false} />);
    rerender(<JournalConsentModal {...defaults} />);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    await user.click(screen.getByRole('checkbox'));
    rerender(
      <JournalConsentModal
        {...defaults}
        statement={{ ...statement, contentHash: 'updated-hash' }}
      />,
    );
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeDisabled();
  });

  it('preserves custom titles and primary action labels', () => {
    renderWithProviders(
      <JournalConsentModal
        {...defaults}
        title="Review journal consent"
        acceptLabel="Accept and continue"
      />,
      { route: '/entries' },
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Review journal consent');
    expect(screen.getByRole('button', { name: 'Accept and continue' })).toBeDisabled();
  });

  it('keeps loading and errors accessible without inventing legal text', () => {
    const { rerender } = renderWithProviders(
      <JournalConsentModal {...defaults} statement={null} isLoading />,
      { route: '/emotion-wheel' },
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading the journal storage consent...');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeDisabled();
    rerender(
      <JournalConsentModal {...defaults} statement={null} error="Unable to load consent." />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to load consent.');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Unable to load consent.');
  });

  it('retains submission handling', async () => {
    const { rerender } = renderWithProviders(<JournalConsentModal {...defaults} />, {
      route: '/emotion-wheel',
    });
    await userEvent.click(screen.getByRole('checkbox'));
    rerender(<JournalConsentModal {...defaults} isSubmitting />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Saving consent...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeDisabled();
  });
});
