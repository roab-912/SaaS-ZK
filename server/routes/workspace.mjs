import { z } from 'zod';
import { validateVatBinding } from '../../shared/vat.mjs';
import { canonical } from '../../shared/canonical.mjs';
import { validateRoyaltyCircuitBinding } from '../../shared/royalties-circuit.mjs';
import { executeZkOperation } from '../../zk/operations.mjs';
import { createEngineRegistry } from '../../zk/registry.mjs';
import { validateCircuit, circuitHash } from '../../shared/circuit.mjs';
import { parseProof, ENGINE } from '../../shared/proof.mjs';
import { fail, input } from '../errors.mjs';
import { planFor, monthWindow } from '../plans.mjs';
import { proofAction } from '../schemas.mjs';
import { createLimit } from '../security.mjs';
const revision = z.int().positive();
const funding = z.strictObject({ requestId: z.string().regex(/^[a-f0-9]{32}$/), revision });
const funded = z.strictObject({ funding });
export function registerWorkspaceRoutes(app, { repo, sessions, compiler }) {
  const { auth, paid } = sessions;
  // Only a scoped control can use the free path. Never fall through to personal quotas.
  const scoped = (req, res, next) => (req.body?.funding === undefined ? next('route') : next());
  for (const path of ['/authorize', '/finish']) {
    app.post('/api/prover' + path, auth, scoped, (req, res) => {
      const { funding } = funded.parse(req.body);
      repo.prepareFunded({ ...funding, user: req.user.id });
      res.json({ ok: true, units: 0 });
    });
  }
  app.post('/api/circuits', auth, scoped, async (req, res) => {
    const data = funded.extend({ circuit: z.unknown() }).parse(req.body);
    const { row } = repo.prepareFunded({ ...data.funding, user: req.user.id });
    const circuit = input(() => validateCircuit(data.circuit));
    const config = circuit.royalties ?? circuit.vat;
    if (
      config?.requestContextHash !== row.context_hash ||
      canonical(config.requestContext) !== canonical(JSON.parse(row.snapshot).context)
    )
      throw fail(409, 'Ce modèle ne correspond pas à la demande.');
    try {
      if (circuit.vat) await validateVatBinding(circuit);
      else await validateRoyaltyCircuitBinding(circuit);
    } catch {
      throw fail(400, 'Le modèle ne correspond pas au contrôle financé.');
    }
    res.json({ hash: await circuitHash(circuit), stored: false });
  });
  // Bound memory use for UltraHonk and re-check permissions after waiting.
  let pending = 0,
    queue = Promise.resolve();
  async function check(actor, submitted) {
    const { receipt, proof } = repo.prepareFunded(actor, submitted);
    if (receipt) return receipt;
    if (pending >= 6) throw fail(503, 'Vérification occupée. Réessayez dans un instant.');
    pending++;
    const task = queue.then(async () => {
      const current = repo.prepareFunded(actor, submitted);
      if (current.receipt) return current.receipt;
      const compiled = await compiler.compile(proof.circuit, proof.engine);
      const { createNoirNode } = await import('../../zk/noir/node.mjs');
      const registry = createEngineRegistry([createNoirNode()], ['verify']);
      let verdict;
      try {
        verdict = await executeZkOperation(
          { mode: 'verify', envelope: proof, compiled, issuers: repo.listIssuers() },
          registry,
        );
      } catch {
        throw fail(422, 'Impossible de vérifier la preuve. Aucun contrôle consommé.');
      }
      if (!verdict.proofValid) throw fail(422, 'Preuve invalide. Aucun contrôle consommé.');
      if (!verdict.valid) throw fail(422, verdict.sources?.[0]?.reason ?? 'Source non approuvée.');
      return repo.recordFunded(actor, proof);
    });
    queue = task
      .catch(() => {})
      .finally(() => {
        pending--;
      });
    return task;
  }
  app.post('/api/proofs', auth, scoped, createLimit(15), async (req, res) => {
    const data = funded.extend({ envelope: z.unknown() }).parse(req.body);
    const proof = input(() => parseProof(data.envelope));
    res.json(await check({ ...data.funding, user: req.user.id }, proof));
  });
  app.post(
    '/api/organizations/:org/requests/:request/verify',
    auth,
    createLimit(15),
    async (req, res) => {
      const data = z.strictObject({ revision, confirmUnits: z.literal(1) }).parse(req.body);
      res.json(
        await check({
          org: req.params.org,
          requestId: req.params.request,
          revision: data.revision,
          user: req.user.id,
        }),
      );
    },
  );
  const currentPlan = (userId) => {
    const user = repo.userById(userId);
    if (!sessions.view(user)?.active) throw fail(402, 'Un abonnement actif est nécessaire.');
    return planFor(sessions.view(user).plan);
  };
  app.post('/api/prover/authorize', auth, paid, (req, res) => {
    const now = Date.now();
    res.json(
      repo.reserveProof(
        req.user.id,
        monthWindow(now).period,
        now,
        planFor(sessions.view(req.user).plan).generations,
      ),
    );
  });
  app.post('/api/prover/finish', auth, (req, res) => {
    const { token, complete } = proofAction.parse(req.body);
    if (complete && !sessions.view(req.user)?.active)
      throw fail(
        402,
        'Votre accès a expiré. Choisissez un abonnement pour générer de nouvelles preuves.',
      );
    repo.finishProof(req.user.id, token, complete, Date.now());
    res.json({ ok: true });
  });
  app.get('/api/circuits', auth, (req, res) => res.json(repo.listCircuits(req.user.id)));
  app.post('/api/circuits', auth, paid, async (req, res) => {
    const schema = input(() => validateCircuit(req.body)),
      hash = await circuitHash(schema);
    const { created, ...record } = repo.saveCircuit(
      req.user.id,
      hash,
      schema,
      currentPlan(req.user.id).circuits,
    );
    res.status(created ? 201 : 200).json(record);
  });
  app.delete('/api/circuits/:id', auth, (req, res) => {
    repo.deleteCircuit(req.user.id, req.params.id);
    res.json({ ok: true });
  });
  app.post('/api/compile', createLimit(15), async (req, res) => {
    const engine = req.query.engine ?? req.body?.engine ?? ENGINE;
    if (typeof engine !== 'string') throw fail(400, 'Moteur invalide.');
    res.json(await compiler.compile(req.body, engine));
  });
  app.get('/api/proofs', auth, (req, res) => res.json(repo.listProofs(req.user.id)));
  app.post('/api/proofs', auth, paid, async (req, res) => {
    const envelope = input(() => parseProof(req.body));
    if (!compiler.engines.includes(envelope.engine))
      throw fail(400, 'Moteur ZK non pris en charge.');
    if ((await circuitHash(envelope.circuit)) !== envelope.circuitHash)
      throw fail(400, 'Empreinte du circuit incorrecte.');
    res.status(201).json(repo.saveProof(req.user.id, envelope, currentPlan(req.user.id).proofs));
  });
  app.delete('/api/proofs/:id', auth, (req, res) => {
    repo.deleteProof(req.user.id, req.params.id);
    res.json({ ok: true });
  });
}
