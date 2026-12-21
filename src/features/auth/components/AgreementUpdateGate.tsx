import { Outlet, useLocation } from 'react-router-dom';
import { AppLink } from '@/components/ui/app-link.tsx';
import { Button } from '@/components/ui/button.tsx';
import { legalRelease } from '@/lib/legal.ts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2Icon } from 'lucide-react';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import {
  getMyAgreements,
  submitMyAgreements,
  type MyAgreementsStatus,
} from '@/features/auth/api/agreements.api.ts';
import { AgreementModal } from './AgreementModal.tsx';
import { AgreementUpdateModal } from './AgreementUpdateModal.tsx';

// Mount a fresh check on navigation, including return trips from exempt routes.
export function AgreementUpdateLayout() {
  const location = useLocation();
  const exempt = [
    '',
    '/emotion-wheel',
    '/entries',
    '/privacy-policy',
    '/terms',
    '/account',
  ].includes(location.pathname.replace(/\/+$/, '').toLowerCase());
  return (
    <>
      <Outlet />
      {!exempt && <AgreementUpdateGate key={location.key} />}
    </>
  );
}

export function AgreementUpdateGate({
  children,
  inline = false,
  onVerified,
  onCancel,
}: {
  children?: ReactNode;
  inline?: boolean;
  onVerified?: () => void;
  onCancel?: () => void;
}) {
  const authStatus = useAuthStore((state) => state.authStatus);
  const userId = useAuthStore((state) => state.user?.id ?? state.session?.email);
  const [retry, setRetry] = useState(0);
  const [storedStatus, setStatus] = useState<MyAgreementsStatus | null>(null);
  const [statusOwner, setStatusOwner] = useState<typeof userId>();
  const status = statusOwner === userId ? storedStatus : null;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitting = useRef(false);
  const notified = useRef(false);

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
          setStatusOwner(userId);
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

  useEffect(() => {
    if (
      authStatus === 'authenticated' &&
      status &&
      !status.terms.actionRequired &&
      !status.privacyPolicy.actionRequired
    ) {
      if (!notified.current) {
        notified.current = true;
        onVerified?.();
      }
    }
  }, [authStatus, status, onVerified]);

  if (authStatus !== 'authenticated') return null;

  if (!status && authStatus === 'authenticated' && onCancel) {
    return (
      <AgreementModal
        open
        title="Check agreements before saving"
        description="We need to verify the current agreements before saving your entry."
        onOpenChange={(open) => {
          if (!open) onCancel();
        }}
        footer={
          <>
            <Button variant="outline" onClick={onCancel}>
              Return to wheel
            </Button>
            {error && (
              <Button
                onClick={() => {
                  setError(null);
                  setRetry((value) => value + 1);
                }}
              >
                Retry
              </Button>
            )}
          </>
        }
      >
        {error ? <p role="alert">{error}</p> : <p role="status">Checking agreements...</p>}
        <AppLink to="/account">Manage account</AppLink>
      </AgreementModal>
    );
  }

  if (!status)
    return authStatus === 'authenticated' ? (
      <div
        role={inline ? undefined : 'dialog'}
        aria-modal={inline ? undefined : true}
        aria-label="Review current agreements"
        className={
          inline
            ? 'space-y-5 py-8'
            : 'fixed inset-0 z-[100] flex items-center justify-center bg-background/95'
        }
      >
        <div className="space-y-5">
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
          {onCancel && (
            <Button variant="outline" onClick={onCancel}>
              Return to wheel
            </Button>
          )}
          <Button variant="ghost" asChild>
            <AppLink to="/account">Manage account</AppLink>
          </Button>
        </div>
      </div>
    ) : null;
  if (!status.terms.actionRequired && !status.privacyPolicy.actionRequired) return <>{children}</>;

  const documentsMatch =
    status.terms.version === legalRelease.items.terms.version &&
    status.terms.contentHash === legalRelease.items.terms.sha256 &&
    status.privacyPolicy.version === legalRelease.items.privacy.version &&
    status.privacyPolicy.contentHash === legalRelease.items.privacy.sha256;

  const submit = async (decisions: { terms: boolean; privacyPolicy: boolean }) => {
    if (!documentsMatch || submitting.current) return;
    submitting.current = true;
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
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return authStatus === 'authenticated' ? (
    <AgreementUpdateModal
      key={`${userId}:${status.terms.version}:${status.terms.contentHash}:${status.privacyPolicy.version}:${status.privacyPolicy.contentHash}:${status.terms.actionRequired}:${status.privacyPolicy.actionRequired}`}
      onCancel={onCancel}
      documentsMatch={documentsMatch}
      onReload={() => window.location.reload()}
      isSubmitting={isSubmitting}
      error={error}
      onSubmit={submit}
    />
  ) : null;
}
