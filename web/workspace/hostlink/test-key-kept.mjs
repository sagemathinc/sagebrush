// ci: web-runner order=619 runner=bun chrome
// How this browser keeps its device key for a host (device-key.ts), in headless Chromium with real WebCrypto and IndexedDB:
// as it is where X25519 keys come back from IndexedDB, and sealed (../sealed-x25519.ts) in a browser that loses them
// (../lost-x25519.mjs stands in for one). What the kept row holds; a row changed, or moved to another host; a key
// that's lost; errors, which are no reason to seal; two tabs at once; and sign-outs, here and in another tab.
//   CHROME=google-chrome bun web/workspace/hostlink/test-key-kept.mjs
import { join } from "node:path";
import { x25519 } from "@noble/curves/ed25519.js";
import { browser } from "../../agents/a14-cases.mjs";
import { check } from "../../../host/test/kit.mjs";
import { LOST_X25519 } from "../lost-x25519.mjs";

const { ok, done } = check("key-kept"), J = JSON.stringify;
const built = await Bun.build({ entrypoints: [join(import.meta.dirname, "test-key-kept-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]", __SB_HOST_RELEASE__: "[]" } });
if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (new URL(r.url).pathname === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(`<!doctype html><script type="module" src="/entry.js"></script>`, { headers: { "content-type": "text/html" } })) });
const site = `http://127.0.0.1:${server.port}/`, B = await browser();
const go = async (P) => { await P.send("Page.navigate", { url: "about:blank" }); await P.until(`location.href === "about:blank"`); await P.send("Page.navigate", { url: site }); await P.until(`window.ready === true`, 10_000); };
const tab = async (lossy) => { const P = await B.tab(); if (lossy) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: LOST_X25519 }); await go(P); return P; };
/** `run` in the page (it has K), and the page as it was after */
const clean = (P) => P.ev(`K.forgetHosts().then(() => new Promise((r) => setTimeout(r, 50))).then(() => true)`);
const PLAIN = ["made", "privateKey", "publicKey"], SEALED = ["box", "iv", "made", "pub", "sealed", "under"];
const fields = (row) => Object.keys(row ?? {}).sort();
const LOST = /can't read its key for that computer any more: pair it again/;

try {
  // ---- a browser that keeps such keys
  const P = await tab(false);
  {
    const calls = await P.ev(`(async () => { const S = SubtleCrypto.prototype, n = { wrapKey: 0, unwrapKey: 0, extractable: 0 }, real = { wrapKey: S.wrapKey, unwrapKey: S.unwrapKey, generateKey: S.generateKey };
      for (const f of ["wrapKey", "unwrapKey"]) S[f] = function (...a) { n[f]++; return real[f].apply(this, a); };
      S.generateKey = function (...a) { if (a[1]) n.extractable++; return real.generateKey.apply(this, a); };
      try { return { ...(await K.key("a")), ...n }; } finally { Object.assign(S, real); } })()`);
    const row = await P.ev(`K.told("a")`), names = await P.ev(`K.names()`);
    ok(/^[0-9a-f]{64}$/.test(calls.pub) && calls.wrapKey + calls.unwrapKey + calls.extractable === 0 && J(fields(row)) === J(PLAIN) && row.privateKey === "X25519 private false deriveBits", "KK-1: a browser that keeps X25519 keys keeps the pair itself: nothing is sealed, no key is ever extractable", { calls, row });
    ok(J(names) === J(["x25519:a"]), "KK-1: …and nothing of the trial is left", names);
  }
  // ---- one that loses them
  const Q = await tab(true);
  {
    // (a row from before, readable: used as it is, by a browser that would lose a new one)
    const was = await P.ev(`K.told("a")`), k = await Q.ev(`K.key("a", true)`), pub = await P.ev(`K.key("a", true)`);
    ok(k.pub && k.pub === pub.pub && J(await Q.ev(`K.told("a")`)) === J(was), "KK-2: a key kept already is used, and never changed over", { k, was });
    await clean(P); await clean(Q);
  }
  const peer = x25519.utils.randomSecretKey(), peerPub = x25519.getPublicKey(peer);
  {
    const a = await Q.ev(`K.key("a")`), row = await Q.ev(`K.told("a")`), names = await Q.ev(`K.names()`);
    ok(/^[0-9a-f]{64}$/.test(a.pub ?? "") && J(fields(row)) === J(SEALED) && row.pub === a.pub && row.iv.length === 24 && row.under === "AES-GCM secret false wrapKey,unwrapKey" && row.made, "KK-3: a browser that loses them keeps the key sealed: the public key as bytes, the box, its iv, an AES key that isn't extractable, and which one it is", { a, row });
    ok(J(names) === J(["x25519:a"]) && !J(row).includes("X25519"), "KK-3: …no X25519 key in it, and nothing of the trial is left", names);
    await go(Q);
    const s = await Q.ev(`(async () => { const k = await (await K.hostKey("a", true)).noiseKey([new Uint8Array(${J([...peerPub])})]); return { raw: K.hex(k.raw), dh: K.hex(k.dh(new Uint8Array(${J([...peerPub])}))) }; })()`);
    ok(s.raw === a.pub && s.dh === Buffer.from(x25519.getSharedSecret(peer, Buffer.from(a.pub, "hex"))).toString("hex"), "KK-4: after a reload it's the same key, and agrees with a peer as X25519 does", s);
    const b = await Q.ev(`K.key("b")`), other = await Q.ev(`K.told("b")`);
    ok(b.pub !== a.pub && other.iv !== row.iv && other.box !== row.box, "KK-5: another host has a key, a box and an iv of its own");
    const opens = await Q.ev(`(async () => { const a = await K.row("a"), b = await K.row("b"), out = []; for (const [x, y] of [[a, a], [a, b]]) out.push(await crypto.subtle.decrypt({ name: "AES-GCM", iv: x.iv }, y.under, x.box).then(() => 1, (e) => e.name)); return out; })()`);
    ok(J(opens) === J(["InvalidAccessError", "InvalidAccessError"]), "KK-5: …and its AES key does nothing but wrap and unwrap", opens);
    // (as they're made: what is extractable is wrapped at once, and nothing private is exported)
    const how = await Q.ev(`(async () => { const S = SubtleCrypto.prototype, log = [], real = {}; for (const f of ["generateKey", "exportKey", "wrapKey", "unwrapKey"]) { real[f] = S[f]; S[f] = async function (...a) {
        const said = f === "generateKey" ? [a[0].name, a[1]] : f === "exportKey" ? [a[1].type] : f === "wrapKey" ? [a[1].type, a[1].extractable] : [a[5]]; try { const r = await real[f].apply(this, a); log.push([f, ...said].join(" ")); return r; } catch (e) { log.push([f, ...said, "refused"].join(" ")); throw e; } }; }
      try { await K.hostKey("c", false); } finally { Object.assign(S, real); } return log; })()`);
    ok(how.filter((x) => x === "generateKey X25519 true").length === 1 && how.filter((x) => x === "wrapKey private true").length === 1 && how.filter((x) => /^unwrapKey/.test(x)).every((x) => x === "unwrapKey false") && how.includes("exportKey private refused") && !how.includes("exportKey private"), "KK-6: one extractable key is made, and wrapped; it's opened as one that isn't, whose export is tried and refused", how);
    // (own, not the shared one of before)
    const shared = await Q.ev(`K.deviceKey().then((d) => K.hex(d.publicRaw))`), own = await Q.ev(`K.key("a", true)`), old = await Q.ev(`K.key("z", true)`);
    ok(own.pub === a.pub && old.pub === shared && shared !== a.pub && !(await Q.ev(`K.names()`)).includes("x25519:z"), "KK-7: a host's own sealed key counts as its own beside the shared one, which goes on for a host that has none", { own, old, shared });
  }
  // ---- rows that don't open
  for (const [what, change] of [
    ["another host's row", `await K.row("b")`], ["a changed box", `(r.box[20] ^= 1, r)`], ["a changed iv", `(r.iv[0] ^= 1, r)`], ["another public key", `(r.pub = (await K.row("b")).pub, r)`],
    ["another AES key", `(r.under = (await K.row("b")).under, r)`], ["no box", `(delete r.box, r)`], ["a null", `null`], ["a row of something else", `({ made: r.made })`],
  ]) {
    const r = await Q.ev(`(async () => { const keep = await K.row("a"), r = await K.row("a"); await K.set("a", ${change}); const was = J(await K.told("a")), got = await K.key("a", true), un = await K.key("a", false), same = J(await K.told("a")) === was; await K.set("a", keep); return { got, un, same, back: await K.key("a", true) }; })()`.replaceAll("J(", "JSON.stringify("));
    ok(r.got.lost && LOST.test(r.got.error) && r.un.lost && r.same && r.back.pub, `KK-8: ${what}: the key is said to be lost, pair it again; no new one is made and the row stays`, r);
  }
  {
    const r = await Q.ev(`(async () => { const was = await K.hostKey("b", true); await (await K.hostKey("b", true)).drop(); const gone = !(await K.names()).includes("x25519:b"), now = await K.key("b"); await was.drop(); const stays = (await K.key("b", true)).pub === now.pub; await (await K.hostKey("b", true)).drop(); return { gone, now, stays, end: (await K.names()).includes("x25519:b") }; })()`);
    ok(r.gone && r.now.pub && r.stays && !r.end, "KK-9: a sealed key is deleted by itself: not a newer one in its place", r);
    const l = await Q.ev(`(async () => { await K.key("b"); await K.set("b", null); let e1, e2; try { await K.hostKey("b", true); } catch (e) { e1 = e; } try { await K.hostKey("b", true); } catch (e) { e2 = e; } await e1.drop(); const gone = !(await K.names()).includes("x25519:b"), now = await K.key("b"); await e2.drop(); return { gone, stays: (await K.key("b", true)).pub === now.pub }; })()`);
    ok(l.gone && l.stays, "KK-9: …what's left of a lost one too", l);
  }
  // ---- errors: no reason to seal
  await clean(Q);
  for (const [what, how] of [["throws", `throw new DOMException("no", "QuotaExceededError")`], ["can't clone it", `throw new DOMException("no", "DataCloneError")`]]) {
    const r = await Q.ev(`(async () => { const real = IDBObjectStore.prototype.put, wrap = SubtleCrypto.prototype.wrapKey; let wraps = 0; IDBObjectStore.prototype.put = function () { ${how}; }; SubtleCrypto.prototype.wrapKey = function (...a) { wraps++; return wrap.apply(this, a); };
      try { return { ...(await K.key("a")), wraps }; } finally { IDBObjectStore.prototype.put = real; SubtleCrypto.prototype.wrapKey = wrap; } })()`), names = await Q.ev(`K.names()`);
    ok(r.error && !r.pub && r.wraps === 0 && !names?.length, `KK-10: a write that ${what}: no key, and nothing is sealed or kept`, { r, names });
  }
  {
    const r = await P.ev(`(async () => { const real = IDBObjectStore.prototype.get; IDBObjectStore.prototype.get = function (k) { if (String(k).startsWith("try:")) throw new DOMException("no", "UnknownError"); return real.call(this, k); }; try { return await K.key("e"); } finally { IDBObjectStore.prototype.get = real; } })()`), names = await P.ev(`K.names()`);
    ok(r.error && !names?.length, "KK-10: a trial that can't be read back for an error: no key, nothing sealed or kept", { r, names });
    const x = await Q.ev(`(async () => { const real = SubtleCrypto.prototype.unwrapKey; SubtleCrypto.prototype.unwrapKey = function (...a) { a[5] = true; return real.apply(this, a); }; try { return await K.key("a"); } finally { SubtleCrypto.prototype.unwrapKey = real; } })()`), left = await Q.ev(`K.names()`);
    ok(/couldn't be kept/.test(x.error ?? "") && !left?.length, "KK-11: a browser that would open the box as an extractable key: no key, and none is left", { x, left });
    const two = await Q.ev(`(async () => { const real = SubtleCrypto.prototype.unwrapKey; let other; SubtleCrypto.prototype.unwrapKey = async function (...a) { return (other ??= (await crypto.subtle.generateKey("X25519", false, ["deriveBits"])).privateKey); }; try { return await K.key("a"); } finally { SubtleCrypto.prototype.unwrapKey = real; } })()`);
    ok(/couldn't be kept/.test(two.error ?? "") && !(await Q.ev(`K.names()`))?.length, "KK-11: …and one whose box opens as a key that isn't this public key's: the same", two);
  }
  // ---- two tabs
  const R = await tab(true);
  for (let i = 0; i < 5; i++) {
    const [x, y] = await Promise.all([Q.ev(`K.key("t${i}")`), R.ev(`K.key("t${i}")`)]), kept = await Q.ev(`K.key("t${i}", true)`);
    if (i < 4 && x.pub && x.pub === y.pub && x.pub === kept.pub) continue;
    ok(x.pub && x.pub === y.pub && x.pub === kept.pub, "KK-12: two tabs making a host's key at once have the same one, the one kept (5 times)", { i, x, y, kept });
    break;
  }
  // ---- sign-outs
  await clean(Q);
  const HELD = (tab) => tab.ev(`(() => { const real = SubtleCrypto.prototype.wrapKey; window.at = new Promise((r) => { SubtleCrypto.prototype.wrapKey = async function (...a) { r(); await new Promise((go) => { window.go = go; }); SubtleCrypto.prototype.wrapKey = real; return real.apply(this, a); }; }); window.got = K.key("s"); return window.at.then(() => true); })()`);
  for (const [where, S] of [["here", Q], ["in another tab", R]]) {
    await HELD(Q);
    await S.ev(`K.forgetHosts().then(() => true)`);
    await new Promise((r) => setTimeout(r, 300));
    const r = await Q.ev(`(window.go(), window.got)`), names = await Q.ev(`K.names()`);
    ok(r.error === "signed out" && !names?.length, `KK-13: a sign-out ${where} while a key is being sealed: none is kept`, { r, names });
  }
  {
    await Q.ev(`K.key("s")`); const had = await Q.ev(`K.names()`);
    await R.ev(`K.forgetHosts().then(() => true)`); await new Promise((r) => setTimeout(r, 300));
    ok(J(had) === J(["x25519:s"]) && !(await Q.ev(`K.names()`))?.length, "KK-14: a sign-out in another tab deletes a sealed key", had);
    // (one heard only once this tab's key was written, its own deletion done before: this tab takes its key back)
    const late = await Q.ev(`K.key("s")`);
    await R.ev(`(async () => { const real = IDBFactory.prototype.deleteDatabase; IDBFactory.prototype.deleteDatabase = () => ({}); try { void K.forgetHosts(); await new Promise((r) => setTimeout(r, 300)); } finally { IDBFactory.prototype.deleteDatabase = real; } return true; })()`);
    ok(late.pub && (await Q.until(`K.row("s").then((r) => !r)`, 5000).then(() => true, () => false)), "KK-14: …and one whose deletion was over before the key was written: this tab takes its key back", late);
  }
  // (another tab's sign-out heard as the trial's own pair is written, its deletion over before)
  for (const [T, which] of [[P, "keeps"], [Q, "loses"]]) {
    await clean(T);
    const r = await T.ev(`(async () => { const real = IDBObjectStore.prototype.put; let out; IDBObjectStore.prototype.put = function (v, k) { const r = real.call(this, v, k); if (!out && String(k).startsWith("try:")) { const del = IDBFactory.prototype.deleteDatabase; IDBFactory.prototype.deleteDatabase = () => ({}); out = [k]; void K.forgetHosts(); IDBFactory.prototype.deleteDatabase = del; } return r; }; try { return { got: await K.key("s"), out: !!out, names: await K.names() }; } finally { IDBObjectStore.prototype.put = real; } })()`);
    ok(r.out && r.got.error === "signed out" && !r.names?.length, `KK-14: …heard during the trial, in a browser that ${which} such keys: no key, and nothing of the trial is left`, r);
  }
  for (const [n, when] of [[1, "it was first read"], [2, "it was read to be used"], [3, "it was read once more"], [0, "what was left of it was deleted"]]) {
    await clean(Q);
    const r = await Q.ev(`K.lostThenOut(${n})`);
    ok(r.out && /Signed out while pairing/.test(r.r.message) && !r.names?.length, `KK-15: a host with a lost key is paired anew, and a sign-out comes as ${when}: no key is left`, r);
  }
  ok(![P, Q, R].some((x) => x.errors.length), "no errors on the pages", [P, Q, R].map((x) => x.errors));
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 900));
} finally {
  await B.close();
  server.stop(true);
}
done();
