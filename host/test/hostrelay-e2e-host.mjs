// The host and a client of web/cloud/hostrelay/test-hostrelay-e2e.mjs: a Sagebrush host (host/src/transport.ts) linked
// to the hosted relay at RELAY (its Worker in Miniflare), a client pairing and calling through it, and what crossed.
// Then the page's own client (web/workspace/hostlink): twenty connections at once, and a relay that starts again.
// Prints one JSON line of results; the Node suite checks them. Not a suite of its own (no ci header).
//   RELAY=http://127.0.0.1:PORT/relay HOST_TOKEN=... CLIENT_TOKEN=... ONE_TOKEN=... bun host/test/hostrelay-e2e-host.mjs
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { startHost } from "../src/main.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { deviceKey } from "../../web/workspace/hostlink/device-key.ts";
import { b64u, connectHost, hello } from "../../web/workspace/hostlink/host-client.ts";
import { openHost } from "../../web/workspace/hostlink/hosts.ts";
import { newDevice, pairedClient, yes } from "./client.mjs";
import { freePort, tempHome, until } from "./kit.mjs";

const out = {};
const home = tempHome();
const relay = process.env.RELAY, front = relay.replace(/^http/, "ws");
const MARK = "plaintext-marker-" + crypto.randomUUID();
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p) => ({ said: `${p.text} ${MARK}` }) });
const lines = [];
const H = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "e2e" }, relay: { url: relay, token: process.env.HOST_TOKEN }, loopback: { port: await freePort(), origins: [] }, log: (l) => lines.push(l) });
out.up = await until(() => H.link.up, 15_000);
out.id = H.keys.id;
const via = { url: `${front}/v1/connect?host=${H.keys.id}`, hostId: H.keys.id, hostKey: H.keys.noise.raw, token: process.env.CLIENT_TOKEN };
out.notoken = (await pairedClient({ ...via, token: "", device: newDevice() }, {})).failed?.code ?? null;
const A = newDevice();
const a = await pairedClient({ ...via, device: A }, { code: H.pairing().code });
out.paired = a.reply?.result?.paired ?? null;
out.echo = (await a.client?.call("chat.echo", { text: "hello there" }))?.result?.said === `hello there ${MARK}`;
out.fat = (await a.client?.call("chat.echo", { text: "y".repeat(200_000) }))?.result?.said?.length === 200_001 + MARK.length;
a.client?.close();
const again = await pairedClient({ ...via, device: A }, {});
out.known = again.reply?.result?.paired ?? null;
again.client?.close();

// ---- twenty connections at once, each end saying what it has read (relay/paced.ts), much for several of them
const MiB = 2 ** 20, text = (n) => { let s = ""; for (let i = 0; s.length < n; i++) s += `${i} the line it is on, `; return s.slice(0, n); };
const sum = (s) => { let h = 7; for (let i = 0; i < s.length; i += 997) h = (h * 31 + s.charCodeAt(i)) % 1e9; return `${s.length}:${h}`; };
const big = text(6 * MiB), bigSum = sum(big);
verbs.register({ name: "chat.give", params: (r) => r, handler: () => ({ text: big }) });
verbs.register({ name: "chat.take", params: (r) => r, handler: (p) => ({ sum: sum(p.text) }) });
const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => {} }; };
const token = async () => process.env.CLIENT_TOKEN, key = b64u(H.keys.noise.raw), D = await deviceKey(memStore()), E = await deviceKey(memStore());
// (what the relay tells each page it may have on its way)
const maxes = [], page = async (device, code, headers = {}) => {
  const mine = []; maxes.push(mine);
  class Seen extends WebSocket { constructor(url) { super(url, { headers }); this.addEventListener("message", (e) => { if (typeof e.data === "string") { const m = JSON.parse(e.data); if (m.t === "read") mine.push(m.max); } }); } }
  const r = await connectHost({ host: H.keys.id, key, way: { relay: front } }, { device, token, WebSocketImpl: Seen }), h = r.client && await hello(r.client, code ? { code } : {});
  return h?.result ? r.client : null;
};
{
  // (a further browser, let in by the code: nothing here is for it until the person says that it's theirs)
  const early = await page(D, H.pairing().code), echo = async (c) => { const r = await c?.call("chat.echo", { text: "small" }, 10_000); return r?.result ? "answered" : r?.error?.data?.reason ?? null; };
  out.early = { call: await echo(early) };
  void early?.call("chat.take", { text: "z".repeat(9000) });
  out.early.long = (await Promise.race([early?.closed, Bun.sleep(5000)]))?.code ?? null;
  const same = await page(D);
  out.early.again = await echo(same);
  yes(H, b64u(D.publicRaw));
  out.early.after = await echo(same);
  same?.close();
  await until(() => H.connections() === 0, 5000);
  const all = [await page(D)], closed = [], t = maxes.length - 1;
  // (opened a few at a time, then all at work at once)
  while (all.length < 20) all.push(...await Promise.all(Array.from({ length: Math.min(5, 20 - all.length) }, () => page(D))));
  for (const c of all) void c?.closed.then((x) => closed.push(x));
  const t0 = Date.now();
  const got = await Promise.all(all.map(async (c, i) => {
    if (i % 3 === 0) return sum((await c?.call("chat.give", {}, 60_000))?.result?.text ?? "") === bigSum;
    if (i % 6 === 1) return (await c?.call("chat.take", { text: big }, 60_000))?.result?.sum === bigSum;
    return !!(await c?.call("chat.echo", { text: "small" }, 60_000))?.result;
  }));
  out.many = { open: all.filter(Boolean).length, ms: Date.now() - t0, whole: got.filter(Boolean).length, closed: closed.length, first: maxes[t][0], least: Math.min(...maxes.slice(t).flat()) };
  for (const c of all) c?.close();
  await until(() => H.connections() === 0, 5000);
}

// ---- the relay starts again (here: as soon as it ends a connection whose page hasn't said that it read all): the host
// comes back by itself, and a page that opens again gets in. (When a page does that by itself: test-agents-host-again.)
{
  const c = await page(E, H.pairing().code);
  yes(H, b64u(E.publicRaw));
  const left = await page(D, undefined, { "x-test-limits": JSON.stringify({ closedBytesPerId: 1 }) });
  // (the host ends this one, in the middle of an answer)
  void left?.call("chat.give"); void left?.call("device.remove", { key: b64u(D.publicRaw) });
  const t0 = Date.now(), end = await Promise.race([c?.closed, Bun.sleep(10_000)]);
  out.again = { ended: end?.code ?? null, tries: 0 };
  let back = null;
  while (!back && Date.now() - t0 < 20_000) { out.again.tries++; const o = await openHost({ id: H.keys.id, name: "e2e", key, relay: front, paired: 1 }, { device: E, relays: [], token }); if (o.client) back = o.client; else { (out.again.said ??= []).push(o.failed); await Bun.sleep(500); } }
  out.again.echo = !!(await back?.call("chat.echo", { text: "back" }))?.result; out.again.ms = Date.now() - t0;
  back?.close();
}

// ---- two whole hosts, each with a token of its own, that work together with no client there (peers/peers.ts)
{
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  const mk = (name, token) => startHost({ dir: join(home, name), name, work: join(home, `${name}-w`), port: 0, origins: [], relay: { url: relay, token }, site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: (l) => lines.push(l) });
  const Hs = [mk("one", process.env.ONE_TOKEN), mk("two", process.env.CLIENT_TOKEN)], keysOf = (x) => x.transport.keys;
  await until(() => Hs.every((x) => x.transport.link.up), 15_000);
  const records = [];
  for (const x of Hs) { const r = { v: 2, kind: "host", of: b64u(keysOf(x).noise.raw), after: [], n: 1, by: { key }, data: { id: keysOf(x).id, name: "h", linked: true } }; records.push({ ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }); }
  for (const x of Hs) {
    const { client: c } = await pairedClient({ url: `ws://127.0.0.1:${x.transport.loopbackPort}/sagebrush`, hostId: keysOf(x).id, hostKey: keysOf(x).noise.raw, device: newDevice() }, { kind: "browser", code: x.pairingLink().code });
    await c.call("global.hello", { key }); await c.call("global.give", { records }); c.close();
  }
  const note = (x, description) => x.memory.write({ kind: "fact", description: `${description} ${MARK}`, scope: "global" }, { by: "agent", conversation: "a".repeat(16) }), has = (x, d) => [...x.global.all()].some((r) => r.rec.data.description === `${d} ${MARK}`);
  out.together = await until(() => Hs.every((x) => x.peers.list().hosts.some((h) => h.connected)), 20_000);
  note(Hs[0], "from one"); note(Hs[1], "from two");
  out.crossed = await until(() => has(Hs[1], "from one") && has(Hs[0], "from two"), 10_000);
  for (const x of Hs) x.stop();
}
out.mark = MARK;
out.lines = lines;
H.stop?.();
console.log(JSON.stringify(out));
process.exit(0);
