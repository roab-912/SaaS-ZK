import { DatabaseSync, backup } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile, chmod, rename } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = 'clair.sqlite';
async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
function inspect(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (
      integrity.length !== 1 ||
      integrity[0].integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Contrôle d’intégrité SQLite en échec.');
    const schema = db.prepare('PRAGMA user_version').get().user_version;
    if (
      schema > 7 ||
      !db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get()
    )
      throw Error('Base Clair incompatible.');
    return schema;
  } finally {
    db.close();
  }
}
// A newly created directory prevents replacing a live database or reusing its WAL.
export async function saveSnapshot(source, target) {
  const db = new DatabaseSync(source, { readOnly: true });
  const path = join(target, file);
  try {
    await mkdir(target, { mode: 0o700 });
    await backup(db, path);
  } finally {
    db.close();
  }
  await chmod(path, 0o600);
  // Ship a single SQLite file, independent of the live WAL and SHM sidecars.
  const snapshot = new DatabaseSync(path);
  try {
    snapshot.exec('PRAGMA journal_mode=DELETE');
  } finally {
    snapshot.close();
  }
  const summary = {
    format: 'clair-backup/1',
    createdAt: new Date().toISOString(),
    schema: inspect(path),
    sha256: await digest(path),
  };
  await writeFile(join(target, 'snapshot.json'), JSON.stringify(summary, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return summary;
}
export async function restoreSnapshot(source, target) {
  const summary = JSON.parse(await readFile(join(source, 'snapshot.json'), 'utf8'));
  if (summary.format !== 'clair-backup/1' || !/^[a-f0-9]{64}$/.test(summary.sha256))
    throw Error('Manifeste incompatible.');
  const path = join(target, 'restoration.partial');
  await mkdir(target, { mode: 0o700 });
  await copyFile(join(source, file), path, constants.COPYFILE_EXCL);
  await chmod(path, 0o600);
  if ((await digest(path)) !== summary.sha256)
    throw Error('Empreinte de sauvegarde incorrecte. Ne pas utiliser cette copie.');
  const schema = inspect(path);
  if (schema !== summary.schema) throw Error('Version SQLite incohérente.');
  const restored = join(target, file);
  await rename(path, restored);
  return { path: restored, schema, sha256: summary.sha256 };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [action, source, destination, ...extra] = process.argv.slice(2);
  if (!['backup', 'restore'].includes(action) || !source || !destination || extra.length)
    throw Error(
      'Utilisation de database-copy.mjs avec backup ou restore, une source et un nouveau dossier de destination.',
    );
  const result = await (action === 'backup' ? saveSnapshot : restoreSnapshot)(
    resolve(source),
    resolve(destination),
  );
  console.log(JSON.stringify(result));
}
