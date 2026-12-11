import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, LockKeyholeIcon } from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from '@/components/ui/card.tsx';
import { Button } from '@/components/ui/button.tsx';
import { AppLink } from '@/components/ui/app-link.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { Alert, AlertDescription } from '@/components/ui/alert.tsx';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog.tsx';
import { JournalConsentModal } from '@/features/emotion-wheel/components/JournalConsentModal.tsx';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import {
  getJournalConsentStatement,
  grantJournalConsent,
  withdrawJournalConsent,
} from '@/features/auth/api/journal-consent.api.ts';
import {
  clearJournalData,
  refreshJournalConsent,
  journalConsentQueryKey,
} from '@/features/auth/journalConsentState.ts';
import { broadcastJournalConsentChange } from '@/features/auth/authSessionCoordinator.ts';
import { useTranslation } from '@/lib/i18n';
import { toast } from '@/shared/hooks/use-toast.ts';
import { useDelayedPendingMessage } from '@/shared/hooks/use-delayed-pending-message.ts';
import type { JournalConsentStatement } from '@/shared/api/heartlog.generated.ts';
import { emotionEntriesQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntries.ts';
import { emotionEntrySummaryQueryKey } from '@/features/emotion-wheel/hooks/useEmotionEntrySummary.ts';

export function EntryPrivacyCard() {
  const { translate: t } = useTranslation('common');
  const client = useQueryClient();
  const userKey = useAuthStore((state) => state.user?.id ?? state.user?.email);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [statement, setStatement] = useState<JournalConsentStatement | null>(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const busy = useRef(false);
  const operationOwner = useRef<string | undefined>();
  const ownsOperation = () => {
    const current = useAuthStore.getState().user;
    return operationOwner.current === (current?.id ?? current?.email);
  };
  const statusQuery = useQuery({
    queryKey: [...journalConsentQueryKey, userKey],
    queryFn: ({ signal }) => refreshJournalConsent(client, signal),
    enabled: Boolean(userKey),
    staleTime: 0,
    retry: false,
  });
  const withdraw = useMutation({
    mutationFn: async () => {
      operationOwner.current = userKey;
      await withdrawJournalConsent();
    },
    onSuccess: async () => {
      if (!ownsOperation()) return;
      // The generated endpoint confirms completion with 204, with no pending-deletion response.
      const current = useAuthStore.getState().user;
      if (current) useAuthStore.setState({ user: { ...current, journalConsent: 'unknown' } });
      await clearJournalData(client);
      broadcastJournalConsentChange();
      setWithdrawOpen(false);
      toast({ description: t('account.privacy.success') });
      await client.invalidateQueries({ queryKey: journalConsentQueryKey });
    },
    onError: async () => {
      if (!ownsOperation()) return;
      setWithdrawError(t('account.privacy.withdrawError'));
      // A failed response may have arrived after the server committed the withdrawal.
      await clearJournalData(client);
      broadcastJournalConsentChange();
      await client.invalidateQueries({ queryKey: journalConsentQueryKey });
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  const grant = useMutation({
    mutationFn: async () => {
      operationOwner.current = userKey;
      if (statement) await grantJournalConsent(statement);
    },
    onSuccess: async () => {
      if (!ownsOperation()) return;
      setReviewOpen(false);
      broadcastJournalConsentChange();
      await client.invalidateQueries({ queryKey: journalConsentQueryKey });
      await client.invalidateQueries({ queryKey: emotionEntriesQueryKey });
      await client.invalidateQueries({ queryKey: emotionEntrySummaryQueryKey });
    },
    onError: () => setReviewError(t('account.privacy.consentError')),
    onSettled: () => {
      busy.current = false;
    },
  });
  const pendingMessage = useDelayedPendingMessage(
    withdraw.isPending,
    t('account.privacy.withdrawing'),
  );
  const review = async () => {
    setStatement(null);
    setReviewError(null);
    setReviewOpen(true);
    setStatementLoading(true);
    try {
      setStatement(await getJournalConsentStatement());
    } catch {
      setReviewError(t('account.privacy.statementError'));
    } finally {
      setStatementLoading(false);
    }
  };
  const active = statusQuery.data?.journalConsent === 'granted';
  const inactive =
    statusQuery.data?.journalConsent === 'notGranted' ||
    statusQuery.data?.journalConsent === 'withdrawn';

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-primary">
              <LockKeyholeIcon className="h-5 w-5" />
            </div>
            <CardTitle>{t('account.privacy.title')}</CardTitle>
          </div>
          <CardDescription>{t('account.privacy.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <AppLink to="/privacy-policy" target="_blank" rel="noreferrer">
            {t('account.privacy.policy')}
          </AppLink>
          <Separator />
          {statusQuery.isPending || statusQuery.isFetching ? (
            <div role="status" aria-label={t('status.loading')}>
              <Loader2Icon className="h-5 w-5 animate-spin" />
            </div>
          ) : statusQuery.isError ? (
            <Alert variant="destructive">
              <AlertDescription>
                {t('account.privacy.statusError')}{' '}
                <Button variant="outline" onClick={() => void statusQuery.refetch()}>
                  {t('account.privacy.retry')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  active
                    ? 'account.privacy.withdrawExplanation'
                    : inactive
                      ? 'account.privacy.inactive'
                      : 'account.privacy.reviewRequired',
                )}
              </p>
              <Button
                variant="outline"
                onClick={
                  active
                    ? () => {
                        setWithdrawError(null);
                        setWithdrawOpen(true);
                      }
                    : () => void review()
                }
              >
                {t(active ? 'account.privacy.withdraw' : 'account.privacy.review')}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
      <AlertDialog
        open={withdrawOpen}
        onOpenChange={(open) => {
          if (!withdraw.isPending) setWithdrawOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('account.privacy.dialogTitle')}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>{t('account.privacy.dialogWarning')}</p>
                <p>{t('account.privacy.dialogExplanation')}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {withdrawError ? (
            <Alert variant="destructive">
              <AlertDescription>{withdrawError}</AlertDescription>
            </Alert>
          ) : null}
          {pendingMessage ? (
            <p role="status" className="text-sm text-muted-foreground">
              {pendingMessage}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={withdraw.isPending}>
              {t('action.cancel')}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              className="whitespace-normal"
              disabled={withdraw.isPending}
              onClick={() => {
                if (busy.current) return;
                busy.current = true;
                withdraw.mutate();
              }}
            >
              {withdraw.isPending ? (
                <>
                  <Loader2Icon className="h-4 w-4 animate-spin" />
                  {t('account.privacy.withdrawing')}
                </>
              ) : (
                t('account.privacy.confirm')
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <JournalConsentModal
        open={reviewOpen}
        title={t('account.privacy.review')}
        acceptLabel={t('action.continue')}
        statement={statement}
        isLoading={statementLoading}
        isSubmitting={grant.isPending}
        error={reviewError}
        onClose={() => {
          if (!grant.isPending) setReviewOpen(false);
        }}
        onAccept={async () => {
          if (!statement || busy.current) return;
          busy.current = true;
          await grant.mutateAsync().catch(() => undefined);
        }}
      />
    </>
  );
}
