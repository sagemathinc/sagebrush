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
const W = await load("server"), R = await load("refund");
rmSync(tmp, { recursive: true, force: true });

const T = 1_800_000_000, DAY = 86400, A = "account-a", B = "account-b", O = "https://x.example";
const KEY = "rk_test_" + "k".repeat(20), SECRET = "whsec_" + "c".repeat(32);
const env = (o = {}) => ({ SHARE_DB: db, AUTH_ENV: "dev", STRIPE_MODE: "test", STRIPE_KEY: KEY, STRIPE_SECRETS: SECRET, FIRST_CENTS: "500", MONTH_CENTS: "1000", TRIAL_DAYS: "14", TRIAL_BYTES: "20000000000", PLAN_BYTES: "100000000000",
  PLANS_SOLD: "yes", STRIPE_PRICE_FIRST: "price_First", STRIPE_PRICE_MONTH: "price_Month", STRIPE_COUPON: "firstoff", STRIPE_PORTAL: "bpc_1", NOT_SOLD_TO: "GB", ...o });
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "b", modules: true, script: "export default { fetch: () => new Response() }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
const db = await mf.getD1Database("SHARE_DB");
for (const { path } of migrations()) for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
const wipe = async () => {
  for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards", "billing_checkouts", "billing_refunds", "billing_trials_allowed"]) await db.prepare("DELETE FROM " + t).run();
  await db.prepare("DELETE FROM accounts").run();
  for (const a of [A, B]) await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(a).run();
};
const all = async (q) => (await db.prepare(q).all()).results;

/** A stand-in for Stripe.  `w.saves`: the card that the person gives on its page; `w.bank`: "yes", "no" (declined) or "asks". */
function world(o = {}) {
  const w = { now: T, customers: {}, sessions: {}, subs: {}, invoices: {}, refunds: [], sent: [], keys: [], once: {}, busy: new Set(), n: 0, tax: 0.1, bank: "yes", lose: null, saves: { fingerprint: "cardA", country: "US", land: "US" }, ...o };
  const next = (k) => k + "_" + (k === "cs" ? "test_" : "") + "x" + ++w.n;
  const list = (l) => ({ object: "list", data: l, has_more: false });
  const bill = (cents, off = 0) => { const net = cents - off, tax = Math.round(net * w.tax); return { object: "invoice", livemode: false, currency: "usd", subscription: null, amount_remaining: net + tax, tax, total_discount_amounts: off ? [{ amount: off }] : [], automatic_tax: { enabled: true, status: "complete" }, next_payment_attempt: null, period_end: w.now, lines: list([{ object: "line_item", type: "subscription", period: { start: w.now, end: w.now + 30 * DAY } }]) }; };
  const charge = (s, cents, to) => {
    const m = w.ways[w.customers[s.customer].way];
    const c = { object: "charge", id: next("ch"), livemode: false, customer: s.customer, status: "succeeded", captured: true, currency: "usd", created: w.now, amount_captured: cents, amount_refunded: 0, disputed: false, review: null, payment_method_details: { type: "card", card: { fingerprint: m.fingerprint, country: m.country } } };
    const paid = w.bank === "yes", i = { ...bill(0), id: next("in"), subscription: s.id, customer: s.customer, status: paid ? "paid" : "open", created: w.now, amount_remaining: paid ? 0 : cents, charge: paid ? c : null, hosted_invoice_url: "https://invoice.stripe.com/i/" + s.id, lines: list([{ object: "line_item", type: "subscription", period: { start: w.now, end: to } }]) };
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
      if (method === "DELETE") { c.deleted = true; for (const s of Object.values(w.subs)) if (s.customer === id) s.status = "canceled"; return c; }
      if (method === "POST") { if (q.get("address[line1]") === "nowhere") return null; c.way = q.get("invoice_settings[default_payment_method]"); }
      return c;
    }
    if (kind === "checkout") {
      if (!verb) { const s = { object: "checkout.session", id: next("cs"), livemode: false, mode: q.get("mode"), status: "open", customer: q.get("customer"), setup_intent: null }; s.url = "https://checkout.stripe.com/c/" + s.id; w.sessions[s.id] = s; return s; }
      const s = w.sessions[verb];
      if (p.endsWith("/expire")) { if (s.status !== "open") return null; s.status = "expired"; s.url = null; }
      return s;
    }
    if (p === "subscriptions" && method === "GET") return list(Object.values(w.subs).filter((s) => s.customer === q.get("customer") && s.status !== "canceled"));
    if (p === "subscriptions") {
      const days = Number(q.get("trial_period_days") ?? 0), end = w.now + (days || 30) * DAY;
      const s = { object: "subscription", id: next("sub"), livemode: false, customer: q.get("customer"), status: days ? "trialing" : "active", trial_start: days ? w.now : null, trial_end: days ? end : null, current_period_start: w.now, current_period_end: end, cancel_at_period_end: false, cancel_at: null, pause_collection: null, metadata: {}, discount: null };
      w.subs[s.id] = s;
      if (!charge(s, Math.round((days ? 500 : 1000) * (1 + w.tax)), end)) s.status = "incomplete";
      return s;
    }
    if (kind === "subscriptions") {
      const s = w.subs[id];
      if (!s) return null;
      if (method === "DELETE") s.status = s.status === "incomplete" ? "incomplete_expired" : "canceled";
      if (q.has("discounts[0][coupon]")) s.discount = q.get("discounts[0][coupon]");
      if (q.has("cancel_at_period_end")) { s.cancel_at_period_end = q.get("cancel_at_period_end") === "true"; s.cancel_at = s.cancel_at_period_end ? s.current_period_end : null; }
      for (const [k, v] of q) if (k.startsWith("metadata[")) s.metadata = { ...s.metadata, [k.slice(9, -1)]: v };
      const m = w.ways[w.customers[s.customer].way];
      return { ...s, default_source: null, default_payment_method: null, customer: { object: "customer", id: s.customer, invoice_settings: { default_payment_method: { object: "payment_method", type: "card", card: { country: m.country, brand: "visa", last4: m.last4 ?? "4242" } } }, default_source: null } };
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
    const u = new URL(url), p = u.pathname.slice(4), q = init.method === "GET" ? u.searchParams : new URLSearchParams(init.body ?? ""), name = init.headers["idempotency-key"];
    if (init.method !== "GET") w.sent.push([p, String(q), name]);
    if (p === "refunds") w.keys.push(init.headers.authorization);
    // (what has the name of one that is still at work isn't begun)
    if (name && w.busy.has(name)) return new Response("{}", { status: 409 });
    if (name) w.busy.add(name);
    try { await new Promise((f) => setImmediate(f)); if (w.wait) await w.wait(init.method, p); } finally { w.busy.delete(name); }
    let a;
    if (name && w.once[name]) { if (w.once[name].q !== String(q)) return new Response("{}", { status: 400 }); a = w.once[name].a; } else { a = answer(init.method, p, q); if (name && a) w.once[name] = { q: String(q), a: structuredClone(a) }; }
    if (w.lose?.(init.method, p)) return new Response("", { status: 500 });
    return a ? Response.json(a) : new Response("{}", { status: 404 });
  };
  return w;
}
const say = [], log = console.log;
const call = async (w, what, body, { who = A, e = env(), origin = O, method = "POST", session } = {}) => {
  console.log = (x) => say.push(x);
  try {
    const r = await W.handleBilling(new Request(`${O}/api/billing/${what}`, { method, ...(method === "GET" ? {} : { headers: { origin }, body: typeof body === "string" ? body : JSON.stringify(body ?? {}) }) }), e, { waitUntil() {} }, { fetch: w.fetch, nowS: () => w.now, session: async () => session ?? { kind: "ok", id: who }, held: (w.held ??= new Map()) });
    return r && { status: r.status, ...(await r.json().catch(() => ({}))) };
  } finally { console.log = log; }
};
const plan = (w, o) => call(w, "plan", null, { method: "GET", ...o });
const pageOf = (r) => r.url?.split("/").at(-1);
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
  ok(b.status === 200 && b.state === "confirm" && JSON.stringify({ ...b.quote, id: 0 }) === JSON.stringify({ id: 0, kind: "first", today: { cents: 550, tax_cents: 50 }, later: { cents: 1100, tax_cents: 100 }, next: { at: T + 14 * DAY, cents: 550, tax_cents: 50 }, card: { brand: "visa", last4: "4242" } }), "1d a card: what is taken today, then, and later, each with its tax", b);
  ok(Object.keys(b).sort().join() === "quote,state,status" && begun(w) === 0 && !/pm_|cus_|cardA/.test(JSON.stringify(b)), "1d ...nothing is paid yet, and nothing of Stripe's is told", b);
  const p = await call(w, "pay", { session: s, quote: b.quote.id }), sub = Object.values(w.subs)[0];
  ok(p.status === 200 && p.state === "ok" && begun(w) === 1 && sub.discount === "firstoff", "1e paid: once, and the first payment comes off the first month", [p, sub]);
  const m = await plan(w);
  ok(m.state === "trial" && m.until === T + 14 * DAY, "1e ...and the plan is there", m);
  ok((await call(w, "pay", { session: s, quote: b.quote.id })).state === "ok" && (await call(w, "return", { session: s })).state === "ok" && begun(w) === 1, "1f pressed again, or the page is loaded again: nothing is paid twice");
  ok((await call(w, "checkout", { country: "US" })).code === "has_plan", "1f who has a plan can't buy another");
  ok(m.had_trial === true && m.not_sold_to.includes("GB") && m.not_sold_to.includes("DE") && (await plan(w, { who: B })).had_trial === false, "1f it says who had a trial, and every country where we don't sell yet", m);
  // what we call things at Stripe: names that other programs of its account act on are never among them
  const names = w.sent.flatMap((x) => [...new URLSearchParams(x[1]).keys()]);
  ok(!names.some((k) => /client_reference_id|metadata\]?\[(purpose|account_id|service|processed|flow|commercial_order_id|commercial_invoice_id)\]/.test(k)) && !w.sent.some((x) => x.join().includes(A)), "1g no name that another program of the account goes by, and nothing that names the person", names);
  ok(["customers", "checkout/sessions", "subscriptions"].every((k) => w.sent.filter((x) => x[0] === k).every((x) => new URLSearchParams(x[1]).get("metadata[cocalc_site]") === "sagebrush")), "1g our mark is on each");
}
// ---- 2: who can't, and what isn't
{
  for (const [what, country] of [["the EU", "DE"], ["another country of the setting's", "GB"]]) { const w = world(); await wipe(); const r = await call(w, "checkout", { country }); ok(r.status === 403 && r.code === "not_sold_to" && w.sent.length === 0, `2a ${what}: said before anything is asked of Stripe`, r); }
  for (const [what, card] of [["a card from the EU", { fingerprint: "x", country: "FR", land: "US" }], ["an address there", { fingerprint: "x", country: "US", land: "FR" }]]) {
    await wipe(); const w = world({ saves: card }), s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
    const r = await call(w, "return", { session: s }), p = await call(w, "pay", { session: s, quote: "0".repeat(32) });
    ok(r.code === "not_sold_to" && p.code === "not_sold_to" && begun(w) === 0, `2b ${what}: nothing is taken`, [r, p]);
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
  // another's page, one that never was, and no yes at all
  await wipe(); w = world(); s = pageOf(await call(w, "checkout", { country: "US" })); w.save(s);
  ok((await call(w, "return", { session: s }, { who: B })).code === "no_page" && (await call(w, "pay", { session: s, quote: "0".repeat(32) }, { who: B })).code === "no_page" && (await call(w, "return", { session: "cs_test_other" })).code === "no_page", "2e another person's page, or none: not found");
  ok((await call(w, "pay", { session: s })).status === 400 && (await call(w, "pay", "no json")).status === 400 && (await call(w, "checkout", { country: "us" })).status === 400 && begun(w) === 0, "2e a request that isn't one: 400");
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
  ok(late.code === "blocked" && (await all("SELECT id, how, account_id FROM billing_ends")).map((x) => [x.id, x.how, x.account_id].join()).join() === `${Object.keys(w.subs)[0]},now,${A}`, "2i shut out at the very moment of paying: it ends at Stripe", [late, await all("SELECT * FROM billing_ends")]);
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
  await wipe(); await db.batch(Array.from({ length: 200 }, (_, i) => db.prepare("INSERT INTO billing_checkouts VALUES (?1, ?2, ?3, ?3)").bind("cs_test_" + i, "a" + i, w.now - 60)));
  say.length = 0; ok((await call(w, "checkout", { country: "US" })).code === "too_many" && say.some((x) => /billing_pages_all_used/.test(x)), "3c two hundred in all: no more, and the log says it");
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
  const twice = async (...x) => { const r = await call(w, ...x); return r.status === 503 ? call(w, ...x) : r; };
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
  for (let h; (h = await held(k, (w, pay) => pay())); k++)
    ok((h.where === "POST subscriptions" ? h.other.status === 503 : h.other.state === "ok") && (h.first.state === "ok" || h.first.code === "changed") && Object.keys(h.w.subs).length === 1 && Object.values(h.w.invoices).length === 1 && (await all("SELECT id FROM billing_ends")).length === 0, `5d held up at ${h.where} (${k}) while another tab pays: one subscription, one payment`, [h.other, h.first, Object.keys(h.w.subs)]);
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
  await db.prepare("UPDATE billing_accounts SET eu_id = subscription_id").run();
  ok((await call(w, "manage", { what: "keep" })).code === "not_sold_to", "6d one that ends because of its card's country doesn't go on");
}
// ---- 7: a payment is given back, by an admin
const RKEY = "rk_test_" + "r".repeat(20), BY = "b".repeat(64);
const buys = async (w, who = A) => { const s = pageOf(await call(w, "checkout", { country: "US" }, { who })); w.save(s); const b = await call(w, "return", { session: s }, { who }); return [b.quote.kind, (await call(w, "pay", { session: s, quote: b.quote.id }, { who })).state].join(); };
const desk = (w, o = {}) => R.deskOf(env({ STRIPE_REFUND_KEY: RKEY, ...o }), { fetch: w.fetch, nowS: () => w.now });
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
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} buying checks passed`);
process.exit(failures ? 1 : 0);
