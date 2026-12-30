// ci: web-sync.1 order=21
// Buying a plan (web/cloud/billing/buy.ts, and its routes in server.ts): the card first, then the amounts, then the charge;
// with a real D1 (Miniflare) and a stand-in for Stripe that keeps what it was told, as Stripe does.
//
//   node web/cloud/billing/test-buying.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHmac } from "node:crypto";
import { migrations } from "../share/migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(here, "../../site/package.json"))("miniflare");
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 700)); } };
const tmp = mkdtempSync(join(tmpdir(), "buying-"));
const load = async (name) => { const f = join(tmp, name + ".mjs"); writeFileSync(f, execFileSync("bun", ["build", join(here, name + ".ts"), "--format", "esm", "--target", "node"], { encoding: "utf8" })); return import(pathToFileURL(f).href); };
const W = await load("server"), R = await load("refund"), V = await load("vat"), LATE = await load("late");
rmSync(tmp, { recursive: true, force: true });

const T = 1_800_000_000, DAY = 86400, A = "account-a", B = "account-b", BY = "b".repeat(64), O = "https://x.example";
const KEY = "rk_test_" + "k".repeat(20), SECRET = "whsec_" + "c".repeat(32);
const env = (o = {}) => ({ SHARE_DB: db, AUTH_ENV: "dev", STRIPE_MODE: "test", STRIPE_KEY: KEY, STRIPE_SECRETS: SECRET, FIRST_CENTS: "500", MONTH_CENTS: "1000", TRIAL_DAYS: "14", TRIAL_BYTES: "20000000000", PLAN_BYTES: "100000000000",
  PLANS_SOLD: "yes", STRIPE_PRICE_FIRST: "price_First", STRIPE_PRICE_MONTH: "price_Month", STRIPE_COUPON: "firstoff", STRIPE_PORTAL: "bpc_1", NOT_SOLD_TO: "KP", ...o });
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "b", modules: true, script: "export default { fetch: () => new Response() }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
const db = await mf.getD1Database("SHARE_DB");
for (const { path } of migrations()) for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
const wipe = async () => {
  for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards", "billing_checkouts", "billing_refunds", "billing_trials_allowed", "billing_vat", "billing_said", "billing_agreed", "billing_late", "billing_turns"]) await db.prepare("DELETE FROM " + t).run();
  await db.prepare("DELETE FROM accounts").run();
  for (const a of [A, B]) await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(a).run();
};
const all = async (q) => (await db.prepare(q).all()).results;

/** A stand-in for Stripe.  `w.saves`: the card that the person gives on its page; `w.bank`: "yes", "no" (declined) or "asks". */
function world(o = {}) {
  const w = { later: [], now: T, customers: {}, sessions: {}, subs: {}, invoices: {}, refunds: [], sent: [], keys: [], vats: [], asked: 0, once: {}, busy: new Set(), n: 0, tax: 0.1, bank: "yes", lose: null, saves: { fingerprint: "cardA", country: "US", land: "US" }, ...o };
  const next = (k) => k + "_" + (k === "cs" ? "test_" : "") + "x" + ++w.n;
  const list = (l) => ({ object: "list", data: l, has_more: false });
  const bill = (cents, off = 0) => { const net = cents - off, tax = Math.round(net * w.tax); return { object: "invoice", livemode: false, currency: "usd", subscription: null, amount_remaining: net + tax, tax, total_discount_amounts: off ? [{ amount: off }] : [], automatic_tax: { enabled: true, status: "complete" }, next_payment_attempt: null, period_end: w.now, lines: list([{ object: "line_item", type: "subscription", period: { start: w.now, end: w.now + 30 * DAY } }]) }; };
  const charge = (s, cents, to) => {
    // (no card there: Stripe's documentation doesn't say whether it refuses this or leaves it unpaid)
    const m = w.ways[w.customers[s.customer].way] ?? {};
    const c = { object: "charge", id: next("ch"), livemode: false, customer: s.customer, status: "succeeded", captured: true, currency: "usd", created: w.now, amount_captured: cents, amount_refunded: 0, disputed: false, review: null, payment_method_details: { type: "card", card: { fingerprint: m.fingerprint, country: m.country } } };
    const paid = w.bank === "yes" && !!m.fingerprint, i = { ...bill(0), id: next("in"), subscription: s.id, customer: s.customer, status: paid ? "paid" : "open", created: w.now, amount_remaining: paid ? 0 : cents, charge: paid ? c : null, hosted_invoice_url: "https://invoice.stripe.com/i/" + s.id, lines: list([{ object: "line_item", type: "subscription", period: { start: w.now, end: to } }]) };
    w.invoices[i.id] = i;
    return paid;
  };
  w.ways = {};
  /** the person fills in Stripe's page */
  w.save = (id, card = w.saves) => {
    const s = w.sessions[id], way = next("pm"); w.ways[way] = card;
    s.status = "complete"; s.url = null;
    s.setup_intent = { object: "setup_intent", id: next("seti"), status: "succeeded", payment_method: { object: "payment_method", id: way, type: "card", customer: s.customer, card: { fingerprint: card.fingerprint, country: card.country, brand: "visa", last4: "4242" }, billing_details: { address: { country: card.land, line1: "1 Road", line2: null, city: "Town", state: "WA", postal_code: "98101" } } } };
  };
  const answer = (method, p, q) => {
    const [kind, id, verb] = p.split("/");
    if (kind === "prices") return { object: "price", id, livemode: false, active: true, currency: "usd", unit_amount: id === "price_First" ? w.first ?? 500 : 1000, recurring: id === "price_First" ? null : { interval: "month", interval_count: 1 } };
    if (kind === "coupons") return { object: "coupon", id, livemode: false, valid: true, duration: "once", currency: "usd", amount_off: 500 };
    if (kind === "customers") {
      if (method === "POST" && !id) { const c = { object: "customer", id: next("cus"), livemode: false }; w.customers[c.id] = c; return c; }
      const c = w.customers[id];
      if (!c) return null;
      if (verb === "tax_ids") {
        const [, , , txi] = p.split("/"), own = w.vats.filter((v) => v.customer === id), one = own.find((v) => v.id === txi);
        if (method === "GET") return list(own);
        if (method === "DELETE") { if (!one) return null; w.vats.splice(w.vats.indexOf(one), 1); return { object: "tax_id", id: txi, deleted: true }; }
        if (!/^[A-Z]{2}[A-Z0-9]{2,13}$/.test(q.get("value")) || q.get("value") === w.badVat) return null;
        const v = { object: "tax_id", id: next("txi"), livemode: false, type: q.get("type"), value: q.get("value"), customer: id, created: w.now, verification: { status: w.register ?? "verified" } }; w.vats.push(v); return v;
      }
      if (method === "DELETE") { c.deleted = true; for (const s of Object.values(w.subs)) if (s.customer === id) s.status = "canceled"; return c; }
      if (method === "POST") { if (q.get("address[line1]") === "nowhere") return null; if (q.has("invoice_settings[default_payment_method]") && !w.keeps) c.way = q.get("invoice_settings[default_payment_method]") || null; }
      return { ...c, invoice_settings: w.silent?.includes(method) ? {} : { default_payment_method: c.way ?? null } };
    }
    if (kind === "checkout") {
      if (!verb) { const s = { object: "checkout.session", id: next("cs"), livemode: false, mode: q.get("mode"), status: "open", customer: q.get("customer"), setup_intent: null }; s.url = "https://checkout.stripe.com/c/" + s.id; w.sessions[s.id] = s; return s; }
      const s = w.sessions[verb];
      if (p.endsWith("/expire")) { if (s.status !== "open") return null; s.status = "expired"; s.url = null; }
      return s;
    }
    if (p === "subscriptions" && method === "GET") return list(Object.values(w.subs).filter((s) => s.customer === q.get("customer") && s.status !== "canceled"));
    if (p === "subscriptions") {
      if (!w.customers[q.get("customer")].way && w.bare === "refused") return null;
      const days = Number(q.get("trial_period_days") ?? 0), end = w.now + (days || 30) * DAY;
      const s = { object: "subscription", id: next("sub"), livemode: false, customer: q.get("customer"), status: days ? "trialing" : "active", trial_start: days ? w.now : null, trial_end: days ? end : null, current_period_start: w.now, current_period_end: end, cancel_at_period_end: false, cancel_at: null, pause_collection: null, metadata: {}, discount: null };
      w.subs[s.id] = s;
      if (!charge(s, Math.round((days ? 500 : 1000) * (1 + w.tax)), end)) s.status = "incomplete";
      return s;
    }
    if (kind === "subscriptions") {
      const s = w.subs[id];
      if (!s) return null;
      if (method === "DELETE") { if (["canceled", "incomplete_expired"].includes(s.status)) return null; s.status = s.status === "incomplete" ? "incomplete_expired" : "canceled"; }
      if (q.has("discounts[0][coupon]")) s.discount = q.get("discounts[0][coupon]");
      if (q.has("cancel_at_period_end")) { s.cancel_at_period_end = q.get("cancel_at_period_end") === "true"; s.cancel_at = s.cancel_at_period_end ? s.current_period_end : null; }
      for (const [k, v] of q) if (k.startsWith("metadata[")) s.metadata = { ...s.metadata, [k.slice(9, -1)]: v };
      const m = w.ways[w.customers[s.customer].way];
      return { ...s, default_source: null, default_payment_method: null, customer: { object: "customer", id: s.customer, invoice_settings: { default_payment_method: m ? { object: "payment_method", type: "card", card: { country: m.country, brand: "visa", last4: m.last4 ?? "4242" } } : null }, default_source: null } };
    }
    if (p === "invoices/upcoming") return q.has("invoice_items[0][price]") ? bill(500) : q.has("subscription") ? { ...bill(1000), subscription: q.get("subscription"), period_end: w.subs[q.get("subscription")].current_period_end } : bill(1000, q.has("discounts[0][coupon]") ? 500 : 0);
    if (p === "invoices") return list(Object.values(w.invoices).filter((i) => (!q.has("subscription") || i.subscription === q.get("subscription")) && (!q.has("customer") || i.customer === q.get("customer")) && i.status === q.get("status")));
    if (kind === "charges") return Object.values(w.invoices).find((i) => i.charge?.id === id)?.charge;
    if (p === "refunds" && method === "GET") return list(w.refunds.filter((r) => r.charge === q.get("charge")));
    if (p === "refunds") {
      const c = Object.values(w.invoices).find((i) => i.charge?.id === q.get("charge")).charge, left = c.amount_captured - c.amount_refunded;
      if (left === 0 || w.refuse) return null;
      const r = { object: "refund", id: next("re"), charge: c.id, amount: left, status: w.how ?? "succeeded", metadata: { refund: q.get("metadata[refund]") } };
      if (r.status !== "failed") c.amount_refunded = c.amount_captured;
      w.refunds.push(r); return r;
    }
    if (p === "billing_portal/sessions") return { object: "billing_portal.session", id: "bps_1", livemode: false, url: "https://billing.stripe.com/p/" + (q.get("flow_data[type]") ?? "home") };
    return null;
  };
  w.fetch = async (url, init) => {
    w.asked++;
    const u = new URL(url), p = u.pathname.slice(4), q = init.method === "GET" ? u.searchParams : new URLSearchParams(init.body ?? ""), name = init.headers["idempotency-key"];
    if (init.method !== "GET") w.sent.push([p, String(q), name]);
    if (p === "refunds") w.keys.push(init.headers.authorization);
    // (what has the name of one that is still at work isn't begun)
    if (name && w.busy.has(name)) return new Response("{}", { status: 409 });
    if (name) w.busy.add(name);
    try { await new Promise((f) => setImmediate(f)); if (w.wait) await w.wait(init.method, p); } finally { w.busy.delete(name); }
    let a; const no = w.refuses?.(init.method, p, name); if (no) return no;
    if (name && w.once[name]) { if (w.once[name].q !== p + "?" + q) return Response.json({ error: { type: "idempotency_error" } }, { status: 400 }); a = w.once[name].a; } else { const tax = w.tax, whose = w.vats.some((v) => v.customer === q.get("customer")); if (whose) w.tax = 0; try { a = answer(init.method, p, q); } finally { if (whose) w.tax = tax; } if (name && a) w.once[name] = { q: p + "?" + q, a: structuredClone(a) }; }
    if (w.torn?.(init.method, p)) throw new TypeError("cut off");
    if (w.lose?.(init.method, p)) return new Response("", { status: 500 });
    return a ? Response.json(a) : new Response("{}", { status: 404 });
  };
  return w;
}
const say = [], log = console.log;
const call = async (w, what, body, { who = A, e = env(), origin = O, method = "POST", session } = {}) => {
  // (a test's clock hardly moves: what an account asked before doesn't count, but where that is what's tested)
  // (the page sends the words that its quote named, unless the test says others)
  if (what === "pay" && body && typeof body === "object" && !("agreed" in body)) body = { ...body, agreed: "1" };
  if (!w.counts) await db.prepare("DELETE FROM billing_asks").run();
  console.log = (x) => say.push(x);
  try {
    const r = await W.handleBilling(new Request(`${O}/api/billing/${what}`, { method, ...(method === "GET" ? {} : { headers: { origin }, body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }) }), e, { waitUntil: (p) => w.later.push(p) }, { fetch: w.fetch, nowS: () => w.now, session: async () => session ?? { kind: "ok", id: who }, held: (w.held ??= new Map()), waitMs: w.waits ?? 5000 });
    await Promise.all(w.later.splice(0));
    w.headers = r?.headers; return r && { status: r.status, ...(await r.json().catch(() => ({}))) };
  } finally { console.log = log; }
};
const plan = (w, o) => call(w, "plan", null, { method: "GET", ...o });
const pageOf = (r) => r.url?.split("/").at(-1);
const buys = async (w, who = A) => { const s = pageOf(await call(w, "checkout", { country: "US" }, { who })); w.save(s); const b = await call(w, "return", { session: s }, { who }); return [b.quote.kind, (await call(w, "pay", { session: s, quote: b.quote.id }, { who })).state].join(); };
// (what share/server.ts closing does to these tables, for a test's account)
const close = async (id, t) => { const h = "f".repeat(64); await db.batch([db.prepare("UPDATE accounts SET deleting = ?2 WHERE account_id = ?1").bind(id, t), db.prepare("UPDATE billing_agreed SET account_id = ?2 WHERE account_id = ?1").bind(id, h), ...["billing_accounts", "billing_checkouts", "billing_vat", "billing_turns", "billing_asks", "billing_trials_allowed"].map((x) => db.prepare(`DELETE FROM ${x} WHERE account_id = ?1`).bind(id))]); };
const sent = async (w, type, sub) => { console.log = (x) => say.push(x); try { const body = JSON.stringify({ object: "event", id: "evt_z", livemode: false, type, data: { object: { object: "subscription", id: sub, customer: Object.keys(w.customers)[0] } } });
  return await W.handleBilling(new Request(O + "/api/billing/stripe", { method: "POST", body, headers: { "stripe-signature": `t=${w.now},v1=${createHmac("sha256", SECRET).update(`${w.now}.${body}`).digest("hex")}` } }), env(), { waitUntil: (p) => w.later.push(p) }, { fetch: w.fetch, nowS: () => w.now }).finally(() => Promise.all(w.later.splice(0))); } finally { console.log = log; } };
const daily = async (w) => { console.log = () => {}; try { await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now }); } finally { console.log = log; } };
const took = (w) => Object.values(w.invoices).filter((i) => i.charge?.amount_captured > 0).length;
const ready = async (o) => { await wipe(); const w = world({ waits: 0, ...o }), s = pageOf(await call(w, "checkout")); w.save(s); return [w, s, (await call(w, "return", { session: s })).quote.id]; };
const RKEY = "rk_test_" + "r".repeat(20);
const desk = (w, o = {}) => R.deskOf(env({ STRIPE_REFUND_KEY: RKEY, ...o }), { fetch: w.fetch, nowS: () => w.now });
const begun = (w) => w.sent.filter((x) => x[0] === "subscriptions").length;

// ---- 1: from the button to the plan
await wipe();
{
  const w = world(), c = await call(w, "checkout", { country: "US" }), s = pageOf(c);
  ok(c.status === 200 && c.url === "https://checkout.stripe.com/c/" + s, "1a a page of Stripe's", c);
  const form = new URLSearchParams(w.sent.find((x) => x[0] === "checkout/sessions")[1]);
  ok(form.get("mode") === "setup" && form.get("success_url") === O + "/plan?session={CHECKOUT_SESSION_ID}" && Number(form.get("expires_at")) === T + 3600 && form.get("billing_address_collection") === "required", "1a it saves a card and its address, and takes nothing", [...form]);
  ok((await call(w, "checkout", { country: "US" })).url === c.url && (await Promise.all([1, 2, 3].map(() => call(w, "checkout", { country: "US" })))).every((r) => r.url === c.url) && Object.keys(w.customers).length === 1, "1b asked again, and by three tabs: the same page, the same customer");
  ok((await call(w, "return", { session: s })).state === "open", "1c back without a card: the page is still open");
  w.save(s);
  const b = await call(w, "return", { session: s });
  ok(b.status === 200 && b.state === "confirm" && JSON.stringify({ ...b.quote, id: 0 }) === JSON.stringify({ id: 0, kind: "first", today: { cents: 550, tax_cents: 50 }, later: { cents: 1100, tax_cents: 100 }, next: { at: T + 14 * DAY, cents: 550, tax_cents: 50 }, card: { brand: "visa", last4: "4242" }, words: "1" }), "1d a card: what is taken today, then, and later, each with its tax", b);
  ok(Object.keys(b).sort().join() === "quote,state,status" && begun(w) === 0 && !/pm_|cus_|cardA/.test(JSON.stringify(b)), "1d ...nothing is paid yet, and nothing of Stripe's is told", b);
  const p = await call(w, "pay", { session: s, quote: b.quote.id }), sub = Object.values(w.subs)[0];
  ok(p.status === 200 && p.state === "ok" && begun(w) === 1 && sub.discount === "firstoff", "1e paid: once, and the first payment comes off the first month", [p, sub]);
  const m = await plan(w);
  ok(m.state === "trial" && m.until === T + 14 * DAY, "1e ...and the plan is there", m);
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).state === "ok" && (await call(w, "return", { session: s })).state === "ok" && begun(w) === 1, "1f pressed again, or the page is loaded again: nothing is paid twice");
  ok((await call(w, "checkout", { country: "US" })).code === "has_plan", "1f who has a plan can't buy another");
  ok(m.had_trial === true && m.not_sold_to.join() === "KP,GB" && (await plan(w, { who: B })).had_trial === false, "1f it says who had a trial, and every country where we may not sell", m);
  // what we call things at Stripe: names that other programs of its account act on are never among them
  const names = w.sent.flatMap((x) => [...new URLSearchParams(x[1]).keys()]);
  ok(!names.some((k) => /client_reference_id|metadata\]?\[(purpose|account_id|service|processed|flow|commercial_order_id|commercial_invoice_id)\]/.test(k)) && !w.sent.some((x) => x.join().includes(A)), "1g no name that another program of the account goes by, and nothing that names the person", names);
  ok(["customers", "checkout/sessions", "subscriptions"].every((k) => w.sent.filter((x) => x[0] === k).every((x) => new URLSearchParams(x[1]).get("metadata[cocalc_site]") === "sagebrush")), "1g our mark is on each");
}
// ---- 2: who can't, and what isn't
{
  for (const [what, card] of [["a card from there", { fingerprint: "x", country: "KP", land: "US" }], ["an address there", { fingerprint: "x", country: "US", land: "KP" }], ["a card from the UK, while we don't sell there yet", { fingerprint: "x", country: "GB", land: "US" }], ["an address in the UK", { fingerprint: "x", country: "US", land: "GB" }], ["a card from the UK with an address in the EU", { fingerprint: "x", country: "GB", land: "DE" }]]) {
    await wipe(); const w = world({ saves: card }), s = pageOf(await call(w, "checkout")); w.save(s);
    const r = await call(w, "return", { session: s, vat: "DE123456789" }), p = await call(w, "pay", { session: s, quote: "0".repeat(32) });
    ok(r.code === "not_sold_to" && p.code === "not_sold_to" && begun(w) === 0 && w.vats.length === 0 && !w.sent.some((x) => /^customers\/cus/.test(x[0])), `2a a country where we may not sell, ${what}: nothing is taken, and the card isn't kept as the one that is charged`, [r, p]);
  }
  for (const [what, country, land] of [["the UK", "GB", "GB"], ["India", "IN", "IN"], ["a card from the EU, an address in the US", "FR", "US"], ["a card whose country Stripe doesn't know", null, "CA"], ["Switzerland", "CH", "CH"]]) {
    await wipe(); const w = world({ saves: { fingerprint: "x", country, land } }), s = pageOf(await call(w, "checkout")); w.save(s);
    const e = env({ UK_SOLD: "yes" }), r = await call(w, "return", { session: s }, { e }), p = await call(w, "pay", { session: s, quote: r.quote?.id }, { e }); w.now += 61; const m = await plan(w);
    ok(r.state === "confirm" && r.quote.today.cents === 550 && p.state === "ok" && m.state === "trial" && m.until === T + 14 * DAY && (await all("SELECT * FROM billing_vat")).length === 0, `2b ${what}: sold as to anybody, with its tax and no number`, [r, p, m]);
  }
  {
    // Stripe ended the page before our clock did
    await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); Object.assign(w.sessions[s], { status: "expired", url: null });
    const r = await call(w, "checkout"); ok(r.status === 200 && pageOf(r) !== s, "2b a page that Stripe has ended: a new one, and never 'stopped for today'", r);
  }
  await wipe(); let w = world(), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardA', 'somebody', 1)").run();
  let b = await call(w, "return", { session: s });
  ok(b.quote.kind === "month" && b.quote.today.cents === 1100 && b.quote.next.cents === 1100 && b.quote.next.at === w.now + 30 * DAY, "2c a card that had its trial: a month at once, and it says so before anything is taken", b);
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).state === "ok" && (await plan(w)).state === "plan" && Object.values(w.subs)[0].discount === null, "2c ...and paid, it is a plan, with no discount", await plan(w));
  // the amounts are others by now
  await wipe(); w = world(); s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); b = await call(w, "return", { session: s }); w.tax = 0.2;
  const r = await call(w, "pay", { session: s, quote: b.quote.id });
  ok(r.status === 409 && r.code === "changed" && r.quote.today.cents === 600 && begun(w) === 0 && (await call(w, "pay", { session: s, quote: r.quote.id })).state === "ok", "2d the tax is another now: shown anew, and nothing taken before a yes to that", r);
  // the same amounts, a day later
  await wipe(); w = world(); s = pageOf(await call(w, "checkout")); w.save(s); b = await call(w, "return", { session: s }); w.now += DAY;
  const moved = await call(w, "pay", { session: s, quote: b.quote.id });
  ok(moved.code === "changed" && moved.quote.next.at === b.quote.next.at + DAY && begun(w) === 0, "2d the page was left open until the next day: the next charge has moved, and it is asked again", moved);
  // another's page, one that never was, and no yes at all
  await wipe(); w = world(); s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
  ok((await call(w, "return", { session: s }, { who: B })).code === "no_page" && (await call(w, "pay", { session: s, quote: "0".repeat(32) }, { who: B })).code === "no_page" && (await call(w, "return", { session: "cs_test_other" })).code === "no_page", "2e another person's page, or none: not found");
  ok((await call(w, "pay", { session: s })).status === 400 && (await call(w, "pay", "no json")).status === 400 && begun(w) === 0, "2e a request that isn't one: 400");
  ok((await call(w, "pay", { session: s, quote: b.quote.id }, { origin: "https://evil.example" })).status === 403 && (await call(w, "pay", {}, { method: "GET" })).status === 405 && (await call(w, "pay", { session: s, quote: b.quote.id }, { session: { kind: "none" } })).status === 401, "2f another site, a GET, or signed out: nothing");
  ok((await call(w, "checkout", { country: "US" }, { e: env({ PLANS_SOLD: "no" }) })).code === "not_on_sale", "2f nothing is on sale");
  w.first = 700; ok((await call(w, "pay", { session: s, quote: (await call(w, "return", { session: s })).quote.id })).status === 503 && begun(w) === 0, "2g Stripe's price isn't ours: nothing is sold");
  // an account that was shut out, or is being closed
  await wipe(); w = world(); s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); b = await call(w, "return", { session: s });
  await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(A).run();
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).code === "blocked" && (await call(w, "checkout", { country: "US" })).code === "blocked" && begun(w) === 0, "2h shut out: nothing is taken");
  await db.prepare("UPDATE accounts SET disabled = NULL").run();
  w.wait = async (m, p) => { if (m === "POST" && p === "subscriptions") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(A).run(); };
  const late = await call(w, "pay", { session: s, quote: b.quote.id });
  ok(late.code === "blocked" && (await all("SELECT id FROM billing_ends")).length === 0 && Object.values(w.subs)[0].status === "canceled", "2i shut out at the very moment of paying: it ends at Stripe, at once", [late, await all("SELECT * FROM billing_ends")]);
  console.log = () => {}; await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now + 60 }); console.log = log;
  ok(Object.values(w.subs)[0].status === "canceled" && (await all("SELECT cents FROM billing_owed")).map((x) => x.cents).join() === "550", "2i ...and what was paid is on the list of what we owe", await all("SELECT * FROM billing_owed"));
}
// ---- 3: how many pages
{
  await wipe(); const w = world();
  for (let i = 0; i < 3; i++) { ok((await call(w, "checkout", { country: "US" })).status === 200, "3a three pages in a day"); await call(w, "drop"); w.now += 60; }
  ok(Object.values(w.sessions).every((s) => s.status === "expired"), "3a dropped: the page at Stripe is closed too");
  ok((await call(w, "checkout", { country: "US" })).code === "too_many" && (await call(w, "checkout", { country: "US" }, { who: B })).status === 200, "3b a fourth: not today; somebody else can");
  w.now += DAY; ok((await call(w, "checkout", { country: "US" })).status === 200, "3b the next day");
  await wipe(); await db.batch(Array.from({ length: 200 }, (_, i) => db.prepare("INSERT INTO billing_checkouts (session_id, account_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?3)").bind("cs_test_" + i, "a" + i, w.now - 60)));
  say.length = 0; const had = Object.keys(w.sessions).length; ok((await call(w, "checkout")).code === "stopped_today" && say.some((x) => /billing_pages_all_used/.test(x)) && Object.keys(w.sessions).length === had, "3c two hundred in all: we stop for today, and the log says it");
  {
    // the number is a setting; the count goes up and down as pages are a day old, and half of them are said once a day, UTC
    await wipe(); const w = world(); w.now = Math.ceil(w.now / DAY) * DAY; const T0 = w.now, l = [];
    for (const [i, t] of [0, 12, 20, 30, DAY - 1, DAY + 10, DAY + 15].entries()) { w.now = T0 + t; const who = "q" + i; await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(who).run(); say.length = 0; const r = await call(w, "checkout", {}, { who, e: env({ PAGES_DAY_MAX: "3" }) }); l.push((r.url ? "page" : r.code) + say.filter((x) => /half_used/.test(x)).length); }
    ok(l.join() === "page0,page1,page0,stopped_today0,stopped_today0,page1,page0", "3d ...each time as many as the setting says, and half of them said once in a day", l);
  }
}
// ---- 2v: a business in the EU, and its VAT number
{
  const DE = { fingerprint: "x", country: "DE", land: "DE" }, comes = async (w) => { const s = pageOf(await call(w, "checkout")); w.save(s); return s; }, kept = async () => (await all("SELECT state FROM billing_vat")).map((x) => x.state).join();
  await wipe(); let w = world({ saves: DE }), s = await comes(w);
  const r0 = await call(w, "return", { session: s }), p0 = await call(w, "pay", { session: s, quote: "0".repeat(32) });
  ok(r0.status === 409 && r0.code === "vat_needed" && r0.country === "DE" && p0.code === "vat_needed" && begun(w) === 0 && w.vats.length === 0, "2v no number: said before anything is paid", [r0, p0]);
  for (const vat of ["", "123", "FR12345678901", "GB123456789", "DE12345678", "<b>", "x".repeat(100)]) { const r = await call(w, "return", { session: s, vat }); ok(r.status === 400 && r.code === "vat_form" && r.country === "DE" && w.vats.length === 0, `2v ${JSON.stringify(vat.slice(0, 20))}: it can't be a number from there`, r); }
  for (const vat of [5, null, ["DE123456789"], "9".repeat(101)]) ok((await call(w, "return", { session: s, vat })).status === 400 && w.vats.length === 0, "2v no text, or a very long one: 400", vat);
  const tab = await call(w, "checkout"); ok(tab.url === O + "/plan?session=" + s, "2v the tab was closed: the same page again", tab);
  const b = await call(w, "return", { session: s, vat: " de 123.456-789 " });
  ok(b.state === "confirm" && b.quote.today.cents === 500 && b.quote.today.tax_cents === 0 && w.vats.map((v) => v.type + v.value).join() === "eu_vatDE123456789" && (await kept()) === "verified" && !/123456789|txi_/.test(JSON.stringify(b)), "2v a number: at Stripe, and then the amounts, as Stripe has them for it", b);
  const again = await call(w, "return", { session: s }), other = await call(w, "return", { session: s, vat: "DE987654321" }), same = await call(w, "return", { session: s, vat: "DE123456789" });
  ok(JSON.stringify(again) === JSON.stringify(b) && other.status === 409 && other.code === "vat_set" && same.state === "confirm" && w.vats.length === 1, "2v the page loaded again goes by it; another number needs another page", [again, other]);
  const p = await call(w, "pay", { session: s, quote: b.quote.id }); w.now += 61; const m = await plan(w);
  ok(p.state === "ok" && begun(w) === 1 && m.state === "trial" && m.until === T + 14 * DAY && m.next.at === T + 14 * DAY, "2v ...and paid, it is a plan as anybody's", [p, m]);
  const rest = async () => JSON.stringify([say, ...(await Promise.all(["billing_vat", "billing_checkouts", "billing_agreed", "billing_accounts"].map((t) => all("SELECT * FROM " + t))))]);
  ok(!(await rest()).includes("123456789"), "2v the number is at Stripe alone: not in our tables, nor in the log", await rest());
  // what Stripe finds out later
  const tell = async (status, w2 = w) => { w2.vats[0].verification.status = status; const body = JSON.stringify({ object: "event", id: "evt_1", livemode: false, type: "customer.tax_id.updated", data: { object: { object: "tax_id", id: w2.vats[0].id, customer: w2.vats[0].customer } } }); return (await W.handleBilling(new Request(O + "/api/billing/stripe", { method: "POST", headers: { "stripe-signature": `t=${w2.now},v1=` + createHmac("sha256", SECRET).update(`${w2.now}.${body}`).digest("hex") }, body }), env(), { waitUntil() {} }, { fetch: w2.fetch, nowS: () => w2.now })).status; };
  const list = async (now = w.now) => (await V.vatsToCheck(db, now)).map((x) => [x.account, x.state, x.buys].join()).join();
  for (const [state, seen] of [["unverified", `${A},unverified,0`], ["unavailable", `${A},unavailable,0`], ["verified", ""]]) { const st = await tell(state); ok(st === 200 && (await kept()) === state && (await list()) === seen && (await plan(w)).state === "trial", `2v Stripe says ${state} once it is paid: ${seen ? "a person sees it, and" : "nothing to see, and"} the plan goes on`, await list()); }
  // before anything is paid: only one that was found in the register goes on by itself
  for (const state of ["pending", "unverified", "unavailable"]) {
    await wipe(); w = world({ saves: DE, register: state }); s = await comes(w);
    const r = await call(w, "return", { session: s, vat: "DE123456789" }), p1 = await call(w, "pay", { session: s, quote: "0".repeat(32) }), l0 = await list();
    ok(r.status === 409 && r.code === (state === "pending" ? "vat_pending" : "vat_review") && r.country === "DE" && p1.code === r.code && begun(w) === 0 && l0 === (state === "pending" ? "" : `${A},${state},1`), `2y Stripe says ${state}: nothing is charged${state === "pending" ? ", and the page asks again" : ", and a person sees it"}`, [r, p1, l0]);
    if (state === "pending") {
      w.now += 599; const still = await call(w, "return", { session: s }); w.now += 1; const long = await call(w, "return", { session: s });
      ok(still.code === "vat_pending" && long.code === "vat_review" && (await list()) === `${A},pending,1`, "2y no answer in ten minutes: a person has to look", [still, long]);
      w.vats[0].verification.status = "unverified"; console.log = () => {}; await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now }); console.log = log;
      ok((await kept()) === "unverified", "2y the message never came: the daily run asks");
    }
    const other = await V.allowVat(db, A, await V.markOf(A, "DE987654321"), BY, w.now), M = await V.markOf(A, "DE123456789"), yes = await V.allowVat(db, A, M, BY, w.now), twice = await V.allowVat(db, A, M, BY, w.now), after = await call(w, "return", { session: s }), q = await call(w, "pay", { session: s, quote: after.quote?.id });
    ok(!other && yes && !twice && after.state === "confirm" && q.state === "ok" && begun(w) === 1 && (await list()) === "" && (await all("SELECT ok_by FROM billing_vat"))[0].ok_by === BY, "2y ...an admin says yes: it goes on, on the same page, and who said so is written down", [yes, after, q]);
  }
  // an admin's yes is about one number
  await wipe(); w = world({ saves: DE, register: "unverified" }); s = await comes(w); await call(w, "return", { session: s, vat: "DE111111111" }); await V.allowVat(db, A, await V.markOf(A, "DE111111111"), BY, w.now); await call(w, "drop"); w.now += 5; s = await comes(w);
  const another = await call(w, "return", { session: s, vat: "DE222222222" }); ok(another.code === "vat_review" && begun(w) === 0, "2y ...and about that number alone", another);
  // it is gone at Stripe, though we had it: asked for again, and never paid without
  for (const tax of [0, 0.1]) {
    await wipe(); w = world({ saves: DE, tax }); s = await comes(w); const q = await call(w, "return", { session: s, vat: "DE123456789" }); w.vats.length = 0;
    const x = await call(w, "pay", { session: s, quote: q.quote.id }), wrong = await call(w, "return", { session: s, vat: "DE222222222" }), re = await call(w, "return", { session: s, vat: "DE123456789" }), y = await call(w, "pay", { session: s, quote: re.quote?.id });
    ok(x.code === "vat_needed" && wrong.code === "vat_set" && y.state === "ok" && begun(w) === 1 && w.vats.length === 1 && Object.values(w.invoices)[0].charge.amount_captured === 500, `2y the number is gone at Stripe (tax ${tax}): nothing is taken before it is there again`, [x, wrong, re, y]);
  }
  // the register finds it no more, at the last look before the payment
  await wipe(); w = world({ saves: DE }); s = await comes(w); { const q = await call(w, "return", { session: s, vat: "DE123456789" }); w.wait = async (m, p) => { if (p.startsWith("coupons/")) { w.vats[0].verification.status = "unverified"; w.wait = null; } };
    const x = await call(w, "pay", { session: s, quote: q.quote.id }); ok(x.code === "vat_review" && x.country === "DE" && begun(w) === 0 && (await all("SELECT * FROM billing_agreed")).length === 0, "2y Stripe finds the number no more just before the payment: nothing is taken", x); }
  // the card or the number is another one just before the payment
  for (const what of ["card", "number"]) {
    await wipe(); w = world({ saves: DE }); s = await comes(w); const q = await call(w, "return", { session: s, vat: "DE123456789" });
    w.wait = async (m, p) => { if (p.startsWith("coupons/")) { if (what === "card") Object.values(w.customers)[0].way = "pm_other"; else w.vats.length = 0; w.wait = null; } };
    const x = await call(w, "pay", { session: s, quote: q.quote.id }); ok(x.code === "changed" && begun(w) === 0 && (await all("SELECT * FROM billing_agreed")).length === 0, `2y the customer's ${what} at Stripe is another by the time of paying: nothing is taken`, x);
  }
  // two tabs with two numbers at once: one of them, and it stays
  await wipe(); w = world({ saves: DE }); s = await comes(w);
  const two = await Promise.all(["DE111111111", "DE222222222"].map((vat) => call(w, "return", { session: s, vat }))), won = two.findIndex((x) => x.state === "confirm");
  const q = await call(w, "pay", { session: s, quote: two[won]?.quote.id });
  ok(two.map((x) => x.state ?? x.code).sort().join() === "confirm,vat_set" && q.state === "ok" && w.vats.map((v) => v.value).join() === ["DE111111111", "DE222222222"][won], "2v two numbers at once: one of them, and no other is left at Stripe", [two, w.vats]);
  // Stripe refuses it, or its answer is lost
  await wipe(); w = world({ saves: DE, badVat: "DE123456789" }); s = await comes(w);
  const no = await call(w, "return", { session: s, vat: "DE123456789" }), yes = await call(w, "return", { session: s, vat: "DE999999999" });
  ok(no.code === "vat_form" && yes.state === "confirm" && w.vats.length === 1, "2v Stripe says it can't be one: another may follow", [no, yes]);
  await wipe(); w = world({ saves: DE }); s = await comes(w); let n = 0; w.lose = (m, x) => m === "POST" && x.endsWith("/tax_ids") && n++ === 0;
  const lost = await call(w, "return", { session: s, vat: "DE123456789" }), soon = await call(w, "return", { session: s, vat: "DE123456789" }); w.now += 181; const found = await call(w, "return", { session: s, vat: "DE123456789" });
  ok(lost.status === 503 && soon.code === "busy" && soon.retry_after_s === 180 && found.state === "confirm" && w.vats.length === 1, "2v Stripe's answer is lost: nothing else begins for three minutes, and asked again it is there once", [lost, soon, found]);
  // begun again with an address elsewhere: the number goes, and the tax is back
  await call(w, "drop"); w.now += 5; w.saves = { fingerprint: "x", country: "US", land: "US" }; s = await comes(w); const us = await call(w, "return", { session: s });
  ok(us.state === "confirm" && us.quote.today.tax_cents === 50 && w.vats.length === 0 && (await kept()) === "", "2v another page, with an address outside the EU: no number any more, and its tax", us);
}
// ---- 2w: the words beside the button
{
  await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s }), rows = () => all("SELECT * FROM billing_agreed");
  for (const agreed of [undefined, null, "", "0", "2", true, 1, ["1"]]) { const r = await call(w, "pay", { session: s, quote: b.quote.id, agreed }); ok(r.status === 409 && r.code === "not_agreed" && r.quote.words === "1" && begun(w) === 0 && (await rows()).length === 0, `2w no yes to these words (${JSON.stringify(agreed)}): nothing is taken`, r); }
  let seen; w.wait = async (m, p) => { if (m === "POST" && p === "subscriptions") seen = await rows(); };
  const p = await call(w, "pay", { session: s, quote: b.quote.id }); w.now += 5; await call(w, "pay", { session: s, quote: b.quote.id });
  const { id, card, words, ...shown } = b.quote, [r] = await rows(), was = JSON.parse(r.shown);
  ok(p.state === "ok" && seen?.length === 1 && (await rows()).length === 1 && r.account_id === A && r.quote === id && r.words === words && r.at === T && was.currency === "usd" && JSON.stringify([was.kind, was.today, was.next, was.later]) === JSON.stringify([shown.kind, shown.today, shown.next, shown.later]) && was.card.length === 64 && was.vat === null && !/4242|visa|pm_|cus_/.test(r.shown), "2w a yes: which words, which amounts and when, written down before anything is taken, once", [r, b.quote]);
}
// ---- 2x: nothing that a request says makes a plan larger, or its price another
{
  await wipe(); const w = world(), more = { quantity: 5, gb: 500, storage_bytes: 1e15, bytes: 1e15, plan: "large", price: "price_Other", items: [{ price: "price_Other", quantity: 9 }], add: 1, addons: ["room"], cents: 1 };
  const s = pageOf(await call(w, "checkout", more)); w.save(s); const b = await call(w, "return", { session: s, ...more }), p = await call(w, "pay", { session: s, quote: b.quote.id, ...more });
  const room = async () => (await all("SELECT storage_bytes FROM grants WHERE revoked_at IS NULL")).map((x) => x.storage_bytes).join();
  const sold = w.sent.filter((x) => x[0] === "subscriptions").map((x) => [...new URLSearchParams(x[1])].filter(([k]) => /price|quantity|items/.test(k)).join("&")).join();
  ok(p.state === "ok" && b.quote.today.cents === 550 && sold === "items[0][price],price_Month&add_invoice_items[0][price],price_First" && (await room()) === "20000000000" && !w.sent.some((x) => /Other|quantity|1000000000000000/.test(x[1])), "2x buying: one plan of one size, whatever else is asked for", [sold, await room()]);
  const n = w.sent.length; for (const what of ["add", "upgrade", "quantity", "room", "more"]) { const r = await call(w, "manage", { what, ...more }); ok(r.status === 400 && w.sent.length === n, `2x manage ${what}: there is no such thing`, r); }
  for (const what of ["card", "receipts", "keep"]) await call(w, "manage", { what, ...more });
  const sub = Object.values(w.subs)[0]; Object.assign(sub, { status: "active", current_period_start: sub.trial_end, current_period_end: sub.trial_end + 30 * DAY }); w.now = sub.trial_end + 60; await call(w, "pay", { session: s, quote: b.quote.id, ...more }); await plan(w);
  ok((await room()) === "100000000000" && !w.sent.some((x) => /Other|quantity|1000000000000000/.test(x[1])), "2x ...nor for a plan that runs: 100 GB, as the setting says", await room());
}
// ---- 4: the bank says no, or asks
for (const bank of ["no", "asks"]) {
  await wipe(); const w = world({ bank }), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
  const b = await call(w, "return", { session: s }), p = await call(w, "pay", { session: s, quote: b.quote.id }), sub = Object.keys(w.subs)[0];
  ok(p.url === "https://invoice.stripe.com/i/" + sub && JSON.stringify([(await plan(w)).state, (await plan(w)).late]) === `["unpaid",{"cents":550,"since":${T}}]`, `4a the bank ${bank === "no" ? "says no" : "has a question"}: on to Stripe's page for it, and no plan yet`, p);
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).url === p.url && begun(w) === 1, "4a ...again: the same");
  ok((await call(w, "manage", { what: "pay" }, { e: env({ PLANS_SOLD: "no" }) })).url === p.url, "4a ...and from the account alone, in another tab");
  if (bank === "no") { ok((await call(w, "drop")).state === "none" && w.subs[sub].status === "incomplete_expired" && (await plan(w)).may_buy === true, "4b dropped: it ends, and one can buy again", await plan(w)); continue; }
  const i = Object.values(w.invoices)[0]; w.bank = "yes"; i.status = "paid"; i.charge = { object: "charge", id: "ch_late", livemode: false, customer: i.customer, status: "succeeded", captured: true, currency: "usd", created: T, amount_captured: 550, amount_refunded: 0, disputed: false, review: null, payment_method_details: { type: "card", card: { fingerprint: "cardA", country: "US" } } };
  w.subs[sub].status = "trialing"; w.now += 5;
  ok((await plan(w)).state === "trial" && w.subs[sub].discount === "firstoff", "4c answered there: the plan is on, five seconds later", await plan(w));
  ok((await call(w, "manage", { what: "pay" })).code === "nothing_to_pay", "4c ...and nothing is left to pay");
}
// ---- 5: Stripe's answer is lost, at every place where it can be: never a second subscription, never one that we don't know of
for (const [what, m, p0] of [["the new customer", "POST", "customers"], ["the page", "POST", "checkout/sessions"], ["the card", "POST", /^customers\/cus/], ["the subscription", "POST", "subscriptions"], ["the discount", "POST", /^subscriptions\/sub/]]) {
  await wipe(); const w = world(); let lost = 0;
  w.lose = (method, p) => method === m && (typeof p0 === "string" ? p === p0 : p0.test(p)) && lost++ === 0;
  const twice = async (...x) => { const r = await call(w, ...x); if (r.status !== 503) return r; w.now += 181; return call(w, ...x); };
  const s = pageOf(await twice("checkout", { country: "US" })); w.save(s);
  const b = await twice("return", { session: s }), p = await twice("pay", { session: s, quote: b.quote?.id });
  ok(lost > 0 && p.state === "ok" && begun(w) <= 2 && Object.keys(w.subs).length === 1 && Object.keys(w.customers).length === 1 && Object.values(w.subs)[0].discount === "firstoff" && (await plan(w)).state === "trial", `5a the answer about ${what} is lost, and asked again: one of each, and a plan`, [lost, b, p, w.sent.map((x) => x[0])]);
}
{
  // it is lost, and the person never comes back: Stripe's message, or the daily look, finds it
  for (const how of ["the message", "the daily look"]) {
    await wipe(); const w = world(), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
    const b = await call(w, "return", { session: s }); w.lose = (m, p) => m === "POST" && p === "subscriptions";
    ok((await call(w, "pay", { session: s, quote: b.quote.id })).status === 503 && (await all("SELECT subscription_id FROM billing_accounts"))[0].subscription_id === null, "5b lost"); w.lose = null;
    console.log = () => {};
    if (how === "the daily look") await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now + 60 });
    else { const [id, sub] = Object.entries(w.subs)[0], body = JSON.stringify({ object: "event", id: "evt_1", type: "customer.subscription.created", livemode: false, created: T, data: { object: { object: "subscription", id, customer: sub.customer } } }), t = w.now;
      await W.handleBilling(new Request(O + "/api/billing/stripe", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex")}` } }), env(), { waitUntil() {} }, { fetch: w.fetch, nowS: () => w.now }); }
    console.log = log;
    ok((await plan(w)).state === "trial" && Object.keys(w.subs).length === 1, `5b ...and the person never comes back: ${how} finds it`, await plan(w));
  }
  // two tabs press Pay at the same moment
  await wipe(); const w = world(), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); const b = await call(w, "return", { session: s });
  const r = await Promise.all([1, 2, 3].map(() => call(w, "pay", { session: s, quote: b.quote.id })));
  ok(r.some((x) => x.state === "ok") && r.every((x) => x.state === "ok" || x.status === 503) && Object.keys(w.subs).length === 1 && (await all("SELECT id FROM billing_ends")).length === 0, "5c three tabs press Pay at once: one subscription, one payment, and who came second may ask again", r);
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).state === "ok" && Object.keys(w.subs).length === 1, "5c ...and it is the same one");
}
{
  // one tab's Pay is held up at one of its requests, whichever that is, while something else happens
  const held = async (k, meanwhile) => {
    await wipe(); const w = world(), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); const b = await call(w, "return", { session: s });
    let n = 0, go, there; const at = new Promise((f) => { there = f; });
    w.wait = async (m, p) => { if (n++ === k) await new Promise((f) => { go = f; there(m + " " + p); }); };
    const pay = () => call(w, "pay", { session: s, quote: b.quote.id }), first = pay(), where = await Promise.race([at, first.then(() => null)]);
    if (where === null) return null;
    const other = await meanwhile(w, pay); go();
    return { w, where, other, first: await first };
  };
  let k = 0;
  for (let h; (h = await held(k, async (w, pay) => { w.waits = 0; return [await pay(), await call(w, "return", { session: Object.keys(w.sessions)[0] }), await call(w, "drop"), await call(w, "checkout")]; })); k++)
    ok(h.other.every((x) => x.status === 409 && x.code === "busy" && x.retry_after_s === 90) && h.first.state === "ok" && Object.keys(h.w.subs).length === 1 && Object.values(h.w.invoices).length === 1 && (await all("SELECT id FROM billing_ends")).length === 0 && (await all("SELECT * FROM billing_turns")).length === 0, `5d held up at ${h.where} (${k}): another tab can't pay, begin again or drop it meanwhile; one subscription, one payment`, [h.other, h.first, Object.keys(h.w.subs)]);
  ok(k >= 8, "5d ...at each of its requests", k);
  let shut = 0;
  for (k = 0; ; k++) {
    const h = await held(k, () => db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(A).run());
    if (!h || h.where === "POST subscriptions") break;
    shut++; ok(h.first.code === "blocked" && begun(h.w) === 0, `5e held up at ${h.where} (${k}) while the account is shut out: nothing is taken`, h.first);
  }
  ok(shut >= 6, "5e ...at each request before the payment", shut);
  // an earlier page, still there in another tab, with another card
  await wipe(); const w = world(), s1 = pageOf(await call(w, "checkout", { country: "US" })); w.save(s1); const b1 = await call(w, "return", { session: s1 });
  await call(w, "drop"); w.now += 1; const s2 = pageOf(await call(w, "checkout", { country: "US" })); w.save(s2, { ...w.saves, fingerprint: "cardB" }); const b2 = await call(w, "return", { session: s2 });
  const l = await Promise.all([call(w, "pay", { session: s1, quote: b1.quote.id }), call(w, "pay", { session: s2, quote: b2.quote.id })]);
  ok(l[0].code === "no_page" && l[1].state === "ok" && Object.keys(w.subs).length === 1, "5f an earlier page doesn't pay beside the last one", l);
}
// ---- 5s: what Stripe took isn't what was agreed to
for (const what of ["another amount", "another card", "another amount, and the bank asks"]) {
  await wipe(); const w = world({ bank: what.endsWith("asks") ? "asks" : "yes" }), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s });
  w.wait = async (m, p) => { if (m === "POST" && p === "subscriptions") { if (what === "another card") { w.ways.pm_other = { fingerprint: "cardOther", country: "US", land: "US" }; Object.values(w.customers)[0].way = "pm_other"; } else w.tax = 0.2; } };
  say.length = 0; const p = await call(w, "pay", { session: s, quote: b.quote.id }), l = await all("SELECT id, how, why FROM billing_ends"); w.wait = null; w.tax = 0.1;
  ok(p.code === "changed" && l.length === 0 && ["canceled", "incomplete_expired"].includes(Object.values(w.subs)[0].status) && (await plan(w)).state === "none" && say.some((x) => x.includes("billing_not_as_agreed")), `5s ${what}: no plan by it, it ends, and a person is told`, [p, l, say]);
  console.log = () => {}; await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now + 60 }); console.log = log; w.now += 120;
  ok(Object.values(w.subs)[0].status === (what.endsWith("asks") ? "incomplete_expired" : "canceled") && (what.endsWith("asks") || (await all("SELECT cents FROM billing_owed"))[0]?.cents > 0), `5s ${what}: ended at Stripe, and what was taken is owed back`, await all("SELECT * FROM billing_owed"));
  w.bank = "yes"; const c = await call(w, "return", { session: s }), q = await call(w, "pay", { session: s, quote: c.quote?.id }); ok(q.state === "ok" && begun(w) === 2 && (await plan(w)).state !== "none", `5s ${what}: asked again and agreed, it is bought`, [c, q]);
}
// ---- 5z: the first payment didn't go through, and the person drops it: the page that is still open in another tab takes nothing
for (const bank of ["no", "asks"]) for (const lost of [null, "before", "after"]) {
  await wipe(); const w = world({ bank }), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s }), p = await call(w, "pay", { session: s, quote: b.quote.id }), name = `5z ${bank === "no" ? "the bank said no" : "the bank has a question"}, and it is dropped${lost ? `, and ending it at Stripe fails (${lost} Stripe did it)` : ""}`;
  let n = 0; if (lost) { w.wait = async (m) => { if (lost === "before" && m === "DELETE" && n++ === 0) throw new TypeError("cut off"); }; if (lost === "after") w.lose = (m) => m === "DELETE" && n++ === 0; }
  const d = await call(w, "drop"); w.wait = w.lose = null; w.bank = "yes"; w.now += lost ? 181 : 2;
  const again = await call(w, "pay", { session: s, quote: b.quote.id }), back = await call(w, "return", { session: s });
  ok(p.url && d.status === (lost ? 503 : 200) && again.code === "no_page" && back.code === "no_page" && begun(w) === 1 && !Object.values(w.invoices).some((i) => i.charge?.amount_captured > 0), name + ": the old page takes nothing any more", [p, d, again, back, w.invoices]);
  const e = await call(w, "drop"); w.now += 61; ok(e.state === "none" && Object.values(w.subs)[0].status === "incomplete_expired" && (await plan(w)).may_buy === true, name + ": pressed again it is over", [e, w.subs, await plan(w)]);
  const t = pageOf(await call(w, "checkout")); w.save(t); const c = await call(w, "return", { session: t }), q = await call(w, "pay", { session: t, quote: c.quote?.id }); ok(q.state === "ok" && begun(w) === 2, name + ": and with a new page it is bought", [c, q]);
}
// ---- 5za: it was begun, and Stripe's answer never came; then it is dropped, at once or once more after that failed somewhere
for (const bank of ["no", "asks", "yes"]) for (let k = -1, on = true; on; k++) {
  const [w, s, quote] = await ready({ bank }); w.lose = (m, x) => m === "POST" && x === "subscriptions"; const p = await call(w, "pay", { session: s, quote }), soon = await call(w, "drop"); w.lose = null; w.now += 181;
  let n = 0, where = null; w.wait = async (m, x) => { if (n++ === k) { where = m + " " + x; throw new TypeError("cut off"); } }; const first = await call(w, "drop"); w.wait = null; w.now += 181; if (k >= 0 && where === null) { on = false; ok(k >= 5, `5za ...bank "${bank}", at each request of it`, k); break; }
  const last = k < 0 ? first : await call(w, "drop"), name = `5za begun with bank "${bank}" and Stripe's answer lost, then dropped${k < 0 ? "" : ` (${k}: cut off at ${where}, and again)`}`; w.bank = "yes";
  const old = await call(w, "pay", { session: s, quote }), sub = Object.values(w.subs)[0], now = (w.now += 61, await plan(w));
  if (bank === "yes") ok(p.status === 503 && soon.code === "busy" && last.state === "ok" && took(w) === 1 && begun(w) === 1 && sub.status === "trialing" && now.state === "trial", name + ": it was paid, so it is a plan, once", [last, old, sub.status, now]);
  else { const c = await call(w, "checkout"); ok(p.status === 503 && soon.code === "busy" && last.state === "none" && old.code === "no_page" && took(w) === 0 && begun(w) === 1 && sub.status === "incomplete_expired" && !!c.url && pageOf(c) !== s, name + ": nothing is taken, it ends, and a new page opens", [last, old, sub.status, c]); }
}
// ---- 5zb: Stripe does it only after it was dropped, or it is over without /drop
// a request to begin one goes out and isn't carried out; what it was, to carry it out later
const held = async (w, s, quote) => { let form = null; w.wait = async (m, x) => { if (m === "POST" && x === "subscriptions") { form = w.sent.at(-1); throw new TypeError("cut off"); } }; const p = await call(w, "pay", { session: s, quote }); w.wait = null; return [() => w.fetch("https://api.stripe.com/v1/subscriptions", { method: "POST", body: form[1], headers: { "idempotency-key": form[2] } }), p]; };
const way = (w) => Object.values(w.customers)[0].way ?? null;
for (const then of ["no other card", "another card there", "another card there, agreed to and paid"]) for (const fails of [null, 0, 1]) {
  const [w, s, quote] = await ready(), [late] = await held(w, s, quote); w.now += 181; let n = 0, first = null;
  if (fails !== null) { w.wait = async (m, x) => { if (m === "POST" && /^customers\/cus_[^/]*$/.test(x) && n++ === fails) throw new TypeError("cut off"); }; first = await call(w, "drop"); w.wait = null; w.now += 181; }
  const d = await call(w, "drop"), paid = then.endsWith("paid"); w.saves = { fingerprint: "cardB", country: "US", land: "US" };
  if (then !== "no other card") { const t = pageOf(await call(w, "checkout")); w.save(t); const c = await call(w, "return", { session: t }); if (paid) await call(w, "pay", { session: t, quote: c.quote.id }); }
  const r = await late(); await daily(w); w.now += 61;
  ok((fails === null || first.status === 503) && (then !== "no other card" || way(w) === null) && d.state === "none" && r.status === 400 && took(w) === (paid ? 1 : 0) && Object.keys(w.subs).length === (paid ? 1 : 0) && (await plan(w)).state === (paid ? "trial" : "none") && (await all("SELECT * FROM billing_owed")).length === 0, `5zb dropped${fails === null ? "" : `, which failed once at its ${fails ? "taking the card off" : "calling the request back"}`}, ${then}, and then Stripe comes to the old request: it is refused, and nothing is charged by it`, [first, d, r.status, w.invoices, await plan(w)]);
}
{
  // a plan that goes on: nothing of its customer's is touched
  const [w, s, quote] = await ready(); await call(w, "pay", { session: s, quote }); const did = () => w.sent.filter((x) => !x[0].endsWith("/expire")).length, n = did(), way = Object.values(w.customers)[0].way, d = await call(w, "drop");
  ok(d.state === "ok" && did() === n && Object.values(w.customers)[0].way === way && (await plan(w)).state === "trial", "5zb a plan that runs: /drop changes nothing at Stripe, and its card stays", [d, w.sent]);
}
// (and should Stripe carry it out all the same)
for (const how of ["the message", "the daily run", "the next page"]) for (const [bank, card] of [["yes", "another"], ["asks", "another"], ["yes", "no"]]) for (const bare of card === "no" ? ["refused", "unpaid"] : [null]) {
  const [w, s, quote] = await ready({ bank, bare }), [late] = await held(w, s, quote); w.now += 181;
  const d = await call(w, "drop"), off = way(w), at = w.now; w.now += 5; if (card === "another") { const t = pageOf(await call(w, "checkout")); w.save(t); await call(w, "return", { session: t }); }
  w.once = {}; w.now += 5; await late(); const id = Object.keys(w.subs)[0], paid = w.now; w.now += 60; say.length = 0;
  const name = `5zb Stripe begins it only after it was dropped, bank "${bank}", ${card} card there${bare ? ` (${bare})` : ""}, found by ${how}`;
  if (how === "the message") { if (id) await sent(w, "customer.subscription.created", id); } else if (how === "the next page") { await call(w, "checkout"); await Promise.all(w.later.splice(0)); } else await daily(w);
  const owed = await all("SELECT cents, settled_at FROM billing_owed"), rows = await all("SELECT * FROM billing_late"), n = card === "another" && bank === "yes" ? 1 : 0; w.now += 61;
  ok(off === null && d.state === "none" && (bare === "refused" ? !id : ["canceled", "incomplete_expired"].includes(w.subs[id].status)) && (await plan(w)).may_buy === true && !["trial", "plan"].includes((await plan(w)).state) && took(w) === n && owed.length === n, name + `: no plan by it, it ends at once, and ${n ? "what was taken is owed back" : "nothing is taken"}`, [off, d, id && w.subs[id].status, await plan(w), owed]);
  ok(rows.length === n && (n === 0 || (rows[0].account_id === A && rows[0].cents === owed[0].cents && rows[0].cancelled_at === at && rows[0].paid_at === paid && rows[0].us_at === null && rows[0].buyer_at === null)), name + ": the day of the cancellation, that of the payment and the amount are written down once, for us and the buyer", rows);
  if (n) {
    const charge = rows[0].charge_id; await daily(w); await sent(w, "customer.subscription.deleted", id); ok((await all("SELECT * FROM billing_late")).length === 1 && (how === "the daily run" || say.some((x) => x.includes("billing_charged_after_cancel"))) && !say.some((x) => x.includes(charge) || x.includes(A)), name + ": told again it is still one, and the log names nobody", say);
    await LATE.told(db, charge, "us", w.now); ok((await LATE.untold(db, "us")).length === 0 && (await LATE.untold(db, "buyer")).length === 1, name + ": each of the two stays open by itself"); await LATE.told(db, charge, "buyer", w.now); ok((await LATE.untold(db, "buyer")).length === 0, name + ": ...until both were told");
    // every day again until it is back at Stripe, though both were told; and it goes back once, by its own number, whoever presses
    const day = async () => { say.length = 0; console.log = (x) => say.push(x); try { await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => (w.now += DAY) }); } finally { console.log = log; } return say.filter((x) => x.includes("billing_charged_after_cancel")).join(); };
    if (how === "the message") {
      const d1 = await day(), d2 = await day(), p = (await R.paymentsOf(desk(w), A)).filter((x) => x.left > 0), g = await Promise.all([BY, "c".repeat(64)].map((by) => R.giveBack(desk(w), A, p[0].id, by, "other"))), d3 = await day();
      ok(d1.includes('"not_back":1') && d2.includes('"not_back":1') && p.length === 1 && g.every((x) => x === "done" || x === "asked") && w.refunds.length === 1 && w.refunds[0].charge === charge && w.refunds[0].amount === rows[0].cents && d3 === "", name + ": we are told every day until it is given back, whole and once, also where two press", [d1, d2, p, g, w.refunds, d3]);
    }
  }
}
// ...and where Stripe carries the old request out just before that, it says so, and the subscription is found and ended
{
  const [w, s, quote] = await ready({ bank: "asks" }), [late] = await held(w, s, quote); w.now += 181; let n = 0; const to = w.fetch; w.fetch = async (u, i) => { if (i.method === "POST" && i.headers["idempotency-key"] && u.includes("/customers/") && n++ === 0) await late(); return to(u, i); };
  const r = await call(w, "drop"); w.fetch = to; await daily(w); const subs = Object.values(w.subs);
  ok(n === 1 && r.state === "none" && subs.length === 1 && subs[0].status === "incomplete_expired" && took(w) === 0 && (await all("SELECT name FROM billing_agreed WHERE name IS NOT NULL")).length === 0, "5zb it was carried out just before it is called back: Stripe says that the name is used, and what began is ended", [n, r, subs.map((x) => x.status)]);
}
// ...and only Stripe's own word says that a name is used: another refusal of that request says nothing about the purchase
for (const [what, body] of [["another type", '{"error":{"type":"invalid_request_error"}}'], ["no type", '{"error":{}}'], ["no JSON", "<html>"], ["nothing", ""], ["a very long one", " ".repeat(70000) + '{"error":{"type":"idempotency_error"}}']]) {
  const [w, s, quote] = await ready(), [late] = await held(w, s, quote); w.now += 181; let n = 0; w.refuses = (m, p, name) => (m === "POST" && /^customers\/[^/]+$/.test(p) && name ? (n++, new Response(body, { status: 400 })) : null);
  const r = await call(w, "drop"), kept = (await all("SELECT name FROM billing_agreed WHERE name IS NOT NULL")).length; w.refuses = null; w.now += 181; const again = await call(w, "drop"), then = await late(); await daily(w);
  ok(n === 1 && r.status === 503 && kept === 1 && again.state === "none" && then.status === 400 && took(w) === 0 && Object.keys(w.subs).length === 0, `5zb calling it back is refused, with ${what}: /drop says that it didn't work, and the next try does it`, [n, r, kept, again, then.status]);
}
// ...and an answer that doesn't say whether a card is there isn't taken for "none"
for (const [silent, keeps, good] of [[["POST"], false, true], [["POST"], true, false], [["GET"], true, false], [["GET", "POST"], true, false]]) {
  const [w, s, quote] = await ready({ bank: "asks" }); await call(w, "pay", { session: s, quote }); w.silent = silent; w.keeps = keeps; w.now += 30;
  const r = await call(w, "drop"), left = way(w); w.silent = null; w.keeps = false; w.now += 200; const again = await call(w, "drop");
  ok((good ? r.state === "none" && left === null : r.status === 503 && left !== null) && again.state === "none" && way(w) === null, `5zb Stripe's answer to a ${silent.join(" and a ")} doesn't say whether a card is there, and it ${keeps ? "is: that is no success, and the next try takes it off" : "isn't: asked again, and done"}`, [r, left, again, way(w)]);
}
// ...and bought anew before that, with another card: both are charged, the new plan stays, and whoever finds the old one says the same
for (const how of ["the message", "the daily run", "the next page"]) {
  const [w, s, quote] = await ready(), [late] = await held(w, s, quote); w.now += 181; await call(w, "drop"); const at = w.now; w.now += 5;
  w.saves = { fingerprint: "cardB", country: "US", land: "US" }; const t = pageOf(await call(w, "checkout")); w.save(t); const c = await call(w, "return", { session: t }); await call(w, "pay", { session: t, quote: c.quote.id }); const [good] = Object.keys(w.subs);
  w.once = {}; w.now += 5; await late(); const id = Object.keys(w.subs).find((x) => x !== good), paid = w.now; w.now += 60;
  if (how === "the message") await sent(w, "customer.subscription.created", id); else if (how === "the next page") await call(w, "checkout"); else await daily(w);
  w.now += DAY; await daily(w); const owed = await all("SELECT why FROM billing_owed"), rows = await all("SELECT cancelled_at, paid_at FROM billing_late");
  ok(took(w) === 2 && w.subs[id].status === "canceled" && w.subs[good].status === "trialing" && (await plan(w)).state === "trial" && owed.map((x) => x.why).join() === "not begun" && JSON.stringify(rows) === JSON.stringify([{ cancelled_at: at, paid_at: paid }]), `5zb bought anew meanwhile, and ${how} finds the old one first: the new plan stays, the old one is owed back, and both are to be told, once`, [w.subs[id].status, owed, rows]);
}
{
  // the bank says yes at the very moment of the cancellation
  const [w, s, quote] = await ready({ bank: "asks" }); await call(w, "pay", { session: s, quote }); w.now += 30; const at = w.now, inv = Object.values(w.invoices)[0], sub = Object.values(w.subs)[0];
  w.wait = async (m) => { if (m === "DELETE") { w.wait = null; w.now += 1; inv.status = "paid"; inv.amount_remaining = 0; inv.charge = { object: "charge", id: "ch_last", livemode: false, customer: sub.customer, status: "succeeded", captured: true, currency: "usd", created: w.now, amount_captured: 550, amount_refunded: 0, disputed: false, review: null, payment_method_details: { type: "card", card: { fingerprint: "cardA", country: "US" } } }; } };
  const d = await call(w, "drop"); await Promise.all(w.later.splice(0)); const rows = await all("SELECT * FROM billing_late");
  ok(d.state === "none" && (await all("SELECT cents FROM billing_owed"))[0]?.cents === 550 && rows.length === 1 && rows[0].cancelled_at === at && rows[0].paid_at === at + 1 && way(w) === null, "5zb the bank says yes just as it is dropped: owed back, and written down for us and the buyer", [d, rows, await all("SELECT * FROM billing_owed")]);
}
// begun, not paid, and over without /drop: ended at Stripe, by itself or on its page
for (const bank of ["no", "asks"]) {
  const [w, s, quote] = await ready({ bank }); await call(w, "pay", { session: s, quote }); const [id] = Object.keys(w.subs); w.subs[id].status = "incomplete_expired"; await sent(w, "customer.subscription.deleted", id); w.bank = "yes"; w.now += 2;
  const old = await call(w, "pay", { session: s, quote }), c = await call(w, "checkout"); ok(old.code === "no_page" && took(w) === 0 && begun(w) === 1 && !!c.url && pageOf(c) !== s, `5zc bank "${bank}", and it ended at Stripe: the old page takes nothing, and a new one opens`, [old, c]);
}
{
  // a second one that turns up beside a plan, and no message of it: the daily run finds it
  const [w, s, quote] = await ready(); await call(w, "pay", { session: s, quote }); const [id] = Object.keys(w.subs); w.subs.sub_two = { ...structuredClone(w.subs[id]), id: "sub_two" }; w.now += 60; await daily(w); await daily(w);
  ok(w.subs.sub_two.status === "canceled" && w.subs[id].status === "trialing" && (await plan(w)).state === "trial", "5zd a second subscription beside a plan, of which no message came: the daily run ends it", [w.subs.sub_two.status, w.subs[id].status]);
}
for (const body of ["", "{", "[]", "null", "<html>"]) {
  const [w, s, quote] = await ready(), real = w.fetch; let n = 0; w.fetch = async (u, i) => { const r = await real(u, i); return i.method === "POST" && u.endsWith("/subscriptions") && n++ === 0 ? new Response(body, { status: 200 }) : r; };
  const p = await call(w, "pay", { session: s, quote }), soon = await call(w, "pay", { session: s, quote }); w.now += 181; const q = await call(w, "pay", { session: s, quote });
  ok(p.status === 503 && soon.code === "busy" && soon.retry_after_s === 180 && q.state === "ok" && begun(w) === 1 && took(w) === 1, `5ze Stripe's answer is ${JSON.stringify(body)}: nobody knows what was done, so nothing else begins for three minutes`, [p, soon, q]);
}
// ---- 5r: the account is closed, or shut out, just as it is paid
for (const how of ["closed", "shut out"]) {
  let k = 0, stopped = 0;
  for (; ; k++) {
    await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s }); let n = 0, where = null, sent = 0;
    w.wait = async (m, p) => { if (n++ === k) { where = m + " " + p; sent = w.sent.length; await (how === "closed" ? close(A, w.now) : db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(A).run()); } };
    const p = await call(w, "pay", { session: s, quote: b.quote.id }); w.wait = null; if (where === null || where === "POST subscriptions") break;
    const kept = JSON.stringify(await Promise.all(["billing_agreed", ...(how === "closed" ? ["billing_accounts", "billing_checkouts", "billing_vat", "billing_turns", "billing_asks"] : [])].map((t) => all("SELECT * FROM " + t))));
    stopped++; ok(p.code === "blocked" && begun(w) === 0 && w.sent.length === sent && !kept.includes(A), `5r ${how} at ${where} (${k}): nothing is taken, nothing more is changed at Stripe, and nothing of it is written down`, [p, w.sent.slice(sent)]);
  }
  ok(stopped >= 8, `5r ...${how} at each request before the payment`, stopped);
}
// ---- 5t: two pages, two cards: what is held up of the first never comes under what the second pays
{
  const UK = { fingerprint: "cardUK", country: "CA", land: "CA" }, DE = { fingerprint: "cardDE", country: "DE", land: "DE" };
  // A's request stops at its k-th change or question at Stripe; `cut`: its answer never comes.  Then the other tab begins again
  const two = async (what, k, late, cut) => {
    // (cut: "before" Stripe has it, or "after" it did it)
    await wipe(); const w = world({ saves: UK }), a = pageOf(await call(w, "checkout")); w.save(a); const qa = what === "pay" ? await call(w, "return", { session: a }) : null;
    let n = 0, go, there, where = null; const at = new Promise((f) => { there = f; });
    w.wait = async (m, p) => { if (n++ === k) { where = m + " " + p; await new Promise((f) => { go = f; there(); }); if (cut === "before") throw new TypeError("cut off"); if (cut) w.torn = () => { w.torn = null; return true; }; } };
    const first = call(w, what, { session: a, quote: qa?.quote.id }); await Promise.race([at, first]);
    if (where === null) return null;
    w.waits = 0; const early = [await call(w, "drop"), await call(w, "checkout")].map((x) => x.code).join();
    // (the turn of the first is over by the clock, or it has come to its end)
    if (late) w.now += 91; else { go(); await first; w.now += cut ? 181 : 1; }
    const wasPaid = Object.keys(w.subs).length > 0; w.waits = 5000; w.saves = DE;
    if (wasPaid && late) { go(); await first; }
    if (wasPaid) return { where, early, paid: (await call(w, "checkout")).code, w, first: await first };
    // (Stripe is at that very request: whether it can still be stopped isn't known, and /drop says so)
    if ((await call(w, "drop")).status === 503) { go(); await first; w.now += 181; const again = await call(w, "drop"); await daily(w); return { where, early, w, undone: again }; }
    w.now += 1; const b = pageOf(await call(w, "checkout")); w.save(b);
    const qb = await call(w, "return", { session: b, vat: "DE123456789" }), n0 = w.sent.length;
    if (late) { go(); await first; }
    const wrote = w.sent.slice(n0).length, pb = await call(w, "pay", { session: b, quote: qb.quote?.id });
    return { where, early, w, qb, pb, wrote, first: await first };
  };
  for (const what of ["return", "pay"]) for (const [late, cut] of [[false, null], [false, "before"], [false, "after"], [true, null]]) {
    let k = 0;
    for (let h; (h = await two(what, k, late, cut)); k++) {
      const { w } = h, name = `5t ${what} of the first page held up at ${h.where} (${k}), ${late ? "until its turn was over" : cut ? `and its answer never came (${cut} Stripe did it)` : "for a moment"}`;
      ok(h.early === "busy,busy", name + ": nobody else has a turn meanwhile", h.early);
      if (h.undone) { ok(late && h.where === "POST subscriptions" && h.undone.state === "none" && Object.values(w.subs).every((x) => x.status === "canceled") && took(w) === 1 && (await all("SELECT cents FROM billing_owed")).length === 1, name + ": dropped meanwhile, it gives no plan, ends, and what was taken is owed back", [h.undone, w.subs]); continue; }
      if (h.paid) { ok(h.paid === "has_plan" && Object.keys(w.subs).length === 1 && Object.values(w.invoices).length === 1, name + ": it is paid, once, and no second plan can be bought", [h.paid, h.first]); continue; }
      // (what Stripe had been sent already, and does later than any turn lasts, can't be taken back: only that one)
      if (late && !h.where.startsWith("GET")) { ok(h.wrote === 0, name + ": after that it changes nothing more", w.sent.slice(-3)); continue; }
      const card = w.ways[w.customers[Object.values(w.subs)[0]?.customer]?.way], paid = Object.values(w.invoices).map((i) => i.charge?.amount_captured).join();
      ok(h.pb.state === "ok" && h.qb.quote.today.cents === 500 && Object.keys(w.subs).length === 1 && paid === "500" && card === DE && w.vats.map((v) => v.value).join() === "DE123456789" && h.wrote === 0, name + ": the second is paid once, from its own card, with its own number, as it was shown", [h.pb, paid, card, w.vats, h.first]);
    }
    ok(k >= (what === "pay" ? 8 : 4), `5t ...at each request of ${what}`, k);
  }
}
{
  // dropped with a card there, and no other page yet: nothing can be paid with it
  await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s });
  const d = await call(w, "drop"), p = await call(w, "pay", { session: s, quote: b.quote.id }), r = await call(w, "return", { session: s });
  ok(d.state === "none" && p.code === "no_page" && r.code === "no_page" && begun(w) === 0, "5u dropped: the old page can't be paid with", [p, r]);
  await wipe(); const v = world(), t = pageOf(await call(v, "checkout")); v.save(t); const c = await call(v, "return", { session: t }); v.now += 7200;
  await call(v, "drop"); ok((await call(v, "pay", { session: t, quote: c.quote.id })).code === "no_page" && begun(v) === 0, "5u ...nor one that is older than its hour");
  await wipe(); const u = world(); await buys(u); const mine = Object.keys(u.sessions)[0]; await call(u, "drop"); ok((await call(u, "return", { session: mine })).state === "ok" && (await plan(u)).state === "trial", "5u ...once it is paid there's nothing to drop, and the page says so");
}
{
  // a yes to other words is another yes
  await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s });
  await db.prepare("INSERT INTO billing_agreed (account_id, quote, words, shown, at, last_at) VALUES (?1, ?2, '0', '{}', 5, 5)").bind(A, b.quote.id).run(); await call(w, "pay", { session: s, quote: b.quote.id });
  ok((await all("SELECT words FROM billing_agreed ORDER BY words")).map((x) => x.words).join() === "0,1", "5v the words were others when it was tried first: both are kept");
}
{
  // Stripe does a request to begin long after we had given it up, and another one was paid since: told of it, it ends there
  await wipe(); const w = world(); await buys(w); const [id] = Object.keys(w.subs), first = w.subs[id]; const late = structuredClone(first); late.id = "sub_late"; w.subs.sub_late = late;
  const body = JSON.stringify({ object: "event", id: "evt_9", livemode: false, type: "customer.subscription.created", data: { object: { object: "subscription", id: "sub_late", customer: first.customer } } });
  const tell = () => W.handleBilling(new Request(O + "/api/billing/stripe", { method: "POST", body, headers: { "stripe-signature": `t=${w.now},v1=${createHmac("sha256", SECRET).update(`${w.now}.${body}`).digest("hex")}` } }), env(), { waitUntil() {} }, { fetch: w.fetch, nowS: () => w.now });
  console.log = () => {}; const st = (await tell()).status, l = await all("SELECT id, how FROM billing_ends"); await tell(); await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now + 60 }); console.log = log;
  ok(st === 200 && l.map((x) => x.id + x.how).join() === "sub_latenow" && w.subs.sub_late.status === "canceled" && first.status === "trialing" && (await plan(w)).state === "trial", "5w a second subscription that turns up late: it ends, and the first goes on", [st, l, w.subs.sub_late.status]);
}
{
  // the first page's request goes on while the second has its turn: it changes nothing under it
  await wipe(); const w = world(), a = pageOf(await call(w, "checkout")); w.save(a); let go, there; const at = new Promise((f) => { there = f; });
  w.wait = async (m, p) => { if (m === "GET" && p.endsWith("/tax_ids")) { w.wait = null; await new Promise((f) => { go = f; there(); }); } };
  const first = call(w, "return", { session: a }); await at; w.now += 91; await call(w, "drop"); w.now += 1; w.saves = { fingerprint: "cardB", country: "US", land: "US" }; const b = pageOf(await call(w, "checkout")); w.save(b);
  const old = w.sessions[a], way = JSON.stringify(old).match(/pm_[A-Za-z0-9_]+/)[0]; let late;
  w.wait = async () => { w.wait = null; go(); late = await first; };
  const r = await call(w, "return", { session: b });
  ok(late.status === 503 && r.state === "confirm" && !w.sent.some((x) => x[1].includes(way)), "5x in somebody else's turn a request that was held up changes nothing", [late, r, way, w.sent]);
}
{
  // yes to one amount, then to another, then to the first again: the last yes counts
  await wipe(); const w = world(), s = pageOf(await call(w, "checkout")); w.save(s); const b = await call(w, "return", { session: s });
  const yes = (quote, cents, at) => db.prepare("INSERT INTO billing_agreed (account_id, quote, words, shown, at, last_at) VALUES (?1, ?2, '1', ?3, ?4, ?4)").bind(A, quote, JSON.stringify({ today: { cents }, card: null }), at).run();
  await yes(b.quote.id, b.quote.today.cents, w.now - 9); await yes("e".repeat(32), 1, w.now - 5);
  const p = await call(w, "pay", { session: s, quote: b.quote.id }); ok(p.state === "ok" && (await plan(w)).state === "trial", "5y the last yes is the one that counts", p);
}
// ---- 6: card, receipts, cancel, and on after all
{
  await wipe(); const w = world();
  ok((await call(w, "manage", { what: "card" })).code === "no_plan", "6a no plan: nothing to manage");
  const s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); await call(w, "pay", { session: s, quote: (await call(w, "return", { session: s })).quote.id });
  const off = { e: env({ PLANS_SOLD: "no" }) }, sub = Object.values(w.subs)[0];
  for (const [what, to] of [["card", "payment_method_update"], ["cancel", "subscription_cancel"], ["receipts", "home"]]) ok((await call(w, "manage", { what }, off)).url === "https://billing.stripe.com/p/" + to, `6b ${what}: Stripe's page, also when nothing is on sale any more`);
  ok((await call(w, "manage", { what: "all" })).status === 400 && (await call(w, "manage", { what: "card" }, { who: B })).code === "no_plan", "6b nothing else, and nobody else's");
  w.ways[w.customers[sub.customer].way] = { ...w.ways[w.customers[sub.customer].way], last4: "1881" };
  ok((await plan(w)).card.last4 === "1881" && !w.sent.some((x) => x[0] === "subscriptions" && /default_payment_method/.test(x[1])), "6b another card, given on Stripe's page: that one is charged, and shown", await plan(w));
  sub.cancel_at_period_end = true; sub.cancel_at = sub.current_period_end; w.now += 61;
  ok((await plan(w)).state === "cancelled" && (await call(w, "manage", { what: "keep" }, off)).state === "ok" && sub.cancel_at === null && (await plan(w)).state === "trial", "6c cancelled, and on after all", await plan(w));
}
// ---- 7: a payment is given back, by an admin
const rows = () => all("SELECT state, cents, why, account_id FROM billing_refunds ORDER BY at, id");
{
  for (const [what, o] of [["no key", { STRIPE_REFUND_KEY: undefined }], ["the site's own", { STRIPE_REFUND_KEY: KEY }], ["one of the other mode", { STRIPE_REFUND_KEY: RKEY.replace("test", "live") }], ["payments are off", { STRIPE_KEY: undefined }]]) ok(desk(world(), o) === null, `7a ${what}: nothing can be given back`);
  await wipe(); const w = world(); await buys(w); const [p] = await R.paymentsOf(desk(w), A);
  ok(p.cents === 550 && p.left === 550 && p.first && p.back === null && !p.disputed && !/ch_|cus_|sub_/.test(JSON.stringify(p)), "7b what the account has paid, without an id of Stripe's", p);
  ok((await R.giveBack(desk(w), A, "0".repeat(32), BY, "asked for")) === "no_payment" && (await R.giveBack(desk(w), B, p.id, BY, "asked for")) === "no_payment" && w.refunds.length === 0, "7b one that isn't there, or is another's: nothing");
  const r = await Promise.all([1, 2, 3].map(() => R.giveBack(desk(w), A, p.id, BY, "asked for")));
  ok(r.includes("done") && r.every((x) => x === "done" || x === "asked") && (await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done" && w.refunds.length === 1 && JSON.stringify(await rows()) === JSON.stringify([{ state: "done", cents: 550, why: "asked for", account_id: A }]), "7c pressed three times at once: given back once, and written down", [r, w.refunds, await rows()]);
  ok(w.keys.every((k) => k === "Bearer " + RKEY) && !w.sent.some((x) => x[0] === "refunds" && /amount/.test(x[1])), "7c with the key that is for it alone, and always all of it", w.keys);
  ok((await all("SELECT id FROM billing_ends")).length === 1 && (await all("SELECT id FROM grants WHERE revoked_at IS NULL")).length === 0, "7d the first payment: its plan ends at once");
  const [q] = await R.paymentsOf(desk(w), A); ok(q.left === 0 && q.back.state === "done" && (await R.giveBack(desk(w), A, p.id, BY, "other")) === "done" && w.refunds.length === 1, "7d ...and asked again: it is done", q);
}
// pressed again while the first request is still at Stripe
{
  await wipe(); const w = world(); await buys(w); const [p] = await R.paymentsOf(desk(w), A), ask = () => R.giveBack(desk(w), A, p.id, BY, "asked for");
  let go, there; const at = new Promise((f) => { there = f; });
  w.wait = async (m, x) => { if (m === "POST" && x === "refunds" && !go) await new Promise((f) => { go = f; there(); }); };
  const first = ask(); await at; const second = await ask(); go();
  ok(second === "asked" && (await first) === "done" && (await rows()).map((x) => x.state).join() === "done" && (await ask()) === "done" && w.refunds.length === 1, "7c pressed again while the first is still at Stripe: not known yet, then done, and written down so", [second, await first, await rows()]);
}
// Stripe's answer is lost, late, or no
{
  await wipe(); let w = world(); await buys(w); let [p] = await R.paymentsOf(desk(w), A), lost = 0;
  w.lose = (m, x) => m === "POST" && x === "refunds" && lost++ === 0;
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "asked" && (await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done" && w.refunds.length === 1, "7e the answer is lost: \"asked\", and asked again it is the same one", w.refunds);
  // ...and a day later: only read, as Stripe may have forgotten the name
  await wipe(); w = world(); await buys(w); [p] = await R.paymentsOf(desk(w), A); w.lose = (m, x) => x === "refunds"; await R.giveBack(desk(w), A, p.id, BY, "asked for"); w.lose = null; w.now += DAY; w.once = {};
  const n = w.sent.length; ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done" && w.refunds.length === 1 && w.sent.slice(n).every((x) => x[0] !== "refunds"), "7e a day later: found, and not sent again", w.sent.slice(n));
  await wipe(); w = world(); await buys(w); [p] = await R.paymentsOf(desk(w), A); w.how = "pending";
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "pending", "7f the bank takes its time"); w.refunds[0].status = "succeeded"; ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done" && w.refunds.length === 1, "7f ...and is through");
  await wipe(); w = world(); await buys(w); [p] = await R.paymentsOf(desk(w), A); w.refuse = true;
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "failed", "7g Stripe says no"); w.refuse = false; ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done" && (await rows()).map((x) => x.state).sort().join() === "done,failed", "7g ...and a person asks anew");
  await wipe(); w = world(); await buys(w); [p] = await R.paymentsOf(desk(w), A); const c = Object.values(w.invoices)[0].charge; c.disputed = true;
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "disputed", "7h its bank may take it back: not given back as well"); c.disputed = false; c.amount_refunded = 550;
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "nothing_left" && (await rows()).length === 0, "7h given back at Stripe already: nothing is left");
}
// how much in a day; what is owed; a closed account
{
  await wipe(); const w = world(); await buys(w); const [p] = await R.paymentsOf(desk(w), A);
  const put = (n, cents) => db.batch(Array.from({ length: n }, (_, i) => db.prepare("INSERT INTO billing_refunds (id, charge_id, customer_id, account_id, cents, why, by_hash, at) VALUES (?1, ?2, 'cus_o', 'o', ?3, 'other', ?4, ?5)").bind(String(i).padStart(26, "0"), "ch_o" + i, cents, BY, w.now - 60)));
  await put(20, 1); ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "too_many", "7i twenty in a day: no more"); await db.prepare("DELETE FROM billing_refunds").run();
  await put(1, 19451); ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "too_many" && w.refunds.length === 0, "7i nor more than so much in a day"); await db.prepare("UPDATE billing_refunds SET cents = 19450").run();
  ok((await R.giveBack(desk(w), A, p.id, BY, "asked for")) === "done", "7i up to that: yes");
  for (const how of ["here", "at Stripe, by hand"]) {
    await wipe(); const w = world(); await buys(w); const sub = Object.keys(w.subs)[0], ch = Object.values(w.invoices)[0].charge;
    await db.batch([db.prepare("UPDATE billing_accounts SET over_id = subscription_id, state = 'country'"), db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT subscription_id, customer_id, 'hash', 1, 1 FROM billing_accounts"), db.prepare("INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at) SELECT ?1, customer_id, ?1, 'hash', 550, 'country', 1 FROM billing_accounts").bind(ch.id), db.prepare("DELETE FROM billing_accounts")]);
    const [o] = await R.owedList(db);
    ok(o.account === "hash" && o.cents === 550 && !JSON.stringify(o).includes(ch.id), "7j a closed account's payment that we owe is on the list", o);
    if (how === "here") ok((await R.giveBack(desk(w), o.account, o.payment, BY, "asked for")) === "done", "7j ...and is given back from there");
    else { ch.amount_refunded = 550; console.log = () => {}; await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now }); console.log = log; ok(w.keys.length === 0, "7j the daily run gives nothing back"); }
    ok((await R.owedList(db)).length === 0, `7j ...${how}: settled`, [sub, await all("SELECT * FROM billing_owed")]);
  }
}
// ---- 8: another trial, allowed by an admin
{
  await wipe(); const w = world(); await buys(w);
  ok((await R.allowTrial(db, A, BY, w.now)) === false && (await R.allowTrial(db, "nobody", BY, w.now)) === false, "8a who has a plan needs none; nor who isn't there");
  const [p] = await R.paymentsOf(desk(w), A); await R.giveBack(desk(w), A, p.id, BY, "asked for"); w.now += DAY;
  ok((await plan(w)).had_trial === true && (await buys(w)) === "month,ok", "8b its trial is over: a month"); const s2 = Object.values(w.subs)[1]; s2.status = "canceled"; w.now += 61; await plan(w);
  const yes = await R.allowTrial(db, A, BY, w.now); w.now += 3601; ok(yes === true && (await plan(w)).had_trial === false, "8c another is allowed");
  w.now += 60; ok((await buys(w)) === "first,ok" && (await plan(w)).state === "trial", "8c ...and had, with the same card", await plan(w));
  w.now += 61; ok((await plan(w)).state === "trial" && (await all("SELECT account_id, subscription_id FROM billing_trial_cards")).map((x) => x.subscription_id).join() === Object.keys(w.subs)[0], "8c ...also at the next look; and the card is still known for its first");
  Object.values(w.subs)[2].status = "canceled"; w.now += 2 * DAY; await plan(w); ok((await plan(w)).had_trial === true && (await buys(w)) === "month,ok", "8d once: after that it is a month again");
  await wipe(); await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardA', 'somebody', 1)").run(); const v = world();
  await R.allowTrial(db, A, BY, v.now); v.now += 30 * DAY; ok((await buys(v)) === "month,ok", "8e after thirty days it isn't allowed any more");
  await wipe(); await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardA', 'somebody', 1)").run(); const u = world(); await R.allowTrial(db, A, BY, u.now); let n = 0; u.lose = (m, x) => m === "POST" && x === "subscriptions" && n++ === 0;
  const s = pageOf(await call(u, "checkout", { country: "US" })); u.save(s); const b = await call(u, "return", { session: s }); await call(u, "pay", { session: s, quote: b.quote.id });
  console.log = () => {}; await W.billingScheduled(env(), { fetch: u.fetch, nowS: () => u.now + 60 }); console.log = log;
  ok((await plan(u)).state === "trial", "8f Stripe's answer is lost, and the daily run finds it: still the trial that was allowed", await plan(u));
}
// ---- 9: how often in a minute
{
  // a page that waits for its VAT number asks again when the answer says, and the person can still do something in that minute
  await wipe(); const w = world({ saves: { fingerprint: "x", country: "DE", land: "DE" }, register: "pending" }), s = pageOf(await call(w, "checkout")); w.save(s); w.counts = true; await db.prepare("DELETE FROM billing_asks").run();
  const at = [], bad = []; let r = await call(w, "return", { session: s, vat: "DE123456789" });
  for (let i = 0; i < 40; i++) { at.push(w.now); if (r.status !== 409 || r.code !== "vat_pending" || r.retry_after_s !== 10 || w.headers.get("retry-after") !== "10") bad.push(r); w.now += r.retry_after_s ?? 10; r = await call(w, "return", { session: s }); }
  const most = Math.max(...at.map((a) => at.filter((b) => b >= a && b <= a + 60).length)), q = await call(w, "pay", { session: s, quote: "0".repeat(32) }), wait = w.headers.get("retry-after"), others = [await call(w, "manage", { what: "card" }), await call(w, "drop")];
  ok(bad.length === 0 && most === 7, "9e a number that Stripe still looks up: every answer says to ask again in 10 seconds, and who does so is never too fast", [most, bad.slice(0, 2)]);
  ok(q.code === "vat_pending" && q.retry_after_s === 10 && wait === "10" && others[0].code === "no_plan" && others[1].state === "none", "9e /pay says it too, and in the same minute the person can still give it up", [q, others]);
  w.counts = false;
}
{
  await wipe(); const w = world(); await buys(w); w.counts = true; await db.prepare("DELETE FROM billing_asks").run(); w.now += 100;
  const many = async (n, f) => (await Promise.all(Array.from({ length: n }, f))).map((r) => r.status).sort().join();
  const asked = () => w.asked, busy = { kind: "ok", id: "other" };
  const got = await many(12, () => call(w, "manage", { what: "card" })), n = asked(), r = await call(w, "manage", { what: "card" });
  ok(got === "200,200,200,200,200,200,200,200,200,200,429,429", "9a ten in a minute, also when they come at once", got);
  ok(r.status === 429 && r.code === "slow_down" && r.retry_after_s === 60 && asked() === n, "9a ...then none, and Stripe isn't asked", r);
  for (const [what, b] of Object.entries({ checkout: { country: "US" }, return: { session: "cs_1" }, pay: { session: "cs_1", quote: "0".repeat(32) }, drop: {} })) { const x = await call(w, what, b); ok(x.status === 429 && x.code === "slow_down" && asked() === n, `9b nor by /${what}`, x); }
  ok((await call(w, "manage", { what: "card" }, { session: busy })).status !== 429 && (await plan(w)).state === "trial", "9c another account isn't held up, nor the person's own plan");
  w.now += 59; const late = await call(w, "manage", { what: "card" }); w.now += 1;
  ok(late.status === 429 && late.retry_after_s === 1 && (await call(w, "manage", { what: "card" })).status === 200, "9d after the minute it goes on", late);
  // its plan: one that waits for the bank isn't held, and is counted; one that's held costs nothing
  await db.prepare("UPDATE billing_accounts SET state = 'unpaid', checked_at = ?1").bind(w.now).run(); const sub = Object.values(w.subs)[0]; sub.status = "incomplete"; w.held.clear(); await db.prepare("DELETE FROM billing_asks").run();
  const l = []; for (let i = 0; i < 12; i++) l.push(await plan(w)); const m = asked(), x = await plan(w);
  ok(l.slice(0, 10).every((p) => p.status === 200 && ["checking", "unpaid"].includes(p.state)) && l[10].status === 429 && x.code === "slow_down" && asked() === m, "9e a plan that waits: ten reads in a minute, then Stripe isn't asked", l.map((p) => p.state ?? p.status));
  sub.status = "trialing"; w.now += 60; const first = await plan(w), k = asked(); for (let i = 0; i < 30; i++) await plan(w);
  ok(first.state === "trial" && (await plan(w)).status === 200 && asked() === k, "9f one that is held is given as often as it's asked for", first);
  console.log = () => {}; await W.billingScheduled(env(), { fetch: w.fetch, nowS: () => w.now + 2 * DAY }); console.log = log;
  ok((await all("SELECT * FROM billing_asks")).length === 0, "9g the daily run forgets them");
}
// ---- 10: the discount's setting is gone while a trial runs
{
  await wipe(); const w = world(), gone = { ...env(), STRIPE_COUPON: "a b" }, s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s); const b = await call(w, "return", { session: s }); await call(w, "pay", { session: s, quote: b.quote.id });
  const sub = Object.values(w.subs)[0]; delete sub.discount; for (const k of Object.keys(sub.metadata)) if (/first_off/.test(k)) delete sub.metadata[k];
  const looks = async (e) => { w.now += 61; w.held?.clear(); say.length = 0; const p = await plan(w, { e }); return [p.state, say.filter((x) => x.includes("billing_first_not_off")).length]; };
  const l = [await looks(gone), await looks({ ...env(), STRIPE_COUPON: undefined })];
  ok(l.join() === "trial,1,trial,1" && !sub.discount, "10a the log says at every look that the first month would be charged in full", l);
  const back = await looks(env()); ok(back.join() === "trial,0" && sub.discount === "firstoff", "10b once it's there again the discount is set", [back, sub]);
}
// ---- 11: paid by a site licence: their plan says so, and none is offered
{
  await wipe(); const w = world(), t = w.now, read = async (e) => { w.now += 61; w.held?.clear(); const p = await plan(w, { e }); return [p.state, p.until > w.now, p.may_buy]; };
  const at = (email, seen) => db.prepare("INSERT OR REPLACE INTO identities (identity_id, issuer, subject, account_id, created, email, email_at) VALUES ('site', 'i', 'site', ?1, 1, ?2, ?3)").bind(A, email, seen).run();
  await at("p@uni.example", t - DAY); const sites = env({ SITE_LICENCE_DOMAINS: "uni.example" });
  const l = [await read(sites), await read(env()), await read(env({ SITE_LICENCE_DOMAINS: "other.example" }))];
  ok(JSON.stringify(l) === '[["site",true,false],["none",false,true],["none",false,true]]', "11a an address of a domain with a site licence: paid by that, and no plan is offered; without the licence one can buy", l);
  await at("p@uni.example", t - 90 * DAY); const old = await read(sites);
  ok(old.join() === "none,false,true", "11b an address confirmed too long ago isn't paid by it: one can buy", old);
  // (beside a grant of its own, whichever of the two ends first)
  const grant = (days) => db.prepare("INSERT INTO grants (id, account_id, storage_bytes, private_links, remote, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES ('" + "b".repeat(26) + "', ?1, NULL, 1, NULL, ?2, ?3, 'admin', 'beside', ?2, 'test')").bind(A, t - 9 * DAY, t + days * DAY).run();
  for (const days of [1, 90]) {
    await grant(days); await at("p@uni.example", t); const two = [await read(sites), await read(env()), await read(env({ SITE_LICENCE_DOMAINS: "other.example" }))];
    await at("p@uni.example", t - 90 * DAY); two.push(await read(sites));
    ok(JSON.stringify(two) === '[["grant",true,false],["grant",true,true],["grant",true,true],["grant",true,true]]', `11d a grant for ${days} days beside a site licence: none is offered; without the domain, or its address confirmed too long ago, one can buy`, two);
    await db.prepare("DELETE FROM grants WHERE source_ref = 'beside'").run();
  }
  await at("p@uni.example", t); await buys(w); const own = await read(sites);
  ok(own[0] === "trial", "11c a plan of one's own is what is shown, also with a site licence", own);
  await db.prepare("DELETE FROM identities WHERE identity_id = 'site'").run();
}
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} buying checks passed`);
process.exit(failures ? 1 : 0);
