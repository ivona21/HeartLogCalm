import { beforeEach, describe, expect, it } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@/test/render';
import { AuthPromptModal } from './AuthPromptModal';

describe('AuthPromptModal', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('does not persist guest selections when continuing to registration', async () => {
    const user = userEvent.setup();

    renderWithProviders(<AuthPromptModal open onClose={() => undefined} />, {
      route: '/emotion-wheel',
    });

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(localStorage.length).toBe(0);
  });
});
