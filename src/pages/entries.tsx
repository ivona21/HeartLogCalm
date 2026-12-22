import { format, isValid, parseISO } from 'date-fns';
import { AlertCircleIcon, BookOpenIcon, EllipsisVerticalIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { useAuth } from '@/features/auth';
import { useEmotionEntries } from '@/features/emotion-wheel/hooks/useEmotionEntries.ts';
import { useDeleteEmotionEntry } from '@/features/emotion-wheel/hooks/useDeleteEmotionEntry.ts';
import { DeleteEmotionEntryDialog } from '@/features/emotion-wheel/components/DeleteEmotionEntryDialog.tsx';
import { useDelayedPendingMessage } from '@/shared/hooks/use-delayed-pending-message.ts';
import { useEmotions } from '@/features/emotion-wheel/hooks/useEmotions.ts';
import type { BackendCoreEmotion } from '@/features/emotion-wheel/types/backend-emotion.ts';
import type { EmotionEntry } from '@/features/emotion-wheel/types/emotion-entry.ts';
import { toast } from '@/shared/hooks/use-toast.ts';
import { normalizeApiError } from '@/shared/api/api-errors.ts';
import { JournalConsentModal } from '@/features/emotion-wheel/components/JournalConsentModal.tsx';
import {
  getJournalConsentStatement,
  grantJournalConsent,
} from '@/features/auth/api/journal-consent.api.ts';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import type { JournalConsentStatement } from '@/shared/api/heartlog.generated.ts';

type EmotionDisplay = {
  label: string;
  color?: string;
};

type GroupedEntries = {
  dateKey: string;
  dateLabel: string;
  entries: EmotionEntry[];
};

function parseEntryDate(value: string): Date {
  const date = parseISO(value);
  return isValid(date) ? date : new Date(value);
}

function getEntryDate(entry: EmotionEntry): Date {
  return parseEntryDate(entry.occurredAt || entry.createdAt || new Date().toISOString());
}

function buildEmotionMap(emotions: BackendCoreEmotion[]): Map<string, EmotionDisplay> {
  const emotionMap = new Map<string, EmotionDisplay>();

  emotions.forEach((core) => {
    emotionMap.set(core.id, { label: core.label, color: core.color });

    core.children.forEach((secondary) => {
      emotionMap.set(secondary.id, { label: secondary.label, color: core.color });

      secondary.children.forEach((tertiary) => {
        emotionMap.set(tertiary.id, { label: tertiary.label, color: core.color });
      });
    });
  });

  return emotionMap;
}

function groupEntriesByDate(entries: EmotionEntry[]): GroupedEntries[] {
  const groups = new Map<string, GroupedEntries>();

  entries.forEach((entry) => {
    const date = getEntryDate(entry);
    const dateKey = format(date, 'yyyy-MM-dd');

    if (!groups.has(dateKey)) {
      groups.set(dateKey, {
        dateKey,
        dateLabel: format(date, 'EEEE, MMMM d, yyyy'),
        entries: [],
      });
    }

    groups.get(dateKey)?.entries.push(entry);
  });

  return Array.from(groups.values());
}

function LoadingEntries() {
  return (
    <div className="space-y-6">
      {[0, 1].map((groupIndex) => (
        <section key={groupIndex} className="space-y-3">
          <Skeleton className="h-5 w-56" />
          <div className="space-y-3">
            {[0, 1].map((entryIndex) => (
              <Card key={entryIndex}>
                <CardHeader className="space-y-3">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-5 w-48" />
                </CardHeader>
                <CardContent className="space-y-3">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-4/5" />
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function EmptyEntries() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[calc(100vh-14rem)] items-center justify-center">
      <div className="max-w-md text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary">
          <BookOpenIcon className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">No entries yet</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Save your first emotion check-in and it will appear here.
        </p>
        <Button className="mt-5" onClick={() => navigate('/emotion-wheel')}>
          Open Emotion Wheel
        </Button>
      </div>
    </div>
  );
}

function EmotionChip({
  emotion,
  emotionMap,
}: {
  emotion: EmotionEntry['selectedEmotions'][number];
  emotionMap: Map<string, EmotionDisplay>;
}) {
  const display = emotionMap.get(emotion.emotionKey);
  const label = display?.label ?? emotion.emotionKey;

  return (
    <span
      className="inline-flex min-h-6 items-center rounded-full border px-2.5 text-xs font-semibold leading-none shadow-[inset_0_1px_0_hsl(var(--color-white)/0.55)]"
      style={{
        backgroundColor: display?.color ? `${display.color}24` : undefined,
        borderColor: display?.color ? `${display.color}55` : undefined,
        color: display?.color ?? undefined,
      }}
    >
      {label}
    </span>
  );
}

function EntryCard({
  entry,
  emotionMap,
  onDelete,
}: {
  entry: EmotionEntry;
  emotionMap: Map<string, EmotionDisplay>;
  onDelete: (entry: EmotionEntry) => void;
}) {
  const entryDate = getEntryDate(entry);
  const primaryEmotion = entry.selectedEmotions.find((emotion) => emotion.isPrimary);
  const primaryLabel = primaryEmotion
    ? (emotionMap.get(primaryEmotion.emotionKey)?.label ?? primaryEmotion.emotionKey)
    : null;
  const comment = entry.comment?.trim();

  return (
    <Card className="overflow-hidden bg-card/80">
      <CardHeader className="relative border-b border-border/70 bg-muted/15 p-4 sm:flex-row sm:items-start sm:justify-between sm:space-y-0">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">{format(entryDate, 'h:mm a')}</p>
          {primaryLabel ? (
            <p className="text-xs font-medium text-muted-foreground">Primary: {primaryLabel}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 pr-12 sm:ml-auto sm:justify-end sm:self-center">
          {entry.selectedEmotions.map((emotion) => (
            <EmotionChip
              key={`${entry.id}-${emotion.emotionKey}`}
              emotion={emotion}
              emotionMap={emotionMap}
            />
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="no-default-hover-elevate no-default-active-elevate absolute right-4 top-4"
              aria-label="Open entry actions"
            >
              <EllipsisVerticalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => onDelete(entry)}
            >
              <Trash2Icon className="text-destructive" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CardHeader>
      <CardContent className="p-4">
        {comment ? (
          <p className="whitespace-pre-wrap text-sm leading-7 text-foreground">{comment}</p>
        ) : (
          <p className="text-sm italic text-muted-foreground">No written note.</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function EntriesPage() {
  const { user, session } = useAuth();
  const [entryToDelete, setEntryToDelete] = useState<EmotionEntry | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentStatement, setConsentStatement] = useState<JournalConsentStatement | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const deleteEntryMutation = useDeleteEmotionEntry();
  const userKey = user?.id ?? user?.email ?? session?.email;
  const entriesQuery = useEmotionEntries(Boolean(userKey), userKey);
  const emotionsQuery = useEmotions();
  const reviewConsent = async () => {
    setConsentOpen(true);
    setConsentStatement(null);
    setConsentError(null);
    setConsentLoading(true);
    try {
      setConsentStatement(await getJournalConsentStatement());
    } catch {
      setConsentError(
        'Unable to load the consent information. Please close this dialog and try again.',
      );
    } finally {
      setConsentLoading(false);
    }
  };
  const acceptConsent = async () => {
    if (!consentStatement || consentSubmitting) return;
    setConsentSubmitting(true);
    setConsentError(null);
    try {
      await grantJournalConsent(consentStatement);
    } catch {
      setConsentError('Unable to save your consent. Please try again.');
      setConsentSubmitting(false);
      return;
    }
    const currentUser = useAuthStore.getState().user;
    if (currentUser && currentUser.id === user?.id && currentUser.email === user?.email) {
      useAuthStore.setState({ user: { ...currentUser, journalConsent: 'granted' } });
    }
    setConsentOpen(false);
    setConsentSubmitting(false);
    await entriesQuery.refetch();
  };
  const patienceMessage = useDelayedPendingMessage(
    entriesQuery.isLoading,
    'Your entries are taking a little longer than usual to load. Thank you for your patience.',
  );

  const emotionMap = useMemo(() => buildEmotionMap(emotionsQuery.data ?? []), [emotionsQuery.data]);
  const groupedEntries = useMemo(
    () => groupEntriesByDate(entriesQuery.data ?? []),
    [entriesQuery.data],
  );

  const handleDeleteEntry = () => {
    if (!entryToDelete) return;

    deleteEntryMutation.mutate(entryToDelete.id, {
      onSuccess: () => {
        setEntryToDelete(null);
        toast({
          variant: 'info',
          description: 'Entry deleted successfully.',
        });
      },
      onError: () => {
        toast({
          variant: 'destructive',
          description: 'Unable to delete this entry. Please try again.',
        });
      },
    });
  };

  if (entriesQuery.isLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Entries</h1>
          <p className="mt-2 text-sm text-muted-foreground">Your reflections, newest first.</p>
        </div>
        {patienceMessage ? (
          <p className="text-sm text-muted-foreground" role="status">
            {patienceMessage}
          </p>
        ) : null}
        <LoadingEntries />
      </div>
    );
  }

  if (entriesQuery.isError) {
    const consentRequired =
      normalizeApiError(entriesQuery.error).code === 'journal_consent_required';
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6">
        {!consentRequired && (
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Entries</h1>
            <p className="mt-2 text-sm text-muted-foreground">Your reflections, newest first.</p>
          </div>
        )}
        {consentRequired ? (
          <p className="mt-6">
            Your consent is needed to view and save entries.{' '}
            <button
              type="button"
              className="text-link underline-offset-4 hover:text-link-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => void reviewConsent()}
            >
              Review consent
            </button>
          </p>
        ) : (
          <Alert variant="destructive">
            <AlertCircleIcon className="h-4 w-4" />
            <AlertTitle>Unable to load entries</AlertTitle>
            <AlertDescription>Please try again in a moment.</AlertDescription>
            <Button
              variant="outline"
              onClick={() => {
                const code = normalizeApiError(entriesQuery.error).code;
                if (code === 'agreements_required' || code === 'legal_content_outdated')
                  window.location.reload();
                else void entriesQuery.refetch();
              }}
            >
              Retry
            </Button>
          </Alert>
        )}
        <JournalConsentModal
          open={consentOpen}
          statement={consentStatement}
          isLoading={consentLoading}
          isSubmitting={consentSubmitting}
          error={consentError}
          onAccept={acceptConsent}
          onClose={() => {
            if (!consentSubmitting) setConsentOpen(false);
          }}
          title="Review journal consent"
          acceptLabel="Accept and continue"
        />
      </div>
    );
  }

  if (groupedEntries.length === 0) {
    return <EmptyEntries />;
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Entries</h1>
        <p className="mt-2 text-sm text-muted-foreground">Your reflections, newest first.</p>
      </div>

      <div className="space-y-8">
        {groupedEntries.map((group) => (
          <section key={group.dateKey} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {group.dateLabel}
            </h2>
            <div className="space-y-3">
              {group.entries.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  emotionMap={emotionMap}
                  onDelete={setEntryToDelete}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <DeleteEmotionEntryDialog
        open={entryToDelete !== null}
        isDeleting={deleteEntryMutation.isPending}
        onOpenChange={(open) => {
          if (!open && !deleteEntryMutation.isPending) {
            setEntryToDelete(null);
          }
        }}
        onConfirmDelete={handleDeleteEntry}
      />
    </div>
  );
}
