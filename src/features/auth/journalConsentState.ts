import type { QueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import { getCurrentUserApi } from '@/features/auth/api/get-current-user.api.ts';
import { emotionEntriesQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntries.ts';
import { emotionEntrySummaryQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntrySummary.ts';
import { clearAuthenticatedEntryDraft } from '@/features/emotion-wheel/stores/authenticatedEntryDraftStorage.ts';
import {
  clearPendingAuthEmotionSelection,
  clearLegacyGuestEmotionSelectionStorage,
} from '@/features/emotion-wheel/stores/pendingAuthEmotionSelectionStorage.ts';
import { useGuestEmotionSelectionStore } from '@/features/emotion-wheel/stores/guestEmotionSelectionStore.ts';

export const journalConsentQueryKey = ['journal-consent-status'] as const;
export const JOURNAL_DATA_CLEARED_EVENT = 'heartlog:journal-data-cleared';

export async function clearJournalData(client: QueryClient): Promise<void> {
  const user = useAuthStore.getState().user;
  await Promise.all([
    client.cancelQueries({ queryKey: emotionEntriesQueryKey }),
    client.cancelQueries({ queryKey: emotionEntrySummaryQueryKey }),
    client.cancelQueries({ queryKey: journalConsentQueryKey }),
  ]);
  client.removeQueries({ queryKey: emotionEntriesQueryKey });
  client.removeQueries({ queryKey: emotionEntrySummaryQueryKey });
  clearAuthenticatedEntryDraft(user?.id);
  clearPendingAuthEmotionSelection();
  clearLegacyGuestEmotionSelectionStorage();
  useGuestEmotionSelectionStore.getState().clearGuestSelection();
  try {
    window.sessionStorage.removeItem('guest-emotion-selection');
  } catch {
    /* Storage may be unavailable. */
  }
  window.dispatchEvent(new Event(JOURNAL_DATA_CLEARED_EVENT));
}

export async function refreshJournalConsent(client: QueryClient, signal?: AbortSignal) {
  const session = useAuthStore.getState().session;
  const user = await getCurrentUserApi(undefined, signal);
  signal?.throwIfAborted();
  if (session !== useAuthStore.getState().session) throw new Error('The account session changed.');
  useAuthStore.setState({ user });
  client.setQueryData([...journalConsentQueryKey, user.id ?? user.email], user);
  return user;
}
