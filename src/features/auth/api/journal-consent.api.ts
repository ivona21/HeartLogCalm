import {
  agreementsGetJournalConsentStatement,
  agreementsGrantJournalConsent,
  type JournalConsentStatement,
} from '@/shared/api/heartlog.generated.ts';

export async function getJournalConsentStatement(): Promise<JournalConsentStatement> {
  return agreementsGetJournalConsentStatement();
}

export async function grantJournalConsent(statement: JournalConsentStatement): Promise<void> {
  await agreementsGrantJournalConsent({
    submissionId: crypto.randomUUID(),
    journalProcessingConsent: true,
    statement: statement.statement ?? null,
    consentId: statement.consentId ?? null,
    consentVersion: statement.consentVersion ?? null,
    contentHash: statement.contentHash ?? null,
  });
}
