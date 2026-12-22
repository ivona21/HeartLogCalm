import { create } from 'zustand';
import { getMyAgreements, type MyAgreementsStatus } from './api/agreements.api';
import { useAuthStore } from './stores/authStore';

export const AGREEMENT_EVENT_COOLDOWN_MS = 30_000;
export const AGREEMENT_INACTIVITY_MS = 15 * 60_000;
export const agreementsRequired = (status: MyAgreementsStatus | null) =>
  Boolean(status && (status.terms.actionRequired || status.privacyPolicy.actionRequired));

const owner = () => {
  const auth = useAuthStore.getState();
  return auth.authStatus === 'authenticated' ? (auth.user?.id ?? auth.session?.email) : undefined;
};

export const useAgreementStatusStore = create<{
  owner?: string;
  status: MyAgreementsStatus | null;
  revision: number;
  failed: boolean;
  lastAttempt: number | null;
}>(() => ({ status: null, revision: 0, failed: false, lastAttempt: null }));

let generation = 0;
let pending: { owner: string; promise: Promise<MyAgreementsStatus> } | null = null;

// Invalidate requests started before acceptance or a change of authenticated user.
export function invalidateAgreementChecks() {
  generation += 1;
  pending = null;
}

export function resetAgreementStatus() {
  invalidateAgreementChecks();
  useAgreementStatusStore.setState({
    owner: undefined,
    status: null,
    revision: 0,
    failed: false,
    lastAttempt: null,
  });
}

useAuthStore.subscribe((state, previous) => {
  if (
    state.authStatus !== 'authenticated' ||
    (state.user?.id ?? state.session?.email) !== (previous.user?.id ?? previous.session?.email)
  ) {
    resetAgreementStatus();
  }
});

// Protected operations always request fresh status; only passive events use the cooldown.
export function checkMyAgreements(passive = false): Promise<MyAgreementsStatus> {
  const user = owner();
  if (!user) return Promise.reject(new Error('Authentication required.'));
  if (pending?.owner === user) return pending.promise;
  const current = useAgreementStatusStore.getState();
  if (
    passive &&
    current.owner === user &&
    current.lastAttempt !== null &&
    Date.now() - current.lastAttempt < AGREEMENT_EVENT_COOLDOWN_MS
  ) {
    return current.status
      ? Promise.resolve(current.status)
      : Promise.reject(new Error('Agreement verification unavailable.'));
  }
  const requestGeneration = generation;
  useAgreementStatusStore.setState({ owner: user, lastAttempt: Date.now() });
  const promise = getMyAgreements()
    .then((status) => {
      if (requestGeneration !== generation || owner() !== user)
        throw new Error('Agreement check superseded.');
      useAgreementStatusStore.setState((state) => ({
        owner: user,
        status,
        failed: false,
        revision: state.revision + 1,
      }));
      return status;
    })
    .catch((error) => {
      if (requestGeneration === generation && owner() === user) {
        // A failure never establishes acceptance or dismisses a confirmed requirement.
        useAgreementStatusStore.setState((state) => ({
          status: agreementsRequired(state.status) ? state.status : null,
          failed: true,
          revision: state.revision + 1,
        }));
      }
      throw error;
    })
    .finally(() => {
      if (pending?.promise === promise) pending = null;
    });
  pending = { owner: user, promise };
  return promise;
}
