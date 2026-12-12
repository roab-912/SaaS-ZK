import { test, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../server/database.mjs';
test('idempotent schema preserves accounts and enforces foreign keys', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clair-db-test-')),
    path = join(dir, 'nested', 'test.sqlite');
  let db = openDatabase(path);
  try {
    db.prepare('INSERT INTO users(id,email,password,created) VALUES(?,?,?,?)').run(
      'a',
      'a@test.fr',
      'legacy',
      'today',
    );
    expect(() => db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('x', 'absent', 1)).toThrow();
    db.close();
    db = openDatabase(path);
    expect(db.prepare('SELECT email FROM users WHERE id=?').get('a').email).toBe('a@test.fr');
    expect(db.prepare('PRAGMA user_version').get().user_version).toBe(5);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migration upgrades the original v1 users table without losing records', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'clair-db-v1-')),
    path = join(dir, 'legacy.sqlite');
  let db = new DatabaseSync(path);
  try {
    db.exec(
      "CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created TEXT NOT NULL,customer TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'inactive',expires INTEGER NOT NULL DEFAULT 0,subscription TEXT); PRAGMA user_version=1;",
    );
    db.prepare(
      'INSERT INTO users(id,email,password,created,status,expires) VALUES(?,?,?,?,?,?)',
    ).run('old', 'old@test.fr', 'original-digest', 'original-date', 'active', 1000);
    db.close();
    db = openDatabase(path);
    expect(db.prepare('SELECT * FROM users WHERE id=?').get('old')).toMatchObject({
      email: 'old@test.fr',
      password: 'original-digest',
      status: 'active',
      expires: 1000,
      plan: 'essential',
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM proof_usage').get().count).toBe(0);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migration 5 adds invitation data to a v4 workspace without losing its draft', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'clair-db-v4-')),
    path = join(dir, 'workspace.sqlite');
  let db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created TEXT NOT NULL,customer TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'inactive',expires INTEGER NOT NULL DEFAULT 0,subscription TEXT,plan TEXT NOT NULL DEFAULT 'essential',trial_expires INTEGER NOT NULL DEFAULT 0,trial_used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE issuers(id TEXT PRIMARY KEY,name TEXT NOT NULL,jwk TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE organizations(id TEXT PRIMARY KEY,name TEXT NOT NULL);
      CREATE TABLE organization_members(org_id TEXT NOT NULL REFERENCES organizations,user_id TEXT NOT NULL REFERENCES users,role TEXT NOT NULL,PRIMARY KEY(org_id,user_id));
      CREATE TABLE pilot_periods(id TEXT PRIMARY KEY,org_id TEXT NOT NULL REFERENCES organizations,quote TEXT NOT NULL,starts TEXT NOT NULL,ends TEXT NOT NULL,units INTEGER NOT NULL,seats INTEGER NOT NULL,modules TEXT NOT NULL,granted_by TEXT NOT NULL REFERENCES users,granted_at INTEGER NOT NULL,activated_by TEXT REFERENCES users,activated_at INTEGER,UNIQUE(org_id,quote),UNIQUE(org_id,id));
      CREATE TABLE organization_sources(org_id TEXT NOT NULL REFERENCES organizations,issuer_id TEXT NOT NULL REFERENCES issuers,jwk TEXT NOT NULL,PRIMARY KEY(org_id,issuer_id));
      CREATE TABLE organization_partners(org_id TEXT NOT NULL REFERENCES organizations,reference TEXT NOT NULL,PRIMARY KEY(org_id,reference));
      CREATE TABLE control_requests(id TEXT PRIMARY KEY,org_id TEXT NOT NULL REFERENCES organizations,partner TEXT NOT NULL,contact TEXT NOT NULL,module TEXT NOT NULL,version INTEGER NOT NULL,issuer_id TEXT,state TEXT NOT NULL DEFAULT 'draft',period_id TEXT,created_by TEXT NOT NULL REFERENCES users,FOREIGN KEY(org_id,partner) REFERENCES organization_partners(org_id,reference),FOREIGN KEY(org_id,period_id) REFERENCES pilot_periods(org_id,id));
      CREATE TABLE control_events(request_id TEXT NOT NULL REFERENCES control_requests,event TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(request_id,event));
      INSERT INTO users(id,email,password,created) VALUES('u','u@example.test','digest','today');
      INSERT INTO organizations(id,name) VALUES('o','Atelier');
      INSERT INTO organization_members(org_id,user_id,role) VALUES('o','u','admin');
      INSERT INTO organization_partners(org_id,reference) VALUES('o','P-1');
      INSERT INTO control_requests(id,org_id,partner,contact,module,version,created_by) VALUES('r','o','P-1','p@example.test','royalties',1,'u');
      PRAGMA user_version=4;
    `);
    db.close();
    db = openDatabase(path);
    expect(db.prepare('PRAGMA user_version').get().user_version).toBe(5);
    expect(
      db
        .prepare('SELECT state,revision,period_start,context_hash FROM control_requests WHERE id=?')
        .get('r'),
    ).toMatchObject({
      state: 'draft',
      revision: 1,
      period_start: '1970-01-01',
      context_hash: null,
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM control_request_revisions').get().count).toBe(
      0,
    );
    expect(db.prepare('SELECT email FROM users WHERE id=?').get('u').email).toBe('u@example.test');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
