// The host's relay link (host/src/link/relaylink.ts) against a stand-in relay this suite drives message by message: an
// `open` makes a pipe only when the link is up and the pipe id is well formed (never before the relay's ok, never for a
// missing, non-string or malformed id), and a well-formed one after ok does. Also the loopback listener's frames
// (link/loopback.ts): a text frame reaches the channel as text, which refuses it (the channel is binary).
// And a relay under a base path (the hosted relay, under /relay on its site): host/src/relay/address.ts, the pairing
// link naming the base whole, and every socket the link opens under it.
// And pipes whose line has stopped: one given up is over here too, though the line never finishes its close.
// And a registration's line that is dead though nobody said so (the relay's close got lost in an outage): the host notices by
// itself. A slow line stays, and so does one on which no ping is ever answered, and a good one after a sleep.
//   bun host/test/test-relaylink.mjs
// ci: checks.1 order=62 runner=bun
import net from "node:net";
import { join } from "node:path";
import { loadKeys } from "../src/link/keys.ts";
import { pairingQuery, relayForLink } from "../src/link/pair-link.ts";
import { dial, LINES, relayLink } from "../src/link/relaylink.ts";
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
const heard = [];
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
      if (j.t === "register") registered = j; else heard.push(j);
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
ok(!("look" in registered), "…and nothing of the account's list, as this one doesn't ask for it");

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

// ---- another computer with this host's key
{
  ok(/^[A-Za-z0-9_-]{16,64}$/.test(registered.run) && link.twice === null, "the registration names this run of the program", registered.run);
  heard.length = 0;
  control.send(JSON.stringify({ t: "there", q: "q1" })); control.send(JSON.stringify({ t: "there", q: 7 })); control.send(JSON.stringify({ t: "there", q: "q2" }));
  await until(() => heard.length > 1);
  ok(JSON.stringify(heard) === '[{"t":"here","q":"q1"},{"t":"here","q":"q2"}]' && Date.now() - link.twice < 5000 && lines.filter((l) => /another computer is running as this one/.test(l)).length === 1, "asked whether it's there: it says so each time, notes when, and logs it once", heard);
  ok(lines.some((l) => /keeps it out while this one runs\. Stop it there\. If you don't know the other one, revoke this computer's relay token and give this one a new one/.test(l)), "…with what to do when the other one isn't known", lines);
  // (kept out: its waits from two seconds on are noted, and end at once)
  const real = globalThis.setTimeout, waits = [], runs = [], said = [], offs = [];
  let L = null;
  globalThis.setTimeout = (f, ms, ...a) => ([2000, 5000, 10_000, 30_000, 60_000].includes(ms) ? (waits.push(ms), offs.push(`${L.state}: ${L.off?.why}`), real(f, 1, ...a)) : real(f, ms, ...a));
  let n = 0;
  const no = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.send(JSON.stringify({ t: "challenge", nonce: "n" })); }, message(ws, m) { runs.push(JSON.parse(String(m)).run); if (++n > 7) ws.send(JSON.stringify({ t: "ok", id: keys.id })); else ws.close(4410, "another computer is running as this host"); } } });
  L = relayLink({ relay: `ws://127.0.0.1:${no.port}`, keys, log: (l) => said.push(l), accept: () => ({ message() {}, closed() {} }) });
  const back = await until(() => L.up);
  globalThis.setTimeout = real;
  ok(offs.length === 7 && offs.every((x) => /^kept out: has another computer running as this same one/.test(x)) && said.filter((l) => /stop one of the two/.test(l)).length === 1, "kept out: why, for the person, and in the log once", [offs, said]);
  ok(offs.every((x) => /Stop one of the two\. If you don't know the other one, revoke this computer's relay token and give this one a new one$/.test(x)) && said.some((l) => /revoke this computer's relay token/.test(l)), "…and the way back, as it may be the other one that was there first", [offs, said]);
  ok(back && L.off === null && waits.slice(0, 7).join() === "2000,5000,10000,30000,60000,60000,60000" && new Set(runs).size === 1, "…it asks again after 2, 5, 10 and 30 s, then each minute, as the same run, till it's let in", waits);
  L.stop(); no.stop(true);
  // (told as it begins and as it's over, not each time it asks)
  let ask = null;
  const one = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.send(JSON.stringify({ t: "challenge", nonce: "n" })); }, message(ws, m) { if (JSON.parse(String(m)).t === "register") { ws.send(JSON.stringify({ t: "ok", id: keys.id })); ask = () => ws.send(JSON.stringify({ t: "there", q: "q" })); } else answers++; } } });
  let answers = 0;
  const told = [], K = relayLink({ relay: `ws://127.0.0.1:${one.port}`, keys, log() {}, twiceMs: 1500, accept: () => ({ message() {}, closed() {} }) });
  K.onTwice(() => told.push(K.twice !== null));
  await until(() => K.up);
  ask(); ask();
  await until(() => answers === 2);
  const during = [...told];
  const over = await until(() => told.length > 1);
  ok(during.join() === "true" && over && told.join() === "true,false" && K.twice === null, "another computer asks to be this host: told once as it begins, and once when it no longer asks", [during, told]);
  ask();
  ok(await until(() => told.length === 3) && told[2] === true, "…and again when it comes back", told);
  K.stop(); one.stop(true);
}
// (it loses its place while the other one asks, and the other one gets there first: this one is the one kept out now)
{
  let n = 0, first = null;
  const relay = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.send(JSON.stringify({ t: "challenge", nonce: "n" })); }, message(ws, m) { if (JSON.parse(String(m)).t !== "register") return; if (++n > 1) return ws.close(4410, "another computer is running as this host"); first = ws; ws.send(JSON.stringify({ t: "ok", id: keys.id })); ws.send(JSON.stringify({ t: "there", q: "q" })); } } });
  const told = [], K = relayLink({ relay: `ws://127.0.0.1:${relay.port}`, keys, log() {}, accept: () => ({ message() {}, closed() {} }) });
  K.onTwice(() => told.push(K.twice !== null));
  const began = await until(() => told.length === 1);
  first.close(1001);
  const lost = await until(() => told.length === 2), out = await until(() => K.state === "kept out");
  ok(began && lost && out && told.join() === "true,false" && K.twice === null && /sends nobody to this one/.test(K.off?.why), "its place lost while another computer asks: it no longer says that the other one is kept out, told once, also when it's kept out itself", [told, K.state, K.off]);
  K.stop(); relay.stop(true);
}

// ---- why nobody comes by it, for the person: once it's known, and no longer once it's up again
{
  ok(link.off === null, "up: nothing is wrong with it");
  const t0 = Date.now(), tries = [];
  const quiet = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open() {}, message() {} } });
  const L0 = relayLink({ relay: `ws://127.0.0.1:${quiet.port}`, keys, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
  await L0.known(400);
  ok(L0.off === null && Date.now() - t0 < 3000, "a relay that hasn't said yet: not known, and waited for no longer than asked");
  L0.stop(); quiet.stop(true);
  for (const [code, reason, token] of [[4403, "not admitted: sign in"], [4403, "not admitted: sign in", "t".repeat(32)], [4403, "not admitted: this token is from before the last stop:\nthis computer needs a new relay token", "t".repeat(32)], [4429, "too many hosts"], [4401, "bad signature"], [4409, "replaced"], [1011, ""]]) {
    const no = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { ws.close(code, reason); }, message() {} } });
    const L = relayLink({ relay: `ws://127.0.0.1:${no.port}`, keys, token, log: () => {}, accept: () => ({ message() {}, closed() {} }) });
    await L.known(5000);
    tries.push(`${code}${token ? " token" : ""}: ${L.off?.why} ${!!L.off?.token} ${!!L.off?.down}`);
    L.stop(); no.stop(true);
  }
  ok(tries.join("|") === ["4403: refuses this computer: it has no relay token true false", "4403 token: doesn't take this computer's relay token true false", "4403 token: refuses this computer: this token is from before the last stop: this computer needs a new relay token true false", "4429: refuses this computer: too many hosts false false", "4401: refuses this computer's signature: it may have another address of its own false false", "4409: has this same computer from another process, so it sends nobody to this one false false", "1011: can't be reached false true"].join("|"), "a relay that refuses this host, or doesn't answer: why, and whether a relay token is what's missing", tries);
  {
    // (its timers from a minute on are noted, and end at once)
    const real = globalThis.setTimeout, waits = [];
    let n = 0;
    globalThis.setTimeout = (f, ms, ...a) => (ms >= 60_000 ? (waits.push(ms), real(f, 1, ...a)) : real(f, ms, ...a));
    const no = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, server) => (server.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { open(ws) { n++; ws.send(JSON.stringify({ t: "refused", why: "other-host" })); ws.close(4429, "this relay token belongs to another computer: make a new one for this one"); }, message() {} } });
    const L = relayLink({ relay: `ws://127.0.0.1:${no.port}`, keys, token: "t".repeat(32), log: () => {}, accept: () => ({ message() {}, closed() {} }) });
    await until(() => waits.length >= 5);
    globalThis.setTimeout = real;
    ok(waits.slice(0, 5).map((ms) => ms / 60_000).join() === "1,5,15,60,60" && L.off?.why === "refuses this computer: this relay token belongs to another computer: make a new one for this one", "a token that belongs to another host: said in the relay's words, and asked again after 1, 5 and 15 minutes, then each hour", [waits, L.off]);
    L.stop(); no.stop(true);
  }
  registered = null; control.close(1012); await until(() => !link.up);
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
  await until(() => registered && control); control.send(JSON.stringify({ t: "ok", id: keys.id })); await until(() => l3.up);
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
// ---- a line that is dead, and nobody says so. The looks (LINES) are made here, one by one, each once what's to come before it has come:
// so a busy computer changes nothing
{
  const was = { ...LINES }, real = { setInterval, clearInterval, WebSocket }, looks = new Map(), got = { host: 0, G: 0, L: 0 }, opened = { host: 0, G: 0, L: 0 }; let dials = 0, regs = 0, ctl = null; LINES.readMs = 50;
  globalThis.setInterval = (f, ms, ...more) => { if (ms !== LINES.everyMs) return real.setInterval(f, ms, ...more); const t = { unref() {} }; looks.set(t, f); return t; };
  globalThis.clearInterval = (t) => { if (!looks.delete(t)) real.clearInterval(t); };
  const look = () => { for (const f of [...looks.values()]) f(); };
  const kind = (path) => /\/v1\/accept\?pipe=(.)/.exec(path)?.[1] ?? "host";
  // (got: the pings' answers that have come, by the line; opened: how many of each have opened; dials: registrations' begun)
  const all = new Set();
  globalThis.WebSocket = class extends real.WebSocket {
    its = 0;
    constructor(...a) { super(...a); const k = this.k = kind(a[0]); all.add(this); if (k === "host") dials++; this.addEventListener("open", () => opened[k]++); this.addEventListener("pong", () => { got[k]++; this.its--; }); }
    ping(...a) { this.its++; return super.ping(...a); }
  };
  // (every question on a line that works has its answer: none is on its way, to come in between what's next)
  const calm = () => until(() => [...all].every((w) => w.readyState !== 1 || way.lost.has(w.k) || !w.its), 15_000);
  const S = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch: (req, s) => { const u = new URL(req.url); return s.upgrade(req, { data: { pipe: u.searchParams.get("pipe") } }) ? undefined : new Response("no", { status: 400 }); },
    websocket: {
      open(ws) { if (!ws.data.pipe) { ctl = ws; ws.send(JSON.stringify({ t: "challenge", nonce: "n5" })); } },
      message(ws, m) { if (!ws.data.pipe && JSON.parse(String(m)).t === "register") { regs++; ws.send(JSON.stringify({ t: "ok", id: keys.id })); } },
      close() {},
    },
  });
  // (the way there: what it does with each connection, by the pipe's first letter, "host" the registration's. lost: nothing goes
  //  through any more, a close neither. noPongs: as a proxy that keeps the pings' answers. late: those that wait here)
  const way = { lost: new Set(), noPongs: false, late: null, pings: 0 };
  const front = net.createServer((c) => {
    const to = net.connect(S.port, "127.0.0.1"); let k = "host", dead = false;
    // (what has lost something once is never whole again)
    const off = () => (dead ||= way.lost.has(k)), pass = (b, d) => { if (d.length && !off()) b.write(d); };
    c.once("data", (d) => { k = kind(String(d).split(" ")[1]); });
    c.on("data", (d) => { if (k === "host" && d[0] === 0x89) way.pings++; pass(to, d); });
    to.on("data", (d) => {
      while (k === "host" && (way.noPongs || way.late) && d[0] === 0x8a) { const one = d.subarray(0, 2 + d[1]); d = d.subarray(one.length); way.late?.push(() => pass(c, one)); }
      pass(c, d);
    });
    for (const [a, b] of [[c, to], [to, c]]) { a.on("error", () => {}); a.on("close", () => { if (!off()) b.destroy(); }); }
  });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const begin = () => { const lines = [], pipes = []; return { lines, pipes, link: relayLink({ relay: `ws://127.0.0.1:${front.address().port}`, keys, log: (l) => lines.push(l), accept: () => { const p = { over: false }; pipes.push(p); return { message() {}, closed() { p.over = true; } }; } }) }; };

  way.noPongs = true;
  const first = begin(); await until(() => first.link.up);
  for (let i = 0; i < 20; i++) look();
  await until(() => way.pings >= 20);
  ok(first.link.up && regs === 1, "no ping is ever answered on the way there, and nothing else comes: the line stays", first.lines);
  first.link.stop(); way.noPongs = false;

  regs = 0;
  const { link: l5, lines, pipes } = begin(); await until(() => l5.up && got.host > 0);
  for (let i = 0; i < 3; i++) {
    way.late = []; look(); look(); await until(() => way.late.length === 1);
    look(); await until(() => way.late.length === 2); const n = got.host;
    for (const f of way.late.splice(0)) f(); await until(() => got.host === n + 2);
  }
  ok(l5.up && regs === 1, "a slow line, each answer later than the next question: it stays", lines);
  // (three silent looks, and the program stands still: the answers lie there, unread, as it comes to the next)
  const three = async () => { way.late = []; look(); look(); await until(() => way.late.length === 1); look(); await until(() => way.late.length === 2); };
  const clock = Date.now, hour = () => { Date.now = () => clock() + 3_600_000; look(); Date.now = clock; }, answered = async () => { const n = got.host, l = way.late.splice(0); for (const f of l) f(); return () => until(() => got.host >= n + l.length); };
  await three(); const come = await answered(); look(); await come(); await sleep(4 * LINES.readMs);
  ok(l5.up && regs === 1, "it stood still, and an answer had come that it hadn't read: that's read first, and the line stays", lines);
  // (it falls asleep with two questions open)
  await three(); hour(); await until(() => way.late.length === 3); await sleep(4 * LINES.readMs); await (await answered())(); way.late = null;
  ok(l5.up && regs === 1, "it slept with questions open: it asks once more first, and the line stays", lines);
  // (a computer that slept: its clock is an hour on at the next look)
  look(); { const n = got.host; hour(); await until(() => got.host > n); } await sleep(4 * LINES.readMs);
  ok(l5.up && regs === 1, "it slept, and the line is still good: no new connection", lines);
  for (const k of ["G", "L"]) { ctl.send(JSON.stringify({ t: "open", pipe: k.repeat(22) })); await until(() => pipes.length === (k === "G" ? 1 : 2) && opened[k] === 1); }

  // (as many looks as it takes to give a line up that's silent; k: a pipe that answers each question, before the next)
  const four = async (k) => { look(); for (let i = 1; i < 4; i++) { const n = got[k]; look(); if (k && i < 3) await until(() => got[k] > n); } };
  // (one that began in the outage gets no answer either, though the net is back, and is given up as well)
  const comesBack = async (n, k) => { await until(() => dials > n, 15_000); way.lost.delete("host"); await four(k); return until(() => l5.up, 15_000); };
  await calm(); way.lost.add("host"); way.lost.add("L"); ctl.terminate(); let n = dials; await four("G");
  ok(await until(() => !l5.up) && lines.some((l) => l.startsWith("nothing comes from the relay any more")), "the relay gave the line up, and its close got lost: the host notices by itself", lines);
  ok(await until(() => pipes[1].over) && !pipes[0].over, "…a pipe that's as silent goes with it, and one that answers stays", pipes);
  ok(await comesBack(n, "G") && regs === 2, "…and once the net is back it registers again", [regs, lines]);
  await calm(); look(); look(); await calm();
  ok(l5.up && regs === 2 && !pipes[0].over, "…once, and stays", regs);

  // (the pipe answers the first question that the registration's line no longer does, and is silent from then on)
  await calm(); way.lost.add("host"); n = dials; { const g = got.G; look(); look(); await until(() => got.G > g); } way.lost.add("G"); look(); look();
  ok(await until(() => !l5.up) && await until(() => pipes[0].over, 3000), "a pipe that fell silent a little after the registration's line is given up with it, not left for good", [pipes[0].over, lines]);
  await comesBack(n); way.lost.clear(); await calm();

  // (a pipe that never opens, by the time it has been at it as a registration opens: a whole look, and less)
  const to = (what, main) => dial(`ws://127.0.0.1:${front.address().port}/v1/${what}`, main), opening = () => { const p = { over: false }; p.ws = to(`accept?pipe=${"L".repeat(22)}`); p.ws.onclose = () => { p.over = true; }; return p; };
  const opens = async () => { const ws = to("host", true); await new Promise((r) => { ws.addEventListener("pong", r); }); ws.close(); };
  way.lost.add("L"); LINES.everyMs = 1; const old = opening(); await sleep(50); await opens();
  ok(await until(() => old.over), "a registration opens: a pipe that has been opening since the net was away, and never would, is given up then");
  LINES.everyMs = 3_600_000; const fresh = opening(); await opens();
  ok(!fresh.over, "…and one that has only just begun isn't"); fresh.ws.terminate(); LINES.everyMs = was.everyMs; way.lost.clear();

  await calm(); way.lost.add("host"); n = dials; await four(); await until(() => !l5.up, 15_000); const from = lines.length; regs = 0;
  for (let i = 1; i < 3; i++) { await until(() => dials === n + i, 15_000); await four(); }
  ok(dials === n + 2 && regs === 0 && lines.length === from, "while the relay stays away it's tried again and again, and nothing more is said", [dials - n, lines.slice(from)]);
  l5.stop(); front.close(); S.stop(true); Object.assign(LINES, was); Object.assign(globalThis, real);
}
// ---- the relay is away for a while, with many hosts: each comes back at times of its own, further and further apart
{
  const N = 30, tries = new Map(); let there = false;
  const S = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, s) => s.upgrade(req) ? undefined : new Response("no", { status: 400 }), websocket: {
    open(ws) { ws.send(JSON.stringify({ t: "challenge", nonce: "n6" })); }, message(ws, m) { const x = JSON.parse(String(m)); if (x.t === "register") ws.send(JSON.stringify({ t: "ok", id: x.id ?? idOf(Buffer.from(x.pub, "base64url")) })); }, close() {} } });
  const front = net.createServer((c) => { c.on("error", () => {}); c.once("data", (d) => {
    const id = /host=([^ &]+)/.exec(String(d))[1]; tries.set(id, (tries.get(id) ?? 0) + 1);
    if (!there) return c.destroy();
    const to = net.connect(S.port, "127.0.0.1"); to.on("error", () => {}); to.write(d); c.pipe(to); to.pipe(c);
  }); });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  // (the pauses as they're asked for, and made a twentieth as long here)
  const timeout = setTimeout, asked = []; globalThis.setTimeout = (f, ms, ...more) => { if (ms < 500 || Number.isInteger(ms ?? 0)) return timeout(f, ms, ...more); asked.push(ms); return timeout(f, ms / 20, ...more); };
  const links = Array.from({ length: N }, (_, i) => relayLink({ relay: `ws://127.0.0.1:${front.address().port}`, keys: loadKeys(join(home, `many-${i}`)), log: () => {}, accept: () => ({ message() {}, closed() {} }) }));
  const all = () => [...tries.values()];
  ok(await until(() => tries.size === N && all().every((t) => t >= 5), 30_000), "the relay is away: thirty hosts try again and again", all());
  // (the first pause of each is from half a second to one, the second to two, and so on)
  const of = (n) => asked.filter((ms) => ms >= 500 * 2 ** n && ms < 1000 * 2 ** n), four = [0, 1, 2, 3].map(of);
  ok(four.every((l) => l.length === N), "…each after a longer pause", four.map((l) => l.length));
  ok(four.every((l) => Math.max(...l) > 1.25 * Math.min(...l) && new Set(l).size > N / 2), "…and each after one of its own, not all at once", four.map((l) => [Math.min(...l), Math.max(...l)]));
  there = true;
  ok(await until(() => links.every((l) => l.up), 12_000), "…and once it's there again, all of them are back", links.filter((l) => l.up).length);
  for (const l of links) l.stop(); front.close(); S.stop(true); globalThis.setTimeout = timeout;
}
done();
