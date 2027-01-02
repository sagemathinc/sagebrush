// ci: web-runner order=609 runner=bun
// The page's side of P1 (web/workspace/hostlink): this browser's device key (non-extractable WebCrypto X25519, no
// fallback), the pairing link (in the fragment only), and the page's client against the real relay program and a real
// host transport (host/src): pairing with the host's code through the relay, the host's key pinned from the link,
// reconnecting by the device key alone, over loopback too, forgetting a host (the host drops the key), and sign-out's
// forgetHosts closing every open connection (and a pairing under way keeping nothing).
//   bun web/workspace/hostlink/test-hostlink.mjs
import { x25519 } from "@noble/curves/ed25519.js";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tokenHash, TOKENS } from "../../../host/src/relay/admission.ts";
import { pairingQuery, pairingUrl } from "../../../host/src/link/pair-link.ts";
import { writeState } from "../../../host/src/state-file.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { yesToAll } from "../../../host/test/host-yes.mjs";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";
import { deviceKey } from "./device-key.ts";
import { ASK_MS, b64u, connectHost, hello, portOf, socketUrl } from "./host-client.ts";
import { askNote, loopbackState, unanswered, whyNot } from "./loopback.ts";
import { DirectSocket, offerDirect, openDirect } from "./direct.ts";
import { directOf, sdpOf } from "../../../host/src/link/direct-offer.ts";
import { forgetHost, hostRecords, keepHost, keepPort, openHost, pairFromLink } from "./hosts.ts";
import { startRelay } from "../../../host/src/relay/relay.ts";
import { forgetHosts, HOSTS_KEY, linkEpoch } from "./sign-out.ts";
import { hostReleasesFrom, installLine, maySite, releaseFolder } from "./install-line.ts";
import { compare, losses, plain, readStatus, troubleWords, versionWords } from "./host-update.ts";
import { runOptions } from "../../../host/src/options.ts";
import { allowedRelay, ownRelay, pageRelays, readPairing, relayAddress, scrubbed, siteServesRelay } from "./pair-url.ts";

const { ok, done } = check("hostlink");
const memStore = () => { let k; return { get: async () => k, put: async (p) => (k ? "exists" : ((k = p), "put")), clear: async (was) => { if (!was || was === k) k = undefined; } }; };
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

// ---- the line that installs a host (install-line.ts), as a shell reads it and the host's own options take it
{
  const bin = tempHome();
  writeFileSync(join(bin, "curl"), `#!/bin/sh\necho "$@" > "${bin}/got"\necho 'for a in "$@"; do printf "%s\\n" "$a"; done'\n`, { mode: 0o755 });
  const sh = (line) => { const r = Bun.spawnSync(["/bin/sh", "-c", line], { env: { PATH: `${bin}:/usr/bin:/bin` }, cwd: bin }); return { args: r.stdout.toString().split("\n").slice(0, -1), err: r.stderr.toString(), curl: readFileSync(join(bin, "got"), "utf8").trim() }; };
  const line = installLine("https://get.example/host/dev", { site: "https://sage.example", relay: "wss://sage.example/relay" }), r = sh(line);
  const o = runOptions(r.args.slice(1));
  ok(r.curl === "-fsSL https://get.example/host/dev/install.sh" && r.args[0] === "https://get.example/host/dev" && o.relay === "wss://sage.example/relay" && o.site === "https://sage.example" && o.origins.join() === "https://sage.example", "the install line: the release folder, and the relay, site and origin as the host's options take them", { line, r, o });
  ok(sh(installLine("https://get.example/host/dev")).args.length === 1, "…over a host that's there: no options, so it keeps its own");
  { const own = sh(installLine("https://get.example/host/dev", { dir: "/srv/a b/it's $(x)" })).args; ok(own.length === 3 && own[1] === "--dir" && own[2] === "/srv/a b/it's $(x)", "…or, on a computer that may have several, the one in this folder", own); }
  const evil = "wss://x/'; touch pwned; '$(touch pwned)`touch pwned`&& [a]*\nz", e = sh(installLine("https://get.example/a", { site: "http://[::1]:80", relay: evil }));
  ok(e.args.join("\n") === ["https://get.example/a", "--relay", evil, "--site", "http://[::1]:80", "--origin", "http://[::1]:80"].join("\n") && !existsSync(join(bin, "pwned")), "…every word quoted: a shell runs nothing of it", e);
  {
    // (the line that asks for the relay token, in the shells a person may paste it into, each on a terminal of its own as
    //  `script` makes one, the token typed at its question: the install gets it, and nothing of it is on the screen, in the
    //  line, or left in the shell)
    const asks = installLine("https://get.example/host/dev", { site: "https://sage.example", relay: "wss://sage.example/relay", askToken: true });
    writeFileSync(join(bin, "curl"), `#!/bin/sh\necho 'echo "token=$SB_RELAY_TOKEN" > "${bin}/tok"; echo installed'\n`, { mode: 0o755 });
    writeFileSync(join(bin, "line"), `${asks}\necho "after=[$SB_RELAY_TOKEN]"\n`);
    ok(!/sbr_/.test(asks) && asks.includes("--relay wss://sage.example/relay"), "the line that asks for a relay token: the same options, and no token in it", asks);
    for (const shell of ["bash", "zsh", "dash", "fish"]) if (!Bun.which(shell)) console.log(`(no ${shell} here: the line isn't run in it)`);
    for (const shell of ["bash", "zsh", "dash", "fish"].filter((s) => Bun.which(s))) for (const typing of ["sbr_typed-here", ""]) {
      rmSync(join(bin, "tok"), { force: true });
      const t = Bun.spawn([Bun.which("script"), "-qec", `${Bun.which(shell)} ${join(bin, "line")}`, "/dev/null"], { env: { PATH: `${bin}:/usr/bin:/bin`, TERM: "dumb" }, cwd: bin, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
      let seen = "", typed = false; const text = new TextDecoder(), limit = setTimeout(() => t.kill(), 15_000);
      for await (const b of t.stdout) { seen += text.decode(b); if (!typed && /Relay token: /.test(seen)) { typed = true; await new Promise((r) => setTimeout(r, 300)); t.stdin.write(typing + "\n"); t.stdin.flush(); } }
      clearTimeout(limit);
      const got = existsSync(join(bin, "tok")) ? readFileSync(join(bin, "tok"), "utf8").trim() : null;
      if (!typing) ok(got === null && !/installed/.test(seen) && /after=\[\]/.test(seen), `…in ${shell}, with none typed: nothing is installed`, { got, seen });
      else ok(got === "token=sbr_typed-here" && /installed/.test(seen) && !/sbr_typed/.test(seen) && /after=\[\]/.test(seen), `…in ${shell}: asked for, never shown, given to the install alone`, { got, seen });
    }
  }
  const list = hostReleasesFrom("dev.example=https://get.example/host/dev/, https://get.example/host/stable");
  const on = (l, origin) => releaseFolder(l, new URL(origin));
  ok(on(list, "https://dev.example") === "https://get.example/host/dev" && on(list, "https://example.org") === "https://get.example/host/stable" && on(hostReleasesFrom("dev.example=https://get.example/x"), "https://example.org") === null && on([], "https://dev.example") === null, "the build's setting: a site's own folder first, then every site's; else none", list);
  ok(on(hostReleasesFrom("/agent-host"), "https://sage.example") === "https://sage.example/agent-host" && on(hostReleasesFrom("/agent-host"), "http://sage.example") === null, "a path: the site's own copy, over https: only (install.sh takes nothing else)");
  const bad = ["http://get.example/x", "https://get.example/a b", "https://get.example/$(x)", "https://u:p@get.example/", "https://get.example/x?y", "/a/../b", "//get.example/x", "ftp://x/y", "a b=https://get.example", "x=", "get.example"].filter((v) => { try { hostReleasesFrom(v); return true; } catch { return false; } });
  ok(bad.length === 0 && hostReleasesFrom(undefined).length === 0 && hostReleasesFrom(" ").length === 0, "a setting that isn't one fails the build; none is none", bad);
  ok(maySite("https://a.example") && maySite("http://127.0.0.1:8000") && maySite("http://sb.localhost:1") && !maySite("http://10.0.0.5:8000") && !maySite("null"), "only a site a host's pairing link may open");
}

// ---- what a host says of its version (host-update.ts)
{
  const S = (x) => versionWords(readStatus({ version: "0.1.3", status: "up to date", service: true, installed: true, url: true, ...x }));
  ok(compare("0.1.9", "0.1.10") < 0 && compare("0.1.0-dev", "0.1.0") < 0 && compare("0.1.3", "0.1.3") === 0, "versions compare by number");
  ok(S({}).text === "0.1.3, up to date" && S({}).check && S({ status: "ready 0.1.4", ready: "0.1.4" }).text === "0.1.3 · 0.1.4 is ready" && S({ status: "downloading 0.1.4" }).text === "0.1.3, downloading 0.1.4…", "a host's version, in a few words");
  ok(S({ status: "error HTTP 500", ready: "0.1.4" }).ready === "0.1.4" && S({ ready: "0.1.2" }).ready === undefined && S({ ready: "0.1.3" }).ready === undefined, "one downloaded before a failed look is still there to install; one not newer never is");
  ok(S({ status: "no updates (not installed from a release)", url: false }).hand && S({ service: false }).hand && S({ installed: false, ready: "0.1.4" }).ready === undefined, "a host that can't replace itself is updated by hand");
  // (the updater's own words for each failure, host/src/release/upgrade.ts)
  const words = [["the manifest expired 2026-01-01T00:00:00Z (an old release replayed, or updates frozen)", /past its date/], ["the manifest's signature doesn't match an accepted release key", /isn't signed/], ["the key statement isn't signed by the recovery key", /isn't signed/], ["this host has no release key built in", /isn't signed/],
    ["the manifest is for the dev channel, not this host's stable", /another channel/], ["0.1.4 has no build for darwin-x64", /no program for that kind of machine/], ["0.1.4 is already here (bin/current or bin/previous) with other bytes than the release's: not replaced", /number of one/],
    ["ENOSPC: no space left on device, write", /disk is full/], ["sagebrush-host-linux-x64's sha256 is aaaa…, not the manifest's bbbb…", /threw it away/], ["manifest.json: HTTP 404", /couldn't download/], ["the download stalled", /couldn't download/], ["Unable to connect. Is the computer able to access the url?", /couldn't download/], ["the manifest isn't JSON", /failed/]].filter(([w, re]) => !re.test(troubleWords(w)));
  ok(words.length === 0, "each of the updater's failures in plain words", words);
  ok([null, 5, "x", [], {}, { version: 3 }, { version: "1" }, { version: "0.1.3\n" }].every((x) => readStatus(x) === null) && readStatus({ version: "0.1.3", draining: { to: "x" }, note: "x", turns: -1 }).draining === undefined, "what isn't a host's status isn't read as one");
  const D = (d) => readStatus({ version: "0.1.3", draining: { to: "0.1.4", ...d } }).draining;
  ok(D({}).paused && D({ paused: true }).paused && !D({ paused: false }).paused && readStatus({ version: "0.1.3", notebooks: -1, terminals: "2" }).notebooks === undefined, "a host that waits for its turns begins no other, unless it says it still does");
  ok(readStatus({ version: "0.1.3", keeps: true }).keeps === true && [undefined, 1, "true", false].every((keeps) => !("keeps" in readStatus({ version: "0.1.3", keeps }))), "one that keeps what it's sent meanwhile says so; any other doesn't");
  const two = S({ twice: true }), upd = S({ twice: true, status: "error HTTP 500" });
  ok(two.text === "0.1.3, up to date" && two.check && /^Another computer is trying to run as this one, and is kept out .*Stop one of the two\..*revoke this computer's relay token/.test(two.detail) && /^Another computer .* It keeps running 0\.1\.3/.test(upd.detail) && S({}).detail === undefined, "another computer that asks to run as this host: said under the version, before what else there is, with the way back", [two, upd]);
  ok([undefined, 1, "true", false].every((twice) => !("twice" in readStatus({ version: "0.1.3", twice }))), "…and only when the host says so");
  ok(losses({}) === null && losses({ turns: 1 }).now === "stops 1 running turn" && losses({ turns: 2, notebooks: 1, terminals: 3 }).there === "2 running turns, 1 notebook with variables and 3 open terminals" && losses({ turns: 2, notebooks: 1, terminals: 3 }).now === "stops 2 running turns, loses 1 notebook's variables and ends 3 terminals", "what a restart would cut short, in words", losses({ turns: 2, notebooks: 1, terminals: 3 }));
  ok(plain("a\u202eb\n\tc\u0000d") === "a b c d" && [...plain("x".repeat(1e6), 50)].length === 50 && plain({}) === "", "a host's text: one line, cut short, no control or direction characters");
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
  {
    // (the two sites one build serves: each page allows its own origin's relay, never the other's)
    const { DEFAULT_RELAY_SELF_HOSTS, relaySelfHostsFrom } = await import("../../csp-policy.mts");
    const names = relaySelfHostsFrom(DEFAULT_RELAY_SELF_HOSTS), at = (h) => ({ protocol: "https:", host: h, hostname: h });
    const [d, p] = ["dev.sagebrush.space", "sagebrush.space"].map((h) => ({ h, allowed: pageRelays([], names, at(h)) }));
    ok(names.length === 2 && d.allowed.join() === "wss://dev.sagebrush.space" && p.allowed.join() === "wss://sagebrush.space", "one build serves DEV and production: each page allows the relay on its own origin alone", { d, p });
    ok(allowedRelay("wss://sagebrush.space/relay", p.allowed, at(p.h)) && !allowedRelay("wss://dev.sagebrush.space/relay", p.allowed, at(p.h)) && !allowedRelay("wss://sagebrush.space/relay", d.allowed, at(d.h)), "…production's page never uses DEV's relay, nor DEV's page production's");
    ok(["www.sagebrush.space", "sagebrush.space.example", "linux-dev.sagebrush.space"].every((h) => pageRelays([], names, at(h)).length === 0), "…and a page on any other host allows none");
  }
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
  ok([null, 0, "", ["wss://r.example/relay"]].every((r) => saved(r) === 0), "…as is one whose relay isn't a string (null: no way to reach the host)");
  // (an IPv6 relay: no policy can name one, so only the page's own origin is dialed; test-hostlink-page.mjs C- has a real one)
  const six = (relay, port, loc = { protocol: "http:", host: "127.0.0.1:8000", hostname: "127.0.0.1" }) => readPairing(pairingUrl("https://sagebrush.example", pairingQuery({ ...base, relay, port })), loc);
  const others = ["ws://[::1]:41970", "ws://[::1]:41970/relay", "wss://[::1]:41970", "wss://[2001:db8::1]/relay"];
  ok(others.every((r) => /IPv6 address/.test(six(r).refused) && six(r).refused.includes(r)), "a link whose only way is a relay at an IPv6 address: refused, and why", six(others[0]));
  ok(others.every((r) => { const p = six(r, 41999).pairing; return p?.port === 41999 && !("relay" in p); }), "…with a port too: that one is used, the relay left out", six(others[0], 41999));
  ok(six("ws://[::1]:8000/relay", undefined, { protocol: "http:", host: "[::1]:8000", hostname: "[::1]" }).pairing?.relay === "ws://[::1]:8000/relay", "…on the page's own origin: read as any other");
  const far = { protocol: "https:", host: "sagebrush.example", hostname: "sagebrush.example" }, asV6 = ["ws://[::ffff:127.0.0.1]:41970", "ws://[::ffff:7f00:1]:41970/relay"];
  ok(asV6.every((r) => { const p = six(r, 41999, far).pairing; return p?.port === 41999 && !("relay" in p); }) && asV6.every((r) => /IPv6 address/.test(six(r, undefined, far).refused)), "…127.0.0.1 written as IPv6: the same, its port used, or refused as an IPv6 address", [six(asV6[0], 41999, far), six(asV6[0], undefined, far)]);
  ok(["ws://[::ffff:10.0.0.1]:41970", "ws://[2001:db8::1]:41970", "ws://10.0.0.1:41970"].every((r) => /isn't a secure/.test(six(r, 41999, far).refused)), "…any other computer's address over ws: refused as before", six("ws://[::ffff:10.0.0.1]:41970", 41999, far));
  const v6 = (protocol) => ({ protocol, host: "[::1]", hostname: "[::1]" });
  ok([["ws://[::1]/relay", "https:"], ["wss://[::1]/relay", "http:"]].every(([r, on]) => { const p = six(r, 41999, v6(on)).pairing; return p?.port === 41999 && !("relay" in p); }) && six("ws://[::1]/relay", 41999, v6("http:")).pairing?.relay === "ws://[::1]/relay" && six("wss://[::1]/relay", 41999, v6("https:")).pairing?.relay === "wss://[::1]/relay", "…the same host on the other scheme's default port is another origin", [six("ws://[::1]/relay", 41999, v6("https:"))]);
  ok(["wss%3A%2F%2Fr.example%2Frelay%3Fx%3D1", "wss%3A%2F%2Fr.example%2Frelay%23x", "wss%3A%2F%2Fu%3Ap%40r.example%2Frelay"].every((r) => readPairing(url.replace("wss%3A%2F%2Frelay.example", r)).refused), "a link's relay with a query, a fragment or credentials: refused");
}

// ---- the script that says which Agents page this is before any module runs (web/agents/chats-early.js, first-paint.js by
//      it) has its own copy of what readPairing takes: the two agree, whatever the page, the relay and the port
{
  const src = readFileSync(new URL("../../agents/chats-early.js", import.meta.url), "utf8");
  const early = (href) => {
    const window = {};
    // (a browser that kept the page before this one: only a link that can pair says yes. It stops at its first mark)
    try { new Function("window", "location", "localStorage", "performance", src)(window, new URL(href), { getItem: () => "classic" }, { mark() { throw new Error("decided"); } }); } catch (e) { if (e.message !== "decided") throw e; }
    return window.__sbNext;
  };
  const PAGES = ["https://sagebrush.example", "http://127.0.0.1:8000", "http://localhost", "http://site.localhost:8787", "https://site.localhost", "http://[::1]:8000", "http://[::1]", "https://[::1]", "https://[2001:db8::1]", "http://[::ffff:127.0.0.1]:8000"];
  const HOSTS = ["relay.example", "127.0.0.1", "127.0.0.2", "localhost", "localhost.", "other.localhost", "10.0.0.1", "[::1]", "[0:0:0:0:0:0:0:1]", "[::ffff:127.0.0.1]", "[::ffff:7f01:203]", "[::ffff:10.0.0.1]", "[::ffff:192.168.0.1]", "[2001:db8::1]", "[::2]", "[::1", "a:b@[::1]"];
  const RELAYS = [undefined, "", "relay.example", "wss://", ...["wss", "ws", "https", "http", "WS"].flatMap((s) => [...HOSTS, ...PAGES.map((p) => new URL(p).host)].flatMap((h) => ["", "/relay", "/a/../b", "/r?x=1"].map((path) => `${s}://${h}${path}`).concat(/:\d+$/.test(h) ? [] : [`${s}://${h}:41970/relay/`, `${s}://${h}:443`, `${s}://${h}:80`])))];
  const wrong = [];
  let n = 0, can = 0;
  for (const page of PAGES) for (const relay of RELAYS) for (const port of [undefined, "41999", "0"]) {
    const href = `${page}/agents/#${new URLSearchParams(Object.entries({ pair: "A".repeat(26), host: "b".repeat(26), key: "K".repeat(43), relay, port }).filter(([, v]) => v !== undefined))}`;
    const reads = "pairing" in readPairing(href, new URL(href));
    n++; can += reads;
    if (early(href) !== reads) wrong.push([page, relay, port, reads]);
  }
  ok(wrong.length === 0 && can > 500 && n - can > 500, `chats-early.js and readPairing agree on ${n} links, ${can} that can pair`, [wrong.length, ...wrong.slice(0, 8)]);
  const p = (relay) => readPairing(`https://sagebrush.example/agents/#${new URLSearchParams({ host: "b".repeat(26), key: "K".repeat(43), relay, port: "41999" })}`, new URL("https://sagebrush.example"));
  ok(/isn't a secure/.test(p("http://[::1]:41970").refused) && p("ws://[::1]:41970").pairing?.port === 41999, "a relay named http: is no relay, by an IPv6 address either", p("http://[::1]:41970"));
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
const H = yesToAll(startTransport({ stateDir: join(home, "state"), verbs, host: { name: "lab box" }, relay: { url: front, token: HOST_TOKEN }, loopback: { port: await freePort(), origins: [] }, log: () => {} }));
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
// ---- a direct connection (direct.ts), with a stand-in for the browser's WebRTC whose other end is this host's own channel
{
  const made = [], fake = { delay: 0 };
  class Channel {
    bufferedAmount = 0; bufferedAmountLowThreshold = 0; sent = []; closed = false; h = null;
    send(m) { if (this.closed) throw new Error("closed"); this.sent.push(m); this.h?.message(typeof m === "string" ? m : new Uint8Array(m)); }
    close() { this.closed = true; this.h?.closed(); this.h = null; }
  }
  class Peer {
    connectionState = "new"; iceGatheringState = "complete"; localDescription = null; sctp = null;
    constructor(c) { this.config = c; made.push(this); }
    createDataChannel() { return (this.dc = new Channel()); }
    async createOffer() { return { type: "offer" }; }
    async setLocalDescription() { this.localDescription = { sdp: sdpOf("offer", side).replace("10.9.9.9", "0a1b2c3d-0000-4000-8000-000000000000.local") }; }
    async setRemoteDescription(d) { this.remote = d; setTimeout(() => this.dc.onopen?.(), 5); }
    close() { this.closed = true; this.dc.closed = true; }
  }
  const side = { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [{ ip: "10.9.9.9", port: 5000, priority: 9, type: "host" }, { ip: "203.0.113.9", port: 6000, priority: 5, type: "srflx" }] };
  const was = globalThis.RTCPeerConnection;
  const socket = () => { const pc = new Peer({}), dc = pc.createDataChannel(), s = new DirectSocket(pc, dc), said = []; s.onclose = (c) => said.push(c); s.onmessage = (e) => said.push(e.data); return { pc, dc, s, said }; };
  {
    const { dc, s } = socket(), big = new Uint8Array(60_000);
    const send = dc.send; dc.send = function (m) { this.bufferedAmount += m.length; send.call(this, m); };
    for (let i = 0; i < 100; i++) { const m = big.slice(); m[0] = i; s.send(m); };
    const first = dc.sent.length;
    for (let i = 0; i < 20; i++) { dc.bufferedAmount = 0; dc.onbufferedamountlow(); }
    ok(first < 20 && dc.sent.length === 100 && dc.sent.every((m, i) => m[0] === i), "a direct connection: what's too much for the browser at once waits, and goes in order", [first, dc.sent.length]);
    s.close();
  }
  {
    const a = socket(); a.dc.onmessage({ data: JSON.stringify({ close: [4403, "this device was removed"] }) });
    const b = socket(); b.pc.connectionState = "failed"; b.pc.onconnectionstatechange();
    const c = socket(); c.dc.onmessage({ data: "?" });
    const d = socket(); d.s.onclose = null; d.dc.onclose(); const late = []; d.s.onclose = (x) => late.push(x.code); d.s.begin();
    ok(a.said[0]?.code === 4403 && a.said[0].reason === "this device was removed" && a.pc.closed && b.said[0]?.code === 1006 && c.said[0]?.code === 1006 && late.join() === "1006" && [a, b, c].every((x) => x.said.length === 1), "…the host's last word is why it closed; without one it broke, also before anybody listened", [a.said, b.said, c.said, late]);
  }
  {
    const x = socket(); let n = 0; x.s.onquiet = () => n++;
    x.s.send(new Uint8Array(1)); await new Promise((r) => setTimeout(r, 500)); x.dc.onmessage({ data: new ArrayBuffer(1) });
    await new Promise((r) => setTimeout(r, 1500));
    const heard = n; x.s.send(new Uint8Array(1)); await new Promise((r) => setTimeout(r, 1300));
    ok(heard === 0 && n === 1, "…nothing heard for a while after something was sent: it's asked about, and not when something was", [heard, n]);
    x.pc.connectionState = "disconnected"; x.pc.onconnectionstatechange();
    ok(n === 2, "…and as the browser loses the other side");
    x.s.close();
  }
  // (the host's side of the stand-in: its own channel, by the handlers of its loopback way in)
  const over = await openHost(rec, opts);
  ok(directOf({ result: { direct: "on" } }) === "on" && directOf({ result: { direct: "local" } }) === "local" && directOf({ result: { direct: "yes" } }) === null && directOf(over.hello) === null, "a host that says nothing of direct connections takes none", over.hello);
  globalThis.RTCPeerConnection = Peer;
  const offers = [];
  const relay = (answer, ms = 0) => ({ get trip() { return { ms: 200, at: 0 }; }, alive: async () => true, call: async (m, p) => { if (m === "link.offer") { offers.push(p); await new Promise((r) => setTimeout(r, ms)); return answer; } return over.client.call(m, p); } });
  const yes = { result: side };
  // (as the channel opens, its other end is a socket to the host's own port)
  Peer.prototype.setRemoteDescription = async function (d) {
    this.remote = d;
    const ws = new WebSocket(`ws://127.0.0.1:${H.loopbackPort}/sagebrush`); ws.binaryType = "arraybuffer";
    const dc = this.dc;
    dc.h = { message: (m) => setTimeout(() => ws.readyState === 1 && ws.send(m), fake.delay), closed: () => ws.close() };
    ws.onmessage = (e) => dc.onmessage?.({ data: e.data });
    ws.onopen = () => dc.onopen?.();
  };
  const d = await openDirect(rec, relay(yes), "on", { device: opts.device });
  ok(d?.hello.result?.paired === "known" && (await d.client.call("chat.echo", { text: "x" })).result?.said === "x", "…one that does: the same channel over it, this browser known by its own key", d);
  ok(offers[0].candidates.length === 1 && offers[0].candidates[0].ip === "203.0.113.9" && !JSON.stringify(offers[0]).includes(".local"), "…offered without the browser's names for its own addresses", offers[0]);
  ok(made.at(-1).config.iceServers.length === 1 && /^a=candidate:1 1 udp 9 10\.9\.9\.9 5000 typ host\r$/m.test(made.at(-1).remote.sdp), "…and the host's addresses in a description of this browser's own making", made.at(-1).remote);
  d.client.close();
  const l = await openDirect(rec, relay(yes), "local", { device: opts.device });
  ok(!!l && made.at(-1).config.iceServers.length === 0, "…\"local\": nobody else is asked for an address");
  l?.client.close();
  {
    const c = (ip) => ({ ip, port: 5001, priority: 9, type: "host" }), all = { result: { ...side, candidates: [c("10.9.9.9"), c("203.0.113.9"), c("fd00::9"), c("2001:470::9")] } };
    const to = async (mode) => { (await openDirect(rec, relay(all), mode, { device: opts.device }))?.client.close(); return [...made.at(-1).remote.sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+)/gm)].map((m) => m[1]).join(); };
    const near = await to("local"), any = await to("on");
    ok(near === "10.9.9.9,fd00::9" && any === "10.9.9.9,203.0.113.9,fd00::9,2001:470::9", "…and this browser goes to no address but a private network's", [near, any]);
  }
  // (closed by the other side while the relay is still being asked how long it takes)
  {
    const r = relay(yes), { call } = r; let asked = 0;
    r.call = async (m, p) => { if (m === "ping" && ++asked === 2) { await new Promise((f) => setTimeout(f, 400)); made.at(-1).dc.onclose(); await new Promise((f) => setTimeout(f, 50)); } return call(m, p); };
    ok((await openDirect(rec, r, "on", { device: opts.device })) === null && asked === 3, "…one that closed while it was compared with the relay isn't used", asked);
  }
  fake.delay = 300;
  ok((await openDirect(rec, relay(yes), "on", { device: opts.device })) === null && made.at(-1).closed, "…one that's slower than the relay isn't used");
  fake.delay = 0;
  for (const [answer, what] of [[{ error: { code: -32001, message: "too many offers" } }, "refused"], [{ result: { ...side, ufrag: "a\r\nb" } }, "not an answer"], [{ timeout: true }, "without an answer"]])
    ok((await openDirect(rec, relay(answer), "on", { device: opts.device })) === null && made.at(-1).closed, `…${what}: none, and nothing left open`);
  const other = await openDirect({ ...rec, key: b64u(x25519.getPublicKey(x25519.utils.randomSecretKey())) }, relay(yes), "on", { device: opts.device });
  ok(other === null && made.at(-1).closed, "…what answers there without the host's pinned key: none");
  {
    const c = (ip, port = 5000) => ({ ip, port, priority: 9, type: "host" });
    const g = await openDirect(rec, relay({ result: { ...side, candidates: [c("127.0.0.1"), c("169.254.169.254"), c("::1"), c("fe80::1"), c("224.0.0.251"), c("10.9.9.9", 53), c("10.9.9.9", 5001), c("203.0.113.9", 6000)] } }), "on", { device: opts.device });
    const to = [...made.at(-1).remote.sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+ \d+)/gm)].map((m) => m[1]).join();
    ok(to === "10.9.9.9 5001,203.0.113.9 6000", "…of what a host gives, this browser goes to no address or port that the host wouldn't go to", to);
    g?.client.close();
  }
  // (a browser that asks the person before it goes to an address of their network: seen by what it lists)
  {
    const perms = navigator.permissions; let may = "prompt", lists = [];
    const query = (v) => Object.defineProperty(navigator, "permissions", { configurable: true, value: v });
    query({ query: async ({ name }) => { if (name !== "local-network") throw new TypeError(name); return { state: may }; } });
    Peer.prototype.getStats = async () => new Map(lists.map((address, i) => [i, { type: "remote-candidate", address }]));
    const six = { ip: "fd00::9", port: 5001, priority: 8, type: "host" }, all = { result: { ...side, candidates: [...side.candidates, six] } };
    const given = async (answer = all) => { (await openDirect(rec, relay(answer), "on", { device: opts.device }))?.client.close(); return [...made.at(-1).remote.sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+)/gm)].map((m) => m[1]).join(); };
    lists = ["203.0.113.9", "10.9.9.9"]; await given();
    lists = []; await given({ result: { ...side, candidates: [six] } });
    lists = [undefined]; await given();
    may = undefined; query({ query: async () => { throw new TypeError("unknown"); } }); lists = []; await given();
    query({ query: async () => ({ state: may }) }); may = "prompt";
    const before = await given(); // (…and here it lists none of them)
    const after = await given(); may = "granted"; const allowed = await given(); may = "denied"; const no = await given();
    ok(before === "10.9.9.9,203.0.113.9,fd00::9", "…a browser that lists the host's address, one with no IPv6, and one that doesn't say: given all of them each time", before);
    ok(after === "203.0.113.9" && no === after && allowed === before, "…one that kept them back: no address of a private network is given again, until the person has allowed it", { after, allowed, no });
    delete Peer.prototype.getStats; query(perms);
  }
  globalThis.RTCPeerConnection = undefined;
  ok((await openDirect(rec, relay(yes), "on", { device: opts.device })) === null, "…a browser without WebRTC: none");
  globalThis.RTCPeerConnection = was;
  over.client.close();
}
// ---- a relay that takes no new connection just now (4430): asked again soon, and nothing said to the person
{
  const port = await freePort(), url = `ws://127.0.0.1:${port}`, R = startRelay({ origin: url, port, admit: () => ({ account: "a" }), limits: { pipeOpenBurst: 1, pipeOpensPerMinute: 60 } });
  const H2 = yesToAll(startTransport({ stateDir: join(home, "soon"), verbs: new VerbTable(), host: { name: "soon" }, relay: { url }, log: () => {} }));
  await until(() => H2.link.up, 10_000);
  const codes = [], seen = async (a, o) => { const c = await connectHost(a, o); codes.push(c.failed?.code ?? "open"); return c; };
  const st = memStorage(), so = { device: await deviceKey(memStore()), relays: [], storage: st, connect: seen }, link = () => readPairing(pairingUrl("https://sagebrush.example", H2.pairing().query)).pairing;
  const p = await pairFromLink(link(), so), o = p.ok ? await openHost(p.record, so) : {};
  ok("client" in o && codes.join() === "open,4430,open", "opened again too soon after it was closed: a second later it's open", [p.message, o.failed, codes]);
  o.client?.close(); codes.length = 0;
  const again = await pairFromLink(link(), { ...so, device: await deviceKey(memStore()), storage: memStorage() });
  ok(again.ok && codes.join() === "4430,open", "…and so for a pairing", [again.message, codes]);
  let n = 0; const never = async () => (n++, { failed: { code: 4430, reason: "pipes opened too fast: try again shortly" } });
  const t0 = Date.now(), no = await openHost(p.record, { ...so, connect: never }), took = Date.now() - t0;
  ok(n === 3 && took < 3500 && no.failed === "new connections to it have to wait a moment" && !no.refused, "…always too soon: three times in all, then that's said in plain words, and the page may try again", [n, took, no]);
  const ac = new AbortController(), t1 = Date.now(); setTimeout(() => ac.abort(), 100);
  const off = await pairFromLink(link(), { ...so, storage: memStorage(), connect: never, signal: ac.signal });
  ok(!off.ok && /cancelled/.test(off.message) && Date.now() - t1 < 600 && n === 4, "…cancelled while it waits: over at once, and not asked again", [off.message, Date.now() - t1, n]);
  H2.stop?.(); await R.stop?.();
}
{
  const o = await openHost(rec, opts);
  ok("client" in o && o.hello.result?.paired === "known", "reconnecting by the device key alone, through the relay", o);
  ok("relay" in o.way && portOf(o.hello)?.port === H.loopbackPort && !portOf(o.hello).refused, "…it says which way it came, and the host its own port", { way: o.way, hello: o.hello });
  ok([{ port: 0 }, { port: 22 }, { port: 70000 }, { port: "80" }, { port: 1.5 }, null, 7].every((loopback) => portOf({ result: { loopback } }) === null) && portOf({}) === null, "…a port that isn't one is none");
  {
    const s = memStorage(), old = { ...rec, port: undefined };
    s.setItem("sb-hosts-v1", JSON.stringify([old, { ...rec, id: "b".repeat(26) }]));
    const learned = keepPort(rec.id, rec.key, 4321, s), twice = keepPort(rec.id, rec.key, 4321, s), moved = keepPort(rec.id, rec.key, 4322, s);
    const other = keepPort(rec.id, "A".repeat(43), 99, s), gone = keepPort("c".repeat(26), rec.key, 99, s), odd = keepPort(rec.id, rec.key, 70000, s), l = hostRecords(s);
    ok(learned && !twice && moved && !other && !gone && !odd && l.length === 2 && l.find((r) => r.id === rec.id).port === 4322 && l.find((r) => r.id !== rec.id).port === rec.port, "the port a host says is kept in its record, a new one too; never for another key, a forgotten host, or a number that isn't a port", l);
  }
  ok(o.client.trip === undefined && o.client.waiting === 0, "no round trip is known before one was measured");
  await o.client.call("chat.echo", { text: "slow" });
  ok(o.client.trip === undefined, "…and a call that may take its time says nothing of it");
  for (let i = 0; i < 3; i++) await o.client.call("ping", {});
  ok(o.client.trip?.ms > 0 && o.client.trip.ms < 1000 && performance.now() - o.client.trip.at < 1000, "…a ping does", o.client.trip);
  const list = await o.client.call("device.list");
  ok(list.result?.devices?.some((d) => d.current && d.name === "test browser" && d.kind === "browser"), "the host lists this browser, kind browser, by its name", list.result);
  ok((await o.client.call("chat.echo", { text: "hi" })).result?.said === "hi", "and a call goes through");
  o.client.close();
  const ways = [], seenBy = (a, o) => { ways.push("port" in a.way ? "port" : "relay"); return connectHost(a, o); }, may = async () => "granted";
  // (a page that may reach this device without asking: the host's own port first; not there, or not this host's: the relay)
  const direct = await openHost({ ...rec, port: H.loopbackPort }, { ...opts, connect: seenBy, loopback: may });
  ok(!!direct.client && ways.join() === "port", "a host on this device, where the browser won't ask: reached by its port, not through the relay", ways);
  direct.client?.close(); ways.length = 0;
  // (which relays the site allows is asked of the site, which may not answer: only once it comes to the relay)
  let asked1 = 0;
  const relays = async () => { asked1++; return opts.relays; };
  const near = await openHost({ ...rec, port: H.loopbackPort }, { ...opts, relays, connect: seenBy, loopback: may });
  ok(!!near.client && ways.join() === "port" && asked1 === 0, "…and the site isn't asked for its relays first", { ways, asked1 });
  near.client?.close(); ways.length = 0;
  const over1 = await openHost(rec, { ...opts, relays, connect: seenBy }), none = await openHost({ ...rec, port: undefined, relay: "wss://far.example" }, { ...opts, relays: async () => ["wss://other.example"], connect: seenBy });
  ok(!!over1.client && "failed" in none && ways.join() === "relay" && asked1 === 1, "…it is for the relay, and one that it doesn't allow isn't dialed", { ways, asked1, none });
  over1.client?.close(); ways.length = 0;
  const silent = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  for (const port of [await freePort(), silent.port]) {
    const t0 = Date.now(), far = await openHost({ ...rec, port }, { ...opts, connect: seenBy, loopback: may });
    ok(!!far.client && ways.join() === "port,relay" && Date.now() - t0 < 4000, "…it isn't on this device (nothing at that port, or something that never answers): the relay, soon", { ways, ms: Date.now() - t0 });
    far.client?.close(); ways.length = 0;
  }
  silent.stop(true);
  const asks = await openHost({ ...rec, port: H.loopbackPort }, { ...opts, connect: seenBy, loopback: async () => "prompt" });
  ok(!!asks.client && ways.join() === "relay", "…where the browser would ask the person: the relay first, as ever", ways);
  asks.client?.close(); ways.length = 0;
  // (tried by the page itself, nobody having asked for it: the person isn't asked about this device either)
  const asked = await openHost({ ...rec, relay: undefined, port: H.loopbackPort }, { ...opts, connect: seenBy, loopback: async () => "prompt", quiet: true });
  ok("failed" in asked && !ways.length, "tried by the page itself: no way in that the browser would ask the person about", { ways, asked });
  const mine = await openHost({ ...rec, relay: undefined, port: H.loopbackPort }, { ...opts, connect: seenBy, loopback: may, quiet: true });
  ok(!!mine.client && ways.join() === "port", "…while one it won't ask about is tried", ways);
  mine.client?.close();
  ways.length = 0;
  // (forgotten while the browser is being asked how it stands with this device: the page's own try dials nothing)
  const gave = new AbortController(), gone = await openHost({ ...rec, relay: undefined, port: H.loopbackPort }, { ...opts, connect: seenBy, signal: gave.signal, loopback: async () => { gave.abort(); return "granted"; }, quiet: true });
  ok("failed" in gone && !ways.length, "a host forgotten while the page's own try is on its way: nothing is dialed", { ways, gone });
  // (only a no is a no: a host that couldn't answer just now, or a relay that couldn't check, may the next time)
  const saying = (...rs) => async () => ({ client: { call: async () => rs.length > 1 ? rs.shift() : rs[0], close() {} } });
  const two = { ...rec, port: H.loopbackPort }, says = async (code) => { let ways = 0; const r = await openHost(two, { ...opts, connect: async (a, o) => ("port" in a.way ? (ways++, connectHost(a, o)) : (ways++, saying({ error: { code, message: "no" } })())) }); r.client?.close(); return [ways, !!r.client]; };
  const full = await says(-32603), not = await says(-32003);
  ok(full.join() === "2,true" && not.join() === "1,false", "an error that isn't a no: the host's other way in is tried; its no is a no", { full, not });
  // (let go at the host only when the host says so: a relay's own "not admitted" isn't that)
  const letGo = async (reason) => { let n = 0; return (await forgetHost(rec, { ...opts, storage: memStorage(), connect: async () => ({ client: { call: async () => (n++ ? { closed: { code: 4403, reason } } : { result: {} }), close() {} } }) })).removedAtHost; };
  ok(await letGo("this device was removed") === true && !(await Promise.all(["not admitted: sign in", "no device was removed", "another device was removed"].map(letGo))).some(Boolean), "forgetting a host: it let this browser go only if it's the host that says so");
  const code = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, st0 = memStorage();
  const late = await pairFromLink(code, { ...opts, storage: st0, connect: saying({ timeout: true }) });
  ok(!late.ok && /may have this browser now\. Open the same link again to finish/.test(late.message) && !/refused/.test(late.message), "a pairing that got no answer: not said to be refused", late.message);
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
  const H2 = yesToAll(startTransport({ stateDir: join(home, "state2"), verbs: new VerbTable(), host: { name: "box two" }, relay: { url: front.replace(/^ws/, "http"), token: HOST_TOKEN }, log: () => {} }));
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
  ok(r?.ok === false && r.message.endsWith("Try pairing in another browser on this device.") && !/clear|delete|erase/i.test(r.message), "C8: another browser is an option when storage is full", r);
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
// ---- this device as the way in: the browser may hold the socket while it asks the person (Local Network Access)
{
  // (a browser that asks: the socket opens only after `ms`, when the person answers)
  const slow = (ms) => class extends EventTarget {
    constructor(url) { super(); const t = setTimeout(() => { const w = (this.w = new WebSocket(url)); w.binaryType = "arraybuffer"; w.onopen = () => this.onopen?.(); w.onmessage = (e) => this.onmessage?.(e); w.onclose = (e) => this.onclose?.(e); }, ms); this.cancel = () => clearTimeout(t); }
    send(m) { this.w.send(m); }
    close(c, r) { this.cancel(); this.w?.close(c, r); }
  };
  const loop = { ...rec, relay: undefined, port: H.loopbackPort };
  const mine = { ...readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, relay: undefined };
  const o = await within(pairFromLink(mine, { ...opts, device: await deviceKey(memStore()), storage: memStorage(), handshakeMs: 300, WebSocketImpl: slow(900) }), 5000);
  ok(o.ok === true, "N-1: a person who takes longer than the handshake's limit to answer the browser still pairs", o);
  const t0 = Date.now();
  const never = await within(connectHost({ host: rec.id, key: rec.key, way: { port: H.loopbackPort } }, { ...opts, handshakeMs: 100, askMs: 500, WebSocketImpl: slow(60_000) }), 5000);
  ok(never.failed?.unopened === true && never.failed.code === 4408 && Date.now() - t0 >= 450, "N-2: a question never answered: bounded by askMs, and known never to have opened", never);
  const mute = await within(connectHost({ host: rec.id, key: rec.key, way: { port: dead.port } }, { ...opts, handshakeMs: 300, askMs: 60_000 }), 5000);
  ok(mute.failed?.code === 4408 && !mute.failed.unopened, "N-3: a socket on this device that opens but never answers: the handshake's own limit", mute);
  const remote = await within(connectHost({ host: rec.id, key: rec.key, way: { relay: "wss://relay.example" } }, { ...opts, handshakeMs: 200, WebSocketImpl: slow(60_000) }), 3000);
  ok(remote.failed?.code === 4408, "N-4: a remote relay that doesn't open: the handshake's limit, as before", remote);

  // (why it failed, for the person: a cause only when the browser says it)
  const p = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  const only = { ...p, relay: undefined, port: await freePort() }, both = { ...p, port: only.port };
  const why = async (link, s, over = {}) => (await pairFromLink(link, { ...opts, storage: memStorage(), loopback: async () => s, ...over })).message;
  const m = { denied: await why(only, "denied"), prompt: await why(only, "prompt"), unknown: await why(only, undefined), granted: await why(only, "granted") };
  ok(/is blocking this site/.test(m.denied) && /Apps on device/.test(m.denied) && !/couldn't be reached/.test(m.denied), "N-5: the browser says it's denied: blocked, and where to allow it", m.denied);
  ok([m.prompt, m.unknown].every((x) => /^The computer couldn't be reached\. Sagebrush may not be running, it may not accept this site, or your browser may not be letting/.test(x) && !/is blocking/.test(x)), "N-6: not denied, or the browser doesn't say: couldn't be reached, and what it may be", m);
  ok(m.granted === "The computer couldn't be reached. Sagebrush may not be running, or it may not accept this site.", "N-7: allowed: nothing about the browser, and that the host may refuse this site", m.granted);
  const down = async () => { throw new Error("offline"); };
  const b = await why(both, "denied", { token: down });
  ok(/^The computer couldn't be reached: through the relay, .*offline\. Your browser is blocking/.test(b), "N-8: a link with both ways: why the relay failed is still said", b);
  const shut = async () => ({ failed: { code: 4403, reason: "origin refused" } });
  ok((await why(only, "denied", { connect: shut })) === "The computer couldn't be reached: origin refused.", "N-9: a socket that did open: no guess about the browser or the host");
  const st = memStorage(); st.setItem("sb-hosts-v1", JSON.stringify([{ ...loop, port: only.port }]));
  const f = await forgetHost({ ...loop, port: only.port }, { ...opts, storage: st, loopback: async () => "denied" });
  const g = await forgetHost({ ...loop, port: only.port }, { ...opts, storage: memStorage(), loopback: async () => "prompt" });
  ok(f.blocked && !f.removedAtHost && hostRecords(st).length === 0 && !g.blocked, "N-10: Forget says when the browser blocks the way to the host (and only then)", { f, g });

  // (allowed so late that the host had dropped the silent connection: dialed once more, and only then)
  const late = async (before, after, failed) => {
    let dials = 0, s = before;
    const connect = async (a, c) => { dials++; if (dials > 1) return connectHost(a, c); s = after; return { failed }; };
    const r = await pairFromLink({ ...readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, relay: undefined }, { ...opts, device: await deviceKey(memStore()), storage: memStorage(), connect, loopback: async () => s });
    return { ok: r.ok, dials };
  };
  const lost = { code: 1006, reason: "", unopened: true };
  const a1 = await late("prompt", "granted", lost);
  ok(a1.ok && a1.dials === 2, "N-16: allowed after the host dropped the waiting connection: dialed once more, and paired", a1);
  const no = [await late("prompt", "prompt", lost), await late("prompt", "denied", lost), await late("granted", "granted", lost), await late(undefined, undefined, lost), await late("prompt", "granted", { code: 1006, reason: "" })];
  ok(no.every((x) => !x.ok && x.dials === 1), "N-17: …never otherwise: not allowed, allowed all along, a browser that doesn't say, or a socket that did open", no);

  const never4408 = await why(only, "prompt", { connect: async () => ({ failed: { code: 4408, reason: "that computer didn't answer in time", unopened: true } }) });
  ok([never4408, ...Object.values(m), b].every((x) => !/closed \(|in time/.test(x)), "N-18: a socket to this device that never opened: no code, and nothing about the host's not answering", never4408);
  // (Forget and reconnecting dial once more too; a second connection that fails is the last; a remote relay gets none)
  const flips = (...s) => async () => (s.length > 1 ? s.shift() : s[0]);
  const dialing = (n) => { const f = async (a, c) => (++f.dials <= n ? { failed: lost } : connectHost(a, c)); f.dials = 0; return f; };
  const dev = await deviceKey(memStore()), st2 = memStorage();
  const paired = await pairFromLink({ ...readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, relay: undefined }, { ...opts, device: dev, storage: st2 });
  const c1 = dialing(1), again = await openHost(paired.record, { ...opts, device: dev, connect: c1, loopback: flips("prompt", "granted") });
  ok("client" in again && c1.dials === 2, "N-19: reconnecting, allowed late: dialed once more, and connected", { dials: c1.dials, failed: again.failed });
  if ("client" in again) again.client.close();
  const c2 = dialing(9), twice = await openHost(paired.record, { ...opts, device: dev, connect: c2, loopback: flips("prompt", "granted", "prompt", "granted", "prompt", "granted") });
  ok("failed" in twice && c2.dials === 2, "N-20: at most one second connection, whatever the permission does", { dials: c2.dials });
  const c3 = dialing(9), far = await openHost({ ...paired.record, port: undefined, relay: "wss://relay.example" }, { ...opts, relays: ["wss://relay.example"], device: dev, connect: c3, loopback: flips("prompt", "granted") });
  ok("failed" in far && c3.dials === 1, "N-21: a remote relay is never dialed again", { dials: c3.dials });
  // (whatever wrote an entry that is no record: the hosts beside it are still read, and kept by the next one written)
  {
    const st = memStorage(), one = paired.record, two = { ...one, id: "z".repeat(26) }, broken = [null, 7, "x", [], {}, { ...one, key: 1 }];
    st.setItem(HOSTS_KEY, JSON.stringify([broken[0], one, ...broken.slice(1)]));
    const read = hostRecords(st).map((r) => r.id).join(), kept = keepHost(two, st);
    ok(read === one.id && kept && hostRecords(st).map((r) => r.id).join() === `${one.id},${two.id}`, "a list with entries that are no records: the good ones are read, and stay when another host is kept", { read, now: st.getItem(HOSTS_KEY) });
  }
  // (the question is only waited for from the moment there's a socket, and no listener stays)
  {
    const seen = [], adds = [];
    const win = { addEventListener: (type, f, o) => adds.push(o?.signal) };
    const r = await pairFromLink({ ...both, relay: undefined }, { ...opts, storage: memStorage(), WebSocketImpl: class { constructor() { seen.push("socket"); throw new Error("stop here"); } }, loopback: async () => "prompt", question: (q) => { seen.push("question"); return unanswered(q, win, { hasFocus: () => true }); } }).catch((e) => e.message);
    ok(seen.join() === "question,socket", "N-45: the question is listened for just before the socket is made", { seen, r });
    const quiet = await pairFromLink({ ...both, relay: undefined }, { ...opts, storage: memStorage(), connect: async (a, c) => { c.onDial(); return { failed: lost }; }, loopback: async () => "prompt", question: (q) => unanswered(q, win, { hasFocus: () => true }) });
    ok(!quiet.ok && adds.length === 2 && adds[1]?.aborted, "N-46: …and no longer once that's over", { quiet, n: adds.length });
  }
  // (a relay on this device is asked about the same, also over wss:)
  for (const relay of ["wss://127.0.0.1:41970", "wss://localhost:41970/relay", "wss://[::1]:41970", "wss://localhost.:41970", "wss://relay.localhost.:41970/relay", "wss://[::ffff:127.0.0.1]:41970"]) {
    const c5 = dialing(9), near = await openHost({ ...paired.record, port: undefined, relay }, { ...opts, relays: [new URL(relay).origin], device: dev, connect: c5, loopback: flips("prompt", "granted", "denied") });
    ok(near.blocked === true && c5.dials === 2, `N-37: a relay at ${relay}, allowed late: dialed once more; then denied: said to be blocked`, { dials: c5.dials, near });
    const held = await within(connectHost({ host: rec.id, key: rec.key, way: { relay } }, { ...opts, handshakeMs: 100, askMs: 400, WebSocketImpl: slow(60_000) }), 3000);
    ok(held.failed?.unopened === true && await (async () => { const t = Date.now(); await within(connectHost({ host: rec.id, key: rec.key, way: { relay } }, { ...opts, handshakeMs: 100, askMs: 400, WebSocketImpl: slow(60_000) }), 3000); return Date.now() - t >= 350; })(), `N-38: …and the person has askMs to answer, for ${relay}`, held);
  }
  // (…and Forget: a relay on this device by such a name)
  const c6 = dialing(9), shy = await forgetHost({ ...paired.record, port: undefined, relay: "wss://localhost.:41970" }, { ...opts, relays: ["wss://localhost.:41970"], device: dev, storage: memStorage(), connect: c6, loopback: flips("prompt", "granted", "denied") });
  ok(shy.blocked && c6.dials === 2, "N-39: Forget through a relay at localhost. (with the dot): dialed once more, then said to be blocked", { dials: c6.dials, shy });

  // (Escape or the X at the browser's question: the page sees the focus go and come back, the socket closed, still "prompt")
  const asking = async (over = {}) => {
    const { focus = [false, true], failed = lost, after = "prompt", way = {}, back = 20, elsewhere = false, late = 0 } = over, win = new EventTarget(), dials = [];
    let has = true, s = "prompt";
    const connect = async (a, c) => {
      dials.push(Object.keys(a.way)[0]);
      if (dials.length > 1) { c.onDial?.(); if (elsewhere) await new Promise((r) => setTimeout(r, late)); return { failed: lost }; }
      // (elsewhere: the person is in another tab before the socket is made, as the relay's sign-in is looked up)
      if (elsewhere) { has = false; win.dispatchEvent(new Event("blur")); }
      c.onDial?.();
      if (!focus[0]) { has = false; win.dispatchEvent(new Event("blur")); }
      s = after;
      setTimeout(() => { has = focus[1]; }, back);
      // (back: 0: the page has the focus again before the socket closes)
      if (!back) await new Promise((r) => setTimeout(r, 5));
      return { failed };
    };
    const r = await pairFromLink({ ...both, relay: "ws://127.0.0.1:41970", ...way }, { ...opts, relays: ["wss://relay.example"], storage: memStorage(), connect, loopback: async () => s, question: (q) => unanswered(q, win, { hasFocus: () => has }) });
    return { dials: dials.join(), message: r.message };
  };
  const esc = await asking();
  ok(esc.dials === "relay" && /closed without an answer.*choose Allow/.test(esc.message), "N-40: the browser's question closed unanswered: the pairing ends, the other way to this device isn't dialed", esc);
  const on = { "nothing listens, no question": await asking({ focus: [true, true] }), "nothing listens, the question still open": await asking({ focus: [false, false] }), "blocked": await asking({ after: "denied" }), "no answer in time": await asking({ focus: [false, false], failed: { code: 4408, reason: "", unopened: true } }), "a socket that did open": await asking({ back: 0, failed: { code: 1006, reason: "" } }), "the focus gone and back before the port is tried": await asking({ back: 0, failed: { code: 4408, reason: "", unopened: true } }) };
  ok(Object.values(on).every((x) => x.dials === "relay,port" && !/without an answer/.test(x.message)), "N-41: …any other failure of the relay: the next way is tried, as before", on);
  const tab = {};
  for (const back of [5, 150, 400]) for (const late of [0, 200]) tab[`back after ${back} ms, the port's socket failed after ${late} ms`] = await asking({ elsewhere: true, focus: [true, true], back, late });
  ok(Object.values(tab).every((x) => x.dials === "relay,port" && /couldn't be reached/.test(x.message) && !/without an answer/.test(x.message)), "N-44: …in another tab before the relay's socket is made, back after it failed: no question was closed, the port is tried, and neither is said to be", tab);
  // (nothing listens at the relay, and its question is still open as the port is tried; closed then)
  {
    const win = new EventTarget(), dials = [];
    let has = true;
    const connect = async (a, c) => {
      dials.push(Object.keys(a.way)[0]);
      c.onDial?.();
      if (dials.length === 1) { has = false; win.dispatchEvent(new Event("blur")); return { failed: lost }; }
      setTimeout(() => { has = true; }, 20);
      return { failed: lost };
    };
    const r = await pairFromLink({ ...both, relay: "ws://127.0.0.1:41970" }, { ...opts, relays: ["wss://relay.example"], storage: memStorage(), connect, loopback: async () => "prompt", question: (q) => unanswered(q, win, { hasFocus: () => has }) });
    ok(dials.join() === "relay,port" && /closed without an answer.*choose Allow/.test(r.message), "N-43: the relay's question closed once the port is being tried: said too", { dials, r });
  }
  const afar = await asking({ way: { relay: "wss://relay.example" } });
  ok(afar.dials === "relay,port", "N-42: …and for a relay elsewhere, the focus says nothing", afar);
  const c4 = dialing(1), gone = await forgetHost(paired.record, { ...opts, device: dev, storage: st2, connect: c4, loopback: flips("prompt", "granted") });
  ok(gone.removedAtHost && c4.dials === 2 && hostRecords(st2).length === 0, "N-22: Forget, allowed late: the host drops this browser's key", { dials: c4.dials, gone });
  const mixed = async (a) => ("port" in a.way ? { failed: lost } : { client: { call: async () => ({ closed: { code: 4410, reason: "stopping" } }), close() {}, closed: Promise.resolve({ code: 4410, reason: "" }) } });
  const half = await openHost({ ...paired.record, relay: front }, { ...opts, device: dev, connect: mixed, loopback: async () => "denied" });
  ok("failed" in half && half.blocked === false, "N-23: a relay that opened and then failed at hello: the browser's block isn't given as the reason", half);

  // (the time itself: a minute to answer, and the handshake's whole limit after that)
  const waits = [], real = globalThis.setTimeout;
  const loopWay = { host: rec.id, key: rec.key, way: { port: H.loopbackPort } };
  globalThis.setTimeout = (f, ms, ...x) => { waits.push(ms); return real(f, ms, ...x); };
  const quick = await connectHost(loopWay, { ...opts });
  globalThis.setTimeout = real;
  if ("client" in quick) quick.client.close();
  // (the host runs in this process too: its own timers may come first)
  ok(ASK_MS >= 60_000 && waits.includes(ASK_MS), "N-24: by default the person has a minute to answer the browser", waits);
  const t1 = Date.now();
  const late2 = await within(connectHost({ ...loopWay, way: { port: dead.port } }, { ...opts, askMs: 700, handshakeMs: 600, WebSocketImpl: slow(500) }), 5000);
  ok(late2.failed?.code === 4408 && Date.now() - t1 >= 1000, "N-25: a socket that opens late still has the handshake's whole limit", { late2, ms: Date.now() - t1 });

  // (WebKit: a socket to this device from an https: page is CLOSED with no event)
  class Mute extends EventTarget { constructor(_url, ms = 0) { super(); this.readyState = 0; setTimeout(() => { this.readyState = 3; }, ms); } close() {} send() {} }
  const t2 = Date.now();
  const mute2 = await within(connectHost(loopWay, { ...opts, WebSocketImpl: Mute }), 5000);
  ok(mute2.failed?.silent === true && mute2.failed.unopened && Date.now() - t2 < 1000, "N-26: a socket closed with no event: fails at once, and is known by it", { mute2, ms: Date.now() - t2 });
  const plain = await within(connectHost({ ...loopWay, way: { port: only.port } }, { ...opts }), 5000);
  ok(plain.failed?.unopened && !plain.failed.silent, "N-27: a socket closed with its event isn't taken for one", plain);
  const said = (loc, f = {}) => whyNot([{ way: { port: 1 }, code: 1006, reason: "", unopened: true, silent: true, ...f }], async () => "prompt", loc);
  const https = { hostname: "sagebrush.example", protocol: "https:" };
  ok(/^This browser doesn't let an https site connect/.test(await said(https)) && ![await said({ ...https, protocol: "http:" }), await said(https, { silent: undefined })].some((x) => /^This browser/.test(x)), "N-28: …the person is told this browser doesn't allow it, on an https: page only");

  // (stopping: until the code is sent, and not after)
  const devices = () => H.sessions.list().devices.length;
  const link = () => ({ ...readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, relay: undefined });
  const stopping = async (o, when) => {
    const ac = new AbortController(), sockets = [], n = devices();
    let codes = 0;
    const Base = o.WebSocketImpl ?? WebSocket;
    const WS = class extends Base { constructor(u) { super(u); sockets.push(this); } close(c, r) { this.shut = true; super.close(c, r); } };
    const p = within(pairFromLink({ ...link(), ...o.link }, { ...opts, signal: ac.signal, onCode: () => { codes++; if (when === "code") ac.abort(); }, device: await deviceKey(memStore()), storage: memStorage(), ...o, WebSocketImpl: WS }), 3000);
    if (typeof when === "number") setTimeout(() => ac.abort(), when); else if (when === "before") ac.abort();
    const r = await p;
    await new Promise((f) => setTimeout(f, 700));
    return { ok: r.ok, pending: r === "still pending", codes, sockets: sockets.length, shut: sockets.every((s) => s.shut), added: devices() - n };
  };
  const s1 = await stopping({ WebSocketImpl: slow(600), loopback: flips("prompt", "granted") }, 200);
  ok(s1.ok === false && s1.codes === 0 && s1.sockets === 1 && s1.shut && s1.added === 0, "N-29: stopped while the browser asks, then allowed: the socket closed, no second one, nothing paired", s1);
  const s2 = await stopping({ link: { relay: deadRelay } }, 200);
  ok(s2.ok === false && s2.codes === 0 && s2.sockets === 1 && s2.shut && s2.added === 0, "N-30: stopped while a relay doesn't answer: this device isn't tried after it", s2);
  const s3 = await stopping({}, "before");
  ok(s3.ok === false && s3.codes === 0 && s3.sockets === 0 && s3.added === 0, "N-31: stopped before the first socket: none is made", s3);
  const s4 = await stopping({}, "code");
  ok(s4.ok === true && s4.codes === 1 && s4.added === 1, "N-32: once the code is sent, the pairing goes on to its end", s4);

  // (…at each step, the connection's part played by a stand-in that stops it there)
  const stepping = async (connect, loopback, before = false, over = {}) => {
    const ac = new AbortController(), n = devices(); let calls = 0, codes = 0;
    if (before) ac.abort();
    const r = await within(pairFromLink({ ...link(), ...over }, { ...opts, signal: ac.signal, onCode: () => { codes++; }, device: await deviceKey(memStore()), storage: memStorage(), loopback, connect: async (a, c) => { calls++; return connect(a, c, ac); } }), 3000);
    return { ok: r.ok, message: r.message, calls, codes, added: devices() - n };
  };
  let kept = null;
  const s5 = await stepping(async (a, c, ac) => { const r = await connectHost(a, c); kept = r.client; ac.abort(); return r; }, async () => "granted");
  ok(s5.ok === false && s5.codes === 0 && s5.added === 0 && !!kept && (await within(kept.closed, 2000))?.code !== undefined, "N-33: stopped just as the connection is up: closed, and the code never sent", s5);
  const s6 = await stepping(async (_a, _c, ac) => { ac.abort(); return { failed: lost }; }, flips("prompt", "granted"));
  ok(s6.ok === false && s6.calls === 1 && s6.codes === 0, "N-34: stopped as its socket is lost, then allowed: not dialed once more", s6);
  const s7 = await stepping(async () => ({ failed: lost }), async () => "granted", true, { relay: deadRelay });
  ok(s7.ok === false && s7.calls === 0 && /cancelled/.test(s7.message), "N-35: stopped before the first way: none is tried", s7);
  // (a socket already CLOSED whose event is still to come isn't a silent one)
  class Tardy extends Mute { constructor(url) { super(url, 40); setTimeout(() => this.onclose?.({ code: 1006, reason: "" }), 75); } }
  const tardy = await within(connectHost(loopWay, { ...opts, WebSocketImpl: Tardy }), 5000);
  ok(tardy.failed?.unopened && !tardy.failed.silent, "N-36: a socket seen closed just before its event comes isn't taken for a silent one", tardy);

  // (the permission: names a browser doesn't know throw; a page served from this device is never asked)
  const at = (hostname) => ({ hostname });
  const says = (state) => ({ query: async ({ name }) => { if (name !== "loopback-network") throw new TypeError("unknown name"); return { state }; } });
  const throwing = { query: () => { throw new TypeError("unknown name"); } }, rejecting = { query: async () => { throw new TypeError("unknown name"); } };
  ok((await loopbackState(at("sagebrush.example"), says("denied"))) === "denied" && (await loopbackState(at("sagebrush.example"), throwing)) === undefined && (await loopbackState(at("sagebrush.example"), rejecting)) === undefined, "N-11: the permission as the browser says it; a browser that doesn't know the name says nothing");
  const local = ["localhost", "site.localhost", "127.0.0.1", "[::1]", "localhost.", "site.localhost.", "[::ffff:7f00:1]"];
  ok((await Promise.all(local.map((h) => loopbackState(at(h), says("denied"))))).every((s) => s === "granted"), "N-12: a page served from this device isn't restricted, whatever the permission says");
  const R = { ...only, port: undefined, relay: "wss://relay.example" }, site = at("sagebrush.example");
  ok(/^Your browser may ask .*Choose Allow/.test(askNote(only, site)) && ["ws://127.0.0.1:41970", "wss://127.0.0.1:41970", "wss://localhost/relay", "wss://[::1]:8443", "wss://localhost.:8443", "wss://a.localhost./relay", "wss://[::ffff:127.0.0.1]:8443", "wss://[::ffff:7f01:203]"].every((relay) => askNote({ ...R, relay }, site) === askNote(only, site)) && ["wss://localhost.example", "wss://notlocalhost.", "wss://[::ffff:128.0.0.1]", "wss://[::2]"].every((relay) => askNote({ ...R, relay }, site) === ""), "N-13: a link to this device (its port, or a relay on it): told the browser may ask");
  ok(askNote(R, site) === "" && /^If the relay can't be reached/.test(askNote({ ...R, port: 1 }, site)), "N-14: through a remote relay only: nothing; with a port too: only if the relay can't be reached");
  ok(local.every((h) => askNote(only, at(h)) === "") && ["notlocalhost", "127.0.0.1.example", "192.168.1.5"].every((h) => askNote(only, at(h)) !== ""), "N-15: nothing on a page served from this device, which is never asked");
}
dead.stop(true);
{
  // (sign-out: forgetHosts closes every open host connection, through the relay and over loopback. A browser of its
  //  own: Forget above had the host drop this one's key)
  const so = { ...opts, device: await deviceKey(memStore()), storage: memStorage() };
  const paired = await pairFromLink(readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, so);
  const r0 = paired.ok ? paired.record : null;
  const a = r0 ? await openHost(r0, so) : {}, b = r0 ? await openHost({ ...r0, relay: undefined, port: H.loopbackPort }, so) : {};
  ok("client" in a && "client" in b, "S: two connections to the host open", { paired, a, b });
  const e0 = linkEpoch();
  // (and an attempt at a direct one, which no connection has yet)
  const pcs = [], had = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = class { iceGatheringState = "complete"; localDescription = null; constructor() { pcs.push(this); } createDataChannel() { return { close() {} }; } async createOffer() {} async setLocalDescription() { this.localDescription = { sdp: sdpOf("offer", { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [] }) }; } close() { this.closed = true; } };
  void offerDirect({ call: () => new Promise(() => {}) }, "local");
  await new Promise((r) => setTimeout(r, 20));
  await forgetHosts();
  globalThis.RTCPeerConnection = had;
  ok(pcs.length === 1 && pcs[0].closed, "S: …and gives up a direct one that was being made");
  const ends = await within(Promise.all([a.client.closed, b.client.closed]), 2000);
  ok(Array.isArray(ends) && ends.every((c) => c.reason === "signed out") && linkEpoch() > e0, "S: forgetHosts closes both at once", ends);
  ok((await a.client.call("chat.echo", { text: "hi" })).closed?.reason === "signed out", "S: …and a call on one answers closed, never reaching the host");
  // (a pairing under way when the sign-out comes: no socket, nothing kept)
  const p = readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing;
  const m = memStorage();
  // (by their keys: the browser signed out just before may still be leaving)
  const hadKeys = H.sessions.list().devices.map((d) => d.key), added = () => H.sessions.list().devices.filter((d) => !hadKeys.includes(d.key)).length;
  const under = pairFromLink(p, { ...opts, device: await deviceKey(memStore()), storage: m });
  await forgetHosts();
  const r = await under;
  ok(!r.ok && /Signed out while pairing/.test(r.message) && hostRecords(m).length === 0 && added() === 0, "S: a pairing under way at a sign-out keeps nothing, and the host isn't given the code", r);
  // (a connection whose relay sign-in is waiting when the sign-out comes: its other way in isn't tried either)
  {
    let free; let sockets = 0;
    class Counted { constructor() { sockets++; throw new Error("counted, not opened"); } }
    const opening = openHost({ ...r0, port: H.loopbackPort }, { ...so, token: () => new Promise((r) => { free = r; }), WebSocketImpl: Counted }).catch((e) => ({ threw: String(e) }));
    ok(await until(() => !!free, 5000), "S: a connection waits for its relay's sign-in, with loopback next");
    await forgetHosts(); free(CLIENT_TOKEN);
    const o = await opening;
    ok(sockets === 0 && o.failed === "signed out", "S: …and a sign-out then stops it: no socket opened, by the relay or over loopback", { o, sockets });
  }
  // (a host on this device, the sign-out coming while the browser is asked about its permission: before the socket, and
  //  before the second try of one that was lost while the person was asked)
  for (const [what, tries, answers] of [["before its socket", 0, ["prompt"]], ["before its second try", 1, ["prompt", "granted"]]]) {
    const here = { ...r0, relay: undefined, port: H.loopbackPort }, link = { ...readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, relay: undefined, port: H.loopbackPort };
    for (const [how, go] of [["opening", (o) => openHost(here, { ...so, ...o })], ...(tries ? [] : [["opening, by the page itself,", (o) => { let asked = false; return openHost(here, { ...so, ...o, quiet: true, loopback: async () => { if (!asked) { asked = true; await o.loopback(); } return "granted"; } }); }]]), ["pairing", (o) => pairFromLink(link, { ...so, storage: memStorage(), ...o })]]) {
      let n = 0, left = [...answers], codes = 0;
      const connect = async () => (n++, { failed: { code: 1006, reason: "", unopened: true } });
      const r = await go({ connect, onCode: () => codes++, loopback: async () => { const s = left.shift(); if (!left.length) await forgetHosts(); return s; } });
      ok(n === tries && codes === 0 && /signed out/i.test(r.failed ?? r.message), `S: ${how} a host on this device, signed out ${what}: no socket after it`, { r, n });
    }
  }
  // (nothing open, and again: nothing thrown)
  let threw = null; try { await forgetHosts(); await forgetHosts(); } catch (e) { threw = String(e); }
  ok(threw === null, "S: forgetHosts with nothing open, twice: safe", threw);
  // (this browser's own storage, of what a sign-out leaves: nothing of the hosts, whose they were, nor words typed for a chat there)
  {
    const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage"), m = new Map([["sb-hosts-v1", "[]"], ["sb-hosts-owner", "acct-1"], ["sb-host-early-v1", '[{"text":"private words"}]'], ["sb-host-answers-v1", "{}"], ["mine", "kept"]]);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) } });
    try { await forgetHosts(); } finally { if (had) Object.defineProperty(globalThis, "localStorage", had); else delete globalThis.localStorage; }
    ok([...m.keys()].filter((k) => k !== "sb-hosts-outs").join() === "mine", "S: a sign-out leaves nothing of the hosts in this browser's storage, words typed early among it", [...m]);
    const l = JSON.parse(m.get("sb-hosts-outs") ?? "[]");
    ok(l.length === 1 && Object.keys(l[0]).sort().join() === "hash,id,n,salt,until" && !/acct-1|private/.test(m.get("sb-hosts-outs")), "S: …but that there was one, and when: not whose", l);
  }
  // (the host was told: that key is no way in any more. The stand-in key isn't the page's, so it's there still to try)
  const old = await openHost(r0, so), out = H.sessions.list();
  ok(!("client" in old) && out.left.length === 1 && !out.left[0].idle && !out.devices.some((d) => d.key === out.left[0].key), "S: …the host has this browser as signed out, and lets it in no more", [old, out.left]);
  const anew = { ...opts, device: await deviceKey(memStore()), storage: memStorage() }, r1 = await pairFromLink(readPairing(pairingUrl("https://sagebrush.example", H.pairing().query)).pairing, anew);
  const c = r1.ok ? await openHost(r1.record, anew) : r1;
  ok("client" in c, "S: …and a connection opened after it is a new one, not closed by it");
  if ("client" in c) c.client.close();
}
{
  const f = await forgetHost(rec, opts);
  ok(hostRecords(storage).length === 0, "forgetting the host: the record goes (the host dropped this browser's key just before)", f);
  const back = await connectHost({ host: rec.id, key: rec.key, way: { relay: front } }, { ...opts });
  const h = "client" in back ? await hello(back.client) : null;
  ok(h?.error?.data?.reason === "removed", "…so the host refuses its key from then on", h);
}
// ---- a key for each host: forgotten or removed, and paired again
{
  const all = new Map(), keys = (host = "") => { if (!all.has(host)) all.set(host, memStore()); return all.get(host); };
  const m = memStorage(), { device: _, ...rest } = opts, o = { ...rest, keys, storage: m };
  const link = (T) => readPairing(pairingUrl("https://sagebrush.example", T.pairing().query)).pairing;
  const keyOf = async (host) => { const k = await all.get(host)?.get(); return k ? b64u(new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey))) : null; };
  const H2 = yesToAll(startTransport({ stateDir: join(home, "state-two"), verbs: new VerbTable(), host: { name: "box two" }, loopback: { port: await freePort(), origins: [] }, log: () => {} }));
  const id = H.keys.id, before = H.sessions.list().devices.length, has = (T, k) => T.sessions.list().devices.some((d) => d.key === k);
  const a = await pairFromLink(link(H), o), b = await pairFromLink(link(H2), o), k1 = await keyOf(id), k2 = await keyOf(H2.keys.id);
  ok(a.ok && b.ok && k1 && k2 && k1 !== k2 && has(H, k1) && has(H2, k2) && !all.get("") , "two hosts: each knows this browser by a key of its own", { a, b, k1, k2 });
  const f = await forgetHost(hostRecords(m).find((r) => r.id === id), o);
  ok(f.removedAtHost && (await keyOf(id)) === null && !has(H, k1) && (await keyOf(H2.keys.id)) === k2 && "client" in await openHost(hostRecords(m)[0], o), "one forgotten: its key is gone here and there, and the other host still knows this browser", f);
  const c = await pairFromLink(link(H), o), k3 = await keyOf(id);
  ok(c.ok && k3 && k3 !== k1 && has(H, k3) && H.sessions.list().devices.length === before + 1, "…and a new link pairs it again, with a new key", c);
  // (the host out of reach as it's forgotten: the key is gone all the same, and never used again)
  const off = await forgetHost({ ...hostRecords(m).find((r) => r.id === id), relay: undefined, port: await freePort() }, o);
  const d = await pairFromLink(link(H), o), k4 = await keyOf(id);
  ok(!off.removedAtHost && has(H, k3) && d.ok && k4 !== k3 && k4 !== k1, "forgotten while it can't be reached: the old key is gone from here, and pairing makes a new one", { off, d });
  // (removed at the host by another device of theirs)
  const other = b64u(crypto.getRandomValues(new Uint8Array(32)));
  H.sessions.hello(other, { code: H.sessions.newCode().code, kind: "browser" });
  H.sessions.remove(other, k4);
  const no = await openHost(hostRecords(m).find((r) => r.id === id), o);
  let codes = 0;
  const stop = new AbortController(), e = await pairFromLink(link(H), { ...o, signal: stop.signal, onCode: () => { codes++; stop.abort(); } }), k5 = await keyOf(id);
  ok(/pair it with a new link/.test(no.failed ?? "") && e.ok && codes === 1 && k5 !== k4 && has(H, k5) && !has(H, k4), "removed at the host: told so, and a new link pairs this browser with a new key, once the code is sent whatever is pressed", { no, e, codes });
  const old = H.sessions.hello(k4, { code: H.sessions.newCode().code, kind: "browser" });
  ok(old.reason === "removed", "…while the key it removed stays refused, even with a good code", old);
  // (its key can't be read here any more: said, with nothing sent; a new link pairs this browser with a new one)
  {
    const real = all.get(id), n = H.sessions.list().devices.length, k = await keyOf(id); let cleared = 0;
    all.set(id, { ...real, get: async () => (cleared ? real.get() : null), clear: async (was) => { cleared++; await real.clear(was ?? undefined); } });
    const lost = await openHost(hostRecords(m).find((r) => r.id === id), o), kept = cleared;
    const anew = await pairFromLink(link(H), o), k7 = await keyOf(id);
    ok(/pair it again/.test(lost.failed ?? "") && kept === 0 && anew.ok && cleared === 1 && k7 !== k && has(H, k7) && H.sessions.list().devices.length === n + 1, "a key that can't be read any more: opening the host says to pair it again and makes no other; a new link pairs with a new key", { lost, anew, cleared });
  }
  // (a host paired before each had a key of its own: the shared key goes on for the others)
  const shared = memStore(); all.set("", shared);
  const s = await deviceKey(shared), sk = b64u(s.publicRaw), m2 = memStorage(), o2 = { ...o, storage: m2 };
  for (const T of [H, H2]) { all.delete(T.keys.id); await pairFromLink(link(T), { ...o2, device: s }); }
  H.sessions.remove(other, sk);
  const g = await pairFromLink(link(H), o2), k6 = await keyOf(id);
  ok(g.ok && k6 && k6 !== sk && has(H2, sk) && (await keyOf("")) === sk && "client" in await openHost(hostRecords(m2).find((r) => r.id === H2.keys.id), o2), "one of two hosts that share a key from before removes it: that one gets a key of its own, and the other goes on", { g, k6 });
  await forgetHost(hostRecords(m2).find((r) => r.id === id), o2);
  const stays = await keyOf("");
  await forgetHost(hostRecords(m2)[0], o2);
  ok(stays === sk && (await keyOf("")) === null && !has(H2, sk), "…the shared key goes with the last host forgotten");
  H2.stop();
}

H.stop();
relay.kill();
cleanup();
done();
