import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, PageHeading } from '../../components/ui.jsx';
import { getControl } from '../../../shared/control-catalog.mjs';

const roles = { admin: 'Administrateur', manager: 'Gestionnaire' };
const stateNames = {
  draft: 'Brouillon',
  invited: 'Invitation envoyée',
  inProgress: 'En cours',
  awaitingVerification: 'À vérifier',
  verified: 'Vérifié',
  declined: 'Décliné',
  expired: 'Expiré',
  cancelled: 'Annulé',
};

function ActionForm({ title, children, submitLabel, onSave }) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage('');
    try {
      await onSave(new FormData(form));
      form.reset();
      setMessage('Enregistré.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel account-panel" onSubmit={submit} aria-label={title}>
      <h3>{title}</h3>
      {children}
      <Button disabled={busy}>{submitLabel}</Button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

function Workspace({ org, name, issuers }) {
  const base = '/organizations/' + org;
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api(base, undefined, undefined, { signal: controller.signal })
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [base]);
  async function save(path, body) {
    await api(base + path, body);
    setData(await api(base));
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Ouverture de l’espace…</p>;
  const today = new Date().toISOString().slice(0, 10);
  const period = data.periods.find((p) => p.activated_at && p.starts <= today && today <= p.ends);
  const isAdmin = data.role === 'admin';
  return (
    <section aria-label={'Espace de ' + name}>
      <h2>
        {name} · {roles[data.role]}
      </h2>
      {!data.periods.length && (
        <p>
          En attente d’un devis pilote. Communiquez cet identifiant à Clair : <code>{org}</code>
        </p>
      )}
      {data.periods.map((p) => (
        <section className="panel" key={p.id} aria-label={'Devis ' + p.quote}>
          <h3>Devis {p.quote}</h3>
          <p>
            Du {p.starts} au {p.ends} · {p.modules.map((m) => getControl(m, 1).title).join(' et ')}
          </p>
          <p>
            {p.available} disponibles · {p.reserved} réservés · {p.consumed} consommés
          </p>
          <p>
            Entreprises partenaires : {p.partners} sur {p.seats}
          </p>
          <p>
            {p.ends < today
              ? 'Période terminée'
              : p.activated_at
                ? 'Pilote activé'
                : 'En attente d’activation'}
          </p>
          {!p.activated_at && p.ends >= today && isAdmin && (
            <ActionForm
              title="Confirmation du devis"
              submitLabel="Activer le pilote"
              onSave={() => save('/periods/' + p.id + '/activate', {})}
            />
          )}
        </section>
      ))}
      {period && (
        <ActionForm
          title="Préparer un contrôle"
          submitLabel="Enregistrer le brouillon"
          onSave={(f) =>
            save('/drafts', {
              module: f.get('module'),
              partner: f.get('partner'),
              contact: f.get('contact'),
              ...(f.get('issuer') ? { issuer: f.get('issuer') } : {}),
            })
          }
        >
          <label>
            Contrôle
            <select name="module">
              {period.modules.map((m) => (
                <option key={m} value={m}>
                  {getControl(m, 1).title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Référence stable de l’entreprise partenaire
            <input name="partner" maxLength={128} required />
          </label>
          <label>
            Adresse du contact
            <input name="contact" type="email" required />
          </label>
          <label>
            Source du dossier
            <select name="issuer">
              <option value="">À préciser</option>
              {data.sources.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </ActionForm>
      )}
      {data.requests.length > 0 && (
        <section className="panel">
          <h3>Demandes de l’organisation</h3>
          <ul>
            {data.requests.map((r) => (
              <li key={r.id}>
                {r.partner} · {r.contact} · {getControl(r.module, r.version).title} ·{' '}
                {stateNames[r.state]}
              </li>
            ))}
          </ul>
        </section>
      )}
      {isAdmin && (
        <details>
          <summary>Gérer les membres et les sources</summary>
          <ul>
            {data.members.map((m) => (
              <li key={m.email}>
                {m.email} · {roles[m.role]}
              </li>
            ))}
          </ul>
          <ActionForm
            title="Accès d’un membre"
            submitLabel="Appliquer"
            onSave={(f) => save('/members', Object.fromEntries(f))}
          >
            <label>
              Adresse du compte Clair
              <input type="email" name="email" required />
            </label>
            <label>
              Accès
              <select name="role">
                <option value="manager">Gestionnaire des demandes</option>
                <option value="admin">Administrateur, gestion des droits incluse</option>
                <option value="remove">Retirer l’accès</option>
              </select>
            </label>
          </ActionForm>
          {issuers.length > 0 && (
            <ActionForm
              title="Sources approuvées"
              submitLabel="Appliquer à la source"
              onSave={(f) =>
                save('/sources', { issuer: f.get('issuer'), enabled: f.get('enabled') === 'yes' })
              }
            >
              <label>
                Source
                <select name="issuer">
                  {issuers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Autorisation
                <select name="enabled">
                  <option value="yes">Approuver la clé actuelle</option>
                  <option value="no">Retirer</option>
                </select>
              </label>
            </ActionForm>
          )}
        </details>
      )}
    </section>
  );
}

export function Organizations({ user }) {
  const [organizations, setOrganizations] = useState([]),
    [issuers, setIssuers] = useState([]),
    [selected, select] = useState(''),
    [error, setError] = useState(''),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      ['/organizations', '/issuers'].map((path) =>
        api(path, undefined, undefined, { signal: controller.signal }),
      ),
    )
      .then(([orgs, sources]) => {
        setOrganizations(orgs);
        setIssuers(sources);
        select(orgs[0]?.id ?? '');
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <PageHeading
        title="Espaces organisation"
        desc="Préparez vos contrôles avec le forfait de votre organisation."
      />
      {error && <p role="alert">{error}</p>}
      {organizations.length > 0 && (
        <label>
          Organisation active
          <select value={selected} onChange={(e) => select(e.target.value)}>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <Workspace
          key={selected + '-' + revision}
          org={selected}
          name={organizations.find((o) => o.id === selected)?.name}
          issuers={issuers}
        />
      )}
      <details>
        <summary>Créer une organisation</summary>
        <ActionForm
          title="Nouvelle organisation"
          submitLabel="Créer l’espace"
          onSave={async (f) => {
            const org = await api('/organizations', { name: f.get('name') });
            setOrganizations(await api('/organizations'));
            select(org.id);
          }}
        >
          <label>
            Nom de l’organisation
            <input name="name" required maxLength={128} />
          </label>
        </ActionForm>
      </details>
      {user.admin && (
        <details>
          <summary>Provisionner un devis pilote</summary>
          <ActionForm
            title="Conditions du pilote"
            submitLabel="Enregistrer le devis"
            onSave={async (f) => {
              await api('/organizations/' + encodeURIComponent(f.get('org')) + '/quotes', {
                quote: f.get('quote'),
                starts: f.get('starts'),
                ends: f.get('ends'),
                units: Number(f.get('units')),
                seats: Number(f.get('seats')),
                modules: f.getAll('modules'),
              });
              refresh((n) => n + 1);
            }}
          >
            <label>
              Identifiant de l’organisation
              <input name="org" required />
            </label>
            <label>
              Référence du devis
              <input name="quote" required />
            </label>
            <label>
              Premier jour UTC
              <input type="date" name="starts" required />
            </label>
            <label>
              Dernier jour UTC inclus
              <input type="date" name="ends" required />
            </label>
            <label>
              Contrôles inclus
              <input type="number" min="1" name="units" required />
            </label>
            <label>
              Entreprises partenaires incluses
              <input type="number" min="1" name="seats" required />
            </label>
            {['vat', 'royalties'].map((m) => (
              <label className="organization-module-choice" key={m}>
                <input type="checkbox" name="modules" value={m} />
                {getControl(m, 1).title}
              </label>
            ))}
          </ActionForm>
        </details>
      )}
    </>
  );
}
