// ci: web-sync.13 order=41 chrome
// This device's keys of storage volumes (web/workspace/e2e/volume-keys.ts; the Cloud drive's interfaces, §7), in headless
// Chromium with real WebCrypto and IndexedDB, against the sync server's key chain and volume key rows in Miniflare:
//   - a key stored and opened, over a reload; the epoch it is opened for is the verified chain's;
//   - an epoch that ended: the key still opens where the volume was opened before, said not to be current, and is stored
//     again; refused in a browser that has never opened it;
//   - a chain that moves between this device's read and the server's check: read again;
//   - the next keys of a volume, one for each epoch in which one is made, as the server keeps them;
//   - a removal by a second browser, with a volume's key or without it;
//   - an answer that never comes, and this browser's record of the keys held by another tab: a removal goes on without what
//     isn't ready, a try to finish it, or a new recovery code, ends, what comes later changes nothing, and the next try finishes it;
//   - what isn't an answer, a refused PUT and an unreadable epoch: each an error, none of them an empty volume.
//   CHROME=google-chrome node web/cloud/sync/test-volume-keys-page.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dispatch } from "../../miniflare-dispatch.mjs";
import { migrate } from "./test-harness.mjs";
import { browser } from "../../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const J = JSON.stringify;

const SITE = "https://sagebrush.test";
const A = "9a6e0000-0002-4e2e-8e2e-e2e2e2e2e202";
const script = execFileSync("bun", ["build", join(here, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } }, DRIVE_LIMIT: { namespace_id: "6" + id, simple: { limit: 1_000_000, period: 60 } }, DRIVE_HOST_LIMIT: { namespace_id: "5" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET", "CLOUD_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4331"),
    durableObjects: { SYNC_VOLUME: { className: "SyncVolume", useSQLite: true }, SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { CLOUD_VOLUMES: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64), SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: A, SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000", /* (keys are taken for the copies of computers that this account has) */ DRIVE_STORE: "-", DRIVE_STORE_URL: "https://store.test", DRIVE_STORE_ADMIN: "-", DRIVE_ACCOUNTS: "*" },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
await migrate(db);
const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const session = (await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: A }) })).headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
ok((await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: session, origin: SITE, "content-type": "application/json" }, body: "{}" })).status === 200, "(sync on)");

const dir = mkdtempSync(join(tmpdir(), "sb-volume-keys-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as K from ${J(join(here, "../../workspace", "e2e", "device-keys.ts"))};`,
  `export { CARRIED, openAll, sealAgain, VolumeKeys } from ${J(join(here, "../../workspace", "e2e", "volume-keys.ts"))};`,
  `export { firstSeen } from ${J(join(here, "../../workspace", "e2e", "volume-seen.ts"))};`,
  `export { e2eAccountOf } from ${J(join(here, "../../workspace", "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "../../sync-protocol/protocol.ts"))};`,
  `export { e2eCore } from ${J(join(here, "../../workspace", "e2e", "core-ready.ts"))};`,
  `export { hpke } from ${J(join(here, "../../workspace", "e2e", "hpke.ts"))};`,
  `export { asKey } from ${J(join(here, "../../workspace", "fleet", "core", "ed25519.mjs"))};`,
  `export { b64, newId } from ${J(join(here, "../../workspace", "fleet", "core", "bytes.mjs"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.why ?? e?.code ?? String(e?.message ?? e) }; } };
window.deviceOf = (acct) => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("devices").objectStore("devices").get(acct); q.onsuccess = () => { r.result.close(); res(q.result); }; q.onerror = () => rej(q.error); }; });
window.api = async (method, path, body) => { const r = await fetch(path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
// (a provisioned machine added by THIS browser's device, as the add at Start or the card would make it: the machine's
//  keys made here, its PoP answered, the add signed by the device's own non-extractable key and countersigned)
window.addMachine = async (acct, name, provisioned) => {
  const E = e2eCore(), enc = new TextEncoder(), dec = new TextDecoder();
  const c = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json;
  const ctx = { aud: c.aud, account: c.account };
  const state = await E.replayFrom(c.entries.map((x) => enc.encode(x)), ctx, { pin: null });
  const rec = await deviceOf(acct);
  const g = await asKey(rec.signRaw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", rec.sign.privateKey, m)));
  const mp = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]);
  const mRaw = new Uint8Array(await crypto.subtle.exportKey("raw", mp.publicKey));
  const ms = await asKey(mRaw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", mp.privateKey, m)));
  const kp = await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
  const kRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const id = newId();
  const draft = E.nextBody(state, ctx, "add", { device: { id, name, kind: "provisioned", sign: b64(mRaw), kem: b64(kRaw) }, pop: null, provisioned });
  const pre = await E.preEntryHash(draft);
  const ch = await E.challenge(hpke, kRaw, pre);
  const mac = await E.respond(hpke, { publicRaw: kRaw, privateKey: kp.privateKey }, ch.enc, pre);
  const ent = await E.sealEntry(E.deviceSigner(rec.id, g), { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, g, { device: ms });
  const next = (await E.applyChainEntry(state, ent, ctx)).state;
  const w = (await api("GET", "/api/sync/v1/e2e/wrapper?kind=device&id=" + rec.id)).json.wrapper;
  const { S, n } = await E.openWrapper({ hpke, state, ctx, bytes: enc.encode(w), me: { kind: "device", id: rec.id, recipient: { publicRaw: rec.kemRaw, privateKey: rec.kem.privateKey } }, seen: () => false });
  const wrapper = dec.decode(await E.wrapEpoch({ hpke, state: next, ctx, sender: { id: rec.id, sign: g }, recipient: { kind: "device", id }, n, S }));
  const r = await api("POST", "/api/sync/v1/e2e/chain", { entry: dec.decode(ent), keyring: null, wrappers: [wrapper] });
  if (r.status !== 201) throw new Error("add refused " + r.status + " " + JSON.stringify(r.json));
  return id;
};
window.ready = true;</script>`;
let waits = 0;
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const ask = () => at(u.pathname + u.search, { method: req.method, headers: { cookie: session, origin: SITE, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  let r = await ask();
  // (this test changes the key chain more often than the server lets an account in a minute: a refused change made nothing,
  //  and is sent again until it is let through)
  for (let i = 0; i < 40 && r.status === 429 && req.method === "POST" && u.pathname === "/api/sync/v1/e2e/chain"; i++) {
    waits++;
    await r.arrayBuffer();
    await new Promise((x) => setTimeout(x, 1500));
    r = await ask();
  }
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: ORIGIN + "/" });
  await P.until(`window.ready === true`, 15000);

  // ---- this browser's device, machines to remove later (each removal starts an epoch), and the account's volumes
  const volumes = await mf.getDurableObjectNamespace("SYNC_VOLUME", "on"), owner = createHash("sha256").update("sagebrush-account\n" + A).digest("hex");
  const vol = (c) => c.repeat(26);
  for (const v of "abcdefghijklmnopqrstuvwxz2") {
    const r = await volumes.get(volumes.idFromName("vol:" + vol(v))).create({ vid: vol(v), owner, device: "one", sealed_meta: "m", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
    if (r.ok?.generation !== 0) ok(false, `(a volume ${v})`, r);
  }
  const runIn = (T) => (body) => T.ev(`code(async () => { ${body} })`), run = runIn(P);
  const setup = async (T = P) => runIn(T)(`
    window.acct = e2eAccountOf(await accountHash(${J(A)}));
    window.hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    window.K1 = new Uint8Array(64).fill(7); window.K2 = new Uint8Array(64).fill(9);
    window.vol = (c) => c.repeat(26);
    window.load = (t) => K.DeviceKeys.load(acct, t);
    // (the volume keys of a device loaded afresh, whose requests go through \`t\`)
    window.vk = async (t) => new VolumeKeys(await load(t), t);
    window.opened = async (v, t) => { const o = await (await vk(t)).open(vol(v)); return { mk: hex(o.mk), current: o.current }; };
    window.rowsOf = async (v) => (await api("GET", "/api/sync/v1/e2e/volume-key/" + vol(v))).json.keys.map((r) => r.recipient_id).join();
    window.spare = [];
    // (as from a page that doesn't look at the volumes' keys for it, nor send them: each stays sealed for the epoch before, and is as
    //  known here as it was)
    window.apart = async (m, p, b) => { if (m === "GET" && p.endsWith("/e2e/volume-key")) return { status: 200, json: { volumes: [] } }; if (m === "POST" && p.endsWith("/e2e/chain")) { const x = JSON.parse(b); if (x.volume_keys) x.volume_keys = []; b = JSON.stringify(x); } return K.sameOrigin(m, p, b); };
    window.newEpoch = async () => (await load(apart)).removeDevice(spare.pop());
    // (a browser that has opened no volume yet)
    window.forgetSeen = () => new Promise((ok, no) => { const r = indexedDB.deleteDatabase("sagebrush-volume-seen-v1"); r.onsuccess = () => ok(); r.onerror = () => no(r.error); });
    // (every request goes through \`f\` first, one of the key chain's too)
    window.tap = (f) => async (m, p, b) => { await f(m, p); return K.sameOrigin(m, p, b); };
    // (\`f\`, for which no time passes until \`met()\`: what a row cuts short begins with what the row is about, however slow this computer is;
    //  \`over\`: the time of what waits then is over at once)
    window.timed = async (met, f, over = false) => {
      const real = window.setTimeout, clear = window.clearTimeout, now = Date.now, at = now.call(Date), later = []; let from = null;
      window.setTimeout = (g, ms, ...a) => { if (from !== null || !(ms >= 1000)) return real(g, ms, ...a); const x = { g, ms }; later.push(x); return x; };
      window.clearTimeout = (x) => { if (typeof x !== "object" || !x) return clear(x); x.off = true; clear(x.id); };
      Date.now = () => (from === null ? at : at + now.call(Date) - from);
      const look = setInterval(() => { if (from !== null || !met()) return; from = now.call(Date); for (const x of later) if (!x.off) x.id = real(x.g, over ? 0 : x.ms); }, 5);
      try { return await f(); } finally { clearInterval(look); Date.now = now; window.setTimeout = real; window.clearTimeout = clear; }
    };
    // (\`f\` once, before the first request like that)
    window.before = (method, path, f) => { let done = false; return tap(async (m, p) => { if (!done && m === method && p.includes(path)) { done = true; await f(); } }); };
    // (\`f\` answers a request of volume keys itself, or lets it through with undefined; each is counted)
    window.via = (f) => { const t = async (m, p, b) => { if (p.includes("/volume-key/")) { t.n[m] = (t.n[m] ?? 0) + 1; const r = await f(m, p, b, t.n[m]); if (r) return r; } return K.sameOrigin(m, p, b); }; t.n = {}; return t; };
  `);
  const HEX = (n) => n.toString(16).padStart(2, "0").repeat(64), K1 = HEX(7), K2 = HEX(9);
  await setup();
  const made = await run(`const m = await K.DeviceKeys.create("laptop", acct); await m.confirm(); window.typed = m.recoveryCode;
    for (let i = 0; i < 38; i++) spare.push(await addMachine(acct, "m" + i, { reservation: "r" + i, instance: null, retire_on: null, approved: "card" }));
    return spare;`);
  ok(made.ok?.length === 38, "setup: this browser's device and thirty-eight machines", made);
  const typed = (await run(`return typed`)).ok;
  let r;

  // ---- stored, then opened
  r = await run(`return opened("a")`);
  ok(r.code === "no_row_for_epoch", "a volume with no key stored: an error, not an empty volume", r);
  r = await run(`const mk = await (await vk()).store(vol("a"), K1); return { mk: hex(mk), kept: hex(K1), again: hex(await (await vk()).store(vol("a"), K1)), open: await opened("a"), rows: await rowsOf("a") }`);
  ok(r.ok?.mk === K1 && r.ok.kept === K1 && r.ok.again === K1 && J(r.ok.open) === J({ mk: K1, current: true }) && r.ok.rows === "0", "a key stored: the volume's key, the same when stored again, and it opens as the current epoch's", r);
  const go = async () => { const n = P.loads; await P.send("Page.navigate", { url: ORIGIN + "/" }); for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((x) => setTimeout(x, 50)); await P.until(`window.ready === true`, 15000); await setup(); await run(`spare = ${J(made.ok)}`); };
  await go();
  r = await run(`return opened("a")`);
  ok(J(r.ok) === J({ mk: K1, current: true }), "and after a reload", r);
  r = await run(`const t = via(() => undefined), v = await vk(t); let why; try { await v.store(vol("a"), K2); } catch (e) { why = e.why; } return { why, put: t.n.PUT ?? 0, open: (await opened("a")).mk }`);
  ok(r.ok?.why === "other_commitment" && r.ok.put === 0 && r.ok.open === K1, "another key for it is refused here, before anything is sent", r);
  r = await run(`await forgetSeen(); return { mk: hex(await (await vk()).store(vol("a"), K2)), rows: await rowsOf("a"), open: await opened("a") }`);
  ok(r.ok?.mk === K1 && r.ok.rows === "0" && r.ok.open.mk === K1, "a browser that stores second gets the key stored first, not its own", r);

  // ---- an epoch ended
  r = await run(`await (await vk()).store(vol("b"), K1); await newEpoch(); const t = via(() => undefined), o = await opened("a", t); return { o, put: t.n.PUT ?? 0, epoch: (await (await load()).chain(true)).currentEpoch }`);
  ok(r.ok?.epoch === 1 && J(r.ok.o) === J({ mk: K1, current: false }) && r.ok.put === 0, "after a removal the key still opens, not as the current epoch's, and nothing is written", r);
  r = await run(`const o = await (await vk()).open(vol("a")); await (await vk()).store(vol("a"), o.mk); return { rows: await rowsOf("a"), o: await opened("a") }`);
  ok(r.ok?.rows === "0,1" && J(r.ok.o) === J({ mk: K1, current: true }), "stored again: sealed for the new epoch too, and current", r);
  r = await run(`await newEpoch(); return [await opened("b"), await opened("a")]`);
  ok(J(r.ok) === J([{ mk: K1, current: false }, { mk: K1, current: false }]), "one last sealed two epochs ago opens too", r);
  r = await run(`await forgetSeen(); let why; try { await opened("a"); } catch (e) { why = e.why; } await (await vk()).store(vol("c"), K1); return { why, other: await opened("c") }`);
  ok(r.ok?.why === "older_epoch_unseen" && r.ok.other.current, "a browser that has never opened the volume refuses a key of an epoch that is over; a volume sealed for this one opens", r);
  // (by the person's word, to look and copy: nothing is stored or kept, so it goes on refusing; and openAll with its leave)
  r = await run(`const t = via(() => undefined), v = await vk(t), mk = hex((await v.openOlder(vol("a"))).mk), why = [], d = await load();
    for (const f of [() => opened("a"), () => v.openOlder(vol("c")), () => v.openOlder(vol("q")), () => openAll(d)]) try { await f(); why.push("opened"); } catch (e) { why.push(e.why ?? e.code); }
    await openAll(d, undefined, true);
    return { mk, why, put: t.n.PUT ?? 0, rows: await rowsOf("a") }`);
  ok(J(r.ok) === J({ mk: K1, why: ["older_epoch_unseen", "finished", "no_row_for_epoch", "older_epoch_unseen"], put: 0, rows: "0,1" }), "asked for by name it opens the older key, writes and keeps nothing, and refuses a volume sealed for this epoch or for none", r);
  r = await run(`await firstSeen(acct).keep(vol("a"), "A".repeat(43)); let why; try { await (await vk()).openOlder(vol("a")); } catch (e) { why = e.why; } await forgetSeen(); return why`);
  ok(r.ok === "other_commitment", "and never another key than the one this browser saw first", r);

  // ---- the chain moves under a request
  r = await run(`const t = via(async (m, p, b, n) => { if (m === "PUT" && n === 1) await newEpoch(); }); const mk = await (await vk(t)).store(vol("d"), K1); return { mk: hex(mk), put: t.n.PUT, rows: await rowsOf("d"), o: await opened("d") }`);
  ok(r.ok?.mk === K1 && r.ok.put === 2 && r.ok.rows === "3" && r.ok.o.current, "an epoch that ends just before the PUT: the chain is read again, and only the new epoch gets a row", r);
  r = await run(`const t = via(async (m, p, b, n) => { if (m === "GET" && n === 1) { await newEpoch(); await (await vk()).store(vol("d"), K1); } }); return { o: await opened("d", t), get: t.n.GET, rows: await rowsOf("d") }`);
  ok(J(r.ok?.o) === J({ mk: K1, current: true }) && r.ok.get === 2 && r.ok.rows === "3,4", "one that ends just before the rows are read, with the key sealed again by then: opened under the new epoch", r);
  r = await run(`const out = {}; for (const reason of ["epoch_over", "chain_fork"]) { const t = via((m) => m === "PUT" ? { status: 409, json: { error: "conflict", reason } } : undefined); try { await (await vk(t)).store(vol("e"), K1); } catch (e) { out[reason] = [e.code, t.n.PUT]; } } return out`);
  ok(J(r.ok) === J({ epoch_over: ["stale", 3], chain_fork: ["stale", 3] }), "a chain that never settles: three tries, then an error", r);
  r = await run(`const t = via(async (m, p) => { if (m !== "GET") return; const a = await K.sameOrigin(m, p); return { status: 200, json: { ...a.json, keys: a.json.keys.map((x) => ({ ...x, recipient_id: "9" })) } }; }); let code; try { await opened("d", t); } catch (e) { code = e.code; } return { code, get: t.n.GET }`);
  ok(r.ok?.code === "stale" && r.ok.get === 3, "rows for an epoch the verified chain hasn't started: never opened, whatever the server says", r);

  // ---- a caller that clears its key while it is being stored
  r = await run(`const v = await vk(), mine = K2.slice(), doing = v.store(vol("f"), mine); mine.fill(0); return { mk: hex(await doing), o: await opened("f") }`);
  ok(r.ok?.mk === K2 && r.ok.o.mk === K2, "a key cleared by its caller while it is stored: the volume's key is the one that was given", r);

  // (an array whose slice() shares its memory, as a Node Buffer's does)
  r = await run(`class Shares extends Uint8Array { slice(...a) { return this.subarray(...a); } }
    const v = await vk(), kept = Shares.from(K2), one = hex(await v.store(vol("g"), kept)), left = hex(kept);
    const cleared = Shares.from(K2), doing = v.store(vol("h"), cleared); cleared.fill(0); return { one, left, two: hex(await doing) }`);
  ok(r.ok?.one === K2 && r.ok.left === K2 && r.ok.two === K2, "one whose slice() shares its memory: the same, and the caller's own is left as it was", r);

  // ---- not answers, refusals, and keys this device can't read
  const answers = { "a 500": { status: 500, json: { vid: vol("d"), keys: [] } }, "no list": { status: 200, json: { vid: vol("d") } }, "another volume's": { status: 200, json: { vid: vol("a"), keys: [] } }, "a row that isn't one": { status: 200, json: { vid: vol("d"), keys: [{ key_gen: 1 }] } }, "a null row": { status: 200, json: { vid: vol("d"), keys: [null] } } };
  r = await run(`const out = {}; for (const [k, a] of Object.entries(${J(answers)})) try { await opened("d", via(() => a)); out[k] = "opened"; } catch (e) { out[k] = e.code; } return out`);
  ok(Object.keys(answers).every((k) => r.ok?.[k] === "server"), "what isn't an answer is an error: " + Object.keys(answers).join(", "), r);
  r = await run(`const out = []; for (const a of [{ status: 401, json: { error: "fresh_auth_required" } }, { status: 429, json: { error: "rate", message: "wait" } }, { status: 409, json: { error: "conflict", reason: "something_new" } }, { status: 502, json: {} }]) { const t = via((m) => m === "PUT" ? a : undefined); try { await (await vk(t)).store(vol("e"), K1); out.push("stored"); } catch (e) { out.push(e.code + t.n.PUT); } } return { out, rows: await rowsOf("e") }`);
  ok(J(r.ok?.out) === J(["fresh_auth_required1", "rate1", "conflict1", "server1"]) && r.ok.rows === "", "a refused PUT is an error with the server's code, sent once, and nothing is taken as stored", r);
  r = await run(`const no = (what) => (m, p, b) => p.includes(what) ? { status: 503, json: {} } : K.sameOrigin(m, p, b); const out = [];
    await newEpoch(); for (const what of ["/e2e/wrapper", "/e2e/keyring/"]) try { await opened("d", no(what)); out.push("opened"); } catch (e) { out.push(e.code ?? e.why); }
    try { await (await vk(no("/e2e/wrapper"))).store(vol("e"), K1); out.push("stored"); } catch (e) { out.push(e.code); } return { out, after: await opened("d") }`);
  ok(J(r.ok?.out) === J(["no_row_for_epoch", "no_row_for_epoch", "no_epoch"]) && J(r.ok.after) === J({ mk: K1, current: false }), "an epoch whose keys can't be read: an error; the volume opens once they can", r);
  // ---- the chain moves under a request, elsewhere than above
  // (stored again, its row there already: of the epoch that ended just before the PUT, so it is sealed for the new one)
  r = await run(`const e = (await (await load()).chain(true)).currentEpoch; await (await vk()).store(vol("i"), K1); const mk = await (await vk(before("PUT", "/volume-key/", newEpoch))).store(vol("i"), K1); return { mk: hex(mk), rows: await rowsOf("i"), want: e + "," + (e + 1), o: await opened("i") }`);
  ok(r.ok?.mk === K1 && r.ok.rows === r.ok.want && r.ok.o.current, "stored again as the epoch ends: sealed for the new one too", r);
  // (another device's key for the new epoch comes first)
  r = await run(`const e = (await (await load()).chain(true)).currentEpoch; const mk = await (await vk(before("PUT", "/volume-key/", async () => { await newEpoch(); await (await vk()).store(vol("j"), K1); await forgetSeen(); }))).store(vol("j"), K2); return { mk: hex(mk), rows: await rowsOf("j"), want: String(e + 1), o: await opened("j") }`);
  ok(r.ok?.mk === K1 && r.ok.rows === r.ok.want && J(r.ok.o) === J({ mk: K1, current: true }), "another key stored first, for an epoch begun meanwhile: that key is the answer", r);
  // (the epoch ends between the chain's read and the device wrapper's: with no epoch's keys read yet)
  r = await run(`await (await vk()).store(vol("k"), K1); const o = await (await vk(before("GET", "/e2e/wrapper", newEpoch))).open(vol("k")); const mk = await (await vk(before("GET", "/e2e/wrapper", newEpoch))).store(vol("e"), K2); return { o: { mk: hex(o.mk), current: o.current }, mk: hex(mk), e: await opened("e") }`);
  ok(J(r.ok?.o) === J({ mk: K1, current: false }) && r.ok.mk === K2 && r.ok.e.current, "an epoch that ends just before this device's wrapper is read: the key opens, not current; another is stored for the new epoch", r);
  // (one client for two calls, its epoch's keys at hand: the chain is read afresh for the second, and what this device
  //  verified for another call while the rows were read counts)
  r = await run(`const keys = await load(), v = new VolumeKeys(keys); await v.store(vol("i"), K1); const first = (await v.open(vol("i"))).current; await newEpoch(); const second = (await v.open(vol("i"))).current;
    await v.store(vol("i"), K1); const w = new VolumeKeys(keys, before("GET", "/volume-key/", async () => { await newEpoch(); await keys.chain(true); })); return { first, second, meanwhile: await w.open(vol("i")).then((o) => [hex(o.mk), o.current]) }`);
  ok(J(r.ok) === J({ first: true, second: false, meanwhile: [K1, false] }), "one client used twice: an epoch that ended between, or during, is seen", r);
  r = await run(`const out = []; const raw = K1.slice().buffer; try { await (await vk()).store(vol("i"), raw); out.push("stored"); } catch (e) { out.push(e.why); } return { out, left: hex(new Uint8Array(raw)) }`);
  ok(J(r.ok?.out) === J(["bad_input"]) && r.ok.left === K1, "a key that isn't a Uint8Array: refused, and left as it was", r);

  // (a second tab: its own client, the same device, pin and first-seen keys)
  const Q = await B.tab();
  await Q.send("Page.navigate", { url: ORIGIN + "/" });
  await Q.until(`window.ready === true`, 15000);
  const left = (await run(`return spare`)).ok;
  await run(`await (await vk()).store(vol("l"), K1); window.held = new Promise((go) => { window.goOn = go; }); window.waiting = false;
    window.answer = vk(before("GET", "/volume-key/", async () => { waiting = true; await held; })).then((v) => v.open(vol("l"))).then((o) => ({ mk: hex(o.mk), current: o.current }));`);
  await P.until(`window.waiting === true`, 15000);
  const other = await Q.ev(`code(async () => { const apart = async (m, p, b) => { if (m === "GET" && p.endsWith("/e2e/volume-key")) return { status: 200, json: { volumes: [] } }; if (m === "POST" && p.endsWith("/e2e/chain")) { const x = JSON.parse(b); if (x.volume_keys) x.volume_keys = []; b = JSON.stringify(x); } return K.sameOrigin(m, p, b); }, keys = await K.DeviceKeys.load(e2eAccountOf(await accountHash(${J(A)})), apart); await keys.removeDevice(${J(left.at(-1))}); return (await new VolumeKeys(keys).open("l".repeat(26))).current; })`);
  r = await run(`spare.pop(); goOn(); return { a: await answer, again: await opened("l"), rows: (await rowsOf("l")).split(",").length }`);
  ok(other.ok === false && J(r.ok) === J({ a: { mk: K1, current: false }, again: { mk: K1, current: false }, rows: 1 }), "an epoch another tab ended while the rows were read: not current, as that tab says", { other, r });
  // (an epoch that ends during a first open: its key is refused, and not kept, as if it had ended before)
  r = await run(`for (const v of "mno") await (await vk()).store(vol(v), K1); await forgetSeen(); const keys = await load(apart); await new VolumeKeys(keys).open(vol("m"));
    const why = async (f) => { try { await f(); return "opened"; } catch (e) { return e.why ?? e.code; } };
    const ends = new VolumeKeys(keys, before("GET", "/volume-key/", async () => { await keys.removeDevice(spare.pop()); }));
    return [await why(() => ends.open(vol("n"))), await why(() => ends.open(vol("n"))), await why(() => opened("o")), await why(() => opened("m"))]`);
  ok(J(r.ok) === J(["older_epoch_unseen", "older_epoch_unseen", "older_epoch_unseen", "opened"]), "an epoch that ends during a browser's first open of a volume: refused, then and later", r);
  // (the epoch ends, for another client of this device, while the last read of the chain is on its way back: that answer is
  //  older than the pin by then)
  r = await run(`for (const v of "rs") await (await vk()).store(vol(v), K1);
    const late = () => { let rows = false, done = false; return async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (p.includes("/volume-key/")) rows = true; else if (rows && !done && p.includes("/e2e/chain")) { done = true; await newEpoch(); } return a; }; };
    const seen = await opened("r", late()); await (await vk()).store(vol("r"), K1); await (await vk()).store(vol("s"), K1); await forgetSeen(); let why; try { await opened("s", late()); why = "opened"; } catch (e) { why = e.why ?? e.code; } return { seen, why }`);
  ok(J(r.ok) === J({ seen: { mk: K1, current: false }, why: "older_epoch_unseen" }), "an epoch that ends while the last read of the chain is on its way: not current; a first open is refused", r);
  // (and while the first key seen is being written: a read held open keeps that write waiting until the epoch has ended)
  r = await run(`await (await vk()).store(vol("s"), K1); const e0 = (await (await load()).chain(true)).currentEpoch;
    const seenDb = await new Promise((ok, no) => { const q = indexedDB.open("sagebrush-volume-seen-v1"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const real = IDBDatabase.prototype.transaction; let ended = false, writes = 0;
    IDBDatabase.prototype.transaction = function (...a) {
      if (this.name === seenDb.name && a[1] === "readwrite" && ++writes === 1) {
        const s = real.call(seenDb, "commitments", "readonly").objectStore("commitments"), spin = () => { if (!ended) s.count().onsuccess = spin; }; spin();
        newEpoch().finally(() => { ended = true; });
      }
      return real.apply(this, a);
    };
    try { const o = await opened("s"); return { o, writes, moved: (await (await load()).chain(true)).currentEpoch - e0 }; } finally { ended = true; IDBDatabase.prototype.transaction = real; seenDb.close(); }`);
  ok(J(r.ok) === J({ o: { mk: K1, current: false }, writes: 2, moved: 1 }), "an epoch that ends while the first key seen is written: not current", r);
  // (the same for a store that finds another's key there)
  r = await run(`await (await vk()).store(vol("p"), K1); await forgetSeen(); let why;
    try { await (await vk(via(async (m, p, b, n) => { if (m === "GET" && n === 1) await newEpoch(); }))).store(vol("p"), K2); why = "stored"; } catch (e) { why = e.why ?? e.code; }
    try { await opened("p"); } catch (e) { return [why, e.why ?? e.code]; } return [why, "opened"]`);
  ok(J(r.ok) === J(["no_row_for_epoch", "older_epoch_unseen"]), "and during a store that lost to another key: that key isn't taken, and not kept", r);
  // (the key stored first is opened in this browser, and sealed for the next epoch too, before the other's first PUT)
  r = await run(`const mk = await (await vk(before("PUT", "/volume-key/", async () => { await (await vk()).store(vol("q"), K1); await newEpoch(); await (await vk()).store(vol("q"), K1); }))).store(vol("q"), K2);
    return { mk: hex(mk), o: await opened("q"), rows: (await rowsOf("q")).split(",").length }`);
  ok(J(r.ok) === J({ mk: K1, o: { mk: K1, current: true }, rows: 2 }), "a store that lost to a key this browser has opened meanwhile, over an epoch's end: that key is the answer", r);

  // ---- the next keys of a volume, each made for the epoch it is needed from
  await run(`window.keysOf = async (v) => (await api("GET", "/api/sync/v1/e2e/volume-key/" + vol(v))).json.keys.map((r) => [r.key_gen, r.recipient_id - at0, r.before_gen].join());
    window.epochNow = async () => (await (await load()).chain(true)).currentEpoch;`);
  r = await run(`window.at0 = await epochNow(); await (await vk()).store(vol("z"), K1); await newEpoch();
    const off = await sealAgain(await load(), undefined, false).then(() => keysOf("z")), n = await (await vk()).needed(); await sealAgain(await load(), undefined, true);
    const a = await (await vk()).make(vol("z"), n), b = await (await vk()).make(vol("z"), n), o = await (await vk()).open(vol("z")), one = await (await vk()).open(vol("z"), 1);
    return { off, n: n - at0, number: a.number - at0, same: hex(a.mk) === hex(b.mk) && hex(o.mk) === hex(a.mk) && a.print === o.print, o: [o.number - at0, o.current], one: hex(one.mk), other: hex(a.mk) !== K1x(), rows: await keysOf("z"), second: a.number }`.replace("K1x()", J(K1)));
  const second = r.ok?.second;
  ok(J(r.ok) === J({ off: ["1,0,", "1,1,"], n: 2, number: 2, same: true, o: [2, true], one: K1, other: true, rows: ["1,0,", "1,1,", `${second},1,1`], second }), "a new epoch: with the page's switch off the first key is sealed for it; on, it has a key of its own too, one for all who ask, and the first still opens", r);
  r = await run(`await newEpoch(); const n = await (await vk()).needed(), over = await (await vk(before("PUT", "/volume-key/", newEpoch))).make(vol("z"), n), none = (await keysOf("z")).length;
    let puts = 0; const t = tap(async (m, p) => { if (m === "PUT" && p.endsWith(vol("z")) && ++puts === 3) await newEpoch(); }), done = await sealAgain(await load(t), t, true);
    return { n: n - at0, over, none, rows: await keysOf("z"), third: n + 2 }`);
  const third = r.ok?.third;
  ok(r.ok?.over === null && r.ok.none === 3 && r.ok.n === 3 && J(r.ok.rows) === J(["1,0,", "1,1,", "1,3,", "1,4,", `${second},1,1`, `${second},3,1`, `${second},4,1`, `${third},4,${second}`]), "an epoch that ends just before its key is stored: none is, the older ones are sealed for the next, and then its key is made, which says the key before it", r);
  r = await run(`const v = await vk(), of = async (n) => { const { number, print, mk } = await v.open(vol("z"), n); return { number, print, mk: hex(mk) }; }, all = [await of(1), await of(${second}), await of(${third})];
    const l = ([a, b]) => [{ number: 1, print: a.print }, { number: ${second}, print: b.print }], out = [];
    for (const x of [l(all), l([all[1], all[0]])]) try { await v.known(vol("z"), x, ${third}); out.push("known"); } catch (e) { out.push(e.why ?? e.code ?? String(e)); }
    await forgetSeen(); const w = await vk(), late = []; for (const n of [undefined, 1, ${second}]) late.push(hex((await w.open(vol("z"), n)).mk));
    return { out, first: all[0].mk, late: J(late) === J([all[2].mk, all[0].mk, all[1].mk]) }`.replaceAll("J(", "JSON.stringify("));
  ok(J(r.ok) === J({ out: ["known", "earlier_other"], first: K1, late: true }), "older keys are known by what this browser saw; and one new to the volume opens all three", r);

  // (one with a removal in it, which the chain's limit may keep waiting for a while)
  const long = async (T, body) => { await T.ev(`(window.came = null, void code(async () => { ${body} }).then((x) => { window.came = x; }), true)`); await T.until(`window.came !== null`, 100000); return T.ev(`window.came`); };
  // ---- a second browser does the removal, while this one opens a volume for the first time
  const B2 = await browser();
  try {
    const R = await B2.tab(), there = runIn(R);
    await R.send("Page.navigate", { url: ORIGIN + "/" });
    await R.until(`window.ready === true`, 15000);
    await setup(R);
    const came = await there(`return (await K.DeviceKeys.recover(${J(typed)}, "two", acct, (r) => openAll(r, undefined, true))).device.id`);
    ok(typeof came.ok === "string", "(a second browser, in by the recovery code)", came);
    // (the removal looks at the volume `v` alone, or at none where it doesn't hear of that one, `only`: with all of this account's a busy
    //  computer runs out of the time that a removal may take for the keys)
    const removes = async (v, only) => {
      const id = (await run(`return spare.pop()`)).ok;
      return long(R, `const t = async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((x) => x.vid === vol(${J(v)}) && x.vid !== vol(${J(only ?? "-")})); return a; }; await (await load(t)).removeDevice(${J(id)}); return true`);
    };
    // (its first open, halted at `where`, while the other removes)
    const meets = async (v, where, only) => {
      await run(`await (await vk()).store(vol(${J(v)}), K1); await forgetSeen(); window.held = new Promise((go) => { window.goOn = go; }); window.waiting = false;
        const stop = async () => { waiting = true; await held; }; let rows = false, done = false;
        const late = async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (p.includes("/volume-key/")) rows = true; else if (rows && !done && p.includes("/e2e/chain")) { done = true; await stop(); } return a; };
        window.answer = vk(${where === "rows" ? `before("GET", "/volume-key/", stop)` : "late"}).then((x) => x.open(vol(${J(v)}))).then((o) => [hex(o.mk), o.current], (e) => e.why ?? e.code);`);
      await P.until(`window.waiting === true`, 15000);
      const gone = await removes(v, only);
      return { gone: gone.ok ?? gone, ...(await run(`goOn(); const first = await answer; let then; try { const o = await opened(${J(v)}); then = [o.mk, o.current]; } catch (e) { then = e.why ?? e.code; } return { first, then }`)).ok };
    };
    const no = { gone: true, first: "older_epoch_unseen", then: "older_epoch_unseen" }, yes = { gone: true, first: [K1, true], then: [K1, true] };
    r = await meets("t", "rows", "t");
    ok(J(r) === J(no), "a second browser removes one, without this volume's key, during a first open here: refused, then and later", r);
    r = await meets("x", "chain", "x");
    ok(J(r) === J({ gone: true, first: [K1, true], then: [K1, false] }), "…and after the last read of the chain here: opened, as it was before the removal, and not current at the next look", r);
    r = await meets("w", "rows");
    ok(J(r) === J(yes), "…and with its key, though it had never opened that volume: opened, as current", r);
  } finally { await B2.close?.(); }

  // ---- what never answers holds nothing up
  // (`u` known here, and one more removal; `hold`: what is held till `free`)
  // (`met`: how often what the row is about has come: the program's time runs from the next one on)
  const held = (hold, t, met) => long(P, `await sealAgain(await load()); await (await vk()).store(vol("u"), K1); await opened("u"); const whole = CARRIED.ms; CARRIED.ms = 1500;
    const pause = () => new Promise((x) => setTimeout(x, 500)), newest = async () => Number((await rowsOf("u")).split(",").at(-1)), epoch = async () => (await (await load()).chain(true)).currentEpoch;
    let free; const gate = new Promise((x) => { free = x; }); let asked = 0, listed = 0; ${hold}
    const t = ${t}, soon = (f) => { const n = ${met}; return timed(() => ${met} > n, f); }, e0 = await epoch(), D = await load(t), no = await soon(() => D.removeDevice(spare.at(-1))).then(() => "removed", (e) => [e.code, e.own]), was = [await epoch() - e0, e0 - await newest(), (await (await load()).devices()).some((x) => x.device.id === spare.at(-1))];
    await (await load(apart)).removeDevice(spare.pop()); const d = await load(t);
    const e1 = await epoch(), sent = await newest(), first = await soon(() => sealAgain(d, t)), still = await newest();
    free(); await pause(); const late = await newest(); CARRIED.ms = whole; const next = await sealAgain(d, t);
    return { no, was, whole, asked: asked > 0, removed: e1 - e0, behind: [sent, still, late].map((x) => e1 - x), left: first.left > next.left, then: e1 - await newest(), names: (await d.devices()).length > 0 }`);
  const well = { no: ["keys_left", true], was: [0, 0, true], whole: 15000, asked: true, removed: 1, behind: [1, 1, 1], left: true, then: 0, names: true };
  // (the one volume alone, so that it's asked for however slow this computer is)
  r = await held("", `async (m, p, b) => { if (m === "GET" && p.endsWith("/volume-key/" + vol("u"))) { asked++; await gate; } const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((v) => v.vid === vol("u")); return a; }`, "asked");
  ok(J(r.ok) === J(well), "a request that never answers: a removal ends, and nothing is changed; after one that went without that key a try to finish ends and says so, the late answer changes nothing, the next try finishes", r);
  r = await held(`const other = await new Promise((yes, no) => { const q = indexedDB.open("sagebrush-volume-seen-v1"); q.onsuccess = () => yes(q.result); q.onerror = () => no(q.error); });
    let on = true; gate.then(() => { on = false; other.close(); }); { const s = other.transaction("commitments", "readonly").objectStore("commitments"), spin = () => { if (on) { asked++; s.count().onsuccess = spin; } }; spin(); }`, `async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) { a.json.volumes = a.json.volumes.filter((v) => v.vid === vol("u")); listed++; } return a; }`, "listed");
  ok(J(r.ok) === J(well), "this browser's record of the keys held by another tab: the same", r);
  r = await long(P, `await (await vk()).store(vol("w"), K1); let asked = 0;
    const theirs = Array.from("abcdefghij", (c) => ({ vid: "v_" + c.repeat(22), epoch: 0 }));
    // (eight volumes are opened at a time, My files' own first: with the eighth folder asked for, those are done)
    const t = async (m, p, b) => { if (m === "GET" && p.includes("/volume-key/v_")) { asked++; return new Promise(() => {}); } const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = [...theirs, ...a.json.volumes.filter((v) => v.vid === vol("w"))]; return a; };
    const epoch = async () => (await (await load()).chain(true)).currentEpoch, newest = async () => Number((await rowsOf("w")).split(",").at(-1)), whole = CARRIED.ms, id = spare.pop(), e0 = await epoch(); CARRIED.ms = 1500;
    const D = await load(t), no = await timed(() => asked === CARRIED.atOnce, () => D.removeDevice(id)).then(() => "removed", (e) => [e.code, e.own, e.folders]), was = [await epoch() - e0, await newest() - e0]; CARRIED.ms = whole;
    // (a site that refuses the entry with them: it isn't sent without; from here on the one volume alone)
    const alone = async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((v) => v.vid === vol("w")); return a; };
    const sent = []; const refuses = async (m, p, b) => { if (m === "POST" && p.endsWith("/e2e/chain")) { sent.push(!!JSON.parse(b).volume_keys?.length); return { status: 400, json: { error: "invalid" } }; } return alone(m, p, b); };
    const no2 = await (await load(refuses)).removeDevice(id).then(() => "removed", (e) => [e.code, e.own]), was2 = await epoch() - e0;
    await (await load(alone)).removeDevice(id);
    return { asked: asked > 0, no, was, no2, was2, sent, then: [await epoch() - e0, await newest() - e0] }`);
  ok(J(r.ok) === J({ asked: true, no: ["keys_left", false, 10], was: [0, 0], no2: ["keys_left", true], was2: 0, sent: [true], then: [1, 1] }), "ten folders of computers whose keys don't come, and then a site that refuses the keys: nothing is changed, and it says how many; the next try removes, with every key", r);
  // (a page that says nothing of the keys, as one left open from before does: refused, nothing is changed, and it isn't said to be done.
  //  A server that knows nothing of them: refuses the word, and the removal goes without)
  r = await long(P, `const epoch = async () => (await (await load()).chain(true)).currentEpoch, id = spare.pop(), e0 = await epoch(), at = [];
    const silent = async (m, p, b) => { if (m === "GET" && p.endsWith("/e2e/volume-key")) return { status: 200, json: { volumes: [] } }; if (m === "POST" && p.endsWith("/e2e/chain")) { const { volume_keys: _, ...x } = JSON.parse(b); const a = await K.sameOrigin(m, p, JSON.stringify(x)); at.push([a.status, a.json.reason]); return a; } return K.sameOrigin(m, p, b); };
    const no = await (await load(silent)).removeDevice(id).then(() => "removed", (e) => e.code), there = (await (await load()).devices()).some((x) => x.device.id === id), e1 = await epoch() - e0, said = [];
    const older = async (m, p, b) => { if (m === "GET" && p.endsWith("/e2e/volume-key")) return { status: 200, json: { volumes: [] } }; if (m === "POST" && p.endsWith("/e2e/chain")) { const x = JSON.parse(b); said.push("volume_keys" in x); return x.volume_keys ? { status: 400, json: { error: "invalid" } } : K.sameOrigin(m, p, JSON.stringify({ ...x, volume_keys: [] })); } return K.sameOrigin(m, p, b); };
    await (await load(older)).removeDevice(id); return { no, at, there, e1, said, e2: await epoch() - e0 }`);
  ok(J(r.ok) === J({ no: "server", at: [[409, "volume_keys"], [409, "volume_keys"]], there: true, e1: 0, said: [true, false], e2: 1 }), "a removal that doesn't say which keys it brings: refused, nothing is changed; a server that doesn't know the word is sent it without", r);
  // ---- a removal that can't bring every key along: My files' own and a computer's folder, by why; tried again, or done anyway and this
  //      browser lost right after: then a browser that has only the recovery code, and this one back
  for (const c of "ov2") await db.prepare("INSERT INTO host_drives (account_id, host, volume, created) VALUES (?1, ?2, ?3, 1)").bind(A, c.repeat(26), "v_" + c.repeat(22)).run();
  // (`mine`: the requests of a page whose account has these two alone; `f` answers one first, or lets it through)
  const pair = (c) => `const own = vol(${J(c)}), folder = "v_" + ${J(c)}.repeat(22), epoch = async () => (await (await load()).chain(true)).currentEpoch, whole = { ...CARRIED };
    const mine = (f) => async (m, p, b) => { const x = await f?.(m, p, b); if (x) return x; const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((v) => v.vid === own || v.vid === folder); return a; };
    const keysAt = async (d, t = mine()) => ({ [own]: new VolumeKeys(d, t), [folder]: new VolumeKeys(d, t, /^v_[a-z2-7]{22}$/) });
    const how = async (d) => { const k = await keysAt(d), out = []; for (const v of [own, folder]) { let x; try { x = ["writes", hex((await k[v].open(v)).mk)]; } catch { try { x = ["copies", hex((await k[v].openOlder(v)).mk)]; } catch (e) { x = [e.why ?? e.code]; } } out.push(x); } return out; };`;
  for (const [why, c, no, behind, bad] of [
    ["the site refuses them", "o", [true, 1], [1, 1], `mine(async (m, p, b) => (m === "POST" && p.endsWith("/e2e/chain") && JSON.parse(b).volume_keys?.length) || (m === "PUT" && p.includes("/volume-key/")) ? { status: 400, json: { error: "invalid" } } : undefined)`],
    ["there are more than go with one entry", "v", [false, 1], [0, 1], `(CARRIED.most = 1, mine())`],
    ["they don't come in time", "2", [true, 1], [1, 1], `(CARRIED.ms = 1500, mine(async (m, p) => (m === "GET" && p.includes("/volume-key/") ? (asked++, new Promise(() => {})) : undefined)))`],
  ]) {
    r = await long(P, `${pair(c)} const k = await keysAt(await load()); await k[own].store(own, K1); await k[own].open(own); await k[folder].store(folder, K2); await k[folder].open(folder);
      const rows = async (e) => Promise.all([own, folder].map(async (v) => e - Number((await api("GET", "/api/sync/v1/e2e/volume-key/" + v)).json.keys.at(-1).recipient_id))), out = {};
      let asked = 0; const bad = ${bad}, soon = (f) => { if (${J(c)} !== "2") return f(); const n = asked; return timed(() => asked > n, f); }, tries = async (id) => { const e = await epoch(), D = await load(bad), no = await soon(() => D.removeDevice(id)).then(() => "removed", (x) => [x.code, x.own, x.folders]), d = await load(); return { no, epoch: await epoch() - e, rows: await rows(e), there: (await d.devices()).some((x) => x.device.id === id), how: (await how(d)).map((x) => x[0]) }; };
      let id = spare.pop(); out.first = await tries(id); Object.assign(CARRIED, whole);
      await (await load(mine())).removeDevice(id); out.again = await rows(await epoch());
      if (${J(c)} === "v") CARRIED.most = 1; if (${J(c)} === "2") CARRIED.ms = 1500;
      id = spare.pop(); out.second = (await tries(id)).no[0]; const e = await epoch(); { const D = await load(bad); await soon(() => D.removeDevice(id, { anyway: true })); } Object.assign(CARRIED, whole);
      out.anyway = [await epoch() - e, await rows(await epoch())]; return out`);
    ok(J(r.ok) === J({ first: { no: ["keys_left", ...no], epoch: 0, rows: [0, 0], there: true, how: ["writes", "writes"] }, again: [0, 0], second: "keys_left", anyway: [1, behind] }), `a removal without every key, as ${why}: nothing is changed; the next try brings them all; by the person's word it goes without`, r);
    const X = await browser();
    try {
      const N = await X.tab(); await N.send("Page.navigate", { url: ORIGIN + "/" }); await N.until(`window.ready === true`, 15000); await setup(N);
      r = await long(N, `${pair(c)} const first = await K.DeviceKeys.recover(${J(typed)}, "new", acct, (x) => openAll(x, mine()), mine()).then(() => "in", (e) => e.why ?? e.code); if (first !== "in") await K.DeviceKeys.recover(${J(typed)}, "new", acct, (x) => openAll(x, mine(), true), mine()); return { first, how: await how(await load()) }`);
      ok(r.ok && r.ok.first === (behind[0] ? "older_epoch_unseen" : "in") && J(r.ok.how) === J([[behind[0] ? "copies" : "writes", K1], ["copies", K2]]), "…this browser lost right then: the recovery code opens both, " + (behind[0] ? "each to look at and copy" : "My files to write, the folder to look at and copy"), r);
      // (the way in by the code began an epoch too, which no volume's key goes along with: both are to be sealed for it)
      const back = await long(P, `${pair(c)} const d = await load(), s = await sealAgain(d, async (m, p, b) => (m === "PUT" ? { status: 503, json: {} } : mine()(m, p, b))); return [s.left, s.copies?.length, s.behind, s.keep?.id === d.device.id && s.keep.current, (await sealAgain(d, mine())).left]`), then = await long(N, `${pair(c)} return how(await load())`);
      ok(J(back.ok) === J([1, 1, { own: true, folders: 1 }, true, 0]) && J(then.ok) === J([["writes", K1], ["writes", K2]]), "…and this one not lost after all: it is named as the one that has to stay, finishes, and both open there to write", [back, then]);
    } finally { await X.close?.(); }
  }
  // (the try's time runs from where the row is about, however long the chain's limit kept the entry waiting; where only the answer never
  //  comes, that time is over at once)
  // (a new recovery code whose epoch isn't begun; this browser's store of its own keys held by another tab from `where` on)
  for (const [where, begun, what, first = [1, "failed"]] of [
    ["key", 0, "this browser's own store held as a volume's key is opened"], ["begin", 0, "…as the epoch is about to begin"], ["sent", 1, "…as its entry has just reached the chain"], ["lost", 0, "nothing held, but its entry never arrives and gets no answer"],
    ["answer", 1, "its entry arrives and only the answer never comes", [0, null]], ["unread", 1, "…and nor does any answer of the chain after it"],
  ]) {
    r = await long(P, `await (await vk()).store(vol("u"), K1); await opened("u"); const whole = CARRIED.ms, epoch = async () => (await (await load()).chain(true)).currentEpoch, e0 = await epoch();
      const c = (await load()).recoveryCode(); await c.finish(await c.begin());
      const other = await new Promise((yes, no) => { const q = indexedDB.open("sagebrush-e2e-v1"); q.onsuccess = () => yes(q.result); q.onerror = () => no(q.error); });
      let on = false, asked = 0; const where = ${J(where)};
      const hold = () => new Promise((ok) => { on = true; const s = other.transaction("pins", "readwrite").objectStore("pins"), spin = () => { asked++; came = true; ok(); if (on) s.count().onsuccess = spin; }; s.count().onsuccess = spin; });
      let came = false;
      const t = async (m, p, b) => {
        if (where === "lost" && m === "POST" && p.endsWith("/e2e/chain")) { asked++; came = true; return new Promise(() => {}); }
        if (where === "unread" && asked && p.includes("/e2e/chain")) return new Promise(() => {});
        const a = await K.sameOrigin(m, p, b);
        if (m === "POST" && p.endsWith("/e2e/chain")) came = true;
        if ((where === "answer" || where === "unread") && m === "POST" && p.endsWith("/e2e/chain")) { asked++; return new Promise(() => {}); }
        if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((v) => v.vid === vol("u"));
        if (!on && ((where === "key" && m === "GET" && p.endsWith("/volume-key/" + vol("u"))) || (where === "sent" && m === "POST" && p.endsWith("/e2e/chain")))) await hold();
        return a;
      };
      const d = await load(t), begin = d.finishCode.bind(d), waits = d.codeUnfinished; if (where === "begin") d.finishCode = async (...a) => { await hold(); return begin(...a); };
      if (where !== "answer") CARRIED.ms = 1500; const first = await timed(() => came, () => sealAgain(d, t), where === "answer"); on = false; other.close(); await new Promise((x) => setTimeout(x, 500)); CARRIED.ms = whole;
      const e1 = await epoch(), only = async (m, p, b) => { const a = await K.sameOrigin(m, p, b); if (m === "GET" && p.endsWith("/e2e/volume-key")) a.json.volumes = a.json.volumes.filter((v) => v.vid === vol("u")); return a; };
      const next = await sealAgain(await load(only), only), e2 = await epoch();
      return { asked: asked > 0, waits, first: [first.left, first.why ?? null], begun: e1 - e0, next: next.left, then: e2 - e0, u: Number((await rowsOf("u")).split(",").at(-1)) === e2 }`);
    ok(J(r.ok) === J({ asked: true, waits: true, first, begun, next: 0, then: 1, u: true }), "a new code's epoch, " + what + (first[0] ? ": the try ends and says so, nothing comes later, the next one finishes" : ": the chain says that it's there, and the try finishes") + ", and one epoch began", r);
  }
  r = await run(`const s = firstSeen(acct); let why = "kept"; try { await s.keep("y".repeat(26), "A".repeat(43), 1, () => false); } catch { why = "not kept"; } return [why, await s.get("y".repeat(26))]`);
  ok(J(r.ok) === J(["not kept", null]), "a key first seen by an answer that came too late isn't kept", r);

  r = await run(`const v = await vk(); await K.resetDevice(acct); const out = []; for (const f of [() => v.open(vol("d")), () => v.store(vol("d"), K1)]) try { await f(); out.push("done"); } catch (e) { out.push(e.code); } return out`);
  ok(J(r.ok) === J(["no_device", "no_device"]), "a device that was reset opens and stores nothing", r);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  server.close();
  await mf.dispose();
}
if (waits) console.log(`(${waits} waits for the key chain's limit)`);
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
