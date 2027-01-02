// ci: web-runner order=620 runner=bun chrome
// An account's X25519 device key where the browser doesn't give one back from IndexedDB (account-box.ts), in headless
// Chromium with real WebCrypto and IndexedDB; ../lost-x25519.mjs stands in for such a browser. When a box is called for,
// what is kept, and that it opens for its own site, account, device and public key alone.
//   CHROME=google-chrome bun web/workspace/e2e/test-account-box.mjs
import { join } from "node:path";
import { x25519 } from "@noble/curves/ed25519.js";
import { browser } from "../../agents/a14-cases.mjs";
import { check } from "../../../host/test/kit.mjs";
import { LOST_X25519 } from "../lost-x25519.mjs";

const { ok, done } = check("account-box"), J = JSON.stringify;
const built = await Bun.build({ entrypoints: [join(import.meta.dirname, "test-account-box-entry.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => (new URL(r.url).pathname === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(`<!doctype html><script type="module" src="/entry.js"></script>`, { headers: { "content-type": "text/html" } })) });
const B = await browser();
const go = async (P) => { await P.send("Page.navigate", { url: "about:blank" }); await P.until(`location.href === "about:blank"`); await P.send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` }); await P.until(`window.ready === true`, 10_000); };
const tab = async (lossy) => { const P = await B.tab(); if (lossy) await P.send("Page.addScriptToEvaluateOnNewDocument", { source: LOST_X25519 }); await go(P); return P; };
const W = `{ site: "https://a.example", account: "acc-1", device: "dev-1" }`;
/** keepsKem() in the page while `set` holds, and the databases of trials left after it */
const tried = (P, set = "") => P.ev(`(async () => { const back = []; const swap = (o, k, v) => { const was = o[k]; back.push(() => { o[k] = was; }); o[k] = v(was); }; ${set};
  let said; try { said = await K.keepsKem(); } finally { for (const f of back) f(); } return { said, left: (await indexedDB.databases()).filter((d) => /try/.test(d.name)).length }; })()`);

try {
  const P = await tab(false), Q = await tab(true);
  // ---- when a box is called for
  { const r = await tried(P); ok(r.said === "kept" && r.left === 0, "AB-1: a browser that keeps X25519 keys is said to, and nothing of the trial is left", r); }
  { const r = await tried(Q); ok(r.said === "lost" && r.left === 0, "AB-1: one that gives them back as null is said to lose them", r); }
  for (const [what, set] of [
    ["the database doesn't open", `swap(IDBFactory.prototype, "open", () => () => { throw new DOMException("no", "UnknownError"); })`],
    ["nothing can be written", `swap(IDBObjectStore.prototype, "put", () => () => { throw new DOMException("full", "QuotaExceededError"); })`],
    ["the write is aborted", `swap(IDBObjectStore.prototype, "put", (was) => function (...a) { const r = was.apply(this, a); this.transaction.abort(); return r; })`],
    ["the read fails", `swap(IDBObjectStore.prototype, "get", () => () => { throw new DOMException("no", "UnknownError"); })`],
    ["the record isn't there", `swap(IDBObjectStore.prototype, "put", (was) => function (v, k) { return k === "kem" ? was.call(this, 1, "elsewhere") : was.call(this, v, k); })`],
    ["every record comes back null", `swap(IDBObjectStore.prototype, "put", (was) => function (v, k) { return was.call(this, null, k); })`],
    ["AES keys are lost too", `swap(IDBObjectStore.prototype, "put", (was) => function (v, k) { return was.call(this, v.kem?.sealed ? { ...v, kem: { ...v.kem, under: null } } : v, k); })`],
    ["Ed25519 keys are lost too", `swap(IDBObjectStore.prototype, "put", (was) => function (v, k) { return was.call(this, v.sign ? { ...v, sign: null } : v, k); })`],
  ]) for (const [which, page] of [["one that keeps the keys", P], ["one that loses them", Q]]) {
    const r = await tried(page, set);
    // (a browser that keeps the pair needs no box, so none has to work there)
    ok(r.said === (page === P && what.startsWith("AES") ? "kept" : "unknown"), `AB-2: ${what}, in ${which}: that's no reason for a box`, r);
  }
  {
    const no = `swap(SubtleCrypto.prototype, "wrapKey", () => async () => { throw new DOMException("no", "OperationError"); })`, r = [await tried(P, no), await tried(Q, no)];
    ok(r[0].said === "kept" && r[1].said === "unknown", "AB-2: where no box can be made, one that keeps the keys is still said to, and one that loses them gets none", r);
  }
  // ---- what is kept, and that it opens after a reload
  const kept = await Q.ev(`(async () => { const lost = __lostX25519.put, { kem, kemRaw } = await K.newBox(${W}), sign = await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]); await keep("acc-1", { id: "dev-1", sign, kem, kemRaw });
    const r = await row("acc-1"); return { fields: Object.keys(r.kem).sort(), pub: [...r.kemRaw], same: r.kem.pub.every((x, i) => x === kemRaw[i]), under: [r.kem.under.type, r.kem.under.extractable, ...r.kem.under.usages].join(" "), lost: __lostX25519.put - lost }; })()`);
  ok(J(kept.fields) === J(["box", "iv", "pub", "sealed", "under"]) && kept.same && kept.under === "secret false wrapKey unwrapKey" && kept.lost === 0, "AB-3: a record with a box is kept whole: the public key's bytes, the box, and an AES key that isn't given out", kept);
  await go(Q);
  const peer = x25519.utils.randomSecretKey(), peerPub = [...x25519.getPublicKey(peer)];
  const dh = await Q.ev(`(async () => { const r = await row("acc-1"), k = await K.kemPrivate(r.kem, ${W}, r.kemRaw), pub = await crypto.subtle.importKey("raw", new Uint8Array(${J(peerPub)}), "X25519", true, []);
    return { bits: [...new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: pub }, k, 256))], out: await crypto.subtle.exportKey("pkcs8", k).then(() => "given", () => "refused"), ex: k.extractable }; })()`);
  ok(J(dh.bits) === J([...x25519.getSharedSecret(peer, Uint8Array.from(kept.pub))]) && dh.out === "refused" && dh.ex === false, "AB-3: after a reload it opens, agrees with a peer as X25519 does, and can't be exported", dh);
  // ---- whose it is
  const opens = (kem, whose = W, pub = "r.kemRaw") => Q.ev(`(async () => { const r = await row("acc-1"), other = await K.newBox(${W}); try { await K.kemPrivate(${kem}, ${whose}, ${pub}); return "opened"; } catch (e) { return e.name; } })()`);
  ok((await opens("r.kem")) === "opened", "AB-4: as it was kept, it opens");
  for (const [what, ...a] of [
    ["another site", "r.kem", W.replace("a.example", "b.example")], ["another account", "r.kem", W.replace("acc-1", "acc-2")], ["another device", "r.kem", W.replace("dev-1", "dev-2")],
    ["another key in the chain", "r.kem", W, "other.kemRaw"], ["another key named in the box", "{ ...r.kem, pub: other.kem.pub }", W, "other.kemRaw"],
    ["a changed box", "(r.kem.box[20] ^= 1, r.kem)"], ["a changed iv", "(r.kem.iv[0] ^= 1, r.kem)"], ["another AES key", "{ ...r.kem, under: other.kem.under }"], ["no AES key", "{ ...r.kem, under: null }"],
    ["a null", "null"], ["nothing", "undefined"], ["a host's box", `await S.sealNew("x25519:h")`, W, "r.kemRaw"],
  ]) { const e = await opens(...a); ok(e === "KeyLost", `AB-4: ${what}: the key is lost`, e); }
  {
    const r = await Q.ev(`(async () => { const h = await S.sealNew("x25519:h"), a = (await row("acc-1")).kem, no = (p) => p.then(() => "opened", () => "refused"); return [await no(K.kemPrivate(h, ${W}, h.pub)), await no(S.openSealed(a, "x25519:acc-1"))]; })()`);
    ok(J(r) === J(["refused", "refused"]), "AB-4: a host's box doesn't open as an account's, nor an account's as a host's", r);
  }
  {
    const r = await Q.ev(`K.newBox({ site: "https://a.example", account: "acc-1", device: "" }).then(() => "made", (e) => e.message)`);
    ok(r === "whose key?", "AB-4: without the device's id no box is made", r);
  }
  // ---- a pair kept as it is
  {
    const r = await P.ev(`(async () => { const p = await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]), x = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]), raw = async (k) => new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
      return [(await K.kemPrivate(p, ${W}, await raw(p))) === p.privateKey, await K.kemPrivate(p, ${W}, await raw(x)).catch((e) => e.name), await K.kemPrivate(x, ${W}, await raw(x)).catch((e) => e.name)]; })()`);
    ok(J(r) === J([true, "KeyLost", "KeyLost"]), "AB-5: a kept pair is used as it is; not with another public key, nor one that can be exported", r);
  }
  // ---- failures that say nothing of the key
  for (const [which, page, make] of [["a pair", P, `(async () => { const kem = await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]); return { kem, kemRaw: new Uint8Array(await crypto.subtle.exportKey("raw", kem.publicKey)) }; })()`], ["a box", Q, `K.newBox(${W})`]]) {
    const r = await page.ev(`(async () => { const m = await ${make}, S = SubtleCrypto.prototype, said = {}; for (const f of ["generateKey", "importKey", "deriveBits", "unwrapKey"]) for (const times of [1, Infinity]) { const real = S[f]; let n = 0; S[f] = async function (...a) { if (n++ < times) throw new DOMException("no", "OperationError"); return real.apply(this, a); };
      try { (said[f] ??= []).push(await K.kemPrivate(m.kem, ${W}, m.kemRaw).then(() => "opened", (e) => e.name)); } finally { S[f] = real; } } return said; })()`);
    const all = ["opened", "KeyUntried"];
    ok(J(r) === J({ generateKey: all, importKey: all, deriveBits: all, unwrapKey: which === "a pair" ? ["opened", "opened"] : all }), `AB-6: ${which}: one failure while it's tried, and it opens; where nothing works at the moment, that isn't a lost key`, r);
  }
} finally { await B.close?.(); server.stop(true); }
done();
