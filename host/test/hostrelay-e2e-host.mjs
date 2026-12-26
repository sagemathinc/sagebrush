// The host and a client of web/cloud/hostrelay/test-hostrelay-e2e.mjs: a Sagebrush host (host/src/transport.ts) linked
// to the hosted relay at RELAY (its Worker in Miniflare), a client pairing and calling through it, and what crossed.
// Prints one JSON line of results; the Node suite checks them. Not a suite of its own (no ci header).
//   RELAY=http://127.0.0.1:PORT/relay HOST_TOKEN=... CLIENT_TOKEN=... bun host/test/hostrelay-e2e-host.mjs
import { webcrypto } from "node:crypto";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { startHost } from "../src/main.ts";
import { b64u } from "../src/relay/wire.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { newDevice, pairedClient } from "./client.mjs";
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
// ---- two whole hosts, each with a token of its own, that work together with no client there (peers/peers.ts)
{
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  const mk = (name, token) => startHost({ dir: join(home, name), name, work: join(home, `${name}-w`), port: 0, origins: [], relay: { url: relay, token }, site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: (l) => lines.push(l) });
  const Hs = [mk("one", process.env.HOST_TOKEN), mk("two", process.env.CLIENT_TOKEN)], keysOf = (x) => x.transport.keys;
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
