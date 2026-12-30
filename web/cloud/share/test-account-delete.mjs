// ci: web-sync.1 order=19 runner=bun
// A person deletes their account (server.ts deleteAccount, the purge of kind 'admin'), with the server's own code over
// SQLite with foreign keys on, as D1 has them, a store in memory and a fake WorkOS. Two people each have a row in every
// table that can name one, the fleet's too, shares with their files, and hosts:
//   - the request: a sign-in of the last minutes, the phrase, and the account the page showed, or nothing changes;
//   - done, no row and no stored file names the one who asked; what stays holds only the account's hash; the other
//     person's rows and files are the same, one by one;
//   - every call to the database, the store, WorkOS and the relays breaks once, before or after it took effect, alone or
//     with everything after it, in the request and in the daily job: either nothing was deleted and the same request can
//     be sent again, or the account can't sign in and its links are gone from then on, and the next daily job ends it;
//   - WorkOS away, or not saying that it has no such user: everything else goes, and the account's end waits for it, as it
//     does for a sign-in record of another service, for this site's configuration and for its cloud volumes; the log says so;
//   - a computer of another's fleet whose pairing they once asked for stays that one's, and its pairing goes with that one;
//   - only where the site deletes the files it stores for an account (CLOUD_DELETES).
//   bun web/cloud/share/test-account-delete.mjs
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handleFiles } from "../../share/files.ts";
import { deleteUser } from "../../share/identity/workos.ts";
import { migrations } from "./migrations.mjs";
import { handleShare, identityAccount, onAccountPurge, onAccountPurgeWaits, scheduled, sharePreview } from "./server.ts";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, what, more) => { count++; if (!c) { failures++; if (failures < 40) console.log("FAIL", what, more === undefined ? "" : J(more).slice(0, 700)); } };
const sha = (s) => createHash("sha256").update(s).digest("hex");
const b43 = (s) => createHash("sha256").update(s).digest("base64url");

// ---- the clock (whole days pass between the daily jobs)
const T0 = Math.floor(Date.now() / 3_600_000) * 3_600_000 + 60_000;
let clock = T0;
Date.now = () => clock;
const s0 = T0 / 1000, DAY = 86400;

// ---- what the server calls: each call is counted, and the one `plan` names breaks
let n = 0, plan = null, dead = false, log = [];
// (`run`, once, right before the first call that has `at` in its words)
let between = null;
const outside = async (what, f) => {
  if (dead) throw new Error("the worker is gone");
  if (between && what.includes(between.at)) { const { run } = between; between = null; run(); }
  const mine = plan && ++n === plan.at;
  if (plan) log.push(what);
  if (mine && plan.how === "before") { dead = plan.dead; throw new Error(`broke before ${what}`); }
  const r = await f();
  if (mine) { dead = plan.dead; throw new Error(`broke after ${what}`); }
  return r;
};
class D1 {
  constructor(image) { this.db = Database.deserialize(image); this.db.run("PRAGMA foreign_keys = ON"); }
  prepare(sql) {
    const make = (v) => ({ sql, v, bind: (...w) => make(w.map((x) => (x === undefined ? null : x))), all: () => outside(sql, () => this.one(sql, v)), run: () => outside(sql, () => this.one(sql, v)), first: async () => (await outside(sql, () => this.one(sql, v))).results[0] ?? null });
    return make([]);
  }
  one(sql, v) {
    const q = this.db.query(sql), rows = q.all(...v);
    return { results: rows, meta: { changes: /^\s*(INSERT|UPDATE|DELETE)/i.test(sql) ? this.db.query("SELECT changes() AS c").get().c : 0 } };
  }
  batch(l) { return outside(`batch: ${l[0].sql} (${l.length})`, () => this.db.transaction(() => l.map((x) => this.one(x.sql, x.v)))()); }
  dump() {
    const out = {};
    for (const { name } of this.db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) out[name] = this.db.query(`SELECT * FROM ${name}`).all().map((r) => J(r)).sort();
    return out;
  }
}
class R2 {
  constructor(m) { this.m = new Map(m); }
  async put(k, v) { return outside("put", () => (this.m.set(k, String(v)), { size: String(v).length })); }
  async get(k) { return outside("get", () => (this.m.has(k) ? { size: this.m.get(k).length, body: new Response(this.m.get(k)).body } : null)); }
  async head(k) { return outside("head", () => (this.m.has(k) ? { size: this.m.get(k).length } : null)); }
  async delete(k) { return outside("delete", () => { for (const x of [k].flat()) this.m.delete(x); }); }
  async list({ prefix = "", limit = 1000 }) { return outside("list", () => { const l = [...this.m.keys()].filter((k) => k.startsWith(prefix)).sort(); return { objects: l.slice(0, limit).map((key) => ({ key, uploaded: new Date(T0), size: 1 })), truncated: l.length > limit }; }); }
}

// ---- the two people
const WORKOS = "https://api.workos.test", ISSUER = `${WORKOS}/user_management/client_T`;
const person = (id, tag, base32) => ({ id, tag, hash: sha("sagebrush-account\n" + id), name: `Name ${tag}`, emails: [`${tag}@example.org`, `${tag}.two@example.org`], subjects: [`user_${tag}one`, `user_${tag}two`], token: b43(tag + " session"),
  cid: `${tag}share2222`.replace(/[^a-z2-7]/g, "2").slice(0, 12).padEnd(12, "2"), file: sha(tag + " file"), version: sha(tag + " version"), relay: `${tag}host`.padEnd(26, "2"),
  fid: (k) => (base32 + k).padEnd(26, "2") });
const A = person("a1a1a1a1-0001-4a1a-8a1a-a1a1a1a1a1a1", "ann", "aa"), B = person("b2b2b2b2-0002-4b2b-8b2b-b2b2b2b2b2b2", "bob", "bb");
/** What names a person: none of it may be anywhere once they are deleted */
const marks = (p) => [p.id, p.name, ...p.emails, ...p.subjects, p.cid, p.relay, `sid_${p.tag}`, `box-${p.tag}`, `note ${p.tag}`, `ref ${p.tag}`];
const prefix = (p) => `a/${p.hash.slice(0, 32)}/`;
const manifest = (p) => J({ title: `Share ${p.tag}`, files: [{ path: "x.csv", sha256: p.file, size: 9 }] });

const g26 = (p, k) => `${p.tag}${k}`.replace(/[^a-z2-7]/g, "2").padEnd(26, "2");
function rows(p, other) {
  const year = s0 + 200 * DAY, common = { created: s0 }, hash = (k) => sha(`${p.tag} ${k}`);
  const grant = (k, more) => ({ id: g26(p, k), account_id: p.id, storage_bytes: 5, valid_from: 0, valid_until: s0 + 100 * DAY > 63072000 ? 63072000 : 1, source: "admin", source_ref: `ref ${p.tag} ${k}`, request_hash: hash(k), note: `note ${p.tag}`, created_at: s0, created_by: p.id, ...more });
  const from = s0 - DAY, until = s0 + 300 * DAY;
  const list = [
    ["accounts", { account_id: p.id, name: p.name, ...common, last_login: s0, last_active: Math.floor(s0 / 3600) * 3600 }],
    ...p.subjects.map((subject, i) => ["identities", { identity_id: `${p.tag}-identity-${i}`, issuer: ISSUER, subject, account_id: p.id, ...common, email: p.emails[i], email_at: s0 }]),
    ["sessions", { token_hash: sha(p.token), account_id: p.id, ...common, expires: s0 + 3600, kind: "workos", identity_id: `${p.tag}-identity-0`, provider_sid: `sid_${p.tag}_1`.replace("sid_", "session_").replace(/_1$/, "1"), abs_expires: year, validated: s0, reauth_ms: T0, refresh_ct: `sid_${p.tag}`, key_version: "v1" }],
    ["sessions", { token_hash: hash("phone"), account_id: p.id, ...common, expires: s0 + 3600, kind: "workos", identity_id: `${p.tag}-identity-1`, provider_sid: `session_${p.tag}2`, abs_expires: year, validated: s0 }],
    ["holdings", { account_id: p.id, sha256: p.file, size: 9, key: prefix(p) + "file", ...common }],
    ["reservations", { id: `${p.tag}-up`, account_id: p.id, bytes: 1, key: prefix(p) + "half", expires: s0 + 600 }],
    ["collections", { id: p.cid, owner: p.id, title: `Share ${p.tag}`, ...common, updated: s0, latest: p.version }],
    ["versions", { hash: p.version, collection: p.cid, owner: p.id, ...common, size: 9, manifest_key: prefix(p) + "manifest", manifest_bytes: 9, title: `Share ${p.tag}` }],
    ["version_blobs", { version: p.version, sha256: p.file }],
    ["upload_receipts", { owner: p.id, attempt_hash: hash("attempt"), request_digest: hash("digest"), collection: p.cid, version: p.version, state: "committed", ...common }],
    ["limits_cache", { account_id: p.id, limits: "{}", fetched: s0 }],
    ["account_limits", { account_id: p.id, storage_bytes: 5, max_file_bytes: 5 }],
    ["budget_claims", { account_id: p.id, holder: "h", bytes: 1 }],
    ["admin_grants", { session: sha(p.token), account_id: p.id, grant_id: `${p.tag}-g`, factor_at: s0, expires_at: year }],
    ["admin_form_tokens", { form_id: hash("form"), account_id: p.id, session: sha(p.token), form: "codes", expires: year }],
    ["revoke_outbox", { sid: `session_${p.tag}0`, account_id: p.id, reason: "signout", ...common, next_at: year }],
    ["remotes", { remote_id: `${p.tag}-remote`, account: p.id, kind: "runner", jwk: "{}", jkt: hash("jkt"), name: `box-${p.tag}`, ...common }],
    ["remote_devices", { device_hash: hash("device"), user_code: p.tag, kind: "runner", jwk: "{}", jkt: hash("jkt"), name: `box-${p.tag}`, ...common, expires: year, account: p.id }],
    ["remote_wrong", { account: p.id, n: 1, since: s0 }],
    ["remote_usage", { account: p.id, day: "2026-12-01", granted: 1, consumed: 1 }],
    ["relay_tokens", { id: `rt${p.tag}`, hash: hash("relay"), account_id: p.id, label: `box-${p.tag}`, ...common }],
    ["relay_token_hosts", { token_id: `rt${p.tag}`, host: p.relay, account_id: p.id }],
    ["relay_usage", { account_id: p.id, day: "2026-12-01", pipes: 1, bytes_up: 1, bytes_down: 1 }],
    ["host_drives", { volume: `${p.tag}-volume`, account_id: p.id, host: p.relay, grant_hash: hash("drive"), ...common }],
    ["billing_accounts", { account_id: p.id, customer_id: `cus_${p.tag}`, subscription_id: `sub_${p.tag}`, created_at: s0, trial_at: s0, state: "trial", charge_id: `ch_${p.tag}`, paid_n: 1, fence: g26(p, "fence") }],
    ...[1, 2].map((i) => ["billing_ends", { id: `sub_${p.tag}${i}`, created_at: s0, customer_id: `cus_${p.tag}`, account_id: p.id, why: "country", how: i === 1 ? "now" : "end" }]),
    ["billing_over", { subscription_id: `sub_${p.tag}1`, customer_id: `cus_${p.tag}`, account_id: p.id, paid_n: 1, at: s0 }],
    ["billing_owed", { ref: `ch_${p.tag}1`, customer_id: `cus_${p.tag}`, charge_id: `ch_${p.tag}1`, account_id: p.id, cents: 500, why: "country", at: s0 }],
    ["billing_refunds", { id: `r${p.tag}`.padEnd(26, "0").slice(0, 26), charge_id: `ch_${p.tag}1`, customer_id: `cus_${p.tag}`, account_id: p.id, cents: 500, why: "asked for", by_hash: "a".repeat(64), at: s0 }],
    ["billing_agreed", { account_id: p.id, quote: p.tag.padEnd(32, "0").slice(0, 32), words: "1", shown: "{}", at: s0, last_at: s0 }],
    ["billing_late", { charge_id: `ch_${p.tag}1`, account_id: p.id, cents: 500, cancelled_at: s0, paid_at: s0, at: s0 }],
    ["billing_trials_allowed", { account_id: p.id, by_hash: "a".repeat(64), at: s0, until: s0 + 30 * 86400 }],
    ["billing_vat", { account_id: p.id, mark: "m".repeat(64), state: "pending", at: s0 }],
    ...["waiting", "failed", "sent"].map((state) => ["mails", { key: `${state}:${p.tag}`, what: "paid_after_cancel", data: "{}", account_id: p.id, address: state === "sent" ? null : `${p.tag}@example.org`, created_at: s0, until: s0 + 9e6, next_at: s0, state }]),
    ["billing_turns", { account_id: p.id, holder: "h".repeat(26), until: s0 }],
    ["billing_asks", { account_id: p.id, what: "act", since: s0, n: 1 }],
    ["billing_checkouts", { session_id: `cs_test_${p.tag}`, account_id: p.id, created_at: s0, expires_at: s0 + 1800 }],
    ["billing_trial_cards", { fingerprint: `card${p.tag}`, account_id: p.id, subscription_id: `sub_${p.tag}`, at: s0 }],
    // (a plan of theirs; a class they hold and teach; their address and their hand in a class of the other's)
    ["grants", grant("plan", { valid_from: from, valid_until: until })], ["grants", grant("paid", { valid_from: from, valid_until: until, source: "stripe", source_ref: `sub_${p.tag}:1`, revoke_reason: null })], ["grants", grant("class", { seats: 5, valid_from: from, valid_until: until })],
    ["grant_classes", { grant_id: g26(p, "class"), term_ends_at: until, created_at: s0 }],
    ["grant_audit", { grant_id: g26(p, "plan"), at: s0, actor: p.id, action: "create", detail: `note ${p.tag}` }],
    ["grant_admin_hits", { admin: p.id, t: s0, id: p.tag }],
    ["grant_instructors", { grant_id: g26(p, "class"), account_id: p.id, added_at: s0, added_by: p.id, added_edit: "e" }],
    ["grant_class_events", { grant_id: g26(p, "class"), at: s0, actor: p.id, action: "emails", detail: "1" }],
    ["grant_emails", { grant_id: g26(p, "class"), email: p.emails[1], added_at: s0, added_by: p.id, added_edit: "e" }],
    ["sync_accounts", { account_hash: p.hash, prefix: p.hash.slice(0, 32), generation: 1, state: "active", ...common }],
  ];
  return list;
}
const fleetRows = (p) => {
  const fleet = p.fid("fleet"), host = p.fid("host"), agent = p.fid("agent"), left = p.fid("left"), x = b43(p.tag), n22 = x.slice(0, 21) + "w", at = { created_ms: 0 };
  return [
    ["fleet_accounts", { fleet, account: p.id }], ["fleet_hosts", { host, fleet, sign_key: x, fingerprint: x, revoked: 0 }], ["fleet_agents", { agent, fleet, host, entry_gen: 1, revoked: 0, entry: x }],
    ["fleet_retired_agents", { fleet, agent: left }], ["fleet_chain_entries", { fleet, seq: 0, bytes: "{}" }], ["fleet_chain_hashes", { fleet, seq: 0, hash: x }], ["fleet_fence_acks", { fleet, transfer: x }],
    ["fleet_grants", { fleet, host, gen: 1, hash: x, bytes: "{}" }], ["fleet_host_candidates", { fleet, host, cert: x, rev: 1, bytes: "{}", not_after_ms: 0 }], ["fleet_host_certs", { fleet, host, cert: x, bytes: "{}" }],
    ["fleet_host_liveness", { fleet, host, kind: "gpu-course", seen_ms: 0, expired_ms: null }], ["fleet_host_queue", { fleet, host, kind: "transfer", ref: x, at_ms: 0 }], ["fleet_host_self_revocations", { fleet, host, sign_key: x, gen: 1, at_ms: 0 }],
    ["fleet_pair_attestations", { jti: n22, fleet, host, kid: "k1", mch: "m_1", inc: "3", exp_s: 0, at_ms: 0 }], ["fleet_request_nonces", { fleet, host, nonce: n22, ...at }], ["fleet_revocations", { fleet, kind: "host", id: host, bytes: "{}" }],
    ["fleet_transfer_results", { fleet, request_key: x, grant_hash: x, transfers: x, result: "[]" }], ["fleet_transfers", { fleet, nonce: n22, agent, from_host: host, from_gen: 1, to_host: host, gen: 1, transfer: x, receipt: "{}", applied_ms: 0 }],
    ["lease_nonces", { host, nonce: n22, lease_id: p.fid("lease"), decided: "ok", ...at, v: 2 }], ["lease_clock", { agent: left, host, expires_at: 0, lease_id: p.fid("lease"), gen: 1, request: x }], ["lease_pending", { agent, from_host: host, to_host: host, transfer: x, acked: 0 }],
    ["fleet_pairings", { pairing: p.fid("pair"), code_hash: x, host, sign_key: x, enc_key: x, fingerprint: x, name: `box-${p.tag}`, source: "198.51.100.7", ...at, expires_ms: 1, claim: p.fid("claim"), claim_account: p.id, claim_until_ms: 1, fleet }],
    ["fleet_pairing_approvals", { approval: p.fid("appr"), pairing: p.fid("pair"), account: p.id, at_ms: 0 }], ["fleet_pairing_nonces", { host, nonce: n22, ...at }],
    ...["pair-lookup", "pair-approve", "fleet-read"].map((k) => ["fleet_bucket_hits", { key: `${k}:${p.id}`, t: 0, id: p.fid("hit") }]),
    // (a computer whose pairing they asked for, and that is in no fleet)
    ...pairing(p, "asked", { claim_account: p.id }),
  ];
};
/** A pairing of `p`'s computer `k`, with the nonces that computer has used */
const pairing = (p, k, more) => {
  const host = p.fid(k), x = b43(p.tag + k), n22 = x.slice(0, 21) + "w", at = { created_ms: 0 };
  return [
    ["fleet_pairings", { pairing: p.fid(k + "pair"), code_hash: x, host, sign_key: x, enc_key: x, fingerprint: x, name: `box-${p.tag}`, source: "198.51.100.7", ...at, expires_ms: 1, claim: p.fid(k + "claim"), claim_until_ms: 1, ...more }],
    ["fleet_pairing_nonces", { host, nonce: n22, ...at }], ["lease_nonces", { host, nonce: n22, lease_id: p.fid(k + "lease"), decided: "ok", ...at, v: 2 }],
  ];
};
/** Computers of `p`'s fleet whose pairing `by` asked for: one certified, one whose pairing leads there */
const askedBy = (p, by) => {
  const x = b43(p.tag + "cut");
  return [["fleet_hosts", { host: p.fid("cut"), fleet: p.fid("fleet"), sign_key: x, fingerprint: x, revoked: 0 }], ...pairing(p, "cut", { claim_account: by.id }), ...pairing(p, "late", { claim_account: by.id, fleet: p.fid("fleet") })];
};
const insert = (db, [table, r]) => db.query(`INSERT INTO ${table} (${Object.keys(r).join(", ")}) VALUES (${Object.keys(r).map(() => "?").join(", ")})`).run(...Object.values(r));
function image(files, seeds) {
  const db = new Database(":memory:");
  for (const f of files) db.exec(readFileSync(f, "utf8"));
  db.run("PRAGMA foreign_keys = ON");
  for (const s of seeds) insert(db, s);
  return db.serialize();
}
const FLEET = join(here, "../fleet/migrations"), fleetFiles = readdirSync(FLEET).filter((f) => f.endsWith(".sql")).sort().map((f) => join(FLEET, f)), shareFiles = migrations().map((m) => m.path);
// (an admin's log entry about each, by hash, and each one's address in the other's class)
const others = (p, by) => [["grant_emails", { grant_id: g26(by, "class"), email: p.emails[0], added_at: s0, added_by: by.id, added_edit: "e" }]];
const seen = (p, id) => [["admin_views", { id, at: s0, admin_id: "an-admin", view: "account", target_hash: p.hash }], ["admin_view_targets", { view_id: id, target_hash: p.hash }],
  // (and their own visit to the admin page, refused)
  ["admin_views", { id: id + 10, at: s0, admin_id: p.id, view: "denied", detail: "not-admin" }]];
const both = image(shareFiles, [...rows(B), ...seen(B, 1), ...rows(A), ...others(A, B), ...others(B, A), ...seen(A, 2)]);
const bothFleet = image(fleetFiles, [...fleetRows(B), ...fleetRows(A), ...askedBy(B, A)]);
const files = (p) => [[prefix(p) + "manifest", manifest(p)], [prefix(p) + "file", `file ${p.tag}`], [prefix(p) + "half", "half"]];

// ---- one world: the site as it is with both people in it
let world;
function make() {
  clock = T0; n = 0; plan = null; dead = false; log = []; between = null;
  const users = new Set([...A.subjects, ...B.subjects]), ends = [];
  const ns = (what) => ({ idFromName: (x) => x, get: (id) => ({ fetch: () => outside(what, () => (ends.push(`${what} ${id}`), Response.json({}))) }) });
  world = {
    users, ends, workosDown: false, volumes: false, purged: new Set(),
    env: { SHARE_DB: new D1(both), FLEET_DB: new D1(bothFleet), SHARE_BUCKET: new R2([...files(A), ...files(B)]), AUTH_PROVIDER: "workos", AUTH_ENV: "test", AUTH_ORIGIN: "https://sagebrush.test", WORKOS_CLIENT_ID: "client_T", WORKOS_ISSUER: ISSUER, WORKOS_API_KEY: "sk_test_rows", WORKOS_API: WORKOS,
      REFRESH_KEYS: `v1:${Buffer.alloc(32, 7).toString("base64")}`, SESSION_KEY: "k", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", FILES_ORIGIN: "https://files.test", HOST_RELAY: ns("host relay"), REMOTE_RELAY: ns("remote relay"), CLOUD_DELETES: "1" },
  };
  return world;
}
globalThis.fetch = async (u, init = {}) => outside(`WorkOS ${init.method ?? "GET"} ${new URL(u).pathname}`, () => {
  const p = new URL(u).pathname, m = /^\/user_management\/users\/(\w+)$/.exec(p);
  if (new URL(u).origin !== WORKOS || init.headers?.authorization !== "Bearer sk_test_rows") return new Response("no", { status: 401 });
  if (world.workosDown) return new Response("<html>down</html>", { status: world.workosDown });
  if (p === "/user_management/sessions/revoke") return Response.json({});
  if (!m || !["DELETE", undefined].includes(init.method)) return new Response("not found", { status: 404 });
  if (world.noRoute) return Response.json({ message: "Route not found" }, { status: 404 });
  if (!init.method && world.users.has(m[1])) return Response.json({ object: "user", id: m[1] });
  return world.users.delete(m[1]) ? new Response(null, { status: 204 }) : Response.json({ message: `User not found: '${m[1]}'.`, code: "entity_not_found", entity_id: m[1] }, { status: 404 });
});
onAccountPurge(async (env, account) => outside("sync's purge", () => { world.purged.add(account); env.SHARE_DB.db.query("UPDATE sync_accounts SET state = 'purged' WHERE account_hash = ?").run(sha("sagebrush-account\n" + account)); }));
onAccountPurgeWaits(async () => outside("sync's volumes", () => { if (world.volumes === "error") throw new Error("no answer"); return world.volumes; }));
const said = [], print = console.log;
console.log = (...a) => (/^\{"code":/.test(a[0]) ? said.push(JSON.parse(a[0])) : print(...a));

const waits = [], ctx = { waitUntil: (p) => void waits.push(p.catch(() => {})) };
const settle = async () => { while (waits.length) await waits.shift(); };
const call = async (path, init = {}) => handleShare(new Request("https://sagebrush.test" + path, { ...init, headers: { origin: "https://sagebrush.test", "content-type": "application/json", ...(init.headers ?? {}) } }), world.env, ctx);
const as = (p) => ({ cookie: `__Host-sb_session=${p.token}` });
const ask = (body = { confirm: "delete my account", account: A.id }, headers = as(A)) => call("/api/share/delete-account", { method: "POST", headers, body: J(body) });
/** `f`, with the call `p.at` breaking; how many calls it made */
async function breaking(p, f) {
  plan = p; n = 0; dead = false; log = [];
  const r = await f().catch(() => null);
  await settle();
  const made = n;
  plan = null; dead = false;
  return { r, made };
}
const state = () => ({ ...world.env.SHARE_DB.dump(), ...world.env.FLEET_DB.dump(), files: [...world.env.SHARE_BUCKET.m.keys()].sort() });
const same = (a, b) => J(a) === J(b);
const signIn = async (p) => (await call("/auth/dev", { method: "POST", body: J({ token: "dev-token", account_id: p.id }) })).status;
const links = async (p) => [(await call(`/api/share/c/${p.cid}`)).status, (await handleFiles(new Request(`https://files.test/c/${p.cid}/${p.file}`), world.env)).status, !!(await sharePreview(world.env, p.cid, null))];
const recorded = () => world.env.SHARE_DB.db.query("SELECT status, account_id FROM purges WHERE account_hash = ? AND kind = 'admin'").all(A.hash);
const finished = () => { const r = recorded(); return r.length === 1 && r[0].status === "done"; };
const day = async () => { clock += DAY * 1000; await scheduled(world.env); await settle(); };

// (what the daily job makes of the other person's own rows as the days pass, with nobody deleted: what theirs are held to)
const theirs = [];
make();
for (let i = 0; i < 4; i++) { if (i) await day(); theirs.push(state()); }
const isOf = (p) => { const m = [...marks(p), p.hash, ...["fleet", "host", "agent", "left", "pair", "asked", "cut", "late"].map(p.fid), p.version, g26(p, "plan"), g26(p, "class"), `a/${p.hash.slice(0, 32)}`, `${p.tag}-`]; return (row) => m.some((x) => row.includes(x)); };
const ofA = isOf(A), ofB = isOf(B), named = (row) => marks(A).some((x) => row.includes(x));
/** The deletion is complete, `days` daily jobs after it was asked for. */
function complete(what, days) {
  const now = state(), was = theirs[Math.min(days, theirs.length - 1)], left = [], lost = [], kept = new Set();
  for (const [t, l] of Object.entries(now)) for (const row of l) if (named(row)) left.push([t, row]); else if (ofA(row) && !ofB(row)) kept.add(t);
  // (a row of the other's that names the deleted one too, as a class list with their address, changes; nothing else does)
  for (const [t, l] of Object.entries(was)) for (const row of l) if (ofB(row) && !ofA(row) && !now[t].includes(row)) lost.push([t, row]);
  // (a host's saved folder, cut off from the account: its row goes once the store, which isn't here, has emptied it)
  const purgedOnly = ["admin_view_targets", "admin_views", "billing_agreed", "billing_ends", "billing_late", "billing_over", "billing_owed", "billing_refunds", "billing_trial_cards", "grant_audit", "grant_class_events", "grant_classes", "grant_emails", "grant_instructors", "grants", "host_drives", "mails", "purges", "sync_accounts", "tombstones"];
  ok(left.length === 0, `${what}: something still names the deleted person`, left);
  ok(lost.length === 0, `${what}: the other person's rows changed`, lost);
  ok([...kept].every((t) => purgedOnly.includes(t)), `${what}: rows of the deleted account are left in a table that keeps none`, [...kept]);
  // (every table of both databases, whichever they are)
  ok(![world.env.SHARE_DB, world.env.FLEET_DB].some((d) => d.db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all().some(({ name }) => J(d.db.query(`SELECT * FROM "${name}"`).values()).includes(A.id))), `${what}: the account's id is in no table`);
  // (its customer is to be deleted at Stripe, and nobody else's; its card stays known, by hash)
  const pays = (t) => world.env.SHARE_DB.db.query(`SELECT * FROM ${t}`).all();
  // (a grant that Stripe's payments gave: over, its note gone, held by the hash; Stripe's own id of it is kept on purpose)
  const gave = (p) => pays("grants").find((r) => r.id === g26(p, "paid"));
  ok(gave(A)?.account_id === A.hash && gave(A).revoked_by === "purge" && gave(A).note === "removed" && gave(A).source_ref === `sub_${A.tag}:1` && gave(B)?.account_id === B.id && gave(B).revoked_at === null, `${what}: what it paid for is over, under its hash; the other's goes on`, [gave(A), gave(B)]);
  const ends = pays("billing_ends"), end = (id) => ends.find((r) => r.id === id);
  ok(ends.filter((r) => r.account_id === A.hash).length === 4 && ends.filter((r) => r.account_id === B.id).length === 2 && [`cus_${A.tag}`, `sub_${A.tag}`].every((id) => end(id)?.how === "now" && end(id).why === "closed in the trial" && end(id).charge_id === `ch_${A.tag}` && end(id).customer_id === `cus_${A.tag}` && end(id).subscription_id === `sub_${A.tag}`) && end(`sub_${A.tag}1`).why === "country", `${what}: its subscription is on the list by itself, with why and the payment, under its hash`, ends);
  ok(same(pays("billing_over").map((r) => `${r.subscription_id} ${r.account_id} ${r.paid_n}`).sort(), [`sub_${A.tag} ${A.hash} 1`, `sub_${A.tag}1 ${A.hash} 1`, `sub_${B.tag}1 ${B.id} 1`].sort()), `${what}: its subscriptions are known to be over, under its hash, so that a later payment is found`, pays("billing_over"));
  ok(same(pays("billing_owed").map((r) => `${r.account_id} ${r.cents}`).sort(), [`${A.hash} 500`, `${B.id} 500`].sort()), `${what}: what it is owed is still known, under its hash`, pays("billing_owed"));
  ok(same(ends.map((r) => r.id).filter((x) => x.startsWith("cus_")), [`cus_${A.tag}`]) && same(pays("billing_accounts").map((r) => r.customer_id), [`cus_${B.tag}`]), `${what}: its customer at Stripe is on the list to be deleted, the other's isn't`, pays("billing_ends"));
  ok(same(pays("billing_refunds").map((r) => `${r.account_id} ${r.cents}`).sort(), [`${A.hash} 500`, `${B.id} 500`].sort()) && ["billing_agreed", "billing_late"].every((t) => same(pays(t).map((r) => r.account_id).sort(), [A.hash, B.id].sort())) && same(pays("billing_trials_allowed").map((r) => r.account_id), [B.id]), `${what}: what was given back to it is still known, under its hash, and another trial isn't allowed any more`, pays("billing_refunds"));
  ok(pays("billing_trial_cards").some((r) => r.fingerprint === `card${A.tag}` && r.account_id === A.hash && r.subscription_id === null && r.closed_at > 0) && pays("billing_trial_cards").some((r) => r.fingerprint === `card${B.tag}` && r.account_id === B.id && r.closed_at === null), `${what}: its card had its trial, and since when it's closed`, pays("billing_trial_cards"));
  // (its visit to the admin page stays in that log, under its hash)
  const visit = world.env.SHARE_DB.db.query("SELECT at, admin_id, view, detail FROM admin_views WHERE id = 12").all();
  ok(same(visit, [{ at: s0, admin_id: A.hash, view: "denied", detail: "not-admin" }]), `${what}: the admin page's log keeps its visit, by hash`, visit);
  const asked = Object.fromEntries(world.env.FLEET_DB.db.query("SELECT host, claim, claim_account, claim_until_ms, fleet FROM fleet_pairings").all().map((r) => [r.host, r]));
  ok(["cut", "late"].every((k) => { const r = asked[B.fid(k)]; return r && r.claim === null && r.claim_account === null && r.claim_until_ms === null; }) && asked[B.fid("late")].fleet === B.fid("fleet") && !asked[A.fid("asked")], `${what}: the pairings that are the other's stay, without the deleted account's name; the one it asked for alone is gone`, Object.keys(asked));
  ok(![...world.users].some((u) => A.subjects.includes(u)) && B.subjects.every((u) => world.users.has(u)), `${what}: WorkOS has the other's users and none of the deleted one's`, [...world.users]);
  ok(!world.purged.has(B.id) && world.purged.has(A.id), `${what}: sync was asked for the deleted account, and no other`);
}
/** What holds from the moment a deletion is recorded: no sign-in, no session, no link; and the other person's as before. */
async function closed(what) {
  ok((await signIn(A)) === 403 && (await call("/api/share/me", { headers: as(A) })).status === 401, `${what}: the account can't sign in, and its session is over`);
  ok(same(await links(A), [404, 404, false]), `${what}: its links are gone`, await links(A));
  // (their session is checked on the first day only: after it, WorkOS is asked to refresh it, which isn't this test's)
  ok((clock > T0 + 3_000_000 || (await call("/api/share/me", { headers: as(B) })).status === 200) && same(await links(B), [200, 200, true]), `${what}: the other person is signed in and their link works`);
}

// ---- the test's own rows: every table that can name a person has one of theirs
{
  make();
  const start = state(), db = world.env.SHARE_DB.db, fdb = world.env.FLEET_DB.db;
  const cols = (d, t) => d.query(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  // (the purge's own tables, and the site's log of its admins' views, whose admin here is nobody's)
  const NOT = ["purges", "tombstones", "r2_deletes", "admin_views", "sync_admin_requests", "activity_days", "activity_country_days"];
  for (const t of Object.keys(world.env.SHARE_DB.dump())) if (!NOT.includes(t) && cols(db, t).some((c) => /account|owner|admin|actor|email|_by$/.test(c)) && t !== "identity_email_clock") ok(start[t].some(ofA), `${t} can name an account: give each person a row of it here, and see that it goes`);
  for (const t of Object.keys(world.env.FLEET_DB.dump())) if (cols(fdb, t).some((c) => /fleet|host|agent|account/.test(c)) || t === "fleet_bucket_hits") ok(start[t].some(ofA), `${t} can name a fleet, a host or an account: give each person a row of it here, and see that it goes`);
  // (what the fleet counts under an account's id: each kind of key has a row here)
  const counted = readdirSync(join(here, "../fleet")).filter((f) => f.endsWith(".ts")).flatMap((f) => [...readFileSync(join(here, "../fleet", f), "utf8").matchAll(/\bbucket\(\s*db,\s*`([^`$]*)\$\{([^}]*account[^}]*)\}/g)].map((x) => x[1]));
  ok(counted.length >= 3 && counted.every((k) => start.fleet_bucket_hits.some((r) => r.includes(`"${k}${A.id}"`))), "every count kept under an account's id has a row here", counted);
  ok(same(await links(A), [200, 200, true]) && same(await links(B), [200, 200, true]), "both links work", [await links(A), await links(B)]);
}

// ---- what the request needs
{
  make();
  const start = state(), nothing = (what) => ok(same(state(), start), `${what}: nothing changed`);
  ok((await ask(undefined, {})).status === 401, "signed out: 401"); nothing("signed out");
  world.env.SHARE_DB.db.query("UPDATE sessions SET reauth_ms = ? WHERE account_id = ?").run(T0 - 16 * 60_000, A.id);
  let r = await ask(), b = await r.json();
  ok(r.status === 401 && b.error === "fresh_auth_required" && b.reauth === "/auth/login?reauth=1", "a sign-in confirmed 16 minutes ago: asked to confirm it", b);
  world.env.SHARE_DB.db.query("UPDATE sessions SET reauth_ms = NULL WHERE account_id = ?").run(A.id);
  ok((await ask()).status === 401, "a sign-in never confirmed: 401");
  world.env.SHARE_DB.db.query("UPDATE sessions SET reauth_ms = ? WHERE token_hash = ?").run(T0, sha(A.token));
  nothing("no recent sign-in");
  for (const body of [{}, { confirm: "delete", account: A.id }, { confirm: "delete my account " + "x", account: A.id }]) ok((await ask(body)).status === 400, "without the phrase: 400", body);
  ok((await ask({ confirm: "delete my account" })).status === 409 && (await ask({ confirm: "delete my account", account: B.id })).status === 409, "another account than the one signed in, or none named: 409");
  ok((await call("/api/share/delete-account", { method: "POST", headers: { ...as(A), origin: "https://elsewhere.test" }, body: J({ confirm: "delete my account", account: A.id }) })).status === 403, "from another site: 403");
  ok((await call("/api/share/delete-account", { headers: as(A) })).status === 404, "GET: 404");
  nothing("refused");
  r = await (await call("/api/share/me", { headers: as(A) })).json();
  ok(r.delete_account === true, "the page is told that it can be asked for", r);
  // (where the files the site stores for an account aren't deleted with it: not offered, and refused before anything else)
  for (const off of [undefined, "", "0", "true"]) {
    if (off === undefined) delete world.env.CLOUD_DELETES; else world.env.CLOUD_DELETES = off;
    r = await (await call("/api/share/me", { headers: as(A) })).json();
    const no = await ask(), why = await no.json();
    ok(r.account_id === A.id && !("delete_account" in r) && no.status === 403 && /nothing was deleted/.test(why.error) && !no.headers.get("set-cookie"), `CLOUD_DELETES ${J(off)}: not offered, and refused in words`, [r.delete_account, no.status, why]);
  }
  world.env.SHARE_DB.db.query("UPDATE sessions SET reauth_ms = NULL WHERE account_id = ?").run(A.id);
  ok((await ask()).status === 403, "…and nobody is asked to confirm their sign-in for it");
  world.env.SHARE_DB.db.query("UPDATE sessions SET reauth_ms = ? WHERE token_hash = ?").run(T0, sha(A.token));
  nothing("CLOUD_DELETES off");
  world.env.CLOUD_DELETES = "1";
  // (the session ended after it was read, before the deletion was recorded)
  between = { at: "batch: ", run: () => world.env.SHARE_DB.db.query("DELETE FROM sessions WHERE token_hash = ?").run(sha(A.token)) };
  r = await ask();
  ok(r.status === 401 && between === null && !recorded().length && world.env.SHARE_DB.db.query("SELECT deleting FROM accounts WHERE account_id = ?").get(A.id).deleting === null && same(await links(A), [200, 200, true]), "signed out in the moment between: 401, and nothing is deleted", r.status);
  make();
  // (a site with its own sign-in has its own command for it)
  world.env.AUTH_PROVIDER = "local";
  world.env.SHARE_DB.db.query("UPDATE sessions SET kind = 'local', idle_s = 86400, last_used = ?, expires = ? WHERE account_id = ?").run(s0, s0 + 86400, A.id);
  r = await call("/api/share/me", { headers: as(A) });
  ok(r.status === 200 && !("delete_account" in (await r.json())) && (await ask()).status === 404, "a self-hosted site: not offered, 404");
}

// ---- nobody had looked at its payments yet: none of them counts as used, so each one can be found and given back
{
  make();
  world.env.SHARE_DB.db.query("UPDATE billing_accounts SET paid_n = NULL, charge_id = NULL WHERE account_id = ?").run(A.id);
  await ask(); await settle();
  const over = world.env.SHARE_DB.db.query("SELECT account_id, paid_n FROM billing_over WHERE subscription_id = ?").all(`sub_${A.tag}`);
  ok(same(over, [{ account_id: A.hash, paid_n: 0 }]), "closed before anybody looked at its payments: known to be over, with none of them used", over);
}

// ---- it all works
{
  make();
  const r = await ask();
  ok(r.status === 200 && /^__Host-sb_session=;.*Max-Age=0/i.test(r.headers.get("set-cookie") ?? ""), "asked for: 200, and the cookie is cleared", [r.status, r.headers.get("set-cookie")]);
  await settle();
  // (an upload was under way: its own end is waited for, so the last step is the next daily job's)
  await closed("asked for");
  ok(world.ends.includes(`remote relay ann-remote`) && !world.ends.some((x) => x.includes("bob")), "its computers' links end, and no other's", world.ends);
  await day();
  ok(finished(), "finished by the next daily job", recorded());
  complete("asked for", 1);
  await closed("finished");
  ok((await ask()).status === 401, "asked again: signed out");
  const again = await identityAccount(world.env.SHARE_DB, ISSUER, "user_annAgain");
  ok(again && again.account_id !== A.id, "signing up again makes a new account");
  for (let i = 0; i < 2; i++) await day();
  complete("days later", 3);
}
// (without an upload under way, the request's own run ends it)
{
  make();
  world.env.SHARE_DB.db.query("DELETE FROM reservations").run();
  await ask(); await settle();
  ok(finished(), "with no upload under way, finished at once", recorded());
}

// ---- WorkOS away, or not answering as itself: the rest goes, and the account's end waits for it
for (const down of [503, 401, 404]) {
  make();
  world.workosDown = down;
  await ask(); await settle(); await day(); await day();
  const what = `WorkOS answers ${down}`;
  await closed(what);
  const now = state(), left = Object.entries(now).flatMap(([t, l]) => l.filter((r) => r.includes(A.id)).map(() => t));
  ok(recorded()[0]?.status === "files" && same([...new Set(left)].sort(), ["accounts", "identities", "purges", "revoke_outbox"]) && !now.files.some((k) => k.startsWith(prefix(A))), `${what}: shares and files are gone, only its sign-in waits`, [recorded(), left]);
  ok(!J(now).includes(A.emails[0]) && !J(now).includes(A.name), `${what}: its name and addresses are gone already`);
  world.workosDown = false;
  await day();
  ok(finished(), `${what}, then back: finished`, recorded());
  complete(what, 3);
}

// ---- WorkOS has no such user only when it says so itself, of that user
{
  const c = { env: "test", clientId: "client_T", issuer: ISSUER, apiKey: "k", api: WORKOS }, U = "user_annone";
  const gives = async (del, get) => { const did = []; const r = await deleteUser(c, U, async (u, i) => { did.push(i.method ?? "GET"); const a = did.length === 1 ? del : get; if (!a) throw new Error("no answer"); return typeof a[1] === "string" ? new Response(a[1], { status: a[0] }) : a[1] ? Response.json(a[1], { status: a[0] }) : new Response(null, { status: a[0] }); }); return `${r} ${did}`; };
  const none = [404, { message: `User not found: '${U}'.`, code: "entity_not_found", entity_id: U }], route = [404, { message: "Route not found" }];
  for (const [what, del, get, want] of [
    ["deleted", [204], null, "gone DELETE"], ["deleted, in 200", [200, {}], null, "gone DELETE"],
    ["gone already", none, none, "gone DELETE,GET"], ["gone already, with the message only", none, [404, { message: `User not found: '${U}'.` }], "gone DELETE,GET"], ["gone already, with the code only", none, [404, { code: "entity_not_found", message: "Not found" }], "gone DELETE,GET"],
    ["gone already, with the code in the message too", none, [404, { code: "entity_not_found", entity_id: U, message: "User not found (entity_not_found)." }], "gone DELETE,GET"], ["the user is still there", none, [200, { id: U }], "failed DELETE,GET"], ["no such route", route, route, "failed DELETE,GET"], ["no such route, then no answer", route, null, "failed DELETE,GET"],
    ["a 404 that names the path", route, [404, { message: `Cannot GET /user_management/users/${U}` }], "failed DELETE,GET"], ["another user", none, [404, { message: "User not found: 'user_other'." }], "failed DELETE,GET"],
    ["something else isn't there", none, [404, { code: "entity_not_found", entity_id: "client_T", message: "x" }], "failed DELETE,GET"], ["the code, but words about another user", none, [404, { code: "entity_not_found", message: "User not found: 'user_other'." }], "failed DELETE,GET"], ["the code and this id, but words about another user", none, [404, { code: "entity_not_found", entity_id: U, message: "User not found: 'user_other'." }], "failed DELETE,GET"], ["a page", [404, "<h1>404</h1>"], [404, "<h1>404</h1>"], "failed DELETE,GET"], ["an outage", [503, "down"], none, "failed DELETE"], ["another's words with 401", none, [401, none[1]], "failed DELETE,GET"],
  ]) { const got = await gives(del, get); ok(got === want, `WorkOS, ${what}: ${want}`, got); }
}

// ---- the log says each day what a sign-in record waits for, and what a person has to do; never whose it is
const waiting = () => said.filter((x) => x.for === "sign_in");
const quiet = () => ![A.id, A.hash, ...A.subjects, ...A.emails].some((x) => J(said).includes(x));
{
  make();
  world.noRoute = true; said.length = 0;
  await ask(); await settle(); await day();
  ok(recorded()[0]?.status === "files" && waiting().length === 4 && waiting().every((x) => x.why === "no_answer" && x.todo) && quiet(), "a 404 that isn't about the user: the deletion waits, and says so", [recorded(), said]);
  world.noRoute = false;
  await day();
  ok(finished(), "…then WorkOS's own answer: finished", recorded());
  complete("no route", 2);
}
{
  make();
  const db = world.env.SHARE_DB.db, OTHER = "https://signin.elsewhere.test/client_OLD";
  db.query("UPDATE identities SET issuer = ? WHERE subject IN (?, ?)").run(OTHER, A.subjects[1], B.subjects[1]);
  // (the other person, with a record of that service too, is having only what they shared deleted: it waits for its upload)
  ok((await call("/api/share/delete-everything", { method: "POST", headers: as(B), body: J({ confirm: "delete" }) })).status === 200, "the other person deletes what they shared");
  await settle();
  db.query("UPDATE reservations SET expires = ? WHERE account_id = ?").run(s0 + 100 * DAY, B.id);
  said.length = 0;
  await ask(); await settle();
  for (let i = 0; i < 2; i++) {
    said.length = 0; await day();
    ok(waiting().length === 1 && waiting()[0].why === "other_service" && waiting()[0].issuer === OTHER && /delete that user at the service.*delete that row of identities/.test(waiting()[0].todo) && quiet(), "a sign-in record of another service: each day the log says what a person has to do", said);
  }
  ok(recorded()[0]?.status === "files" && !world.users.has(A.subjects[0]) && world.users.has(A.subjects[1]), "…and WorkOS isn't asked to delete that one", recorded());
  ok((await signIn(A)) === 403, "another service's record: the account can't sign in");
  ok(db.query("SELECT deleting FROM accounts WHERE account_id = ?").get(B.id).deleting !== null, "…while the other person's shares are still being deleted");
  // (done by hand, as the log says)
  world.users.delete(A.subjects[1]);
  const found = db.query(/SELECT identity_id.*?IS NOT NULL\)/.exec(waiting()[0].todo)[0]).all();
  ok(found.length === 1 && found[0].issuer === OTHER && found[0].subject === A.subjects[1], "the log's own query finds that record", found);
  db.query("DELETE FROM identities WHERE identity_id = ?").run(found[0].identity_id);
  await day();
  ok(finished() && !J(state()).includes(A.id), "…done by hand: the next daily job ends it", recorded());
  ok(db.query("SELECT COUNT(*) AS n FROM identities WHERE account_id = ?").get(B.id).n === 2 && B.subjects.every((u) => world.users.has(u)), "…and the other person's sign-ins are all there");
}
{
  make();
  await breaking({ at: 1e9, how: "before", dead: false }, () => ask().then((r) => { dead = true; return r; }));
  delete world.env.WORKOS_API_KEY;
  for (let i = 0; i < 2; i++) {
    said.length = 0; await day();
    ok(waiting().length === 1 && waiting()[0].why === "config" && /WORKOS_API_KEY/.test(waiting()[0].todo) && quiet(), "this site's WorkOS key is missing: each day the log says so", said);
  }
  world.env.WORKOS_API_KEY = "sk_test_rows"; said.length = 0;
  await day();
  ok(finished() && !waiting().length, "…set again: finished", recorded());
  complete("the key was missing", 3);
}

// (it names the settings that are missing, those only, and no value of any)
for (const k of ["AUTH_ENV", "AUTH_ORIGIN", "WORKOS_CLIENT_ID", "WORKOS_ISSUER", "WORKOS_API_KEY", "REFRESH_KEYS", "SESSION_KEY"]) {
  make();
  await breaking({ at: 1e9, how: "before", dead: false }, () => ask().then((r) => { dead = true; return r; }));
  const values = [world.env.WORKOS_CLIENT_ID, world.env.WORKOS_ISSUER, world.env.WORKOS_API_KEY, world.env.REFRESH_KEYS, world.env.AUTH_ORIGIN];
  delete world.env[k]; said.length = 0;
  await day();
  const w = waiting()[0], named = w?.todo.match(/\b[A-Z]+(?:_[A-Z]+)+\b/g);
  ok(waiting().length === 1 && w.why === "config" && same(w.missing, [k]) && same(named, [k]) && !values.some((v) => J(said).includes(v)), `${k} is missing: the log names it, and no other`, said);
}

// ---- one account after the other: a pairing the first asked for goes with the host's own account
{
  make();
  await ask(); await settle();
  const kept = world.env.FLEET_DB.dump().fleet_pairings;
  ok(kept.some((r) => r.includes(B.fid("cut"))), "the first deleted: the pairing of the other's host is there");
  ok((await ask({ confirm: "delete my account", account: B.id }, as(B))).status === 200, "the other deletes their account too");
  await settle(); await day();
  const left = Object.entries(world.env.FLEET_DB.dump()).filter(([, l]) => l.some((r) => ofA(r) || ofB(r)));
  ok(left.length === 0, "both deleted: nothing is left of either fleet, its hosts or their pairings", left);
}

// ---- a pairing that goes with its fleet takes what another account had approved of it along, and no other approval
{
  make();
  const db = world.env.FLEET_DB.db, more = db.query("INSERT INTO fleet_pairing_approvals (approval, pairing, account, at_ms) VALUES (?, ?, ?, 0)");
  more.run(B.fid("apprx"), A.fid("pair"), B.id); more.run(A.fid("appry"), B.fid("pair"), A.id);
  await ask(); await settle();
  const left = db.query("SELECT approval FROM fleet_pairing_approvals").all().map((r) => r.approval);
  ok(same(left, [B.fid("appr")]), "the approvals of the pairings that went are gone, whoever gave them; those of the other's pairing by the other stay", left);
}

// ---- an account without a fleet, that only asked for a pairing
{
  make();
  world.env.FLEET_DB.db.query("DELETE FROM fleet_accounts WHERE account = ?").run(A.id);
  await ask(); await settle(); await day();
  const f = world.env.FLEET_DB.dump(), has = (t, id) => f[t].some((r) => r.includes(id));
  ok(!has("fleet_pairings", A.fid("asked")) && !has("fleet_pairing_nonces", A.fid("asked")) && !has("lease_nonces", A.fid("asked")), "no fleet: the pairing it asked for goes, with its computer's nonces");
  ok(["cut", "late"].every((k) => ["fleet_pairings", "fleet_pairing_nonces", "lease_nonces"].every((t) => has(t, B.fid(k)))) && !J(f).includes(A.id), "no fleet: a computer of the other's fleet stays as it is");
}

// ---- cloud volumes that can't be deleted yet: the rest goes, the sign-in at WorkOS too, and the log says what is waited for
{
  make();
  world.volumes = true; said.length = 0;
  await ask(); await settle(); await day(); await day();
  const now = state(), left = Object.entries(now).flatMap(([t, l]) => l.filter(named).map(() => t));
  ok(recorded()[0]?.status === "files" && same(left, ["purges"]) && !now.files.some((k) => k.startsWith(prefix(A))) && !A.subjects.some((u) => world.users.has(u)), "volumes left: only the deletion's own record still names the account", [recorded(), left]);
  ok(said.some((x) => same(x, { code: "account_deletion_waits", for: "volumes" })) && !J(said).includes(A.id), "volumes left: the log says what the deletion waits for, and not whose it is", said);
  await closed("volumes left");
  // (no answer about them isn't "none left")
  world.volumes = "error"; said.length = 0;
  await day();
  ok(recorded()[0]?.status === "files" && said.some((x) => x.for === "volumes"), "whether volumes are left can't be told: it waits", [recorded(), said]);
  world.volumes = false;
  await day();
  ok(finished(), "volumes gone: finished by the next daily job", recorded());
  complete("volumes gone", 4);
}

// ---- every call breaks: in the request, then in the daily job that goes on with one cut short
let cases = 0, most = 0;
const end = async (what) => {
  let days = 0;
  while (!finished() && days < 3) { await day(); days++; if (days === 1) await closed(what); }
  most = Math.max(most, days);
  ok(finished() && days <= 1, `${what}: the next daily job ends it (${days} days)`, recorded());
  complete(what, days);
};
for (const how of ["before", "after"]) for (const rest of [false, true]) {
  for (let at = 1; ; at++) {
    make();
    const start = state(), { made, r } = await breaking({ at, how, dead: rest }, () => ask());
    if (made < at) break;
    cases++;
    const what = `the request's call ${at} breaks ${how} it took effect${rest ? ", and all after it" : ""} (${log[at - 1].slice(0, 70)})`;
    if (!recorded().length) {
      ok(r?.status !== 200 && same(state(), start), `${what}: not recorded, and nothing changed`, r?.status);
      ok((await ask()).status === 200, `${what}: asked again, 200`);
      await settle();
    }
    await closed(what);
    await end(what);
  }
  for (let at = 1; ; at++) {
    make();
    // (the request's own run stops right after the deletion is recorded)
    await breaking({ at: 1e9, how: "before", dead: false }, () => ask().then((r) => { dead = true; return r; }));
    ok(recorded()[0]?.status !== "done", "cut short after it was recorded");
    clock += DAY * 1000;
    const { made } = await breaking({ at, how, dead: rest }, () => scheduled(world.env));
    if (made < at) break;
    cases++;
    const what = `the daily job's call ${at} breaks ${how} it took effect${rest ? ", and all after it" : ""} (${log[at - 1].slice(0, 70)})`;
    await closed(what);
    if (finished()) complete(what, 1); else { const d = clock; await day(); most = Math.max(most, 2); ok(finished(), `${what}: the job after it ends it`, recorded()); complete(what, 2); clock = d; }
  }
}
console.log(`${count - failures}/${count} checks passed (${cases} breaks)`);
process.exit(failures ? 1 : 0);
