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
const [E, S, P, G, K] = await Promise.all(["events.ts", "stripe.ts", "plan.ts", "../share/grants.ts", "block.ts"].map(load));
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
// (`card`: the customer's card for the next month, `own`: the subscription's own; `cardSrc` and `ownSrc`: the same as sources,
// the older kind; all come expanded, as they are asked for)
const pm = (country) => (country === undefined ? null : { object: "payment_method", id: "pm_1", type: "card", card: { country, fingerprint: "cardN" } });
const src = (x) => (x === undefined ? null : typeof x === "string" ? { object: "card", id: "card_1", country: x } : x);
const expanded = ({ card, own, cardSrc, ownSrc, ...s }) => ({ ...s, default_payment_method: pm(own), default_source: src(ownSrc), customer: typeof s.customer === "string" ? { object: "customer", id: s.customer, invoice_settings: { default_payment_method: pm(card) }, default_source: src(cardSrc) } : s.customer });
const sub = (o = {}) => ({ object: "subscription", id: "sub_A", livemode: false, customer: "cus_A", status: "trialing", trial_end: T + 14 * DAY, current_period_start: T, current_period_end: T + 14 * DAY, cancel_at_period_end: false, cancel_at: null, ...o });
const charge = (o = {}) => ({ object: "charge", id: "ch_1", livemode: false, customer: "cus_A", status: "succeeded", captured: true, currency: "usd", created: T, amount_captured: 500, amount_refunded: 0, disputed: false, payment_method_details: { type: "card", card: { fingerprint: "cardA", country: "US" } }, ...o });
const list = (data, more = false) => ({ object: "list", data, has_more: more });
// (a subscription's paid invoices, the newest first: the trial's first day may have one of nothing; a charge belongs to
// the subscription that is asked about, unless it says another in `of`; what it paid for is the trial or the period of its
// day, unless `to` says another end)
const lines = (to) => ({ object: "list", has_more: false, data: [{ object: "line_item", type: "invoiceitem", period: { start: T, end: T + 999 * DAY } }, { object: "line_item", type: "subscription", period: { start: T, end: to } }] });
const invoices = (w, q) => {
  if (q.get("status") !== "paid" || q.get("expand[]") !== "data.charge") return [];
  const one = (c, i) => ({ object: "invoice", id: "in_" + i, livemode: false, status: "paid", subscription: q.get("subscription"), charge: c, lines: lines(c?.to ?? (w.sub && c && !(w.sub.trial_end !== null && c.created < w.sub.trial_end) ? w.sub.current_period_end : w.sub?.trial_end ?? T)) });
  return [...(w.charges ?? []).filter((c) => (c.of ?? w.sub?.id ?? "sub_A") === q.get("subscription")), null].map(one).reverse();
};
const fake = (w) => { const f = async (url, init) => {
  f.asked.push(url.slice("https://api.stripe.com/v1/".length)); f.init = init;
  if (w.before) await w.before(f.asked.length);
  const u = new URL(url), p = u.pathname.slice(4), answer = w.answer?.(p, u.searchParams)
    ?? (p.startsWith("subscriptions/") ? w.sub && expanded(w.sub) : p === "invoices" ? list(invoices(w, u.searchParams)) : p === "radar/early_fraud_warnings" ? list((w.warned ?? []).filter((c) => c === u.searchParams.get("charge")).map((c) => ({ object: "radar.early_fraud_warning", id: "issfr_1", livemode: false, charge: c }))) : null);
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
  // (what a charge paid for, unless `paidTo` says it: the trial, or else the period that runs)
  const facts = (s = {}, c = [{}], warned = false) => {
    const sub = { id: "sub_A", customer: "cus_A", status: "trialing", trialEnd: T + 14 * DAY, periodStart: T, periodEnd: T + 14 * DAY, endsAt: null, country: null, ...s };
    const charges = c.map((x, i) => ({ id: "ch_" + i, at: T + i, captured: 500, refunded: 0, disputed: false, card: { fingerprint: "cardA", country: "US" }, ...x }));
    return { sub, charges: charges.map((x) => ({ paidTo: sub.trialEnd !== null && x.at < sub.trialEnd ? sub.trialEnd : sub.periodEnd, ...x })), warned };
  };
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
    "...or an older month was paid late, in this one": [facts({ ...month, status: "past_due", country: "FR" }, [{ at: T - 40 * DAY }, { at: T + 2 * DAY, paidTo: T }]), "country"], "...the same with a card that isn't from there": [facts({ ...month, status: "past_due", trialEnd: T - 31 * DAY }, [{ at: T - 40 * DAY }, { at: T + 2 * DAY, paidTo: T }]), "late,7,100"],
    "this month paid ahead of its first day": [facts({ ...month, country: "FR" }, [{ at: T - 40 * DAY }, { at: T - 2 * DAY, paidTo: T + 31 * DAY }]), "plan,31,100"],
    "a trial's payment that came late pays for no month": [facts({ ...month, status: "past_due" }, [{ at: T + DAY, paidTo: T }]), "late,7,20"],
    "Stripe has given up on the month, and the next card is from the EU": [facts({ ...month, status: "unpaid", country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or it waits": [facts({ ...month, status: "paused", country: "FR" }, [{ at: T - 14 * DAY }]), "country"], "...or it is over already": [facts({ ...month, status: "canceled", country: "FR" }, [{ at: T - 14 * DAY }]), "ended"],
    "disputed": [facts({}, [{ disputed: true }]), "disputed"], "a later one disputed": [facts(month, [{}, { disputed: true }]), "disputed"], "a warning of fraud": [facts(month, [{}], true), "fraud"],
    "a card from the EU": [facts({}, [{ card: { fingerprint: "x", country: "DE" } }]), "country"], "...whose number Stripe doesn't say": [facts(month, [{ card: { fingerprint: null, country: "DE" } }]), "country"], "from Britain": [facts({}, [{ card: { fingerprint: "x", country: "GB" } }]), "trial,16,20"],
  };
  for (const [what, [f, want]] of Object.entries(rows)) ok(d(f) === want, "3 " + what, d(f));
  // each country of the EU, and none of its neighbours: the list is written here a second time, by name
  const eu = { Austria: "AT", Belgium: "BE", Bulgaria: "BG", Croatia: "HR", Cyprus: "CY", Czechia: "CZ", Denmark: "DK", Estonia: "EE", Finland: "FI", France: "FR", Germany: "DE", Greece: "GR", Hungary: "HU", Ireland: "IE", Italy: "IT", Latvia: "LV", Lithuania: "LT", Luxembourg: "LU", Malta: "MT", Netherlands: "NL", Poland: "PL", Portugal: "PT", Romania: "RO", Slovakia: "SK", Slovenia: "SI", Spain: "ES", Sweden: "SE" };
  ok(Object.keys(eu).length === 27, "3 the EU has 27 countries");
  for (const [name, country] of Object.entries(eu)) ok(d(facts({}, [{ card: { fingerprint: "x", country } }])) === "country" && d(facts({ country })) === "trial,14,20", `3 ${name}: not sold to yet`, country);
  for (const country of ["GB", "CH", "NO", "IS", "LI", "UA", "RS", "TR", "US", "CA", null]) ok(d(facts({ country }, [{ card: { fingerprint: "x", country } }])) === "trial,16,20", "3 outside the EU", country);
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
const of = (x, card = "card" + x) => ({ sub: sub({ id: "sub_" + x, customer: "cus_" + x }), charges: [charge({ id: "ch_" + x, customer: "cus_" + x, payment_method_details: { type: "card", card: { fingerprint: card, country: "US" } } })] });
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
    short: one({ amount_captured: 499 }), refunded: one({ amount_refunded: 500 }), disputed: one({ disputed: true }), fraud: { ...of("B"), warned: ["ch_B"] },
    country: one({ payment_method_details: { type: "card", card: { fingerprint: "cardB", country: "FR" } } }), card: one({ payment_method_details: { type: "link", link: {} } }), blocked: of("B"),
  };
  for (const [state, w] of Object.entries(cases)) {
    await fresh("B", B);
    if (state === "blocked") await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(B).run();
    ok((await look(w, B)) === state && (await ends()) === "sub_B" && !(await G.hasPlan(db, B, T)), `10a ${state}: no plan, and the subscription is to end at Stripe`, await ends());
    await look(w, B); await db.prepare("DELETE FROM billing_ends").run(); await db.prepare("UPDATE billing_accounts SET over_id = NULL").run();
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
  await look(eu, B); const was = await how(); await look({ ...eu, warned: ["ch_B"] }, B);
  ok(was === "end" && (await how()) === "now", "10k to stop, then fraud: to end now", [was, await how()]);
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
  { let once = false; const batch = db.batch.bind(db), forgets = new Proxy(db, { get: (o, k) => (k === "batch" ? async (l) => { if (!once) { once = true; await P.forgetCards(db, T, DAY); } return batch(l); } : typeof o[k] === "function" ? o[k].bind(o) : o[k]) });
    ok((await P.look(forgets, stripe(of("B")), B, () => T)) === "trial" && (await ends()) === "" && (await row(B)).over_id === null, "10o a card forgotten during the look: its trial is given"); }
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
await mf.dispose();
console.log(failures ? `${failures} of ${count} FAILED` : `${count}/${count} billing checks passed`);
process.exit(failures ? 1 : 0);
