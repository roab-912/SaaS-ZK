import { test, expect } from 'vitest';
import { canonical } from '../../shared/canonical.mjs';
test('canonicalizes nested objects without reordering arrays', () => {
  expect(canonical([{ z: 1, a: 2 }, 0])).toBe('[{"a":2,"z":1},0]');
});
