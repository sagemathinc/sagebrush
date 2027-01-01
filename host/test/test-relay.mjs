// The relay (host/src/relay/): registration by an Ed25519 challenge bound to the relay's own origin and a fresh nonce
// (replays at another relay, or later, refused), one live registration per id, admission, pipes, the limits against
// denial of service, and what it logs (never a payload, a token or an address).
//   bun host/test/test-relay.mjs
// ci: checks.1 order=57 runner=bun
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, utimesSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { openAdmission, tokenHash, tokensAdmission, TOKENS } from "../src/relay/admission.ts";
import { dialHost } from "../src/link/dialhost.ts";
import { respond } from "../src/link/channel.mjs";
import { makeNoise } from "../../web/workspace/fleet/channel/noise-core.mjs";
import { nobleCrypto } from "../../web/workspace/fleet/channel/crypto-noble.mjs";
import { loadKeys } from "../src/link/keys.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u, connectText, idOf, joinText, reachText, registerText, relayOrigin, unb64u, UNSIGNED_BYTES, UNSIGNED_FRAMES, verifySig } from "../src/relay/wire.ts";
import { writeState } from "../src/state-file.ts";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { acceptRaw, connectRaw, newSigner, registerRaw, sleep, sock, watchdog } from "./relay-kit.mjs";

const c0 = check("relay");
const ok = watchdog(c0.ok), done = c0.done;
const home = tempHome();
const lines = [], meters = [];
const relays = [];
const relay = (o = {}) => { const r = startRelay({ origin: "ws://placeholder", port: 0, admit: openAdmission, log: (l) => lines.push(l), meter: (e) => meters.push(e), ...o }); relays.push(r); return r; };
const at = (r) => r.url;

// ---- ids and origins
{
  // (the prototype's id, so a host keeps its id (and its pairing links) across the landing)
  const proto = (b) => { const A = "abcdefghijklmnopqrstuvwxyz234567"; let bits = 0, v = 0, out = ""; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += A[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += A[(v << (5 - bits)) & 31]; return out; };
  const pub = newSigner().pub;
  ok(idOf(pub) === proto(createHash("sha256").update("sb-relay/1 id ").update(pub).digest()).slice(0, 26), "a host's relay id is the prototype's");
  ok(relayOrigin("https://Relay.Example:443/sb-relay") === "wss://relay.example" && relayOrigin("ws://127.0.0.1:80/x") === "ws://127.0.0.1" && relayOrigin("wss://r.example:8443") === "wss://r.example:8443", "a relay's origin: ws or wss, lower case, no default port, no path");
  let e = null; try { relayOrigin("ftp://x"); } catch (x) { e = x; } ok(e, "an origin that isn't ws, wss, http or https is refused");
  const s = newSigner();
  ok(verifySig(s.pub, "a", s.sign("a")) && !verifySig(s.pub, "b", s.sign("a")), "a signature checks only for its own text");
  const small = new Uint8Array(32); small[0] = 1; // (the identity point: small order)
  // (the forgery a small-order key allows: R the identity, S zero, valid for any text under a permissive check)
  const forged = new Uint8Array(64); forged[0] = 1;
  ok(!verifySig(small, "any text", b64u(forged)) && !verifySig(new Uint8Array(32), "any text", b64u(forged)), "a small-order public key's forgery is refused (strict RFC 8032 checks, and small-order keys refused outright)");
  ok(!verifySig(s.pub, "a", s.sign("a") + "A") && !verifySig(s.pub, "a", 7), "a malformed signature: false, no throw");
  ok(unb64u("AA", 1)?.length === 1 && unb64u("AB", 1) === null, "base64url must be canonical");
}

// ---- registration: bound to the origin and a fresh nonce
const A = relay();
const B = relay({ origin: "ws://relay-b.example" });
{
  const s = newSigner();
  const r = await registerRaw(at(A), s);
  ok(r.ch?.t === "challenge" && /^[A-Za-z0-9_-]{32}$/.test(r.ch.nonce) && r.ch.origin === "ws://placeholder", "the challenge: a fresh nonce and the relay's origin", r.ch);
  ok(r.ok?.t === "ok" && r.ok.id === idOf(s.pub) && A.has(idOf(s.pub)), "a registration signed for this relay's origin and nonce: registered under the key's id", r.ok);
  const r2 = await registerRaw(at(A), newSigner(), { origin: "ws://placeholder" });
  ok(r2.ok?.t === "ok", "(a second host registers too)");
  r.c.close(); r2.c.close();

  // (replay later: a registration captured from one connection, sent on another)
  const s2 = newSigner();
  const first = await registerRaw(at(A), s2);
  const replay = await registerRaw(at(A), s2, { mangle: () => first.msg });
  ok(first.ok?.t === "ok" && replay.ok === null && (await replay.c.closed).code === 4401, "a registration replayed on a later connection (its old nonce): refused, 4401", replay.c.closeInfo);
  ok(first.c.closeInfo === null && A.has(idOf(s2.pub)), "…and the live registration is untouched");
  first.c.close();

  // (replay at another relay: a relay A' the host dialed passes B's nonce through; the host signs for A's origin)
  const s3 = newSigner();
  const cross = await registerRaw(at(B), s3, { origin: A.origin });
  ok(cross.ok === null && (await cross.c.closed).code === 4401 && !B.has(idOf(s3.pub)), "a signature for another relay's origin, over this relay's own nonce: refused, 4401", cross.c.closeInfo);
  const own = await registerRaw(at(B), s3);
  ok(own.ok?.t === "ok" && own.ch.origin === "ws://relay-b.example", "the same key signing for this relay's origin: registered");
  own.c.close();
  const nosig = await registerRaw(at(A), newSigner(), { mangle: (m) => { const b = Buffer.from(m.sig, "base64url"); b[10] ^= 1; return { ...m, sig: b.toString("base64url") }; } });
  ok((await nosig.c.closed).code === 4401, "a bad signature: 4401");
  const other = newSigner();
  const swapped = await registerRaw(at(A), newSigner(), { mangle: (m) => ({ ...m, pub: b64u(other.pub) }) });
  ok((await swapped.c.closed).code === 4401 && !A.has(idOf(other.pub)), "another key's public key with this signature: 4401, and that id isn't registered");
}
{
  // (?host=: the id the host names, as the hosted relay routes by; here optional, and checked when given)
  const s = newSigner();
  const named = await registerRaw(at(A), s, { want: true });
  ok(named.ok?.t === "ok" && named.ok.id === idOf(s.pub), "a registration naming its own id (?host=): registered");
  named.c.close();
  const s2 = newSigner();
  const misnamed = await registerRaw(at(A), s2, { want: idOf(newSigner().pub) });
  ok(misnamed.ok === null && (await misnamed.c.closed).code === 4401 && !A.has(idOf(s2.pub)), "a registration naming another id than its key's: 4401, not registered", misnamed.c.closeInfo);
  const r404 = await fetch(`${at(A).replace(/^ws/, "http")}/v1/host?host=NOT-AN-ID`);
  ok(r404.status === 404, "a ?host= that isn't an id: 404", r404.status);
}
{
  const slow = relay({ limits: { registerMs: 300 } });
  const c = sock(`${at(slow)}/v1/host`);
  await c.json();
  ok((await c.closed).code === 4408, "a host that doesn't register in time: 4408");
  const s = newSigner();
  const c2 = sock(`${at(slow)}/v1/host`);
  const ch = await c2.json();
  await sleep(400);
  c2.send(JSON.stringify({ t: "register", pub: b64u(s.pub), sig: s.sign(registerText(ch.origin, ch.nonce)), token: "t".repeat(32) }));
  ok((await c2.closed).code === 4408 && !slow.has(idOf(s.pub)), "a registration signed in time but sent after the deadline: refused");
}

// ---- one live registration per id
{
  const s = newSigner(), id = idOf(s.pub);
  const one = await registerRaw(at(A), s);
  const two = await registerRaw(at(A), s);
  ok(two.ok?.t === "ok" && (await one.c.closed).code === 4409, "a second registration (proved again) replaces the first, which is closed with 4409", one.c.closeInfo);
  const client = connectRaw(at(A), id);
  const open = await two.c.json();
  ok(open?.t === "open" && (await one.c.next(200)) === null, "a client's pipe goes to the newer registration only");
  const hostSide = await acceptRaw(at(A), s, id, open.pipe, A.origin);
  await sleep(50);
  client.send(new Uint8Array([1, 2, 3]));
  const got = await hostSide.next();
  ok(got instanceof Uint8Array && got.join() === "1,2,3", "bytes pass from the client to the host");
  hostSide.send(new Uint8Array([9]));
  ok((await client.next())?.join() === "9", "…and back");
  hostSide.close(4000);
  ok((await client.closed).code === 4000, "one side closing closes the other, with its 4xxx code");
  await until(() => meters.some((m) => m.id === id), 2000);
  const m = meters.find((x) => x.id === id);
  ok(m && m.up === 3 && m.down === 1 && m.account === "open" && Object.keys(m).sort().join() === "account,closedAt,down,id,openedAt,up", "the pipe is metered: its account, its bytes each way, its times, nothing else", m);
  two.c.close();
  await until(() => !A.has(id), 2000);
  const gone = connectRaw(at(A), id);
  ok((await gone.closed).code === 4404, "a host not connected: 4404");
}

// ---- accepting a pipe
{
  const s = newSigner(), id = idOf(s.pub);
  const h = await registerRaw(at(A), s);
  const c1 = connectRaw(at(A), id);
  const o1 = await h.c.json();
  const bad = await acceptRaw(at(A), newSigner(), id, o1.pipe, A.origin);
  ok((await bad.closed).code === 4401, "an accept signed by another key: 4401");
  const wrongOrigin = await acceptRaw(at(A), s, id, o1.pipe, "ws://elsewhere.example");
  ok((await wrongOrigin.closed).code === 4401, "an accept signed for another relay's origin: 4401");
  const wrongName = await acceptRaw(at(A), s, id, o1.pipe, A.origin, idOf(newSigner().pub));
  ok((await wrongName.closed).code === 4401, "an accept whose URL names another host id (&host=): 4401, even signed right");
  const good = await acceptRaw(at(A), s, id, o1.pipe, A.origin, id);
  await sleep(50);
  ok(good.closeInfo === null && c1.closeInfo === null, "the host's own accept, after those: the pipe is taken");
  const again = await acceptRaw(at(A), s, id, o1.pipe, A.origin);
  ok((await again.closed).code === 4401, "a pipe already taken can't be accepted again");
  // (another registered host, signing with its own key and naming its own id, can't take this host's pipe)
  const c2 = connectRaw(at(A), id);
  const o2 = await h.c.json();
  const thief = newSigner();
  const th = await registerRaw(at(A), thief);
  const stolen = await acceptRaw(at(A), thief, idOf(thief.pub), o2.pipe, A.origin);
  ok((await stolen.closed).code === 4401 && c2.closeInfo === null, "another host's valid accept, for this host's pipe: 4401, and the client's pipe still waits for its own host");
  c2.close(); th.c.close();
  c1.close(); h.c.close();
}

// ---- admission
{
  const toks = join(home, "tokens.json");
  writeState(toks, TOKENS, { tokens: [{ sha256: tokenHash("good-token-0123456789"), account: "acct-1" }] });
  // (an observing admission: what each register and connect really carried)
  const seen = [], gate = tokensAdmission(toks);
  const G = relay({ admit: (a) => { seen.push(a); return gate(a); } });
  const none = await registerRaw(at(G), newSigner(), { token: undefined });
  ok((await none.c.closed).code === 4403 && seen.length === 1 && seen[0].role === "host" && seen[0].token === undefined && !("token" in none.msg), "no token (the field absent): not admitted, 4403", seen);
  const wrong = await registerRaw(at(G), newSigner(), { token: "wrong-token-0123456789" });
  ok((await wrong.c.closed).code === 4403, "a token not on the list: 4403");
  const s = newSigner();
  const yes = await registerRaw(at(G), s, { token: "good-token-0123456789" });
  ok(yes.ok?.t === "ok", "a token on the list: admitted");
  const cl = connectRaw(at(G), idOf(s.pub), "good-token-0123456789");
  const o = await yes.c.json();
  const hs = await acceptRaw(at(G), s, idOf(s.pub), o.pipe, G.origin);
  await sleep(30); cl.close(); await hs.closed;
  await until(() => meters.some((m) => m.id === idOf(s.pub)), 2000);
  ok(meters.find((m) => m.id === idOf(s.pub))?.account === "acct-1", "its pipes are metered to its account");
  writeState(toks, TOKENS, { tokens: [{ sha256: tokenHash("good-token-0123456789"), account: "acct-1" }, { sha256: tokenHash("short-token"), account: "acct-2" }] });
  const short = await registerRaw(at(G), newSigner(), { token: "short-token" });
  ok((await short.c.closed).code === 4403, "a token under 16 characters: refused, even if listed");
  // (clients are gated too: their connect's token, checked before any pipe opens, so the host hears nothing)
  for (const [tok, what] of [[undefined, "no token"], ["wrong-token-0123456789", "a token not on the list"]]) {
    const from = seen.length;
    const c = connectRaw(at(G), idOf(s.pub), tok);
    const code = (await c.closed).code, asked = seen.slice(from);
    ok(code === 4403 && (await yes.c.next(300)) === null && asked.length === 1 && asked[0].role === "client" && asked[0].token === tok, `a client with ${what}: refused (4403) before any pipe opens; the host is never told (the admission saw exactly that token: ${tok === undefined ? "none" : "a wrong one"})`, asked);
  }
  const unk = connectRaw(at(G), "a".repeat(26), "wrong-token-0123456789");
  ok((await unk.closed).code === 4403, "an unadmitted client can't learn whether a host is connected (4403, not 4404)");
  const notConnect = sock(`${at(G)}/v1/connect?host=${idOf(s.pub)}`);
  await notConnect.opened; notConnect.send(new Uint8Array(40));
  ok((await notConnect.closed).code === 4400 && (await yes.c.next(200)) === null, "a client whose first message isn't a connect: 4400, no pipe");
  writeState(toks, TOKENS, { tokens: [] });
  const revoked = await registerRaw(at(G), newSigner(), { token: "good-token-0123456789" });
  ok((await revoked.c.closed).code === 4403, "a token taken off the list: refused from then on, without a restart");
  yes.c.close();
  // (the list itself can't be read, though it was before: nobody is let in on what it said, nobody is refused for good)
  {
    const bad = join(home, "tokens-bad.json"), old = "old-token-0123456789", gone = "new-token-0123456789";
    writeState(bad, TOKENS, { tokens: [{ sha256: tokenHash(old), account: "acct-1" }] });
    const B = relay({ admit: tokensAdmission(bad) }), sb = newSigner(), held = await registerRaw(at(B), sb, { token: old });
    writeFileSync(bad, "{"); utimesSync(bad, 1, 1);
    const codes = await Promise.all([old, gone].flatMap((tok) => [registerRaw(at(B), newSigner(), { token: tok }).then((r) => r.c.closed), connectRaw(at(B), idOf(sb.pub), tok).closed]).map(async (c) => (await c).code));
    ok(held.ok?.t === "ok" && codes.every((c) => c === 4408), "a token list that can't be read now: hosts and clients, known before or not, are told to come again (4408)", codes);
    writeState(bad, TOKENS, { tokens: [{ sha256: tokenHash(gone), account: "acct-1" }] });
    ok((await registerRaw(at(B), newSigner(), { token: gone })).ok?.t === "ok", "…and once it's right, by what it says then");
    // (its permission withdrawn: neither its text nor when that was written is another; root reads any)
    if (process.getuid?.()) {
      chmodSync(bad, 0);
      const now = await Promise.all([registerRaw(at(B), newSigner(), { token: gone }).then((r) => r.c.closed), connectRaw(at(B), idOf(sb.pub), gone).closed]);
      ok(now.every((c) => c.code === 4408), "a token list this may no longer read: come again (4408), not what it said before", now.map((c) => c.code));
      chmodSync(bad, 0o600);
      ok((await registerRaw(at(B), newSigner(), { token: gone })).ok?.t === "ok", "…and once it may again, by the list");
    }
    held.c.close();
  }
  // (a check that fails says nothing about who asked: come again, never "not admitted", and what's there stays)
  let away = false;
  const Q = relay({ admit: () => { if (away) throw new Error("the list can't be read"); return { account: "acct-1" }; } });
  const sq = newSigner(), up = await registerRaw(at(Q), sq);
  away = true;
  const hq = await registerRaw(at(Q), newSigner()), cq = connectRaw(at(Q), idOf(sq.pub), "good-token-0123456789");
  ok(up.ok?.t === "ok" && hq.ok === null && (await hq.c.closed).code === 4408 && (await cq.closed).code === 4408 && !/not admitted/.test(`${hq.c.closeInfo.reason} ${cq.closeInfo.reason}`), "an admission check that fails: a host and a client are told to try again (4408), not that they aren't admitted", [hq.c.closeInfo, cq.closeInfo]);
  away = false;
  const cq2 = connectRaw(at(Q), idOf(sq.pub), "good-token-0123456789");
  ok((await up.c.json())?.t === "open" && up.c.closeInfo === null, "…the host registered before it still is, and is reached once the check works again");
  cq2.close(); up.c.close();
  const slowAdmit = relay({ admit: () => new Promise((r) => setTimeout(() => r({ account: "x" }), 600)), limits: { registerMs: 200 } });
  const sa = await registerRaw(at(slowAdmit), newSigner());
  ok((await sa.c.closed).code === 4408, "an admission check slower than the deadline: closed, never registered late");
  const mute = sock(`${at(slowAdmit)}/v1/connect?host=${"a".repeat(26)}`);
  ok((await mute.closed).code === 4408, "a client that doesn't say connect in time: 4408");
}

// ---- a client that names its key beside its token, as a host that reaches another does
{
  const asked = [];
  const R = relay({ admit: (a) => { asked.push(a); return a.token === "good-token-0123456789" ? { account: "acct-1" } : null; }, limits: { registerMs: 1500 } });
  const s = newSigner(), id = idOf(s.pub), h = await registerRaw(at(R), s, { token: "good-token-0123456789" }), K = newSigner(), key = b64u(K.pub), token = "good-token-0123456789";
  asked.length = 0;
  /** It says its key and its first messages at once, and signs when it's asked (o.sig: what it sends in place of that) */
  const byKey = async (o = {}) => {
    const c = sock(`${at(R)}/v1/connect?host=${id}`);
    await c.opened;
    c.send(JSON.stringify({ t: "connect", token, key }));
    for (const m of o.early ?? [new Uint8Array([1]), new Uint8Array([2])]) c.send(m);
    const ch = o.mute ? null : await c.json();
    if (ch) c.send(JSON.stringify({ t: "connect", token, key, sig: K.sign(reachText(R.origin, id, ch.nonce)), ...o.more?.(ch) }));
    return { c, ch };
  };
  const { c, ch } = await byKey(), o = await h.c.json(), hs = await acceptRaw(at(R), s, id, o?.pipe, R.origin);
  c.send(new Uint8Array([3]));
  const got = [await hs.next(), await hs.next(), await hs.next()].map((m) => m?.[0]);
  hs.send(new Uint8Array([9]));
  ok(ch?.t === "challenge" && ch.origin === R.origin && o?.t === "open" && got.join() === "1,2,3" && (await c.next())?.[0] === 9, "asked to sign, it's let in by its token, and what it said before it signed comes first and in order", { ch, o, got });
  ok(asked.length === 1 && asked[0].role === "client", "…and its token was looked at once, after the signature", asked);
  c.close(); await hs.closed;
  asked.length = 0;
  const other = newSigner(), bad = [
    await byKey({ more: (x) => ({ sig: other.sign(reachText(R.origin, id, x.nonce)) }) }),
    await byKey({ more: (x) => ({ key: b64u(other.pub), sig: other.sign(reachText(R.origin, id, x.nonce)) }) }),
    await byKey({ more: (x) => ({ sig: K.sign(reachText("wss://other.example", id, x.nonce)) }) }),
    await byKey({ more: (x) => ({ sig: K.sign(reachText(R.origin, idOf(other.pub), x.nonce)) }) }),
    await byKey({ more: () => ({ sig: K.sign(reachText(R.origin, id, ch.nonce)) }) }),
    await byKey({ more: () => ({ sig: undefined }) }),
    await byKey({ more: (x) => ({ sig: K.sign(connectText(R.origin, id, x.nonce)) }) }),
    await byKey({ more: (x) => ({ sig: K.sign(registerText(R.origin, x.nonce)) }) }),
    await byKey({ more: (x) => ({ sig: K.sign(joinText(R.origin, Date.now() + 60_000)) }) }),
    await byKey({ more: (x) => ({ key: undefined, sig: undefined }) }),
  ];
  const codes = await Promise.all(bad.map(async (b) => (await b.c.closed).code));
  ok(codes.every((x) => x === 4401) && !asked.length, "another's signature, another key than it named, another relay, another host, an earlier nonce, none, one for a connect, a registration or a join, and the token alone after a key was named: 4401, and no token looked at", { codes, asked });
  ok(R.stats().early === 0 && (await h.c.next(100)) === null, "…what they sent before is thrown away, and no pipe opened for it", R.stats());
  const junk = sock(`${at(R)}/v1/connect?host=${id}`); await junk.opened; junk.send(JSON.stringify({ t: "connect", token, key: "x" }));
  ok((await junk.closed).code === 4401, "a key that isn't one: 4401");
  const no = await byKey({ more: () => ({ token: "wrong-token-0123456789" }) });
  ok((await no.c.closed).code === 4403, "a right signature with a wrong token: 4403, as a key alone lets nobody in");
  const much = await byKey({ mute: true, early: [new Uint8Array(1000), new Uint8Array(100)] }), many = await byKey({ mute: true, early: Array.from({ length: 5 }, () => new Uint8Array(0)) });
  ok((await much.c.closed).code === 4413 && (await many.c.closed).code === 4413, "more than a little before the signature: 4413");
  // (what a real host sends before it has an answer, to a relay that never gives one)
  {
    const heard = [], srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (q, v) => (v.upgrade(q) ? undefined : new Response("no")), websocket: { message(_, m) { heard.push(typeof m === "string" ? "text" : m.byteLength); } } });
    const mine = loadKeys(join(home, "dial-a")), to = loadKeys(join(home, "dial-b"));
    const r = await dialHost({ relay: { url: `ws://127.0.0.1:${srv.port}`, token }, keys: mine, to: { id: to.id, key: b64u(to.noise.raw) }, onNote() {}, openMs: 500 });
    srv.stop(true);
    ok("failed" in r && heard.join() === "text,96" && 96 * 4 < UNSIGNED_BYTES && UNSIGNED_FRAMES >= 4, "a real host says its connect and one message of 96 bytes, and no more until it's answered: far less than is held", { heard, r });
  }
  // (each holds as much as it may; the bound in all is that times the connections)
  const idle = await Promise.all(Array.from({ length: 200 }, () => byKey({ mute: true, early: [new Uint8Array(1000)] })));
  const full = await until(() => R.stats().early === 200_000, 1000), ends = await Promise.all(idle.map(async (x) => (await x.c.closed).code));
  ok(full && ends.every((x) => x === 4408) && (await until(() => R.stats().early === 0 && R.stats().conns === 1, 2000)), "200 at once that never sign: each closed in time (4408), and nothing of what they sent is held any more", { full, ends: [...new Set(ends)], stats: R.stats() });
  ok((await h.c.next(200)) === null, "…and the host was told of none of them");
  const old = connectRaw(at(R), id, token, { pub: key });
  ok((await h.c.json())?.t === "open" && (await old.next(200)) === null, "a client that names no key is asked for nothing, as before");
  old.close(); h.c.close();
}

// ---- a real host as the caller (link/dialhost.ts), with relays of before and of now
{
  const noise = makeNoise(nobleCrypto), token = "good-token-0123456789", texts = [], real = loadKeys(join(home, "call-a")), to = loadKeys(join(home, "call-b")), key = b64u(real.signPub);
  const keys = { ...real, sign: (t) => { texts.push(t); return real.sign(t); } };
  /** the other host on its side of the pipe: the channel, and an answer to hello */
  const other = (send) => { let ch = null; return (m) => {
    if (!ch) { const r = respond(noise, { s: to.noise, hostId: to.id }, m); ch = r.channel; send(r.message); return; }
    const q = JSON.parse(ch.open(m)); for (const x of ch.seal(JSON.stringify({ jsonrpc: "2.0", id: q.id, result: { host: { id: to.id }, method: q.method } }))) send(x);
  }; };
  const call = (url, more = {}) => dialHost({ relay: { url, token }, keys, to: { id: to.id, key: b64u(to.noise.raw) }, onNote() {}, openMs: 2500, ...more });
  // (the self-hosted relay as it is now, and a host on it)
  const port = await freePort(), R = relay({ origin: `ws://127.0.0.1:${port}`, port, admit: (a) => (a.token === token ? { account: "acct-1" } : null) }), h = await registerRaw(at(R), { pub: to.signPub, sign: to.sign }, { token });
  const serve = async () => { const o = await h.c.json(), a = await acceptRaw(at(R), to, to.id, o.pipe, R.origin), f = other((m) => a.send(m)); for (let m; (m = await a.next(4000)); ) f(m); };
  void serve();
  const c = await call(at(R)), pong = await c.call?.("ping");
  ok(pong?.result?.method === "ping" && texts.length === 1 && texts[0].startsWith(`sb-relay/1 reach ${R.origin} ${to.id} `), "through a relay that asks: it signs once, for that relay and that host, and its calls are answered", { c, texts });
  c.close?.();
  // (a relay played here: o.ask, what it says after the connect; o.late, after the other host's first answer)
  const played = async (o, more) => {
    texts.length = 0;
    const got = [], srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (q, v) => (v.upgrade(q) ? undefined : new Response("no")), websocket: {
      open(ws) { ws.binaryType = "uint8array"; const f = other((m) => ws.send(m)); ws.data = { f: (m) => { f(m); if (o.late) { ws.send(o.late); o.late = null; } }, held: [], open: !o.ask }; },
      message(ws, m) {
        if (typeof m !== "string") { if (ws.data.open) ws.data.f(new Uint8Array(m)); else ws.data.held.push(new Uint8Array(m)); return; }
        const j = JSON.parse(m); got.push(j);
        if (o.ask && !j.sig) for (const x of o.ask) ws.send(x);
        if (o.ask && j.sig) { ws.data.open = true; for (const x of ws.data.held.splice(0)) ws.data.f(x); }
      } } });
    const url = `ws://127.0.0.1:${srv.port}`, t0 = performance.now(), r = await call(url, more), ms = performance.now() - t0;
    const res = { got, texts: [...texts], url, r, ms, ping: await r.call?.("ping") };
    r.close?.(); srv.stop(true);
    return res;
  };
  const N = "n".repeat(32), ch = (o = {}) => JSON.stringify({ t: "challenge", nonce: N, origin: "wss://x.example", ...o });
  const old = await played({});
  ok(old.ping?.result && !old.texts.length && old.got.length === 1 && old.got[0].token === token && old.got[0].key === key && old.got[0].pub === undefined && old.ms < 2000, "through a relay of before, that never asks: in by its token, at once, and nothing is signed; it doesn't come as an agent outside (pub)", old);
  const lies = await played({ ask: [ch({ origin: "wss://other.example" })] });
  ok(lies.texts.join() === `sb-relay/1 reach ${lies.url} ${to.id} ${N}` && verifySig(real.signPub, lies.texts[0], lies.got[1]?.sig) && lies.got[1].token === token && lies.got[1].key === key, "a relay that names another origin: signed for the one that was dialed", lies);
  const no = [];
  for (const o of [{ ask: [ch(), ch({ nonce: "m".repeat(32) })] }, { ask: [ch({ nonce: "a b" })] }, { ask: [ch({ nonce: 5 })] }, { ask: ["{}"] }, { ask: ["hello"] }, { late: ch() }]) { const x = await played(o); no.push([x.r.failed?.code ?? (x.ping?.closed?.code || "open"), x.texts.length]); }
  ok(no.map((x) => x.join()).join(" ") === "4400,1 4400,0 4400,0 4400,0 4400,0 4400,0", "a second challenge, a nonce that isn't one, other text, and a challenge once the other host was heard: the connection ends, and nothing more is signed", no);
  h.c.close();
}

// ---- limits
{
  const L = relay({ limits: { pipesPerId: 2 } });
  const s = newSigner(), id = idOf(s.pub);
  const h = await registerRaw(at(L), s);
  const p1 = connectRaw(at(L), id), p2 = connectRaw(at(L), id);
  await p1.opened; await p2.opened; await sleep(100);
  const p3 = connectRaw(at(L), id);
  ok((await p3.closed).code === 4429 && p1.closeInfo === null, "pipes per id: the one over the limit is closed with 4429");
  p1.close(); await p1.closed; await sleep(50);
  const p4 = connectRaw(at(L), id);
  await sleep(100);
  ok(p4.closeInfo === null, "a pipe that closed frees its place");
  for (const x of [p2, p4, h.c]) x.close();
}
{
  // (pipe opens per host id: a token bucket of 3, refilled at one a second)
  const L = relay({ limits: { pipeOpenBurst: 3, pipeOpensPerMinute: 60 } });
  const s = newSigner(), id = idOf(s.pub);
  const h = await registerRaw(at(L), s);
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) { const c = connectRaw(at(L), id); await h.c.json(); c.close(); await c.closed; }
  const fast = connectRaw(at(L), id);
  const fc = await fast.closed;
  ok(fc.code === 4430 && Date.now() - t0 < 900 && L.stats().pipes === 0, "pipes opened to one host faster than its bucket allows: refused with 4430, and no pipe opens", fc);
  ok((await h.c.next(100)) === null, "…the host never hears of it");
  const other = newSigner();
  const h2 = await registerRaw(at(L), other);
  const elsewhere = connectRaw(at(L), idOf(other.pub));
  ok((await h2.c.json())?.t === "open", "another host's bucket is its own");
  await sleep(1100);
  const later = connectRaw(at(L), id);
  ok((await h.c.json())?.t === "open", "a second later, one more is let through (the bucket refills)");
  for (const x of [later, elsewhere, h.c, h2.c]) x.close();
}
{
  const L = relay({ limits: { connsPerIp: 3 } });
  const held = [sock(`${at(L)}/v1/host`), sock(`${at(L)}/v1/host`), sock(`${at(L)}/v1/host`)];
  for (const x of held) await x.opened;
  const r = await fetch(`http://127.0.0.1:${L.port}/v1/host`);
  ok(r.status === 429 && L.stats().conns === 3, "connections per IP: the one over the limit is refused (HTTP 429) before it opens", r.status);
  held[0].close(); await held[0].closed; await sleep(50);
  const again = sock(`${at(L)}/v1/host`);
  ok(await again.opened, "a closed connection frees its place");
  for (const x of [...held, again]) x.close();
}
{
  const L = relay({ limits: { registrationsPerMinute: 3 } });
  for (let i = 0; i < 3; i++) { const c = sock(`${at(L)}/v1/host`); await c.opened; c.close(); await c.closed; }
  const r = await fetch(`http://127.0.0.1:${L.port}/v1/host`);
  ok(r.status === 429, "registrations per IP per minute: the one over the limit is refused (HTTP 429), even with the earlier ones closed", r.status);
}
{
  const L = relay({ limits: { maxFrame: 1000, heldBytes: 2000, acceptMs: 400, pipeIdleMs: 300 } });
  const s = newSigner(), id = idOf(s.pub);
  const h = await registerRaw(at(L), s);
  const big = connectRaw(at(L), id);
  await big.opened; await h.c.json();
  big.send(new Uint8Array(1001));
  ok((await big.closed).code === 1009, "a frame over the size limit: closed (1009)", big.closeInfo);
  const greedy = connectRaw(at(L), id);
  await greedy.opened; await h.c.json();
  for (let i = 0; i < 3; i++) greedy.send(new Uint8Array(900));
  ok((await greedy.closed).code === 4413, "more than the held bytes before the host accepts: 4413 (memory per waiting pipe)", greedy.closeInfo);
  const waiting = connectRaw(at(L), id);
  await h.c.json();
  ok((await waiting.closed).code === 4408, "a host that doesn't accept in time: 4408");
  const quiet = connectRaw(at(L), id);
  const o = await h.c.json();
  const hs = await acceptRaw(at(L), s, id, o.pipe, L.origin);
  const t0 = Date.now();
  const [qc, hc] = await Promise.all([quiet.closed, hs.closed]);
  ok(qc.code === 4408 && hc.code === 4408 && Date.now() - t0 < 3000, "a pipe idle past the limit: both sides closed, 4408", [qc, hc]);
  h.c.close();
}
{
  // (memory per open pipe: a client that stops reading; the host keeps sending; the relay closes the pipe once
  //  bufferedBytes wait for that client, rather than holding them)
  const L = relay({ limits: { bufferedBytes: 64 << 10 } });
  const s = newSigner(), id = idOf(s.pub);
  const h = await registerRaw(at(L), s);
  const raw = connect(L.port, "127.0.0.1");
  await new Promise((r) => raw.on("connect", r));
  raw.write(`GET /v1/connect?host=${id} HTTP/1.1\r\nHost: 127.0.0.1:${L.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  await new Promise((r) => raw.once("data", r));
  // (its connect: one masked text frame, as a client sends)
  const body = Buffer.from(JSON.stringify({ t: "connect", token: "c".repeat(32) })), mask = Buffer.from([1, 2, 3, 4]);
  raw.write(Buffer.concat([Buffer.from([0x81, 0x80 | body.length]), mask, Buffer.from(body.map((b, i) => b ^ mask[i % 4]))]));
  raw.pause();
  const o = await h.c.json();
  const hs = await acceptRaw(at(L), s, id, o.pipe, L.origin);
  await sleep(50);
  const chunk = new Uint8Array(60_000);
  let sent = 0;
  for (; sent < 256 << 20 && !hs.closeInfo; sent += chunk.length) { hs.send(chunk); if (hs.ws.bufferedAmount > 4 << 20) await sleep(5); if (sent % (6 << 20) < chunk.length) await sleep(1); }
  const c = await Promise.race([hs.closed, sleep(5000).then(() => null)]);
  ok(c?.code === 4413 && L.stats().pipes === 0, "a reader that stopped reading: the pipe is closed (4413) and freed, not buffered without end", { c, sent, stats: L.stats() });
  raw.destroy(); h.c.close();
}

// ---- two computers with one host's key: the one that's there stays, while it answers
{
  const T = relay({ limits: { thereMs: 600 } }), s = newSigner(), id = idOf(s.pub);
  const run = (n) => ({ mangle: (m) => ({ ...m, ...(n ? { run: n.repeat(22) } : {}) }) });
  /** a registered host that answers "there" (or not) and notes what else it hears */
  const answers = (h, yes = true) => { const got = []; (async () => { for (let m; (m = await h.c.json(20_000)); ) { got.push(m); if (m.t === "there" && yes) h.c.send(JSON.stringify({ t: "here", q: m.q })); } })(); return got; };
  const a = await registerRaw(at(T), s, run("a")), heard = answers(a);
  const t0 = Date.now(), b = await registerRaw(at(T), s, run("b"));
  ok(b.ok === null && (await b.c.closed).code === 4410 && b.c.closeInfo.reason === "another computer is running as this host" && a.c.closeInfo === null && T.has(id) && heard.length === 1 && Date.now() - t0 < 500, "a second computer, while the first answers: kept out at once (4410), and the first stays", [b.c.closeInfo, heard]);
  const a2 = await registerRaw(at(T), s, run("a"));
  ok(a2.ok?.t === "ok" && (await a.c.closed).code === 4409 && heard.length === 1, "the same run again, as after a lost line: it replaces the first at once, nobody asked", a.c.closeInfo);
  // (the one that's there says nothing: a computer asleep, or a line nobody ended)
  const t1 = Date.now(), c = await registerRaw(at(T), s, run("c"));
  ok(c.ok?.t === "ok" && (await a2.c.closed).code === 4409 && Date.now() - t1 >= 550, "one that doesn't answer in time: the new one takes its place", { ms: Date.now() - t1, was: a2.c.closeInfo });
  // (it goes while it's asked, as a host that stops does)
  const p = registerRaw(at(T), s, run("d")), q = await c.c.json(), t2 = Date.now();
  c.c.close();
  const d = await p;
  ok(q?.t === "there" && d.ok?.t === "ok" && Date.now() - t2 < 400, "one that goes when it's asked: the new one is in at once", { q, ms: Date.now() - t2 });
  // (somebody else's word for it counts for nothing)
  const other = await registerRaw(at(T), newSigner(), run("x")), p2 = registerRaw(at(T), s, run("e")), q2 = await d.c.json();
  other.c.send(JSON.stringify({ t: "here", q: q2.q })); d.c.send(JSON.stringify({ t: "here", q: "wrong" }));
  const e = await p2;
  ok(e.ok?.t === "ok" && (await d.c.closed).code === 4409, "another host's answer, or one to another question, isn't its own", e.ok);
  // (two at the same moment, and the first silent: one of them is in, and the other is told of it)
  const both = await Promise.all([registerRaw(at(T), s, run("f")), registerRaw(at(T), s, run("g"))].map((x) => x.then((h) => { answers(h); return h; })));
  await sleep(100);
  const ins = both.filter((h) => h.ok?.t === "ok");
  ok(ins.length === 1 && both.find((h) => h !== ins[0]).c.closeInfo?.code === 4410 && ins[0].c.closeInfo === null, "two at once in place of a silent one: one is in, the other is kept out", both.map((h) => [h.ok, h.c.closeInfo]));
  // (a host from before runs were named, on either side: the newest wins, as ever)
  const old = await registerRaw(at(T), s), heardOld = answers(old), next = await registerRaw(at(T), s, run("h"));
  ok(old.ok?.t === "ok" && next.ok?.t === "ok" && (await old.c.closed).code === 4409 && !heardOld.length, "an older host on either side: the newest wins, and nobody is asked", [old.ok, next.ok]);
  // (…also while a second computer waits: the older host came after it)
  const silent = await registerRaw(at(T), s, run("i")), waits = registerRaw(at(T), s, run("j"));
  await silent.c.json();
  const late = await registerRaw(at(T), s), w = await waits;
  ok(late.ok?.t === "ok" && w.ok === null && (await w.c.closed).code === 4409 && (await silent.c.closed).code === 4409 && late.c.closeInfo === null && T.has(id), "an older host that comes while a second computer waits: it's the newest, and stays", [late.ok, w.c.closeInfo, late.c.closeInfo]);
  // (a restarted host whose first line broke while the silent one was asked, unseen here: it dials again, and that later line is the one that's alive)
  const dead = registerRaw(at(T), s, run("k"));
  await late.c.closed; // (nobody asks one without a run: the first line is in)
  const gone = await dead, third = registerRaw(at(T), s, run("l"));
  await gone.c.json();
  await sleep(150);
  const again = await registerRaw(at(T), s, run("l")), one = await third;
  ok(again.ok?.t === "ok" && again.c.closeInfo === null && (await one.c.closed).code === 4409 && T.has(id), "the same run twice while a silent one is asked: the line opened later stays", [one.ok, one.c.closeInfo, again.ok, again.c.closeInfo]);
  const odd = await registerRaw(at(T), s, { mangle: (m) => ({ ...m, run: { a: 1 } }) });
  ok(odd.ok?.t === "ok", "a run that isn't one counts as none");
  odd.c.close(); other.c.close();
}

// ---- a token taken out of the list ends what it has open
{
  const file = join(home, "ends.json"), T1 = "a".repeat(40), T2 = "b".repeat(40), T3 = "c".repeat(40);
  const list = (...t) => writeState(file, TOKENS, { tokens: t.map((x) => ({ sha256: tokenHash(x), account: "me" })) });
  list(T1, T2, T3);
  const R = relay({ admit: tokensAdmission(file) }), s1 = newSigner(), s2 = newSigner(), id1 = idOf(s1.pub), id2 = idOf(s2.pub);
  const h1 = await registerRaw(at(R), s1, { token: T1 }), h2 = await registerRaw(at(R), s2, { token: T2 });
  const open = async (h, s, id, token) => { const c = connectRaw(at(R), id, token), o = await h.c.json(); return { c, h: await acceptRaw(at(R), s, id, o.pipe, R.origin) }; };
  const p1 = await open(h1, s1, id1, T2), p2 = await open(h2, s2, id2, T3), p3 = await open(h2, s2, id2, T2);
  writeFileSync(file, "{");
  await sleep(1500);
  ok([h1.c, h2.c, p1.c, p2.c, p3.c].every((x) => x.closeInfo === null), "a list that can't be read now ends nothing");
  list(T2);
  const code = async (x) => (await Promise.race([x.closed, sleep(4000).then(() => null)]))?.code;
  ok((await code(h1.c)) === 4403 && !R.has(id1) && (await code(p1.c)) === 4403, "a host whose token was taken out: its registration ends (4403), and the pipes to it");
  ok((await code(p2.c)) === 4403 && p3.c.closeInfo === null && h2.c.closeInfo === null && R.has(id2), "a pipe opened with a token taken out ends; the others, and their host, stay");
  // (the host's line closed, or it came again with another token: a pipe still ends with the token its host had)
  list(T1, T2, T3);
  const h3 = await registerRaw(at(R), s1, { token: T1 }), p4 = await open(h3, s1, id1, T2);
  h3.c.close();
  const h4 = await registerRaw(at(R), s2, { token: T3 }), p5 = await open(h4, s2, id2, T2), h5 = await registerRaw(at(R), s2, { token: T2 }), p6 = await open(h5, s2, id2, T2);
  list(T2);
  ok((await code(p4.c)) === 4403 && (await code(p5.c)) === 4403 && p6.c.closeInfo === null && h5.c.closeInfo === null, "a pipe ends with its host's token of then, also when that host has gone or came again with another", [p4.c.closeInfo, p5.c.closeInfo, p6.c.closeInfo]);
  h5.c.close();
  // (two pipes, the host's first token and its second: each token taken out ends its own alone, whichever goes first)
  for (const [out, name] of [[T1, "first"], [T3, "second"]]) {
    list(T1, T2, T3);
    const s = newSigner(), id = idOf(s.pub), a = await registerRaw(at(R), s, { token: T1 }), pa = await open(a, s, id, T2), b = await registerRaw(at(R), s, { token: T3 }), pb = await open(b, s, id, T2);
    list(...[T1, T2, T3].filter((t) => t !== out));
    const [ends, stays] = out === T1 ? [pa, pb] : [pb, pa];
    const c = await code(ends.c);
    await sleep(1200);
    ok(c === 4403 && /the host's token was revoked/.test(ends.c.closeInfo.reason) && stays.c.closeInfo === null && R.has(id) === (out === T1), `a host that came again with another token, and its ${name} one is taken out: only the pipe opened with that one ends`, [ends.c.closeInfo, stays.c.closeInfo]);
    b.c.close(); stays.c.close();
  }

  // (an account taken out: every token of it is gone, or another account's now; all it has open ends, on either side)
  for (const [what, off] of [["all its tokens are taken out", () => list()], ["its tokens are another account's now", () => writeState(file, TOKENS, { tokens: [T1, T2, T3].map((x) => ({ sha256: tokenHash(x), account: "somebody else" })) })]]) {
    list(T1, T2, T3);
    const s = newSigner(), id = idOf(s.pub), a = await registerRaw(at(R), s, { token: T1 }), pa = await open(a, s, id, T2), b = await registerRaw(at(R), s, { token: T3 }), pb = await open(b, s, id, T2);
    off();
    const all = await Promise.all([pa.c, pb.c, pa.h, pb.h, b.c].map(code));
    ok(all.every((c) => c === 4403) && !R.has(id) && R.stats().pipes === 0, `an account that is blocked, as ${what}: its host and every pipe end, also one from an earlier registration`, all);
  }
  // (an admission that gives no key for a token, but a list: what it let in can't be looked up, so it ends)
  const U = relay({ admit: Object.assign(() => ({ account: "me" }), { now: () => () => "me" }), limits: { stalledMs: 4000 } }), su = newSigner(), hu = await registerRaw(at(U), su);
  ok(hu.ok?.t === "ok" && (await code(hu.c)) === 4403 && !U.has(idOf(su.pub)), "one that isn't known by a key ends", hu.c.closeInfo);

  // (a second computer's token is taken out while the first is asked: it takes nobody's place)
  list(T1, T2);
  const Q = relay({ admit: tokensAdmission(file), limits: { thereMs: 500 } }), s3 = newSigner(), as = (n, token) => ({ token, mangle: (m) => ({ ...m, run: n.repeat(22) }) });
  const first = await registerRaw(at(Q), s3, as("a", T2)), second = registerRaw(at(Q), s3, as("b", T1));
  await first.c.json(); // (asked, and it doesn't answer)
  list(T2);
  const no = await second;
  ok(no.ok === null && (await code(no.c)) === 4403 && first.c.closeInfo === null && Q.has(idOf(s3.pub)), "a second computer whose token is taken out while the first is asked: refused (4403), and the first stays", [no.c.closeInfo, first.c.closeInfo]);
  // (the list can't be read just then: told to come again)
  const third = registerRaw(at(Q), s3, as("c", T2));
  await first.c.json();
  writeFileSync(file, "{");
  const later = await third;
  ok(later.ok === null && (await code(later.c)) === 4408 && first.c.closeInfo === null, "…or can't be looked at then: told to come again (4408)", later.c.closeInfo);
  first.c.close();
}

// ---- what it logs, and the program
{
  const all = lines.join("\n");
  ok(lines.length > 5 && !/127\.0\.0\.1|good-token|wrong-token|\[1,2,3\]/.test(all) && lines.every((l) => /^(host [a-z2-7]{26} |refused )/.test(l)), "its log: host ids, accounts and refusals only; no address, token or payload", lines.slice(0, 5));
  const main = new URL("../src/relay/main.ts", import.meta.url).pathname;
  const r1 = spawnSync(process.execPath, [main, "--origin", "ws://127.0.0.1:1", "--port", "0"], { encoding: "utf8", timeout: 10_000 });
  ok(r1.status === 2 && /gated/.test(r1.stderr), "the program refuses to start without --tokens or an explicit --open", r1.stderr);
  const r2 = spawnSync(process.execPath, [main, "--open", "--port", "0"], { encoding: "utf8", timeout: 10_000 });
  ok(r2.status === 2 && /--origin/.test(r2.stderr), "…and without its origin", r2.stderr);
}
for (const r of relays) r.stop();
done();
