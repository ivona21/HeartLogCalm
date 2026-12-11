import { useQuery } from '@tanstack/react-query';
import { fetchEmotionEntrySummary } from '@/features/emotion-wheel/api/emotionEntriesApi.ts';
import type { EmotionEntrySummary } from '@/features/emotion-wheel/types/emotion-entry-summary.ts';

export const emotionEntrySummaryQueryKey = ['emotion-entry-summary'] as const;

export function useEmotionEntrySummary(enabled: boolean, userKey?: string) {
  return useQuery<EmotionEntrySummary | null>({
    queryKey: [...emotionEntrySummaryQueryKey, userKey ?? 'anonymous'],
    queryFn: ({ signal }) => fetchEmotionEntrySummary(signal),
    enabled,
  });
}
