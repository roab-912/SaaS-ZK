import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, PageHeading } from '../../components/ui.jsx';

const stateNames = {
  invited: 'À répondre',
  inProgress: 'En cours',
  awaitingVerification: 'À vérifier',
  verified: 'Vérifié',
  declined: 'Déclinée',
  cancelled: 'Annulée',
  expired: 'Expirée',
};
const publicLabels = {
  period_start: 'début de période',
  period_end: 'fin de période',
  invoice_count: 'nombre de factures',
  sales_vat: 'TVA facturée',
  credit_vat: 'TVA des avoirs',
  currency: 'devise',
  netRoyaltyCents: 'montant net des redevances',
};
const date = (value) =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC' });

function CompanyChoice({ organizations, value, onChange, company, onCompanyChange }) {
  if (organizations.length > 1)
    return (
      <label>
        Entreprise concernée
        <select value={value} onChange={(event) => onChange(event.target.value)} required>
          <option value="">Choisir une entreprise</option>
          {organizations.map((organization) => (
            <option key={organization.id} value={organization.id}>
              {organization.name}
            </option>
          ))}
        </select>
      </label>
    );
  if (organizations.length === 1) return null;
  return (
    <label>
      Nom de votre entreprise
      <input
        value={company}
        onChange={(event) => onCompanyChange(event.target.value)}
        maxLength={128}
        required
      />
    </label>
  );
}

function InvitationSummary({ request }) {
  return (
    <section className="panel request-detail" aria-label="Détail de la demande">
      <p className="eyebrow">RÉPONSE GRATUITE</p>
      <h2>{request.question}</h2>
      <p>
        Demande financée par <strong>{request.organization}</strong>
        {request.funding?.quote ? ` · ${request.funding.quote}` : ''}, pour{' '}
        <strong>{request.partner}</strong>.
      </p>
      <p>
        Période : du {date(request.periodStart)} au {date(request.periodEnd)} · Réponse attendue
        avant le {date(request.dueDate)}.
      </p>
      <h3>Pièces à préparer</h3>
      <p>{request.importGuide}</p>
      <ul>
        {request.requiredDocuments.map((document) => (
          <li key={document}>{document}</li>
        ))}
      </ul>
      <p>
        Origine des données :{' '}
        {request.sourceMode === 'signed'
          ? `signature attendue${request.issuer ? ' par ' + request.issuer : ''}`
          : 'déclaration et pièces justificatives'}
        .
      </p>
      {request.module === 'royalties' && (
        <p>
          Conditions : contrat {request.parameters.contractId} · version{' '}
          {request.parameters.contractVersion} · produit {request.parameters.productReference} ·
          taux {Number(request.parameters.rateBps) / 100} %.
        </p>
      )}
      <p>
        Le commanditaire recevra notamment{' '}
        {request.publicFields.map((field) => publicLabels[field] ?? field).join(', ')}.
      </p>
      <p className="help">
        {request.module === 'royalties' &&
          request.parameters.rateBps > 0 &&
          'Le taux et le montant permettent d’estimer les ventes nettes du produit après arrondi. '}
        Votre réponse est gratuite. L’organisation qui a demandé le contrôle utilise une unité à sa
        première vérification réussie.
      </p>
    </section>
  );
}

export function InvitationLanding({ credential, user, onAuthenticate, onAccepted }) {
  const [request, setRequest] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [selectedOrg, setSelectedOrg] = useState('');
  const [company, setCompany] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState('');
  const [loaded, setLoaded] = useState(false);
  const parsed = useMemo(() => {
    const [id, secret, ...extra] = (credential || '').split('.');
    return !extra.length && /^[a-f0-9]{32}$/.test(id || '') && /^[a-f0-9]{64}$/.test(secret || '')
      ? { id, secret }
      : null;
  }, [credential]);

  useEffect(() => {
    let active = true;
    if (!parsed) {
      setLoaded(true);
      return () => {
        active = false;
      };
    }
    api('/invitations/preview', parsed)
      .then((value) => {
        if (active) setRequest(value);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [parsed]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    api('/organizations')
      .then((items) => {
        if (!active) return;
        setOrganizations(items);
        if (items.length === 1) setSelectedOrg(items[0].id);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [user]);

  async function respond(action) {
    if (!request) return;
    setBusy(true);
    setError('');
    try {
      const body =
        action === 'accept'
          ? {
              secret: parsed?.secret,
              ...(selectedOrg ? { recipientOrgId: selectedOrg } : {}),
              ...(company ? { company } : {}),
            }
          : { secret: parsed?.secret };
      const result = await api(
        '/invitations/' + request.id + '/' + (action === 'accept' ? 'accept' : 'decline'),
        body,
      );
      setRequest((previous) => ({ ...previous, ...result }));
      setDecision(
        action === 'accept'
          ? 'Demande acceptée. Vous la retrouverez dans « Demandes reçues ». Votre réponse reste gratuite.'
          : 'Demande déclinée. Le contrôle ne sera pas décompté.',
      );
      if (action === 'accept') onAccepted?.(result);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Votre demande de contrôle"
        desc="Consultez la demande puis répondez gratuitement avec votre compte Clair."
      />
      {!loaded && <p role="status">Ouverture de l’invitation…</p>}
      {error && <p role="alert">{error}</p>}
      {loaded && !parsed && <p role="alert">Ce lien d’invitation est incomplet ou invalide.</p>}
      {request && <InvitationSummary request={request} />}
      {request && !user && (
        <section className="panel account-panel">
          <p>
            Pour protéger la demande, connectez-vous avec l’adresse invitée :{' '}
            <strong>{request.contact}</strong>.
          </p>
          <Button onClick={() => onAuthenticate('login')}>Se connecter</Button>{' '}
          <Button variant="secondary" onClick={() => onAuthenticate('register')}>
            Créer un compte gratuit
          </Button>
        </section>
      )}
      {request && user && request.contact.toLowerCase() !== user.email.toLowerCase() && (
        <p role="alert">
          Cette demande est adressée à {request.contact}. Connectez-vous avec cette adresse pour
          continuer.
        </p>
      )}
      {request &&
        user &&
        request.contact.toLowerCase() === user.email.toLowerCase() &&
        request.state === 'invited' &&
        !decision && (
          <section className="panel account-panel">
            <h3>Répondre au nom de votre entreprise</h3>
            {organizations.length > 0 && (
              <CompanyChoice
                organizations={organizations}
                value={selectedOrg}
                onChange={setSelectedOrg}
                company={company}
                onCompanyChange={setCompany}
              />
            )}
            {!organizations.length && (
              <CompanyChoice
                organizations={organizations}
                value={selectedOrg}
                onChange={setSelectedOrg}
                company={company}
                onCompanyChange={setCompany}
              />
            )}
            {organizations.length === 1 && <p>Vous répondrez au nom de {organizations[0].name}.</p>}
            <p className="help">
              Si vous représentez plusieurs entreprises, sélectionnez celle visée par cette demande.
            </p>
            <Button
              disabled={
                busy ||
                (organizations.length > 1 && !selectedOrg) ||
                (!organizations.length && !company.trim())
              }
              onClick={() => respond('accept')}
            >
              Accepter et ouvrir mon dossier
            </Button>{' '}
            <Button variant="secondary" disabled={busy} onClick={() => respond('decline')}>
              Décliner la demande
            </Button>
          </section>
        )}
      {decision && <p role="status">{decision}</p>}
      {request && request.state !== 'invited' && !decision && (
        <p role="status">État de la demande : {stateNames[request.state] ?? request.state}.</p>
      )}
      {request && user && ['inProgress', 'awaitingVerification'].includes(request.state) && (
        <Button onClick={() => onAccepted(request)}>Ouvrir mon dossier</Button>
      )}
    </>
  );
}

export function ReceiptHistory({ request }) {
  const { delivery, report, reviews = [] } = request;
  if (!delivery) return null;
  return (
    <>
      <p>
        Remise gratuite le {new Date(delivery.at).toLocaleString('fr-FR')} ·{' '}
        {delivery.sourceMode === 'signed'
          ? 'Source signée et approuvée à la remise'
          : 'Données déclarées'}
      </p>
      {request.currentSource && (
        <p>
          Au dernier chargement du dossier ·{' '}
          {
            {
              approved: 'Clé toujours approuvée par l’organisation demandeuse',
              revoked: 'Source révoquée dans le registre',
              unknown: 'Source inconnue du registre',
              withdrawn: 'Approbation retirée par l’organisation',
              rotated: 'La clé de la source a changé',
              expired: 'Signature expirée',
            }[request.currentSource]
          }
        </p>
      )}
      {request.state === 'awaitingVerification' && (
        <p>
          Vérification possible jusqu’au {new Date(delivery.verifyUntil).toLocaleString('fr-FR')}.
        </p>
      )}
      <details>
        <summary>{report ? 'Consulter les deux reçus' : 'Consulter le reçu de remise'}</summary>
        <p>Remise {delivery.id} · 0 contrôle consommé</p>
        {report && (
          <p>
            Vérification {report.id} · le {new Date(report.at).toLocaleString('fr-FR')} · 1 contrôle
            consommé
          </p>
        )}
        <p>Empreinte de la preuve</p>
        <code className="hash">{delivery.proofHash}</code>
      </details>
      {reviews.map((item, index) => (
        <p key={index}>
          <strong>
            {
              {
                accept: 'Montant accepté',
                clarify: 'Précision demandée',
                reply: 'Réponse du partenaire',
              }[item.action]
            }
          </strong>{' '}
          · {new Date(item.at).toLocaleString('fr-FR')} {item.message}
        </p>
      ))}
    </>
  );
}
export function ReceivedRequests({ user, onAuthenticate, onOpenRequest }) {
  const [requests, setRequests] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [selectedOrgs, setSelectedOrgs] = useState({});
  const [companies, setCompanies] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([api('/received-requests'), api('/organizations')])
      .then(([items, orgs]) => {
        if (active) {
          setRequests(items);
          setOrganizations(orgs);
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [user, revision]);

  async function accept(request) {
    setBusy(request.id);
    setError('');
    try {
      const organizationId = selectedOrgs[request.id];
      const accepted = await api('/invitations/' + request.invitation_id + '/accept', {
        ...(organizationId ? { recipientOrgId: organizationId } : {}),
        ...(companies[request.id] ? { company: companies[request.id] } : {}),
      });
      refresh((n) => n + 1);
      onOpenRequest?.(accepted);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy('');
    }
  }
  async function decline(request) {
    setBusy(request.id);
    setError('');
    try {
      await api('/invitations/' + request.invitation_id + '/decline', {});
      refresh((n) => n + 1);
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <PageHeading
        title="Demandes reçues"
        desc="Retrouvez les contrôles qui vous sont adressés. Votre réponse est gratuite."
      />
      {!user && (
        <section className="panel account-panel">
          <p>Connectez-vous pour retrouver les demandes associées à votre compte.</p>
          <Button onClick={() => onAuthenticate('login')}>Se connecter</Button>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {user && requests.length === 0 && (
        <p role="status" className="panel inbox-empty">
          Aucune demande reçue pour le moment.
        </p>
      )}
      {requests.map((request) => (
        <section
          className="panel received-card"
          key={request.id}
          aria-label={'Demande de ' + request.organization}
        >
          <p className="eyebrow">{stateNames[request.state] ?? request.state}</p>
          <h2>{request.moduleTitle}</h2>
          <p>
            <strong>{request.organization}</strong> demande un contrôle pour {request.partner}.
          </p>
          <p>
            Du {date(request.period_start)} au {date(request.period_end)} · avant le{' '}
            {date(request.due_date)}.
          </p>
          <ReceiptHistory request={request} />
          {request.reviews?.at(-1)?.action === 'clarify' && (
            <form
              className="account-panel"
              onSubmit={async (event) => {
                event.preventDefault();
                const message = new FormData(event.currentTarget).get('message');
                setBusy(request.id);
                setError('');
                try {
                  await api('/received-requests/' + request.id + '/reply', {
                    revision: request.revision,
                    message,
                  });
                  refresh((n) => n + 1);
                } catch (cause) {
                  setError(cause.message);
                } finally {
                  setBusy('');
                }
              }}
            >
              <label>
                Précision à envoyer au demandeur, sans données privées
                <textarea name="message" maxLength={500} required />
              </label>
              <Button type="submit" disabled={!!busy}>
                Répondre gratuitement
              </Button>
            </form>
          )}
          {!request.delivery && request.required_documents.length > 0 && (
            <p>À préparer : {request.required_documents.join(' ')}</p>
          )}
          {['vat', 'royalties'].includes(request.module) &&
            request.version === 2 &&
            request.state === 'inProgress' && (
              <div className="account-panel">
                <p className="help">
                  Contrôle pris en charge par {request.organization}. Préparez vos pièces ou
                  reprenez un lot .clair. Les factures restent sur votre appareil.
                </p>
                <Button onClick={() => onOpenRequest?.({ ...request, requestId: request.id })}>
                  Répondre à la demande
                </Button>
              </div>
            )}
          {request.state === 'inProgress' && request.version === 1 && (
            <p>
              Cette ancienne demande nécessite une nouvelle invitation. Contactez{' '}
              {request.requester_email || request.organization}.
            </p>
          )}
          {request.state === 'invited' && (
            <div className="account-panel">
              <CompanyChoice
                organizations={organizations}
                value={selectedOrgs[request.id] ?? ''}
                onChange={(value) =>
                  setSelectedOrgs((prior) => ({ ...prior, [request.id]: value }))
                }
                company={companies[request.id] ?? ''}
                onCompanyChange={(value) =>
                  setCompanies((prior) => ({ ...prior, [request.id]: value }))
                }
              />
              {organizations.length === 1 && (
                <p>Vous répondrez au nom de {organizations[0].name}.</p>
              )}
              <Button
                disabled={
                  busy === request.id ||
                  (organizations.length > 1 && !selectedOrgs[request.id]) ||
                  (!organizations.length && !companies[request.id]?.trim())
                }
                onClick={() => accept(request)}
              >
                Accepter et ouvrir mon dossier
              </Button>{' '}
              <Button
                variant="secondary"
                disabled={busy === request.id}
                onClick={() => decline(request)}
              >
                Décliner la demande
              </Button>
            </div>
          )}
        </section>
      ))}
    </>
  );
}
