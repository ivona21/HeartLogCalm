export type JournalConsentStatus = 'granted' | 'notGranted' | 'withdrawn' | 'unknown';

export interface User {
  id?: string;
  username?: string;
  email: string;
  journalConsent: JournalConsentStatus;
  journalConsentStatus?: string;
}
