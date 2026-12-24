// ci: web-sync.5 order=23 chrome
// The page's E2E keys as the UI sees them, part 1 (web/workspace/e2e/page-keys.ts; page-keys-interface.ts; notes
// provisioned-machine-enrollment r12.1, r12.2), in headless Chromium with real WebCrypto and IndexedDB, against the
// sync server's key chain in Miniflare:
//   - devices() from this device's own replay: kind, added at Start or by the card, the reservation, a fingerprint;
//   - removeDevice: one entry that removes the device and starts the next epoch (its keyring carrying the old secret,
//     wrapped to every remaining device and the recovery key); rotate: false, itself and an unknown device refused;
//   - the Start intent: single-use, bound once, 10 minutes; the auto-sign conditions, in their order; a pending
//     enrollment that didn't arrive over the H1 channel is never signed (not-h1), and approve() throws for it;
//   - token_used: the device THIS page's replay shows as auto-signed for that reservation is removed with a new
//     epoch; a card-approved one, or another reservation's, is left alone; two Start devices sharing a reservation
//     are both removed;
//   - a tap's fields are type-checked and read once (anything else refused, never coerced); a removal whose answer
//     is lost keeps its exact request, and the retry after a reload re-sends those bytes.
//   CHROME=google-chrome node web/workspace/test-e2e-page-keys.mjs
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

const SITE = "https://sagebrush.test";
const A = "9a6e0000-0001-4e2e-8e2e-e2e2e2e2e201";
const script = execFileSync("bun", ["build", join(here, "../sync/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4321"),
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: A, SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" },
  }],
}));
const db = await mf.getD1Database("SHARE_DB", "on");
{
  const mig = join(here, "../share/migrations");
  for (const m of readdirSync(mig).filter((f) => f.endsWith(".sql")).sort())
    for (const s of readFileSync(join(mig, m), "utf8").replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean)) await db.prepare(s).run();
}
const at = (path, init = {}) => dispatch(mf, SITE + path, { redirect: "manual", ...init });
const session = (await at("/auth/dev", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: A }) })).headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
ok((await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: session, origin: SITE, "content-type": "application/json" }, body: "{}" })).status === 200, "(sync on)");
const chainOf = async () => (await (await at("/api/sync/v1/e2e/chain?from=0", { headers: { cookie: session, origin: SITE } })).json());

const dir = mkdtempSync(join(tmpdir(), "sb-page-keys-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as K from ${J(join(here, "e2e", "device-keys.ts"))};`,
  `export * as PK from ${J(join(here, "e2e", "page-keys.ts"))};`,
  `export { e2eAccountOf } from ${J(join(here, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
  `export { e2eCore } from ${J(join(here, "e2e", "core-ready.ts"))};`,
  `export { hpke } from ${J(join(here, "e2e", "hpke.ts"))};`,
  `export { asKey } from ${J(join(here, "fleet", "core", "ed25519.mjs"))};`,
  `export { b64, newId } from ${J(join(here, "fleet", "core", "bytes.mjs"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.code = async (f) => { try { return { ok: await f() }; } catch (e) { return { code: e?.code ?? String(e?.message ?? e) }; } };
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
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await at(u.pathname + u.search, { method: req.method, headers: { cookie: session, origin: SITE, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: ORIGIN + "/" });
  await P.until(`window.ready === true`, 15000);

  // ---- this browser's device, and two machines added by it: one at Start, one by the card
  const setup = await P.ev(`code(async () => {
    window.acct = e2eAccountOf(await accountHash(${J(A)}));
    const made = await K.DeviceKeys.create("laptop", acct); await made.confirm();
    window.startM = await addMachine(acct, "gpu-a100", { reservation: "res-1", instance: "i-01", retire_on: "reservation-retired", approved: "start" });
    window.cardM = await addMachine(acct, "gpu-l4", { reservation: "res-2", instance: null, retire_on: null, approved: "card" });
    window.pk = new PK.PageKeysImpl(await K.DeviceKeys.load(acct));
    return { me: pk.device.id };
  })`);
  ok(typeof setup.ok?.me === "string", "setup: this browser's device, a machine added at Start and one by the card", setup);

  // ---- devices(): from this device's own replay
  {
    const r = await P.ev(`code(async () => (await pk.devices()).map((d) => ({ ...d })))`);
    const list = r.ok ?? [];
    const me = list.find((d) => d.current), s = list.find((d) => d.name === "gpu-a100"), c = list.find((d) => d.name === "gpu-l4");
    ok(list.length === 3 && me?.kind === "browser" && !me.addedAtStart && me.reservation === null, "devices(): three current devices; this browser is marked current", list);
    ok(s?.kind === "provisioned" && s.addedAtStart === true && s.reservation === "res-1" && c?.addedAtStart === false && c.reservation === "res-2", "devices(): added at Start and the reservation, from the add each device's entry records (start, card)", { s, c });
    ok(list.every((d) => /^[A-Z2-7]{4}(-[A-Z2-7]{4}){4}$/.test(d.fingerprint)) && new Set(list.map((d) => d.fingerprint)).size === 3, "devices(): each has its own fingerprint, 20 base32 characters in groups of four", list.map((d) => d.fingerprint));
    const again = await P.ev(`code(async () => (await pk.devices()).map((d) => d.fingerprint).join())`);
    ok(again.ok === list.map((d) => d.fingerprint).join(), "a fingerprint is the same each time (computed from the keys)");
  }

  // ---- the Start intent: single-use, bound once, 10 minutes
  {
    const r = await P.ev(`code(async () => {
      // (the clock read on both sides of startIntent: its 10 minutes counted from a moment between them, however long
      //  the call took on a loaded host)
      const before = Date.now(), a = pk.startIntent(), after = Date.now(), b = pk.startIntent();
      const out = { distinct: a.id !== b.id && /^[a-z2-7]{26}$/.test(a.id), unbound: a.reservation === null, from: a.expires - before, to: a.expires - after };
      a.bind("res-x"); out.bound = a.reservation;
      try { a.bind("res-y"); out.second = "bound"; } catch { out.second = "threw"; }
      b.cancel(); try { b.bind("res-z"); out.afterCancel = "bound"; } catch { out.afterCancel = "threw"; }
      return out;
    })`);
    const o = r.ok ?? {};
    ok(o.distinct && o.unbound && o.from >= 600_000 && o.to <= 600_000, "an intent: a fresh 128-bit id, unbound, valid 10 minutes from its making", o);
    ok(o.bound === "res-x" && o.second === "threw" && o.afterCancel === "threw", "an intent binds once; a second bind, or one after cancel, throws", o);
  }

  // ---- the auto-sign conditions: a pending enrollment not from the H1 channel is never signed; approve() throws
  {
    const r = await P.ev(`code(async () => {
      const before = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const it = pk.startIntent(); it.bind("res-9");
      const p = { session: "s1", intent: it.id, reservation: "res-9", instance: null, kind: "provisioned", fingerprint: "AAAA-AAAA-AAAA-AAAA-AAAA", name: "gpu" };
      const notH1 = await pk.enrollAtStart(it, p);
      const notProv = await pk.enrollAtStart(it, { ...p, kind: "browser" });
      let threw = null; try { await pk.approve(p); } catch (e) { threw = e.code; }
      let threw2 = null; try { await pk.approve({ ...p, kind: "browser" }); } catch (e) { threw2 = e.code; }
      const after = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      return { notH1, notProv, threw, threw2, appended: after - before };
    })`);
    const o = r.ok ?? {};
    ok(o.notH1?.why === "not-h1" && o.notProv?.why === "not-provisioned", "enrollAtStart: a key not from the H1 channel is refused not-h1; a non-provisioned one not-provisioned (r12.2)", o);
    ok(o.threw === "not-h1" && o.threw2 === "not-provisioned" && o.appended === 0, "approve() throws for both, and nothing is appended (r12.2)", o);
  }

  // ---- the conditions in order, over tapped pending enrollments (the add itself a stand-in until part 2's relay)
  {
    const r = await P.ev(`code(async () => {
      let t = 1_000_000; const calls = [];
      const k = new PK.PageKeysImpl(await K.DeviceKeys.load(acct), { now: () => t, enroll: async (p, prov) => { calls.push({ session: p.session, ...prov }); return { device: "dev-" + p.session }; } });
      const it = k.startIntent();
      const mk = (o) => ({ session: "s", intent: it.id, reservation: "res-7", instance: "i-9", kind: "provisioned", fingerprint: "F", name: "gpu", ...o });
      const tap = (o) => k.admitTapped(mk(o));
      const seen = []; k.onPending((p) => seen.push(p.session));
      const out = {};
      const p1 = tap({ session: "s1" });
      out.notBound = (await k.enrollAtStart(it, p1)).why;
      it.bind("res-7");
      out.noIntent = (await k.enrollAtStart(it, tap({ session: "s0", intent: null }))).why;
      out.otherPage = (await k.enrollAtStart(k.startIntent(), p1)).why;
      out.foreign = (await k.enrollAtStart({ id: it.id, reservation: "res-7", expires: t + 1, bind() {}, cancel() {} }, p1)).why;
      out.otherRes = (await k.enrollAtStart(it, tap({ session: "s1b", reservation: "res-8" }))).why;
      out.notFirst = (await k.enrollAtStart(it, tap({ session: "s2" }))).why;
      out.ok = await k.enrollAtStart(it, p1);
      out.used = (await k.enrollAtStart(it, p1)).why;
      const it2 = k.startIntent(); it2.bind("res-7");
      t += 10 * 60_000 + 1;
      out.expired = (await k.enrollAtStart(it2, k.admitTapped(mk({ session: "s9", intent: it2.id })))).why;
      // (SEC B C1: the caller's own object, changed after its tap, is not what was vouched for: only the copy the tap
      //  returned is H1, and that copy can't be changed)
      const it4 = k.startIntent(); it4.bind("res-4");
      const raw = mk({ session: "m1", intent: it4.id, reservation: "res-4" });
      const snap = k.admitTapped(raw);
      raw.session = "m2"; raw.reservation = "res-4";
      out.rawAfter = (await k.enrollAtStart(it4, raw)).why;
      try { await k.approve(raw); out.rawApprove = "approved"; } catch (e) { out.rawApprove = e.code; }
      try { snap.session = "evil"; } catch { /* frozen: refused in strict code */ }
      out.snapFrozen = Object.isFrozen(snap) && snap.session === "m1" && snap !== raw;
      out.published = (await k.pending()).some((p) => p === snap) && !(await k.pending()).some((p) => p === raw);
      const nCalls = calls.length;
      out.snapOk = await k.enrollAtStart(it4, snap);
      out.snapCall = calls.slice(nCalls).map((c) => c.session);
      // (with the add available, a pending enrollment that didn't come through the tap is still never signed)
      const it3 = k.startIntent(); it3.bind("res-3");
      const untapped = mk({ session: "u1", intent: it3.id, reservation: "res-3" });
      out.untapped = (await k.enrollAtStart(it3, untapped)).why;
      try { await k.approve(untapped); out.untappedApprove = "approved"; } catch (e) { out.untappedApprove = e.code; }
      // (#3744: every field type-checked and read once; anything else refused, never coerced ("undefined"), nor kept)
      const nPending = (await k.pending()).length;
      out.badTaps = [{ session: undefined }, { session: "" }, { session: 7 }, { intent: undefined }, { intent: 5 }, { reservation: undefined }, { reservation: "" },
        { instance: undefined }, { instance: {} }, { kind: "browser" }, { kind: undefined }, { fingerprint: null }, { name: undefined }].map((o) => {
        try { k.admitTapped(mk(o)); return "admitted"; } catch (e) { return e.code; }
      });
      for (const g of [null, "s"]) try { k.admitTapped(g); out.badTaps.push("admitted"); } catch (e) { out.badTaps.push(e.code); }
      out.badKept = (await k.pending()).length - nPending;
      let reads = 0;
      const tricky = mk({ session: "g1", reservation: "res-g" });
      Object.defineProperty(tricky, "intent", { enumerable: true, get() { reads++; return reads === 1 ? it.id : 42; } });
      const g = k.admitTapped(tricky);
      out.readOnce = reads === 1 && g.intent === it.id;
      out.nulls = (() => { const q = k.admitTapped(mk({ session: "n1", intent: null, instance: null })); return q.intent === null && q.instance === null; })();
      return { out, calls, seen };
    })`);
    const { out = {}, calls = [], seen = [] } = r.ok ?? {};
    ok(out.notBound === "not-bound" && out.noIntent === "no-intent" && out.otherPage === "other-page" && out.foreign === "other-page" && out.otherRes === "other-reservation" && out.notFirst === "not-first",
      "each condition refuses with its reason: not-bound before bind, no-intent, another page's intent, an intent this page didn't make, another reservation, not the first key for N", { out, r });
    ok(out.ok?.ok === true && out.ok.device === "dev-s1" && out.used === "used" && out.expired === "expired", "the first tapped key for a bound, live intent is signed, once; N is then spent (used); an intent past 10 minutes is refused (expired)", out);
    ok(out.rawAfter === "not-h1" && out.rawApprove === "not-h1" && out.snapFrozen && out.published && out.snapOk?.ok === true && J(out.snapCall) === J(["m1"]), "the tap keeps and publishes a frozen copy: the caller's own object, changed afterwards, is not-h1 for enrollAtStart and approve(); the copy signs once, with the values it had at the tap (SEC B C1)", out);
    ok(out.untapped === "not-h1" && out.untappedApprove === "not-h1", "with the add available, a pending enrollment that didn't arrive over the H1 channel is still refused not-h1, and approve() throws (r12.2)", out);
    ok(calls.length === 2 && calls[0].approved === "start" && calls[0].retire_on === "reservation-retired" && calls[0].reservation === "res-7" && calls[0].instance === "i-9", "the add at Start carries approved: start and the retirement policy (r12.1)", calls);
    ok(seen.includes("s1") && seen.includes("s2"), "onPending is told of each tapped enrollment as it arrives", seen);
    ok(out.badTaps?.length === 15 && out.badTaps.every((c) => c === "bad_form") && out.badKept === 0, "a tap with a field of the wrong type, an empty session or reservation, another kind, or no object at all is refused (bad_form) and not kept, never coerced (#3744)", out.badTaps);
    ok(out.readOnce === true && out.nulls === true, "a tap reads each field once (a getter can't answer the check and the copy differently); a null intent and instance stay null (#3744)", out);
  }

  // ---- removeDevice: rotate false, itself and an unknown device refused, nothing appended
  {
    const r = await P.ev(`code(async () => {
      const n0 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const out = {};
      for (const [k, f] of [["noRotate", () => pk.removeDevice(cardM, { rotate: false, reason: "person" })], ["self", () => pk.removeDevice(pk.device.id, { rotate: true, reason: "person" })], ["unknown", () => pk.removeDevice(newId(), { rotate: true, reason: "person" })]]) {
        try { await f(); out[k] = "removed"; } catch (e) { out[k] = e.code; }
      }
      out.appended = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length - n0;
      return out;
    })`);
    const o = r.ok ?? {};
    ok(o.noRotate === "bad_form" && o.self === "bad_form" && o.unknown === "device_unknown" && o.appended === 0, "removal refused without rotation, of this device itself, and of a device that isn't current; nothing appended", o);
  }

  const PK_TEXT = await P.ev(`({ hit: PK.TOKEN_USED_TEXT, none: PK.TOKEN_USED_NONE })`);
  // ---- token_used: another reservation's, or a card-approved device's, removes nothing; the Start device's is removed
  {
    const r = await P.ev(`code(async () => {
      const warned = []; pk.onTokenUsed((w) => warned.push({ ...w }));
      const n0 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const other = await pk.tokenUsed("res-none");
      const card = await pk.tokenUsed("res-2");
      const n1 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const epochBefore = (await (await K.DeviceKeys.load(acct)).chain(true)).currentEpoch;
      const hit = await pk.tokenUsed("res-1");
      const nHit = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const again = await pk.tokenUsed("res-1");
      const nAgain = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const keys = await K.DeviceKeys.load(acct);
      const view = await keys.chain(true);
      const c = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json;
      const last = JSON.parse(c.entries.at(-1)).body;
      return { other, card, n0, n1, hit, epochBefore, epochAfter: view.currentEpoch, startGone: view.device(startM)?.removed != null, cardKept: view.device(cardM)?.removed === null,
        lastOp: last.op, lastRemove: last.remove, again, appendedAgain: nAgain - nHit, newEpoch: !!(await keys.epochKeys(view.currentEpoch)), oldEpoch: !!(await keys.epochKeys(epochBefore)), warned,
        listed: (await pk.devices()).map((d) => d.name).sort() };
    })`);
    const o = r.ok ?? {};
    ok(o.other?.removed === null && o.card?.removed === null && o.n1 === o.n0, "token_used for another reservation, or for a card-approved device: nothing removed, nothing appended", o);
    ok(o.hit?.removed !== null && o.lastOp === "remove" && o.lastRemove === o.hit?.removed && o.startGone && o.cardKept, "token_used for the reservation of a device added at Start: that device, as this page's replay names it, is removed", o);
    ok(o.again?.removed === o.hit?.removed && o.again?.text === PK_TEXT.hit && o.appendedAgain === 0, "the report delivered again after the removal is on the chain: the same device and words, nothing signed", { again: o.again, appendedAgain: o.appendedAgain });
    ok(o.epochAfter === o.epochBefore + 1 && o.newEpoch && o.oldEpoch, "the removal started the next epoch: this device opens it, and still opens the one before through the keyring", { before: o.epochBefore, after: o.epochAfter, newEpoch: o.newEpoch, oldEpoch: o.oldEpoch });
    ok(o.warned?.length === 4 && o.warned[2].removed === o.hit?.removed && o.warned[2].text === PK_TEXT.hit && o.warned[0].text === PK_TEXT.none, "the UI is warned each time, with the removed device (or null) and r10's words", o.warned);
    ok(J(o.listed) === J(["gpu-l4", "laptop"]), "devices() no longer lists the removed machine", o.listed);
  }

  // ---- removeDevice by the person: the card-approved machine, with rotation
  {
    const r = await P.ev(`code(async () => { await pk.removeDevice(cardM, { rotate: true, reason: "person" }); return (await pk.devices()).map((d) => d.name); })`);
    ok(J(r.ok) === J(["laptop"]), "removeDevice by the person: the machine goes, with a new epoch", r);
    const c = await chainOf();
    const ops = c.entries.map((e) => JSON.parse(e).body.op);
    ok(J(ops) === J(["genesis", "add", "add", "remove", "remove"]), "the chain: genesis, two adds, two removals (each its own epoch)", ops);
  }

  // ---- (review round 1) devices() hands out copies: changing a listed key changes nothing this device verifies with;
  // a Start device's retirement policy reads as it was signed
  {
    const r = await P.ev(`code(async () => {
      const m = await addMachine(acct, "gpu-r", { reservation: "res-r", instance: null, retire_on: "reservation-retired", approved: "start" });
      const keys = await K.DeviceKeys.load(acct);
      const listed = (await keys.devices()).find((x) => x.device.id === m).device;
      const policy = listed.provisioned?.retireOn;
      const before = await keys.chain();
      listed.sign.fill(0);
      const head = before.head, a = before.signerAt(head, m), b = (await keys.chain()).signerAt(head, m);
      return { policy, a: a && a.some((x) => x !== 0), b: b && b.some((x) => x !== 0), m };
    })`);
    ok(r.ok?.policy === "reservation-retired" && r.ok?.a === true && r.ok?.b === true, "devices() hands out copies (zeroing a listed key leaves the verified key intact, in an old view and a new one); the retirement policy reads as signed", r);
  }

  // ---- (review round 1) a removal that loses its position to another entry rebases and retries (§2.1): a token_used
  // report racing a person's removal of a different device still removes its target, once, with one warning
  {
    const r = await P.ev(`code(async () => {
      const target = await addMachine(acct, "gpu-t", { reservation: "res-t", instance: null, retire_on: "reservation-retired", approved: "start" });
      const other = await addMachine(acct, "gpu-o", { reservation: "res-o", instance: null, retire_on: null, approved: "card" });
      let raced = false;
      const race = async (m, p, b) => {
        if (!raced && m === "POST" && p.endsWith("/e2e/chain")) { raced = true; await (await K.DeviceKeys.load(acct)).removeDevice(other); }
        return K.sameOrigin(m, p, b);
      };
      const k = new PK.PageKeysImpl(await K.DeviceKeys.load(acct, race));
      const warned = []; k.onTokenUsed((w) => warned.push(w));
      const w = await k.tokenUsed("res-t");
      const view = await (await K.DeviceKeys.load(acct)).chain(true);
      return { raced, removed: w.removed === target, targetGone: view.device(target)?.removed != null, otherGone: view.device(other)?.removed != null, warned: warned.length };
    })`);
    ok(r.ok?.raced && r.ok?.removed && r.ok?.targetGone && r.ok?.otherGone && r.ok?.warned === 1, "a token_used removal that loses its position to another removal rebases and lands: its target removed, the other removal kept, one warning", r);
  }

  // ---- (#3744) two devices added at Start with the same reservation (the chain has no uniqueness rule, and a hostile
  // server can hand out one reservation twice): one token_used report removes both, neither survives
  {
    const r = await P.ev(`code(async () => {
      const a = await addMachine(acct, "gpu-d1", { reservation: "res-d", instance: null, retire_on: "reservation-retired", approved: "start" });
      const b = await addMachine(acct, "gpu-d2", { reservation: "res-d", instance: null, retire_on: "reservation-retired", approved: "start" });
      const n0 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const k = new PK.PageKeysImpl(await K.DeviceKeys.load(acct));
      const w = await k.tokenUsed("res-d");
      const c = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json;
      const view = await (await K.DeviceKeys.load(acct)).chain(true);
      return { aGone: view.device(a)?.removed != null, bGone: view.device(b)?.removed != null, appended: c.entries.length - n0,
        removes: c.entries.slice(n0).map((e) => JSON.parse(e).body.remove).sort(), ab: [a, b].sort(), named: w.removed === a || w.removed === b, text: w.text };
    })`);
    const o = r.ok ?? {};
    ok(o.aGone && o.bGone && o.appended === 2 && J(o.removes) === J(o.ab) && o.named && o.text === PK_TEXT.hit, "token_used for a reservation two Start devices share: both are removed, each with its own epoch, and the warning names one", r);
  }

  // ---- (#3744) a removal whose answer stays unknown keeps its exact request: the retry after a reload sends the same
  // bytes, and the chain gets that one entry, not a second one built afresh
  {
    const r = await P.ev(`code(async () => {
      const m = await addMachine(acct, "gpu-p", { reservation: "res-p", instance: null, retire_on: null, approved: "card" });
      let sent = null;
      const cut = async (meth, p, b) => {
        if (meth === "POST" && p.endsWith("/e2e/chain")) { sent ??= b; throw new Error("the network went away"); }
        if (sent !== null && p.includes("/e2e/chain")) throw new Error("the network went away");
        return K.sameOrigin(meth, p, b);
      };
      const n0 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      let first = null; try { await (await K.DeviceKeys.load(acct, cut)).removeDevice(m); first = "removed"; } catch (e) { first = e.code; }
      const n1 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      // (the page reloaded: a new DeviceKeys, the network back; the person removes the device again)
      const posted = [];
      const watch = async (meth, p, b) => { if (meth === "POST" && p.endsWith("/e2e/chain")) posted.push(b); return K.sameOrigin(meth, p, b); };
      const keys = await K.DeviceKeys.load(acct, watch);
      await keys.removeDevice(m);
      const c = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json;
      const view = await keys.chain(true);
      let again = null; try { await keys.removeDevice(m); again = "removed"; } catch (e) { again = e.code; }
      return { first, n1: n1 - n0, appended: c.entries.length - n0, sameBytes: posted.length === 1 && posted[0] === sent, sameEntry: c.entries.at(-1) === JSON.parse(sent).entry,
        gone: view.device(m)?.removed != null, newEpoch: !!(await keys.epochKeys(view.currentEpoch)), again };
    })`);
    const o = r.ok ?? {};
    ok(o.first === "server" && o.n1 === 0, "a removal whose answer is lost says so (server), and nothing reached the chain", r);
    ok(o.sameBytes && o.sameEntry && o.appended === 1 && o.gone && o.newEpoch, "the retry after a reload re-sends the stored request byte for byte: the chain gets that one removal, and its new epoch opens", r);
    ok(o.again === "device_unknown", "once it landed, the stored request is gone: removing the device again is device_unknown", r);
  }

  // ---- (#8128 review) the stored removal under races and lost reads
  await P.ev(`(() => {
    const isChain = (p) => p.includes("/e2e/chain");
    // (a removal of m whose POSTs and later chain reads all fail: its request stays stored; returns the bytes it sent)
    window.lose = async (m) => {
      let sent = null;
      const t = async (meth, p, b) => {
        if (meth === "POST" && isChain(p)) { sent ??= b; throw new Error("the network went away"); }
        if (sent !== null && isChain(p)) throw new Error("the network went away");
        return K.sameOrigin(meth, p, b);
      };
      let code = null; try { await (await K.DeviceKeys.load(acct, t)).removeDevice(m); code = "removed"; } catch (e) { code = e.code; }
      return { sent, code };
    };
    // (the retry once the network is back: the bytes it POSTs, and the chain's new entries)
    window.retry = async (m) => {
      const n0 = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.length;
      const posted = [];
      const t = async (meth, p, b) => { if (meth === "POST" && isChain(p)) posted.push(b); return K.sameOrigin(meth, p, b); };
      await (await K.DeviceKeys.load(acct, t)).removeDevice(m);
      const c = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json;
      return { posted, added: c.entries.slice(n0) };
    };
    return true;
  })()`);
  {
    // (a retry whose POST lands (201) while every read after it fails: done, from the stored entry itself)
    const r = await P.ev(`code(async () => {
      const m = await addMachine(acct, "gpu-q", { reservation: "res-q", instance: null, retire_on: null, approved: "card" });
      const lost = await lose(m);
      let posted = false;
      const t = async (meth, p, b) => {
        if (meth === "POST" && p.includes("/e2e/chain")) { posted = true; return K.sameOrigin(meth, p, b); }
        if (posted && p.includes("/e2e/")) return { status: 503, json: {} };
        return K.sameOrigin(meth, p, b);
      };
      const keys = await K.DeviceKeys.load(acct, t);
      let res = null; try { await keys.removeDevice(m); res = "removed"; } catch (e) { res = e.code; }
      const cached = (await keys.chain()).device(m)?.removed != null;
      const last = (await api("GET", "/api/sync/v1/e2e/chain?from=0")).json.entries.at(-1);
      return { lost: lost.code, res, cached, landed: last === JSON.parse(lost.sent).entry };
    })`);
    ok(r.ok?.lost === "server" && r.ok.res === "removed" && r.ok.cached && r.ok.landed, "a stored removal retried: a 201 followed by failing reads is still done, and this device's own state shows the device removed", r);
  }
  {
    // (A finds no stored removal and pauses; B stores its request for the same device and loses the network; A then
    //  builds its own while the append is still unreachable: B's stored request is kept, and the next retry sends it)
    const r = await P.ev(`code(async () => {
      const m = await addMachine(acct, "gpu-v", { reservation: "res-v", instance: null, retire_on: null, approved: "card" });
      let armed = false, paused = false, down = false, reached, release;
      const atGate = new Promise((ok) => { reached = ok; }), gate = new Promise((ok) => { release = ok; });
      const tA = async (meth, p, b) => {
        if (armed && !paused && meth === "GET" && p.includes("/e2e/chain")) { paused = true; reached(); await gate; }
        if (meth === "POST" && p.includes("/e2e/chain")) { down = true; throw new Error("the network went away"); }
        if (down && p.includes("/e2e/chain")) throw new Error("the network went away");
        return K.sameOrigin(meth, p, b);
      };
      const A = await K.DeviceKeys.load(acct, tA); armed = true;
      const aRun = A.removeDevice(m).then(() => "removed", (e) => e.code);
      await atGate;
      const b = await lose(m);
      release();
      const a = await aRun;
      const again = await retry(m);
      return { b: b.code, a, sameBytes: again.posted.length === 1 && again.posted[0] === b.sent, one: again.added.length === 1 && again.added[0] === JSON.parse(b.sent).entry };
    })`);
    ok(r.ok?.b === "server" && r.ok.a === "server" && r.ok.sameBytes && r.ok.one, "an overlapping removal of the same device never replaces a stored request: it re-sends that one, and the next retry lands its bytes", r);
  }
  {
    // (A's POST is held while an unrelated add takes its position; B retries, finds A's request stale and stores its
    //  own, then loses the network; A's late 409 is stale and its rebase read fails: B's request is kept)
    const r = await P.ev(`code(async () => {
      const m = await addMachine(acct, "gpu-w", { reservation: "res-w", instance: null, retire_on: null, approved: "card" });
      let stage = 0, reads = 0, reached, release;
      const atPost = new Promise((ok) => { reached = ok; }), gate = new Promise((ok) => { release = ok; });
      const tA = async (meth, p, b) => {
        if (meth === "POST" && p.includes("/e2e/chain") && stage === 0) { stage = 1; reached(); await gate; stage = 2; }
        else if (stage === 2 && meth === "GET" && p.includes("/e2e/chain") && ++reads > 1) throw new Error("the network went away");
        return K.sameOrigin(meth, p, b);
      };
      const aRun = (await K.DeviceKeys.load(acct, tA)).removeDevice(m).then(() => "removed", (e) => e.code ?? "error");
      await atPost;
      await addMachine(acct, "gpu-x", { reservation: "res-x2", instance: null, retire_on: null, approved: "card" });
      let posts = 0, bSent = null;
      const tB = async (meth, p, b) => {
        if (meth === "POST" && p.includes("/e2e/chain") && ++posts > 1) { bSent ??= b; throw new Error("the network went away"); }
        if (bSent !== null && p.includes("/e2e/chain")) throw new Error("the network went away");
        return K.sameOrigin(meth, p, b);
      };
      let bCode = null; try { await (await K.DeviceKeys.load(acct, tB)).removeDevice(m); bCode = "removed"; } catch (e) { bCode = e.code; }
      release();
      const a = await aRun;
      const again = await retry(m);
      return { bCode, bStored: bSent !== null, a, sameBytes: again.posted.length === 1 && again.posted[0] === bSent, one: again.added.length === 1 && again.added[0] === JSON.parse(bSent).entry };
    })`);
    ok(r.ok?.bCode === "server" && r.ok.bStored && r.ok.a !== "removed" && r.ok.sameBytes && r.ok.one, "a late stale answer deletes only its own stored request: another call's newer one is kept and is what the next retry sends", r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  server.close();
  await mf.dispose();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
