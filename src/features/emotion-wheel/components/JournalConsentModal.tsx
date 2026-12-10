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
  title = 'Before you save your first entry',
  acceptLabel = 'Accept and save entry',
}: JournalConsentModalProps) {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!open) setChecked(false);
  }, [open]);

  const label = statement?.checkboxLabel ?? 'I agree that HeartLog may store my journal entries.';

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {statement?.statement ?? 'Loading the journal storage consent...'}
          </DialogDescription>
        </DialogHeader>
        {statement?.explanation ? (
          <p className="text-sm text-muted-foreground">{statement.explanation}</p>
        ) : null}
        {statement?.withdrawal ? (
          <p className="text-sm text-muted-foreground">{statement.withdrawal}</p>
        ) : null}
        <label className="flex items-start gap-3 text-sm">
          <Checkbox
            checked={checked}
            onCheckedChange={(value) => setChecked(value === true)}
            disabled={isLoading || isSubmitting}
          />
          <span>{label}</span>
        </label>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void onAccept()}
            disabled={!checked || isLoading || isSubmitting || !statement}
          >
            {isSubmitting ? 'Saving consent...' : acceptLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
