import type { TranslationMap } from '@/lib/i18n/types.ts';

const common: TranslationMap = {
  'nav.dashboard': 'Dashboard',
  'nav.emotionWheel': 'Emotion Wheel',
  'nav.journal': 'Journal',
  'nav.profile': 'Profile',
  'nav.settings': 'Settings',

  'auth.signIn': 'Sign In',
  'auth.signOut': 'Sign Out',
  'auth.register': 'Create Account',
  'auth.emailLabel': 'Email',
  'auth.usernameLabel': 'Username',
  'auth.passwordLabel': 'Password',
  'auth.emailPlaceholder': 'you@example.com',
  'auth.usernamePlaceholder': 'your username',
  'auth.passwordPlaceholder': 'your password',
  'auth.noAccount': "Don't have an account?",
  'auth.hasAccount': 'Already have an account?',

  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.continue': 'Continue',
  'action.back': 'Back',
  'action.delete': 'Delete',
  'action.edit': 'Edit',
  'action.confirm': 'Confirm',
  'action.close': 'Close',
  'action.submit': 'Submit',

  'error.generic': 'Something went wrong. Please try again.',
  'error.network': 'Network error. Please check your connection.',
  'error.unauthorized': 'You are not authorized to view this page.',
  'error.notFound': 'Page not found.',

  'journalConsent.title': 'Save to your journal?',
  'journalConsent.loading': 'Loading the journal storage consent...',
  'journalConsent.privacyPolicy': 'Privacy Policy',
  'journalConsent.notNow': 'Not now',
  'journalConsent.saveEntry': 'Save entry',
  'journalConsent.saving': 'Saving consent...',

  'status.loading': 'Loading...',
  'status.saving': 'Saving...',
  'account.privacy.title': 'Your entries and privacy',
  'account.privacy.description':
    'Your consent lets HeartLog save your emotion selections and optional journal text so you can return to them later. Your journal text is encrypted in our database.',
  'account.privacy.policy': 'Read the Privacy Policy',
  'account.privacy.withdrawExplanation':
    'Withdrawing consent permanently deletes all your saved entries. You’ll need to give consent again before saving new ones.',
  'account.privacy.withdraw': 'Withdraw consent',
  'account.privacy.inactive':
    'You haven’t given consent to save entries. You can still explore emotions without saving.',
  'account.privacy.reviewRequired':
    'Please review the current entry consent before saving new entries.',
  'account.privacy.review': 'Review consent',
  'account.privacy.dialogTitle': 'Withdraw consent and delete your entries?',
  'account.privacy.dialogWarning':
    'All your saved emotion and journal entries will be permanently deleted. This cannot be undone.',
  'account.privacy.dialogExplanation':
    'Your account will stay active, and you can still explore emotions without saving. You can give consent again later to save new entries.',
  'account.privacy.confirm': 'Withdraw consent and delete entries',
  'account.privacy.withdrawing': 'Withdrawing consent…',
  'account.privacy.success': 'Consent withdrawn. Your saved entries have been deleted.',
  'account.privacy.statusError': 'Unable to check your entry consent. Please try again.',
  'account.privacy.withdrawError':
    'We could not confirm withdrawal. Please review your consent status and try again.',
  'account.privacy.consentError': 'Unable to save your consent. Please try again.',
  'account.privacy.statementError':
    'Unable to load the consent information. Please close this dialog and try again.',
  'account.privacy.retry': 'Retry',
};

export default common;
