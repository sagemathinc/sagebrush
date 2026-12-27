// What the suites of agents outside share (docs/outside.md): the relay as a program of its own, whole hosts with stand-in
// agents, and the person's browser, which pairs with them and signs who's let in.
import { webcrypto } from "node:crypto";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { tokenHash, TOKENS } from "../src/relay/admission.ts";
import { b64u } from "../src/relay/wire.ts";
import { writeState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { freePort, spawnTracked } from "./kit.mjs";

const STUBS = new URL("./stubs/", import.meta.url).pathname;
export const P1 = `pj-${"a".repeat(16)}`, P2 = `pj-${"b".repeat(16)}`;

/** The relay, that lets in who has a token; `origin`: that of the site it's reached at. again: started anew on its port. */
export async function relayAt(home, origin) {
  const keys = [], said = () => writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(token), account: "acct-me" }], keys });
  const token = `outside-${crypto.randomUUID()}`, port = await freePort(), url = `ws://127.0.0.1:${port}`, tokens = join(home, "tokens.json");
  said();
  let p;
  const start = async () => { p = spawnTracked(process.execPath, [new URL("../src/relay/main.ts", import.meta.url).pathname, "--port", String(port), "--origin", origin ?? url, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] }); await new Promise((r) => p.stdout.on("data", (b) => /listening/.test(String(b)) && r())); };
  await start();
  return { url, token, at: { url, token }, /** a key let in, as the site's page asks it to; and not any more (what's open stays: only the hosted relay ends that) */ letKey(id) { keys.push({ id, account: "acct-me" }); said(); }, noKey(id) { keys.splice(keys.findIndex((k) => k.id === id), 1); said(); }, stop: () => new Promise((r) => { p.once("exit", r); p.kill("SIGKILL"); }), again: start };
}

/** A whole host. */
export function hostAt(home, relay, dir, name, more = {}) {
  chmodSync(join(STUBS, "claude"), 0o755);
  const lines = [], H = startHost({ dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], relay: relay.at, site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: (l) => lines.push(l), peers: { awayMs: 2000, retryMs: 500 }, ...more });
  return Object.assign(H, { lines, called: name, keyOf: b64u(H.transport.keys.noise.raw), idOf: H.transport.keys.id });
}

/** The person's browser: its signing key, and what it says. */
export async function person(relay) {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), device = newDevice(), last = new Map();
  const sign = async (kind, of, data) => { const was = last.get(of), r = { v: 2, kind, of, after: was ? [idOf(was)] : [], n: 1 + (was?.n ?? 0), by: { key }, data }, s = { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; last.set(of, s); return s; };
  return {
    key, sign, device,
    /** paired with a host: a connection to it, that said the browser's key; near: at its own port */
    async pair(H, near = false) { const id = H.transport.keys.id, { client } = await pairedClient({ url: near ? `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush` : `${relay.url}/v1/connect?host=${id}`, hostId: id, hostKey: H.transport.keys.noise.raw, token: near ? undefined : relay.token, device }, { kind: "browser", code: H.pairingLink().code }); const r = await client.call("global.hello", { key }); if (r.error) throw new Error(r.error.message); return client; },
    host: (H, linked = true) => sign("host", H.keyOf, { id: H.idOf, name: H.called, linked }),
    lets: (a, projects = [P1], more = {}) => sign("outside", a.key, { name: a.name ?? "sagebrush", computer: a.computer ?? "work laptop", id: a.id, on: true, projects, ...more }),
    project: (id, name) => sign("project", id, { name }),
  };
}
export const give = async (client, ...records) => { const r = await client.call("global.give", { records }); if (r.error || r.result.refused.length) throw new Error(JSON.stringify(r)); return r; };
/** A conversation with a name and projects. */
export async function agentOn(H, client, handle, tags = [P1]) { const c = (await client.call("chat.create", { agent: "claude", title: handle })).result.conversation.id, r = H.messages.setAgent(c, { handle, tags }); if (!r.ok) throw new Error(r.why); return c; }
export const tool = async (H, chat, name, args = {}) => (await H.tools.call(chat, name, args)).text;
/** What came into a conversation from other agents. */
export const came = (H, chat) => H.chats.get(chat).after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.author === "agent").map((e) => e.params);
