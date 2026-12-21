// ci: web-runner order=609 runner=bun
// The page's side of P1 (web/workspace/hostlink): this browser's device key (non-extractable WebCrypto X25519, no
// fallback), the pairing link (in the fragment only), and the page's client against the real relay program and a real
// host transport (host/src): pairing with the host's code through the relay, the host's key pinned from the link,
// reconnecting by the device key alone, over loopback too, and forgetting a host (the host drops the key).
//   bun web/workspace/hostlink/test-hostlink.mjs
import { x25519 } from "@noble/curves/ed25519.js";
import { join } from "node:path";
import { tokenHash, TOKENS } from "../../../host/src/relay/admission.ts";
import { pairingUrl } from "../../../host/src/link/pair-link.ts";
import { writeState } from "../../../host/src/state-file.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { b64u, connectHost, hello } from "./host-client.ts";
import { forgetHost, hostRecords, openHost, pairFromLink } from "./hosts.ts";
import { allowedRelay, readPairing, scrubbed } from "./pair-url.ts";

const { ok, done } = check("hostlink");
const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async () => { k = undefined; } }; };
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const rejects = async (p) => { try { await p; return false; } catch { return true; } };

// ---- the device key
{
  const store = memStore();
  const d = await deviceKey(store);
  const kept = await store.get();
  ok(kept.privateKey.extractable === false && kept.privateKey.algorithm.name === "X25519", "the device key is WebCrypto X25519, made non-extractable");
  ok(await rejects(crypto.subtle.exportKey("pkcs8", kept.privateKey)) && await rejects(crypto.subtle.exportKey("jwk", kept.privateKey)) && await rejects(crypto.subtle.exportKey("raw", kept.privateKey)), "exportKey of its private half fails (pkcs8, jwk, raw)");
  ok(d.publicRaw.length === 32 && b64u((await deviceKey(store)).publicRaw) === b64u(d.publicRaw), "the same key every time (kept), its public half 32 bytes");
  const peer = x25519.utils.randomSecretKey(), peerPub = x25519.getPublicKey(peer);
  const k = await d.noiseKey([peerPub]);
  ok(b64u(k.dh(peerPub)) === b64u(x25519.getSharedSecret(peer, d.publicRaw)), "its shared secret with a peer, worked out by WebCrypto, is X25519's");
  ok(k.dh(x25519.getPublicKey(x25519.utils.randomSecretKey())) === null, "a peer not worked out gives no secret (the core then refuses the handshake)");
  const real = crypto.subtle.generateKey.bind(crypto.subtle);
  crypto.subtle.generateKey = async () => { throw new Error("no X25519 here"); };
  const empty = memStore();
  let msg = "";
  try { await deviceKey(empty); } catch (e) { msg = e.message; }
  crypto.subtle.generateKey = real;
  ok(/can't hold a Sagebrush device key/.test(msg) && (await empty.get()) === undefined, "without WebCrypto X25519: a plain failure, and no fallback key kept", msg);
}

// ---- the pairing link: the fragment, never the query
{
  const q = "pair=ABCDEFGHIJKLMNOPQRSTUVWXYZ&host=abcdefghijklmnopqrstuvwxyz&key=" + "A".repeat(43) + "&relay=wss%3A%2F%2Frelay.example&port=41999";
  const url = pairingUrl("https://sagebrush.example", q);
  ok(url === `https://sagebrush.example/agents/#${q}` && !new URL(url).search, "the host's link puts the pairing in the fragment, nothing in the query", url);
  const r = readPairing(url);
  ok(r.pairing?.code === "ABCDEFGHIJKLMNOPQRSTUVWXYZ" && r.pairing.host === "abcdefghijklmnopqrstuvwxyz" && r.pairing.relay === "wss://relay.example" && r.pairing.port === 41999, "the page reads it from the fragment", r);
  const inQuery = readPairing(`https://sagebrush.example/agents/?${q}`);
  ok(typeof inQuery.refused === "string" && /servers can log/.test(inQuery.refused), "a link with the pairing in its query: refused", inQuery);
  ok(readPairing(`https://sagebrush.example/agents/?host=abcdefghijklmnopqrstuvwxyz&pair=X`).refused, "…any host pairing's fields in the query");
  ok(readPairing("https://sagebrush.example/agents/?pair=ABC&port=4100").none, "a sagebrush-agent's own loopback link (?pair=&port=, ../pair-link.ts's) isn't a host's: left alone");
  const s = new URL(scrubbed(`https://sagebrush.example/agents/?pair=X&host=y&keep=1#${q}&other=2`));
  ok(!s.searchParams.has("pair") && s.searchParams.get("keep") === "1" && !/pair=|key=|host=/.test(s.hash) && /other=2/.test(s.hash), "scrubbed: every pairing field gone from the address, the rest kept", s.toString());
  ok(readPairing(url.replace("wss%3A%2F%2F", "https%3A%2F%2F")).refused && readPairing(url.replace("wss%3A%2F%2Frelay.example", "ws%3A%2F%2Frelay.example")).refused, "a relay that isn't wss: (or ws: on loopback) is refused");
  ok(allowedRelay("wss://relay.example", ["wss://relay.example"]) && !allowedRelay("wss://relay.example.evil", ["wss://relay.example"]) && !allowedRelay("wss://other.example", ["wss://relay.example"]) && allowedRelay("ws://127.0.0.1:41970", []), "a relay is allowed only by exact origin (or on loopback)");
  let threw = false; try { pairingUrl("http://sagebrush.example", q); } catch { threw = true; }
  ok(threw, "the host makes links only for an https: site (or http: on loopback)");
}

// ---- against the relay program and a host
const home = tempHome();
const HOST_TOKEN = "host-" + crypto.randomUUID(), CLIENT_TOKEN = "client-" + crypto.randomUUID();
const tokens = join(home, "tokens.json");
writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(HOST_TOKEN), account: "acct" }, { sha256: tokenHash(CLIENT_TOKEN), account: "acct" }] });
const rport = await freePort();
const front = `ws://127.0.0.1:${rport}`;
const out = [];
const relay = spawnTracked(process.execPath, [new URL("../../../host/src/relay/main.ts", import.meta.url).pathname, "--port", String(rport), "--origin", front, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] });
relay.stdout.on("data", (b) => out.push(String(b)));
relay.stderr.on("data", (b) => out.push(String(b)));
ok(await until(() => out.join("").includes("listening"), 10_000), "the relay program starts", out.join(""));
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p) => ({ said: p?.text }) });
const H = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "lab box" }, relay: { url: front, token: HOST_TOKEN }, loopback: { port: await freePort(), origins: [] }, log: () => {} });
ok(await until(() => H.link.up, 10_000), "the host registers at the relay");

const storage = memStorage();
const device = await deviceKey(memStore());
const opts = { device, relays: [], storage, token: async () => CLIENT_TOKEN, name: "test browser" };
{
  const { query } = H.pairing();
  const p = readPairing(pairingUrl("https://sagebrush.example", query)).pairing;
  const relayOnly = { ...p, port: undefined };
  const noToken = await pairFromLink(relayOnly, { ...opts, token: async () => undefined });
  ok(!noToken.ok && /4403|admitted/.test(noToken.message) && hostRecords(storage).length === 0, "without the account's token the relay refuses the client, and nothing is kept", noToken);
  const wrongKey = await pairFromLink({ ...relayOnly, key: b64u(x25519.getPublicKey(x25519.utils.randomSecretKey())) }, opts);
  ok(!wrongKey.ok && hostRecords(storage).length === 0, "a link with another key than the host's: no channel (the key is pinned), nothing kept", wrongKey);
}
{
  const { query } = H.pairing();
  const p = readPairing(pairingUrl("https://sagebrush.example", query)).pairing;
  const r = await pairFromLink(p, opts);
  ok(r.ok && r.record.name === "lab box" && r.record.id === H.keys.id && r.record.relay === front && hostRecords(storage).length === 1, "pairing from the link through the relay, with the host's code: the host kept, by its name", r);
  ok(!JSON.stringify(hostRecords(storage)).includes(p.code) && !/session|secret/i.test(JSON.stringify(hostRecords(storage))), "the kept record holds no code and no secret");
  const again = await pairFromLink(p, { ...opts, device: await deviceKey(memStore()), storage: memStorage() });
  ok(!again.ok, "the code works once: another browser can't pair with it again", again);
}
const rec = hostRecords(storage)[0];
{
  const o = await openHost(rec, opts);
  ok("client" in o && o.hello.result?.paired === "known", "reconnecting by the device key alone, through the relay", o);
  const list = await o.client.call("device.list");
  ok(list.result?.devices?.some((d) => d.current && d.name === "test browser" && d.kind === "browser"), "the host lists this browser, kind browser, by its name", list.result);
  ok((await o.client.call("chat.echo", { text: "hi" })).result?.said === "hi", "and a call goes through");
  o.client.close();
  const loop = await openHost({ ...rec, relay: undefined, port: H.loopbackPort }, opts);
  ok("client" in loop && loop.hello.result?.paired === "known", "the same device key over the host's loopback way in", loop);
  if ("client" in loop) loop.client.close();
  const other = await openHost(rec, { ...opts, device: await deviceKey(memStore()) });
  ok("failed" in other, "another browser's key, without a code: refused", other);
}
{
  const f = await forgetHost(rec, opts);
  ok(f.removedAtHost && hostRecords(storage).length === 0, "forgetting the host: the host drops this browser's key, and the record goes", f);
  const back = await connectHost({ host: rec.id, key: rec.key, way: { relay: front } }, { ...opts });
  const h = "client" in back ? await hello(back.client) : null;
  ok(h?.error?.data?.reason === "removed", "…so the host refuses its key from then on", h);
}

H.stop();
relay.kill();
cleanup();
done();
