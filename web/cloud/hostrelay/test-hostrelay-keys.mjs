// ci: web-sync.1 order=19
// The hosted relay lets an agent outside in by its key (host/docs/outside.md; web/cloud/hostrelay), in Miniflare as
// test-hostrelay.mjs has it, with the wire's texts written out here again:
// - the account's keys: put there signed in and same-site, with the key's own fresh word for this site; never another
//   account's; so many; listed apart from the tokens;
// - a client by its key: a nonce to sign, once; refused with another key, another host, another nonce, or a key nobody let
//   in; what's in the table is no token; only to its account's hosts; so many may stand there unproven;
// - its registration, with no token: how its person's page reaches it once;
// - a token is one host's: the first that registers with it; another is refused, as a host and as a client; once that host
//   has said that it signs, the token alone is nobody's way in;
// - its end: taken away, everything it has open ends at once; also while it's being let in, and where nobody told the
//   object; its person's sign-out isn't its end, their account's is.
//   node web/cloud/hostrelay/test-hostrelay-keys.mjs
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
const connectText = (origin, host, nonce) => `sb-relay/1 connect ${origin} ${host} ${nonce}`, reachText = (origin, host, nonce) => `sb-relay/1 reach ${origin} ${host} ${nonce}`, joinText = (origin, until) => `sb-relay/1 join ${origin} ${until}`;
const acceptText = (origin, pipe) => `sb-relay/1 accept ${origin} ${pipe}`;
const signer = (sk) => { const pub = ed25519.getPublicKey(sk); return { pub, sign: (t) => b64u(ed25519.sign(new TextEncoder().encode(t), sk)) }; };

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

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
const watchdog = setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000);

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
  ws.addEventListener("close", (e) => { L.closed = e.code; wake(); });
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
async function connect(id, { cookie, token, headers = {}, more = {} } = {}) {
  const d = await dial(`/relay/v1/connect?host=${id}`, { ...(cookie ? { cookie, origin: SITE } : {}), ...headers });
  if (d.leg) d.leg.send(JSON.stringify({ t: "connect", ...(token ? { token } : {}), ...more }));
  return d;
}
async function accept(s, id, pipe, o = {}) {
  const d = await dial(`/relay/v1/accept?pipe=${pipe}&host=${id}`, o.headers ?? {});
  d.leg?.send(JSON.stringify({ t: "accept", id: o.claim ?? id, sig: (o.signer ?? s).sign(acceptText(o.origin ?? ORIGIN, pipe)), ...(o.more ?? {}) }));
  return d;
}

const ca = await session(A), cb = await session(B), cn = await session(N), OF = new Map([[ca, A], [cb, B], [cn, N]]);


const wrong = async (d, code) => { const c = await d.leg?.closedWith(); return c === code ? true : (console.log("    closed", c), false); };
const until0 = () => Date.now() + 600_000;
const letIn = async (s, cookie, o = {}) => { const until = o.until ?? until0(), r = await post("/api/relay/v1/keys", { pub: b64u(s.pub), until, sig: (o.by ?? s).sign(joinText(o.origin ?? ORIGIN, o.signed ?? until)), label: o.label ?? "sagebrush", account: "account" in o ? o.account : OF.get(cookie) }, { cookie, ...(o.headers ?? {}) }); return { status: r.status, body: await r.json() }; };
const remove = (id, cookie) => post("/api/relay/v1/keys/remove", { id }, { cookie });
/** A client by its key. sign: what it signs instead. */
async function byKey(s, host, o = {}) {
  const d = await dial(`/relay/v1/connect?host=${host}`, o.headers ?? {});
  if (!d.leg) return d;
  d.leg.send(JSON.stringify({ t: "connect", pub: b64u((o.says ?? s).pub) }));
  const ch = await d.leg.json(); d.ch = ch;
  if (o.mute) return d;
  d.leg.send(JSON.stringify({ t: "connect", pub: b64u((o.says ?? s).pub), sig: s.sign(connectText(ORIGIN, o.host ?? host, o.nonce ?? ch?.nonce)) }));
  d.leg.send("hello through it");
  return d;
}
/** …through to the host: the pipe, open both ways. */
async function open(s, h, o) { const d = await byKey(s, h.id, o), m = await h.L.json(2000); if (m?.t !== "open") return { d }; const a = await accept(h.s, h.id, m.pipe); return { d, a, first: await a.leg?.next() }; }
const hostOf = async (cookie, label) => { const t = (await newToken(cookie, label)).body, s = newSigner(), r = await register(s, t.token); return { ...r, s, t }; };

// ---- the account's keys
const K = newSigner(), kid = idOf(K.pub);
{
  const r = await letIn(K, ca), list = await (await site("/api/relay/v1/keys", { headers: { cookie: ca } })).json(), toks = await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json();
  ok(r.status === 200 && r.body.id === kid && list.keys?.length === 1 && list.keys[0].id === kid && list.keys[0].label === "sagebrush" && toks.tokens.length === 0, "a key the person let in: in the account's list of keys, and not of tokens", [r, list, toks]);
  ok((await letIn(newSigner(), "")).status === 401 && (await letIn(newSigner(), ca, { headers: { origin: "https://evil.test" } })).status === 403 && (await letIn(newSigner(), cn)).status === 403 && (await letIn(newSigner(), ca, { label: "a\nb" })).status === 400, "signed out, from another site, an account without the relay, a label that isn't one: refused");
  const x = newSigner();
  ok((await letIn(x, ca, { by: newSigner() })).status === 400 && (await letIn(x, ca, { origin: "wss://other.example" })).status === 400 && (await letIn(x, ca, { signed: 5 })).status === 400, "without the key's own word for this site and this time: refused");
  ok((await letIn(x, ca, { until: Date.now() - 1000 })).status === 410 && (await letIn(x, ca, { until: Date.now() + 2 * 3_600_000 })).status === 410, "an old word, or one for far too long: refused");
  const other = await letIn(K, cb), again = await letIn(K, ca, { label: "renamed" }), rows = await db.prepare("SELECT account_id, label FROM relay_tokens WHERE id = ?1").bind(`rk${kid}`).all();
  ok(other.status === 409 && other.body.error === "taken" && again.status === 200 && rows.results.length === 1 && rows.results[0].account_id === A && rows.results[0].label === "renamed", "a key is one account's: another can't take it, and its own may say it again", [other, again, rows.results]);
  const meant = newSigner(), no = [await letIn(meant, cb, { account: A }), await letIn(meant, cb, { account: undefined })], none = await db.prepare("SELECT id FROM relay_tokens WHERE id = ?1").bind(`rk${idOf(meant.pub)}`).all();
  ok(no.every((y) => y.status === 409 && y.body.error === "other account") && !none.results.length && list.account === A, "a page that means one account, where another signed in since: the key isn't let in for that one, and the list says whose it is", [no, none.results, list]);
  const all = await Promise.all(Array.from({ length: 18 }, () => letIn(newSigner(), cb)));
  ok(all.filter((y) => y.status === 200).length === 16 && all.filter((y) => y.body.error === "full").length === 2 && (await newToken(cb)).status === 200, "sixteen an account, and they take none of its tokens' room", all.map((y) => y.status));
}
const H = await hostOf(ca, "host A"), HB = await hostOf(cb, "host B");
// ---- a client by its key
{
  const p = await open(K, H);
  ok(p.d.ch?.t === "challenge" && p.d.ch.origin === ORIGIN && /^[A-Za-z0-9_-]{32}$/.test(p.d.ch.nonce) && p.first === "hello through it", "by its key: it signs what the relay asks, and is through to a host of its account", [p.d.ch, p.first]);
  p.d.leg.close(); await sleep(50);
  const X = newSigner();
  ok((await wrong(await byKey(X, H.id, { says: K }), 4401)) && (await wrong(await byKey(K, H.id, { host: HB.id }), 4401)) && (await wrong(await byKey(K, H.id, { nonce: p.d.ch.nonce }), 4401)), "who only knows the key, a signature for another host, one from an earlier connection: 4401");
  ok(await wrong(await byKey(X, H.id), 4403), "a key nobody let in: 4403");
  const hash = (await db.prepare("SELECT hash FROM relay_tokens WHERE id = ?1").bind(`rk${kid}`).first()).hash;
  ok((await wrong(await connect(H.id, { token: hash }), 4403)) && (await wrong(await connect(H.id, { token: `rk${kid}` }), 4403)) && (await wrong({ leg: (await register(newSigner(), hash)).L }, 4403)), "what the table has of it is public, and lets nobody in as a token");
  ok(await wrong(await byKey(K, HB.id), 4403), "another account's host: 4403");
  const told = await H.L.json(200);
  ok(told === null, "…and none of those refused was ever said to a host", told);
}
// ---- a client by its token, that names its key beside it, as a host that reaches another does
{
  const { token } = (await newToken(ca, "host C")).body, C = newSigner(), key = b64u(C.pub), X = newSigner(), bin = (...b) => new Uint8Array(b);
  /** It says its key and its first messages at once, and signs when it's asked (o.more: what it sends in place of that) */
  const both = async (o = {}) => {
    const d = await dial(`/relay/v1/connect?host=${(o.to ?? H).id}`, o.headers ?? {});
    if (!d.leg) return d;
    d.leg.send(JSON.stringify({ t: "connect", token, key }));
    for (const m of o.early ?? [bin(1), bin(2)]) d.leg.send(m);
    d.ch = o.mute ? null : await d.leg.json();
    if (d.ch) d.leg.send(JSON.stringify({ t: "connect", token, key, sig: C.sign(reachText(ORIGIN, (o.to ?? H).id, d.ch.nonce)), ...o.more?.(d.ch) }));
    return d;
  };
  const d = await both(), m = await H.L.json(2000), a = m?.t === "open" ? await accept(H.s, H.id, m.pipe) : {};
  d.leg.send(bin(3));
  const got = []; for (let i = 0; i < 3; i++) got.push((await a.leg?.next())?.[0]);
  a.leg?.send("back");
  ok(d.ch?.t === "challenge" && d.ch.origin === ORIGIN && got.join() === "1,2,3" && (await d.leg.next()) === "back", "with a token and its key: asked to sign, let in by the token (nobody let the key in), and what it said before it signed comes first and in order", [d.ch, m, got]);
  const bad = [
    await both({ more: (c) => ({ sig: X.sign(reachText(ORIGIN, H.id, c.nonce)) }) }),
    await both({ more: (c) => ({ key: b64u(X.pub), sig: X.sign(reachText(ORIGIN, H.id, c.nonce)) }) }),
    await both({ more: (c) => ({ key: undefined, pub: b64u(X.pub), sig: X.sign(reachText(ORIGIN, H.id, c.nonce)) }) }),
    await both({ more: (c) => ({ sig: C.sign(reachText("wss://other.example", H.id, c.nonce)) }) }),
    await both({ more: (c) => ({ sig: C.sign(reachText(ORIGIN, HB.id, c.nonce)) }) }),
    await both({ more: () => ({ sig: C.sign(reachText(ORIGIN, H.id, d.ch.nonce)) }) }),
    await both({ more: () => ({ sig: undefined }) }),
    await both({ more: (c) => ({ sig: C.sign(connectText(ORIGIN, H.id, c.nonce)) }) }),
    await both({ more: (c) => ({ sig: C.sign(registerText(ORIGIN, c.nonce)) }) }),
    await both({ more: () => ({ sig: C.sign(joinText(ORIGIN, Date.now() + 60_000)) }) }),
    await both({ more: () => ({ key: undefined, sig: undefined }) }),
  ];
  const codes = await Promise.all(bad.map((b) => b.leg.closedWith()));
  ok(codes.every((c) => c === 4401), "another's signature, another key than it named, another relay, another host, an earlier nonce, none, one for a connect, a registration or a join, and the token alone after a key was named: 4401", codes);
  const junk = await dial(`/relay/v1/connect?host=${H.id}`); junk.leg.send(JSON.stringify({ t: "connect", token, key: "x" }));
  ok(await wrong(junk, 4401), "a key that isn't one: 4401");
  ok((await wrong(await both({ more: () => ({ token: "x".repeat(40) }) }), 4403)) && (await wrong(await both({ more: () => ({ token: undefined }) }), 4403)) && (await wrong(await both({ to: HB }), 4403)), "a right signature with a wrong token, with none, or for another account's host: 4403");
  ok((await wrong(await both({ mute: true, early: [new Uint8Array(1000), new Uint8Array(100)] }), 4413)) && (await wrong(await both({ mute: true, early: Array.from({ length: 5 }, () => new Uint8Array(0)) }), 4413)), "more than a little before the signature: 4413");
  ok((await H.L.json(200)) === null, "…and the host was told of none of them");
  await letIn(C, ca);
  const swap = await dial(`/relay/v1/connect?host=${H.id}`); swap.leg.send(JSON.stringify({ t: "connect", pub: key }));
  swap.leg.send(JSON.stringify({ t: "connect", pub: key, sig: C.sign(reachText(ORIGIN, H.id, (await swap.leg.json())?.nonce)) }));
  ok(await wrong(swap, 4401), "a signature for a host's way in doesn't let the same key in as an agent outside's: 4401");
  const k = await open(C, H), t = await connect(H.id, { token }), m2 = await H.L.json(2000);
  ok(k.first === "hello through it" && m2?.t === "open" && (await t.leg.next(200)) === null, "the same key let in as an agent outside's comes in as one, and a client with the token alone is asked for nothing, as before", [k.first, m2]);
  await remove(idOf(C.pub), ca);
  ok((await k.d.leg.closedWith()) === 4403 && d.leg.closed === null, "…that key taken away ends what it admitted, not what the token did", [k.d.leg.closed, d.leg.closed]);
  const list = (await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json()).tokens, its = list.find((x) => x.label === "host C");
  await post("/api/relay/v1/tokens/revoke", { id: its?.id }, { cookie: ca });
  ok((await d.leg.closedWith()) === 4403 && (await wrong(await both(), 4403)), "the token revoked: what it admitted ends, and it doesn't come in again", d.leg.closed);
  t.leg.close();
}
// ---- a token is one host's, the first that registers with it
{
  const signs = { mangle: (m) => ({ ...m, signs: 1 }) }, tok = async (label, cookie = ca) => (await newToken(cookie, label)).body;
  const row = (t) => db.prepare("SELECT one_host, bound_host, signs FROM relay_tokens WHERE id = ?1").bind(t.id).first();
  const refused = async (r) => { const code = await r.L.closedWith(); return r.okMsg?.t === "refused" && r.okMsg.why === "other-host" && code === 4429; };
  /** A client with the token, that signs with s, or (s null) has the token alone */
  const reach = async (token, s, h, headers = {}) => {
    const d = await dial(`/relay/v1/connect?host=${h.id}`, headers);
    d.leg.send(JSON.stringify({ t: "connect", token, ...(s ? { key: b64u(s.pub) } : {}) }));
    if (s) { const ch = await d.leg.json(); d.leg.send(JSON.stringify({ t: "connect", token, key: b64u(s.pub), sig: s.sign(reachText(ORIGIN, h.id, ch?.nonce)) })); }
    return d;
  };
  const through = async (d, h) => { const m = await h.L.json(2000); if (m?.t !== "open") return false; const a = await accept(h.s, h.id, m.pipe); a.leg.send("hi"); return (await d.leg.next()) === "hi"; };
  const X = newSigner(), t = await tok("one host"), s1 = newSigner();
  ok((await row(t)).one_host === 1 && (await row(t)).bound_host === null, "a new token is for one host, and hasn't one yet");
  const c0 = await reach(t.token, null, H);
  ok(await through(c0, H), "…so far a terminal's token too: it opens a pipe by itself");
  c0.leg.close();
  const two = [s1, X], both = await Promise.all(two.map((s) => register(s, t.token, signs))), n = both.findIndex((r) => r.okMsg?.t === "ok"), S = two[n], O = two[1 - n];
  ok(both.filter((r) => r.okMsg?.t === "ok").length === 1 && (await refused(both[1 - n])) && (await row(t)).bound_host === idOf(S.pub), "two hosts at the same moment with a new token: one gets in, and it's that one's; the other is told why (4429)", both.map((r) => r.okMsg));
  const h1 = { ...both[n], s: S };
  ok((await refused(await register(O, t.token, signs))) && h1.L.closed === null, "the other again: refused, and the first stays");
  h1.L.close(); await sleep(100);
  await db.prepare("DELETE FROM relay_token_hosts WHERE token_id = ?1").bind(t.id).run();
  ok(await refused(await register(O, t.token, signs)), "…also with the first gone, and out of the token's list of hosts");
  const h2 = { ...(await register(S, t.token, signs)), s: S };
  ok(h2.okMsg?.t === "ok", "the same host after a restart: in", h2.okMsg);
  // (as a client)
  const good = await reach(t.token, S, H);
  ok(await through(good, H), "its host reaches another host of its person's, by its signature");
  ok((await wrong(await reach(t.token, O, H), 4403)) && (await wrong(await reach(t.token, null, H), 4403)) && (await H.L.json(200)) === null, "another key's signature, or the token alone: 4403, and the host asked for isn't told");
  // (H's own token, that never said it signs)
  ok(await through(await reach(H.t.token, null, h2), h2), "…and the other reaches it, with a token of its own whose host never said that it signs");
  ok(await wrong(await reach(H.t.token, X, h2), 4403), "…that token with another host's signature: 4403");
  // (put back to a version that doesn't sign, and forward again)
  h2.L.close(); await sleep(50);
  const back = { ...(await register(S, t.token)), s: S };
  ok(back.okMsg?.t === "ok" && (await row(t)).signs !== null && (await wrong(await reach(t.token, null, H), 4403)), "put back to a version that doesn't sign: it registers, and reaches no other host; what it once said stays");
  back.L.close(); await sleep(50);
  const again = { ...(await register(S, t.token, signs)), s: S }, g2 = await reach(t.token, S, H);
  ok(again.okMsg?.t === "ok" && (await through(g2, H)), "…updated again: it reaches them again");
  // (revoked: both its ways end)
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, { cookie: ca });
  ok((await again.L.closedWith()) === 4403 && (await g2.leg.closedWith()) === 4403 && (await good.leg.closedWith()) === 4403 && (await wrong(await reach(t.token, S, H), 4403)), "revoked: its registration and the pipes it opened end, and it opens no other");
  const gone = await register(S, t.token, signs);
  ok(gone.okMsg === null && (await gone.L.closedWith()) === 4403, "…nor does it register: 4403");
  // (let in by the token alone before its host said that it signs: ended at once, long before anything is looked at again)
  {
    const v = await tok("signs later"), V = newSigner(), old = { ...(await register(V, v.token)), s: V };
    const there = await reach(v.token, null, H), in1 = await through(there, H), here = await reach(v.token, null, old), in2 = await through(here, old), own = await reach(v.token, V, H), in3 = await through(own, H);
    const other = await reach(H.t.token, null, old), in4 = await through(other, old);
    old.L.close(); await sleep(50);
    const t0 = Date.now(), up = await register(V, v.token, signs), codes = [await there.leg.closedWith(10_000), await here.leg.closedWith(10_000)], ms = Date.now() - t0;
    ok(in1 && in2 && in3 && in4 && up.okMsg?.t === "ok" && codes.join() === "4403,4403" && ms < 10_000, "a host first says that it signs: the pipes its token alone opened end at once, to another host and to itself", [in1, in2, in3, in4, codes, ms]);
    await sleep(100);
    ok(own.leg.closed === null && other.leg.closed === null, "…and the one it signed for stays, as does another token's", [own.leg.closed, other.leg.closed]);
    for (const l of [own.leg, other.leg, up.L]) l.close();
  }
  // (…and one whose host couldn't be told: as it's looked at again)
  const u = await tok("later"), U = newSigner(), first = await register(U, u.token), quick = { "x-test-limits": JSON.stringify({ recheckMs: 600 }) }, bare = await reach(u.token, null, H, quick), was = await through(bare, H);
  const place = await db.prepare("SELECT token_id, host, account_id FROM relay_token_hosts WHERE host = ?1").bind(H.id).first();
  await db.prepare("DELETE FROM relay_token_hosts WHERE host = ?1").bind(H.id).run();
  first.L.close(); await sleep(50);
  const now = await register(U, u.token, signs);
  // (looked at again by the alarm where the site isn't self-hosted)
  ok(first.okMsg?.t === "ok" && was && now.okMsg?.t === "ok" && (await bare.leg.closedWith(15_000)) === 4403, "a pipe the token alone opened ends once its host has said that it signs", bare.leg.closed);
  await db.prepare("INSERT INTO relay_token_hosts (token_id, host, account_id) VALUES (?1, ?2, ?3)").bind(place.token_id, place.host, place.account_id).run();
  now.L.close();
  // (a token from before)
  const o = await tok("from before"); await db.prepare("UPDATE relay_tokens SET one_host = NULL WHERE id = ?1").bind(o.id).run();
  const P = newSigner(), Q = newSigner(), p = await register(P, o.token, signs), q = await register(Q, o.token, signs), r = await row(o), dd = await reach(o.token, null, H);
  ok(p.okMsg?.t === "ok" && q.okMsg?.t === "ok" && r.bound_host === null && r.signs === null && (await through(dd, H)) && (await through(await reach(o.token, X, H), H)), "a token from before: any host of its person's, and by itself, as ever", r);
  dd.leg.close(); p.L.close(); q.L.close();
  const list = (await (await site("/api/relay/v1/tokens", { headers: { cookie: ca } })).json()).tokens;
  ok(list.find((x) => x.id === o.id)?.one_host === null && list.find((x) => x.id === u.id)?.one_host === 1 && list.find((x) => x.id === u.id)?.bound_host === idOf(U.pub), "the person's list says which is which");
}
// ---- those that stand there and prove nothing
{
  const h = await hostOf(ca, "host A2"), ip = { "x-test-limits": JSON.stringify({ registerMs: 1500, connectsPendingPerIp: 3 }) }, l = [];
  for (let i = 0; i < 4; i++) l.push(await byKey(newSigner(), h.id, { mute: true, headers: ip }));
  ok(l.slice(0, 3).every((d) => d.ch?.t === "challenge") && l[3].status === 429, "so many from one address may be asked to sign at once", l.map((d) => d.status));
  ok((await l[0].leg.closedWith(15_000)) === 4408, "…and not for long: 4408", l[0].leg.closed);
  h.L.close();
}
// ---- its registration, and its person's page
{
  const r = await register(K, undefined), d = await connect(r.id, { cookie: ca }), m = await r.L.json(), a = m?.t === "open" ? await accept(K, r.id, m.pipe) : {};
  a.leg?.send("it's me");
  ok(r.okMsg?.t === "ok" && (await d.leg.next()) === "it's me", "it registers with its key alone, and its person's page reaches it", [r.okMsg, m]);
  ok(await wrong(await connect(r.id, { cookie: cb }), 4403), "…and nobody else's does");
  const none = await register(newSigner(), undefined);
  ok(none.okMsg === null && (await none.L.closedWith()) === 4403, "a key nobody let in doesn't register");
  r.L.close(); d.leg.close();
}
// ---- its end
{
  const c2 = await session(A), K2 = newSigner(), id = idOf(K2.pub); OF.set(c2, A); await letIn(K2, c2);
  const p = await open(K2, H), q = await open(K, H);
  await post("/auth/logout", {}, { cookie: c2 }); await sleep(100);
  p.a.leg.send("still"); ok((await site("/api/relay/v1/keys", { headers: { cookie: c2 } })).status === 401 && (await p.d.leg.next()) === "still", "its person signs out where they let it in: it stays");
  p.d.leg.close(); await sleep(50); const p2 = await open(K2, H); ok(p2.first === "hello through it", "…and comes again");
  ok((await remove(id, cb)).status === 200 && p2.d.leg.closed === null && (await remove("x", ca)).status === 400, "another account can't take it away");
  const reg = await register(K2, undefined);
  ok((await remove(id, ca)).status === 200 && (await p2.d.leg.closedWith()) === 4403 && (await reg.L.closedWith()) === 4403, "taken away: what it has open ends at once, with 4403", [p2.d.leg.closed, reg.L.closed]);
  q.a.leg.send("me too"); ok((await q.d.leg.next()) === "me too" && H.L.closed === null, "…and no other agent's, nor the host's");
  ok((await wrong(await byKey(K2, H.id), 4403)) && (await remove(id, ca)).status === 200 && !(await db.prepare("SELECT 1 FROM relay_token_hosts WHERE token_id = ?1").bind(`rk${id}`).first()), "…it doesn't come in again, and nothing of it is left");
  const K3 = newSigner(), id3 = idOf(K3.pub), res = [];
  for (const when of ["first", "second"]) { await letIn(K3, ca); res.push(await wrong(await byKey(K3, H.id, { headers: { "x-test-revoke-client": `${when} rk${id3}` } }), 4403)); await remove(id3, ca); }
  ok(res.every(Boolean), "taken away while it's being let in: refused", res);
  { // (a host the key registers while it's being taken away: its row comes just as the key's goes)
    await letIn(K3, ca); const reg3 = await register(K3, undefined), row = "token_id = 'rk" + id3 + "'", [had] = (await db.prepare(`SELECT host, account_id FROM relay_token_hosts WHERE ${row}`).all()).results;
    await db.prepare(`DELETE FROM relay_token_hosts WHERE ${row}`).run();
    await db.prepare(`CREATE TRIGGER late AFTER DELETE ON relay_tokens WHEN OLD.id = 'rk${id3}' BEGIN INSERT INTO relay_token_hosts (token_id, host, account_id) VALUES (OLD.id, '${had.host}', '${had.account_id}'); END`).run();
    await remove(id3, ca); await db.prepare("DROP TRIGGER late").run();
    ok((await reg3.L.closedWith()) === 4403 && !(await db.prepare(`SELECT 1 FROM relay_token_hosts WHERE ${row}`).first()), "…a host it registers just then is ended too", reg3.L.closed);
    await letIn(K3, ca); const reg4 = await register(K3, undefined);
    await db.prepare("DELETE FROM relay_tokens WHERE id = ?1").bind(`rk${id3}`).run();
    ok((await remove(id3, ca)).status === 200 && (await reg4.L.closedWith()) === 4403, "…and one whose end stopped halfway, as it's asked for again", reg4.L.closed);
  }
  { // A key used only by a client never has a registration row of its own.
    const client = newSigner(), cid = idOf(client.pub);
    await letIn(client, ca);
    const pipe = await open(client, H);
    await db.prepare("DELETE FROM relay_tokens WHERE id = ?1").bind(`rk${cid}`).run();
    const retry = await remove(cid, ca);
    const closed = await Promise.all([pipe.d.leg.closedWith(), pipe.a.leg.closedWith()]);
    ok(pipe.first === "hello through it" && retry.ok && closed.every(code => code === 4403) && H.L.closed === null && q.d.leg.closed === null,
      "retrying removal of a client-only key closes both ends at once and leaves other pipes alone", closed);
  }
  await letIn(K3, ca); const p3 = await open(K3, H, { headers: { "x-test-limits": JSON.stringify({ recheckMs: 600 }) } });
  await db.prepare("DELETE FROM relay_tokens WHERE id = ?1").bind(`rk${id3}`).run();
  ok(p3.first && (await p3.d.leg.closedWith(15_000)) === 4403, "…and where nobody told this host's object: it looks for itself", p3.d.leg.closed);
  await site(`/__disable?account=${A}`);
  ok((await q.d.leg.closedWith()) === 4403, "its person's account is closed: so is its way in", q.d.leg.closed);
  await dispatch(mf, `${SITE}/__purge?account=${B}`);
  ok(!(await db.prepare("SELECT 1 FROM relay_tokens WHERE account_id = ?1").bind(B).first()), "an account's deletion takes its keys too");
}

clearTimeout(watchdog);
await mf.dispose();
console.log(failures ? `hostrelay-keys: ${failures} of ${count} failed` : `hostrelay-keys: all ${count} passed`);
process.exit(failures ? 1 : 0);
