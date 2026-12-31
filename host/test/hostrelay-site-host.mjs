// The host and the page of web/cloud/hostrelay/test-hostrelay-site.mjs: a Sagebrush host (host/src/transport.ts)
// linked to the hosted relay at RELAY (the site Worker in Miniflare, the relay under /relay), its pairing link made for
// the site at SITE, and the Agents page's own code (web/workspace/hostlink) reading that link and pairing through
// exactly the relay it names: nothing here builds a relay path by hand. Then a second host started with the link's
// relay field as its relay URL. Prints one JSON line of results; the Node suite checks them. Not a suite of its own.
//   SITE=http://127.0.0.1:PORT RELAY=http://127.0.0.1:PORT/relay HOST_TOKEN=... CLIENT_TOKEN=... TWO_TOKEN=... bun host/test/hostrelay-site-host.mjs
import { join } from "node:path";
import { pairingUrl } from "../src/link/pair-link.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { deviceKey } from "../../web/workspace/hostlink/device-key.ts";
import { connectHost, socketUrl } from "../../web/workspace/hostlink/host-client.ts";
import { hostRecords, openHost, pairFromLink } from "../../web/workspace/hostlink/hosts.ts";
import { allowedRelay, readPairing } from "../../web/workspace/hostlink/pair-url.ts";
import { tempHome, until } from "./kit.mjs";

const out = {};
const home = tempHome();
const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; };
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p) => ({ said: p?.text }) });

// (the host: given the hosted relay's URL, origin plus /relay, as a person gives it; no loopback way in, so the page
//  can reach it only through the relay)
const H = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "site box" }, relay: { url: process.env.RELAY, token: process.env.HOST_TOKEN }, log: () => {} });
out.up = await until(() => H.link.up, 15_000);
out.id = H.keys.id;

// (its pairing link, as the host prints it, and the page's reading of it)
const link = pairingUrl(process.env.SITE, H.pairing().query);
const read = readPairing(link);
const p = read.pairing;
out.linkRelay = new URLSearchParams(new URL(link).hash.slice(1)).get("relay");
out.pageRelay = p?.relay ?? null;
out.allowed = p ? allowedRelay(p.relay, []) : false;
out.dials = p ? socketUrl({ host: p.host, key: p.key, way: { relay: p.relay } }) : null;

const device = await deviceKey(memStore());
const storage = memStorage();
const opts = { device, relays: [], storage, token: async () => process.env.CLIENT_TOKEN, name: "site browser" };
// (the old form, the relay's bare origin: the page's connect to it doesn't reach the relay on the site)
if (p) {
  const bare = await connectHost({ host: p.host, key: p.key, way: { relay: new URL(p.relay).origin } }, { device, token: opts.token, handshakeMs: 5000 });
  out.bare = "failed" in bare ? bare.failed.code : "connected";
  if ("client" in bare) bare.client.close();
}
// (the page pairs from the link, through exactly the relay it names)
const r = p ? await pairFromLink(p, opts) : { ok: false, message: JSON.stringify(read) };
out.paired = r.ok === true;
out.pairMessage = r.ok ? null : r.message;
out.record = hostRecords(storage)[0]?.relay ?? null;
if (r.ok) {
  const o = await openHost(r.record, opts);
  out.known = "client" in o ? o.hello.result?.paired ?? null : null;
  out.echo = "client" in o ? (await o.client.call("chat.echo", { text: "through the site" })).result?.said === "through the site" : false;
  if ("client" in o) o.client.close();
}
H.stop?.();

// (a second host given the link's relay field itself as its relay URL: it registers there too)
if (p) {
  const H2 = startTransport({ stateDir: join(home, "state2"), verbs: new VerbTable(), host: { name: "box two" }, relay: { url: p.relay, token: process.env.TWO_TOKEN }, log: () => {} });
  out.up2 = await until(() => H2.link.up, 15_000);
  H2.stop?.();
}
console.log(JSON.stringify(out));
process.exit(0);
