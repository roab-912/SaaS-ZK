import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ClipboardCheck,
  FileCheck2,
  Inbox,
  LockKeyhole,
  Plus,
  ReceiptText,
  ChartNoAxesCombined,
} from 'lucide-react';
import { Button } from '../../components/ui.jsx';
import { fundedControls } from '../../../shared/control-catalog.mjs';

export function Dashboard({ nav, usage }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">VOTRE ESPACE CLAIR</div>
          <h1>Prouvez l’essentiel. Gardez le reste privé.</h1>
          <p>Choisissez ce que vous souhaitez faire aujourd’hui.</p>
        </div>
      </div>
      <section className="control-actions" aria-label="Actions principales">
        <button
          className="control-primary"
          aria-label="Demander un contrôle"
          onClick={() => nav('organizations')}
        >
          <ClipboardCheck size={30} aria-hidden="true" />
          <strong>Demander un contrôle</strong>
          <span>
            Votre organisation réserve un contrôle. Il est décompté à la première vérification
            réussie.
          </span>
          <ArrowRight size={24} aria-hidden="true" />
        </button>
        <div className="control-shortcuts">
          <button aria-label="Répondre à une demande" onClick={() => nav('received')}>
            <Inbox aria-hidden="true" />
            <span>
              <strong>Répondre à une demande</strong>Votre compte gratuit suffit.
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button aria-label="Vérifier un fichier" onClick={() => nav('verify')}>
            <FileCheck2 aria-hidden="true" />
            <span>
              <strong>Vérifier un fichier</strong>Ouvrez une preuve .clair, même sans compte.
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      </section>
      <section aria-label="Contrôles disponibles">
        <div className="section-heading">
          <div>
            <h2>Quel résultat voulez-vous obtenir ?</h2>
            <p>Choisissez le contrôle à envoyer à votre partenaire.</p>
          </div>
          <Button variant="secondary" onClick={() => nav('circuits')}>
            <Plus aria-hidden="true" size={18} />
            Tous les circuits
          </Button>
        </div>
        <div className="control-choices">
          {fundedControls.map(({ id, title, question }) => {
            const Icon = id === 'vat' ? ReceiptText : ChartNoAxesCombined;
            return (
              <button
                key={id}
                className="template-card"
                onClick={() => nav('organizations', { module: id })}
              >
                <span className="template-top">
                  <span className={'template-icon ' + (id === 'vat' ? 'sage' : 'sand')}>
                    <Icon aria-hidden="true" size={23} />
                  </span>
                  <ArrowUpRight size={19} aria-hidden="true" />
                </span>
                <strong>{title}</strong>
                <span>{question}</span>
              </button>
            );
          })}
        </div>
      </section>
      <div className="bottom-note">
        <LockKeyhole size={15} />
        Les factures et les clés privées restent sur l’appareil du répondant.
      </div>
      {usage && (
        <section className="panel usage-summary" aria-label="Consommation de votre abonnement">
          <strong>Abonnement personnel · {usage.limits.name}</strong>
          <p>
            {usage.circuits} / {usage.limits.circuits} circuits enregistrés · {usage.proofs} /{' '}
            {usage.limits.proofs} preuves archivées · {usage.generations} /{' '}
            {usage.limits.generations} générations ce mois-ci
            {usage.pending ? ' · ' + usage.pending + ' en cours' : ''}
          </p>
          <p>Les réponses aux demandes financées ne consomment pas vos quotas personnels.</p>
          <button className="text-link dark" onClick={() => nav('billing')}>
            Gérer mon abonnement <ArrowRight size={15} aria-hidden="true" />
          </button>
        </section>
      )}
    </>
  );
}
