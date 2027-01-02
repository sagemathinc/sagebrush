// ci: web-sync.13 order=65 chrome
// A browser that doesn't give X25519 keys back from IndexedDB (web/workspace/lost-x25519.mjs stands in for one) as one of an
// account's (web/workspace/e2e/device-keys.ts, account-box.ts), in headless Chromium with real WebCrypto and IndexedDB,
// against the sync server in Miniflare: set up, approved and recovered with its key in a box, each over a reload; only
// where the site lets it, and never elsewhere; nothing sent before the key was read back; a key that can't be read, which
// changes nothing here until the person forgets it, and then only its own row.
//   CHROME=google-chrome node web/cloud/sync/test-key-box-page.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { startCloud } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";
import { LOST_X25519 } from "../../workspace/lost-x25519.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const acct = (n) => `9b7f0000-10${String(n).padStart(2, "0")}-4e2e-8e2e-e2e2e2e2e2${String(n).padStart(2, "0")}`;
const ACCOUNTS = Array.from({ length: 24 }, (_, i) => acct(i + 1));
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const C = await startCloud({ accounts: ACCOUNTS, cloud: true, bindings: { SYNC_E2E: "1", SYNC_KEY_BOX: "on", ...R2 } });

const dir = mkdtempSync(join(tmpdir(), "sb-keybox-")), entry = join(dir, "entry.ts"), ws = join(here, "../../workspace");
writeFileSync(entry, [
  `export * as K from ${J(join(process.env.SB_KEYS_FROM ?? ws, "e2e", "device-keys.ts"))};`,
  `export { VolumeKeys, openAll, sealAgain } from ${J(join(ws, "e2e", "volume-keys.ts"))};`,
  `export { DriveKeys } from ${J(join(ws, "my-files-keys.ts"))};`,
  `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`,
  `export { keyBox } from ${J(join(here, "../../sync/env.ts"))};`,
  `export { newBox } from ${J(join(ws, "e2e", "account-box.ts"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
// (before the page's own scripts, and before LOST_X25519: which records with an X25519 key in them were given to a database of
//  the account's; and records that this browser loses though they have none, while `loses` is set)
const WATCH = `(() => { window.withKey = 0; window.loses = "";
  const has = (v) => typeof v === "object" && v !== null && (v instanceof CryptoKey ? v.algorithm.name === "X25519" : !ArrayBuffer.isView(v) && Object.values(v).some(has));
  for (const f of ["put", "add"]) { const real = IDBObjectStore.prototype[f]; IDBObjectStore.prototype[f] = function (v, ...k) { const ours = !/try/.test(this.transaction.db.name); if (ours && has(v)) window.withKey++; return real.call(this, ours && window.loses && this.name === window.loses && (v?.rec || v?.commit) ? null : v, ...k); }; } })()`;
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.stack ?? e), message: String(e?.message), removed: e?.removed, lost: e?.lost, tests: e?.tests }; } };
window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
window.KEY = new Uint8Array(64).fill(7);
window.acct = e2eAccountOf(await accountHash(await (await fetch("/account")).text()));
window.load = (t) => K.DeviceKeys.load(acct, t);
window.chain = async () => (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((e) => JSON.parse(e).body.op);
window.opened = async (t) => { const k = await load(t), o = await new VolumeKeys(k, t).open(vid); return { mk: hex(o.mk) === hex(KEY), boxed: k.boxed }; };
window.via = (f) => async (m, p, b) => (await f(m, p, b)) ?? K.sameOrigin(m, p, b);
window.sent = []; window.told = via((m, p) => { if (m !== "GET") sent.push(m + " " + p); });
window.off = via(async (m, p, b) => { if (m !== "GET") sent.push(m + " " + p); const r = await K.sameOrigin(m, p, b); if (r.json) delete r.json.key_box; return r; });
window.at = (s, f, ...a) => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const d = r.result, tx = d.transaction(s, "readwrite"), q = tx.objectStore(s)[f](...a); tx.oncomplete = () => { d.close(); ok(q.result); }; tx.onabort = () => { d.close(); no(tx.error); }; }; });
/* (the list of its own tries' sessions, O:…, holds no key and stays) */
window.keysOf = async () => { const out = {}; for (const s of ["devices", "pins", "pending"]) out[s] = (await at(s, "getAllKeys")).filter((k) => !k.startsWith("O:")).length; return out; };
window.row = () => at("devices", "get", acct);
window.said = async (r) => { const f = async (x) => x instanceof CryptoKey ? [x.type, x.algorithm.name, x.extractable].join(" ") : ArrayBuffer.isView(x) ? hex(x) : x && typeof x === "object" ? Object.fromEntries(await Promise.all(Object.entries(x).map(async ([k, v]) => [k, await f(v)]))) : x; return JSON.stringify(await f(r)); };
window.ready = true;</script>`;

const servers = [];
async function site(account) {
  const cookie = await C.signIn(account);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), chunks = [];
    if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    if (u.pathname === "/account") return res.writeHead(200).end(account);
    if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
    for await (const c of req) chunks.push(c);
    const r = await C.fetchAt(C.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: C.url, ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.startsWith("x-") || k === "authorization")), ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
const volumes = await C.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
let made = 0;
async function volume(account) {
  const vid = "abcdefghijklmnopqrstuvwxyz"[made++].repeat(26), owner = createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
  const r = await volumes.get(volumes.idFromName("vol:" + vid)).create({ vid, owner, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
  if (r.ok?.generation !== 0) throw new Error("no volume: " + J(r));
  return vid;
}
const B = await browser();
/** A browser of its own; `lossy`: one that loses X25519 keys. `also`: another tab of it. */
const open = async (url, vid, lossy) => {
  const P = await B.tab();
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: (lossy ? LOST_X25519 + ";\n" : "") + WATCH });
  const go = async () => { await P.send("Page.navigate", { url: "about:blank" }); await P.send("Page.navigate", { url }); await P.until(`window.ready === true`, 15000); await P.ev(`window.vid = ${J(vid)}`); };
  await go();
  return { run: (body) => P.ev(`code(async () => { ${body} })`), reload: go, also: () => open(url, vid, lossy) };
};
const begin = (b, name = "one", t = "K.sameOrigin") => b.run(`const m = await K.DeviceKeys.create(${J(name)}, acct, ${t}); await m.confirm(); await new VolumeKeys(m.keys).store(vid, KEY); return m.recoveryCode`);
const recover = (b, code, t = "K.sameOrigin") => b.run(`const k = await K.DeviceKeys.recover(${J(code)}, "back", acct, (r) => openAll(r), ${t}); await sealAgain(k); return ${J(code)}`);
/** An approval up to the new browser's last step; `t`: the new one's requests. */
const toLast = async (had, fresh, name, t = "K.sameOrigin") => {
  const s = await fresh.run(`window.en = await K.DeviceKeys.enroll(${J(name)}, acct, ${t}); return en.session`);
  if (!s.ok) return s;
  await had.run(`window.ap = await (await load()).approveEnrollment(${J(s.ok)}, { pollMs: 50 }); return 1`);
  const there = await fresh.run(`return en.code({ pollMs: 50 })`), at = await had.run(`return ap.code({ pollMs: 50 })`);
  if (!there.ok || there.ok !== at.ok) throw new Error("the digits: " + J([there, at]));
  await had.run(`await ap.approve(); window.added = ap.complete({ pollMs: 50, waitMs: 4000 }).catch((e) => ({ device: null, code: e.code })); return 1`);
  return await fresh.run(`en.confirmCode(${J(there.ok)}); await en.approved({ pollMs: 50 }); return "sent"`);
};
const enroll = async (had, fresh, name) => { const r = await toLast(had, fresh, name); if (!r.ok) return r; const f = await fresh.run(`await en.finish({ pollMs: 50 }); return 1`), d = await had.run(`return (await added).device`); return f.ok ? d : f; };
const kindOf = `const r = await row(); return { kem: r.kem.sealed === 1 ? "box" : r.kem.privateKey.type + " " + r.kem.privateKey.extractable, sign: [r.sign.privateKey.algorithm.name, r.sign.privateKey.extractable].join(" "), withKey }`;
const BOX = J({ kem: "box", sign: "Ed25519 false", withKey: 0 }), OPENS = J({ mk: true, boxed: true });
const new_ = async (n) => { const A = acct(n), vid = await volume(A), url = await site(A); return { A, vid, url, b: async (lossy) => open(await site(A), vid, lossy) }; };

const parts = {
  async ways() {
    let r;
    const X = await new_(1), one = await X.b(true);
    const code = (r = await begin(one)).ok;
    ok(typeof code === "string" && J((await one.run(kindOf)).ok) === BOX, "KB-1: set up in a browser that loses such keys: kept in a box, and no record ever had the key itself", [r, await one.run(kindOf)]);
    await one.reload();
    ok(J((await one.run(`return opened()`)).ok) === OPENS, "KB-1: …after a reload the drive opens", await one.run(`return opened()`));
    const two = await X.b(true), added = await enroll(one, two, "two");
    ok(!!added.ok && J((await two.run(kindOf)).ok) === BOX, "KB-2: approved there by another one like it: in a box too", [added, await two.run(kindOf)]);
    await two.reload();
    ok(J((await two.run(`return opened()`)).ok) === OPENS && (await two.run(`return keysOf()`)).ok.pending === 0, "KB-2: …after a reload the drive opens", await two.run(`return opened()`));
    const plain = await X.b(false), three = await enroll(two, plain, "three"), was = await plain.run(`const r = await row(); return [r.kem.privateKey?.algorithm.name, "sealed" in r.kem, Object.keys(r).sort(), (await load()).boxed]`);
    ok(!!three.ok && J(was.ok) === J(["X25519", false, ["created", "id", "kem", "kemRaw", "sign", "signRaw"], false]), "KB-3: a browser that keeps its keys, approved by one with a box: no box, its record as ever", [three, was]);
    r = await plain.run(`await opened(); const k = await load(); await k.removeDevice(${J(added.ok)}); return sealAgain(k)`);
    await one.reload();
    const after = await one.run(`return { o: await opened(), n: (await (await load()).chain()).currentEpoch }`);
    ok(r.ok?.left === 0 && J(after.ok) === J({ o: { mk: true, boxed: true }, n: 1 }), "KB-4: after a removal the browser with a box opens the new epoch", [r, after]);
    r = await two.run(`const e = await load().catch((e) => e), d = new DriveKeys({ account: await (await fetch("/account")).text(), chunk: async () => ({ ...K, VolumeKeys, sealAgain }) }), need = await d.need(); await d.forget(true); return [e.code, e.removed, need, (await keysOf()).devices, await d.need()]`);
    ok(J(r.ok) === J(["no_device", true, "removed", 0, "approve"]), "KB-4: the removed one knows it, and its box goes", r);
    const four = await X.b(true);
    r = await recover(four, code);
    ok(!!r.ok && J((await four.run(kindOf)).ok) === BOX, "KB-5: in with the recovery code: in a box", [r, await four.run(kindOf)]);
    await four.reload();
    ok(J((await four.run(`return opened()`)).ok) === OPENS, "KB-5: …after a reload the drive opens", await four.run(`return opened()`));
  },
  async only() {
    let r;
    const X = await new_(2), one = await X.b(false), code = (await begin(one)).ok;
    const boxes = await one.run(`return [K.DeviceKeys ? (await K.sameOrigin("GET", "/api/sync/v1/e2e/chain?from=0")).json.key_box : 0, keyBox({}), keyBox({ SYNC_KEY_BOX: "1" }), keyBox({ SYNC_KEY_BOX: "on" })]`);
    ok(J(boxes.ok) === J(["on", {}, {}, { key_box: "on" }]), "KB-6: the site says that it lets browsers have boxes only when its setting is “on”", boxes);
    const none = J([[], { devices: 0, pins: 0, pending: 0 }]), nothing = `return [sent, await keysOf()]`;
    const a = await X.b(true);
    r = [await a.run(`return K.DeviceKeys.enroll("a", acct, off)`), await recover(a, code, "off"), await a.run(nothing), await a.run(`return [await K.DeviceKeys.canBe(acct, off), await K.DeviceKeys.canBe(acct)]`)];
    ok(r[0].code === "no_crypto" && r[1].code === "no_crypto" && J(r[2].ok) === none && J(r[3].ok) === "[false,true]", "KB-7: the site doesn't let it: refused, by approval and by code, nothing stored or sent, and it can be known before", r);
    const Y = await new_(3), b = await Y.b(true);
    r = [await begin(b, "b", "off"), await b.run(nothing)];
    ok(r[0].code === "no_crypto" && J(r[1].ok) === none, "KB-7: …and set-up too", r);
    r = await begin(b, "b");
    const o = await b.run(`return opened(off)`);
    ok(!!r.ok && J(o.ok) === OPENS, "KB-8: a box that is there opens whatever the site says now", [r, o]);
    // (the floor (e2e/floor.ts) names the X25519 pair's storage alone: with the setting it's set up all the same, without it it isn't.
    //  Whatever else fails, no box makes up for it)
    { const Z = await new_(20), d = await Z.b(true), poor = `const S = SubtleCrypto.prototype, real = S.sign; S.sign = function (a, ...x) { return (a.name ?? a) === "HMAC" ? Promise.reject(new DOMException("no", "NotSupportedError")) : real.call(this, a, ...x); }; try { return await K.DeviceKeys.create("d", acct); } finally { S.sign = real; }`;
      r = [await begin(d, "d", "off"), await d.run(poor), await d.run(nothing), await begin(d, "d"), await d.run(kindOf)];
      ok(r[0].code === "no_crypto" && J(r[0].tests) === J(["x25519Stored"]) && r[1].code === "no_crypto" && J(r[1].tests) === J(["hmac"]) && J(r[2].ok) === none && !!r[3].ok && J(r[4].ok) === BOX, "KB-25: a browser that loses only this key is set up with the setting on, and refused with it off, the test it fails named; one that fails another as well is refused", r); }
    // (asked before a lost key is forgotten: a browser that couldn't be added again keeps what it has)
    { const Z = await new_(21), r = {}, hmac = `const S = SubtleCrypto.prototype, real = S.sign; S.sign = function (a, ...x) { return (a.name ?? a) === "HMAC" ? Promise.reject(new DOMException("no", "NotSupportedError")) : real.call(this, a, ...x); };`;
      const ed = `const P = IDBObjectStore.prototype, real = P.put; P.put = function (v, ...k) { return real.call(this, /try/.test(this.transaction.db.name) && k[0] === 0 ? null : v, ...k); };`;
      const d = await Z.b(true), set = await begin(d, "d"), had = await d.run(`return await said(await row())`);
      for (const [what, stop] of [["hmac", hmac], ["ed", ed], ["none", ""]]) { await d.reload(); r[what] = (await d.run(`${stop} return await K.DeviceKeys.canBe(acct)`)).ok; }
      const e = await Z.b(false); r.keeps = (await e.run(`${ed} return await K.DeviceKeys.canBe(acct)`)).ok;
      r.same = !!had.ok && had.ok === (await d.run(`return await said(await row())`)).ok; r.opens = J((await d.run(`return opened()`)).ok) === OPENS;
      ok(!!set.ok && J(r) === J({ hmac: false, ed: false, none: true, keeps: false, same: true, opens: true }), "KB-29: a browser that fails another test than this key's can't be added, with the setting on too, and what it has here stays", [set.code, r]); }
    for (const [what, set] of [["can't be opened", `const real = indexedDB.open.bind(indexedDB); IDBFactory.prototype.open = function (n, v) { if (/try/.test(n)) throw new DOMException("no", "UnknownError"); return real(n, v); };`], ["is full", `const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (/try/.test(this.transaction.db.name)) throw new DOMException("full", "QuotaExceededError"); return real.apply(this, a); };`]]) for (const lossy of [true, false]) {
      const c = await X.b(lossy);
      r = [await c.run(`${set} return K.DeviceKeys.enroll("c", acct, told)`), await c.run(nothing)];
      ok(r[0].code === "no_crypto" && J(r[1].ok) === none, `KB-9: a storage that ${what}, in a browser that ${lossy ? "loses" : "keeps"} the keys: refused, and no box`, r);
    }
  },
  async before() {
    let r;
    const X = await new_(4), one = await X.b(false), code = (await begin(one)).ok, sent = `return [sent, await keysOf(), await chain()]`;
    const a = await X.b(true);
    r = [await a.run(`loses = "pending"; return 1`), await recover(a, code, "told"), await a.run(sent)];
    ok(r[1].code === "no_crypto" && J(r[2].ok) === J([[], { devices: 0, pins: 0, pending: 0 }, ["genesis"]]), "KB-10: a recovery whose record isn't there when it's read back: nothing sent, nothing left", r);
    const b = await X.b(true);
    await b.run(`loses = "pending"; return 1`);
    r = [await toLast(one, b, "b", "told"), await b.run(`return [sent.filter((x) => /\\/5$|phase=5/.test(x)).length, sent.length, await keysOf(), await chain()]`)];
    ok(r[0].code === "no_crypto" && r[1].ok[1] === 2 && r[1].ok[2].pending === 0 && r[1].ok[2].devices === 0 && J(r[1].ok[3]) === J(["genesis"]), "KB-11: an approval whose record isn't: the last message isn't sent, and nothing is left", r);
    const Y = await new_(5), c = await Y.b(true);
    r = [await c.run(`loses = "pending"; return 1`), await begin(c, "c", "told"), await c.run(`return [sent, await keysOf()]`), await c.run(`loses = ""; return 1`), await begin(c, "c")];
    ok(r[1].code === "no_crypto" && J(r[2].ok) === J([[], { devices: 0, pins: 0, pending: 0 }]) && !!r[4].ok, "KB-12: a set-up whose record isn't: nothing sent, nothing left, and it can be tried again", r);
    // (the signing key too)
    const Z = await new_(6), d = await Z.b(true);
    r = await d.run(`const real = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { return real.call(this, this.name === "pending" && v.rec ? { ...v, rec: { ...v.rec, sign: { publicKey: v.rec.sign.publicKey, privateKey: null } } } : v, k); }; try { await K.DeviceKeys.create("d", acct, told); } catch (e) { return [e.code, sent, await keysOf()]; }`);
    ok(J(r.ok) === J(["no_crypto", [], { devices: 0, pins: 0, pending: 0 }]), "KB-12: …nor with its signing key missing", r);
  },
  async lost() {
    let r;
    const X = await new_(7), one = await X.b(false), code = (await begin(one)).ok, it = await X.b(true), id = (await enroll(one, it, "it")).ok;
    const look = `const was = await said(await row()), pin = await said(await at("pins", "get", acct)); sent.length = 0; const e = await load(told).catch((e) => e), keys = new DriveKeys({ account: await (await fetch("/account")).text(), chunk: async () => ({ ...K, VolumeKeys }) }), need = await keys.need(); return { code: e.code, lost: e.lost, need, sent, same: was === await said(await row()), pin: pin === await said(await at("pins", "get", acct)) }`;
    await it.run(`window.good = await row(); return 1`);
    for (const [what, change, dev] of [["the row is null", `null`, null], ["its AES key is gone", `{ ...good, kem: { ...good.kem, under: null } }`, id], ["a byte of the box is changed", `(x = structuredClone(good), x.kem.box[20] ^= 1, x)`, id], ["a byte of the iv is", `(x = structuredClone(good), x.kem.iv[0] ^= 1, x)`, id], ["a byte of the public key is", `(x = structuredClone(good), x.kem.pub[0] ^= 1, x)`, id], ["the key is missing", `{ ...good, kem: null }`, id]]) {
      r = await it.run(`let x; await at("devices", "put", ${change}, acct); ${look}`);
      ok(r.ok?.code === "key_lost" && r.ok.lost.device === dev && r.ok.need === "lost" && r.ok.sent.length === 0 && r.ok.same && r.ok.pin, `KB-13: ${what}: said to be lost; nothing is sent and nothing changes here`, r);
    }
    r = await it.run(`const x = structuredClone(good); x.kem.box[20] ^= 1; await at("devices", "put", x, acct); const real = IDBObjectStore.prototype.get; IDBObjectStore.prototype.get = function (...a) { if (this.name === "devices") throw new DOMException("no", "UnknownError"); return real.apply(this, a); }; const e = await load().catch((e) => e), f = await K.forgetLost(acct, { device: good.id }).catch((e) => e.name); IDBObjectStore.prototype.get = real; return [e.name, e.code === "key_lost", f, (await row()).id === good.id]`);
    ok(J(r.ok) === J(["UnknownError", false, "UnknownError", true]), "KB-14: a read that fails isn't a lost key, and forgets nothing", r);
    r = await it.run(`const l = { device: null }; const f = []; f.push(await K.forgetLost(acct, l)); await at("devices", "put", { ...good, id: "another" }, acct); f.push(await K.forgetLost(acct, { device: good.id })); await at("devices", "put", good, acct); f.push(await K.forgetLost(acct, l)); return [f, (await row()).id === good.id, await opened()]`);
    ok(J(r.ok) === J([[false, false, false], true, { mk: true, boxed: true }]), "KB-15: another tab put a good one there meanwhile: nothing is forgotten, and it opens", r);
    // (what failed was this browser, for a moment: while it can't use such keys, or once it can again)
    r = await it.run(`const l = { device: good.id }, S = SubtleCrypto.prototype, real = S.unwrapKey; S.unwrapKey = async () => { throw new DOMException("no", "OperationError"); };
      let was, during; try { was = (await load().catch((e) => e)).lost ?? null; during = await K.forgetLost(acct, l).catch((e) => e.code); } finally { S.unwrapKey = real; }
      const there = (await row())?.id === good.id, after = await K.forgetLost(acct, l); return [was, during, there, after, (await row())?.id === good.id, await opened()]`);
    ok(J(r.ok) === J([null, "server", true, false, true, { mk: true, boxed: true }]), "KB-23: a key that couldn't be read for a moment isn't forgotten, neither then nor once it can be", r);
    // (one failure alone, in opening it or in what it's tried with)
    r = await it.run(`const S = SubtleCrypto.prototype, said = []; for (const f of ["unwrapKey", "generateKey", "importKey", "deriveBits"]) { const real = S[f]; let n = 0; S[f] = async function (...a) { const x = a[0]?.name ?? a[2]?.name ?? a[2]; if ((f === "unwrapKey" || x === "X25519") && !n++) throw new DOMException("no", "OperationError"); return real.apply(this, a); }; try { said.push([f, await load().then((d) => d.device.id === good.id, (e) => e.code), n > 0]); } finally { S[f] = real; } } return said`);
    ok(J(r.ok) === J(["unwrapKey", "generateKey", "importKey", "deriveBits"].map((f) => [f, true, true])), "KB-23: one failure while it's tried doesn't make it a lost key", r);
    // (it opens as it's tried the second time)
    r = await it.run(`const S = SubtleCrypto.prototype, real = S.unwrapKey; let n = 0; S.unwrapKey = async function (...a) { if (!n++) throw new DOMException("no", "OperationError"); return real.apply(this, a); }; try { return [await K.forgetLost(acct, { device: good.id }), n > 1, (await row())?.id === good.id]; } finally { S.unwrapKey = real; }`);
    ok(J(r.ok) === J([false, true, true]), "KB-23: …nor where it fails once more, and then opens", r);
    // (the press, for a device's row and an approval's: what is there then counts, not what the look found)
    for (const [what, approval] of [["a device's row", false], ["an approval's", true]]) {
      r = await it.run(`const store = ${approval} ? "pending" : "devices", key = (${approval} ? "N:" : "") + acct, as = (rec) => (rec && ${approval} ? { role: "N", session: "s", phase: 5, created: Date.now(), commit: { rec } } : rec);
        const put = (rec) => at(store, "put", as(rec), key), there = async () => { const x = await at(store, "get", key); return x === undefined ? "gone" : x === null ? "null" : ((${approval} ? x.commit.rec : x).id === good.id ? "it" : "another"); };
        const bad = structuredClone(good); bad.kem.box[20] ^= 1;
        const press = async (device) => [await K.forgetLost(acct, { device, ...(${approval} ? { approval: true } : {}) }), await there()], said = [];
        await put(bad); await put(good); said.push(await press(good.id));
        await put(null); await put(good); said.push(await press(null));
        // (another one put there by another tab, while this one is tried)
        const S = SubtleCrypto.prototype, real = S.unwrapKey; let n = 0; await put(bad);
        S.unwrapKey = async function (...a) { if (!n++) await put({ ...good, id: "another" }); return real.apply(this, a); };
        try { said.push(await press(good.id)); } finally { S.unwrapKey = real; }
        await put(bad); said.push(await press(good.id)); await put(null); said.push(await press(null));
        if (!${approval}) await put(good); return said`);
      ok(J(r.ok) === J([[false, "it"], [false, "it"], [false, "another"], [true, "gone"], [true, "gone"]]), `KB-24: ${what}: tried again at the press: one that opens then stays, also where it had come back as nothing, and so does another's; one still lost goes`, r);
    }
    // (a key that works, but isn't the one the account has for this browser: no help either, so it can be forgotten; not the right one)
    r = await it.run(`const b = await newBox({ site: location.origin, account: acct, device: good.id }), wrong = { ...good, kem: b.kem, kemRaw: b.kemRaw }; await at("devices", "put", wrong, acct);
      const e = await load().catch((e) => e), l = e.lost, d = new DriveKeys({ account: await (await fetch("/account")).text(), chunk: async () => K }), need = await d.need(), same = JSON.stringify(d.lost) === JSON.stringify(l);
      await at("devices", "put", good, acct); const right = [await K.forgetLost(acct, l), (await row())?.id === good.id];
      await at("devices", "put", wrong, acct); const f = await d.forgetLost(d.lost), left = (await row()) === undefined; await at("devices", "put", good, acct); return [e.code, l.device === good.id && typeof l.other === "string", need, same, right, f, left]`);
    ok(J(r.ok) === J(["key_lost", true, "lost", true, [false, true], true, true]), "KB-26: a key that works but isn't this browser's in the account: lost, and forgotten at the person's word; put right meanwhile, it stays", r);
    // (nothing there to be tried: said also where no box can be made; but read twice first)
    r = await it.run(`const S = SubtleCrypto.prototype, wrap = S.wrapKey, get = IDBObjectStore.prototype.get, out = []; S.wrapKey = async () => { throw new DOMException("no", "OperationError"); };
      try { for (const none of [{ ...good, kem: null }, { ...good, kem: { ...good.kem, under: null } }, null]) {
          await at("devices", "put", none, acct); const e = await load().catch((e) => e); out.push([e.code, e.lost?.device === (none && good.id), await K.forgetLost(acct, e.lost), (await row()) === undefined]);
          // (one read of it that comes back as nothing)
          await at("devices", "put", good, acct); let n = 0; IDBObjectStore.prototype.get = function (...a) { const r = get.apply(this, a); if (this.name === "devices" && n++ === 1) Object.defineProperty(r, "result", { get: () => none }); return r; };
          const k = await load().catch((e) => e); IDBObjectStore.prototype.get = get; out.push([k.device?.id === good.id, n > 2]);
        } } finally { S.wrapKey = wrap; IDBObjectStore.prototype.get = get; } return out`);
    ok(J(r.ok) === J([0, 1, 2].flatMap(() => [["key_lost", true, true, true], [true, true]])), "KB-27: no key in the row at all: lost, and can be forgotten, also where no box can be made; one read that finds none is no such answer", r);
    await it.run(`await at("devices", "put", null, acct); await at("pending", "put", { role: "N", session: "s", phase: 1, created: Date.now() }, "N:" + acct); await at("pending", "put", { code: 1 }, "R:" + acct + ":x"); return 1`);
    r = await it.run(`const n = await K.forgetLost(acct, { device: null, approval: true }), b = await keysOf(), f = await K.forgetLost(acct, { device: null }), a = await keysOf(); await at("pending", "clear"); return [n, b, f, a]`);
    ok(J(r.ok) === J([false, { devices: 1, pins: 1, pending: 2 }, true, { devices: 0, pins: 1, pending: 2 }]), "KB-16: forgotten: that row alone; the pin, and an approval and a set-up under way, stay", r);
    r = [await enroll(one, it, "again"), await it.run(`return opened()`), await one.run(`return (await (await load()).devices()).map((d) => d.device.name).sort()`)];
    ok(!!r[0].ok && J(r[1].ok) === OPENS && J(r[2].ok) === J(["again", "it", "one"]), "KB-16: …then it's approved again and opens; its old entry is still listed", r);
    r = await it.run(`await at("devices", "put", null, acct); return [await K.DeviceKeys.enroll("x", acct).catch((e) => e.code), await K.DeviceKeys.create("x", acct).catch((e) => e.code), await K.forgetLost(acct, { device: null })]`);
    const back = await recover(it, code);
    ok(J(r.ok) === J(["key_lost", "exists", true]) && !!back.ok && J((await it.run(`return opened()`)).ok) === OPENS, "KB-17: no other browser at hand: forgotten, and in with the recovery code", [r, back]);
  },
  async order() {
    let r;
    const X = await new_(8), one = await X.b(false); await begin(one);
    const it = await X.b(true), id = (await enroll(one, it, "it")).ok;
    await one.run(`const k = await load(); await k.removeDevice(${J(id)}); return sealAgain(k)`);
    r = await it.run(`const x = await row(); x.kem.box[20] ^= 1; await at("devices", "put", x, acct); const e = await load().catch((e) => e); return [e.code, e.removed]`);
    ok(J(r.ok) === J(["no_device", true]), "KB-18: removed, and its key broken too: it's said to be removed", r);
    r = await it.run(`await at("devices", "put", null, acct); await at("pins", "put", { ...(await at("pins", "get", acct)), forked: { at: 1, code: "chain_fork" } }, acct); return load().catch((e) => e.code)`);
    ok(r.ok === "forked", "KB-18: a forked chain comes before a lost key", r);
    // (what was begun, and can't be read)
    const two = await X.b(true);
    r = await two.run(`await load(); await at("pending", "put", null, "R:" + acct + ":abc"); const a = await load(), n = (await keysOf()).pending; return [a, n, await K.DeviceKeys.standing(acct)]`);
    ok(J(r.ok) === J([null, 1, "exists"]), "KB-19: a set-up or recovery begun here whose record comes back as nothing: this browser goes on, and the record stays", r);
    r = [await enroll(one, two, "two"), await two.run(`return opened()`)];
    ok(!!r[0].ok && J(r[1].ok) === OPENS, "KB-19: …and it can be approved", r);
    const three = await X.b(true);
    r = await toLast(one, three, "three");
    const good = await three.run(`const p = await at("pending", "get", "N:" + acct); window.p = p; return p.commit.rec.kem.sealed`);
    await one.run(`return added`);
    const waits = await three.run(`return load(via((m, p) => p.includes("/wrapper") ? { status: 404, json: {} } : undefined)).catch((e) => e.code)`);
    // (one read of it that finds no key)
    const once = await three.run(`const get = IDBObjectStore.prototype.get, out = [], unkeyed = structuredClone(p); unkeyed.commit.rec.kem = null;
      for (const none of [null, unkeyed]) { let n = 0; IDBObjectStore.prototype.get = function (...a) { const r = get.apply(this, a); if (this.name === "pending" && a[0] === "N:" + acct && n++ === 0) Object.defineProperty(r, "result", { get: () => none }); return r; };
        try { out.push(await load(via((m, p) => p.includes("/wrapper") ? { status: 404, json: {} } : undefined)).then(() => "loaded", (e) => e.code), n > 1); } finally { IDBObjectStore.prototype.get = get; } } return out`);
    ok(J(once.ok) === J(["enroll_pending", true, "enroll_pending", true]), "KB-28: an approval begun here, read once without its key: read again, and still waited for", once);
    r = [r, good, waits, await three.run(`const x = structuredClone(p); x.commit.rec.kem.box[20] ^= 1; await at("pending", "put", x, "N:" + acct); const e = await load().catch((e) => e); return [e.code, e.lost, (await keysOf()).pending]`)];
    ok(waits.ok === "enroll_pending" && r[3].ok?.[0] === "key_lost" && r[3].ok[1].approval === true && r[3].ok[2] === 1, "KB-20: an approval whose box doesn't open is lost; with a good one, a key not yet there is still waited for", r);
    r = await three.run(`await at("pending", "put", null, "N:" + acct); const e = await load().catch((e) => e), f = await K.forgetLost(acct, e.lost); return [e.code, e.lost, f, (await keysOf()).pending, await load()]`);
    ok(J(r.ok) === J(["key_lost", { device: null, approval: true }, true, 0, null]), "KB-20: …nor does one that comes back as nothing go on for ever: lost, and forgotten by the person's word", r);
  },
  async tabs() {
    let r;
    const X = await new_(9), one = await open(X.url, X.vid, true), two = await one.also(), go = `return K.DeviceKeys.create("t", acct).then((m) => m.keys.device.id, (e) => e.code)`;
    r = await Promise.all([one.run(go), two.run(go)]);
    const [a, b] = await Promise.all([one, two].map((t) => t.run(`const k = await load(); return [k.device.id, k.boxed, await chain()]`)));
    ok(r.filter((x) => x.ok === "exists").length === 1 && a.ok && J(a.ok) === J(b.ok) && J(a.ok[2]) === J(["genesis"]), "KB-21: set up in two tabs at once: one device, with its box, in both", [r, a, b]);
    // (the second tab's own set-up is kept, and before it is read back the first tab has begun the chain: the second is told only
    //  then that its transaction is complete)
    const Y = await new_(23), first = await open(Y.url, Y.vid, true), second = await first.also();
    r = await second.run(`const put = IDBObjectStore.prototype.put; window.kept = new Promise((reached) => { IDBObjectStore.prototype.put = function (...a) {
        if (this.name === "pending" && String(a[1]).startsWith("R:")) { IDBObjectStore.prototype.put = put; const gate = new Promise((f) => { window.goOn = f; }); Object.defineProperty(this.transaction, "oncomplete", { set(f) { this.addEventListener("complete", (e) => { reached(true); void gate.then(() => f.call(this, e)); }); } }); }
        return put.apply(this, a); }; });
      window.begun = K.DeviceKeys.create("t", acct).then((m) => m.keys.device.id, (e) => e.code); return Promise.race([window.kept, window.begun])`);
    const its = await first.run(go), then = await second.run(`window.goOn?.(); return [await window.begun, (await load()).device.id, (await keysOf()).pending]`);
    ok(r.ok === true && its.ok && J(then.ok) === J(["exists", its.ok, 0]), "KB-29: …and where the other tab was first before this one's own was read back: this one says that the browser has its device", [r, its, then]);
    // (another account's device in the same browser: its box is no use here, and stays)
    r = await one.run(`const mine = await row(); await at("devices", "put", { ...mine }, "acct1." + "a".repeat(20)); const other = await said(await at("devices", "get", "acct1." + "a".repeat(20))); await K.forgetKeys(acct); return [(await keysOf()).devices, other === await said(await at("devices", "get", "acct1." + "a".repeat(20)))]`);
    ok(J(r.ok) === J([1, true]), "KB-22: signed out with its keys forgotten: its box goes, another account's stays", r);
  },
};
try {
  const which = process.env.SB_PARTS?.split(",") ?? Object.keys(parts);
  await Promise.all(which.map(async (n) => { try { await parts[n](); } catch (e) { ok(false, `(${n} stopped)`, String(e?.stack ?? e)); } }));
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await C.stop?.();
}
console.log(failures ? `key box: ${failures} of ${count} FAILED` : `key box: all ${count} passed`);
process.exit(failures ? 1 : 0);
