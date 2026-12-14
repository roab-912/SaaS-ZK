import React from 'react';
import { circuitName, date, displayDate } from '../../lib/format.js';
import { describe, publicValues, proofResult } from '../../../shared/circuit.mjs';
import { vatMoney } from '../../../shared/vat.mjs';
export function ControlSummary({ summary, verdict }) {
  return (
    <section className="control-summary" aria-label="Résultat du contrôle">
      <h3>{summary.question}</h3>
      <p className="control-amount">
        <strong>{summary.amount}</strong>
        {summary.direction}
      </p>
      <p>
        {summary.period} · {summary.partner}
      </p>
      <p className="help">{summary.limit}</p>
      {verdict ? (
        <div className="control-verdict">
          <p>
            <strong>{verdict.calculation}</strong>
          </p>
          <p>{verdict.provenance}</p>
          {verdict.observation && <p>{verdict.observation}</p>}
          <p>{verdict.comparison}</p>
        </div>
      ) : (
        <p>
          {summary.sourceMode === 'declared'
            ? 'Données déclarées'
            : 'Source indiquée · ' +
              summary.issuer +
              ' · Responsable · ' +
              summary.owner +
              ' · Entreprise · ' +
              summary.company}
          . Vérifiez le fichier pour confirmer le résultat.
        </p>
      )}
      <p>{summary.description}</p>
      <p className="help">
        {summary.rule} · {summary.version}
      </p>
    </section>
  );
}
export function PublicVerificationReport({
  envelope,
  status,
  checkedAt,
  verdict,
  sources = [],
  error = '',
}) {
  if (!envelope || !status || !checkedAt) return null;
  if (verdict)
    return (
      <article className="verification-report" aria-label="Rapport public de vérification">
        <h1>Clair — Rapport de vérification</h1>
        <p>
          {verdict.valid ? 'Preuve valide' : 'Résultat non validé pour ce contrôle'} ·{' '}
          {new Date(checkedAt).toLocaleString('fr-FR')}
        </p>
        <ControlSummary summary={verdict} verdict={verdict} />
        <h2>Empreinte du circuit</h2>
        <p className="hash">{envelope.circuitHash}</p>
        <p>
          Pour une vérification indépendante, utilisez le fichier de preuve et la référence reçue
          séparément. La confiance dépend du registre et de l’horloge consultés.
        </p>
      </article>
    );
  const fields = publicValues(envelope),
    outcome = proofResult(envelope),
    valid = status === 'valid',
    royaltySource = sources.find((source) => source.inputId === 'royalty_lot'),
    royaltyFields = Object.fromEntries(fields.map((field) => [field.id, field.value]));
  const manifest = envelope.vatManifest;
  return (
    <article className="verification-report" aria-label="Rapport public de vérification">
      <h1>Clair — Rapport de vérification</h1>
      <p>{circuitName(envelope.circuit)}</p>
      <p>
        <strong>{valid ? 'Preuve valide' : 'Preuve non validée'}</strong> ·{' '}
        {valid ? 'Résultat prouvé' : 'Résultat annoncé, non validé'} : {outcome ? 'Vrai' : 'Faux'}
      </p>
      {valid && !outcome && (
        <p>La preuve est valide ; la condition demandée n’est pas satisfaite.</p>
      )}
      {!valid && (
        <p>{error || 'La preuve, ses paramètres ou sa provenance n’ont pas été validés.'}</p>
      )}
      <p>
        Vérification effectuée sur cet appareil le{' '}
        <time dateTime={checkedAt}>
          {date(checkedAt)} à{' '}
          {new Date(checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
        </time>
        .
      </p>
      <h2>Règle et empreinte</h2>
      <p>{describe(envelope.circuit)}</p>
      <p className="hash">{envelope.circuitHash}</p>
      <h2>Informations publiques {valid ? 'vérifiées' : 'annoncées'}</h2>
      {fields.length ? (
        <dl>
          {fields.map((i) => (
            <div key={i.id}>
              <dt>{i.label}</dt>
              <dd>
                {i.type === 'date'
                  ? displayDate(i.value)
                  : i.type === 'boolean'
                    ? i.value
                      ? 'Vrai'
                      : 'Faux'
                    : String(i.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Les valeurs d’entrée sont privées.</p>
      )}
      {manifest && (
        <>
          <h2>Relevé TVA</h2>
          <p>Entreprise : {manifest.companyId}</p>
          <p>
            Période : {displayDate(manifest.periodStart)} au {displayDate(manifest.periodEnd)} ·{' '}
            {manifest.count} factures et avoirs.
          </p>
          <p>
            TVA collectée :{' '}
            {vatMoney(
              Number(fields.find((i) => i.id === 'sales_vat')?.value ?? 0) -
                Number(fields.find((i) => i.id === 'credit_vat')?.value ?? 0),
            )}
          </p>
          <p>L’exhaustivité du relevé est une déclaration de l’autorité signataire.</p>
        </>
      )}
      {envelope.circuit.royalties && (
        <>
          <h2>Redevances</h2>
          {envelope.royaltyManifest && <p>Entreprise : {envelope.royaltyManifest.companyId}</p>}
          <p>
            Période : {displayDate(envelope.circuit.royalties.periodStart)} au{' '}
            {displayDate(envelope.circuit.royalties.periodEnd)} · {royaltyFields.document_count}{' '}
            pièces · {royaltyFields.line_count} lignes.
          </p>
          <p>
            Montant calculé : {royaltyFields.royalty_negative ? '−' : ''}
            {vatMoney(royaltyFields.royalty_amount_cents)}
            {royaltyFields.royalty_negative ? ' · régularisation en faveur du licencié' : ''}
          </p>
          <p>
            Contrat {envelope.circuit.royalties.contractId}, version{' '}
            {envelope.circuit.royalties.contractVersion} · produit{' '}
            {envelope.circuit.royalties.productReference} · taux{' '}
            {(envelope.circuit.royalties.rateBps / 100).toLocaleString('fr-FR')} %.
          </p>
          {envelope.circuit.royalties.sourceMode === 'declared' ? (
            <p>Provenance : déclaration du répondant, sans signature d’une source approuvée.</p>
          ) : (
            <p>
              Provenance : {royaltySource?.issuerName ?? envelope.circuit.royalties.issuerId} ·{' '}
              {royaltySource?.valid ? 'signature vérifiée' : 'signature non vérifiée'}.
            </p>
          )}
          <p>Les lignes et montants des pièces restent privés.</p>
        </>
      )}
      <h2>Provenance</h2>
      {sources.length ? (
        <ul>
          {sources.map((source, index) => (
            <li key={source.inputId ?? index}>
              {source.issuerName ?? source.issuerId ?? 'Source'} :{' '}
              {source.valid
                ? 'source vérifiée dans le registre consulté'
                : source.reason || 'provenance non validée'}
              {source.expiresAt ? ' · Expiration : ' + date(source.expiresAt) : ''}
            </li>
          ))}
        </ul>
      ) : (
        <p>Aucune provenance certifiée n’a été validée pour ce rapport.</p>
      )}
      <p>
        Ce rapport contient uniquement les informations publiques. Il ne remplace pas le fichier de
        preuve .clair : vérifiez ce fichier et l’empreinte du circuit auprès de votre instance de
        confiance. Le contrôle dépend du registre et de l’horloge utilisés au moment indiqué.
      </p>
    </article>
  );
}
