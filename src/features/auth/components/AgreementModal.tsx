import type { ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.tsx';

export function AgreementModal({
  open,
  title,
  description,
  children,
  footer,
  onOpenChange,
}: {
  open: boolean;
  title?: string;
  description?: string;
  children: ReactNode;
  footer: ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto"
        onPointerDownOutside={onOpenChange ? undefined : (event) => event.preventDefault()}
        onEscapeKeyDown={onOpenChange ? undefined : (event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className={title ? undefined : 'sr-only'}>
            {title ?? 'Review updated agreements'}
          </DialogTitle>
          <DialogDescription>
            {description ?? 'Please review the documents and confirm before continuing.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 text-sm leading-relaxed">{children}</div>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
