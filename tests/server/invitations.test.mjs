import { expect, test } from 'vitest';
import { createRepository } from '../../server/repository.mjs';
import { controlContextHash } from '../../shared/control-catalog.mjs';
import { serverFixture } from '../helpers/server.mjs';

const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const royalties = {
  currency: 'EUR',
  contractId: 'LIC-42',
  contractVersion: '2026-01',
  productReference: 'SKU-9',
  rateBps: 850,
};

async function setup({
  recipientEmail = 'supplier@example.test',
  dueOffset = 10,
  units = 2,
  seats = 2,
} = {}) {
  const f = await serverFixture();
  const owner = await f.account('payer@example.test');
  const recipient = recipientEmail ? await f.account(recipientEmail) : null;
  const repo = createRepository(f.db);
  const org = (
    await (
      await f.request('/organizations', {
        cookie: owner.cookie,
        body: { name: 'Atelier Clair' },
      })
    ).json()
  ).id;
  const starts = day(),
    ends = day(14);
  const pilot = repo.grantPilot(
    org,
    {
      quote: 'Q-1.3',
      starts,
      ends,
      units,
      seats,
      modules: ['royalties'],
    },
    owner.user.id,
    Date.now(),
  );
  repo.activatePilot(org, pilot, owner.user.id, Date.now());
  const draft = {
    module: 'royalties',
    partner: 'Maison Rive',
    contact: recipientEmail ?? 'new-supplier@example.test',
    periodStart: starts,
    periodEnd: day(5),
    dueDate: day(dueOffset),
    parameters: royalties,
    sourceMode: 'declared',
    requiredDocuments: ['Relevé de ventes et contrat LIC-42'],
  };
  return { f, owner, recipient, repo, org, pilot, draft };
}

test('a sent invitation freezes a revision and is limited to the invited account', async () => {
  const { f, owner, recipient, repo, org, pilot, draft } = await setup();
  try {
    const root = '/organizations/' + org;
    const create = await f.request(root + '/drafts', { cookie: owner.cookie, body: draft });
    expect(create.status).toBe(201);
    const requestId = (await create.json()).id;
    const updated = await f.request(root + '/requests/' + requestId + '/draft', {
      method: 'PATCH',
      cookie: owner.cookie,
      body: { ...draft, partner: 'Maison Rive SAS' },
    });
    expect(updated.status).toBe(200);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      available: 2,
      reserved: 0,
      consumed: 0,
    });

    const responses = await Promise.all(
      [0, 1].map(() =>
        f.request(root + '/requests/' + requestId + '/send', {
          cookie: owner.cookie,
          body: {},
        }),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const sent = await responses.find((response) => response.status === 201).json();
    expect(sent).toMatchObject({ requestId, state: 'invited', revision: 2 });
    const revision = f.db
      .prepare('SELECT snapshot FROM control_request_revisions WHERE request_id=? AND revision=2')
      .get(requestId);
    const snapshot = JSON.parse(revision.snapshot);
    expect(await controlContextHash(snapshot.context)).toBe(sent.contextHash);
    expect(snapshot.context).toMatchObject({ organizationId: org, partnerId: 'Maison Rive SAS' });
    expect(sent.link).toMatch(/^http:\/\/localhost:3000\/invitation#[a-f0-9]{32}\.[a-f0-9]{64}$/);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      available: 1,
      reserved: 1,
      consumed: 0,
    });
    expect(
      f.db
        .prepare('SELECT COUNT(*) AS count FROM control_invitations WHERE request_id=?')
        .get(requestId).count,
    ).toBe(1);
    expect(
      (
        await f.request(root + '/requests/' + requestId + '/draft', {
          method: 'PATCH',
          cookie: owner.cookie,
          body: draft,
        })
      ).status,
    ).toBe(409);

    const { id, secret } = sent.invitation;
    const preview = await f.request('/invitations/preview', { body: { id, secret } });
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      organization: 'Atelier Clair',
      partner: 'Maison Rive SAS',
      free: true,
      sourceMode: 'declared',
      requiredDocuments: ['Relevé de ventes et contrat LIC-42'],
      revision: 2,
    });
    expect(
      (
        await f.request('/invitations/preview', {
          body: { id, secret: '0'.repeat(64) },
        })
      ).status,
    ).toBe(404);

    const outsider = await f.account('outsider@example.test');
    expect(
      (
        await f.request('/invitations/' + id + '/accept', {
          cookie: outsider.cookie,
          body: { secret, company: 'Autre société' },
        })
      ).status,
    ).toBe(404);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      reserved: 1,
      consumed: 0,
    });
    const accepted = await f.request('/invitations/' + id + '/accept', {
      cookie: recipient.cookie,
      body: { company: 'Maison Rive SAS' },
    });
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({
      state: 'inProgress',
      contextHash: sent.contextHash,
    });
    expect(
      (
        await f.request('/invitations/' + id + '/accept', {
          cookie: recipient.cookie,
          body: { secret, company: 'Maison Rive SAS' },
        })
      ).status,
    ).toBe(200);
    await expect(
      (await f.request('/received-requests', { cookie: recipient.cookie })).json(),
    ).resolves.toMatchObject([
      expect.objectContaining({
        id: requestId,
        state: 'inProgress',
        organization: 'Atelier Clair',
        revision: 2,
        context_hash: sent.contextHash,
      }),
    ]);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      available: 1,
      reserved: 1,
      consumed: 0,
    });
    const stored = f.db.prepare('SELECT secret_hash FROM control_invitations WHERE id=?').get(id);
    expect(stored.secret_hash).not.toContain(secret);

    expect(
      (
        await f.request(root + '/requests/' + requestId + '/cancel', {
          cookie: owner.cookie,
          body: {},
        })
      ).status,
    ).toBe(200);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      available: 2,
      reserved: 0,
      consumed: 0,
    });
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0].id).toBe(pilot);
  } finally {
    await f.close();
  }
});

test('renewal revokes the previous link without reserving twice; expiry releases capacity', async () => {
  const { f, owner, repo, org, draft } = await setup({
    recipientEmail: null,
    dueOffset: 6,
    units: 1,
    seats: 1,
  });
  try {
    const root = '/organizations/' + org;
    const created = await f.request(root + '/drafts', { cookie: owner.cookie, body: draft });
    const requestId = (await created.json()).id;
    const first = await (
      await f.request(root + '/requests/' + requestId + '/send', {
        cookie: owner.cookie,
        body: {},
      })
    ).json();
    const secondResponse = await f.request(root + '/requests/' + requestId + '/invitations/renew', {
      cookie: owner.cookie,
      body: {},
    });
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();
    expect(
      (
        await f.request('/invitations/preview', {
          body: {
            id: first.invitation.id,
            secret: first.invitation.secret,
          },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await f.request('/invitations/preview', {
          body: {
            id: second.invitation.id,
            secret: second.invitation.secret,
          },
        })
      ).status,
    ).toBe(200);
    expect(repo.organizationWorkspace(org, owner.user.id).periods[0]).toMatchObject({
      available: 0,
      reserved: 1,
      consumed: 0,
    });
    const secondRequest = repo.createControlDraft(
      org,
      owner.user.id,
      {
        ...draft,
        partner: 'Maison Rive Distribution',
        contact: 'second-supplier@example.test',
        dueDate: day(12),
      },
      Date.now(),
    ).id;

    const newRecipient = await f.account('new-supplier@example.test');
    const accepted = await f.request('/invitations/' + second.invitation.id + '/accept', {
      cookie: newRecipient.cookie,
      body: { secret: second.invitation.secret, company: 'New Supplier' },
    });
    expect(accepted.status).toBe(200);
    const expiredAt = Date.parse(day(7) + 'T00:00:00.000Z');
    expect(repo.sendControl(org, secondRequest, owner.user.id, expiredAt)).toMatchObject({
      requestId: secondRequest,
      state: 'invited',
    });
    expect(repo.listReceivedRequests(newRecipient.user.id, expiredAt)[0]).toMatchObject({
      id: requestId,
      state: 'expired',
    });
    expect(() =>
      repo.previewInvitation(
        second.invitation.id,
        second.invitation.secret,
        newRecipient.user.id,
        expiredAt,
      ),
    ).toThrow('expiré');
    expect(repo.organizationWorkspace(org, owner.user.id, expiredAt).periods[0]).toMatchObject({
      available: 0,
      reserved: 1,
      consumed: 0,
    });
  } finally {
    await f.close();
  }
});
