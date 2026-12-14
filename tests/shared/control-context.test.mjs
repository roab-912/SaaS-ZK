import { test, expect } from 'vitest';
import { hashControlContext } from '../../shared/control-context.mjs';
import { royaltyFixture } from '../helpers/royalties.mjs';
test('changing the intended payer changes the context digest', async () => {
  const {
    circuit: { royalties: c },
  } = await royaltyFixture();
  expect(await hashControlContext({ ...c.requestContext, organizationId: 'other' })).not.toBe(
    c.requestContextHash,
  );
});
