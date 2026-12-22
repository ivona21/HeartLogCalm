import { checkMyAgreements } from '@/features/auth/agreementState';
import { type MyAgreementsStatus } from '@/features/auth/api/agreements.api.ts';
import { AgreementUpdateGate } from '@/features/auth/components/AgreementUpdateGate.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { arc } from 'd3-shape';
import { DEFAULT_WHEEL_DISPLAY_MODE, type WheelDisplayMode } from '@/config/defaults.ts';
import { computeWheelLayout } from '@/features/emotion-wheel/utils/compute-wheel-layout.ts';
import { useCreateEmotionEntry } from '@/features/emotion-wheel/hooks/useCreateEmotionEntry.ts';
import { useWheelMode } from '@/features/emotion-wheel/hooks/useWheelMode.ts';
import { useSaveReminderToast } from '@/features/emotion-wheel/hooks/useSaveReminderToast.ts';
import { useEmotionEntrySummary } from '@/features/emotion-wheel/hooks/useEmotionEntrySummary.ts';
import { useWheelSelectionDecorations } from '@/features/emotion-wheel/hooks/useWheelSelectionDecorations.ts';
import {
  CENTER_RADIUS,
  CORE_INNER,
  CORE_OUTER,
  CORE_TEXT_RADIUS,
  SECONDARY_INNER,
  SECONDARY_OUTER,
  SECONDARY_TEXT_RADIUS,
  TERTIARY_INNER,
  TERTIARY_OUTER,
  TERTIARY_TEXT_RADIUS,
} from '@/features/emotion-wheel/constants/radii.ts';
import { useWheelGestures } from '@/features/emotion-wheel/hooks/useWheelGestures.ts';
import {
  getMidAngle,
  radialTextTransform,
  getReadableWheelTextColor,
  getWheelDisplayColor,
  tintColor,
  toRad,
} from '@/features/emotion-wheel/helpers/helpers.ts';
import { useIsDarkTheme } from '@/shared/hooks/use-theme-mode.ts';
import { useAuth } from '@/features/auth';
import { JOURNAL_DATA_CLEARED_EVENT } from '@/features/auth/journalConsentState.ts';
import { useAuthStore } from '@/features/auth/stores/authStore.ts';
import { AuthPromptModal } from '@/features/emotion-wheel/components/AuthPromptModal.tsx';
import { useEmotions } from '@/features/emotion-wheel/hooks/useEmotions.ts';
import { EmotionWheelCenter } from '@/features/emotion-wheel/components/EmotionWheelCenter.tsx';
import { SaveEmotionModal } from '@/features/emotion-wheel/components/SaveEmotionModal.tsx';
import { JournalConsentModal } from '@/features/emotion-wheel/components/JournalConsentModal.tsx';
import {
  getJournalConsentStatement,
  grantJournalConsent,
} from '@/features/auth/api/journal-consent.api.ts';
import type { JournalConsentStatement } from '@/shared/api/heartlog.generated.ts';
import {
  ALLOW_UNSAVED_ENTRY_NAVIGATION_EVENT,
  EMOTION_ENTRY_DIRTY_EVENT,
} from '@/features/emotion-wheel/unsaved-entry-events.ts';
import { toast } from '@/shared/hooks/use-toast.ts';
import { AUTH_LOGOUT_EVENT } from '@/lib/api-client.ts';
import { isUnauthorizedError } from '@/features/auth/utils/auth-errors.ts';
import { normalizeApiError } from '@/shared/api/api-errors.ts';
import { useGuestEmotionSelectionStore } from '@/features/emotion-wheel/stores/guestEmotionSelectionStore.ts';
import {
  clearLegacyGuestEmotionSelectionStorage,
  clearPendingAuthEmotionSelection,
} from '@/features/emotion-wheel/stores/pendingAuthEmotionSelectionStorage.ts';
import { clearAuthenticatedEntryDraft } from '@/features/emotion-wheel/stores/authenticatedEntryDraftStorage.ts';

interface WheelProps {
  mode?: WheelDisplayMode;
  onSelect?: (emotionIds: string[]) => void;
}

const arcGen = arc();
function selectionOrdersEqual(first: string[], second: string[]): boolean {
  return (
    first.length === second.length && first.every((emotionId, index) => emotionId === second[index])
  );
}

function fillPath(
  innerRadius: number,
  outerRadius: number,
  startDeg: number,
  endDeg: number,
): string {
  return (
    arcGen({
      innerRadius,
      outerRadius,
      startAngle: toRad(startDeg),
      endAngle: toRad(endDeg),
    }) ?? ''
  );
}

export const Wheel = ({ mode = DEFAULT_WHEEL_DISPLAY_MODE, onSelect }: WheelProps) => {
  const {
    selectionOrder: guestSelectionOrder,
    setGuestSelection,
    clearGuestSelection,
  } = useGuestEmotionSelectionStore();
  const {
    selected,
    selectionOrder,
    primaryEmotionKey,
    hovered,
    setHovered,
    handleClick,
    clearSelection,
    showSecondary,
    showTertiary,
    activeCoreId,
    activeSecondaryId,
    activeTertiaryId,
  } = useWheelMode(mode, onSelect, guestSelectionOrder);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [agreementSave, setAgreementSave] = useState<{
    comment: string;
    consentGranted: boolean;
    status: MyAgreementsStatus;
  } | null>(null);
  const saveBusy = useRef(false);
  const agreementAttempt = useRef(0);
  const [agreementCheck, setAgreementCheck] = useState<'checking' | 'error' | undefined>();
  const closeSave = () => {
    agreementAttempt.current += 1;
    setAgreementCheck(undefined);
    setAgreementSave(null);
    setSaveModalOpen(false);
  };
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [consentStatement, setConsentStatement] = useState<JournalConsentStatement | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [interactionCount, setInteractionCount] = useState(0);
  const { authStatus, isAuthenticated, user } = useAuth();
  const authenticatedUserId = user?.id ?? null;
  const { data: emotions = [] } = useEmotions();
  const isDarkTheme = useIsDarkTheme();
  const emotionEntrySummaryQuery = useEmotionEntrySummary(isAuthenticated, user?.email);
  const createEmotionEntryMutation = useCreateEmotionEntry();
  const hasUnsavedEntry = isAuthenticated && (selected.size > 0 || draftComment.trim().length > 0);
  const allowUnsavedNavigationRef = useRef(false);
  const navigationBlocker = useBlocker(() => hasUnsavedEntry && !allowUnsavedNavigationRef.current);
  const wasAuthenticatedRef = useRef(isAuthenticated);
  const authPromptShownRef = useRef(false);
  const skipGuestWriteUntilClearedRef = useRef(false);

  const { viewBox, touchHandlers } = useWheelGestures();

  const wheelLayout = useMemo(() => computeWheelLayout(emotions), [emotions]);
  const wheelEmotionIds = useMemo(() => {
    const ids = new Set<string>();

    wheelLayout.forEach((core) => {
      ids.add(core.id);

      core.children.forEach((secondary) => {
        ids.add(secondary.id);

        secondary.children.forEach((tertiary) => {
          ids.add(tertiary.id);
        });
      });
    });

    return ids;
  }, [wheelLayout]);
  const { ancestorOf, directParentOf, ancestorFillMap, selectedHeartColors, selectedEmotionChips } =
    useWheelSelectionDecorations({
      wheelLayout,
      selected,
      selectionOrder,
      isDarkTheme,
    });

  const handleWheelClick = (id: string) => {
    const isSelectingEmotion = mode === 'full' || id.split('.').length === 3;

    setInteractionCount((count) => count + 1);
    handleClick(id);

    if (
      isSelectingEmotion &&
      !selected.has(id) &&
      authStatus === 'anonymous' &&
      !authPromptShownRef.current
    ) {
      authPromptShownRef.current = true;
      setAuthModalOpen(true);
    }
  };

  const canShowFirstEntryReminder =
    isAuthenticated && emotionEntrySummaryQuery.data?.totalEntries === 0;

  useSaveReminderToast({
    canShowReminder: canShowFirstEntryReminder,
    hasSelection: selected.size > 0,
    blocked: saveModalOpen,
    activityKey: interactionCount,
  });

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent(EMOTION_ENTRY_DIRTY_EVENT, { detail: { hasUnsavedEntry } }),
    );

    return () => {
      window.dispatchEvent(
        new CustomEvent(EMOTION_ENTRY_DIRTY_EVENT, { detail: { hasUnsavedEntry: false } }),
      );
    };
  }, [hasUnsavedEntry]);

  useEffect(() => {
    const allowNavigation = () => {
      allowUnsavedNavigationRef.current = true;
    };

    window.addEventListener(ALLOW_UNSAVED_ENTRY_NAVIGATION_EVENT, allowNavigation);
    return () => window.removeEventListener(ALLOW_UNSAVED_ENTRY_NAVIGATION_EVENT, allowNavigation);
  }, []);

  useEffect(() => {
    clearLegacyGuestEmotionSelectionStorage();
    try {
      window.sessionStorage.removeItem('guest-emotion-selection');
    } catch {
      // Storage may be unavailable in privacy-restricted browser contexts.
    }
  }, []);

  useEffect(() => {
    if (!hasUnsavedEntry) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedEntry]);

  useEffect(() => {
    if (navigationBlocker.state !== 'blocked') return;

    const shouldLeave = window.confirm(
      'You have an unsaved entry. If you leave this page, your selected emotions and text will be lost. Leave anyway?',
    );

    if (shouldLeave) {
      navigationBlocker.proceed();
    } else {
      navigationBlocker.reset();
    }
  }, [navigationBlocker]);

  useEffect(() => {
    if (wasAuthenticatedRef.current && !isAuthenticated) {
      skipGuestWriteUntilClearedRef.current = true;
      clearAuthenticatedEntryDraft(authenticatedUserId);
      clearSelection();
      clearGuestSelection();
      clearPendingAuthEmotionSelection();
      setDraftComment('');
      setSaveModalOpen(false);
      agreementAttempt.current += 1;
      setAgreementCheck(undefined);
      setAgreementSave(null);
      setAuthModalOpen(false);
      authPromptShownRef.current = false;
    }

    wasAuthenticatedRef.current = isAuthenticated;
  }, [authenticatedUserId, clearGuestSelection, clearSelection, isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) return;

    if (skipGuestWriteUntilClearedRef.current) {
      clearGuestSelection();

      if (selectionOrder.length === 0) {
        skipGuestWriteUntilClearedRef.current = false;
      }

      return;
    }

    if (selectionOrder.length > 0) {
      setGuestSelection(selectionOrder);
      return;
    }

    clearGuestSelection();
  }, [clearGuestSelection, isAuthenticated, selectionOrder, setGuestSelection]);

  useEffect(() => {
    if (guestSelectionOrder.length === 0 || wheelEmotionIds.size === 0) return;

    const validSelectionOrder = guestSelectionOrder.filter((emotionId) =>
      wheelEmotionIds.has(emotionId),
    );
    if (isAuthenticated) {
      clearGuestSelection();
    } else if (!selectionOrdersEqual(validSelectionOrder, guestSelectionOrder)) {
      setGuestSelection(validSelectionOrder);
    }
  }, [
    clearGuestSelection,
    guestSelectionOrder,
    isAuthenticated,
    setGuestSelection,
    wheelEmotionIds,
  ]);

  useEffect(() => {
    clearPendingAuthEmotionSelection();
  }, []);

  useEffect(() => {
    const handleLogout = () => {
      clearAuthenticatedEntryDraft(authenticatedUserId);
      clearSelection();
      clearGuestSelection();
      clearPendingAuthEmotionSelection();
      setDraftComment('');
      setSaveModalOpen(false);
      agreementAttempt.current += 1;
      setAgreementCheck(undefined);
      setAgreementSave(null);
      setAuthModalOpen(false);
    };

    window.addEventListener(AUTH_LOGOUT_EVENT, handleLogout);
    window.addEventListener(JOURNAL_DATA_CLEARED_EVENT, handleLogout);

    return () => {
      window.removeEventListener(AUTH_LOGOUT_EVENT, handleLogout);
      window.removeEventListener(JOURNAL_DATA_CLEARED_EVENT, handleLogout);
    };
  }, [authenticatedUserId, clearGuestSelection, clearSelection]);

  const handleSaveConsentRequired = async () => {
    setConsentError(null);
    setConsentModalOpen(true);
    setConsentLoading(true);
    try {
      setConsentStatement(await getJournalConsentStatement());
    } catch {
      setConsentError('Unable to load the consent information. Please try again.');
    } finally {
      setConsentLoading(false);
    }
  };

  const handleSaveEmotionEntry = async (
    comment: string,
    consentAlreadyGranted = false,
    agreementsVerified = false,
  ) => {
    if (
      saveBusy.current ||
      createEmotionEntryMutation.isPending ||
      selectionOrder.length === 0 ||
      !primaryEmotionKey
    ) {
      return;
    }

    if (!isAuthenticated) {
      setSaveModalOpen(false);
      setAuthModalOpen(true);
      return;
    }

    if (!agreementsVerified) {
      if (agreementCheck === 'checking') return;
      const attempt = ++agreementAttempt.current;
      setSaveError(null);
      setDraftComment(comment);
      setAgreementCheck('checking');
      try {
        const status = await checkMyAgreements();
        if (attempt !== agreementAttempt.current) return;
        setAgreementCheck(undefined);
        if (status.terms.actionRequired || status.privacyPolicy.actionRequired) {
          setAgreementSave({ comment, consentGranted: consentAlreadyGranted, status });
          return;
        }
      } catch {
        if (attempt !== agreementAttempt.current) return;
        setAgreementCheck('error');
        setSaveError('We could not check the current agreements. Please try again.');
        return;
      }
    }

    if (!consentAlreadyGranted && user?.journalConsent !== 'granted') {
      await handleSaveConsentRequired();
      return;
    }

    saveBusy.current = true;
    let saved = false;
    try {
      await createEmotionEntryMutation.mutateAsync({
        emotionKeys: selectionOrder,
        primaryEmotionKey,
        comment,
      });
      saved = true;
    } catch (error) {
      const apiError = normalizeApiError(error);

      if (apiError.code === 'agreements_required' || apiError.code === 'legal_content_outdated') {
        setSaveError(
          'The legal requirements changed. Please retry saving to review the current agreements.',
        );
        return;
      }
      if (apiError.code === 'journal_consent_required') {
        await handleSaveConsentRequired();
        return;
      }
      if (isUnauthorizedError(apiError)) {
        setSaveModalOpen(false);
        setAuthModalOpen(true);
        return;
      }

      throw error;
    } finally {
      // Keep a completed draft locked against callbacks queued before the dialog closes.
      if (!saved) saveBusy.current = false;
    }

    setSaveModalOpen(false);
    clearAuthenticatedEntryDraft(authenticatedUserId);
    setDraftComment('');
    clearSelection();
    clearGuestSelection();
    clearPendingAuthEmotionSelection();
    toast({
      description: 'Your emotions have been recorded.',
      duration: 5000,
    });
  };

  const acceptConsentAndSave = async () => {
    if (!consentStatement || !user) return;
    setConsentSubmitting(true);
    setConsentError(null);

    try {
      await grantJournalConsent(consentStatement);
    } catch {
      setConsentError('Unable to save your consent. Please try again.');
      setConsentSubmitting(false);
      return;
    }

    useAuthStore.setState({ user: { ...user, journalConsent: 'granted' } });
    setConsentModalOpen(false);

    try {
      await handleSaveEmotionEntry(draftComment, true);
    } catch {
      toast({
        variant: 'destructive',
        description: 'Your consent was saved, but we could not save the entry. Please try again.',
      });
    } finally {
      setConsentSubmitting(false);
    }
  };

  const segmentOpacity = (id: string) => {
    if (selected.size === 0) return 1;
    if (selected.has(id)) return 1;
    if (directParentOf.has(id)) return 1;
    if (ancestorOf.has(id)) return 0.95;
    return 0.55;
  };

  const segmentFilter = (id: string) => {
    if (selected.has(id)) return 'brightness(1.08)';
    if (id === hovered) return 'brightness(1.06)';
    if (id === activeTertiaryId) return 'brightness(1.1)';
    return 'none';
  };

  return (
    <>
      <svg
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        width="100%"
        height="100%"
        style={{
          display: 'block',
          maxWidth: 820,
          maxHeight: 820,
          margin: '0 auto',
          touchAction: 'none',
        }}
        aria-label="Emotion wheel"
        {...touchHandlers}
      >
        {/* ── CORE ring ── */}
        {wheelLayout.map((core) => (
          <g
            key={core.id}
            style={{ cursor: 'pointer' }}
            onClick={() => handleWheelClick(core.id)}
            onMouseEnter={() => setHovered(core.id)}
            onMouseLeave={() => setHovered(null)}
            aria-label={core.label}
            role="button"
          >
            {(() => {
              const coreFillColor = getWheelDisplayColor(core.color, 'core', isDarkTheme);
              const displayFill = selected.has(core.id)
                ? coreFillColor
                : (ancestorFillMap.get(core.id) ?? coreFillColor);
              const coreTextColor = getReadableWheelTextColor(displayFill, isDarkTheme);

              return (
                <>
                  <path
                    d={fillPath(CORE_INNER, CORE_OUTER, core.startAngle, core.endAngle)}
                    fill={displayFill}
                    stroke="white"
                    strokeWidth="1.5"
                    style={{
                      opacity: segmentOpacity(core.id),
                      filter: segmentFilter(core.id),
                      transition: 'opacity 180ms ease, filter 180ms ease, fill 180ms ease',
                    }}
                  />
                  <text
                    fontSize="18"
                    fontWeight="700"
                    fill={coreTextColor}
                    pointerEvents="none"
                    transform={radialTextTransform(
                      getMidAngle(core.startAngle, core.endAngle),
                      CORE_TEXT_RADIUS,
                    )}
                    textAnchor="middle"
                    dominantBaseline="central"
                    style={{ userSelect: 'none' }}
                  >
                    {core.label}
                  </text>
                </>
              );
            })()}
          </g>
        ))}

        {/* ── SECONDARY ring ── */}
        {showSecondary &&
          wheelLayout
            .filter((core) => mode === 'full' || core.id === activeCoreId)
            .map((core) => {
              const coreFillColor = getWheelDisplayColor(core.color, 'core', isDarkTheme);
              const secondaryFillColor = getWheelDisplayColor(
                tintColor(core.color, 0.38),
                'secondary',
                isDarkTheme,
              );
              return core.children.map((secondary) => {
                const midpointAngle = getMidAngle(secondary.startAngle, secondary.endAngle);
                const displayFill = selected.has(secondary.id)
                  ? coreFillColor
                  : (ancestorFillMap.get(secondary.id) ?? secondaryFillColor);
                const secondaryTextColor = getReadableWheelTextColor(displayFill, isDarkTheme);
                return (
                  <g
                    key={secondary.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => handleWheelClick(secondary.id)}
                    onMouseEnter={() => setHovered(secondary.id)}
                    onMouseLeave={() => setHovered(null)}
                    aria-label={secondary.label}
                    role="button"
                  >
                    <path
                      d={fillPath(
                        SECONDARY_INNER,
                        SECONDARY_OUTER,
                        secondary.startAngle,
                        secondary.endAngle,
                      )}
                      fill={displayFill}
                      stroke="white"
                      strokeWidth="1"
                      style={{
                        opacity: segmentOpacity(secondary.id),
                        filter: segmentFilter(secondary.id),
                        transition: 'opacity 180ms ease, filter 180ms ease, fill 180ms ease',
                      }}
                    />
                    <text
                      fontSize="16"
                      fontWeight="500"
                      fill={secondaryTextColor}
                      pointerEvents="none"
                      transform={radialTextTransform(midpointAngle, SECONDARY_TEXT_RADIUS)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      style={{ userSelect: 'none' }}
                    >
                      {secondary.label}
                    </text>
                  </g>
                );
              });
            })}

        {/* ── TERTIARY ring ── */}
        {showTertiary &&
          wheelLayout.map((core) => {
            const coreFillColor = getWheelDisplayColor(core.color, 'core', isDarkTheme);
            const tertiaryFillColor = getWheelDisplayColor(
              tintColor(core.color, 0.63),
              'tertiary',
              isDarkTheme,
            );
            return core.children
              .filter((secondary) => mode === 'full' || secondary.id === activeSecondaryId)
              .map((secondary) =>
                secondary.children.map((tertiary) => {
                  const midpointAngle = getMidAngle(tertiary.startAngle, tertiary.endAngle);
                  const displayFill = selected.has(tertiary.id) ? coreFillColor : tertiaryFillColor;
                  const tertiaryTextColor = getReadableWheelTextColor(displayFill, isDarkTheme);
                  return (
                    <g
                      key={tertiary.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => handleWheelClick(tertiary.id)}
                      onMouseEnter={() => setHovered(tertiary.id)}
                      onMouseLeave={() => setHovered(null)}
                      aria-label={tertiary.label}
                      role="button"
                    >
                      <path
                        d={fillPath(
                          TERTIARY_INNER,
                          TERTIARY_OUTER,
                          tertiary.startAngle,
                          tertiary.endAngle,
                        )}
                        fill={displayFill}
                        stroke="white"
                        strokeWidth="0.7"
                        style={{
                          opacity: segmentOpacity(tertiary.id),
                          filter: segmentFilter(tertiary.id),
                          transition: 'opacity 180ms ease, filter 180ms ease',
                        }}
                      />
                      <text
                        fontSize="17"
                        fontWeight="400"
                        fill={tertiaryTextColor}
                        pointerEvents="none"
                        transform={radialTextTransform(midpointAngle, TERTIARY_TEXT_RADIUS)}
                        textAnchor="middle"
                        dominantBaseline="central"
                        style={{ userSelect: 'none' }}
                      >
                        {tertiary.label}
                      </text>
                    </g>
                  );
                }),
              );
          })}

        {/* ── Centre ── */}
        <EmotionWheelCenter
          centerRadius={CENTER_RADIUS}
          isAuthenticated={isAuthenticated}
          selectionCount={selected.size}
          selectedColors={selectedHeartColors}
          onHeartClick={() => {
            if (createEmotionEntryMutation.isPending) return;
            saveBusy.current = false;
            setSaveModalOpen(true);
          }}
        />
      </svg>
      <AuthPromptModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <JournalConsentModal
        open={consentModalOpen}
        statement={consentStatement}
        isLoading={consentLoading}
        isSubmitting={consentSubmitting}
        error={consentError}
        onAccept={acceptConsentAndSave}
        onClose={() => setConsentModalOpen(false)}
      />
      {agreementSave && (
        <AgreementUpdateGate
          initialStatus={agreementSave.status}
          onCancel={closeSave}
          onVerified={() => {
            const pending = agreementSave;
            setAgreementSave(null);
            void handleSaveEmotionEntry(pending.comment, pending.consentGranted, true).catch(() => {
              toast({
                variant: 'destructive',
                description: 'Unable to save your entry. Please try again.',
              });
            });
          }}
        />
      )}
      <SaveEmotionModal
        open={saveModalOpen && !agreementSave && !consentModalOpen}
        selectedEmotionChips={selectedEmotionChips}
        isSaving={createEmotionEntryMutation.isPending}
        comment={draftComment}
        onCommentChange={setDraftComment}
        error={saveError}
        agreementCheck={agreementCheck}
        onConfirm={handleSaveEmotionEntry}
        onClose={closeSave}
      />
    </>
  );
};
