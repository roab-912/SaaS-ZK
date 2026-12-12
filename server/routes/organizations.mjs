import { z } from 'zod';
import { getControl } from '../../shared/control-catalog.mjs';
import { fail } from '../errors.mjs';

const text = z.string().trim().min(1).max(128);
const email = z.email().max(254).toLowerCase();
const moduleId = z.enum(['vat', 'royalties']);
const terms = z
  .strictObject({
    quote: text,
    starts: z.iso.date(),
    ends: z.iso.date(),
    units: z.int().min(1).max(1000000),
    seats: z.int().min(1).max(1000000),
    modules: z.array(moduleId).min(1).max(2),
  })
  .refine((p) => p.starts <= p.ends && new Set(p.modules).size === p.modules.length);
const draft = z.strictObject({
  module: moduleId,
  partner: text,
  contact: email,
  issuer: text.optional(),
});

export function registerOrganizationRoutes(app, { repo, sessions, audit }) {
  const root = '/api/organizations';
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
    const data = draft.parse(req.body);
    getControl(data.module, 1);
    res.status(201).json(repo.createControlDraft(req.params.org, req.user.id, data, Date.now()));
  });
}
