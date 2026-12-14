import React, { useEffect, useRef, useState } from 'react';
import { CreditCard, ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Button } from '../../components/ui.jsx';
import { money } from './billing-model.js';
import { currentControl } from '../../../shared/control-catalog.mjs';

const date = (value) =>
  new Date(value).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const status = {
  paid: 'Payée',
  open: 'À régler',
  draft: 'Brouillon',
  void: 'Annulée',
  uncollectible: 'Impayée',
  active: 'Actif',
  past_due: 'Paiement en retard',
  unpaid: 'Impayé',
  paused: 'Suspendu',
  canceled: 'Résilié',
  incomplete: 'Paiement en attente',
  unrecognized: 'À vérifier avec le support',
};

function Conditions({ offer }) {
  return (
    <p>
      {offer.seats} partenaires actifs au maximum · {offer.units} contrôles par an
      <br />
      {offer.modules.map((m) => currentControl(m).title).join(' et ')}
    </p>
  );
}

function Profile({ profile, name, busy, submit, cancel }) {
  return (
    <form
      className="account-panel"
      aria-label="Coordonnées de facturation"
      onSubmit={(event) => {
        event.preventDefault();
        submit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <h4>Coordonnées de facturation</h4>
      <p>
        Enregistrez les coordonnées de la personne morale dans Stripe test. Utilisez des données
        fictives.
      </p>
      <div className="form-grid">
        <label>
          Raison sociale
          <input name="name" required maxLength={150} defaultValue={profile?.name ?? name} />
        </label>
        <label>
          Adresse e-mail du contact financier
          <input type="email" name="email" required maxLength={254} defaultValue={profile?.email} />
        </label>
        <label>
          Adresse
          <input name="line1" required maxLength={150} defaultValue={profile?.line1} />
        </label>
        <label>
          Code postal
          <input name="postalCode" required maxLength={20} defaultValue={profile?.postalCode} />
        </label>
        <label>
          Ville
          <input name="city" required maxLength={150} defaultValue={profile?.city} />
        </label>
        <label>
          Code pays à deux lettres
          <input
            name="country"
            minLength={2}
            maxLength={2}
            placeholder="FR"
            required
            defaultValue={profile?.country}
          />
        </label>
        <label>
          Numéro de TVA intracommunautaire si applicable
          <input name="vatId" maxLength={20} readOnly={!!profile} defaultValue={profile?.vatId} />
        </label>
      </div>
      <p className="help">
        Vérifiez votre numéro de TVA. Une correction après enregistrement nécessite le support.
      </p>
      <Button disabled={busy}>Enregistrer les coordonnées</Button>
      {profile && (
        <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>
          Annuler
        </Button>
      )}
    </form>
  );
}

function Summary({ quote, profile, busy, onConfirm, onBack }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const { offer, annual, invoice, currency, change, renewal } = quote;
  return (
    <section className="annual-summary" aria-label="Récapitulatif financier">
      <h4 tabIndex={-1} ref={ref}>
        Vérifiez le forfait {offer.name}
      </h4>
      <p>
        {profile.name} · {profile.email}
      </p>
      <Conditions offer={offer} />
      <dl>
        <div>
          <dt>Forfait annuel taxes incluses</dt>
          <dd>
            {money(annual.total, currency)} {currency.toUpperCase()}
          </dd>
        </div>
        <div>
          <dt>Dont taxes annuelles</dt>
          <dd>{money(annual.tax, currency)}</dd>
        </div>
        {change && (
          <div>
            <dt>Ajustement au prorata, taxes incluses</dt>
            <dd>{money(invoice.total, currency)}</dd>
          </div>
        )}
        <div>
          <dt>À régler maintenant</dt>
          <dd>{money(invoice.due, currency)}</dd>
        </div>
        <div>
          <dt>Dont taxes sur cette facture</dt>
          <dd>{money(invoice.tax, currency)}</dd>
        </div>
      </dl>
      <p>
        {renewal
          ? 'Prochain renouvellement le ' + date(renewal) + '.'
          : 'Paiement à la souscription, puis renouvellement automatique chaque année à la date anniversaire.'}
        {quote.estimatedDate &&
          ' Première échéance estimée le ' +
            new Date(quote.estimatedDate).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) +
            '.'}
      </p>
      <p>
        {change
          ? 'Le nouveau plafond s’applique après validation du changement. Les réservations et consommations de la période restent décomptées.'
          : 'Le forfait remplace le pilote après paiement. Les demandes déjà envoyées restent couvertes par leur période d’origine.'}
      </p>
      <p>
        Seule la première vérification réussie d’un dossier consomme un contrôle. Les invités
        répondent gratuitement. Aucun prélèvement par contrôle.
      </p>
      <p className="help">
        Simulation Stripe test valable jusqu’au {date(quote.expires)}. Aucun paiement réel.
      </p>
      <Button disabled={busy} onClick={onConfirm}>
        {change ? 'Confirmer le changement de forfait' : 'Confirmer et ouvrir Stripe test'}
      </Button>
      <Button disabled={busy} variant="secondary" onClick={onBack}>
        Revoir les offres
      </Button>
    </section>
  );
}

export function OrganizationBilling({ org, name, onWorkspace, returning = false }) {
  const [open, setOpen] = useState(returning),
    [state, setState] = useState(null),
    [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [editing, setEditing] = useState(false);
  const [revision, reload] = useState(0),
    [renew, setRenew] = useState(false);
  const root = '/organizations/' + org;
  const path = root + '/billing';
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setError('');
    setBusy(true);
    (async () => {
      const result = await api(path, undefined, undefined, options);
      if (controller.signal.aborted) return;
      setState(result);
      if (result.enabled) {
        const workspace = await api(root, undefined, undefined, options);
        if (!controller.signal.aborted) onWorkspace(workspace);
      }
    })()
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [open, path, revision, root, onWorkspace]);
  function refresh() {
    setRenew(false);
    setEditing(false);
    setQuote(null);
    reload((n) => n + 1);
  }
  async function act(action, body) {
    setError('');
    setBusy(true);
    try {
      const response = await api(path + '/' + action, body);
      if (action === 'preview') setQuote(response);
      else if (response.checkout) location.assign(response.checkout);
      else refresh();
    } catch (e) {
      setError(e.message);
      setQuote(null);
    } finally {
      setBusy(false);
    }
  }
  const profile = state?.profile,
    sub = state?.subscription;
  return (
    <section className="panel annual-billing">
      <button
        type="button"
        className="annual-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setQuote(null);
          setRenew(false);
        }}
        disabled={busy}
      >
        <CreditCard size={19} aria-hidden="true" />
        Forfait annuel et factures <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <>
          <p className="help">Réservé aux administrateurs de {name} · Stripe test</p>
          {busy && <p role="status">Actualisation de la facturation…</p>}
          {error && <p role="alert">{error}</p>}
          {state?.enabled === false && (
            <p>Les tarifs annuels ne sont pas encore configurés. Contactez Clair pour un devis.</p>
          )}
          {state?.enabled && (
            <>
              {!profile || editing ? (
                <Profile
                  profile={profile}
                  name={name}
                  busy={busy}
                  submit={(value) => act('profile', value)}
                  cancel={() => setEditing(false)}
                />
              ) : (
                <>
                  <div className="annual-contact">
                    <strong>{profile.name}</strong>
                    <p>
                      {profile.line1}, {profile.postalCode} {profile.city} · {profile.country}
                      <br />
                      {profile.email}
                      {profile.vatId ? ' · ' + profile.vatId : ''}
                    </p>
                    {!quote && !state.waiting && !state.checkout && (
                      <Button variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
                        Modifier les coordonnées
                      </Button>
                    )}
                  </div>
                  {sub && (
                    <div>
                      <h4>
                        {sub.offer?.name ?? 'Abonnement'} · {status[sub.status] ?? 'À vérifier'}
                      </h4>
                      {sub.end && (
                        <p>
                          {sub.cancel ? 'Fin du forfait' : 'Échéance'} le {date(sub.end)}.
                        </p>
                      )}
                      {!sub.active && (
                        <p>
                          Les nouveaux engagements annuels sont bloqués. Les invitations existantes
                          restent valables jusqu’à leur échéance.
                        </p>
                      )}
                      {sub.active &&
                        !quote &&
                        !state.waiting &&
                        !state.checkout &&
                        (renew ? (
                          <>
                            <p>
                              {sub.cancel
                                ? 'Le forfait sera renouvelé à la prochaine échéance.'
                                : 'Le forfait restera actif jusqu’à son échéance. Le renouvellement automatique sera arrêté.'}
                            </p>
                            <Button
                              disabled={busy}
                              onClick={() => act('renewal', { cancel: !sub.cancel })}
                            >
                              Confirmer {sub.cancel ? 'la reprise' : 'l’arrêt'}
                            </Button>
                            <Button
                              disabled={busy}
                              variant="secondary"
                              onClick={() => setRenew(false)}
                            >
                              Annuler
                            </Button>
                          </>
                        ) : (
                          <Button
                            disabled={busy}
                            variant="secondary"
                            onClick={() => setRenew(true)}
                          >
                            {sub.cancel
                              ? 'Réactiver le renouvellement'
                              : 'Arrêter le renouvellement'}
                          </Button>
                        ))}
                    </div>
                  )}
                  {state.checkout && (
                    <div>
                      <p>Un paiement de test est déjà ouvert pour cette organisation.</p>
                      <a href={state.checkout} rel="noreferrer">
                        Reprendre le paiement Stripe test
                      </a>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => act('abandon', {})}
                      >
                        Fermer cette session de paiement
                      </Button>
                    </div>
                  )}
                  {state.needsReview && (
                    <p role="alert">
                      La confirmation reste incertaine. Contactez le support avant tout nouvel
                      essai.
                    </p>
                  )}
                  {state.waiting && !state.needsReview && (
                    <p role="status">
                      Confirmation du paiement en attente. Actualisez le statut après validation.
                    </p>
                  )}
                  {state.retry && (
                    <Button disabled={busy} onClick={() => act('confirm', { token: state.retry })}>
                      Reprendre la confirmation
                    </Button>
                  )}
                  {quote ? (
                    <Summary
                      quote={quote}
                      profile={profile}
                      busy={busy}
                      onConfirm={() => act('confirm', { token: quote.token })}
                      onBack={() => setQuote(null)}
                    />
                  ) : (
                    state.canChoose &&
                    !renew && (
                      <div className="annual-options">
                        {state.plans
                          .filter((p) => p.price !== sub?.offer?.price)
                          .map((p) => (
                            <article key={p.price}>
                              <h4>{p.name}</h4>
                              <Conditions offer={p} />
                              <Button
                                disabled={busy}
                                onClick={() => act('preview', { price: p.price })}
                              >
                                Voir le tarif · {p.name}
                              </Button>
                            </article>
                          ))}
                      </div>
                    )
                  )}
                  {state.invoices.length > 0 && (
                    <section aria-label="Factures de l’organisation">
                      <h4>Dernières factures</h4>
                      {state.invoices.map((bill, index) => (
                        <div className="annual-invoice" key={bill.number ?? index}>
                          <span>
                            {bill.number} · {date(bill.at)} · {status[bill.status] ?? 'En attente'}
                          </span>
                          <strong>{money(bill.total, bill.currency)}</strong>
                          {bill.url && (
                            <a href={bill.url} target="_blank" rel="noreferrer">
                              Voir la facture <ExternalLink size={14} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      ))}
                    </section>
                  )}
                </>
              )}
            </>
          )}
          {(error || (state?.enabled && !editing && !quote)) && (
            <Button disabled={busy} variant="secondary" onClick={refresh}>
              <RefreshCw size={15} aria-hidden="true" />
              Actualiser le statut
            </Button>
          )}
        </>
      )}
    </section>
  );
}
