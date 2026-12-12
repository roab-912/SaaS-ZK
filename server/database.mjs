import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  // Idempotent v1 migration: preserves the tables and records of the original MVP.
  db.exec(
    "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created TEXT NOT NULL,customer TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'inactive',expires INTEGER NOT NULL DEFAULT 0,subscription TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS circuits(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),hash TEXT NOT NULL,schema TEXT NOT NULL,created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS proofs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),envelope TEXT NOT NULL,created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS issuers(id TEXT PRIMARY KEY,name TEXT NOT NULL,jwk TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS checkout_sessions(user_id TEXT PRIMARY KEY REFERENCES users(id),session_id TEXT NOT NULL); CREATE INDEX IF NOT EXISTS circuits_owner ON circuits(user_id); CREATE INDEX IF NOT EXISTS proofs_owner ON proofs(user_id); CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);",
  );
  // Additive v2 migration; existing users retain the essential plan.
  db.exec('BEGIN IMMEDIATE');
  try {
    if (
      !db
        .prepare('PRAGMA table_info(users)')
        .all()
        .some((c) => c.name === 'plan')
    )
      db.exec("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'essential'");
    if (
      !db
        .prepare('PRAGMA table_info(users)')
        .all()
        .some((c) => c.name === 'trial_expires')
    )
      db.exec('ALTER TABLE users ADD COLUMN trial_expires INTEGER NOT NULL DEFAULT 0');
    // Add an independent Stripe trial history flag; preserve the legacy column.
    if (
      !db
        .prepare('PRAGMA table_info(users)')
        .all()
        .some((c) => c.name === 'trial_used')
    )
      db.exec('ALTER TABLE users ADD COLUMN trial_used INTEGER NOT NULL DEFAULT 0');
    db.exec(
      'CREATE TABLE IF NOT EXISTS proof_usage(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),period TEXT NOT NULL,state TEXT NOT NULL,expires INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS proof_usage_owner ON proof_usage(user_id,period); PRAGMA user_version=3;',
    );
    db.exec(`
      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY, name TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS organization_members (
        org_id TEXT NOT NULL REFERENCES organizations, user_id TEXT NOT NULL REFERENCES users,
        role TEXT NOT NULL CHECK(role IN ('admin','manager')), PRIMARY KEY(org_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS memberships_by_user ON organization_members(user_id);
      CREATE TABLE IF NOT EXISTS pilot_periods (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations, quote TEXT NOT NULL,
        starts TEXT NOT NULL, ends TEXT NOT NULL CHECK(ends>=starts),
        units INTEGER NOT NULL CHECK(units>0), seats INTEGER NOT NULL CHECK(seats>0), modules TEXT NOT NULL,
        granted_by TEXT NOT NULL REFERENCES users, granted_at INTEGER NOT NULL,
        activated_by TEXT REFERENCES users, activated_at INTEGER,
        UNIQUE(org_id,quote), UNIQUE(org_id,id)
      );
      CREATE TABLE IF NOT EXISTS organization_sources (
        org_id TEXT NOT NULL REFERENCES organizations, issuer_id TEXT NOT NULL REFERENCES issuers,
        jwk TEXT NOT NULL, PRIMARY KEY(org_id,issuer_id)
      );
      CREATE TABLE IF NOT EXISTS organization_partners (
        org_id TEXT NOT NULL REFERENCES organizations, reference TEXT NOT NULL,
        PRIMARY KEY(org_id,reference)
      );
      CREATE TABLE IF NOT EXISTS control_requests (
        id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations, partner TEXT NOT NULL,
        contact TEXT NOT NULL, module TEXT NOT NULL, version INTEGER NOT NULL, issuer_id TEXT,
        state TEXT NOT NULL DEFAULT 'draft', period_id TEXT, created_by TEXT NOT NULL REFERENCES users,
        FOREIGN KEY(org_id,partner) REFERENCES organization_partners(org_id,reference),
        FOREIGN KEY(org_id,period_id) REFERENCES pilot_periods(org_id,id)
      );
      CREATE INDEX IF NOT EXISTS control_period_usage ON control_requests(org_id,period_id,state,partner);
      CREATE TABLE IF NOT EXISTS control_events (
        request_id TEXT NOT NULL REFERENCES control_requests, event TEXT NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY(request_id,event)
      );
      PRAGMA user_version=4;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  return db;
}
