"use strict";
/**
 * "Buy me a coffee": whoever pays a coffee through Stripe gets the site
 * without ads for 30 days.
 *
 * 1. The page links to a Stripe Payment Link whose "after payment" redirect
 *    is  https://iconlibrary.io/?coffee={CHECKOUT_SESSION_ID}
 * 2. Back on the site, the page sends that session id here (redeem). We ask
 *    Stripe whether it was paid and, if so, store a supporter row and return
 *    a supporter code valid until 30 days after the payment.
 * 3. The code can be entered on other devices (claim), up to MAX_DEVICES.
 * 4. Renewal: a browser that knows its code adds it to the Payment Link as
 *    client_reference_id. That payment extends the same code by 30 days
 *    (from the end of the current period, when it has not ended yet), so the
 *    supporter keeps the icons published with it. The device count starts
 *    over: the paying device is the first of the new period.
 *
 * Nothing about the person is stored: only the Stripe session id, the code,
 * the amount, the dates and a device counter.
 *
 * Settings (link, accepted link ids, price, promotion) come from stack.env
 * until they are saved in /admin (table coffee_settings, migration 010); from
 * then on the saved row is the whole truth, so a new price needs no deploy.
 */
const crypto = require("crypto");

const DAYS = 30;
const MAX_DEVICES = 3;
// No 0/O, 1/I/L: easy to read and type
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;
const CODE = /^CAFE-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
// Settings: what /admin may save. Only Stripe's own checkout host, so a
// tampered setting cannot send supporters to another site
const LINK = /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]{4,100}$/;
const LINK_ID = /^plink_[A-Za-z0-9]{8,64}$/;
const MAX_LINK_IDS = 10;
const PRICE = /^[\p{L}\p{N}$€£¥ .,-]{1,20}$/u;
const PROMO_LABEL = /^[\p{L}\p{N} .,!%&'()+-]{1,40}$/u;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_PRICE = "US$ 3";
// How long a settings read and a Stripe price are reused
const SETTINGS_TTL = 60_000;
const SETTINGS_RETRY = 10_000;
const PRICE_TTL = 10 * 60_000;
// Currencies Stripe counts in whole units (no cents)
const ZERO_DECIMAL = new Set(["jpy", "krw", "clp", "vnd", "pyg", "ugx", "xaf", "xof"]);

class CoffeeError extends Error {
  // status: HTTP status for the API; code: machine-readable reason
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function newCode() {
  // randomInt, not a byte modulo 31: every character equally likely
  const chars = Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
  return `CAFE-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

function normalizeCode(text) {
  const clean = String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = clean.startsWith("CAFE") ? clean.slice(4) : clean;
  return body.length === 8 ? `CAFE-${body.slice(0, 4)}-${body.slice(4)}` : null;
}

/**
 * @param {object} opts
 * @param {string} opts.stripeKey        Stripe secret key (sk_live_… / sk_test_… or a restricted key with Checkout Sessions read)
 * @param {string} opts.paymentLink      public URL of the Stripe Payment Link
 * @param {string} [opts.paymentLinkId]  plink_… — if set, only sessions from this link count
 * @param {string} [opts.price]          price shown when nothing is saved in /admin
 * @param {object} [opts.promo]          { label, regular, until } from the environment
 * @param {object} [opts.settings]       settingsMemory / settingsPostgres: enables /admin → Café
 * @param {object} opts.store            see memoryStore / postgresStore
 * @param {Function} [opts.fetch]        injectable for tests
 * @param {Function} [opts.now]          injectable for tests (ms)
 */
function createCoffee({ stripeKey, paymentLink, paymentLinkId, price = DEFAULT_PRICE, promo = null, settings = null, store, fetch = globalThis.fetch, now = Date.now }) {
  // What stack.env says; used while nothing is saved in /admin
  const fromEnv = {
    link: paymentLink || null,
    linkIds: paymentLinkId ? [paymentLinkId] : [],
    price: price || DEFAULT_PRICE,
    autoPrice: false,
    promo: promo && promo.label ? promo : null,
  };
  let cached = null; // { at, value: saved row or null }
  let failedAt = null; // last failed read with nothing known yet
  async function current() {
    if (!settings) return { ...fromEnv, source: "env" };
    const stale = !cached || now() - cached.at >= SETTINGS_TTL;
    // After a failure, wait a few seconds before asking the database again:
    // one query and one log line per visitor would make an outage worse
    const waiting = failedAt !== null && now() - failedAt < SETTINGS_RETRY;
    if (stale && !waiting) {
      try {
        cached = { at: now(), value: await settings.load() };
        failedAt = null;
      } catch (err) {
        // message only: pg errors carry the row in err.detail
        console.error(`[coffee] cannot read settings: ${err.message}`);
        failedAt = now();
      }
    }
    // A database hiccup keeps the last known settings. With none known, fail
    // closed: falling back to stack.env could accept payments from links the
    // admin no longer lists (or from any link, when stack.env has no id)
    if (!cached) throw new CoffeeError(503, "settings_unavailable");
    return cached.value ? { ...cached.value, source: "admin" } : { ...fromEnv, source: "env" };
  }

  // Price of the current link, read from Stripe (restricted key with
  // "Payment Links: Read"); null when it cannot be read
  const prices = new Map(); // link id → { at, value, error }
  async function stripePrice(linkId) {
    if (!linkId) return { value: null, error: "no_link_id" };
    const known = prices.get(linkId);
    if (known && now() - known.at < PRICE_TTL) return known;
    let value = null;
    let error = null;
    try {
      const res = await fetch(`https://api.stripe.com/v1/payment_links/${encodeURIComponent(linkId)}/line_items?limit=1`, {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      if (res.ok) value = formatPrice((await res.json()).data?.[0]?.price);
      error = res.ok ? (value ? null : "no_price") : res.status === 403 || res.status === 401 ? "no_permission" : `stripe_${res.status}`;
    } catch {
      error = "stripe_unavailable";
    }
    if (error && known?.error !== error) console.warn(`[coffee] Stripe price for ${linkId}: ${error}; showing the typed price`);
    const entry = { at: now(), value, error };
    prices.set(linkId, entry);
    return entry;
  }

  // Does the current id belong to the link people are sent to? A new link
  // saved with the old id would turn every payment into "other_payment".
  // true / false, or null when Stripe cannot tell (no permission, offline)
  async function linkMatches(s) {
    if (!s.link || !s.linkIds[0]) return null;
    try {
      const res = await fetch(`https://api.stripe.com/v1/payment_links/${encodeURIComponent(s.linkIds[0])}`, {
        headers: { Authorization: `Bearer ${stripeKey}` },
      });
      if (res.status === 404) return false;
      if (!res.ok) return null;
      const link = await res.json();
      return typeof link.url === "string" ? link.url === s.link : null;
    } catch {
      return null;
    }
  }

  async function stripeSession(id) {
    const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    if (res.status === 404) throw new CoffeeError(404, "unknown_session");
    if (!res.ok) throw new CoffeeError(502, "stripe_unavailable");
    return res.json();
  }

  // Payment with a known code as client_reference_id → that code, extended;
  // null when the payment is not a renewal (it gets a new code)
  async function renewal(sessionId, session, paidAt) {
    const code = normalizeCode(session.client_reference_id);
    const row = code && CODE.test(code) ? await store.byCode(code) : null;
    if (!row) return null;
    const from = Math.max(row.expiresAt.getTime(), paidAt.getTime());
    if (from + DAYS * 86400000 <= now()) throw new CoffeeError(410, "expired");
    return store.renew({
      session: sessionId,
      code,
      amount: session.amount_total ?? null,
      currency: session.currency ?? null,
      paidAt,
      days: DAYS,
    });
  }

  return {
    // What the page needs: the link, the price and an active promotion
    async config() {
      let s;
      try {
        s = await current();
      } catch (err) {
        if (err.code === "settings_unavailable") return { enabled: false };
        throw err;
      }
      if (!s.link) return { enabled: false };
      const shown = s.autoPrice ? (await stripePrice(s.linkIds[0])).value || s.price : s.price;
      const active = activePromo(s.promo, new Date(now()));
      return { enabled: true, link: s.link, days: DAYS, devices: MAX_DEVICES, price: shown, ...(active && { promo: active }) };
    },

    // /admin → Café. null when the settings table is not available
    admin: settings && {
      async get() {
        const s = await current();
        const stripe = s.linkIds[0] ? await stripePrice(s.linkIds[0]) : { value: null, error: "no_link_id" };
        const { source, ...values } = s;
        return { source, settings: values, env: fromEnv, stripePrice: { value: stripe.value, error: stripe.error }, linkMatches: await linkMatches(s) };
      },
      async save(input) {
        const value = validateSettings(input);
        if ((await linkMatches(value)) === false) throw new CoffeeError(400, "link_mismatch");
        await settings.save(value);
        cached = null;
        prices.clear();
        return this.get();
      },
      async reset() {
        await settings.clear();
        cached = null;
        prices.clear();
        return this.get();
      },
    },

    // Session id from Stripe's redirect → supporter code
    async redeem(sessionId) {
      if (!SESSION_ID.test(String(sessionId || ""))) throw new CoffeeError(400, "bad_session");
      // Reloading the thank-you page must not use up devices
      const known = await store.bySession(sessionId);
      if (known) return reply(known);

      const session = await stripeSession(sessionId);
      if (session.status !== "complete" || session.payment_status !== "paid")
        throw new CoffeeError(402, "not_paid");
      // Only payments from our links count; an old link stays accepted while
      // it is in the list (someone may have paid and not come back yet)
      const { linkIds } = await current();
      if (linkIds.length && !linkIds.includes(session.payment_link))
        throw new CoffeeError(403, "other_payment");

      const paidAt = new Date((session.created || Math.floor(now() / 1000)) * 1000);
      const renewed = await renewal(sessionId, session, paidAt);
      if (renewed) return reply(renewed);
      const row = {
        session: sessionId,
        code: newCode(),
        amount: session.amount_total ?? null,
        currency: session.currency ?? null,
        paidAt,
        expiresAt: new Date(paidAt.getTime() + DAYS * 86400000),
        devices: 1,
      };
      if (row.expiresAt.getTime() <= now()) throw new CoffeeError(410, "expired");
      return reply(await store.insert(row));
    },

    // Valid, unexpired supporter code → its row; otherwise null. Used by
    // Iconlibrary: publishing icons is a supporters' benefit.
    async supporter(text) {
      const code = normalizeCode(text);
      if (!code || !CODE.test(code)) return null;
      const row = await store.byCode(code);
      return row && row.expiresAt.getTime() > now() ? row : null;
    },

    // Supporter code typed on another device
    async claim(text) {
      const code = normalizeCode(text);
      if (!code || !CODE.test(code)) throw new CoffeeError(404, "invalid_code");
      const row = await store.byCode(code);
      if (!row) throw new CoffeeError(404, "invalid_code");
      // Expired: the page offers to renew this same code
      if (row.expiresAt.getTime() <= now()) throw new CoffeeError(410, "code_expired");
      if (!(await store.addDevice(code, MAX_DEVICES))) throw new CoffeeError(409, "too_many_devices");
      return reply(row);
    },
  };
}

function reply(row) {
  return { code: row.code, expires: row.expiresAt.toISOString() };
}

// In memory — for tests and local development without a database
function memoryStore() {
  const rows = new Map();
  // Renewal session → code
  const renewals = new Map();
  return {
    async bySession(session) {
      if (renewals.has(session)) return rows.get(renewals.get(session));
      return [...rows.values()].find((r) => r.session === session) || null;
    },
    async byCode(code) {
      return rows.get(code) || null;
    },
    async insert(row) {
      const existing = await this.bySession(row.session);
      if (existing) return existing;
      rows.set(row.code, { ...row });
      return rows.get(row.code);
    },
    async renew({ session, code, paidAt, days }) {
      const row = rows.get(code);
      if (!renewals.has(session)) {
        renewals.set(session, code);
        const from = Math.max(row.expiresAt.getTime(), paidAt.getTime());
        row.expiresAt = new Date(from + days * 86400000);
        row.devices = 1;
      }
      return row;
    },
    async addDevice(code, max) {
      const row = rows.get(code);
      if (!row || row.devices >= max) return false;
      row.devices++;
      return true;
    },
  };
}

// PostgreSQL — table coffee_supporters, created by migrations/001
function postgresStore(pool) {
  const toRow = (r) =>
    r && {
      session: r.session_id,
      code: r.code,
      amount: r.amount,
      currency: r.currency,
      paidAt: new Date(r.paid_at),
      expiresAt: new Date(r.expires_at),
      devices: r.devices,
    };
  const one = async (sql, params) => {
    const { rows } = await pool.query(sql, params);
    return toRow(rows[0]) || null;
  };
  return {
    bySession: (session) =>
      one(
        `SELECT * FROM coffee_supporters
         WHERE session_id = $1 OR code = (SELECT code FROM coffee_renewals WHERE session_id = $1)`,
        [session],
      ),
    byCode: (code) => one("SELECT * FROM coffee_supporters WHERE code = $1", [code]),
    // Two tabs redeeming the same session at once: the second gets the first's row
    insert: async (row) =>
      (await one(
        `INSERT INTO coffee_supporters (session_id, code, amount, currency, paid_at, expires_at, devices)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (session_id) DO NOTHING RETURNING *`,
        [row.session, row.code, row.amount, row.currency, row.paidAt, row.expiresAt, row.devices],
      )) || one("SELECT * FROM coffee_supporters WHERE session_id = $1", [row.session]),
    // The renewal row and the new date together; reloading the thank-you page
    // (the same session) does not extend it twice
    renew: async ({ session, code, amount, currency, paidAt, days }) =>
      (await one(
        `WITH r AS (
           INSERT INTO coffee_renewals (session_id, code, amount, currency, paid_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (session_id) DO NOTHING RETURNING code
         )
         UPDATE coffee_supporters s
         SET expires_at = greatest(s.expires_at, $5) + make_interval(days => $6), devices = 1
         FROM r WHERE s.code = r.code RETURNING s.*`,
        [session, code, amount, currency, paidAt, days],
      )) || one("SELECT * FROM coffee_supporters WHERE code = $1", [code]),
    addDevice: async (code, max) =>
      Boolean(
        await one(
          "UPDATE coffee_supporters SET devices = devices + 1 WHERE code = $1 AND devices < $2 RETURNING *",
          [code, max],
        ),
      ),
  };
}

// "Stripe line item price" → "USD 3" / "BRL 15.90"
function formatPrice(price) {
  if (!price || !Number.isFinite(price.unit_amount) || typeof price.currency !== "string") return null;
  const currency = price.currency.toLowerCase();
  const amount = ZERO_DECIMAL.has(currency) ? price.unit_amount : price.unit_amount / 100;
  return `${currency.toUpperCase()} ${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

// A promotion ({ label, regular, until }) while it lasts; after its last day
// it disappears on its own. The last day ends at midnight in Brasília (UTC-3).
// The price charged is still the one set in the Payment Link
function activePromo(promo, now = new Date()) {
  if (!promo || !promo.label) return null;
  const until = DAY.test(promo.until || "") ? promo.until : null;
  if (until && now > new Date(`${until}T23:59:59.999-03:00`)) return null;
  return { label: promo.label, regular: promo.regular || null, until };
}

// Promotion from the environment (COFFEE_PROMO, e.g. "Black Friday", with
// COFFEE_PRICE_REGULAR and COFFEE_PROMO_UNTIL)
function promoFromEnv(env) {
  const label = (env.COFFEE_PROMO || "").trim();
  if (!label) return null;
  const until = (env.COFFEE_PROMO_UNTIL || "").trim();
  return { label, regular: (env.COFFEE_PRICE_REGULAR || "").trim() || null, until: DAY.test(until) ? until : null };
}

function coffeePromo(env, now = new Date()) {
  return activePromo(promoFromEnv(env), now);
}

// What /admin sends → a clean settings object, or CoffeeError 400 naming the
// field. Everything here ends up on the public page or decides which
// payments count, so nothing loose gets through
function validateSettings(input) {
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  const bad = (field) => new CoffeeError(400, `bad_${field}`);
  const link = text(input?.link);
  if (!LINK.test(link)) throw bad("link");
  const ids = Array.isArray(input?.linkIds) ? input.linkIds.map(text).filter(Boolean) : [];
  const linkIds = [...new Set(ids)];
  if (!linkIds.length || linkIds.length > MAX_LINK_IDS || !linkIds.every((id) => LINK_ID.test(id))) throw bad("link_ids");
  const price = text(input?.price);
  if (!PRICE.test(price)) throw bad("price");
  const autoPrice = input?.autoPrice === true;
  let promo = null;
  const label = text(input?.promo?.label);
  if (label) {
    if (!PROMO_LABEL.test(label)) throw bad("promo_label");
    const regular = text(input.promo.regular);
    if (regular && !PRICE.test(regular)) throw bad("promo_regular");
    const until = text(input.promo.until);
    if (until && (!DAY.test(until) || Number.isNaN(Date.parse(`${until}T12:00:00Z`)) || new Date(`${until}T12:00:00Z`).toISOString().slice(0, 10) !== until))
      throw bad("promo_until");
    promo = { label, regular: regular || null, until: until || null };
  }
  return { link, linkIds, price, autoPrice, promo };
}

// Saved settings, in memory (tests, local development)
function settingsMemory(initial = null) {
  let row = initial;
  return {
    async load() {
      return row && structuredClone(row);
    },
    async save(value) {
      row = structuredClone(value);
    },
    async clear() {
      row = null;
    },
  };
}

// PostgreSQL — one row in coffee_settings (migrations/010)
function settingsPostgres(pool) {
  return {
    async load() {
      // The date as text: pg turns a date into local midnight, which a
      // positive time zone would move to the day before
      const { rows } = await pool.query("SELECT payment_link, payment_link_ids, price, auto_price, promo_label, promo_regular, promo_until::text AS promo_until FROM coffee_settings WHERE id = 1");
      const r = rows[0];
      if (!r) return null;
      return {
        link: r.payment_link,
        linkIds: r.payment_link_ids,
        price: r.price,
        autoPrice: r.auto_price,
        promo: r.promo_label ? { label: r.promo_label, regular: r.promo_regular, until: r.promo_until || null } : null,
      };
    },
    async save(s) {
      await pool.query(
        `INSERT INTO coffee_settings (id, payment_link, payment_link_ids, price, auto_price, promo_label, promo_regular, promo_until, updated_at)
         VALUES (1, $1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (id) DO UPDATE SET payment_link = $1, payment_link_ids = $2, price = $3, auto_price = $4,
           promo_label = $5, promo_regular = $6, promo_until = $7, updated_at = now()`,
        [s.link, s.linkIds, s.price, s.autoPrice, s.promo?.label ?? null, s.promo?.regular ?? null, s.promo?.until ?? null],
      );
    },
    async clear() {
      await pool.query("DELETE FROM coffee_settings WHERE id = 1");
    },
  };
}

// Built from the environment and the shared pool (scripts/db.js); null
// (feature off) when Stripe or the database is not configured
// settings: true when coffee_settings is usable (the link may then live only
// in /admin)
function coffeeFromEnv(env, pool, { settings = false } = {}) {
  const { STRIPE_SECRET_KEY, STRIPE_PAYMENT_LINK } = env;
  if (!STRIPE_SECRET_KEY || !(STRIPE_PAYMENT_LINK || (settings && pool))) return null;
  if (!pool) {
    console.warn("[coffee] Stripe is set but PG_HOST is not: coffee is off");
    return null;
  }
  return createCoffee({
    stripeKey: STRIPE_SECRET_KEY,
    paymentLink: STRIPE_PAYMENT_LINK,
    paymentLinkId: env.STRIPE_PAYMENT_LINK_ID || undefined,
    price: (env.COFFEE_PRICE || "").trim() || DEFAULT_PRICE,
    promo: promoFromEnv(env),
    settings: settings ? settingsPostgres(pool) : null,
    store: postgresStore(pool),
  });
}

module.exports = {
  CoffeeError,
  DAYS,
  MAX_DEVICES,
  createCoffee,
  memoryStore,
  postgresStore,
  coffeeFromEnv,
  coffeePromo,
  activePromo,
  formatPrice,
  validateSettings,
  settingsMemory,
  settingsPostgres,
  normalizeCode,
};
