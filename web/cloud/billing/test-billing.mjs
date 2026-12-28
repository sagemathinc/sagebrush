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
const sub = (o = {}) => ({ object: "subscription", id: "sub_A", livemode: false, customer: "cus_A", status: "trialing", trial_end: T + 14 * DAY, current_period_start: T, current_period_end: T + 14 * DAY, cancel_at_period_end: false, cancel_at: null, ...o });
const charge = (o = {}) => ({ object: "charge", id: "ch_1", livemode: false, customer: "cus_A", status: "succeeded", captured: true, currency: "usd", created: T, amount_captured: 500, amount_refunded: 0, disputed: false, payment_method_details: { card: { fingerprint: "cardA", country: "US" } }, ...o });
const list = (data, more = false) => ({ object: "list", data, has_more: more });
// (a subscription's paid invoices, the newest first: the trial's first day may have one of nothing; a charge belongs to
// the subscription that is asked about, unless it says another in `of`)
const invoices = (w, q) => {
  if (q.get("status") !== "paid" || q.get("expand[]") !== "data.charge") return [];
  const one = (c, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", subscription: q.get("subscription"), charge: c });
  return [...(w.charges ?? []).filter((c) => (c.of ?? w.sub?.id ?? "sub_A") === q.get("subscription")), null].map(one).reverse();
};
const fake = (w) => { const f = async (url, init) => {
  f.asked.push(url.slice("https://api.stripe.com/v1/".length)); f.init = init;
  if (w.before) await w.before(f.asked.length);
  const u = new URL(url), p = u.pathname.slice(4), answer = w.answer?.(p, u.searchParams)
    ?? (p.startsWith("subscriptions/") ? w.sub : p === "invoices" ? list(invoices(w, u.searchParams)) : p === "radar/early_fraud_warnings" ? list((w.warned ?? []).filter((c) => c === u.searchParams.get("charge")).map((c) => ({ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }))) : null);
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
  ok(a.status === "trialing" && a.trialEnd === T + 14 * DAY && a.customer === "cus_A" && a.ending === false && c.map((x) => x.id).join() === "ch_1,ch_2" && c[0].card.country === "US", "2a a subscription, and the charges, oldest first", { a, c });
  ok(s.f.init.headers.authorization === "Bearer " + KEY && s.f.init.headers["stripe-version"] === S.STRIPE_VERSION && s.f.init.redirect === "manual" && s.f.init.method === "GET", "2b a GET with our key and the API's version, no redirect followed");
  for (const [key, live] of [["sk_test_" + "k".repeat(20), false], ["rk_live_" + "k".repeat(20), false], [KEY, true], ["", false], [undefined, false]]) ok(await throws(() => new S.Stripe({ key, live })), "2c a key that is secret, of the other mode, or none: no start", key?.slice(0, 8));
  for (const [what, x] of Object.entries({ "live": { livemode: true }, "another object": { object: "invoice" }, "another subscription": { id: "sub_B" }, "a new status": { status: "wild" }, "no customer": { customer: null }, "a fraction": { current_period_end: 1.5 }, "text for a number": { trial_end: "1" }, "no word on its end": { cancel_at_period_end: undefined } }))
    ok(await throws(() => stripe({ sub: sub(x) }).subscription("sub_A"), "invalid"), `2d a subscription with ${what}: refused`);
  for (const [what, x] of Object.entries({ "another customer's": { customer: "cus_B" }, "in euros": { currency: "eur" }, "with a fraction": { amount_captured: 500.5 }, "less than nothing": { amount_captured: -1 }, "live": { livemode: true }, "with no word on a dispute": { disputed: null } }))
    ok(await throws(() => stripe({ charges: [charge(x)] }).charges("sub_A", "cus_A"), "invalid"), `2e a charge ${what}: refused`);
  ok((await stripe({ charges: [charge({ status: "failed" }), charge({ status: "pending" }), charge({ captured: false })] }).charges("sub_A", "cus_A")).length === 0, "2f failed, pending or only held: nothing was taken");
  {
    // 250 invoices, ten a page, the newest first
    const all = Array.from({ length: 250 }, (_, i) => ({ object: "invoice", id: "in_" + i, livemode: false, subscription: "sub_A", charge: charge({ id: "ch_" + i, created: T + 250 - i }) }));
    const paged = (more) => (p, q) => { const i = q.get("starting_after") ? all.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0; return list(all.slice(i, i + Number(q.get("limit"))), more ?? i + Number(q.get("limit")) < 250); };
    const s = stripe({ answer: paged() }), c = await s.charges("sub_A", "cus_A");
    ok(c.length === 250 && c[0].id === "ch_249" && s.f.asked.length === 25, "2g a long list is read to its end", [c.length, s.f.asked]);
    ok(await throws(() => stripe({ answer: () => list(all.slice(0, 10), true) }).charges("sub_A", "cus_A"), "invalid"), "2g one that never ends is no answer");
    // five years of months at the size Stripe's own answers have (an invoice some 6 KiB, its charge some 5): more than one
    // answer may have if they came in one, and read all the same
    const big = all.slice(0, 60).map((x) => ({ ...x, lines: { data: ["i".repeat(6000)] }, charge: { ...x.charge, receipt_url: "c".repeat(5000) } }));
    const years = stripe({ answer: (p, q) => { const i = q.get("starting_after") ? big.findIndex((x) => x.id === q.get("starting_after")) + 1 : 0, n = Number(q.get("limit")); return list(big.slice(i, i + n), i + n < 60); } });
    ok(JSON.stringify(big).length > 2 * S.ANSWER_MAX_BYTES && (await years.charges("sub_A", "cus_A")).length === 60, "2g sixty invoices of real size: all are read", JSON.stringify(big).length);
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
  const facts = (s = {}, c = [{}], warned = false) => ({ sub: { id: "sub_A", customer: "cus_A", status: "trialing", trialEnd: T + 14 * DAY, periodStart: T, periodEnd: T + 14 * DAY, ending: false, ...s }, charges: c.map((x, i) => ({ id: "ch_" + i, at: T + i, captured: 500, refunded: 0, disputed: false, card: { fingerprint: "cardA", country: "US" }, ...x })), warned });
  const d = (f, now = T) => { const r = P.decide(f, now); return r.until === null ? r.state : [r.state, (r.until - T) / DAY, r.bytes / 1e9].join(); };
  const month = { status: "active", trialEnd: T, periodStart: T, periodEnd: T + 31 * DAY };
  const rows = {
    "a trial: 20 GB, to its end and two days": [facts(), "trial,16,20"],
    "a trial cancelled: to its end": [facts({ ending: true }), "trial,14,20"],
    "a paid month: 100 GB, to its end and two days": [facts(month, [{}, { captured: 500 }]), "plan,33,100"],
    "a paid month, cancelled: to its end": [facts({ ...month, ending: true }), "plan,31,100"],
    "a charge that failed: a week from the month's first day": [facts({ ...month, status: "past_due" }), "late,7,100"],
    "...after a trial that no month followed, with the trial's room": [facts({ ...month, status: "past_due", trialEnd: T + 1 }), "late,7,20"],
    "...and after a month that was paid, with the plan's": [facts({ ...month, status: "past_due", trialEnd: T }, [{ at: T - 14 * DAY }, { at: T + 3600 }]), "late,7,100"],
    "...as with one that never had a trial": [facts({ ...month, status: "past_due", trialEnd: null }), "late,7,100"],
    "cancelled and over": [facts({ status: "canceled" }), "ended"], "unpaid": [facts({ status: "unpaid" }), "ended"], "never finished": [facts({ status: "incomplete" }), "ended"], "paused": [facts({ status: "paused" }), "ended"],
    "nothing paid": [facts({}, []), "unpaid"], "too little paid": [facts({}, [{ captured: 499 }]), "unpaid"],
    "the first payment given back": [facts({}, [{ refunded: 500 }]), "refunded"], "a part of it": [facts({}, [{ refunded: 1 }]), "refunded"],
    "a later month given back": [facts(month, [{}, { captured: 1000, refunded: 1000 }]), "plan,33,100"],
    "disputed": [facts({}, [{ disputed: true }]), "disputed"], "a later one disputed": [facts(month, [{}, { disputed: true }]), "disputed"], "a warning of fraud": [facts(month, [{}], true), "fraud"],
    "a card from the EU": [facts({}, [{ card: { fingerprint: "x", country: "DE" } }]), "country"], "from Britain": [facts({}, [{ card: { fingerprint: "x", country: "GB" } }]), "trial,16,20"],
  };
  for (const [what, [f, want]] of Object.entries(rows)) ok(d(f) === want, "3 " + what, d(f));
  ok(d(facts({ ending: true }), T + 14 * DAY - 1) === "trial,14,20" && d(facts({ ending: true }), T + 14 * DAY) === "ended" && d(facts(), T + 16 * DAY) === "ended" && d(facts({ ...month, status: "past_due" }), T + 7 * DAY) === "ended", "3 and over when it is over");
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
  // a dispute, and one taken back: the same end again is a new grant
  w.charges[1] = { ...w.charges[1], disputed: true };
  ok((await look(w, B, T + 16 * DAY)) === "disputed" && !(await G.hasPlan(db, B, T + 16 * DAY)), "5c a dispute ends the plan");
  w.charges[1] = { ...w.charges[1], disputed: false };
  ok((await look(w, B, T + 17 * DAY)) === "plan" && (await G.hasPlan(db, B, T + 17 * DAY)), "5d settled: the plan is back");
  ok((await look({ ...w, warned: ["ch_B"] }, B, T + 18 * DAY)) === "fraud" && !(await G.hasPlan(db, B, T + 18 * DAY)), "5e the bank warns of fraud: it ends");
  const s = stripe(w); await P.look(db, s, B, () => T + 19 * DAY);
  ok(s.f.asked.filter((x) => x.startsWith("radar")).length === 2, "5f one question for each charge", s.f.asked);
}
{
  // an admin's grant is an admin's
  await db.prepare("INSERT INTO grants (id, account_id, remote, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?1, ?2, 1, ?3, ?4, 'admin', 'req-00000001', 1, 'x')").bind("b".repeat(26), B, T, T + 400 * DAY).run();
  ok((await look({ ...of("B"), sub: sub({ id: "sub_B", customer: "cus_B", status: "canceled" }) }, B, T + 20 * DAY)) === "ended" && (await G.hasPlan(db, B, T + 20 * DAY)), "6 what an admin gave stays when the subscription ends");
}
{
  // one trial a card
  const w = of("C", "cardA");
  ok((await look(w, C)) === "card" && !(await G.hasPlan(db, C, T)) && (await row(C)).trial_at === null, "7a a card that had its trial with another account: none");
  w.charges[0].payment_method_details = { us_bank_account: {} };
  ok((await look(w, C)) === "card", "7b a way to pay that has no fingerprint: none");
  w.charges[0].payment_method_details = { card: { fingerprint: "cardA", country: "US" } };
  w.sub = { ...w.sub, status: "active", current_period_end: T + 31 * DAY };
  ok((await look(w, C)) === "plan" && (await G.hasPlan(db, C, T)), "7c but a month paid for with it is a plan");
  // two accounts, one new card, at the same moment
  await db.prepare("DELETE FROM grants WHERE account_id IN (?1, ?2)").bind(C, D).run();
  const [c, d] = await Promise.all([look(of("C", "new"), C), look(of("D", "new"), D)]);
  ok([c, d].sort().join() === "card,trial" && (await Promise.all([C, D].map((a) => G.hasPlan(db, a, T)))).filter(Boolean).length === 1, "7d two accounts with one new card at once: exactly one trial", { c, d });
}
{
  // an older answer never replaces a newer one: Stripe answers "trialing" slowly, while another look sees the end
  await db.prepare("DELETE FROM grants WHERE account_id = ?1").bind(A).run();
  const old = of("A"), ended = { ...of("A"), sub: { ...old.sub, status: "canceled" } };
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
    refunded: one({ amount_refunded: 500 }), disputed: one({ disputed: true }), fraud: { ...of("B"), warned: ["ch_B"] },
    country: one({ payment_method_details: { card: { fingerprint: "cardB", country: "FR" } } }), card: one({ payment_method_details: {} }), blocked: of("B"),
  };
  for (const [state, w] of Object.entries(cases)) {
    await fresh("B", B);
    if (state === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    ok((await look(w, B)) === state && (await ends()) === "sub_B" && !(await G.hasPlan(db, B, T)), `10a ${state}: no plan, and the subscription is to end at Stripe`, await ends());
    await look(w, B); await db.prepare("DELETE FROM billing_ends").run();
    await look({ ...w, sub: { ...w.sub, status: "canceled" } }, B);
    ok((await ends()) === "", `10b ${state}, and it has ended already: nothing to do`, await ends());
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
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardB', ?1, ?2)").bind(D, T).run();
  ok((await look(of("B"), B)) === "card" && (await row(B)).trial_at === null, "10f another account's card: this account's trial hasn't been used");
  await fresh("B", B);
  const race = stripe(of("B")), real = db.batch.bind(db);
  let raced = false;
  const mine = new Proxy(db, { get: (o, k) => (k === "batch" ? async (l) => { if (!raced) { raced = true; await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at) VALUES ('cardB', ?1, ?2)").bind(D, T).run(); } return real(l); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
  ok((await P.look(mine, race, B, () => T)) === "card" && (await row(B)).trial_at === null && (await grants(B)).length === 0, "10f ...nor when the other was first by a moment");
  await db.prepare("DELETE FROM billing_ends").run();
}
{
  // what must end at Stripe: each ended there, and off the list once Stripe says so
  const put = (id, at = T) => db.prepare("INSERT INTO billing_ends (id, created_at) VALUES (?1, ?2)").bind(id, at).run();
  const left = async () => (await db.prepare("SELECT id FROM billing_ends ORDER BY id").all()).results.map((r) => r.id).join();
  for (const c of ["cus_X", "cus_Y", "cus_Z", "cus_W", "sub_X", "sub_Y", "sub_Z", "sub_W"]) await put(c);
  const done = new Set(["cus_Y", "sub_Y"]), calls = [], said = [], log = console.log;
  const s = new S.Stripe({ key: KEY, live: false }, async (u, { method }) => {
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
    for (const t of ["grants", "billing_accounts", "billing_ends", "billing_trial_cards"]) await db.prepare("DELETE FROM " + t).run();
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
  // a closed account's customer, whose month begins
  await db.prepare("INSERT INTO billing_ends (id, created_at) VALUES ('cus_gone', ?1)").bind(T - 60).run();
  ok((await send(subOf("gone"), w = world())) === 200 && w.ended.join() === "cus_gone", "13h a closed account's customer that Stripe still writes about: deleted there now", w.asked);
  for (const [what, answer] of Object.entries({ "is down": () => new Response("", { status: 500 }), "refuses our key": () => new Response("", { status: 403 }), "answers something else": () => new Response("{}", { status: 404 }) }))
    ok((await send(subOf("B"), world({ answer }))) === 503 && (await grants(B)).length === 0, `13i Stripe ${what}: 503, so that the message comes again`);
  ok((await send(subOf("B"), world(), { e: env({ SHARE_DB: { prepare: () => { throw new Error("D1"); } } }) })) === 503, "13i the database is down: 503");
  ok((await send(subOf("B"), world())) === 200 && (await G.hasPlan(db, B, T)), "13i ...and then it's done");
  ok(said.filter((x) => /cus_|sub_|cardA|aaaaaaaa/.test(x)).length === 0, "13j the log names no customer, card or account", said.filter((x) => /cus_|sub_|cardA|aaaaaaaa/.test(x)));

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
  ok((await checked(A)) === T + DAY && (await checked(B)) === T + 2 * DAY, "14e what is over is looked at once a week");
  await daily(w, T + 8 * DAY + 1);
  ok((await checked(A)) === T + 8 * DAY + 1, "14e ...then again");
  w = world({ answer: (kind, id) => (id === "sub_A" ? new Response("", { status: 500 }) : null) });
  await reset();
  ok((await daily(w, T)) === false && (await checked(A)) === null && (await G.hasPlan(db, B, T)), "14f one that can't be looked at fails the run, and the others are done");
  await reset();
  w = world(); w.has.B.charges[0] = { ...w.has.B.charges[0], amount_refunded: 500 };
  ok((await daily(w, T)) && w.ended.join() === "sub_B", "14g a refund whose message never came: ended at Stripe in the same run", w.ended);
  await db.prepare("INSERT INTO billing_trial_cards (fingerprint, account_id, at, closed_at) VALUES ('gone', 'h', 1, ?1)").bind(T - 400 * DAY).run();
  const card = async () => !!(await db.prepare("SELECT 1 FROM billing_trial_cards WHERE fingerprint = 'gone'").first());
  for (const kept of [undefined, "", "0", "-1", "365 days", "1e2"]) await daily(world(), T, { CARDS_KEPT_DAYS: kept });
  ok(await card(), "14h with no time set, or none that is one, a closed account's card stays");
  await daily(world(), T, { CARDS_KEPT_DAYS: "401" });
  ok(await card(), "14h ...and until its time");
  await daily(world(), T, { CARDS_KEPT_DAYS: "365" });
  ok(!(await card()), "14h ...and then it is forgotten");
}
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} billing checks passed`);
process.exit(failures ? 1 : 0);
