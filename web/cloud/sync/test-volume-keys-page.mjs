// ci: web-sync.13 order=41 chrome
// This device's keys of storage volumes (web/workspace/e2e/volume-keys.ts; the Cloud drive's interfaces, §7), in headless
// Chromium with real WebCrypto and IndexedDB, against the sync server's key chain and volume key rows in Miniflare:
//   - a key stored and opened, over a reload; the epoch it is opened for is the verified chain's;
//   - an epoch that ended: the key still opens where the volume was opened before, said not to be current, and is stored
//     again; refused in a browser that has never opened it;
//   - a chain that moves between this device's read and the server's check: read again;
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
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET", "CLOUD_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4331"),
    durableObjects: { SYNC_VOLUME: { className: "SyncVolume", useSQLite: true }, SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { CLOUD_VOLUMES: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64), SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", SYNC_ACCOUNTS: A, SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" },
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
  `export { openAll, VolumeKeys } from ${J(join(here, "../../workspace", "e2e", "volume-keys.ts"))};`,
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
  for (const v of "abcdefghijklmnopqrs") {
    const r = await volumes.get(volumes.idFromName("vol:" + vol(v))).create({ vid: vol(v), owner, device: "one", sealed_meta: "m", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
    if (r.ok?.generation !== 0) ok(false, `(a volume ${v})`, r);
  }
  const run = (body) => P.ev(`code(async () => { ${body} })`);
  const setup = async () => run(`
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
    window.newEpoch = async () => (await load()).removeDevice(spare.pop());
    // (a browser that has opened no volume yet)
    window.forgetSeen = () => new Promise((ok, no) => { const r = indexedDB.deleteDatabase("sagebrush-volume-seen-v1"); r.onsuccess = () => ok(); r.onerror = () => no(r.error); });
    // (every request goes through \`f\` first, one of the key chain's too)
    window.tap = (f) => async (m, p, b) => { await f(m, p); return K.sameOrigin(m, p, b); };
    // (\`f\` once, before the first request like that)
    window.before = (method, path, f) => { let done = false; return tap(async (m, p) => { if (!done && m === method && p.includes(path)) { done = true; await f(); } }); };
    // (\`f\` answers a request of volume keys itself, or lets it through with undefined; each is counted)
    window.via = (f) => { const t = async (m, p, b) => { if (p.includes("/volume-key/")) { t.n[m] = (t.n[m] ?? 0) + 1; const r = await f(m, p, b, t.n[m]); if (r) return r; } return K.sameOrigin(m, p, b); }; t.n = {}; return t; };
  `);
  const HEX = (n) => n.toString(16).padStart(2, "0").repeat(64), K1 = HEX(7), K2 = HEX(9);
  await setup();
  const made = await run(`const m = await K.DeviceKeys.create("laptop", acct); await m.confirm();
    for (let i = 0; i < 21; i++) spare.push(await addMachine(acct, "m" + i, { reservation: "r" + i, instance: null, retire_on: null, approved: "card" }));
    return spare;`);
  ok(made.ok?.length === 21, "setup: this browser's device and twenty-one machines", made);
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
  r = await run(`const t = via(() => undefined), v = await vk(t), mk = hex(await v.openOlder(vol("a"))), why = [], d = await load();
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
  const other = await Q.ev(`code(async () => { const keys = await K.DeviceKeys.load(e2eAccountOf(await accountHash(${J(A)}))); await keys.removeDevice(${J(left.at(-1))}); return (await new VolumeKeys(keys).open("l".repeat(26))).current; })`);
  r = await run(`spare.pop(); goOn(); return { a: await answer, again: await opened("l"), rows: (await rowsOf("l")).split(",").length }`);
  ok(other.ok === false && J(r.ok) === J({ a: { mk: K1, current: false }, again: { mk: K1, current: false }, rows: 1 }), "an epoch another tab ended while the rows were read: not current, as that tab says", { other, r });
  // (an epoch that ends during a first open: its key is refused, and not kept, as if it had ended before)
  r = await run(`for (const v of "mno") await (await vk()).store(vol(v), K1); await forgetSeen(); const keys = await load(); await new VolumeKeys(keys).open(vol("m"));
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
