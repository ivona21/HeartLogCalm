import { useEffect, useState } from 'react';
import { Loader2Icon } from 'lucide-react';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import {
  getMyAgreements,
  submitMyAgreements,
  type MyAgreementsStatus,
} from '@/features/auth/api/agreements.api.ts';
import { AgreementUpdateModal } from './AgreementUpdateModal.tsx';

export function AgreementUpdateGate() {
  const authStatus = useAuthStore((state) => state.authStatus);
  const userId = useAuthStore((state) => state.user?.id ?? state.session?.email);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<MyAgreementsStatus | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      setStatus(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setStatus(null);
    setError(null);
    void getMyAgreements()
      .then((nextStatus) => {
        if (!cancelled) {
          setError(null);
          setStatus(nextStatus);
        }
      })
      .catch(() => {
        if (!cancelled) setError('We could not check the current agreements. Please try again.');
      });

    return () => {
      cancelled = true;
    };
  }, [authStatus, userId, retry]);

  if (!status)
    return authStatus === 'authenticated' ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Review current agreements"
        className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95"
      >
        {error ? (
          <div>
            <p role="alert">{error}</p>
            <button
              onClick={() => {
                setError(null);
                setRetry((value) => value + 1);
              }}
            >
              Retry
            </button>
          </div>
        ) : (
          <div role="status" aria-label="Loading">
            <Loader2Icon className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
          </div>
        )}
      </div>
    ) : null;
  if (!status.terms.actionRequired && !status.privacyPolicy.actionRequired) return null;

  const submit = async (decisions: { terms: boolean; privacyPolicy: boolean }) => {
    setIsSubmitting(true);
    setError(null);
    try {
      const items = [];
      if (status.terms.actionRequired && decisions.terms)
        items.push({
          key: 'terms',
          version: status.terms.version,
          contentHash: status.terms.contentHash,
        });
      if (status.privacyPolicy.actionRequired && decisions.privacyPolicy)
        items.push({
          key: 'privacyPolicy',
          version: status.privacyPolicy.version,
          contentHash: status.privacyPolicy.contentHash,
        });
      await submitMyAgreements(items);
      const refreshed = await getMyAgreements();
      setStatus(refreshed);
      if (refreshed.terms.actionRequired || refreshed.privacyPolicy.actionRequired) {
        setError(
          'The current documents still require confirmation. Please review them and try again.',
        );
      }
    } catch {
      setError('We could not save your agreement choices. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return authStatus === 'authenticated' ? (
    <AgreementUpdateModal
      key={`${userId}:${status.terms.version}:${status.terms.contentHash}:${status.privacyPolicy.version}:${status.privacyPolicy.contentHash}:${status.terms.actionRequired}:${status.privacyPolicy.actionRequired}`}
      status={status}
      isSubmitting={isSubmitting}
      error={error}
      onSubmit={submit}
    />
  ) : null;
}
