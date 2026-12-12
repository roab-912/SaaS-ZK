import { expect, test } from 'vitest';
import { controlUsage, nextControlState } from '../../shared/control-lifecycle.mjs';

test('only successful verification in the dossier consumes its reserved unit', () => {
  let state = 'draft';
  const usage = [controlUsage(state)];
  for (const event of ['sent', 'accepted', 'delivered', 'verificationSucceeded']) {
    state = nextControlState(state, event);
    usage.push(controlUsage(state));
  }
  expect(usage).toEqual(['none', 'reserved', 'reserved', 'reserved', 'consumed']);
  expect(() => nextControlState(state, 'verificationSucceeded')).toThrow();
  expect(() => nextControlState('inProgress', 'verificationSucceeded')).toThrow();
});

test.each([
  ['invited', 'declined'],
  ['inProgress', 'cancelled'],
  ['awaitingVerification', 'expired'],
])('closing %s releases the unit and the closed request cannot be reused', (state, event) => {
  const closed = nextControlState(state, event);
  expect(controlUsage(closed)).toBe('none');
  expect(() => nextControlState(closed, 'sent')).toThrow();
});
