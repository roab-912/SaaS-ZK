import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { fail, HttpError } from './errors.mjs';

const line = z.string().trim().min(1).max(150);
const identity = z.strictObject({
  name: line,
  email: z.email().max(254).toLowerCase(),
  line1: line,
  city: line,
  postalCode: line.max(20),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  vatId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(?:[A-Z]{2}[A-Z0-9]{2,18})?$/),
});
const offerInput = z.strictObject({ price: line });
const confirmInput = z.strictObject({ token: z.string().regex(/^[a-f0-9]{48}$/) });
const renewalInput = z.strictObject({ cancel: z.boolean() });
const idOf = (value) => (typeof value === 'string' ? value : value?.id);
const closed = (s) => ['canceled', 'incomplete_expired'].includes(s.status);
const incompatible = () =>
  fail(409, 'Vérifiez la facturation de cette organisation avant de poursuivre.');
const changed = () =>
  fail(409, 'Le récapitulatif a changé ou expiré. Vérifiez à nouveau les montants.');
const trustedUrl = (value, host) => {
  if (!value) return null;
  const url = new URL(value);
  if (url.origin !== 'https://' + host || url.username || url.password) throw incompatible();
  return url.href;
};
function amounts(invoice, currency) {
  const tax = (invoice.total_taxes ?? []).reduce((sum, t) => sum + t.amount, 0);
  if (
    invoice.currency !== currency ||
    ![invoice.amount_due, invoice.total, tax].every(Number.isSafeInteger)
  )
    throw incompatible();
  return { total: invoice.total, tax, due: invoice.amount_due };
}

// The account and consent log belong to the legal entity. Neither Stripe objects
// received through a webhook nor the browser's return URL are a grant of rights.
export function createOrganizationBilling({ stripe, repo, config, now = Date.now }) {
  const plans = config.organizationPlans ?? [];
  const testMode = Boolean(
    stripe &&
    config.mode === 'stripe' &&
    config.paymentEnvironment === 'test' &&
    /^(sk|rk)_test_/.test(config.stripeKey),
  );
  const persist = (lock, changes) => repo.persistOrganizationBilling(lock, changes);
  const retryWindow = 23 * 3600000;
  async function sendConfirmed(lock, send) {
    try {
      return await send();
    } catch (error) {
      // Only a definitive validation rejection releases the agreement. A lost
      // response must be retried under the same idempotency key.
      if (error.type === 'StripeInvalidRequestError' && error.statusCode === 400) {
        delete lock.account.pending;
        persist(lock);
        throw fail(
          409,
          'Stripe a refusé la configuration. Vérifiez le tarif et les taxes avant de recommencer.',
        );
      }
      throw error;
    }
  }
  const requireAdmin = (org, actor) => {
    if (repo.membership(org, actor)?.role !== 'admin')
      throw fail(403, 'Seul un administrateur de cette organisation peut gérer la facturation.');
  };
  async function locked(org, actor, fn) {
    if (actor) requireAdmin(org, actor);
    if (!testMode) throw fail(409, 'Les forfaits annuels ne sont pas configurés en mode test.');
    const lock = repo.lockOrganizationBilling(org, now());
    try {
      return await fn(lock);
    } catch (e) {
      if (e instanceof HttpError || e instanceof z.ZodError) throw e;
      throw fail(
        502,
        'Stripe test est indisponible ou les coordonnées sont invalides. Vérifiez puis réessayez.',
      );
    } finally {
      repo.unlockOrganizationBilling(lock);
    }
  }
  async function subscriptions(customer) {
    const result = [];
    let cursor;
    do {
      const page = await stripe.subscriptions.list({
        customer,
        status: 'all',
        limit: 100,
        expand: ['data.latest_invoice'],
        ...(cursor ? { starting_after: cursor } : {}),
      });
      for (const sub of page.data) {
        if (sub.livemode !== false || idOf(sub.customer) !== customer) throw incompatible();
        result.push(sub);
      }
      cursor = page.has_more ? page.data.at(-1)?.id : null;
    } while (cursor);
    return result;
  }

  async function reconcile(lock) {
    const { org, account: a, customer } = lock;
    if (!customer) return {};
    const all = await subscriptions(customer);
    const live = all.filter((s) => !closed(s));
    if (live.length > 1 || live.some((s) => s.metadata?.organizationId !== org)) {
      persist(lock, { cycle: null });
      throw incompatible();
    }
    const sub = live[0];
    const pending = a.pending;
    let checkout = null;
    if (a.session) {
      const session = await stripe.checkout.sessions.retrieve(a.session);
      if (
        idOf(session.customer) !== customer ||
        session.livemode !== false ||
        session.metadata?.organizationId !== org ||
        session.metadata?.agreement !== pending?.token
      )
        throw incompatible();
      if (session.status === 'open') checkout = trustedUrl(session.url, 'checkout.stripe.com');
      if (
        session.status === 'expired' ||
        (session.status === 'complete' && all.some((s) => s.id === idOf(session.subscription)))
      ) {
        delete a.session;
        if (!sub) delete a.pending;
      }
    }
    let cycle = null;
    if (sub) {
      const item = sub.items.data[0];
      const price = item?.price?.id;
      if (
        pending &&
        pending.offer.price === price &&
        (pending.subscription
          ? pending.subscription === sub.id
          : sub.metadata.agreement === pending.token)
      ) {
        a.approved = { ...pending, subscription: sub.id };
        delete a.pending;
        delete a.session;
        checkout = null;
      }
      const approved = a.approved;
      const start = item?.current_period_start * 1000;
      const end = Math.min(item?.current_period_end, sub.cancel_at || Infinity) * 1000;
      const known =
        approved?.subscription === sub.id &&
        approved?.offer.price === price &&
        sub.items.data.length === 1 &&
        !sub.items.has_more &&
        item.quantity === 1 &&
        Number.isSafeInteger(start) &&
        Number.isSafeInteger(end) &&
        end > start;
      const paid = sub.latest_invoice?.status === 'paid';
      // A pending change has no effect on the already paid contract.
      const priorPaid = Boolean(
        (sub.pending_update || sub.latest_invoice?.status === 'void') &&
        a.paidStart === start &&
        a.paidSubscription === sub.id &&
        a.paidPrice === price,
      );
      if (known && start > now() && sub.status === 'active' && !sub.pause_collection && !paid)
        cycle = undefined; // A forthcoming unpaid invoice cannot shorten the paid period.
      if (known && sub.status === 'active' && !sub.pause_collection && (paid || priorPaid)) {
        if (paid) {
          a.paidStart = start;
          a.paidSubscription = sub.id;
          a.paidPrice = price;
        }
        cycle = {
          subscription: sub.id,
          start,
          end,
          offer: approved.offer,
          actor: approved.actor,
          at: approved.at,
        };
      }
      if (pending?.subscription && !sub.pending_update && pending.applied) delete a.pending;
      a.summary = {
        status: known ? sub.status : 'unrecognized',
        offer: known ? approved.offer : null,
        active: !!cycle && start <= now() && now() < end,
        end: known ? end : null,
        cancel: !!sub.cancel_at_period_end,
        pending: !!sub.pending_update,
      };
    } else {
      a.summary = a.approved ? { status: 'canceled', active: false } : null;
      if (
        pending &&
        all.some(
          (s) =>
            closed(s) && (s.id === pending.subscription || s.metadata?.agreement === pending.token),
        )
      )
        delete a.pending;
    }
    persist(lock, { cycle });
    return { sub, checkout };
  }
  async function state(lock, actor) {
    const { account: a, customer } = lock;
    const { checkout, sub } = await reconcile(lock);
    const invoices = [];
    if (customer) {
      const page = await stripe.invoices.list({ customer, limit: 12 });
      for (const inv of page.data) {
        if (idOf(inv.customer) !== customer || inv.livemode !== false) throw incompatible();
        invoices.push({
          number: inv.number,
          at: inv.created * 1000,
          status: inv.status,
          total: inv.total,
          currency: inv.currency,
          url: trustedUrl(inv.hosted_invoice_url, 'invoice.stripe.com'),
        });
      }
    }
    requireAdmin(lock.org, actor);
    const uncertain = a.pending && !a.session && !a.pending.applied;
    const needsReview = !!uncertain && now() - a.pending.at > retryWindow;
    return {
      enabled: true,
      profile: a.profile ?? null,
      plans,
      subscription: a.summary ?? null,
      invoices,
      checkout,
      waiting: !!a.pending && !checkout,
      needsReview,
      retry: uncertain && !needsReview && a.pending.actor === actor ? a.pending.token : null,
      canChoose:
        !a.pending &&
        (!sub || (a.summary.active && !a.summary.cancel && !a.summary.pending && !sub.schedule)),
    };
  }
  async function profile(lock, actor, body) {
    const p = identity.parse(body);
    const { account: a, org } = lock;
    await reconcile(lock);
    if (a.pending) throw incompatible();
    if (a.profile && a.profile.vatId !== p.vatId)
      throw fail(409, 'Faites corriger le numéro de TVA par le support.');
    const fields = {
      name: p.name,
      email: p.email,
      address: { line1: p.line1, city: p.city, postal_code: p.postalCode, country: p.country },
    };
    requireAdmin(org, actor);
    const customer = lock.customer
      ? await stripe.customers.update(lock.customer, fields)
      : await stripe.customers.create(
          {
            ...fields,
            metadata: { organizationId: org },
            ...(p.vatId ? { tax_id_data: [{ type: 'eu_vat', value: p.vatId }] } : {}),
          },
          { idempotencyKey: 'clair-org-customer-' + org },
        );
    if (
      customer.livemode !== false ||
      !customer.id ||
      (lock.customer && lock.customer !== customer.id)
    )
      throw incompatible();
    lock.customer = customer.id;
    a.profile = p;
    delete a.quote;
    persist(lock);
    return { ok: true };
  }
  async function terms(lock, price, when) {
    const { sub } = await reconcile(lock);
    const { account: a, customer } = lock;
    const offer = plans.find((p) => p.price === price);
    if (
      !customer ||
      !offer ||
      a.pending ||
      (sub &&
        (!a.summary.active ||
          a.summary.cancel ||
          a.summary.pending ||
          sub.schedule ||
          a.summary.offer.price === price))
    )
      throw incompatible();
    const rate = await stripe.prices.retrieve(price);
    if (
      rate.id !== price ||
      !rate.active ||
      rate.livemode !== false ||
      rate.recurring?.interval !== 'year' ||
      rate.recurring.interval_count !== 1 ||
      rate.recurring.usage_type !== 'licensed' ||
      rate.billing_scheme !== 'per_unit' ||
      !Number.isSafeInteger(rate.unit_amount) ||
      rate.unit_amount <= 0 ||
      (sub && sub.items.data[0].price.currency !== rate.currency)
    )
      throw fail(409, 'Le tarif annuel de test est indisponible ou incompatible.');
    const item = { price, quantity: 1, ...(offer.taxRate ? { tax_rates: [offer.taxRate] } : {}) };
    const annualInvoice = await stripe.invoices.createPreview({
      customer,
      subscription_details: { items: [item] },
    });
    const annual = amounts(annualInvoice, rate.currency);
    const firstRenewal = annualInvoice.lines?.data?.find((line) => line.period?.end > when)?.period
      .end;
    const details = sub
      ? {
          items: [
            { ...item, id: sub.items.data[0].id, tax_rates: offer.taxRate ? [offer.taxRate] : '' },
          ],
          proration_behavior: 'always_invoice',
          proration_date: when,
        }
      : null;
    const invoice = sub
      ? amounts(
          await stripe.invoices.createPreview({
            customer,
            subscription: sub.id,
            subscription_details: details,
          }),
          rate.currency,
        )
      : annual;
    return {
      offer,
      subscription: sub?.id ?? null,
      from: sub?.items.data[0].price.id ?? null,
      item,
      details,
      annual,
      invoice,
      unit: rate.unit_amount,
      currency: rate.currency,
      estimatedDate:
        !sub && firstRenewal ? new Date(firstRenewal * 1000).toISOString().slice(0, 10) : null,
      end: sub ? a.summary.end : null,
    };
  }
  async function preview(lock, actor, body) {
    const { price } = offerInput.parse(body);
    const when = Math.floor(now() / 1000);
    const t = await terms(lock, price, when);
    const token = randomBytes(24).toString('hex'),
      expires = now() + 300000;
    requireAdmin(lock.org, actor);
    lock.account.quote = { token, actor, expires, when, terms: t };
    persist(lock);
    return {
      token,
      expires,
      offer: t.offer,
      annual: t.annual,
      invoice: t.invoice,
      currency: t.currency,
      change: !!t.subscription,
      estimatedDate: t.estimatedDate,
      renewal: t.end,
    };
  }
  async function confirm(lock, actor, body) {
    const { token } = confirmInput.parse(body);
    const { org, account: a, customer } = lock;
    if (a.approved?.token === token && a.approved.actor === actor) return { ok: true };
    if (a.pending?.token === token && a.pending.actor === actor) {
      const { checkout } = await reconcile(lock);
      if (checkout || a.approved?.token === token || a.pending?.applied)
        return { ok: true, checkout };
      if (!a.pending || now() - a.pending.at > retryWindow) throw incompatible();
    } else {
      const q = a.quote;
      if (!q || q.token !== token || q.actor !== actor || q.expires <= now()) throw changed();
      const t = await terms(lock, q.terms.offer.price, q.when);
      if (JSON.stringify(q.terms) !== JSON.stringify(t) || q.expires <= now()) throw changed();
      requireAdmin(org, actor);
      a.pending = {
        token,
        actor,
        at: now(),
        offer: t.offer,
        subscription: t.subscription,
        details: t.details,
        item: t.item,
      };
      delete a.quote;
      persist(lock, { agreement: { token, actor, at: a.pending.at, terms: t } });
    }
    const p = a.pending;
    const key = { idempotencyKey: 'clair-organization-' + token };
    requireAdmin(org, actor);
    if (p.subscription) {
      await sendConfirmed(lock, () =>
        stripe.subscriptions.update(
          p.subscription,
          { ...p.details, payment_behavior: 'pending_if_incomplete' },
          key,
        ),
      );
      p.applied = true;
      persist(lock);
      await reconcile(lock);
      return { ok: true };
    }
    const url = config.appUrl + '/?view=organizations&org=' + encodeURIComponent(org) + '&payment=';
    const metadata = { organizationId: org, agreement: token };
    const session = await sendConfirmed(lock, () =>
      stripe.checkout.sessions.create(
        {
          mode: 'subscription',
          customer,
          payment_method_types: ['card'],
          line_items: [p.item],
          metadata,
          subscription_data: { metadata },
          success_url: url + 'return',
          cancel_url: url + 'cancel',
        },
        key,
      ),
    );
    if (session.livemode !== false || idOf(session.customer) !== customer || !session.id)
      throw incompatible();
    a.session = session.id;
    p.applied = true;
    persist(lock);
    return { ok: true, checkout: trustedUrl(session.url, 'checkout.stripe.com') };
  }
  async function renewal(lock, actor, body) {
    const { cancel } = renewalInput.parse(body);
    const { sub } = await reconcile(lock);
    const a = lock.account;
    if (!sub || !a.summary.active || a.pending || sub.schedule || sub.pending_update)
      throw incompatible();
    if (a.summary.cancel !== cancel) {
      requireAdmin(lock.org, actor);
      await stripe.subscriptions.update(sub.id, { cancel_at_period_end: cancel });
      await reconcile(lock);
    }
    return { ok: true };
  }
  async function abandon(lock, actor) {
    const { checkout } = await reconcile(lock);
    if (!checkout || !lock.account.session) throw incompatible();
    requireAdmin(lock.org, actor);
    await stripe.checkout.sessions.expire(lock.account.session);
    await reconcile(lock);
    return { ok: true };
  }
  const actions = { state, profile, preview, confirm, renewal, abandon };
  return {
    run(org, actor, action, body) {
      requireAdmin(org, actor);
      if (!testMode || (!plans.length && !repo.hasOrganizationCustomer(org))) {
        if (action === 'state') return { enabled: false };
        throw fail(409, 'Aucun forfait annuel de test disponible.');
      }
      return locked(org, actor, (lock) => actions[action](lock, actor, body));
    },
    async webhook(customer, event) {
      const org = repo.organizationForCustomer(customer);
      if (!org) return false;
      if (event.livemode !== false || event.data.object.livemode !== false)
        throw fail(400, 'Événement Stripe de test attendu.');
      try {
        await locked(org, null, reconcile);
      } catch (error) {
        if (error.status === 409)
          throw fail(503, 'Nouvelle tentative de synchronisation nécessaire.');
        throw error;
      }
      return true;
    },
  };
}
