import {
  checkMyAgreements,
  useAgreementStatusStore,
  agreementsRequired,
  invalidateAgreementChecks,
  AGREEMENT_INACTIVITY_MS,
} from '@/features/auth/agreementState';
import {
  broadcastAgreementAcceptance,
  subscribeToAgreementAcceptance,
} from '@/features/auth/authSessionCoordinator';
import { AGREEMENTS_REQUIRED_EVENT } from '@/features/auth/agreement-events';
import { Outlet, useLocation } from 'react-router-dom';
import { AppLink } from '@/components/ui/app-link.tsx';
import { Button } from '@/components/ui/button.tsx';
import { legalRelease } from '@/lib/legal.ts';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2Icon } from 'lucide-react';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import { submitMyAgreements, type MyAgreementsStatus } from '@/features/auth/api/agreements.api.ts';
import { AgreementUpdateModal } from './AgreementUpdateModal.tsx';

const ManagedAgreementReview = createContext(false);

// The outer gate owns mandatory review. Inner save/page gates still verify freshly.
export function AgreementUpdateLayout() {
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '').toLowerCase();
  const exempt = ['/privacy-policy', '/terms', '/account'].includes(path);
  const background = ['', '/emotion-wheel', '/entries'].includes(path);
  return (
    <>
      <ManagedAgreementReview.Provider value={!exempt}>
        <Outlet />
      </ManagedAgreementReview.Provider>
      {!exempt && <AgreementUpdateGate key={location.key} background={background} observeEvents />}
    </>
  );
}

export function AgreementUpdateGate({
  children,
  background = false,
  observeEvents = false,
  initialStatus,
  inline = false,
  onVerified,
  onCancel,
}: {
  children?: ReactNode;
  background?: boolean;
  observeEvents?: boolean;
  initialStatus?: MyAgreementsStatus;
  inline?: boolean;
  onVerified?: () => void;
  onCancel?: () => void;
}) {
  const reviewManaged = useContext(ManagedAgreementReview);
  const authStatus = useAuthStore((state) => state.authStatus);
  const userId = useAuthStore((state) => state.user?.id ?? state.session?.email);
  const [retry, setRetry] = useState(0);
  const known = useAgreementStatusStore.getState();
  const initial =
    initialStatus ??
    (observeEvents && known.owner === userId && agreementsRequired(known.status)
      ? known.status
      : null);
  const [storedStatus, setStatus] = useState<MyAgreementsStatus | null>(initial);
  const [statusOwner, setStatusOwner] = useState<typeof userId>(initial ? userId : undefined);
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

    if (initialStatus) return;

    let cancelled = false;
    if (!background && !(observeEvents && agreementsRequired(storedStatus))) setStatus(null);
    setError(null);
    void checkMyAgreements()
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
  }, [authStatus, userId, retry, initialStatus, background]);

  useEffect(
    () =>
      useAgreementStatusStore.subscribe((next, previous) => {
        if (next.revision !== previous.revision && next.owner === userId) {
          setStatusOwner(userId);
          setStatus(next.status);
          setError(
            next.failed ? 'We could not check the current agreements. Please try again.' : null,
          );
        }
      }),
    [userId],
  );

  useEffect(() => {
    if (!observeEvents || authStatus !== 'authenticated') return;
    let lastActivity = Date.now();
    const recheck = (passive = false) => {
      void checkMyAgreements(passive).catch(() => undefined);
    };
    const focus = () => {
      if (document.visibilityState !== 'hidden') recheck(true);
    };
    const online = () => recheck();
    const activity = () => {
      const now = Date.now();
      if (now - lastActivity >= AGREEMENT_INACTIVITY_MS) recheck(true);
      lastActivity = now;
    };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    window.addEventListener('online', online);
    window.addEventListener(AGREEMENTS_REQUIRED_EVENT, online);
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('pointermove', activity, { passive: true });
    window.addEventListener('scroll', activity, { passive: true });
    window.addEventListener('keydown', activity);
    const unsubscribe = subscribeToAgreementAcceptance(() => {
      invalidateAgreementChecks();
      recheck();
    });
    return () => {
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
      window.removeEventListener('online', online);
      window.removeEventListener(AGREEMENTS_REQUIRED_EVENT, online);
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('pointermove', activity);
      window.removeEventListener('scroll', activity);
      window.removeEventListener('keydown', activity);
      unsubscribe();
    };
  }, [observeEvents, authStatus, userId]);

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
  if (background && !status) return null;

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

  if (reviewManaged) return null;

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
      broadcastAgreementAcceptance();
      invalidateAgreementChecks();
      const refreshed = await checkMyAgreements();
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
