import { AppLink } from '@/components/ui/app-link.tsx';
import { useState } from 'react';
import { AgreementModal } from './AgreementModal.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';

interface AgreementUpdateModalProps {
  onCancel?: () => void;
  documentsMatch: boolean;
  onReload: () => void;
  isSubmitting: boolean;
  error: string | null;
  onSubmit: (decisions: { terms: boolean; privacyPolicy: boolean }) => void;
}

export function AgreementUpdateModal({
  onCancel,
  documentsMatch,
  onReload,
  isSubmitting,
  error,
  onSubmit,
}: AgreementUpdateModalProps) {
  const [agreed, setAgreed] = useState(false);

  return (
    <AgreementModal
      open
      onOpenChange={
        onCancel
          ? (open) => {
              if (!open && !isSubmitting) onCancel();
            }
          : undefined
      }
      description="We've updated our legal documents. Please review them to continue."
      footer={
        <>
          {onCancel && (
            <Button variant="outline" disabled={isSubmitting} onClick={onCancel}>
              Return to wheel
            </Button>
          )}
          <Button variant="ghost" asChild>
            <AppLink to="/account">Manage account</AppLink>
          </Button>
          <Button
            type="button"
            disabled={isSubmitting || !agreed || !documentsMatch}
            onClick={() => onSubmit({ terms: agreed, privacyPolicy: agreed })}
          >
            {isSubmitting ? 'Saving...' : 'Continue'}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-sm leading-relaxed">
        <label className="flex items-start gap-3">
          <Checkbox
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
            disabled={isSubmitting || !documentsMatch}
            aria-label="I agree to the Terms of Service and acknowledge the Privacy Policy"
            className="mt-1"
          />
          <span>
            I agree to the{' '}
            <AppLink to="/terms" target="_blank" rel="noreferrer" className="underline">
              Terms of Service
            </AppLink>{' '}
            and acknowledge the{' '}
            <AppLink to="/privacy-policy" target="_blank" rel="noreferrer" className="underline">
              Privacy Policy
            </AppLink>
            .
          </span>
        </label>
        {!documentsMatch && (
          <div className="space-y-3">
            <p role="alert">
              The available legal documents do not match the current requirements. Reload to get the
              latest documents before confirming.
            </p>
            <Button variant="outline" onClick={onReload}>
              Reload
            </Button>
          </div>
        )}
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </AgreementModal>
  );
}
