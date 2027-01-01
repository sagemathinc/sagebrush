// ci: web-sync.5 order=20 chrome
// This browser's E2E device (web/workspace/e2e/device-keys.ts; plan notes m1-page-keys-plan M1a), in headless Chromium
// with its real WebCrypto and IndexedDB, against the sync server's key chain routes in Miniflare (SYNC_E2E on, DEV
// only). The page's requests go through a small proxy that adds the test's session, as same-origin requests do:
// genesis from the page (a device, a recovery code shown once, epoch 0); its keys non-extractable; a reload finds the
// device and its pin, and the epoch's keys again; the chain view the sync client reads; a pin the chain doesn't extend
// (a fork, a rollback, a reset since it, an emptied or compacted chain) marks the account forked for good, for every
// object of the account in the page; the stored pin never moves back; "Reset this device" forgets the device, its pin
// and the mark; and genesis whose append fails or whose answer is lost ends either finished or with nothing left.
//   CHROME=google-chrome node web/workspace/test-e2e-device-keys.mjs
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createPublicKey, verify } from "node:crypto";
import { dispatch } from "../miniflare-dispatch.mjs";
import { browser } from "../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const J = JSON.stringify;

// ---- the server: the sync Worker with the E2E routes on
const SITE = "https://sagebrush.test";
const A = "de71ce00-0001-4e2e-8e2e-e2e2e2e2e201";
// (genesis whose append's answer is lost after it applied; one refused before it applied; one whose chain then can't be read)
const LOST = "de71ce00-0002-4e2e-8e2e-e2e2e2e2e202", REFUSED = "de71ce00-0003-4e2e-8e2e-e2e2e2e2e203", DARK = "de71ce00-0004-4e2e-8e2e-e2e2e2e2e204";
// (one answered 503 with no entry: kept, unconfirmed)
const LATE = "de71ce00-0005-4e2e-8e2e-e2e2e2e2e205";
// (one whose append fails while another device's genesis lands first)
const OTHER = "de71ce00-0006-4e2e-8e2e-e2e2e2e2e206";
// (genesis whose page goes before the person confirms they saved the code)
const UNSAVED = "de71ce00-0007-4e2e-8e2e-e2e2e2e2e207", RESETFIRST = "de71ce00-0008-4e2e-8e2e-e2e2e2e2e208", ZOK = "de71ce00-0009-4e2e-8e2e-e2e2e2e2e209", ZFAIL = "de71ce00-000a-4e2e-8e2e-e2e2e2e2e20a", MADEUP = "de71ce00-000b-4e2e-8e2e-e2e2e2e2e20b";
const script = execFileSync("bun", ["build", join(here, "../sync/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4301"),
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: [A, LOST, REFUSED, DARK, LATE, OTHER, UNSAVED, RESETFIRST, ZOK, ZFAIL, MADEUP].join(","), SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
{
  const mig = join(here, "../share/migrations");
  for (const m of readdirSync(mig).filter((f) => f.endsWith(".sql")).sort())
    for (const s of readFileSync(join(mig, m), "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}
const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const signIn = async (id) => (await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: id }) })).headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="));
const sessions = {};
for (const [k, id] of Object.entries({ A, LOST, REFUSED, DARK, LATE, OTHER, UNSAVED, RESETFIRST, ZOK, ZFAIL, MADEUP })) {
  sessions[k] = await signIn(id);
  ok((await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: sessions[k], origin: SITE, "content-type": "application/json" }, body: "{}" })).status === 200, `(sync on for ${k})`);
}
const session = sessions.A;
const chainOf = async () => (await (await at("/api/sync/v1/e2e/chain?from=0", { headers: { cookie: session, origin: SITE } })).json());

// ---- the page: the module, and a proxy to the server with the session
const dir = mkdtempSync(join(tmpdir(), "sb-device-keys-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as K from ${J(join(here, "e2e", "device-keys.ts"))};`,
  `export { e2eStart, DOWNGRADED } from ${J(join(here, "sync-e2e.ts"))};`,
  `export { e2eAccountOf } from ${J(join(here, "e2e-here.ts"))};`,
  `export { CloudClient } from ${J(join(here, "cloud-client.ts"))};`,
  `export { pageDevice } from ${J(join(here, "cloud-device.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  // (the core and HPKE, for a row that makes a real next entry from the page with the recovery code)
  `export { e2eCore } from ${J(join(here, "e2e", "core-ready.ts"))};`,
  `export { hpke } from ${J(join(here, "e2e", "hpke.ts"))};`,
  `export { asKey } from ${J(join(here, "fleet", "core", "ed25519.mjs"))};`,
  `export { b64 } from ${J(join(here, "fleet", "core", "bytes.mjs"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.code ?? String(e?.message ?? e) }; } };
// (the store, read and written as another tab would)
window.idb = (fn) => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction(["devices", "pins"], "readwrite"); const out = fn(tx.objectStore("devices"), tx.objectStore("pins")); tx.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); tx.onerror = () => rej(tx.error); }; });
window.pinOf = (acct) => idb((d, p) => p.get(acct));
window.deviceOf = (acct) => idb((d) => d.get(acct));
// (a transport as the module's own, as another account (the proxy's x-test-as), and with faults: an append's answer
// lost after it was forwarded, an append refused before it, the chain unreadable, or the chain served as given)
// (a chain's answer with these entries, its head the last of them, as the server gives it)
window.triesOf = (acct) => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").count(IDBKeyRange.bound("R:" + acct + ":", "R:" + acct + ":~")); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; });
window.asServed = (json, entries) => ({ ...json, entries, head: entries.length ? { seq: entries.length - 1, hash: "" } : null });
window.transport = (as, f = {}) => async (method, path, body) => {
  const isAppend = method === "POST" && path.endsWith("/e2e/chain"), isChain = method === "GET" && path.includes("/e2e/chain");
  if (isAppend) f.posted = true;
  if (isAppend && f.refuse) return { status: f.refuse, json: {} };
  if (isChain && f.otherAfter && f.posted) { const r = await window.transport(as)(method, path, body); return { status: 200, json: { ...r.json, entries: [f.otherAfter] } }; }
  if (isChain && f.dark && f.dark()) return { status: 502, json: {} };
  if (isChain && f.before) await f.before();
  if (isChain && f.serve) { const r = await window.transport(as)(method, path, body); return { status: 200, json: asServed(r.json, f.serve(r.json.entries)) }; }
  const r = await fetch(path, { method, headers: { "x-test-as": as, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await r.json().catch(() => ({}));
  if (isAppend && f.lose) return { status: 502, json: {} };
  return { status: r.status, json };
};
// (each test account's E2E id, as the page derives it from the account's hash: what load and create are given)
window.idOf = async (as) => e2eAccountOf(await accountHash(${J({ A, LOST, REFUSED, DARK, LATE, OTHER, UNSAVED, RESETFIRST, ZOK, ZFAIL, MADEUP })}[as]));
window.ready = true;</script>`;
let requests = 0;
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  requests++;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const as = sessions[req.headers["x-test-as"]] ?? session;
  const r = await at(u.pathname + u.search, { method: req.method, headers: { cookie: as, origin: SITE, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const B = await browser();
try {
  const P = await B.tab();
  const load = async () => {
    const n = P.loads;
    await P.send("Page.navigate", { url: ORIGIN + "/" });
    for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50));
    await P.until(`window.ready === true`, 10000);
  };
  await load();

  // ---- no device yet
  const none = await P.ev(`code(async () => (await K.DeviceKeys.load(await idOf("A"))) === null)`);
  ok(none.ok === true, "before turning encryption on, this browser has no device for the account", none);

  // ---- genesis from the page
  const made = await P.ev(`(async () => {
    const { keys, recoveryCode, confirm } = await K.DeviceKeys.create("laptop", await idOf("A"));
    window.keys = keys;
    // (unconfirmed until the person says they saved the code: here, and in the stored record)
    const before = { live: keys.recoveryUnconfirmed, saved: keys.recoverySaved, stored: (await deviceOf(keys.account))?.recoveryShown };
    await confirm();
    await confirm();
    const after = { live: keys.recoveryUnconfirmed, saved: keys.recoverySaved, stored: (await deviceOf(keys.account))?.recoveryShown };
    const view = await keys.chain();
    return { before, after, id: keys.device.id, account: keys.account, code: recoveryCode, head: view.head, epoch: view.currentEpoch, pos: view.position(view.head), dev: view.device(keys.device.id),
      signer: Array.from(view.signerAt(view.head, keys.device.id) ?? []), e0: !!(await keys.epochKeys(0)), e1: await keys.epochKeys(1) };
  })()`);
  const c1 = await chainOf();
  ok(c1.entries?.length === 1 && c1.head?.hash === made.head && made.account === c1.account, `genesis is stored: one entry, the page's head (${J({ entries: c1.entries?.length, head: c1.head })})`);
  ok(typeof made.code === "string" && made.code.replace(/-/g, "").length === 52, `the recovery code is returned once to show: 52 characters in groups (${made.code?.length})`);
  ok(made.epoch === 0 && made.pos === 0 && made.dev?.added === 0 && made.dev?.removed === null && made.signer.length === 32, "the chain view: epoch 0, the head at position 0, the device added there and current, its signing key", made);
  ok(made.e0 === true && made.e1 === null, "the device holds epoch 0's keys and no other", { e0: made.e0, e1: made.e1 });
  ok(made.before.live === true && made.before.saved === false && made.before.stored === false && made.after.live === false && made.after.saved === true && made.after.stored === true,
    "genesis leaves the device unconfirmed (recoveryShown false, stored) until confirm, which marks it, and again changes nothing", { before: made.before, after: made.after });
  const again = await P.ev(`code(async () => K.DeviceKeys.create("laptop", await idOf("A")))`);
  ok(again.code === "exists", `turning it on again is refused (exists): ${J(again)}`);

  // ---- the keys, as stored: non-extractable, and the recovery code nowhere
  const stored = await P.ev(`new Promise((res) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction(["devices", "pins"]); const d = tx.objectStore("devices").getAll(); const p = tx.objectStore("pins").getAll(); tx.oncomplete = () => res({ devices: d.result.map((x) => ({ sx: x.sign.privateKey.extractable, kx: x.kem.privateKey.extractable, id: x.id, keys: Object.keys(x).sort() })), pins: p.result, all: JSON.stringify([d.result.map((x) => ({ ...x, sign: 0, kem: 0 })), p.result]) }); }; })`);
  ok(stored.devices.length === 1 && stored.devices[0].sx === false && stored.devices[0].kx === false && stored.devices[0].id === made.id, "the device's signing and KEM private keys are stored non-extractable", stored.devices);
  ok(stored.pins.length === 1 && stored.pins[0].seq === 0 && stored.pins[0].hash === made.head && !stored.pins[0].forked, "the pin is the head the device verified", stored.pins);
  ok(!stored.all.includes(made.code.replace(/-/g, "").slice(0, 12)), "the recovery code is not stored");

  // ---- a reload: the device and its pin from IndexedDB, the epoch's keys from its wrapper again
  await load();
  const back = await P.ev(`(async () => { const k = await K.DeviceKeys.load(await idOf("A")); window.keys = k; const v = await k.chain(true); return { id: k.device.id, head: v.head, e0: !!(await k.epochKeys(0)), sig: (await k.device.sign(new Uint8Array([1, 2, 3]))).length, unconfirmed: k.recoveryUnconfirmed }; })()`);
  ok(back.id === made.id && back.head === made.head && back.e0 === true && back.sig === 64, "after a reload the same device loads, verifies the chain under its pin, reopens epoch 0's wrapper and signs", back);
  // (its answer to a cloud token's challenge: checked with Node's own Ed25519 against the key its genesis put on the chain)
  {
    const challenge = `1790000000000.${"5a".repeat(32)}`;
    const p = await P.ev(`(async () => ({ account: await idOf("A"), proof: await keys.cloudProof(${J(challenge)}), other: await code(async () => keys.cloudProof("anything else")) }))()`);
    const first = JSON.parse((await chainOf()).entries[0]).body.device;
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: first.sign }, format: "jwk" });
    const signed = `sagebrush.e2e.cloud-token.v1\n{"account":"${p.account}","aud":"https://dev.sagebrush.space","challenge":"${challenge}","signer":"${first.id}"}`;
    ok(p.proof?.device === first.id && verify(null, Buffer.from(signed), key, Buffer.from(p.proof.sig, "base64url")), "its proof for a cloud token: signed by the device's key, over the account, the site, the challenge and the device", p);
    ok(p.other !== undefined && p.other !== null && !p.other?.sig, "and it signs nothing that isn't a challenge", p.other);
  }
  ok(back.unconfirmed === false, "and, its genesis having returned the recovery code, it loads saying so (the stored mark, read back)", back);

  const acct = J(made.account);
  // (a device record kept aside, to put back as an enrollment would after a reset; and a reset)
  const keepDevice = async () => P.ev(`(async () => { window.kept = await deviceOf(${acct}); return !!window.kept; })()`);
  const putBack = async () => P.ev(`idb((d) => { d.put(window.kept, ${acct}); return true; })`);
  const reset = async () => P.ev(`code(async () => K.resetDevice(${acct}))`);
  await keepDevice();

  // ---- T3: two objects of one account; another load meets a fork and marks it: the first object's refresh is refused
  // as forked, and its pin doesn't move
  {
    const r = await P.ev(`(async () => {
      const k1 = await K.DeviceKeys.load(await idOf("A"));
      const before = await pinOf(${acct});
      await idb((d, p) => { p.put({ ...before, hash: "A".repeat(42) + "A" }, ${acct}); });
      const second = await code(async () => K.DeviceKeys.load(await idOf("A")));
      const third = await code(async () => K.DeviceKeys.load(await idOf("A")));
      const refresh = await code(async () => k1.chain(true));
      const after = await pinOf(${acct});
      return { second, third, refresh, moved: after.hash !== "A".repeat(42) + "A", forked: !!after.forked };
    })()`);
    ok(r.second.code === "chain_fork" && r.third.code === "forked" && r.refresh.code === "forked" && !r.moved && r.forked,
      "a fork another object met marks the account: a later load and an object already loaded are both refused (forked), the pin unmoved", r);
  }

  // ---- the same, for an object already in use (its epoch keys cached, having signed): once another object marks the
  // account forked, its sign, its chain view without a refresh and its epoch keys (cached or not) are all refused
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const k1 = await K.DeviceKeys.load(await idOf("A"));
      const warm = { e0: !!(await k1.epochKeys(0)), sig: (await k1.device.sign(new Uint8Array([1]))).length, view: !!(await k1.chain()) };
      const before = await pinOf(${acct});
      await idb((d, p) => { p.put({ ...before, hash: "A".repeat(42) + "A" }, ${acct}); });
      const second = await code(async () => K.DeviceKeys.load(await idOf("A")));
      const sign = await code(async () => k1.device.sign(new Uint8Array([1])));
      const view = await code(async () => k1.chain());
      const e0 = await code(async () => k1.epochKeys(0));
      const e1 = await code(async () => k1.epochKeys(1));
      return { warm, second, sign, view, e0, e1 };
    })()`);
    ok(r.warm.e0 && r.warm.sig === 64 && r.warm.view && r.second.code === "chain_fork" && [r.sign, r.view, r.e0, r.e1].every((x) => x.code === "forked"),
      "an object in use when another marks the account forked: its sign, chain view and epoch keys (cached or not) are refused (forked)", r);
  }

  // ---- the account binding: given the page's own E2E account id, load and create refuse a chain answer naming another, and
  // nothing is stored for it; given the right one, load works and a later 404 is still refused
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const hash = await accountHash(${J(A)}), mine = e2eAccountOf(hash), other = "abcdefghijklmnopqrstuvwxya";
      const load = await code(async () => !!(await K.DeviceKeys.load(other)));
      const before = await idb((d) => d.count());
      const create = await code(async () => (await K.DeviceKeys.create("x", mine, transport("OTHER"))).recoveryCode);
      const otherAcct = (await (await fetch("/api/sync/v1/e2e/chain?from=0", { headers: { "x-test-as": "OTHER" } })).json()).account;
      const stored = { otherDevice: !!(await deviceOf(otherAcct)), count: await idb((d) => d.count()) };
      const right = await code(async () => (await K.DeviceKeys.load(mine)).device.id);
      const after404 = await e2eStart({ hash, get: async () => ({ status: 404, json: async () => ({}) }), chunk: async () => { throw new Error("not needed"); } });
      return { mine: mine === ${acct}, load, create, before, stored, right, after404: after404.kind + ":" + (after404.reason === DOWNGRADED) };
    })()`);
    ok(r.mine && r.load.code === "wrong_account", "load given the page's E2E id refuses a chain answer naming another (wrong_account)", r);
    ok(r.create.code === "wrong_account" && !r.stored.otherDevice && r.stored.count === r.before, "create given the page's E2E id refuses a chain answer for another account, and stores no device", r);
    ok(r.right.ok === made.id && r.after404 === "blocked:true", "given the right id, load works, and a later 404 is still refused (blocked, never plain)", r);
  }

  // ---- the downgrade check: after genesis here, the server saying there's no chain (404, empty) is never plain
  // sync, nor a new setup (which would begin another key chain); with this browser's device and pin gone (Reset this
  // device), it is as one that never had keys: a 404 is a site without sync, an empty chain an account to set up
  {
    const r = await P.ev(`(async () => {
      const hash = await accountHash(${J(A)});
      const fake = (status, body) => async () => ({ status, json: async () => body });
      const start = async (get) => { const s = await e2eStart({ hash, get, chunk: async () => { throw new Error("the chunk isn't needed"); } }); return s.kind + (s.reason === DOWNGRADED ? ":downgraded" : ""); };
      const out = { same: e2eAccountOf(hash) === ${acct}, after: [await start(fake(404, {})), await start(fake(200, { account: e2eAccountOf(hash), entries: [] }))] };
      // (a pin only, the device record gone)
      await idb((d) => { d.delete(${acct}); });
      out.pinOnly = [await start(fake(404, {})), await start(fake(200, { account: e2eAccountOf(hash), entries: [] }))];
      await K.resetDevice(${acct});
      out.reset = [await start(fake(404, {})), await start(fake(200, { account: e2eAccountOf(hash), entries: [] }))];
      out.held = [];
      for (const json of [{ error: "not found", reason: "plaintext_log" }, { error: "not found" }]) for (const f of ["load", "standing", "create"]) out.held.push(await K.DeviceKeys[f](...(f === "create" ? ["x"] : []), e2eAccountOf(hash), async () => ({ status: 404, json })).then(() => "ok", (e) => e.code + " " + e.status));
      return out;
    })()`);
    ok(r.same && J(r.after) === J(["blocked:downgraded", "blocked:downgraded"]), "after genesis in this browser, the server answering 404 or an empty chain: no sync (blocked, never plain)", r);
    ok(J(r.pinOnly) === J(["blocked:downgraded", "blocked:downgraded"]), "with only the pin left (no device record), the same: blocked, never plain", r);
    ok(J(r.reset) === J(["blocked", "setup"]), "after Reset this device (no device, no pin): a 404, no sync on this site; an empty chain, an account to set up; never plain sync", r);
    ok(J(r.held) === J([...Array(3).fill("plaintext_log 404"), ...Array(3).fill("server 404")]), "a 404 that says that the account has files in the notebook page's sync: told apart from a site without key chains, however it is asked", r.held);
    await putBack();
  }

  // ---- and for Reset this device (in another tab): an object in use stops too, until the page loads a device again
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const k1 = await K.DeviceKeys.load(await idOf("A"));
      const warm = { e0: !!(await k1.epochKeys(0)), sig: (await k1.device.sign(new Uint8Array([1]))).length };
      await K.resetDevice(${acct});
      const out = { warm, sign: await code(async () => k1.device.sign(new Uint8Array([1]))), view: await code(async () => k1.chain()), refresh: await code(async () => k1.chain(true)), e0: await code(async () => k1.epochKeys(0)) };
      await idb((d) => { d.put(window.kept, ${acct}); });
      out.after = await code(async () => k1.device.sign(new Uint8Array([1])));
      return out;
    })()`);
    ok(r.warm.e0 && r.warm.sig === 64 && [r.sign, r.view, r.refresh, r.e0].every((x) => x.code === "no_device") && r.after.code === "no_device",
      "an object in use when Reset this device runs (another tab): its sign, chain view, refresh and epoch keys are refused (no_device), and stay so for that object", r);
    await reset(); await putBack();
  }

  // ---- the drive in a browser whose device the account's chain no longer has: the module's own refusal (no_device), and
  // the person is told to set this browser up; so too for one with no device, and one reset while the drive was open
  {
    const challenge = `${Date.now() + 60_000}.${"5a".repeat(32)}`;
    const r = await P.ev(`(async () => {
      const drive = (device) => new CloudClient("", { device, fetch: async (u, o = {}) => (o.method === "POST" ? Response.json({ token: "t", expires_ms: Date.now() + 9e5 }) : u.endsWith("/token") ? Response.json({ challenge: ${J(challenge)} }) : Response.json({ generation: 7 })) });
      const mine = () => pageDevice(async () => Response.json({ account_id: ${J(A)} }), async () => K);
      const open = async (device) => { try { return { ok: (await drive(device).head("a".repeat(26))).generation }; } catch (e) { return { code: e?.code, status: e?.status, fromToken: e?.fromToken, message: e?.message }; } };
      const out = { current: await open(mine) };
      const held = await mine();
      const rec = await deviceOf(${acct});
      await idb((d) => { d.put({ ...rec, id: rec.id.slice(0, -2) + (rec.id.endsWith("aa") ? "ba" : "aa") }, ${acct}); });
      out.load = await code(async () => mine());
      out.removed = await open(mine);
      await K.resetDevice(${acct});
      out.reset = await open(async () => held);
      out.none = await open(mine);
      out.other = await open(async () => { throw Object.assign(new Error("forked"), { code: "forked" }); });
      return out;
    })()`);
    const told = (x) => x.code === "device" && x.status === 403 && x.fromToken === true && /set up this browser from another of them \(Storage panel\)/.test(x.message);
    ok(r.current.ok === 7, "the drive opens on a current device", r.current);
    ok(r.load.code === "no_device" && told(r.removed), "on a removed one, whose keys the module refuses (no_device), the person is told to set this browser up", r);
    ok(told(r.reset) && told(r.none), "and so when this browser was reset meanwhile, or has no device", r);
    ok(r.other.code === "forked", "any other refusal stays its own", r.other);
    await reset(); await putBack();
  }

  // ---- C1: a fork mark another tab writes while this object's refresh is between its pin read and its advance survives:
  // the refresh is refused (forked) and the mark is still there
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const f = { armed: false };
      const k1 = await K.DeviceKeys.load(await idOf("A"), transport("A", { before: async () => { if (f.armed) { f.armed = false; await idb((d, p) => { const g = p.get(${acct}); g.onsuccess = () => p.put({ ...g.result, forked: { at: 1, code: "chain_fork" } }, ${acct}); }); } } }));
      f.armed = true;
      const refresh = await code(async () => k1.chain(true));
      const after = await pinOf(${acct});
      return { refresh, kept: !!after?.forked };
    })()`);
    ok(r.refresh.code === "forked" && r.kept, "a fork mark another tab writes during this object's refresh is kept: the refresh is refused (forked)", r);
    await reset(); await putBack();
  }

  // ---- T1: Reset this device forgets the pin and the fork mark too: the device enrolled again loads, pinned afresh
  {
    await reset();
    const gone = await P.ev(`(async () => ({ pin: (await pinOf(${acct})) ?? null, load: await code(async () => (await K.DeviceKeys.load(await idOf("A"))) === null) }))()`);
    await putBack();
    const again = await P.ev(`(async () => { const r = await code(async () => { const k = await K.DeviceKeys.load(await idOf("A")); return (await k.chain()).head; }); return { r, pin: await pinOf(${acct}) }; })()`);
    ok(gone.pin === null && gone.load.ok === true && again.r.ok === made.head && again.pin?.hash === made.head && !again.pin.forked,
      "after Reset this device no pin or fork mark is left, and the device enrolled again loads with a fresh pin at the head", { gone, again });
  }

  // ---- T2: a chain reset since the pin (another generation) is refused and marks the account forked
  {
    await P.ev(`idb((d, p) => { const g = p.get(${acct}); g.onsuccess = () => p.put({ ...g.result, generation: "z".repeat(26) }, ${acct}); })`);
    const r = await P.ev(`(async () => [await code(async () => K.DeviceKeys.load(await idOf("A"))), await code(async () => K.DeviceKeys.load(await idOf("A")))])()`);
    ok(r[0].code === "chain_reset" && r[1].code === "forked", "a chain of another generation than the pin's (a reset since) is refused, and the account is then forked here", r);
    await reset(); await putBack();
  }

  // ---- N1, N2: a pinned device meeting an emptied chain, or one that starts at a reset, marks it too
  for (const [what, serve, code0] of [["an emptied chain", "() => []", "no_chain"], ["a chain that starts at a reset", "() => [JSON.stringify({ body: { op: 'reset' } })]", "chain_unanchored"]]) {
    await P.ev(`code(async () => K.DeviceKeys.load(await idOf("A")))`);
    const r = await P.ev(`(async () => [await code(async () => K.DeviceKeys.load(await idOf("A"), transport("A", { serve: ${serve} }))), await code(async () => K.DeviceKeys.load(await idOf("A")))])()`);
    ok(r[0].code === code0 && r[1].code === "forked", `a pinned device meeting ${what} is refused (${code0}) and the account is then forked here`, r);
    await reset(); await putBack();
  }

  // ---- an entry a newer client wrote (an op this version doesn't know, signed by a device of the account): update, never
  // damaged or forked. The pin stays, and the device loads again once the chain is one it knows
  {
    const r = await P.ev(`(async () => {
      const E = e2eCore(), acct = await idOf("A");
      const chain = await (await fetch("/api/sync/v1/e2e/chain?from=0")).json(), ctx = { aud: chain.aud, account: chain.account };
      await K.DeviceKeys.load(acct);
      const state = await E.replayFrom(chain.entries.map((e) => new TextEncoder().encode(e)), ctx);
      const rec = await deviceOf(acct), sign = await asKey(rec.signRaw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", rec.sign.privateKey, m)));
      const next = new TextDecoder().decode(await E.sealEntry(E.deviceSigner(rec.id, sign), E.nextBody(state, ctx, "promote", { level: 1 }), sign));
      const forged = JSON.stringify({ ...JSON.parse(next), sig: JSON.parse(chain.entries[0]).sig });
      const pin = JSON.stringify(await pinOf(acct));
      const newer = await code(async () => K.DeviceKeys.load(acct, transport("A", { serve: (es) => [...es, next] })));
      const same = JSON.stringify(await pinOf(acct)) === pin;
      const unsigned = await code(async () => K.DeviceKeys.load(acct, transport("A", { serve: (es) => [...es, forged] })));
      return { newer, same, unsigned, forked: !!(await pinOf(acct))?.forked, again: await code(async () => (await K.DeviceKeys.load(acct)).device.id === rec.id) };
    })()`);
    ok(r.newer.code === "unsupported_op" && r.same && !r.forked && r.again.ok === true, "an entry a newer client wrote: unsupported_op, the pin unmoved, nothing marked forked, and the device still loads the chain it knows", r);
    ok(r.unsigned.code === "bad_signature", "the same entry with no device's signature isn't taken for a newer client's", r.unsigned);
  }

  // ---- the recovery code typed to check it: against the key chain, nothing of it sent or kept
  {
    const r = await P.ev(`(async () => {
      const id = await idOf("A"), good = ${J(made.code)}, flat = good.replace(/-/g, ""), sent = [];
      const real = transport("A"), f = { dark: null }, t = async (m, path, body) => { sent.push(m + " " + path + " " + (JSON.stringify(body) ?? "")); return transport("A", f)(m, path, body); };
      const aged = (at) => idb((d) => { const q = d.get(id); q.onsuccess = () => { const v = { ...q.result, savedAt: at }; if (at === null) delete v.savedAt; d.put(v, id); }; });
      await aged(null);
      const k = (window.stale = await K.DeviceKeys.load(id, t)), unknown = [k.recoverySaved, k.recoveryCheckedAt];
      await aged(1000);
      const k1 = await K.DeviceKeys.load(id, t), old = k1.recoveryCheckedAt;
      sent.length = 0;
      const swap = (i) => flat.slice(0, i) + (flat[i] === "a" ? "b" : "a") + flat.slice(i + 1);
      const wrong = [];
      for (const x of ["", good.slice(0, 4), good.slice(-4), flat.slice(0, 51), flat + "a", swap(0), swap(30), swap(50)]) wrong.push(await k1.checkCode(x));
      const still = [k1.recoveryCheckedAt, (await deviceOf(id)).savedAt];
      f.dark = () => true;
      const dark = await code(() => k1.checkCode(good));
      const unread = k1.recoveryCheckedAt;
      f.dark = null;
      const t0 = Date.now(), right = [await k1.checkCode(good), await k1.checkCode("  " + good.toUpperCase().replace(/-/g, " ") + " ")];
      const rec = await deviceOf(id);
      return { unknown, old, wrong, still, dark, unread, right, now: [k1.recoveryCheckedAt >= t0, rec.savedAt === k1.recoveryCheckedAt], keys: Object.keys(rec).sort().join(), alone: k1.alone,
        sent: sent.filter((x) => !/^GET \\/api\\/sync\\/v1\\/e2e\\/chain\\?from=\\d+ $/.test(x)), leak: [...sent, JSON.stringify(rec)].some((x) => x.toLowerCase().replace(/[^a-z2-7]/g, "").includes(flat.slice(0, 12)) || x.includes(flat.slice(-8))) };
    })()`);
    ok(r.unknown[0] === true && r.unknown[1] === null && r.old === 1000, "a code saved before its time was kept: saved, when isn't known; otherwise when it was last seen", r);
    ok(r.wrong.every((x) => x === "wrong") && r.still.every((x) => x === 1000), "a code with a character wrong, too short, too long, or only a part of it, isn't the code, and changes nothing", r);
    ok(r.dark.ok === undefined && r.unread === 1000, "the key chain can't be read: no answer, and nothing changed", r);
    ok(r.right.join() === "ok,ok" && r.now.every(Boolean), "the code as shown, and in capitals with spaces: it is, and when is kept", r);
    ok(r.sent.length === 0 && r.leak === false && r.keys === "created,id,kem,kemRaw,recoveryShown,savedAt,savedCode,sign,signRaw", "checking it only reads the key chain: nothing of the code is sent, and only its public key and the time are kept", r);
    ok(r.alone === true, "no other browser can open the account's files here", r.alone);
  }

  // ---- T4: another object moves the stored pin forward; this object's refresh meets the older chain: refused, and the
  // stored pin stays where it is (a refresh replays from the stored pin, never from its own memory)
  {
    const r = await P.ev(`(async () => {
      const E = e2eCore();
      const old = { serve: null };
      const k1 = await K.DeviceKeys.load(await idOf("A"), transport("A", { serve: (entries) => (old.serve ? old.serve(entries) : entries) }));
      // (a real next entry from the page: the recovery key replaced, signed by this device, the new key countersigning
      // and proving its X25519 half; its package, the epoch's secret wrapped to the new key, read with the recovery code)
      const chain = await (await fetch("/api/sync/v1/e2e/chain?from=0")).json();
      const ctx = { aud: chain.aud, account: chain.account };
      const state = await E.replayFrom(chain.entries.map((e) => new TextEncoder().encode(e)), ctx);
      const rk = await E.recoveryKeys(E.seedOfCode(${J(made.code)}), ctx.account, ctx.aud);
      const rw = await (await fetch("/api/sync/v1/e2e/wrapper?kind=recovery&code=stays")).json();
      const { S } = await E.openWrapper({ hpke, state, ctx, bytes: new TextEncoder().encode(rw.wrapper), me: { kind: "recovery", id: ctx.account, recipient: rk.kem }, seen: () => false });
      const rk2 = await E.recoveryKeys(E.newRecoverySeed(), ctx.account, ctx.aud);
      const draft = E.nextBody(state, ctx, "replace-recovery", { recovery: { sign: b64(rk2.sign.raw), kem: b64(rk2.kem.publicRaw) }, pop: null });
      const pre = await E.preEntryHash(draft);
      const ch = await E.challenge(hpke, rk2.kem.publicRaw, pre);
      const mac = await E.respond(hpke, rk2.kem, ch.enc, pre);
      const view = await k1.chain();
      const signer = await asKey(view.signerAt(view.head, k1.device.id), k1.device.sign);
      const bytes = await E.sealEntry(E.deviceSigner(k1.device.id, signer), { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, signer, { recovery: rk2.sign });
      const next = (await E.applyChainEntry(state, bytes, ctx)).state;
      const w = await E.wrapEpoch({ hpke, state: next, ctx, sender: { id: k1.device.id, sign: signer }, recipient: { kind: "recovery", id: ctx.account }, n: 0, S });
      const posted = (await fetch("/api/sync/v1/e2e/chain", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entry: new TextDecoder().decode(bytes), keyring: null, wrappers: [new TextDecoder().decode(w)] }) })).status;
      // (another object loads the longer chain: the stored pin moves to seq 1)
      const k2 = await K.DeviceKeys.load(await idOf("A"));
      const moved = await pinOf(${acct});
      const k2head = (await k2.chain()).head;
      // (the code replaced by another object: this one hasn't read the chain since, and takes the old one for the account's)
      // (…nor one opened since: it doesn't say that none was saved, nor does one that never heard of either take the first for a stranger's)
      const { sign: codeNow } = (await k2.chain()) && { sign: next.recovery.signKey }, was = await deviceOf(ctx.account), put = (r) => idb((d) => d.put(r, ctx.account));
      const as = async (more) => { const { savedCode, savedAt, ...r } = was; await put({ ...r, recoveryShown: false, ...more }); const k = await K.DeviceKeys.load(ctx.account); return [k.recoveryUnconfirmed, k.recoverySaved, await k.checkCode(${J(made.code)}), k.recoverySaved]; };
      const elsewhere = { first: await as({ newCode: state.recovery.signKey }), mine: await as({ newCode: codeNow }), earlier: await as({}) };
      await put({ ...was, recoveryShown: true, savedCode: state.recovery.signKey, savedAt: 1000 });
      const savedBefore = await K.DeviceKeys.load(ctx.account).then((k) => [k.recoverySaved, k.recoveryCheckedAt]);
      const alone = (...others) => Object.getOwnPropertyDescriptor(K.DeviceKeys.prototype, "alone").get.call({ rec: { id: "me" }, state: { devices: new Map([{ id: "me", kind: "browser", removed: null }, ...others].map((d) => [d.id, d])) } });
      const only = [alone(), alone({ id: "b", kind: "browser", removed: 3 }), alone({ id: "c", kind: "cli", removed: null }), alone({ id: "b", kind: "browser", removed: null })];
      await put({ ...was, savedCode: codeNow });
      const reloaded = await K.DeviceKeys.load(ctx.account), replacedHere = [reloaded.recoverySaved, await reloaded.checkCode(${J(made.code)}), await reloaded.checkCode(E.showCode(E.codeOfSeed(E.newRecoverySeed())))];
      await put(was);
      const before = stale.recoverySaved, is = await stale.checkCode(${J(made.code)}), old2 = { before, is, after: stale.recoverySaved, at: stale.recoveryCheckedAt };
      // (k1, still at seq 0 in memory, is now served the chain as it was: just genesis)
      old.serve = (entries) => entries.slice(0, 1);
      const refresh = await code(async () => k1.chain(true));
      const after = await pinOf(${acct});
      return { posted, k2: k2head === next.head, moved: moved.seq, refresh, after: after.seq, old: old2, elsewhere, replacedHere, savedBefore, only };
    })()`);
    ok(r.posted === 201 && r.k2 && r.moved === 1 && r.refresh.code === "chain_fork" && r.after === 1,
      "another object pins seq 1; this object's refresh, served the older chain, is refused (chain_fork) and the stored pin stays at 1", r);
    const old = r.old;
    ok(old.before === true && old.is === "old" && old.after === false && old.at === null, "a code replaced elsewhere since: the chain is read again first, and the old code is said to be old", old);
    ok(J(r.elsewhere.first) === J([false, false, "old", false]), "the code that nobody here saved, replaced elsewhere since: whether the new one was saved isn't known, and the first is an older one", r.elsewhere);
    ok([r.elsewhere.mine, r.elsewhere.earlier].every((x) => x[0] === true && x[1] === false), "…while the account's code is the one made here, and nobody saved it: said so", r.elsewhere);
    ok(J(r.savedBefore) === J([false, null]), "a code saved here and replaced elsewhere since: neither saved, nor when", r.savedBefore);
    ok(J(r.only) === J([true, true, true, false]), "another browser can open the files: not one that was removed, nor a device that isn't a browser", r.only);
    ok(J(r.replacedHere) === J([true, "old", "wrong"]), "a code replaced here, and the page opened again: the first is an older one, and any other isn't one of the account's", r.replacedHere);
  }

  // ---- another tab pins a newer entry while this load's (older) chain answer is on its way: a race, not a rollback
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const k = await K.DeviceKeys.load(await idOf("A")), far = await pinOf(${acct}), near = { ...far, seq: 0, hash: ${J(made.head)} };
      await idb((d, p) => p.put(near, ${acct}));
      const t = async (method, path, body) => {
        const res = await transport("A")(method, path, body);
        if (method !== "GET" || !path.includes("/e2e/chain")) return res;
        const older = { ...res, json: asServed(res.json, res.json.entries.slice(0, 1)) };
        await idb((d, p) => p.put(far, ${acct}));
        return older;
      };
      const got = await code(async () => (await K.DeviceKeys.load(await idOf("A"), t)).device.id === k.device.id);
      const after = await pinOf(${acct});
      return { far: far.seq, got, seq: after.seq, forked: !!after.forked, again: await code(async () => (await K.DeviceKeys.load(await idOf("A"))).device.id === k.device.id) };
    })()`);
    ok(r.far === 1 && r.got.ok === true && r.seq === 1 && !r.forked && r.again.ok === true,
      "a load whose chain answer is older than the pin another tab just wrote isn't a rollback: nothing is marked forked, and the newer pin stays", r);
  }

  // ---- a refresh answered for another account: refused, and the pin neither moves nor is marked forked
  {
    await reset(); await putBack();
    const r = await P.ev(`(async () => {
      const f = { other: false };
      const base = transport("A");
      const t = async (method, path, body) => {
        const res = await base(method, path, body);
        return f.other && method === "GET" && path.includes("/e2e/chain") ? { ...res, json: { ...res.json, account: "abcdefghijklmnopqrstuvwxya" } } : res;
      };
      const k1 = await K.DeviceKeys.load(await idOf("A"), t);
      const before = await pinOf(${acct});
      f.other = true;
      const refresh = await code(async () => k1.chain(true));
      const after = await pinOf(${acct});
      f.other = false;
      const again = await code(async () => (await k1.chain(true)).head);
      return { refresh, same: JSON.stringify(before) === JSON.stringify(after), forked: !!after?.forked, again };
    })()`);
    ok(r.refresh.code === "server" && r.same && !r.forked && typeof r.again.ok === "string",
      "a refresh answered for another account is refused, the pin unmoved and not marked forked; answered for its own again, the refresh works", r);
  }

  // ---- a page that goes before the person confirms: after a reload the device loads unconfirmed
  {
    const acct1 = await P.ev(`(async () => (await K.DeviceKeys.create("kiosk", await idOf("UNSAVED"), transport("UNSAVED"))).keys.account)()`);
    await load();
    const r = await P.ev(`(async () => { const k = await K.DeviceKeys.load(await idOf("UNSAVED"), transport("UNSAVED")); const d = await deviceOf(k.account); return { unconfirmed: k.recoveryUnconfirmed, stored: d?.recoveryShown, of: d?.newCode === k.state.recovery.signKey }; })()`);
    ok(r.of && typeof acct1 === "string" && r.unconfirmed === true && r.stored === false, "genesis whose page went before the person confirmed: after a reload the device loads unconfirmed (its code may never have been saved)", r);
  }
  // ---- a confirm for a device reset meanwhile writes nothing
  {
    const r = await P.ev(`(async () => {
      const made = await K.DeviceKeys.create("kiosk", await idOf("RESETFIRST"), transport("RESETFIRST"));
      await K.resetDevice(made.keys.account);
      await made.confirm();
      return { left: (await deviceOf(made.keys.account)) ?? null };
    })()`);
    ok(r.left === null, "a confirm for a device reset since it was made writes nothing (no record comes back)", r);
  }

  // ---- H1: genesis whose append fails or whose answer is lost
  {
    // (its answer lost after it applied: the chain says so, and genesis finishes, its recovery code returned)
    const lost = await P.ev(`code(async () => { const { keys, recoveryCode, confirm } = await K.DeviceKeys.create("tablet", await idOf("LOST"), transport("LOST", { lose: true })); const u = keys.recoveryUnconfirmed; await confirm(); return { code: recoveryCode.length, unconfirmed: u, confirmed: !keys.recoveryUnconfirmed, again: !!(await K.DeviceKeys.load(await idOf("LOST"), transport("LOST"))), e0: !!(await keys.epochKeys(0)) }; })`);
    ok(lost.ok?.code === 64 && lost.ok.unconfirmed === true && lost.ok.confirmed && lost.ok.again && lost.ok.e0, "genesis whose append's answer is lost after it applied finishes: the recovery code is returned, the device loads", lost);
    // (refused before it applied, definitely (a 4xx): no device is left behind, and trying again works)
    const refused = await P.ev(`(async () => {
      const first = await code(async () => K.DeviceKeys.create("phone", await idOf("REFUSED"), transport("REFUSED", { refuse: 409 })));
      const left = await K.DeviceKeys.load(await idOf("REFUSED"), transport("REFUSED"));
      const retry = await code(async () => (await K.DeviceKeys.create("phone", await idOf("REFUSED"), transport("REFUSED"))).recoveryCode.length);
      return { first, left: left === null, retry };
    })()`);
    ok(refused.first.code === "server" && refused.left && refused.retry.ok === 64, "genesis whose append is refused (409) before it applies leaves no device behind, and trying again succeeds", refused);
    // (another device's genesis first after this one's append failed, a real one that verifies: this device goes, no
    // recovery code, try again. A first entry that doesn't verify proves nothing: the device stays, unconfirmed)
    const other = await P.ev(`(async () => {
      const E = e2eCore();
      const c = await (await fetch("/api/sync/v1/e2e/chain?from=0", { headers: { "x-test-as": "OTHER" } })).json();
      const acct = c.account, ctx = { aud: c.aud, account: c.account };
      const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
      const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
      const signer = await asKey(raw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, m)));
      const rk = await E.recoveryKeys(E.newRecoverySeed(), acct, ctx.aud);
      // (the device's own X25519 public key: any fresh one, here another recovery key's)
      const dk = await E.recoveryKeys(E.newRecoverySeed(), acct, ctx.aud);
      const id = ${J(made.id)};
      const body = E.nextBody(null, ctx, "genesis", { device: { id, name: "another", kind: "browser", sign: b64(raw), kem: b64(dk.kem.publicRaw) }, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch: { n: 0, suite: 1, commit: await E.epochCommit(E.newEpochSecret(), acct, 0), keyring: null } });
      const genesis = new TextDecoder().decode(await E.sealEntry(E.deviceSigner(id, signer), body, signer, { recovery: rk.sign }));
      const valid = !!(await E.applyChainEntry(null, new TextEncoder().encode(genesis), ctx));
      const tryWith = async (otherAfter) => { try { return { ok: (await K.DeviceKeys.create("laptop", await idOf("OTHER"), transport("OTHER", { refuse: 503, otherAfter }))).recoveryCode }; } catch (e) { return { code: e.code, message: e.message }; } };
      const first = await tryWith(genesis);
      const left = !!(await deviceOf(acct)) || (await triesOf(acct)) > 0;
      const out = { valid, first, left, bad: [] };
      // (unverifiable: a bare synthetic one, and the real one with its signature changed)
      const g = JSON.parse(genesis), sig = g.sig ?? null;
      const tampered = sig ? JSON.stringify({ ...g, sig: (sig[0] === "A" ? "B" : "A") + sig.slice(1) }) : genesis.replace("another", "anothex");
      for (const bad of [JSON.stringify({ body: { op: "genesis", from: "another device" } }), tampered]) {
        const r = await tryWith(bad);
        out.bad.push({ r, device: !!(await deviceOf(acct)), kept: await triesOf(acct) });
      }
      return out;
    })()`);
    ok(other.valid && other.first.code === "server" && /try again/.test(other.first.message) && !other.first.ok && other.left === false, "genesis that finds another device's genesis first, one that verifies (its own append failed), forgets this device, returns no recovery code, and says to try again", other);
    ok(other.bad.length === 2 && other.bad.every((b, i) => b.r.code === "server" && /try again/.test(b.r.message) && !b.device && b.kept === i + 1),
      "genesis that finds a first entry that doesn't verify (synthetic, or a real one with its signature changed) keeps its keys: it proves nothing", other.bad);
    // (a chain made up from the entry this browser sent: its device by the same id and its real X25519 key, under another
    // signing key, and an epoch begun after it, sealed to it. It isn't this browser's device, whatever its id)
    const madeUp = await P.ev(`(async () => {
      const E = e2eCore(), acct = await idOf("MADEUP"), text = (b) => new TextDecoder().decode(b);
      const signer = async () => { const k = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]), raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey)); return { raw, sign: await asKey(raw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", k.privateKey, m))) }; };
      let entries = null, wrapper = null, theirs = null;
      const make = async (sent, ctx) => {
        const device = JSON.parse(sent).body.device, one = await signer(), two = await signer(), S = E.newEpochSecret();
        const [rk, rk2, dk] = await Promise.all([1, 2, 3].map(() => E.recoveryKeys(E.newRecoverySeed(), acct, ctx.aud))), pub = (k) => ({ sign: b64(k.sign.raw), kem: b64(k.kem.publicRaw) });
        const S0 = E.newEpochSecret(), g = await E.sealEntry(E.deviceSigner(device.id, one.sign), E.nextBody(null, ctx, "genesis", { device: { ...device, sign: b64(one.raw) }, recovery: pub(rk), epoch: { n: 0, suite: 1, commit: await E.epochCommit(S0, acct, 0), keyring: null } }), one.sign, { recovery: rk.sign });
        const at0 = (await E.applyChainEntry(null, g, ctx)).state, id2 = ${J(made.id)};
        const ring = await E.sealKeyring({ S, account: acct, meta: { epoch: 1, generation: at0.generation, suite: 1, prev: at0.head, prev_ring: "" }, secret: S0 });
        const e = await E.sealEntry(E.recoverySigner(acct, rk.sign), E.nextBody(at0, ctx, "recover", { device: { id: id2, name: "another", kind: "browser", sign: b64(two.raw), kem: b64(dk.kem.publicRaw) }, recovery: pub(rk2), epoch: { n: 1, suite: 1, commit: await E.epochCommit(S, acct, 1), keyring: { hash: ring.hash } } }), rk.sign, { device: two.sign, recovery: rk2.sign });
        const at1 = (await E.applyChainEntry(at0, e, ctx)).state;
        wrapper = text(await E.wrapEpoch({ hpke, state: at1, ctx, sender: { id: id2, sign: two.sign }, recipient: { kind: "device", id: device.id }, n: 1, S }));
        entries = [text(g), text(e)]; theirs = b64(S);
      };
      const real = transport("MADEUP"), t = async (method, path, body) => {
        if (method === "POST" && path.endsWith("/e2e/chain")) { await make(body.entry, { account: acct, aud: (await real("GET", "/api/sync/v1/e2e/chain?from=0")).json.aud }); return { status: 502, json: {} }; }
        if (path.includes("/e2e/wrapper")) return { status: 200, json: { wrapper } };
        const r = await real(method, path, body);
        return entries && path.includes("/e2e/chain") ? { status: 200, json: asServed(r.json, entries) } : r;
      };
      const r = await code(async () => { const { keys } = await K.DeviceKeys.create("laptop", acct, t), v = await keys.chain(true); return { epoch: v.currentEpoch, reads: !!(await keys.epochKeys(v.currentEpoch)) }; });
      const out = { made: entries?.length, r, device: !!(await deviceOf(acct)), pin: (await pinOf(acct)) ?? null };
      return { ...out, again: await code(async () => (await K.DeviceKeys.create("laptop", acct, real)).recoveryCode.length) };
    })()`);
    ok(madeUp.made === 2 && madeUp.r.code === "server" && !madeUp.device && madeUp.pin === null, "genesis answered with a chain that has this browser's device id under another signing key: that isn't its device, and nothing of that chain is taken", madeUp);
    ok(madeUp.again.ok === 64, "and tried again, the account's own is begun", madeUp.again);
    // (a 5xx with no entry, twice: the append may still land, so its keys stay; there is no device yet, and it can be tried
    // again, which ends the first)
    const late = await P.ev(`(async () => {
      const acct = (await (await fetch("/api/sync/v1/e2e/chain?from=0", { headers: { "x-test-as": "LATE" } })).json()).account;
      const first = await code(async () => K.DeviceKeys.create("tv", await idOf("LATE"), transport("LATE", { refuse: 503 })));
      const kept = await triesOf(acct), between = [await K.DeviceKeys.load(await idOf("LATE"), transport("LATE")), await K.DeviceKeys.standing(await idOf("LATE"), transport("LATE"))];
      const again = await code(async () => (await K.DeviceKeys.create("tv", await idOf("LATE"), transport("LATE"))).recoveryCode.length);
      return { first, kept, between, again, left: await triesOf(acct), loads: !!(await K.DeviceKeys.load(await idOf("LATE"), transport("LATE"))) };
    })()`);
    ok(late.first.code === "server" && late.kept === 1 && J(late.between) === J([null, "none"]), "genesis answered 503 with no entry yet (read twice) keeps its keys, as it may still be stored; until then this is an account without a chain", late);
    ok(late.again.ok === 64 && late.left === 0 && late.loads, "and tried again, it is begun, and the first one's keys go", late);
    // (its answer lost and the chain then unreadable: the device stays, marked as not having shown its recovery code)
    const dark = await P.ev(`(async () => {
      let posted = false;
      const first = await code(async () => K.DeviceKeys.create("desk", await idOf("DARK"), transport("DARK", { lose: true, dark: () => { const was = posted; posted = true; return was; } })));
      const k = await K.DeviceKeys.load(await idOf("DARK"), transport("DARK"));
      return { first, unconfirmed: k?.recoveryUnconfirmed ?? null };
    })()`);
    ok(dark.first.code === "server" && dark.unconfirmed === true, "genesis whose answer is lost and whose chain can't then be read keeps its keys: the device loads, saying its recovery code may never have been shown", dark);
  }

  // ---- N3: only the current epoch's raw secret is kept, in a private field
  {
    const r = await P.ev(`(async () => { const k = await K.DeviceKeys.load(await idOf("LOST"), transport("LOST")); await k.epochKeys(0); return Object.keys(k).sort(); })()`);
    ok(!r.some((x) => /secret|current|derived|seen/i.test(x)), `no epoch secret or key cache is an ordinary property of the object (${J(r)})`);
  }
  // ---- the browser floor (e2e/floor.ts) runs before a device's first keys: with one primitive giving a wrong answer
  // (HMAC here), turning encryption on is refused, nothing is stored and nothing is appended; the
  // same page then turns it on for the same account once the primitive is right (the next row)
  {
    const r = await P.ev(`(async () => {
      const f = {}, acct = await idOf("ZOK"), S = crypto.subtle;
      S.sign = async (...a) => { const out = await SubtleCrypto.prototype.sign.apply(S, a); if (a[0] === "HMAC" || a[0]?.name === "HMAC") new Uint8Array(out)[0] ^= 1; return out; };
      let code = null, message = null;
      try { await K.DeviceKeys.create("z", acct, transport("ZOK", f)); } catch (e) { code = e.code; message = e.message; } finally { delete S.sign; }
      return { code, message, posted: f.posted === true, device: (await deviceOf(acct)) ?? null, pin: (await pinOf(acct)) ?? null };
    })()`);
    ok(r.code === "no_crypto" && /update it/.test(r.message), "a browser below the floor: turning encryption on is refused, with what to do", r);
    ok(!r.posted && r.device === null && r.pin === null, "... and nothing was stored here or appended to the chain", r);
  }
  // (each of the floor's tests by itself: refused under its name, nothing appended, nothing left in this browser)
  {
    const r = await P.ev(`(async () => {
      const acct = await idOf("ZOK"), S = crypto.subtle, out = {};
      const flip = (method, alg) => { S[method] = async (...a) => { const out = await SubtleCrypto.prototype[method].apply(S, a); if ((a[0]?.name ?? a[0]) !== alg) return out; if (typeof out === "boolean") return false; new Uint8Array(out)[0] ^= 1; return out; }; return () => { delete S[method]; }; };
      const lose = (alg) => { const real = IDBObjectStore.prototype.get, result = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "result");
        IDBObjectStore.prototype.get = function (k) { const r = real.call(this, k); Object.defineProperty(r, "result", { get() { const v = result.get.call(r); return v?.privateKey?.algorithm.name === alg ? null : v; } }); return r; };
        return () => { IDBObjectStore.prototype.get = real; }; };
      const cases = { x25519: () => flip("deriveBits", "X25519"), ed25519: () => flip("verify", "Ed25519"), hkdf: () => flip("deriveBits", "HKDF"), hmac: () => flip("sign", "HMAC"), aesGcm: () => flip("encrypt", "AES-GCM"), ed25519Stored: () => lose("Ed25519"), x25519Stored: () => lose("X25519") };
      const waiting = () => new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").count(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; });
      const before = await waiting();
      for (const [name, begin] of Object.entries(cases)) {
        let posts = 0, got = null;
        const t = transport("ZOK"), end = begin();
        try { await K.DeviceKeys.create("z", acct, (m, ...a) => { if (m !== "GET") posts++; return t(m, ...a); }); } catch (e) { got = { code: e.code, tests: e.tests }; } finally { end(); }
        out[name] = { ...got, posts, device: (await deviceOf(acct)) ?? null, pending: (await waiting()) - before, left: (await indexedDB.databases()).filter((d) => d.name.startsWith("sagebrush-e2e-try")).length };
      }
      return out;
    })()`);
    for (const [name, v] of Object.entries(r)) ok(v.code === "no_crypto" && J(v.tests) === J([name]) && v.posts === 0 && v.device === null && v.pending === 0 && v.left === 0, `turning encryption on in a browser that fails ${name}: refused under that name, nothing sent, nothing kept`, v);
  }
  // ---- the recovery seed is zeroed once its keys and code are made, on success and on a failed genesis (and the epoch
  // secret too, when genesis fails): every 32-byte buffer the CSPRNG filled during create is watched
  {
    const r = await P.ev(`(async () => {
      const E = e2eCore(), orig = crypto.getRandomValues.bind(crypto), seen = [];
      crypto.getRandomValues = (a) => { const out = orig(a); if (a.length === 32) seen.push({ a, copy: Uint8Array.from(a) }); return out; };
      const zero = (a) => a.every((x) => x === 0);
      try {
        const made = await K.DeviceKeys.create("z", await idOf("ZOK"), transport("ZOK"));
        const flat = made.recoveryCode.replace(/-/g, "");
        const seed = seen.find((x) => E.codeOfSeed(x.copy) === flat);
        const ok = { found: !!seed, zeroed: seed ? zero(seed.a) : null };
        seen.length = 0;
        let code = null; try { await K.DeviceKeys.create("z", await idOf("ZFAIL"), transport("ZFAIL", { refuse: 400 })); } catch (e) { code = e.code; }
        const fail = { code, n: seen.length, allZero: seen.length >= 2 && seen.every((x) => zero(x.a) && !zero(x.copy)) };
        return { ok, fail };
      } finally { crypto.getRandomValues = orig; }
    })()`);
    ok(r.ok.found && r.ok.zeroed === true, "genesis: the recovery seed's buffer is zeroed once its keys and code are made (the code is still returned)", r.ok);
    ok(r.fail.code === "server" && r.fail.allZero, "a failed genesis: the recovery seed and the epoch secret are both zeroed", r.fail);
  }
  ok(requests > 0, `(the page's requests went to the server: ${requests})`);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.close();
  await mf.dispose();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
