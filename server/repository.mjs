import { randomBytes } from 'node:crypto';
import { fail } from './errors.mjs';
import { nextControlState } from '../shared/control-lifecycle.mjs';
const id = () => randomBytes(16).toString('hex');
export function createRepository(db) {
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const atomic = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const count = (table, userId) =>
    get('SELECT COUNT(*) AS count FROM ' + table + ' WHERE user_id=?', userId).count;
  const usage = (userId, period, now) =>
    get(
      "SELECT COUNT(*) AS used, COALESCE(SUM(state='pending'),0) AS pending FROM proof_usage WHERE user_id=? AND period=? AND (state='complete' OR expires>?)",
      userId,
      period,
      now,
    );
  const member = (org, user) =>
    get('SELECT role FROM organization_members WHERE org_id=? AND user_id=?', org, user);
  const currentPilot = (org, day) =>
    get(
      'SELECT * FROM pilot_periods WHERE org_id=? AND starts<=? AND ends>=? AND activated_at IS NOT NULL',
      org,
      day,
      day,
    );
  const reserved = "('invited','inProgress','awaitingVerification')";
  const pilotUsage = (org, period) =>
    get(
      `SELECT
    COUNT(CASE WHEN state IN ${reserved} THEN 1 END) AS reserved,
    COUNT(CASE WHEN state='verified' THEN 1 END) AS consumed,
    COUNT(DISTINCT partner) AS partners FROM control_requests WHERE org_id=? AND period_id=?
    AND (state IN ${reserved} OR state='verified')`,
      org,
      period,
    );
  const sourceApproved = (org, issuer) =>
    get(
      `SELECT 1 FROM organization_sources s JOIN issuers i
    ON i.id=s.issuer_id AND i.jwk=s.jwk WHERE i.approved=1 AND s.org_id=? AND s.issuer_id=?`,
      org,
      issuer,
    );
  return {
    membership: member,
    listOrganizations: (user) =>
      all(
        `SELECT o.id,o.name,m.role FROM organizations o JOIN organization_members m
      ON m.org_id=o.id WHERE m.user_id=? ORDER BY o.name,o.id`,
        user,
      ),
    createOrganization(name, user) {
      return atomic(() => {
        const org = id();
        run('INSERT INTO organizations VALUES(?,?)', org, name);
        run("INSERT INTO organization_members VALUES(?,?,'admin')", org, user);
        return { id: org, name, role: 'admin' };
      });
    },
    setMember(org, user, role) {
      return atomic(() => {
        if (
          role !== 'admin' &&
          member(org, user)?.role === 'admin' &&
          get("SELECT COUNT(*) AS n FROM organization_members WHERE org_id=? AND role='admin'", org)
            .n === 1
        )
          throw fail(409, 'Conservez au moins un administrateur.');
        if (role === 'remove')
          run('DELETE FROM organization_members WHERE org_id=? AND user_id=?', org, user);
        else
          run(
            'INSERT INTO organization_members VALUES(?,?,?) ON CONFLICT(org_id,user_id) DO UPDATE SET role=excluded.role',
            org,
            user,
            role,
          );
      });
    },
    grantPilot(org, terms, actor, now) {
      return atomic(() => {
        if (!get('SELECT id FROM organizations WHERE id=?', org))
          throw fail(404, 'Organisation inconnue.');
        const { quote, starts, ends, units, seats } = terms,
          modules = JSON.stringify([...terms.modules].sort());
        const previous = get('SELECT * FROM pilot_periods WHERE org_id=? AND quote=?', org, quote);
        if (
          previous &&
          previous.starts === starts &&
          previous.ends === ends &&
          previous.units === units &&
          previous.seats === seats &&
          previous.modules === modules
        )
          return previous.id;
        if (
          previous ||
          get(
            'SELECT id FROM pilot_periods WHERE org_id=? AND ends>=? AND starts<=?',
            org,
            starts,
            ends,
          )
        )
          throw fail(409, 'Devis déjà utilisé ou période déjà provisionnée.');
        const period = id();
        run(
          'INSERT INTO pilot_periods(id,org_id,quote,starts,ends,units,seats,modules,granted_by,granted_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
          period,
          org,
          quote,
          starts,
          ends,
          units,
          seats,
          modules,
          actor,
          now,
        );
        return period;
      });
    },
    activatePilot(org, period, actor, now) {
      const { changes } = run(
        `UPDATE pilot_periods SET activated_by=COALESCE(activated_by,?),activated_at=COALESCE(activated_at,?)
        WHERE org_id=? AND id=? AND ends>=?`,
        actor,
        now,
        org,
        period,
        new Date(now).toISOString().slice(0, 10),
      );
      if (!changes) throw fail(409, 'Devis indisponible ou expiré.');
    },
    setOrganizationSource(org, issuer, enabled) {
      if (!enabled)
        return run('DELETE FROM organization_sources WHERE org_id=? AND issuer_id=?', org, issuer);
      const { changes } = run(
        `INSERT INTO organization_sources SELECT ?,id,jwk FROM issuers WHERE id=? AND approved=1
        ON CONFLICT(org_id,issuer_id) DO UPDATE SET jwk=excluded.jwk`,
        org,
        issuer,
      );
      if (!changes) throw fail(400, 'Source non approuvée.');
    },
    organizationWorkspace(org, user) {
      const role = member(org, user)?.role;
      if (!role) throw fail(404, 'Espace introuvable.');
      const periods = all(
        'SELECT id,quote,starts,ends,units,seats,modules,activated_at FROM pilot_periods WHERE org_id=? ORDER BY starts DESC',
        org,
      ).map((p) => {
        const usage = pilotUsage(org, p.id);
        return {
          ...p,
          modules: JSON.parse(p.modules),
          ...usage,
          available: p.units - usage.reserved - usage.consumed,
        };
      });
      return {
        id: org,
        role,
        periods,
        sources: all(
          `SELECT i.id,i.name FROM issuers i JOIN organization_sources s ON s.issuer_id=i.id AND s.jwk=i.jwk
          WHERE s.org_id=? AND i.approved=1 ORDER BY i.name`,
          org,
        ),
        members:
          role === 'admin'
            ? all(
                'SELECT u.email,m.role FROM users u JOIN organization_members m ON u.id=m.user_id WHERE m.org_id=? ORDER BY u.email',
                org,
              )
            : [],
        requests: all(
          'SELECT id,module,version,partner,contact,issuer_id,state FROM control_requests WHERE org_id=? ORDER BY rowid DESC',
          org,
        ),
      };
    },
    createControlDraft(org, user, { module, partner, contact, issuer }, now) {
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const pilot = currentPilot(org, new Date(now).toISOString().slice(0, 10));
        if (!pilot || !JSON.parse(pilot.modules).includes(module))
          throw fail(409, 'Contrôle indisponible dans ce pilote.');
        if (issuer && !sourceApproved(org, issuer))
          throw fail(400, 'Source non approuvée pour cette organisation.');
        run('INSERT INTO organization_partners VALUES(?,?) ON CONFLICT DO NOTHING', org, partner);
        const request = id();
        run(
          'INSERT INTO control_requests(id,org_id,partner,contact,module,version,issuer_id,created_by) VALUES(?,?,?,?,?,1,?,?)',
          request,
          org,
          partner,
          contact,
          module,
          issuer ?? null,
          user,
        );
        return { id: request, state: 'draft' };
      });
    },
    // Called only by trusted services after authorizing the corresponding domain event.
    // No HTTP endpoint accepts verificationSucceeded or a payer from the browser.
    transitionControl(org, request, event, now) {
      return atomic(() => {
        const row = get('SELECT * FROM control_requests WHERE org_id=? AND id=?', org, request);
        if (!row) throw fail(404, 'Demande introuvable.');
        if (get('SELECT 1 FROM control_events WHERE request_id=? AND event=?', request, event))
          return row.state;
        let next;
        try {
          next = nextControlState(row.state, event);
        } catch {
          throw fail(409, 'Transition incompatible.');
        }
        let period = row.period_id;
        if (event === 'sent') {
          const pilot = currentPilot(row.org_id, new Date(now).toISOString().slice(0, 10));
          if (!pilot || !JSON.parse(pilot.modules).includes(row.module))
            throw fail(409, 'Droit pilote indisponible.');
          if ((row.module === 'vat' || row.issuer_id) && !sourceApproved(org, row.issuer_id))
            throw fail(409, 'Source approuvée requise.');
          const usage = pilotUsage(org, pilot.id);
          if (usage.reserved + usage.consumed >= pilot.units)
            throw fail(409, 'Capacité de contrôles épuisée.');
          if (
            usage.partners >= pilot.seats &&
            !get(
              `SELECT 1 FROM control_requests WHERE org_id=? AND period_id=?
            AND partner=? AND (state IN ${reserved} OR state='verified')`,
              org,
              pilot.id,
              row.partner,
            )
          )
            throw fail(409, 'Capacité de partenaires épuisée.');
          period = pilot.id;
        }
        run(
          'UPDATE control_requests SET state=?,period_id=? WHERE org_id=? AND id=?',
          next,
          period,
          org,
          request,
        );
        run('INSERT INTO control_events VALUES(?,?,?)', request, event, now);
        return next;
      });
    },
    userById: (userId) => get('SELECT * FROM users WHERE id=?', userId),
    updatePassword: (userId, previous, next) =>
      run('UPDATE users SET password=? WHERE id=? AND password=?', next, userId, previous),
    userByEmail: (email) => get('SELECT * FROM users WHERE email=?', email),
    createUser(email, password) {
      const userId = id();
      run(
        'INSERT INTO users(id,email,password,created) VALUES(?,?,?,?)',
        userId,
        email,
        password,
        new Date().toISOString(),
      );
      return this.userById(userId);
    },
    userForSession: (token, now) =>
      get(
        'SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token=? AND sessions.expires>?',
        token,
        now,
      ),
    createSession(token, userId, expires, now) {
      run('DELETE FROM sessions WHERE expires<?', now);
      run('INSERT INTO sessions VALUES(?,?,?)', token, userId, expires);
    },
    deleteSession: (token) => run('DELETE FROM sessions WHERE token=?', token),
    deleteUserSessions: (userId) => run('DELETE FROM sessions WHERE user_id=?', userId),

    markTrialUsed: (customer) => run('UPDATE users SET trial_used=1 WHERE customer=?', customer),
    setCustomer: (userId, customer) =>
      run('UPDATE users SET customer=? WHERE id=?', customer, userId),
    updateSubscription: (customer, status, expires, subscription, plan = 'essential') =>
      run(
        'UPDATE users SET status=?,expires=?,subscription=?,plan=? WHERE customer=?',
        status,
        expires,
        subscription,
        plan,
        customer,
      ),
    getCheckout: (userId) =>
      get('SELECT session_id FROM checkout_sessions WHERE user_id=?', userId)?.session_id,
    setCheckout: (userId, sessionId) =>
      run(
        'INSERT INTO checkout_sessions VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET session_id=excluded.session_id',
        userId,
        sessionId,
      ),
    listCircuits: (userId) =>
      all(
        'SELECT id,hash,schema,created FROM circuits WHERE user_id=? ORDER BY created DESC',
        userId,
      ).map((r) => ({ ...r, schema: JSON.parse(r.schema) })),
    saveCircuit(userId, hash, schema, limit = Infinity) {
      return atomic(() => {
        const existing = get('SELECT id FROM circuits WHERE user_id=? AND hash=?', userId, hash);
        if (existing) return { ...existing, hash, created: false };
        if (count('circuits', userId) >= limit)
          throw fail(409, 'Limite de circuits atteinte. Supprimez un circuit ou changez d’offre.');
        const circuitId = id();
        run(
          'INSERT INTO circuits VALUES(?,?,?,?,?)',
          circuitId,
          userId,
          hash,
          JSON.stringify(schema),
          new Date().toISOString(),
        );
        return { id: circuitId, hash, created: true };
      });
    },
    deleteCircuit: (userId, circuitId) =>
      run('DELETE FROM circuits WHERE id=? AND user_id=?', circuitId, userId),
    listProofs: (userId) =>
      all(
        'SELECT id,envelope,created FROM proofs WHERE user_id=? ORDER BY created DESC',
        userId,
      ).map((r) => ({ ...r, envelope: JSON.parse(r.envelope) })),
    saveProof(userId, envelope, limit = Infinity) {
      return atomic(() => {
        if (count('proofs', userId) >= limit)
          throw fail(
            409,
            'Limite de preuves archivées atteinte. Supprimez une archive ou changez d’offre.',
          );
        const proofId = id();
        run(
          'INSERT INTO proofs VALUES(?,?,?,?)',
          proofId,
          userId,
          JSON.stringify(envelope),
          new Date().toISOString(),
        );
        return { id: proofId };
      });
    },
    usage(userId, period, now) {
      const generations = usage(userId, period, now);
      return {
        circuits: count('circuits', userId),
        proofs: count('proofs', userId),
        generations: generations.used - generations.pending,
        pending: generations.pending,
      };
    },
    reserveProof(userId, period, now, limit) {
      return atomic(() => {
        run("DELETE FROM proof_usage WHERE state='pending' AND expires<=?", now);
        if (usage(userId, period, now).used >= limit)
          throw fail(
            409,
            'Quota mensuel de générations atteint. Attendez le mois suivant ou changez d’offre.',
          );
        const token = id();
        run(
          "INSERT INTO proof_usage VALUES(?,?,?,'pending',?)",
          token,
          userId,
          period,
          now + 10 * 60000,
        );
        return { token };
      });
    },
    finishProof(userId, token, complete, now) {
      if (complete) {
        const result = run(
          "UPDATE proof_usage SET state='complete' WHERE token=? AND user_id=? AND (state='complete' OR expires>?)",
          token,
          userId,
          now,
        );
        if (!result.changes)
          throw fail(409, 'Autorisation expirée ou inconnue. Relancez la génération.');
      } else
        run(
          "DELETE FROM proof_usage WHERE token=? AND user_id=? AND state='pending'",
          token,
          userId,
        );
    },
    adminStats(now, period) {
      return {
        users: get('SELECT COUNT(*) AS count FROM users').count,
        activeSubscriptions: get(
          "SELECT COUNT(*) AS count FROM users WHERE subscription IS NOT NULL AND status IN ('active','trialing') AND expires>?",
          now,
        ).count,
        circuits: get('SELECT COUNT(*) AS count FROM circuits').count,
        proofs: get('SELECT COUNT(*) AS count FROM proofs').count,
        generations: get(
          "SELECT COUNT(*) AS count FROM proof_usage WHERE state='complete' AND period=?",
          period,
        ).count,
        subscriptions: all(
          "SELECT plan, COUNT(*) AS count FROM users WHERE subscription IS NOT NULL AND status IN ('active','trialing') AND expires>? GROUP BY plan",
          now,
        ),
        statuses: all('SELECT status,COUNT(*) AS count FROM users GROUP BY status'),
      };
    },
    deleteProof: (userId, proofId) =>
      run('DELETE FROM proofs WHERE id=? AND user_id=?', proofId, userId),
    listIssuers: ({ includeRevoked = false } = {}) =>
      all(
        includeRevoked
          ? 'SELECT id,name,jwk,approved FROM issuers ORDER BY name,id'
          : 'SELECT id,name,jwk FROM issuers WHERE approved=1',
      ).map((r) => ({
        ...r,
        jwk: JSON.parse(r.jwk),
        ...(includeRevoked ? { approved: Boolean(r.approved) } : {}),
      })),
    saveIssuer: (row) =>
      run(
        'INSERT INTO issuers VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,jwk=excluded.jwk,approved=excluded.approved',
        row.id,
        row.name,
        JSON.stringify(row.jwk),
        Number(row.approved),
      ),
  };
}
