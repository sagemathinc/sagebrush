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
const [E, S, P, G, W] = await Promise.all(["events.ts", "stripe.ts", "plan.ts", "../share/grants.ts", "server.ts"].map(load));
rmSync(tmp, { recursive: true, force: true });

const T = 1_800_000_000, DAY = 86400;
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
// (`card`: the customer's card for the next month, `own`: the subscription's own; both come expanded, as they are asked for)
const pm = (country) => (country === undefined ? null : { object: "payment_method", id: "pm_1", card: { country, fingerprint: "cardN" } });
const expanded = ({ card, own, ...s }) => ({ ...s, default_payment_method: pm(own), customer: typeof s.customer === "string" ? { object: "customer", id: s.customer, invoice_settings: { default_payment_method: pm(card) } } : s.customer });
const sub = (o = {}) => ({ object: "subscription", id: "sub_A", livemode: false, customer: "cus_A", status: "trialing", trial_end: T + 14 * DAY, current_period_start: T, current_period_end: T + 14 * DAY, cancel_at_period_end: false, cancel_at: null, ...o });
const charge = (o = {}) => ({ object: "charge", id: "ch_1", livemode: false, customer: "cus_A", status: "succeeded", captured: true, currency: "usd", created: T, amount_captured: 500, amount_refunded: 0, disputed: false, payment_method_details: { card: { fingerprint: "cardA", country: "US" } }, ...o });
const list = (data, more = false) => ({ object: "list", data, has_more: more });
// (a subscription's paid invoices, the newest first: the trial's first day may have one of nothing; a charge belongs to
// the subscription that is asked about, unless it says another in `of`)
const invoices = (w, q) => {
  if (q.has("customer")) return (w.unpaid ?? []).filter((x) => x.status === q.get("status"));
  if (q.get("status") !== "paid" || q.get("expand[]") !== "data.charge") return [];
  const one = (c, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", currency: "usd", starting_balance: -(c?.credit ?? 0), ending_balance: 0, subscription: q.get("subscription"), charge: c });
  return [...(w.charges ?? []).filter((c) => (c.of ?? w.sub?.id ?? "sub_A") === q.get("subscription")), null].map(one).reverse();
};
const fake = (w) => { const f = async (url, init) => {
  f.asked.push(url.slice("https://api.stripe.com/v1/".length)); f.init = init;
  if (w.before) await w.before(f.asked.length);
  const u = new URL(url), p = u.pathname.slice(4), answer = w.answer?.(p, u.searchParams)
    ?? (p.startsWith("subscriptions/") ? w.sub && expanded(w.sub) : p === "subscriptions" ? list(w.subs ?? []) : p.startsWith("customers/") ? { object: "customer", id: p.slice(10), livemode: false, currency: "usd", balance: w.balance ?? 0 } : p.startsWith("charges/") ? (w.charges ?? []).find((c) => c.id === p.slice(8)) : p === "invoices" ? list(invoices(w, u.searchParams)) : p === "radar/early_fraud_warnings" ? list((w.warned ?? []).filter((c) => c === u.searchParams.get("charge")).map((c) => ({ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }))) : null);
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
  for (const [what, x] of Object.entries({ "another customer's": { customer: "cus_B" }, "in euros": { currency: "eur" }, "with a fraction": { amount_captured: 500.5 }, "less than nothing": { amount_captured: -1 }, "live": { livemode: true }, "with no word on a dispute": { disputed: null }, "with no status": { status: undefined }, "of a status we don't know": { status: "wild" }, "with no word on how it was paid": { payment_method_details: undefined }, "with no word on its card's number": { payment_method_details: { card: { country: "US" } } }, "nor on its country": { payment_method_details: { card: { fingerprint: "cardA" } } } }))
    ok(await throws(() => stripe({ charges: [charge(x)] }).charges("sub_A", "cus_A"), "invalid"), `2e a charge ${what}: refused`);
  ok((await stripe({ charges: [charge({ status: "failed" }), charge({ status: "pending" }), charge({ captured: false })] }).charges("sub_A", "cus_A")).length === 0, "2f failed, pending or only held: nothing was taken");
  {
    // 250 invoices, ten a page, the newest first
    const all = Array.from({ length: 250 }, (_, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", starting_balance: 0, ending_balance: 0, subscription: "sub_A", charge: charge({ id: "ch_" + i, created: T + 250 - i }) }));
    const paged = (more) => (p, q) => { const i = q.get("starting_after") ? all.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0; return list(all.slice(i, i + Number(q.get("limit"))), more ?? i + Number(q.get("limit")) < 250); };
    const s = stripe({ answer: paged() }), c = await s.charges("sub_A", "cus_A");
    ok(c.length === 250 && c[0].id === "ch_249" && s.f.asked.length === 25, "2g a long list is read to its end", [c.length, s.f.asked]);
    ok(await throws(() => stripe({ answer: () => list(all.slice(0, 10), true) }).charges("sub_A", "cus_A"), "invalid"), "2g one that never ends is no answer");
    // a hundred invoices at the size that Stripe's answers have, with our own texts on them: more than one answer may be, and read all the same
    const big = all.slice(0, 100).map((x) => ({ ...x, lines: { data: ["i".repeat(8000)] }, charge: { ...x.charge, metadata: { a: "c".repeat(6000) } } }));
    const years = stripe({ answer: (p, q) => { const i = q.get("starting_after") ? big.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0, n = Number(q.get("limit")); return list(big.slice(i, i + n), i + n < 100); } });
    ok(JSON.stringify(big).length > S.ANSWER_MAX_BYTES && (await years.charges("sub_A", "cus_A")).length === 100, "2g a hundred invoices of real size: all are read", JSON.stringify(big).length);
    ok(await throws(() => stripe({ answer: () => list([{ ...all[0], status: "open" }]) }).charges("sub_A", "cus_A"), "invalid") && await throws(() => stripe({ answer: () => list([{ ...all[0], charge: undefined }]) }).charges("sub_A", "cus_A"), "invalid"), "2g nor an invoice that isn't paid, or that says nothing of its charge");
    const warns = (c) => stripe({ answer: () => list([{ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }]) }).warned("ch_1");
    ok((await warns("ch_1")) === true && (await throws(() => warns("ch_2"), "invalid")) && (await throws(() => warns(undefined), "invalid")), "2g a warning about another charge is no answer");
    const paysNext = async (o) => (await stripe({ sub: sub(o) }).subscription("sub_A")).country;
    ok((await paysNext({ card: "DE" })) === "DE" && (await paysNext({ own: "US", card: "DE" })) === "US" && (await paysNext({ own: null })) === null, "2g the card of the next month: the subscription's own, or else the customer's");
    ok(await throws(() => stripe({ answer: () => list([], true) }).charges("sub_A", "cus_A"), "invalid"), "2g nor one that says there's more and gives nothing");
    ok(await throws(() => stripe({ answer: () => list([{ ...all[0], subscription: "sub_B" }]) }).charges("sub_A", "cus_A"), "invalid"), "2g nor another subscription's invoice");
  }
  for (const st of [401, 403, 429, 500, 503]) ok(await throws(() => stripe({ answer: () => new Response("", { status: st }) }).subscription("sub_A"), "unavailable"), `2h ${st}: ask again later`);
  ok(await throws(() => stripe({ answer: () => new Error("net") }).subscription("sub_A"), "unavailable"), "2h not reached: ask again later");
  for (const st of [302, 400, 404]) ok(await throws(() => stripe({ answer: () => new Response(null, { status: st }) }).subscription("sub_A"), "invalid"), `2i ${st}: no answer`);
  ok(await throws(() => stripe({ answer: () => new Response("x".repeat(S.ANSWER_MAX_BYTES + 1)) }).subscription("sub_A"), "invalid") && await throws(() => stripe({ answer: () => new Response("<html>") }).subscription("sub_A"), "invalid"), "2j too long, or no JSON");
  const p = stripe({ sub: sub() });
  for (const bad of ["sub_A/../x", "sub_A?x", "", null, "cus_A"]) ok(await throws(() => p.subscription(bad), "invalid"), "2k an id that isn't one", bad);
  ok(p.f.asked.length === 0, "2k ...and Stripe isn't asked");
}

// ---- 3: the rule
{
  const facts = (s = {}, c = [{}], warned = false) => ({ sub: { id: "sub_A", customer: "cus_A", status: "trialing", trialEnd: T + 14 * DAY, periodStart: T, periodEnd: T + 14 * DAY, endsAt: null, country: null, ...s }, charges: c.map((x, i) => ({ id: "ch_" + i, at: T + i, captured: 500, refunded: 0, disputed: false, card: { fingerprint: "cardA", country: "US" }, ...x })), warned });
  const d = (f, now = T) => { const r = P.decide(f, now); return r.until === null ? r.state : [r.state, (r.until - T) / DAY, r.bytes / 1e9].join(); };
  const month = { status: "active", trialEnd: T, periodStart: T, periodEnd: T + 31 * DAY };
  const rows = {
    "a trial: 20 GB, to its end and two days": [facts(), "trial,16,20"],
    "a trial cancelled: to its end": [facts({ endsAt: T + 14 * DAY }), "trial,14,20"],
    "a paid month: 100 GB, to its end and two days": [facts(month, [{}, { captured: 500 }]), "plan,33,100"],
    "a paid month, cancelled: to its end": [facts({ ...month, endsAt: T + 31 * DAY }), "plan,31,100"],
    "a charge that failed: a week from the month's first day": [facts({ ...month, status: "past_due" }), "late,7,100"],
    "...after a trial that no month followed, with the trial's room": [facts({ ...month, status: "past_due", trialEnd: T + 1 }), "late,7,20"],
    "...and after a month that was paid, with the plan's": [facts({ ...month, status: "past_due", trialEnd: T }, [{ at: T - 14 * DAY }, { at: T + 3600 }]), "late,7,100"],
    "...as with one that never had a trial": [facts({ ...month, status: "past_due", trialEnd: null }), "late,7,100"],
    "cancelled and over": [facts({ status: "canceled" }), "ended"], "unpaid": [facts({ status: "unpaid" }), "ended"], "never finished": [facts({ status: "incomplete" }), "ended"], "paused": [facts({ status: "paused" }), "ended"],
    "nothing paid": [facts({}, []), "unpaid"], "too little paid": [facts({}, [{ captured: 499 }]), "short"], "...and a whole month after it": [facts(month, [{ captured: 499 }, { captured: 1000 }]), "short"],
    "the first payment given back": [facts({}, [{ refunded: 500 }]), "refunded"], "a part of the first": [facts({}, [{ refunded: 1 }]), "refunded"],
    "a later month given back: goodwill, the plan goes on": [facts(month, [{}, { captured: 1000, refunded: 1000 }]), "plan,33,100"], "a part of it": [facts(month, [{}, { captured: 1000, refunded: 1 }]), "plan,33,100"],
    "a charge that failed, and an end that was set before the week is over": [facts({ ...month, status: "past_due", endsAt: T + 2 * DAY }), "late,2,100"],
    "an end set in the middle of the month": [facts({ ...month, endsAt: T + 5 * DAY }), "plan,5,100"], "one that is far away": [facts({ ...month, endsAt: T + 300 * DAY }), "plan,33,100"],
    "a later month paid from the EU: to its end, no further": [facts(month, [{ at: T - 14 * DAY }, { card: { fingerprint: "x", country: "FR" } }]), "plan,31,100"],
    "a card from the EU for the next month": [facts({ ...month, country: "FR" }, [{ at: T - 14 * DAY }, {}]), "plan,31,100"], "...in the trial": [facts({ country: "FR" }), "trial,14,20"],
    "...when the month isn't paid yet": [facts({ ...month, country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or its charge failed": [facts({ ...month, status: "past_due", country: "FR" }, [{ at: T - 14 * DAY }]), "country"],
    "disputed": [facts({}, [{ disputed: true }]), "disputed"], "a later one disputed": [facts(month, [{}, { disputed: true }]), "disputed"], "a warning of fraud": [facts(month, [{}], true), "fraud"],
    "a card from the EU": [facts({}, [{ card: { fingerprint: "x", country: "DE" } }]), "country"], "...whose number Stripe doesn't say": [facts(month, [{ card: { fingerprint: null, country: "DE" } }]), "country"], "from Britain": [facts({}, [{ card: { fingerprint: "x", country: "GB" } }]), "trial,16,20"],
  };
  for (const [what, [f, want]] of Object.entries(rows)) ok(d(f) === want, "3 " + what, d(f));
  ok(d(facts({ endsAt: T + 14 * DAY }), T + 14 * DAY - 1) === "trial,14,20" && d(facts({ endsAt: T + 14 * DAY }), T + 14 * DAY) === "ended" && d(facts(), T + 16 * DAY) === "ended" && d(facts({ ...month, status: "past_due" }), T + 7 * DAY) === "ended", "3 and over when it is over");
}

// ---- 4: written, with a real D1
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: "b", modules: true, script: "export default { fetch: () => new Response() }", compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"] }] }));
const db = await mf.getD1Database("SHARE_DB");
for (const { path } of migrations()) for (const s of readFileSync(path, "utf8").replace(/--.*$/gm, "").split(";").map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const F0 = "a".repeat(26);
for (const [a, x] of [[A, "A"], [B, "B"], [C, "C"], [D, "D"]]) {
  await db.prepare("INSERT INTO accounts (account_id, created, last_login) VALUES (?1, 1, 1)").bind(a).run();
  await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, ?2, ?3, ?4, ?5)").bind(a, "cus_" + x, "sub_" + x, T, F0).run();
}
const of = (x, card = "card" + x) => ({ sub: sub({ id: "sub_" + x, customer: "cus_" + x }), charges: [charge({ id: "ch_" + x, customer: "cus_" + x, payment_method_details: { card: { fingerprint: card, country: "US" } } })] });
const grants = async (a) => (await db.prepare("SELECT storage_bytes, valid_until, revoked_at, revoke_reason, source_ref FROM grants WHERE account_id = ?1 AND source = 'stripe' ORDER BY rowid").bind(a).all()).results;
const row = (a) => db.prepare("SELECT * FROM billing_accounts WHERE account_id = ?1").bind(a).first();
const audit = async (a) => (await db.prepare("SELECT x.action, x.detail FROM grant_audit x JOIN grants g ON g.id = x.grant_id WHERE g.account_id = ?1 ORDER BY x.id").bind(a).all()).results.map((r) => r.action + ":" + r.detail).join();
const look = (w, a, now = T) => P.look(db, stripe(w), a, () => now);
{
  const w = of("A");
  ok((await G.hasPlan(db, A, T)) === false && (await look(w, A)) === "trial" && (await G.hasPlan(db, A, T)) === true, "4a the $5 is paid: a trial, and the account has a plan");
  const t = await G.grantTotals(db, A, T);
  ok(t.storage_bytes === 20e9 && t.remote && !t.gpu && !t.private_links, "4a ...20 GB and remote, nothing else", t);
  ok((await look(w, A, T + 60)) === "trial" && (await grants(A)).length === 1 && (await row(A)).trial_at === T && (await row(A)).checked_at === T + 60, "4b looking again writes no second grant, and the trial began when it began");
  ok((await Promise.all([1, 2, 3, 4].map(() => look(w, A, T + 70)))).every((x) => x === "trial") && (await grants(A)).length === 1, "4c four looks at once: still one");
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
  for (const answer of [() => new Response("", { status: 500 }), () => new Error("net"), () => new Response("{}", { status: 404 }), (p) => (p.startsWith("radar") ? new Response("", { status: 403 }) : undefined)]) ok(await throws(() => look({ ...w, answer }, B, T + 15 * DAY)), "5b Stripe doesn't answer: it throws");
  ok(await throws(() => look({ ...w, sub: { ...w.sub, customer: "cus_A" } }, B, T + 15 * DAY)), "5b a subscription of another customer: it throws");
  ok(JSON.stringify([await grants(B), await row(B)]) === before, "5b ...and the plan is as it was");
  // a dispute: over for good, though it is settled later or the warning is out of sight; a new subscription is a new one
  w.charges[1] = { ...w.charges[1], disputed: true };
  ok((await look(w, B, T + 16 * DAY)) === "disputed" && !(await G.hasPlan(db, B, T + 16 * DAY)), "5c a dispute ends the plan");
  w.charges[1] = { ...w.charges[1], disputed: false };
  const still = stripe(w);
  ok((await P.look(db, still, B, () => T + 17 * DAY)) === "disputed" && !(await G.hasPlan(db, B, T + 17 * DAY)) && still.f.asked.length === 0, "5d settled: this subscription stays over, and Stripe needn't be asked");
  await db.prepare("UPDATE billing_accounts SET subscription_id = 'sub_B2' WHERE account_id = ?1").bind(B).run();
  const next = { ...w, sub: { ...w.sub, id: "sub_B2" } };
  ok((await look(next, B, T + 17 * DAY)) === "plan" && (await G.hasPlan(db, B, T + 17 * DAY)), "5e but a new one is a plan");
  // four months: a warning about any of them counts, not the first and the last two's alone
  const four = { ...next, charges: [0, 1, 2, 3].map((i) => ({ ...w.charges[1], id: "ch_m" + i, created: T - (3 - i) * 30 * DAY })) };
  for (const c of ["ch_m0", "ch_m1", "ch_m2", "ch_m3"]) ok((await P.facts(stripe({ ...four, warned: [c] }), "cus_B", "sub_B2", T)).warned, `5f a warning about ${c}: seen`);
  const old = stripe({ ...four, charges: Array.from({ length: 60 }, (_, i) => ({ ...w.charges[1], id: "ch_o" + i, created: T - i * 30 * DAY })) });
  await P.facts(old, "cus_B", "sub_B2", T);
  ok(old.f.asked.filter((x) => x.startsWith("radar")).length === 7, "5f five years: the first, and those of the last half year", old.f.asked.filter((x) => x.startsWith("radar")).length);
  ok((await look({ ...four, warned: ["ch_m1"] }, B, T + 18 * DAY)) === "fraud" && !(await G.hasPlan(db, B, T + 18 * DAY)), "5f the bank warns of fraud: it ends");
  ok((await look({ ...four, charges: [...four.charges, { ...w.charges[1], id: "ch_m4" }] }, B, T + 19 * DAY)) === "fraud", "5f ...for good");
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
  w.charges[0].payment_method_details = { us_bank_account: {} };
  const anew = () => db.prepare("UPDATE billing_accounts SET over_id = NULL WHERE account_id = ?1").bind(C).run();
  await anew();
  ok((await look(w, C)) === "card", "7b a way to pay that has no fingerprint: none");
  w.charges[0].payment_method_details = { card: { fingerprint: "cardA", country: "US" } };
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
  const s = new S.Stripe({ key: KEY, live: false }, async (u, i) => { seen.push(u); return seen.length > 3 ? fake(ended)(u, i) : f(u, i); });
  ok((await P.look(db, s, A, () => T + 101)) === "ended" && !(await G.hasPlan(db, A, T + 101)) && seen.length === 6, "8 whoever read before another wrote reads again", seen.length);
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
    short: one({ amount_captured: 499 }), refunded: one({ amount_refunded: 500 }), disputed: one({ disputed: true }), fraud: { ...of("B"), warned: ["ch_B"] },
    country: one({ payment_method_details: { card: { fingerprint: "cardB", country: "FR" } } }), card: one({ payment_method_details: {} }), blocked: of("B"),
  };
  for (const [state, w] of Object.entries(cases)) {
    await fresh("B", B);
    if (state === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    ok((await look(w, B)) === state && (await ends()) === "sub_B" && !(await G.hasPlan(db, B, T)), `10a ${state}: no plan, and the subscription is to end at Stripe`, await ends());
    await look(w, B); await db.prepare("DELETE FROM billing_ends").run(); await db.prepare("UPDATE billing_accounts SET over_id = NULL").run();
    await look({ ...w, sub: { ...w.sub, status: "canceled" } }, B);
    ok((await ends()) === "sub_B", `10b ${state}, and it has ended already: on the list too, for what it's owed`, await ends());
  }
  for (const [what, w] of Object.entries({ trial: of("B"), unpaid: { ...of("B"), charges: [] }, late: { ...of("B"), sub: { ...of("B").sub, status: "past_due" } } })) {
    await fresh("B", B);
    ok((await look(w, B)) === what && (await ends()) === "", `10c ${what}: it goes on`, await ends());
  }
  // a plan that a dispute takes: the grant and the list in one transaction, so a look that lost the race writes neither
  await fresh("B", B); await look(of("B"), B);
  const lost = stripe({ ...cases.disputed, before: async () => { await db.prepare("UPDATE billing_accounts SET fence = ?2 WHERE account_id = ?1").bind(B, "z".repeat(23) + String(lost.f.asked.length).padStart(3, "0")).run(); } });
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
    if (init.method === "POST") { w.posts = [...(w.posts ?? []), init.body]; w.sub = { ...w.sub, cancel_at_period_end: true, cancel_at: w.sub.current_period_end }; return Response.json(expanded(w.sub)); }
    if (init.method === "DELETE") { w.deleted = true; w.sub = { ...w.sub, status: "canceled" }; return Response.json(expanded(w.sub)); }
    return fake(w)(url, init);
  }, { asked: [] }));
  for (const seen of ["before its charge", "by its charge"]) {
    await fresh("B", B);
    const w = of("B"); await look(w, B);
    w.sub = { ...w.sub, status: "active", trial_end: at, current_period_start: at, current_period_end: end, ...(seen === "before its charge" ? { card: "FR" } : {}) };
    w.charges.push(charge({ id: "ch_B2", customer: "cus_B", created: at + 3600, payment_method_details: { card: { fingerprint: "cardF", country: seen === "before its charge" ? "US" : "FR" } } }));
    const s = live(w), all = async (now) => [await P.look(db, s, B, () => now), await P.endAtStripe(db, s, now)];
    const one = await P.look(db, s, B, () => at + DAY), kind = await how(), left = await P.endAtStripe(db, s, at + DAY), two = await all(at + 2 * DAY);
    const g = (await grants(B)).filter((x) => x.revoked_at === null);
    ok(one === "plan" && kind === "end" && left === 0 && two.join() === "plan,0" && w.posts.join() === "cancel_at_period_end=true" && !w.deleted && g.length === 1 && g[0].valid_until === end && g[0].storage_bytes === 100e9 && (await row(B)).eu_at === at + DAY && (await row(B)).over_id === null, `10j a card from the EU, seen ${seen}: the month is kept to its paid end, and Stripe is told once to stop there`, { one, kind, left, two, posts: w.posts, g });
    ok((await G.hasPlan(db, B, end - 1)) && !(await G.hasPlan(db, B, end)), "10j ...and not a day longer");
  }
  // one that is only to stop, and must then end: it ends now; the reverse never
  await fresh("B", B);
  const eu = { ...of("B"), sub: { ...of("B").sub, card: "FR" } };
  await look(eu, B); const was = await how(); await look({ ...eu, warned: ["ch_B"] }, B);
  ok(was === "end" && (await how()) === "now", "10k to stop, then fraud: to end now", [was, await how()]);
  // all together: shut out during the look, let in again, a warning, a second card, and a renewal
  await fresh("B", B);
  const mix = of("B"); await look(mix, B); let hit = false;
  mix.before = async () => { if (!hit) { hit = true; await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run(); } };
  const told = [await look(mix, B, T + DAY)];
  await db.prepare("UPDATE accounts SET disabled = NULL WHERE account_id = ?1").bind(B).run();
  told.push(await look({ ...mix, warned: ["ch_B"] }, B, T + 2 * DAY));
  mix.charges = [...mix.charges, charge({ id: "ch_B2", customer: "cus_B", amount_captured: 1000, created: at })]; mix.sub = { ...mix.sub, status: "active" };
  told.push(await look(mix, B, at + DAY));
  const m = live(mix);
  ok(told.join() === "blocked,blocked,blocked" && (await how()) === "now" && (await P.endAtStripe(db, m, at + DAY)) === 0 && mix.deleted === true, "10l shut out, let in again, warned, renewed: over once is over, and it ends at Stripe", told);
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
  // a closed account's card is forgotten after the time that is set, and never without one
  await db.prepare("DELETE FROM billing_trial_cards").run();
  for (const [f, at] of [["open", null], ["old", T - 366 * DAY], ["new", T - 364 * DAY]]) await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES (?1, ?1, ?2, ?3)").bind(f, T - 900 * DAY, at).run();
  const have = async () => (await db.prepare("SELECT fingerprint FROM billing_trial_cards ORDER BY fingerprint").all()).results.map((r) => r.fingerprint).join();
  ok((await P.forgetCards(db, T, null)) === 0 && (await have()) === "new,old,open", "12a no time set: all are kept");
  ok(await throws(() => P.forgetCards(db, T, 0)) && await throws(() => P.forgetCards(db, T, NaN)) && (await have()) === "new,old,open", "12b a time that isn't one: nothing is forgotten");
  ok((await P.forgetCards(db, T, 365 * DAY)) === 1 && (await have()) === "new,open", "12c a year: the older one goes; an open account's never does");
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
  const env = (o = {}) => ({ SHARE_DB: db, STRIPE_MODE: "test", STRIPE_KEY: KEY, STRIPE_SECRETS: SECRET, ...o });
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
  for (const [what, o] of Object.entries({ "no key": { STRIPE_KEY: undefined }, "no mode": { STRIPE_MODE: undefined }, "another mode": { STRIPE_MODE: "Live" }, "the other mode's key": { STRIPE_MODE: "live" }, "a secret key": { STRIPE_KEY: "sk_test_" + "k".repeat(20) }, "no database": { SHARE_DB: undefined } }))
    ok((await send(subOf("A"), w = world(), { e: env(o) })) === null && w.asked.length === 0, `13b ${what}: no such address`);
  w = world();
  ok((await send(subOf("A"), w, { path: "/api/billing/stripe/" })) === null && (await send(subOf("A"), w, { method: "GET" })) === 405, "13c another path is another's; a GET: 405");
  for (const [what, o] of Object.entries({ "no signature": { header: null }, "another's secret": { secret: "whsec_" + "d".repeat(32) }, "none of ours set": { e: env({ STRIPE_SECRETS: undefined }) }, "an empty one": { e: env({ STRIPE_SECRETS: " , " }), secret: "" } }))
    ok((await send(subOf("A"), w, o)) === 400, `13d ${what}: 400`);
  ok((await send(null, w, { body: " ".repeat(E.MAX_BODY_BYTES + 1) })) === 413 && w.asked.length === 0, "13d too long: 413; and Stripe is asked nothing for any of these");
  ok(said.some((x) => /stripe_message_refused.*signature/.test(x)), "13d a refused signature is in the log, since a wrong secret of ours looks the same");
  ok((await send(subOf("A"), world(), { e: env({ STRIPE_SECRETS: `whsec_${"d".repeat(32)}, ${SECRET}` }) })) === 200, "13e two secrets while one is changed");
  ok((await send(subOf("other"), w = world())) === 200 && w.asked.length === 0 && (await send({ object: "product", id: "prod_1" }, w)) === 200 && w.asked.length === 0, "13f another customer of the same Stripe account, or nobody's: 200, and nothing is asked");
  ok((await send({ object: "dispute", id: "dp_1", charge: "ch_other" }, w = world())) === 200 && w.asked.join() === "GET charges/ch_other" && (await send({ object: "dispute", id: "dp_1", charge: "ch_none" }, world())) === 200, "13f a dispute about another's charge: asked whose it is, and no more");
  // a dispute about ours: the plan ends, and the subscription at Stripe with it, at once
  w = world(); w.has.A.charges[0] = { ...w.has.A.charges[0], disputed: true };
  ok((await send({ object: "dispute", id: "dp_1", charge: "ch_A" }, w)) === 200 && !(await G.hasPlan(db, A, T)) && w.ended.join() === "sub_A" && (await db.prepare("SELECT COUNT(*) AS n FROM billing_ends").first()).n === 0, "13g a dispute about ours: no plan, and the subscription ends at Stripe in the same go", w.ended);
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

  // the daily run
  const daily = async (w, now, o = {}) => { console.log = (x) => said.push(x); try { await W.billingScheduled(env(o), { fetch: w, nowS: () => now }); return true; } catch { return false; } finally { console.log = log; } };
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
  for (const [id, at] of [["cus_long", T - 14 * DAY - 1], ["cus_short", T - 14 * DAY]]) await db.prepare("INSERT INTO billing_ends (id, created_at, held_at, held_why) VALUES (?1, 1, ?2, 'owed')").bind(id, at).run();
  for (const c of ["cus_long", "cus_short"]) await db.prepare("INSERT INTO billing_owed (ref, customer_id, account_id, cents, why, at) VALUES (?1, ?1, 'h', 500, 'closed', 1)").bind(c).run();
  said.length = 0; await daily(world(), T + 60 - 60);
  ok(said.filter((x) => /billing_customer_held/.test(x)).join() === `{"code":"billing_customer_held","id":"cus_long","since":${T - 14 * DAY - 1},"why":"owed"}`, "14i a closed account's customer that is held for more than 14 days is named every day", said);
  await db.prepare("DELETE FROM billing_ends").run();
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('gone', 'h', 1, ?1)").bind(T - 400 * DAY).run();
  const card = async () => !!(await db.prepare("SELECT 1 FROM billing_trial_cards WHERE fingerprint = 'gone'").first());
  for (const kept of [undefined, "", "0", "-1", "365 days", "1e2"]) await daily(world(), T, { CARDS_KEPT_DAYS: kept });
  ok(await card(), "14h with no time set, or none that is one, a closed account's card stays");
  await daily(world(), T, { CARDS_KEPT_DAYS: "401" });
  ok(await card(), "14h ...and until its time");
  await daily(world(), T, { CARDS_KEPT_DAYS: "365" });
  ok(!(await card()), "14h ...and then it is forgotten");
}
{
  // ---- 15: what we owe back.  First what Stripe says is unused
  const unpaid = (o = {}) => ({ object: "invoice", id: "in_1", livemode: false, customer: "cus_A", status: "open", currency: "usd", starting_balance: -500, ending_balance: 0, ...o });
  const un = (w, c = "ch_1") => stripe({ charges: [charge()], ...w }).unused("cus_A", c);
  const sums = {
    "a credit of $5": [{ balance: -500 }, 500], "none": [{}, 0], "a debt": [{ balance: 300 }, 0],
    "in an invoice that nobody paid": [{ unpaid: [unpaid()] }, 500], "...or was given up": [{ unpaid: [unpaid({ status: "uncollectible" })] }, 500],
    "...a part of it": [{ balance: -200, unpaid: [unpaid({ ending_balance: -200 })] }, 500], "an invoice that isn't final": [{ balance: -500, unpaid: [unpaid({ ending_balance: null })] }, 500],
    "an invoice with no credit in it": [{ unpaid: [unpaid({ starting_balance: 0 })] }, 0], "...with a debt in it": [{ unpaid: [unpaid({ starting_balance: 200 })] }, 0],
    "the payment given back": [{ balance: -500, charges: [charge({ amount_refunded: 500 })] }, 0], "a part of it": [{ balance: -500, charges: [charge({ amount_refunded: 100 })] }, 400],
    "the payment disputed: the bank has it": [{ balance: -500, charges: [charge({ disputed: true })] }, 0], "more credit than was paid": [{ balance: -900 }, 500],
  };
  for (const [what, [w, want]] of Object.entries(sums)) { const n = await un(w); ok(n === want, "15a unused: " + what, n); }
  ok((await un({ balance: -500, charges: [] }, null)) === 500 && (await un({ answer: () => ({ object: "customer", id: "cus_A", deleted: true }) })) === null, "15a no payment known: the credit; a deleted customer: nobody can say");
  for (const [what, w] of Object.entries({ "no balance": { answer: (p) => p === "customers/cus_A" ? { object: "customer", id: "cus_A", livemode: false } : null }, "a fraction": { balance: -0.5 }, "euros": { answer: (p) => p === "customers/cus_A" ? { object: "customer", id: "cus_A", livemode: false, currency: "eur", balance: -500 } : null }, "another customer": { answer: (p) => p === "customers/cus_A" ? { object: "customer", id: "cus_B", livemode: false, currency: "usd", balance: -500 } : null }, "another's invoice": { unpaid: [unpaid({ customer: "cus_B" })] }, "an invoice in euros": { unpaid: [unpaid({ currency: "eur" })] }, "no word on an invoice's balance": { unpaid: [unpaid({ starting_balance: undefined })] }, "another's payment": { balance: -500, charges: [charge({ customer: "cus_B" })] } }))
    ok(await throws(() => un(w), "invalid"), `15b ${what}: no answer`);
  ok(await throws(() => un({ answer: (p) => (p === "invoices" ? new Response("", { status: 500 }) : null) }), "unavailable"), "15b an unpaid invoice that can't be read: ask again");
  ok((await stripe({ subs: [sub(), sub({ id: "sub_2" })] }).subscriptionsOf("cus_A")).join() === "sub_A,sub_2" && (await throws(() => stripe({ subs: [sub({ customer: "cus_B" })] }).subscriptionsOf("cus_A"), "invalid")), "15b a customer's subscriptions, and nobody else's");

  // then the list.  A stand-in that ends things, and remembers what it was asked
  const EU = { payment_method_details: { card: { fingerprint: "cardB", country: "FR" } } };
  const clear = async () => { for (const t of ["grants", "billing_accounts", "billing_ends", "billing_over", "billing_owed", "billing_trial_cards"]) await db.prepare("DELETE FROM " + t).run(); await db.prepare("UPDATE accounts SET disabled = NULL, deleting = NULL").run();
    await db.prepare("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, fence) VALUES (?1, 'cus_B', 'sub_B', ?2, ?3)").bind(B, T, F0).run(); };
  const paid = (o = {}, more = {}) => { const w = of("B"); return { ...w, balance: -500, ...more, charges: [{ ...w.charges[0], ...o }] }; };
  const does = (w) => { w.did = []; return stripe(w, Object.assign(async (u, init) => {
    const id = new URL(u).pathname.split("/").at(-1);
    if (init.method === "GET") { if (/customers\//.test(u)) w.did.push("ask"); return w.gone && id === "cus_B" ? Response.json({ object: "customer", id, deleted: true }) : fake(w)(u, init); }
    w.did.push(`${init.method} ${id}`);
    if (id === "cus_B") { w.gone = true; return Response.json({ object: "customer", id, deleted: true }); }
    if (init.method === "POST") { w.sub = { ...w.sub, cancel_at_period_end: true, cancel_at: w.sub.current_period_end }; return Response.json(expanded(w.sub)); }
    w.subs = (w.subs ?? []).filter((x) => x.id !== id); if (id === w.sub.id) w.sub = { ...w.sub, status: "canceled" };
    return Response.json(sub({ id, status: "canceled" }));
  }, { asked: [] })); };
  const owed = async () => (await db.prepare("SELECT * FROM billing_owed ORDER BY at, ref").all()).results, ends = async () => (await db.prepare("SELECT * FROM billing_ends ORDER BY id").all()).results;
  const short = async () => (await owed()).map((r) => [r.ref, r.customer_id, r.charge_id, r.account_id === B ? "B" : r.account_id, r.cents, r.why].join()).join(";");
  const settle = () => db.prepare("UPDATE billing_owed SET settled_at = ?1").bind(T).run();
  // each kind of "no plan" that leaves the $5 unused; and those that don't
  for (const [why, w, cents] of [["country", paid(EU), 500], ["card", paid({ payment_method_details: {} }), 500], ["fraud", paid({}, { warned: ["ch_B"] }), 500], ["short", paid({ amount_captured: 300 }), 300], ["blocked", paid(), 500], ["disputed", paid({ disputed: true }), 0], ["refunded", paid({ amount_refunded: 500 }), 0]]) {
    await clear();
    if (why === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    const s = does(w), state = await P.look(db, s, B, () => T), left = await P.endAtStripe(db, s, T);
    ok(state === why && left === 0 && w.did.join() === "ask,DELETE sub_B" && (await ends()).length === 0 && (await short()) === (cents ? `ch_B,cus_B,ch_B,B,${cents},${why}` : ""), `15c ${why}: asked, ended, and ${cents} cents written down`, { state, left, did: w.did, owed: await short() });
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
  // ...and in a month whose charge failed: the credit is in that invoice
  await clear();
  s = does(w = paid({}, { balance: 0, unpaid: [unpaid({ customer: "cus_B" })] })); w.sub = { ...w.sub, status: "past_due", trial_end: T, current_period_start: T + 14 * DAY, current_period_end: T + 45 * DAY, card: "FR" };
  ok((await both(T + 15 * DAY)) === "country,0" && (await short()) === "ch_B,cus_B,ch_B,B,500,country", "15d ...a month that wasn't paid: ended now, and the credit in its invoice is owed", await short());
  // one that a person cancelled in the trial: listed, whatever is then done about it
  await clear();
  s = does(w = paid()); await P.look(db, s, B, () => T); w.sub = { ...w.sub, status: "canceled" };
  ok((await both(T + DAY)) === "ended,0" && (await short()) === "ch_B,cus_B,ch_B,B,500,cancelled in the trial", "15d cancelled in the trial by the person: listed as that", await short());
  // a first month whose charge failed: nothing while there are days left, then it ends at Stripe too, and is listed
  for (const status of ["past_due", "unpaid", "canceled"]) {
    await clear();
    s = does(w = paid({}, { balance: 0, unpaid: [unpaid({ customer: "cus_B" })] })); w.sub = { ...w.sub, status: "past_due", trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY };
    const days = await both(T + 6 * DAY), before = w.did.length; w.sub = { ...w.sub, status };
    ok(days === "late,0" && before === 0 && (await both(T + 7 * DAY)) === "ended,0" && w.sub.status === "canceled" && (await short()) === "ch_B,cus_B,ch_B,B,500,first charge failed", `15d the first charge failed, ${status} after its week: ended at Stripe, and listed as that`, { days, before, did: w.did, owed: await short() });
  }
  // months that were paid, then ended: asked, and nothing is owed
  await clear();
  s = does(w = paid({}, { balance: 0 })); w.charges.push(charge({ id: "ch_B2", customer: "cus_B", amount_captured: 500, created: T + 14 * DAY })); w.sub = { ...w.sub, status: "canceled", trial_end: T + 14 * DAY, current_period_start: T + 14 * DAY, current_period_end: T + 45 * DAY };
  ok((await both(T + 20 * DAY)) === "ended,0" && w.did[0] === "ask" && (await owed()).length === 0, "15d a paid month, then ended: nothing is owed");
  await db.batch(["UPDATE billing_accounts SET over_id = NULL", "DELETE FROM billing_ends"].map((q) => db.prepare(q)));
  w.balance = -200;
  await both(T + 21 * DAY);
  ok((await short()) === "ch_B,cus_B,ch_B,B,200,ended", "15d ...but a credit that is left all the same is listed, as that", await short());
  // one whose paid time ran out while Stripe still calls it active (its next word is late): not over
  await clear();
  s = does(w = paid({}, { balance: 0 })); w.sub = { ...w.sub, status: "active", trial_end: T - DAY, current_period_start: T - 40 * DAY, current_period_end: T - 9 * DAY };
  ok((await both(T)) === "ended,0" && w.did.length === 0 && (await row(B)).over_id === null, "15d still active at Stripe: it isn't ended there");

  // Stripe doesn't say what is unused: the subscription ends all the same, and stays on the list until it's written down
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
  const close = async (id = "cus_B", why = "closed in the trial") => db.prepare("INSERT INTO billing_ends (id, created_at, customer_id, charge_id, account_id, why) VALUES (?1, ?2, 'cus_B', 'ch_B', 'hash', ?3)").bind(id, T, why).run();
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
  s = does(w = paid({}, { balance: 0 }));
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
  // a payment that comes as we end it: Stripe's try succeeds between the look and the end, with the $5 in the same invoice
  const failing = (o = {}) => { const w = paid({}, { balance: 0, unpaid: [unpaid({ customer: "cus_B" })], ...o }); w.sub = { ...w.sub, status: "past_due", trial_end: T, current_period_start: T, current_period_end: T + 31 * DAY }; return w; };
  const pays = (w, o = {}) => { w.unpaid = []; w.charges.push({ ...charge({ id: "ch_B2", customer: "cus_B", created: T + 8 * DAY, amount_captured: 500, ...o }), credit: 500 }); };
  const BOTH = "ch_B,cus_B,ch_B,B,500,paid after the end;ch_B2,cus_B,ch_B2,B,500,paid after the end";
  await clear();
  s = does(w = failing()); await P.look(db, s, B, () => T + 7 * DAY); pays(w);
  ok((await P.endAtStripe(db, s, T + 8 * DAY)) === 0 && w.sub.status === "canceled" && (await short()) === BOTH, "15k paid between the look and the end: both the payment and the $5 in its invoice are listed", await short());
  // ...by the link in Stripe's mail, a day after: a message says it, though the subscription is over
  await clear();
  s = does(w = failing()); await P.look(db, s, B, () => T + 7 * DAY); await P.endAtStripe(db, s, T + 7 * DAY);
  const day0 = await short(); await P.paidLate(db, s, "cus_B", T + 8 * DAY); const day1 = await short(); pays(w); await P.paidLate(db, s, "cus_B", T + 9 * DAY); const day2 = await short(); await P.paidLate(db, s, "cus_B", T + 10 * DAY);
  ok(day0 === "ch_B,cus_B,ch_B,B,500,first charge failed" && day1 === day0 && day2 === day0 + ";ch_B2,cus_B,ch_B2,B,500,paid after the end" && (await short()) === day2, "15k paid by the link a day after: listed, once, and the $5 not twice", [day0, day1, day2]);
  // ...given back or disputed by then: not owed
  for (const o of [{ amount_refunded: 500 }, { disputed: true }]) {
    await clear();
    s = does(w = failing()); await P.look(db, s, B, () => T + 7 * DAY); await P.endAtStripe(db, s, T + 7 * DAY); pays(w, o); await P.paidLate(db, s, "cus_B", T + 9 * DAY);
    ok((await short()) === day0, "15k a late payment that went back already isn't owed", [o, await short()]);
  }
  // the payments can't be read after the end: it has ended, and stays on the list until they can
  await clear();
  let deaf = false;
  s = does(w = failing({ answer: (p, q) => (deaf && p === "invoices" && q.get("status") === "paid" ? new Response("", { status: 500 }) : undefined) }));
  await P.look(db, s, B, () => T + 7 * DAY); deaf = true;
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
  const g = await P.endAtStripe(db, s, T); console.log = log;
  ok(g === 0 && said.length === 1 && /billing_customer_gone/.test(said[0]) && (await ends()).length === 0, "15j deleted at Stripe by somebody else: off the list, and said", said);
}
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} billing checks passed`);
process.exit(failures ? 1 : 0);
