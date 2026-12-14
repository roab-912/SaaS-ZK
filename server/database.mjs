import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (db.prepare('PRAGMA user_version').get().user_version > 7) {
    db.close();
    throw Error(
      'Base créée par une version plus récente de Clair. Utilisez la version correspondante.',
    );
  }
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec('BEGIN IMMEDIATE');
  try {
    // Idempotent v1 migration: preserves the tables and records of the original MVP.
    db.exec(
      "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,created TEXT NOT NULL,customer TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'inactive',expires INTEGER NOT NULL DEFAULT 0,subscription TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS circuits(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),hash TEXT NOT NULL,schema TEXT NOT NULL,created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS proofs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),envelope TEXT NOT NULL,created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS issuers(id TEXT PRIMARY KEY,name TEXT NOT NULL,jwk TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS checkout_sessions(user_id TEXT PRIMARY KEY REFERENCES users(id),session_id TEXT NOT NULL); CREATE INDEX IF NOT EXISTS circuits_owner ON circuits(user_id); CREATE INDEX IF NOT EXISTS proofs_owner ON proofs(user_id); CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);",
    );
    // Additive v2 migration. Existing users retain the essential plan.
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
    const requestColumns = db.prepare('PRAGMA table_info(control_requests)').all();
    const addRequestColumn = (name, definition) => {
      if (!requestColumns.some((column) => column.name === name))
        db.exec(`ALTER TABLE control_requests ADD COLUMN ${name} ${definition}`);
    };
    addRequestColumn('period_start', "TEXT NOT NULL DEFAULT '1970-01-01'");
    addRequestColumn('period_end', "TEXT NOT NULL DEFAULT '1970-01-01'");
    addRequestColumn('due_date', "TEXT NOT NULL DEFAULT '1970-01-01'");
    addRequestColumn('parameters', "TEXT NOT NULL DEFAULT '{}'");
    addRequestColumn('source_mode', "TEXT NOT NULL DEFAULT 'declared'");
    addRequestColumn('required_documents', "TEXT NOT NULL DEFAULT '[]'");
    addRequestColumn('revision', 'INTEGER NOT NULL DEFAULT 1');
    addRequestColumn('context_hash', 'TEXT');
    addRequestColumn('recipient_user_id', 'TEXT REFERENCES users(id)');
    addRequestColumn('recipient_org_id', 'TEXT REFERENCES organizations(id)');
    addRequestColumn('recipient_company', 'TEXT');
    addRequestColumn('verify_until', 'INTEGER');
    addRequestColumn('previous_request', 'TEXT REFERENCES control_requests(id)');
    db.exec(`
      CREATE TABLE IF NOT EXISTS control_request_revisions (
        request_id TEXT NOT NULL REFERENCES control_requests(id), revision INTEGER NOT NULL,
        snapshot TEXT NOT NULL, context_hash TEXT NOT NULL,
        created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
        PRIMARY KEY(request_id,revision)
      );
      CREATE TABLE IF NOT EXISTS control_invitations (
        id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES control_requests(id),
        secret_hash TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','revoked','accepted','declined','expired')),
        created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL, responded_by TEXT REFERENCES users(id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_invitation_per_request
        ON control_invitations(request_id) WHERE status='active';
      CREATE INDEX IF NOT EXISTS invitations_expiry ON control_invitations(status,expires_at);
      CREATE INDEX IF NOT EXISTS requests_recipient ON control_requests(recipient_user_id,state);
      CREATE INDEX IF NOT EXISTS request_revisions_hash ON control_request_revisions(context_hash);
      CREATE TABLE IF NOT EXISTS control_deliveries (
        request_id TEXT PRIMARY KEY, revision INTEGER NOT NULL,
        envelope TEXT NOT NULL, delivery TEXT NOT NULL, report TEXT,
        FOREIGN KEY(request_id,revision) REFERENCES control_request_revisions(request_id,revision)
      );
      CREATE TABLE IF NOT EXISTS control_reviews (
        request_id TEXT NOT NULL REFERENCES control_deliveries(request_id),
        id TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES users(id),
        action TEXT NOT NULL CHECK(action IN ('accept','clarify','reply')),
        message TEXT NOT NULL, at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_acceptance ON control_reviews(request_id) WHERE action='accept';
      CREATE INDEX IF NOT EXISTS reviews_by_request ON control_reviews(request_id,at);
      PRAGMA user_version=6;
    `);
    // Keep the original reservation ledger. A Stripe cycle owns exactly one ledger period.
    db.exec(`
      CREATE TABLE IF NOT EXISTS organization_billing (
        org_id TEXT PRIMARY KEY REFERENCES organizations(id), customer TEXT UNIQUE,
        account TEXT NOT NULL DEFAULT '{}', writer TEXT, locked_until INTEGER NOT NULL DEFAULT 0,
        switched_at INTEGER, current_period TEXT,
        FOREIGN KEY(org_id,current_period) REFERENCES pilot_periods(org_id,id)
      );
      CREATE TABLE IF NOT EXISTS organization_cycles (
        period_id TEXT PRIMARY KEY REFERENCES pilot_periods(id), subscription TEXT NOT NULL,
        starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK(ends_at>starts_at),
        UNIQUE(subscription,starts_at)
      );
      CREATE TABLE IF NOT EXISTS organization_agreements (
        token TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id),
        actor_id TEXT NOT NULL REFERENCES users(id), accepted_at INTEGER NOT NULL,
        terms TEXT NOT NULL
      );
      PRAGMA user_version=7;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  return db;
}
