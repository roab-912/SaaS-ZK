// Browser-only fixture. Production never imports this entry point.
import express from 'express';
import { startServer } from '../../server/index.mjs';
import { createApp } from '../../server/app.mjs';
import { createRepository } from '../../server/repository.mjs';
import { createSessions } from '../../server/security.mjs';
if (process.env.DB_PATH !== ':memory:' || process.env.PORT !== '3001')
  throw Error('Isolated test environment required.');
const runtime = await startServer({
  appFactory(options) {
    const instance = createApp(options),
      repo = createRepository(instance.db);
    const sessions = createSessions(repo, instance.config);
    const app = express();
    app.post('/__test__/subscription', express.json(), sessions.attach, (req, res) => {
      if (req.headers.origin !== instance.config.appUrl || !req.user) return res.sendStatus(403);
      const customer = 'cus_fixture_' + req.user.id;
      repo.setCustomer(req.user.id, customer);
      repo.updateSubscription(
        customer,
        req.body.active === false ? 'canceled' : 'active',
        Date.now() + 86400000,
        'sub_fixture_' + req.user.id,
      );
      res.json({ ok: true });
    });
    app.post('/__test__/pilot', express.json(), sessions.attach, (req, res) => {
      if (req.headers.origin !== instance.config.appUrl || !req.user) return res.sendStatus(403);
      const user = req.user.id,
        now = Date.now();
      const { id } = repo.createOrganization('Atelier Clair', user);
      const period = repo.grantPilot(
        id,
        {
          quote: 'Devis A',
          starts: '2026-01-01',
          ends: new Date(now).toISOString().slice(0, 10),
          units: 4,
          seats: 3,
          modules: ['royalties', 'vat'],
        },
        user,
        now,
      );
      repo.activatePilot(id, period, user, now);
      if (req.body.issuer) {
        repo.saveIssuer(req.body.issuer);
        repo.setOrganizationSource(id, req.body.issuer.id, true);
      }
      res.json({ id });
    });
    app.use(instance.app);
    return { ...instance, app };
  },
});
process.on('SIGTERM', () => runtime.close().then(() => process.exit()));
