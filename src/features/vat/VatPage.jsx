import { OperationProgress } from '../../components/OperationProgress.jsx';
import { VatAuthority } from './VatAuthority.jsx';
import { getControl } from '../../../shared/control-catalog.mjs';
import { PublicResponse, ResponseHeader } from '../account/FundedResponse.jsx';
import { JourneySteps } from '../../components/JourneySteps.jsx';
import { downloadOriginalUbl, vatOriginalsFilename } from '../../lib/ubl-files.js';
import { verifyVatDocuments, VAT_DOCUMENT_LIMITS } from '../../../shared/vat-documents.mjs';
import React, { useEffect, useRef, useState } from 'react';
import { Download, Fingerprint, LoaderCircle, Save } from 'lucide-react';
import { Button, PageHeading } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { download } from '../../lib/files.js';
import { compileForEngine, launchProof } from '../../lib/zk-client.js';
import {
  parseVatBatch,
  vatSummary,
  vatDraftFromBatch,
  vatCircuit,
  vatCapacity,
  vatPublicValues,
  verifyVatManifest,
  parseEuroCents,
  vatMoney,
  matchVatManifest,
} from '../../../shared/vat.mjs';
import { VatStatement } from './VatStatement.jsx';
import { VatGuarantees } from './VatGuarantees.jsx';
export function VatResponse({ requestId, onBack, notify }) {
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api('/received-requests', undefined, undefined, { signal: controller.signal })
      .then((rows) => {
        const row = rows.find((item) => item.id === requestId);
        if (
          !row ||
          row.module !== 'vat' ||
          row.version !== 2 ||
          row.state !== 'inProgress' ||
          !row.request_context
        )
          throw Error('Ouvrez une demande de TVA acceptée et en cours.');
        setRequest(row);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [requestId]);
  if (error)
    return (
      <section className="panel">
        <p role="alert">{error}</p>
        <Button onClick={onBack}>Retour aux demandes</Button>
      </section>
    );
  if (!request || request.id !== requestId) return <p role="status">Ouverture de la demande…</p>;
  return <VatPage key={request.id} request={request} notify={notify} onBack={onBack} />;
}

export function VatPage({ notify, refresh, onVerify, onManageSources, request, onBack }) {
  const funding = request ? { requestId: request.id, revision: request.revision } : null;
  const [delivery, setDelivery] = useState(null);
  const [preparing, setPreparing] = useState(false),
    [batch, setBatch] = useState(null),
    [claim, setClaim] = useState(''),
    [source, setSource] = useState(null),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(''),
    [stage, setStage] = useState(null),
    [error, setError] = useState(''),
    [result, setResult] = useState(null),
    [saved, setSaved] = useState(false),
    [savingProof, setSavingProof] = useState(false);
  const generation = useRef(0),
    task = useRef();
  useEffect(
    () => () => {
      generation.current++;
      task.current?.cancel();
    },
    [],
  );
  async function acceptBatch(raw, run) {
    let parsed;
    try {
      parsed = parseVatBatch(raw);
    } catch (cause) {
      if (cause.name === 'ZodError')
        throw Error(
          'Ce fichier n’est pas un lot de factures signé. Utilisez le fichier .clair transmis par votre source de confiance.',
          { cause },
        );
      throw cause;
    }
    if (parsed.format !== 'clair-vat-batch/2')
      throw Error(
        'Ce lot ne contient pas de factures UBL. Faites certifier les XML UBL par votre source de confiance.',
      );
    if (request) matchVatManifest({ requestContext: request.request_context }, parsed.manifest);
    const issuers = await api('/issuers'),
      verified = await verifyVatManifest(parsed.manifest, issuers);
    if (!verified.valid) throw Error(verified.reason);
    await verifyVatDocuments(parsed);
    if (run !== generation.current) return;
    const totals = vatSummary(vatDraftFromBatch(parsed));
    setBatch(parsed);
    setSource(verified);
    setClaim((totals.net / 100).toFixed(2).replace('.', ','));
  }
  function startPreparation() {
    generation.current++;
    task.current?.cancel();
    setBatch(null);
    setSource(null);
    setClaim('');
    setResult(null);
    setStage(null);
    setProgress('');
    setError('');
    setSaved(false);
    setPreparing(true);
  }
  async function receiveSignedBatch(raw) {
    const run = ++generation.current;
    setBusy(true);
    try {
      await acceptBatch(raw, run);
      if (run === generation.current) setPreparing(false);
    } finally {
      if (run === generation.current) setBusy(false);
    }
  }
  async function load(file) {
    if (!file) return;
    const run = ++generation.current;
    setBusy(true);
    setStage(null);
    setProgress('');
    setBatch(null);
    setSource(null);
    setResult(null);
    setError('');
    setClaim('');
    try {
      if (file.size > VAT_DOCUMENT_LIMITS.certifiedBytes)
        throw Error('Lot trop volumineux (40 Mo maximum).');
      let raw;
      try {
        raw = JSON.parse(await file.text());
      } catch (cause) {
        throw Error(
          'Ce fichier ne peut pas être lu. Choisissez le lot signé .clair transmis par votre source de confiance.',
          { cause },
        );
      }
      await acceptBatch(raw, run);
    } catch (e) {
      if (run === generation.current) setError(e.message);
    } finally {
      if (run === generation.current) setBusy(false);
    }
  }
  async function generate(e) {
    e.preventDefault();
    const run = ++generation.current;
    setBusy(true);
    setStage('prepare');
    setProgress('Préparation du circuit TVA public…');
    setError('');
    setSaved(false);
    setResult(null);
    let authorization;
    try {
      if (!batch) throw Error('Importez un lot certifié.');
      const totals = vatSummary(vatDraftFromBatch(batch));
      if (parseEuroCents(claim) !== totals.net)
        throw Error(
          'Le montant annoncé ne correspond pas à la TVA des ventes diminuée des avoirs du lot.',
        );
      const issuers = await api('/issuers'),
        verified = await verifyVatManifest(batch.manifest, issuers);
      if (!verified.valid) throw Error(verified.reason);
      const capacity = vatCapacity(batch.manifest.count);
      const circuit = request
        ? await getControl(request.module, request.version).requestCircuit({
            capacity,
            requestContext: request.request_context,
            requestContextHash: request.context_hash,
          })
        : vatCircuit(capacity);
      await api('/circuits', funding ? { funding, circuit } : circuit);
      if (run !== generation.current) return;
      authorization = await api('/prover/authorize', funding ? { funding } : {});
      setProgress('Préparation du circuit TVA public…');
      const compiled = await compileForEngine(circuit);
      if (run !== generation.current) return;
      task.current = launchProof(
        {
          mode: 'prove',
          circuit,
          compiled,
          engine: circuit.engine,
          vatBatch: batch,
          values: vatPublicValues(batch),
          issuers,
        },
        (message) => {
          if (run === generation.current) setProgress(message);
        },
        {
          onStage: (next) => {
            if (run === generation.current) setStage(next);
          },
        },
      );
      const proof = await task.current.promise;
      if (run !== generation.current) return;
      setStage('finish');
      setProgress('Finalisation de la preuve…');
      if (funding) {
        setProgress('Vérification de la réponse sur votre appareil…');
        task.current = launchProof({ mode: 'verify', compiled, envelope: proof, issuers });
        const verdict = await task.current.promise;
        if (run !== generation.current) return;
        if (!verdict.valid)
          throw Error(
            verdict.sources?.[0]?.reason ||
              'La preuve est invalide. Vérifiez le lot puis réessayez.',
          );
        await api('/prover/finish', { funding });
      } else await api('/prover/finish', { token: authorization.token, complete: true });
      authorization = null;
      if (run !== generation.current) return;
      setResult(proof);
      setClaim('');
      setSource(verified);
      if (!funding) await refresh();
      notify('Preuve de TVA générée et vérifiée sur votre appareil.');
    } catch (e) {
      if (run === generation.current) {
        setError(e.message);
        notify(e.message, true);
      }
    } finally {
      if (!funding && authorization?.token)
        try {
          await api('/prover/finish', { token: authorization.token, complete: false });
        } catch {}
      if (run === generation.current) setBusy(false);
    }
  }
  const manifest = batch?.manifest ?? result?.vatManifest;
  const originalsDownload = batch && (
    <Button
      type="button"
      variant="secondary full"
      onClick={() => download(batch, vatOriginalsFilename(batch.manifest), { compact: true })}
    >
      <Download size={16} /> Télécharger {vatOriginalsFilename(batch.manifest)}
    </Button>
  );
  const totals = batch
    ? vatSummary(vatDraftFromBatch(batch))
    : result
      ? {
          sales: result.publicData.find((i) => i.id === 'sales_vat').value,
          credits: result.publicData.find((i) => i.id === 'credit_vat').value,
        }
      : null;
  if (preparing)
    return (
      <VatAuthority
        request={request}
        onBack={() => setPreparing(false)}
        onReady={receiveSignedBatch}
        onManageSources={onManageSources}
      />
    );
  if (request)
    return (
      <>
        <ResponseHeader
          request={request}
          step={delivery ? 3 : result ? 2 : batch ? 1 : 0}
          back={onBack}
          busy={busy}
        />
        <section className="panel form-panel">
          {error && (
            <p className="validation invalid" role="alert">
              {error}
            </p>
          )}
          {!batch && (
            <div className="journey-start">
              <h2>Préparer mes pièces</h2>
              <p>
                Choisissez le fichier .clair fourni par votre source. Clair contrôle la signature et
                les factures sur cet appareil.
              </p>
              <label>
                Reprendre avec un lot préparé (.clair)
                <input
                  type="file"
                  accept=".clair,application/json"
                  disabled={busy}
                  onChange={(event) => {
                    load(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </label>
              <details className="journey-details">
                <summary>Je dois encore faire signer mes factures</summary>
                <p>
                  Si vous êtes habilité à signer pour la source demandée, préparez ici les factures
                  et les avoirs de toute la période. Sinon, demandez-lui le lot signé.
                </p>
                <Button variant="secondary" disabled={busy} onClick={startPreparation}>
                  Importer mes factures XML
                </Button>
              </details>
            </div>
          )}
          {batch && !result && (
            <form onSubmit={generate}>
              <h2>Lot signé prêt</h2>
              <p>
                {manifest.companyId} · {manifest.count} pièces · TVA après avoirs{' '}
                {vatMoney(totals.net)}
              </p>
              <p>
                Signature vérifiée · {source.issuerName}. Le calcul reste gratuit et vous pourrez
                relire la réponse avant son envoi.
              </p>
              <Button type="submit" variant="full" disabled={busy}>
                Calculer ma réponse
              </Button>
            </form>
          )}
          {busy && !result && (
            <OperationProgress
              stage={stage}
              message={progress || 'Contrôle de la clôture signée…'}
              onCancel={() => {
                generation.current++;
                task.current?.cancel();
                setBusy(false);
              }}
            />
          )}
          {result && (
            <PublicResponse
              request={request}
              envelope={result}
              delivery={delivery}
              setDelivery={setDelivery}
              busy={busy}
              setBusy={setBusy}
            />
          )}
          {batch && (
            <>
              <details className="journey-details">
                <summary>Conserver une copie privée du lot (avancé)</summary>
                <p>Cette archive contient les factures. Gardez-la pour vous.</p>
                {originalsDownload}
              </details>
              {!delivery && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    startPreparation();
                    setPreparing(false);
                  }}
                >
                  Recommencer avec un autre lot
                </Button>
              )}
            </>
          )}
        </section>
      </>
    );
  return (
    <>
      <PageHeading
        title="Prouver la TVA collectée"
        desc="Ajoutez vos factures, faites signer le lot, puis créez une preuve du montant de TVA. Le détail des factures reste privé."
      />
      <JourneySteps
        steps={['Mes factures', 'Signature', 'Ma preuve']}
        current={batch || result ? 2 : 0}
      />
      <div className="generate-layout">
        <section className="panel form-panel">
          {!batch && !result && (
            <div className="journey-start">
              <h2>Commencez avec vos factures</h2>
              <p>
                Importez les fichiers XML de votre logiciel de facturation. Nous vous guiderons
                ensuite pour la signature et la preuve.
              </p>
              <Button variant="full" onClick={startPreparation} disabled={busy}>
                Importer mes factures XML
              </Button>
              <details className="journey-details">
                <summary>J’ai déjà un lot signé</summary>
                <p className="help">
                  Votre source de confiance vous a transmis un fichier .clair avec les factures et
                  leur signature ? Ajoutez-le ici pour passer directement à la preuve.
                </p>
                <label>
                  Lot de factures certifié
                  <input
                    aria-label="Lot de factures certifié"
                    type="file"
                    accept=".clair"
                    disabled={busy}
                    onChange={(e) => {
                      load(e.target.files[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </details>
            </div>
          )}
          {error && (
            <div className="validation invalid" role="alert">
              {error}
            </div>
          )}
          {batch && !result && (
            <form onSubmit={generate} noValidate>
              {batch.documents && (
                <details className="ubl-documents">
                  <summary>Documents UBL originaux (privés)</summary>
                  {batch.documents.map((d) => (
                    <button
                      type="button"
                      className="text-link dark"
                      key={d.invoiceId}
                      onClick={() => downloadOriginalUbl(d)}
                    >
                      {d.originalId} · {d.name}
                    </button>
                  ))}
                </details>
              )}
              <h2>3. Confirmer le montant et créer ma preuve</h2>
              <label>
                TVA collectée en euros
                <input
                  aria-label="TVA collectée en euros"
                  inputMode="decimal"
                  value={claim}
                  disabled={busy}
                  onChange={(e) => {
                    setClaim(e.target.value);
                    setError('');
                  }}
                />
              </label>
              <p className="help">
                Ce montant correspond à la TVA des ventes moins celle des avoirs. Le destinataire
                verra le total, les sous-totaux et la source signataire, sans le détail des
                factures.
              </p>
              <Button variant="full" disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={18} /> : <Fingerprint size={18} />}
                Générer la preuve TVA
              </Button>
              {originalsDownload}
              <p className="help">
                Ce lot privé contient les XML importés et leur relevé signé. Conservez-le chez
                l’entreprise pour un contrôle sur pièces.
              </p>
            </form>
          )}
          {busy && (
            <OperationProgress
              stage={stage}
              message={progress || 'Vérification du relevé signé…'}
              onCancel={() => {
                generation.current++;
                task.current?.cancel();
                setBusy(false);
              }}
            />
          )}
          {result && (
            <div className="result-panel">
              <h2>Preuve TVA prête</h2>
              <p>
                Vous pouvez maintenant télécharger la preuve et la transmettre à votre destinataire.
              </p>
              <Button variant="full" onClick={() => download(result, 'TVA.preuve.clair')}>
                <Download size={16} />
                Télécharger la preuve TVA
              </Button>
              {originalsDownload}
              <p className="help">
                Le lot d’originaux reste disponible dans cet onglet jusqu’à votre départ ou au
                démarrage d’une autre période.
              </p>
              <Button
                variant="secondary full"
                disabled={saved || savingProof}
                onClick={async () => {
                  try {
                    setSavingProof(true);
                    await api('/proofs', result);
                    setSaved(true);
                    await refresh();
                    notify('Preuve TVA enregistrée.');
                  } catch (e) {
                    notify(e.message, true);
                  } finally {
                    setSavingProof(false);
                  }
                }}
              >
                <Save size={16} />
                {saved
                  ? 'Enregistrée'
                  : savingProof
                    ? 'Enregistrement en cours…'
                    : 'Enregistrer dans mon espace'}
              </Button>
              <button className="text-link dark" onClick={() => onVerify(result)}>
                Ouvrir la vérification
              </button>
              <Button variant="secondary full" onClick={startPreparation}>
                Prouver une autre période
              </Button>
            </div>
          )}
          <p className="help">
            Vos factures et la clé de signature restent sur cet appareil. Seule la preuve publique
            peut être enregistrée dans votre espace.
          </p>
        </section>
        <aside>
          {manifest && totals && (
            <VatStatement
              circuit={result?.circuit ?? vatCircuit(vatCapacity(manifest.count))}
              manifest={manifest}
              sales={totals.sales}
              credits={totals.credits}
              source={source}
              proved={!!result}
            />
          )}
          <VatGuarantees programVersion={result ? (result.circuit.vat.programVersion ?? 1) : 2} />
        </aside>
      </div>
    </>
  );
}
