import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { subscribeToJournalConsentChanges } from '@/features/auth/authSessionCoordinator.ts';
import {
  clearJournalData,
  refreshJournalConsent,
  journalConsentQueryKey,
} from '@/features/auth/journalConsentState.ts';
import { getCurrentUserApi } from '@/features/auth/api/get-current-user.api.ts';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import { AUTH_UNAUTHORIZED_EVENT } from '@/lib/api-client.ts';
import { isUnauthorizedError } from '@/features/auth/utils/auth-errors.ts';
import { toast } from '@/shared/hooks/use-toast.ts';
import { normalizeApiError } from '@/shared/api/api-errors.ts';
import {
  getAuthGeneration,
  invalidateAuthGeneration,
  subscribeToAuthChanges,
} from '@/features/auth/authSessionCoordinator.ts';
import { queryClient } from '@/lib/queryClient.ts';
import { emotionEntriesQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntries.ts';
import { clearPendingAuthEmotionSelection } from '@/features/emotion-wheel/stores/pendingAuthEmotionSelectionStorage.ts';
import { clearAuthenticatedEntryDraft } from '@/features/emotion-wheel/stores/authenticatedEntryDraftStorage.ts';
import { AUTH_LOGOUT_EVENT } from '@/lib/api-client.ts';

export function AuthBootstrap() {
  const consentQueryClient = useQueryClient();
  useEffect(
    () =>
      subscribeToJournalConsentChanges(() => {
        const current = useAuthStore.getState();
        if (!current.session) return;
        if (current.user)
          useAuthStore.setState({ user: { ...current.user, journalConsent: 'unknown' } });
        void clearJournalData(consentQueryClient)
          .then(() => refreshJournalConsent(consentQueryClient))
          .catch(() => {
            void consentQueryClient.invalidateQueries({ queryKey: journalConsentQueryKey });
          });
      }),
    [consentQueryClient],
  );
  const { authStatus, clearAuth, setAuthChecking, session } = useAuthStore();

  useEffect(() => {
    return subscribeToAuthChanges(() => {
      invalidateAuthGeneration();
      clearAuthenticatedEntryDraft(useAuthStore.getState().user?.id);
      useAuthStore.getState().clearAuth();
      queryClient.cancelQueries();
      queryClient.removeQueries({ queryKey: emotionEntriesQueryKey });
      queryClient.removeQueries({ queryKey: ['emotion-entry-summary'] });
      clearPendingAuthEmotionSelection();
      window.dispatchEvent(new CustomEvent(AUTH_LOGOUT_EVENT));
      useAuthStore.setState({ authStatus: 'checking' });
      const requestGeneration = getAuthGeneration();
      getCurrentUserApi()
        .then((user) => {
          if (requestGeneration === getAuthGeneration()) {
            useAuthStore.getState().confirmAuth(user);
          }
        })
        .catch((error: unknown) => {
          if (requestGeneration !== getAuthGeneration()) return;
          const apiError = normalizeApiError(error);
          useAuthStore.getState().clearAuth();
          if (!isUnauthorizedError(apiError)) {
            useAuthStore.getState().setAuthChecking();
          }
        });
    });
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      toast({
        title: 'Session expired',
        description: 'Log in again to keep saving your emotions.',
      });
    };

    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => {
      window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, []);

  useEffect(() => {
    if (authStatus !== 'idle') {
      return;
    }

    if (!session) {
      clearAuth();
      return;
    }

    setAuthChecking();

    const requestGeneration = getAuthGeneration();
    getCurrentUserApi()
      .then((user) => {
        if (requestGeneration !== getAuthGeneration()) return;
        useAuthStore.getState().confirmAuth(user);
      })
      .catch((error: unknown) => {
        const apiError = normalizeApiError(error);

        if (requestGeneration !== getAuthGeneration()) return;
        if (isUnauthorizedError(apiError)) {
          useAuthStore.getState().clearAuth();
          return;
        }

        useAuthStore.getState().confirmAuth();
      });
  }, [authStatus, clearAuth, setAuthChecking, session]);

  return null;
}
