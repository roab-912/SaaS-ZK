import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, PageHeading } from '../../components/ui.jsx';
import { getControl } from '../../../shared/control-catalog.mjs';
import { CopyButton } from '../../components/CopyButton.jsx';

const roles = { admin: 'Administrateur', manager: 'Gestionnaire' };
const stateNames = {
  draft: 'Brouillon',
  invited: 'Invitation envoyée',
  inProgress: 'En cours',
  awaitingVerification: 'À vérifier',
  verified: 'Vérifié',
  declined: 'Décliné',
  expired: 'Expiré',
  cancelled: 'Annulé',
};
const publicFieldNames = {
  period_start: 'début de période',
  period_end: 'fin de période',
  invoice_count: 'nombre de factures',
  sales_vat: 'TVA facturée',
  credit_vat: 'TVA des avoirs',
  currency: 'devise',
  netRoyaltyCents: 'montant net des redevances',
};
const describeFields = (fields) =>
  fields.map((field) => publicFieldNames[field] ?? field).join(', ');

function ActionForm({ title, children, submitLabel, onSave }) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage('');
    try {
      await onSave(new FormData(form));
      form.reset();
      setMessage('Enregistré.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel account-panel" onSubmit={submit} aria-label={title}>
      <h3>{title}</h3>
      {children}
      <Button disabled={busy}>{submitLabel}</Button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

function ControlDraftComposer({ period, issuers, initial, organizationName, onSave, onCancel }) {
  const [module, setModule] = useState(initial?.module ?? period.modules[0]);
  const [controlVersion, setControlVersion] = useState(
    initial?.version ?? ((initial?.module ?? period.modules[0]) === 'royalties' ? 2 : 1),
  );
  const [sourceMode, setSourceMode] = useState(
    module === 'vat' ? 'signed' : (initial?.source_mode ?? 'declared'),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const control = getControl(module, controlVersion);
  const defaultStart = initial?.period_start >= today ? initial.period_start : today;
  const defaultEnd = initial?.period_end >= defaultStart ? initial.period_end : defaultStart;
  const defaultDue =
    initial?.due_date >= defaultEnd
      ? initial.due_date
      : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const initialParameters = initial?.parameters
    ? typeof initial.parameters === 'string'
      ? JSON.parse(initial.parameters)
      : initial.parameters
    : { currency: 'EUR', contractId: '', contractVersion: '1', productReference: '', rateBps: 0 };
  const initialDocuments = initial?.required_documents
    ? typeof initial.required_documents === 'string'
      ? JSON.parse(initial.required_documents)
      : initial.required_documents
    : [control.importGuide];
  const [documents, setDocuments] = useState(initialDocuments[0] ?? control.importGuide);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved('');
    const form = new FormData(event.currentTarget);
    try {
      await onSave({
        module,
        version: controlVersion,
        partner: form.get('partner'),
        contact: form.get('contact'),
        periodStart: form.get('periodStart'),
        periodEnd: form.get('periodEnd'),
        dueDate: form.get('dueDate'),
        sourceMode,
        ...(sourceMode === 'signed' ? { issuer: form.get('issuer') } : {}),
        parameters:
          module === 'vat'
            ? { currency: 'EUR' }
            : {
                currency: 'EUR',
                contractId: form.get('contractId'),
                contractVersion: form.get('contractVersion'),
                productReference: form.get('productReference'),
                rateBps: Math.round(Number(form.get('rate')) * 100),
              },
        requiredDocuments: [documents],
      });
      setSaved('Brouillon enregistré. Aucun contrôle n’a été réservé.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="panel account-panel"
      aria-label={initial ? 'Modifier le brouillon' : 'Préparer un contrôle'}
      onSubmit={submit}
    >
      <h3>{initial ? 'Modifier le brouillon' : 'Préparer un contrôle'}</h3>
      <p>Enregistrer un brouillon ne réserve aucun contrôle et ne consomme aucune capacité.</p>
      <label>
        Quel contrôle souhaitez-vous demander ?
        <select
          value={module}
          onChange={(event) => {
            const next = event.target.value;
            setModule(next);
            setControlVersion(next === 'royalties' ? 2 : 1);
            setSourceMode(next === 'vat' ? 'signed' : 'declared');
            setDocuments(getControl(next, next === 'royalties' ? 2 : 1).importGuide);
          }}
        >
          {period.modules.map((id) => (
            <option key={id} value={id}>
              {getControl(id, 1).title}
            </option>
          ))}
        </select>
      </label>
      <p className="help">
        {control.question} Exemple du résultat : {describeFields(control.publicFields)}.
      </p>
      <label>
        Entreprise partenaire (nom ou SIREN)
        <input name="partner" defaultValue={initial?.partner ?? ''} maxLength={128} required />
      </label>
      <label>
        Adresse du contact invité
        <input name="contact" type="email" defaultValue={initial?.contact ?? ''} required />
      </label>
      <div className="form-grid">
        <label>
          Début de la période
          <input
            type="date"
            name="periodStart"
            min={period.starts}
            max={period.ends}
            defaultValue={defaultStart}
            required
          />
        </label>
        <label>
          Fin de la période
          <input
            type="date"
            name="periodEnd"
            min={period.starts}
            max={period.ends}
            defaultValue={defaultEnd}
            required
          />
        </label>
        <label>
          Date limite de réponse
          <input type="date" name="dueDate" min={defaultEnd} defaultValue={defaultDue} required />
        </label>
      </div>
      {module === 'royalties' && (
        <fieldset>
          <legend>Conditions du contrat</legend>
          <label>
            Référence du contrat
            <input
              name="contractId"
              maxLength={128}
              defaultValue={initialParameters.contractId}
              required
            />
          </label>
          <label>
            Version du contrat
            <input
              name="contractVersion"
              maxLength={128}
              defaultValue={initialParameters.contractVersion}
              required
            />
          </label>
          <label>
            Référence du produit
            <input
              name="productReference"
              maxLength={128}
              defaultValue={initialParameters.productReference}
              required
            />
          </label>
          <label>
            Taux de redevance (%)
            <input
              name="rate"
              type="number"
              min="0"
              max="100"
              step="0.01"
              defaultValue={Number(initialParameters.rateBps ?? 0) / 100}
              required
            />
          </label>
        </fieldset>
      )}
      {control.sourceModes.length > 1 && (
        <label>
          Niveau d’origine accepté
          <select value={sourceMode} onChange={(event) => setSourceMode(event.target.value)}>
            <option value="declared">Déclaration et pièces justificatives</option>
            <option value="signed">Données signées par une source approuvée</option>
          </select>
        </label>
      )}
      {sourceMode === 'signed' && (
        <label>
          Source attendue
          <select name="issuer" defaultValue={initial?.issuer_id ?? ''} required>
            <option value="">Choisir une source approuvée</option>
            {issuers.map((issuer) => (
              <option key={issuer.id} value={issuer.id}>
                {issuer.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Pièces à préparer
        <input
          name="requiredDocuments"
          maxLength={300}
          value={documents}
          onChange={(event) => setDocuments(event.target.value)}
          required
        />
      </label>
      <p className="help">
        Le récapitulatif précisera que {organizationName} finance ce contrôle. La réponse du
        partenaire est gratuite.
      </p>
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">{saved}</p>}
      <Button disabled={busy}>
        {initial ? 'Enregistrer les modifications' : 'Enregistrer le brouillon'}
      </Button>
      {onCancel && (
        <Button type="button" variant="secondary" onClick={onCancel}>
          Fermer
        </Button>
      )}
    </form>
  );
}

function Workspace({ org, name, issuers }) {
  const base = '/organizations/' + org;
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [invitationLink, setInvitationLink] = useState(''),
    [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api(base, undefined, undefined, { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [base]);
  async function save(path, body, method) {
    await api(base + path, body, method);
    setData(await api(base));
  }
  async function send(requestId) {
    setError('');
    setMessage('');
    try {
      const result = await api(base + '/requests/' + requestId + '/send', {});
      setInvitationLink(result.link);
      const request = data?.requests.find((item) => item.id === requestId);
      setMessage(
        `Demande envoyée. Envoyez le lien à ${request?.contact ?? 'l’adresse invitée'} ; le compte devra utiliser cette adresse.`,
      );
      setData(await api(base));
    } catch (cause) {
      setError(cause.message);
    }
  }
  async function renew(requestId) {
    setError('');
    setMessage('');
    try {
      const result = await api(base + '/requests/' + requestId + '/invitations/renew', {});
      setInvitationLink(result.link);
      setMessage('Nouveau lien créé. L’ancien lien est maintenant révoqué.');
    } catch (cause) {
      setError(cause.message);
    }
  }
  async function copyInvitation() {
    try {
      await navigator.clipboard.writeText(invitationLink);
      setMessage(
        'Lien copié. Transmettez-le uniquement à l’adresse invitée indiquée dans la demande.',
      );
    } catch {
      setMessage(
        'Le lien ci-dessous peut être sélectionné et copié manuellement. Transmettez-le uniquement à l’adresse invitée.',
      );
    }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Ouverture de l’espace…</p>;
  const today = new Date().toISOString().slice(0, 10);
  const period = data.periods.find((p) => p.activated_at && p.starts <= today && today <= p.ends);
  const isAdmin = data.role === 'admin';
  return (
    <section aria-label={'Espace de ' + name}>
      <h2>
        {name} · {roles[data.role]}
      </h2>
      {!data.periods.length && (
        <p>
          En attente d’un devis pilote. Communiquez cet identifiant à Clair : <code>{org}</code>
        </p>
      )}
      {data.periods.map((p) => (
        <section className="panel" key={p.id} aria-label={'Devis ' + p.quote}>
          <h3>Devis {p.quote}</h3>
          <p>
            Du {p.starts} au {p.ends} · {p.modules.map((m) => getControl(m, 1).title).join(' et ')}
          </p>
          <p>
            {p.available} disponibles · {p.reserved} réservés · {p.consumed} consommés
          </p>
          <p>
            Entreprises partenaires : {p.partners} sur {p.seats}
          </p>
          <p>
            {p.ends < today
              ? 'Période terminée'
              : p.activated_at
                ? 'Pilote activé'
                : 'En attente d’activation'}
          </p>
          {!p.activated_at && p.ends >= today && isAdmin && (
            <ActionForm
              title="Confirmation du devis"
              submitLabel="Activer le pilote"
              onSave={() => save('/periods/' + p.id + '/activate', {})}
            />
          )}
        </section>
      ))}
      {period && (
        <ControlDraftComposer
          period={period}
          issuers={data.sources}
          organizationName={name}
          onSave={(values) => save('/drafts', values)}
        />
      )}
      {message && (
        <section className="panel" role="status">
          <p>{message}</p>
        </section>
      )}
      {invitationLink && (
        <section className="panel account-panel">
          <label>
            Lien d’invitation (à transmettre manuellement)
            <input readOnly value={invitationLink} onFocus={(event) => event.target.select()} />
          </label>
          <Button onClick={copyInvitation}>Copier le lien</Button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {data.requests.length > 0 && (
        <section className="panel">
          <h3>Demandes de l’organisation</h3>
          <ul>
            {data.requests.map((r) => (
              <li key={r.id}>
                {r.partner} · {r.contact} · {getControl(r.module, r.version).title} ·{' '}
                {stateNames[r.state]}
                {r.state === 'draft' && period && (
                  <>
                    <details>
                      <summary>Modifier le brouillon</summary>
                      <ControlDraftComposer
                        key={r.id + '-' + r.revision}
                        period={period}
                        issuers={data.sources}
                        initial={r}
                        organizationName={name}
                        onSave={(values) => save('/requests/' + r.id + '/draft', values, 'PATCH')}
                      />
                    </details>
                    <details>
                      <summary>Vérifier les informations avant l’envoi</summary>
                      <p>
                        Financeur : {name}. Le contrôle sera réservé sur le devis {period.quote} à
                        l’envoi. La réponse sera gratuite pour {r.contact}.
                      </p>
                      <p>
                        Période : {r.period_start} au {r.period_end} · Échéance : {r.due_date}.
                      </p>
                      <p>
                        Informations visibles dans le résultat :{' '}
                        {describeFields(getControl(r.module, r.version).publicFields)}.
                      </p>
                      <Button disabled={period.available < 1} onClick={() => send(r.id)}>
                        Envoyer la demande de contrôle
                      </Button>
                    </details>
                  </>
                )}
                {r.state === 'invited' && (
                  <Button variant="secondary" onClick={() => renew(r.id)}>
                    Relancer avec un nouveau lien
                  </Button>
                )}
                {r.module === 'royalties' && r.context_hash && r.state !== 'draft' && (
                  <details>
                    <summary>Comparer une preuve à cette demande (facultatif)</summary>
                    <p className="help">
                      Si le répondant vous transmet une preuve, comparez-la à cette empreinte dans
                      la vérification avancée. Cela confirme que la preuve vise bien cette demande.
                    </p>
                    <span className="hash-with-copy">
                      <code className="hash">{r.context_hash}</code>
                      <CopyButton
                        value={r.context_hash}
                        label="Copier l’empreinte de cette demande"
                      />
                    </span>
                  </details>
                )}
                {['invited', 'inProgress', 'awaitingVerification'].includes(r.state) && (
                  <Button
                    variant="secondary"
                    onClick={() => save('/requests/' + r.id + '/cancel', {})}
                  >
                    Annuler le contrôle
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {isAdmin && (
        <details>
          <summary>Gérer les membres et les sources</summary>
          <ul>
            {data.members.map((m) => (
              <li key={m.email}>
                {m.email} · {roles[m.role]}
              </li>
            ))}
          </ul>
          <ActionForm
            title="Accès d’un membre"
            submitLabel="Appliquer"
            onSave={(f) => save('/members', Object.fromEntries(f))}
          >
            <label>
              Adresse du compte Clair
              <input type="email" name="email" required />
            </label>
            <label>
              Accès
              <select name="role">
                <option value="manager">Gestionnaire des demandes</option>
                <option value="admin">Administrateur, gestion des droits incluse</option>
                <option value="remove">Retirer l’accès</option>
              </select>
            </label>
          </ActionForm>
          {issuers.length > 0 && (
            <ActionForm
              title="Sources approuvées"
              submitLabel="Appliquer à la source"
              onSave={(f) =>
                save('/sources', { issuer: f.get('issuer'), enabled: f.get('enabled') === 'yes' })
              }
            >
              <label>
                Source
                <select name="issuer">
                  {issuers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Autorisation
                <select name="enabled">
                  <option value="yes">Approuver la clé actuelle</option>
                  <option value="no">Retirer</option>
                </select>
              </label>
            </ActionForm>
          )}
        </details>
      )}
    </section>
  );
}

export function Organizations({ user }) {
  const [organizations, setOrganizations] = useState([]),
    [issuers, setIssuers] = useState([]),
    [selected, select] = useState(''),
    [error, setError] = useState(''),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      ['/organizations', '/issuers'].map((path) =>
        api(path, undefined, undefined, { signal: controller.signal }),
      ),
    )
      .then(([orgs, sources]) => {
        setOrganizations(orgs);
        setIssuers(sources);
        select(orgs[0]?.id ?? '');
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <PageHeading
        title="Espaces organisation"
        desc="Préparez vos contrôles avec le forfait de votre organisation."
      />
      {error && <p role="alert">{error}</p>}
      {organizations.length > 0 && (
        <label>
          Organisation active
          <select value={selected} onChange={(e) => select(e.target.value)}>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <Workspace
          key={selected + '-' + revision}
          org={selected}
          name={organizations.find((o) => o.id === selected)?.name}
          issuers={issuers}
        />
      )}
      <details>
        <summary>Créer une organisation</summary>
        <ActionForm
          title="Nouvelle organisation"
          submitLabel="Créer l’espace"
          onSave={async (f) => {
            const org = await api('/organizations', { name: f.get('name') });
            setOrganizations(await api('/organizations'));
            select(org.id);
          }}
        >
          <label>
            Nom de l’organisation
            <input name="name" required maxLength={128} />
          </label>
        </ActionForm>
      </details>
      {user.admin && (
        <details>
          <summary>Provisionner un devis pilote</summary>
          <ActionForm
            title="Conditions du pilote"
            submitLabel="Enregistrer le devis"
            onSave={async (f) => {
              await api('/organizations/' + encodeURIComponent(f.get('org')) + '/quotes', {
                quote: f.get('quote'),
                starts: f.get('starts'),
                ends: f.get('ends'),
                units: Number(f.get('units')),
                seats: Number(f.get('seats')),
                modules: f.getAll('modules'),
              });
              refresh((n) => n + 1);
            }}
          >
            <label>
              Identifiant de l’organisation
              <input name="org" required />
            </label>
            <label>
              Référence du devis
              <input name="quote" required />
            </label>
            <label>
              Premier jour UTC
              <input type="date" name="starts" required />
            </label>
            <label>
              Dernier jour UTC inclus
              <input type="date" name="ends" required />
            </label>
            <label>
              Contrôles inclus
              <input type="number" min="1" name="units" required />
            </label>
            <label>
              Entreprises partenaires incluses
              <input type="number" min="1" name="seats" required />
            </label>
            {['vat', 'royalties'].map((m) => (
              <label className="organization-module-choice" key={m}>
                <input type="checkbox" name="modules" value={m} />
                {getControl(m, 1).title}
              </label>
            ))}
          </ActionForm>
        </details>
      )}
    </>
  );
}
