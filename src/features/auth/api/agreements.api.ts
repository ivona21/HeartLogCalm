import { apiClient } from '@/lib/api-client.ts';

export interface AgreementStatusItem {
  actionRequired: boolean;
  version: string;
  contentHash: string;
  url: string;
}

export interface MyAgreementsStatus {
  terms: AgreementStatusItem;
  privacyPolicy: AgreementStatusItem;
}

function normalizeItem(value: unknown): AgreementStatusItem {
  if (!value || typeof value !== 'object') {
    throw new Error('Missing agreement status.');
  }

  const item = value as Partial<AgreementStatusItem> & { sha256?: unknown };
  if (typeof item.actionRequired !== 'boolean') throw new Error('Invalid agreement status.');
  if (
    typeof item.version !== 'string' ||
    !item.version ||
    typeof item.sha256 !== 'string' ||
    !item.sha256 ||
    typeof item.url !== 'string' ||
    !item.url
  ) {
    throw new Error('Missing current agreement document.');
  }
  return {
    actionRequired: item.actionRequired === true,
    version: typeof item.version === 'string' ? item.version : '',
    contentHash: item.sha256,
    url: item.url,
  };
}

export async function getMyAgreements(): Promise<MyAgreementsStatus> {
  const response = await apiClient.get<unknown>('/api/agreements/me');
  if (!Array.isArray(response)) throw new Error('Invalid agreement response.');
  const findItem = (key: string) => {
    const matches = response.filter((item) => item && typeof item === 'object' && item.key === key);
    if (matches.length !== 1) throw new Error('Missing or duplicate agreement status.');
    return normalizeItem(matches[0]);
  };

  return {
    terms: findItem('terms'),
    privacyPolicy: findItem('privacyPolicy'),
  };
}

export async function submitMyAgreements(
  items: Array<{ key: string; version: string; contentHash: string }>,
): Promise<void> {
  await apiClient.post('/api/agreements/me', {
    submissionId: crypto.randomUUID(),
    items,
  });
}
