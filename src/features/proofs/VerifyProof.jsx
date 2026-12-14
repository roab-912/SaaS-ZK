import {
  controlVerdict,
  summarizePublicControl,
  expectedContextSchema,
  expectedContextFile,
  unsupportedMessage,
  unsupportedVersion,
} from '../../../shared/verification-report.mjs';
import { validateTrustSnapshot } from '../../../shared/trust-snapshot.mjs';
import { flushSync } from 'react-dom';
import { ControlSummary, PublicVerificationReport } from './PublicVerificationReport.jsx';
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

export function Verify({ initial, notify }) {
  const [envelope, setEnvelope] = useState(initial),
    [loadedName, setLoadedName] = useState(() =>
      initial ? circuitName(initial.circuit) + '.preuve.clair' : '',
    ),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(''),
    [status, setStatus] = useState(null),
    [reference, setReference] = useState(null),
    [referenceError, setReferenceError] = useState(''),
    [verdict, setVerdict] = useState(null),
    [expected, setExpected] = useState(''),
    [sources, setSources] = useState([]),
    [verificationError, setVerificationError] = useState(''),
    [checkedAt, setCheckedAt] = useState(null),
    [printVisible, setPrintVisible] = useState(false),
    [expectedRequestContext, setExpectedRequestContext] = useState('');
  const task = useRef(),
    input = useRef(),
    referenceInput = useRef(),
    resultPanel = useRef(),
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
  useEffect(() => {
    if (status && verdict && window.matchMedia?.('(max-width: 760px)').matches)
      resultPanel.current?.scrollIntoView?.({ block: 'start' });
  }, [status, verdict]);
  function printReport() {
    flushSync(() => setPrintVisible(true));
    try {
      window.print();
    } finally {
      setPrintVisible(false);
    }
  }
  async function loadReference(file) {
    const run = ++generation.current;
    setStatus(null);
    setReference(null);
    setReferenceError('');
    setExpectedRequestContext('');
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 1024) throw Error();
      const value = expectedContextSchema.parse(JSON.parse(await file.text()));
      if (run === generation.current) setReference({ name: file.name, value });
    } catch {
      if (run === generation.current)
        setReferenceError(
          'Référence invalide. Choisissez le fichier de demande reçu séparément ou retirez-le.',
        );
    } finally {
      if (run === generation.current) setBusy(false);
    }
  }
  const load = async (file) => {
    if (!file) return;
    const run = ++generation.current;
    task.current?.cancel();
    setBusy(false);
    setStatus(null);
    setReference(null);
    setReferenceError('');
    setEnvelope(null);
    setLoadedName('');
    setExpectedRequestContext('');
    setSources([]);
    setVerificationError('');
    try {
      if (file.size > 300000) throw Error();
      const raw = JSON.parse(await file.text());
      if (run !== generation.current) return;
      if (unsupportedVersion(raw)) throw Error(unsupportedMessage);
      validateCircuit(raw.circuit);
      setEnvelope(parseProof(raw));
      setLoadedName(file.name);
    } catch (error) {
      if (run !== generation.current) return;
      setStatus('invalid');
      const message =
        error.message === unsupportedMessage
          ? unsupportedMessage
          : 'Fichier invalide : format, valeurs publiques ou résultat incohérents (300 Ko maximum).';
      setVerificationError(message);
      notify(message, true);
    }
  };
  const verify = async () => {
    const run = ++generation.current;
    setBusy(true);
    setStatus(null);
    setCheckedAt(null);
    setVerdict(null);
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
      let registry = null;
      if (context?.source.mode === 'signed') {
        try {
          registry = await validateTrustSnapshot(await api('/verification-registry'));
        } catch {
          /* Still verify the calculation. No trusted source is available. */
        }
      }
      const issuers = context
        ? (registry?.issuers ?? [])
        : envelope.circuit.vat ||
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
      const report = context
        ? await controlVerdict(
            envelope,
            result,
            registry,
            reference?.value ??
              (expectedRequestContext.trim()
                ? expectedContextFile(expectedRequestContext.trim().toLowerCase())
                : null),
          )
        : null;
      if (run === generation.current) {
        setVerdict(report);
        setStatus((report?.valid ?? result.valid) ? 'valid' : 'invalid');
        setCheckedAt(new Date().toISOString());
        setSources(result.sources ?? []);
        if (report && !report.valid)
          setVerificationError(
            !report.proofValid
              ? report.calculation
              : report.context === 'different'
                ? report.comparison
                : report.provenance,
          );
        else if (result.proofValid && !result.valid)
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
          {context && (
            <div>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => referenceInput.current.click()}
              >
                {reference ? 'Changer la référence' : 'Ajouter la référence (facultatif)'}
              </Button>
              <input
                ref={referenceInput}
                hidden
                type="file"
                accept=".clair"
                aria-label="Référence de la demande"
                disabled={busy}
                onChange={(event) => {
                  loadReference(event.target.files[0]);
                  event.target.value = '';
                }}
              />
              <p className="help">
                Pour comparer la preuve à votre demande, ajoutez la référence reçue séparément du
                demandeur par un canal de confiance.
              </p>
              {reference && <p className="loaded-proof-name">{reference.name}</p>}
              {referenceError && <p role="alert">{referenceError}</p>}
              {(reference || referenceError) && (
                <Button variant="secondary" disabled={busy} onClick={() => loadReference(null)}>
                  Retirer la référence
                </Button>
              )}
            </div>
          )}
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
                  disabled={busy || !!reference || !!referenceError}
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
          {!context && (
            <p className="help">
              Comparez la règle et ses paramètres à votre demande. Le titre d’un circuit ne garantit
              pas sa signification.
            </p>
          )}
          <Button variant="full" disabled={!envelope || busy || !!referenceError} onClick={verify}>
            {busy ? <LoaderCircle size={18} className="spin" /> : <ShieldCheck size={18} />}Vérifier
            la preuve
          </Button>
          {busy && <OperationProgress message={progress} />}
          {status && (
            <div
              ref={resultPanel}
              className={'validation ' + (status === 'invalid' ? 'invalid' : '')}
              role="status"
            >
              {status === 'valid' ? <ShieldCheck size={22} /> : <X size={22} />}
              <div>
                <strong>
                  {status === 'valid'
                    ? 'Preuve valide'
                    : verdict?.proofValid
                      ? 'Résultat non validé pour ce contrôle'
                      : 'Preuve invalide'}
                </strong>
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
              {context ? (
                <ControlSummary
                  summary={summarizePublicControl(envelope)}
                  verdict={status ? verdict : null}
                />
              ) : (
                <>
                  <Badge>
                    {envelope.circuit.vat
                      ? 'Relevé de factures signé · TVA'
                      : signedInputs(envelope.circuit).length
                        ? envelope.privateAttestations?.length
                          ? 'Signatures privées prouvées · Noir'
                          : 'Attestations publiques jointes'
                        : 'Données déclarées · Non certifiées'}
                  </Badge>
                  <h3>{circuitName(envelope.circuit)}</h3>
                </>
              )}
              <details className="journey-details">
                <summary>Détails du moteur de preuve</summary>
                {context && (
                  <>
                    <p>
                      Demande {context.requestId} · révision {context.revision}
                    </p>
                    <p>Valeurs publiques de la preuve</p>
                    {fields.map((item) => (
                      <div key={item.id} className="public-row">
                        <span>{item.label}</span>
                        <strong>
                          {item.type === 'date' ? displayDate(item.value) : String(item.value)}
                        </strong>
                      </div>
                    ))}
                    {context.source.mode === 'signed' && (
                      <>
                        <p>Empreinte de la clé attendue</p>
                        <code className="hash">{context.source.keyHash}</code>
                        <p>
                          Expiration de la signature ·{' '}
                          {date((envelope.vatManifest ?? envelope.royaltyManifest)?.expiresAt)}
                        </p>
                      </>
                    )}
                  </>
                )}
                <p className="help">Moteur : {engineName(envelope.engine)}</p>
              </details>
              {!context && (
                <>
                  <p>{envelope.circuit.description}</p>

                  <div className="statement">{describe(envelope.circuit)}</div>
                  <h4>
                    {status === 'valid' ? 'Résultat prouvé' : 'Résultat annoncé — à vérifier'}
                  </h4>
                  <p>{outcome === null ? 'Indéterminé' : outcome ? 'Vrai' : 'Faux'}</p>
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
                  <h4>Valeurs publiques</h4>
                  {fields.length ? (
                    fields.map((i) => (
                      <div className="public-row" key={i.id}>
                        <span>{i.label}</span>
                        <strong>
                          {i.type === 'date' ? displayDate(i.value) : String(i.value)}
                        </strong>
                      </div>
                    ))
                  ) : (
                    <p className="muted">
                      Toutes les valeurs d’entrée sont privées. Le résultat, le circuit et la
                      provenance éventuelle restent publics.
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
                                {input.visibility === 'private'
                                  ? ' · Valeur et signature privées'
                                  : ''}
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
                                <p>
                                  Expiration : {new Date(source.expiresAt).toLocaleString('fr-FR')}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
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
          verdict={verdict}
          sources={sources}
          error={verificationError}
        />
      )}
    </>
  );
}
