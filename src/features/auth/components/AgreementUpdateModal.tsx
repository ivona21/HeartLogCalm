import { useState } from 'react';
import { AgreementModal } from './AgreementModal.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox.tsx';
import type { MyAgreementsStatus } from '@/features/auth/api/agreements.api.ts';

interface AgreementUpdateModalProps {
  status: MyAgreementsStatus;
  isSubmitting: boolean;
  error: string | null;
  onSubmit: (decisions: { terms: boolean; privacyPolicy: boolean }) => void;
}

export function AgreementUpdateModal({
  status,
  isSubmitting,
  error,
  onSubmit,
}: AgreementUpdateModalProps) {
  const [agreed, setAgreed] = useState(false);

  return (
    <AgreementModal
      open
      description="We've updated our legal documents. Please review them to continue."
      footer={
        <Button
          type="button"
          disabled={isSubmitting || !agreed}
          onClick={() => onSubmit({ terms: agreed, privacyPolicy: agreed })}
        >
          {isSubmitting ? 'Saving...' : 'Continue'}
        </Button>
      }
    >
      <div className="space-y-5 text-sm leading-relaxed">
        <label className="flex items-start gap-3">
          <Checkbox
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
            disabled={isSubmitting}
            aria-label="I agree to the Terms of Service and acknowledge the Privacy Policy"
            className="mt-1"
          />
          <span>
            I agree to the{' '}
            <a href={status.terms.url} target="_blank" rel="noreferrer" className="underline">
              Terms of Service
            </a>{' '}
            and acknowledge the{' '}
            <a
              href={status.privacyPolicy.url}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </AgreementModal>
  );
}
