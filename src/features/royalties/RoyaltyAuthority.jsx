import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, PageHeading } from '../../components/ui.jsx';
import { JourneySteps } from '../../components/JourneySteps.jsx';
import { OperationProgress } from '../../components/OperationProgress.jsx';
import { api } from '../../lib/api.js';
import { download } from '../../lib/files.js';
import { compileForEngine, launchProof } from '../../lib/zk-client.js';
import { importUblFiles } from '../vat/ubl-import.js';
import { getControl } from '../../../shared/control-catalog.mjs';
import { keyFingerprint } from '../../../shared/attestations.mjs';
import { royaltyCapacity, royaltyCircuitValues } from '../../../shared/royalties-circuit.mjs';
import {
  createDeclaredRoyaltyLot,
  createRoyaltyDraft,
  royaltyLotSchema,
  royaltySummary,
  signRoyaltyLot,
  verifyRoyaltySignature,
} from '../../../shared/royalties.mjs';

const MAX_LOT_BYTES = 16 * 1024 * 1024;

const day = (value) =>
  value ? new Date(value + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '—';
const euro = (cents) =>
  (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

export function RoyaltyAuthority({ requestId, onBack, onManageSources, onVerify }) {
  const [request, setRequest] = useState(null);
  const [issuers, setIssuers] = useState([]);
  const [issuerId, setIssuerId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [draft, setDraft] = useState(null);
  const [reports, setReports] = useState([]);
  const [key, setKey] = useState('');
  const [confirmedComplete, setConfirmedComplete] = useState(false);
  const [confirmedEmpty, setConfirmedEmpty] = useState(false);
  const [previousManifest, setPreviousManifest] = useState(null);
  const [result, setResult] = useState(null);
  const [proofEnvelope, setProofEnvelope] = useState(null);
  const [delivery, setDelivery] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [importProgress, setImportProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const token = useRef(0);
  const task = useRef(null);

  useEffect(() => {
    let active = true;
    Promise.all([api('/received-requests'), api('/issuers')])
      .then(([requests, sources]) => {
        if (!active) return;
        const found = requests.find((item) => item.id === requestId);
        setRequest(found ?? null);
        setCompanyId(found?.recipient_company ?? found?.partner ?? '');
        const approved = sources.filter((source) => source.approved !== false);
        setIssuers(approved);
        const selected = approved.find((source) => source.id === found?.issuer_id);
        setIssuerId(selected?.id ?? '');
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      token.current++;
      task.current?.cancel();
    };
  }, [requestId]);

  const emptyDraft = useMemo(() => {
    if (!request || !companyId.trim()) return null;
    try {
      return createRoyaltyDraft({
        companyId,
        periodStart: request.period_start,
        periodEnd: request.period_end,
        lines: [],
      });
    } catch {
      return null;
    }
  }, [companyId, request]);
  const currentDraft = confirmedEmpty ? emptyDraft : draft;
  const summary = useMemo(() => {
    if (!currentDraft) return null;
    try {
      return royaltySummary(currentDraft, { allowEmpty: request?.source_mode === 'signed' });
    } catch {
      return null;
    }
  }, [currentDraft, request]);
  const targetProduct = request?.parameters?.productReference;
  const eligible = summary?.products.find((item) => item.reference === targetProduct);
  const expectedIssuer = issuers.find((issuer) => issuer.id === request?.issuer_id);
  const source = issuers.find((issuer) => issuer.id === issuerId);
  const signed = request?.source_mode === 'signed';
  const closed = request && Date.now() >= Date.parse(request.period_end + 'T23:59:59.999Z');

  async function importFiles(files) {
    if (!request || !files?.length) return;
    const current = ++token.current;
    setDraft(null);
    setConfirmedEmpty(false);
    setConfirmedComplete(false);
    setResult(null);
    setProofEnvelope(null);
    setReports([]);
    setError('');
    setBusy(true);
    try {
      const imported = await importUblFiles(files, {
        periodStart: request.period_start,
        periodEnd: request.period_end,
        includeRoyaltyLines: true,
        isCurrent: () => current === token.current,
        onProgress: (message, counts) => {
          if (current === token.current) {
            setProgress(message);
            setImportProgress(counts);
          }
        },
      });
      if (current !== token.current) return;
      if (
        previousManifest &&
        (imported.royaltyDraft.companyId !== previousManifest.companyId ||
          imported.royaltyDraft.periodStart !== previousManifest.periodStart ||
          imported.royaltyDraft.periodEnd !== previousManifest.periodEnd)
      )
        throw Error(
          'Le nouveau lot doit concerner la même entreprise et la même période que la révision précédente.',
        );
      setCompanyId(imported.royaltyDraft.companyId);
      setDraft(imported.royaltyDraft);
      setReports(imported.reports);
    } catch (cause) {
      if (current === token.current) setError(cause.message);
    } finally {
      if (current === token.current) {
        setBusy(false);
        setProgress('');
        setImportProgress(null);
      }
    }
  }

  async function importPreviousLot(file) {
    if (!file || !request) return;
    const current = ++token.current;
    setPreviousManifest(null);
    setError('');
    setBusy(true);
    try {
      if (file.size > MAX_LOT_BYTES) throw Error('Le lot précédent dépasse la limite de 16 Mo.');
      const previous = royaltyLotSchema.parse(JSON.parse(await file.text()));
      if (previous.mode !== 'signed')
        throw Error('Seul un lot signé peut servir de révision précédente.');
      const approvedSource = issuers.find((issuer) => issuer.id === request.issuer_id);
      if (!approvedSource || previous.manifest.issuerId !== approvedSource.id)
        throw Error(
          'Le lot précédent doit avoir été signé par la source approuvée de cette demande.',
        );
      if (
        previous.periodStart !== request.period_start ||
        previous.periodEnd !== request.period_end
      )
        throw Error('Le lot précédent ne correspond pas à la période de cette demande.');
      if (draft && previous.companyId !== draft.companyId)
        throw Error('Le lot précédent concerne une autre entreprise que les pièces importées.');
      if (!(await verifyRoyaltySignature(previous.manifest, approvedSource.jwk)))
        throw Error('La signature du lot précédent n’est pas valide pour la source approuvée.');
      setProgress('Vérification du lot précédent sur cet appareil…');
      task.current = launchProof({
        mode: 'royalties-verify',
        lot: previous,
        capacity: Math.max(previous.lines.length, 1),
      });
      await task.current.promise;
      if (current === token.current) {
        setPreviousManifest(previous.manifest);
        if (!draft) setCompanyId(previous.companyId);
      }
    } catch (cause) {
      if (current === token.current)
        setError(cause.message || 'Lot précédent invalide ou incompatible.');
    } finally {
      if (current === token.current) {
        setBusy(false);
        setProgress('');
      }
    }
  }

  async function prepare() {
    if (!request || !currentDraft) return;
    const current = ++token.current;
    setBusy(true);
    setError('');
    setResult(null);
    setProofEnvelope(null);
    try {
      if (!closed) throw Error('La période doit être terminée avant de préparer le lot.');
      if (!summary) throw Error('Vérifiez les lignes importées avant de continuer.');
      if (!signed) {
        const lot = createDeclaredRoyaltyLot(currentDraft, { confirmed: confirmedComplete });
        if (current === token.current) setResult(lot);
        return;
      }
      if (!source || source.id !== request.issuer_id || !expectedIssuer)
        throw Error('La source approuvée convenue dans la demande doit signer ce lot.');
      if (!key.trim()) throw Error('Importez la clé privée de la source autorisée à signer.');
      if (!confirmedComplete)
        throw Error('Confirmez que le lot contient toutes les ventes et tous les avoirs.');
      if (!currentDraft.lines.length && !confirmedEmpty)
        throw Error('Confirmez explicitement la clôture vide à signer.');
      let privateKey;
      try {
        privateKey = JSON.parse(key);
      } catch {
        throw Error('La clé privée .clair n’est pas un JSON valide.');
      }
      setProgress('Calcul de l’engagement privé sur cet appareil…');
      task.current = launchProof({ mode: 'royalties-commit', draft: currentDraft });
      const commitment = await task.current.promise;
      if (current !== token.current) return;
      const lot = await signRoyaltyLot({
        draft: currentDraft,
        commitment,
        source,
        privateKey,
        revision: previousManifest ? previousManifest.revision + 1 : 1,
        previousManifest,
        confirmedComplete,
        confirmedEmpty,
      });
      if (current === token.current) setResult(lot);
    } catch (cause) {
      if (current === token.current) setError(cause.message);
    } finally {
      if (current === token.current) {
        setBusy(false);
        setProgress('');
        setKey('');
      }
    }
  }

  async function generateProof() {
    if (!request || !result) return;
    const current = ++token.current;
    setBusy(true);
    setError('');
    setProofEnvelope(null);
    try {
      if (!request.context_hash || !Number.isInteger(Number(request.revision)))
        throw Error(
          'Le contexte figé de la demande est incomplet. Demandez au commanditaire de la renvoyer.',
        );
      const capacity = royaltyCapacity(result.lines.length);
      const selectedIssuer = signed ? expectedIssuer : null;
      if (signed && !selectedIssuer)
        throw Error('La source approuvée convenue dans la demande est introuvable.');
      const issuerKeyHash = selectedIssuer ? await keyFingerprint(selectedIssuer.jwk) : undefined;
      const requestContext = {
        requestId: request.id,
        revision: Number(request.revision),
        organizationId: request.org_id,
        partnerId: request.partner,
        moduleId: request.module,
        moduleVersion: Number(request.version),
        periodStart: request.period_start,
        periodEnd: request.period_end,
        dueDate: request.due_date,
        source: selectedIssuer
          ? {
              mode: 'signed',
              issuerId: selectedIssuer.id,
              keyHash: issuerKeyHash,
              ownerId: request.partner,
              independentRequired: false,
            }
          : { mode: 'declared' },
        parameters: request.parameters,
      };
      const circuit = await getControl(request.module, request.version).requestCircuit({
        capacity,
        requestId: request.id,
        revision: Number(request.revision),
        requestContextHash: request.context_hash,
        requestContext,
        periodStart: request.period_start,
        periodEnd: request.period_end,
        contractId: request.parameters.contractId,
        contractVersion: String(request.parameters.contractVersion),
        productReference: request.parameters.productReference,
        rateBps: Number(request.parameters.rateBps),
        sourceMode: request.source_mode,
        ...(selectedIssuer ? { issuerId: selectedIssuer.id, issuerKeyHash } : {}),
      });
      setProgress('Contrôle de la demande financée…');
      const funding = { requestId: request.id, revision: request.revision };
      await api('/circuits', { funding, circuit });
      await api('/prover/authorize', { funding });
      const compiled = await compileForEngine(circuit);
      if (current !== token.current) return;
      task.current = launchProof(
        {
          mode: 'prove',
          circuit,
          compiled,
          values: royaltyCircuitValues(result, circuit.royalties),
          royaltyBatch: result,
          ...(signed ? { issuers: issuers.filter((issuer) => issuer.approved !== false) } : {}),
        },
        (message) => current === token.current && setProgress(message),
      );
      const envelope = await task.current.promise;
      if (current !== token.current) return;
      setProgress('Vérification de la réponse sur votre appareil…');
      task.current = launchProof({ mode: 'verify', compiled, envelope, issuers });
      const verdict = await task.current.promise;
      if (!verdict.valid)
        throw Error(
          verdict.sources?.[0]?.reason ?? 'La preuve est invalide. Vérifiez le lot puis réessayez.',
        );
      await api('/prover/finish', { funding });
      if (current === token.current) setProofEnvelope(envelope);
    } catch (cause) {
      if (current === token.current) setError(cause.message);
    } finally {
      if (current === token.current) {
        setBusy(false);
        setProgress('');
      }
    }
  }

  async function deliver() {
    setBusy(true);
    setProgress('Transmission et contrôle de la réponse publique…');
    setError('');
    try {
      setDelivery(
        await api('/proofs', {
          funding: { requestId: request.id, revision: request.revision },
          envelope: proofEnvelope,
        }),
      );
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  }
  async function restoreLot(file) {
    if (!file) return;
    const current = ++token.current;
    setError('');
    setBusy(true);
    try {
      if (request.state !== 'inProgress' || !closed)
        throw Error('Cette demande ne peut pas encore recevoir de réponse.');
      if (file.size > MAX_LOT_BYTES) throw Error('Choisissez une archive de moins de 16 Mo.');
      const lot = royaltyLotSchema.parse(JSON.parse(await file.text()));
      if (
        lot.mode !== request.source_mode ||
        lot.periodStart !== request.period_start ||
        lot.periodEnd !== request.period_end
      )
        throw Error('La période ou la provenance du lot diffère de la demande.');
      if (
        lot.mode === 'signed' &&
        (!expectedIssuer ||
          expectedIssuer.id !== lot.manifest.issuerId ||
          !(await verifyRoyaltySignature(lot.manifest, expectedIssuer.jwk)))
      )
        throw Error('La source convenue doit avoir signé ce lot.');
      if (current !== token.current) return;
      task.current = launchProof({
        mode: 'royalties-verify',
        lot,
        capacity: royaltyCapacity(lot.lines.length),
      });
      await task.current.promise;
      if (current === token.current) setResult(lot);
    } catch (cause) {
      if (current === token.current) setError(cause.message);
    } finally {
      if (current === token.current) setBusy(false);
    }
  }

  function clearDraft() {
    setBusy(false);
    setProgress('');
    token.current++;
    task.current?.cancel();
    setDraft(null);
    setReports([]);
    setResult(null);
    setProofEnvelope(null);
    setConfirmedComplete(false);
    setConfirmedEmpty(false);
    setPreviousManifest(null);
    setKey('');
    setError('');
  }

  return (
    <>
      <PageHeading
        title="Répondre à la demande de redevances"
        desc="Importez vos pièces sur cet appareil. Les données détaillées et la clé privée ne sont jamais envoyées au serveur."
        action={
          <Button variant="secondary" onClick={onBack} disabled={busy}>
            Retour aux demandes
          </Button>
        }
      />
      {request && request.state !== 'inProgress' && (
        <p role="status">Ouvrez une demande acceptée et en cours pour préparer une réponse.</p>
      )}
      {loading && <p role="status">Chargement de la demande…</p>}
      {!loading && !request && (
        <section className="panel">
          <p role="alert">Cette demande est introuvable ou n’est plus associée à votre compte.</p>
          <Button onClick={onBack}>Retour aux demandes</Button>
        </section>
      )}
      {request && (request.module !== 'royalties' || request.version < 2) && (
        <p role="alert">
          Cette demande n’est pas compatible avec le parcours de redevances actuel.
        </p>
      )}
      {request &&
        request.module === 'royalties' &&
        request.version === 2 &&
        request.state === 'inProgress' && (
          <>
            <JourneySteps
              steps={['Ajouter mes pièces', 'Calcul sur cet appareil', 'Réponse prête à relire']}
              current={proofEnvelope ? 2 : result ? 1 : draft || confirmedEmpty ? 1 : 0}
            />
            <section className="panel form-panel">
              <h2>Demande financée par {request.organization}</h2>
              <p>
                Entreprise : <strong>{request.recipient_company || request.partner}</strong> · du{' '}
                {day(request.period_start)} au {day(request.period_end)}
              </p>
              <p>
                Produit demandé : <strong>{targetProduct}</strong> · contrat{' '}
                {request.parameters.contractId}, version {request.parameters.contractVersion} · taux{' '}
                {Number(request.parameters.rateBps) / 100} %.
              </p>
              <p className="notice">
                {signed
                  ? 'Une signature de la source approuvée convenue est exigée pour cette demande.'
                  : 'Cette demande accepte une déclaration sans signature de source.'}
              </p>
              {!closed && (
                <p role="alert">
                  La période n’est pas encore clôturée. Vous pourrez préparer le lot après sa fin.
                </p>
              )}
              {error && (
                <div className="validation invalid" role="alert">
                  {error}
                </div>
              )}
              {result ? (
                <div className="result-panel">
                  {proofEnvelope ? (
                    <>
                      <h3>{delivery ? 'Réponse transmise' : 'Votre réponse est prête'}</h3>
                      <p>
                        Montant prouvé :{' '}
                        <strong>
                          {proofEnvelope.publicData.find((item) => item.id === 'royalty_negative')
                            ?.value
                            ? '−'
                            : ''}
                          {euro(
                            proofEnvelope.publicData.find(
                              (item) => item.id === 'royalty_amount_cents',
                            )?.value ?? 0,
                          )}
                        </strong>
                        {proofEnvelope.publicData.find((item) => item.id === 'royalty_negative')
                          ?.value
                          ? ' · régularisation en votre faveur'
                          : ''}
                      </p>
                      <p className="help">
                        Le demandeur verra le produit, le taux, la période, le contrat, le nombre de
                        pièces et de lignes, le montant et la provenance. Le fichier identifie aussi
                        la demande et les entreprises concernées. Les factures restent sur votre
                        appareil.
                      </p>
                      <p>
                        {signed ? 'Signature vérifiée' : 'Données déclarées'} ·{' '}
                        {
                          proofEnvelope.publicData.find((item) => item.id === 'document_count')
                            ?.value
                        }{' '}
                        pièces ·{' '}
                        {proofEnvelope.publicData.find((item) => item.id === 'line_count')?.value}{' '}
                        lignes
                      </p>
                      {signed && (
                        <p>
                          Source {expectedIssuer?.name} · entreprise{' '}
                          {proofEnvelope.royaltyManifest.companyId}. Le manifeste signé est joint à
                          la preuve.
                        </p>
                      )}
                      {delivery ? (
                        <p role="status">
                          Remise gratuite le {new Date(delivery.at).toLocaleString('fr-FR')}. Reçu{' '}
                          {delivery.id}. {request.organization} peut maintenant vérifier le
                          résultat.
                        </p>
                      ) : (
                        <Button variant="full" disabled={busy} onClick={deliver}>
                          Transmettre gratuitement à {request.organization}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          download(
                            proofEnvelope,
                            'reponse-redevances-' + request.id.slice(0, 8) + '.clair',
                            {
                              compact: true,
                            },
                          )
                        }
                      >
                        Télécharger ma preuve publique
                      </Button>
                      {onVerify && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => onVerify(proofEnvelope)}
                        >
                          Vérifier ma preuve
                        </Button>
                      )}
                      <p className="help">
                        Demande liée : {request.id} · révision {request.revision}
                      </p>
                    </>
                  ) : (
                    <>
                      <h3>{signed ? 'Lot signé prêt' : 'Déclaration prête'}</h3>
                      <p>
                        {result.mode === 'signed'
                          ? `La source ${source?.name ?? ''} a signé l’engagement sur toutes les lignes. Le lot détaillé reste privé.`
                          : 'Le lot est déclaré complet, sans signature de source. Le demandeur verra ce niveau de provenance.'}
                      </p>
                      <Button variant="full" disabled={busy} onClick={generateProof}>
                        Calculer ma réponse
                      </Button>
                      <p className="help">
                        Le calcul se fait sur cet appareil, sans utiliser le quota du demandeur.
                        Avant transmission, vous pourrez relire exactement le montant et les
                        informations publiques.
                      </p>
                    </>
                  )}
                  {busy && <OperationProgress message={progress || 'Calcul en cours…'} />}
                  <details className="journey-details">
                    <summary>Conserver une copie privée du lot (avancé)</summary>
                    <p className="help">
                      Cette archive contient les lignes détaillées et sert à reprendre le dossier
                      plus tard. Ne la transmettez pas avec la preuve.
                    </p>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        download(
                          result,
                          'archive-privee-redevances-' + request.id.slice(0, 8) + '.clair',
                          {
                            compact: true,
                          },
                        )
                      }
                    >
                      Télécharger l’archive privée
                    </Button>
                  </details>
                  {!delivery && (
                    <Button variant="secondary" disabled={busy} onClick={clearDraft}>
                      Recommencer avec un autre lot
                    </Button>
                  )}
                </div>
              ) : (
                <>
                  <label>
                    Reprendre avec un lot préparé (.clair)
                    <input
                      type="file"
                      accept=".clair"
                      disabled={busy || !closed}
                      onChange={(event) => {
                        restoreLot(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  <h3>Ajouter vos factures et avoirs UBL</h3>
                  <p className="help">
                    Exportez vos factures UBL 2.1 (Invoice 380) et avoirs (CreditNote 381) depuis
                    votre logiciel. Chaque ligne doit inclure la référence vendeur du produit. Le
                    format accepté est EUR, fournisseur unique, sans ajustement global non ventilé.
                    Les documents et diagnostics restent sur cet appareil.
                  </p>
                  <label>
                    Factures et avoirs XML UBL
                    <input
                      aria-label="Importer les factures UBL de redevances"
                      type="file"
                      accept=".xml,application/xml,text/xml"
                      multiple
                      disabled={busy || confirmedEmpty}
                      onChange={(event) => {
                        importFiles(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  {draft && summary && (
                    <div className="journey-summary" aria-label="Résumé du lot importé">
                      <strong>
                        {summary.documentCount} pièces · {summary.lineCount} lignes
                      </strong>
                      <dl>
                        <div>
                          <dt>Entreprise</dt>
                          <dd>{draft.companyId}</dd>
                        </div>
                        <div>
                          <dt>Produit demandé · ventes</dt>
                          <dd>{euro(eligible?.salesCents ?? 0)}</dd>
                        </div>
                        <div>
                          <dt>Produit demandé · avoirs</dt>
                          <dd>{euro(eligible?.creditCents ?? 0)}</dd>
                        </div>
                        <div>
                          <dt>Base nette du produit</dt>
                          <dd>{euro(eligible?.netCents ?? 0)}</dd>
                        </div>
                      </dl>
                      <p className="help">
                        Le résumé est calculé localement. Toute ligne, y compris les autres
                        produits, reste liée au lot complet.
                      </p>
                      <details className="journey-details">
                        <summary>Voir les pièces reconnues</summary>
                        {reports.map((report, index) => (
                          <p key={index}>{report.name}</p>
                        ))}
                      </details>
                    </div>
                  )}
                  {signed && (
                    <div className="account-panel">
                      <h3>Clôture sans aucune pièce</h3>
                      <p className="help">
                        Si la source confirme qu’aucune vente ni aucun avoir n’existe sur la
                        période, elle peut signer une clôture vide. Une déclaration seule ne peut
                        pas produire un lot à zéro.
                      </p>
                      <label>
                        Identifiant de l’entreprise (SIREN ou identifiant TVA)
                        <input
                          value={companyId}
                          disabled={busy || !!draft}
                          onChange={(event) => setCompanyId(event.target.value)}
                        />
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={confirmedEmpty}
                          disabled={busy || !!draft}
                          onChange={(event) => setConfirmedEmpty(event.target.checked)}
                        />
                        Je confirme qu’il s’agit d’une clôture sans aucune pièce.
                      </label>
                    </div>
                  )}
                  {(draft || confirmedEmpty) && (
                    <>
                      {signed && (
                        <>
                          <h3>2. Signer le lot complet</h3>
                          <div className="account-panel">
                            <h3>Révision après correction (facultatif)</h3>
                            <p className="help">
                              Si la source corrige un lot déjà signé, importez le fichier précédent.
                              Son contenu et sa signature seront vérifiés sur cet appareil avant de
                              lier la nouvelle révision.
                            </p>
                            <label>
                              Lot signé précédent (.clair)
                              <input
                                aria-label="Importer le lot signé précédent"
                                type="file"
                                accept=".clair,application/json"
                                disabled={busy || !expectedIssuer}
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  event.target.value = '';
                                  importPreviousLot(file);
                                }}
                              />
                            </label>
                            {previousManifest && (
                              <p role="status">
                                Révision {previousManifest.revision} vérifiée. Le prochain lot sera
                                la révision {previousManifest.revision + 1}.
                              </p>
                            )}
                          </div>
                          <label>
                            Source approuvée attendue
                            <select
                              value={issuerId}
                              disabled={busy || !!request.issuer_id}
                              onChange={(event) => setIssuerId(event.target.value)}
                            >
                              <option value="">Choisir une source</option>
                              {issuers.map((issuer) => (
                                <option key={issuer.id} value={issuer.id}>
                                  {issuer.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {!expectedIssuer && (
                            <div className="notice">
                              <p>
                                La source convenue n’est pas disponible dans le registre approuvé.
                              </p>
                              {onManageSources && (
                                <Button variant="secondary" onClick={onManageSources}>
                                  Voir les sources de confiance
                                </Button>
                              )}
                            </div>
                          )}
                          {expectedIssuer && (
                            <p className="help">Source convenue : {expectedIssuer.name}.</p>
                          )}
                          <label>
                            Clé privée de la source (.clair)
                            <input
                              aria-label="Importer la clé privée de la source redevances"
                              type="file"
                              accept=".clair"
                              disabled={busy || !expectedIssuer}
                              onChange={async (event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (!file) return;
                                if (file.size > 4096) {
                                  setError('Clé trop volumineuse (4 Ko maximum).');
                                  return;
                                }
                                setKey(await file.text());
                              }}
                            />
                          </label>
                          <details className="journey-details">
                            <summary>Coller la clé de signature (avancé)</summary>
                            <label>
                              Clé privée JWK P-256
                              <textarea
                                aria-label="Clé privée JWK de la source redevances"
                                value={key}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={busy}
                                onChange={(event) => setKey(event.target.value)}
                              />
                            </label>
                          </details>
                          <label>
                            <input
                              type="checkbox"
                              checked={confirmedComplete}
                              disabled={busy}
                              onChange={(event) => setConfirmedComplete(event.target.checked)}
                            />
                            Je certifie que toutes les ventes et tous les avoirs de la période sont
                            présents, y compris ceux hors du produit demandé.
                          </label>
                        </>
                      )}
                      {!signed && (
                        <label>
                          <input
                            type="checkbox"
                            checked={confirmedComplete}
                            disabled={busy}
                            onChange={(event) => setConfirmedComplete(event.target.checked)}
                          />
                          Je déclare ce lot complet pour la période demandée.
                        </label>
                      )}
                      <Button
                        variant="full"
                        disabled={
                          busy ||
                          !closed ||
                          !summary ||
                          (signed &&
                            (!expectedIssuer ||
                              !source ||
                              !key ||
                              !confirmedComplete ||
                              (!currentDraft.lines.length && !confirmedEmpty))) ||
                          (!signed && !confirmedComplete)
                        }
                        onClick={prepare}
                      >
                        {busy
                          ? 'Préparation en cours…'
                          : signed
                            ? 'Signer mon lot'
                            : 'Préparer mon lot déclaré'}
                      </Button>
                    </>
                  )}
                  {busy && (
                    <OperationProgress
                      message={progress || 'Lecture et vérification sur votre appareil…'}
                      completed={importProgress?.completed}
                      total={importProgress?.total}
                      onCancel={() => {
                        token.current++;
                        task.current?.cancel();
                        setBusy(false);
                        setProgress('');
                        setKey('');
                      }}
                    />
                  )}
                </>
              )}
            </section>
          </>
        )}
    </>
  );
}
