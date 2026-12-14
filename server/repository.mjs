import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail } from './errors.mjs';
import { nextControlState } from '../shared/control-lifecycle.mjs';
import { canonical } from '../shared/circuit-model.mjs';
import { currentControl, getControl } from '../shared/control-catalog.mjs';
const id = () => randomBytes(16).toString('hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const secretMatches = (secret, expected) => {
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return false;
  return timingSafeEqual(Buffer.from(digest(secret), 'hex'), Buffer.from(expected, 'hex'));
};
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
  // Only new commitments use the effective entitlement. An invitation always
  // references its original period, including after a renewal or cancellation.
  const currentPeriod = (org, now) => {
    const day = new Date(now).toISOString().slice(0, 10);
    return get(
      `SELECT p.*, c.starts_at FROM pilot_periods p
       LEFT JOIN organization_cycles c ON c.period_id=p.id
       LEFT JOIN organization_billing b ON b.org_id=p.org_id
       LEFT JOIN organization_cycles latest ON latest.period_id=b.current_period
       WHERE p.org_id=? AND p.activated_at IS NOT NULL AND (
        ((b.switched_at IS NULL OR b.switched_at>?) AND c.period_id IS NULL AND p.starts<=? AND p.ends>=?)
        OR (b.switched_at<=? AND c.starts_at<=? AND c.ends_at>? AND
          (b.current_period=p.id OR (c.subscription=latest.subscription AND c.ends_at=latest.starts_at)))
       )`,
      org,
      now,
      day,
      day,
      now,
      now,
      now,
    );
  };
  const checkServiceDates = (period, start, end, status) => {
    // Annual access controls when the request is sent, including audits of a past quarter.
    if (period.starts_at === null && (start < period.starts || end > period.ends))
      throw fail(status, 'La période doit rester dans le pilote.');
  };
  const reserved = "('invited','inProgress','awaitingVerification')";
  // A delivery replaces the inclusive UTC due date with an exact verification deadline.
  const deadline = "COALESCE(verify_until,unixepoch(due_date,'+1 day')*1000)";
  const pilotUsage = (org, period, now = Date.now()) =>
    get(
      `SELECT
    COUNT(CASE WHEN state IN ${reserved} AND ${deadline}>? THEN 1 END) AS reserved,
    COUNT(CASE WHEN state='verified' THEN 1 END) AS consumed,
    COUNT(DISTINCT CASE WHEN state='verified' OR (state IN ${reserved} AND ${deadline}>?) THEN partner END) AS partners
    FROM control_requests WHERE org_id=? AND period_id=?
    AND (state IN ${reserved} OR state='verified')`,
      now,
      now,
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
  const sourceKeyHash = (org, issuer) => {
    const source = get(
      'SELECT jwk FROM organization_sources WHERE org_id=? AND issuer_id=?',
      org,
      issuer,
    );
    return source ? digest(canonical(JSON.parse(source.jwk))) : null;
  };
  const normalizeDraft = (org, data, now) => {
    const version = data.version ?? currentControl(data.module).version;
    const definition = getControl(data.module, version);
    const today = new Date(now).toISOString().slice(0, 10);
    const periodStart = data.periodStart ?? today;
    const periodEnd = data.periodEnd ?? periodStart;
    const dueDate = data.dueDate ?? periodEnd;
    const sourceMode =
      data.sourceMode ?? (data.issuer ? 'signed' : data.module === 'vat' ? 'signed' : 'declared');
    const parameters =
      data.parameters ??
      (data.module === 'vat'
        ? { currency: 'EUR' }
        : {
            currency: 'EUR',
            contractId: 'pilot-contract',
            contractVersion: '1',
            productReference: data.partner,
            rateBps: 0,
          });
    if (periodStart > periodEnd || dueDate < periodEnd || dueDate < today)
      throw fail(400, 'Vérifiez la période et la date limite.');
    if (!definition.sourceModes.includes(sourceMode))
      throw fail(400, 'Origine des données non acceptée pour ce contrôle.');
    const checkedParameters = (() => {
      try {
        return definition.parameters.parse(parameters);
      } catch {
        throw fail(400, 'Les paramètres du contrôle sont incomplets ou invalides.');
      }
    })();
    if (sourceMode === 'signed' && (!data.issuer || !sourceApproved(org, data.issuer)))
      throw fail(400, 'Choisissez une source approuvée pour signer les données.');
    if (sourceMode === 'declared' && data.issuer)
      throw fail(400, 'Retirez la source ou choisissez les données signées.');
    const requiredDocuments = data.requiredDocuments ?? [definition.importGuide];
    if (
      !Array.isArray(requiredDocuments) ||
      requiredDocuments.length > 10 ||
      requiredDocuments.some((document) => typeof document !== 'string' || document.length > 300)
    )
      throw fail(400, 'La liste des pièces à préparer est invalide.');
    return {
      module: data.module,
      version,
      partner: data.partner,
      contact: data.contact.toLowerCase(),
      issuer: data.issuer ?? null,
      periodStart,
      periodEnd,
      dueDate,
      parameters: checkedParameters,
      sourceMode,
      requiredDocuments,
    };
  };
  const makeInvitation = (requestId, actor, expiresAt, now) => {
    const invitationId = id(),
      secret = randomBytes(32).toString('hex');
    run(
      "INSERT INTO control_invitations(id,request_id,secret_hash,status,created_by,created_at,expires_at) VALUES(?,?,?,'active',?,?,?)",
      invitationId,
      requestId,
      digest(secret),
      actor,
      now,
      expiresAt,
    );
    return { id: invitationId, secret, expiresAt };
  };
  const transition = (org, request, event, now) => {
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
      const pilot = currentPeriod(row.org_id, now);
      if (!pilot || !JSON.parse(pilot.modules).includes(row.module))
        throw fail(409, 'Droit de contrôle indisponible pour cette organisation.');
      if (
        (row.module === 'vat' || row.source_mode === 'signed') &&
        !sourceApproved(org, row.issuer_id)
      )
        throw fail(409, 'Source approuvée requise.');
      checkServiceDates(pilot, row.period_start, row.period_end, 409);
      const usage = pilotUsage(org, pilot.id, now);
      if (usage.reserved + usage.consumed >= pilot.units)
        throw fail(409, 'Capacité de contrôles épuisée.');
      if (usage.partners > pilot.seats) throw fail(409, 'Capacité de partenaires épuisée.');
      if (
        usage.partners >= pilot.seats &&
        !get(
          `SELECT 1 FROM control_requests WHERE org_id=? AND period_id=?
          AND partner=? AND ((state IN ${reserved} AND ${deadline}>?) OR state='verified')`,
          org,
          pilot.id,
          row.partner,
          now,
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
  };
  const expireRequest = (request, now) => {
    const row = get(
      `SELECT id,state,${deadline} AS deadline FROM control_requests WHERE id=?`,
      request,
    );
    if (
      !row ||
      !['invited', 'inProgress', 'awaitingVerification'].includes(row.state) ||
      row.deadline > now
    )
      return false;
    run("UPDATE control_requests SET state='expired' WHERE id=?", request);
    run(
      "UPDATE control_invitations SET status='expired' WHERE request_id=? AND status='active'",
      request,
    );
    run('INSERT OR IGNORE INTO control_events VALUES(?,?,?)', request, 'expired', now);
    return true;
  };
  const expireDueRequests = (now) => {
    const expired = all(
      `SELECT id FROM control_requests WHERE state IN ${reserved} AND ${deadline}<=?`,
      now,
    );
    if (expired.length)
      atomic(() => {
        for (const row of expired) expireRequest(row.id, now);
      });
  };
  const inviteRecord = (publicId, secret) => {
    const invitation = get('SELECT * FROM control_invitations WHERE id=?', publicId);
    if (!invitation || !secretMatches(secret, invitation.secret_hash))
      throw fail(404, 'Invitation introuvable ou invalide.');
    return invitation;
  };
  const invitationDetails = (invitation) => {
    const row = get(
      `SELECT r.*,o.name AS organization_name,i.name AS issuer_name,p.quote AS pilot_quote
      FROM control_requests r JOIN organizations o ON o.id=r.org_id
      JOIN pilot_periods p ON p.id=r.period_id
      LEFT JOIN issuers i ON i.id=r.issuer_id WHERE r.id=?`,
      invitation.request_id,
    );
    if (!row) throw fail(404, 'Invitation introuvable ou invalide.');
    const definition = getControl(row.module, row.version);
    return {
      id: invitation.id,
      requestId: row.id,
      state: row.state,
      organization: row.organization_name,
      question: definition.question,
      module: row.module,
      version: row.version,
      moduleTitle: definition.title,
      partner: row.partner,
      quote: row.pilot_quote,
      funding: {
        organization: row.organization_name,
        quote: row.pilot_quote,
        units: 1,
      },
      contact: row.contact,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      dueDate: row.due_date,
      free: true,
      importGuide: definition.importGuide,
      requiredDocuments: JSON.parse(row.required_documents),
      publicFields: [...definition.publicFields],
      sourceMode: row.source_mode,
      issuer: row.source_mode === 'signed' ? row.issuer_name : null,
      parameters: JSON.parse(row.parameters),
      revision: row.revision,
      contextHash: row.context_hash,
      expiresAt: invitation.expires_at,
    };
  };
  const currentSource = (record, now) => {
    const { org_id: org, issuer_id: issuer, expected_key: hash, issuer_key: key } = record;
    if (!key) return 'unknown';
    if (!record.approved) return 'revoked';
    if (!hash || digest(canonical(JSON.parse(key))) !== hash) return 'rotated';
    if (!sourceApproved(org, issuer)) return 'withdrawn';
    if (!(Date.parse(record.expires) > now)) return 'expired';
    return 'approved';
  };
  const history = (request, manager, now) => {
    const record = get(
      `SELECT d.delivery,d.report,r.org_id,r.issuer_id,i.approved,i.jwk AS issuer_key,
        json_extract(s.snapshot,'$.context.source.keyHash') AS expected_key,
        coalesce(json_extract(d.envelope,'$.vatManifest.expiresAt'),
          json_extract(d.envelope,'$.royaltyManifest.expiresAt')) AS expires
       FROM control_deliveries d JOIN control_requests r ON d.request_id=r.id
       JOIN control_request_revisions s ON s.request_id=r.id AND s.revision=r.revision
       LEFT JOIN issuers i ON i.id=r.issuer_id WHERE d.request_id=?`,
      request,
    );
    if (!record) return {};
    return {
      delivery: JSON.parse(record.delivery),
      ...(record.issuer_id ? { currentSource: currentSource(record, now) } : {}),
      ...(manager && record.report ? { report: JSON.parse(record.report) } : {}),
      reviews: all(
        'SELECT action,message,at FROM control_reviews WHERE request_id=? ORDER BY rowid',
        request,
      ),
    };
  };
  // The same checks run before expensive cryptography and under the write lock afterwards.
  const dossier = ({ org, user, requestId, revision }) => {
    const row = get(
      `SELECT r.*,s.snapshot,${deadline} AS deadline
      FROM control_requests r JOIN control_request_revisions s
      ON s.request_id=r.id AND s.revision=r.revision AND s.context_hash=r.context_hash
      WHERE r.id=?`,
      requestId,
    );
    if (!row || (org ? row.org_id !== org || !member(org, user) : row.recipient_user_id !== user))
      throw fail(404, 'Dossier introuvable.');
    if (row.revision !== revision || !getControl(row.module, row.version).requestCircuit)
      throw fail(409, 'La demande ou sa révision ne correspond pas à ce contrôle.');
    const snapshot = JSON.parse(row.snapshot);
    if (
      snapshot.funding.periodId !== row.period_id ||
      snapshot.funding.organizationId !== row.org_id
    )
      throw fail(409, 'La réservation ne correspond pas au dossier.');
    return row;
  };
  const checkFunding = (actor, now, envelope) => {
    const row = dossier(actor);
    const record = get('SELECT * FROM control_deliveries WHERE request_id=?', row.id);
    const manager = Boolean(actor.org);
    if (manager && record?.report) return { receipt: JSON.parse(record.report) };
    if (!manager && record && envelope) {
      const receipt = JSON.parse(record.delivery);
      if (receipt.proofHash !== digest(canonical(envelope)))
        throw fail(409, 'Une autre réponse est déjà archivée. Demandez une nouvelle révision.');
      return { receipt };
    }
    if (row.deadline <= now || row.state === 'expired')
      throw fail(409, 'Délai dépassé. Aucun contrôle consommé.');
    if (row.state !== (manager ? 'awaitingVerification' : 'inProgress') || (manager && !record))
      throw fail(409, 'Ce dossier n’est plus ouvert pour cette opération.');
    const context = JSON.parse(row.snapshot).context;
    if (
      row.source_mode === 'signed' &&
      (!sourceApproved(row.org_id, row.issuer_id) ||
        sourceKeyHash(row.org_id, row.issuer_id) !== context.source.keyHash)
    )
      throw fail(
        409,
        'La source convenue ou sa clé n’est plus approuvée. Aucun contrôle consommé.',
      );
    const proof = manager ? JSON.parse(record.envelope) : envelope;
    if (proof) {
      const config = proof.circuit.royalties ?? proof.circuit.vat;
      if (
        !config ||
        config.requestContextHash !== row.context_hash ||
        canonical(config.requestContext) !== canonical(context)
      )
        throw fail(409, 'La preuve ne correspond pas au contexte figé de la demande.');
      const manifest = proof.royaltyManifest ?? proof.vatManifest;
      if (manifest && Date.parse(manifest.expiresAt) <= now)
        throw fail(409, 'La signature du lot a expiré.');
    }
    return { row, proof };
  };
  return {
    membership: member,
    hasOrganizationCustomer: (org) =>
      !!get('SELECT 1 FROM organization_billing WHERE org_id=? AND customer IS NOT NULL', org),
    organizationForCustomer: (customer) =>
      get('SELECT org_id FROM organization_billing WHERE customer=?', customer)?.org_id,
    lockOrganizationBilling(org, now) {
      return atomic(() => {
        const writer = id();
        run('INSERT OR IGNORE INTO organization_billing(org_id) VALUES(?)', org);
        const row = get(
          `UPDATE organization_billing SET writer=?,locked_until=?
          WHERE org_id=? AND locked_until<=? RETURNING customer,account`,
          writer,
          now + 180000,
          org,
          now,
        );
        if (!row)
          throw fail(409, 'Une opération de facturation est en cours. Réessayez dans un instant.');
        return { org, writer, customer: row.customer, account: JSON.parse(row.account) };
      });
    },
    unlockOrganizationBilling({ org, writer }) {
      run(
        'UPDATE organization_billing SET writer=NULL,locked_until=0 WHERE org_id=? AND writer=?',
        org,
        writer,
      );
    },
    persistOrganizationBilling({ org, writer, customer, account }, { agreement, cycle } = {}) {
      return atomic(() => {
        const updated = run(
          `UPDATE organization_billing SET customer=?,account=? WHERE org_id=? AND writer=?`,
          customer,
          JSON.stringify(account),
          org,
          writer,
        );
        if (!updated.changes) throw fail(409, 'Facturation actualisée par une autre opération.');
        if (agreement)
          run(
            `INSERT INTO organization_agreements(token,org_id,actor_id,accepted_at,terms) VALUES(?,?,?,?,?)`,
            agreement.token,
            org,
            agreement.actor,
            agreement.at,
            JSON.stringify(agreement.terms),
          );
        if (cycle === undefined) return;
        if (cycle === null) {
          run('UPDATE organization_billing SET current_period=NULL WHERE org_id=?', org);
          return;
        }
        const { subscription, start, end, offer, actor, at } = cycle;
        const found = get(
          `SELECT p.id,p.org_id FROM organization_cycles c JOIN pilot_periods p
          ON p.id=c.period_id WHERE c.subscription=? AND c.starts_at=?`,
          subscription,
          start,
        );
        if (found && found.org_id !== org)
          throw fail(409, 'Période incompatible avec cette organisation.');
        const period = found?.id ?? id();
        const day = (t) => new Date(t).toISOString().slice(0, 10);
        const modules = JSON.stringify(offer.modules);
        const quote = 'Forfait annuel · ' + period.slice(0, 8);
        if (!found) {
          run(
            `INSERT INTO pilot_periods(id,org_id,quote,starts,ends,units,seats,modules,granted_by,granted_at,activated_by,activated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
            period,
            org,
            quote,
            day(start),
            day(end - 1),
            offer.units,
            offer.seats,
            modules,
            actor,
            at,
            actor,
            at,
          );
          run(
            'INSERT INTO organization_cycles(period_id,subscription,starts_at,ends_at) VALUES(?,?,?,?)',
            period,
            subscription,
            start,
            end,
          );
        } else {
          run(
            'UPDATE pilot_periods SET ends=?,units=?,seats=?,modules=? WHERE id=?',
            day(end - 1),
            offer.units,
            offer.seats,
            modules,
            period,
          );
          run('UPDATE organization_cycles SET ends_at=? WHERE period_id=?', end, period);
        }
        run(
          'UPDATE organization_billing SET current_period=?,switched_at=COALESCE(switched_at,?) WHERE org_id=?',
          period,
          start,
          org,
        );
      });
    },
    prepareFunded(actor, envelope) {
      const now = Date.now();
      expireDueRequests(now);
      return checkFunding(actor, now, envelope);
    },
    recordFunded(actor, envelope) {
      return atomic(() => {
        const now = Date.now();
        const { row, proof, receipt } = checkFunding(actor, now, envelope);
        if (receipt) return receipt;
        const proofHash = digest(canonical(proof));
        if (actor.org && proofHash !== digest(canonical(envelope)))
          throw fail(409, 'La remise a changé.');
        const observation = {
          id: id(),
          requestId: row.id,
          revision: row.revision,
          at: now,
          proofHash,
          contextHash: row.context_hash,
          proofValid: true,
          contextMatches: true,
          sourceMode: row.source_mode,
          issuerId: row.issuer_id,
          sourceApproved: row.source_mode === 'signed' ? true : null,
        };
        if (!actor.org) {
          const verifyUntil = now + 30 * 86400000;
          const delivery = { ...observation, verifyUntil, units: 0 };
          run(
            'INSERT INTO control_deliveries(request_id,revision,envelope,delivery) VALUES(?,?,?,?)',
            row.id,
            row.revision,
            JSON.stringify(proof),
            JSON.stringify(delivery),
          );
          run('UPDATE control_requests SET verify_until=? WHERE id=?', verifyUntil, row.id);
          transition(row.org_id, row.id, 'delivered', now);
          return delivery;
        }
        const fields = Object.fromEntries(proof.publicData.map(({ id, value }) => [id, value]));
        const report = {
          ...observation,
          periodId: row.period_id,
          verifiedBy: actor.user,
          units: 1,
          ...(proof.circuit.vat
            ? {
                salesCents: fields.sales_vat,
                creditCents: fields.credit_vat,
                invoiceCount: fields.invoice_count,
                amountCents: fields.sales_vat - fields.credit_vat,
              }
            : { amountCents: fields.royalty_amount_cents * (fields.royalty_negative ? -1 : 1) }),
          companyId: proof.royaltyManifest?.companyId ?? proof.vatManifest?.companyId ?? null,
        };
        transition(row.org_id, row.id, 'verificationSucceeded', now);
        run(
          'UPDATE control_deliveries SET report=? WHERE request_id=?',
          JSON.stringify(report),
          row.id,
        );
        return report;
      });
    },
    publicControlProof(actor) {
      const row = dossier(actor);
      if (!actor.org || row.state !== 'verified')
        throw fail(409, 'Vérifiez le résultat avant de le partager.');
      return JSON.parse(
        get(
          'SELECT envelope FROM control_deliveries WHERE request_id=? AND report IS NOT NULL',
          row.id,
        ).envelope,
      );
    },
    reviewControl(actor, action, message) {
      return atomic(() => {
        const row = dossier(actor);
        const latest = get(
          'SELECT action FROM control_reviews WHERE request_id=? ORDER BY rowid DESC LIMIT 1',
          row.id,
        );
        if (
          row.state !== 'verified' ||
          latest?.action === 'accept' ||
          (action === 'reply' ? actor.org || latest?.action !== 'clarify' : !actor.org)
        )
          throw fail(409, 'Cette décision est indisponible pour le dossier.');
        run(
          'INSERT INTO control_reviews VALUES(?,?,?,?,?,?)',
          row.id,
          id(),
          actor.user,
          action,
          message,
          Date.now(),
        );
        return { ok: true };
      });
    },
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
          get('SELECT 1 FROM organization_billing WHERE org_id=? AND switched_at IS NOT NULL', org)
        )
          throw fail(409, 'Cette organisation est passée au forfait annuel.');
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
        WHERE org_id=? AND id=? AND ends>=? AND NOT EXISTS
          (SELECT 1 FROM organization_billing b WHERE b.org_id=pilot_periods.org_id AND b.switched_at IS NOT NULL)`,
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
    organizationWorkspace(org, user, now = Date.now()) {
      expireDueRequests(now);
      const role = member(org, user)?.role;
      if (!role) throw fail(404, 'Espace introuvable.');
      const current = currentPeriod(org, now)?.id;
      const annual = !!get(
        'SELECT 1 FROM organization_billing WHERE org_id=? AND switched_at<=?',
        org,
        now,
      );
      const periods = all(
        `SELECT p.id,quote,starts,ends,units,seats,modules,activated_at,c.starts_at,c.ends_at
         FROM pilot_periods p LEFT JOIN organization_cycles c ON c.period_id=p.id
         WHERE org_id=? ORDER BY starts DESC`,
        org,
      ).map((p) => {
        const usage = pilotUsage(org, p.id, now);
        return {
          ...p,
          current: p.id === current,
          annual: p.starts_at !== null,
          modules: JSON.parse(p.modules),
          ...usage,
          available: Math.max(0, p.units - usage.reserved - usage.consumed),
        };
      });
      return {
        id: org,
        role,
        periods,
        annual,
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
          `SELECT id,module,version,partner,contact,issuer_id,state,period_start,period_end,due_date,
          source_mode,required_documents,parameters,revision,context_hash,recipient_user_id,recipient_company,previous_request,verify_until
          FROM control_requests WHERE org_id=? ORDER BY rowid DESC`,
          org,
        ).map((request) => ({
          ...request,
          ...history(request.id, true, now),
          parameters: JSON.parse(request.parameters),
          required_documents: JSON.parse(request.required_documents),
        })),
      };
    },
    createControlDraft(org, user, data, now) {
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const pilot = currentPeriod(org, now);
        if (!pilot || !JSON.parse(pilot.modules).includes(data.module))
          throw fail(409, 'Contrôle indisponible dans ce forfait.');
        const draft = normalizeDraft(org, data, now);
        checkServiceDates(pilot, draft.periodStart, draft.periodEnd, 400);
        run(
          'INSERT INTO organization_partners VALUES(?,?) ON CONFLICT DO NOTHING',
          org,
          draft.partner,
        );
        const request = id();
        let revision = 1;
        if (data.previousRequest) {
          const parent = get(
            'SELECT * FROM control_requests WHERE org_id=? AND id=?',
            org,
            data.previousRequest,
          );
          if (
            !parent ||
            parent.module !== draft.module ||
            !['verified', 'expired', 'cancelled', 'awaitingVerification', 'declined'].includes(
              parent.state,
            )
          )
            throw fail(409, 'Demande précédente incompatible.');
          revision = parent.revision + 1;
        }
        run(
          `INSERT INTO control_requests(
            id,org_id,partner,contact,module,version,issuer_id,created_by,period_start,period_end,due_date,
            parameters,source_mode,required_documents,previous_request,revision
          ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          request,
          org,
          draft.partner,
          draft.contact,
          draft.module,
          draft.version,
          draft.issuer,
          user,
          draft.periodStart,
          draft.periodEnd,
          draft.dueDate,
          JSON.stringify(draft.parameters),
          draft.sourceMode,
          JSON.stringify(draft.requiredDocuments),
          data.previousRequest ?? null,
          revision,
        );
        return { id: request, state: 'draft' };
      });
    },
    updateControlDraft(org, request, user, data, now) {
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const row = get('SELECT * FROM control_requests WHERE org_id=? AND id=?', org, request);
        if (!row) throw fail(404, 'Demande introuvable.');
        if (row.state !== 'draft')
          throw fail(409, 'Une demande envoyée ne peut plus être modifiée.');
        if (
          row.previous_request &&
          (row.module !== data.module || row.version !== (data.version ?? row.version))
        )
          throw fail(409, 'Conservez le type de contrôle de la demande précédente.');
        const pilot = currentPeriod(org, now);
        if (!pilot || !JSON.parse(pilot.modules).includes(data.module))
          throw fail(409, 'Contrôle indisponible dans ce forfait.');
        const draft = normalizeDraft(org, data, now);
        checkServiceDates(pilot, draft.periodStart, draft.periodEnd, 400);
        run(
          'INSERT INTO organization_partners VALUES(?,?) ON CONFLICT DO NOTHING',
          org,
          draft.partner,
        );
        run(
          `UPDATE control_requests SET partner=?,contact=?,module=?,version=?,issuer_id=?,
          period_start=?,period_end=?,due_date=?,parameters=?,source_mode=?,required_documents=?,
          revision=revision+1,context_hash=NULL WHERE org_id=? AND id=? AND state='draft'`,
          draft.partner,
          draft.contact,
          draft.module,
          draft.version,
          draft.issuer,
          draft.periodStart,
          draft.periodEnd,
          draft.dueDate,
          JSON.stringify(draft.parameters),
          draft.sourceMode,
          JSON.stringify(draft.requiredDocuments),
          org,
          request,
        );
        return { id: request, state: 'draft', revision: row.revision + 1 };
      });
    },
    sendControl(org, request, user, now, confirmUnits) {
      expireDueRequests(now);
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const row = get('SELECT * FROM control_requests WHERE org_id=? AND id=?', org, request);
        if (!row) throw fail(404, 'Demande introuvable.');
        if (row.state !== 'draft') throw fail(409, 'Cette demande a déjà été envoyée.');
        if (!getControl(row.module, row.version).requestCircuit)
          throw fail(409, 'Mettez à jour le brouillon avec le modèle financé avant de l’envoyer.');
        if (row.previous_request && confirmUnits !== 1)
          throw fail(409, 'Confirmez la réservation d’un nouveau contrôle.');
        if (row.due_date < new Date(now).toISOString().slice(0, 10))
          throw fail(409, 'Échéance dépassée. Modifiez le brouillon.');
        transition(org, request, 'sent', now);
        const sent = get('SELECT * FROM control_requests WHERE id=?', request);
        const organization = get('SELECT name FROM organizations WHERE id=?', org);
        const quote = get('SELECT quote FROM pilot_periods WHERE id=?', sent.period_id);
        const definition = getControl(sent.module, sent.version);
        const source =
          sent.source_mode === 'signed'
            ? {
                mode: 'signed',
                issuerId: sent.issuer_id,
                keyHash: sourceKeyHash(sent.org_id, sent.issuer_id),
                ownerId: sent.partner,
                independentRequired: false,
              }
            : { mode: 'declared' };
        const context = {
          requestId: sent.id,
          revision: sent.revision,
          organizationId: sent.org_id,
          partnerId: sent.partner,
          moduleId: sent.module,
          moduleVersion: sent.version,
          periodStart: sent.period_start,
          periodEnd: sent.period_end,
          dueDate: sent.due_date,
          source,
          parameters: JSON.parse(sent.parameters),
        };
        const snapshot = {
          context,
          payerName: organization.name,
          funding: {
            organizationId: sent.org_id,
            organizationName: organization.name,
            periodId: sent.period_id,
            quote: quote.quote,
            units: 1,
          },
          recipientEmail: sent.contact,
          requiredDocuments: JSON.parse(sent.required_documents),
          publicFields: [...definition.publicFields],
        };
        const contextHash = digest(canonical(['clair-control-context/1', context]));
        run('UPDATE control_requests SET context_hash=? WHERE id=?', contextHash, request);
        run(
          'INSERT INTO control_request_revisions VALUES(?,?,?,?,?,?)',
          request,
          sent.revision,
          JSON.stringify(snapshot),
          contextHash,
          user,
          now,
        );
        const recipient = get('SELECT id FROM users WHERE email=?', sent.contact);
        if (recipient)
          run('UPDATE control_requests SET recipient_user_id=? WHERE id=?', recipient.id, request);
        const invite = makeInvitation(
          request,
          user,
          Date.parse(sent.due_date + 'T23:59:59.999Z'),
          now,
        );
        return {
          requestId: request,
          state: 'invited',
          revision: sent.revision,
          contextHash,
          invitation: invite,
        };
      });
    },
    previewInvitation(publicId, secret, userId, now) {
      expireDueRequests(now);
      const invitation = inviteRecord(publicId, secret);
      const row = get('SELECT * FROM control_requests WHERE id=?', invitation.request_id);
      if (invitation.status === 'active' && invitation.expires_at <= now) {
        atomic(() => expireRequest(invitation.request_id, now));
        throw fail(410, 'Cette invitation a expiré.');
      }
      if (row?.state === 'expired') throw fail(410, 'Cette invitation a expiré.');
      if (row?.state === 'cancelled' || row?.state === 'declined')
        throw fail(404, 'Invitation introuvable ou invalide.');
      if (
        invitation.status !== 'active' &&
        !(invitation.status === 'accepted' && row?.recipient_user_id === userId)
      )
        throw fail(404, 'Invitation introuvable ou invalide.');
      if (row?.recipient_user_id && userId && row.recipient_user_id !== userId)
        throw fail(404, 'Invitation introuvable ou invalide.');
      return invitationDetails(invitation);
    },
    respondToInvitation(publicId, secret, userId, decision, recipientOrgId, company, now) {
      expireDueRequests(now);
      return atomic(() => {
        const invitation = get('SELECT * FROM control_invitations WHERE id=?', publicId);
        if (!invitation) throw fail(404, 'Invitation introuvable ou invalide.');
        const row = get('SELECT * FROM control_requests WHERE id=?', invitation.request_id);
        if (!row) throw fail(404, 'Invitation introuvable ou invalide.');
        if (
          decision === 'accept' &&
          invitation.status === 'accepted' &&
          row.recipient_user_id === userId
        ) {
          if (row.state === 'expired') throw fail(410, 'Cette invitation a expiré.');
          if (['inProgress', 'awaitingVerification', 'verified'].includes(row.state))
            return invitationDetails(invitation);
          throw fail(404, 'Invitation introuvable ou invalide.');
        }
        if (invitation.status !== 'active' || invitation.expires_at <= now)
          throw fail(410, 'Cette invitation a expiré ou a déjà été utilisée.');
        if (row.recipient_user_id && row.recipient_user_id !== userId)
          throw fail(404, 'Invitation introuvable ou invalide.');
        if (secret) {
          if (!secretMatches(secret, invitation.secret_hash))
            throw fail(404, 'Invitation introuvable ou invalide.');
        } else if (row.recipient_user_id !== userId) {
          throw fail(404, 'Invitation introuvable ou invalide.');
        }
        const actor = get('SELECT email FROM users WHERE id=?', userId);
        if (!actor || actor.email.toLowerCase() !== row.contact.toLowerCase())
          throw fail(403, 'Connectez-vous avec l’adresse invitée pour continuer.');
        if (row.due_date < new Date(now).toISOString().slice(0, 10)) {
          expireRequest(row.id, now);
          throw fail(410, 'Cette invitation a expiré.');
        }
        if (decision === 'accept') {
          let selectedOrg = recipientOrgId
            ? get('SELECT id,name FROM organizations WHERE id=?', recipientOrgId)
            : null;
          const memberships = all(
            `SELECT o.id,o.name FROM organizations o JOIN organization_members m ON m.org_id=o.id
            WHERE m.user_id=? ORDER BY o.name,o.id`,
            userId,
          );
          if (recipientOrgId && (!selectedOrg || !member(recipientOrgId, userId)))
            throw fail(404, 'Choisissez un espace auquel vous avez accès.');
          if (!recipientOrgId && memberships.length === 1) selectedOrg = memberships[0];
          if (!recipientOrgId && memberships.length > 1)
            throw fail(400, 'Choisissez l’entreprise à laquelle cette demande s’adresse.');
          const recipientCompany = selectedOrg?.name ?? company?.trim();
          if (!recipientCompany || recipientCompany.length > 128)
            throw fail(400, 'Indiquez le nom de votre entreprise.');
          run(
            'UPDATE control_requests SET recipient_user_id=?,recipient_org_id=?,recipient_company=? WHERE id=?',
            userId,
            selectedOrg?.id ?? null,
            recipientCompany,
            row.id,
          );
          transition(row.org_id, row.id, 'accepted', now);
          run(
            "UPDATE control_invitations SET status='accepted',responded_by=? WHERE id=?",
            userId,
            publicId,
          );
        } else if (decision === 'decline') {
          run('UPDATE control_requests SET recipient_user_id=? WHERE id=?', userId, row.id);
          transition(row.org_id, row.id, 'declined', now);
          run(
            "UPDATE control_invitations SET status='declined',responded_by=? WHERE id=?",
            userId,
            publicId,
          );
        } else {
          throw fail(400, 'Réponse non reconnue.');
        }
        return invitationDetails(invitation);
      });
    },
    renewInvitation(org, request, user, now) {
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const row = get('SELECT * FROM control_requests WHERE org_id=? AND id=?', org, request);
        if (!row) throw fail(404, 'Demande introuvable.');
        if (row.state !== 'invited' || row.due_date < new Date(now).toISOString().slice(0, 10))
          throw fail(409, 'Cette demande ne peut plus être relancée.');
        run(
          "UPDATE control_invitations SET status='revoked' WHERE request_id=? AND status='active'",
          request,
        );
        const invitation = makeInvitation(
          request,
          user,
          Date.parse(row.due_date + 'T23:59:59.999Z'),
          now,
        );
        return { requestId: request, invitation };
      });
    },
    cancelControl(org, request, user, now) {
      expireDueRequests(now);
      return atomic(() => {
        if (!member(org, user)) throw fail(404, 'Espace introuvable.');
        const state = transition(org, request, 'cancelled', now);
        run(
          "UPDATE control_invitations SET status='revoked' WHERE request_id=? AND status='active'",
          request,
        );
        return { state };
      });
    },
    listReceivedRequests(user, now = Date.now()) {
      expireDueRequests(now);
      return all(
        `SELECT r.id,r.org_id,o.name AS organization,r.partner,r.module,r.version,r.state,
        r.period_start,r.period_end,r.due_date,r.required_documents,r.source_mode,r.issuer_id,r.parameters,
        r.context_hash,r.revision,r.recipient_company,r.recipient_org_id,r.verify_until,
        (SELECT name FROM issuers WHERE id=r.issuer_id) AS issuer_name,
        CASE WHEN r.state='inProgress' THEN json_extract(s.snapshot,'$.context') END AS request_context,
        CASE WHEN r.recipient_company IS NOT NULL THEN sender.email END AS requester_email,
        (SELECT id FROM control_invitations i WHERE i.request_id=r.id ORDER BY i.created_at DESC LIMIT 1) AS invitation_id
        FROM control_requests r JOIN organizations o ON o.id=r.org_id
        LEFT JOIN control_request_revisions s ON s.request_id=r.id AND s.revision=r.revision
        LEFT JOIN users sender ON sender.id=s.created_by
        WHERE r.recipient_user_id=? ORDER BY r.due_date,r.created_by,r.id`,
        user,
      ).map((row) => ({
        ...row,
        ...history(row.id, false, now),
        request_context: JSON.parse(row.request_context),
        required_documents: JSON.parse(row.required_documents),
        parameters: JSON.parse(row.parameters),
        moduleTitle: getControl(row.module, row.version).title,
      }));
    },
    // Called only by trusted services after authorizing the corresponding domain event.
    // No HTTP endpoint accepts verificationSucceeded or a payer from the browser.
    transitionControl(org, request, event, now) {
      if (event === 'sent') expireDueRequests(now);
      return atomic(() => transition(org, request, event, now));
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
