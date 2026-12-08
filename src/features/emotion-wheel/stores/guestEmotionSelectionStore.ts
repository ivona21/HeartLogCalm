import { create } from 'zustand';
import { MAX_SELECTED_EMOTIONS } from '@/features/emotion-wheel/constants/emotion-hierarchy.ts';

interface GuestEmotionSelectionState {
  selectionOrder: string[];
  updatedAt: number | null;
  setGuestSelection: (selectionOrder: string[]) => void;
  clearGuestSelection: () => void;
}

function sanitizeSelectionOrder(selectionOrder: string[]): string[] {
  return Array.from(new Set(selectionOrder.filter(Boolean))).slice(0, MAX_SELECTED_EMOTIONS);
}

function selectionOrdersEqual(first: string[], second: string[]): boolean {
  return (
    first.length === second.length && first.every((emotionId, index) => emotionId === second[index])
  );
}

export const useGuestEmotionSelectionStore = create<GuestEmotionSelectionState>()((set, get) => ({
  selectionOrder: [],
  updatedAt: null,
  setGuestSelection: (selectionOrder) => {
    const sanitizedSelectionOrder = sanitizeSelectionOrder(selectionOrder);
    const currentSelectionOrder = get().selectionOrder;

    if (selectionOrdersEqual(currentSelectionOrder, sanitizedSelectionOrder)) {
      return;
    }

    set({
      selectionOrder: sanitizedSelectionOrder,
      updatedAt: sanitizedSelectionOrder.length > 0 ? Date.now() : null,
    });
  },
  clearGuestSelection: () => {
    const { selectionOrder, updatedAt } = get();

    if (selectionOrder.length === 0 && updatedAt === null) {
      return;
    }

    set({ selectionOrder: [], updatedAt: null });
  },
}));
