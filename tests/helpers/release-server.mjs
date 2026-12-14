// Isolated child process of the release exercise. No test-only HTTP routes.
import { once } from 'node:events';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createApp } from '../../server/app.mjs';
import { createCompiler } from '../../server/compiler.mjs';
import { openDatabase } from '../../server/database.mjs';
import { createRepository } from '../../server/repository.mjs';
import { hashPassword } from '../../server/passwords.mjs';
import { compileNoir } from '../../zk/noir/compiler.mjs';
import { ENGINE } from '../../shared/engines.mjs';
import { saveSnapshot } from '../../scripts/database-copy.mjs';

if (!process.send) throw Error('Lancer npm run test:release.');
const [{ path, issuer, password }] = await once(process, 'message');
const db = openDatabase(path);
const repo = createRepository(db);
const email = 'operator@example.test';
let admin = repo.userByEmail(email);
if (!admin) {
  admin = repo.createUser(email, await hashPassword(password));
  repo.saveIssuer(issuer);
}
const metrics = { waitMs: [], writeMs: [], busy: 0, logCount: 0 };
const context = new AsyncLocalStorage();
const compiler = createCompiler({
  adapters: [
    {
      id: ENGINE,
      compile(circuit) {
        metrics.waitMs.push(performance.now() - context.getStore());
        return compileNoir(circuit);
      },
    },
  ],
});
const instrumented = {
  engines: compiler.engines,
  compile(...args) {
    return context.run(performance.now(), () => compiler.compile(...args));
  },
};
const exec = db.exec.bind(db);
db.exec = (sql) => {
  const start = performance.now();
  try {
    return exec(sql);
  } catch (error) {
    if (error.errcode === 5 || error.errcode === 6) metrics.busy++;
    throw error;
  } finally {
    if (sql === 'BEGIN IMMEDIATE') metrics.writeMs.push(performance.now() - start);
  }
};
function log(...args) {
  metrics.logCount++;
  process.send({ log: JSON.stringify(args) });
}
const { app } = createApp({
  database: db,
  compiler: instrumented,
  appUrl: 'http://localhost:3000',
  env: { BILLING_MODE: 'demo', ADMIN_USER_IDS: admin.id },
  logger: { info: log, warn: log, error: log },
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseline = process.cpuUsage();
const initialRss = process.memoryUsage.rss();
let peakRss = initialRss;
const sampler = setInterval(() => {
  peakRss = Math.max(peakRss, process.memoryUsage.rss());
}, 20);
process.on('disconnect', () => process.exit(0));
process.on('message', async (message) => {
  if (message.backup) {
    const summary = await saveSnapshot(path, message.backup);
    process.send({ reply: summary });
  } else if (message.stats) {
    const { user, system } = process.cpuUsage(baseline);
    process.send({
      reply: {
        ...metrics,
        initialRss,
        peakRss: Math.max(peakRss, process.resourceUsage().maxRSS * 1024),
        cpuMs: (user + system) / 1000,
        dbBytes:
          db.prepare('PRAGMA page_size').get().page_size *
          db.prepare('PRAGMA page_count').get().page_count,
      },
    });
  } else if (message.close) {
    clearInterval(sampler);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  }
});
process.send({ reply: 'http://127.0.0.1:' + server.address().port + '/api' });
