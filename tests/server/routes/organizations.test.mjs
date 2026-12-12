import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { serverFixture } from '../../helpers/server.mjs';
import { createRepository } from '../../../server/repository.mjs';

test('a scoped pilot can be provisioned, activated and used by a manager without personal billing', async () => {
  const records = [];
  const f = await serverFixture({
    env: { BILLING_MODE: 'demo', ADMIN_USER_IDS: 'operator' },
    logger: { info: (r) => records.push(r), error: console.error },
  });
  try {
    const repo = createRepository(f.db);
    f.db
      .prepare('INSERT INTO users(id,email,password,created) VALUES(?,?,?,?)')
      .run('operator', 'operator@test.fr', 'unused', 'today');
    const token = 'c'.repeat(64);
    repo.createSession(
      createHash('sha256').update(token).digest('hex'),
      'operator',
      Date.now() + 60000,
      Date.now(),
    );
    const operator = 'clair_session=' + token;
    const owner = await f.account(),
      manager = await f.account('manager@example.test'),
      outsider = await f.account('other@example.test');
    const post = (path, cookie, body) => f.request('/organizations' + path, { cookie, body });
    const read = (org, cookie) => f.request('/organizations/' + org, { cookie });
    const org = (await (await post('', owner.cookie, { name: 'Atelier' })).json()).id;
    const path = '/' + org;
    const day = new Date().toISOString().slice(0, 10);
    const quote = {
      quote: 'Q-20',
      starts: day,
      ends: day,
      units: 2,
      seats: 1,
      modules: ['royalties'],
    };
    expect((await read(org, undefined)).status).toBe(401);
    expect((await read(org, outsider.cookie)).status).toBe(404);
    expect((await post(path + '/quotes', owner.cookie, quote)).status).toBe(403);
    const offer = await post(path + '/quotes', operator, quote);
    expect(offer.status).toBe(200);
    const period = (await offer.json()).id;
    expect((await (await post(path + '/quotes', operator, quote)).json()).id).toBe(period);
    expect((await post(path + '/quotes', operator, { ...quote, units: 3 })).status).toBe(409);
    expect(
      (await post(path + '/members', owner.cookie, { email: manager.user.email, role: 'manager' }))
        .status,
    ).toBe(200);
    const activate = path + '/periods/' + period + '/activate';
    const draft = {
      partner: 'SIREN-1',
      contact: 'supplier@example.test',
      module: 'royalties',
      periodStart: day,
      periodEnd: day,
      dueDate: day,
      parameters: {
        currency: 'EUR',
        contractId: 'C-1',
        contractVersion: '1',
        productReference: 'SKU-1',
        rateBps: 1000,
      },
      sourceMode: 'declared',
      requiredDocuments: ['Relevé de ventes'],
    };
    expect((await post(path + '/drafts', manager.cookie, draft)).status).toBe(409);
    expect((await post(activate, manager.cookie, {})).status).toBe(403);
    expect((await post(activate, owner.cookie, {})).status).toBe(200);
    expect((await post(path + '/drafts', manager.cookie, { ...draft, module: 'vat' })).status).toBe(
      409,
    );
    expect((await post(path + '/drafts', outsider.cookie, draft)).status).toBe(404);
    expect(
      (await post(path + '/drafts', manager.cookie, { ...draft, payer: outsider.user.id })).status,
    ).toBe(400);
    expect((await post(path + '/drafts', manager.cookie, draft)).status).toBe(201);
    const view = await (await read(org, manager.cookie)).json();
    expect(view.role).toBe('manager');
    expect(view.requests).toHaveLength(1);
    expect(view.periods[0]).toMatchObject({ available: 2, reserved: 0, partners: 0, consumed: 0 });
    expect(view.members).toEqual([]);
    expect(
      (await post(path + '/members', manager.cookie, { email: manager.user.email, role: 'admin' }))
        .status,
    ).toBe(403);
    expect(
      (await post(path + '/members', owner.cookie, { email: owner.user.email, role: 'remove' }))
        .status,
    ).toBe(409);
    expect(
      (await post(path + '/members', owner.cookie, { email: manager.user.email, role: 'remove' }))
        .status,
    ).toBe(200);
    expect((await read(org, manager.cookie)).status).toBe(404);
    expect(records).toContainEqual(
      expect.objectContaining({
        action: 'pilot.activate',
        actorId: owner.user.id,
        targetId: period,
      }),
    );
  } finally {
    await f.close();
  }
});
