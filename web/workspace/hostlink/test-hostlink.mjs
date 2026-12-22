// ci: web-runner order=609 runner=bun
// The page's side of P1 (web/workspace/hostlink): this browser's device key (non-extractable WebCrypto X25519, no
// fallback), the pairing link (in the fragment only), and the page's client against the real relay program and a real
// host transport (host/src): pairing with the host's code through the relay, the host's key pinned from the link,
// reconnecting by the device key alone, over loopback too, and forgetting a host (the host drops the key).
//   bun web/workspace/hostlink/test-hostlink.mjs
import { x25519 } from "@noble/curves/ed25519.js";
import { join } from "node:path";
import { tokenHash, TOKENS } from "../../../host/src/relay/admission.ts";
import { pairingQuery, pairingUrl } from "../../../host/src/link/pair-link.ts";
import { writeState } from "../../../host/src/state-file.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { b64u, connectHost, hello, socketUrl } from "./host-client.ts";
import { forgetHost, hostRecords, openHost, pairFromLink } from "./hosts.ts";
import { allowedRelay, ownRelay, pageRelays, readPairing, relayAddress, scrubbed, siteServesRelay } from "./pair-url.ts";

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
  // (every link the host can make, the page reads: each relay spelling the host's relay link accepts, either way in)
  const base = { code: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", host: "abcdefghijklmnopqrstuvwxyz", key: "A".repeat(43) };
  const shapes = [
    [{ relay: "wss://relay.example" }, "wss://relay.example"], [{ relay: "https://relay.example" }, "wss://relay.example"], [{ relay: "https://relay.example:8443/" }, "wss://relay.example:8443"],
    [{ relay: "ws://127.0.0.1:41970" }, "ws://127.0.0.1:41970"], [{ relay: "http://127.0.0.1:41970" }, "ws://127.0.0.1:41970"], [{ relay: "http://localhost:41970/" }, "ws://localhost:41970"],
    [{ relay: "https://relay.example", port: 41999 }, "wss://relay.example"], [{ port: 41999 }, undefined],
  ];
  const bad = shapes.filter(([w, want]) => { const r = readPairing(pairingUrl("https://sagebrush.example", pairingQuery({ ...base, ...w }))); return !r.pairing || r.pairing.relay !== want || r.pairing.port !== w.port || r.pairing.code !== base.code || (want && !allowedRelay(r.pairing.relay, ["wss://relay.example", "wss://relay.example:8443"])); });
  ok(bad.length === 0, "C3: every link shape the host makes (relay as wss:/https:/ws:/http:, with or without a port) is one the page reads and allows", bad);
  // (a relay under a base path, as the hosted relay is under /relay on its site: the link names the base whole, the page
  //  keeps it, allows it by its origin, and dials the connect path joined onto it, never the bare origin's /v1/connect)
  const site = readPairing(pairingUrl("https://sagebrush.example", pairingQuery({ ...base, relay: "https://dev.sagebrush.example/relay/" }))).pairing;
  ok(site?.relay === "wss://dev.sagebrush.example/relay", "a relay with a base path: the page reads the base whole (wss://.../relay)", site);
  ok(allowedRelay(site.relay, ["wss://dev.sagebrush.example"]) && !allowedRelay(site.relay, ["wss://other.example"]), "…allowed by its origin's being named, and not otherwise");
  const dial = socketUrl({ host: base.host, key: base.key, way: { relay: site.relay } });
  ok(dial === `wss://dev.sagebrush.example/relay/v1/connect?host=${base.host}`, "…and the page dials <base>/v1/connect", dial);
  ok(socketUrl({ host: base.host, key: base.key, way: { relay: "wss://relay.example" } }) === `wss://relay.example/v1/connect?host=${base.host}`, "a relay at its root: <origin>/v1/connect, as before");
  // (the page's own origin as a relay, on the hosts its build names (DEV's): over https: only, and only there)
  const dev = { protocol: "https:", host: "dev.sagebrush.example", hostname: "dev.sagebrush.example" };
  const mine = pageRelays([], ["dev.sagebrush.example"], dev);
  ok(JSON.stringify(mine) === '["wss://dev.sagebrush.example"]' && allowedRelay(site.relay, mine), "on a host named for it, the page's own origin is an allowed relay (wss://<host>/relay)", mine);
  ok(pageRelays(["wss://r.example"], ["dev.sagebrush.example"], { protocol: "https:", host: "sagebrush.example", hostname: "sagebrush.example" }).join() === "wss://r.example" && !allowedRelay("wss://sagebrush.example/relay", pageRelays([], ["dev.sagebrush.example"], { protocol: "https:", host: "sagebrush.example", hostname: "sagebrush.example" })), "on any other host, only the named origins (production's page doesn't use its own)");
  ok(pageRelays([], ["dev.sagebrush.example"], { ...dev, protocol: "http:" }).length === 0 && pageRelays([], ["dev.sagebrush.example"], undefined).length === 0, "…and not over http:, nor with no location");
  ok(JSON.stringify(pageRelays([], ["dev.sagebrush.example"], { protocol: "https:", host: "dev.sagebrush.example:8443", hostname: "dev.sagebrush.example" })) === '["wss://dev.sagebrush.example:8443"]', "…its own origin exactly, port and all");
  // (Codex #21808 r1: a link's relay that the URL parser would resolve to another base, or that has an empty query or
  //  fragment delimiter, is refused, never normalised: by relayAddress, by readPairing, and so never saved or dialed)
  const tricky = ["wss://r.example/relay/%2e%2e", "wss://r.example/relay/%2E%2E", "wss://r.example/relay/%2e.", "wss://r.example/relay/.%2E", "wss://r.example/relay/%2E/child",
    "wss://r.example/relay?", "wss://r.example/relay#", "wss://r.example?", "wss://r.example#", "wss://r.example/relay/..", "wss://r.example/relay/.", "wss://r.example/relay/./child",
    "wss://r.example/a/../relay", "ws://127.0.0.1:41970/relay/%2e%2e", "ws://127.0.0.1:41970/relay?"];
  const kept = tricky.filter((r) => relayAddress(r) !== null);
  ok(kept.length === 0, "relayAddress refuses encoded or plain dot segments and empty ? or # delimiters (remote and loopback)", kept);
  const readOk = tricky.filter((r) => !readPairing(url.replace("wss%3A%2F%2Frelay.example", encodeURIComponent(r))).refused);
  ok(readOk.length === 0, "…and a pairing link naming any of them is refused", readOk);
  ok(tricky.every((r) => !allowedRelay(r, ["wss://r.example"])), "…and none is an allowed relay, even on an allowed origin");
  const saved = (relay) => { const st = memStorage(); st.setItem("sb-hosts-v1", JSON.stringify([{ id: base.host, name: "x", key: base.key, relay, paired: 1 }])); return hostRecords(st).length; };
  ok(saved("wss://r.example/relay/%2e%2e") === 0 && saved("wss://r.example/relay?") === 0 && saved("wss://r.example/relay") === 1, "…and a saved record holding one is dropped (a clean base is kept)");
  ok(["wss%3A%2F%2Fr.example%2Frelay%3Fx%3D1", "wss%3A%2F%2Fr.example%2Frelay%23x", "wss%3A%2F%2Fu%3Ap%40r.example%2Frelay"].every((r) => readPairing(url.replace("wss%3A%2F%2Frelay.example", r)).refused), "a link's relay with a query, a fragment or credentials: refused");
}

// ---- a self-hosted site's own relay: the page's origin plus /relay, only where the site says it serves it
{
  const loc = (href) => { const u = new URL(href); return { protocol: u.protocol, host: u.host, hostname: u.hostname, origin: u.origin }; };
  const own = (href) => ownRelay(loc(href));
  ok(own("https://math.example.edu/agents/") === "wss://math.example.edu/relay" && own("https://math.example.edu:8443/") === "wss://math.example.edu:8443/relay", "over https: the page's own host and port, wss:, plus /relay");
  ok(own("http://site.localhost:8787/") === "ws://site.localhost:8787/relay" && own("http://localhost:1/") === "ws://localhost:1/relay" && own("http://127.0.0.1:1/") === "ws://127.0.0.1:1/relay" && own("http://[::1]:1/") === "ws://[::1]:1/relay", "over http: from this computer (localhost, 127.0.0.1, [::1], a .localhost name): ws:, the same host and port");
  const none = ["http://192.168.1.5:8787/", "http://10.0.0.2/", "http://math/", "http://math.example.edu/", "http://notlocalhost/", "http://site.localhost.example.edu/", "http://127.0.0.2/", "file:///x"].filter((h) => own(h) !== null);
  ok(none.length === 0, "over http: from any other address or name (a LAN address, a plain name): none", none);
  const at = loc("https://math.example.edu/"), mine = [own("https://math.example.edu/")];
  ok(allowedRelay("wss://math.example.edu/relay", mine, at), "the site's own relay, named: allowed");
  const others = ["wss://math.example.edu", "wss://math.example.edu/relay2", "wss://math.example.edu/relay/x", "wss://math.example.edu/other/relay", "wss://math.example.edu/Relay", "wss://math.example.edu:444/relay", "wss://evil.example/relay", "ws://math.example.edu/relay"].filter((r) => allowedRelay(r, mine, at));
  ok(others.length === 0, "…and nothing else: no other path on the same origin, no other port, no other origin", others);
  ok(!allowedRelay("wss://math.example.edu/relay", [], at), "…and not without the site's word");
  const local = loc("http://site.localhost:8787/"), lmine = [own("http://site.localhost:8787/")];
  ok(allowedRelay("ws://site.localhost:8787/relay", lmine, local) && !allowedRelay("ws://site.localhost:8787/relay", [], local) && !allowedRelay("ws://site.localhost:8787/x", lmine, local) && !allowedRelay("ws://other.localhost:8787/relay", lmine, local) && !allowedRelay("ws://site.localhost:9000/relay", lmine, local), "the same on http://site.localhost: that relay only, and only with the site's word");
  ok(!allowedRelay("ws://127.0.0.1:8787/relay", [], loc("http://127.0.0.1:8787/")) && allowedRelay("ws://127.0.0.1:41970", [], loc("http://127.0.0.1:8787/")), "a page on loopback: its own origin needs the site's word too; a relay program on another port doesn't");

  const linkTo = (r) => pairingUrl("https://sagebrush.example", pairingQuery({ code: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", host: "abcdefghijklmnopqrstuvwxyz", key: "A".repeat(43), relay: "wss://r.example" })).replace("wss%3A%2F%2Fr.example", encodeURIComponent(r));
  const hosted = loc("https://sagebrush.example/");
  ok(readPairing(linkTo("ws://site.localhost:8787/relay"), local).pairing?.relay === "ws://site.localhost:8787/relay" && [hosted, at, loc("http://site.localhost:9000/"), loc("http://127.0.0.1:8787/"), undefined].every((l) => readPairing(linkTo("ws://site.localhost:8787/relay"), l).refused), "a link's ws: .localhost relay is read only on that very page: any other site, a hosted one too, refuses the link at once");
  const answer = (body, o = {}) => async (url, init) => {
    answer.asked = { url, init };
    const r = new Response(typeof body === "string" ? body : JSON.stringify(body), { status: o.status ?? 200, headers: { "content-type": o.type ?? "application/json", ...(o.cache === null ? {} : { "cache-control": o.cache ?? "no-store" }) } });
    Object.defineProperty(r, "url", { value: o.url ?? "https://math.example.edu/api/share/me" });
    Object.defineProperty(r, "redirected", { value: o.redirected ?? false });
    return r;
  };
  ok((await siteServesRelay(at, answer({ account_id: "a", relay: "self" }))) === true, "the site's account answer says relay \"self\": yes");
  ok(answer.asked.url === "/api/share/me" && answer.asked.init.cache === "no-store" && answer.asked.init.credentials === "same-origin" && answer.asked.init.redirect === "error", "…asked of the page's own origin, never from a cache, no redirect followed", answer.asked);
  const nos = {
    missing: answer({ account_id: "a" }), true: answer({ relay: true }), "an address": answer({ relay: "wss://evil.example/relay" }), "its own address": answer({ relay: "wss://math.example.edu/relay" }), Self: answer({ relay: "Self" }), "self ": answer({ relay: "self " }), "a list": answer({ relay: ["self"] }),
    "a list as the answer": answer(["self"]), null: answer("null"), "a string": answer('"self"'), "not JSON": answer("self"), HTML: answer("<!doctype html>", { type: "text/html" }), "JSON sent as HTML": answer({ relay: "self" }, { type: "text/html" }),
    401: answer({ relay: "self" }, { status: 401 }), 500: answer({ relay: "self" }, { status: 500 }), "may be stored": answer({ relay: "self" }, { cache: null }), "max-age": answer({ relay: "self" }, { cache: "max-age=60" }),
    "another origin's": answer({ relay: "self" }, { url: "https://evil.example/api/share/me" }), redirected: answer({ relay: "self" }, { redirected: true }), "a network error": async () => { throw new TypeError("failed"); }, "__proto__'s": answer('{"__proto__":{"relay":"self"}}'),
  };
  const yes = [];
  for (const [k, ask] of Object.entries(nos)) if ((await siteServesRelay(at, ask)) !== false) yes.push(k);
  ok(yes.length === 0, `anything else is a no (${Object.keys(nos).length} answers: missing, another value, HTML, an error, one that may be stored, another origin's)`, yes);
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
// ---- the ways in, failing cleanly (Codex round 1)
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r("still pending"), ms))]);
{
  // (C3: a host given the relay's http: spelling makes a link this page reads and pairs with)
  const H2 = startTransport({ stateDir: join(home, "state2"), verbs: new VerbTable(), host: { name: "box two" }, relay: { url: front.replace(/^ws/, "http"), token: HOST_TOKEN }, log: () => {} });
  ok(await until(() => H2.link.up, 10_000), "C3: a second host registers with the relay's http: spelling");
  const read = readPairing(pairingUrl("https://sagebrush.example", H2.pairing().query));
  const r2 = read.pairing ? await pairFromLink(read.pairing, { ...opts, storage: memStorage() }) : read;
  ok(r2.ok === true && r2.record.relay === front, "C3: …its link is read (relay as ws:) and pairing through it works", r2);
  H2.stop();
}
{
  // (C4: a connection that closes at hello isn't a client)
  const closing = async () => ({ client: { call: async () => ({ closed: { code: 4410, reason: "the host is stopping" } }), close() {}, closed: Promise.resolve({ code: 4410, reason: "" }) } });
  const o = await openHost(rec, { ...opts, connect: closing });
  ok("failed" in o && /stopping/.test(o.failed), "C4: reconnect where the host closes at hello: a failure, never a closed client", o);
}
const dead = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })), websocket: { message() {}, open() {} } });
const deadRelay = `ws://127.0.0.1:${dead.port}`;
{
  // (C5: a relay that takes the socket but never answers: the handshake times out, and loopback is used)
  const t0 = Date.now();
  const o = await within(openHost({ ...rec, relay: deadRelay, port: H.loopbackPort }, { ...opts, handshakeMs: 400 }), 5000);
  ok(o !== "still pending" && "client" in o && o.hello.result?.paired === "known" && Date.now() - t0 < 4000, "C5: reconnect past a relay that never answers the handshake: bounded, then loopback", o === "still pending" ? o : { ms: Date.now() - t0, failed: o.failed });
  if (o !== "still pending" && "client" in o) o.client.close();
}
{
  // (C6: a sign-in that fails fails the relay only: loopback still works, for reconnect and for pairing)
  const offline = async () => { throw new Error("offline"); };
  let o; try { o = await openHost({ ...rec, port: H.loopbackPort }, { ...opts, token: offline }); } catch (e) { o = { threw: e.message }; }
  ok(o && "client" in o && o.hello.result?.paired === "known", "C6: reconnect with a failing sign-in: the relay is skipped, loopback used", o);
  if (o && "client" in o) o.client.close();
  const p = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  let r; try { r = await pairFromLink(p, { ...opts, token: offline, device: await deviceKey(memStore()), storage: memStorage() }); } catch (e) { r = { threw: e.message }; }
  ok(r?.ok === true && r.record.port === H.loopbackPort, "C6: pairing with a failing sign-in: through loopback", r);
}
{
  // (C8: a full localStorage: found before the host is asked; and a write that fails after hello undoes the pairing)
  const devices = () => H.sessions.list().devices.length;
  const full = { ...memStorage(), setItem: () => { throw new DOMException("quota", "QuotaExceededError"); } };
  const n0 = devices();
  const p = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  let r; try { r = await pairFromLink(p, { ...opts, device: await deviceKey(memStore()), storage: full }); } catch (e) { r = { threw: e.message }; }
  ok(r?.ok === false && /full/.test(r.message) && devices() === n0, "C8: storage full: refused before pairing, with why, and the host has no new device", r);
  // (a storage that takes the room check, then fails the record's own write: the room left between confirming and saving)
  const failing = (m) => { let writes = 0; return { ...m, setItem: (k, v) => { if (++writes >= 2) throw new DOMException("quota", "QuotaExceededError"); m.setItem(k, v); } }; };
  // (a NEW pairing whose record can't be written: the host keeps the key, the person is told, and the same link,
  //  opened again once there's room, finishes it: nothing is lost, and no key is left that can never pair again)
  const m = memStorage(), dev = await deviceKey(memStore());
  const p2 = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  let r2; try { r2 = await pairFromLink(p2, { ...opts, device: dev, storage: failing(m) }); } catch (e) { r2 = { threw: e.message }; }
  ok(r2?.ok === false && /open the same link again/.test(r2.message) && devices() === n0 + 1, "C8: a new pairing whose record can't be written: the host keeps it, and the person is told to open the link again", { r2, devices: devices(), n0 });
  let r3; try { r3 = await pairFromLink(p2, { ...opts, device: dev, storage: m }); } catch (e) { r3 = { threw: e.message }; }
  ok(r3?.ok === true && hostRecords(m).some((x) => x.id === p2.host) && devices() === n0 + 1, "C8 (Codex round 2, backlog): …the same link, once there's room, finishes the pairing (no second device)", { r3, devices: devices() });
  // (Codex round 2, item 8: a browser ALREADY paired pairs again with a fresh link, and its record's write fails:
  //  its pairing at the host stays, its record stays, and it still connects; a later fresh link works)
  const before = devices();
  const p4 = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  let r4; try { r4 = await pairFromLink(p4, { ...opts, device: dev, storage: failing(m) }); } catch (e) { r4 = { threw: e.message }; }
  ok(r4?.ok === false && /still paired/.test(r4.message) && devices() === before && hostRecords(m).some((x) => x.id === p4.host), "C8 (Codex round 2, item 8): an already-paired browser whose record can't be rewritten keeps its pairing at the host and its record", { r4, devices: devices(), before });
  const again = await openHost(hostRecords(m).find((x) => x.id === p4.host), { ...opts, device: dev });
  ok("client" in again && again.hello.result?.paired === "known", "…and it still connects with its key", "client" in again ? "ok" : again);
  if ("client" in again) again.client.close();
  const p5 = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  let r5; try { r5 = await pairFromLink(p5, { ...opts, device: dev, storage: m }); } catch (e) { r5 = { threw: e.message }; }
  ok(r5?.ok === true && devices() === before, "…and a fresh link pairs it again once there's room (never refused as removed)", r5);
}
{
  // (C5 for Forget: past a relay that never answers, the host still drops this browser)
  const f = await within(forgetHost({ ...rec, relay: deadRelay, port: H.loopbackPort }, { ...opts, handshakeMs: 400 }), 5000);
  ok(f !== "still pending" && f.removedAtHost, "C5: Forget past a relay that never answers: bounded, and the host drops the key over loopback", f);
}
dead.stop(true);
{
  const f = await forgetHost(rec, opts);
  ok(hostRecords(storage).length === 0, "forgetting the host: the record goes (the host dropped this browser's key just before)", f);
  const back = await connectHost({ host: rec.id, key: rec.key, way: { relay: front } }, { ...opts });
  const h = "client" in back ? await hello(back.client) : null;
  ok(h?.error?.data?.reason === "removed", "…so the host refuses its key from then on", h);
}

H.stop();
relay.kill();
cleanup();
done();
