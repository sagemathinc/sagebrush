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
const [E, S, P, G] = await Promise.all(["events.ts", "stripe.ts", "plan.ts", "../share/grants.ts"].map(load));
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
const fake = (w) => { const f = async (url, init) => {
  f.asked.push(url.slice("https://api.stripe.com/v1/".length)); f.init = init;
  if (w.before) await w.before(f.asked.length);
  const u = new URL(url), p = u.pathname.slice(4), answer = w.answer?.(p, u.searchParams)
    ?? (p.startsWith("subscriptions/") ? w.sub : p === "charges" ? list(w.charges ?? []) : p === "radar/early_fraud_warnings" ? list((w.warned ?? []).filter((c) => c === u.searchParams.get("charge")).map((c) => ({ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }))) : null);
  if (answer instanceof Error) throw answer;
  if (answer instanceof Response) return answer;
  return answer ? Response.json(answer) : new Response("{}", { status: 404 });
}; f.asked = []; return f; };
const KEY = "rk_test_" + "k".repeat(20);
const stripe = (w, f = fake(w)) => Object.assign(new S.Stripe({ key: KEY, live: false }, f), { f });

// ---- 2: reading Stripe
{
  const s = stripe({ sub: sub(), charges: [charge({ id: "ch_2", created: T + 5 }), charge()] });
  const a = await s.subscription("sub_A"), c = await s.charges("cus_A");
  ok(a.status === "trialing" && a.trialEnd === T + 14 * DAY && a.customer === "cus_A" && a.ending === false && c.map((x) => x.id).join() === "ch_1,ch_2" && c[0].card.country === "US", "2a a subscription, and the charges, oldest first", { a, c });
  ok(s.f.init.headers.authorization === "Bearer " + KEY && s.f.init.headers["stripe-version"] === S.STRIPE_VERSION && s.f.init.redirect === "manual" && s.f.init.method === "GET", "2b a GET with our key and the API's version, no redirect followed");
  for (const [key, live] of [["sk_test_" + "k".repeat(20), false], ["rk_live_" + "k".repeat(20), false], [KEY, true], ["", false], [undefined, false]]) ok(await throws(() => new S.Stripe({ key, live })), "2c a key that is secret, of the other mode, or none: no start", key?.slice(0, 8));
  for (const [what, x] of Object.entries({ "live": { livemode: true }, "another object": { object: "invoice" }, "another subscription": { id: "sub_B" }, "a new status": { status: "wild" }, "no customer": { customer: null }, "a fraction": { current_period_end: 1.5 }, "text for a number": { trial_end: "1" }, "no word on its end": { cancel_at_period_end: undefined } }))
    ok(await throws(() => stripe({ sub: sub(x) }).subscription("sub_A"), "invalid"), `2d a subscription with ${what}: refused`);
  for (const [what, x] of Object.entries({ "another customer's": { customer: "cus_B" }, "in euros": { currency: "eur" }, "with a fraction": { amount_captured: 500.5 }, "less than nothing": { amount_captured: -1 }, "live": { livemode: true }, "with no word on a dispute": { disputed: null } }))
    ok(await throws(() => stripe({ charges: [charge(x)] }).charges("cus_A"), "invalid"), `2e a charge ${what}: refused`);
  ok((await stripe({ charges: [charge({ status: "failed" }), charge({ status: "pending" }), charge({ captured: false })] }).charges("cus_A")).length === 0, "2f failed, pending or only held: nothing was taken");
  ok(await throws(() => stripe({ answer: () => list([charge()], true) }).charges("cus_A"), "invalid"), "2g a part of the list is no answer");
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
  // closed accounts' customers: each deleted at Stripe, once it says so
  const put = (c, at = T) => db.prepare("INSERT INTO billing_closed (customer_id, created_at) VALUES (?1, ?2)").bind("cus_" + c, at).run();
  for (const c of ["X", "Y", "Z", "W"]) await put(c);
  const done = new Set(["cus_Y"]), calls = [], said = [], log = console.log;
  const s = new S.Stripe({ key: KEY, live: false }, async (u, { method }) => {
    const c = u.split("/").pop(); calls.push(method + " " + c);
    if (c === "cus_Z") return new Response("", { status: 500 });
    if (c === "cus_W") return Response.json({ object: "customer", id: c, livemode: false });
    // (deleted before: a DELETE is an error, and a GET says so)
    if (method === "DELETE" && done.has(c)) return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
    done.add(c);
    return Response.json({ object: "customer", id: c, deleted: true });
  });
  console.log = (x) => said.push(x);
  const left = await P.closeCustomers(db, s, T + 60), quiet = said.length, late = await P.closeCustomers(db, s, T + 2 * DAY);
  console.log = log;
  const names = (await db.prepare("SELECT customer_id FROM billing_closed ORDER BY customer_id").all()).results.map((r) => r.customer_id).join();
  ok(left === 2 && late === 2 && names === "cus_W,cus_Z" && calls.slice(0, 5).join() === "DELETE cus_W,DELETE cus_X,DELETE cus_Y,GET cus_Y,DELETE cus_Z", "10a deleted, or deleted before: off the list; not reached, or not deleted: it stays, and the others go on", { left, names, calls });
  ok(quiet === 0 && said.length === 2 && said.every((x) => /billing_customer_not_deleted/.test(x)), "10b one that stays for more than a day is said in the log", said);
}
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} billing checks passed`);
process.exit(failures ? 1 : 0);
