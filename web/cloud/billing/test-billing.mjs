// ci: web-sync.1 order=20
// What a customer has at Stripe becomes a grant (web/cloud/billing): Stripe's messages checked, Stripe read, the rule,
// and the writing, with a real D1 (Miniflare) and a stand-in for Stripe that answers as its API does.
//
//   node web/cloud/billing/test-billing.mjs
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { migrations } from "../share/migrations.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { Miniflare, convertV4MiniflareOptions } = createRequire(join(here, "../../site/package.json"))("miniflare");
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };

const tmp = mkdtempSync(join(tmpdir(), "billing-"));
const load = async (path) => { const f = join(tmp, path.replace(/\W/g, "_") + ".mjs"); writeFileSync(f, execFileSync("bun", ["build", join(here, path), "--format", "esm", "--target", "node"], { encoding: "utf8" })); return import(pathToFileURL(f).href); };
const [E, S, P0, G, K, W, M] = await Promise.all(["events.ts", "stripe.ts", "plan.ts", "../share/grants.ts", "block.ts", "server.ts", "terms.ts"].map(load));
rmSync(tmp, { recursive: true, force: true });

const T = 1_800_000_000, DAY = 86400;
// (made-up terms; each function gets them unless a row says otherwise)
const TERMS = { firstCents: 500, monthCents: 1000, trialDays: 14, trialBytes: 20e9, planBytes: 100e9 };
const SHOP = { STRIPE_PRICE_FIRST: "price_First", STRIPE_PRICE_MONTH: "price_Month", STRIPE_COUPON: "first-off", STRIPE_PORTAL: "bpc_1" };
const SOLD = { FIRST_CENTS: "500", MONTH_CENTS: "1000", TRIAL_DAYS: "14", TRIAL_BYTES: "20000000000", PLAN_BYTES: "100000000000" };
const P = { ...P0, decide: (f, now, t = TERMS) => P0.decide(f, now, t), look: (db, s, a, now, t = TERMS) => P0.look(db, s, a, now, t), endAtStripe: (db, s, now, t = TERMS) => P0.endAtStripe(db, s, now, t), paidLate: (db, s, c, now, only, t = TERMS) => P0.paidLate(db, s, c, now, t, only) };
const throws = async (f, kind) => { try { await f(); return false; } catch (e) { return kind === undefined || e.kind === kind; } };

// ---- 1: Stripe's messages
{
  const SECRET = "whsec_" + "a".repeat(32), NEXT = "whsec_" + "b".repeat(32), enc = (s) => new TextEncoder().encode(s);
  const event = (o = {}) => JSON.stringify({ object: "event", id: "evt_1", type: "customer.subscription.updated", livemode: false, data: { object: { object: "subscription", id: "sub_1", customer: "cus_A" } }, ...o });
  const sig = (body, { t = T, secret = SECRET } = {}) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex")}`;
  const see = async (body, header = sig(body), secrets = [SECRET], o = {}) => { const r = await E.verifyEvent(typeof body === "string" ? enc(body) : body, header, secrets, { nowS: T, live: false, ...o }); return r.ok ? r.event : r.reason; };
  const b = event();
  ok(JSON.stringify(await see(b)) === '{"id":"evt_1","type":"customer.subscription.updated","customer":"cus_A","charge":null}', "1a a signed message: its type and its customer", await see(b));
  ok((await see(b, sig(b, { secret: NEXT }))) === "signature" && (await see(b, sig(b, { secret: NEXT }), [SECRET, NEXT])).id === "evt_1", "1b another secret is refused; while it's being changed, both are good");
  ok((await see(b, sig(b), [])) === "signature" && (await see(b, sig(b, { secret: "" }), [""])) === "signature", "1c no secret, or an empty one, refuses everything");
  ok((await see(b.replace("cus_A", "cus_B"), sig(b))) === "signature", "1d one changed letter: refused");
  ok((await see(b, sig(b, { t: T - 300 }))).id === "evt_1" && (await see(b, sig(b, { t: T - 301 }))) === "stale" && (await see(b, sig(b, { t: T + 301 }))) === "stale", "1e five minutes, before or after");
  ok((await see(b, `${sig(b)},secret=whsec_****PzVt,destination=we_1TN7mG6oEAX7HoXLZoZugElv,payload=a25aefc6`)).id === "evt_1", "1f what Stripe adds to the header for people is passed over");
  for (const h of [null, "", "t=1", "v1=" + "a".repeat(64), sig(b) + ",t=5", "t=x," + sig(b).split(",")[1], `t=${T},v1=zz`, "x".repeat(5000)]) ok((await see(b, h)) === "header", "1f a header that isn't one", h?.slice(0, 40));
  ok((await see(b, `t=${T},v1=${"0".repeat(64)},v0=1,${sig(b).split(",")[1]}`)).id === "evt_1", "1g one of several signatures is enough");
  ok((await see(event({ livemode: true }))) === "mode" && (await see(b, sig(b), [SECRET], { live: true })) === "mode", "1h the other mode's: refused, both ways");
  for (const x of ["", "null", "[]", "{", event({ object: "x" }), event({ id: 1 }), event({ livemode: "false" }), event({ data: null }), event({ data: { object: [] } })]) ok((await see(x)) === "body", "1i signed, but no message", x.slice(0, 40));
  ok((await see(Buffer.concat([Buffer.from(b), Buffer.from([0xff])]))) === "body" && (await see(" ".repeat(E.MAX_BODY_BYTES + 1), "")) === "size", "1j no UTF-8; too long");
  const about = async (object) => { const e = await see(event({ data: { object } })); return [e.customer, e.charge].join(); };
  ok((await about({ object: "charge", id: "ch_1", customer: "cus_A" })) === "cus_A,ch_1" && (await about({ object: "dispute", id: "dp_1", charge: "ch_2" })) === ",ch_2" && (await about({ object: "customer", id: "cus_C" })) === "cus_C,", "1k whom it is about, by charge or customer");
  ok((await about({ object: "invoice", id: "in_1", customer: { id: "cus_D" } })) === "cus_D," && (await about({ object: "x", customer: "cus_A/../b" })) === ",", "1l the object in place of its id; an id that isn't one is none");
}

// ---- a stand-in for Stripe: what each customer has, answered in its API's shapes
// (`card`: the customer's card for the next month, `own`: the subscription's own; `cardSrc` and `ownSrc`: the same as sources,
// the older kind; all come expanded, as they are asked for)
const pm = (country) => (country === undefined ? null : { object: "payment_method", id: "pm_1", type: "card", card: { country, fingerprint: "cardN", brand: "visa", last4: "4242" } });
const src = (x) => (x === undefined ? null : typeof x === "string" ? { object: "card", id: "card_1", country: x } : x);
const expanded = ({ card, own, cardSrc, ownSrc, ...s }) => ({ ...s, default_payment_method: pm(own), default_source: src(ownSrc), customer: typeof s.customer === "string" ? { object: "customer", id: s.customer, invoice_settings: { default_payment_method: pm(card) }, default_source: src(cardSrc) } : s.customer });
const sub = (o = {}) => ({ object: "subscription", id: "sub_A", livemode: false, customer: "cus_A", status: "trialing", trial_start: T, trial_end: T + 14 * DAY, current_period_start: T, current_period_end: T + 14 * DAY, cancel_at_period_end: false, cancel_at: null, pause_collection: null, metadata: {}, ...o });
const charge = (o = {}) => ({ object: "charge", id: "ch_1", livemode: false, customer: "cus_A", status: "succeeded", captured: true, currency: "usd", created: T, amount_captured: 500, amount_refunded: 0, disputed: false, review: null, payment_method_details: { type: "card", card: { fingerprint: "cardA", country: "US" } }, ...o });
const list = (data, more = false) => ({ object: "list", data, has_more: more });
// (a subscription's paid invoices, the newest first: the trial's first day may have one of nothing; a charge belongs to
// the subscription that is asked about, unless it says another in `of`; what it paid for is the trial or the period of its
// day, unless `to` says another end)
const lines = (to) => ({ object: "list", has_more: false, data: [{ object: "line_item", type: "invoiceitem", period: { start: T, end: T + 999 * DAY } }, { object: "line_item", type: "subscription", period: { start: T, end: to } }] });
const invoices = (w, q) => {
  if (q.has("customer")) return (w.unpaid ?? []).filter((x) => x.status === q.get("status"));
  if (q.get("status") === "open") return w.open ?? [];
  if (q.get("status") !== "paid" || q.get("expand[]") !== "data.charge.review") return [];
  const one = (c, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", currency: "usd", subscription: q.get("subscription"), charge: c, lines: lines(c?.to ?? (w.sub && c && !(w.sub.trial_end !== null && c.created < w.sub.trial_end) ? w.sub.current_period_end : w.sub?.trial_end ?? T)) });
  return [...(w.charges ?? []).filter((c) => (c.of ?? w.sub?.id ?? "sub_A") === q.get("subscription")), null].map(one).reverse();
};
// (what a change to a subscription does there; `w.posts`: each that was sent)
const change = (w, body) => {
  (w.posts ??= []).push(body);
  const q = new URLSearchParams(body), s = w.sub = { ...w.sub };
  if (q.has("cancel_at_period_end")) { s.cancel_at_period_end = true; s.cancel_at = s.current_period_end; }
  if (q.has("pause_collection[behavior]")) s.pause_collection = { behavior: q.get("pause_collection[behavior]"), resumes_at: null };
  if (q.has("pause_collection")) s.pause_collection = null;
  if (q.has("trial_end")) {
    // (one whose trial was over begins a new one now: `w.now`)
    if (s.status === "active") Object.assign(s, { status: "trialing", trial_start: w.now, current_period_start: w.now });
    s.trial_end = s.current_period_end = Number(q.get("trial_end"));
  }
  for (const [k, v] of q) if (k.startsWith("metadata[")) s.metadata = { ...s.metadata, [k.slice(9, -1)]: v };
  return expanded(s);
};
const fake = (w) => { const f = async (url, init) => {
  f.asked.push(url.slice("https://api.stripe.com/v1/".length)); f.init = init;
  if (w.before) await w.before(f.asked.length);
  const u = new URL(url), p = u.pathname.slice(4), answer = w.answer?.(p, u.searchParams)
    ?? (p.startsWith("subscriptions/") ? w.sub && (init.method === "POST" ? change(w, init.body) : expanded(w.sub)) : p === "subscriptions" ? list(w.subs ?? []) : p.startsWith("customers/") ? { object: "customer", id: p.slice(10), livemode: false } : p.startsWith("charges/") ? (w.charges ?? []).find((c) => c.id === p.slice(8)) : p === "invoices/upcoming" ? w.next && { ...w.next, ...(u.searchParams.get("discounts") === "" ? w.full : {}) } : p === "invoices" ? list(invoices(w, u.searchParams)) : p === "disputes" ? list([(w.disputes ?? {})[u.searchParams.get("charge")] ?? "needs_response"].flat().map((status, i) => ({ object: "dispute", id: "dp_" + i, livemode: false, charge: u.searchParams.get("charge"), status }))) : p === "radar/early_fraud_warnings" ? list((w.warned ?? []).filter((c) => c === u.searchParams.get("charge")).map((c) => ({ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }))) : null);
  if (answer instanceof Error) throw answer;
  if (answer instanceof Response) return answer;
  return answer ? Response.json(answer) : new Response("{}", { status: 404 });
}; f.asked = []; return f; };
const KEY = "rk_test_" + "k".repeat(20);
const stripe = (w, f = fake(w)) => Object.assign(new S.Stripe({ key: KEY, live: false }, f), { f });

// ---- 2: reading Stripe
{
  const s = stripe({ sub: sub(), charges: [charge({ id: "ch_2", created: T + 5 }), charge()] });
  const a = await s.subscription("sub_A"), c = await s.charges("sub_A", "cus_A");
  ok(a.status === "trialing" && a.trialEnd === T + 14 * DAY && a.customer === "cus_A" && a.endsAt === null && a.country === null && c.map((x) => x.id).join() === "ch_1,ch_2" && c[0].card.country === "US", "2a a subscription, and the charges, oldest first", { a, c });
  ok(s.f.init.headers.authorization === "Bearer " + KEY && s.f.init.headers["stripe-version"] === S.STRIPE_VERSION && s.f.init.redirect === "manual" && s.f.init.method === "GET", "2b a GET with our key and the API's version, no redirect followed");
  for (const [key, live] of [["sk_test_" + "k".repeat(20), false], ["rk_live_" + "k".repeat(20), false], [KEY, true], ["", false], [undefined, false]]) ok(await throws(() => new S.Stripe({ key, live })), "2c a key that is secret, of the other mode, or none: no start", key?.slice(0, 8));
  for (const [what, x] of Object.entries({ "live": { livemode: true }, "another object": { object: "invoice" }, "another subscription": { id: "sub_B" }, "a new status": { status: "wild" }, "no customer": { customer: null }, "a fraction": { current_period_end: 1.5 }, "text for a number": { trial_end: "1" }, "no word on its end": { cancel_at_period_end: undefined }, "nor on this one": { cancel_at: undefined }, "a card of no country we know": { card: "Germany" } }))
    ok(await throws(() => stripe({ sub: sub(x) }).subscription("sub_A"), "invalid"), `2d a subscription with ${what}: refused`);
  for (const [what, x] of Object.entries({ "another customer's": { customer: "cus_B" }, "in euros": { currency: "eur" }, "with a fraction": { amount_captured: 500.5 }, "less than nothing": { amount_captured: -1 }, "live": { livemode: true }, "with no word on a dispute": { disputed: null }, "with no status": { status: undefined }, "of a status we don't know": { status: "wild" }, "with no word on how it was paid": { payment_method_details: undefined }, "with nothing on how it was paid": { payment_method_details: null }, "by a card it says nothing of": { payment_method_details: { type: "card" } }, "...or says none of": { payment_method_details: { type: "card", card: null } }, "in a way without a name": { payment_method_details: { card: { fingerprint: "cardA", country: "US" } } }, "with no word on its card's number": { payment_method_details: { type: "card", card: { country: "US" } } }, "nor on its country": { payment_method_details: { type: "card", card: { fingerprint: "cardA" } } } }))
    ok(await throws(() => stripe({ charges: [charge(x)] }).charges("sub_A", "cus_A"), "invalid"), `2e a charge ${what}: refused`);
  ok((await stripe({ charges: [charge({ status: "failed" }), charge({ status: "pending" }), charge({ captured: false })] }).charges("sub_A", "cus_A")).length === 0, "2f failed, pending or only held: nothing was taken");
  {
    // 250 invoices, ten a page, the newest first
    const all = Array.from({ length: 250 }, (_, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", subscription: "sub_A", charge: charge({ id: "ch_" + i, created: T + 250 - i }), lines: lines(T) }));
    const paged = (more) => (p, q) => { const i = q.get("starting_after") ? all.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0; return list(all.slice(i, i + Number(q.get("limit"))), more ?? i + Number(q.get("limit")) < 250); };
    const s = stripe({ answer: paged() }), c = await s.charges("sub_A", "cus_A");
    ok(c.length === 250 && c[0].id === "ch_249" && s.f.asked.length === 25, "2g a long list is read to its end", [c.length, s.f.asked]);
    ok(await throws(() => stripe({ answer: () => list(all.slice(0, 10), true) }).charges("sub_A", "cus_A"), "invalid"), "2g one that never ends is no answer");
    // a hundred invoices at the size that Stripe's answers have, with our own texts on them: more than one answer may be, and read all the same
    const big = all.slice(0, 100).map((x) => ({ ...x, lines: { ...x.lines, url: "i".repeat(8000) }, charge: { ...x.charge, metadata: { a: "c".repeat(6000) } } }));
    const years = stripe({ answer: (p, q) => { const i = q.get("starting_after") ? big.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0, n = Number(q.get("limit")); return list(big.slice(i, i + n), i + n < 100); } });
    ok(JSON.stringify(big).length > S.ANSWER_MAX_BYTES && (await years.charges("sub_A", "cus_A")).length === 100, "2g a hundred invoices of real size: all are read", JSON.stringify(big).length);
    ok(await throws(() => stripe({ answer: () => list([{ ...all[0], status: "open" }]) }).charges("sub_A", "cus_A"), "invalid") && await throws(() => stripe({ answer: () => list([{ ...all[0], charge: undefined }]) }).charges("sub_A", "cus_A"), "invalid"), "2g nor an invoice that isn't paid, or that says nothing of its charge");
    const warns = (c) => stripe({ answer: () => list([{ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }]) }).warned("ch_1");
    ok((await warns("ch_1")) === true && (await throws(() => warns("ch_2"), "invalid")) && (await throws(() => warns(undefined), "invalid")), "2g a warning about another charge is no answer");
    const paysNext = async (o) => (await stripe({ sub: sub(o) }).subscription("sub_A")).country;
    ok((await paysNext({ card: "DE" })) === "DE" && (await paysNext({ own: "US", card: "DE" })) === "US" && (await paysNext({ own: null })) === null, "2g the card of the next month: the subscription's own, or else the customer's");
    // Stripe's order: the subscription's method, its source, the customer's method, the customer's source
    const four = [["own", "FR"], ["ownSrc", "US"], ["card", "DE"], ["cardSrc", "GB"]];
    for (let i = 0; i < 4; i++) ok((await paysNext(Object.fromEntries(four.slice(i)))) === four[i][1], `2l ${four[i][0]} comes before ${four.slice(i + 1).map((x) => x[0]).join(", ") || "none"}`);
    ok((await paysNext({ ownSrc: { object: "source", id: "src_1", type: "card", card: { country: "FR" } } })) === "FR" && (await paysNext({ ownSrc: { object: "bank_account", id: "ba_1", country: "US" }, card: "FR" })) === null, "2l a source that holds a card; a bank account is none, and nothing after it counts");
    for (const [what, cut] of Object.entries({ "the subscription's source": (x) => delete x.default_source, "the customer's": (x) => delete x.customer.default_source, "the customer's method": (x) => delete x.customer.invoice_settings.default_payment_method, "a card without its data": (x) => { x.default_payment_method = { object: "payment_method", type: "card" }; } })) {
      const x = expanded(sub()); cut(x);
      ok(await throws(() => stripe({ answer: () => x }).subscription("sub_A"), "invalid"), `2l no word on ${what}: no answer`);
    }
    // what an invoice paid for: its line of the subscription, whenever it was paid
    const to = async (l) => (await stripe({ answer: () => list([{ ...all[0], lines: l }]) }).charges("sub_A", "cus_A"))[0].paidTo;
    ok((await to(lines(T + 5 * DAY))) === T + 5 * DAY && (await to({ ...lines(T), data: lines(T).data.slice(0, 1) })) === 0 && (await to({ ...lines(T + DAY), has_more: true })) === T + DAY, "2m the period an invoice paid for; what was added to it pays for none");
    for (const l of [undefined, {}, { data: [], has_more: true }, { data: [], has_more: undefined }, { data: [null], has_more: false }, { data: [{ type: "subscription" }], has_more: false }, { data: [{ type: "subscription", period: { end: 1.5 } }], has_more: false }]) ok(await throws(() => to(l), "invalid"), "2m lines that don't say: no answer", l);
    ok(await throws(() => stripe({ answer: () => list([], true) }).charges("sub_A", "cus_A"), "invalid"), "2g nor one that says there's more and gives nothing");
    ok(await throws(() => stripe({ answer: () => list([{ ...all[0], subscription: "sub_B" }]) }).charges("sub_A", "cus_A"), "invalid"), "2g nor another subscription's invoice");
  }
  for (const st of [401, 403, 409, 429, 500, 503]) ok(await throws(() => stripe({ answer: () => new Response("", { status: st }) }).subscription("sub_A"), "unavailable"), `2h ${st}: ask again later`);
  ok(await throws(() => stripe({ answer: () => new Error("net") }).subscription("sub_A"), "unavailable"), "2h not reached: ask again later");
  for (const st of [302, 400, 404]) ok(await throws(() => stripe({ answer: () => new Response(null, { status: st }) }).subscription("sub_A"), "invalid"), `2i ${st}: no answer`);
  ok(await throws(() => stripe({ answer: () => new Response("x".repeat(S.ANSWER_MAX_BYTES + 1)) }).subscription("sub_A"), "invalid") && await throws(() => stripe({ answer: () => new Response("<html>") }).subscription("sub_A"), "invalid"), "2j too long, or no JSON");
  const p = stripe({ sub: sub() });
  for (const bad of ["sub_A/../x", "sub_A?x", "", null, "cus_A"]) ok(await throws(() => p.subscription(bad), "invalid"), "2k an id that isn't one", bad);
  ok(p.f.asked.length === 0, "2k ...and Stripe isn't asked");
}

// ---- 3: the rule
{
  // (what a charge paid for, unless `paidTo` says it: the trial, or else the period that runs)
  const facts = (s = {}, c = [{}], against = []) => {
    const sub = { id: "sub_A", customer: "cus_A", status: "trialing", trialEnd: T + 14 * DAY, periodStart: T, periodEnd: T + 14 * DAY, endsAt: null, paused: false, country: null, ...s };
    const charges = c.map((x, i) => ({ id: "ch_" + i, at: T + i, captured: 500, refunded: 0, disputed: false, review: false, card: { fingerprint: "cardA", country: "US" }, ...x }));
    return { sub, charges: charges.map((x) => ({ paidTo: sub.trialEnd !== null && x.at < sub.trialEnd ? sub.trialEnd : sub.periodEnd, ...x })), against: new Set(against) };
  };
  const d = (f, now = T) => { const r = P.decide(f, now); return r.until === null ? r.state : [r.state, (r.until - T) / DAY, r.bytes / 1e9].join(); };
  const month = { status: "active", trialEnd: T, periodStart: T, periodEnd: T + 31 * DAY };
  const rows = {
    "a trial: 20 GB, to its end and two days": [facts(), "trial,16,20"],
    "a trial cancelled: to its end": [facts({ endsAt: T + 14 * DAY }), "trial,14,20"],
    "a paid month: 100 GB, to its end and two days": [facts(month, [{}, { captured: 500 }]), "plan,33,100"],
    "a paid month, cancelled: to its end": [facts({ ...month, endsAt: T + 31 * DAY }), "plan,31,100"],
    "a charge that failed: ten days from the month's first day": [facts({ ...month, status: "past_due" }), "late,10,100"],
    "...after a trial that no month followed, with the trial's room": [facts({ ...month, status: "past_due", trialEnd: T + 1 }), "late,10,20"],
    "...and after a month that was paid, with the plan's": [facts({ ...month, status: "past_due", trialEnd: T }, [{ at: T - 14 * DAY }, { at: T + 3600 }]), "late,10,100"],
    "...as with one that never had a trial": [facts({ ...month, status: "past_due", trialEnd: null }), "late,10,100"],
    "cancelled and over": [facts({ status: "canceled" }), "ended"], "unpaid": [facts({ status: "unpaid" }), "ended"], "never finished": [facts({ status: "incomplete" }), "ended"], "paused": [facts({ status: "paused" }), "ended"],
    "nothing paid": [facts({}, []), "unpaid"], "too little paid": [facts({}, [{ captured: 499 }]), "short"], "...and a whole month after it": [facts(month, [{ captured: 499 }, { captured: 1000 }]), "short"],
    "the first payment given back": [facts({}, [{ refunded: 500 }]), "refunded"], "a part of the first": [facts({}, [{ refunded: 1 }]), "refunded"],
    "a later month given back: goodwill, the plan goes on": [facts(month, [{}, { captured: 1000, refunded: 1000 }]), "plan,33,100"], "a part of it": [facts(month, [{}, { captured: 1000, refunded: 1 }]), "plan,33,100"],
    "a charge that failed, and an end that was set before the week is over": [facts({ ...month, status: "past_due", endsAt: T + 2 * DAY }), "late,2,100"],
    "an end set in the middle of the month": [facts({ ...month, endsAt: T + 5 * DAY }), "plan,5,100"], "one that is far away": [facts({ ...month, endsAt: T + 300 * DAY }), "plan,33,100"],
    "a later month paid from the EU: to its end, no further": [facts(month, [{ at: T - 14 * DAY }, { card: { fingerprint: "x", country: "FR" } }]), "plan,31,100"],
    "a card from the EU for the next month": [facts({ ...month, country: "FR" }, [{ at: T - 14 * DAY }, {}]), "plan,31,100"], "...in the trial": [facts({ country: "FR" }), "trial,14,20"],
    "...when the month isn't paid yet": [facts({ ...month, country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or its charge failed": [facts({ ...month, status: "past_due", country: "FR" }, [{ at: T - 14 * DAY }]), "country"],
    "...or an older month was paid late, in this one": [facts({ ...month, status: "past_due", country: "FR" }, [{ at: T - 40 * DAY }, { at: T + 2 * DAY, paidTo: T }]), "country"], "...the same with a card that isn't from there": [facts({ ...month, status: "past_due", trialEnd: T - 31 * DAY }, [{ at: T - 40 * DAY }, { at: T + 2 * DAY, paidTo: T }]), "late,10,100"],
    "this month paid ahead of its first day": [facts({ ...month, country: "FR" }, [{ at: T - 40 * DAY }, { at: T - 2 * DAY, paidTo: T + 31 * DAY }]), "plan,31,100"],
    "a trial's payment that came late pays for no month": [facts({ ...month, status: "past_due" }, [{ at: T + DAY, paidTo: T }]), "late,10,20"],
    "Stripe has given up on the month, and the next card is from the EU": [facts({ ...month, status: "unpaid", country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or it waits": [facts({ ...month, status: "paused", country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or it is over already": [facts({ ...month, status: "canceled", country: "FR" }, [{ at: T - 14 * DAY }]), "ended"],
    "disputed": [facts({}, [{ disputed: true }], ["ch_0"]), "disputed"], "a later one disputed": [facts(month, [{ at: T - DAY }, { disputed: true }], ["ch_1"]), "disputed"],
    "...won": [facts(month, [{ at: T - DAY }, { disputed: true }]), "plan,33,100"], "...in the trial, and won": [facts({}, [{ disputed: true }]), "trial,16,20"],
    "an older one disputed, and this month paid": [facts({ ...month, paused: true }, [{ at: T - DAY, disputed: true }, {}], ["ch_0"]), "plan,33,100"],
    "...the next month, which nobody paid as nothing was taken": [facts({ ...month, paused: true }, [{ at: T - DAY, disputed: true }], ["ch_0"]), "disputed"],
    "...won since then, and that month was void": [facts({ ...month, periodStart: T - 3 * DAY }, [{ at: T - 9 * DAY, paidTo: T - 3 * DAY, disputed: true }]), "paused"],
    "...or it has just begun, and its charge is a moment away": [facts(month, [{ at: T - DAY, disputed: true }]), "plan,2,100"],
    "paused by a person: nobody paid this month": [facts({ ...month, paused: true }, [{ at: T - DAY }]), "paused"], "...one that is paid": [facts({ ...month, paused: true }, [{ at: T - DAY }, {}]), "plan,33,100"], "...in the trial": [facts({ paused: true }), "trial,16,20"],
    "never disputed nor paused: a month whose charge is a moment away is a plan": [facts(month, [{ at: T - DAY }]), "plan,33,100"],
    "the first payment is still checked": [facts({}, [{ review: true }]), "review"], "...a later one": [facts(month, [{ at: T - DAY }, { review: true }]), "plan,33,100"],
    "...approved in the trial": [facts({}, [{ reviewed: true }]), "trial,16,20"], "...in a trial that begins again after its first days": [facts({ periodStart: T + 20 * DAY, trialEnd: T + 34 * DAY, periodEnd: T + 34 * DAY }, [{ paidTo: T + 14 * DAY, reviewed: true }]), "trial,36,20"],
    "...approved after it, and nobody paid this month as nothing was taken": [facts({ ...month, paused: true }, [{ at: T - DAY, reviewed: true }]), "paused"], "...it goes on, and this month was void": [facts({ ...month, periodStart: T - 3 * DAY }, [{ at: T - 9 * DAY, paidTo: T - 3 * DAY, reviewed: true }]), "paused"],
    "a card from the EU": [facts({}, [{ card: { fingerprint: "x", country: "DE" } }]), "country"], "...whose number Stripe doesn't say": [facts(month, [{ card: { fingerprint: null, country: "DE" } }]), "country"], "from Britain": [facts({}, [{ card: { fingerprint: "x", country: "GB" } }]), "trial,16,20"],
  };
  for (const [what, [f, want]] of Object.entries(rows)) ok(d(f) === want, "3 " + what, d(f));
  // each country of the EU, and none of its neighbours: the list is written here a second time, by name
  const eu = { Austria: "AT", Belgium: "BE", Bulgaria: "BG", Croatia: "HR", Cyprus: "CY", Czechia: "CZ", Denmark: "DK", Estonia: "EE", Finland: "FI", France: "FR", Germany: "DE", Greece: "GR", Hungary: "HU", Ireland: "IE", Italy: "IT", Latvia: "LV", Lithuania: "LT", Luxembourg: "LU", Malta: "MT", Netherlands: "NL", Poland: "PL", Portugal: "PT", Romania: "RO", Slovakia: "SK", Slovenia: "SI", Spain: "ES", Sweden: "SE" };
  ok(Object.keys(eu).length === 27, "3 the EU has 27 countries");
  for (const [name, country] of Object.entries(eu)) ok(d(facts({}, [{ card: { fingerprint: "x", country } }])) === "country" && d(facts({ country })) === "trial,14,20", `3 ${name}: not sold to yet`, country);
  for (const country of ["GB", "CH", "NO", "IS", "LI", "UA", "RS", "TR", "US", "CA", null]) ok(d(facts({ country }, [{ card: { fingerprint: "x", country } }])) === "trial,16,20", "3 outside the EU", country);
  ok(d(facts({ endsAt: T + 14 * DAY }), T + 14 * DAY - 1) === "trial,14,20" && d(facts({ endsAt: T + 14 * DAY }), T + 14 * DAY) === "ended" && d(facts(), T + 16 * DAY) === "ended" && d(facts({ ...month, status: "past_due" }), T + 10 * DAY) === "ended" && d(facts({ ...month, status: "past_due" }), T + 10 * DAY - 1) === "late,10,100", "3 and over when it is over");
}

// ---- 4: written, with a real D1
const PAUSE = "pause_collection[behavior]=void";
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "b", modules: true, script: "export default { fetch: () => new Response() }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
const db = await mf.getD1Database("SHARE_DB");
for (const { path } of migrations()) for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const F0 = "a".repeat(26);
for (const [a, x] of [[A, "A"], [B, "B"], [C, "C"], [D, "D"]]) {
  await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(a).run();
  await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, ?2, ?3, ?4, ?5)").bind(a, "cus_" + x, "sub_" + x, T, F0).run();
}
const of = (x, card = "card" + x) => ({ sub: sub({ id: "sub_" + x, customer: "cus_" + x }), charges: [charge({ id: "ch_" + x, customer: "cus_" + x, payment_method_details: { type: "card", card: { fingerprint: card, country: "US" } } })] });
const grants = async (a) => (await db.prepare("SELECT storage_bytes, valid_until, revoked_at, revoke_reason, source_ref FROM grants WHERE account_id = ?1 AND source = 'stripe' ORDER BY rowid").bind(a).all()).results;
const row = (a) => db.prepare("SELECT * FROM billing_accounts WHERE account_id = ?1").bind(a).first();
const audit = async (a) => (await db.prepare("SELECT x.action, x.detail FROM grant_audit x JOIN grants g ON g.id = x.grant_id WHERE g.account_id = ?1 ORDER BY x.id").bind(a).all()).results.map((r) => r.action + ":" + r.detail).join();
const look = (w, a, now = T) => P.look(db, stripe(w), a, () => now);
{
  const w = of("A");
  ok((await G.hasPlan(db, A, T)) === false && (await look(w, A)) === "trial" && (await G.hasPlan(db, A, T)) === true, "4a the $5 is paid: a trial, and the account has a plan");
  const t = await G.grantTotals(db, A, T);
  ok(t.storage_bytes === 20e9 && t.remote && t.private_links && !t.gpu, "4a ...20 GB, private links and remote, nothing else", t);
  ok((await look(w, A, T + 60)) === "trial" && (await grants(A)).length === 1 && (await row(A)).trial_at === T && (await row(A)).checked_at === T + 60, "4b looking again writes no second grant, and the trial began when it began");
  ok((await Promise.all([1, 2, 3, 4].map(() => look(w, A, T + 70)))).every((x) => x === "trial") && (await grants(A)).length === 1, "4c four looks at once: still one");
  await db.prepare("UPDATE grants SET private_links = NULL WHERE account_id = ?1").bind(A).run();
  await look(w, A, T + 75);
  ok((await G.grantTotals(db, A, T + 75)).private_links && (await grants(A)).map((x) => x.revoked_at).join() === `${T + 75},`, "4c a grant from before private links were in it is replaced by one that has them", await grants(A));
  await db.batch(["DELETE FROM grant_audit WHERE grant_id IN (SELECT id FROM grants WHERE account_id = ?1 AND revoked_at IS NOT NULL)", "DELETE FROM grants WHERE account_id = ?1 AND revoked_at IS NOT NULL"].map((q) => db.prepare(q).bind(A)));
  w.sub = { ...w.sub, cancel_at_period_end: true };
  await look(w, A, T + 80);
  const g = await grants(A);
  ok(g.length === 2 && g[0].revoked_at === T + 80 && g[1].valid_until === T + 14 * DAY && g[1].revoked_at === null && (await G.hasPlan(db, A, T + 14 * DAY - 1)) && !(await G.hasPlan(db, A, T + 14 * DAY)), "4d cancelled in the trial: it goes on to its last day", g);
  w.sub = { ...w.sub, status: "canceled" };
  ok((await look(w, A, T + 90)) === "ended" && !(await G.hasPlan(db, A, T + 90)), "4e ended at Stripe: ended here at once");
  ok((await audit(A)) === "create:trial,revoke:trial,create:trial,revoke:ended", "4f every change has its line", await audit(A));
}
{
  const w = of("B");
  await look(w, B);
  w.sub = { ...w.sub, status: "active", current_period_start: T + 14 * DAY, current_period_end: T + 45 * DAY };
  w.charges.push({ ...w.charges[0], id: "ch_B2", created: T + 14 * DAY + 3600 });
  ok((await look(w, B, T + 14 * DAY + 10)) === "plan" && (await G.grantTotals(db, B, T + 15 * DAY)).storage_bytes === 100e9, "5a the first month: 100 GB");
  // Stripe or the database can't be asked: nothing changes
  const before = JSON.stringify([await grants(B), await row(B)]);
  for (const answer of [() => new Response("", { status: 500 }), () => new Error("net"), () => new Response("{}", { status: 404 }), (p) => (p === "invoices" ? new Response("", { status: 403 }) : undefined)]) ok(await throws(() => look({ ...w, answer }, B, T + 15 * DAY)), "5b Stripe doesn't answer: it throws");
  ok(await throws(() => look({ ...w, sub: { ...w.sub, customer: "cus_A" } }, B, T + 15 * DAY)), "5b a subscription of another customer: it throws");
  ok(JSON.stringify([await grants(B), await row(B)]) === before, "5b ...and the plan is as it was");
  // a dispute: nothing for that month, and nothing more is taken at Stripe; won, it all comes back by itself
  const ends = async () => (await db.prepare("SELECT COUNT(*) AS n FROM billing_ends WHERE id = 'sub_B'").first()).n, live = async (now) => [await look(w, B, now), await G.hasPlan(db, B, now), w.sub.pause_collection !== null, (w.posts ?? []).join("|"), await ends()].join();
  const d0 = T + 16 * DAY;
  w.charges[1] = { ...w.charges[1], disputed: true };
  ok(await throws(() => look({ ...w, answer: (p) => (p === "disputes" ? new Response("", { status: 500 }) : undefined) }, B, d0)) && (await G.hasPlan(db, B, d0)), "5c how a dispute stands can't be read: it throws, and the plan is as it was");
  ok((await live(d0)) === `disputed,false,true,${PAUSE},0`, "5c a dispute about this month: no plan, paused at Stripe, and not ended", await live(d0));
  ok((await live(d0 + DAY)) === `disputed,false,true,${PAUSE},0`, "5c ...told once");
  w.disputes = { ch_B2: "won" };
  ok((await live(d0 + 2 * DAY)) === `plan,true,false,${PAUSE}|pause_collection=,0`, "5d won: the plan is back, and Stripe takes the next month again", w.posts);
  ok((await live(d0 + 3 * DAY)) === `plan,true,false,${PAUSE}|pause_collection=,0`, "5d ...told once, though the charge says \"disputed\" for good");
  w.disputes = { ch_B2: ["won", "lost"] };
  ok((await live(d0 + 4 * DAY)).startsWith("disputed,false,true") && (await ends()) === 0, "5e lost: none for that month, and nothing more is taken");
  w.disputes = { ch_B2: "won" }; await live(d0 + 5 * DAY); w.posts = [];
  // two looks at once: the older saw the dispute open, and pauses only after the newer has seen it won; or the newer read
  // Stripe just before that pause.  Whoever is last reads again, and it isn't left paused
  for (const when of ["before the pause", "around it"]) {
    w.disputes = {}; w.sub = { ...w.sub, pause_collection: null }; w.posts = [];
    let once = false, other;
    const older = stripe(w, Object.assign(async (u, i) => {
      if (i.method !== "POST" || once) return fake(w)(u, i);
      once = true; w.disputes = { ch_B2: "won" };
      if (when === "before the pause") { await look(w, B, d0 + 6 * DAY); return fake(w)(u, i); }
      // (the newer has read everything as it is now, and writes only after the older is done)
      let go; const wait = new Promise((r) => { go = r; }), n = Object.assign(async (u2, i2) => { const a = await fake(w)(u2, i2); if (/disputes/.test(u2)) { ready(); await wait; } return a; }, { asked: [] });
      let ready; const read = new Promise((r) => { ready = r; });
      other = { done: P.look(db, stripe(w, n), B, () => d0 + 6 * DAY), go }; await read;
      return fake(w)(u, i);
    }, { asked: [] }));
    await P.look(db, older, B, () => d0 + 6 * DAY); if (other) { other.go(); await other.done; }
    ok((await G.hasPlan(db, B, d0 + 6 * DAY)) && w.sub.pause_collection === null, `5e won while another look was pausing it (${when}): it isn't left paused`, w.posts);
  }
  // ...and the other way round: the older goes on for a dispute that is won, while a newer look finds the next one open, and
  // Stripe still paused, so that it has nothing to change there
  {
    const c0 = w.charges[0]; w.sub = { ...w.sub, pause_collection: { behavior: "void" } }; w.disputes = { ch_B2: "won" }; w.posts = [];
    let once = false;
    const older = stripe(w, Object.assign(async (u, i) => { if (i.method === "POST" && !once) { once = true; w.disputes = { ch_B2: ["won", "needs_response"] }; await look(w, B, d0 + 6 * DAY); } return fake(w)(u, i); }, { asked: [] }));
    await P.look(db, older, B, () => d0 + 6 * DAY);
    ok(once && !(await G.hasPlan(db, B, d0 + 6 * DAY)) && w.sub.pause_collection !== null, "5e a new dispute while another look was letting it go on: it is paused again", w.posts);
    w.charges[0] = c0; w.sub = { ...w.sub, pause_collection: null };
  }
  w.posts = [];
  // Stripe doesn't pause it: no plan all the same, the look fails, and the next one asks again
  w.disputes = {};
  const deaf = stripe(w, Object.assign(async (u, i) => (i.method === "POST" ? new Response("", { status: 500 }) : fake(w)(u, i)), { asked: [] }));
  ok(await throws(() => P.look(db, deaf, B, () => d0 + 6 * DAY)) && !(await G.hasPlan(db, B, d0 + 6 * DAY)) && (await live(d0 + 6 * DAY)) === `disputed,false,true,${PAUSE},0`, "5e Stripe doesn't pause it: no plan, and asked again at the next look", w.posts);
  // a person paused it at Stripe, and nothing was ever disputed: left as it is
  const kept = { ...of("B"), sub: { ...of("B").sub, pause_collection: { behavior: "void", resumes_at: null } } };
  await look(kept, B, T); ok(kept.posts === undefined && kept.sub.pause_collection !== null, "5e paused by a person at Stripe: not undone");
  // a bank's warning alone ends nothing and stops nothing
  const warned = stripe({ ...of("B"), warned: ["ch_B"] });
  ok((await P.look(db, warned, B, () => T)) === "trial" && (await G.hasPlan(db, B, T)) && (await ends()) === 0 && !warned.f.asked.some((x) => /radar/.test(x)), "5f a bank's warning of fraud: the plan goes on");
  for (const [how, l] of Object.entries({ open: ["warning_needs_response", "warning_under_review", "needs_response", "under_review", "appeal_needs_response", "appeal_under_review", ["won", "needs_response"]], won: ["won", "warning_closed"], lost: ["lost", "prevented", ["lost", "under_review"]] }))
    for (const st of l) ok((await stripe({ disputes: { ch_1: st } }).dispute("ch_1")) === how, `5f a dispute that is ${st}: ${how}`);
  for (const st of ["wild", undefined, []]) ok(await throws(() => stripe({ answer: () => list([st].flat().map((status) => ({ object: "dispute", id: "dp_1", livemode: false, charge: "ch_1", status }))) }).dispute("ch_1"), "invalid"), "5f a dispute of a status we don't know, or none: no answer", st);
  ok(await throws(() => stripe({ answer: () => list([{ object: "dispute", id: "dp_1", livemode: false, charge: "ch_2", status: "won" }]) }).dispute("ch_1"), "invalid"), "5f nor one about another charge");
}
{
  // a first payment that is still checked: nothing yet; approved, the trial has all its days from then on
  const again = async () => { await db.batch(["DELETE FROM grants", "DELETE FROM billing_trial_cards", `UPDATE billing_accounts SET over_id = NULL, state = 'none', trial_at = NULL WHERE account_id = '${B}'`].map((q) => db.prepare(q))); };
  await again();
  const w = of("B"); w.charges[0].review = { object: "review", id: "prv_1", open: true };
  ok((await look(w, B, T)) === "review" && !(await G.hasPlan(db, B, T)) && (await row(B)).trial_at === null && w.posts.join() === PAUSE && (await db.prepare("SELECT COUNT(*) AS n FROM billing_ends WHERE id = 'sub_B'").first()).n === 0, "5g its first payment is still checked: no plan yet, nothing ends, and nothing more is taken");
  w.posts = [];
  w.charges[0].review = { object: "review", id: "prv_1", open: false };
  const at = T + 2 * DAY, deaf = stripe(w, Object.assign(async (u, i) => (i.method === "POST" ? new Response("", { status: 500 }) : fake(w)(u, i)), { asked: [] }));
  ok(await throws(() => P.look(db, deaf, B, () => at)) && (await row(B)).state === "review", "5g approved, and Stripe doesn't move the trial: asked again later");
  ok((await look(w, B, at)) === "trial" && w.posts.join() === `trial_end=${at + 14 * DAY}&proration_behavior=none&pause_collection=&metadata[trial_moved]=yes` && w.sub.pause_collection === null && (await row(B)).trial_at === at && (await grants(B)).at(-1).valid_until === at + 16 * DAY, "5g approved two days later: a trial with all its days from then on", [w.posts, await grants(B)]);
  await look(w, B, at + DAY);
  ok(w.posts.length === 1, "5g ...moved once");
  // it was moved, and then Stripe can't be read, or its answer to that very change is lost: found moved, not moved again
  for (const lost of ["the next read", "its own answer"]) {
    await again();
    const l = of("B"); l.charges[0].review = { object: "review", id: "prv_1", open: true }; await look(l, B, T); l.posts = []; l.charges[0].review = { object: "review", id: "prv_1", open: false };
    const cut = stripe(l, Object.assign(async (u, i) => { const had = (l.posts ?? []).length, a = await fake(l)(u, i); return (lost === "the next read" ? had > 0 : i.method === "POST") ? new Response("", { status: 500 }) : a; }, { asked: [] }));
    ok(await throws(() => P.look(db, cut, B, () => at)) && l.posts.length === 1 && (await look(l, B, at + 5)) === "trial" && l.posts.length === 1 && (await grants(B)).at(-1).valid_until === at + 16 * DAY, `5g approved, and ${lost} fails: the trial isn't moved a second time`, l.posts);
  }
  await again();
  const no = of("B"); no.charges[0].review = { object: "review", id: "prv_1", open: true }; await look(no, B, T);
  no.charges[0] = { ...no.charges[0], amount_refunded: 500, review: { object: "review", id: "prv_1", open: false } };
  ok((await look(no, B, at)) === "refunded" && no.posts.join() === PAUSE, "5g not approved, and given back: none");
  {
    // the check outlasts the trial: Stripe calls the subscription active, and its months are void
    await again();
    const o = of("B"), said = [], log = console.log, looked = async (t) => { o.now = t; console.log = (x) => said.push(x); try { return await look(o, B, t); } finally { console.log = log; } };
    o.charges[0].review = { object: "review", id: "prv_1", open: true };
    const s1 = [await looked(T), await looked(T + 7 * DAY)], quiet = said.length;
    const s2 = await looked(T + 8 * DAY);
    ok(s1.join() === "review,review" && s2 === "review" && quiet === 0 && said.length === 1 && JSON.parse(said[0]).code === "billing_review_open" && JSON.parse(said[0]).id === "sub_B", "5g still checked after more than 7 days: said in the log", said);
    o.sub = { ...o.sub, status: "active", current_period_start: T + 14 * DAY, current_period_end: T + 44 * DAY };
    const t = T + 20 * DAY;
    ok((await looked(t)) === "review" && o.posts.join() === PAUSE && o.sub.pause_collection !== null && !(await G.hasPlan(db, B, t)), "5g the check outlasts the trial: no plan, and still nothing is taken", o.posts);
    o.charges[0].review = { ...o.charges[0].review, open: false }; o.posts = [];
    ok((await looked(t)) === "trial" && o.sub.pause_collection === null && o.sub.trial_end === t + 14 * DAY && o.posts.length === 1 && (await grants(B)).at(-1).valid_until === t + 16 * DAY, "5g ...and approved then: a trial with all its days, and charged after it", [o.posts, await grants(B)]);
    ok((await looked(t + DAY)) === "trial" && o.posts.length === 1, "5g ...moved once", o.posts);
    // the month after it is paid: a plan; and a second check later on, once done, lets it go on without another trial
    o.sub = { ...o.sub, status: "active", current_period_start: t + 14 * DAY, current_period_end: t + 44 * DAY };
    ok((await looked(t + 14 * DAY)) === "plan" && (await grants(B)).at(-1).valid_until === t + 16 * DAY, "5g the trial is over, and its month isn't paid yet: two days, not a month", await grants(B));
    o.charges.push({ ...o.charges[0], id: "ch_B2", created: t + 14 * DAY + 60, review: null });
    ok((await looked(t + 14 * DAY + 90)) === "plan" && (await grants(B)).at(-1).valid_until === t + 46 * DAY, "5g the month is paid: a plan", await grants(B));
    o.posts = []; o.charges[0].review = { object: "review", id: "prv_2", open: true };
    const s3 = await looked(t + 15 * DAY); o.charges[0].review = { object: "review", id: "prv_2", open: false };
    ok(s3 === "review" && (await looked(t + 16 * DAY)) === "plan" && o.posts.join() === `${PAUSE},pause_collection=`, "5g checked again later, and approved: it goes on, with no second trial", o.posts);
  }
  for (const review of [undefined, "prv_1", { object: "review", id: "prv_1" }]) ok(await throws(() => stripe({ charges: [charge({ review })] }).charges("sub_A", "cus_A"), "invalid"), "5g no word on whether it is checked: no answer", review);
  await db.batch(["DELETE FROM billing_ends", "DELETE FROM grants", "DELETE FROM billing_over", "DELETE FROM billing_trial_cards", "INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardA', 'theirs', 1)"].map((q) => db.prepare(q)));
}
{
  // an admin's grant is an admin's
  await db.prepare("INSERT INTO grants (id, account_id, remote, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 'req-00000001', 1, 'x')").bind("b".repeat(26), B, T, T + 400 * DAY).run();
  await db.prepare("UPDATE billing_accounts SET subscription_id = 'sub_B', over_id = NULL WHERE account_id = ?1").bind(B).run();
  ok((await look({ ...of("B"), sub: sub({ id: "sub_B", customer: "cus_B", status: "canceled" }) }, B, T + 20 * DAY)) === "ended" && (await G.hasPlan(db, B, T + 20 * DAY)), "6 what an admin gave stays when the subscription ends");
}
{
  // one trial a card
  const w = of("C", "cardA");
  ok((await look(w, C)) === "card" && !(await G.hasPlan(db, C, T)) && (await row(C)).trial_at === null, "7a a card that had its trial with another account: none");
  w.charges[0].payment_method_details = { type: "us_bank_account", us_bank_account: {} };
  const anew = () => db.prepare("UPDATE billing_accounts SET over_id = NULL WHERE account_id = ?1").bind(C).run();
  await anew();
  ok((await look(w, C)) === "card", "7b a way to pay that has no fingerprint: none");
  w.charges[0].payment_method_details = { type: "card", card: { fingerprint: "cardA", country: "US" } };
  w.sub = { ...w.sub, status: "active", current_period_end: T + 31 * DAY };
  ok((await look(w, C)) === "card", "7c a subscription refused for its card stays so");
  await anew();
  ok((await look(w, C)) === "plan" && (await G.hasPlan(db, C, T)), "7c but a month paid for with it is a plan");
  // two accounts, one new card, at the same moment
  await db.prepare("DELETE FROM grants WHERE account_id IN (?1, ?2)").bind(C, D).run();
  const [c, d] = await Promise.all([look(of("C", "new"), C), look(of("D", "new"), D)]);
  ok([c, d].sort().join() === "card,trial" && (await Promise.all([C, D].map((a) => G.hasPlan(db, a, T)))).filter(Boolean).length === 1, "7d two accounts with one new card at once: exactly one trial", { c, d });
}
{
  // an older answer never replaces a newer one: Stripe answers "trialing" slowly, while another look sees the end
  await db.prepare("DELETE FROM grants WHERE account_id = ?1").bind(A).run();
  await db.prepare("UPDATE billing_accounts SET over_id = NULL WHERE account_id = ?1").bind(A).run();
  const old = of("A"), ended = { ...of("A"), sub: { ...old.sub, status: "paused" } };
  let first = true;
  const slow = stripe({ ...old, before: async () => { if (first) { first = false; await look(ended, A, T + 100); } } });
  const f = slow.f, seen = [];
  const s = new S.Stripe({ key: KEY, live: false }, async (u, i) => { seen.push(u); return seen.length > 2 ? fake(ended)(u, i) : f(u, i); });
  ok((await P.look(db, s, A, () => T + 101)) === "ended" && !(await G.hasPlan(db, A, T + 101)) && seen.length === 4, "8 whoever read before another wrote reads again", seen.length);
  let n = 0;
  const always = stripe({ ...old, before: async () => { await db.prepare("UPDATE billing_accounts SET fence = ?2 WHERE account_id = ?1").bind(A, String(++n).padStart(26, "z")).run(); } });
  ok(await throws(() => P.look(db, always, A, () => T)) && (await grants(A)).length === 0, "8 and gives up after five, with nothing written");
}
{
  await db.prepare("UPDATE accounts SET deleting = 1 WHERE account_id = ?1").bind(A).run();
  await look(of("A"), A, T);
  ok((await grants(A)).length === 0, "9a an account that is being closed gets no grant");
  await db.prepare("UPDATE billing_accounts SET subscription_id = NULL WHERE account_id = ?1").bind(A).run();
  const s = stripe(of("A"));
  ok((await P.look(db, s, A, () => T)) === null && (await P.look(db, s, "nobody", () => T)) === null && s.f.asked.length === 0, "9b no subscription, or no such account: nothing to ask");
}
{
  // "no plan" ends the subscription at Stripe: each kind of it puts it on the list, in the look that says so
  const ends = async () => (await db.prepare("SELECT id FROM billing_ends ORDER BY id").all()).results.map((r) => r.id).join();
  const fresh = async (x, id) => {
    for (const t of ["grants", "billing_accounts"]) await db.prepare(`DELETE FROM ${t} WHERE account_id = ?1`).bind(id).run();
    await db.batch(["DELETE FROM billing_ends", "DELETE FROM billing_trial_cards", "UPDATE accounts SET disabled = NULL"].map((q) => db.prepare(q)));
    await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, "cus_" + x, "sub_" + x, T, F0).run();
  };
  const one = (o) => { const w = of("B"); w.charges[0] = { ...w.charges[0], ...o }; return w; };
  const cases = {
    short: one({ amount_captured: 499 }), refunded: one({ amount_refunded: 500 }),
    country: one({ payment_method_details: { type: "card", card: { fingerprint: "cardB", country: "FR" } } }), card: one({ payment_method_details: { type: "link", link: {} } }), blocked: of("B"),
  };
  for (const [state, w] of Object.entries(cases)) {
    await fresh("B", B);
    if (state === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    ok((await look(w, B)) === state && (await ends()) === "sub_B" && !(await G.hasPlan(db, B, T)), `10a ${state}: no plan, and the subscription is to end at Stripe`, await ends());
    await look(w, B); await db.prepare("DELETE FROM billing_ends").run(); await db.prepare("UPDATE billing_accounts SET over_id = NULL").run();
    await look({ ...w, sub: { ...w.sub, status: "canceled" } }, B);
    ok((await ends()) === "sub_B", `10b ${state}, and it has ended already: on the list too, for what it's owed`, await ends());
  }
  for (const [what, w] of Object.entries({ trial: of("B"), unpaid: { ...of("B"), charges: [] }, late: { ...of("B"), sub: { ...of("B").sub, status: "past_due" } }, disputed: one({ disputed: true }), review: one({ review: { object: "review", id: "prv_1", open: true } }) })) {
    await fresh("B", B);
    ok((await look(w, B)) === what && (await ends()) === "", `10c ${what}: it goes on at Stripe`, await ends());
  }
  // a plan that a refund takes: the grant and the list in one transaction, so a look that lost the race writes neither
  await fresh("B", B); await look(of("B"), B);
  const lost = stripe({ ...cases.refunded, before: async () => { await db.prepare("UPDATE billing_accounts SET fence = ?2 WHERE account_id = ?1").bind(B, "z".repeat(23) + String(lost.f.asked.length).padStart(3, "0")).run(); } });
  ok(await throws(() => P.look(db, lost, B, () => T)) && (await ends()) === "" && (await G.hasPlan(db, B, T)), "10d a look that others kept overtaking puts nothing on the list");
  // somebody who comes back: the new subscription is judged by its own payments, not by the old one's
  await fresh("B", B);
  const again = { ...of("B"), sub: { ...of("B").sub, status: "active", trial_end: null }, charges: [charge({ id: "ch_old", of: "sub_old", customer: "cus_B", amount_refunded: 500 }), charge({ id: "ch_new", customer: "cus_B", created: T + 9, amount_captured: 1000 })] };
  ok((await look(again, B)) === "plan" && (await ends()) === "", "10e an old subscription's refund says nothing about the new one");
  // the trial's start belongs to the account that has the card's trial
  await fresh("B", B);
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, subscription_id, at) VALUES ('cardB', ?1, 'sub_D', ?2)").bind(D, T).run();
  ok((await look(of("B"), B)) === "card" && (await row(B)).trial_at === null, "10f another account's card: this account's trial hasn't been used");
  await fresh("B", B);
  const race = stripe(of("B")), real = db.batch.bind(db);
  let raced = false;
  const mine = new Proxy(db, { get: (o, k) => (k === "batch" ? async (l) => { if (!raced) { raced = true; await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardB', ?1, ?2)").bind(D, T).run(); } return real(l); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
  ok((await P.look(mine, race, B, () => T)) === "card" && (await row(B)).trial_at === null && (await grants(B)).length === 0, "10f ...nor when the other was first by a moment");
  // the same account and the same card, a second subscription: no second trial; nor with another card
  await fresh("B", B);
  ok((await look(of("B"), B)) === "trial", "10g a first trial");
  const second = (card) => ({ ...of("B", card), sub: { ...of("B").sub, id: "sub_B2" } });
  for (const card of ["cardB", "another"]) {
    await db.prepare("UPDATE billing_accounts SET subscription_id = 'sub_B2', over_id = NULL WHERE account_id = ?1").bind(B).run(); await db.prepare("DELETE FROM billing_ends").run();
    ok((await look(second(card), B)) === "card" && !(await G.hasPlan(db, B, T)) && (await ends()) === "sub_B2", `10g ...and a second one with ${card === "cardB" ? "the same card" : "another card"}: none`);
  }
  // shut out, or let in again, while Stripe is being asked: what was read first doesn't count
  for (const [first, then, want] of [[null, 1, "blocked"], [1, null, "trial"]]) {
    await fresh("B", B);
    const set = (v) => db.prepare("UPDATE accounts SET disabled = ?2 WHERE account_id = ?1").bind(B, v).run();
    await set(first);
    let once = false;
    ok((await look({ ...of("B"), before: async () => { if (!once) { once = true; await set(then); } } }, B)) === want && (await ends()) === (want === "blocked" ? "sub_B" : ""), `10h ${then ? "shut out" : "let in again"} during the look: ${want}`, await ends());
  }
  // a database that fails at any of its three questions (the row, the card, the write): nothing is written
  for (let n = 1; n <= 3; n++) {
    await fresh("B", B);
    let k = 0;
    const bad = () => { if (++k === n) throw new Error("D1"); };
    const stmt = (q) => ({ q, bind: (...b) => stmt(q.bind(...b)), first: async () => { bad(); return q.first(); } });
    const flaky = { prepare: (sql) => stmt(db.prepare(sql)), batch: async (l) => { bad(); return db.batch(l.map((x) => x.q)); } };
    const threw = await throws(() => P.look(flaky, stripe(of("B")), B, () => T));
    const kept = (await grants(B)).length + (await db.prepare("SELECT COUNT(*) AS n FROM billing_trial_cards").first()).n + ((await row(B)).checked_at === null ? 0 : 1);
    ok(threw && kept === 0 && k === n, `10i the database fails at question ${n}: it throws, and nothing was written`, { threw, kept, k });
  }
  // a later card from the EU: the paid month is kept, the subscription stops with it, and nothing more is taken
  const at = T + 14 * DAY, end = at + 31 * DAY, how = async () => (await db.prepare("SELECT how FROM billing_ends WHERE id = 'sub_B'").first())?.how ?? null;
  const live = (w) => stripe({ ...w, answer: undefined }, Object.assign(async (url, init) => {
    if (init.method === "POST") { return Response.json(change(w, init.body)); }
    if (init.method === "DELETE") { w.deleted = true; w.sub = { ...w.sub, status: "canceled" }; return Response.json(expanded(w.sub)); }
    return fake(w)(url, init);
  }, { asked: [] }));
  for (const seen of ["before its charge", "by its charge"]) {
    await fresh("B", B);
    const w = of("B"); await look(w, B);
    w.sub = { ...w.sub, status: "active", trial_end: at, current_period_start: at, current_period_end: end, ...(seen === "before its charge" ? { card: "FR" } : {}) };
    w.charges.push(charge({ id: "ch_B2", customer: "cus_B", created: at + 3600, payment_method_details: { type: "card", card: { fingerprint: "cardF", country: seen === "before its charge" ? "US" : "FR" } } }));
    const s = live(w), all = async (now) => [await P.look(db, s, B, () => now), await P.endAtStripe(db, s, now)];
    const one = await P.look(db, s, B, () => at + DAY), kind = await how(), left = await P.endAtStripe(db, s, at + DAY), two = await all(at + 2 * DAY);
    const g = (await grants(B)).filter((x) => x.revoked_at === null);
    ok(one === "plan" && kind === "end" && left === 0 && two.join() === "plan,0" && w.posts.join() === "cancel_at_period_end=true" && !w.deleted && g.length === 1 && g[0].valid_until === end && g[0].storage_bytes === 100e9 && (await row(B)).eu_at === at + DAY && (await row(B)).over_id === null, `10j a card from the EU, seen ${seen}: the month is kept to its paid end, and Stripe is told once to stop there`, { one, kind, left, two, posts: w.posts, g });
    ok((await G.hasPlan(db, B, end - 1)) && !(await G.hasPlan(db, B, end)), "10j ...and not a day longer");
  }
  // one that is only to stop, and must then end: it ends now; the reverse never
  await fresh("B", B);
  const eu = { ...of("B"), sub: { ...of("B").sub, card: "FR" } };
  await look(eu, B); const was = await how(); await look({ ...eu, charges: cases.refunded.charges }, B);
  ok(was === "end" && (await how()) === "now", "10k to stop, then its payment is given back: to end now", [was, await how()]);
  // a next card from the EU, replaced by another before Stripe was told to stop: it goes on, to its end and two days
  for (const next of ["US", "FR"]) {
    await fresh("B", B);
    const w = of("B"); await look(w, B); w.sub = { ...w.sub, card: "FR" };
    await look(w, B, T + 60); const first = await how();
    w.sub = { ...w.sub, card: next };
    const s = live(w), said = await P.look(db, s, B, () => T + 120), left = await how();
    await P.endAtStripe(db, s, T + 180);
    const until = (await grants(B)).find((x) => x.revoked_at === null).valid_until, on = next === "US";
    ok(first === "end" && said === "trial" && left === (on ? null : "end") && (w.posts ?? []).length === (on ? 0 : 1) && until === T + (on ? 16 : 14) * DAY, `10m a next card from the EU, then one from ${next}: ${on ? "it goes on" : "it stops"}`, { first, said, left, posts: w.posts, until: (until - T) / DAY });
  }
  // ...but what must end now is never taken off the list
  await fresh("B", B);
  await look(of("B"), B); await db.prepare("INSERT INTO billing_ends (id, how, created_at) VALUES ('sub_B', 'now', ?1)").bind(T).run(); await look(of("B"), B, T + 60);
  ok((await how()) === "now", "10m one that must end now stays on the list");
  // a block, and undone a minute later with no look between: over for good, and ended at Stripe
  for (const [what, was, set] of [["a trial", "trial", {}], ["a paid month", "plan", { status: "active", trial_end: null }]]) {
    await fresh("B", B); await fresh("C", C);
    const w = of("B"), c = of("C"); w.sub = { ...w.sub, ...set }; await look(w, B); await look(c, C);
    const theirs = JSON.stringify([await grants(C), await row(C)]), before = await G.hasPlan(db, B, T), fence = (await row(B)).fence;
    const block = async (now) => { await db.prepare("UPDATE accounts SET disabled = ?2 WHERE account_id = ?1").bind(B, now).run(); await db.batch(K.shutOut(db, B, now)); };
    await block(T + 60);
    const g = await grants(B), log = await audit(B);
    await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(B).run();
    const s = live(w), after = await G.hasPlan(db, B, T + 120), again = await P.look(db, s, B, () => T + 120);
    ok(before && (await row(B)).fence !== fence && g.length === 1 && g[0].revoked_at === T + 60 && log === `create:${was},revoke:blocked` && !after && again === "blocked" && !(await G.hasPlan(db, B, T + 120)) && (await ends()) === "sub_B" && (await how()) === "now", `10n ${what}, blocked and let in again before a look: no plan ever again`, { before, g, log, after, again });
    ok((await P.endAtStripe(db, s, T + 180)) === 0 && w.deleted === true && JSON.stringify([await grants(C), await row(C)]) === theirs, "10n ...it ends at Stripe, and nobody else's does");
    await block(T + 240);
    ok((await ends()) === "" && (await row(B)).state === "blocked", "10n ...a second block has nothing more to end");
  }
  // ...in the middle of a look: what it read first isn't written
  await fresh("B", B);
  { let once = false; const w = of("B"); w.before = async () => { if (!once) { once = true; await db.batch(K.shutOut(db, B, T + 1)); } };
    ok((await look(w, B, T + 2)) === "blocked" && !(await G.hasPlan(db, B, T + 2)), "10n blocked and let in again during one look: over"); }
  // ...one that was only to stop with its period ends now; one that has no subscription has nothing to end
  await fresh("B", B); await look({ ...of("B"), sub: { ...of("B").sub, card: "FR" } }, B); await db.batch(K.shutOut(db, B, T + 60));
  ok((await how()) === "now", "10n blocked when it was to stop: it ends now");
  await fresh("B", B); await db.prepare("UPDATE billing_accounts SET subscription_id = NULL WHERE account_id = ?1").bind(B).run(); await db.batch(K.shutOut(db, B, T + 60));
  ok((await ends()) === "" && (await row(B)).state !== "blocked", "10n no subscription: nothing to end");
  // the card's earlier trial is forgotten between the look's question and its write: asked again, and a trial
  await fresh("B", B);
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('cardB', 'gone', 1, 2)").run();
  { let once = false; const batch = db.batch.bind(db), forgets = new Proxy(db, { get: (o, k) => (k === "batch" ? async (l) => { if (!once) { once = true; await P.forgetCards(db, T); } return batch(l); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    ok((await P.look(forgets, stripe(of("B")), B, () => T)) === "trial" && (await ends()) === "" && (await row(B)).over_id === null, "10o a card forgotten during the look: its trial is given"); }
  // all together: shut out during the look, let in again, a refund, a second card, and a renewal
  await fresh("B", B);
  const mix = of("B"); await look(mix, B); let hit = false;
  mix.before = async () => { if (!hit) { hit = true; await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run(); } };
  const told = [await look(mix, B, T + DAY)];
  await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(B).run();
  told.push(await look({ ...mix, charges: cases.refunded.charges }, B, T + 2 * DAY));
  mix.charges = [...mix.charges, charge({ id: "ch_B2", customer: "cus_B", amount_captured: 1000, created: at })]; mix.sub = { ...mix.sub, status: "active" };
  told.push(await look(mix, B, at + DAY));
  const m = live(mix);
  ok(told.join() === "blocked,blocked,blocked" && (await how()) === "now" && (await P.endAtStripe(db, m, at + DAY)) === 0 && mix.deleted === true, "10l shut out, let in again, given back, renewed: over once is over, and it ends at Stripe", told);
  await db.prepare("UPDATE billing_accounts SET subscription_id = 'sub_B2' WHERE account_id = ?1").bind(B).run();
  ok((await look(second("another"), B, at + DAY)) === "card" && !(await G.hasPlan(db, B, at + DAY)), "10l ...a new one with a second card gets no second trial");
  await db.prepare("UPDATE billing_accounts SET subscription_id = 'sub_B3' WHERE account_id = ?1").bind(B).run();
  ok((await look({ ...second("another"), sub: { ...second().sub, id: "sub_B3", status: "active", trial_end: null }, charges: [charge({ id: "ch_B9", customer: "cus_B", amount_captured: 1000 })] }, B, at + DAY)) === "plan" && (await G.hasPlan(db, B, at + DAY)), "10l ...and a paid month is a plan");
  await db.prepare("DELETE FROM billing_ends").run();
}
{
  // what must end at Stripe: each ended there, and off the list once Stripe says so
  const put = (id, at = T) => db.prepare("INSERT INTO billing_ends (id, created_at) VALUES (?1, ?2)").bind(id, at).run();
  const left = async () => (await db.prepare("SELECT id FROM billing_ends ORDER BY id").all()).results.map((r) => r.id).join();
  for (const c of ["cus_X", "cus_Y", "cus_Z", "cus_W", "sub_X", "sub_Y", "sub_Z", "sub_W"]) await put(c);
  const done = new Set(["cus_Y", "sub_Y"]), calls = [], said = [], log = console.log;
  const s = new S.Stripe({ key: KEY, live: false }, async (u, { method }) => {
    if (/\/(subscriptions|invoices)\?customer=/.test(u)) return Response.json(list([]));
    const [kind, c] = u.split("/").slice(-2), is = c.slice(0, 3) === "cus"; calls.push(method + " " + c);
    if (kind !== (is ? "customers" : "subscriptions")) return new Response("{}", { status: 404 });
    if (c.endsWith("_Z")) return new Response("", { status: 500 });
    if (c.endsWith("_W")) return Response.json(is ? { object: "customer", id: c, livemode: false } : sub({ id: c, status: "active" }));
    // (ended before: a DELETE is an error, and a GET says so)
    if (method === "DELETE" && done.has(c)) return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
    done.add(c);
    return Response.json(is ? { object: "customer", id: c, deleted: true } : sub({ id: c, status: "canceled" }));
  });
  console.log = (x) => said.push(x);
  const n = await P.endAtStripe(db, s, T + 60), quiet = said.length, late = await P.endAtStripe(db, s, T + 2 * DAY);
  console.log = log;
  ok(n === 4 && late === 4 && (await left()) === "cus_W,cus_Z,sub_W,sub_Z" && calls.slice(0, 10).join() === "DELETE cus_W,DELETE cus_X,DELETE cus_Y,GET cus_Y,DELETE cus_Z,DELETE sub_W,DELETE sub_X,DELETE sub_Y,GET sub_Y,DELETE sub_Z", "11a ended, or ended before: off the list; not reached, or not ended: it stays, and the others go on", { n, late, left: await left(), calls });
  ok(quiet === 0 && said.length === 4 && said.every((x) => /billing_not_ended/.test(x)), "11b one that stays for more than a day is said in the log", said);
  ok(await throws(() => s.end("price_1"), "invalid") && await throws(() => s.end("sub_A/../x"), "invalid") && !calls.some((x) => /price|\.\./.test(x)), "11c nothing but a customer or a subscription is ended");
  // sixty that never end, older than one that does: it has its turn all the same
  await db.prepare("DELETE FROM billing_ends").run();
  for (let i = 0; i < 60; i++) await put(`cus_${String(i).padStart(2, "0")}_Z`.replace("_Z", "Z"), T - 60 + i);
  await put("sub_last", T);
  const stuck = new S.Stripe({ key: KEY, live: false }, async (u) => (u.endsWith("sub_last") ? Response.json(sub({ id: "sub_last", status: "canceled" })) : new Response("", { status: 500 })));
  console.log = () => {};
  const a = await P.endAtStripe(db, stuck, T + 60), b = await P.endAtStripe(db, stuck, T + 120);
  console.log = log;
  ok(a === 61 && b === 60 && !(await left()).includes("sub_last"), "11d sixty that never end don't keep another from its turn", { a, b });
}
{
  // a closed account's card is forgotten 12 months after the closing, to the second, and by the calendar; an open account's never
  await db.prepare("DELETE FROM billing_trial_cards").run();
  const at = (s) => Date.parse(s) / 1000, closed = { open: null, plain: at("2026-12-30T10:00:00Z"), leap: at("2027-12-30T10:00:00Z") };
  for (const [f, c] of Object.entries(closed)) await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES (?1, ?1, 1, ?2)").bind(f, c).run();
  const have = async () => (await db.prepare("SELECT fingerprint FROM billing_trial_cards ORDER BY fingerprint").all()).results.map((r) => r.fingerprint).join();
  ok((await P.forgetCards(db, at("2027-12-30T09:59:59Z"))) === 0 && (await have()) === "leap,open,plain", "12a a second before the 12 months are over: kept", await have());
  ok((await P.forgetCards(db, at("2027-12-30T10:00:00Z"))) === 1 && (await have()) === "leap,open", "12b 12 months after the closing: forgotten", await have());
  ok((await P.forgetCards(db, at("2028-12-29T12:00:00Z"))) === 0 && (await P.forgetCards(db, at("2028-12-30T10:00:00Z"))) === 1 && (await have()) === "open", "12c a leap year is a day longer; and an open account's card is never forgotten", await have());
  // February 29, on both sides: the day the job runs, and the day of the closing
  const put = (f, c) => db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES (?1, ?1, 1, ?2)").bind(f, at(c)).run();
  await put("march", "2027-03-01T10:00:00Z");
  const early = [await P.forgetCards(db, at("2028-02-29T10:00:00Z")), await P.forgetCards(db, at("2028-03-01T09:59:59Z")), await have()];
  ok(early.join() === "0,0,march,open" && (await P.forgetCards(db, at("2028-03-01T10:00:00Z"))) === 1 && (await have()) === "open", "12d closed on March 1: a run on February 29 of the next year keeps it, March 1 forgets it", early);
  await put("leapday", "2028-02-29T10:00:00Z");
  const kept = [await P.forgetCards(db, at("2029-02-28T23:59:59Z")), await P.forgetCards(db, at("2029-03-01T09:59:59Z")), await have()];
  ok(kept.join() === "0,0,leapday,open" && (await P.forgetCards(db, at("2029-03-01T10:00:00Z"))) === 1 && (await have()) === "open", "12e closed on February 29: forgotten on March 1 of the next year", kept);
}
{
  // the address for Stripe's messages, and the daily run
  const SECRET = "whsec_" + "c".repeat(32), said = [], log = console.log;
  const reset = async () => {
    for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards"]) await db.prepare("DELETE FROM " + t).run();
    await db.prepare("UPDATE accounts SET disabled = NULL, deleting = NULL").run();
    for (const [a, x] of [[A, "A"], [B, "B"]]) await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, ?2, ?3, ?4, ?5)").bind(a, "cus_" + x, "sub_" + x, T, F0).run();
  };
  // (everybody's things at Stripe, by id; what is ended says so afterwards)
  const world = (o = {}) => {
    const has = { A: of("A"), B: of("B"), ...o.has }, ended = [];
    const f = async (url, init) => {
      const u = new URL(url), [kind, id] = u.pathname.slice(4).split("/"), x = (id ?? u.searchParams.get("subscription") ?? u.searchParams.get("charge") ?? "").split("_")[1];
      f.asked.push(init.method + " " + u.pathname.slice(4));
      const a = o.answer?.(kind, id, init.method);
      if (a) return a;
      if (init.method === "DELETE") { ended.push(id); if (has[x]) has[x].sub = { ...has[x].sub, status: "canceled" }; return Response.json(kind === "customers" ? { object: "customer", id, deleted: true } : has[x].sub); }
      if (kind === "charges") return Response.json(has[x]?.charges[0] ?? charge({ id, customer: x === "none" ? null : "cus_other" }));
      return fake(has[x] ?? {})(url, init);
    };
    return Object.assign(f, { asked: [], ended, has });
  };
  const env = (o = {}) => ({ SHARE_DB: db, AUTH_ENV: "dev", STRIPE_MODE: "test", STRIPE_KEY: KEY, STRIPE_SECRETS: SECRET, ...SOLD, ...o });
  const send = async (object, w, { e = env(), secret = SECRET, body = JSON.stringify({ object: "event", id: "evt_1", type: "customer.subscription.updated", livemode: false, data: { object } }), method = "POST", path = "/api/billing/stripe", header = `t=${T},v1=${createHmac("sha256", secret).update(`${T}.`).update(body).digest("hex")}` } = {}) => {
    const later = [];
    console.log = (x) => said.push(x);
    try {
      const r = await W.handleBilling(new Request("https://x.example" + path, { method, headers: header === null ? {} : { "stripe-signature": header }, body: method === "GET" ? undefined : body }), e, { waitUntil: (p) => later.push(p) }, { fetch: w, nowS: () => T });
      await Promise.all(later);
      return r?.status ?? null;
    } finally { console.log = log; }
  };
  const subOf = (x) => ({ object: "subscription", id: "sub_" + x, customer: "cus_" + x });
  await reset();
  let w = world();
  ok((await send(subOf("A"), w)) === 200 && (await G.hasPlan(db, A, T)) && !(await G.hasPlan(db, B, T)), "13a a message about a customer: that account is looked at, and no other");
  for (const [what, o] of Object.entries({ "no key": { STRIPE_KEY: undefined }, "no mode": { STRIPE_MODE: undefined }, "another mode": { STRIPE_MODE: "Live" }, "the other mode's key": { STRIPE_MODE: "live" }, "a secret key": { STRIPE_KEY: "sk_test_" + "k".repeat(20) }, "no database": { SHARE_DB: undefined }, "test mode in production": { AUTH_ENV: "prod" }, "live mode on the test site": { STRIPE_MODE: "live", STRIPE_KEY: "rk_live_" + "k".repeat(20) }, "a site that is neither": { AUTH_ENV: "test" }, "one that doesn't say": { AUTH_ENV: undefined } }))
    ok((await send(subOf("A"), w = world(), { e: env(o) })) === null && w.asked.length === 0, `13b ${what}: no such address`);
  ok((await send(subOf("nobody"), w = world(), { e: env({ AUTH_ENV: "prod", STRIPE_MODE: "live", STRIPE_KEY: "rk_live_" + "k".repeat(20) }), body: JSON.stringify({ object: "event", id: "evt_1", type: "x", livemode: true, data: { object: subOf("nobody") } }) })) === 200, "13b live mode in production: there");
  // off: whatever comes, Stripe is asked nothing, and no row is written, by a message, a page or the daily run
  {
    const all = async () => { const l = []; for (const { name } of (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' ORDER BY name").all()).results) l.push([name, (await db.prepare(`SELECT * FROM "${name}"`).all()).results.map((r) => JSON.stringify(r)).sort()]); return JSON.stringify(l); };
    await reset(); await db.prepare("INSERT INTO billing_ends (id, created_at) VALUES ('cus_gone', 1)").run();
    await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_gone', 'cus_gone', 'h', 0, ?1)").bind(T).run();
    // (but for one: a closed account's card is forgotten when its time is over, whatever became of the payments)
    const gone = () => db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('gone', 'h', 1, 1)").run();
    await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('lately', 'h2', 1, ?1)").bind(T - DAY).run();
    const was = await all(), off = { STRIPE_KEY: undefined, STRIPE_MODE: undefined, STRIPE_SECRETS: undefined };
    for (const [what, o] of Object.entries({ "no settings": off, "no key": { ...off, STRIPE_MODE: "test", STRIPE_SECRETS: SECRET }, "no mode": { ...off, STRIPE_KEY: KEY, STRIPE_SECRETS: SECRET }, "the other site's": { STRIPE_MODE: "test", AUTH_ENV: "prod" } })) {
      await gone();
      w = world(); const e = env(o), got = [];
      for (const type of ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed", "customer.updated", "charge.refunded", "charge.dispute.created", "charge.dispute.closed", "review.closed", "radar.early_fraud_warning.created"])
        got.push(await send(null, w, { e, body: JSON.stringify({ object: "event", id: "evt_1", type, livemode: false, data: { object: { object: "x", id: "x_1", customer: "cus_A", charge: "ch_A" } } }) }));
      for (const method of ["GET", "POST"]) for (const path of ["", "/", "/stripe", "/plan", "/checkout", "/return", "/manage"]) got.push(await send(null, w, { e, method, path: "/api/billing" + path, body: "{}" }));
      console.log = (x) => said.push(x);
      try { await W.billingScheduled(e, { fetch: w, nowS: () => T }); } finally { console.log = log; }
      ok(got.every((x) => x === null) && w.asked.length === 0 && (await all()) === was, `13b off (${what}): no address, nothing asked of Stripe, no row written; and a closed account's card is forgotten in its time`, [got, w.asked]);
    }
    // a site that never had payments has no such table: nothing to forget, and nothing to say
    const none = { prepare: () => { throw new Error("D1_ERROR: no such table: billing_trial_cards: SQLITE_ERROR"); } }, before = said.length;
    console.log = (x) => said.push(x); let threw = false; try { await W.billingScheduled(env({ ...off, SHARE_DB: none }), { nowS: () => T }); } catch { threw = true; } finally { console.log = log; }
    ok(!threw && said.length === before, "13b no table: the daily run says nothing and goes on", said.slice(before));
    await reset();
  }
  w = world();
  ok((await send(subOf("A"), w, { path: "/api/billing/stripe/" })) === null && (await send(subOf("A"), w, { method: "GET" })) === 405, "13c another path is another's; a GET: 405");
  for (const [what, o] of Object.entries({ "no signature": { header: null }, "another's secret": { secret: "whsec_" + "d".repeat(32) }, "none of ours set": { e: env({ STRIPE_SECRETS: undefined }) }, "an empty one": { e: env({ STRIPE_SECRETS: " , " }), secret: "" } }))
    ok((await send(subOf("A"), w, o)) === 400, `13d ${what}: 400`);
  ok((await send(null, w, { body: " ".repeat(E.MAX_BODY_BYTES + 1) })) === 413 && w.asked.length === 0, "13d too long: 413; and Stripe is asked nothing for any of these");
  ok(said.some((x) => /stripe_message_refused.*signature/.test(x)), "13d a refused signature is in the log, since a wrong secret of ours looks the same");
  ok((await send(subOf("A"), world(), { e: env({ STRIPE_SECRETS: `whsec_${"d".repeat(32)}, ${SECRET}` }) })) === 200, "13e two secrets while one is changed");
  ok((await send(subOf("other"), w = world())) === 200 && w.asked.length === 0 && (await send({ object: "product", id: "prod_1" }, w)) === 200 && w.asked.length === 0, "13f another customer of the same Stripe account, or nobody's: 200, and nothing is asked");
  ok((await send({ object: "dispute", id: "dp_1", charge: "ch_other" }, w = world())) === 200 && w.asked.join() === "GET charges/ch_other" && (await send({ object: "dispute", id: "dp_1", charge: "ch_none" }, world())) === 200, "13f a dispute about another's charge: asked whose it is, and no more");
  // a dispute about ours: no plan and nothing more taken, until it is won
  w = world(); w.has.A.charges[0] = { ...w.has.A.charges[0], disputed: true };
  const about = (type, object) => ({ body: JSON.stringify({ object: "event", id: "evt_2", type, livemode: false, data: { object } }) }), dispute = { object: "dispute", id: "dp_1", charge: "ch_A" };
  ok((await send(null, w, about("charge.dispute.created", dispute))) === 200 && !(await G.hasPlan(db, A, T)) && w.ended.length === 0 && w.has.A.sub.pause_collection !== null, "13g a dispute about ours: no plan, and Stripe takes nothing more; it isn't ended", w.has.A.posts);
  w.has.A.disputes = { ch_A: "won" };
  ok((await send(null, w, about("charge.dispute.closed", dispute))) === 200 && (await G.hasPlan(db, A, T)) && w.has.A.sub.pause_collection === null, "13g ...won: all as before", w.has.A.posts);
  ok((await send(null, w, about("radar.early_fraud_warning.created", { object: "radar.early_fraud_warning", id: "issfr_1", charge: "ch_A" }))) === 200 && (await G.hasPlan(db, A, T)) && w.ended.length === 0, "13g a bank's warning about ours: all as before");
  await reset(); w = world(); w.has.A.charges[0] = { ...w.has.A.charges[0], review: { object: "review", id: "prv_1", open: true } };
  const r0 = await send(subOf("A"), w), p0 = await G.hasPlan(db, A, T);
  w.has.A.charges[0] = { ...w.has.A.charges[0], review: { object: "review", id: "prv_1", open: false } };
  ok(r0 === 200 && !p0 && (await send(null, w, about("review.closed", { object: "review", id: "prv_1", charge: "ch_A", open: false }))) === 200 && (await G.hasPlan(db, A, T)), "13g its first payment was checked, and the message says it is done: a trial", [r0, p0]);
  // a card from the EU in the middle of a trial: the trial goes on, and Stripe is told to stop with it
  await reset();
  w = world({ answer: (kind, id, method) => { if (method !== "POST") return null; w.told = [...(w.told ?? []), id]; w.has.B.sub = { ...w.has.B.sub, cancel_at_period_end: true }; return Response.json(w.has.B.sub); } });
  w.has.B.sub = { ...w.has.B.sub, card: "FR" };
  ok((await send({ object: "customer", id: "cus_B" }, w)) === 200 && (await send({ object: "customer", id: "cus_B" }, w)) === 200 && (await G.hasPlan(db, B, T)) && w.told?.join() === "sub_B" && w.ended.length === 0, "13g a customer's new card from the EU: the plan stays, and its subscription is set to stop, once", w.told);
  await db.prepare("DELETE FROM grants").run();
  // a closed account's customer, whose month begins
  await db.prepare("INSERT INTO billing_ends (id, created_at) VALUES ('cus_gone', ?1)").bind(T - 60).run();
  ok((await send(subOf("gone"), w = world())) === 200 && w.ended.join() === "cus_gone", "13h a closed account's customer that Stripe still writes about: deleted there now", w.asked);
  for (const [what, answer] of Object.entries({ "is down": () => new Response("", { status: 500 }), "refuses our key": () => new Response("", { status: 403 }), "answers something else": () => new Response("{}", { status: 404 }) }))
    ok((await send(subOf("B"), world({ answer }))) === 503 && (await grants(B)).length === 0, `13i Stripe ${what}: 503, so that the message comes again`);
  ok((await send(subOf("B"), world(), { e: env({ SHARE_DB: { prepare: () => { throw new Error("D1"); } } }) })) === 503, "13i the database is down: 503");
  ok((await send(subOf("B"), world())) === 200 && (await G.hasPlan(db, B, T)), "13i ...and then it's done");
  ok(said.filter((x) => /cus_|sub_|cardA|aaaaaaaa/.test(x)).length === 0, "13j the log names no customer, card or account", said.filter((x) => /cus_|sub_|cardA|aaaaaaaa/.test(x)));

  // a payment for a subscription that is over, of an account that is closed: found by its customer
  await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_gone', 'cus_gone', 'hash', 0, ?1)").bind(T).run();
  const lately = async (type) => { const o = { object: "invoice", id: "in_9", customer: "cus_gone" }; return send(o, world({ has: { gone: of("gone") } }), { body: JSON.stringify({ object: "event", id: "evt_9", type, livemode: false, data: { object: o } }) }); };
  const owes = async () => (await db.prepare("SELECT ref, account_id, cents FROM billing_owed").all()).results.map((r) => Object.values(r).join()).join(";");
  ok((await lately("invoice.payment_failed")) === 200 && (await owes()) === "" && (await lately("invoice.paid")) === 200 && (await owes()) === "ch_gone,hash,500", "13k paid after the end, by a closed account's customer: listed", await owes());

  { const o = { object: "dispute", id: "dp_9", charge: "ch_gone", status: "won" }, g = of("gone"); g.charges[0].disputed = true; g.disputes = { ch_gone: "won" };
    await db.prepare("DELETE FROM billing_owed").run(); await db.prepare("UPDATE billing_over SET paid_n = 1").run();
    ok((await send(o, world({ has: { gone: g } }), { body: JSON.stringify({ object: "event", id: "evt_9", type: "charge.dispute.closed", livemode: false, data: { object: o } }) })) === 200 && (await owes()) === "ch_gone,hash,500", "13k a dispute won after the end: listed when the message comes", await owes()); }

  // the daily run
  const daily = async (w, now, o = {}, d = {}) => { console.log = (x) => said.push(x); try { await W.billingScheduled(env(o), { fetch: w, nowS: () => now, ...d }); return true; } catch { return false; } finally { console.log = log; } };
  const checked = async (a) => (await row(a)).checked_at;
  await reset();
  ok((await daily(world(), T, { STRIPE_KEY: undefined })) && (await checked(A)) === null, "14a off: nothing");
  await db.prepare("INSERT INTO billing_ends (id, created_at) VALUES ('cus_gone', ?1)").bind(T).run();
  ok((await daily(w = world(), T)) && (await G.hasPlan(db, A, T)) && (await G.hasPlan(db, B, T)) && w.ended.join() === "cus_gone", "14b everybody with a subscription is looked at, and what must end is ended");
  await daily(w = world(), T + 19 * 3600);
  ok(w.asked.length === 0, "14c looked at today: not again", w.asked);
  w = world(); w.has.A.sub = { ...w.has.A.sub, status: "canceled" };
  ok((await daily(w, T + DAY)) && !(await G.hasPlan(db, A, T + DAY)) && (await G.hasPlan(db, B, T + DAY)), "14d an end whose message never came is seen the next day");
  await daily(w, T + 2 * DAY);
  ok((await checked(A)) === T + DAY && (await checked(B)) === T + 2 * DAY, "14e what has ended isn't looked at the next day");
  await daily(w, T + 8 * DAY + 1);
  ok((await checked(A)) === T + DAY, "14e ...nor ever again, once Stripe has ended it");
  await reset();
  w = world(); w.has.A.sub = { ...w.has.A.sub, status: "paused" };
  for (const d of [0, 1, 6]) await daily(w, T + d * DAY);
  const week = await checked(A);
  await daily(w, T + 7 * DAY + 1);
  ok(week === T && (await checked(A)) === T + 7 * DAY + 1, "14e one with no plan that may go on again is looked at once a week", week);
  w = world({ answer: (kind, id) => (id === "sub_A" ? new Response("", { status: 500 }) : null) });
  await reset();
  ok((await daily(w, T)) === false && (await checked(A)) === null && (await G.hasPlan(db, B, T)), "14f one that can't be looked at fails the run, and the others are done");
  await reset();
  w = world(); w.has.B.charges[0] = { ...w.has.B.charges[0], amount_refunded: 500 };
  ok((await daily(w, T)) && w.ended.join() === "sub_B", "14g a refund whose message never came: ended at Stripe in the same run", w.ended);
  await daily(w = world(), T + 30 * DAY);
  ok(!w.asked.some((x) => /sub_B/.test(x)) && w.asked.some((x) => /sub_A/.test(x)), "14g ...and one that is over for good isn't asked about again", w.asked);
  ok(/"looked":1,/.test(said.filter((x) => /billing_daily/.test(x)).at(-1)), "14g ...nor takes the place of another in the run", said.at(-1));
  // paid by an old invoice, and the message never came: seen by the daily run, for 60 days after the end
  await reset(); await db.batch(["DELETE FROM billing_owed", "DELETE FROM billing_over"].map((q) => db.prepare(q)));
  await daily(w = world(), T); w.has.B.sub = { ...w.has.B.sub, status: "canceled" }; await daily(w, T + DAY);
  const later = (id, day) => w.has.B.charges.push({ ...w.has.B.charges[0], id, created: T + day * DAY });
  const late = async () => (await db.prepare("SELECT ref FROM billing_owed WHERE why = 'paid after the end' ORDER BY ref").all()).results.map((r) => r.ref).join();
  later("ch_late1", 5); await daily(w, T + 6 * DAY); const l1 = await late();
  later("ch_late2", 60); await daily(w, T + 61 * DAY - 1); const l2 = await late();
  later("ch_late3", 61); w.asked.length = 0; await daily(w, T + 61 * DAY);
  ok(l1 === "ch_late1" && l2 === "ch_late1,ch_late2" && (await late()) === l2, "14j a payment for what is over, whose message never came: listed by the daily run, for 60 days", [l1, l2, await late()]);
  await reset(); await db.batch(["DELETE FROM billing_owed", "DELETE FROM billing_over"].map((q) => db.prepare(q)));
  await daily(w = world(), T); w.has.B.sub = { ...w.has.B.sub, status: "canceled" }; await daily(w, T + DAY);
  { const fine = w, bad = world({ answer: (kind) => (/invoices/.test(kind) ? new Response("", { status: 500 }) : null) }); bad.has.B = fine.has.B;
    said.length = 0; ok((await daily(bad, T + 2 * DAY)) === false && said.some((x) => /billing_over_failed/.test(x)), "14j ...one that can't be read fails the run", said); }
  // more than one run takes: the rest have their turn the next day
  await reset(); await db.prepare("DELETE FROM billing_over").run();
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i <= ?2) INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) SELECT 'sub_many' || i, 'cus_many', 'h', 0, ?1 - i FROM n`).bind(T, 5).run();
  const looked = async (t) => (await db.prepare("SELECT COUNT(*) AS n FROM billing_over WHERE looked_at = ?1").bind(t).first()).n;
  said.length = 0; await daily(world(), T, {}, { overs: 5 }); const d1 = await looked(T), left1 = said.some((x) => /billing_over_left/.test(x)); await daily(world(), T + DAY, {}, { overs: 5 });
  ok(d1 === 5 && left1 && (await db.prepare("SELECT COUNT(*) AS n FROM billing_over WHERE looked_at IS NULL").first()).n === 0, "14k one more than a run takes: said, and it is the next day's first", [d1, left1]);
  await db.prepare("DELETE FROM billing_over").run();
  for (const [id, at] of [["cus_long", T - 14 * DAY - 1], ["cus_short", T - 14 * DAY]]) await db.prepare("INSERT INTO billing_ends (id, created_at, held_at, held_why) VALUES (?1, 1, ?2, 'owed')").bind(id, at).run();
  for (const c of ["cus_long", "cus_short"]) await db.prepare("INSERT INTO billing_owed (ref, customer_id, account_id, cents, why, at) VALUES (?1, ?1, 'h', 500, 'closed', 1)").bind(c).run();
  said.length = 0; await daily(world(), T + 60 - 60);
  ok(said.filter((x) => /billing_customer_held/.test(x)).join() === `{"code":"billing_customer_held","id":"cus_long","since":${T - 14 * DAY - 1},"why":"owed"}`, "14i a closed account's customer that is held for more than 14 days is named every day", said);
  await db.prepare("DELETE FROM billing_ends").run();
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('gone', 'h', 1, ?1), ('lately', 'h2', 1, ?2), ('theirs', 'h3', 1, NULL)").bind(T - 366 * DAY, T - 364 * DAY).run();
  await daily(world(), T);
  const cards = (await db.prepare("SELECT fingerprint FROM billing_trial_cards WHERE account_id LIKE 'h%' ORDER BY fingerprint").all()).results.map((r) => r.fingerprint).join();
  ok(cards === "lately,theirs", "14h the daily run forgets a closed account's card after 12 months, with nothing to set", cards);
  // something else of the run fails: the card is forgotten all the same; and where that is what fails, the rest goes on
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('gone', 'h', 1, ?1)").bind(T - 366 * DAY).run();
  const fails = (re) => ({ SHARE_DB: { batch: (l) => db.batch(l), prepare: (q) => { if (re.test(q)) throw new Error("D1"); return db.prepare(q); } } });
  const n = async () => (await db.prepare("SELECT COUNT(*) AS n FROM billing_trial_cards WHERE fingerprint = 'gone'").first()).n;
  said.length = 0; const kept = [await daily(world(), T, fails(/DELETE FROM billing_trial_cards/)), await n(), said.some((x) => /billing_cards_kept/.test(x)), said.some((x) => /billing_daily/.test(x))];
  ok(kept.join() === "true,1,true,true", "14h it can't be forgotten: said, and the rest of the run goes on", kept);
  ok((await daily(world(), T, fails(/billing_over|billing_checkouts/))) === false && (await n()) === 0, "14h the rest of the run fails: it is forgotten all the same");
}
{
  // ---- 15: what we owe back: the first payment, while no month has had it as a discount
  const unpaid = (o = {}) => ({ object: "invoice", id: "in_1", livemode: false, customer: "cus_A", status: "open", currency: "usd", ...o });
  ok((await stripe({ subs: [sub(), sub({ id: "sub_2" })] }).subscriptionsOf("cus_A")).join() === "sub_A,sub_2" && (await throws(() => stripe({ subs: [sub({ customer: "cus_B" })] }).subscriptionsOf("cus_A"), "invalid")), "15b a customer's subscriptions, and nobody else's");

  // then the list.  A stand-in that ends things, and remembers what it was asked
  const EU = { payment_method_details: { type: "card", card: { fingerprint: "cardB", country: "FR" } } };
  const clear = async () => { for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards"]) await db.prepare("DELETE FROM " + t).run(); await db.prepare("UPDATE accounts SET disabled = NULL, deleting = NULL").run();
    await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, 'cus_B', 'sub_B', ?2, ?3)").bind(B, T, F0).run(); };
  const paid = (o = {}, more = {}) => { const w = of("B"); return { ...w, ...more, charges: [{ ...w.charges[0], ...o }] }; };
  const does = (w) => { w.did = []; return stripe(w, Object.assign(async (u, init) => {
    const id = new URL(u).pathname.split("/").at(-1);
    if (init.method === "GET") { if (/customers\//.test(u)) w.did.push("ask"); return w.gone && id === "cus_B" ? Response.json({ object: "customer", id, deleted: true }) : fake(w)(u, init); }
    w.did.push(`${init.method} ${id}`);
    if (id === "cus_B") { w.gone = true; return Response.json({ object: "customer", id, deleted: true }); }
    if (init.method === "POST") return Response.json(change(w, init.body));
    w.subs = (w.subs ?? []).filter((x) => x.id !== id); if (id === w.sub.id) w.sub = { ...w.sub, status: "canceled" };
    return Response.json(sub({ id, status: "canceled" }));
  }, { asked: [] })); };
  const owed = async () => (await db.prepare("SELECT * FROM billing_owed ORDER BY at, ref").all()).results, ends = async () => (await db.prepare("SELECT * FROM billing_ends ORDER BY id").all()).results;
  const short = async () => (await owed()).map((r) => [r.ref, r.customer_id, r.charge_id, r.account_id === B ? "B" : r.account_id, r.cents, r.why].join()).join(";");
  const pays = (w, o = {}) => { w.unpaid = []; w.charges.push({ ...charge({ id: "ch_B2", customer: "cus_B", created: T + 8 * DAY, amount_captured: 500, ...o }) }); };
  const close = async (id = "cus_B", why = "closed in the trial") => db.prepare("INSERT INTO billing_ends (id, created_at, customer_id, charge_id, subscription_id, account_id, why) VALUES (?1, ?2, 'cus_B', 'ch_B', 'sub_B', 'hash', ?3)").bind(id, T, why).run();
  const settle = () => db.prepare("UPDATE billing_owed SET settled_at = ?1").bind(T).run();
  // each kind of "no plan" that leaves the $5 unused; and those that don't
  for (const [why, w, cents, open] of [["country", paid(EU), 500], ["card", paid({ payment_method_details: { type: "link", link: {} } }), 500], ["short", paid({ amount_captured: 300 }), 300], ["blocked", paid(), 500], ["blocked", paid({ disputed: true }), 0, "open"], ["blocked", paid({ disputed: true }, { disputes: { ch_B: "lost" } }), 0], ["blocked", paid({ disputed: true }, { disputes: { ch_B: "won" } }), 500], ["refunded", paid({ amount_refunded: 500 }), 0]]) {
    await clear();
    if (why === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    const s = does(w), state = await P.look(db, s, B, () => T), left = await P.endAtStripe(db, s, T);
    ok(state === why && left === (open ? 1 : 0) && w.did.join() === "ask,DELETE sub_B" && (await ends()).length === (open ? 1 : 0) && (await short()) === (cents ? `ch_B,cus_B,ch_B,B,${cents},${why}` : ""), `15c ${why}: asked, ended, and ${cents} cents written down`, { state, left, did: w.did, owed: await short() });
  }
  // one whose subscription had ended before we refused it
  await clear();
  let w = paid(EU); w.sub = { ...w.sub, status: "canceled" };
  let s = does(w);
  await P.look(db, s, B, () => T); await P.endAtStripe(db, s, T);
  ok((await short()) === "ch_B,cus_B,ch_B,B,500,country", "15c one that had ended already: written down too", await short());
  // a card from the EU saved in the trial: the trial is kept, nothing is owed yet; when it has ended, the $5 is
  await clear();
  s = does(w = paid()); await P.look(db, s, B, () => T);
  w.sub = { ...w.sub, card: "FR" };
  const both = async (now) => [await P.look(db, s, B, () => now), await P.endAtStripe(db, s, now)].join();
  const first = await both(T + DAY), none = (await owed()).length;
  w.sub = { ...w.sub, card: "US", status: "canceled" };
  const then = await both(T + 14 * DAY), after = await short(), asked = w.did.length, again = await both(T + 30 * DAY);
  ok(first === "trial,0" && none === 0 && then === "ended,0" && after === "ch_B,cus_B,ch_B,B,500,country" && again === "ended,0" && w.did.length === asked && (await owed()).length === 1, "15d stopped for its card in the trial: owed once the trial is over, once", { first, none, then, after, again, did: w.did });
  // ...and in a month whose charge failed: nothing has used it
  await clear();
  s = does(w = paid({ to: T + 14 * DAY }, { unpaid: [unpaid({ customer: "cus_B" })] })); w.sub = { ...w.sub, status: "past_due", trial_end: T + 14 * DAY, current_period_start: T + 14 * DAY, current_period_end: T + 45 * DAY, card: "FR" };
  ok((await both(T + 15 * DAY)) === "country,0" && (await short()) === "ch_B,cus_B,ch_B,B,500,country", "15d ...a month that wasn't paid: ended now, and the $5 is owed", await short());
  // one that a person cancelled in the trial: listed, whatever is then done about it
  await clear();
  s = does(w = paid()); await P.look(db, s, B, () => T); w.sub = { ...w.sub, status: "canceled" };
  ok((await both(T + DAY)) === "ended,0" && (await short()) === "ch_B,cus_B,ch_B,B,500,cancelled in the trial", "15d cancelled in the trial by the person: listed as that", await short());
  // a first month whose charge failed: nothing while there are days left, then it ends at Stripe too, and is listed
  for (const status of ["past_due", "unpaid", "canceled"]) {
    await clear();
    s = does(w = paid({ to: T }, { unpaid: [unpaid({ customer: "cus_B" })] })); w.sub = { ...w.sub, status: "past_due", trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY };
    const days = await both(T + 9 * DAY), before = w.did.length; w.sub = { ...w.sub, status };
    ok(days === "late,0" && before === 0 && (await both(T + 10 * DAY)) === "ended,0" && w.sub.status === "canceled" && (await short()) === "ch_B,cus_B,ch_B,B,500,first charge failed", `15d the first charge failed, ${status} after its ten days: ended at Stripe, and listed as that`, { days, before, did: w.did, owed: await short() });
  }
  // months that were paid, then ended: asked, and nothing is owed
  await clear();
  s = does(w = paid()); w.charges.push(charge({ id: "ch_B2", customer: "cus_B", amount_captured: 500, created: T + 14 * DAY })); w.sub = { ...w.sub, status: "canceled", trial_end: T + 14 * DAY, current_period_start: T + 14 * DAY, current_period_end: T + 45 * DAY };
  ok((await both(T + 20 * DAY)) === "ended,0" && w.did[0] === "ask" && (await owed()).length === 0, "15d a paid month, then ended: nothing is owed");
  // ...as with one that had no trial: its first payment was a month
  await clear();
  s = does(w = paid()); w.sub = { ...w.sub, status: "active", trial_end: null }; await P.look(db, s, B, () => T); w.sub = { ...w.sub, status: "canceled" };
  ok((await both(T + DAY)) === "ended,0" && (await owed()).length === 0, "15d a month with no trial, then ended: nothing is owed", await short());
  await clear();
  s = does(w = paid(EU)); w.sub = { ...w.sub, status: "active", trial_end: null };
  ok((await both(T)) === "country,0" && (await short()) === "ch_B,cus_B,ch_B,B,500,country", "15d ...refused at once for its card: all of it is", await short());
  // ended while its first payment's dispute is open: won later, it is owed; lost, it isn't.  By the message, or the daily look
  for (const [how, cents] of [["won", 500], ["lost", 0]]) for (const by of ["the message", "the daily run, three months later"]) {
    await clear();
    s = does(w = paid({ disputed: true })); await P.look(db, s, B, () => T + DAY); w.sub = { ...w.sub, status: "canceled" };
    const e0 = await both(T + 2 * DAY), n0 = (await owed()).length, w0 = await P.paidLate(db, s, "cus_B", T + 2 * DAY);
    w.disputes = { ch_B: how };
    const l1 = await ends(); if (by === "the message") await P.paidLate(db, s, "cus_B", T + 3 * DAY); else await P.endAtStripe(db, s, T + 90 * DAY); await P.endAtStripe(db, s, T + 91 * DAY); await P.paidLate(db, s, "cus_B", T + 92 * DAY);
    ok(e0 === "ended,1" && n0 === 0 && w0 === true && l1.length === 1 && l1[0].held_why === "owed" && (await ends()).length === 0 && (await short()) === (cents ? `ch_B,cus_B,ch_B,B,500,${by === "the message" ? "dispute won" : "cancelled in the trial"}` : ""), `15d cancelled while its dispute is open, then ${how}, by ${by}: ${cents} cents, once`, [e0, n0, w0, l1, await short()]);
    // ...and with the account closed: its customer stays at Stripe until then
    await clear(); await close("cus_B", "closed"); await close("sub_B", "closed"); await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_B', 'cus_B', 'hash', 1, ?1)").bind(T).run();
    s = does(w = paid({ disputed: true })); await P.endAtStripe(db, s, T); const g0 = w.gone, h0 = (await ends())[0]?.held_why; await P.endAtStripe(db, s, T + DAY); const g1 = w.gone;
    w.disputes = { ch_B: how }; await P.endAtStripe(db, s, T + 2 * DAY);
    ok(!g0 && !g1 && h0 === "owed" && (cents ? !w.gone && /^ch_B,cus_B,ch_B,hash,500,/.test(await short()) : w.gone === true && (await short()) === ""), `15d closed while its dispute is open, then ${how}: the customer stays till then, ${cents} cents`, [g0, g1, h0, w.gone, await short()]);
  }
  // a part given back by hand before: what is left
  await clear();
  s = does(w = paid()); await db.batch(K.shutOut(db, B, T + 60)); w.charges[0] = { ...w.charges[0], amount_refunded: 100 };
  await P.endAtStripe(db, s, T + 60);
  ok((await short()) === "ch_B,cus_B,ch_B,B,400,blocked", "15d a part of it was given back already: the rest", await short());
  // a payment that has just come in, days late, while Stripe still says "past_due": never over.  Asked twice, then later
  for (const status of ["past_due", "unpaid"]) for (const day of [10, 11]) for (const then of ["active", status]) {
    await clear();
    const m = { trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY }; let n = 0;
    w = paid({ to: T }); w.sub = { ...w.sub, ...m, status }; pays(w);
    w.answer = (p) => (p.startsWith("subscriptions/") && ++n > 1 ? expanded({ ...w.sub, status: then }) : undefined);
    s = does(w); let state = "threw"; try { state = await P.look(db, s, B, () => T + day * DAY); } catch {}
    ok(state === (then === "active" ? "plan" : "threw") && n === 2 && (await G.hasPlan(db, B, T + day * DAY)) === (then === "active") && (await ends()).length === 0 && (await row(B)).over_id === null && w.did.length === 0, `15d paid on day ${day}, and Stripe says ${status}, then ${then}: ${then === "active" ? "a plan" : "it throws, and nothing is over"}`, [state, n]);
  }
  // one whose paid time ran out while Stripe still calls it active (its next word is late): not over
  await clear();
  s = does(w = paid()); w.sub = { ...w.sub, status: "active", trial_end: T - DAY, current_period_start: T - 40 * DAY, current_period_end: T - 9 * DAY };
  ok((await both(T)) === "ended,0" && w.did.length === 0 && (await row(B)).over_id === null, "15d still active at Stripe: it isn't ended there");

  // Stripe doesn't say what was paid: the subscription ends all the same, and stays on the list until it's written down
  await clear();
  const said = [], log = console.log;
  let mute = true;
  s = does(w = paid(EU, { answer: (p) => (mute && p.startsWith("customers/") ? new Response("", { status: 500 }) : undefined) }));
  await P.look(db, s, B, () => T);
  console.log = (x) => said.push(x);
  const l1 = await P.endAtStripe(db, s, T), quiet = said.length, status = w.sub.status, l2 = await P.endAtStripe(db, s, T + 2 * DAY);
  console.log = log;
  ok(l1 === 1 && status === "canceled" && l2 === 1 && quiet === 0 && said.length === 1 && /billing_owed_unknown/.test(said[0]) && (await owed()).length === 0, "15e no answer: ended, still on the list, and said in the log after a day", { l1, status, l2, said });
  mute = false;
  ok((await P.endAtStripe(db, s, T + 3 * DAY)) === 0 && (await short()) === "ch_B,cus_B,ch_B,B,500,country", "15e ...and written down once Stripe says it", await short());

  // a closed account (share/server.ts closing writes these two): its customer stays until the $5 is settled
  await clear(); await close(); await close("sub_B");
  s = does(w = paid({}, { subs: [sub({ id: "sub_B", customer: "cus_B" }), sub({ id: "sub_unknown", customer: "cus_B" })] }));
  const c1 = await P.endAtStripe(db, s, T), did = w.did.join();
  ok(c1 === 0 && did === "ask,DELETE sub_B,DELETE sub_unknown,ask,DELETE sub_B" && !w.gone && (await short()) === "ch_B,cus_B,ch_B,hash,500,closed in the trial" && (await ends()).map((r) => r.id).join() === "cus_B", "15f closed in the trial: everything it had ends, the $5 is written down, and the customer stays", { c1, did, owed: await short() });
  await P.endAtStripe(db, s, T + 5 * DAY);
  ok(w.did.join() === did, "15f ...nothing more is asked while it's owed", w.did);
  await settle();
  ok((await P.endAtStripe(db, s, T + 6 * DAY)) === 0 && w.gone === true && (await ends()).length === 0 && (await owed()).length === 1, "15f ...and once that is settled the customer is deleted, and nothing is owed again", w.did);
  // nothing unused: deleted at once.  Stripe silent: not deleted, and its subscriptions end
  await clear(); await close("cus_B", "closed");
  s = does(w = paid()); w.sub = { ...w.sub, status: "active", trial_end: T }; w.charges.push(charge({ id: "ch_B2", customer: "cus_B", created: T + 60 }));
  ok((await P.endAtStripe(db, s, T)) === 0 && w.gone === true && (await owed()).length === 0, "15g closed with nothing unused: the customer is deleted at once");
  await clear(); await close(); mute = true;
  s = does(w = paid({}, { subs: [sub({ id: "sub_B", customer: "cus_B" })], answer: (p) => (mute && p.startsWith("customers/") ? new Response("", { status: 500 }) : undefined) }));
  ok((await P.endAtStripe(db, s, T)) === 1 && !w.gone && w.did.join() === "ask,DELETE sub_B", "15g Stripe doesn't say: its subscription ends, and the customer isn't deleted", w.did);
  mute = false;
  ok((await P.endAtStripe(db, s, T + DAY)) === 0 && !w.gone && (await owed()).length === 1, "15g ...nor before it's written down and settled");
  // Stripe doesn't list the customer's subscriptions: the one we know ends by its own entry
  await clear(); await close(); await close("sub_B");
  s = does(w = paid({}, { answer: (p) => (p === "subscriptions" ? new Response("", { status: 500 }) : undefined) }));
  ok((await P.endAtStripe(db, s, T)) === 1 && !w.gone && w.sub.status === "canceled" && (await ends()).map((r) => r.id).join() === "cus_B", "15g its subscriptions can't be listed: the one we know ends all the same", w.did);
  // closed while it was owed already, for its card: one sum, listed once, and its hash is what the list says from then on
  await clear();
  s = does(w = paid(EU)); await P.look(db, s, B, () => T);
  await db.prepare("UPDATE billing_ends SET account_id = 'hash'").run(); await close();
  await P.endAtStripe(db, s, T);
  ok((await short()) === "ch_B,cus_B,ch_B,hash,500,country" || (await short()) === "ch_B,cus_B,ch_B,hash,500,closed in the trial", "15h closed while its $5 was being listed: once, by hash", await short());
  // an admin's block, which no look at Stripe goes before: what was paid is listed as for any other end
  const shut = async (id = B) => { await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(id).run(); await db.batch(K.shutOut(db, id, T + 60)); };
  await clear();
  s = does(w = paid()); await P.look(db, s, B, () => T); await shut();
  ok((await P.endAtStripe(db, s, T + 60)) === 0 && w.sub.status === "canceled" && (await short()) === "ch_B,cus_B,ch_B,B,500,blocked", "15i blocked in the trial: ended, and the $5 is written down", { did: w.did, owed: await short() });
  pays(w); await P.paidLate(db, s, "cus_B", T + 9 * DAY);
  ok(/;ch_B2,cus_B,ch_B2,B,500,paid after the end$/.test(await short()), "15i ...and so is a payment that comes after the block", await short());
  await clear();
  s = does(w = paid()); await shut();
  ok((await P.endAtStripe(db, s, T + 60)) === 0 && (await short()) === "ch_B,cus_B,ch_B,B,500,blocked", "15i ...blocked before anybody looked: the same, under the payment, which is asked for then", await short());
  await clear();
  s = does(w = paid()); w.sub = { ...w.sub, card: "FR" }; await P.look(db, s, B, () => T); await shut();
  ok((await P.endAtStripe(db, s, T + 60)) === 0 && w.sub.status === "canceled" && (await short()) === "ch_B,cus_B,ch_B,B,500,blocked", "15i ...one that was to stop with its trial ends now, and is listed as blocked", await short());
  // a payment that comes as we end it: Stripe's try succeeds between the look and the end, with the $5 in the same invoice
  const failing = (o = {}) => { const w = paid({ to: T }, { unpaid: [unpaid({ customer: "cus_B" })], ...o }); w.sub = { ...w.sub, status: "past_due", trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY }; return w; };
  const BOTH = "ch_B,cus_B,ch_B,B,500,paid after the end;ch_B2,cus_B,ch_B2,B,500,paid after the end";
  await clear();
  s = does(w = failing()); await P.look(db, s, B, () => T + 10 * DAY); pays(w);
  ok((await P.endAtStripe(db, s, T + 8 * DAY)) === 0 && w.sub.status === "canceled" && (await short()) === BOTH, "15k paid between the look and the end: both the payment and the $5 in its invoice are listed", await short());
  // ...by the link in Stripe's mail, a day after: a message says it, though the subscription is over
  await clear();
  s = does(w = failing()); await P.look(db, s, B, () => T + 10 * DAY); await P.endAtStripe(db, s, T + 7 * DAY);
  const day0 = await short(); await P.paidLate(db, s, "cus_B", T + 8 * DAY); const day1 = await short(); pays(w); await P.paidLate(db, s, "cus_B", T + 9 * DAY); const day2 = await short(); await P.paidLate(db, s, "cus_B", T + 10 * DAY);
  ok(day0 === "ch_B,cus_B,ch_B,B,500,first charge failed" && day1 === day0 && day2 === day0 + ";ch_B2,cus_B,ch_B2,B,500,paid after the end" && (await short()) === day2, "15k paid by the link a day after: listed, once, and the $5 not twice", [day0, day1, day2]);
  // ...given back or disputed by then: not owed
  for (const o of [{ amount_refunded: 500 }, { disputed: true }]) {
    await clear();
    s = does(w = failing()); await P.look(db, s, B, () => T + 10 * DAY); await P.endAtStripe(db, s, T + 7 * DAY); pays(w, o); await P.paidLate(db, s, "cus_B", T + 9 * DAY);
    ok((await short()) === day0, "15k a late payment that went back already isn't owed", [o, await short()]);
  }
  // the payments can't be read after the end: it has ended, and stays on the list until they can
  await clear();
  let deaf = false;
  s = does(w = failing({ answer: (p, q) => (deaf && p === "invoices" && q.get("status") === "paid" ? new Response("", { status: 500 }) : undefined) }));
  await P.look(db, s, B, () => T + 10 * DAY); deaf = true;
  const d1 = await P.endAtStripe(db, s, T + 7 * DAY), over = w.sub.status; pays(w); deaf = false;
  ok(d1 === 1 && over === "canceled" && (await P.endAtStripe(db, s, T + 8 * DAY)) === 0 && /ch_B2/.test(await short()), "15k the payments can't be read: ended all the same, and read again", [d1, over, await short()]);
  // a closed account whose invoice can still be paid: its customer stays until a person has voided it
  const over1 = () => db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_B', 'cus_B', 'hash', 1, ?1)").bind(T).run();
  await clear(); await close("cus_B", "closed"); await over1();
  s = does(w = failing());
  await P.endAtStripe(db, s, T + DAY); await settle(); await P.endAtStripe(db, s, T + 2 * DAY);
  const [e1] = await ends(), stays = w.gone;
  ok(!stays && e1?.held_why === "open invoice" && e1.held_at === T + DAY, "15l an invoice that can still be paid: the customer stays, settled or not, and the list says why and since when", e1);
  pays(w); await P.paidLate(db, s, "cus_B", T + 3 * DAY); await P.endAtStripe(db, s, T + 3 * DAY);
  ok(/ch_B2,cus_B,ch_B2,hash,500,paid after the end/.test(await short()) && !w.gone && (await ends())[0]?.held_why === "owed", "15l ...paid after the account was closed: listed by its hash, and the customer stays for that", await short());
  await settle(); await P.endAtStripe(db, s, T + 4 * DAY);
  ok(w.gone === true && (await ends()).length === 0 && (await db.prepare("SELECT 1 FROM billing_over").all()).results.length === 0, "15l ...settled, and nothing left to pay: deleted, and forgotten");
  // paid at the very moment its customer's open invoices are asked for: read after that, so it is listed, and the customer stays
  await clear(); await close("cus_B", "closed"); await over1();
  s = does(w = failing());
  await P.endAtStripe(db, s, T + DAY); await settle();
  { const real = s.payable.bind(s); s.payable = async (c) => { pays(w); s.payable = real; return real(c); }; }
  await P.endAtStripe(db, s, T + 9 * DAY);
  ok(!w.gone && /ch_B2,cus_B,ch_B2,hash,500,paid after the end/.test(await short()) && (await ends())[0]?.held_why === "owed", "15n paid as its open invoices are asked for: listed, and the customer stays", { gone: w.gone, owed: await short() });
  // how many payments there were, nobody knew, or a look had seen none: each payment is listed once, by its own id
  const known = async () => (await row(B)).paid_n;
  for (const end of ["blocked", "closed"]) for (const n of [null, 0]) {
    const over = async () => { if (end === "blocked") return shut(); await close("cus_B", "closed"); await close("sub_B", "closed"); await db.prepare("UPDATE billing_ends SET charge_id = NULL, account_id = ?1").bind(B).run(); await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_B', 'cus_B', ?1, 0, ?2)").bind(B, T + 60).run(); };
    const none = async (w) => { const l = [w.charges.splice(0), w.unpaid]; w.unpaid = []; if (n === 0) await P.look(db, s, B, () => T); ok((await known()) === n, `15o (known before: ${n})`, await known()); [w.charges, w.unpaid] = l; };
    await clear(); s = does(w = paid()); await none(w); await over();
    await P.endAtStripe(db, s, T + 60); await P.paidLate(db, s, "cus_B", T + DAY);
    ok((await short()) === `ch_B,cus_B,ch_B,B,500,${end}`, `15o ${end}, payments known ${n}: the $5 is listed once`, await short());
    await clear(); s = does(w = failing()); await none(w); await over();
    await P.endAtStripe(db, s, T + 60); pays(w); await P.paidLate(db, s, "cus_B", T + 9 * DAY);
    ok((await short()) === `ch_B,cus_B,ch_B,B,500,${end};ch_B2,cus_B,ch_B2,B,500,paid after the end`, `15o ${end}, payments known ${n}: a later payment is listed too`, await short());
  }
  // ...and with one or two earlier plans, used and over: what is owed is the current one's, never theirs
  const before = async (w, n) => { for (let i = 1; i <= n; i++) {
    await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES (?1, 'cus_B', 'hash', 1, ?2)").bind("sub_old" + i, T - i * 30 * DAY).run();
    w.charges.push(charge({ id: "ch_old" + i, of: "sub_old" + i, customer: "cus_B", created: T - (i * 30 + 60) * DAY, to: T - i * 30 * DAY })); } };
  const closes = async (sub = "sub_B") => { await close("cus_B", "closed"); await close("sub_B", "closed"); await db.prepare("UPDATE billing_ends SET charge_id = NULL, subscription_id = ?1").bind(sub).run(); await db.prepare("INSERT INTO billing_over (subscription_id, customer_id, account_id, paid_n, at) VALUES ('sub_B', 'cus_B', 'hash', 0, ?1)").bind(T).run(); };
  for (const n of [1, 2]) {
    await clear(); await closes(); s = does(w = paid()); await before(w, n); await P.endAtStripe(db, s, T + 60);
    ok((await short()) === "ch_B,cus_B,ch_B,hash,500,closed", `15p closed, with ${n} earlier: listed once, under its own payment`, await short());
    await clear(); await closes(); s = does(w = paid()); w.charges = []; await before(w, n); await P.endAtStripe(db, s, T + 60);
    ok((await short()) === "" && w.gone === true, `15p ...and the current one was never paid: nothing is owed, for none of ${n} earlier either`, await short());
  }
  await clear(); await close("cus_B", "closed"); await db.prepare("UPDATE billing_ends SET charge_id = NULL, subscription_id = NULL").run(); s = does(w = paid()); await before(w, 1); await P.endAtStripe(db, s, T + 60);
  ok((await short()) === "" && w.gone === true, "15p closed with no subscription: nothing is owed", await short());
  await clear(); await closes(); s = does(w = paid()); w.charges = []; await before(w, 1);
  await db.prepare("INSERT INTO billing_owed (ref, customer_id, charge_id, account_id, cents, why, at) VALUES ('ch_old1', 'cus_B', 'ch_old1', 'hash', 500, 'cancelled in the trial', ?1)").bind(T - 30 * DAY).run();
  await P.endAtStripe(db, s, T + 60);
  ok((await short()) === "ch_old1,cus_B,ch_old1,hash,500,cancelled in the trial", "15p one that is listed already, from an earlier one: not a second time", await short());
  // the reason "country" is about that subscription only: a later one with another card, cancelled in the trial, isn't
  await clear(); await db.prepare("UPDATE billing_accounts SET eu_at = 5, eu_id = 'sub_old'").run();
  s = does(w = paid()); await P.look(db, s, B, () => T); w.sub = { ...w.sub, status: "canceled" };
  ok((await both(T + DAY)) === "ended,0" && /cancelled in the trial$/.test(await short()) && (await row(B)).eu_at === 5, "15m an earlier subscription's card from the EU isn't this one's reason", await short());
  // the database can't write it down: the customer isn't deleted
  await clear(); await close();
  s = does(w = paid());
  const broken = { prepare: (q) => { if (/INSERT INTO billing_owed/.test(q)) throw new Error("D1"); return db.prepare(q); }, batch: (l) => db.batch(l) };
  ok((await P.endAtStripe(broken, s, T)) === 1 && !w.gone && (await owed()).length === 0, "15i our database fails: the customer isn't deleted");
  // deleted at Stripe by a person: off the list, and said
  await clear(); await close();
  s = does(w = paid({}, { gone: true })); said.length = 0; console.log = (x) => said.push(x);
  const g = await P.endAtStripe(db, s, T), kept = (await ends())[0]?.held_why; await settle(); const g2 = await P.endAtStripe(db, s, T + DAY); console.log = log;
  ok(g === 0 && kept === "owed" && (await short()) === "ch_B,cus_B,ch_B,hash,500,closed in the trial" && g2 === 0 && said.filter((x) => /billing_customer_gone/.test(x)).length === 2 && (await ends()).length === 0, "15j deleted at Stripe by somebody else: said, what we owe is listed all the same, and once that is settled it is off the list", [g, kept, g2, said]);
  // ...and where Stripe says nothing of its subscription any more either: off the list
  await clear(); await close(); { const l = await P.endAtStripe(db, does(paid({}, { gone: true, answer: (p) => (p.startsWith("subscriptions/") || p === "invoices" ? new Response("{}", { status: 404 }) : undefined) })), T); ok(l === 0 && (await ends()).length === 0, "15j ...with nothing more to be read of it: off the list too", l); }
}
{
  // ---- 16: the terms, and a person's own plan
  const env = (o = {}) => ({ SHARE_DB: db, AUTH_ENV: "dev", STRIPE_MODE: "test", STRIPE_KEY: KEY, ...SOLD, ...SHOP, PLANS_SOLD: "yes", ...o });
  ok(JSON.stringify(M.termsOf(env())) === JSON.stringify(TERMS) && M.payments(env()).terms.coupon === "first-off" && M.paymentsOn(env()) && M.plansSold(env()), "16a the terms, from the settings", M.termsOf(env()));
  for (const k of Object.keys(SOLD)) for (const v of [undefined, "", "0", "-5", "5.5", "1e3", " 500", "0500", "five", "9".repeat(16)]) ok(M.termsOf(env({ [k]: v })) === null && !M.paymentsOn(env({ [k]: v })) && !M.plansSold(env({ [k]: v })), `16a ${k} is ${JSON.stringify(v)}: no payments at all`);
  ok(M.termsOf(env({ FIRST_CENTS: "1001" })) === null, "16a a first payment of more than a month: no payments");
  for (const k of ["TRIAL_BYTES", "PLAN_BYTES"]) ok(M.termsOf(env({ [k]: String(G.GRANT_STORAGE_MAX) })) !== null && M.termsOf(env({ [k]: String(G.GRANT_STORAGE_MAX + 1) })) === null, `16a ${k}: as much as a grant may have, and not a byte more`);
  for (const v of [undefined, "", "no", "YES", "1", "true"]) ok(!M.plansSold(env({ PLANS_SOLD: v })) && M.paymentsOn(env({ PLANS_SOLD: v })), "16a on sale by the one word alone; the payments go on", v);
  for (const [k, l] of Object.entries({ STRIPE_PRICE_FIRST: ["10", "price_a/b", SHOP.STRIPE_PRICE_MONTH], STRIPE_PRICE_MONTH: ["prod_1"], STRIPE_COUPON: ["a b"], STRIPE_PORTAL: ["x"], NOT_SOLD_TO: ["GB,uk"] })) for (const v of [...(k === "NOT_SOLD_TO" ? [] : [undefined, ""]), ...l])
    ok(!M.plansSold(env({ [k]: v })) && M.paymentsOn(env({ [k]: v })), `16a ${k} is ${JSON.stringify(v)}: nothing on sale; the payments go on`);
  ok(M.saleOf(env({ NOT_SOLD_TO: "GB, NO" })).notTo.join() === "GB,NO", "16a where else we don't sell yet");
  for (const o of [{ STRIPE_KEY: undefined }, { AUTH_ENV: "prod" }, { STRIPE_MODE: "live" }, { SHARE_DB: undefined }, { STRIPE_KEY: "sk_test_" + "k".repeat(20) }]) ok(!M.plansSold(env(o)) && !M.paymentsOn(env(o)), "16a nothing on sale without the payments' own settings", Object.keys(o));

  const wipe = async () => { for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards"]) await db.prepare("DELETE FROM " + t).run(); await db.prepare("UPDATE accounts SET disabled = NULL, deleting = NULL").run(); };
  const has = async (w) => { await wipe(); await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, 'cus_B', 'sub_B', ?2, ?3)").bind(B, T, F0).run(); return w; };
  const said = [], log = console.log;
  const ask = async (w, { now = T, who = { kind: "ok", id: B }, e = env(), method = "GET", held = new Map(), f = fake(w) } = {}) => {
    console.log = (x) => said.push(x);
    try { const r = await W.handleBilling(new Request("https://x.example/api/billing/plan", { method }), e, { waitUntil() {} }, { fetch: f, nowS: () => now, session: async () => who, held }); return r && { status: r.status, cache: r.headers.get("cache-control"), ...(r.status === 405 ? {} : await r.json()) }; } finally { console.log = log; }
  };
  const bill = (o = {}) => ({ object: "invoice", livemode: false, subscription: "sub_B", currency: "usd", status: "open", created: T, amount_remaining: 550, tax: 50, total_discount_amounts: [{ amount: 500 }], next_payment_attempt: null, period_end: T + 14 * DAY, ...o });
  const FULL = { amount_remaining: 1100, tax: 100, total_discount_amounts: [] };
  const shows = async (what, w, want, o) => { const r = await ask(w, o), got = Object.fromEntries(Object.keys(want).map((k) => [k, r?.[k]])); ok(r?.status === 200 && r.cache === "no-store" && JSON.stringify(got) === JSON.stringify(want) && !/(cus|sub|ch|in|pm)_/.test(JSON.stringify({ ...r, not_sold_to: 0, may_buy: 0 }).replace(/"[a-z_]+":/g, "")), "16b " + what, r); return r; };

  await wipe();
  const offer = { first_cents: 500, days: 14, month_cents: 1000, currency: "usd" };
  const n0 = await shows("nobody's customer: none, and what one can buy", {}, { state: "none", until: null, next: null, card: null, offer, may_buy: true });
  ok(n0.not_sold_to.length === 27, "16b ...and where we don't sell yet", n0.not_sold_to);
  await shows("nothing on sale: none, and no offer", {}, { state: "none", offer: null, may_buy: false }, { e: env({ PLANS_SOLD: "no" }) });
  const admin = (o) => db.prepare("INSERT INTO grants (id, account_id, storage_bytes, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5, 'admin', ?1, 1, 'x')").bind("c".repeat(26), B, 5, T - DAY, T + 90 * DAY).run();
  await admin(); await shows("given by an admin", {}, { state: "grant", until: T + 90 * DAY, may_buy: true });

  let w = await has({ ...of("B"), next: bill(), full: FULL }); w.sub.card = "US";
  await shows("in the trial: the next charge with its tax, and the months after it", w, { state: "trial", until: T + 14 * DAY, next: { at: T + 14 * DAY, cents: 550, tax_cents: 50 }, later: { cents: 1100, tax_cents: 100 }, late: null, card: { brand: "visa", last4: "4242" }, ended_at: null, may_buy: false });
  w.next = bill({ next_payment_attempt: T + 5, tax: null, total_discount_amounts: [] });
  await shows("no tax and no discount: every month the same", w, { state: "trial", next: { at: T + 5, cents: 550, tax_cents: 0 }, later: null });
  w.sub = { ...w.sub, cancel_at_period_end: true };
  await shows("cancelled in the trial: until its end, and nothing next", w, { state: "cancelled", until: T + 14 * DAY, trial: true, next: null, why: null, may_buy: false }, { now: T + 61 });
  w.sub = { ...w.sub, cancel_at_period_end: false, card: "FR" };
  await shows("a card we can't take a next month from: it ends too, and why", w, { state: "cancelled", until: T + 14 * DAY, trial: true, next: null, why: "country" }, { now: T + 122 });

  const month = { status: "active", trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY, card: "US" };
  const paidMonth = async (o = {}, c = {}) => { const w = await has({ ...of("B"), next: bill({ ...FULL, period_end: T + 31 * DAY }) }); w.charges[0].to = T; w.charges.push(charge({ id: "ch_B2", customer: "cus_B", ...c })); w.sub = { ...w.sub, ...month, ...o }; return w; };
  w = await paidMonth(); await shows("a month", w, { state: "plan", until: T + 31 * DAY, next: { at: T + 31 * DAY, cents: 1100, tax_cents: 100 }, later: null });
  w = await paidMonth({ status: "past_due" }); w.charges.pop(); w.open = [bill()];
  await shows("a charge that failed: how much, since when, and the last day", w, { state: "late", until: T + 10 * DAY, late: { cents: 550, since: T }, next: null, card: { brand: "visa", last4: "4242" }, may_buy: false }, { now: T + DAY });
  w = await paidMonth({}, { disputed: true }); await shows("disputed: on hold, nothing next", w, { state: "disputed", until: null, next: null, may_buy: false });
  w = await paidMonth({ pause_collection: { behavior: "void" } }); w.charges.pop(); await shows("paused by us", w, { state: "paused", until: null, next: null, may_buy: false });
  w = await has(of("B")); w.charges[0].review = { object: "review", id: "prv_1", open: true }; await shows("its payment is checked", w, { state: "review", until: null, may_buy: false });
  w = await has({ ...of("B"), charges: [] }); w.sub.status = "incomplete"; await shows("nothing paid yet: we're waiting, and nobody pays twice", w, { state: "checking", may_buy: false });
  w.open = [bill({ total_discount_amounts: [] })]; await shows("nothing paid yet, as the bank waits: how much", w, { state: "unpaid", late: { cents: 550, since: T }, may_buy: false }, { now: T + 5 });
  w = await has(of("B")); await look(w, B); w.sub.status = "canceled"; await shows("ended: when, and one can buy again", w, { state: "ended", ended_at: T + 61, why: null, until: null, may_buy: true }, { now: T + 61 });
  { const r = fake(w); await shows("...for good: Stripe isn't asked again", w, { state: "ended", ended_at: T + 61 }, { now: T + 999, f: r }); ok(r.asked.length === 0, "16b ...at all", r.asked); }
  await admin(); await shows("ended, and given by an admin since: that", w, { state: "grant", until: T + 90 * DAY, ended_at: T + 61 }, { now: T + 999 });
  w = await has({ ...of("B"), charges: [charge({ id: "ch_B", customer: "cus_B", amount_refunded: 500 })] }); await shows("given back: ended, and why", w, { state: "ended", ended_at: T, why: "refunded" });

  // who asks, and what can't be read: never "none"
  for (const [what, who, st] of [["signed out", { kind: "none" }, 401], ["the sign-in can't be checked", { kind: "unavailable" }, 503]]) { const f = fake({}), r = await ask({}, { who, f }); ok(r.status === st && r.state === undefined && r.cache === "no-store" && f.asked.length === 0, `16c ${what}: ${st}`, r); }
  { console.log = () => {}; const r = await W.handleBilling(new Request("https://x.example/api/billing/plan"), env(), { waitUntil() {} }, {}); console.log = log; ok(r.status === 401, "16c no cookie, by the site's own sign-in: 401", r.status); }
  ok((await ask({}, { method: "POST" })).status === 405 && (await ask({}, { e: env({ STRIPE_KEY: undefined }) })) === null, "16c a POST: 405; without payments: no such address");
  w = await has({ ...of("B"), next: bill(), full: FULL }); await look(w, B);
  for (const [what, answer, now] of [["Stripe is down", () => new Response("", { status: 500 }), T + 1], ["...as it is looked at anew", () => new Response("", { status: 500 }), T + 100], ["the next charge can't be read", (p) => (p === "invoices/upcoming" ? new Response("", { status: 404 }) : undefined), T + 1], ["...or is another's", (p) => (p === "invoices/upcoming" ? bill({ subscription: "sub_A" }) : undefined), T + 1], ["...or in euros", (p) => (p === "invoices/upcoming" ? bill({ currency: "eur" }) : undefined), T + 1]]) { const r = await ask({ ...w, answer }, { now }); ok(r.status === 503 && r.state === undefined, `16c ${what}: 503`, r); }
  { const r = await ask(w, { e: env({ SHARE_DB: { prepare: () => { throw new Error("D1"); } } }) }); ok(r.status === 503 && r.state === undefined, "16c the database is down: 503", r); }
  // a page that asks again and again, in two tabs: one reading in ten seconds for each person; one that failed isn't kept
  { const held = new Map(), f = fake(w), again = (o) => ask(w, { held, f, ...o }); await Promise.all([again(), again(), again()]); const n = f.asked.length; await again({ now: T + 9 }); const m = f.asked.length; await again({ now: T + 10 });
    ok(n === 3 && m === n && f.asked.length > n, "16d asked three times at once, and again: read once in ten seconds", [n, m, f.asked]);
    ok((await again({ who: { kind: "ok", id: A }, now: T + 10 })).state === "none", "16d ...and nobody gets another's");
    const bad = new Map(); await ask({ ...w, answer: () => new Response("", { status: 500 }) }, { held: bad }); ok((await ask(w, { held: bad })).state === "trial", "16d ...a failure isn't kept"); }

  // what the menu is told
  const words = async (o, who = B) => JSON.stringify(await M.billingWords(env(o), who));
  ok((await words({})) === '{"billing":true,"plans_sold":true}' && (await words({ PLANS_SOLD: "no" })) === '{"billing":true}' && (await words({ PLANS_SOLD: "no" }, A)) === "{}" && (await words({ STRIPE_KEY: undefined })) === "{}", "16e on sale; no longer, and this account has bought; and hasn't; no payments");
  await wipe();
}
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} billing checks passed`);
process.exit(failures ? 1 : 0);
