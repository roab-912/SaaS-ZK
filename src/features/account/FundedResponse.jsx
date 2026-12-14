import React, { useEffect, useRef, useState } from 'react';
import { Button, PageHeading } from '../../components/ui.jsx';
import { JourneySteps } from '../../components/JourneySteps.jsx';
import { api } from '../../lib/api.js';
import { download } from '../../lib/files.js';
import { getControl } from '../../../shared/control-catalog.mjs';
import { vatMoney } from '../../../shared/vat.mjs';

const day = (value) =>
  new Date(value + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC' });

export function ResponseHeader({ request, step, back, busy, backLabel = 'Retour aux demandes' }) {
  const definition = getControl(request.module, request.version);
  const { parameters, requester_email: email } = request;
  return (
    <>
      <PageHeading
        title={definition.title}
        desc={definition.question}
        action={
          <Button variant="secondary" disabled={busy} onClick={back}>
            {backLabel}
          </Button>
        }
      />
      <JourneySteps
        steps={['Préparer mes pièces', 'Calculer ma réponse', 'Relire et transmettre']}
        current={step}
      />
      <section className="panel response-context" aria-label="Conditions du contrôle">
        <h2>Contrôle pris en charge par {request.organization}</h2>
        <p>
          Vous répondez gratuitement pour{' '}
          <strong>{request.recipient_company || request.partner}</strong>. Remise jusqu’au{' '}
          {day(request.due_date)} inclus (UTC).
        </p>
        <p>
          Du {day(request.period_start)} au {day(request.period_end)}
          {request.module === 'royalties' && (
            <>
              {' '}
              · Contrat {parameters.contractId} v{parameters.contractVersion} · Produit{' '}
              {parameters.productReference} · {parameters.rateBps / 100} %
            </>
          )}
        </p>
        <p>
          {request.source_mode === 'signed'
            ? 'Clôture signée requise par ' +
              (request.issuer_name || request.issuer_id) +
              '. Utilisez son lot .clair si vous en disposez.'
            : 'Une déclaration suffit. Le calcul est vérifié, l’origine des ventes reste déclarée.'}
        </p>
        <p className="help">
          En cas de blocage, contactez{' '}
          {email ? <a href={'mailto:' + email}>{email}</a> : request.organization}. Gardez vos
          factures et vos clés privées sur cet appareil.
        </p>
      </section>
    </>
  );
}

export function PublicResponse({
  request,
  envelope,
  delivery,
  setDelivery,
  busy,
  setBusy,
  onVerify,
}) {
  const [error, setError] = useState('');
  const heading = useRef(null);
  useEffect(() => {
    heading.current?.focus();
  }, [delivery]);
  const fields = Object.fromEntries(envelope.publicData.map((f) => [f.id, f.value]));
  const context = (envelope.circuit?.vat ?? envelope.circuit?.royalties)?.requestContext;
  const params = context?.parameters ?? request.parameters;
  const vat = request.module === 'vat';
  const manifest = envelope.vatManifest ?? envelope.royaltyManifest;
  const amount = vat
    ? fields.sales_vat - fields.credit_vat
    : (fields.royalty_negative ? -1 : 1) * fields.royalty_amount_cents;
  async function submit() {
    setError('');
    setBusy(true);
    try {
      setDelivery(
        await api('/proofs', {
          funding: { requestId: request.id, revision: request.revision },
          envelope,
        }),
      );
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="public-response">
      <h3 ref={heading} tabIndex={-1}>
        {delivery ? 'Réponse transmise' : 'Votre réponse est prête'}
      </h3>
      {delivery && (
        <p role="status">
          Remise gratuite le {new Date(delivery.at).toLocaleString('fr-FR')}. Reçu {delivery.id}.{' '}
          {request.organization} peut maintenant vérifier le résultat.
        </p>
      )}
      <section className="journey-summary" aria-label="Informations partagées">
        <h4>Ce que reçoit {request.organization}</h4>
        <dl>
          <div>
            <dt>{vat ? 'TVA après avoirs' : 'Redevances'}</dt>
            <dd>{vatMoney(amount)}</dd>
          </div>
          <div>
            <dt>Partenaire</dt>
            <dd>{context?.partnerId ?? request.partner}</dd>
          </div>
          <div>
            <dt>Période</dt>
            <dd>
              {day(request.period_start)} au {day(request.period_end)}
            </dd>
          </div>
          {vat ? (
            <>
              <div>
                <dt>TVA des ventes</dt>
                <dd>{vatMoney(fields.sales_vat)}</dd>
              </div>
              <div>
                <dt>TVA des avoirs</dt>
                <dd>{vatMoney(fields.credit_vat)}</dd>
              </div>
              <div>
                <dt>Factures et avoirs</dt>
                <dd>{fields.invoice_count}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>Contrat</dt>
                <dd>
                  {params.contractId} · version {params.contractVersion}
                </dd>
              </div>
              <div>
                <dt>Produit et taux</dt>
                <dd>
                  {params.productReference} · {params.rateBps / 100} %
                </dd>
              </div>
              <div>
                <dt>Volume</dt>
                <dd>
                  {fields.document_count} pièces · {fields.line_count} lignes
                </dd>
              </div>
            </>
          )}
          <div>
            <dt>Provenance</dt>
            <dd>{manifest ? 'Signature vérifiée · ' + manifest.issuerId : 'Données déclarées'}</dd>
          </div>
          {manifest && (
            <div>
              <dt>Entreprise du lot</dt>
              <dd>{manifest.companyId}</dd>
            </div>
          )}
        </dl>
        {!vat && params.rateBps > 0 && (
          <p>
            Le taux et le montant permettent d’estimer les ventes nettes de ce produit, à l’arrondi
            près.
          </p>
        )}
        <p>
          Le calcul a été vérifié sur cet appareil.{' '}
          {manifest
            ? 'La source atteste la clôture du lot.'
            : 'Vous déclarez le lot complet sans certification de sa source.'}
        </p>
        <p>
          La preuve inclut les identifiants du dossier et de l’organisation, la révision, l’échéance
          et les empreintes de contrôle{manifest ? ' ainsi que la clôture signée et ses dates' : ''}
          . Les pièces détaillées restent privées.
        </p>
        <details className="journey-details">
          <summary>Voir le contenu technique de la preuve</summary>
          <pre>{JSON.stringify(envelope, null, 2)}</pre>
        </details>
      </section>
      {error && <p role="alert">{error}</p>}
      {!delivery && (
        <Button variant="full" disabled={busy} onClick={submit}>
          {busy ? 'Transmission en cours…' : 'Transmettre ma réponse'}
        </Button>
      )}
      <p className="help">
        Transmission gratuite. Seul le demandeur utilise un contrôle lors de sa première
        vérification réussie.
      </p>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() =>
          download(
            envelope,
            'reponse-' + request.module + '-' + request.id.slice(0, 8) + '.clair',
            { compact: true },
          )
        }
      >
        Télécharger ma preuve publique
      </Button>
      {onVerify && (
        <Button variant="secondary" disabled={busy} onClick={() => onVerify(envelope)}>
          Vérifier ma preuve
        </Button>
      )}
    </div>
  );
}
