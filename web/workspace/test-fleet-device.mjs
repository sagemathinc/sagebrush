// ci: web-runner order=352 runner=bun chrome
// This browser's device key and chain pin for an Autonomous fleet (fleet-device.ts; app pairing r4 §1-§2, §6 H2), in
// headless Chromium with real WebCrypto and IndexedDB: the module bundled by Bun and served on loopback (a secure
// context), each case on a page of its own.
//   CHROME=google-chrome bun web/workspace/test-fleet-device.mjs
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

const built = await Bun.build({ entrypoints: [join(here, "fleet-device.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("fleet-device.ts didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><script type="module">import * as m from "/fleet-device.js"; window.fd = m; window.ready = true;</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new URL(r.url).pathname === "/fleet-device.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } }) });
const site = `http://127.0.0.1:${server.port}`;

const F1 = "a".repeat(25) + "a", F2 = "b".repeat(25) + "e";
// (the fleet core on this side, with Node's WebCrypto and the frozen schemas: createFleet's entries verified as the
//  server verifies them, core chain.mjs apply)
const core = await import("./fleet/core/index.mjs");
const fleetSchema = (await import("./fleet/fleet.schema.json", { with: { type: "json" } })).default, reasons = (await import("./fleet/reasons.json", { with: { type: "json" } })).default;
core.useCrypto(core.webCrypto());
core.useSchemas((n) => ({ "fleet.schema.json": fleetSchema, "reasons.json": reasons })[n]);
async function verifyGenesis(entry, fleet, aud) {
  try {
    const bytes = new Uint8Array(entry);
    const { state } = await core.applyChainEntry(null, bytes, { aud, fleet });
    const env = core.parseCanonical(bytes);
    const signed = core.signedBytes(env.type, env.signer, env.body);
    return { ok: true, type: env.type, op: env.body.op, seq: env.body.seq, signerKind: env.signer.kind, signerId: env.signer.id, deviceId: env.body.device.id, tier: env.body.device.tier, name: env.body.device.name,
      deviceKey: [...core.unb64(env.body.device.key, 32)], recoveryKey: env.body.recovery_key.key, head: state.head, signedHex: Buffer.from(signed).toString("hex") };
  } catch (e) { return { ok: false, error: String(e?.message ?? e) }; }
}
const recoveryPublic = async (code, fleet) => core.b64((await core.recoveryKey(code, fleet)).raw);
/** A waiting host, as /pairings/lookup answers for it: real keys, its fingerprint, and what the GPU card shows. */
async function fakeHost() {
  const k = await core.keyFromSeed(core.random(32));
  const enc = core.random(32); enc[0] |= 1;
  const host = core.newId(), full = await core.hostFingerprint(host, k.raw, enc), name = "gpu-" + host.slice(0, 6);
  const lookup = { pairing: core.newId(), host, sign_key: core.b64(k.raw), enc_key: core.b64(enc), fingerprint: core.b64(full), name, expires_at_ms: 0 };
  return { lookup, subject: { host, sign_key: lookup.sign_key, enc_key: lookup.enc_key, fingerprint: lookup.fingerprint, name }, shown: core.showFingerprint(full) };
}
// (canonical base64url SHA-256 values: 42 characters, then one whose pad bits are zero)
const H = (c) => c.repeat(42) + "A";
const B = await browser();
// (the helper's navigate and reload wait for the Agents app; this plain page is ready when its module is)
const settle = async (P, before) => { for (const t = Date.now(); P.loads === before && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(`window.ready === true`, 10000); };
const go = async (P, url) => { const n = P.loads; await P.send("Page.navigate", { url }); await settle(P, n); };
const reload = async (P) => { const n = P.loads; await P.send("Page.reload", {}); await settle(P, n); };
const page = async (url = site + "/") => { const P = await B.tab(); await go(P, url); return P; };
const err = (P, expr) => P.ev(`(async () => { try { await (${expr}); return null; } catch (e) { return String(e?.message ?? e); } })()`);
try {
  // ---- the key
  {
    const P = await page();
    ok((await P.ev(`fd.ed25519Available()`)) === true, "K-1: this Chromium's WebCrypto makes non-extractable Ed25519 keys");
    ok((await P.ev(`fd.deviceKey(${JSON.stringify(F1)})`)) === null, "K-1: a fleet with no key here: none");
    const pub = await P.ev(`fd.makeDeviceKey(${JSON.stringify(F1)}).then((b) => [...b])`);
    ok(Array.isArray(pub) && pub.length === 32, "K-2: makeDeviceKey gives the public key's 32 raw bytes", pub?.length);
    const again = await P.ev(`fd.deviceKey(${JSON.stringify(F1)}).then((k) => k && [...k.publicRaw])`);
    ok(JSON.stringify(again) === JSON.stringify(pub), "K-2: deviceKey gives the same public key back");
    ok(/already has a device key/.test(await err(P, `fd.makeDeviceKey(${JSON.stringify(F1)})`)), "K-2: a second key for the same fleet is refused (one per fleet per install)");
    // (the stored record, read straight from IndexedDB: the private half is a non-extractable CryptoKey, nothing else holds it)
    const stored = await P.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-fleet-v1"); r.onsuccess = () => { const g = r.result.transaction("keys").objectStore("keys").get(${JSON.stringify(F1)}); g.onsuccess = async () => { const k = g.result; let exported = null; try { await crypto.subtle.exportKey("pkcs8", k.keys.privateKey); exported = "exported"; } catch (e) { exported = e.name; } ok({ keys: Object.keys(k).sort().join(), privType: k.keys.privateKey.type, extractable: k.keys.privateKey.extractable, alg: k.keys.privateKey.algorithm.name, exported }); }; }; })`);
    ok(stored.keys === "created,keys,publicRaw" && stored.privType === "private" && stored.extractable === false && stored.alg === "Ed25519" && stored.exported === "InvalidAccessError", "K-3: the record holds a non-extractable Ed25519 CryptoKey pair and the public bytes only; exportKey of the private half is refused", stored);
    await reload(P);
    ok(JSON.stringify(await P.ev(`fd.deviceKey(${JSON.stringify(F1)}).then((k) => k && [...k.publicRaw])`)) === JSON.stringify(pub), "K-3: the key is the same after a reload");
    ok((await P.ev(`fd.deviceKey(${JSON.stringify(F2)})`)) === null, "K-3: another fleet has no key (keys are per fleet)");
  }
  {
    // (two tabs making the first key at once: one keeps it, the other is refused; never two)
    const P = await page(), Q = await page();
    const both = await Promise.all([err(P, `fd.makeDeviceKey(${JSON.stringify(F2)})`), err(Q, `fd.makeDeviceKey(${JSON.stringify(F2)})`)]);
    ok(both.filter((e) => e === null).length === 1 && both.some((e) => /already has a device key/.test(e ?? "")), "K-4: two tabs making the same fleet's key at once: exactly one key is made", both);
  }
  {
    // (another origin of the same site's host, as DEV and PROD are: its own store, no key there)
    const P = await page(`http://localhost:${server.port}/`);
    ok((await P.ev(`fd.deviceKey(${JSON.stringify(F1)})`)) === null, "K-5: another origin has its own store: the key made on 127.0.0.1 isn't there on localhost");
  }
  {
    // (a browser without WebCrypto Ed25519: no key, no fallback, nothing stored)
    const P = await page();
    await P.ev(`(crypto.subtle.generateKey = () => Promise.reject(new DOMException("unsupported", "NotSupportedError")), true)`);
    const F3 = "c".repeat(25) + "i";
    ok((await P.ev(`fd.ed25519Available()`)) === false && /can't hold a Sagebrush device key/.test(await err(P, `fd.makeDeviceKey(${JSON.stringify(F3)})`)) && (await P.ev(`fd.deviceKey(${JSON.stringify(F3)})`)) === null, "K-6: without WebCrypto Ed25519: unavailable, makeDeviceKey refused, nothing stored");
  }
  // ---- the pin
  {
    const P = await page(), F = "d".repeat(25) + "m";
    const adv = (seq, hash) => err(P, `fd.advancePin(${JSON.stringify(F)}, { seq: ${seq}, hash: ${JSON.stringify(hash)} })`);
    const pinNow = () => P.ev(`fd.pin(${JSON.stringify(F)})`);
    const adv2 = (fleet, seq, hash) => err(P, `fd.advancePin(${JSON.stringify(fleet)}, { seq: ${seq}, hash: ${JSON.stringify(hash)} })`);
    ok((await pinNow()) === null, "P-1: no pin at first");
    ok((await adv(0, H("A"))) === null && (await adv(0, H("A"))) === null && (await adv(3, H("B"))) === null, "P-1: the first entry, the same again (no change), then a later one: each accepted");
    const p1 = await pinNow();
    ok(p1.seq === 3 && p1.hash === H("B") && p1.forked === false, "P-1: the pin is the newest entry", p1);
    ok((await adv(3, H("C"))) === "chain_fork", "P-2: the same seq with another hash (a fork): refused, chain_fork");
    const p2 = await pinNow();
    ok(p2.forked === true && p2.seq === 3 && p2.hash === H("B"), "P-2: the fleet is marked forked here; the pin itself is unchanged", p2);
    ok((await adv(9, H("D"))) === "chain_fork" && (await adv(3, H("B"))) === "chain_fork", "P-2: a forked fleet's pin never moves again, not even with the pinned entry itself");
    await reload(P);
    ok((await pinNow()).forked === true, "P-2: the fork mark survives a reload");
    const G = "e".repeat(25) + "q";
    const advG = (seq, hash) => err(P, `fd.advancePin(${JSON.stringify(G)}, { seq: ${seq}, hash: ${JSON.stringify(hash)} })`);
    ok((await advG(5, H("E"))) === null && (await advG(4, H("F"))) === "chain_fork" && (await P.ev(`fd.pin(${JSON.stringify(G)})`)).forked === true, "P-3: a lower seq (a rollback) is a fork too");
    // (P-4: bad input on a fleet never pinned, so a refusal is the input's own, never an earlier fork's: the exact reason,
    //  and the pin still null)
    const K = "g".repeat(25) + "y";
    for (const [why, expr, reason] of [["fleet-upper", `fd.pin(${JSON.stringify(F.toUpperCase())})`, /not a fleet id/], ["fleet-last-char", `fd.pin(${JSON.stringify("d".repeat(26))})`, /not a fleet id/], ["seq-negative", `fd.advancePin(${JSON.stringify(K)}, { seq: -1, hash: ${JSON.stringify(H("A"))} })`, /not a chain position/], ["seq-float", `fd.advancePin(${JSON.stringify(K)}, { seq: 1.5, hash: ${JSON.stringify(H("A"))} })`, /not a chain position/], ["hash-short", `fd.advancePin(${JSON.stringify(K)}, { seq: 9, hash: "abc" })`, /not a chain position/], ["hash-pad-bits", `fd.advancePin(${JSON.stringify(K)}, { seq: 9, hash: ${JSON.stringify("A".repeat(42) + "B")} })`, /not a chain position/]]) {
      const e = await err(P, expr);
      ok(reason.test(e ?? "") && (await P.ev(`fd.pin(${JSON.stringify(K)})`)) === null, `P-4.${why}: refused as bad input (${reason.source}), nothing pinned`, e);
    }
    ok((await adv2(K, 9, H("A"))) === null && (await P.ev(`fd.pin(${JSON.stringify(K)})`)).seq === 9, "P-4: then a good position on that fleet is taken (the refusals left it clean)");
  }
  // ---- Reset this device
  {
    const P = await page(), F = "f".repeat(25) + "u";
    const before = await P.ev(`fd.makeDeviceKey(${JSON.stringify(F)}).then((b) => [...b])`);
    await err(P, `fd.advancePin(${JSON.stringify(F)}, { seq: 2, hash: ${JSON.stringify(H("A"))} })`);
    await err(P, `fd.advancePin(${JSON.stringify(F)}, { seq: 2, hash: ${JSON.stringify(H("B"))} })`);
    ok((await P.ev(`fd.pin(${JSON.stringify(F)})`)).forked === true, "R-1 precondition: a key and a forked pin");
    await P.ev(`fd.resetDevice(${JSON.stringify(F)}).then(() => true)`);
    ok((await P.ev(`fd.deviceKey(${JSON.stringify(F)})`)) === null && (await P.ev(`fd.pin(${JSON.stringify(F)})`)) === null, "R-1: Reset deletes the key and the pin, the fork mark with it");
    const after = await P.ev(`fd.makeDeviceKey(${JSON.stringify(F)}).then((b) => [...b])`);
    ok(after.length === 32 && JSON.stringify(after) !== JSON.stringify(before), "R-1: afterwards the install makes a new key (a new device), never the old one");
  }
  // ---- the unfinished-fleet reset (#6804): resetUnfinished, every listed fleet's pin read in the ONE transaction that
  // deletes them all; any past genesis or forked refuses the whole reset, nothing deleted
  {
    const P = await page();
    const G = "g".repeat(25) + "a", G1 = "g".repeat(25) + "e", G2 = "g".repeat(25) + "i", G3 = "g".repeat(25) + "m";
    const setup = async (f, seq, fork) => {
      await P.ev(`fd.makeDeviceKey(${JSON.stringify(f)}).then(() => true)`);
      await P.ev(`fd.advancePin(${JSON.stringify(f)}, { seq: ${seq}, hash: ${JSON.stringify(H("A"))} }).then(() => true)`);
      if (fork) await err(P, `fd.advancePin(${JSON.stringify(f)}, { seq: ${seq}, hash: ${JSON.stringify(H("B"))} })`);
    };
    const state = (f) => P.ev(`Promise.all([fd.deviceKey(${JSON.stringify(f)}), fd.pin(${JSON.stringify(f)})]).then(([k, p]) => ({ key: !!k, seq: p ? p.seq : null }))`);
    await setup(G, 0, false); await setup(G1, 1, false); await setup(G2, 0, true);
    await P.ev(`fd.resetUnfinished([${JSON.stringify(G)}]).then(() => true)`);
    const g = await state(G);
    ok(!g.key && g.seq === null, "R-2/#6804: an unfinished reset of a fleet still at genesis deletes its key and pin", g);
    const past = String(await err(P, `fd.resetUnfinished([${JSON.stringify(G1)}])`)), g1 = await state(G1);
    ok(/moved on/.test(past) && g1.key && g1.seq === 1, "R-2/#6804: a pin past genesis refuses it: the key and pin kept", { past, g1 });
    const forked = String(await err(P, `fd.resetUnfinished([${JSON.stringify(G2)}])`)), g2 = await state(G2);
    ok(/moved on/.test(forked) && g2.key, "R-2/#6804: a forked pin refuses it too: nothing deleted", { forked, g2 });
    // (all or none: two fleets, one moved on: neither is deleted, never a partial reset (the Codex review, #1))
    await setup(G, 0, false); await setup(G3, 0, false);
    await P.ev(`fd.advancePin(${JSON.stringify(G3)}, { seq: 1, hash: ${JSON.stringify(H("C"))} }).then(() => true)`);
    const both = String(await err(P, `fd.resetUnfinished([${JSON.stringify(G)}, ${JSON.stringify(G3)}])`));
    const a1 = await state(G), a3 = await state(G3);
    ok(/moved on/.test(both) && a1.key && a1.seq === 0 && a3.key && a3.seq === 1, "R-2/#6804: two fleets, one moved on: the whole reset is refused, BOTH kept (no partial reset)", { both, a1, a3 });
    // (a pin advance racing the reset, both queued at once; IndexedDB runs them in the order they were made, so each
    //  order has one exact outcome (the Codex review, #2): the check and the delete in separate transactions would let
    //  the advance run between them, and the reset-first case would then lose the new pin too)
    const race = (first) => P.ev(`(async () => {
      const F = ${JSON.stringify(G)};
      await fd.resetDevice(F); await fd.makeDeviceKey(F); await fd.advancePin(F, { seq: 0, hash: ${JSON.stringify(H("A"))} });
      const reset = () => fd.resetUnfinished([F]), move = () => fd.advancePin(F, { seq: 1, hash: ${JSON.stringify(H("D"))} });
      const [x, y] = ${JSON.stringify(first)} === "reset" ? await Promise.allSettled([reset(), move()]).then(([r, m]) => [r, m]) : await Promise.allSettled([move(), reset()]).then(([m, r]) => [r, m]);
      const k = await fd.deviceKey(F), p = await fd.pin(F);
      return { reset: x.status, move: y.status, key: !!k, seq: p ? p.seq : null };
    })()`);
    const rf = await race("reset"), mf = await race("move");
    ok(rf.reset === "fulfilled" && rf.move === "fulfilled" && !rf.key && rf.seq === 1, "R-2/#6804: reset queued first: it runs at genesis (key deleted), then the advance writes its pin (seq 1, kept)", rf);
    ok(mf.move === "fulfilled" && mf.reset === "rejected" && mf.key && mf.seq === 1, "R-2/#6804: the advance queued first: the reset sees seq 1 and refuses; the key and pin kept", mf);
    await P.ev(`Promise.all(${JSON.stringify([G, G1, G2, G3])}.map((f) => fd.resetDevice(f))).then(() => true)`);
  }

  // ---- the module's surface: storage only, nothing that signs or gives out a private key
  {
    // ---- deviceSigner: signatures by WebCrypto over the stored key, never the key; refused without a key, when forked, after a reset
    const P = await page();
    const D = "d".repeat(25) + "q";
    ok((await err(P, `fd.deviceSigner(${JSON.stringify(D)}, "sb.browser-session.v1")`))?.includes("no device key") === true, "D-1: no key for the fleet: no signer");
    const pub = await P.ev(`fd.makeDeviceKey(${JSON.stringify(D)}).then((b) => [...b])`);
    const r = await P.ev(`(async () => {
      const s = await fd.deviceSigner(${JSON.stringify(D)}, "sb.browser-session.v1");
      const msg = new TextEncoder().encode("sagebrush.sig.v1\\nsb.browser-session.v1\\n{\\"kind\\":\\"device\\"}\\n{}");
      const sig = await s.sign(msg);
      const pk = await crypto.subtle.importKey("raw", s.publicRaw, { name: "Ed25519" }, true, ["verify"]);
      return { keys: Object.keys(s).sort().join(), frozen: Object.isFrozen(s), pub: [...s.publicRaw], len: sig.length, verifies: await crypto.subtle.verify("Ed25519", pk, sig, msg),
        other: await crypto.subtle.verify("Ed25519", pk, sig, new TextEncoder().encode("sagebrush.sig.v1\\nsb.browser-session.v1\\n{}\\n{}")) };
    })()`);
    ok(r.keys === "publicRaw,sign,type" && r.frozen && JSON.stringify(r.pub) === JSON.stringify(pub), "D-2: the signer is { type, publicRaw, sign } only, frozen, with the stored key's public bytes", r);
    ok(r.len === 64 && r.verifies === true && r.other === false, "D-2: sign gives a 64-byte Ed25519 signature that verifies under the device's public key, and only for its message", r);
    // (a signer handed out, then the fleet forked here: it signs nothing; a new one isn't given either)
    const forkedSign = await P.ev(`(async () => {
      const s = await fd.deviceSigner(${JSON.stringify(D)}, "sb.browser-session.v1");
      await fd.advancePin(${JSON.stringify(D)}, { seq: 2, hash: ${JSON.stringify(H("A"))} });
      try { await fd.advancePin(${JSON.stringify(D)}, { seq: 2, hash: ${JSON.stringify(H("B"))} }); } catch {}
      try { await s.sign(new TextEncoder().encode("sagebrush.sig.v1\\nsb.browser-session.v1\\nx")); return "signed"; } catch (e) { return String(e.message); }
    })()`);
    ok(/forked/.test(forkedSign), "D-3: a signer made before the fleet forked here refuses to sign after", forkedSign);
    ok(/forked/.test(String(await err(P, `fd.deviceSigner(${JSON.stringify(D)}, "sb.browser-session.v1")`))), "D-3: a forked fleet gets no signer");
    // (reset, then a new key: the old signer signs nothing, not with the old key nor with the new one)
    const E2 = "e".repeat(25) + "a";
    const afterReset = await P.ev(`(async () => {
      await fd.makeDeviceKey(${JSON.stringify(E2)});
      const s = await fd.deviceSigner(${JSON.stringify(E2)}, "sb.browser-session.v1");
      await fd.resetDevice(${JSON.stringify(E2)});
      const rec = new TextEncoder().encode("sagebrush.sig.v1\\nsb.browser-session.v1\\nx");
      let gone; try { await s.sign(rec); gone = "signed"; } catch (e) { gone = String(e.message); }
      await fd.makeDeviceKey(${JSON.stringify(E2)});
      let renewed; try { await s.sign(rec); renewed = "signed"; } catch (e) { renewed = String(e.message); }
      return { gone, renewed };
    })()`);
    ok(/changed/.test(afterReset.gone) && /changed/.test(afterReset.renewed), "D-4: after resetDevice (and a new key), a signer handed out before signs nothing", afterReset);
    // (SEC: the channel's signer signs session records only, never a chain entry or other bytes; no signer for other types)
    const F5 = "f".repeat(25) + "e";
    const narrow = await P.ev(`(async () => {
      await fd.makeDeviceKey(${JSON.stringify(F5)});
      const s = await fd.deviceSigner(${JSON.stringify(F5)}, "sb.browser-session.v1");
      const te = new TextEncoder();
      const tryS = async (bytes) => { try { const sig = await s.sign(bytes); return sig.length === 64 ? "signed" : "odd"; } catch (e) { return String(e.message); } };
      const tryT = async (t) => { try { await fd.deviceSigner(${JSON.stringify(F5)}, t); return "given"; } catch (e) { return String(e.message); } };
      return {
        chain: await tryS(te.encode('sagebrush.sig.v1\\nsb.device-chain.v1\\n{"kind":"device"}\\n{}')),
        repo: await tryS(te.encode("sagebrush.sig.v1\\nsb.repo-key.v1\\n{}\\n{}")),
        bare: await tryS(te.encode("hello")),
        prefixOnly: await tryS(te.encode("sagebrush.sig.v1\\nsb.browser-session.v1\\n")),
        lookalike: await tryS(te.encode("sagebrush.sig.v1\\nsb.browser-session.v1x\\n{}\\n{}")),
        session: await tryS(te.encode('sagebrush.sig.v1\\nsb.browser-session.v1\\n{"kind":"device"}\\n{"session":"x"}')),
        // (the bytes changed while the signer awaits its checks: the copy it checked is the one signed)
        swapped: await (async () => {
          const good = te.encode('sagebrush.sig.v1\\nsb.browser-session.v1\\n{"kind":"device"}\\n{}');
          const p = s.sign(good);
          good.set(te.encode("sagebrush.sig.v1\\nsb.device-chain.v1\\n"));
          const sig = await p;
          const pk = await crypto.subtle.importKey("raw", s.publicRaw, { name: "Ed25519" }, true, ["verify"]);
          return { overChain: await crypto.subtle.verify("Ed25519", pk, sig, good),
            overSession: await crypto.subtle.verify("Ed25519", pk, sig, te.encode('sagebrush.sig.v1\\nsb.browser-session.v1\\n{"kind":"device"}\\n{}')) };
        })(),
        chainType: await tryT("sb.device-chain.v1"), agentType: await tryT("sb.agent-message.v1"),
      };
    })()`);
    ok(/envelopes only/.test(narrow.chain) && /envelopes only/.test(narrow.repo), "D-5: the session signer refuses a chain entry's (sb.device-chain.v1) and a repo key's bytes", narrow);
    ok(/envelopes only/.test(narrow.bare) && /envelopes only/.test(narrow.prefixOnly) && /envelopes only/.test(narrow.lookalike), "D-5: and bare bytes, the bare prefix, and a type that only starts the same", narrow);
    ok(narrow.session === "signed", "D-5: it still signs a session record", narrow);
    ok(narrow.swapped.overChain === false && narrow.swapped.overSession === true, "D-5: bytes changed while it signs: the signature is over the session record it checked, not the new bytes", narrow.swapped);
    ok(/no device signer/.test(narrow.chainType) && /no device signer/.test(narrow.agentType), "D-5: no signer is given for chain entries or agent messages", narrow);
    await P.ev(`Promise.all([fd.resetDevice(${JSON.stringify(D)}), fd.resetDevice(${JSON.stringify(E2)}), fd.resetDevice(${JSON.stringify(F5)})]).then(() => true)`);
  }
  {
    // ---- the signer takes any realm's bytes (an iframe's, a view at an offset), and drops a signature a fork overtook
    const P = await page();
    const G = "g".repeat(25) + "a";
    const r = await P.ev(`(async () => {
      await fd.makeDeviceKey(${JSON.stringify(G)});
      const s = await fd.deviceSigner(${JSON.stringify(G)}, "sb.browser-session.v1");
      const pk = await crypto.subtle.importKey("raw", s.publicRaw, { name: "Ed25519" }, true, ["verify"]);
      const rec = 'sagebrush.sig.v1\\nsb.browser-session.v1\\n{"kind":"device"}\\n{}';
      const f = document.createElement("iframe"); document.body.append(f);
      const foreign = new f.contentWindow.Uint8Array(new TextEncoder().encode(rec));
      let iframe; try { const sig = await s.sign(foreign); iframe = await crypto.subtle.verify("Ed25519", pk, sig, new TextEncoder().encode(rec)) ? "signed" : "bad"; } catch (e) { iframe = String(e.message); }
      f.remove();
      const big = new Uint8Array(8 + rec.length); big.set(new TextEncoder().encode(rec), 8);
      const view = big.subarray(8);
      const vsig = await s.sign(view);
      const offset = await crypto.subtle.verify("Ed25519", pk, vsig, new TextEncoder().encode(rec));
      let dv; try { await s.sign(new DataView(new TextEncoder().encode(rec).buffer)); dv = "signed"; } catch (e) { dv = String(e.message); }
      // (a fork committed by "another tab" while WebCrypto signs: the signature is dropped)
      const orig = crypto.subtle.sign;
      crypto.subtle.sign = async function (...a) {
        const out = await orig.apply(this, a);
        await fd.advancePin(${JSON.stringify(G)}, { seq: 4, hash: ${JSON.stringify(H("A"))} });
        try { await fd.advancePin(${JSON.stringify(G)}, { seq: 4, hash: ${JSON.stringify(H("B"))} }); } catch {}
        return out;
      };
      let overtaken; try { await s.sign(new TextEncoder().encode(rec)); overtaken = "signed"; } catch (e) { overtaken = String(e.message); } finally { crypto.subtle.sign = orig; }
      await fd.resetDevice(${JSON.stringify(G)});
      return { iframe, offset, dv, overtaken };
    })()`);
    ok(r.iframe === "signed", "D-6: a session record in a same-origin iframe's Uint8Array is signed (WebCrypto takes any realm's view)", r);
    ok(r.offset === true, "D-6: a view at an offset is signed over exactly its own bytes", r);
    ok(/envelopes only/.test(r.dv), "D-6: a DataView isn't bytes: refused", r);
    ok(/forked/.test(r.overtaken), "D-7: a fork committed while the signature was being made: the signature is dropped, refused as forked", r);
  }
  {
    // ---- createFleet (the Dec 12 path, piece 7; the security review's G1-G5): the device key and the fleet's genesis in one call that
    // takes no body and no bytes, built and checked here; each entry verified again below by the core as the server does
    const P = await page();
    const AUD = "https://dev.sagebrush.space";
    const C1 = "c".repeat(25) + "a", C2 = "c".repeat(25) + "e", C3 = "c".repeat(25) + "i", C4 = "c".repeat(25) + "m";
    // (created and committed, as the page does once the server has the genesis)
    const mk = (f, extra = "") => `fd.createFleet(${JSON.stringify(f)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000, name: "Test browser"${extra} }).then(async (r) => { await r.commit(); return { entry: [...r.entry], code: r.recoveryCode, device: r.device }; })`;
    // (no network and no other storage while it runs: fetch, XHR and beacons counted, localStorage and sessionStorage read)
    const made = await P.ev(`(async () => {
      let net = 0; const f = window.fetch, x = XMLHttpRequest.prototype.open, b = navigator.sendBeacon;
      window.fetch = (...a) => (net++, f(...a)); XMLHttpRequest.prototype.open = function (...a) { net++; return x.apply(this, a); }; navigator.sendBeacon = (...a) => (net++, b.apply(navigator, a));
      const snap = () => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]);
      const before = snap();
      try { const r = await ${mk(C1)}; return { ...r, net, storage: snap() === before }; } finally { window.fetch = f; XMLHttpRequest.prototype.open = x; navigator.sendBeacon = b; }
    })()`);
    const v = await verifyGenesis(made.entry, C1, AUD);
    ok(v.ok && v.op === "genesis" && v.seq === 0 && v.type === "sb.device-chain.v1" && v.signerKind === "device" && v.signerId === made.device && v.deviceId === made.device && v.tier === "browser", "C-1: createFleet gives a genesis the chain's own rules accept: sb.device-chain.v1, op genesis, seq 0, signed by the device it enrolls, tier browser", v);
    const stored = await P.ev(`Promise.all([fd.deviceKey(${JSON.stringify(C1)}), fd.pin(${JSON.stringify(C1)})]).then(([k, p]) => ({ key: k && [...k.publicRaw], pin: p }))`);
    ok(v.ok && JSON.stringify(stored.key) === JSON.stringify(v.deviceKey) && stored.pin?.seq === 0 && stored.pin.hash === v.head && stored.pin.forked === false, "C-1: the device key it stored is the one the genesis enrolls, and the pin is the genesis (seq 0, its hash)", { stored, v });
    ok(/^[a-z2-7]{4}(-[a-z2-7]{1,4}){6}$/.test(made.code) && v.ok && v.recoveryKey === (await recoveryPublic(made.code, C1)), "C-1: the recovery code shown derives exactly the recovery key in the genesis (its public half only)", { code: made.code });
    ok(made.net === 0 && made.storage === true, "C-1/R5: nothing is sent, and localStorage and sessionStorage are unchanged, while it runs", { net: made.net, storage: made.storage });
    // (G4: the code and its seed are nowhere in this origin's IndexedDB: every record's fields, and its text where it has any)
    const idb = await P.ev(`(async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-fleet-v1"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const all = async (s) => new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); });
      const one = async (s, k) => new Promise((ok) => { const r = db.transaction(s).objectStore(s).get(k); r.onsuccess = () => ok(r.result); });
      const mine = { key: await one("keys", ${JSON.stringify(C1)}), pin: await one("pins", ${JSON.stringify(C1)}) };
      const keys = await all("keys"), pins = await all("pins");
      db.close();
      return { keyFields: Object.keys(mine.key ?? {}).sort().join(), pinFields: Object.keys(mine.pin ?? {}).sort().join(), stores: [...db.objectStoreNames].sort().join(),
        text: JSON.stringify(pins) + JSON.stringify(keys.map((k) => ({ ...k, keys: null, publicRaw: [...k.publicRaw] }))) };
    })()`);
    const bare = made.code.replace(/-/g, "");
    ok(idb.keyFields === "created,device,keys,publicRaw" && idb.pinFields === "hash,seq" && idb.stores === "keys,pins" && !idb.text.includes(bare) && !idb.text.includes(made.code), "C-2/G4: the recovery code and key are stored nowhere: the stores hold only the device key's record and the pin", idb);
    // (G3: one use; and refused where the install already has a key or a pin for the fleet)
    ok(/already has a device key/.test(String(await err(P, mk(C1)))), "C-3/G3: a second createFleet for the same fleet is refused");
    await P.ev(`fd.makeDeviceKey(${JSON.stringify(C2)}).then(() => true)`);
    ok(/already has a device key/.test(String(await err(P, mk(C2)))), "C-3/G3: a fleet this install already has a key for: refused");
    await P.ev(`fd.advancePin(${JSON.stringify(C3)}, { seq: 3, hash: ${JSON.stringify(H("Q"))} }).then(() => true)`);
    ok(/already follows/.test(String(await err(P, mk(C3)))) && (await P.ev(`fd.deviceKey(${JSON.stringify(C3)})`)) === null, "C-3/G3: a fleet this install follows (a pin): refused, no key made", null);
    // (two at once, as two tabs: exactly one keeps a key and gets its entry; the other's is dropped)
    const race = await P.ev(`Promise.allSettled([${mk(C4)}, ${mk(C4)}]).then((rs) => rs.map((r) => r.status === "fulfilled" ? { device: r.value.device, entry: r.value.entry } : { error: String(r.reason?.message ?? r.reason) }))`);
    const won = race.filter((r) => r.device);
    const kept = await P.ev(`fd.deviceKey(${JSON.stringify(C4)}).then((k) => k && [...k.publicRaw])`);
    const wv = won.length === 1 ? await verifyGenesis(won[0].entry, C4, AUD) : null;
    ok(won.length === 1 && race.some((r) => /already has a device key/.test(r.error ?? "")) && wv?.ok && JSON.stringify(wv.deviceKey) === JSON.stringify(kept), "C-3/G3: two createFleet at once: one entry returned, matching the key kept; the other refused", race.map((r) => r.error ?? r.device));
    // (the Codex review's final round: nothing is kept before commit(), which the page runs only once the server has the
    //  genesis; a POST refused for a sign-in that ran out in between leaves nothing, and a new create after signing in
    //  again goes ahead; a commit runs once)
    {
      const C9 = "k".repeat(25) + "q";
      const r = await P.ev(`(async () => {
        const first = await fd.createFleet(${JSON.stringify(C9)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000, name: "First" });
        window.__firstCommit = first.commit;
        const before = { key: await fd.deviceKey(${JSON.stringify(C9)}), pin: await fd.pin(${JSON.stringify(C9)}) };
        // (the server refused the first (stale_auth): never committed; signed in again, a new create)
        const second = await fd.createFleet(${JSON.stringify(C9)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now(), name: "Second" });
        await second.commit();
        const kept = await fd.deviceKey(${JSON.stringify(C9)});
        let again; try { await second.commit(); again = "committed"; } catch (e) { again = String(e.message); }
        let stale; try { await window.__firstCommit(); stale = "committed"; } catch (e) { stale = String(e.message); }
        return { before: before.key === null && before.pin === null, second: [...second.entry], kept: kept && [...kept.publicRaw], again, stale };
      })()`);
      const sv = await verifyGenesis(r.second, C9, AUD);
      ok(r.before === true, "C-7: before commit() nothing is kept: no key, no pin (a genesis the server refused leaves nothing behind)", r);
      ok(sv.ok && JSON.stringify(sv.deviceKey) === JSON.stringify(r.kept), "C-7: a new createFleet after the first was never committed goes ahead, and its commit keeps its own key", r);
      ok(/already kept/.test(r.again) && /already has a device key/.test(r.stale), "C-7: a commit runs once, and the uncommitted first one can't overwrite the kept key", r);
      await P.ev(`fd.resetDevice(${JSON.stringify(C9)}).then(() => true)`);
    }
    // (the Codex review's final round: a commit that fails (storage full) keeps nothing and may run again; two at once
    //  can't both run; after one succeeds, no other)
    {
      const C10 = "k".repeat(25) + "u";
      const r = await P.ev(`(async () => {
        const made = await fd.createFleet(${JSON.stringify(C10)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000, name: "Full disk" });
        const add = IDBObjectStore.prototype.add; let fail = 1;
        IDBObjectStore.prototype.add = function (...a) { if (this.name === "pins" && fail-- > 0) throw new DOMException("full", "QuotaExceededError"); return add.apply(this, a); };
        let first; try { await made.commit(); first = "committed"; } catch (e) { first = String(e.name || e.message); }
        IDBObjectStore.prototype.add = add;
        const between = { key: await fd.deviceKey(${JSON.stringify(C10)}), pin: await fd.pin(${JSON.stringify(C10)}) };
        const both = await Promise.allSettled([made.commit(), made.commit()]);
        let after; try { await made.commit(); after = "committed"; } catch (e) { after = String(e.message); }
        const kept = await fd.deviceKey(${JSON.stringify(C10)});
        return { first, between: between.key === null && between.pin === null, both: both.map((x) => x.status === "fulfilled" ? "ok" : String(x.reason?.message)), after, kept: !!kept && !!(await fd.pin(${JSON.stringify(C10)})) };
      })()`);
      ok(/Quota/.test(r.first) && r.between === true, "C-8: a commit that fails on storage (the key's pin refused) keeps nothing: no key without its pin", r);
      ok(r.both.filter((x) => x === "ok").length === 1 && r.both.some((x) => /being kept/.test(x)) && /already kept/.test(r.after) && r.kept, "C-8: after the failure the commit runs again and keeps the key and pin; two at once can't both run; after it, no other", r);
      await P.ev(`fd.resetDevice(${JSON.stringify(C10)}).then(() => true)`);
    }
    // (G1/G2: a caller can't put anything in the body: extra options are ignored, and bad ones refused with nothing kept)
    const C5 = "c".repeat(25) + "q";
    const extra = await P.ev(mk(C5, `, body: { op: "add" }, device: "aaaaaaaaaaaaaaaaaaaaaaaaaa", tier: "native", recovery_key: { alg: "ed25519", key: "AAAA" }, seq: 7`));
    const ev = await verifyGenesis(extra.entry, C5, AUD);
    ok(ev.ok && ev.op === "genesis" && ev.seq === 0 && ev.tier === "browser" && ev.deviceId === extra.device && extra.device !== "aaaaaaaaaaaaaaaaaaaaaaaaaa" && ev.recoveryKey === (await recoveryPublic(extra.code, C5)), "C-4/G1: a caller's body, device, tier, recovery key or seq are ignored: the body is createFleet's own", ev);
    const C6 = "c".repeat(25) + "u";
    for (const [what, opts] of [["another audience", `{ aud: "https://evil.example", authTimeMs: 1, name: "x" }`], ["a negative sign-in time", `{ aud: ${JSON.stringify(AUD)}, authTimeMs: -1, name: "x" }`],
      ["an empty name", `{ aud: ${JSON.stringify(AUD)}, authTimeMs: 1, name: "  " }`], ["a 65-character name", `{ aud: ${JSON.stringify(AUD)}, authTimeMs: 1, name: "${"n".repeat(65)}" }`]])
      ok(typeof (await err(P, `fd.createFleet(${JSON.stringify(C6)}, ${opts})`)) === "string" && (await P.ev(`fd.deviceKey(${JSON.stringify(C6)})`)) === null && (await P.ev(`fd.pin(${JSON.stringify(C6)})`)) === null, `C-5: ${what}: refused, nothing kept`);
    // (N1: the name as it's signed: control and format characters refused, NFC kept)
    for (const [what, nm] of [["a bidi override", "evil\u202Egnp.exe"], ["a zero-width space", "Lap\u200Btop"], ["a newline", "two\nlines"], ["a line separator", "a\u2028b"], ["a NUL", "a\u0000b"]])
      ok(/control or formatting/.test(String(await err(P, `fd.createFleet(${JSON.stringify(C6)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1, name: ${JSON.stringify(nm)} })`))) && (await P.ev(`fd.deviceKey(${JSON.stringify(C6)})`)) === null, `C-5/N1: a name with ${what}: refused, nothing kept`);
    // (Codex r1: forbidden characters at an edge, which a trim would have hidden; a stale sign-in)
    for (const [what, nm] of [["a leading tab", "\tLaptop"], ["a trailing newline", "Laptop\n"], ["a leading BOM", "\uFEFFLaptop"], ["a trailing paragraph separator", "Laptop\u2029"]])
      ok(/control or formatting/.test(String(await err(P, `fd.createFleet(${JSON.stringify(C6)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now(), name: ${JSON.stringify(nm)} })`))) && (await P.ev(`fd.deviceKey(${JSON.stringify(C6)})`)) === null, `C-5/N1: a name with ${what}: refused, nothing kept`);
    // (#13131: the server's window exactly, core chain.mjs: at most 15 minutes old and at most 5 ahead, to the millisecond)
    // (and with a session's own window, freshMs, that one instead)
    const HOUR = 60 * 60_000;
    const at = (ago, freshMs) => `fd.createFleet(${JSON.stringify(C6)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1.8e12 - ${ago}, name: "x", now: 1.8e12${freshMs === undefined ? "" : `, freshMs: ${freshMs}`} })`;
    for (const [what, ago, freshMs] of [["just now", 0], ["six minutes old", 6 * 60_000], ["15 minutes old", 15 * 60_000], ["five minutes ahead", -5 * 60_000],
      ["two hours old in an 8-hour window", 2 * HOUR, 8 * HOUR], ["8 hours old in an 8-hour window", 8 * HOUR, 8 * HOUR]]) {
      const entry = await P.ev(`${at(ago, freshMs)}.then((r) => [...r.entry], (e) => String(e?.message ?? e))`);
      ok(Array.isArray(entry) && (await verifyGenesis(entry, C6, AUD)).ok && JSON.parse(new TextDecoder().decode(new Uint8Array(entry))).body.at_ms === 1.8e12, `C-5: a sign-in ${what}: accepted, and its entry verifies, dated on the clock given`, Array.isArray(entry) ? undefined : entry);
    }
    for (const [what, ago, freshMs] of [["15 minutes and 1 ms old", 15 * 60_000 + 1], ["five minutes and 1 ms ahead", -5 * 60_000 - 1], ["8 hours and 1 ms old in an 8-hour window", 8 * HOUR + 1, 8 * HOUR],
      ["1 ms old in a window of 0 (a grant that ended)", 1, 0], ["five minutes and 1 ms ahead in an 8-hour window", -5 * 60_000 - 1, 8 * HOUR]])
      ok(/too old/.test(String(await err(P, at(ago, freshMs)))) && (await P.ev(`fd.deviceKey(${JSON.stringify(C6)})`)) === null && (await P.ev(`fd.pin(${JSON.stringify(C6)})`)) === null, `C-5: a sign-in ${what}: refused, nothing kept (the server would refuse the entry)`);
    for (const w of ["NaN", "-1", "0.5", "'900000'", "Infinity"])
      ok(/not a sign-in window/.test(String(await err(P, at(0, w)))) && (await P.ev(`fd.deviceKey(${JSON.stringify(C6)})`)) === null, `C-5: a window of ${w}: refused, nothing kept`);
    // (the length in characters, as the schema counts them: 64 rockets are one name, 65 aren't)
    const C8 = "c".repeat(25) + "4";
    const rockets = await P.ev(mk(C8).replace('name: "Test browser"', `name: ${JSON.stringify("🚀".repeat(64))}`));
    ok((await verifyGenesis(rockets.entry, C8, AUD)).name === "🚀".repeat(64), "C-5: a name of 64 characters outside the BMP is accepted (code points, not UTF-16 units)");
    ok(/1 to 64/.test(String(await err(P, `fd.createFleet(${JSON.stringify(C6)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now(), name: ${JSON.stringify("🚀".repeat(65))} })`))), "C-5: 65 characters: refused");
    const C7 = "c".repeat(25) + "y";
    const nfc = await P.ev(mk(C7).replace('name: "Test browser"', 'name: "  Cafe\u0301 laptop "'));
    const nv = await verifyGenesis(nfc.entry, C7, AUD);
    ok(nv.ok && nv.name === "Caf\u00e9 laptop", "C-5/N1: the name is signed NFC-normalized and trimmed", nv.name);
    ok(/not a fleet id/.test(String(await err(P, `fd.createFleet("NOT-A-FLEET", { aud: ${JSON.stringify(AUD)}, authTimeMs: 1, name: "x" })`))), "C-5: not a fleet id: refused");
    // (G5: no chain signer is given out, and the session signer refuses this very genesis's signed bytes)
    const signedHex = v.signedHex;
    const g5 = await P.ev(`(async () => {
      const tryT = async (t) => { try { await fd.deviceSigner(${JSON.stringify(C1)}, t); return "given"; } catch (e) { return String(e.message); } };
      const s = await fd.deviceSigner(${JSON.stringify(C1)}, "sb.browser-session.v1");
      const bytes = new Uint8Array(${JSON.stringify(signedHex)}.match(/../g).map((h) => parseInt(h, 16)));
      let chain; try { await s.sign(bytes); chain = "signed"; } catch (e) { chain = String(e.message); }
      return { chainType: await tryT("sb.device-chain.v1"), chain };
    })()`);
    ok(/no device signer/.test(g5.chainType) && /envelopes only/.test(g5.chain), "C-6/G5: no sb.device-chain.v1 signer is given out, and the session signer refuses a genesis's signed bytes", g5);
    await P.ev(`Promise.all(${JSON.stringify([C1, C2, C3, C4, C5, "c".repeat(25) + "y", "c".repeat(25) + "4"])}.map((f) => fd.resetDevice(f))).then(() => true)`);
  }
  {
    // ---- approveHostPair (PR 3; the security review's conditions): both objects built here from the lookup's answer,
    // and verified below by the core as the approve route verifies them
    const P = await page();
    const AUD = "https://dev.sagebrush.space";
    const A1 = "h".repeat(25) + "a";
    const made = await P.ev(`fd.createFleet(${JSON.stringify(A1)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000, name: "Approver" }).then(async (r) => { await r.commit(); return { entry: [...r.entry] }; })`);
    const chain = (await core.applyChainEntry(null, new Uint8Array(made.entry), { aud: AUD, fleet: A1 })).state;
    const host = await fakeHost();
    const lookup = (over = {}) => ({ ...host.lookup, expires_at_ms: Date.now() + 15 * 60_000, ...over });
    // (signatures counted: a refusal must come before any is made)
    const approve = (lk, extra = "") => P.ev(`(async () => {
      let n = 0; const orig = crypto.subtle.sign; crypto.subtle.sign = function (...a) { n++; return orig.apply(this, a); };
      try { const r = await fd.approveHostPair(${JSON.stringify(A1)}, ${JSON.stringify(lk)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000${extra} });
        return { approval: [...r.approval], cert: [...r.cert], fingerprint: r.fingerprint, host: r.host, name: r.name, signs: n };
      } catch (e) { return { error: String(e?.message ?? e), signs: n }; } finally { crypto.subtle.sign = orig; }
    })()`);
    const good = await approve(lookup());
    const now = Date.now();
    let va = null, vc = null, verr = null;
    try {
      va = await core.verifyApproval(new Uint8Array(good.approval ?? []), { aud: AUD, fleet: A1, chain, now, expect: { kind: "host-pair", subject: host.subject, requester: { pairing: host.lookup.pairing } }, current: null, used: () => false });
      vc = await core.verifyHostCert(new Uint8Array(good.cert ?? []), { aud: AUD, fleet: A1, chain, now });
    } catch (e) { verr = String(e?.message ?? e) + " " + (e?.code ?? ""); }
    ok(!verr && va?.kind === "host-pair" && va.requester.pairing === host.lookup.pairing && va.chain_seq === 0 && vc?.body?.host === host.lookup.host, "A-1: the approval and certificate verify as the approve route verifies them (core verifyApproval and verifyHostCert, against the fleet's chain)", verr ?? good.error);
    ok(va && va.subject_hash === (await core.sha256b64(core.enc(core.canonText({ host: vc.body.host, sign_key: vc.body.sign_key, enc_key: vc.body.enc_key, fingerprint: vc.body.fingerprint, name: vc.body.name })))), "A-1: the approval's subject_hash is the certificate's own subject fields", va?.subject_hash);
    ok(good.fingerprint === host.shown && good.host === host.lookup.host && good.name === host.lookup.name && good.signs === 2, "A-1: it returns the fingerprint recomputed from the keys, in the card's form, and signs exactly twice", { fp: good.fingerprint, shown: host.shown, signs: good.signs });
    ok(va && va.not_after_ms - va.at_ms === 10 * 60_000, "A-1: the approval lives 10 minutes when the code lives longer", va && va.not_after_ms - va.at_ms);
    const short = await approve(lookup({ expires_at_ms: Date.now() + 2 * 60_000 }));
    const sa = short.approval ? core.parseCanonical(new Uint8Array(short.approval)).body : null;
    ok(sa && sa.not_after_ms - sa.at_ms <= 2 * 60_000 && sa.not_after_ms - sa.at_ms > 60_000, "A-2: and only until the code expires when that's sooner", sa && sa.not_after_ms - sa.at_ms);
    // (R2: a lookup whose fingerprint isn't its keys', bad keys, an expired code, a name or id that isn't one: nothing signed)
    const other = await fakeHost();
    for (const [what, lk] of [["a fingerprint that isn't the keys'", lookup({ fingerprint: other.lookup.fingerprint })],
      ["another host's keys under this fingerprint", lookup({ sign_key: other.lookup.sign_key })],
      ["a 31-byte signing key", lookup({ sign_key: core.b64(new Uint8Array(31).fill(7)) })], ["a zero encryption key", lookup({ enc_key: core.b64(new Uint8Array(32)) })],
      ["an expired code", lookup({ expires_at_ms: Date.now() - 1 })], ["a name with a bidi override", lookup({ name: "gpu‮1" })], ["a name the schema refuses", lookup({ name: "GPU Box" })],
      ["a pairing id that isn't one", lookup({ pairing: "nope" })], ["no lookup", null]]) {
      const r = await approve(lk);
      ok(typeof r.error === "string" && r.signs === 0, `A-3: ${what}: refused, nothing signed`, r);
    }
    // (chain_seq is this device's pin, never the caller's)
    const forced = await approve(lookup(), ", chainSeq: 99, chain_seq: 99");
    ok(forced.approval && core.parseCanonical(new Uint8Array(forced.approval)).body.chain_seq === 0 && core.parseCanonical(new Uint8Array(forced.cert)).body.chain_seq === 0, "A-4: a caller's chain_seq is ignored: both carry this device's pin", forced.error);
    // ---- grantHostEngine (the Dec 11 path): the host's engine grant, built here from the certificate as the server
    // stored it, and verified below as the grants route's applyGrant verifies it (core verifyGrant, fresh auth time)
    {
      const T = Date.now() - 1000;
      const grantOf = (certArr, opts = `{ aud: ${JSON.stringify(AUD)}, authTimeMs: ${T}, gen: 1 }`) => P.ev(`(async () => {
        let n = 0; const orig = crypto.subtle.sign; crypto.subtle.sign = function (...a) { n++; return orig.apply(this, a); };
        try { const r = await fd.grantHostEngine(${JSON.stringify(A1)}, new Uint8Array(${JSON.stringify(certArr)}), ${opts}); return { grant: [...r.grant], host: r.host, name: r.name, signs: n }; }
        catch (e) { return { error: String(e?.message ?? e), signs: n }; } finally { crypto.subtle.sign = orig; }
      })()`);
      const g = await grantOf(good.cert);
      const cenv = core.parseCanonical(new Uint8Array(good.cert));
      const certHash = await core.sha256b64(core.signedBytes("sb.host-cert.v1", cenv.signer, cenv.body));
      let vg = null, gerr = null;
      try { vg = await core.verifyGrant(new Uint8Array(g.grant ?? []), { aud: AUD, fleet: A1, chain, cert: { body: { host: host.lookup.host }, hash: certHash }, current: null, now: Date.now(), checkAuthTime: true }); }
      catch (e) { gerr = String(e?.message ?? e) + " " + (e?.code ?? ""); }
      const gb = g.grant ? core.parseCanonical(new Uint8Array(g.grant)).body : null;
      ok(!gerr && gb && gb.host === host.lookup.host && gb.cert === certHash && gb.gen === 1 && gb.chain_seq === 0 && gb.host_engine === true && gb.auth_time_ms === T,
        "GR-1: the grant verifies as the route verifies it (core verifyGrant, fresh auth): this host, its certificate's hash, gen 1, this device's pin, host_engine", gerr ?? g.error);
      ok(gb && gb.agents.length === 0 && gb.tags.length === 0 && gb.subscriptions.length === 0 && gb.not_after_ms - gb.at_ms === 30 * 86_400_000 && g.signs === 1 && g.host === host.lookup.host && g.name === host.lookup.name,
        "GR-1: host_engine only (no agents, tags or subscriptions), 30 days, signed exactly once; it returns the host and its name", { signs: g.signs, life: gb && gb.not_after_ms - gb.at_ms });
      const forged = (body) => [...core.enc(core.canonText({ ...cenv, body: { ...cenv.body, ...body } }))];
      for (const [what, certArr, opts] of [
        ["gen 0", good.cert, `{ aud: ${JSON.stringify(AUD)}, authTimeMs: ${T}, gen: 0 }`],
        ["another audience", good.cert, `{ aud: "https://sagebrush.space", authTimeMs: ${T}, gen: 1 }`],
        ["a certificate of another fleet", forged({ fleet: "z".repeat(25) + "a" }), undefined],
        ["a certificate for another audience", forged({ aud: "https://sagebrush.space" }), undefined],
        ["an approval, not a certificate", good.approval, undefined],
        ["bytes that aren't JSON", [...core.enc("nope")], undefined],
      ]) {
        const r = await grantOf(certArr, opts);
        ok(typeof r.error === "string" && r.signs === 0, `GR-2: ${what}: refused, nothing signed`, r);
      }
    }
    // (the chain moving or forking while it signs: the signatures are dropped)
    const moved = await P.ev(`(async () => {
      const orig = crypto.subtle.sign; let once = false;
      crypto.subtle.sign = async function (...a) { const out = await orig.apply(this, a); if (!once) { once = true; await fd.advancePin(${JSON.stringify(A1)}, { seq: 1, hash: ${JSON.stringify(H("M"))} }); } return out; };
      try { await fd.approveHostPair(${JSON.stringify(A1)}, ${JSON.stringify(lookup())}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000 }); return "approved"; } catch (e) { return String(e.message); } finally { crypto.subtle.sign = orig; }
    })()`);
    ok(/chain moved/.test(moved), "A-5: the fleet's chain moving while it signs: nothing returned", moved);
    const forkedAp = await P.ev(`(async () => {
      try { await fd.advancePin(${JSON.stringify(A1)}, { seq: 1, hash: ${JSON.stringify(H("N"))} }); } catch {}
      try { await fd.approveHostPair(${JSON.stringify(A1)}, ${JSON.stringify(lookup())}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000 }); return "approved"; } catch (e) { return String(e.message); }
    })()`);
    ok(/forked/.test(forkedAp), "A-5: a forked fleet approves nothing", forkedAp);
    // (a key not enrolled here by createFleet, or no pin: nothing signed)
    const A2 = "h".repeat(25) + "e";
    const notHere = await P.ev(`(async () => { await fd.makeDeviceKey(${JSON.stringify(A2)}); await fd.advancePin(${JSON.stringify(A2)}, { seq: 0, hash: ${JSON.stringify(H("K"))} });
      try { await fd.approveHostPair(${JSON.stringify(A2)}, ${JSON.stringify(lookup())}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1 }); return "approved"; } catch (e) { return String(e.message); } })()`);
    ok(/wasn't enrolled here/.test(notHere), "A-6: a key made without createFleet (no device id here): refused", notHere);
    const A3 = "h".repeat(25) + "i";
    ok(/doesn't follow/.test(String(await err(P, `fd.approveHostPair(${JSON.stringify(A3)}, ${JSON.stringify(lookup())}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1 })`))), "A-6: a fleet this device doesn't follow: refused");
    // (nothing stored: the stores hold what they held)
    await P.ev(`Promise.all(${JSON.stringify([A1, A2])}.map((f) => fd.resetDevice(f))).then(() => true)`);
  }
  {
    // ---- bindBrowserKey (PR 4; the binding spec and B1-B10): one "bind" entry built here from the site key and request,
    // applied below to the fleet's chain by the core, as the server applies it
    const P = await page();
    const AUD = "https://dev.sagebrush.space";
    const B1 = "j".repeat(25) + "a";
    const made = await P.ev(`fd.createFleet(${JSON.stringify(B1)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000, name: "Binder" }).then(async (r) => { await r.commit(); return { entry: [...r.entry], device: r.device }; })`);
    let state = (await core.applyChainEntry(null, new Uint8Array(made.entry), { aud: AUD, fleet: B1 })).state;
    const siteKey = async () => core.b64((await core.keyFromSeed(core.random(32))).raw);
    const req = () => core.b64(core.random(32));
    const bind = (site, extra = "") => P.ev(`(async () => {
      let n = 0; const orig = crypto.subtle.sign; crypto.subtle.sign = function (...a) { n++; return orig.apply(this, a); };
      try { const r = await fd.bindBrowserKey(${JSON.stringify(B1)}, ${JSON.stringify(site)}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000${extra} });
        return { entry: [...r.entry], binding: r.binding, notAfterMs: r.notAfterMs, signs: n };
      } catch (e) { return { error: String(e?.message ?? e), signs: n }; } finally { crypto.subtle.sign = orig; }
    })()`);
    const k1 = await siteKey(), r1 = req();
    const b1 = await bind({ key: k1, request: r1 });
    let applied = null, aerr = null;
    try { applied = await core.applyChainEntry(state, new Uint8Array(b1.entry ?? []), { aud: AUD, fleet: B1 }); } catch (e) { aerr = String(e?.message ?? e); }
    const body1 = b1.entry ? core.parseCanonical(new Uint8Array(b1.entry)).body : null;
    ok(!aerr && applied?.state.bindings.get(b1.binding)?.seq_ended === null && body1?.device === made.device && body1.seq === 1 && body1.prev === state.head && b1.signs === 1, "B-1: the bind entry applies to the fleet's chain (the core's bind rules): seq 1 after the genesis, this device binding its own key", aerr ?? b1.error);
    ok(body1 && body1.bound.length === 1 && body1.bound[0].purpose === "channel-sign" && body1.bound[0].alg === "ed25519" && body1.bound[0].key === k1 && Object.keys(body1.bound[0]).length === 3 && body1.request === r1 && body1.not_after_ms - body1.at_ms === 7 * 24 * 60 * 60_000 && b1.notAfterMs === body1.not_after_ms, "B-1: one channel-sign key, the site's request, and a 7-day life", body1 && { bound: body1.bound, life: body1.not_after_ms - body1.at_ms });
    // (B4: only 32-byte values; a key that isn't a valid Ed25519 key; nothing else from the caller)
    for (const [what, site] of [["a 31-byte key", { key: core.b64(new Uint8Array(31).fill(9)), request: req() }], ["a 31-byte request", { key: k1, request: core.b64(new Uint8Array(31).fill(1)) }],
      ["a key that isn't an Ed25519 point", { key: core.b64(new Uint8Array(32)), request: req() }], ["no key", { request: req() }], ["nothing", null]]) {
      const r = await bind(site);
      ok(typeof r.error === "string" && r.signs === 0, `B-2/B4: ${what}: refused, nothing signed`, r);
    }
    const own = await bind({ key: core.b64(new Uint8Array((await P.ev(`fd.deviceKey(${JSON.stringify(B1)}).then((k) => [...k.publicRaw])`)))), request: req() });
    ok(/own key/.test(own.error ?? "") && own.signs === 0, "B-2/B4: this device's own key, sent back as the site's: refused, nothing signed", own);
    const extra = await bind({ key: await siteKey(), request: req(), purpose: "e2e-sign", bound: [{ purpose: "e2e-kem" }], not_after_ms: 1 }, ", notAfterMs: 1, device: \"aaaaaaaaaaaaaaaaaaaaaaaaaa\"");
    const eb = extra.entry ? core.parseCanonical(new Uint8Array(extra.entry)).body : null;
    ok(eb && eb.bound.length === 1 && eb.bound[0].purpose === "channel-sign" && eb.device === made.device && eb.not_after_ms - eb.at_ms === 7 * 24 * 60 * 60_000, "B-3/B4: a caller's purpose, bound list, device or lifetime are ignored", eb && { bound: eb.bound, device: eb.device });
    // (a rebind supersedes this device's live binding: the old one ends in the same entry)
    state = applied.state;
    await P.ev(`fd.advancePin(${JSON.stringify(B1)}, { seq: 1, hash: ${JSON.stringify(state.head)} }).then(() => true)`);
    const b2 = await bind({ key: await siteKey(), request: req() }, `, supersedes: ${JSON.stringify(b1.binding)}`);
    const s2 = (await core.applyChainEntry(state, new Uint8Array(b2.entry), { aud: AUD, fleet: B1 })).state;
    ok(s2.bindings.get(b1.binding)?.seq_ended === 2 && s2.bindings.get(b2.binding)?.seq_ended === null, "B-4: a rebind supersedes the old binding in the same entry (the old one ends at its seq)");
    const bogus = await bind({ key: await siteKey(), request: req() }, `, supersedes: "nope"`);
    ok(/not a binding id/.test(bogus.error ?? "") && bogus.signs === 0, "B-4: a supersedes that isn't an id: refused, nothing signed", bogus);
    // (the chain moving while it signs, a fork, a key not enrolled here: nothing returned)
    const moved = await P.ev(`(async () => {
      const orig = crypto.subtle.sign; let once = false;
      crypto.subtle.sign = async function (...a) { const out = await orig.apply(this, a); if (!once) { once = true; await fd.advancePin(${JSON.stringify(B1)}, { seq: 2, hash: ${JSON.stringify(H("Z"))} }); } return out; };
      try { await fd.bindBrowserKey(${JSON.stringify(B1)}, ${JSON.stringify({ key: k1, request: r1 })}, { aud: ${JSON.stringify(AUD)}, authTimeMs: Date.now() - 1000 }); return "bound"; } catch (e) { return String(e.message); } finally { crypto.subtle.sign = orig; }
    })()`);
    ok(/chain moved/.test(moved), "B-5: the fleet's chain moving while it signs: nothing returned", moved);
    const forked = await P.ev(`(async () => { try { await fd.advancePin(${JSON.stringify(B1)}, { seq: 2, hash: ${JSON.stringify(H("Y"))} }); } catch {}
      try { await fd.bindBrowserKey(${JSON.stringify(B1)}, ${JSON.stringify({ key: k1, request: r1 })}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1 }); return "bound"; } catch (e) { return String(e.message); } })()`);
    ok(/forked/.test(forked), "B-5: a forked fleet binds nothing", forked);
    const B2 = "j".repeat(25) + "e";
    const notHere = await P.ev(`(async () => { await fd.makeDeviceKey(${JSON.stringify(B2)}); await fd.advancePin(${JSON.stringify(B2)}, { seq: 0, hash: ${JSON.stringify(H("K"))} });
      try { await fd.bindBrowserKey(${JSON.stringify(B2)}, ${JSON.stringify({ key: k1, request: r1 })}, { aud: ${JSON.stringify(AUD)}, authTimeMs: 1 }); return "bound"; } catch (e) { return String(e.message); } })()`);
    ok(/wasn't enrolled here/.test(notHere), "B-6: a key not made by createFleet binds nothing", notHere);
    await P.ev(`Promise.all(${JSON.stringify([B1, B2])}.map((f) => fd.resetDevice(f))).then(() => true)`);
  }
  {
    const P = await page();
    const names = await P.ev(`Object.keys(fd).sort().join()`);
    ok(names === "BIND_LIFE_MS,FLEET_ID,HOST_GRANT_LIFE_MS,SIGNER_TYPES,advancePin,advancePinOnChain,approveHostPair,bindBrowserKey,createFleet,deviceKey,deviceSigner,ed25519Available,fleetsHere,grantHostEngine,makeDeviceKey,pin,resetDevice,resetUnfinished", "S-1: the module exports storage, narrow signers (deviceSigner, SIGNER_TYPES) and createFleet: no verify, no chain signer and no private-key accessor", names);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
