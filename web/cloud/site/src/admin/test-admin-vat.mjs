// ci: web-sync.13 order=52 runner=bun
// VAT numbers that wait for an admin's yes (vat.ts), with the admin page's own code and the payments' over SQLite, with foreign
// keys on, as D1 has them, and a Stripe in memory.  Accounts and numbers are made up.
//   - the list: who waits, those who wait to buy first; never a number, and Stripe isn't asked;
//   - one account: its number, read from Stripe as it is opened, once that is in the log; on that page alone;
//   - the yes: for exactly the number that was shown, and only that account's; used once; by a sign-in of the last 5 minutes;
//   - what can't be recorded isn't shown and isn't done: every call to the database breaks once.
//   bun web/cloud/site/src/admin/test-admin-vat.mjs
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { allowVat, markOf } from "../../../billing/vat.ts";
import { migrations } from "../../../share/migrations.mjs";
import { handleAdmin } from "./server.ts";

const J = JSON.stringify, SITE = "https://sagebrush.test", sha = (s) => createHash("sha256").update(s).digest("hex");
let failures = 0, count = 0;
const ok = (c, what, more) => { count++; if (!c) { failures++; if (failures < 40) print("FAIL", what, more === undefined ? "" : J(more).slice(0, 600)); } };
const print = console.log, said = [];
for (const k of ["log", "warn", "error", "info"]) console[k] = (...x) => void said.push(x.join(" "));
const T0 = Math.floor(Date.now() / 1000) * 1000, s0 = T0 / 1000;
let clock = T0;
Date.now = () => clock;

// ---- the database: each call is counted, and the one `plan` names breaks
let n = 0, plan = null;
const outside = async (f) => {
  const mine = plan && ++n === plan.at;
  if (mine && plan.how === "before") throw new Error("broke before");
  const r = await f();
  if (mine) throw new Error("broke after");
  return r;
};
class D1 {
  constructor(image) { this.db = Database.deserialize(image); this.db.run("PRAGMA foreign_keys = ON"); }
  prepare(sql) {
    const run = (v) => outside(() => this.one(sql, v));
    const make = (v) => ({ sql, v, bind: (...w) => make(w.map((x) => (x === undefined ? null : x))), all: () => run(v), run: () => run(v), first: async () => (await run(v)).results[0] ?? null });
    return make([]);
  }
  one(sql, v) {
    const rows = this.db.query(sql).all(...v);
    return { results: rows, meta: { changes: /^\s*(INSERT|UPDATE|DELETE)/i.test(sql) ? this.db.query("SELECT changes() AS c").get().c : 0 } };
  }
  async batch(l) { return outside(() => this.db.transaction(() => l.map((x) => this.one(x.sql, x.v)))()); }
}

// ---- the people: two who wait to buy, one who has a plan, one whose number is in the register; two admins
const person = (d, tag, value, state) => { const id = `${d.repeat(8)}-0001-4a1a-8a1a-${d.repeat(12)}`; return { id, tag, value, state, hash: sha("sagebrush-account\n" + id), token: createHash("sha256").update(tag).digest("base64url"), cus: `cus_${tag}` }; };
const A = person("a", "ann", "DE123456789", "unverified"), B = person("b", "bob", "FR12345678901", "unavailable"), P = person("e", "pam", "ATU12345678", "unverified"), V = person("f", "val", "DK12345678", "verified");
const ADM = person("c", "cat"), ADM2 = person("d", "dee"), BUYERS = [A, B, P, V];
const AT = { ann: s0 - 100, bob: s0 - 5000, pam: s0 - 90000, val: s0 - 7000 };
const image = await (async () => {
  const db = new Database(":memory:");
  for (const { path } of migrations()) db.exec(readFileSync(path, "utf8"));
  const put = (t, r) => db.query(`INSERT INTO ${t} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`).run(...Object.values(r));
  for (const p of [...BUYERS, ADM, ADM2]) {
    put("accounts", { account_id: p.id, created: s0, last_login: s0 });
    put("sessions", { token_hash: sha(p.token), account_id: p.id, created: s0, expires: s0 + 86400, kind: "workos", provider_sid: `session_${p.tag}`, abs_expires: s0 + 30 * 86400, validated: s0, reauth_ms: T0 });
    if (!p.value) continue;
    put("billing_accounts", { account_id: p.id, customer_id: p.cus, subscription_id: p === P ? "sub_pam" : null, created_at: 1, state: p === P ? "plan" : "none", fence: "a".repeat(26) });
    put("billing_vat", { account_id: p.id, mark: await markOf(p.id, p.value), state: p.state, at: AT[p.tag] });
  }
  return db.serialize();
})();
let env, db, asked, stripe, down;
const KEY = "rk_test_" + "k".repeat(20);
function make(more = {}) {
  clock = T0; plan = null; asked = []; down = false; said.length = 0;
  stripe = new Map(BUYERS.map((p) => [p.cus, [{ value: p.value, state: p.state }]]));
  env = { SHARE_DB: new D1(image), AUTH_PROVIDER: "workos", AUTH_ORIGIN: SITE, SESSION_KEY: "k", ADMIN_ACCOUNTS: `${ADM.id},${ADM2.id}`, AUTH_ENV: "dev", STRIPE_MODE: "test", STRIPE_KEY: KEY, FIRST_CENTS: "300", MONTH_CENTS: "1200", TRIAL_DAYS: "7", TRIAL_BYTES: "1000", PLAN_BYTES: "2000", ...more };
  db = env.SHARE_DB.db;
}
globalThis.fetch = async (u, init) => {
  const cus = /^https:\/\/api\.stripe\.com\/v1\/customers\/(cus_[a-z]+)\/tax_ids\?/.exec(u)?.[1];
  asked.push([init.method, cus, logged().length]);
  if (down) return new Response("{}", { status: 500 });
  return Response.json({ object: "list", has_more: false, data: (stripe.get(cus) ?? []).map((x, i) => ({ object: "tax_id", id: `txi_${i}`, livemode: false, customer: cus, type: "eu_vat", value: x.value, created: s0 + i, verification: { status: x.state } })) });
};
const admin = async (path, init = {}, who = ADM) => {
  const r = await handleAdmin(new Request(SITE + path, { ...init, headers: { cookie: `__Host-sb_session=${who.token}`, ...(init.headers ?? {}) } }), env, { waitUntil() {} }, { build: "test" });
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const FORM = { "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" };
const post = (p, fields, { who = ADM, headers = FORM } = {}) => { const body = new URLSearchParams(fields).toString(); return admin(`/admin/vat/${p.id}/yes`, { method: "POST", headers: { "content-length": String(body.length), ...headers }, body }, who); };
const open = (p, who = ADM) => admin(`/admin/vat/${p.id}`, {}, who);
const formOf = (r) => ({ mark: /name="mark" value="([0-9a-f]{64})"/.exec(r.text)?.[1] ?? "", form_token: /name="form_token" value="([0-9a-f]{64})"/.exec(r.text)?.[1] ?? "" });
const logged = () => db.query("SELECT v.admin_id AS who, v.view, v.target_hash AS target, v.detail, (SELECT group_concat(target_hash) FROM admin_view_targets g WHERE g.view_id = v.id) AS shown FROM admin_views v WHERE v.view LIKE 'vat%' ORDER BY v.id").all();
const row = (p) => db.query("SELECT * FROM billing_vat WHERE account_id = ?").get(p.id);
const same = (a, b) => J(a) === J(b);
const rest = () => J([said, ...["billing_vat", "billing_accounts", "admin_views", "admin_view_targets", "admin_form_tokens"].map((t) => db.query(`SELECT * FROM ${t}`).all())]);
const NUMBER = /123456789|12345678/;
const BUTTON = "Yes, sell with this number";

// ---- the list
{
  make();
  const r = await admin("/admin/vat"), at = [A, B, P, V].map((p) => r.text.indexOf(`/admin/vat/${p.id}"`));
  ok(r.status === 200 && at[1] > 0 && at[1] < at[0] && at[0] < at[2] && at[3] === -1, "the list: buyers who wait first, the longest first, then one with a plan; not one in the register", at);
  ok((r.text.match(/waits to buy/g) ?? []).length === 2 && (r.text.match(/has a plan/g) ?? []).length === 1 && /didn&#39;t know it/.test(r.text) && /couldn&#39;t be asked/.test(r.text) && r.text.includes(new Date(AT.ann * 1000).toISOString().replace(".000Z", "Z")), "...each with what the register said, and since when");
  ok(!NUMBER.test(r.text) && asked.length === 0, "...no number, and Stripe isn't asked", asked);
  ok(same(logged(), [{ who: ADM.id, view: "vat", target: null, detail: null, shown: [B, A, P].map((p) => p.hash).join() }]), "...and the log has who looked, and which accounts were shown", logged());
  ok(r.headers.get("cache-control") === "no-store" && /default-src 'none'/.test(r.headers.get("content-security-policy")), "...with the admin page's own headers");
  ok((await admin("/admin")).text.includes('href="/admin/vat"'), "every admin page leads there");
  db.query("DELETE FROM billing_vat").run();
  ok(/<p>None\.<\/p>/.test((await admin("/admin/vat")).text), "nobody waits: it says so");
  // more than the list holds: a buyer isn't behind two hundred who have a plan
  make();
  const ins = db.transaction(() => { for (let i = 0; i < 200; i++) { const id = `99999999-0001-4a1a-8a1a-${String(i).padStart(12, "0")}`; db.query("INSERT INTO accounts (account_id, created) VALUES (?, 1)").run(id); db.query("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, state, fence) VALUES (?, ?, ?, 1, 'plan', ?)").run(id, `cus_n${i}`, `sub_n${i}`, "a".repeat(26)); db.query("INSERT INTO billing_vat (account_id, mark, state, at) VALUES (?, ?, 'unverified', 1)").run(id, "0".repeat(64)); } });
  ins();
  const many = await admin("/admin/vat");
  ok(many.text.includes(A.id) && many.text.includes(B.id) && (many.text.match(/<tr><td/g) ?? []).length === 200 && /the first 200/.test(many.text), "more than 200: the buyers are among those shown, and it says that there are more");
}

// ---- one account: its number, and the yes
{
  make();
  const r = await open(A), f = formOf(r);
  ok(r.status === 200 && r.text.includes("DE123456789") && r.text.includes(BUTTON) && /This buyer waits/.test(r.text) && f.mark === (await markOf(A.id, A.value)), "one account: its number, and the button", r);
  ok(/shows an email or a VAT number is recorded/.test(r.text), "...and its foot says that who looks is recorded");
  ok(same(asked, [["GET", A.cus, 1]]) && same(logged(), [{ who: ADM.id, view: "vat-number", target: A.hash, detail: null, shown: A.hash }]), "...read from Stripe once the log has who looks at whose, and only that one", [asked, logged()]);
  ok(!NUMBER.test(rest()) && !NUMBER.test(String(r.headers.get("location"))), "...and neither our tables nor the log have the number");
  ok(row(A).ok_at === null, "...and looking changes nothing");
  clock += 60_000;
  const y = await post(A, f);
  ok(y.status === 303 && y.headers.get("location") === "/admin/vat" && row(A).ok_at === s0 + 60 && row(A).ok_by === ADM.hash && [B, P, V].every((p) => row(p).ok_at === null), "yes: written down with who and when, for that account alone", [y, row(A)]);
  ok(same(logged().at(-1), { who: ADM.id, view: "vat-yes", target: A.hash, detail: null, shown: A.hash }) && !(await admin("/admin/vat")).text.includes(A.id), "...in the log, and off the list");
  ok(/said yes to it on/.test((await open(A)).text) && !(await open(A)).text.includes(BUTTON), "...and its page says so, without a button");
  ok((await post(A, f)).status === 403, "the same form again: refused");
  ok(!NUMBER.test(rest()), "the number is in no table and no log after it all");
  const p = await open(P); ok(/has a plan, which goes on either way/.test(p.text) && (await post(P, formOf(p))).status === 303 && row(P).ok_at !== null, "one with a plan: the same");
}

// ---- the number is another one by the time of the yes
{
  make();
  const f = formOf(await open(A)), f2 = formOf(await open(A)), M = await markOf(A.id, "DE999999999");
  db.query("UPDATE billing_vat SET mark = ? WHERE account_id = ?").run(M, A.id);
  const r = await post(A, f);
  ok(r.status === 409 && /Nothing was changed/.test(r.text) && row(A).ok_at === null, "another number was given meanwhile: it doesn't get the yes", r);
  ok((await post(A, { ...f2, mark: M })).status === 403 && /^[0-9a-f]{64}$/.test(f2.form_token) && row(A).ok_at === null, "a form made for one number isn't good for another");
  make(); stripe.set(A.cus, [{ value: "DE123456789", state: "unverified" }, { value: "DE999999999", state: "unverified" }]);
  const x = await open(A);
  ok(x.text.includes("DE999999999") && !x.text.includes("DE123456789") && !x.text.includes(BUTTON) && /in place of the one on the list/.test(x.text), "Stripe has a newer one than the list: shown, and no yes to it yet", x);
  make(); const g = formOf(await open(A)), t2 = formOf(await open(A, ADM2));
  ok((await post(A, g)).status === 303 && (await post(A, t2, { who: ADM2 })).status === 409 && row(A).ok_by === ADM.hash, "two admins: the first yes counts, the second is told that it doesn't wait any more");
}

// ---- pages without a button
{
  make();
  const without = async (what, words, p = A) => { const r = await open(p); ok(r.status === 200 && words.test(r.text) && !r.text.includes("form_token"), what, r); };
  stripe.set(A.cus, [{ value: A.value, state: "verified" }]); await without("the register knows it by now", /knows it.*needs no yes/s);
  stripe.set(A.cus, []); await without("it is gone at Stripe", /no VAT number of this account at Stripe any more/);
  await without("an account without one", /no VAT number that waits/, ADM2);
  await without("an account that isn't there", /no VAT number that waits/, { id: "f0000000-0000-4000-8000-000000000001" });
  stripe.set(B.cus, [{ value: B.value, state: "pending" }]); db.query("UPDATE billing_vat SET state = 'pending', at = ? WHERE account_id = ?").run(s0 - 599, B.id);
  await without("the register is still being asked", /should come within minutes/, B);
  clock += 1000; ok((await open(B)).text.includes(BUTTON), "...and has said nothing for ten minutes: a person may say yes");
  down = true; const r = await open(B); ok(r.status === 503 && !NUMBER.test(r.text), "Stripe doesn't answer: said, and nothing shown", r);
}

// ---- who may, and with what
{
  make();
  const f = formOf(await open(A)), was = logged().length;
  const refused = async (what, status, r) => { const x = await r; ok(x.status === status && row(A).ok_at === null && logged().length === was && !NUMBER.test(x.text), `${what}: ${status}, nothing done and nothing shown`, x); return x; };
  for (const path of ["/admin/vat", `/admin/vat/${A.id}`]) {
    await refused(`signed out, ${path}`, 302, admin(path, { headers: { cookie: "" } }));
    await refused(`not an admin, ${path}`, 403, admin(path, {}, B));
    await refused(`POST to ${path}`, 405, admin(path, { method: "POST", headers: FORM }));
  }
  await refused("not an admin", 403, post(A, f, { who: B }));
  await refused("another site's page", 403, post(A, f, { headers: { ...FORM, "sec-fetch-site": "cross-site" } }));
  await refused("no origin at all", 403, post(A, f, { headers: { "content-type": FORM["content-type"] } }));
  await refused("GET", 405, admin(`/admin/vat/${A.id}/yes`));
  await refused("not a form", 415, post(A, f, { headers: { ...FORM, "content-type": "application/json" } }));
  await refused("too long", 413, post(A, { ...f, x: "x".repeat(3000) }));
  await refused("no number named", 400, post(A, { form_token: f.form_token }));
  await refused("no form token", 403, post(A, { mark: f.mark }));
  await refused("another admin's token", 403, post(A, f, { who: ADM2 }));
  await refused("the token for another account", 403, post(B, f));
  for (const path of ["/admin/vat/", "/admin/vat/nobody", `/admin/vat/${A.id}/no`, `/admin/vat/${A.id}/yes/`]) await refused(path, 404, admin(path));
  for (const [what, at] of [["5 minutes and a second ago", T0 - 301_000], ["never", null]]) {
    db.query("UPDATE sessions SET reauth_ms = ? WHERE account_id = ?").run(at, ADM.id);
    const to = `/auth/login?reauth=1&return=${encodeURIComponent(`/admin/vat/${A.id}`)}`, x = await post(A, f), v = await open(A);
    ok(x.status === 403 && x.headers.get("x-reauth") === to && row(A).ok_at === null && v.text.includes(A.value) && !v.text.includes("form_token") && v.text.includes(to.replace("&", "&amp;")), `a sign-in confirmed ${what}: no yes, and the page says where to sign in again`, x);
  }
  db.query("UPDATE sessions SET reauth_ms = ? WHERE account_id = ?").run(T0, ADM.id);
  ok((await post(A, f)).status === 303 && row(A).ok_at !== null, "the same form, by the admin it was made for: yes");
  // HEAD tells nothing, and doesn't ask Stripe
  asked.length = 0; const h = await admin(`/admin/vat/${B.id}`, { method: "HEAD" }); ok(h.status === 200 && h.text === "" && asked.length === 0, "HEAD: nothing is read at Stripe");
  make({ STRIPE_KEY: undefined }); const off = [await admin("/admin/vat"), await open(A), await post(A, f)];
  ok(off.every((x) => x.status === 404 && /payments are off/.test(x.text)) && logged().length === 0 && row(A).ok_at === null, "a site without payments has none of it", off.map((x) => x.status));
}

// ---- each call to the database breaking once
for (const [what, go] of [["the list", () => admin("/admin/vat")], ["a number", () => open(A)], ["the yes", (f) => post(A, f)]]) for (const how of ["before", "after"]) for (let at = 1; ; at++) {
  make();
  const f = what === "the yes" ? formOf(await open(A)) : null, was = logged().length;
  asked.length = 0; plan = { at, how }; n = 0;
  const r = await go(f).catch(() => ({ status: 0, text: "" })), made = n;
  plan = null;
  if (at > made) break;
  const is = `${what}, call ${at} of ${made} breaking ${how} it took effect (${r.status})`, now = logged().slice(was), whole = now.length === 1 && now[0].shown !== null;
  if (what === "the list") ok(!r.text.includes(A.id) || (whole && now[0].shown.includes(A.hash)), `${is}: no account is shown unless the log has it`);
  if (what === "a number") ok((!asked.length && !r.text.includes(A.value)) || whole, `${is}: Stripe is asked only once the log has it whole`);
  if (what === "the yes") {
    ok(row(A).ok_at === null || whole, `${is}: done only if logged`);
    ok(r.status !== 303 || row(A).ok_at !== null, `${is}: said to be done only if it is`);
    if (row(A).ok_at === null) ok((await post(A, formOf(await open(A)))).status === 303, `${is}: asked for again, it is done`);
  }
}
ok((await allowVat(env.SHARE_DB, V.id, await markOf(V.id, V.value), ADM.hash, s0)) === false, "one in the register has nothing to say yes to");

print(`${count - failures} of ${count} checks passed`);
process.exit(failures ? 1 : 0);
