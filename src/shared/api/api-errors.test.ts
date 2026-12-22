import { describe, expect, it } from 'vitest';
import { normalizeApiError } from './api-errors';
import { isUnauthorizedError } from '@/features/auth/utils/auth-errors';

describe('legal API errors', () => {
  it.each(['agreements_required', 'legal_content_outdated', 'journal_consent_required'])(
    'preserves %s separately from authentication errors',
    (code) => {
      for (const error of [
        { status: 403, code, message: 'Review required' },
        { response: { status: 403, errors: null, data: { code, message: 'Review required' } } },
      ]) {
        const normalized = normalizeApiError(error);
        expect(normalized.code).toBe(code);
        expect(normalized.status).toBe(403);
        expect(isUnauthorizedError(normalized)).toBe(false);
      }
    },
  );
  it('retains authentication errors', () => {
    expect(isUnauthorizedError(normalizeApiError({ status: 401 }))).toBe(true);
  });
});
