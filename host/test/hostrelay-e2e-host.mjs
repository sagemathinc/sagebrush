// The host and a client of web/cloud/hostrelay/test-hostrelay-e2e.mjs: a Sagebrush host (host/src/transport.ts) linked
// to the hosted relay at RELAY (its Worker in Miniflare), a client pairing and calling through it, and what crossed.
// Prints one JSON line of results; the Node suite checks them. Not a suite of its own (no ci header).
//   RELAY=http://127.0.0.1:PORT/relay HOST_TOKEN=... CLIENT_TOKEN=... bun host/test/hostrelay-e2e-host.mjs
import { join } from "node:path";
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
out.mark = MARK;
out.lines = lines;
H.stop?.();
console.log(JSON.stringify(out));
process.exit(0);
