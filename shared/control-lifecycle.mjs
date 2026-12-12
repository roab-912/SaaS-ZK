// Domain events describe completed, authorized operations. Persistence owns idempotency.
const transitions = {
  draft: { sent: 'invited' },
  invited: {
    accepted: 'inProgress',
    declined: 'declined',
    cancelled: 'cancelled',
    expired: 'expired',
  },
  inProgress: { delivered: 'awaitingVerification', cancelled: 'cancelled', expired: 'expired' },
  awaitingVerification: {
    verificationSucceeded: 'verified',
    cancelled: 'cancelled',
    expired: 'expired',
  },
};

export function nextControlState(state, event) {
  if (!Object.hasOwn(transitions, state) || !Object.hasOwn(transitions[state], event))
    throw Error('Transition de demande impossible.');
  return transitions[state][event];
}

// Target state of the request's single unit, never an incremental charge.
export function controlUsage(state) {
  switch (state) {
    case 'draft':
    case 'declined':
    case 'cancelled':
    case 'expired':
      return 'none';
    case 'invited':
    case 'inProgress':
    case 'awaitingVerification':
      return 'reserved';
    case 'verified':
      return 'consumed';
    default:
      throw Error('État de demande inconnu.');
  }
}
