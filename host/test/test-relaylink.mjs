// The host's relay link (host/src/link/relaylink.ts) against a stand-in relay this suite drives message by message: an
// `open` makes a pipe only when the link is up and the pipe id is well formed (never before the relay's ok, never for a
// missing, non-string or malformed id), and a well-formed one after ok does. Also the loopback listener's frames
// (link/loopback.ts): a text frame reaches the channel as text, which refuses it (the channel is binary).
// And a relay under a base path (the hosted relay, under /relay on its site): host/src/relay/address.ts, the pairing
// link naming the base whole, and every socket the link opens under it.
// And pipes whose line has stopped: one given up is over here too, though the line never finishes its close.
//   bun host/test/test-relaylink.mjs
// ci: checks.1 order=62 runner=bun
import net from "node:net";
import { join } from "node:path";
import { loadKeys } from "../src/link/keys.ts";
import { pairingQuery, relayForLink } from "../src/link/pair-link.ts";
import { relayLink } from "../src/link/relaylink.ts";
import { relayBase, relayUrl } from "../src/relay/address.ts";
import { idOf } from "../src/relay/wire.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { check, freePort, tempHome } from "./kit.mjs";

const { ok, done } = check("relaylink");
const home = tempHome();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(20); } return f(); };
const fromB64u = (s) => new Uint8Array(Buffer.from(s, "base64url"));

// ---- a stand-in relay: the host's control socket and its accepts, recorded; the suite says what the relay sends
const accepts = [];
let control = null, registered = null;
const relay = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req, server) {
    const u = new URL(req.url);
    if (u.pathname === "/v1/host" || u.pathname === "/v1/accept") return server.upgrade(req, { data: { path: u.pathname, pipe: u.searchParams.get("pipe") } }) ? undefined : new Response("no", { status: 400 });
    return new Response("not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      if (ws.data.path === "/v1/accept") { accepts.push(ws.data.pipe); return; }
      control = ws;
      ws.send(JSON.stringify({ t: "challenge", nonce: "n1" }));
    },
    message(ws, m) {
      if (ws.data.path !== "/v1/host") return;
      const j = JSON.parse(String(m));
      if (j.t === "register") registered = j;
    },
    close() {},
  },
});
const url = `ws://127.0.0.1:${relay.port}`;
const keys = loadKeys(join(home, "state"), () => {});
const lines = [];
const link = relayLink({ relay: url, keys, log: (l) => lines.push(l), accept: () => ({ message() {}, closed() {} }) });
const PIPE = "A".repeat(22);

ok(await until(() => registered), "the link answers the relay's challenge with a registration");
ok(idOf(fromB64u(registered.pub)) === keys.id, "the registration's key is the host's (its id)");
ok(registered.signs === 1, "…and says that this host signs as a client too");

// ---- before the relay's ok: an open, even a well-formed one, makes no pipe
control.send(JSON.stringify({ t: "open", pipe: PIPE }));
await sleep(300);
ok(accepts.length === 0 && !link.up, "an open before the relay's ok: no pipe (the link isn't up)", accepts);

control.send(JSON.stringify({ t: "ok", id: keys.id }));
ok(await until(() => link.up), "the relay's ok for this host's id: the link is up");

// ---- after ok: only a well-formed pipe id opens a pipe
for (const [what, m] of [
  ["no pipe id", { t: "open" }],
  ["a pipe id that isn't a string", { t: "open", pipe: 12345 }],
  ["a pipe id that's an array holding a well-formed id", { t: "open", pipe: ["A".repeat(22)] }],
  ["a pipe id with characters outside base64url", { t: "open", pipe: "A".repeat(21) + "!" }],
  ["a pipe id that's too short", { t: "open", pipe: "A".repeat(21) }],
  ["a pipe id that's too long", { t: "open", pipe: "A".repeat(23) }],
  ["another message type", { t: "opened", pipe: PIPE }],
]) {
  control.send(JSON.stringify(m));
  await sleep(150);
  ok(accepts.length === 0, `${what.startsWith("another") ? what : "an open with " + what}: no pipe`, accepts);
}
control.send(JSON.stringify({ t: "open", pipe: PIPE }));
ok(await until(() => accepts.length === 1) && accepts[0] === PIPE, "a well-formed open after ok: one pipe, accepted at the relay with that id", accepts);

// ---- why nobody comes by it, for the person: once it's known, and no longer once it's up again
{
  ok(link.off === null, "up: nothing is wrong with it");
  const t0 = Date.now(), tries = [];
  const quiet = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open() {}, message() {} } });
  const L0 = relayLink({ relay: `ws://127.0.0.1:${quiet.port}`, keys, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
  await L0.known(400);
  ok(L0.off === null && Date.now() - t0 < 3000, "a relay that hasn't said yet: not known, and waited for no longer than asked");
  L0.stop(); quiet.stop(true);
  for (const [code, reason, token] of [[4403, "not admitted: sign in"], [4403, "not admitted: sign in", "t".repeat(32)], [4429, "too many hosts"], [4401, "bad signature"], [4409, "replaced"], [1011, ""]]) {
    const no = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.close(code, reason); }, message() {} } });
    const L = relayLink({ relay: `ws://127.0.0.1:${no.port}`, keys, token, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
    await L.known(5000);
    tries.push(`${code}${token ? " token" : ""}: ${L.off?.why} ${!!L.off?.token} ${!!L.off?.down}`);
    L.stop(); no.stop(true);
  }
  ok(tries.join("|") === ["4403: refuses this host: it has no relay token true false", "4403 token: doesn't take this host's relay token true false", "4429: refuses this host: too many hosts false false", "4401: refuses this host's signature: it may have another address of its own false false", "4409: has this same host from another process, so it sends nobody to this one false false", "1011: can't be reached false true"].join("|"), "a relay that refuses this host, or doesn't answer: why, and whether a relay token is what's missing", tries);
  {
    // (its timers from a minute on are noted, and end at once)
    const real = globalThis.setTimeout, waits = [];
    let n = 0;
    globalThis.setTimeout = (f, ms, ...a) => (ms >= 60_000 ? (waits.push(ms), real(f, 1, ...a)) : real(f, ms, ...a));
    const no = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { n++; ws.send(JSON.stringify({ t: "refused", why: "other-host" })); ws.close(4429, "this relay token belongs to another host: make a new one for this host"); }, message() {} } });
    const L = relayLink({ relay: `ws://127.0.0.1:${no.port}`, keys, token: "t".repeat(32), log: () => {}, accept: () => ({ message() {}, closed() {} }) });
    await until(() => waits.length >= 5);
    globalThis.setTimeout = real;
    ok(waits.slice(0, 5).map((ms) => ms / 60_000).join() === "1,5,15,60,60" && L.off?.why === "refuses this host: this relay token belongs to another host: make a new one for this host", "a token that belongs to another host: said in the relay's words, and asked again after 1, 5 and 15 minutes, then each hour", [waits, L.off]);
    L.stop(); no.stop(true);
  }
  control.close(1012); await until(() => !link.up);
  ok(await until(() => registered && control.readyState === 1) && link.off === null, "a relay that was up and is being reached again: nothing is said to be wrong yet");
}

link.stop();

// ---- a pipe whose line has stopped taking anything (a proxy that reads no more of it): what waits for it is bounded
{
  const stalled = net.createServer((s) => {
    const to = net.connect(relay.port, "127.0.0.1");
    s.on("error", () => to.destroy()); to.on("error", () => s.destroy()); s.on("close", () => to.destroy()); to.pipe(s);
    s.once("data", (d) => { to.write(d); if (/^GET \/v1\/accept\?pipe=S/.test(String(d))) s.pause(); else s.pipe(to); });
  });
  await new Promise((r) => stalled.listen(0, "127.0.0.1", r));
  accepts.length = 0; control = registered = null;
  const pipes = [], l3 = relayLink({ relay: `ws://127.0.0.1:${stalled.address().port}`, keys, log: () => {}, accept: (raw) => { const p = { raw, closed: false }; pipes.push(p); return { message() {}, closed() { p.closed = true; } }; } });
  await until(() => registered); control.send(JSON.stringify({ t: "ok", id: keys.id })); await until(() => l3.up);
  // (each is all of the largest message there can be, in the pieces a channel makes of it)
  const piece = new Uint8Array(65_000), big = (p) => { for (let n = 0; n < 16 << 20; n += piece.length) p.raw.send(piece); };
  for (const id of ["S", "R"]) { const n = accepts.length; control.send(JSON.stringify({ t: "open", pipe: id.repeat(22) })); await until(() => accepts.length > n); }
  await sleep(200);
  const [S, R] = pipes;
  for (let k = 0; k < 3; k++) { big(S); big(R); await sleep(100); }
  ok(!S.closed && !R.closed, "a slow line: a few of the largest messages may wait for it");
  for (let k = 0; k < 6 && !S.closed; k++) { big(S); big(R); await sleep(300); }
  ok(S.closed && !R.closed && l3.up, "a line that takes nothing any more: its pipe is ended (the page connects again, and reads what it missed), never all that comes kept for it; the other pipe goes on", [S.closed, R.closed, l3.up]);
  l3.stop(); stalled.close();
}
relay.stop(true);

// ---- the loopback listener: a text frame goes to the channel as text, and the channel refuses it
{
  const verbs = new VerbTable(() => {});
  const T = startTransport({ stateDir: join(home, "lb"), verbs, host: { name: "t" }, loopback: { port: await freePort(), origins: [] }, log: () => {} });
  const ws = new WebSocket(`ws://127.0.0.1:${T.loopbackPort}/sagebrush`);
  const closed = new Promise((r) => { ws.onclose = (e) => r({ code: e.code, reason: e.reason }); ws.onerror = () => {}; });
  await new Promise((r) => { ws.onopen = r; });
  ws.send("hello as text");
  const c = await Promise.race([closed, sleep(5000).then(() => null)]);
  ok(c?.code === 4400 && /binary/.test(c.reason), "a text frame on loopback: the channel sees text and closes 4400 (the channel is binary)", c);
  await T.stop();
}

// ---- a relay under a base path (the hosted relay answers under /relay on its site): the base URL kept whole, in the
// pairing link and in every socket the link opens, with the protocol's paths joined onto it
{
  ok(relayBase("https://Dev.Example:443/relay/") === "wss://dev.example/relay" && relayBase("ws://127.0.0.1:80") === "ws://127.0.0.1" && relayBase("wss://r.example:8443/a/b") === "wss://r.example:8443/a/b" && relayBase("http://localhost:41970/") === "ws://localhost:41970",
    "a relay's base URL: ws or wss, lower case, no default port, its path kept without a trailing slash");
  const refused = ["ftp://r.example/relay", "wss://u:p@r.example/relay", "wss://r.example/relay?x=1", "wss://r.example/relay#x", "wss://r.example/a%20b"].filter((u) => { try { relayBase(u); return true; } catch { return false; } });
  ok(refused.length === 0, "a base URL with another scheme, credentials, a query, a fragment or an encoded path: refused", refused);
  // (Codex #21808 r1: refused as written, never normalised; each of these the URL parser would quietly turn into another
  //  base on the same origin, or accept with an empty query or fragment)
  const R = "wss://r.example";
  const tricky = {
    "an encoded .. segment (%2e%2e)": `${R}/relay/%2e%2e`, "an encoded .. segment (%2E%2E)": `${R}/relay/%2E%2E`,
    "a mixed .. segment (%2e.)": `${R}/relay/%2e.`, "a mixed .. segment (.%2E)": `${R}/relay/.%2E`,
    "an encoded . segment (%2E) with a child": `${R}/relay/%2E/child`, "an encoded . segment (%2e) at the end": `${R}/relay/%2e`,
    "an empty query (?)": `${R}/relay?`, "an empty fragment (#)": `${R}/relay#`, "an empty query after a slash": `${R}/relay/?`,
    "an empty query on a bare origin": `${R}?`, "an empty fragment on a bare origin": `${R}#`,
    "a plain .. segment": `${R}/relay/..`, "a plain . segment": `${R}/relay/.`, "a plain . segment with a child": `${R}/relay/./child`,
    "a .. segment before the path": `${R}/a/../relay`, "an empty segment": `${R}//relay`, "a backslash": `${R}/relay\\v1`,
    "a tab inside the path": `${R}/re\tlay`, "a leading space": ` ${R}/relay`, "no // after the scheme": "wss:r.example/relay",
  };
  const through = Object.entries(tricky).filter(([, u]) => { try { relayBase(u); return true; } catch { return false; } }).map(([w, u]) => `${w}: ${u} -> ${relayBase(u)}`);
  ok(through.length === 0, `relayBase refuses, never normalises: ${Object.keys(tricky).join("; ")}`, through);
  const linked = Object.entries(tricky).filter(([, u]) => { try { relayForLink(u); return true; } catch { return false; } }).map(([w]) => w);
  ok(linked.length === 0, "…and so no pairing link names any of them", linked);
  ok(relayBase(`${R}/a.b/c~d_e-f/...`) === `${R}/a.b/c~d_e-f/...` && relayBase(`${R}/relay//`) === `${R}/relay`, "plain segments with dots inside them are kept; trailing slashes only are dropped");
  ok(relayUrl("wss://dev.example/relay", "/v1/connect?host=abc") === "wss://dev.example/relay/v1/connect?host=abc" && relayUrl("wss://dev.example/relay/", "/v1/host") === "wss://dev.example/relay/v1/host" && relayUrl("wss://r.example", "/v1/accept?pipe=P") === "wss://r.example/v1/accept?pipe=P",
    "joining a route onto a base: the base's path kept (/relay + /v1/connect = /relay/v1/connect), and onto a bare origin");
  ok(relayForLink("https://dev.example/relay") === "wss://dev.example/relay" && relayForLink("wss://r.example") === "wss://r.example", "a pairing link names the relay's base URL, path and all, not its bare origin");
  const q = new URLSearchParams(pairingQuery({ code: "C".repeat(26), host: "a".repeat(26), key: "K".repeat(43), relay: "https://dev.example/relay/" }));
  ok(q.get("relay") === "wss://dev.example/relay", "the pairing query's relay is the base URL the host dials", q.get("relay"));

  const seen = [];
  let ctl = null, reg = null;
  const prefixed = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch(req, server) {
      const u = new URL(req.url);
      seen.push(u.pathname);
      if (u.pathname === "/relay/v1/host" || u.pathname === "/relay/v1/accept") return server.upgrade(req, { data: { path: u.pathname, pipe: u.searchParams.get("pipe") } }) ? undefined : new Response("no", { status: 400 });
      return new Response("not found", { status: 404 });
    },
    websocket: {
      open(ws) { if (ws.data.path === "/relay/v1/accept") { accepts.push("prefixed:" + ws.data.pipe); return; } ctl = ws; ws.send(JSON.stringify({ t: "challenge", nonce: "n2" })); },
      message(ws, m) { if (ws.data.path === "/relay/v1/host") { const j = JSON.parse(String(m)); if (j.t === "register") reg = j; } },
      close() {},
    },
  });
  const l2 = relayLink({ relay: `http://127.0.0.1:${prefixed.port}/relay`, keys, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
  ok(await until(() => reg), "a host given a relay under /relay registers at <base>/v1/host", seen);
  ctl?.send(JSON.stringify({ t: "ok", id: keys.id }));
  ok(await until(() => l2.up), "…and is up");
  ctl?.send(JSON.stringify({ t: "open", pipe: PIPE }));
  ok(await until(() => accepts.includes("prefixed:" + PIPE)) && seen.every((p) => p.startsWith("/relay/v1/")), "…and accepts a pipe at <base>/v1/accept: every socket under the base path", seen);
  l2.stop();
  prefixed.stop(true);
}

// ---- pipes whose line has stopped (a proxy that takes nothing more from the host): the host's side of each is over soon
// after it's given up; any other close waits for the line
{
  let ctl = null, reg = null;
  const at = new Map(), got = new Map(), S = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch: (req, s) => { const u = new URL(req.url); return s.upgrade(req, { data: { pipe: u.searchParams.get("pipe") } }) ? undefined : new Response("no", { status: 400 }); },
    websocket: {
      open(ws) { if (ws.data.pipe) at.set(ws.data.pipe[0], ws); else { ctl = ws; ws.send(JSON.stringify({ t: "challenge", nonce: "n3" })); } },
      message(ws, m) { const k = ws.data.pipe?.[0]; if (!k) reg = m; else if (typeof m !== "string") got.set(k, (got.get(k) ?? 0) + m.length); },
      close(ws, code) { if (ws.data.pipe) got.set(ws.data.pipe[0] + " closed", code); },
    },
  });
  const held = new Map(), proxy = net.createServer((s) => {
    const to = net.connect(S.port, "127.0.0.1");
    s.on("error", () => to.destroy()); to.on("error", () => s.destroy()); s.on("close", () => to.destroy()); to.pipe(s);
    s.once("data", (d) => { to.write(d); const k = /^GET \/v1\/accept\?pipe=(.)/.exec(String(d))?.[1]; if (k) { s.pause(); held.set(k, () => s.pipe(to)); } else s.pipe(to); });
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const pipes = [], l4 = relayLink({ relay: `ws://127.0.0.1:${proxy.address().port}`, keys, log: () => {}, accept: (raw) => { const p = { raw, over: false }; pipes.push(p); return { message() {}, closed() { p.over = true; } }; } });
  await until(() => reg); ctl.send(JSON.stringify({ t: "ok", id: keys.id })); await until(() => l4.up);
  for (const k of ["B", "Q", "W"]) { ctl.send(JSON.stringify({ t: "open", pipe: k.repeat(22) })); await until(() => at.has(k)); }
  await sleep(200);
  const [B, Q, W] = pipes, piece = new Uint8Array(65_000);
  // (the relay says how much may be on its way, so the rest waits in the host itself, not in the socket)
  at.get("B").send(JSON.stringify({ t: "read", n: 0, max: 2 << 20 }));
  await sleep(100);
  for (let n = 0; n < 60 << 20; n += piece.length) B.raw.send(piece);
  await sleep(300);
  ok(!B.over, "a line that has stopped: a few of the largest messages may wait for it");
  for (let n = 0; n < 10 << 20; n += piece.length) B.raw.send(piece);
  Q.raw.close(4408, "idle");
  const sent = 20 * piece.length; for (let n = 0; n < 20; n++) W.raw.send(piece);
  W.raw.close(1000);
  ok(await until(() => B.over, 6000), "more than may wait: the pipe is given up, and over here too");
  ok(await until(() => Q.over, 6000), "one closed for being quiet: over here too");
  await sleep(1000);
  ok(!W.over && !got.get("W"), "any other close isn't cut short", [W.over, got.get("W")]);
  held.get("W")();
  ok(await until(() => W.over) && got.get("W") === sent && got.get("W closed") === 1000, "…once its line moves again, all that was sent before it comes, then the close", [got.get("W"), got.get("W closed")]);
  ok(l4.up, "…and the link is up all the while");
  l4.stop(); proxy.close(); S.stop(true);
}
done();
