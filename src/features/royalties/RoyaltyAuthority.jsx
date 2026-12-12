import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, PageHeading } from '../../components/ui.jsx';
import { JourneySteps } from '../../components/JourneySteps.jsx';
import { OperationProgress } from '../../components/OperationProgress.jsx';
import { api } from '../../lib/api.js';
import { download } from '../../lib/files.js';
import { launchProof } from '../../lib/zk-client.js';
import { importUblFiles } from '../vat/ubl-import.js';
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
  value
    ? new Date(value + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC' })
    : '—';
const euro = (cents) => (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

export function RoyaltyAuthority({ requestId, onBack, onManageSources }) {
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
  const closed =
    request && Date.now() >= Date.parse(request.period_end + 'T23:59:59.999Z');

  async function importFiles(files) {
    if (!request || !files?.length) return;
    const current = ++token.current;
    setDraft(null);
    setConfirmedEmpty(false);
    setConfirmedComplete(false);
    setResult(null);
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
        throw Error('Le nouveau lot doit concerner la même entreprise et la même période que la révision précédente.');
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
      if (previous.mode !== 'signed') throw Error('Seul un lot signé peut servir de révision précédente.');
      const approvedSource = issuers.find((issuer) => issuer.id === request.issuer_id);
      if (!approvedSource || previous.manifest.issuerId !== approvedSource.id)
        throw Error('Le lot précédent doit avoir été signé par la source approuvée de cette demande.');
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
      if (current === token.current) setError(cause.message || 'Lot précédent invalide ou incompatible.');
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
      if (!confirmedComplete) throw Error('Confirmez que le lot contient toutes les ventes et tous les avoirs.');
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

  function clearDraft() {
    token.current++;
    task.current?.cancel();
    setDraft(null);
    setReports([]);
    setResult(null);
    setConfirmedComplete(false);
    setConfirmedEmpty(false);
    setPreviousManifest(null);
    setKey('');
    setError('');
  }

  return (
    <>
      <PageHeading
        title="Préparer mon lot de redevances"
        desc="Importez vos pièces sur cet appareil. Les données détaillées et la clé privée ne sont jamais envoyées au serveur."
        action={
          <Button variant="secondary" onClick={onBack} disabled={busy}>
            Retour aux demandes
          </Button>
        }
      />
      {loading && <p role="status">Chargement de la demande…</p>}
      {!loading && !request && (
        <section className="panel">
          <p role="alert">Cette demande est introuvable ou n’est plus associée à votre compte.</p>
          <Button onClick={onBack}>Retour aux demandes</Button>
        </section>
      )}
      {request && (request.module !== 'royalties' || request.version < 2) && (
        <p role="alert">Cette demande ne prend pas en charge les lots de redevances version 1.4.</p>
      )}
      {request && request.module === 'royalties' && request.version >= 2 && (
        <>
          <JourneySteps steps={['Ajouter mes factures', 'Vérifier et préparer', 'Lot privé prêt']} current={result ? 2 : draft || confirmedEmpty ? 1 : 0} />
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
              <p role="alert">La période n’est pas encore clôturée. Vous pourrez préparer le lot après sa fin.</p>
            )}
            {error && <div className="validation invalid" role="alert">{error}</div>}
            {result ? (
              <div className="result-panel">
                <h3>{signed ? 'Lot signé prêt' : 'Lot déclaré prêt'}</h3>
                <p>
                  {result.mode === 'signed'
                    ? `La source ${source?.name ?? ''} a signé l’engagement sur toutes les lignes. Le lot détaillé reste privé.`
                    : 'Le lot est déclaré complet, sans signature de source. Le commanditaire verra ce niveau de provenance.'}
                </p>
                <Button
                  variant="full"
                  onClick={() =>
                    download(result, 'redevances-' + request.id.slice(0, 8) + '.clair', {
                      compact: true,
                    })
                  }
                >
                  Télécharger mon lot privé
                </Button>
                <p className="help">
                  Ce fichier contient les références de produits et les montants privés. Il est
                  créé sur votre appareil et n’est pas transmis automatiquement.
                </p>
                <Button variant="secondary" onClick={clearDraft}>
                  Recommencer avec un autre lot
                </Button>
              </div>
            ) : (
              <>
                <h3>1. Ajouter vos factures et avoirs UBL</h3>
                <p className="help">
                  Exportez vos factures UBL 2.1 (Invoice 380) et avoirs (CreditNote 381) depuis votre
                  logiciel. Chaque ligne doit inclure la référence vendeur du produit. Le format
                  accepté est EUR, fournisseur unique, sans ajustement global non ventilé. Les
                  documents et diagnostics restent sur cet appareil.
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
                    <strong>{summary.documentCount} pièces · {summary.lineCount} lignes</strong>
                    <dl>
                      <div><dt>Entreprise</dt><dd>{draft.companyId}</dd></div>
                      <div><dt>Produit demandé · ventes</dt><dd>{euro(eligible?.salesCents ?? 0)}</dd></div>
                      <div><dt>Produit demandé · avoirs</dt><dd>{euro(eligible?.creditCents ?? 0)}</dd></div>
                      <div><dt>Base nette du produit</dt><dd>{euro(eligible?.netCents ?? 0)}</dd></div>
                    </dl>
                    <p className="help">
                      Le résumé est calculé localement. Toute ligne, y compris les autres produits,
                      reste liée au lot complet.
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
                      Si la source confirme qu’aucune vente ni aucun avoir n’existe sur la période,
                      elle peut signer une clôture vide. Une déclaration seule ne peut pas produire
                      un lot à zéro.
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
                            Si la source corrige un lot déjà signé, importez le fichier précédent. Son contenu
                            et sa signature seront vérifiés sur cet appareil avant de lier la nouvelle révision.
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
                              Révision {previousManifest.revision} vérifiée. Le prochain lot sera la révision{' '}
                              {previousManifest.revision + 1}.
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
                              <option key={issuer.id} value={issuer.id}>{issuer.name}</option>
                            ))}
                          </select>
                        </label>
                        {!expectedIssuer && (
                          <div className="notice">
                            <p>La source convenue n’est pas disponible dans le registre approuvé.</p>
                            {onManageSources && <Button variant="secondary" onClick={onManageSources}>Voir les sources de confiance</Button>}
                          </div>
                        )}
                        {expectedIssuer && <p className="help">Source convenue : {expectedIssuer.name}.</p>}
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
                        (signed && (!expectedIssuer || !source || !key || !confirmedComplete || (!currentDraft.lines.length && !confirmedEmpty))) ||
                        (!signed && !confirmedComplete)
                      }
                      onClick={prepare}
                    >
                      {busy ? 'Préparation en cours…' : signed ? 'Signer mon lot' : 'Préparer mon lot déclaré'}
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
