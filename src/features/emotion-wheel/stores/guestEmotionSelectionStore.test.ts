import { beforeEach, describe, expect, it } from 'vitest';
import { useGuestEmotionSelectionStore } from './guestEmotionSelectionStore';

describe('guest emotion selection store', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    useGuestEmotionSelectionStore.setState({ selectionOrder: [], updatedAt: null });
  });

  it('keeps selections in memory only', () => {
    useGuestEmotionSelectionStore.getState().setGuestSelection(['joy', 'calm']);
    expect(useGuestEmotionSelectionStore.getState().selectionOrder).toEqual(['joy', 'calm']);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });
});
