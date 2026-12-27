// ci: web-sync.12 order=57
// A command-line device joining an account with a one-time code (web/cloud/sync/cloud-cli.ts, the join routes;
// web/workspace/e2e/cli-join.mjs; plans/sb-cloud-login-join.md), in Miniflare with real Durable Objects. This file plays
// the browser and the command line: the whole exchange, then the device signs in by itself and opens the account's
// epoch. A code needs a recent sign-in, works once and for one message 1, and ends when it is used by another, cancelled,
// lapsed, or the synced data is deleted; every way it can be no good is one answer; its token opens the exchange and
// nothing else; the chain and the account's email only after the person approved the device in the browser.
//
//   node web/cloud/sync/test-cloud-cli-join.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, keyId } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as b64u, idOfBytes, newId, random } from "../../workspace/fleet/core/bytes.mjs";
import { canonText } from "../../workspace/fleet/core/canonical.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { cliTokenMessage } from "../../workspace/e2e/cli-token.mjs";
import { CliJoinChannel, newCliCode, readCliCode } from "../../workspace/e2e/cli-join.mjs";
import { hpkeDouble as hpke } from "../../workspace/e2e/hpke-double.mjs";

useCrypto(webCrypto());
const id = (n) => `c3c3c3c3-00${n}-4c3c-8c3c-c3c3c3c3c3${n}`;
const A = id(11), B = id(12), NEVER = id(13), UNLISTED = id(14), PURGED = id(15), BUSY = id(16), NOBODY = "00000000-0000-4000-8000-000000000000";
let count = 0, failures = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); }
}
const sha = (b) => createHash("sha256").update(b).digest("hex");
const text = (b) => new TextDecoder().decode(b);
const hashOf = (a) => sha("sagebrush-account\n" + a);
const e2eIdOf = (a) => idOfBytes(Uint8Array.from(Buffer.from(hashOf(a).slice(0, 32), "hex")));
const AUD = "https://dev.sagebrush.space";
const rate = (ns, limit) => ({ namespace_id: ns, simple: { limit, period: 60 } });
const limits = { CLOUD_DEVICE_IP: rate("71201", 60), CLOUD_DEVICE_FAIL: rate("71202", 5) };
const on = { SYNC_E2E: "1", CLOUD_CLI: "1", CLOUD_CLI_JOIN: "1" };
const J = JSON.stringify;
// (the messages' own parser and digits, as the page has them: TypeScript, so built first)
const { parsePhase, phaseText, commitOf, shortCode } = await import("data:text/javascript;base64," + execFileSync("bun", ["build", fileURLToPath(new URL("../../workspace/e2e/enroll-wire.ts", import.meta.url)), "--format", "esm", "--target", "node"], { maxBuffer: 64 << 20 }).toString("base64"));

// ---- off unless its own switch is on too, with everything the sign-in needs
await Promise.all([
  ["without its switch", { bindings: { ...on, CLOUD_CLI_JOIN: undefined }, limits }],
  ["without the sign-in's switch", { bindings: { ...on, CLOUD_CLI: undefined }, limits }],
  ["without its limits", { bindings: on }],
  ["not on DEV", { bindings: { ...on, SHARE_DEV: "0" }, limits }],
].map(async ([what, o]) => {
  const h = await startCloud({ accounts: [A], cloud: true, ...o, bindings: JSON.parse(J(o.bindings)) });
  try {
    const at = (method, path, headers = {}, body) => h.fetchAt(h.url, path, { method, headers: { "content-type": "application/json", ...headers }, ...(body ? { body: J(body), } : {}) });
    const c = await readCliCode(await newCliCode({ aud: AUD, account: A }));
    ok((await at("POST", "/api/cloud/v1/device/join", {}, { account: A, session: c.session, access: c.access, msg: "x" })).status === 404, `${what}: no joining`);
    ok((await at("GET", "/api/cloud/v1/device/join/message/2", { authorization: `Bearer sbj1.${A}.${c.session}.${"0".repeat(64)}.${Date.now() + 60000}.${"0".repeat(64)}` })).status === 404, `${what}: nor a join token`);
    if (what !== "not on DEV") {
      const cookie = await h.signIn(A);
      await h.enable(cookie);
      for (const p of ["", `/${c.session}/cancel`]) ok((await at("POST", "/api/sync/v1/e2e/enroll-cli" + p, { cookie, origin: h.url }, { session: c.session, access_hash: c.accessHash })).status === 404, `${what}: no code either ${p}`);
      ok((await at("GET", "/api/sync/v1/e2e/enroll-cli", { cookie, origin: h.url })).status === 404, `${what}: nor is it offered`);
    }
  } finally { await h.stop(); }
}));

const h = await startCloud({ accounts: [A, B, NEVER, PURGED, BUSY], cloud: true, bindings: on, limits });
try {
  let addr = 0;
  // (each request from an address of its own, unless it names one: the limits are per address)
  const req = async (method, path, o = {}) => {
    const body = o.json !== undefined ? J(o.json) : o.body;
    const r = await h.fetchAt(h.url, path, { method, headers: { "cf-connecting-ip": o.ip ?? `10.1.${++addr >> 8}.${addr & 255}`, ...(o.cookie ? { cookie: o.cookie, origin: h.url } : {}), ...(o.token ? { authorization: "Bearer " + o.token } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}), ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}), ...(o.headers ?? {}) }, ...(body !== undefined ? { body } : {}) });
    const t = await r.text();
    let v = {};
    try { v = JSON.parse(t); } catch {}
    return { status: r.status, ...v, code: v.error?.code ?? v.error, raw: t };
  };
  const cloud = (token, method, path, o = {}) => req(method, "/api/cloud/v1/" + path, { ...o, token });
  const cookies = {};
  for (const a of [A, B, PURGED, BUSY]) { cookies[a] = await h.signIn(a); ok((await h.enable(cookies[a])).status === 200, "sync on"); }
  await h.signIn(NEVER);
  const db = await h.mf.getD1Database("SHARE_DB", "sync");
  const objects = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), object = (a) => objects.get(objects.idFromName("acct:" + hashOf(a)));
  const seam = (a, v) => object(a).testE2E(v);
  const signedIn = (a, ago) => db.prepare("UPDATE sessions SET reauth_ms = ?2, fresh_until = ?2 + 900000 WHERE token_hash = ?1").bind(sha(cookies[a].split("=")[1]), ago === null ? null : Date.now() - ago).run();

  // ---- a browser with its account's key chain
  const device = async (name, kind) => {
    const did = newId(), sign = await keyFromSeed(random(32)), kem = await E.newKem();
    return { id: did, sign, kem, rec: { id: did, name, kind, sign: b64u(sign.raw), kem: b64u(kem.publicRaw) }, signer: E.deviceSigner(did, sign) };
  };
  const chainOf = async (a) => {
    const ctx = { aud: AUD, account: e2eIdOf(a) }, d = await device("laptop", "browser"), S = E.newEpochSecret(), rk = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
    const w = { account: a, ctx, d, S, state: null };
    w.append = async (entry, who) => {
      const next = (await E.applyChainEntry(w.state, entry, ctx)).state, wrappers = [];
      for (const r of who) wrappers.push(text(await E.wrapEpoch({ hpke, state: next, ctx, sender: d, recipient: r, n: 0, S })));
      const r = await req("POST", "/api/sync/v1/e2e/chain", { cookie: cookies[a], json: { entry: text(entry), keyring: null, wrappers } });
      if (r.status === 201) w.state = next;
      return r;
    };
    ok((await w.append(await E.sealEntry(d.signer, E.nextBody(null, ctx, "genesis", { device: d.rec, recovery: { sign: b64u(rk.sign.raw), kem: b64u(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(S, ctx.account, 0), keyring: null } }), d.sign, { recovery: rk.sign }), [{ kind: "device", id: d.id }, { kind: "recovery", id: ctx.account }])).status === 201, "a key chain begins");
    return w;
  };

  // ---- a code: made in the browser, opened with a recent sign-in
  const fresh = async (a = A) => readCliCode(await newCliCode({ aud: AUD, account: a }));
  const open = (c, o = {}) => req("POST", "/api/sync/v1/e2e/enroll-cli", { cookie: cookies[o.as ?? c.account], json: { session: c.session, access_hash: c.accessHash, ...(o.body ?? {}) } });
  const cancel = (c, as = c.account) => req("POST", `/api/sync/v1/e2e/enroll-cli/${c.session}/cancel`, { cookie: cookies[as], json: {} });
  const opened = async (a = A) => { const c = await fresh(a), r = await open(c); if (r.status !== 201) throw new Error("not opened: " + r.raw); return c; };
  const join = (c, msg = "hello", o = {}) => cloud(null, "POST", "device/join", { ...o, json: { account: c.account, session: c.session, access: c.access, msg, ...(o.body ?? {}) } });
  const box = (c, n, msg) => req(msg === undefined ? "GET" : "POST", `/api/sync/v1/e2e/enroll/${c.session}/${n}`, { cookie: cookies[c.account], ...(msg === undefined ? {} : { json: { msg } }) });
  const get = (t, p, o) => cloud(t, "GET", "device/join/" + p, o), put = (t, n, msg, o) => cloud(t, "POST", "device/join/message/" + n, { json: { msg }, ...o });

  {
    const c = await fresh();
    const none = await open(c);
    ok(none.status === 404 && none.code === "missing", "an account with no key chain: no code", none);
  }
  const W = await chainOf(A), WP = await chainOf(PURGED);
  {
    const c = await fresh();
    for (const [ago, what] of [[null, "never confirmed"], [15 * 60_000 + 2000, "too old"]]) {
      await signedIn(A, ago);
      const r = await open(c);
      ok(r.status === 401 && r.code === "fresh_auth_required" && r.reauth === "/auth/login?reauth=1", `a sign-in ${what}: no code, and the site's one answer`, r);
    }
    await signedIn(A, 0);
    for (const [what, body] of [["no hash", { access_hash: undefined }], ["a short hash", { access_hash: c.accessHash.slice(1) }], ["a session that isn't one", { session: "x" }], ["one field more", { access: c.access }]])
      ok((await open(c, { body })).status === 400, `a code with ${what}: 400`);
    { const r = await req("POST", "/api/sync/v1/e2e/enroll-cli", { headers: { origin: h.url }, json: { session: c.session, access_hash: c.accessHash } }); ok(r.status === 401, "nor without a session", r); }
    {
      const mine = await req("GET", "/api/sync/v1/e2e/enroll-cli", { cookie: cookies[A] }), none = await req("GET", "/api/sync/v1/e2e/enroll-cli", { headers: { origin: h.url } });
      ok(mine.status === 200 && mine.raw === J({ account: A }) && none.status === 401 && !none.account, "asked whether it is offered: the session's own account, and nothing without a session", { mine, none });
      ok((await req("GET", "/api/sync/v1/e2e/enroll-cli/", { cookie: cookies[A] })).status === 404 && (await req("GET", `/api/sync/v1/e2e/enroll-cli/${c.session}/cancel`, { cookie: cookies[A] })).status === 404 && (await req("PUT", "/api/sync/v1/e2e/enroll-cli", { cookie: cookies[A], json: {} })).status === 404, "nothing else but a POST");
    }
    for (const p of ["enroll-cli/enroll-cli", "enroll-cli/", "enroll-cli/x/enroll-cli", `enroll-cli/${c.session}`, `enroll-cli/${c.session}/cancel/enroll-cli`])
      ok((await req("POST", "/api/sync/v1/e2e/" + p, { cookie: cookies[A], json: { session: c.session, access_hash: c.accessHash } })).status === 404 && (await object(A).testCodes()).length === 0, `no such route: ${p}`);
    const r = await open(c);
    ok(r.status === 201 && Math.abs(r.expires - Date.now() - 600_000) < 5000, "a recent sign-in: a code, for 10 minutes", r);
    ok((await open(c)).code === "exists" && (await open(await fresh(), { body: { session: c.session } })).code === "exists", "its id is opened once");
    const m = newId();
    ok((await req("POST", `/api/sync/v1/e2e/enroll/${m}/1`, { cookie: cookies[A], json: { msg: "ordinary" } })).status === 201 && (await open(c, { body: { session: m } })).code === "exists", "nor over an ordinary setup's");
    const rows = await object(A).testCodes();
    ok(rows.length === 1 && rows[0].access === c.accessHash && !J(rows).includes(c.access), "the server keeps the hash of what opens it, and nothing more", rows);
    const more = [];
    for (let i = 0; i < 4; i++) { const x = await fresh(); more.push([x, (await open(x)).status]); }
    ok(more.map((x) => x[1]).join() === "201,201,201,413", "four at once, and no more", more.map((x) => x[1]));
    ok((await cancel(more[0][0], B)).status === 404 && (await cancel(await fresh())).status === 404, "another account cancels none of them; one that isn't there: 404");
    await signedIn(A, null);
    for (const x of [c, more[0][0], more[1][0], more[2][0]]) ok((await cancel(x)).status === 200, "cancelled, whatever the sign-in's age");
    await signedIn(A, 0);
    ok((await open(more[3][0])).status === 201 && (await cancel(more[3][0])).status === 200 && (await cancel(more[3][0])).status === 200, "a cancelled one makes room; cancelled twice is cancelled");
  }

  // ---- every way a code can be no good is one answer; and an account that isn't registered is never asked
  const c1 = await opened();
  const t1 = await join(c1, "first");
  ok(t1.status === 200 && t1.token.startsWith(`sbj1.${A}.${c1.session}.${sha("first")}.`) && Object.keys(JSON.parse(t1.raw)).join() === "token,expires_ms" && Math.abs(t1.expires_ms - Date.now() - 600_000) < 10_000, "a code used, with message 1: a join token for as long as the code", t1);
  ok((await box(c1, 1)).msg === "first", "the browser finds message 1");
  {
    const gone = await opened(), c = await opened(), other = await fresh();
    await cancel(gone);
    const asked = await object(A).testCliAsked();
    const refusals = [
      ["a session that doesn't exist", await join(other)],
      ["another access", await join(c, "x", { body: { access: other.access } })],
      ["the hash of the access", await join(c, "x", { body: { access: c.accessHash } })],
      ["a cancelled one", await join(gone)],
      ["a used one, with another message", await join(c1, "second")],
      ["another account's", await join(c, "x", { body: { account: B } })],
      ["an account that doesn't exist", await join(c, "x", { body: { account: NOBODY } })],
      ["an account that never turned sync on", await join(c, "x", { body: { account: NEVER } })],
      ["an account that may not sync", await join(c, "x", { body: { account: UNLISTED } })],
    ];
    for (const column of ["deleting", "disabled"]) {
      await db.prepare(`UPDATE accounts SET ${column} = 1 WHERE account_id = ?1`).bind(A).run();
      refusals.push([`an account whose ${column} is set`, await join(c)]);
      ok((await get(t1.token, "message/2")).status === 403, `${column} set: a token given before is refused`);
      await db.prepare(`UPDATE accounts SET ${column} = NULL WHERE account_id = ?1`).bind(A).run();
    }
    await seam(A, { shift: 600_001 });
    refusals.push(["one that lapsed", await join(c)], ["a used one that lapsed, sent again", await join(c1, "first")]);
    ok((await get(t1.token, "message/2")).status === 410, "lapsed: its token too: 410");
    await seam(A, { shift: 0 });
    for (const [what, r] of refusals) ok(r.status === 403 && r.raw === refusals[0][1].raw && !r.raw.includes(c.access), `${what}: the one refusal`, r);
    ok((await object(A).testCliAsked()) === asked + 7 && (await object(NOBODY).testCliAsked()) === 0 && (await object(NEVER).testCliAsked()) === 0 && (await object(UNLISTED).testCliAsked()) === 0, "an account not registered, being deleted or disabled: its object isn't asked", { asked, now: await object(A).testCliAsked() });
    for (const [what, r] of [["no message", await join(c, undefined, { body: { msg: undefined } })], ["an empty one", await join(c, "")], ["one over 16 KiB", await join(c, "x".repeat(16385))], ["a body over the bound", await join(c, "x".repeat(50_000))], ["a short access", await join(c, "x", { body: { access: "AAAA" } })], ["a session that isn't one", await join(c, "x", { body: { session: "x" } })], ["no JSON", await cloud(null, "POST", "device/join", { body: "hello" })]])
      ok(r.status === 400 && !r.token, `${what}: 400`, r);
    ok((await cloud(null, "GET", "device/join")).status === 405, "only POST");
    for (const headers of [{ cookie: "x=1" }, { cookie: cookies[A] }, { origin: h.url }]) {
      ok((await join(c, "x", { headers })).status === 403, "with a cookie or an origin: 403");
      ok((await get(t1.token, "message/2", { headers })).status === 403, "with the token too");
    }
    await object(A).testFailCli();
    ok((await join(c)).status === 503, "no answer: 503");
    const at = await Promise.all(["one", "two", "three"].map((m) => join(c, m)));
    ok(at.filter((r) => r.status === 200).length === 1 && at.filter((r) => r.status === 403).length === 2, "after all of that it still works: three at once, one of them", at.map((r) => r.status));
    const won = at.findIndex((r) => r.status === 200), again = await join(c, ["one", "two", "three"][won]);
    ok(again.status === 200 && (await get(again.token, "message/2")).status === 404 && (await box(c, 1)).msg === ["one", "two", "three"][won], "the very same request again: a token again, and one message");
    await object(A).testFailCli();
    ok((await get(again.token, "message/2")).status === 503, "no answer to the token: 503");
    await cancel(c);
  }

  // ---- the ordinary mailbox can't open, reopen or answer for the new device in a code's session
  {
    const c = await opened(), lapsed = await opened();
    ok((await box(c, 1, "x")).code === "exists", "message 1, the code open: refused");
    ok((await box(c, 2, "x")).code === "missing", "message 2 before the code is used: refused");
    ok((await join(c)).status === 200 && (await box(c, 1, "x")).code === "exists", "message 1, the code used: refused");
    ok((await box(c, 2, "from the browser")).status === 201 && (await box(c, 3, "x")).status === 403 && (await box(c, 5, "x")).status === 403, "its own messages only: 3 and 5 are the device's");
    await cancel(c);
    ok((await box(c, 1, "x")).code === "exists" && (await box(c, 2, "x")).code === "missing" && (await box(c, 1)).status === 404 && (await box(c, 2)).status === 404, "cancelled: not opened again, and its messages are gone");
    ok((await open(c)).code === "exists", "nor as a code");
    await seam(A, { shift: 700_000 });
    ok((await box(lapsed, 1, "x")).code === "exists" && (await open(lapsed)).code === "exists", "lapsed: neither");
    await seam(A, { shift: 25 * 3600_000 });
    ok((await open(lapsed)).status === 201 && (await cancel(lapsed)).status === 200, "a day later its row is swept, and the id is as any other");
    await seam(A, { shift: 0 });
  }

  // ---- what a join token opens, and when
  const c2 = await opened(), t2 = (await join(c2, "m1")).token, c3 = await opened(), t3 = (await join(c3)).token;
  {
    const paths = [["GET", "message/2"], ["GET", "message/4"], ["GET", "chain"], ["GET", "account"]];
    for (const [m, p] of paths) ok((await cloud(t2, m, "device/join/" + p)).status === 404, `${p} before the browser answered: 404`);
    ok((await put(t2, 3, "early")).code === "order", "message 3 before message 2: refused");
    await box(c2, 2, "m2");
    ok((await get(t2, "message/2")).msg === "m2", "message 2");
    ok((await get(t2, "chain")).status === 404 && (await get(t2, "account")).status === 404, "the chain and the account: not yet");
    ok((await put(t2, 5, "early")).code === "order", "message 5 before message 4: refused");
    const two = [await put(t2, 3, "m3"), await put(t2, 3, "m3"), await put(t2, 3, "m3 changed")];
    ok(two.map((r) => r.status).join() === "201,201,409" && (await box(c2, 3)).msg === "m3", "message 3, again the same: stored once; another: refused", two);
    ok((await get(t2, "chain")).status === 404 && (await get(t2, "account")).status === 404, "the digits are shown, and nobody approved: the chain and the account still aren't");
    for (const [m, p] of [["GET", "message/1"], ["GET", "message/3"], ["GET", "message/5"], ["POST", "message/2"], ["POST", "message/4"], ["POST", "chain"], ["GET", "chain/x"], ["GET", "wrapper"], ["DELETE", "message/3"], ["GET", "message/6"], ["GET", ""]])
      ok((await cloud(t2, m, "device/join/" + p, m === "POST" ? { json: { msg: "x" } } : {})).status === 403, `not open: ${m} ${p}`);
    for (const [m, p] of [["GET", "own"], ["GET", "device/chain"], ["GET", "device/wrapper"], ["GET", `volumes/${newId()}/head`], ["GET", "token"], ["POST", "volumes"]])
      ok((await cloud(t2, m, p, m === "POST" ? { json: {} } : {})).status === 403, `nor any other route: ${m} ${p}`);
    { const r = await req("GET", "/api/sync/v1/e2e/chain", { token: t2 }); ok([401, 403].includes(r.status) && !r.entries, "nor anything of the site's", r); }
    const [, a, s, first, until] = t2.split("."), hmac = async (m) => { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("cloud-url-key"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(m))).toString("hex"); };
    const made = async (a, s, first, until, label = "cloud-cli-join-v1") => `sbj1.${a}.${s}.${first}.${until}.${await hmac([label, a, s, first, until].join("\n"))}`;
    ok((await made(a, s, first, until)) === t2, "(the server's MAC, made here)");
    for (const [what, t, want] of [
      ["another account's", t2.replace(A, B), 401], ["another session's", t2.replace(s, c1.session), 401], ["another message 1's", t2.replace(first, sha("x")), 401], ["a later end", t2.replace(until, String(Number(until) + 1)), 401],
      ["a changed MAC", t2.slice(0, -1) + (t2.endsWith("0") ? "1" : "0"), 401], ["another kind's MAC", await made(a, s, first, until, "cloud-cli-token-v1"), 401], ["one for too long", await made(a, s, first, Date.now() + 3600_000), 401],
      ["one past its time", await made(a, s, first, Date.now() - 1), 410], ["the server's own, for a message 1 the code wasn't used with", await made(a, s, sha("x"), until), 410], ["the server's own, for a code that isn't there", await made(a, newId(), first, until), 410], ["nothing", undefined, 401],
    ]) ok((await get(t, "message/2")).status === want, `a token with ${what}: ${want}`);
    await box(c2, 4, "m4");
    await db.prepare("UPDATE accounts SET email = NULL WHERE account_id = ?1").bind(A).run();
    const acct = async () => { const r = await get(t2, "account"); return [r.status, r.account, r.email]; };
    ok(J(await acct()) === J([200, A, null]), "approved: whose account it is; one with no email says so", await acct());
    await db.prepare("UPDATE accounts SET email = 'ada@example.org' WHERE account_id = ?1").bind(A).run();
    ok(J(await acct()) === J([200, A, "ada@example.org"]), "and its email, from the server's own record");
    const ch = await get(t2, "chain?from=0");
    ok(ch.status === 200 && ch.entries.length === W.state.seq + 1 && ch.head.hash === W.state.head && (await get(t2, "chain?from=x")).status === 400, "and the key chain");
    ok((await get(t3, "message/2")).status === 404 && (await get(t3, "chain")).status === 404, "another code's token gets none of it");
    ok((await cancel(c2)).status === 200, "cancelled in the browser");
    for (const [m, p] of [...paths, ["POST", "message/3"], ["POST", "message/5"]]) ok((await cloud(t2, m, "device/join/" + p, m === "POST" ? { json: { msg: "m3" } } : {})).status === 410, `cancelled: ${m} ${p}: 410 at once`);
  }

  // ---- a joining device's requests are counted for its code alone, never against the browser's
  {
    const c = await opened(), t = (await join(c)).token;
    await box(c, 2, "m2");
    await seam(A, { freeze: true });
    const s = (await Promise.all(Array.from({ length: 125 }, () => get(t, "message/2")))).map((r) => r.status);
    ok(s.filter((x) => x === 200).length === 120 && s.filter((x) => x === 429).length === 5, "120 at once, then 429", s.filter((x) => x === 200).length);
    ok((await put(t, 3, "x")).status === 429, "its messages too");
    ok((await get(t3, "message/2")).status === 404, "another code's device goes on");
    ok((await box(c, 2)).status === 200 && (await box(c, 4, "x")).code === "order", "and so does the browser");
    await seam(A, { freeze: false });
    // (failures, per address: a limit counts within a minute of the clock, so begun early in one)
    const now = Date.now() % 60_000; if (now > 45_000) await new Promise((r) => setTimeout(r, 60_100 - now));
    const x = await fresh(), bad = [];
    for (let i = 0; i < 7; i++) bad.push((await join(x, "x", { ip: "10.8.0.1" })).status);
    ok(bad.join() === "403,403,403,403,403,429,429", "five wrong codes from one address in a minute, then 429", bad);
    // (and a joining device's own requests, per address, before its token is looked at)
    const many = (await Promise.all(Array.from({ length: 65 }, (_, i) => cloud(i % 2 ? t3 : "sbj1.x", "GET", "device/join/message/2", { ip: "10.8.0.2" })))).map((r) => r.status);
    ok(many.filter((x) => x === 429).length === 5 && (await cloud(t3, "GET", "device/join/message/2", { ip: "10.8.0.3" })).status === 404, "a joining device's requests from one address: past its limit, 429; another address goes on", many.join());
    await cancel(c); await cancel(c3);
  }

  // ---- 16 enrollments at once in an account, in whatever order: a code has its place from when it is made
  {
    await chainOf(BUSY);
    const start = async (n) => { const got = []; for (let i = 0; i < n; i++) got.push((await req("POST", `/api/sync/v1/e2e/enroll/${newId()}/1`, { cookie: cookies[BUSY], json: { msg: "ordinary" } })).status); return got.join(); };
    const c = await opened(BUSY), k = await opened(BUSY);
    ok((await start(13)) === Array(13).fill(201).join() && (await join(c)).status === 200, "two codes and 13 browsers, then one code used");
    ok((await start(2)) === "201,413", "a used code has one place: one browser more, and no other");
    ok((await open(await fresh(BUSY))).status === 413, "nor another code");
    await cancel(c);
    ok((await start(2)) === "201,413", "a used code cancelled makes room for one");
    await cancel(k);
    const again = await opened(BUSY);
    ok((await start(1)) === "413" && (await join(again)).status === 200, "so does an unused one, and a code may take the place");
  }

  // ---- "Delete my synced data" ends every code, open or used
  {
    const open1 = await opened(PURGED), used1 = await opened(PURGED), t = (await join(used1)).token;
    const status = async () => req("GET", "/api/sync/v1/status", { cookie: cookies[PURGED] });
    await req("POST", "/api/sync/v1/delete", { cookie: cookies[PURGED], json: { confirm: "delete", generation: (await status()).generation } });
    for (let i = 0; i < 100 && (await status()).state !== "off"; i++) await new Promise((r) => setTimeout(r, 100));
    ok((await join(open1)).status === 403 && (await join(used1)).status === 403 && (await get(t, "message/2")).status === 410, "the synced data deleted: no code goes on, nor its token");
    const c = await opened(PURGED);
    ok((await join(c)).status === 200 && WP.state.seq === 0, "with sync off its key chain stays, and a new code works: its cloud volumes need its devices");
  }

  // ---- the whole of it: the browser and the command line, with what each checks
  {
    const code = await newCliCode({ aud: AUD, account: A }), inBrowser = await readCliCode(code), inTerminal = await readCliCode(` ${code}\n`);
    ok((await open(inBrowser)).status === 201, "the browser opens a code; the person pastes it");
    const cli = await device("build server", "cli"), nN = random(32), nE = random(32), ctx = { aud: inTerminal.aud, account: e2eIdOf(inTerminal.account) };
    const T = new CliJoinChannel(inTerminal, "device"), P = new CliJoinChannel(inBrowser, "browser");
    // (every message is what the page's own parser takes, as it leaves and as it arrives)
    const token = (await join(inTerminal, await T.seal(phaseText({ v: 1, account: ctx.account, device: cli.rec, commit: await commitOf(cli.rec, nN) })))).token;
    const m1 = parsePhase(1, await P.open((await box(inBrowser, 1)).msg), "cli");
    await box(inBrowser, 2, await P.seal(phaseText({ v: 1, device: { id: W.d.id, sign: W.d.rec.sign }, head: { seq: W.state.seq, hash: W.state.head }, nE: b64u(nE) })));
    const m2 = parsePhase(2, await T.open((await get(token, "message/2")).msg));
    await put(token, 3, await T.seal(phaseText({ v: 1, nN: b64u(nN) })));
    const m3 = parsePhase(3, await P.open((await box(inBrowser, 3)).msg)), theirs = Uint8Array.from(Buffer.from(m3.nN, "base64url"));
    ok(m1.account === ctx.account && m1.commit === (await commitOf(m1.device, theirs)) && m1.device.id === cli.id && m2.device.id === W.d.id, "three messages: each side has the other's keys and nonce, and the terminal's nonce opens its commitment");
    const digits = [await shortCode(inBrowser.session, m1.device, { id: W.d.id, sign: W.d.rec.sign }, theirs, nE), await shortCode(inTerminal.session, cli.rec, m2.device, nN, Uint8Array.from(Buffer.from(m2.nE, "base64url")))];
    ok(digits[0] === digits[1] && /^\d{6}$/.test(digits[0]), "both show the same six digits", digits);
    // (the person compares the digits, in the browser, and approves)
    const draft = E.nextBody(W.state, W.ctx, "add", { device: m1.device, pop: null }), pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, cli.kem.publicRaw, pre);
    await box(inBrowser, 4, await P.seal(phaseText({ v: 1, draft, enc: b64u(ch.enc) })));
    const m4 = parsePhase(4, await T.open((await get(token, "message/4")).msg));
    const seen = await get(token, "chain?from=0");
    const at = await E.replayFrom(seen.entries.map((e) => new TextEncoder().encode(e)), ctx, {});
    const by = at.devices.get(m2.device.id), want = E.nextBody(at, ctx, "add", { device: cli.rec, pop: null });
    ok(by?.removed === null && b64u(by.sign) === m2.device.sign && at.head === m2.head.hash && canonText(m4.draft) === canonText(want), "the terminal: the chain verifies, the browser is in it with that key, its head is message 2's, and the draft is this device's own add");
    // (the terminal answers the challenge, and countersigns the final entry under the browser's name)
    const mac = await E.respond(hpke, cli.kem, Uint8Array.from(Buffer.from(m4.enc, "base64url")), await E.preEntryHash(want)), final = { ...want, pop: { enc: m4.enc, mac: b64u(mac) } };
    const cosig = await cli.sign.sign(E.signedBytes(E.CHAIN_TYPE, E.deviceSigner(m2.device.id, { key: await keyId("ed25519", Uint8Array.from(Buffer.from(m2.device.sign, "base64url"))) }), final));
    ok((await put(token, 5, await T.seal(phaseText({ v: 1, mac: b64u(mac), cosig: b64u(cosig) })))).status === 201, "message 5");
    // (the browser checks the answer, and signs what the terminal countersigned)
    const m5 = parsePhase(5, await P.open((await box(inBrowser, 5)).msg));
    await E.checkResponse(ch.secret, ch.enc, pre, Uint8Array.from(Buffer.from(m5.mac, "base64url")));
    const entry = await E.sealEntry(W.d.signer, { ...draft, pop: { enc: b64u(ch.enc), mac: m5.mac } }, W.d.sign, { device: { sign: async () => Uint8Array.from(Buffer.from(m5.cosig, "base64url")) } });
    ok((await cloud(null, "POST", "device/challenge", { json: { account: A, device: cli.id } })).status === 200 && (await get(token, "chain?from=1")).entries.length === 0, "not added yet: the terminal waits by reading the chain");
    await signedIn(A, null);
    ok((await W.append(entry, [{ kind: "device", id: cli.id }])).code === "fresh_auth_required", "the add itself needs a recent sign-in too");
    await signedIn(A, 0);
    ok((await W.append(entry, [{ kind: "device", id: cli.id }])).status === 201, "the browser adds it");
    const news = await get(token, `chain?from=${at.seq + 1}`), after = (await E.applyChainEntry(at, new TextEncoder().encode(news.entries[0]), ctx)).state;
    ok(news.entries.length === 1 && after.devices.get(cli.id)?.kind === "cli" && b64u(after.devices.get(cli.id).sign) === cli.rec.sign, "the terminal sees its own add, just after the head it checked");
    const challenge = (await cloud(null, "POST", "device/challenge", { json: { account: A, device: cli.id } })).challenge;
    const s = await cloud(null, "POST", "device/token", { json: { account: A, device: cli.id, challenge, sig: b64u(await cli.sign.sign(cliTokenMessage({ ...ctx, challenge, signer: cli.id }))) } });
    ok(s.status === 200 && s.token.startsWith("sbd1."), "and signs in by itself");
    const w = await cloud(s.token, "GET", "device/wrapper"), S = await E.openWrapper({ hpke, state: after, ctx, bytes: new TextEncoder().encode(w.wrapper), me: { kind: "device", id: cli.id, recipient: cli.kem }, seen: () => false });
    ok(Buffer.from(S.S).equals(Buffer.from(W.S)), "and opens the account's epoch");
    for (const p of ["chain", "account", "message/2", "message/4"]) ok((await get(s.token, p)).status === 401, `its own token opens nothing of the joining: ${p}`);
    ok((await join(inTerminal, "another")).status === 403, "and the code is used");
  }
} finally {
  await h.stop();
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a command-line device joining an account, ${count} checks`);
process.exit(failures ? 1 : 0);
