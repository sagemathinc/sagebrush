// Two hosts that have long been connected with each other: one loses its registration at the relay, and at the same moment the
// other's call to it breaks, while its own call to the other lives on. So the other hears that it isn't there, and nobody tells it
// when it is again: it has to ask again by itself, soon, and not as of a computer that's switched off (peers.ts hostAwayMs).
//   bun host/test/test-old-pair.mjs
// ci: checks.1 order=115 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { chmodSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { DEFAULTS } from "../src/defaults.ts";
import { textOf } from "../src/global/records.ts";
import { startHost } from "../src/main.ts";
import { openAdmission } from "../src/relay/admission.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u } from "../src/relay/wire.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

const { ok, done } = check("old-pair");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
chmodSync(join(STUBS, "claude"), 0o755);
DEFAULTS.hostAwayMs = 60_000;
const port = await freePort(), url = `ws://127.0.0.1:${port}`, TOKEN = "t".repeat(32), relay = startRelay({ origin: url, port: 0, admit: openAdmission });
// (the way to the relay: what goes through, by what it asked for; hold: one host's registration waits; refused: calls to it that are over)
const socks = new Set(); let hold = null;
createServer((c) => {
  c.on("error", () => {});
  c.once("data", (d) => {
    c.pause(); const path = /^GET (\S+)/.exec(String(d))?.[1] ?? "", go = () => {
      const to = connect(relay.port, "127.0.0.1"), s = { path, c, calls: hold && path.startsWith(`/v1/connect?host=${hold.id}`) ? hold : null }; socks.add(s); to.on("error", () => {}); to.write(d); c.pipe(to); to.pipe(c);
      c.on("close", () => { to.destroy(); socks.delete(s); if (s.calls) s.calls.refused++; }); to.on("close", () => c.destroy());
    };
    if (hold && path.startsWith(`/v1/host?host=${hold.id}`)) hold.later.push(go); else go();
  });
}).listen(port, "127.0.0.1");
setTimeout(() => { console.log("FAIL it finished within two minutes"); process.exit(1); }, 100_000).unref();
const start = (dir, name) => startHost({ dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], relay: { url, token: TOKEN }, site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
const A = start("a", "Studio"), B = start("b", "Big server"), up = (H) => H.transport.link.up, on = (H) => H.peers.list().hosts.filter((x) => x.connected).length;
ok(await until(() => up(A) && up(B), 15_000), "two hosts at the relay");
const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), dev = newDevice();
const word = async (H, name) => { const r = { v: 2, kind: "host", of: b64u(H.transport.keys.noise.raw), after: [], n: 1, by: { key }, data: { id: H.transport.keys.id, name, linked: true } }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
const intro = [await word(A, "Studio"), await word(B, "Big server")], chats = [];
for (const H of [A, B]) {
  const { client } = await pairedClient({ url: `${url}/v1/connect?host=${H.transport.keys.id}`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", code: H.pairingLink().code });
  await client.call("global.hello", { key }); await client.call("global.give", { records: intro });
  chats.push((await client.call("chat.create", { agent: "claude", title: "t" })).result.conversation.id);
  await client.call("device.leave", {}); await client.closed;
}
const [one, there] = chats;
for (const [H, c, handle] of [[A, one, "first"], [B, there, "reader"]]) if (!H.messages.setAgent(c, { handle, tags: ["tide"] }).ok) throw new Error(handle);
ok(await until(() => on(A) === 1 && on(B) === 1, 15_000), "they're connected with each other");
const send = async (c, text, H = A) => (await H.tools.call(c, "send_message", { to: "reader@big-server", text, priority: "low" })).text;
const texts = (H, c, method) => H.chats.get(c).after(0, 1e6).filter((e) => e.method === method);
ok(/^Delivered/.test(await send(one, "before")), "a message arrives");


// (longer ago than a host waits for one that isn't there)
const clock = performance.now.bind(performance); performance.now = () => clock() + DEFAULTS.hostAwayMs + 1000;
const b = B.transport.keys.id, cut = (what) => { const l = [...socks].filter((s) => s.path.startsWith(`/v1/${what}?host=${b}`)); for (const s of l) s.c.destroy(); return l.length; };
hold = { id: b, later: [], refused: 0 }; const { later } = hold, held = hold;
ok(cut("host") === 1 && await until(() => relay.stats().hosts === 1, 15_000), "one's registration breaks", relay.stats());
ok(cut("connect") === 1 && await until(() => !on(A), 15_000), "…and the other's call to it", on(A));
ok(await until(() => held.refused > 0 && later.length > 0, 15_000) && !up(B) && !on(A) && on(B) === 1, "the other calls again, and hears that it isn't there; its own call lives on", [held.refused, later.length, up(B), on(A), on(B)]);
const wrote = await send(one, "meanwhile"); ok(/^Held/.test(wrote), "a message to it waits", wrote);
hold = null; for (const f of later) f();
ok(await until(() => up(B), 15_000) && await until(() => on(A) === 1, 20_000), "it's back, and the other is connected to it soon", [up(B), on(A)]);
ok(await until(() => texts(B, there, "chat.message").some((e) => e.params.text.includes("meanwhile")), 15_000) && texts(B, there, "chat.message").filter((e) => e.params.text.includes("meanwhile")).length === 1, "…and the message is there, once");
A.stop(); B.stop(); relay.stop?.();
done();
