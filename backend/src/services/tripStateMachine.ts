export type TripStatus = 'RECORDING' | 'PAUSED' | 'COMPLETED' | 'INTERRUPTED' | 'CANCELLED';
export type TripAction = 'pause' | 'resume' | 'stop' | 'cancel' | 'interrupt';

export const ACTIVE_STATUSES: TripStatus[] = ['RECORDING', 'PAUSED', 'INTERRUPTED'];

const TRANSITIONS: Record<TripStatus, Partial<Record<TripAction, TripStatus>>> = {
  RECORDING: { pause: 'PAUSED', stop: 'COMPLETED', cancel: 'CANCELLED', interrupt: 'INTERRUPTED' },
  PAUSED: { resume: 'RECORDING', stop: 'COMPLETED', cancel: 'CANCELLED' },
  INTERRUPTED: { resume: 'RECORDING', stop: 'COMPLETED', cancel: 'CANCELLED' },
  COMPLETED: {},
  CANCELLED: {},
};

const TARGET: Record<TripAction, TripStatus> = {
  pause: 'PAUSED',
  resume: 'RECORDING',
  stop: 'COMPLETED',
  cancel: 'CANCELLED',
  interrupt: 'INTERRUPTED',
};

/**
 * Returns the next status, `null` when the trip is already in the target status (an idempotent
 * replay of a queued offline action), or throws when the transition is not allowed.
 */
export function nextStatus(current: TripStatus, action: TripAction): TripStatus | null {
  if (current === TARGET[action]) return null;
  const next = TRANSITIONS[current][action];
  if (!next) throw new Error(`Cannot ${action} a ${current} trip`);
  return next;
}
