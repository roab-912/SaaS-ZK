import React, { useEffect, useState } from 'react';
import { ClipboardCheck, FolderOpen, Building2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Button, PageHeading } from '../../components/ui.jsx';
import { getControl, currentControl } from '../../../shared/control-catalog.mjs';
import { CopyButton } from '../../components/CopyButton.jsx';
import { vatMoney } from '../../../shared/vat.mjs';
import {
  expectedContextFile,
  summarizePublicControl,
} from '../../../shared/verification-report.mjs';
import { ControlSummary } from '../proofs/PublicVerificationReport.jsx';
import { download } from '../../lib/files.js';
import { ReceiptHistory } from './ControlRequests.jsx';
import { OrganizationBilling } from '../billing/OrganizationBilling.jsx';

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

function ControlDraftComposer({
  period,
  requestedModule,
  issuers,
  initial,
  organizationName,
  onSave,
  onCancel,
}) {
  const [module, setModule] = useState(
    initial?.module ??
      (period.modules.includes(requestedModule) ? requestedModule : period.modules[0]),
  );
  const controlVersion = currentControl(module).version;
  const [sourceMode, setSourceMode] = useState(
    module === 'vat' ? 'signed' : (initial?.source_mode ?? 'declared'),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const control = getControl(module, controlVersion);
  const defaultStart =
    initial && (period.annual || initial.period_start >= period.starts)
      ? initial.period_start
      : today;
  const defaultEnd = initial?.period_end >= defaultStart ? initial.period_end : defaultStart;
  const defaultDue =
    initial?.due_date >= defaultEnd && initial?.due_date >= today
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
      className="panel account-panel request-composer"
      aria-label={initial ? 'Modifier le brouillon' : 'Préparer un contrôle'}
      onSubmit={submit}
    >
      <div className="workspace-title">
        <ClipboardCheck size={23} aria-hidden="true" />
        <h3>{initial ? 'Modifier le brouillon' : 'Préparer un contrôle'}</h3>
      </div>
      <p>Vérifiez votre brouillon avant l’envoi. Aucun contrôle ne sera réservé à cette étape.</p>
      {initial?.version === 1 && (
        <p role="status">Enregistrez le brouillon pour le mettre à jour avec le modèle financé.</p>
      )}
      <label>
        Quel contrôle souhaitez-vous demander ?
        <select
          disabled={!!initial?.previous_request || !!(initial && initial.state !== 'draft')}
          value={module}
          onChange={(event) => {
            const next = event.target.value;
            setModule(next);
            setSourceMode(next === 'vat' ? 'signed' : 'declared');
            setDocuments(currentControl(next).importGuide);
          }}
        >
          {period.modules.map((id) => (
            <option key={id} value={id}>
              {currentControl(id).title}
            </option>
          ))}
        </select>
      </label>
      <p className="help">
        {control.question} Exemple du résultat : {describeFields(control.publicFields)}.
      </p>
      <div className="form-grid">
        <label>
          Entreprise partenaire (nom ou SIREN)
          <input name="partner" defaultValue={initial?.partner ?? ''} maxLength={128} required />
        </label>
        <label>
          Adresse du contact invité
          <input name="contact" type="email" defaultValue={initial?.contact ?? ''} required />
        </label>
      </div>
      <div className="form-grid request-dates">
        <label>
          Début de la période
          <input
            type="date"
            name="periodStart"
            min={period.annual ? undefined : period.starts}
            max={period.annual ? undefined : period.ends}
            defaultValue={defaultStart}
            required
          />
        </label>
        <label>
          Fin de la période
          <input
            type="date"
            name="periodEnd"
            min={period.annual ? undefined : period.starts}
            max={period.annual ? undefined : period.ends}
            defaultValue={defaultEnd}
            required
          />
        </label>
        <label>
          Date limite de réponse
          <input type="date" name="dueDate" min={today} defaultValue={defaultDue} required />
        </label>
      </div>
      {module === 'royalties' && (
        <fieldset>
          <legend>Conditions du contrat</legend>
          <div className="form-grid contract-fields">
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
          </div>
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
          {!issuers.length && (
            <span role="status">
              Une source approuvée doit signer le lot. Demandez à l’administrateur de{' '}
              {organizationName} d’en ajouter une dans « Gérer les membres et les sources ».
            </span>
          )}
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

function RequestReference({ request }) {
  return (
    <Button
      variant="secondary"
      onClick={() =>
        download(
          expectedContextFile(request.context_hash),
          'demande-' + request.id.slice(0, 8) + '.clair',
        )
      }
    >
      Télécharger la référence de la demande
    </Button>
  );
}

function ManagerReview({ request, base, save }) {
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { report, revision, id } = request;
  const path = '/requests/' + id;
  async function act(action, message) {
    setBusy(true);
    setError('');
    try {
      if (action === 'proof' || action === 'preview') {
        const proof = await api(base + path + '/proof', { revision });
        if (action === 'preview') setPreview(summarizePublicControl(proof));
        else download(proof, 'preuve-' + id.slice(0, 8) + '.clair', { compact: true });
      } else if (action === 'verify') {
        await save(path + '/verify', { revision, confirmUnits: 1 });
      } else await save(path + '/review', { revision, action, message });
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account-panel">
      <ReceiptHistory request={request} />
      {request.state === 'awaitingVerification' && (
        <>
          <p>Un contrôle est réservé. Il sera décompté uniquement si la vérification réussit.</p>
          <Button disabled={busy} onClick={() => act('verify')}>
            {busy ? 'Vérification en cours…' : 'Vérifier le résultat · 1 contrôle'}
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <h4>
            {(report.amountCents / 100).toLocaleString('fr-FR', {
              style: 'currency',
              currency: 'EUR',
            })}{' '}
            · {getControl(request.module, request.version).title}
          </h4>
          <p>
            {request.module === 'vat' && (
              <span>
                {report.invoiceCount} pièces · TVA des ventes {vatMoney(report.salesCents)} · TVA
                des avoirs {vatMoney(report.creditCents)}.{' '}
              </span>
            )}
            {report.sourceMode === 'signed'
              ? 'Calcul vérifié sur les données signées par ' + report.issuerId
              : 'Calcul vérifié sur les données déclarées'}
          </p>
          {report.companyId && (
            <p>
              Vérifiez que l’entreprise signataire {report.companyId} correspond au partenaire{' '}
              {request.partner}.
            </p>
          )}
          <p>Relecture gratuite. Le fichier public peut être vérifié sans compte.</p>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => (preview ? setPreview(null) : act('preview'))}
          >
            {preview ? 'Fermer l’aperçu' : 'Aperçu avant partage'}
          </Button>
          {preview && (
            <div className="notice control-preview">
              <ControlSummary summary={preview} />
              <p>
                Le fichier révèle aussi les identifiants de demande et d’organisation. Les pièces et
                les autres dossiers restent privés.{' '}
                {request.module === 'royalties' &&
                  'Le montant et le taux peuvent permettre d’estimer les ventes.'}
              </p>
              <p>
                Envoyez la référence par un canal de confiance distinct pour que le destinataire
                compare la preuve à votre demande.
              </p>
              {request.context_hash && <RequestReference request={request} />}
            </div>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => act('proof')}>
            Télécharger la preuve publique
          </Button>
          {request.reviews?.at(-1)?.action !== 'accept' && (
            <>
              <Button disabled={busy} onClick={() => act('accept')}>
                Accepter le montant
              </Button>
              <details>
                <summary>Demander une précision</summary>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    act('clarify', new FormData(form).get('message'));
                  }}
                >
                  <label>
                    Question au partenaire, sans données privées
                    <textarea name="message" maxLength={500} required />
                  </label>
                  <Button variant="secondary" disabled={busy} type="submit">
                    Envoyer gratuitement
                  </Button>
                </form>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Workspace({ org, name, issuers, requestedModule }) {
  const base = '/organizations/' + org;
  const [summaryId, setSummaryId] = useState('');
  useEffect(() => {
    if (!summaryId) return;
    const target = document.getElementById('review-' + summaryId);
    if (target) {
      target.focus();
      setSummaryId('');
    }
  }, [summaryId]);
  const [partner, setPartner] = useState('');
  const [state, setState] = useState('');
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
    const saved = await api(base + path, body, method);
    setData(await api(base));
    if (path.endsWith('/verify') && state === 'awaitingVerification') setState('verified');
    if (path === '/drafts' || path.endsWith('/draft')) {
      setState('');
      setPartner('');
      setInvitationLink('');
      setMessage('');
      setSummaryId(saved.id);
    }
  }
  async function send(requestId) {
    setError('');
    setMessage('');
    setInvitationLink('');
    try {
      const request = data?.requests.find((item) => item.id === requestId);
      const result = await api(
        base + '/requests/' + requestId + '/send',
        request.previous_request ? { confirmUnits: 1 } : {},
      );
      setInvitationLink(result.link);
      setMessage(
        `Demande envoyée. Envoyez le lien à ${request?.contact ?? 'l’adresse invitée'}. Le compte devra utiliser cette adresse.`,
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
  if (error && !data) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Ouverture de l’espace…</p>;
  const today = new Date().toISOString().slice(0, 10);
  const period = data.periods.find(
    (p) => p.current ?? (p.activated_at && p.starts <= today && today <= p.ends),
  );
  const params = new URLSearchParams(location.search);
  const isAdmin = data.role === 'admin';
  const visible = data.requests.filter(
    (r) =>
      (!state || state === r.state) &&
      r.partner.toLowerCase().includes(partner.trim().toLowerCase()),
  );
  const countLabel = (n, label) => n + ' ' + label + (n > 1 ? 's' : '');
  return (
    <section className="organization-space" aria-label={'Espace de ' + name}>
      <h2 className="workspace-title">
        <Building2 size={22} aria-hidden="true" />
        {name} · {roles[data.role]}
      </h2>
      {isAdmin && (
        <OrganizationBilling
          org={org}
          name={name}
          onWorkspace={setData}
          returning={params.get('org') === org && params.has('payment')}
        />
      )}
      {!data.periods.length && (
        <p>
          En attente d’un devis pilote. Communiquez cet identifiant à Clair : <code>{org}</code>
        </p>
      )}
      {data.periods.map((p) => (
        <section
          className="panel allowance"
          key={p.id}
          aria-label={(p.annual ? '' : 'Devis ') + p.quote}
        >
          <h3>
            {!p.annual && 'Devis '}
            {p.quote}
          </h3>
          <p>
            Du {p.starts} au {p.ends} · {p.modules.map((m) => currentControl(m).title).join(' et ')}
          </p>
          <p className="allowance-count">
            {p.current === false ? 'Aucun nouvel envoi' : countLabel(p.available, 'disponible')} ·{' '}
            {countLabel(p.reserved, 'réservé')} · {countLabel(p.consumed, 'consommé')}
          </p>
          <p>
            Entreprises partenaires : {p.partners} sur {p.seats}
          </p>
          <p className="allowance-state">
            {p.annual
              ? p.current
                ? 'Forfait annuel actif'
                : 'Hors période active'
              : data.annual
                ? 'Pilote terminé'
                : p.ends < today
                  ? 'Période terminée'
                  : p.activated_at
                    ? 'Pilote activé'
                    : 'En attente d’activation'}
          </p>
          {p.current && (!p.available || p.partners >= p.seats) && (
            <p className="help">
              {!p.available
                ? 'Tous les contrôles sont engagés.'
                : 'Le plafond de partenaires est atteint.'}{' '}
              Demandez un devis ou consultez les forfaits avec votre administrateur. Aucun
              dépassement automatique.
            </p>
          )}
          {!data.annual && !p.activated_at && p.ends >= today && isAdmin && (
            <ActionForm
              title="Confirmation du devis"
              submitLabel="Activer le pilote"
              onSave={() => save('/periods/' + p.id + '/activate', {})}
            />
          )}
        </section>
      ))}
      {period && requestedModule && !period.modules.includes(requestedModule) && (
        <p role="alert">
          Ce forfait ne couvre pas ce contrôle. Choisissez une autre organisation ou un contrôle
          disponible.
        </p>
      )}
      {period && (
        <ControlDraftComposer
          requestedModule={requestedModule}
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
        <section className="panel account-panel invitation-link">
          <label>
            Lien d’invitation (à transmettre manuellement)
            <input readOnly value={invitationLink} onFocus={(event) => event.target.select()} />
          </label>
          <Button onClick={copyInvitation}>Copier le lien</Button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {data.requests.length > 0 && (
        <section className="request-library">
          <div className="workspace-title">
            <FolderOpen size={23} aria-hidden="true" />
            <h3>Mes demandes</h3>
          </div>
          <div className="form-grid request-filters">
            <label>
              Filtrer par partenaire
              <input
                type="search"
                value={partner}
                onChange={(event) => setPartner(event.target.value)}
              />
            </label>
            <label>
              Filtrer par état
              <select value={state} onChange={(event) => setState(event.target.value)}>
                <option value="">Tous les états</option>
                {Object.entries(stateNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!visible.length && <p role="status">Aucune demande ne correspond à ces filtres.</p>}
          <ul className="request-list">
            {visible.map((r) => (
              <li className="panel request-card" key={r.id}>
                <div className="request-heading">
                  <h4>{getControl(r.module, r.version).title}</h4>
                  <strong className="request-state" data-state={r.state}>
                    {stateNames[r.state]}
                  </strong>
                </div>
                <p className="request-partner">
                  {r.partner} · {r.contact}
                </p>
                <p>
                  Dossier {r.id.slice(0, 8)} · Révision {r.revision}{' '}
                  {r.previous_request && ' · suite du dossier ' + r.previous_request.slice(0, 8)}
                </p>
                {r.module === 'royalties' && r.parameters && (
                  <p>
                    Contrat {r.parameters.contractId} v{r.parameters.contractVersion} · produit{' '}
                    {r.parameters.productReference} · {r.parameters.rateBps / 100} % ·{' '}
                    {r.source_mode === 'signed'
                      ? 'Signature requise de ' +
                        (data.sources.find((s) => s.id === r.issuer_id)?.name ?? r.issuer_id)
                      : 'Déclaration acceptée'}
                  </p>
                )}
                <p>
                  Du {r.period_start} au {r.period_end} · Remise au plus tard le {r.due_date}
                </p>
                {r.state === 'inProgress' && r.version !== 1 && (
                  <p>En attente de la réponse du partenaire.</p>
                )}
                {r.version === 1 && ['inProgress', 'invited'].includes(r.state) && (
                  <p>
                    Cette ancienne invitation ne permet pas la remise financée. Annulez-la pour
                    libérer la réservation et préparez une nouvelle demande.
                  </p>
                )}
                {r.delivery && <ManagerReview request={r} base={base} save={save} />}
                {period &&
                  r.version === 2 &&
                  ['verified', 'awaitingVerification', 'cancelled', 'expired', 'declined'].includes(
                    r.state,
                  ) && (
                    <details>
                      <summary>Préparer une nouvelle demande liée</summary>
                      <p>
                        L’historique reste disponible. L’envoi réservera un autre contrôle, même
                        pour une correction du lot ou du contrat.
                      </p>
                      <ControlDraftComposer
                        initial={r}
                        period={period}
                        issuers={data.sources}
                        organizationName={name}
                        onSave={async (values) => {
                          await save('/drafts', { ...values, previousRequest: r.id });
                        }}
                      />
                    </details>
                  )}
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
                      <summary id={'review-' + r.id}>
                        Vérifier les informations avant l’envoi
                      </summary>
                      {r.version === 1 && (
                        <p role="alert">
                          Modifiez et enregistrez ce brouillon pour utiliser le contrôle financé
                          actuel.
                        </p>
                      )}
                      <p>
                        Financeur : {name}. Le contrôle sera réservé sur{' '}
                        {period.annual ? '' : 'le devis '}
                        {period.quote} à l’envoi. La réponse sera gratuite pour {r.contact}.
                      </p>
                      {r.version === 2 && (
                        <p>
                          Remise jusqu’au {r.due_date} inclus. Vous disposerez de 30 jours après la
                          remise pour vérifier le résultat, au plus tard le{' '}
                          {new Date(
                            Date.parse(r.due_date + 'T00:00:00Z') + 30 * 86400000,
                          ).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}{' '}
                          (UTC). Le reçu indiquera l’heure exacte.
                        </p>
                      )}
                      <p>
                        Informations visibles dans le résultat :{' '}
                        {describeFields(getControl(r.module, r.version).publicFields)}.
                      </p>
                      {r.module === 'royalties' && r.parameters.rateBps > 0 && (
                        <p>
                          Le taux et le montant permettent d’estimer les ventes nettes du produit.
                        </p>
                      )}
                      <Button
                        disabled={period.available < 1 || r.version === 1}
                        onClick={() => send(r.id)}
                      >
                        {r.previous_request
                          ? 'Confirmer la nouvelle demande · réserver 1 contrôle'
                          : 'Envoyer la demande de contrôle · réserver 1 contrôle'}
                      </Button>
                    </details>
                  </>
                )}
                {r.state === 'invited' && (
                  <Button variant="secondary" onClick={() => renew(r.id)}>
                    Relancer avec un nouveau lien
                  </Button>
                )}
                {r.version === 2 && r.context_hash && r.state !== 'draft' && (
                  <details>
                    <summary>Comparer une preuve à cette demande (facultatif)</summary>
                    <p className="help">
                      Si le répondant vous transmet une preuve, comparez-la à cette empreinte dans
                      la vérification avancée. Cela confirme que la preuve vise bien cette demande.
                    </p>
                    {!r.report && <RequestReference request={r} />}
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
                    onClick={() =>
                      save('/requests/' + r.id + '/cancel', {}).catch((cause) =>
                        setError(cause.message),
                      )
                    }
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

export function Organizations({ user, requestedModule }) {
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
        const fromPayment = new URLSearchParams(location.search).get('org');
        select(orgs.find((o) => o.id === fromPayment)?.id ?? orgs[0]?.id ?? '');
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
        <label className="organization-select">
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
          requestedModule={requestedModule}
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
                {currentControl(m).title}
              </label>
            ))}
          </ActionForm>
        </details>
      )}
    </>
  );
}
