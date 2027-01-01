// ci: web-sync.1 order=19
// Tests for the hosted relay (web/cloud/hostrelay: the HostRelay Durable Object and its routes), in Miniflare with
// the object bound (SQLite storage), a real D1 with the share database's migrations, sessions from /auth/dev, and
// hosts' keys made as a host makes its own (host/src/relay/wire.ts):
// - relay tokens: made signed in and same-site, listed without the token, revoked (and a live registration ends);
//   refused signed out, cross-site, for an account not allowed; inert without the bindings;
// - a host's registration: the challenge bound to this site's origin and a fresh nonce, the key's id named in the URL,
//   a relay token's account; refused with a bad signature, another relay's origin, another id, a bad or revoked token;
//   one live registration (4409);
// - a client: a browser by its session (same origin), another client by a token; refused otherwise (4403); a host
//   not connected (4404);
// - pipes: the host told, its accept signed for this pipe, messages both ways as they are (text and binary), held
//   before the accept; the limits (pipes per host 4429, opens per minute 4430, held bytes 4413, a frame over the
//   most 1009, the accept and register deadlines 4408, idle 4408); one side's close closes the other;
// - a revoke ends the pipes its token admitted (after their host's control socket went, or was replaced under another
//   token); a registration overlapping its account's deletion leaves no row; pruned tokens' host rows go with them;
// - what ends an open pipe besides: its own session signed out, or everywhere, at once, and its account disabled (then
//   its hosts too); and within recheckMs when nobody told the object, by the alarm: that exact session or token gone,
//   also for a pipe that only receives, and for an object that was asleep; the database away: ended after unsureMs;
// - a WorkOS session's hour: past it and not renewed, its pipes end (4408) and the next connect asks WorkOS;
// - metering per account and day; the per-IP limiters (429); an account's purge.
// The wire's texts and the host id are written out here again (not imported from host/src/relay/wire.ts), so this
// suite checks the relay against the protocol as specified, not against itself.
//   node web/cloud/hostrelay/test-hostrelay.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { migrations } from "../share/migrations.mjs";
import { dispatch } from "../../miniflare-dispatch.mjs";

// (the protocol, host/src/relay/wire.ts: a host's id, and the texts it signs)
const b64u = (b) => Buffer.from(b).toString("base64url");
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const b32 = (b) => { let bits = 0, v = 0, out = ""; for (const x of b) { v = ((v << 8) | x) & 0xffff; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
const idOf = (pub) => b32(createHash("sha256").update("sb-relay/1 id ").update(pub).digest()).slice(0, 26);
const registerText = (origin, nonce) => `sb-relay/1 register ${origin} ${nonce}`;
const acceptText = (origin, pipe) => `sb-relay/1 accept ${origin} ${pipe}`;
const signer = (sk) => { const pub = ed25519.getPublicKey(sk); return { pub, sign: (t) => b64u(ed25519.sign(new TextEncoder().encode(t), sk)) }; };

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
// (a client whose connection can be cut; none when the portable server's suite runs this one, in Bun)
const WebSocket = process.versions.bun ? null : createRequire(require.resolve("miniflare"))("ws");

const SITE = "https://sagebrush.test";
const ORIGIN = "wss://sagebrush.test";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const N = "99999999-9999-4999-8999-999999999999"; // (an account not allowed)

let failures = 0, count = 0;
function ok(cond, what, detail) {
  count++;
  if (!cond) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail)); }
  else console.log("ok  ", what);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** whether `n` messages are held for a host, or are within 2 s */
const heldIs = async (id, n) => { for (let i = 0; ; i++) { if ((await (await dispatch(mf, `${SITE}/__held?host=${id}`)).text()) === n) return true; if (i === 40) return false; await sleep(50); } };
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 240 s"); process.exit(1); }, 240_000);

const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const bindings = { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", HOST_RELAY_ACCOUNTS: `${A}, ${B}` };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "hostrelay", modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"], bindings,
    durableObjects: { HOST_RELAY: { className: "TestHostRelay", useSQLite: true } } }],
}));
const db = await mf.getD1Database("SHARE_DB");
for (const { path: m } of migrations())
  for (const s of readFileSync(m, "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();

const site = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const post = (path, body, headers = {}) => site(path, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...headers }, body: JSON.stringify(body) });
async function session(account_id) {
  const r = await post("/auth/dev", { token: "dev-token", account_id });
  return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
}
/** a token as those made before migration 0031 are: for any host of its person's */
const fromBefore = async (t) => { await db.prepare("UPDATE relay_tokens SET one_host = NULL WHERE id = ?1").bind(t.id).run(); return t; };
async function newToken(cookie, label = "lite") {
  const r = await post("/api/relay/v1/tokens", { label }, { cookie });
  return { status: r.status, body: await r.json() };
}
const newSigner = () => signer(ed25519.utils.randomSecretKey());

/** A socket: its messages in order, and its close. */
function leg(ws) {
  const L = { ws, got: [], waiters: [], closed: null };
  ws.accept();
  const wake = () => { for (const w of L.waiters.splice(0)) w(); };
  ws.addEventListener("message", (e) => { L.got.push(typeof e.data === "string" ? e.data : new Uint8Array(e.data)); wake(); });
  ws.addEventListener("close", (e) => { L.closed = e.code; L.why = e.reason; wake(); });
  L.send = (t) => ws.send(t);
  L.next = async (ms = 3000) => {
    const end = Date.now() + ms;
    while (!L.got.length) {
      if (L.closed !== null || Date.now() > end) return null;
      await new Promise((r) => { L.waiters.push(r); setTimeout(r, 25); });
    }
    return L.got.shift();
  };
  L.json = async (ms) => { const m = await L.next(ms); try { return typeof m === "string" ? JSON.parse(m) : null; } catch { return null; } };
  L.closedWith = async (ms = 3000) => {
    const end = Date.now() + ms;
    while (L.closed === null && Date.now() < end) await new Promise((r) => { L.waiters.push(r); setTimeout(r, 25); });
    return L.closed;
  };
  L.close = (code = 1000) => { try { ws.close(code, "bye"); } catch {} };
  L.closeBare = () => ws.close();
  return L;
}
async function dial(path, headers = {}) {
  const r = await site(path, { headers: { upgrade: "websocket", ...headers } });
  return { status: r.status, leg: r.webSocket ? leg(r.webSocket) : null };
}
/** The same, over a connection of its own (not in Bun) that can stop reading: `ws.pause()`, and it answers nothing more,
 *  not even a close.  Its site is http: a page's origin there, and what a host signs, say so. */
async function wire(path, headers = {}) {
  const to = new URL(await mf.ready), ws = new WebSocket(`ws://${to.host}${path}`, { headers: { ...headers, host: new URL(SITE).host } });
  const L = leg(Object.assign(ws, { accept() {} }));
  ws.on("error", () => {});
  await new Promise((r, no) => { ws.on("open", r); ws.on("error", no); });
  return { status: 101, leg: L };
}
const bare = (origin) => origin.replace(/^(ws|http)s:/, "$1:");
/** A host's registration: {L, ch, okMsg, id}. */
async function register(s, token, o = {}) {
  const id = o.id ?? idOf(s.pub);
  const d = await dial(`/relay/v1/host?host=${id}`, o.headers ?? {});
  if (!d.leg) return { status: d.status };
  const ch = await d.leg.json();
  let msg = { t: "register", pub: b64u(s.pub), sig: s.sign(registerText(o.origin ?? ch?.origin, ch?.nonce)), ...(token === undefined ? {} : { token }) };
  if (o.mangle) msg = o.mangle(msg);
  d.leg.send(JSON.stringify(msg));
  return { L: d.leg, ch, okMsg: await d.leg.json(o.wait ?? 3000), id };
}
async function connect(id, { cookie, token, headers = {}, more = {}, own = false } = {}) {
  const d = await (own ? wire : dial)(`/relay/v1/connect?host=${id}`, { ...(cookie ? { cookie, origin: own ? bare(SITE) : SITE } : {}), ...headers });
  if (d.leg) d.leg.send(JSON.stringify({ t: "connect", ...(token ? { token } : {}), ...more }));
  return d;
}
async function accept(s, id, pipe, o = {}) {
  const d = await (o.own ? wire : dial)(`/relay/v1/accept?pipe=${pipe}&host=${id}`, o.headers ?? {});
  d.leg?.send(JSON.stringify({ t: "accept", id: o.claim ?? id, sig: (o.signer ?? s).sign(acceptText(o.origin ?? (o.own ? bare(ORIGIN) : ORIGIN), pipe)), ...(o.more ?? {}) }));
  return d;
}

const ca = await session(A), cb = await session(B), cn = await session(N);

// ---- tokens
{
  const r = await newToken(ca, "lite");
  ok(r.status === 200 && /^sbr_[A-Za-z0-9_-]{43}$/.test(r.body.token) && /^rt[A-Za-z0-9_-]{16}$/.test(r.body.id), "a relay token: made signed in, same-site, shown once", r);
  const list = await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json();
  ok(list.tokens?.length === 1 && list.tokens[0].label === "lite" && !JSON.stringify(list).includes(r.body.token), "the list: its id and label, never the token", list);
  const row = await db.prepare("SELECT hash FROM relay_tokens WHERE id = ?1").bind(r.body.id).first();
  ok(row && /^[0-9a-f]{64}$/.test(row.hash) && row.hash !== r.body.token, "only the token's SHA-256 is stored");
  ok((await post("/api/relay/v1/tokens", { label: "x" })).status === 401, "signed out: 401");
  ok((await post("/api/relay/v1/tokens", { label: "x" }, { cookie: ca, origin: "https://evil.test" })).status === 403, "cross-site: 403");
  const not = await newToken(cn);
  ok(not.status === 403 && not.body.invitation === true, "an account the relay isn't enabled for: 403, for want of an invitation", not);
  ok((await newToken(ca, "")).status === 400 && (await newToken(ca, "a\nb")).status === 400, "a label that's empty or has control characters: 400");
  // (a sign-in of long ago, or one that was never confirmed: nothing is made; the list and a revoke stay open to it)
  const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM relay_tokens").first()).n, hash = createHash("sha256").update(ca.slice(ca.indexOf("=") + 1)).digest("hex");
  const signedAt = async (ms) => (await db.prepare("UPDATE sessions SET reauth_ms = ?1 WHERE token_hash = ?2").bind(ms, hash).run()).meta.changes;
  const was = (await db.prepare("SELECT reauth_ms FROM sessions WHERE token_hash = ?1").bind(hash).first()).reauth_ms, spare = (await newToken(ca, "spare")).body, made = await count();
  for (const [what, ms] of [["16 minutes ago", Date.now() - 16 * 60_000], ["never confirmed", null]]) {
    ok((await signedAt(ms)) === 1, `(the session's sign-in: ${what})`);
    const r = await newToken(ca, "late"), s = newSigner(), until = Date.now() + 600_000;
    ok(r.status === 401 && r.body.error === "fresh_auth_required" && !r.body.token && (await count()) === made, `a sign-in ${what}: no token is made, and the page is told to confirm it (401)`, r);
    const k = await post("/api/relay/v1/keys", { account: A, pub: b64u(s.pub), until, sig: s.sign(`sb-relay/1 join ${ORIGIN} ${until}`), label: "late" }, { cookie: ca }), said = await k.json();
    ok(k.status === 401 && said.error === "fresh_auth_required" && (await count()) === made, "...nor is a key let in", [k.status, said]);
    ok((await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).status === 200, "...the list is still read");
  }
  ok((await post("/api/relay/v1/tokens/revoke", { id: spare.id }, { cookie: ca })).status === 200, "...and a token can still be revoked");
  await signedAt(was);
  await db.prepare("DELETE FROM relay_tokens WHERE id = ?1").bind(spare.id).run();
  const inert = await site("/api/relay/v1/tokens", { headers: { cookie: ca, "x-test-unbound": "1" } });
  ok(inert.status === 404, "without its binding the relay is inert: 404", inert.status);
}

// ---- registration
// (each is used for many hosts here, as only a token from before may be; one host's alone: test-hostrelay-keys.mjs)
const tokA = await fromBefore((await newToken(ca, "host A")).body);
const tokB = await fromBefore((await newToken(cb, "host B")).body);
{
  const s = newSigner();
  const r = await register(s, tokA.token);
  ok(r.ch?.t === "challenge" && r.ch.origin === ORIGIN && /^[A-Za-z0-9_-]{32}$/.test(r.ch.nonce), "the challenge: a fresh nonce and this site's origin", r.ch);
  ok(r.okMsg?.t === "ok" && r.okMsg.id === r.id, "a registration signed for this origin and nonce, with a relay token: registered", r.okMsg);
  const used = await db.prepare("SELECT last_host, last_used FROM relay_tokens WHERE id = ?1").bind(tokA.id).first();
  await sleep(50);
  const used2 = await db.prepare("SELECT last_host, last_used FROM relay_tokens WHERE id = ?1").bind(tokA.id).first();
  ok((used2?.last_host ?? used?.last_host) === r.id && (used2?.last_used ?? 0) > 0, "the token remembers the host it registered", used2);
  // (one live registration: a newer one replaces the older)
  const r2 = await register(s, tokA.token);
  ok(r2.okMsg?.t === "ok" && (await r.L.closedWith()) === 4409, "a newer registration of the same id: registered, the older closed 4409");
  r2.L.close();

  // (two computers with one host's key, each with its own run: the one that's there stays while it answers)
  {
    const s = newSigner(), run = (n) => ({ headers: { "x-test-limits": JSON.stringify({ thereMs: 1200 }) }, mangle: (m) => ({ ...m, run: n.repeat(22) }), wait: 6000 });
    const answer = async (L) => { const q = await L.json(5000); if (q?.t === "there") L.send(JSON.stringify({ t: "here", q: q.q })); return q; };
    const a = await register(s, tokA.token, run("a")), asked = answer(a.L), b = await register(s, tokA.token, run("b"));
    ok(a.okMsg?.t === "ok" && (await asked)?.t === "there" && b.okMsg === null && (await b.L.closedWith()) === 4410 && a.L.closed === null, "a second computer, while the first answers: kept out (4410), and the first stays", [b.okMsg, b.L.closed, a.L.closed]);
    const a2 = await register(s, tokA.token, run("a"));
    ok(a2.okMsg?.t === "ok" && (await a.L.closedWith()) === 4409, "the same run again: it replaces the first, nobody asked", [a2.okMsg, a.L.closed]);
    const t0 = Date.now(), c = await register(s, tokA.token, run("c"));
    ok(c.okMsg?.t === "ok" && (await a2.L.closedWith()) === 4409 && Date.now() - t0 >= 1150, "one that doesn't answer in time: the new one takes its place", [c.okMsg, a2.L.closed, Date.now() - t0]);
    const p = register(s, tokA.token, run("d")), q = await c.L.json(5000);
    c.L.close();
    const d = await p;
    ok(q?.t === "there" && d.okMsg?.t === "ok", "one that goes when it's asked: the new one is in", [q, d.okMsg]);
    // (its token is revoked while it's asked: neither stays)
    const own = await fromBefore((await newToken(ca, "twice")).body), e = await register(s, own.token, run("e")), pf = register(s, own.token, run("f"));
    await e.L?.json(5000);
    await post("/api/relay/v1/tokens/revoke", { id: own.id }, { cookie: ca });
    const f = await pf;
    ok(e.okMsg?.t === "ok" && (await e.L.closedWith()) === 4403 && f.okMsg === null && (await f.L.closedWith()) === 4403, "a token revoked while the first is asked: both end (4403)", [e.okMsg, e.L.closed, f.okMsg, f.L.closed]);
    const old = await register(s, tokA.token), next = await register(s, tokA.token, run("g"));
    ok(old.okMsg?.t === "ok" && next.okMsg?.t === "ok" && (await old.L.closedWith()) === 4409, "a host from before runs were named: the newest wins, as ever", [old.okMsg, next.okMsg]);
    // (…also while a second computer waits)
    const waits = register(s, tokA.token, run("h"));
    await next.L.json(5000);
    const late = await register(s, tokA.token), w = await waits;
    ok(late.okMsg?.t === "ok" && w.okMsg === null && (await w.L.closedWith()) === 4409 && (await next.L.closedWith()) === 4409 && late.L.closed === null, "an older host that comes while a second computer waits: it's the newest, and stays", [late.okMsg, w.okMsg, w.L.closed, late.L.closed]);
    late.L.close();
  }

  const bad = await register(newSigner(), tokA.token, { mangle: (m) => { const b = Buffer.from(m.sig, "base64url"); b[5] ^= 1; return { ...m, sig: b.toString("base64url") }; } });
  ok(bad.okMsg === null && (await bad.L.closedWith()) === 4401, "a bad signature: 4401");
  const cross = await register(newSigner(), tokA.token, { origin: "wss://other-relay.example" });
  ok(cross.okMsg === null && (await cross.L.closedWith()) === 4401, "a signature for another relay's origin: 4401");
  const other = newSigner();
  const misnamed = await register(newSigner(), tokA.token, { id: idOf(other.pub) });
  ok(misnamed.okMsg === null && (await misnamed.L.closedWith()) === 4401, "a key whose id isn't the one named in the URL: 4401");
  const notok = await register(newSigner(), "sbr_" + "x".repeat(43));
  ok(notok.okMsg === null && (await notok.L.closedWith()) === 4403, "an unknown token: 4403");
  const none = await register(newSigner(), undefined);
  ok(none.okMsg === null && (await none.L.closedWith()) === 4403, "no token: 4403");
  const slow = await dial(`/relay/v1/host?host=${idOf(newSigner().pub)}`, { "x-test-limits": JSON.stringify({ registerMs: 200 }) });
  await slow.leg.json();
  // (the alarm closes it at registerMs; Miniflare delivers a close to a socket that never sent anything only some
  // seconds later, so this waits up to 15 s for the code, not for the moment)
  const slowCode = await slow.leg.closedWith(15000);
  ok(slowCode === 4408, "a host that doesn't register in time: 4408 (the alarm's deadline)", slowCode);
  ok((await dial(`/relay/v1/host?host=NOT-AN-ID`)).status === 404 && (await dial(`/relay/v1/host`)).status === 404, "no host id, or a malformed one: 404");
  ok((await site(`/relay/v1/host?host=${r.id}`)).status === 426, "not a WebSocket upgrade: 426");
  ok((await dial(`/relay/v1/host?host=${r.id}`, { "x-test-preauth": "deny" })).status === 429, "over the per-IP limit on sockets: 429");
  ok((await dial(`/relay/v1/host?host=${r.id}`, { "x-test-reg": "deny" })).status === 429, "over the per-IP limit on registrations: 429");
  ok((await dial(`/relay/v1/host?host=${r.id}`, { "x-test-unbound": "1" })).status === 404, "the relay unbound: 404");
}

// ---- revoking a token ends its live registration, and it admits nothing after
{
  const t = (await newToken(ca, "revoke me")).body;
  const s = newSigner();
  const r = await register(s, t.token);
  ok(r.okMsg?.t === "ok", "(registered with the token to revoke)");
  await sleep(50);
  ok((await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: cb })).status === 404, "another account can't revoke it: 404");
  ok((await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca })).status === 200, "the owner revokes it");
  ok((await r.L.closedWith()) === 4403, "…its live registration closes at once, 4403");
  const again = await register(s, t.token);
  ok(again.okMsg === null && (await again.L.closedWith()) === 4403, "…and it admits nothing after: 4403");
}

// ---- a token used by two hosts, revoked: the host the revoke didn't reach ends at its next pipe
{
  const t = await fromBefore((await newToken(ca, "two hosts")).body);
  const s1 = newSigner(), s2 = newSigner();
  const h1 = await register(s1, t.token);
  const h2 = await register(s2, t.token);
  ok(h1.okMsg?.t === "ok" && h2.okMsg?.t === "ok", "(two hosts registered with one token)");
  await sleep(50);
  ok((await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca })).status === 200, "(revoked: it reaches the host that used it last)");
  ok((await h2.L.closedWith()) === 4403, "the host that registered last closes at once, 4403");
  const c = await connect(h1.id, { cookie: ca });
  ok((await c.leg.closedWith()) === 4404 && (await h1.L.closedWith()) === 4403, "the other host: its next pipe finds the token revoked, the host closes 4403 and the client gets 4404");
}

// ---- revoked tokens' rows are kept, but not without end
{
  const cc = await session(A);
  for (let i = 0; i < 60; i++) { const t = (await newToken(cc, `t${i}`)).body; await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: cc }); }
  await newToken(cc, "after");
  const n = await db.prepare("SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?1 AND revoked IS NOT NULL").bind(A).first();
  ok(n.n <= 50, "an account keeps at most 50 revoked tokens' rows (the oldest go when a token is made)", n);
}

// ---- clients and pipes
{
  const s = newSigner();
  const h = await register(s, tokA.token);
  const id = h.id;
  // (a browser on this site, by its session)
  const c = await connect(id, { cookie: ca });
  const open = await h.L.json();
  ok(open?.t === "open" && /^[A-Za-z0-9_-]{22}$/.test(open.pipe), "a browser signed in on this site: the host is told of a pipe", open);
  c.leg.send("held before the accept");
  ok(await heldIs(id, "1"), "a message before the accept is held in the object's storage (an eviction keeps it)");
  const a = await accept(s, id, open.pipe);
  ok(await a.leg.next() === "held before the accept", "what the client sent before the host accepted reaches it then");
  ok(await heldIs(id, "0"), "…and is gone from storage once delivered");
  a.leg.send(new Uint8Array([1, 2, 3]));
  const got = await c.leg.next();
  ok(got instanceof Uint8Array && got.join() === "1,2,3", "binary host to client, as it is", got);
  c.leg.send("ping");
  ok(await a.leg.next() === "ping", "text client to host, as it is");
  c.leg.close();
  ok((await a.leg.closedWith()) !== null, "one side's close closes the other");
  // (each side's own close is answered with its own code and reason; the other side gets 1000, or a code of 4000 to 4999)
  for (const side of ["client", "host"]) {
    const c1 = await connect(id, { cookie: ca }), a1 = await accept(s, id, (await h.L.json())?.pipe), why = "a".repeat(121);
    c1.leg.send("x"); await a1.leg.next();
    const [by, peer] = side === "client" ? [c1.leg, a1.leg] : [a1.leg, c1.leg];
    by.ws.close(1001, why);
    const got = [await by.closedWith(), by.why, await peer.closedWith(), peer.why];
    ok(JSON.stringify(got) === JSON.stringify([1001, why, 1000, why.slice(0, 120)]), `a ${side} closes with 1001: that is its own answer, 1000 the other's`, got);
  }
  // (a side that goes without a close: 1000 for the other too, with no words of the platform's. The host's side on a
  //  connection of its own, which can be cut)
  if (WebSocket) {
    const c1 = await connect(id, { cookie: ca }), pipe = (await h.L.json())?.pipe, to = new URL(await mf.ready);
    const cut = new WebSocket(`ws://${to.host}/relay/v1/accept?pipe=${pipe}&host=${id}`, { headers: { host: new URL(SITE).host } });
    await new Promise((r, no) => { cut.on("open", r); cut.on("error", no); });
    cut.send(JSON.stringify({ t: "accept", id, sig: s.sign(acceptText(ORIGIN.replace("wss:", "ws:"), pipe)) }));
    cut.send("here");
    const first = await c1.leg.next();
    cut.terminate();
    const got = [first, await c1.leg.closedWith(), c1.leg.why];
    ok(JSON.stringify(got) === JSON.stringify(["here", 1000, ""]), "a host's side cut off: 1000 to the client, without a reason", got);
  }
  // (…and so is a socket that isn't in a pipe: a host's own, and one that hasn't connected or accepted yet)
  const h3s = newSigner(), h3 = await register(h3s, tokA.token);
  const early = await dial(`/relay/v1/connect?host=${id}`, { cookie: ca, origin: SITE });
  const wait = await connect(id, { cookie: ca }), late = await dial(`/relay/v1/accept?pipe=${(await h.L.json())?.pipe}&host=${id}`);
  for (const [what, l] of [["a registered host", h3.L], ["a client before its connect", early.leg], ["a host before its accept", late.leg]]) {
    l.close();
    const got = [await l.closedWith(), l.why];
    ok(got[0] === 1000 && got[1] === "bye", `${what} closes: answered at once, 1000`, got);
  }
  wait.leg.close();
  await wait.leg.closedWith();
  // (a close without a code is 1005 to the relay, which no close may carry: answered all the same)
  for (const side of ["client", "host"]) {
    const c1 = await connect(id, { cookie: ca }), a1 = await accept(s, id, (await h.L.json())?.pipe);
    c1.leg.send("x"); await a1.leg.next();
    (side === "client" ? c1 : a1).leg.closeBare();
    const got = [await c1.leg.closedWith(), await a1.leg.closedWith()];
    ok(got.every((x) => x !== null), `a ${side} closes without a code: both sides are closed`, got);
  }
  await sleep(100);
  const use = await db.prepare("SELECT pipes, bytes_up, bytes_down FROM relay_usage WHERE account_id = ?1").bind(A).first();
  ok(use && use.pipes >= 1 && use.bytes_up >= 26 && use.bytes_down >= 3, "the pipe is metered to the host's account, per day", use);

  // (another account's session and another account's token: no pipe to this host, nor anything counted against it)
  const before = await (await dispatch(mf, `${SITE}/__held?host=${id}`)).text();
  const cB = await connect(id, { cookie: cb });
  ok((await cB.leg.closedWith()) === 4403, "another account's browser session: refused, 4403 (a pipe only to your own host)");
  const tB = await connect(id, { token: tokB.token });
  ok((await tB.leg.closedWith()) === 4403, "another account's relay token: refused, 4403");
  ok((await h.L.json(300)) === null, "…and the host is never told of either");
  // (a session from another site's page: not taken as the person's; a token is needed)
  const xs = await connect(id, { headers: { cookie: ca, origin: "https://evil.test" } });
  ok((await xs.leg.closedWith()) === 4403, "a session cookie on a cross-site socket isn't taken: 4403");
  // (a terminal client by its own account's token)
  const tokA2 = (await newToken(ca, "terminal")).body;
  const ct = await connect(id, { token: tokA2.token });
  ok((await h.L.json())?.t === "open", "a client with its own account's relay token: a pipe");
  ct.leg.close();
  void before;
  const cnot = await connect(id, { cookie: cn });
  ok((await cnot.leg.closedWith()) === 4403, "a session of an account the relay isn't enabled for: 4403");
  const cnone = await connect(id, {});
  ok((await cnone.leg.closedWith()) === 4403, "no session and no token: 4403");
  const gone = await connect(idOf(newSigner().pub), { cookie: ca });
  ok((await gone.leg.closedWith()) === 4404, "a host not connected: 4404");

  // (accepts: another key; another relay's origin; a pipe already taken; a pipe that isn't this host's)
  const c2 = await connect(id, { cookie: ca });
  const o2 = await h.L.json();
  const wrong = await accept(s, id, o2.pipe, { signer: newSigner() });
  ok((await wrong.leg.closedWith()) === 4401, "an accept signed by another key: 4401");
  const wrongOrigin = await accept(s, id, o2.pipe, { origin: "wss://elsewhere.example" });
  ok((await wrongOrigin.leg.closedWith()) === 4401, "an accept signed for another relay's origin: 4401");
  const good = await accept(s, id, o2.pipe);
  await sleep(50);
  ok(good.leg.closed === null && c2.leg.closed === null, "the host's own accept: the pipe is taken");
  const twice = await accept(s, id, o2.pipe);
  ok(twice.status === 404 && !twice.leg, "a pipe already taken can't be accepted again (no socket for it: 404)");
  const s9 = newSigner(), h9 = await register(s9, tokA.token);
  const stolen = await accept(s9, h9.id, o2.pipe);
  ok(stolen.status === 404 && !stolen.leg, "another host can't take this host's pipe (its object knows no such pipe: 404)");
  const big = new Uint8Array(65_536);
  c2.leg.send(big);
  ok((await c2.leg.closedWith()) === 1009, "a frame over the most (65,535 bytes): 1009 to its sender");
  ok((await good.leg.closedWith()) === 1000, "…and 1000 to its peer, as the self-hosted relay does");
  // (the other way: the host's side sends it)
  const c3 = await connect(id, { cookie: ca }); const o3 = await h.L.json();
  const a3 = await accept(s, id, o3.pipe);
  c3.leg.send("x"); await a3.leg.next();
  a3.leg.send(big);
  ok((await a3.leg.closedWith()) === 1009 && (await c3.leg.closedWith()) === 1000, "from the host's side: 1009 to it, 1000 to the client");
  // (overlapping accepts: one pending (it never says accept), so a second for the same pipe isn't opened; the pending one
  // takes the pipe; a close by the client then reaches it with the client's own code)
  const c4 = await connect(id, { cookie: ca }); const o4 = await h.L.json();
  const pend = await dial(`/relay/v1/accept?pipe=${o4.pipe}&host=${id}`);
  const second = await accept(s, id, o4.pipe);
  ok(pend.status === 101 && second.status === 404, "a second accept for a pipe whose first is still pending: 404");
  pend.leg.send(JSON.stringify({ t: "accept", id, sig: s.sign(acceptText(ORIGIN, o4.pipe)) }));
  c4.leg.send("y");
  ok(await pend.leg.next() === "y", "(the pending accept takes the pipe)");
  c4.leg.close(4123);
  ok((await pend.leg.closedWith()) === 4123, "the client's close reaches the connected host side with its code (4123)");
  h9.L.close();
  h.L.close();
}

// ---- limits on pipes
{
  const s = newSigner();
  const lim = { "x-test-limits": JSON.stringify({ pipesPerId: 2, pipeOpenBurst: 3, pipeOpensPerMinute: 1, acceptMs: 2500, heldBytes: 100, pipeIdleMs: 400 }) };
  const h = await register(s, tokA.token, { headers: lim });
  const id = h.id;
  const p1 = await connect(id, { cookie: ca, headers: lim }); const o1 = await h.L.json();
  const p2 = await connect(id, { cookie: ca, headers: lim }); await h.L.json();
  const p3 = await connect(id, { cookie: ca, headers: lim });
  ok((await p3.leg.closedWith()) === 4429, "past the pipes a host may have: 4429");
  ok((await p2.leg.closedWith(8000)) === 4408, "a pipe the host doesn't take in time: 4408");
  const a1 = await accept(s, id, o1.pipe);
  ok((await p1.leg.closedWith()) === 4408, "(the first one too, it wasn't taken in time)");
  a1.leg?.close();
  const p4 = await connect(id, { cookie: ca, headers: lim }); const o4 = await h.L.json();
  const p5 = await connect(id, { cookie: ca, headers: lim });
  ok(o4?.t === "open" && (await p5.leg.closedWith()) === 4430, "past the opens per minute (a bucket of 3): 4430");
  p4.leg.send("x".repeat(101));
  ok((await p4.leg.closedWith()) === 4413, "more than heldBytes before the host accepts: 4413");
  h.L.close();
}
{
  const s = newSigner();
  const lim = { "x-test-limits": JSON.stringify({ pipeIdleMs: 300 }) };
  const h = await register(s, tokA.token, { headers: lim });
  const c = await connect(h.id, { cookie: ca, headers: lim }); const o = await h.L.json();
  const a = await accept(s, h.id, o.pipe, { headers: lim });
  c.leg.send("hi"); await a.leg.next();
  ok((await c.leg.closedWith(4000)) === 4408 && (await a.leg.closedWith()) !== null, "a pipe that passes nothing past pipeIdleMs: 4408, both sides");
  h.L.close();
}

// ---- an account removed from HOST_RELAY_ACCOUNTS: its live token and registration admit nothing after
{
  const s = newSigner();
  const h = await register(s, tokA.token);
  ok(h.okMsg?.t === "ok", "(registered while the account is allowed)");
  const onlyB = { "x-test-accounts": B };
  const again = await register(newSigner(), tokA.token, { headers: onlyB });
  ok(again.okMsg === null && (await again.L.closedWith()) === 4403, "an account removed from the allowed list: its token's next registration is refused, 4403");
  const c = await connect(h.id, { cookie: ca, headers: onlyB });
  ok((await c.leg.closedWith()) === 4403, "…its session's next pipe too, 4403");
  const t = await connect(h.id, { token: tokA.token, headers: onlyB });
  ok((await t.leg.closedWith()) === 4403, "…and its token's next pipe, 4403");
  ok((await h.L.closedWith()) === 4403, "…and its host's live registration ends at the next pipe asked for, 4403");
  await dial(`/relay/v1/host?host=${idOf(newSigner().pub)}`, { "x-test-accounts": `${A}, ${B}` }); // (the list put back, for the objects used later)
  h.L.close();
}

// ---- by which sign-in a token was made: when that began, and the browser it said it was, in words
{
  const UA = { firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0", safari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1", android: "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", odd: "<b>curl</b>/8" };
  const ids = [];
  for (const [label, ua] of Object.entries(UA)) ids.push((await (await post("/api/relay/v1/tokens", { label: `by ${label}` }, { cookie: ca, "user-agent": ua })).json()).id);
  const rows = (await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json()).tokens, its = ids.map((id) => rows.find((t) => t.id === id));
  const began = (await db.prepare("SELECT created FROM sessions WHERE account_id = ?1").bind(A).all()).results.map((r) => r.created);
  ok(JSON.stringify(its.map((t) => t?.browser)) === JSON.stringify(["Firefox on Linux", "Edge on Windows", "Safari on a Mac", "Chrome on an iPhone", "Chrome on Android", "a browser"]) && its.every((t) => began.includes(t.signed_in)), "a token's row says when the sign-in that made it began, and which browser it said it was: in words of our own, never what it sent", [its, began]);
  await db.prepare("INSERT INTO relay_tokens (id, hash, account_id, label, created) VALUES ('rtbefore', 'before', ?1, 'before', 1)").bind(A).run();
  const was = (await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json()).tokens.find((t) => t.id === "rtbefore");
  ok(was?.signed_in === null && was.browser === null, "…one from before that was kept says neither", was);
  for (const id of [...ids, "rtbefore"]) await db.prepare("DELETE FROM relay_tokens WHERE id = ?1").bind(id).run();
}

// ---- a token's form: only a string of 16 to 200 characters is looked up (rows that exist, so only the form refuses)
{
  const forms = [["a".repeat(15), "a token of 15 characters"], ["b".repeat(201), "a token of 201 characters"], [12345678901234567890, "a token that isn't a string"]];
  for (const [tok, what] of forms) {
    const hash = createHash("sha256").update(String(tok)).digest("hex");
    await db.prepare("INSERT INTO relay_tokens (id, hash, account_id, label, created) VALUES (?1, ?2, ?3, 'form', 1)").bind("rt" + createHash("sha256").update(what).digest("base64url").slice(0, 16), hash, A).run();
    const r = await register(newSigner(), tok);
    ok(r.okMsg === null && (await r.L.closedWith()) === 4403, `${what}: refused, 4403 (its hash is in the table)`);
  }
}

// ---- unauthenticated sockets can't keep a host off the relay
{
  const s = newSigner(), id = idOf(s.pub);
  const lim = { "x-test-limits": JSON.stringify({ connectsPending: 4, hostsPending: 3, registerMs: 1500 }) };
  const h = await register(s, tokA.token, { headers: lim });
  const silent = [];
  for (let i = 0; i < 4; i++) silent.push((await dial(`/relay/v1/connect?host=${id}`, lim)).leg);
  ok((await dial(`/relay/v1/connect?host=${id}`, lim)).status === 429, "past the cap on clients not yet admitted: 429");
  // (a host's control sockets: never refused; past hostsPending, the oldest unregistered one goes instead)
  const junk = [];
  for (let i = 0; i < 5; i++) { const d = await dial(`/relay/v1/host?host=${id}`, lim); junk.push(d.leg); ok(d.status === 101, `a host's control socket is never refused (${i + 1})`); }
  const again = await register(s, tokA.token, { headers: lim });
  ok(again.okMsg?.t === "ok", "with the pending slots full, the host still registers", again.okMsg);
  ok((await h.L.closedWith()) === 4409, "(its older registration replaced)");
  // (the slots are freed once their deadline passes: a client is admitted again, and the host accepts its pipe)
  for (const l of silent) await l.closedWith(15000);
  const c = await connect(id, { cookie: ca, headers: lim });
  const o = await again.L.json(5000);
  ok(o?.t === "open", "once the silent sockets' deadline passed, their slots are free: a pipe opens", o);
  const a = await accept(s, id, o?.pipe ?? "x".repeat(22));
  c.leg.send("through");
  ok(await a.leg.next() === "through", "…and the host accepts it");
  ok((await dial(`/relay/v1/accept?pipe=${"A".repeat(22)}&host=${id}`)).status === 404, "an accept socket only for a pipe the object is waiting on: 404 otherwise");
  for (const l of junk) l?.close();
  again.L.close();
}

// ---- held messages: empty frames count, and a pipe's held messages always go with it
{
  const s = newSigner(), id = idOf(s.pub);
  const lim = { "x-test-limits": JSON.stringify({ heldFrames: 30, acceptMs: 300 }) };
  const h = await register(s, tokA.token, { headers: lim });
  // (time for its messages to be seen held; the ones after it have acceptMs 300)
  const c = await connect(id, { cookie: ca, headers: { "x-test-limits": JSON.stringify({ heldFrames: 30, acceptMs: 5000 }) } }); await h.L.json();
  for (let i = 0; i < 20; i++) c.leg.send("");
  ok(await heldIs(id, "20"), "(20 empty messages held)");
  c.leg.close();
  await c.leg.closedWith();
  await new Promise((r) => setTimeout(r, 200));
  ok(await heldIs(id, "0"), "a pipe closed by its client: no held message is left, empty ones included");
  const c2 = await connect(id, { cookie: ca, headers: lim }); await h.L.json();
  for (let i = 0; i < 20; i++) c2.leg.send("");
  ok((await c2.leg.closedWith(3000)) === 4408, "(a pipe the host doesn't take in time: 4408, by the alarm)");
  await new Promise((r) => setTimeout(r, 200));
  ok(await heldIs(id, "0"), "…and by that path too, no held message is left");
  const c3 = await connect(id, { cookie: ca, headers: lim }); await h.L.json();
  for (let i = 0; i < 31; i++) c3.leg.send("");
  ok((await c3.leg.closedWith()) === 4413, "past heldFrames (empty messages count): 4413");
  h.L.close();
}

// ---- one empty message held, text or binary: none left after the client's close, or after the accept deadline
{
  const s = newSigner(), id = idOf(s.pub);
  const lim = { "x-test-limits": JSON.stringify({ acceptMs: 300 }) };
  const h = await register(s, tokA.token, { headers: lim });
  for (const [empty, how] of [["", "text"], [new Uint8Array(0), "binary"]]) {
    // (time for its message to be seen held, as above)
    const c = await connect(id, { cookie: ca, headers: { "x-test-limits": JSON.stringify({ acceptMs: 5000 }) } }); await h.L.json();
    c.leg.send(empty);
    ok(await heldIs(id, "1"), `(one empty ${how} message held)`);
    c.leg.close();
    await sleep(200);
    ok(await heldIs(id, "0"), `one empty ${how} message, then the client's close: none left`);
    const c2 = await connect(id, { cookie: ca, headers: lim }); await h.L.json();
    c2.leg.send(empty);
    await c2.leg.closedWith(3000);
    await sleep(200);
    ok(await heldIs(id, "0"), `one empty ${how} message, then the accept deadline: none left`);
  }
  h.L.close();
}

// ---- a same-site browser with a session isn't kept out by others' pending sockets, and one IP has a share
{
  const s = newSigner(), id = idOf(s.pub);
  const lim = { "x-test-limits": JSON.stringify({ connectsPending: 6, connectsPendingPerIp: 3 }) };
  const h = await register(s, tokA.token, { headers: lim });
  const mine = [];
  for (let i = 0; i < 3; i++) mine.push((await dial(`/relay/v1/connect?host=${id}`, { ...lim, "cf-connecting-ip": "198.51.100.1" })).leg);
  ok((await dial(`/relay/v1/connect?host=${id}`, { ...lim, "cf-connecting-ip": "198.51.100.1" })).status === 429, "one IP's share of the pending slots (3): 429 past it");
  for (let i = 0; i < 3; i++) mine.push((await dial(`/relay/v1/connect?host=${id}`, { ...lim, "cf-connecting-ip": `198.51.100.${10 + i}` })).leg);
  ok((await dial(`/relay/v1/connect?host=${id}`, { ...lim, "cf-connecting-ip": "198.51.100.99" })).status === 429, "the pending slots full (6): 429 to another client without a session");
  // (an IPv6 client counts by its /64, whichever address in it a socket comes from)
  for (const l of mine.splice(0)) l.close();
  await sleep(100);
  const v6 = (x) => dial(`/relay/v1/connect?host=${id}`, { ...lim, "cf-connecting-ip": x });
  for (let i = 1; i <= 3; i++) mine.push((await v6(`2001:db8:1:2:${i}::${i}`)).leg);
  ok(mine.every(Boolean) && (await v6("2001:DB8:1:2::99")).status === 429, "one IPv6 /64's share (3), each from another address in it: 429 past it");
  const next = await v6("2001:db8:1:3::1");
  ok(next.status === 101, "…and the next /64 has its own");
  mine.push(next.leg);
  for (const [how, leg] of [["x-test-preauth", "connect"], ["x-test-reg", "host"]]) {
    const at = (x) => dial(`/relay/v1/${leg}?host=${idOf(newSigner().pub)}`, { [how]: "2001:db8:1:2::/64", "cf-connecting-ip": x });
    const [same, other] = [await at("2001:db8:1:2:ffff::1"), await at("2001:db8:1:3::1")];
    ok(same.status === 429 && other.status === 101, `the per-minute limiter of ${leg} is asked by the /64 too`, [same.status, other.status]);
    other.leg?.close();
  }
  for (let i = 0; i < 2; i++) mine.push((await v6(`198.51.100.${20 + i}`)).leg);
  const c = await connect(id, { cookie: ca, headers: lim });
  ok(c.status === 101 && (await h.L.json())?.t === "open", "…but the owner's browser, same-site with its session, still gets a pipe");
  for (const l of mine) l?.close();
  h.L.close();
}

// ---- what an object stores: nothing for sockets nobody admitted, and nothing once the last socket is gone
{
  const lim = { "x-test-limits": JSON.stringify({ registerMs: 1000, pipeOpensPerMinute: 60_000 }) };
  const stored = async (id) => (await dispatch(mf, `${SITE}/__stored?host=${id}`)).text();
  const until = async (id) => { let s = "?"; for (let i = 0; i < 80 && (s = await stored(id)) !== ""; i++) await sleep(50); return s; };
  const s = newSigner(), id = idOf(s.pub), out = {};
  const silent = [(await dial(`/relay/v1/connect?host=${id}`, lim)).leg, (await dial(`/relay/v1/host?host=${id}`, lim)).leg];
  out.open = await stored(id);
  const refused = await connect(id, { headers: lim });
  await refused.leg.closedWith();
  out.refused = await stored(id);
  await sleep(1300);
  out.late = await stored(id);
  ok(Object.values(out).every((x) => x === ""), "sockets that never spoke, and one refused: nothing stored, while open and after their deadline", out);
  for (const l of silent) l.close();
  // (a request that opens no socket: what a release before this one stored for the id goes)
  const [old, fresh] = [idOf(newSigner().pub), idOf(newSigner().pub)], noPipe = "A".repeat(22);
  await dispatch(mf, `${SITE}/__old?host=${old}`);
  const before = await stored(old), no = [];
  for (const x of [old, fresh]) no.push((await dial(`/relay/v1/accept?host=${x}&pipe=${noPipe}`, lim)).status);
  const left2 = [await until(`${old}&alarm=1`), await until(`${fresh}&alarm=1`)];
  ok(before === "id" && no.every((x) => x === 404) && left2.every((x) => x === ""), "an accept refused (404): what an earlier release stored for that id is cleared, and for a new id nothing stays, no alarm either", { before, no, left2 });
  const h = await register(s, tokA.token, { headers: lim });
  const c = await connect(id, { cookie: ca, headers: lim }), open = await h.L.json();
  const a = await accept(s, id, open?.pipe, { headers: lim });
  c.leg.send("hello");
  const got = await a.leg.next(), had = await stored(id);
  await sleep(1200); // (an alarm meanwhile, the host registered: it stays)
  ok(open?.t === "open" && got === "hello" && had.includes("bucket") && (await stored(id)).includes("bucket"), "a pipe, its host's id kept on the sockets: its opening is counted in storage, while the host is there", { got, had });
  c.leg.close(); h.L.close();
  const left = await until(id);
  ok(left === "", "…and gone after the last socket", left);
  const again = await register(s, tokA.token, { headers: lim });
  ok(again.okMsg?.t === "ok", "the host comes back to an empty object: registered");
  again.L.close();
  // (the bucket isn't refilled by leaving: it's kept until it would be full again)
  const slow = { "x-test-limits": JSON.stringify({ registerMs: 1000, pipeOpensPerMinute: 1, pipeOpenBurst: 1 }) }, s2 = newSigner(), id2 = idOf(s2.pub);
  const h2 = await register(s2, tokA.token, { headers: slow }), c2 = await connect(id2, { cookie: ca, headers: slow });
  await h2.L.json(); c2.leg.close(); h2.L.close();
  await sleep(1300);
  const h3 = await register(s2, tokA.token, { headers: slow }), c3 = await connect(id2, { cookie: ca, headers: slow });
  // (but not in the portable server's own setup, where an object with nothing connected is let go, memory and all)
  const letGo = !!process.versions.bun && process.env.RELAY_ON_DISK !== "1", r3 = letGo ? (await h3.L.json())?.t : await c3.leg.closedWith();
  ok(r3 === (letGo ? "open" : 4430), "a host that left and came back: its pipe openings are still counted (4430)", { r3, stored: await stored(id2) });
  h3.L.close();
}

// ---- a token used by two hosts: a revoke reaches both at once (each wrote itself into the token's hosts first)
{
  const t = await fromBefore((await newToken(ca, "two at once")).body);
  const h1 = await register(newSigner(), t.token), h2 = await register(newSigner(), t.token);
  await sleep(50);
  const hosts = await db.prepare("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ?1").bind(t.id).first();
  ok(hosts.n === 2, "the token's hosts: both, written before their registrations were acknowledged", hosts);
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca });
  ok((await h1.L.closedWith()) === 4403 && (await h2.L.closedWith()) === 4403, "a revoke ends both hosts at once, 4403 (not only the last)");
}

// ---- the account's key chain has changed: its hosts are told to look at it, not too often, the last change always
{
  const t = (await newToken(ca, "told to look")).body, quiet = (await newToken(ca, "doesn't take it")).body, theirs = (await newToken(cb, "not told")).body, limits = { "x-test-limits": JSON.stringify({ lookMs: 800 }) };
  const takes = { headers: limits, mangle: (m) => ({ ...m, look: 1 }) }, h = await register(newSigner(), t.token, takes), other = await register(newSigner(), theirs.token, takes), old = await register(newSigner(), quiet.token, { headers: limits });
  await sleep(50);
  const moved = (account) => site(`/__chain?account=${account}`), got = async (leg, ms) => { const out = []; for (const end = Date.now() + ms; Date.now() < end; ) { const m = await leg.json(end - Date.now()).catch(() => null); if (m) out.push(m); else break; } return out; };
  await moved(A);
  const first = await got(h.L, 300);
  for (let i = 0; i < 5; i++) await moved(A);
  const soon = await got(h.L, 200), last = await got(h.L, 1500);
  ok(JSON.stringify(first) === JSON.stringify([{ t: "look" }]), "the account's key chain has changed: its host is told to look, at once, and nothing more is said", first);
  ok(soon.length === 0 && JSON.stringify(last) === JSON.stringify([{ t: "look" }]), "five more changes at once: one more word, once the time between two has passed", [soon, last]);
  ok((await got(other.L, 100)).length === 0 && h.L.closed === null && other.L.closed === null, "another account's host is told nothing, and both stay connected");
  ok((await got(old.L, 100)).length === 0 && old.L.closed === null, "a host that didn't say it takes that word gets none, and stays connected");
  h.L.close(); other.L.close(); old.L.close();
}

// ---- metering after an account's purge, and the cap on active tokens under concurrent creates
{
  const C = "33333333-3333-4333-8333-333333333333";
  const cc = await session(C);
  const e = { "x-test-accounts": `${A}, ${B}, ${C}` };
  const tC = (await (await post("/api/relay/v1/tokens", { label: "c" }, { cookie: cc, ...e })).json());
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, tC.token, { headers: e });
  const c = await connect(id, { token: tC.token, headers: e }); const o = await h.L.json();
  const a = await accept(s, id, o?.pipe);
  c.leg.send("abc"); await a.leg.next();
  await dispatch(mf, `${SITE}/__purge?account=${C}`);
  c.leg.close();
  await a.leg.closedWith();
  await sleep(200);
  const use = await db.prepare("SELECT COUNT(*) AS n FROM relay_usage WHERE account_id = ?1").bind(C).first();
  ok(use.n === 0, "a pipe closed after its account's purge leaves no usage row", use);
  // (49 active, then two creates at once: one 200, one 409, 50 active)
  const D = "44444444-4444-4444-8444-444444444444";
  const cd = await session(D);
  const ed = { "x-test-accounts": `${A}, ${B}, ${D}` };
  for (let i = 0; i < 49; i++) await post("/api/relay/v1/tokens", { label: `d${i}` }, { cookie: cd, ...ed });
  const bar = { ...ed, "x-test-insert-barrier": "2" };
  const both = await Promise.all([post("/api/relay/v1/tokens", { label: "x" }, { cookie: cd, ...bar }), post("/api/relay/v1/tokens", { label: "y" }, { cookie: cd, ...bar })]);
  const n = await db.prepare("SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?1 AND revoked IS NULL").bind(D).first();
  ok(both.map((r) => r.status).sort().join() === "200,409" && n.n === 50, "two creates at once at 49 active: one 200, one 409, and 50 active (the cap is in the insert)", { s: both.map((r) => r.status), n: n.n });
}
{
  // (a create that overlaps the account's deletion: the deletion completes between its checks and its insert (the hook
  // x-test-purge-before-insert runs it there); the insert then finds no live session, and leaves no row)
  const E = "55555555-5555-4555-8555-555555555555";
  const ce = await session(E);
  const ee = { "x-test-accounts": `${A}, ${B}, ${E}` };
  const r = await post("/api/relay/v1/tokens", { label: "late" }, { cookie: ce, ...ee, "x-test-purge-before-insert": E });
  const n = await db.prepare("SELECT COUNT(*) AS n FROM relay_tokens WHERE account_id = ?1").bind(E).first();
  ok(r.status !== 200 && n.n === 0, "a token create overlapping the account's purge: refused, and no token row survives the purge", { status: r.status, n: n.n });
}

// ---- a revoke ends the host's open pipes too
{
  const t = (await newToken(ca, "pipes")).body;
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, t.token);
  const c = await connect(id, { cookie: ca }); const o = await h.L.json();
  const a = await accept(s, id, o.pipe);
  c.leg.send("x"); await a.leg.next();
  await new Promise((r) => setTimeout(r, 50));
  ok((await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca })).status === 200, "(the token revoked)");
  ok((await h.L.closedWith()) === 4403 && (await c.leg.closedWith()) === 4403 && (await a.leg.closedWith()) === 4403, "a revoke ends the host's registration and its open pipes, both sides, 4403");
}

// ---- a revoke ends every pipe its token admitted, whether or not the registration that admitted it is still there
{
  const t = (await newToken(ca, "host gone")).body;
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, t.token);
  const c = await connect(id, { cookie: ca }); const o = await h.L.json();
  const a = await accept(s, id, o.pipe);
  c.leg.send("x"); await a.leg.next();
  h.L.close(); await h.L.closedWith(); await sleep(100);
  c.leg.send("still"); a.leg.send("back");
  ok(await a.leg.next() === "still" && await c.leg.next() === "back", "(the pipe outlives its host's control socket)");
  ok((await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca })).status === 200, "(the token revoked, its host's control socket gone)");
  ok((await c.leg.closedWith()) === 4403 && (await a.leg.closedWith()) === 4403, "a revoke after the host's control socket closed: its pipes end, both sides, 4403", [c.leg.closed, a.leg.closed]);
}
{
  const t1 = (await newToken(ca, "rotated from")).body, t2 = (await newToken(ca, "rotated to")).body;
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, t1.token);
  const c = await connect(id, { cookie: ca }); const o = await h.L.json();
  const a = await accept(s, id, o.pipe);
  c.leg.send("x"); await a.leg.next();
  const h2 = await register(s, t2.token);
  ok(h2.okMsg?.t === "ok" && (await h.L.closedWith()) === 4409, "(registered again under a new token: the older registration replaced)");
  c.leg.send("still");
  ok(await a.leg.next() === "still", "(the pipe outlives the registration it was admitted under)");
  ok((await post("/api/relay/v1/tokens/revoke", { id: t1.id }, { cookie: ca })).status === 200, "(the first token revoked)");
  ok((await c.leg.closedWith()) === 4403 && (await a.leg.closedWith()) === 4403, "a revoke of the token a pipe was admitted under, after the host registered again under another: the pipe ends, both sides, 4403", [c.leg.closed, a.leg.closed]);
  await sleep(100);
  ok(h2.L.closed === null, "…and the registration under the new token stays");
  h2.L.close();
}

// ---- the database can't be asked: nobody is told they aren't allowed, and nothing they have is taken away
{
  const t = (await newToken(ca, "through a bad minute")).body;
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, t.token);
  const c = await connect(id, { cookie: ca }); const o = await h.L.json();
  const a = await accept(s, id, o.pipe);
  c.leg.send("x"); await a.leg.next();
  await sleep(100);
  await db.prepare("ALTER TABLE relay_tokens RENAME TO relay_tokens_away").run();
  let r, c1, c2;
  try {
    r = await register(newSigner(), t.token);
    c1 = await connect(id, { cookie: ca }); c2 = await connect(id, { token: t.token });
    ok(r.okMsg === null && (await r.L.closedWith()) === 4408, "a host whose token can't be checked: try again (4408), not \"not admitted\"", r.L.closed);
    ok((await c1.leg.closedWith()) === 4408 && (await c2.leg.closedWith()) === 4408, "a client, by its session or a token: the same", [c1.leg.closed, c2.leg.closed]);
    c.leg.send("still"); a.leg.send("back");
    ok(await a.leg.next() === "still" && await c.leg.next() === "back" && h.L.closed === null, "…the host's registration and its open pipe stay", [h.L.closed, c.leg.closed]);
  } finally { await db.prepare("ALTER TABLE relay_tokens_away RENAME TO relay_tokens").run(); }
  const c3 = await connect(id, { cookie: ca });
  ok((await h.L.json())?.t === "open", "…and once it can be asked again, the host is reached as before");
  c3.leg.close(); c.leg.close(); h.L.close();
}

// ---- a client's own token revoked: the pipe it opened ends, though it isn't the host's token
{
  const T1 = (await newToken(ca, "the host")).body, T2 = (await newToken(ca, "a laptop")).body, T3 = (await newToken(ca, "another laptop")).body;
  const s = newSigner(), id = idOf(s.pub);
  const h = await register(s, T1.token);
  const pipe = async (o) => { const c = await connect(id, o); const a = await accept(s, id, (await h.L.json())?.pipe); c.leg.send("x"); return { c: c.leg, a: a.leg, open: await a.leg.next() === "x" }; };
  const p2 = await pipe({ token: T2.token }), p3 = await pipe({ token: T3.token }), ps = await pipe({ cookie: ca });
  ok(p2.open && p3.open && ps.open, "(three pipes to one host: by two client tokens and by a session)");
  const list = (await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json()).tokens.find((t) => t.id === T2.id);
  const rows = await db.prepare("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ?1").bind(T2.id).first();
  ok(rows.n === 0 && list.last_host === null, "a client's token isn't listed as any host's", { rows, list });
  ok((await dispatch(mf, `${SITE}/__sids?host=${id}`).then((r) => r.text())) === "1", "only the socket a session admitted keeps which session it was");
  ok((await post("/api/relay/v1/tokens/revoke", { id: T2.id }, { cookie: ca })).status === 200 && (await p2.c.closedWith()) === 4403 && (await p2.a.closedWith()) === 4403, "a client's token revoked: its pipe ends, both sides, 4403", [p2.c.closed, p2.a.closed]);
  await sleep(100);
  ps.c.send("still"); p3.c.send("still");
  ok(await ps.a.next() === "still" && await p3.a.next() === "still" && h.L.closed === null, "…the other token's pipe, the session's and the host's registration stay");
  ok((await (await connect(id, { token: T2.token })).leg.closedWith()) === 4403, "…and it opens no other");
  // (the host's control socket gone, its pipes not: a client's token is still reached)
  h.L.close(); await sleep(100);
  await post("/api/relay/v1/tokens/revoke", { id: T3.id }, { cookie: ca });
  ok((await p3.c.closedWith()) === 4403, "a client's token revoked after the host's control socket closed: its pipe ends too", p3.c.closed);
  ps.c.close();
}
for (const when of ["first", "second"]) {
  const T1 = (await newToken(ca, "the host")).body, T2 = (await newToken(ca, "a laptop")).body;
  const s = newSigner(), h = await register(s, T1.token);
  const c = await connect(idOf(s.pub), { token: T2.token, headers: { "x-test-revoke-client": `${when} ${T2.id}` } });
  ok((await c.leg.closedWith()) === 4403 && (await h.L.json(300)) === null, `a client's token revoked while the relay's ${when} look at it is on its way: no pipe, 4403`, c.leg.closed);
  h.L.close();
}

// ---- a token's hosts: at most 16 at once, and those long gone make room
{
  const t = await fromBefore((await newToken(ca, "many hosts")).body);
  const rows = async () => (await db.prepare("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ?1").bind(t.id).first()).n;
  const hs = [];
  for (let i = 0; i < 16; i++) { const s = newSigner(); hs.push({ s, r: await register(s, t.token) }); }
  ok(hs.every((h) => h.r.okMsg?.t === "ok") && await rows() === 16, "16 hosts registered with one token");
  const s17 = newSigner(), over = await register(s17, t.token);
  ok(over.okMsg === null && (await over.L.closedWith()) === 4429 && await rows() === 16, "a 17th: refused, 4429", over.L.closed);
  ok(hs.every((h) => h.r.L.closed === null), "…and none of the 16 is let go for it");
  const back = await register(hs[3].s, t.token);
  ok(back.okMsg?.t === "ok" && (await hs[3].r.L.closedWith()) === 4409, "one of the 16 registers again, the list full");
  // (a host gone, its pipe still open: it keeps its place, so a revoke still reaches the pipe)
  const c = await connect(idOf(hs[0].s.pub), { cookie: ca }); const a = await accept(hs[0].s, idOf(hs[0].s.pub), (await hs[0].r.L.json())?.pipe);
  c.leg.send("x"); await a.leg.next();
  hs[0].r.L.close(); await sleep(100);
  const o2 = await register(s17, t.token);
  ok(o2.okMsg === null && (await o2.L.closedWith()) === 4429, "a host's control socket gone, its pipe open: it still counts");
  c.leg.close(); await a.leg.closedWith(); await sleep(100);
  const r17 = await register(s17, t.token);
  ok(r17.okMsg?.t === "ok" && await rows() === 16, "a host gone with nothing left open: its place is taken by the next", { code: r17.L.closed, n: await rows() });
  const both = await Promise.all([register(newSigner(), t.token), register(newSigner(), t.token)]);
  ok(both.every((x) => x.okMsg === null), "(two more at once, the list full of live hosts: both refused)");
  hs[1].r.L.close(); await sleep(100);
  const two = await Promise.all([register(newSigner(), t.token), register(newSigner(), t.token)]);
  ok(two.filter((x) => x.okMsg?.t === "ok").length === 1 && await rows() === 16, "two at once for one free place: one gets it", two.map((x) => x.okMsg));
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca });
  const live = [...hs.slice(2).filter((_, i) => i !== 1).map((h) => h.r), back, r17, ...two.filter((x) => x.okMsg)];
  ok((await Promise.all(live.map((r) => r.L.closedWith()))).every((x) => x === 4403), "the token revoked: every host it has registered now ends", live.map((r) => r.L.closed));
}

// ---- a token with more hosts than that from before the limit: the first 16 register, the others wait for a place
{
  const t = await fromBefore((await newToken(ca, "from before the limit")).body);
  const ss = Array.from({ length: 18 }, () => newSigner());
  for (const s of ss) await db.prepare("INSERT INTO relay_token_hosts (token_id, host, account_id) VALUES (?1, ?2, ?3)").bind(t.id, idOf(s.pub), A).run();
  const first = await register(ss[17], t.token);
  ok(first.okMsg?.t === "ok", "a token with 18 hosts' rows from before the limit, none connected: the last of them registers", first.L.closed);
  await db.prepare("DELETE FROM relay_token_hosts WHERE token_id = ?1").bind(t.id).run();
  first.L.close(); await sleep(100);
  for (const s of ss) await db.prepare("INSERT INTO relay_token_hosts (token_id, host, account_id) VALUES (?1, ?2, ?3)").bind(t.id, idOf(s.pub), A).run();
  const hs = [];
  for (const s of ss.slice(0, 16)) hs.push(await register(s, t.token));
  ok(hs.every((h) => h.okMsg?.t === "ok"), "…the first 16 of 18 register again");
  const o17 = await register(ss[16], t.token), o18 = await register(ss[17], t.token);
  ok(o17.okMsg === null && o18.okMsg === null && (await o17.L.closedWith()) === 4429 && (await o18.L.closedWith()) === 4429, "…the 17th and the 18th, with rows of their own: refused, 4429", [o17.L.closed, o18.L.closed]);
  ok(hs.every((h) => h.L.closed === null), "…and none of the 16 is let go for them");
  hs[2].L.close(); await sleep(100);
  const next = await register(ss[17], t.token), more = await register(ss[16], t.token);
  ok(next.okMsg?.t === "ok" && more.okMsg === null, "…one of the 16 gone: one of them takes its place, and only one", { next: next.L.closed, more: more.L.closed });
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca });
  ok((await Promise.all([...hs.filter((_, i) => i !== 2), next].map((r) => r.L.closedWith()))).every((x) => x === 4403), "…and a revoke ends all 16");
}

// ---- many more than 50 rows from before the limit, all their hosts gone: the first to come back is let in at once
{
  const t = await fromBefore((await newToken(ca, "far past the limit")).body);
  const old = Array.from({ length: 130 }, () => idOf(newSigner().pub)), count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ?1").bind(t.id).first()).n;
  const fill = (hosts) => db.batch(hosts.map((h) => db.prepare("INSERT INTO relay_token_hosts (token_id, host, account_id) VALUES (?1, ?2, ?3)").bind(t.id, h, A)));
  // (each of the 130 is asked, and on a busy disk that takes longer than a host has to register)
  const slow = { wait: 30_000, headers: { "x-test-limits": JSON.stringify({ registerMs: 30_000 }) } };
  await fill(old);
  const s = newSigner();
  await fill([idOf(s.pub)]);
  const r = await register(s, t.token, slow);
  ok(r.okMsg?.t === "ok" && await count() <= 31, "a token with 131 rows from before the limit, none connected: the last of its hosts registers at its first try", { closed: r.L.closed, n: await count() });
  // (16 live among them: all the rest are asked, and it's still refused)
  const live = [r];
  await db.prepare("DELETE FROM relay_token_hosts WHERE token_id = ?1 AND host <> ?2").bind(t.id, idOf(s.pub)).run();
  for (let i = 0; i < 15; i++) live.push(await register(newSigner(), t.token));
  await fill(old);
  const last = newSigner();
  await fill([idOf(last.pub)]);
  const no = await register(last, t.token, slow);
  ok(live.every((x) => x.okMsg && x.L.closed === null) && no.okMsg === null && (await no.L.closedWith()) === 4429 && await count() === 17, "…with 16 of them live: refused, 4429, once every gone one is out of the list", { closed: no.L.closed, n: await count() });
  live[3].L.close(); await sleep(100);
  ok((await register(last, t.token)).okMsg?.t === "ok" && await count() === 16, "…and let in when one of the 16 goes");
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca });
}

// ---- a client's token is used by the pipe it opens (last_used, "not used yet" in the lists)
{
  const T1 = (await newToken(ca, "the host")).body, T2 = (await newToken(ca, "a client")).body;
  const used = async () => (await db.prepare("SELECT last_used FROM relay_tokens WHERE id = ?1").bind(T2.id).first()).last_used;
  const s = newSigner(), h = await register(s, T1.token), id = idOf(s.pub);
  const none = await connect(idOf(newSigner().pub), { token: T2.token });
  ok((await none.leg.closedWith()) === 4404 && await used() === null, "a client's token that opened nothing: not used yet");
  const t0 = Math.floor(Date.now() / 1000), c = await connect(id, { token: T2.token });
  ok(!!(await h.L.json())?.pipe, "(a pipe opened with it)");
  await sleep(150);
  const u = await used();
  ok(u >= t0 && u <= t0 + 5, "a client's token that opened a pipe: its last use is now", { u, t0 });
  const set = (v) => db.prepare("UPDATE relay_tokens SET last_used = ?1 WHERE id = ?2").bind(v, T2.id).run();
  for (const [ago, again] of [[30, false], [120, true]]) {
    await set(t0 - ago);
    const c2 = await connect(id, { token: T2.token }); await h.L.json(); await sleep(150);
    ok((await used() !== t0 - ago) === again, `…used ${ago} s before: ${again ? "written again" : "not written again within the minute"}`, await used());
    c2.leg.close();
  }
  c.leg.close(); h.L.close();
}

// ---- a registration whose host row would be written after its account's deletion completed: none is, and it ends
for (const [kind, F] of [["admin", "66666666-6666-4666-8666-666666666666"], ["self", "77777777-7777-4777-8777-777777777777"]]) {
  const cf = await session(F);
  const ef = { "x-test-accounts": `${A}, ${B}, ${F}` };
  const tF = await (await post("/api/relay/v1/tokens", { label: "late host" }, { cookie: cf, ...ef })).json();
  const rid = crypto.randomUUID();
  const r = await register(newSigner(), tF.token, { headers: { ...ef, "x-test-purge-before-host-insert": `${kind} ${F} ${rid}` } });
  ok(r.okMsg === null && (await r.L.closedWith()) === 4403, `(${kind} deletion: the registration refused, 4403)`);
  await sleep(100);
  const p = await db.prepare("SELECT status FROM purges WHERE request_id = ?1").bind(rid).first();
  const left = await db.prepare("SELECT (SELECT COUNT(*) FROM relay_token_hosts WHERE account_id = ?1) AS m, (SELECT COUNT(*) FROM relay_tokens WHERE account_id = ?1) AS t").bind(F).first();
  ok(p?.status === "done" && left.m === 0 && left.t === 0, `a registration paused before its host row while the account's ${kind} deletion completes: no relay row survives`, { p, left });
}

// ---- pruning revoked tokens' rows takes their hosts' rows too
{
  const G = "88888888-8888-4888-8888-888888888888";
  const cg = await session(G);
  const eg = { "x-test-accounts": `${A}, ${B}, ${G}` };
  const mk = async (label) => (await post("/api/relay/v1/tokens", { label }, { cookie: cg, ...eg })).json();
  const old = [];
  for (let i = 0; i < 3; i++) {
    const t = await mk(`old ${i}`);
    const r = await register(newSigner(), t.token, { headers: eg });
    r.L?.close();
    await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: cg, ...eg });
    old.push(t.id);
  }
  const keep = await mk("kept");
  const rk = await register(newSigner(), keep.token, { headers: eg });
  // (the three revoked a while ago; then MAX_REVOKED (50) newer revoked rows)
  await db.prepare("UPDATE relay_tokens SET revoked = 1 WHERE account_id = ?1 AND revoked IS NOT NULL").bind(G).run();
  const t = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 50; i++) await db.prepare("INSERT INTO relay_tokens (id, hash, account_id, label, created, revoked) VALUES (?1, ?2, ?3, 'newer', ?4, ?4)").bind(`rtprune${String(i).padStart(9, "0")}`, createHash("sha256").update(`prune ${i}`).digest("hex"), G, t).run();
  const inList = old.map((_, i) => `?${i + 2}`).join(", ");
  const count = () => db.prepare(`SELECT (SELECT COUNT(*) FROM relay_token_hosts WHERE account_id = ?1 AND token_id IN (${inList})) AS m, (SELECT COUNT(*) FROM relay_tokens WHERE id IN (${inList})) AS t, (SELECT COUNT(*) FROM relay_token_hosts WHERE token_id = ?5) AS k`).bind(G, ...old, keep.id).first();
  const before = await count();
  ok(before.m === 3 && before.k === 1, "(three revoked tokens' hosts' rows, and the live token's)", before);
  await mk("after");
  const after = await count();
  ok(after.t === 0 && after.m === 0 && after.k === 1, "the oldest revoked tokens pruned: their hosts' rows go with them, a live token's stay", after);
  rk.L?.close();
}

// ---- ends that say what they've read (host/src/relay/marks.ts; the rule itself: host/test/test-relay-marks.mjs)
{
  // (a Worker's socket doesn't say what waits, so there what's unproven is what's limited; the portable server's does)
  const says = "answer" in mf, MiB = 2 ** 20, READS = { reads: 1 }, isMark = (t) => typeof t === "string" && t.startsWith('{"t":"mark"');
  // (`own`: the side, "c" or "a", that gets a connection of its own: `wire`)
  const open = async (limits, client, host, token = tokA.token, cookie = ca, own = "") => {
    const s = newSigner(), h = await register(s, token), headers = { "x-test-limits": JSON.stringify({ pipeOpenBurst: 100, ...limits }) };
    const pipe = async (cl = client, ho = host) => { const c = await connect(h.id, { cookie, headers, more: cl, own: own === "c" }); return { c: c.leg, a: (await accept(s, h.id, (await h.L.json())?.pipe, { more: ho, own: own === "a" })).leg }; };
    const first = await pipe(); own = "";
    return { s, h, pipe, ...first };
  };
  /** One pipe's reader stops, as one on a line that broke: it neither reads nor answers a close. (One that does answer it
   *  has read everything, and nothing of its is held any more: whether the relay counts before or after that is chance.) */
  const stops = async (l, by) => { by.send(new Uint8Array(1)); await l.next(8000); l.ws.pause(); };
  /** what a leg gets: its bytes counted, its texts kept, its marks answered or not */
  const reader = (l, answers) => { const r = { bytes: 0, texts: [] }; r.done = (async () => { for (let m; (m = await l.next(8000)) !== null; ) { if (typeof m !== "string") r.bytes += m.length; else { r.texts.push(m); if (isMark(m) && (answers === true || answers-- > 0)) l.send(m); } if (m === "end") return; } })(); return r; };
  const fill = (l, bytes) => { let n = 0; for (; n < bytes; n += 60_000) l.send(new Uint8Array(60_000)); return n; };
  await Promise.all([
    (async () => {
      const { h, c, a } = await open({}, READS, READS), r = reader(c, true);
      let sent = 0, read = 0, max = 0, most = 0;
      const first = await a.json(); max = first?.max;
      while (sent < 16 * MiB) {
        while (sent < 16 * MiB && sent - read < max) { a.send(new Uint8Array(60_000)); sent += 60_000; most = Math.max(most, sent - read); }
        const m = sent < 16 * MiB ? await a.json(8000) : null;
        if (sent < 16 * MiB) { if (m?.t !== "read") break; read = m.n; max = m.max; }
      }
      a.send("end"); await r.done;
      ok(first?.t === "read" && first.n === 0 && r.bytes === sent && sent >= 16 * MiB && c.closed === null, "both ends take part: a message of 16 MiB goes across", { first, sent, bytes: r.bytes, most, closed: c.closed });
      ok(max === 2 * MiB && most < max + 60_000, "…with the window on the way, and never a whole frame more", most);
      ok(r.texts[0] === JSON.stringify(first) && r.texts.slice(1, -1).every(isMark), "…the reader is told the same window, and gets marks", r.texts.slice(0, 2));
      h.L.close();
    })(),
    (async () => {
      const { h, c, a } = await open({ stalledMs: 600, slowestBytesPerS: 10 * MiB }, READS, {}), r = reader(c, false), t0 = Date.now();
      fill(a, 1.5 * MiB);
      ok((await a.closedWith(8000)) === 4413 && (await c.closedWith()) === 4413 && Date.now() - t0 >= 600, "a client that answers no mark: the pipe ends, 4413", [a.closed, c.closed, Date.now() - t0, r.bytes]);
      h.L.close();
    })(),
    (async () => {
      const { h, c, a } = await open({ stalledMs: 600, slowestBytesPerS: 10 * MiB }, {}, READS);
      // (the pipe is through before so much is sent: what comes before the host's side is in is held only within heldBytes)
      // (a byte, for no text of the other end's goes to one that takes part; the accept has 10 seconds)
      c.send(new Uint8Array([7]));
      let through; do through = await a.next(15_000); while (typeof through === "string");
      ok(through?.length === 1 && through[0] === 7, "(the pipe is through)", [through, a.closed, c.closed]);
      const r = reader(a, 1);
      // (this one answers the first mark, and no other)
      fill(c, 1.5 * MiB);
      ok((await c.closedWith(8000)) === 4413 && (await a.closedWith()) === 4413, "…and so does a host's side that answers once and then no more", [a.closed, c.closed, r.bytes]);
      h.L.close();
    })(),
    (async () => {
      const { h, c, a } = await open({ stalledMs: 600, slowestBytesPerS: 10 * MiB }, READS, {}), r = reader(c, true);
      const n = fill(a, 1.5 * MiB);
      await sleep(1500); a.send("end"); await r.done;
      ok(r.bytes === n && c.closed === null, "one that answers stays, though nothing more is sent for longer than that", [r.bytes, n, c.closed]);
      c.send(JSON.stringify({ t: "mark", v: "x" }));
      ok((await a.next()) === JSON.stringify({ t: "mark", v: "x" }), "a text that isn't the answer waited for goes to an end that doesn't take part");
      const both = await open({}, {}, READS);
      both.c.send(JSON.stringify({ t: "read", n: 1e9, max: 1e9 })); both.c.send(new Uint8Array(8));
      ok((await both.a.next())?.length === 8, "…and never to one that does");
      both.h.L.close();
      const q = await open({}, {}, {}); fill(q.a, 1.2 * MiB); q.a.send("end");
      const all = []; do all.push(await q.c.next()); while (all.at(-1) && all.at(-1) !== "end");
      ok(all.length === 22, "ends that don't take part get nothing added", all.length);
      h.L.close(); q.h.L.close();
    })(),
    says ? null : (async () => {
      const { h, c, a } = await open({ bufferedBytes: 2 * MiB }, READS, {}); reader(c, false);
      fill(a, 3 * MiB);
      ok((await a.closedWith(8000)) === 4413 && (await c.closedWith()) === 4413, "more unproven than one reader may have: the pipe ends", [a.closed, c.closed]);
      h.L.close();
    })(),
    says ? null : (async () => {
      const p = await open({ unprovenBytesPerId: 4 * MiB }, READS, {}), q = await p.pipe(), w = await p.pipe({}, {});
      for (const x of [p, q, w]) reader(x.c, false);
      fill(p.a, 2.5 * MiB); await sleep(200); fill(w.a, 3 * MiB); await sleep(200);
      ok(p.a.closed === null, "under what one host's readers may have unproven: the pipe stays", p.a.closed);
      fill(q.a, 2 * MiB);
      ok((await p.a.closedWith(8000)) === 4413 && q.a.closed === null && w.a.closed === null, "over it: the pipe with the most ends, and only that one", [p.a.closed, q.a.closed, w.a.closed]);
      p.h.L.close();
    })(),
    (async () => {
      // (twenty at once, each with 2 MiB for a reader that answers late: less may be unproven, or wait, than twenty windows)
      const total = 16 * MiB, p = await open({ unprovenBytesPerId: total, bufferedBytesPerId: total }, READS, READS), all = [p], maxes = [];
      const late = async (l) => { let n = 0; for (let m; (m = await l.next(8000)) !== null && m !== "end"; ) { if (typeof m !== "string") n += m.length; else if (isMark(m)) setTimeout(() => l.send(m), 400); } return n; };
      const run = async (x, i) => {
        const got = late(x.c); let sent = 0, read = 0, max = 0;
        while (sent < 2 * MiB) { while (sent < 2 * MiB && sent - read < max) { x.a.send(new Uint8Array(60_000)); sent += 60_000; } if (sent < 2 * MiB) do { const t = await x.a.next(8000); if (isMark(t)) { x.a.send(t); continue; } const m = t && JSON.parse(t); if (m?.t !== "read") return [sent, m, x.a.closed]; read = m.n; max = m.max; if (i === 0) maxes.push(max); } while (x.a.got.length); }
        x.a.send("end");
        const n = await got; return n === sent ? null : [sent, n, x.a.closed];
      };
      for (let i = 1; i < 20; i++) all.push(await p.pipe());
      const bad = (await Promise.all(all.map(run))).filter(Boolean);
      ok(!bad.length && all.every((x) => x.a.closed === null && x.c.closed === null), "twenty pipes at once, each with much for a reader that answers late: all of it arrives, none is cut", bad);
      ok(maxes[0] === 2 * MiB && maxes.includes(Math.floor(total / 4 / 20)), "…the first one's window shrank as the others came", maxes);
      p.h.L.close();
    })(),
    (async () => {
      // (more messages held before the accept than one call to the storage takes)
      const s = newSigner(), h = await register(s, tokA.token), c = (await connect(h.id, { cookie: ca })).leg, pipe = (await h.L.json())?.pipe;
      for (let i = 0; i < 200; i++) c.send(new Uint8Array([i]));
      await sleep(300);
      const a = (await accept(s, h.id, pipe)).leg, got = []; while (got.length < 200) { const m = await a.next(); if (!m) break; got.push(m[0]); }
      ok(got.join() === Array.from({ length: 200 }, (_, i) => i).join(), "200 messages held before the accept: all come, in order", got.length);
      h.L.close();
    })(),
    says ? null : (async () => {
      const { h, c, a } = await open({ quietMs: 300 }, READS, {});
      a.send(new Uint8Array(10_000)); await sleep(700);
      ok((await c.next())?.length === 10_000 && (await c.next(200)) === null, "very little: never asked about");
      a.send(new Uint8Array(20_000)); await c.next();
      const m = await c.next(2000);
      ok(isMark(m), "a little, then nothing more: the reader is asked about it all the same", m);
      c.send(m); await sleep(700);
      ok((await c.next(300)) === null, "…once");
      h.L.close();
      const up = await open({ quietMs: 300 }, {}, READS);
      up.c.send(new Uint8Array(20_000)); await up.a.next();
      const u = await up.a.next(5000);
      ok(isMark(u), "…and so is a host's side", u);
      up.h.L.close();
    })(),
    says ? null : (async () => {
      // (the same limit, for what a host's side hadn't said it read when its client closed; and nobody comes back)
      const { h, c, a } = await open({ closedBytesPerId: MiB, quietMs: 60_000, registerMs: 2000 }, {}, READS, tokA.token, ca, "a"); await stops(a, c);
      // (closed once the alarm for the pipe's start is past: the next one would be long after)
      fill(c, 1.5 * MiB); await sleep(2500); c.close();
      ok((await h.L.closedWith(20_000)) !== null, "too much that a host's side hadn't said it read: every connection of this host ends", h.L.closed);
      const stored = async () => (await site(`/__stored?host=${h.id}`)).text();
      let left; for (let i = 0; i < 200 && (left = await stored()) !== ""; i++) await sleep(100);
      ok(left === "", "…and when nobody comes back, nothing stays stored", left);
      a.ws.terminate();
    })(),
    says ? null : (async () => {
      // (writing the usage takes a while: whoever comes meanwhile would be cut off a moment later)
      const { h, c, a } = await open({ closedBytesPerId: MiB, quietMs: 60_000, meterMs: 3000 }, READS, {}, tokA.token, ca, "c"); await stops(c, a);
      fill(a, 1.5 * MiB); await sleep(300); a.close();
      // (from the moment it has the close: asked until then)
      let at; do { await sleep(50); at = await Promise.all([dial(`/relay/v1/host?host=${h.id}`), dial(`/relay/v1/connect?host=${h.id}`, { cookie: ca, origin: SITE })]); } while (h.L.closed === null && !at.every((d) => d.status === 503));
      ok(h.L.closed === null && at.every((d) => d.status === 503 && !d.leg), "while it starts again, nobody new is let in: 503", [h.L.closed, at.map((d) => d.status)]);
      ok((await h.L.closedWith(20_000)) !== null, "(then every connection ends)");
      c.ws.terminate();
    })(),
    says ? null : (async () => {
      // (what closed connections still hold: a peer that neither reads nor goes keeps it)
      // (the other account: nothing else here is metered to it meanwhile)
      const p = await open({ closedBytesPerId: MiB, quietMs: 60_000 }, READS, {}, tokB.token, cb, "c"), q = await p.pipe({}, {}), u = await p.pipe();
      await stops(p.c, p.a); reader(u.c, false);
      const day = async () => (await db.prepare("SELECT SUM(bytes_down) AS n FROM relay_usage WHERE account_id = ?1").bind(B).first()).n ?? 0;
      const before = await day(), n0 = fill(u.a, MiB / 2); await sleep(200); u.a.close(); await u.c.closedWith();
      await sleep(200);
      ok(p.h.L.closed === null && q.c.closed === null, "a pipe ends with a little unproven: nothing else happens");
      q.a.send(new Uint8Array(12_345)); await q.c.next();
      const waiting = (await connect(p.h.id, { cookie: cb })).leg; await p.h.L.json(); waiting.send(new Uint8Array(9)); await sleep(100);
      const n = fill(p.a, 1.5 * MiB); await sleep(300); p.a.close();
      const ended = await Promise.all([p.h.L, q.a, q.c, waiting].map((l) => l.closedWith(20_000)));
      ok(ended.every((x) => x !== null), "with too much: every connection of this host ends", ended);
      p.c.ws.terminate();
      ok((await day()) - before === n0 + n + 12_345 + 1, "…its usage is written, that of the pipes still open too", [before, await day(), n0, n]);
      ok((await (await site(`/__held?host=${p.h.id}`)).text()) === "0", "…and what was held for a pipe not taken is gone");
      // (a second, however long the next lines take: the time it started again is moved)
      const again = async (ms) => (await site(`/__again?host=${p.h.id}&ms=${ms}`)).text(), kept = await again(-60_000);
      const h2 = await register(p.s, tokB.token), soon = await connect(p.h.id, { cookie: cb });
      ok(kept === "ok" && h2.okMsg?.t === "ok" && (await soon.leg.closedWith()) === 4430, "the host is back at once; a pipe within a second of it is refused, 4430", [kept, h2.okMsg, soon.leg.closed]);
      await again(1000);
      const c3 = (await connect(p.h.id, { cookie: cb })).leg, a3 = (await accept(p.s, p.h.id, (await h2.L.json())?.pipe)).leg;
      c3.send("hi"); ok((await a3.next()) === "hi", "…and after it, opened");
      h2.L.close();
    })(),
    (async () => {
      // (two pipes have half the total between them; one that comes after gets the least until their senders have answered
      // that they know their smaller windows: till then more may be on its way)
      const total = 4 * MiB, p = await open({ unprovenBytesPerId: total, bufferedBytesPerId: total, windowBytes: total / 8, leastWindowBytes: 4096, quietMs: 200 }, READS, READS), q = await p.pipe();
      const legs = [p.c, p.a, q.c, q.a], word = async (l) => { let m; do m = await l.next(); while (m !== null && !(typeof m === "string" && m.startsWith('{"t":"read"'))); return m && JSON.parse(m); };
      const firsts = await Promise.all(legs.map(word)), r = await p.pipe(), f = await word(r.a);
      ok(firsts.every((m) => m?.max === total / 8) && f?.max === 4096, "a pipe opens while the others may still send under their larger windows: it gets the least", [firsts, f]);
      const marks = await Promise.all(legs.map(async (l) => { const w = await word(l); return [w?.max, await l.next()]; }));
      ok(marks.every(([max, m]) => max === Math.floor(total / 12) && isMark(m)), "…each of them is told its share, then gets a mark", marks);
      legs.forEach((l, i) => l.send(marks[i][1])); await sleep(200);
      r.a.send(new Uint8Array(4096)); r.a.send(new Uint8Array(20_000)); reader(r.c, true);
      const g = await word(r.a);
      ok(g?.max === Math.floor(total / 12), "…and once they have answered, the new one gets its share too", g);
      ok(legs.every((l) => l.closed === null) && (await p.c.next(200)) === null, "…their answers go to nobody else", legs.map((l) => l.closed));
      p.h.L.close();
    })(),
    says ? null : (async () => {
      // (the alarm has run once, and is set for a reader with much unanswered: the little one is asked about in its own time all the same)
      const p = await open({ stalledMs: 12_000, quietMs: 300 }, READS, {}), q = await p.pipe();
      fill(p.a, 1.2 * MiB); await sleep(700); q.a.send(new Uint8Array(20_000));
      const t0 = Date.now(); await q.c.next(); const m = await q.c.next(8000);
      ok(isMark(m) && Date.now() - t0 < 1800, "a little on one pipe while another's reader is being watched: asked about in quietMs, not when that one is looked at", [m, Date.now() - t0]);
      p.h.L.close();
    })(),
    says ? null : (async () => {
      // (over it by one frame, far less than a mark's worth)
      const p = await open({ unprovenBytesPerId: 4 * MiB }, READS, {}), q = await p.pipe(), F = 32_768, send = (l, n) => { for (let i = 0; i < n; i++) l.send(new Uint8Array(F)); };
      reader(p.c, false); reader(q.c, false);
      send(p.a, 60); await sleep(200); send(q.a, 68); await sleep(300);
      ok(p.a.closed === null && q.a.closed === null, "exactly what one host's readers may have unproven: both pipes stay", [p.a.closed, q.a.closed]);
      send(q.a, 1);
      ok((await q.a.closedWith(5000)) === 4413 && p.a.closed === null, "one frame more: the pipe with the most ends", [p.a.closed, q.a.closed]);
      // (what the ended one had no longer counts, and what's answered doesn't either)
      send(p.a, 60); await sleep(300);
      ok(p.a.closed === null, "…and what it had counts no more", p.a.closed);
      const s = await open({ unprovenBytesPerId: 4 * MiB }, READS, {}), r = reader(s.c, true);
      // (each MiB once the last is read)
      for (let i = 1; i <= 10; i++) { send(s.a, 32); for (let j = 0; j < 100 && r.bytes < i * 32 * F && s.a.closed === null; j++) await sleep(20); }
      ok(r.bytes === 320 * F && s.a.closed === null, "a reader that answers gets far more than that in all", [r.bytes, s.a.closed]);
      p.h.L.close(); s.h.L.close();
    })(),
  ]);
  // (with a token of their own: one from before may have 16 hosts, and those above have most of them)
  const tokC = await fromBefore((await newToken(ca, "windows that shrink")).body);
  await Promise.all([
    ...["down", "up"].map(async (dir) => {
      // (240,000 bytes: too few for a mark while the window is large, and more than half of what it is once a third pipe opens.
      // A sender that then waits for the reader would wait for good, were the reader not asked)
      const total = 4 * MiB, p = await open({ unprovenBytesPerId: total, bufferedBytesPerId: total, windowBytes: total / 8, quietMs: 60_000 }, READS, READS, tokC.token), texts = [];
      const [from, to] = dir === "down" ? [p.a, p.c] : [p.c, p.a];
      for (let i = 0; i < 4; i++) from.send(new Uint8Array(60_000));
      const q = await p.pipe(); await sleep(300);
      const early = to.got.filter(isMark).length, r = await p.pipe(); reader(to, true);
      for (let m; (m = await from.next(3000)) !== null; ) { texts.push(m); if (m.startsWith('{"t":"read","n":240000,')) break; }
      ok(early === 0 && texts.at(-1)?.startsWith('{"t":"read","n":240000,'), `a window shrinks to where its reader has to be asked: it is, and the sender hears what it has read (${dir})`, [early, texts]);
      for (const x of [q, r]) x.c.close(); p.h.L.close();
    }),
    ...["down", "up"].map(async (dir) => {
      // (the same 240,000, for a reader that answers nothing: with five pipes they fill its window, and nothing else is sent)
      const total = 4 * MiB, p = await open({ unprovenBytesPerId: total, bufferedBytesPerId: total, windowBytes: total / 8, quietMs: 60_000, stalledMs: 600, slowestBytesPerS: 10 * MiB }, READS, READS, tokC.token), more = [];
      const [from, to] = dir === "down" ? [p.a, p.c] : [p.c, p.a]; reader(to, false);
      for (let i = 0; i < 4; i++) from.send(new Uint8Array(60_000));
      await sleep(1000);
      const before = from.closed; for (let i = 0; i < 4; i++) more.push(await p.pipe());
      ok(before === null && (await from.closedWith(8000)) === 4413 && more.every((x) => x.c.closed === null), `a window shrinks to what its reader hasn't answered for: given up if it still doesn't, 4413 (${dir})`, [before, from.closed, more.map((x) => x.c.closed)]);
      p.h.L.close();
    }),
    ...["down", "up"].map(async (dir) => {
      if (says) return;
      // (what its reader did say it read doesn't count, however much it was)
      const p = await open({ closedBytesPerId: MiB, quietMs: 60_000 }, READS, READS, tokC.token), [from, to] = dir === "down" ? [p.a, p.c] : [p.c, p.a], r = reader(to, true), q = await p.pipe();
      const n = fill(from, 1.5 * MiB);
      for (let i = 0; i < 250 && r.bytes < n; i++) await sleep(20);
      await sleep(500); from.close(); await to.closedWith(); await sleep(500);
      q.a.send(new Uint8Array(7)); let m; do m = await q.c.next(); while (typeof m === "string");
      ok(r.bytes === n && p.h.L.closed === null && m?.length === 7, `a pipe ends after much that its reader said it read: the host's connections stay (${dir})`, [r.bytes, n, p.h.L.closed, m]);
      p.h.L.close();
    }),
  ]);
}

// ---- a session's end ends the pipes it opened, and no others
// (the tokens made so far no longer count against the most an account may have)
await db.prepare("UPDATE relay_tokens SET revoked = 1 WHERE account_id = ?1 AND revoked IS NULL").bind(A).run();
const hashOf = (cookie) => createHash("sha256").update(cookie.slice(cookie.indexOf("=") + 1)).digest("hex");
const gone = (cookie) => db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(hashOf(cookie)).run();
/** a host of an account, and pipes to it: {c, a}, both sides, one message through */
async function hostOf(cookie, headers = {}) {
  const t = (await newToken(cookie, "ends")).body, s = newSigner(), h = await register(s, t.token, { headers });
  const pipe = async (o) => { const c = await connect(h.id, o), said = await h.L.json(15_000); if (!said?.pipe) throw new Error(`the host heard of no pipe within 15 s (it heard ${JSON.stringify(said)}; the client's end: ${c.leg ? c.leg.closed ?? "open" : `refused, ${c.status}`}, the host's: ${h.L.closed ?? "open"})`); const a = await accept(s, h.id, said.pipe); c.leg.send("x"); return { c: c.leg, a: a.leg, open: await a.leg.next() === "x" }; };
  return { t, s, id: h.id, L: h.L, pipe };
}
/** each time a host's object woke, its next alarm is at the latest when the pipe looked at longest ago is due, `ms` after
 *  that look (or at once, if that has passed): asked of the object itself, as a busy machine may be late with the rest */
const inTime = async (id, ms) => { const l = (await (await site(`/__looks?host=${id}`)).json()).filter((x) => x.seen !== null); return [l.length > 0 && l.every((x) => x.alarm !== null && x.alarm <= Math.max(x.seen + ms, x.now + 10)), l]; };
const through = async (p) => { if (p.c.closed !== null || p.a.closed !== null) return false; p.c.send("still"); p.a.send("back"); return await p.a.next() === "still" && await p.c.next() === "back"; };
const ended = async (p, ms) => (await p.c.closedWith(ms)) === 4403 && (await p.a.closedWith(ms)) === 4403;
const refused = async (id, o) => (await (await connect(id, o)).leg.closedWith()) === 4403;
{
  const [one, two] = [await session(A), await session(A)], hb = await hostOf(cb);
  const h = await hostOf(ca), h2 = await hostOf(ca), T = (await newToken(ca, "a terminal")).body;
  const p1 = await h.pipe({ cookie: one }), p1b = await h2.pipe({ cookie: one }), p2 = await h.pipe({ cookie: two }), pt = await h.pipe({ token: T.token }), pb = await hb.pipe({ cookie: cb });
  ok([p1, p1b, p2, pt, pb].every((p) => p.open), "(pipes by two sessions of an account, one of them to two hosts, by a token, and another account's)");
  const t0 = Date.now();
  ok((await post("/auth/logout", {}, { cookie: one })).status === 200 && (await ended(p1)) && (await ended(p1b)) && Date.now() - t0 < 3000, "a browser signs out: its open pipes to every host end within seconds, both sides, 4403", [p1.c.closed, p1b.c.closed]);
  ok((await through(p2)) && (await through(pt)) && (await through(pb)) && h.L.closed === null && h2.L.closed === null, "…another session of the account, a token's pipe, another account and the hosts' own links stay");
  ok(await refused(h.id, { cookie: one }), "…and its next try is refused, 4403");

  const asks = await session(A), pa = await h.pipe({ cookie: asks });
  const t1 = Date.now();
  const r = await post("/auth/logout-everywhere", {}, { cookie: asks, "x-test-workos": "1" });
  ok(r.status === 200 && (await ended(p2)) && (await ended(pa)) && Date.now() - t1 < 3000, "signed out everywhere: every session's open pipes end within seconds, both sides, 4403", [r.status, p2.c.closed, pa.c.closed]);
  ok((await through(pt)) && (await through(pb)) && h.L.closed === null && h2.L.closed === null, "…a token's pipe, another account's and the hosts' own links stay");
  ok((await refused(h.id, { cookie: two })) && (await refused(h.id, { cookie: asks })), "…and neither browser's next try is let in, 4403");
  const again = await session(A), pn = await h.pipe({ cookie: again });
  ok(pn.open && (await through(pn)), "…signed in again, the host is reached at once, by the same host's link");
  for (const x of [h, h2, hb]) x.L.close();
  pn.c.close(); pt.c.close(); pb.c.close();
}
{
  const s1 = await session(A), h = await hostOf(await session(A));
  const c = await connect(h.id, { cookie: s1, headers: { "x-test-sign-out": hashOf(s1) } });
  ok((await c.leg.closedWith()) === 4403 && (await h.L.json(300)) === null, "signed out while the relay connects it: no pipe, 4403", c.leg.closed);
  h.L.close();
}

// ---- …also in an object that was asleep (30 s of waiting, while the rows below run)
const asleep = (async () => {
  const lim = { "x-test-limits": JSON.stringify({ recheckMs: 34_000 }), "x-test-keep": "1" };
  const one = await session(A), h = await hostOf(await session(A), lim), p = await h.pipe({ cookie: one, headers: lim });
  const born = () => site(`/__born?host=${h.id}`).then((r) => r.text());
  const before = await born();
  await gone(one);
  await sleep(28_000);
  return { h, p, open: p.c.closed === null, slept: (await born()) !== before, ended: await ended(p, 15_000) };
})();

// ---- …to its time, though another pipe opens at that host shortly before (its accept is the object's next alarm)
const lateOpen = (async () => {
  const lim = { "x-test-limits": JSON.stringify({ recheckMs: 6000, acceptMs: 400 }) };
  const [one, two] = [await session(A), await session(A)], h = await hostOf(two, lim);
  const t0 = Date.now(), p = await h.pipe({ cookie: one, headers: lim });
  await gone(one);
  await sleep(5400 - (Date.now() - t0));
  const q = await h.pipe({ cookie: two, headers: lim });
  return { open: p.open && q.open && p.c.closed === null, ended: await ended(p, 10_000), ms: Date.now() - t0, looks: await inTime(h.id, 6000), stays: await through(q), h };
})();

// ---- …and a host's own link, with no pipe open, within hostRecheckMs (the alarm at registerMs is the first to look when)
const noPipe = (async () => {
  const E = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", lim = { "x-test-accounts": `${A}, ${B}, ${E}`, "x-test-limits": JSON.stringify({ hostRecheckMs: 700, registerMs: 1200 }) };
  const ce = await session(E), t = await (await post("/api/relay/v1/tokens", { label: "the host" }, { cookie: ce, ...lim })).json();
  const its = await register(newSigner(), t.token, { headers: lim }), other = await hostOf(await session(A), lim);
  await sleep(2000);
  const before = its.L.closed === null;
  await db.prepare("UPDATE accounts SET disabled = 1 WHERE account_id = ?1").bind(E).run();
  // (3 s, as 30 short waits: one in which the machine stands still counts as one, however long it took)
  for (let i = 0; i < 30 && its.L.closed === null; i++) await sleep(100);
  return { before, ended: its.L.closed === 4403, stays: other.L.closed === null, other };
})();

// ---- …and within recheckMs when nobody told the object
{
  const lim = { "x-test-limits": JSON.stringify({ recheckMs: 600, unsureMs: 2500 }) };
  const [one, two] = [await session(A), await session(A)], h = await hostOf(two, lim), hb = await hostOf(cb, lim), T = (await newToken(two, "a terminal")).body;
  const p1 = await h.pipe({ cookie: one, headers: lim }), quiet = await h.pipe({ cookie: one, headers: lim }), p2 = await h.pipe({ cookie: two, headers: lim }), pt = await h.pipe({ token: T.token, headers: lim }), pb = await hb.pipe({ cookie: cb, headers: lim });
  await sleep(1500);
  ok((await through(p1)) && (await through(p2)) && (await through(pt)) && (await through(pb)), "pipes whose sessions and tokens are there go on, looked at again and again");
  // (quiet's client sends nothing: its host's side does, all the time)
  const beat = setInterval(() => { try { quiet.a.send("out"); } catch {} }, 100);
  const t0 = Date.now();
  await gone(one);
  ok((await ended(p1, 5000)) && (await ended(quiet, 5000)) && Date.now() - t0 < 3000, "a session gone and nobody told the relay: its pipes end within recheckMs, also one that only receives", [p1.c.closed, quiet.c.closed, Date.now() - t0]);
  clearInterval(beat);
  ok((await through(p2)) && (await through(pt)) && (await through(pb)) && h.L.closed === null, "…though its account has another session: that one's pipe stays, and a token's, and another account's");
  await db.prepare("UPDATE relay_tokens SET revoked = 1 WHERE id = ?1").bind(T.id).run();
  ok((await ended(pt, 5000)) && (await through(p2)), "a client's token revoked and nobody told the relay: the same, for its pipe only", pt.c.closed);

  {
    const l = await lateOpen, n = await noPipe;
    ok(l.open && l.ended && l.looks[0], "a session gone, and another pipe opened at that host just before the look: it ends to its time all the same", [l.open, l.ended, l.ms, l.looks]);
    ok(l.stays && l.h.L.closed === null, "…and the other pipe and the host's link stay");
    ok(n.before && n.ended, "an account disabled and nobody told the relay: its host's link ends too, with no pipe open", [n.before, n.ended]);
    ok(n.stays, "…and another account's stays, looked at again and again");
    l.h.L.close(); n.other.L.close();
  }

  // (one whose next look is due between two tries)
  const lim2 = { "x-test-limits": JSON.stringify({ recheckMs: 6000, unsureMs: 6500 }) }, h3 = await hostOf(two, lim2), t3 = Date.now(), p4 = await h3.pipe({ cookie: two, headers: lim2 });
  await db.prepare("ALTER TABLE sessions RENAME TO sessions_away").run();
  try {
    await sleep(1200);
    ok(await through(p2), "the database can't be asked: an open pipe goes on for now");
    ok((await p2.c.closedWith(6000)) === 4408 && h.L.closed === null, "…and ends after unsureMs, 4408 (it comes again); the host's link stays", p2.c.closed);
    const code = await p4.c.closedWith(20_000), ms = Date.now() - t3, looks = await inTime(h3.id, 6500);
    ok(code === 4408 && ms >= 6400 && looks[0], "…as unsureMs is over, not at the next try after it", [code, ms, looks]);
    h3.L.close();
  } finally { await db.prepare("ALTER TABLE sessions_away RENAME TO sessions").run(); }
  const p3 = await h.pipe({ cookie: two, headers: lim });
  ok(p3.open && (await through(p3)), "…and once it can be asked again, the same session is let in");
  await db.prepare("UPDATE relay_tokens SET revoked = 1 WHERE id = ?1").bind(h.t.id).run();
  ok((await ended(p3, 5000)) && (await h.L.closedWith(5000)) === 4403, "a host's token revoked and nobody told the relay: its pipes and its link end", [p3.c.closed, h.L.closed]);
  pb.c.close(); hb.L.close();
}

// ---- a WorkOS session's hour: past it, its pipes end with 4408, and the next connect has the site ask WorkOS
{
  const lim = { "x-test-limits": JSON.stringify({ recheckMs: 500 }), "x-test-workos": "1" }, now = () => Math.floor(Date.now() / 1000);
  const mine = async () => { const c = await session(A); await db.prepare("UPDATE sessions SET kind = 'workos', validated = ?2, expires = ?2 + 3600, abs_expires = ?2 + 86400 WHERE token_hash = ?1").bind(hashOf(c), now()).run(); return c; };
  const until = (c, s, validated = now()) => db.prepare("UPDATE sessions SET expires = ?2, validated = ?3 WHERE token_hash = ?1").bind(hashOf(c), now() + s, validated).run();
  const h = await hostOf(await session(A), lim), [one, two, out] = [await mine(), await mine(), await mine()];
  const p1 = await h.pipe({ cookie: one, headers: lim }), p2 = await h.pipe({ cookie: two, headers: lim }), p3 = await h.pipe({ cookie: out, headers: lim });
  ok(p1.open && p2.open && p3.open, "(pipes by three WorkOS sessions of an account)");
  await until(one, 2); await sleep(800);
  ok(await through(p1), "a WorkOS session within its hour: its pipe goes on");
  await until(one, 3600); await sleep(2000);
  ok(await through(p1), "…and so it does past that time when a request to the site renewed it meanwhile");
  await until(two, -1, now() - 3601);
  ok((await p2.c.closedWith(4000)) === 4408 && (await p2.a.closedWith()) === 4408, "past its hour, and not renewed: its pipe ends, both sides, 4408", [p2.c.closed, p2.a.closed]);
  ok((await through(p1)) && (await through(p3)) && h.L.closed === null, "…other sessions' pipes and the host's link stay");
  const again = await h.pipe({ cookie: two, headers: lim });
  await sleep(1200);
  ok(again.open && (await through(again)), "…WorkOS can't be asked: let in again within the site's grace, and not ended at every look");
  await until(out, -1, now() - 3601);
  ok((await p3.c.closedWith(4000)) === 4408, "another one past its hour: 4408");
  const no = await connect(h.id, { cookie: out, headers: { ...lim, "x-test-workos": "keys" } });
  ok((await no.leg.closedWith()) === 4403 && (await h.L.json(300)) === null, "…refused when WorkOS is asked: no new pipe, 4403", no.leg.closed);
  p1.c.close(); again.c.close(); h.L.close();
}

// ---- a disabled account: its pipes and its hosts' links end, and neither is let in again
{
  const D = "abababab-abab-4bab-8bab-abababababab", ed = { "x-test-accounts": `${A}, ${B}, ${D}` };
  const cd = await session(D), mk = async (label) => (await post("/api/relay/v1/tokens", { label }, { cookie: cd, ...ed })).json();
  const T = await mk("the host"), T2 = await mk("a terminal"), s = newSigner(), h = await register(s, T.token, { headers: ed });
  const pipe = async (o) => { const c = await connect(h.id, { ...o, headers: ed }); const a = await accept(s, h.id, (await h.L.json())?.pipe); c.leg.send("x"); return { c: c.leg, a: a.leg, open: await a.leg.next() === "x" }; };
  const p1 = await pipe({ cookie: cd }), p2 = await pipe({ token: T2.token }), ca2 = await session(A), ha = await hostOf(ca2), pa = await ha.pipe({ cookie: ca2 });
  await site(`/__disable?account=${D}`);
  ok(p1.open && p2.open && (await ended(p1)) && (await ended(p2)) && (await h.L.closedWith()) === 4403, "an account disabled: its sessions' and tokens' pipes and its host's link end, 4403", [p1.c.closed, p2.c.closed, h.L.closed]);
  const h2 = await register(s, T.token, { headers: ed });
  ok(h2.okMsg === null && (await h2.L.closedWith()) === 4403, "…and the host isn't let in again, though its token isn't revoked", h2.L.closed);
  ok((await through(pa)) && ha.L.closed === null, "…another account's pipe and host stay");
  pa.c.close(); ha.L.close();
}

{
  const r = await asleep;
  // (the portable server keeps an object in memory while anything is connected)
  ok(r.open && (r.slept || process.versions.bun), "(nothing said for a while: the object was put to sleep, its pipe open)", [r.open, r.slept]);
  ok(r.ended, "a session gone while the object sleeps: the alarm wakes it, and the pipe ends", r.p.c.closed);
  r.h.L.close();
}

// ---- an account's purge
{
  await dispatch(mf, `${SITE}/__purge?account=${B}`);
  const left = await db.prepare("SELECT (SELECT COUNT(*) FROM relay_tokens WHERE account_id = ?1) AS t, (SELECT COUNT(*) FROM relay_usage WHERE account_id = ?1) AS u").bind(B).first();
  ok(left.t === 0 && left.u === 0, "an account's purge removes its relay tokens and metering", left);
  const afterPurge = await register(newSigner(), tokB.token);
  ok(afterPurge.okMsg === null && (await afterPurge.L.closedWith()) === 4403, "…and its tokens admit nothing after");
}

clearTimeout(watchdog);
await mf.dispose();
console.log(failures ? `hostrelay: ${failures} of ${count} failed` : `hostrelay: all ${count} passed`);
process.exit(failures ? 1 : 0);
