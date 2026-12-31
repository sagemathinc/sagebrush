// ci: web-sync.13 order=51 runner=bun
// An admin blocks an account and undoes it (block.ts), with the admin page's and the share server's own code over SQLite
// with foreign keys on, as D1 has them, and a store and relays in memory. Two people each have a share, a session, a
// host and its relay token:
//   - blocked: no session, no sign-in, no connection of its hosts, nothing published any more, a write under way
//     included, and its links answer "not available"; no row and no file of it is gone, and the other person's are the same;
//   - undone: the links are back, the person can sign in, and its hosts are admitted again;
//   - who may: a listed admin's page, a sign-in of the last 5 minutes, a form of that admin, session, account and action,
//     used once; never an account on the admin list;
//   - the log has the action before it happens, and an action that can't be recorded isn't done;
//   - every call to the database and the relays breaks once: the account is blocked as a whole, or not at all.
//   bun web/cloud/site/src/admin/test-admin-block.mjs
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { tokenAccount } from "../../../hostrelay/tokens.ts";
import { sharedFiles } from "../../../files/src/shared.ts";
import { migrations } from "../../../share/migrations.mjs";
import { disableAccount, handleShare, sharePreview } from "../../../share/server.ts";
import { handleAdmin } from "./server.ts";

const J = JSON.stringify, SITE = "https://sagebrush.test";
let failures = 0, count = 0;
const ok = (c, what, more) => { count++; if (!c) { failures++; if (failures < 40) console.log("FAIL", what, more === undefined ? "" : J(more).slice(0, 600)); } };
const sha = (s) => createHash("sha256").update(s).digest("hex");
// (a clock that moves only as this says)
const T0 = Date.now(), s0 = Math.floor(T0 / 1000);
let clock = T0;
Date.now = () => clock;

// ---- the database and the relays: each call is counted, and the one `plan` names breaks; `just`, run before a batch
let n = 0, plan = null, just = null;
const outside = async (what, f) => {
  const mine = plan && ++n === plan.at;
  if (mine && plan.how === "before") throw new Error(`broke before ${what}`);
  const r = await f();
  if (mine) throw new Error(`broke after ${what}`);
  return r;
};
class D1 {
  constructor(image) { this.db = Database.deserialize(image); this.db.run("PRAGMA foreign_keys = ON"); }
  prepare(sql) {
    const run = (v) => outside(sql, () => this.one(sql, v));
    const make = (v) => ({ sql, v, bind: (...w) => make(w.map((x) => (x === undefined ? null : x))), all: () => run(v), run: () => run(v), first: async () => (await run(v)).results[0] ?? null });
    return make([]);
  }
  one(sql, v) {
    const rows = this.db.query(sql).all(...v);
    return { results: rows, meta: { changes: /^\s*(INSERT|UPDATE|DELETE)/i.test(sql) ? this.db.query("SELECT changes() AS c").get().c : 0 } };
  }
  async batch(l) {
    if (just && l.some((x) => just.at.test(x.sql))) { const f = just.f; just = null; await f(); }
    return outside(l[0].sql, () => this.db.transaction(() => l.map((x) => this.one(x.sql, x.v)))());
  }
}

// ---- the people: two with a share, a host and a session, two admins
const person = (d, tag) => { const id = `${d.repeat(8)}-0001-4a1a-8a1a-${d.repeat(12)}`; return { id, tag, hash: sha("sagebrush-account\n" + id), token: createHash("sha256").update(tag).digest("base64url"), cid: `${tag}share`.padEnd(12, "2"), file: sha(tag + " file"), version: sha(tag + " version"), relay: `sbr_${tag}`.padEnd(40, "x"), host: `${tag}host`.padEnd(26, "2") }; };
const A = person("a", "ann"), B = person("b", "bob"), ADM = person("c", "cat"), ADM2 = person("d", "dee");
const signedIn = (p, more = {}) => ["sessions", { token_hash: sha(p.token), account_id: p.id, created: s0, expires: s0 + 3600, kind: "workos", provider_sid: `session_${p.tag}`, abs_expires: s0 + 30 * 86400, validated: s0, reauth_ms: T0, ...more }];
const rows = (p) => [
  ["accounts", { account_id: p.id, created: s0, last_login: s0 }], signedIn(p),
  ["holdings", { account_id: p.id, sha256: p.file, size: 9, key: `${p.tag}/file`, created: s0 }],
  ["collections", { id: p.cid, owner: p.id, title: `Share ${p.tag}`, created: s0, updated: s0, latest: p.version }],
  ["versions", { hash: p.version, collection: p.cid, owner: p.id, created: s0, size: 9, manifest_key: `${p.tag}/manifest`, manifest_bytes: 9, title: `Share ${p.tag}` }],
  ["version_blobs", { version: p.version, sha256: p.file }],
  ["relay_tokens", { id: `rt${p.tag}`, hash: sha(p.relay), account_id: p.id, label: "box", created: s0 }],
  ["relay_token_hosts", { token_id: `rt${p.tag}`, host: p.host, account_id: p.id }],
];
const image = (() => {
  const db = new Database(":memory:");
  for (const { path } of migrations()) db.exec(readFileSync(path, "utf8"));
  db.run("PRAGMA foreign_keys = ON");
  for (const [t, r] of [A, B, ADM, ADM2].flatMap(rows)) db.query(`INSERT INTO ${t} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`).run(...Object.values(r));
  return db.serialize();
})();
let env, db, ended;
function make(more = {}) {
  clock = T0; plan = null; just = null; ended = [];
  const stored = new Map([A, B, ADM, ADM2].flatMap((p) => [[`${p.tag}/file`, `file ${p.tag}`], [`${p.tag}/manifest`, J({ title: `Share ${p.tag}`, files: [] })]]));
  env = {
    SHARE_DB: new D1(image), SHARE_BUCKET: { get: async (k) => (stored.has(k) ? { size: 9, body: new Response(stored.get(k)).body } : null), head: async () => null, put: async () => ({}), delete: async (k) => { for (const x of [k].flat()) stored.delete(x); }, list: async () => ({ objects: [], truncated: false }) },
    AUTH_PROVIDER: "workos", AUTH_ORIGIN: SITE, SESSION_KEY: "k", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", ADMIN_ACCOUNTS: `${ADM.id},${ADM2.id}`, HOST_RELAY_ACCOUNTS: "", HOST_RELAY_ADMIT: "all",
    HOST_RELAY: { idFromName: (x) => x, get: (id) => ({ fetch: (_u, init) => outside(`relay ${id}`, () => (ended.push([id, JSON.parse(init.body).which]), Response.json({}))) }) }, ...more,
  };
  db = env.SHARE_DB.db;
}
const waits = [], ctx = { waitUntil: (p) => void waits.push(p.catch(() => {})) };
const settle = async () => { while (waits.length) await waits.shift(); };
const as = (p) => ({ cookie: `__Host-sb_session=${p.token}` });
const call = (path, init = {}) => handleShare(new Request(SITE + path, { ...init, headers: { origin: SITE, "content-type": "application/json", ...(init.headers ?? {}) } }), env, ctx);
const admin = async (path, init = {}, who = ADM) => {
  const r = await handleAdmin(new Request(SITE + path, { ...init, headers: { ...as(who), ...(init.headers ?? {}) } }), env, ctx, { build: "test" });
  return { status: r.status, headers: r.headers, text: await r.text() };
};
const FORM = { "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" };
const post = (p, op, fields, { who = ADM, headers = FORM } = {}) => { const body = new URLSearchParams(fields).toString(); return admin(`/admin/account/${p.id}/${op}`, { method: "POST", headers: { "content-length": String(body.length), ...headers }, body }, who); };
/** the token of the form on `p`'s view, for `op`, or null */
const tokenOf = async (p, op, who = ADM) => { const t = (await admin(`/admin/account/${p.id}`, {}, who)).text; return new RegExp(`action="/admin/account/${p.id}/${op}">[\\s\\S]*?name="form_token" value="([0-9a-f]{64})"`).exec(t)?.[1] ?? null; };
const act = async (p, op, who = ADM) => post(p, op, { confirm: "yes", form_token: (await tokenOf(p, op, who)) ?? "" }, { who });

// ---- what a person and a reader see
const count1 = (sql, ...v) => Object.values(db.query(sql).get(...v))[0];
const blocked = (p) => count1("SELECT disabled IS NOT NULL FROM accounts WHERE account_id = ?", p.id) === 1;
const sessions = (p) => count1("SELECT COUNT(*) FROM sessions WHERE account_id = ?", p.id);
const signIn = async (p) => (await call("/auth/dev", { method: "POST", body: J({ token: "dev-token", account_id: p.id }) })).status;
const mk = (p) => call("/api/share/collections", { method: "POST", headers: as(p), body: J({ title: "Another" }) });
const links = async (p) => {
  const c = await call(`/api/share/c/${p.cid}`), f = await sharedFiles(new Request(`https://files.test/c/${p.cid}/${p.file}`), env);
  return [c.status, (await c.json()).error ?? "shown", f.status, await f.text(), !!(await sharePreview(env, p.cid, null))];
};
const shown = (p) => [200, "shown", 200, `file ${p.tag}`, true];
const DOWN = [403, "this collection isn't available", 404, "not available (it may have been deleted by its owner)", false];
const same = (a, b) => J(a) === J(b);
const views = () => db.query("SELECT v.admin_id, v.view, v.target_hash, (SELECT group_concat(target_hash) FROM admin_view_targets g WHERE g.view_id = v.id) AS shown FROM admin_views v WHERE v.view IN ('block', 'unblock') ORDER BY v.id").all();
/** what the account has here, and what is kept of it as it is blocked */
const KEPT = ["holdings", "collections", "versions", "version_blobs", "relay_tokens", "relay_token_hosts"];
const kept = () => J(KEPT.map((t) => db.query(`SELECT * FROM ${t}`).all()));
const others = () => J([db.query("SELECT account_id, disabled, deleting, generation, signed_out_all_at FROM accounts WHERE account_id <> ?").all(A.id), db.query("SELECT * FROM sessions WHERE account_id <> ?").all(A.id)]);

// ---- blocked, and undone
{
  make();
  const was = kept(), theirs = others();
  ok(same(await links(A), shown(A)) && !!(await tokenAccount(env, A.relay)) && (await mk(B)).status === 201, "before: the link works, the host is admitted, and a share can be made", await links(A));
  db.query("DELETE FROM collections WHERE title = 'Another'").run();
  const v = await admin(`/admin/account/${A.id}`);
  ok(/<td>active<\/td>/.test(v.text) && /Nothing is deleted, and unblocking undoes it/.test(v.text) && /within 10 minutes/.test(v.text) && /own computers may go on saving to their own copies here for up to an hour/.test(v.text.replace(/&#39;/g, "'")), "the account's view says what blocking does");
  const r = await act(A, "block");
  await settle();
  ok(r.status === 303 && r.headers.get("location") === `/admin/account/${A.id}`, "blocked: back to the account's view", r);
  ok(blocked(A) && sessions(A) === 0 && (await call("/api/share/me", { headers: as(A) })).status === 401, "its sessions are over");
  ok((await signIn(A)) === 403 && sessions(A) === 0, "it can't sign in");
  ok(count1("SELECT COUNT(*) FROM revoke_outbox WHERE account_id = ? AND sid = 'session_ann'", A.id) === 1, "its session at WorkOS is to be ended too");
  ok(ended.some(([h, w]) => h === A.host && w.account === A.id) && !ended.some(([h]) => h !== A.host) && !(await tokenAccount(env, A.relay)) && !!(await tokenAccount(env, B.relay)), "its host's connections end, and its relay token admits nothing", ended);
  ok((await mk(A)).status === 401, "it can publish nothing");
  ok(same(await links(A), DOWN), "its links answer that they aren't available", await links(A));
  ok(kept() === was && others() === theirs && !blocked(B) && same(await links(B), shown(B)), "nothing is deleted, and nobody else's rows changed");
  const w = await admin(`/admin/account/${A.id}`), list = await admin("/admin/accounts");
  ok(/<td>blocked<\/td>/.test(w.text) && /Blocked since /.test(w.text) && !w.text.includes(`${A.id}/block"`) && (list.text.match(/<td>blocked<\/td>/g) ?? []).length === 1, "the account's view and the list say it is blocked");
  db.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(B.id);
  const u = await act(A, "unblock");
  ok(blocked(B), "undoing one leaves another blocked");
  ok(u.status === 303 && !blocked(A) && same(await links(A), shown(A)) && !!(await tokenAccount(env, A.relay)) && kept() === was, "undone: its links and its host's token work again", await links(A));
  ok(sessions(A) === 0 && (await signIn(A)) === 200, "undone: the person signs in again (the sessions that ended stay ended)");
  ok(same(views(), ["block", "unblock"].map((view) => ({ admin_id: ADM.id, view, target_hash: A.hash, shown: A.hash }))), "the log has both, by whom and about which account", views());
  ok((await admin(`/admin/log?account=${A.id}`)).text.includes(">unblock<"), "…and the account's own log shows them");
}

// ---- one that pays: its plan ends with the block, for good, though that is undone with nothing between
{
  make();
  const pays = (p) => {
    db.query("INSERT INTO billing_accounts (account_id, customer_id, subscription_id, created_at, state, fence) VALUES (?, ?, ?, 1, 'plan', ?)").run(p.id, `cus_${p.tag}`, `sub_${p.tag}`, "a".repeat(26));
    db.query("INSERT INTO grants (id, account_id, remote, valid_from, valid_until, source, source_ref, created_at, created_by) VALUES (?, ?, 1, ?, ?, 'stripe', ?, 1, 'stripe')").run(p.tag[0].repeat(26), p.id, s0, s0 + 9e6, `sub_${p.tag}:1`);
  };
  pays(A); pays(B);
  const of = (p) => J([db.query("SELECT state, over_id FROM billing_accounts WHERE account_id = ?").get(p.id), db.query("SELECT revoked_at IS NULL AS on_, revoke_reason AS why FROM grants WHERE account_id = ?").get(p.id)]), theirs = of(B);
  ok((await act(A, "block")).status === 303 && (await act(A, "unblock")).status === 303 && !blocked(A), "one that pays: blocked, and let in again");
  ok(of(A) === J([{ state: "blocked", over_id: "sub_ann" }, { on_: 0, why: "blocked" }]) && same(db.query("SELECT id, how FROM billing_ends").all(), [{ id: "sub_ann", how: "now" }]) && of(B) === theirs, "...its plan is over, and ends at Stripe; another's goes on", of(A));
  // (a site without these tables yet: the block works as before)
  const lines = [], log = console.log, told = () => lines.filter((x) => /block_payments_not_written/.test(x)).length;
  const saying = async (f) => { console.log = (...x) => lines.push(x.join(" ")); try { return await f(); } finally { console.log = log; } };
  make(); pays(A);
  ok((await saying(() => act(A, "block"))).status === 303 && told() === 0, "a block that writes its payments' part says nothing", lines);
  for (const [what, l] of [["the payments' tables", ["DROP TABLE billing_ends", "DROP TABLE billing_accounts"]], ["the later columns of them", ["ALTER TABLE billing_ends DROP COLUMN why"]]]) {
    make(); lines.length = 0;
    for (const q of l) db.query(q).run();
    ok((await saying(() => act(A, "block"))).status === 303 && blocked(A) && sessions(A) === 0 && told() === 1 && !lines.join().includes(A.id), `a site without ${what}: blocked all the same, and the log says that the payments' part isn't written`, lines);
  }
  await settle();
}

// ---- two admins with the same account's page open
{
  make();
  const [t1, t2] = [await tokenOf(A, "block", ADM), await tokenOf(A, "block", ADM2)], since = () => count1("SELECT disabled FROM accounts WHERE account_id = ?", A.id);
  ok((await post(A, "block", { confirm: "yes", form_token: t1 })).status === 303, "the first blocks it");
  const [u1, u2] = [await tokenOf(A, "unblock", ADM), await tokenOf(A, "unblock", ADM2)], first = since(), gen = () => count1("SELECT generation FROM accounts WHERE account_id = ?", A.id), g1 = gen();
  clock += 60_000;
  const again = await post(A, "block", { confirm: "yes", form_token: t2 }, { who: ADM2 });
  ok(first === s0 && since() === first && gen() === g1 && again.status === 200 && again.text.includes(`blocked already, since ${new Date(s0 * 1000).toISOString().replace(".000Z", "Z")}. Nothing was changed.`), "the second, a minute later: it was blocked already, since the first, and nothing changes", [first, since(), again]);
  await disableAccount(env, A.id);
  ok(since() === first, "…also where both got as far as the change", [first, since()]);
  ok((await post(A, "unblock", { confirm: "yes", form_token: u1 })).status === 303 && since() === null, "the first unblocks it");
  const none = await post(A, "unblock", { confirm: "yes", form_token: u2 }, { who: ADM2 });
  ok(none.status === 200 && none.text.includes("isn&#39;t blocked. Nothing was changed.") && since() === null, "the second: it isn't blocked, and nothing changes", none);
  await settle();
}

// ---- two forms sent at the same moment: both have read that it isn't blocked before either changes it
{
  make();
  const [t1, t2] = [await tokenOf(A, "block", ADM), await tokenOf(A, "block", ADM2)], row = () => db.query("SELECT generation, disabled, signed_out_all_at FROM accounts WHERE account_id = ?").get(A.id), g0 = row().generation;
  let other, first;
  just = { at: /UPDATE accounts SET generation/, f: async () => { other = await post(A, "block", { confirm: "yes", form_token: t2 }, { who: ADM2 }); first = row(); clock += 5000; } };
  const r = await post(A, "block", { confirm: "yes", form_token: t1 });
  ok(other?.status === 303 && r.status === 303 && first.generation === g0 + 1 && first.disabled === s0 && same(row(), first) && sessions(A) === 0, "two blocks at once: one takes effect, and the account goes one step", [g0, first, row(), other?.status, r.status]);
  await settle();
}

// ---- a share being made as the block happens
{
  make();
  const t = await tokenOf(A, "block");
  just = { at: /INSERT INTO collections/, f: async () => void (await post(A, "block", { confirm: "yes", form_token: t })) };
  const r = await mk(A);
  ok(just === null && blocked(A) && r.status === 401 && count1("SELECT COUNT(*) FROM collections WHERE owner = ?", A.id) === 1, "a share being made as the account is blocked isn't made", r.status);
}

// ---- who may, and with what
{
  make();
  const t = await tokenOf(A, "block"), yes = { confirm: "yes", form_token: t };
  const refused = async (what, status, r) => { const x = await r; ok(x.status === status && !blocked(A) && sessions(A) === 1 && views().length === 0, `${what}: ${status}, nothing done and nothing logged`, x.status); return x; };
  await refused("signed out", 302, admin(`/admin/account/${A.id}/block`, { method: "POST", headers: { ...FORM, cookie: "" } }));
  await refused("not an admin", 403, post(A, "block", yes, { who: B }));
  await refused("another site's page", 403, post(A, "block", yes, { headers: { ...FORM, "sec-fetch-site": "cross-site" } }));
  await refused("no origin at all", 403, post(A, "block", yes, { headers: { "content-type": FORM["content-type"] } }));
  await refused("GET", 405, admin(`/admin/account/${A.id}/block`));
  await refused("not a form", 415, post(A, "block", yes, { headers: { ...FORM, "content-type": "application/json" } }));
  await refused("too long", 413, post(A, "block", { ...yes, x: "x".repeat(3000) }));
  await refused("the box not ticked", 400, post(A, "block", { form_token: t }));
  await refused("no form token", 403, post(A, "block", { confirm: "yes" }));
  await refused("another admin's token", 403, post(A, "block", yes, { who: ADM2 }));
  await refused("another account's token", 403, post(A, "block", { confirm: "yes", form_token: await tokenOf(B, "block") }));
  await refused("an address that isn't an account's", 405, admin("/admin/account/nobody/block", { method: "POST", headers: FORM }));
  db.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(B.id);
  await refused("the other action's token", 403, post(A, "block", { confirm: "yes", form_token: await tokenOf(B, "unblock") }));
  // (a sign-in more than 5 minutes ago, or never confirmed: the view offers no form but the way to sign in)
  for (const [what, at] of [["5 minutes and a second ago", T0 - 301_000], ["never", null]]) {
    db.query("UPDATE sessions SET reauth_ms = ? WHERE account_id = ?").run(at, ADM.id);
    const x = await refused(`a sign-in confirmed ${what}`, 403, post(A, "block", yes)), to = `/auth/login?reauth=1&return=${encodeURIComponent(`/admin/account/${A.id}`)}`;
    const v = await admin(`/admin/account/${A.id}`);
    ok(x.headers.get("x-reauth") === to && !v.text.includes("form_token") && v.text.includes(to.replace("&", "&amp;")), `…${what}: the view says to sign in again, and where`);
  }
  db.query("UPDATE sessions SET reauth_ms = ? WHERE account_id = ?").run(T0, ADM.id);
  ok((await post(A, "block", yes)).status === 303 && blocked(A), "the same form, by the admin it was made for: blocked");
  ok((await act(A, "unblock")).status === 303 && (await post(A, "block", yes)).status === 403 && !blocked(A), "the same form again: refused");
  // (accounts it isn't for)
  ok(!(await tokenOf(ADM2, "block")) && /on the admin list/.test((await admin(`/admin/account/${ADM2.id}`)).text), "an account on the admin list: no form, and why");
  const mine = async (p) => { const x = "e".repeat(64); db.query("INSERT OR REPLACE INTO admin_form_tokens (form_id, account_id, session, form, expires) VALUES (?, ?, ?, ?, ?)").run(sha(x), ADM.id, sha(ADM.token), `block:${p.id}`, s0 + 600); return post(p, "block", { confirm: "yes", form_token: x }); };
  ok((await mine(ADM2)).status === 409 && (await mine(ADM)).status === 409 && !blocked(ADM2) && !blocked(ADM), "…and a form for it is refused, the admin's own too");
  ok((await mine({ id: "f0000000-0000-4000-8000-000000000001" })).status === 404, "an account that isn't there: 404");
  db.query("UPDATE accounts SET deleting = 1 WHERE account_id = ?").run(A.id);
  const v = await admin(`/admin/account/${A.id}`);
  ok(/being deleted/.test(v.text) && !v.text.includes("form_token") && (await mine(A)).status === 409 && !blocked(A), "an account being deleted: neither");
}
// (a self-hosted site has its own command, and its lock while a password is changed takes nothing down)
{
  make({ AUTH_PROVIDER: "local", DEFAULT_LIMITS: J({ storage_bytes: 1, max_file_bytes: 1 }) });
  db.query("UPDATE sessions SET kind = 'local', idle_s = 3600, last_used = created").run();
  const v = await admin(`/admin/account/${A.id}`);
  ok(v.status === 200 && !/<h2>Block<\/h2>/.test(v.text) && (await post(A, "block", { confirm: "yes" })).status === 405, "a self-hosted site: the page has no such action", v.status);
  db.query("UPDATE accounts SET disabled = 1 WHERE account_id = ?").run(A.id);
  db.query("INSERT INTO identities (identity_id, issuer, subject, account_id, created, email, email_at) VALUES ('i', 'local', 's', ?, ?, 'ann@example.org', ?)").run(A.id, s0, s0);
  const body = "q=ann%40example&page=0", pages = [await admin(`/admin/account/${A.id}`), await admin("/admin/accounts"), await admin("/admin/accounts/search", { method: "POST", headers: { ...FORM, "content-length": String(body.length) }, body })];
  ok(pages.every((x) => x.status === 200 && x.text.includes(A.id) && x.text.includes("<td>active</td>") && !/blocked/i.test(x.text)), "…and an account disabled there for a moment isn't called blocked: on its view, in the list, in the search", pages.map((x) => [x.status, /blocked/i.exec(x.text)?.index]));
  ok(same(await links(A), shown(A)), "…and an account disabled there keeps its links", await links(A));
}

// ---- each call breaking once (a relay that can't be reached is logged, by count: not shown here)
const print = console.log;
console.log = (...a) => { if (!/"host_relay_end_failed"/.test(a[0])) print(...a); };
for (const op of ["block", "unblock"]) for (const how of ["before", "after"]) for (let at = 1; ; at++) {
  make();
  if (op === "unblock") await act(A, "block");
  await settle();
  const t = await tokenOf(A, op), was = kept(), logged = views().length;
  plan = { at, how }; n = 0;
  const r = await post(A, op, { confirm: "yes", form_token: t }).catch(() => ({ status: 0 }));
  await settle();
  const made = n, b = blocked(A);
  plan = null;
  if (at > made) break;
  const what = `${op}, call ${at} of ${made} breaking ${how} it took effect (${r.status})`;
  ok(kept() === was, `${what}: nothing deleted`);
  ok(b ? sessions(A) === 0 && same(await links(A), DOWN) : same(await links(A), shown(A)) && (op === "unblock" || sessions(A) === 1), `${what}: blocked as a whole, or not at all`);
  ok(b === (op === "unblock") || views().length === logged + 1, `${what}: done only if logged`);
  ok(r.status !== 303 || b === (op === "block"), `${what}: said to be done only if it is`);
  // (and it can be asked for again)
  if (b !== (op === "block")) { const x = await act(A, op); ok(x.status === 303 && blocked(A) === (op === "block"), `${what}: asked for again, it is done`, x.status); }
}

await settle();
console.log(`${count - failures} of ${count} checks passed`);
process.exit(failures ? 1 : 0);
