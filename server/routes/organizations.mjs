import { z } from 'zod';
import { fail, input } from '../errors.mjs';
import { createLimit } from '../security.mjs';

const text = z.string().trim().min(1).max(128);
const email = z.email().max(254).toLowerCase();
const invitation = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  secret: z.string().regex(/^[a-f0-9]{64}$/),
});
const response = z.strictObject({
  secret: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  recipientOrgId: text.optional(),
  company: text.optional(),
});

export function registerOrganizationRoutes(
  app,
  { repo, sessions, audit, config, organizationBilling },
) {
  const { ids, getControl, currentControl } = repo.controls;
  const moduleId = z.enum(ids);
  const terms = z
    .strictObject({
      quote: text,
      starts: z.iso.date(),
      ends: z.iso.date(),
      units: z.int().min(1).max(1000000),
      seats: z.int().min(1).max(1000000),
      modules: z.array(moduleId).min(1).max(ids.length),
    })
    .refine((p) => p.starts <= p.ends && new Set(p.modules).size === p.modules.length);
  const draft = z.strictObject({
    module: moduleId,
    version: z.int().positive().max(100).optional(),
    partner: text,
    contact: email,
    periodStart: z.iso.date(),
    periodEnd: z.iso.date(),
    dueDate: z.iso.date(),
    parameters: z.record(z.string(), z.unknown()),
    sourceMode: z.enum(['declared', 'signed']),
    issuer: text.optional(),
    requiredDocuments: z.array(z.string().trim().min(1).max(300)).max(10),
  });
  const root = '/api/organizations';
  app.post('/api/invitations/preview', createLimit(20, 15 * 60000), (req, res) => {
    const data = invitation.parse(req.body);
    res.json(repo.previewInvitation(data.id, data.secret, req.user?.id, Date.now()));
  });
  app.get('/api/received-requests', sessions.auth, (req, res) =>
    res.json(repo.listReceivedRequests(req.user.id, Date.now())),
  );
  const revision = z.int().positive();
  const note = z.string().trim().min(1).max(500);
  app.post('/api/received-requests/:request/reply', sessions.auth, (req, res) => {
    const data = z.strictObject({ revision, message: note }).parse(req.body);
    res.json(
      repo.reviewControl(
        { user: req.user.id, requestId: req.params.request, revision: data.revision },
        'reply',
        data.message,
      ),
    );
  });
  app.post('/api/invitations/:id/accept', sessions.auth, createLimit(20), (req, res) => {
    const data = response.parse(req.body);
    const result = repo.respondToInvitation(
      req.params.id,
      data.secret,
      req.user.id,
      'accept',
      data.recipientOrgId,
      data.company,
      Date.now(),
    );
    audit('control_request.accepted', { actorId: req.user.id, targetId: result.id });
    res.json(result);
  });
  app.post('/api/invitations/:id/decline', sessions.auth, createLimit(20), (req, res) => {
    const data = response.parse(req.body);
    const result = repo.respondToInvitation(
      req.params.id,
      data.secret,
      req.user.id,
      'decline',
      undefined,
      undefined,
      Date.now(),
    );
    audit('control_request.declined', { actorId: req.user.id, targetId: req.params.id });
    res.json(result);
  });
  app.use(root, sessions.auth);
  app.get(root, (req, res) => res.json(repo.listOrganizations(req.user.id)));
  app.post(root, (req, res) => {
    const { name } = z.strictObject({ name: text }).parse(req.body);
    res.status(201).json(repo.createOrganization(name, req.user.id));
  });
  app.post(root + '/:org/quotes', (req, res) => {
    if (!sessions.view(req.user).admin)
      throw fail(403, 'Habilitation Clair requise pour provisionner un devis.');
    const id = repo.grantPilot(req.params.org, terms.parse(req.body), req.user.id, Date.now());
    audit('pilot.grant', { actorId: req.user.id, targetId: id });
    res.json({ id });
  });
  app.use(root + '/:org', (req, res, next) => {
    const membership = repo.membership(req.params.org, req.user.id);
    if (!membership) throw fail(404, 'Espace introuvable.');
    res.locals.orgRole = membership.role;
    next();
  });
  function admin(req, res, next) {
    if (res.locals.orgRole !== 'admin')
      throw fail(403, 'Droits d’administration de l’organisation requis.');
    next();
  }
  app.get(root + '/:org', (req, res) =>
    res.json(repo.organizationWorkspace(req.params.org, req.user.id)),
  );
  const billingPath = root + '/:org/billing';
  app.use(billingPath, admin, createLimit(30));
  app.get(billingPath, async (req, res) => {
    res.json(await organizationBilling.run(req.params.org, req.user.id, 'state'));
  });
  for (const action of ['profile', 'preview', 'confirm', 'renewal', 'abandon']) {
    app.post(billingPath + '/' + action, async (req, res) => {
      const result = await organizationBilling.run(req.params.org, req.user.id, action, req.body);
      if (['profile', 'confirm', 'renewal'].includes(action))
        audit('organization.billing.' + action, { actorId: req.user.id, targetId: req.params.org });
      res.json(result);
    });
  }
  app.post(root + '/:org/periods/:period/activate', admin, (req, res) => {
    repo.activatePilot(req.params.org, req.params.period, req.user.id, Date.now());
    audit('pilot.activate', { actorId: req.user.id, targetId: req.params.period });
    res.json({ ok: true });
  });
  app.post(root + '/:org/members', admin, (req, res) => {
    const data = z
      .strictObject({ email, role: z.enum(['admin', 'manager', 'remove']) })
      .parse(req.body);
    const user = repo.userByEmail(data.email);
    if (!user) throw fail(404, 'Le membre doit déjà disposer d’un compte Clair.');
    repo.setMember(req.params.org, user.id, data.role);
    audit('organization.member', {
      actorId: req.user.id,
      targetId: user.id,
      role: data.role === 'remove' ? undefined : data.role,
    });
    res.json({ ok: true });
  });
  app.post(root + '/:org/sources', admin, (req, res) => {
    const data = z.strictObject({ issuer: text, enabled: z.boolean() }).parse(req.body);
    repo.setOrganizationSource(req.params.org, data.issuer, data.enabled);
    audit('organization.source', {
      actorId: req.user.id,
      targetId: data.issuer,
      approved: data.enabled,
    });
    res.json({ ok: true });
  });
  app.post(root + '/:org/drafts', (req, res) => {
    const data = input(() => draft.extend({ previousRequest: text.optional() }).parse(req.body));
    input(() => getControl(data.module, data.version ?? currentControl(data.module).version));
    res.status(201).json(repo.createControlDraft(req.params.org, req.user.id, data, Date.now()));
  });
  app.patch(root + '/:org/requests/:request/draft', (req, res) => {
    const data = input(() => draft.parse(req.body));
    input(() => getControl(data.module, data.version ?? currentControl(data.module).version));
    res.json(
      repo.updateControlDraft(req.params.org, req.params.request, req.user.id, data, Date.now()),
    );
  });
  const manager = (req, revision) => ({
    org: req.params.org,
    user: req.user.id,
    requestId: req.params.request,
    revision,
  });
  app.post(root + '/:org/requests/:request/proof', (req, res) => {
    const data = z.strictObject({ revision }).parse(req.body);
    res.json(repo.publicControlProof(manager(req, data.revision)));
  });
  app.post(root + '/:org/requests/:request/review', (req, res) => {
    const data = z
      .discriminatedUnion('action', [
        z.strictObject({ revision, action: z.literal('clarify'), message: note }),
        z.strictObject({ revision, action: z.literal('accept') }),
      ])
      .parse(req.body);
    res.json(repo.reviewControl(manager(req, data.revision), data.action, data.message ?? ''));
  });
  app.post(root + '/:org/requests/:request/send', (req, res) => {
    const { confirmUnits } = z
      .strictObject({ confirmUnits: z.literal(1).optional() })
      .parse(req.body ?? {});
    const sent = repo.sendControl(
      req.params.org,
      req.params.request,
      req.user.id,
      Date.now(),
      confirmUnits,
    );
    audit('control_request.sent', { actorId: req.user.id, targetId: sent.requestId });
    const link =
      new URL('/invitation', config.appUrl).toString() +
      '#' +
      sent.invitation.id +
      '.' +
      sent.invitation.secret;
    res.status(201).json({ ...sent, link });
  });
  app.post(root + '/:org/requests/:request/invitations/renew', (req, res) => {
    const renewed = repo.renewInvitation(
      req.params.org,
      req.params.request,
      req.user.id,
      Date.now(),
    );
    audit('control_invitation.renewed', { actorId: req.user.id, targetId: renewed.requestId });
    const link =
      new URL('/invitation', config.appUrl).toString() +
      '#' +
      renewed.invitation.id +
      '.' +
      renewed.invitation.secret;
    res.json({ ...renewed, link });
  });
  app.post(root + '/:org/requests/:request/cancel', (req, res) => {
    if (Object.keys(req.body ?? {}).length) throw fail(400, 'La requête doit être vide.');
    const result = repo.cancelControl(req.params.org, req.params.request, req.user.id, Date.now());
    audit('control_request.cancelled', { actorId: req.user.id, targetId: req.params.request });
    res.json(result);
  });
}
