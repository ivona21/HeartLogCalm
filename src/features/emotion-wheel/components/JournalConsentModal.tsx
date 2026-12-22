import { AppLink } from '@/components/ui/app-link.tsx';
import { useTranslation } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import type { JournalConsentStatement } from '@/shared/api/heartlog.generated.ts';

interface JournalConsentModalProps {
  open: boolean;
  statement: JournalConsentStatement | null;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  onAccept: () => Promise<void>;
  onClose: () => void;
  title?: string;
  acceptLabel?: string;
}

export function JournalConsentModal({
  open,
  statement,
  isLoading,
  isSubmitting,
  error,
  onAccept,
  onClose,
  title,
  acceptLabel,
}: JournalConsentModalProps) {
  const { translate: t } = useTranslation('common');
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setChecked(false);
  }, [
    open,
    statement?.consentId,
    statement?.consentVersion,
    statement?.contentHash,
    statement?.statement,
    statement?.checkboxLabel,
  ]);

  const fullStatement =
    statement?.statement && statement.statement !== statement.checkboxLabel
      ? statement.statement
      : null;
  const hasLegalDescription = Boolean(fullStatement || statement?.checkboxLabel);
  const hasDescription = hasLegalDescription || !statement || Boolean(error);
  const errorContent = (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        className="max-w-lg"
        {...(!hasDescription ? { 'aria-describedby': undefined } : {})}
      >
        <DialogHeader>
          <DialogTitle>{title ?? t('journalConsent.title')}</DialogTitle>
          {fullStatement ? (
            <DialogDescription>{fullStatement}</DialogDescription>
          ) : !statement && !error ? (
            <DialogDescription role="status">{t('journalConsent.loading')}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="space-y-2">
          {statement?.checkboxLabel ? (
            <label className="flex items-start gap-3 text-sm leading-relaxed">
              <Checkbox
                checked={checked}
                onCheckedChange={(value) => setChecked(value === true)}
                disabled={isLoading || isSubmitting}
                className="mt-1"
              />
              {fullStatement ? (
                <span>{statement.checkboxLabel}</span>
              ) : (
                <DialogDescription asChild className="text-foreground">
                  <span>{statement.checkboxLabel}</span>
                </DialogDescription>
              )}
            </label>
          ) : null}
          {statement?.explanation ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{statement.explanation}</p>
          ) : null}
          {statement?.withdrawal ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{statement.withdrawal}</p>
          ) : null}
          <AppLink
            to="/privacy-policy"
            target="_blank"
            rel="noreferrer"
            className="inline-block text-xs"
          >
            {t('journalConsent.privacyPolicy')}
          </AppLink>
        </div>
        {error ? (
          hasLegalDescription ? (
            errorContent
          ) : (
            <DialogDescription asChild>{errorContent}</DialogDescription>
          )
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t('journalConsent.notNow')}
          </Button>
          <Button
            type="button"
            onClick={() => void onAccept()}
            disabled={!checked || isLoading || isSubmitting || !statement?.checkboxLabel}
          >
            {isSubmitting
              ? t('journalConsent.saving')
              : (acceptLabel ?? t('journalConsent.saveEntry'))}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
