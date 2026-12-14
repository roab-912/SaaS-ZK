import { getControl } from '../../../shared/control-catalog.mjs';
import { flushSync } from 'react-dom';
import { PublicVerificationReport } from './PublicVerificationReport.jsx';
import { CopyButton } from '../../components/CopyButton.jsx';
import { OperationProgress } from '../../components/OperationProgress.jsx';
import { date } from '../../lib/format.js';
import { VatStatement } from '../vat/VatStatement.jsx';
import { displayDate, circuitName } from '../../lib/format.js';
import React from 'react';
import { engineName } from '../../../shared/engines.mjs';
import { useState, useEffect, useRef } from 'react';
import { FileCheck2, LoaderCircle, Search, ShieldCheck, Upload, X, Printer } from 'lucide-react';
import { JourneySteps } from '../../components/JourneySteps.jsx';
import { Badge, Button, Empty, PageHeading } from '../../components/ui.jsx';
import { launchProof, compileForEngine } from '../../lib/zk-client.js';
import { api } from '../../lib/api.js';
import { signedInputs } from '../../../shared/attestations.mjs';
import {
  validateCircuit,
  circuitHash,
  describe,
  parseProof,
  proofResult,
  publicValues,
} from '../../../shared/circuit.mjs';

function RoyaltyStatement({ circuit, manifest, fields, source, proved }) {
  const value = (id) => fields.find((item) => item.id === id)?.value ?? 0;
  const negative = value('royalty_negative');
  const amount = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(
    value('royalty_amount_cents') / 100,
  );
  const config = circuit.royalties;
  return (
    <section className="panel form-panel">
      <h3>{proved ? 'Redevance prouvée' : 'Redevance annoncée · à vérifier'}</h3>
      <Badge tone={proved && (config.sourceMode === 'declared' || source?.valid) ? 'green' : ''}>
        {config.sourceMode === 'signed'
          ? proved && source?.valid
            ? 'Calcul et source vérifiés'
            : 'Signature annoncée · à vérifier'
          : 'Données déclarées · non certifiées'}
      </Badge>
      <div className="public-row">
        <span>Montant calculé</span>
        <strong>
          {negative ? '−' : ''}
          {amount}
        </strong>
      </div>
      {negative && <p>Régularisation en faveur du licencié.</p>}
      {manifest && (
        <div className="public-row">
          <span>Entreprise</span>
          <strong>{manifest.companyId}</strong>
        </div>
      )}
      <div className="public-row">
        <span>Période</span>
        <strong>
          {displayDate(config.periodStart)} au {displayDate(config.periodEnd)}
        </strong>
      </div>
      <div className="public-row">
        <span>Produit demandé</span>
        <strong>{config.productReference}</strong>
      </div>
      <div className="public-row">
        <span>Taux contractuel</span>
        <strong>{(config.rateBps / 100).toLocaleString('fr-FR')} %</strong>
      </div>
      <div className="public-row">
        <span>Pièces et lignes prouvées</span>
        <strong>
          {value('document_count')} pièces · {value('line_count')} lignes
        </strong>
      </div>
      <p className="help">
        Contrat {config.contractId}, version {config.contractVersion} · demande {config.requestId},
        révision {config.revision}.
      </p>
      {config.sourceMode === 'signed' && (
        <p className="help">
          {source
            ? source.valid
              ? `Signature vérifiée pour la source ${source.issuerName}. Expire le ${date(source.expiresAt)}.`
              : source.reason
            : `La source ${config.issuerId} doit être approuvée dans le registre du vérificateur.`}
        </p>
      )}
      <p className="help">Les lignes de factures et leurs montants restent privés.</p>
    </section>
  );
}

export function Verify({ initial, notify }) {
  const [envelope, setEnvelope] = useState(initial),
    [loadedName, setLoadedName] = useState(() =>
      initial ? circuitName(initial.circuit) + '.preuve.clair' : '',
    ),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(''),
    [status, setStatus] = useState(null),
    [expected, setExpected] = useState(''),
    [sources, setSources] = useState([]),
    [verificationError, setVerificationError] = useState(''),
    [checkedAt, setCheckedAt] = useState(null),
    [printVisible, setPrintVisible] = useState(false),
    [expectedRequestContext, setExpectedRequestContext] = useState('');
  const task = useRef(),
    input = useRef(),
    generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      task.current?.cancel();
    },
    [],
  );
  useEffect(() => {
    const before = () => {
      if (status && envelope && checkedAt) flushSync(() => setPrintVisible(true));
    };
    const after = () => setPrintVisible(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [status, envelope, checkedAt]);
  function printReport() {
    flushSync(() => setPrintVisible(true));
    try {
      window.print();
    } finally {
      setPrintVisible(false);
    }
  }
  const load = async (file) => {
    if (!file) return;
    const run = ++generation.current;
    task.current?.cancel();
    setBusy(false);
    setStatus(null);
    setEnvelope(null);
    setLoadedName('');
    setExpectedRequestContext('');
    setSources([]);
    setVerificationError('');
    try {
      if (file.size > 300000) throw Error();
      const raw = JSON.parse(await file.text());
      if (run !== generation.current) return;
      validateCircuit(raw.circuit);
      setEnvelope(parseProof(raw));
      setLoadedName(file.name);
    } catch {
      if (run !== generation.current) return;
      setStatus('invalid');
      const message =
        'Fichier invalide : format, valeurs publiques ou résultat incohérents (300 Ko maximum).';
      setVerificationError(message);
      notify(
        'Fichier invalide : format, valeurs publiques ou résultat incohérents (300 Ko maximum).',
        true,
      );
    }
  };
  const verify = async () => {
    const run = ++generation.current;
    setBusy(true);
    setStatus(null);
    setCheckedAt(null);
    setSources([]);
    setVerificationError('');
    try {
      parseProof(envelope);
      const hash = await circuitHash(envelope.circuit);
      if (expected.trim() && expected.trim().toLowerCase() !== hash)
        throw Error('Le circuit ne correspond pas à l’empreinte attendue.');
      if (
        expectedRequestContext.trim() &&
        expectedRequestContext.trim().toLowerCase() !==
          (envelope.circuit.royalties ?? envelope.circuit.vat)?.requestContextHash
      )
        throw Error('La preuve ne correspond pas à l’empreinte de demande attendue.');
      setProgress('Reconstruction du circuit public…');
      const compiled = await compileForEngine(envelope.circuit, envelope.engine);
      if (run !== generation.current) return;
      const issuers =
        envelope.circuit.vat ||
        envelope.circuit.royalties?.sourceMode === 'signed' ||
        signedInputs(envelope.circuit).length
          ? await api('/issuers')
          : undefined;
      if (run !== generation.current) return;
      task.current = launchProof(
        { mode: 'verify', envelope, compiled, ...(issuers ? { issuers } : {}) },
        setProgress,
      );
      const result = await task.current.promise;
      if (run === generation.current) {
        setStatus(result.valid ? 'valid' : 'invalid');
        setCheckedAt(new Date().toISOString());
        setSources(result.sources ?? []);
        if (result.proofValid && !result.valid)
          setVerificationError(
            'La preuve ZK est valide, mais la provenance signée n’est pas validée. Consultez les sources ci-dessous.',
          );
      }
    } catch (e) {
      if (run === generation.current) {
        setStatus('invalid');
        setVerificationError(e.message);
        setCheckedAt(new Date().toISOString());
        notify(e.message, true);
      }
    } finally {
      if (run === generation.current) setBusy(false);
    }
  };
  const context = (envelope?.circuit?.vat ?? envelope?.circuit?.royalties)?.requestContext;
  let fields = [],
    outcome = null;
  try {
    if (envelope) {
      fields = publicValues(envelope);
      outcome = proofResult(envelope);
    }
  } catch {}
  return (
    <>
      <PageHeading
        title="Vérifier une preuve"
        desc="Une vérification ouverte à tous, sans compte ni abonnement."
      />
      <JourneySteps
        steps={['Mon fichier', 'Vérification', 'Résultat']}
        current={status ? 2 : envelope ? 1 : 0}
      />
      <div className="verify-layout">
        <section className="panel form-panel">
          <div
            className="dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) load(e.dataTransfer.files[0]);
            }}
          >
            <span className="empty-icon">
              {envelope ? <FileCheck2 size={27} /> : <Upload size={27} />}
            </span>
            <h3>{envelope ? 'Fichier chargé' : 'Déposez votre preuve ici'}</h3>
            {envelope ? (
              <p className="loaded-proof-name" aria-label="Nom du fichier chargé">
                {loadedName}
              </p>
            ) : (
              <p>Un fichier .clair généré avec Clair</p>
            )}
            <Button disabled={busy} variant="secondary" onClick={() => input.current.click()}>
              {envelope ? 'Choisir un autre fichier' : 'Parcourir les fichiers'}
            </Button>
            <input
              ref={input}
              type="file"
              accept=".clair"
              aria-label="Fichier de preuve"
              hidden
              onChange={(e) => {
                load(e.target.files[0]);
                e.target.value = '';
              }}
            />
          </div>
          <details className="journey-details">
            <summary>Vérifier une règle précise (avancé)</summary>
            <label>
              Empreinte du circuit attendu <small>(facultatif)</small>
              <input
                disabled={busy}
                placeholder="Empreinte SHA-256 fournie par le demandeur"
                value={expected}
                onChange={(e) => {
                  setExpected(e.target.value);
                  setStatus(null);
                }}
              />
            </label>
            {(envelope?.circuit.royalties || envelope?.circuit.vat?.requestContext) && (
              <label>
                Empreinte de demande attendue <small>(facultatif)</small>
                <input
                  disabled={busy}
                  placeholder="Empreinte communiquée dans la demande de contrôle"
                  value={expectedRequestContext}
                  onChange={(e) => {
                    setExpectedRequestContext(e.target.value);
                    setStatus(null);
                  }}
                />
              </label>
            )}
          </details>
          <p className="help">
            Comparez la règle et ses paramètres à votre demande. Le titre d’un circuit ne garantit
            pas sa signification.
          </p>
          <Button variant="full" disabled={!envelope || busy} onClick={verify}>
            {busy ? <LoaderCircle size={18} className="spin" /> : <ShieldCheck size={18} />}Vérifier
            la preuve
          </Button>
          {busy && <OperationProgress message={progress} />}
          {status && (
            <div className={'validation ' + (status === 'invalid' ? 'invalid' : '')} role="status">
              {status === 'valid' ? <ShieldCheck size={22} /> : <X size={22} />}
              <div>
                <strong>{status === 'valid' ? 'Preuve valide' : 'Preuve invalide'}</strong>
                <p>
                  {status === 'valid'
                    ? context
                      ? context.source.mode === 'signed'
                        ? 'Calcul et signature vérifiés. La source atteste le contenu du lot.'
                        : 'Calcul vérifié sur les données déclarées. Leur origine reste déclarative.'
                      : outcome
                        ? 'La preuve confirme que la règle donne vrai.'
                        : 'La preuve confirme que la règle donne faux. La preuve est valide, la condition n’est pas satisfaite.'
                    : verificationError ||
                      'La preuve, le circuit ou les paramètres ne correspondent pas.'}
                </p>
              </div>
            </div>
          )}
          {status && envelope && checkedAt && (
            <div className="verification-actions">
              <p className="help">
                Vérification effectuée le <time dateTime={checkedAt}>{date(checkedAt)}</time> sur
                cet appareil.
              </p>
              <Button variant="secondary" onClick={printReport}>
                <Printer size={17} />
                Imprimer le rapport public
              </Button>
            </div>
          )}
        </section>
        <section className="panel explanation">
          <h2>Ce que contient la preuve</h2>
          {envelope ? (
            <>
              <Badge>
                {envelope.circuit.vat
                  ? 'Relevé de factures signé · TVA'
                  : envelope.circuit.royalties?.sourceMode === 'signed'
                    ? 'Lot signé · Redevances'
                    : signedInputs(envelope.circuit).length
                      ? envelope.privateAttestations?.length
                        ? 'Signatures privées prouvées · Noir'
                        : 'Attestations publiques jointes'
                      : 'Données déclarées · Non certifiées'}
              </Badge>
              {context ? (
                <>
                  <h3>{getControl(context.moduleId, context.moduleVersion).title}</h3>
                  <p>
                    Pour {context.partnerId} · dossier {context.requestId.slice(0, 8)} · révision{' '}
                    {context.revision}
                  </p>
                  <p className="help">
                    {status === 'valid' && expectedRequestContext.trim()
                      ? 'La preuve correspond à la demande attendue.'
                      : 'Pour comparer ce fichier à votre demande, renseignez son empreinte dans les options avancées.'}
                  </p>
                </>
              ) : (
                <h3>{circuitName(envelope.circuit)}</h3>
              )}
              <details className="journey-details">
                <summary>Détails du moteur de preuve</summary>
                <p className="help">Moteur : {engineName(envelope.engine)}</p>
              </details>
              <p>{envelope.circuit.description}</p>
              {!context && (
                <>
                  <div className="statement">{describe(envelope.circuit)}</div>
                  <h4>
                    {status === 'valid' ? 'Résultat prouvé' : 'Résultat annoncé — à vérifier'}
                  </h4>
                  <p>{outcome === null ? 'Indéterminé' : outcome ? 'Vrai' : 'Faux'}</p>
                </>
              )}
              {envelope.circuit.vat && (
                <VatStatement
                  circuit={envelope.circuit}
                  manifest={envelope.vatManifest}
                  sales={fields.find((i) => i.id === 'sales_vat')?.value ?? 0}
                  credits={fields.find((i) => i.id === 'credit_vat')?.value ?? 0}
                  source={sources[0]}
                  proved={status === 'valid'}
                />
              )}
              {envelope.circuit.royalties && (
                <RoyaltyStatement
                  circuit={envelope.circuit}
                  manifest={envelope.royaltyManifest}
                  fields={fields}
                  source={sources.find((item) => item.inputId === 'royalty_lot')}
                  proved={status === 'valid'}
                />
              )}
              <h4>Valeurs publiques</h4>
              {fields.length ? (
                fields.map((i) => (
                  <div className="public-row" key={i.id}>
                    <span>{i.label}</span>
                    <strong>{i.type === 'date' ? displayDate(i.value) : String(i.value)}</strong>
                  </div>
                ))
              ) : (
                <p className="muted">
                  Toutes les valeurs d’entrée sont privées. Le résultat, le circuit et la provenance
                  éventuelle restent publics.
                </p>
              )}
              {signedInputs(envelope.circuit).length > 0 && (
                <>
                  <h4>Provenance des données signées</h4>
                  <p className="help">
                    Les signatures des entrées privées sont vérifiées dans le circuit ZK sans
                    révéler les valeurs. Les attestations publiques sont jointes à la preuve.
                    L’approbation et les dates sont contrôlées à chaque vérification.
                  </p>
                  {signedInputs(envelope.circuit).map((input) => {
                    const source = sources.find((s) => s.inputId === input.id);
                    return (
                      <div
                        className={
                          source && status === 'valid'
                            ? 'validation'
                            : source && !source.valid
                              ? 'validation invalid'
                              : 'notice spaced'
                        }
                        key={input.id}
                      >
                        <div>
                          <strong>
                            {input.label} · {source?.issuerName ?? input.attestation.issuerId}
                          </strong>
                          <p>
                            {!source
                              ? 'Provenance annoncée — à vérifier'
                              : source.valid && status === 'valid'
                                ? 'Origine vérifiée · Source approuvée'
                                : source.reason}
                          </p>
                          <small>
                            Champ signé : {input.attestation.claim}
                            {input.visibility === 'private' ? ' · Valeur et signature privées' : ''}
                          </small>
                          <details className="journey-details">
                            <summary>Identifiant de la clé (avancé)</summary>
                            <span className="hash-with-copy">
                              <code className="hash">{input.attestation.keyHash}</code>
                              <CopyButton
                                value={input.attestation.keyHash}
                                label={'Copier l’empreinte de la source ' + input.label}
                              />
                            </span>
                          </details>
                          {source && (
                            <p>Expiration : {new Date(source.expiresAt).toLocaleString('fr-FR')}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
              {envelope.circuit.royalties?.sourceMode === 'signed' && (
                <>
                  <h4>Provenance du lot</h4>
                  <div
                    className={
                      sources[0]?.valid && status === 'valid'
                        ? 'validation'
                        : sources[0] && !sources[0].valid
                          ? 'validation invalid'
                          : 'notice spaced'
                    }
                  >
                    <strong>{sources[0]?.issuerName ?? envelope.royaltyManifest.issuerId}</strong>
                    <p>
                      {!sources[0]
                        ? 'Signature et approbation à vérifier'
                        : sources[0].valid && status === 'valid'
                          ? 'Signature valide · source approuvée'
                          : sources[0].reason}
                    </p>
                    <small>La signature couvre le lot complet sans révéler ses lignes.</small>
                  </div>
                </>
              )}
              <details className="journey-details">
                <summary>Consulter le circuit complet</summary>
                <h4>Empreinte du circuit</h4>
                <span className="hash-with-copy">
                  <code className="hash">{envelope.circuitHash}</code>
                  <CopyButton value={envelope.circuitHash} label="Copier l’empreinte du circuit" />
                </span>
                <pre>{JSON.stringify(envelope.circuit, null, 2)}</pre>
              </details>
              <div className="notice">
                La preuve porte sur ces paramètres, y compris les dates affichées. Elle ne se met
                pas à jour avec le temps et ne prouve pas l’identité de la personne qui la présente.
              </div>
            </>
          ) : (
            <Empty icon={Search} title="Tout est vérifiable.">
              La règle, ses entrées publiques et son empreinte apparaîtront ici.
            </Empty>
          )}
        </section>
      </div>
      {printVisible && status && envelope && checkedAt && (
        <PublicVerificationReport
          envelope={envelope}
          status={status}
          checkedAt={checkedAt}
          sources={sources}
          error={verificationError}
        />
      )}
    </>
  );
}
