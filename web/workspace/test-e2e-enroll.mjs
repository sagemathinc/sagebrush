// ci: web-sync.5 order=21 chrome
// Second-device enrollment (web/workspace/e2e/device-keys.ts, enroll-wire.ts, enroll-mailbox.ts; notes
// e2e-enroll-protocol r8), in headless Chromium with real WebCrypto and IndexedDB, against the sync server's key chain
// and enrollment mailbox in Miniflare. Two origins (two ports) stand for two browsers: each has its own IndexedDB.
// E turns encryption on; N asks to join; both show the same six-digit code; E approves; N answers and countersigns;
// E appends; N becomes a device that opens the current epoch. And the refusals: a cancel before phase 5, a second
// tab on the same session, a draft that isn't N's add, a reload after phase 5 that reconciles to the device, a chain
// that moved (a whole new session), and the mailbox's messages under the closed schemas.
//   CHROME=google-chrome node web/workspace/test-e2e-enroll.mjs
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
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
const A = "e7701100-0001-4e2e-8e2e-e2e2e2e2e201", Bacct = "e7701100-0002-4e2e-8e2e-e2e2e2e2e202", C = "e7701100-0003-4e2e-8e2e-e2e2e2e2e203", D = "e7701100-0004-4e2e-8e2e-e2e2e2e2e204", F = "e7701100-0006-4e2e-8e2e-e2e2e2e2e206", W = "e7701100-0007-4e2e-8e2e-e2e2e2e2e207";
const script = execFileSync("bun", ["build", join(here, "../sync/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4311"),
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: [A, Bacct, C, D, F, W].join(","), SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
{
  const mig = join(here, "../share/migrations");
  for (const m of readdirSync(mig).filter((f) => f.endsWith(".sql")).sort())
    for (const s of readFileSync(join(mig, m), "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}
const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const signIn = async (id) => (await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: id }) })).headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const sessions = {};
for (const [k, id] of Object.entries({ A, B: Bacct, C, D, F, W })) {
  sessions[k] = await signIn(id);
  ok((await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: sessions[k], origin: SITE, "content-type": "application/json" }, body: "{}" })).status === 200, `(sync on for ${k})`);
}
const chainOf = async (k) => (await (await at("/api/sync/v1/e2e/chain?from=0", { headers: { cookie: sessions[k], origin: SITE } })).json());

// ---- the pages: the module, and two proxies (two origins = two browsers) to the server with the session
const dir = mkdtempSync(join(tmpdir(), "sb-enroll-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as K from ${J(join(here, "e2e", "device-keys.ts"))};`,
  `export * as W from ${J(join(here, "e2e", "enroll-wire.ts"))};`,
  `export { e2eAccountOf } from ${J(join(here, "e2e-here.ts"))};`,
  // (the core, for a row that makes the entry a newer client would write)
  `export { e2eCore } from ${J(join(here, "e2e", "core-ready.ts"))};`,
  `export { asKey } from ${J(join(here, "fleet", "core", "ed25519.mjs"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.code ?? String(e?.message ?? e) }; } };
// (the module's transport, as an account (the proxy's x-test-as), with faults: a mailbox message rewritten in flight)
window.transport = (as, f = {}) => async (method, path, body) => {
  if (f.chain && method === "GET" && path.includes("/e2e/chain")) {
    const r = await window.transport(as)(method, path, body);
    return r.status === 200 ? { status: 200, json: { ...r.json, entries: f.chain(r.json.entries) } } : r;
  }
  if (f.post && method === "POST" && path.endsWith("/e2e/chain")) return f.post(body);
  if (f.rewrite && method === "GET" && /\\/e2e\\/enroll\\//.test(path)) {
    const r = await window.transport(as)(method, path, body);
    return r.status === 200 ? { status: 200, json: { ...r.json, msg: f.rewrite(path, r.json.msg) } } : r;
  }
  const r = await fetch(path, { method, headers: { "x-test-as": as, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
window.idOf = async (as) => e2eAccountOf(await accountHash(${J({ A, B: Bacct, C, D, F, W })}[as]));
window.fast = { pollMs: 50, waitMs: 8000 };
window.ready = true;</script>`;
const handler = async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const as = sessions[req.headers["x-test-as"]] ?? sessions.A;
  const r = await at(u.pathname + u.search, { method: req.method, headers: { cookie: as, origin: SITE, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
};
const servers = [createServer(handler), createServer(handler), createServer(handler), createServer(handler)];
for (const s of servers) await new Promise((r) => s.listen(0, "127.0.0.1", r));
const [OE, ON, ON2, OATT] = servers.map((s) => `http://127.0.0.1:${s.address().port}`);

const B = await browser();
try {
  const open = async (origin) => {
    const P = await B.tab();
    const n = P.loads;
    await P.send("Page.navigate", { url: origin + "/" });
    for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50));
    await P.until(`window.ready === true`, 10000);
    return P;
  };
  const PE = await open(OE), PN = await open(ON);

  // ---- E turns encryption on for A
  const made = await PE.ev(`code(async () => { const r = await K.DeviceKeys.create("laptop", await idOf("A"), transport("A")); await r.confirm(); window.keys = r.keys; return r.keys.device.id; })`);
  ok(typeof made.ok === "string", "E: encryption turned on (genesis)", made);

  // ---- the happy path: N asks, both show the same code, E approves, N becomes a device
  const s1 = await PN.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("Firefox", await idOf("A"), transport("A")); return req.session; })`);
  ok(typeof s1.ok === "string" && s1.ok.length === 26, "N: an enrollment session (26 characters, shown as text or QR)", s1);
  const eStart = PE.ev(`code(async () => { window.ap = await keys.approveEnrollment(${J(s1.ok)}, fast); return true; })`);
  const nCode = PN.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  ok((await eStart).ok === true, "E: read N's request and answered (phase 2)");
  const eCode = await PE.ev(`code(() => ap.code(fast))`);
  const nc = await nCode;
  ok(/^\d{6}$/.test(nc.ok ?? "") && nc.ok === eCode.ok, "both devices show the same six-digit code", { n: nc, e: eCode });
  const appr = await PE.ev(`code(() => ap.approve())`);
  ok(appr.ok === undefined && appr.code === undefined, "E: approved after the person compared the codes (phase 4)", appr);
  const nAns = PN.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const eDone = PE.ev(`code(() => ap.complete(fast))`);
  ok((await nAns).code === undefined, "N: checked the draft, answered the PoP and countersigned (phase 5)", await nAns);
  const ed = await eDone;
  ok(typeof ed.ok?.device === "string", "E: the add is on the chain", ed);
  const fin = await PN.ev(`code(async () => { window.nkeys = await req.finish(fast); const again = await K.DeviceKeys.load(await idOf("A"), transport("A")); return { id: nkeys.device.id, epoch: !!(await nkeys.epochKeys(0)), code: [nkeys, again].map((k) => [k.recoverySaved, k.recoveryUnconfirmed]) }; })`);
  ok(fin.ok?.epoch === true && fin.ok?.id === ed.ok?.device, "N: became the device and opens the current epoch", fin);
  ok(J(fin.ok?.code) === "[[false,false],[false,false]]", "…whether the account's recovery code was ever saved isn't known to it, now nor when it is loaded again: never taken for saved", fin);
  const ch = await chainOf("A");
  ok(ch.entries?.length === 2 && JSON.parse(ch.entries[1]).body.op === "add", "the chain: genesis, then the add", ch.entries?.length);
  const reload = await PN.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("A"), transport("A")); return k?.device.id; })`);
  ok(typeof fin.ok?.id === "string" && reload.ok === fin.ok.id, "N: a reload loads the same device", reload);
  const both = await PE.ev(`code(async () => { const v = await keys.chain(true); return [v.device(${J(made.ok)}) !== null, v.device(${J(fin.ok?.id)}) !== null]; })`);
  ok(J(both.ok) === J([true, true]), "E's view: both devices current", both);

  // ---- a new browser below the floor (e2e/floor.ts; HMAC gives a wrong answer): refused before it makes keys, so
  // nothing is posted to the mailbox and no setup is left pending; the same page then asks normally (the next row)
  const PN2 = await open(ON2);
  const low = await PN2.ev(`(async () => {
    const S = crypto.subtle, t = transport("A"); let posts = 0, code = null;
    S.sign = async (...a) => { const out = await SubtleCrypto.prototype.sign.apply(S, a); if (a[0] === "HMAC" || a[0]?.name === "HMAC") new Uint8Array(out)[0] ^= 1; return out; };
    try { const r = await K.DeviceKeys.enroll("old", await idOf("A"), (m, p, b) => { if (m !== "GET") posts++; return t(m, p, b); }); await r.cancel(); } catch (e) { code = e.code; } finally { delete S.sign; }
    return { code, posts };
  })()`);
  ok(low.code === "no_crypto" && low.posts === 0, "N: a browser below the floor is refused before it makes keys; nothing is posted", low);

  // (…and with keys that don't come back from IndexedDB: the same, each under its name)
  for (const alg of ["Ed25519", "X25519"]) {
    const r = await PN2.ev(`(async () => {
      const real = IDBObjectStore.prototype.get, result = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "result"), t = transport("A"); let posts = 0, got = null;
      IDBObjectStore.prototype.get = function (k) { const r = real.call(this, k); Object.defineProperty(r, "result", { get() { const v = result.get.call(r); return v?.privateKey?.algorithm.name === ${J(alg)} ? null : v; } }); return r; };
      try { const r = await K.DeviceKeys.enroll("old", await idOf("A"), (m, p, b) => { if (m !== "GET") posts++; return t(m, p, b); }); await r.cancel(); } catch (e) { got = { code: e.code, tests: e.tests }; } finally { IDBObjectStore.prototype.get = real; }
      return { ...got, posts, left: (await indexedDB.databases()).filter((d) => d.name.startsWith("sagebrush-e2e-try")).length };
    })()`);
    ok(r.code === "no_crypto" && J(r.tests) === J([`${alg.toLowerCase()}Stored`]) && r.posts === 0 && r.left === 0, `N: a browser that loses ${alg} keys in IndexedDB is refused, by that test's name; nothing is posted, nothing left`, r);
  }

  // ---- a cancel before phase 5: the keys and the session go; E's approval goes nowhere
  const s2 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("phone", await idOf("A"), transport("A")); return req.session; })`);
  const e2 = PE.ev(`code(async () => { window.ap2 = await keys.approveEnrollment(${J(s2.ok)}, fast); return await ap2.code(fast); })`);
  const n2 = await PN2.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e2;
  const can = await PN2.ev(`code(async () => { await req.cancel(); return (await K.DeviceKeys.load(await idOf("A"), transport("A"))) === null; })`);
  ok(can.ok === true && typeof n2.ok === "string", "N: cancel before phase 5 leaves no device and no pending record", can);
  await PE.ev(`code(() => ap2.approve())`);
  const e2c = await PE.ev(`code(() => ap2.complete({ pollMs: 50, waitMs: 600 }))`);
  ok(e2c.code === "expired" && (await chainOf("A")).entries.length === 2, "E: with no phase 5, nothing is appended and the wait ends (expired)", e2c);
  await PE.ev(`code(() => ap2.cancel())`);

  // ---- a draft that isn't N's add (the mailbox rewrites phase 4): N refuses before computing anything
  const s3 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("tablet", await idOf("A"), transport("A", { rewrite: (p, m) => p.endsWith("/4") ? m.replace(/"name":"tablet"/, '"name":"evil"') : m })); return req.session; })`);
  const e3 = PE.ev(`code(async () => { window.ap3 = await keys.approveEnrollment(${J(s3.ok)}, fast); await ap3.code(fast); await ap3.approve(); return true; })`);
  await PN2.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e3;
  const bad = await PN2.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  ok(bad.code === "mismatch", "N: a phase-4 draft that isn't exactly its add is refused (mismatch)", bad);
  await PN2.ev(`code(() => req.cancel())`);
  await PE.ev(`code(() => ap3.cancel())`);

  // (the entry a newer client would write: an op this version doesn't know, signed by E's device, on the chain given; the
  // account's chain itself doesn't get it)
  const newerOn = (chain) => PE.ev(`code(async () => {
    const E = e2eCore(), rec = await new Promise((ok, no) => { const o = indexedDB.open("sagebrush-e2e-v1"); o.onerror = () => no(o.error); o.onsuccess = async () => { const id = await idOf("A"), q = o.result.transaction("devices").objectStore("devices").get(id); q.onsuccess = () => { o.result.close(); ok(q.result); }; q.onerror = () => no(q.error); }; });
    const c = ${J(chain)}, ctx = { aud: c.aud, account: c.account }, state = await E.replayFrom(c.entries.map((e) => new TextEncoder().encode(e)), ctx);
    const sign = await asKey(rec.signRaw, async (m) => new Uint8Array(await crypto.subtle.sign("Ed25519", rec.sign.privateKey, m)));
    return new TextDecoder().decode(await E.sealEntry(E.deviceSigner(rec.id, sign), E.nextBody(state, ctx, "promote", {}), sign));
  })`);

  // ---- a phase-2 answer naming a device key that isn't current in the chain: N refuses before showing a code
  const s7 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("fake-e", await idOf("A"), transport("A", { chain: (es) => (window.newer ? [...es, window.newer] : es), rewrite: (p, m) => p.endsWith("/2") ? m.replace(/"sign":"[^"]+"/, '"sign":"' + "A".repeat(42) + 'A"') : m })); return req.session; })`);
  const e7 = PE.ev(`code(async () => { window.ap7 = await keys.approveEnrollment(${J(s7.ok)}, fast); return true; })`);
  // (first with a chain a newer client wrote to: update, never that someone may be interfering, and no code)
  const newer7 = await newerOn(await chainOf("A"));
  const old7 = await PN2.ev(`code(async () => { window.newer = ${J(newer7.ok)}; try { return await req.code(fast); } finally { window.newer = null; } })`);
  ok(typeof newer7.ok === "string" && old7.code === "unsupported_op", "N: a chain a newer client wrote to says to update (unsupported_op, not mismatch), and no code is shown", { newer: newer7.code, old7 });
  const fake = await PN2.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e7;
  ok(fake.code === "mismatch", "N: a phase-2 device key that isn't a current device of the chain is refused (no code shown)", fake);
  await PN2.ev(`code(() => req.cancel())`);
  await PE.ev(`code(() => ap7.cancel())`);

  // ---- a phase-3 reveal that doesn't open the phase-1 commitment: E refuses before showing a code
  const s8 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("bad-reveal", await idOf("A"), transport("A")); return req.session; })`);
  const e8 = PE.ev(`code(async () => { window.ap8 = await K.DeviceKeys.load(await idOf("A"), transport("A", { rewrite: (p, m) => p.endsWith("/3") ? m.replace(/"nN":"./, '"nN":"' + (m.includes('"nN":"A') ? "B" : "A")) : m })).then((k) => k.approveEnrollment(${J(s8.ok)}, fast)); return await ap8.code(fast); })`);
  await PN2.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  const br = await e8;
  ok(br.code === "mismatch", "E: a reveal that doesn't open N's commitment is refused (no code shown)", br);
  await PN2.ev(`code(() => req.cancel())`);
  await PE.ev(`code(() => ap8?.cancel())`);

  // ---- a phase-2 head that isn't the chain's head: N refuses (stale; a new session is needed)
  const s9 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("old-head", await idOf("A"), transport("A", { rewrite: (p, m) => p.endsWith("/2") ? m.replace(/"hash":"./, (x) => x.slice(0, -1) + (x.endsWith("A") ? "B" : "A")) : m })); return req.session; })`);
  const e9 = PE.ev(`code(async () => { window.ap9 = await keys.approveEnrollment(${J(s9.ok)}, fast); return true; })`);
  const oh = await PN2.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e9;
  ok(oh.code === "stale", "N: a phase-2 head that isn't the chain's current head is refused (stale)", oh);
  await PN2.ev(`code(() => req.cancel())`);
  await PE.ev(`code(() => ap9.cancel())`);

  // ---- a browser that already has a device for the account can't start an enrollment
  const again = await PN.ev(`code(async () => K.DeviceKeys.enroll("again", await idOf("A"), transport("A")))`);
  ok(again.code === "exists", "N: a browser that already has a device for the account is refused (exists)", again);

  // ---- a second tab can't drive the same session
  const s4 = await PN2.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("tv", await idOf("A"), transport("A")); return req.session; })`);
  const PE2 = await open(OE);
  const dup1 = PE.ev(`code(async () => { window.ap4 = await keys.approveEnrollment(${J(s4.ok)}, fast); return true; })`);
  await new Promise((r) => setTimeout(r, 300));
  const dup2 = await PE2.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("A"), transport("A")); await k.approveEnrollment(${J(s4.ok)}, fast); return true; })`);
  ok((await dup1).ok === true && dup2.code === "busy", "E: a second tab on the same session is refused (busy)", dup2);
  await PE.ev(`code(() => ap4.cancel())`);
  await PN2.ev(`code(() => req.cancel())`);

  // ---- the server's parser refuses a POST with an extra key (the stored request bytes carry exactly {entry, wrappers})
  const extra = await PE.ev(`(async () => (await fetch("/api/sync/v1/e2e/chain", { method: "POST", headers: { "x-test-as": "A", "content-type": "application/json" }, body: JSON.stringify({ entry: "x", wrappers: [], session: "y" }) })).status)()`);
  ok(extra === 400, "a chain POST with an extra key (local metadata leaking in) is refused by the server", extra);

  // ---- a reload after phase 5, before E appends: load says enroll_pending; once E appends, load reconciles to the device
  const PN3 = await open(ON2);
  await PN3.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s5 = await PN3.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("desk", await idOf("A"), transport("A")); return req.session; })`);
  const e5 = PE.ev(`code(async () => { window.ap5 = await keys.approveEnrollment(${J(s5.ok)}, fast); await ap5.code(fast); await ap5.approve(); return true; })`);
  await PN3.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e5;
  await PN3.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const pend = await PN3.ev(`code(async () => (await K.DeviceKeys.load(await idOf("A"), transport("A"))) === null)`);
  const begun = async () => (await PN3.ev(`code(async () => K.begunHere(await idOf("A")))`)).ok;
  ok(pend.code === "enroll_pending" && (await begun()) === true, "N: after phase 5 and before the append, a load says enroll_pending (its keys kept), and that something begun here may still finish", pend);
  const e5c = await PE.ev(`code(() => ap5.complete(fast))`);
  const recon = await PN3.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("A"), transport("A")); return { id: k?.device.id, epoch: !!(await k?.epochKeys(0)) }; })`);
  ok(recon.ok?.id === e5c.ok?.device && recon.ok?.epoch === true && (await begun()) === false, "N: a later load reconciles to its exact add and becomes the device", { recon, e5c });

  // ---- a lost append answer on E: the stored bytes are found on the chain, done (no re-sign)
  const PN4 = await open(ON2);
  await PN4.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s6 = await PN4.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("lost", await idOf("A"), transport("A")); return req.session; })`);
  const e6 = PE.ev(`code(async () => {
    const lossy = async (m, path, body) => { const r = await transport("A")(m, path, body); return m === "POST" && path.endsWith("/e2e/chain") ? { status: 502, json: {} } : r; };
    const k = await K.DeviceKeys.load(await idOf("A"), lossy);
    window.ap6 = await k.approveEnrollment(${J(s6.ok)}, fast); await ap6.code(fast); await ap6.approve(); return true; })`);
  await PN4.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e6;
  await PN4.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const e6c = await PE.ev(`code(() => ap6.complete(fast))`);
  const n6 = await PN4.ev(`code(async () => (await req.finish(fast)).device.id)`);
  ok(typeof e6c.ok?.device === "string" && n6.ok === e6c.ok.device, "E: a lost append answer is reconciled from the chain (done), and N becomes the device", { e6c, n6 });

  // ---- two enrollments approved on one head: the second's append is stale, and its N is erased (another entry at h+1)
  const PN5 = await open(ON2);
  await PN5.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const PN6 = await open(ON);
  await PN6.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const sa = await PN5.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("first", await idOf("A"), transport("A")); return req.session; })`);
  const sb = await PN6.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("second", await idOf("A"), transport("A")); return req.session; })`);
  const PE3 = await open(OE);
  const ea = PE.ev(`code(async () => { window.apa = await keys.approveEnrollment(${J(sa.ok)}, fast); await apa.code(fast); await apa.approve(); return true; })`);
  const eb = PE3.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("A"), transport("A")); window.apb = await k.approveEnrollment(${J(sb.ok)}, fast); await apb.code(fast); await apb.approve(); return true; })`);
  await PN5.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`); await PN6.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await ea; await eb;
  await PN5.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`); await PN6.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const ca = await PE.ev(`code(() => apa.complete(fast))`);
  const cb = await PE3.ev(`code(() => apb.complete(fast))`);
  ok(typeof ca.ok?.device === "string" && cb.code === "stale", "two approvals on one head: the first lands, the second's append is stale", { ca, cb });
  const gone = await PN6.ev(`code(() => req.finish(fast))`);
  const after = await PN6.ev(`code(async () => (await K.DeviceKeys.load(await idOf("A"), transport("A"))) === null)`);
  ok(gone.code === "stale" && after.ok === true, "N (second): another entry at h+1, so its pending record is erased and it has no device", { gone, after });

  // ---- E's append fails and its chain read fails (a crash, in effect); a reload resumes it with the identical bytes
  const PN7 = await open(ON2);
  await PN7.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s10 = await PN7.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("resume", await idOf("A"), transport("A")); return req.session; })`);
  const e10 = PE.ev(`code(async () => {
    window.posts = [];
    const dead = async (m, path, body) => { if (path.includes("/e2e/chain")) { if (m === "POST") posts.push(body); throw new Error("offline"); } return transport("A")(m, path, body); };
    const k = await K.DeviceKeys.load(await idOf("A"), transport("A"));
    window.ap10 = await k.approveEnrollment(${J(s10.ok)}, fast);
    ap10.a.t = dead;
    await ap10.code(fast); return true; })`);
  await PN7.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e10;
  const app10 = await PE.ev(`code(async () => { const r0 = ap10.a.refresh; ap10.a.refresh = async () => { const t = ap10.a.t; ap10.a.t = transport("A"); try { return await r0(); } finally { ap10.a.t = t; } }; return await ap10.approve(); })`);
  await PN7.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const len10 = (await chainOf("A")).entries.length;
  const c10 = await PE.ev(`code(() => ap10.complete(fast))`);
  ok(c10.code === "server" && (await chainOf("A")).entries.length === len10, "E: an append that can't be sent or confirmed stays stored (not re-signed)", { app10, c10 });
  const res = await PE.ev(`code(async () => {
    const sent = [];
    const spy = async (m, path, body) => { if (m === "POST" && path.endsWith("/e2e/chain")) sent.push(body); return transport("A")(m, path, body); };
    const k = await K.DeviceKeys.load(await idOf("A"), spy);
    const out = await k.resumeEnrollments();
    return { out, same: sent.length === 1 && posts.length >= 1 && posts.every((p) => p === sent[0]) && typeof sent[0] === "string" };
  })`);
  ok(res.ok?.out?.[0]?.outcome === "done" && res.ok.same === true, "E: a reload resumes the stored append with byte-identical request bytes", res);
  const n10 = await PN7.ev(`code(async () => !!(await req.finish(fast)).device.id)`);
  ok(n10.ok === true, "N: becomes the device after E's resumed append", n10);

  // ---- the server wants a recent sign-in for the add: it is kept, and sent again only at the person's word
  // (an account of its own: a mailbox takes 16 live setups an account, and A's are used below)
  {
    await PE.ev(`code(async () => { const r = await K.DeviceKeys.create("desk", await idOf("W"), transport("W")); await r.confirm(); return true; })`);
    const PF = await open(ON2);
    await PF.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
    const s = await PF.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("waits", await idOf("W"), transport("W")); return req.session; })`);
    const e = PE.ev(`code(async () => {
      window.refusals = []; window.sentF = []; window.old = true;
      // (as the site's server answers an add while the sign-in is old)
      window.tf = async (m, path, body) => {
        if (m === "POST" && path.endsWith("/e2e/chain")) { sentF.push(body); if (old) { refusals.push(body); return { status: 401, json: { error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" } }; } }
        return transport("W")(m, path, body);
      };
      const k = await K.DeviceKeys.load(await idOf("W"), tf);
      window.apf0 = await k.approveEnrollment(${J(s.ok)}, fast); await apf0.code(fast); await apf0.approve(); return true; })`);
    await PF.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
    await e;
    await PF.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
    const said = await PE.ev(`Date.now()`);
    await new Promise((r) => setTimeout(r, 1200));
    const n = (await chainOf("W")).entries.length, length = async () => (await chainOf("W")).entries.length;
    const c = await PE.ev(`code(() => apf0.complete(fast))`);
    ok(c.code === "sign_in" && (await length()) === n, "E: an add refused for want of a recent sign-in says so, and nothing is added", c);
    const since = await PE.ev(`code(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }); const key = "E:" + (await idOf("W")) + ":" + ${J(s.ok)}; const p = await new Promise((ok) => { const g = db.transaction("pending").objectStore("pending").get(key); g.onsuccess = () => ok(g.result); }); db.close(); return p.created; })`);
    ok(since.ok <= said, "E: the approval's time runs from the person's click, not from the new browser's answer", { since, said });
    // (each step on keys loaded anew, as a page opened again has)
    const step = (f) => PE.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("W"), tf), n = sentF.length; const out = await (${f})(k); return { out, sent: sentF.length - n, held: await k.heldEnrollments() }; })`);
    const DEV = await PE.ev(`code(async () => (await (await K.DeviceKeys.load(await idOf("W"), tf)).heldEnrollments())[0].device)`), it = (session) => J({ session, name: "waits", device: DEV.ok });
    const HELD = J([{ session: s.ok, name: "waits", device: DEV.ok }]);
    await PE.ev(`(window.old = false, true)`);
    const load = await step(`(k) => k.resumeEnrollments()`);
    ok(load.ok?.sent === 0 && J(load.ok.out) === "[]" && J(load.ok.held) === HELD && (await length()) === n, "E: the sign-in recent again, for whatever reason: a page's load doesn't send it; it is still there to ask about, by the new browser's name", load);
    await PE.ev(`(window.old = true, true)`);
    // (each request of an add: `plan` says what each POST in turn and each read of the chain does, and at what time)
    const RID = J(s.ok);
    const run = (o) => PE.ev(`code(async () => { const real = Date.now, o = { posts: [], dark: false, unheld: false, age: null, ...${J(o)} }, id = await idOf("W"), sent = []; let skew = 0;
      const t = async (m, path, body) => {
        if (path.includes("/e2e/chain")) {
          if (m === "GET") { if (window.dark) throw new Error("offline"); const r = await transport("W")(m, path, body); skew += o.readMs ?? 0; return r; }
          const how = o.posts[sent.length] ?? "real"; sent.push(body); sentF.push(body);
          if (how === "old") return { status: 401, json: { error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" } };
          if (how === 503) return { status: 503, json: { error: "busy" } };
          const r = await transport("W")(m, path, body); if (how === "lost") throw new Error("offline"); return r;
        }
        return transport("W")(m, path, body);
      };
      const k = await K.DeviceKeys.load(id, t), live = k.live.bind(k);
      const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }), key = "E:" + id + ":" + ${RID};
      await new Promise((ok) => { const st = db.transaction("pending", "readwrite").objectStore("pending"), g = st.get(key); g.onsuccess = () => { const p = g.result; if (o.unheld) delete p.pkg.held; if (o.age !== null) p.created = real() - o.age; st.put(p, key).onsuccess = ok; }; });
      const was = (await k.heldEnrollments()).length;
      k.live = async () => {}; window.dark = o.dark; skew = 0; Date.now = () => real() + skew;
      let out; try { out = await k[o.call](${it(s.ok)}); } finally { window.dark = false; k.live = live; Date.now = real; }
      const kept = await new Promise((ok) => { const g = db.transaction("pending").objectStore("pending").get(key); g.onsuccess = () => ok(g.result ?? null); });
      db.close(); return { was, out: Array.isArray(out) ? out.map((x) => x.outcome) : out, sent: sent.length, kept: !!kept, held: kept?.pkg.held ?? null }; })`);
    await PE.ev(`code(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }); const key = "E:" + (await idOf("W")) + ":" + ${RID}; window.savedE = await new Promise((ok) => { const g = db.transaction("pending").objectStore("pending").get(key); g.onsuccess = () => ok(g.result); }); db.close(); return savedE.created; })`);
    const restore = () => PE.ev(`code(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }); const id = await idOf("W"); await new Promise((ok) => { db.transaction("pending", "readwrite").objectStore("pending").put(savedE, "E:" + id + ":" + ${RID}).onsuccess = ok; }); db.close(); return true; })`);
    // (refused for want of a recent sign-in: sent no second time, whatever could be read after)
    for (const dark of [true, false]) {
      const r = await run({ call: "resumeEnrollments", unheld: true, posts: ["old"], dark });
      ok(r.ok?.sent === 1 && J(r.ok.out) === J(["sign_in"]) && r.ok.held === "waits" && (await length()) === n, `E: refused for want of a recent sign-in${dark ? ", the chain unreadable just then" : ""}: one request, and held, though a second would have been taken`, r);
      await restore();
    }
    // (the approval's time is asked before each request: the first at 14:59, the chain read past 15:00)
    {
      const r = await run({ call: "resumeEnrollments", unheld: true, posts: [503], age: 899_000, readMs: 1500 });
      ok(r.ok?.sent === 1 && J(r.ok.out) === J(["stale"]) && !r.ok.kept && (await length()) === n, "E: an approval that runs out between two tries: not sent the second time, and dropped", r);
      await restore();
      const s2 = await run({ call: "resumeEnrollments", unheld: true, posts: [503, 503], age: 800_000 });
      ok(s2.ok?.sent === 2 && J(s2.ok.out) === J(["pending"]) && s2.ok.kept, "E: (its control) one with time left is tried twice, and kept", s2);
      await restore();
    }
    const early = await step(`(k) => k.finishEnrollment(${it(s.ok)})`);
    ok(early.ok?.out === "sign_in" && early.ok.sent === 1 && J(early.ok.held) === HELD, "E: finished too early: asked again, and still kept", early);
    await PE.ev(`(window.old = false, true)`);
    // (copies of the record: one approved too long ago and never refused, one refused and too old, one dated ahead, one dropped)
    const put = `(async (over) => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }); const st = db.transaction("pending", "readwrite").objectStore("pending");
      const key = "E:" + (await_id) + ":"; await new Promise((ok) => { const g = st.get(key + ${J(s.ok)}); g.onsuccess = () => { const p = g.result; const q = { ...p, ...over(p) }; st.put(q, key + q.session).onsuccess = ok; }; }); db.close(); })`;
    const copy = (f) => PE.ev(`code(async () => { const await_id = await idOf("W"); await ${put}(${f}); return true; })`);
    const X = "x".repeat(25) + "a", there = async () => PE.ev(`code(async () => { const id = await idOf("W"); const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); }); const g = db.transaction("pending").objectStore("pending").get("E:" + id + ":" + ${J(X)}); return await new Promise((ok) => { g.onsuccess = () => { db.close(); ok(!!g.result); }; }); })`);
    for (const [what, over] of [
      ["approved 16 minutes ago, its answer lost", `(p) => ({ session: ${J(X)}, created: Date.now() - 16 * 60000, pkg: { ...p.pkg, held: undefined } })`],
      ["refused, and approved 16 minutes ago", `(p) => ({ session: ${J(X)}, created: Date.now() - 16 * 60000 })`],
      ["dated an hour ahead", `(p) => ({ session: ${J(X)}, created: Date.now() + 3600000 })`],
    ]) {
      const put1 = await copy(over), was = await there(), r = await step(`(k) => k.resumeEnrollments()`);
      ok(put1.ok && was.ok === true && r.ok?.sent === 0 && J(r.ok.out) === J([{ session: X, outcome: "stale" }]) && J(r.ok.held) === HELD && (await there()).ok === false && (await length()) === n, `E: an add ${what}: not sent, and dropped`, { was, r });
      await copy(over);
      const f = await step(`(k) => k.finishEnrollment(${it(X)})`);
      ok(f.ok?.sent === 0 && f.ok.out === "stale" && (await length()) === n, `E: nor at the person's word: ${what}`, f);
    }
    await copy(`(p) => ({ session: ${J(X)} })`);
    const drop = await step(`(k) => k.dropEnrollment(${it(X)})`), after = await step(`(k) => k.finishEnrollment(${it(X)})`);
    ok(drop.ok?.sent === 0 && J(drop.ok.held) === HELD && drop.ok.out === "dropped" && after.ok?.sent === 0 && after.ok.out === "stale" && (await length()) === n, "E: one the person dropped is never sent", { drop, after });
    // (finished at the person's word, and the answer lost, with everything after it: still asked about until the chain says)
    const lost = await run({ call: "finishEnrollment", posts: ["lost", 503], dark: true });
    ok(lost.ok?.out === "pending" && lost.ok.held === "waits" && (await length()) === n + 1, "E: finished, and the answer lost: added, and not known here yet", lost);
    const unsure = await run({ call: "dropEnrollment", dark: true });
    ok(unsure.ok?.out === "pending" && unsure.ok.kept && unsure.ok.sent === 0, "E: dropped while the chain can't be read: it can't be told whether it was added, so it stays", unsure);
    const late = await run({ call: "dropEnrollment" });
    ok(late.ok?.out === "done" && !late.ok.kept && late.ok.sent === 0 && (await length()) === n + 1, "E: dropped once it is on the chain: said to be added", late);
    // (its record gone, by another tab or by a page's load just before the click: the chain says, never the missing record)
    for (const [call, dark, want] of [["dropEnrollment", false, "done"], ["finishEnrollment", false, "done"], ["dropEnrollment", true, "pending"], ["finishEnrollment", true, "pending"]]) {
      const r = await PE.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("W"), async (m, path, body) => { if (window.dark && path.includes("/e2e/chain")) throw new Error("offline"); return tf(m, path, body); }), n = sentF.length; window.dark = ${dark}; try { return { out: await k.${call}(${it(s.ok)}), sent: sentF.length - n, held: await k.heldEnrollments() }; } finally { window.dark = false; } })`);
      ok(r.ok?.out === want && r.ok.sent === 0 && J(r.ok.held) === "[]" && (await length()) === n + 1, `E: ${call} with its record gone, ${dark ? "the chain unreadable: not known" : "and the device in the chain: said to be added"}`, r);
    }
    // (two tabs: Don't add it in one, while the other's Finish is at the server: it waits, and says it was added)
    await restore();
    {
      const r = await PE.ev(`code(async () => { const id = await idOf("W"), order = []; let go; const gate = new Promise((ok) => (go = ok));
        const slow = async (m, path, body) => { if (m === "POST" && path.endsWith("/e2e/chain")) { order.push("sent"); await gate; } return tf(m, path, body); };
        const [a, b] = [await K.DeviceKeys.load(id, slow), await K.DeviceKeys.load(id, tf)];
        const fin = a.finishEnrollment(${it(s.ok)}).then((x) => (order.push("finished"), x)); while (!order.length) await new Promise((r) => setTimeout(r, 10));
        const drop = b.dropEnrollment(${it(s.ok)}).then((x) => (order.push("dropped"), x)); await new Promise((r) => setTimeout(r, 300)); go();
        return { fin: await fin, drop: await drop, order }; })`);
      ok(r.ok?.fin === "done" && r.ok.drop === "done" && J(r.ok.order) === J(["sent", "finished", "dropped"]) && (await length()) === n + 1, "E: finished in one tab, dropped in another meanwhile: the second waits for the first, and says that it was added", r);
    }
    await restore();
    const settled = await step(`(k) => k.resumeEnrollments()`);
    ok(settled.ok?.sent === 0 && J(settled.ok.out) === J([{ session: s.ok, outcome: "done" }]) && J(settled.ok.held) === "[]" && (await length()) === n + 1, "E: a page's load finds it on the chain: nothing sent, nothing left to ask", settled);
    ok((await PE.ev(`new Set(sentF).size === 1 && sentF.length >= 9`)) === true, "E: every request of it had the same bytes");
    const nf = await PF.ev(`code(async () => !!(await req.finish(fast)).device.id)`);
    ok(nf.ok === true, "N: becomes the device, having only waited", nf);
    // (the account's 16 setups at once, and one more: said as what it is, by the server's own answer; so is one that is gone)
    const many = await PF.ev(`code(async () => { const id = await idOf("W"), t = transport("W"); await K.resetDevice(id); const s = []; for (let i = 0; i < 16; i++) s.push((await t("POST", "/api/sync/v1/e2e/enroll/" + "abcdefghijklmnop"[i].repeat(25) + "a/1", { msg: "x" })).status); let code = null; try { await K.DeviceKeys.enroll("one more", id, t); } catch (e) { code = e.code; } return { full: s.at(-1), code }; })`);
    ok(many.ok?.full === 413 && many.ok.code === "limit", "N: too many setups at once: refused as that", many);
  }

  // ---- Start over after phase 5 (the person's action): the record goes; a late add is an orphan device, removable
  const PN8 = await open(ON2);
  await PN8.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s11 = await PN8.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("orphan", await idOf("A"), transport("A")); return req.session; })`);
  const e11 = PE.ev(`code(async () => { window.ap11 = await keys.approveEnrollment(${J(s11.ok)}, fast); await ap11.code(fast); await ap11.approve(); return true; })`);
  await PN8.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e11;
  await PN8.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const so = await PN8.ev(`code(async () => { await K.startOverEnrollment(await idOf("A")); return (await K.DeviceKeys.load(await idOf("A"), transport("A"))) === null; })`);
  ok(so.ok === true, "N: Start over (the person's action) erases the record: no device, no pending", so);
  const c11 = await PE.ev(`code(() => ap11.complete(fast))`);
  const orphan = await PE.ev(`code(async () => { const v = await keys.chain(true); return v.device(${J(c11.ok?.device ?? "")}) !== null; })`);
  ok(typeof c11.ok?.device === "string" && orphan.ok === true, "the late add lands as an orphan device in the chain (listed, to be removed by the person)", { c11, orphan });

  // ---- Start over while a load's reconciliation waits on the network (its wrapper request paused after it read the
  //      record): the Start over wins; the paused load and the next load find no device, the add stays an orphan
  const sRace = await PN8.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("race", await idOf("A"), transport("A")); return req.session; })`);
  const eRace = PE.ev(`code(async () => { window.apRace = await keys.approveEnrollment(${J(sRace.ok)}, fast); await apRace.code(fast); await apRace.approve(); return true; })`);
  await PN8.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await eRace;
  await PN8.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const cRace = await PE.ev(`code(() => apRace.complete(fast))`);
  await PN8.ev(`code(async () => {
    const base = transport("A");
    let reached;
    window.reachedRace = new Promise((r) => { reached = r; });
    window.gateRace = new Promise((r) => { window.releaseRace = r; });
    const t = async (...a) => { if (String(a[1]).includes("/wrapper?kind=device")) { reached(); await window.gateRace; } return base(...a); };
    window.loadRace = K.DeviceKeys.load(await idOf("A"), t).then((k) => k === null ? null : "device", (e) => "error:" + e.code);
    return true;
  })`);
  const race = await PN8.ev(`code(async () => {
    await reachedRace;
    await K.startOverEnrollment(await idOf("A"));
    releaseRace();
    const paused = await loadRace;
    const again = await K.DeviceKeys.load(await idOf("A"), transport("A"));
    return { paused, again: again === null ? null : "device" };
  })`);
  ok(typeof cRace.ok?.device === "string" && race.ok?.paused === null && race.ok?.again === null,
    "N: a Start over while a load's reconciliation is paused on the network wins: the paused load and the next find no device", { cRace, race });


  // ---- William's demo pairing: N in Firefox, E in Chromium (Playwright's Firefox, when PLAYWRIGHT names its index.mjs;
  // FIREFOX, optionally, its executable)
  if (process.env.PLAYWRIGHT) {
    const pw = await import(process.env.PLAYWRIGHT);
    const ff = await (pw.firefox ?? pw.default.firefox).launch(process.env.FIREFOX ? { executablePath: process.env.FIREFOX } : {});
    try {
      const page = await ff.newPage();
      await page.goto(ON2 + "/");
      await page.waitForFunction("window.ready === true", null, { timeout: 20000 });
      const FF = { ev: (expr) => page.evaluate(expr) };
      await FF.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
      // (on account B, with its own E device: A's mailbox has had more than its 16 live setups in the last 10 minutes)
      const mkB = await PE.ev(`code(async () => { const r = await K.DeviceKeys.create("laptop", await idOf("B"), transport("B")); await r.confirm(); window.keysB = r.keys; return true; })`);
      ok(mkB.ok === true, "(E: encryption on for account B)", mkB);
      const sf = await FF.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("Firefox", await idOf("B"), transport("B")); return req.session; })`);
      const ef = PE.ev(`code(async () => { window.apf = await keysB.approveEnrollment(${J(sf.ok)}, fast); return await apf.code(fast); })`);
      const nf = await FF.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
      const ec = await ef;
      ok(/^\d{6}$/.test(nf.ok ?? "") && nf.ok === ec.ok, "Firefox (N) and Chromium (E) show the same code", { nf, ec });
      await PE.ev(`code(() => apf.approve())`);
      const fa = FF.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
      const fc = await PE.ev(`code(() => apf.complete(fast))`);
      await fa;
      const ffin = await FF.ev(`code(async () => { const k = await req.finish(fast); return { id: k.device.id, epoch: !!(await k.epochKeys(0)) }; })`);
      ok(ffin.ok?.id === fc.ok?.device && ffin.ok?.epoch === true, "Firefox becomes the device and opens the current epoch", { ffin, fc });
    } finally {
      await ff.close();
    }
  } else console.log("skip Firefox rows (set PLAYWRIGHT to playwright's index.mjs)");

  // ---- reconcile never erases on the server's word: a compacted chain, or a faked entry at h+1, leaves N pending
  const PN9 = await open(ON2);
  await PN9.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s12 = await PN9.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("liar", await idOf("A"), transport("A")); return req.session; })`);
  const e12 = PE.ev(`code(async () => { window.ap12 = await keys.approveEnrollment(${J(s12.ok)}, fast); await ap12.code(fast); await ap12.approve(); return true; })`);
  await PN9.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e12;
  await PN9.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const fakeTail = await PN9.ev(`code(async () => {
    // (the server shows an entry at h+1 that isn't ours and doesn't verify: a forged add of another device)
    const forged = (es) => { const last = JSON.parse(es[es.length - 1]); const f = { ...last, body: { ...last.body, seq: last.body.seq + 1, prev: "A".repeat(43), device: { ...last.body.device, id: "aaaaaaaaaaaaaaaaaaaaaaaaaa" } } }; return [...es, JSON.stringify(f)]; };
    const r = await K.DeviceKeys.load(await idOf("A"), transport("A", { chain: forged })).then(() => "loaded", (e) => e.code);
    // (and a chain shown compacted: its first entry not genesis)
    const r2 = await K.DeviceKeys.load(await idOf("A"), transport("A", { chain: (es) => es.slice(1) })).then(() => "loaded", (e) => e.code);
    return [r, r2];
  })`);
  ok(J(fakeTail.ok) === J(["enroll_pending", "enroll_pending"]), "N: a forged entry at h+1, or a chain shown compacted, leaves it pending (keys kept, nothing erased)", fakeTail);
  {
    const newer = await newerOn(await chainOf("A"));
    const r = await PN9.ev(`code(async () => K.DeviceKeys.load(await idOf("A"), transport("A", { chain: (es) => [...es, ${J(newer.ok)}] })))`);
    const kept = await PN9.ev(`code(async () => K.DeviceKeys.load(await idOf("A"), transport("A")))`);
    ok(r.code === "unsupported_op" && kept.code === "enroll_pending", "N: pending, on a chain a newer client wrote to: update, not an endless 'finishing setup'; its record is kept", { newer: newer.code, r, kept });
  }
  await PE.ev(`code(() => ap12.complete(fast))`);
  const real12 = await PN9.ev(`code(async () => !!(await K.DeviceKeys.load(await idOf("A"), transport("A")))?.device.id)`);
  ok(real12.ok === true, "N: the real add then reconciles to the device", real12);

  // ---- a definitive refusal of the append (4xx, h+1 empty) ends the stored request: not re-sent on every load
  const PN10 = await open(ON2);
  await PN10.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const s13 = await PN10.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("refused", await idOf("A"), transport("A")); return req.session; })`);
  const e13 = PE.ev(`code(async () => {
    const k = await K.DeviceKeys.load(await idOf("A"), transport("A", { post: async () => ({ status: 400, json: { error: { code: "invalid" } } }) }));
    window.ap13 = await k.approveEnrollment(${J(s13.ok)}, fast); await ap13.code(fast); await ap13.approve(); return true; })`);
  await PN10.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await e13;
  await PN10.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const c13 = await PE.ev(`code(() => ap13.complete(fast))`);
  const left13 = await PE.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("A"), transport("A")); return (await k.resumeEnrollments()).length; })`);
  ok(c13.code === "server" && left13.ok === 0, "E: a definitive 4xx with h+1 empty ends the stored request (nothing left to re-send)", { c13, left13 });
  await PN10.ev(`code(async () => K.startOverEnrollment(await idOf("A")))`);

  // ---- resume leaves another tab's live approval alone (its session lock held, before its append)
  const PN11 = await open(ON2);
  await PN11.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  // (on account C, whose mailbox has room: A's has had more than its 16 live setups in the last 10 minutes)
  const mkC = await PE.ev(`code(async () => { const r = await K.DeviceKeys.create("laptop", await idOf("C"), transport("C")); await r.confirm(); window.keysC = r.keys; return true; })`);
  ok(mkC.ok === true, "(E: encryption on for account C)", mkC);
  // (its page reloaded while it waits: the next load gives that up, and nobody is asked about it any more; not while it's open)
  {
    const R = await open(ON2), s = await R.ev(`code(async () => (await K.DeviceKeys.enroll("reloaded", await idOf("C"), transport("C"))).session)`);
    // (what takes the place of an answer, so nobody can give one: enroll-mailbox.ts giveUp)
    const ended = async () => (await PE.ev(`code(async () => (await transport("C")("GET", "/api/sync/v1/e2e/enroll/" + ${J(s.ok)} + "/2")).json.msg ?? null)`)).ok;
    const load = (P) => P.ev(`code(async () => (await K.DeviceKeys.load(await idOf("C"), transport("C"))) === null)`);
    const other = await load(PN11), open1 = [await new Promise((r) => setTimeout(r, 300)).then(ended)], n = R.loads;
    await R.send("Page.navigate", { url: ON2 + "/" });
    for (const t = Date.now(); R.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50));
    await R.until(`window.ready === true`, 10000);
    const again = await load(R);
    for (const t = Date.now(); !(open1[1] = await ended()) && Date.now() - t < 5000; ) await new Promise((r) => setTimeout(r, 100));
    ok(typeof s.ok === "string" && other.ok === true && again.ok === true && open1[0] === null && /ended/.test(open1[1] ?? ""), "N: its page reloaded while it waits: given up by the next load, and no browser is asked about it; another tab's load leaves it alone", { s, other, again, open1 });
  }
  const s14 = await PN11.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("live", await idOf("C"), transport("C")); return req.session; })`);
  const e14 = PE.ev(`code(async () => { window.ap14 = await keysC.approveEnrollment(${J(s14.ok)}, fast); await ap14.code(fast); return true; })`);
  const n14 = await PN11.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  const r14 = await e14;
  ok(r14.ok === true && typeof n14.ok === "string", "(the live approval reached its code)", { s14, r14, n14 });
  const PE4 = await open(OE);
  const res14 = await PE4.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("C"), transport("C")); return await k.resumeEnrollments(); })`);
  const cont14 = await PE.ev(`code(() => ap14.approve())`);
  ok(J(res14.ok) === "[]" && cont14.code === undefined, "E: resume in another tab leaves a live approval (lock held, before its append) alone; it continues", { res14, cont14 });
  await PE.ev(`code(() => ap14.cancel())`);

  // ---- SEC A C1: a server shows a new browser a chain of its own making (account B, never really set up) and a fake
  // approving device E' of its own. Without the person confirming the code ON THE NEW BROWSER, N posts no phase 5 and
  // keeps nothing durable: no commit-uncertain record, no pin, no device.
  const PA = await open(OATT);
  const fakeChain = await PA.ev(`code(async () => {
    window.fake = { entries: [], wrappers: {} };
    // (the attacker's device: genesis for B, kept by the "server" (this transport), never appended for real)
    window.ftr = transport("B", {
      chain: () => fake.entries,
      post: async (body) => { const b = typeof body === "string" ? JSON.parse(body) : body; fake.entries.push(b.entry); return { status: 201, json: {} }; },
    });
    const r = await K.DeviceKeys.create("attacker", await idOf("B"), ftr); await r.confirm(); window.ekeys = r.keys;
    return fake.entries;
  })`);
  ok(Array.isArray(fakeChain.ok) && fakeChain.ok.length === 1, "(the attacker made a self-consistent chain for account B)", fakeChain);
  const PN12 = await open(ON2);
  await PN12.ev(`code(async () => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); await new Promise((ok) => { r.onsuccess = r.onerror = ok; }); return true; })`);
  const sF = await PN12.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("victim", await idOf("B"), transport("B", { chain: () => ${J(fakeChain.ok ?? [])} })); return req.session; })`);
  const eF = PA.ev(`code(async () => { window.apF = await ekeys.approveEnrollment(${J(sF.ok)}, fast); await apF.code(fast); await apF.approve(); return true; })`);
  const nF = await PN12.ev(`code(() => req.code(fast))`);
  const eFr = await eF;
  ok(/^\d{6}$/.test(nF.ok ?? "") && eFr.ok === true, "(the fake E' answered and approved; N shows a code)", { nF, eFr });
  const unconf = await PN12.ev(`code(() => req.approved(fast))`);
  ok(unconf.code === "unconfirmed", "N: without the person confirming the code on this browser, approved() refuses (unconfirmed)", unconf);
  const p5 = await PN12.ev(`(async () => (await fetch("/api/sync/v1/e2e/enroll/${sF.ok}/5", { headers: { "x-test-as": "B" } })).status)()`);
  const durable = await PN12.ev(`(async () => {
    const d = await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); });
    const tx = d.transaction(["devices", "pins", "pending"], "readonly");
    const acct = await idOf("B");
    const g = (s, k) => new Promise((ok) => { const q = tx.objectStore(s).get(k); q.onsuccess = () => ok(q.result ?? null); });
    const out = { device: await g("devices", acct), pin: await g("pins", acct), pending: await g("pending", "N:" + acct) };
    d.close();
    return { device: out.device, pin: out.pin, commit: out.pending?.commit ?? null };
  })()`);
  ok(p5 === 404 && durable.device === null && durable.pin === null && durable.commit === null, "N: no phase 5 posted, and no commit-uncertain record, pin or device kept", { p5, durable });
  await PN12.ev(`code(() => req.cancel())`);
  await PA.ev(`code(() => apF.cancel())`);

  // ---- an IndexedDB written by version 1 opens under version 2 with its device and pin unchanged
  const PV = await open(ON2);
  const upg = await PV.ev(`(async () => {
    await new Promise((ok) => { const r = indexedDB.deleteDatabase("sagebrush-e2e-v1"); r.onsuccess = r.onerror = ok; });
    await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1", 1); r.onupgradeneeded = () => { r.result.createObjectStore("devices"); r.result.createObjectStore("pins"); };
      r.onsuccess = () => { const tx = r.result.transaction(["devices", "pins"], "readwrite"); tx.objectStore("devices").put({ id: "d", marker: 1 }, "acct"); tx.objectStore("pins").put({ seq: 3, hash: "h", generation: "g" }, "acct"); tx.oncomplete = () => { r.result.close(); ok(); }; }; r.onerror = no; });
    await code(() => K.startOverEnrollment("acct"));
    return await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const d = r.result; const tx = d.transaction(["devices", "pins"], "readonly");
      const a = tx.objectStore("devices").get("acct"), b = tx.objectStore("pins").get("acct"); tx.oncomplete = () => { const out = { v: d.version, stores: [...d.objectStoreNames], dev: a.result, pin: b.result }; d.close(); ok(out); }; }; });
  })()`);
  ok(upg.v === 2 && upg.stores.includes("pending") && upg.dev?.marker === 1 && upg.pin?.seq === 3, "a version 1 database opens as version 2: the pending store added, devices and pins untouched", upg);
  // ---- the "gone" erase is a compare-and-delete: another entry takes h+1, and while the losing N's reconciliation is
  //      paused on the chain (after it read its record) the person chooses Start over and begins a new setup; the
  //      paused reconciliation must not erase the new setup's record
  // (on its own account D: every record is keyed by account, so the shared origins' other rows are untouched)
  const mkD = await PE.ev(`code(async () => { const r = await K.DeviceKeys.create("laptop", await idOf("D"), transport("D")); await r.confirm(); window.keysD = r.keys; return true; })`);
  ok(mkD.ok === true, "(E: encryption on for account D)", mkD);
  const PGw = await open(ON);
  const PGl = await open(ON2);
  const sGl = await PGl.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("loser", await idOf("D"), transport("D")); return req.session; })`);
  const sGw = await PGw.ev(`code(async () => { window.req = await K.DeviceKeys.enroll("winner", await idOf("D"), transport("D")); return req.session; })`);
  const PEg = await open(OE);
  const eGw = PE.ev(`code(async () => { window.apGw = await keysD.approveEnrollment(${J(sGw.ok)}, fast); await apGw.code(fast); await apGw.approve(); return true; })`);
  const eGl = PEg.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("D"), transport("D")); window.apGl = await k.approveEnrollment(${J(sGl.ok)}, fast); await apGl.code(fast); await apGl.approve(); return true; })`);
  await PGl.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`); await PGw.ev(`code(() => req.code(fast).then((c) => (window.lastCode = c)))`);
  await eGw; await eGl;
  await PGl.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`); await PGw.ev(`code(() => (req.confirmCode(window.lastCode), req.approved(fast)))`);
  const cGw = await PE.ev(`code(() => apGw.complete(fast))`);
  const cGl = await PEg.ev(`code(() => apGl.complete(fast))`);
  await PGl.ev(`code(async () => {
    const base = transport("D");
    let reached, chains = 0;
    window.reachedGone = new Promise((r) => { reached = r; });
    window.gateGone = new Promise((r) => { window.releaseGone = r; });
    // (load reads the chain once before it reads the record, and reconcileN once after: pause the second)
    const t = async (...a) => { if (String(a[1]).includes("/chain?from=0") && ++chains === 2) { reached(); await window.gateGone; } return base(...a); };
    window.loadGone = K.DeviceKeys.load(await idOf("D"), t).then((k) => k === null ? null : "device", (e) => "error:" + e.code);
    return true;
  })`);
  const gone2 = await PGl.ev(`code(async () => {
    await reachedGone;
    const id = await idOf("D");
    await K.startOverEnrollment(id);
    window.next = await K.DeviceKeys.enroll("next", id, transport("D"));
    releaseGone();
    const paused = await loadGone;
    const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const rec = await new Promise((ok, no) => { const q = db.transaction("pending").objectStore("pending").get("N:" + id); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    db.close();
    const kept = rec?.session === next.session;
    await next.cancel();
    return { paused, kept };
  })`);
  ok(typeof cGw.ok?.device === "string" && cGl.code === "stale" && gone2.ok?.paused === null && gone2.ok?.kept === true,
    "N: a reconciliation that finds another entry at h+1 erases only its own record: a new setup begun while it waited is kept", { cGw, cGl, gone2 });
  // ---- pending-record ownership before phase 5: a handle cleans up only its own session's record
  const own = await PGl.ev(`code(async () => {
    const id = await idOf("D");
    const rec = async () => {
      const db = await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const v = await new Promise((ok, no) => { const q = db.transaction("pending").objectStore("pending").get("N:" + id); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
      db.close();
      return v?.session ?? null;
    };
    // (an obsolete handle's cancel: the replacement's record is kept; the replacement's own cancel removes it)
    const one = await K.DeviceKeys.enroll("one", id, transport("D"));
    const two = await K.DeviceKeys.enroll("two", id, transport("D"));
    await one.cancel();
    const afterOld = (await rec()) === two.session;
    await two.cancel();
    const afterOwn = (await rec()) === null;
    // (a start whose first mailbox post fails after a replacement took the record: its cleanup keeps the replacement's)
    let reachedA, failA;
    const atPost = new Promise((r) => { reachedA = r; });
    const gate = new Promise((r) => { failA = r; });
    const base = transport("D");
    const tA = async (...a) => { if (a[0] === "POST" && String(a[1]).includes("/e2e/enroll/") && String(a[1]).endsWith("/1")) { reachedA(); await gate; return { status: 500, json: {} }; } return base(...a); };
    const startA = K.DeviceKeys.enroll("x", id, tA).then(() => "fulfilled", (e) => "rejected:" + (e?.code ?? e));
    await atPost;
    const b = await K.DeviceKeys.enroll("y", id, transport("D"));
    failA();
    const a = await startA;
    const raced = a.startsWith("rejected") && (await rec()) === b.session;
    await b.cancel();
    return { afterOld, afterOwn, raced, a };
  })`);
  ok(own.ok?.afterOld === true && own.ok?.afterOwn === true && own.ok?.raced === true,
    "N: before phase 5 a handle removes only its own session's record (an obsolete handle's cancel; a failed start after a replacement)", own);

  // ---- (review round 1) the commit boundaries honour a Cancel, a failed start leaves no record, and a setup another
  // tab finished first is the device here (account F)
  await PE.ev(`code(async () => { const m = await K.DeviceKeys.create("desk", await idOf("F"), transport("F")); await m.confirm(); window.kF = m.keys; return true; })`);
  await PN.ev(`(() => {
    window.pendingKeys = () => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; q.onerror = () => rej(q.error); }; });
    window.onRead = (n, f) => async (m, p, b) => { const r = await transport("F")(m, p, b); if (m === "GET" && new RegExp("/e2e/enroll/[^/]+/" + n + "$").test(p) && r.status === 200) f(); return r; };
    return true; })()`);
  await PE.ev(`(() => {
    window.pendingKeys = () => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pending").objectStore("pending").getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; q.onerror = () => rej(q.error); }; });
    window.onRead = (n, f) => async (m, p, b) => { const r = await transport("F")(m, p, b); if (m === "GET" && new RegExp("/e2e/enroll/[^/]+/" + n + "$").test(p) && r.status === 200) f(); return r; };
    return true; })()`);
  // (N and E up to the code, both confirmed: N with transport tN, E with a device loaded with transport tE)
  const pairUp = async (tN, tE) => {
    const s = await PN.ev(`code(async () => { window.rq = await K.DeviceKeys.enroll("f", await idOf("F"), ${tN}); return rq.session; })`);
    const e = PE.ev(`code(async () => { const k = await K.DeviceKeys.load(await idOf("F"), ${tE}); window.apF = await k.approveEnrollment(${J(s.ok)}, fast); return true; })`);
    const nc = PN.ev(`code(() => rq.code(fast).then((c) => (window.cF = c)))`);
    await e;
    await PE.ev(`code(() => apF.code(fast))`);
    await nc;
    await PN.ev(`code(() => rq.confirmCode(cF))`);
    return s.ok;
  };
  {
    // (a) N's Cancel as phase 4 arrives: approved() refuses before its commit; no phase 5, no commit record
    await PN.ev(`(window.ctlN = new AbortController(), true)`);
    const s = await pairUp(`onRead(4, () => ctlN.abort())`, `transport("F")`);
    await PE.ev(`code(() => apF.approve())`);
    const n = await PN.ev(`code(async () => { let code = null; try { await rq.approved({ ...fast, signal: ctlN.signal }); } catch (e) { code = e.code; }
      const p5 = (await fetch("/api/sync/v1/e2e/enroll/${s}/5", { headers: { "x-test-as": "F" } })).status;
      await rq.cancel().catch(() => {}); const idF = await idOf("F"); return { code, p5, left: (await pendingKeys()).filter((k) => String(k).includes(idF) && !String(k).startsWith("O:")).length }; })`);
    await PE.ev(`code(() => apF.cancel())`);
    ok(n.ok?.code === "cancelled" && n.ok?.p5 === 404 && n.ok?.left === 0, "N: a Cancel as the approval arrives is honoured before the commit: approved() refuses, no last step is posted, nothing is left pending (but that it was begun here)", n);
  }
  {
    // (b) E's Cancel as phase 5 arrives: complete() refuses before storing the add; nothing is appended
    const before = (await chainOf("F")).entries.length;
    await PE.ev(`(window.ctlE = new AbortController(), true)`);
    await pairUp(`transport("F")`, `onRead(5, () => ctlE.abort())`);
    await PE.ev(`code(() => apF.approve())`);
    await PN.ev(`code(() => rq.approved(fast))`);
    const e = await PE.ev(`code(async () => { let code = null; try { await apF.complete({ ...fast, signal: ctlE.signal }); } catch (x) { code = x.code; } await apF.cancel().catch(() => {}); const idF = await idOf("F"); return { code, left: (await pendingKeys()).filter((k) => String(k).startsWith("E:" + idF)).length }; })`);
    const after = (await chainOf("F")).entries.length;
    await PN.ev(`code(async () => K.startOverEnrollment(await idOf("F")))`);
    ok(e.ok?.code === "cancelled" && e.ok?.left === 0 && after === before, "E: a Cancel as the new browser's answer arrives is honoured before the add is stored: nothing appended, nothing pending", { e, before, after });
  }
  {
    // (b2, SEC B round 2) E's Cancel later, while the add is signed and the epoch wrapped (its wrapper read): still
    // honoured before the add is stored
    const before = (await chainOf("F")).entries.length;
    await PE.ev(`(window.ctlW = new AbortController(), true)`);
    await pairUp(`transport("F")`, `(async (m, p, b) => { const r = await transport("F")(m, p, b); if (m === "GET" && p.includes("/e2e/wrapper")) ctlW.abort(); return r; })`);
    await PE.ev(`code(() => apF.approve())`);
    await PN.ev(`code(() => rq.approved(fast))`);
    const e = await PE.ev(`code(async () => { let code = null; try { await apF.complete({ ...fast, signal: ctlW.signal }); } catch (x) { code = x.code; } await apF.cancel().catch(() => {}); const idF = await idOf("F"); return { code, left: (await pendingKeys()).filter((k) => String(k).startsWith("E:" + idF)).length }; })`);
    const after = (await chainOf("F")).entries.length;
    await PN.ev(`code(async () => K.startOverEnrollment(await idOf("F")))`);
    ok(e.ok?.code === "cancelled" && e.ok?.left === 0 && after === before, "E: a Cancel while the add is being signed and wrapped is still honoured before it is stored: nothing appended, nothing pending", { e, before, after });
  }
  {
    // (b3, SEC B round 2) the commit hook: called once, before the durable record, in the same tick as the last Cancel
    // check; a Cancel from inside it (as late as a click could be) changes nothing: the add lands
    const before = (await chainOf("F")).entries.length;
    await pairUp(`transport("F")`, `transport("F")`);
    await PE.ev(`code(() => apF.approve())`);
    const n = PN.ev(`code(async () => { const ctl = new AbortController(); let calls = 0; await rq.approved({ ...fast, signal: ctl.signal, onCommit: () => { calls++; ctl.abort(); } }); return calls; })`);
    const e = await PE.ev(`code(async () => { const ctl = new AbortController(); let calls = 0, phaseAt = null; const idF = await idOf("F");
      const r = await apF.complete({ ...fast, signal: ctl.signal, onCommit: () => { calls++; ctl.abort(); phaseAt = pendingKeys(); } });
      return { device: r.device, calls, before: (await phaseAt).filter((k) => String(k).startsWith("E:" + idF)).length }; })`);
    const nn = await n;
    const fin = await PN.ev(`code(async () => (await rq.finish(fast)).device.id)`);
    const after = (await chainOf("F")).entries.length;
    // (this browser is a device of F now: reset it, so the next rows start from a browser with none)
    await PN.ev(`code(async () => K.resetDevice(await idOf("F")))`);
    ok(nn.ok === 1 && e.ok?.calls === 1 && typeof e.ok?.device === "string" && fin.ok === e.ok.device && after === before + 1, "the commit hook runs once on each side, after the last Cancel check; a Cancel from inside it changes nothing: the add lands and the new browser becomes that device", { nn, e, fin, before, after });
  }
  {
    // (c) E's phase-2 post fails: the start throws and leaves no record
    const ns = await PN.ev(`code(async () => { window.rqc = await K.DeviceKeys.enroll("g", await idOf("F"), transport("F")); return rqc.session; })`);
    const r = await PE.ev(`code(async () => {
      const t = async (m, p, b) => (m === "POST" && p.includes("/e2e/enroll/") && p.endsWith("/2") ? { status: 503, json: {} } : transport("F")(m, p, b));
      const k = await K.DeviceKeys.load(await idOf("F"), t);
      let code = null; try { await k.approveEnrollment(${J(ns.ok)}, fast); } catch (e) { code = e.code; }
      const idF = await idOf("F"); const left = (await pendingKeys()).filter((x) => String(x).startsWith("E:" + idF)).length;
      return { code, left };
    })`);
    await PN.ev(`code(() => rqc.cancel())`);
    ok(r.ok?.code === "server" && r.ok?.left === 0, "E: a start whose first post fails throws and leaves no pending record", r);
  }
  {
    // (d) another tab of the new browser reconciles the add first: the original finish() returns that device
    await pairUp(`transport("F")`, `transport("F")`);
    await PE.ev(`code(() => apF.approve())`);
    await PN.ev(`code(() => rq.approved(fast))`);
    const done = await PE.ev(`code(() => apF.complete(fast))`);
    const r = await PN.ev(`code(async () => {
      const other = await K.DeviceKeys.load(await idOf("F"), transport("F"));
      const mine = await rq.finish(fast);
      return { other: other?.device.id, mine: mine.device.id };
    })`);
    ok(typeof done.ok?.device === "string" && r.ok?.other === done.ok.device && r.ok?.mine === done.ok.device, "N: another tab reconciled the add first; the original setup's finish() returns that same device instead of waiting", { done, r });
  }
} finally {
  await B.close?.();
  for (const s of servers) s.close();
  await mf.dispose();
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
