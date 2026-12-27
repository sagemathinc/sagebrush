// ci: web-runner order=353 runner=bun chrome
// The signer origin's page (web/cloud/keys/page/, built into page.gen.ts; the Dec 12 path, piece 7), end to end in
// headless Chromium: the page's own HTML, script and stylesheet, served with keys.ts's page headers (its CSP, Trusted
// Types, no framing), against a stand-in for the signer's API that verifies everything with the fleet core, as the
// fleet Worker does: the genesis by the chain's rules, the approval and the certificate by verifyApproval and
// verifyHostCert. Each flow is a person's: buttons clicked, a code typed.
//   - create: a fresh sign-in, "Create my fleet", the genesis accepted, the recovery code shown once and never sent;
//     a conflict on a fleet the server already has: only this device's own genesis is taken as ours.
//   - approve: the code typed, the host's fingerprint (recomputed) shown, nothing signed before the click, then an
//     approval and certificate the core verifies; a tampered lookup, an expired code, and a server chain that isn't
//     this device's all approve nothing.
//   - a stale sign-in: the click asks for a new one in a window of its own, then goes on by itself; the page can't be framed by another origin.
//   - a genesis whose POST fails or whose answer is lost: "Try again" sends the SAME entry, and the code is shown only
//     once the server has it; a reload after a failed create offers the two-click reset; only keys(-dev).sagebrush.space
//     creates a fleet (the page runs as keys-dev.sagebrush.space here: Chromium maps that name to loopback, and treats
//     its plain-http origin as secure, so WebCrypto and the exact audience map are the page's own).
//   CHROME=chromium bun web/cloud/keys/test-signer-page.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserCall, notYet, socketOpen } from "../../test-deadline.mjs";
import { devtoolsPort } from "../../test-port.mjs";
import { PAGE_CSS, PAGE_HTML, PAGE_JS } from "./page.gen.ts";
import { PAGE_CSP } from "./keys.ts";
import { signerRoute } from "./allow.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const core = await import("../../workspace/fleet/core/index.mjs");
const fleetSchema = (await import("../../workspace/fleet/fleet.schema.json", { with: { type: "json" } })).default;
const reasons = (await import("../../workspace/fleet/reasons.json", { with: { type: "json" } })).default;
core.useCrypto(core.webCrypto());
core.useSchemas((n) => ({ "fleet.schema.json": fleetSchema, "reasons.json": reasons })[n]);
const AUD = "https://dev.sagebrush.space", ACCOUNT = "acct-test-1";

// ---- the stand-in signer API (the fleet Worker's routes, as the page uses them)
const S = {
  reauthAge: 1000, fleet: null, chain: [], state: null, mode: "ok", approvals: [], requests: [],
  host: null, code: "abcd2345", expired: false, tamper: false,
  // (the Codex review's round 1 cases: an identical genesis answered 409 as the running worker does; chain reads, the
  //  session or an approval's answer failing; pairings the server already approved)
  dup409: false, chainReadFail: 0, sessionFail: false, approveLost: false, grantHold: null, paired: new Set(),
  // (the hosts the approve route paired, as GET /hosts lists them, and the grants POST /hosts/<id>/grants took)
  hostRows: new Map(), grants: [],
  // (the service's own rule, before it compares a genesis: an entry's auth_time_ms is exactly the session's reauth_ms)
  strictAuth: false, signedInAt: Date.now() - 1000, reauthAt: undefined, freshMs: 5 * 60_000,
  // (the cookie switched to another account (account), whose own fleet's chain (otherChain) the chain read then serves)
  account: undefined, otherChain: [], lookupDelay: 0, approveFailBefore: false, dupAnswers: [], switchAfterPost: undefined,
  // (answers held on a gate the test opens: the next GET /hosts (its list read as the request came), the next grant POST
  //  (before it's applied))
  holdHosts: null, holdGrant: null, grantDown: false,
};
/** A gate for a held answer: `arrived` once the request waits on it, `open()` lets it go. */
const gate = () => { let open; const p = new Promise((r) => (open = r)); return { p, open, arrived: false }; };
/** Wait until the request held on `g` has arrived. */
const held = async (g) => { for (const t0 = Date.now(); !g.arrived; await sleep(20)) if (Date.now() - t0 > 15000) throw new Error("timeout: the held request never came"); };
async function fakeHost() {
  const k = await core.keyFromSeed(core.random(32));
  const enc = core.random(32); enc[0] |= 1;
  const host = core.newId(), full = await core.hostFingerprint(host, k.raw, enc);
  return { pairing: core.newId(), host, sign_key: core.b64(k.raw), enc_key: core.b64(enc), fingerprint: core.b64(full), name: "gpu-" + host.slice(0, 6), shown: core.showFingerprint(full) };
}
/** Another device's genesis for `fleet`: what a server holding someone else's fleet under that id would serve. */
async function otherGenesis(fleet) {
  const k = await core.keyFromSeed(core.random(32)), rk = await core.keyFromSeed(core.random(32)), device = core.newId();
  const body = { fleet, aud: AUD, seq: 0, prev: "", at_ms: Date.now(), auth_time_ms: Date.now(), op: "genesis", device: { id: device, alg: "ed25519", key: core.b64(k.raw), name: "other", tier: "browser" }, recovery_key: { alg: "ed25519", key: core.b64(rk.raw) } };
  return core.seal("sb.device-chain.v1", { kind: "device", id: device, alg: "ed25519", key: k.key }, body, k);
}
const json = (status, v) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const td = new TextDecoder();
// (the sign-in time stays put between reads, as the service's does: signedInAt, or reauthAt once a test signs in again;
//  an aged sign-in (reauthAge over a minute) is set relative to now)
const reauthMs = () => S.reauthAt ?? (S.reauthAge > 60_000 ? Date.now() - S.reauthAge : S.signedInAt);
const session = () => ({ account: S.account ?? ACCOUNT, reauth_ms: reauthMs(), now_ms: Date.now(), fresh_ms: S.freshMs });
const PAGE_HEADERS = { "content-security-policy": PAGE_CSP, "x-frame-options": "DENY", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const url = new URL(req.url), body = req.method === "POST" ? new Uint8Array(await req.arrayBuffer()) : null;
  S.requests.push({ method: req.method, url: url.pathname + url.search, body: body ? td.decode(body) : "" });
  const page = { "/fleet/": [PAGE_HTML, "text/html; charset=utf-8"], "/fleet/fleet.js": [PAGE_JS, "text/javascript"], "/fleet/fleet.css": [PAGE_CSS, "text/css"] }[url.pathname];
  if (page) return new Response(page[0], { headers: { ...PAGE_HEADERS, "content-type": page[1] } });
  if (url.pathname === "/blank") return new Response("<!doctype html><title>blank</title>", { headers: { "content-type": "text/html" } });
  const expectOk = () => req.headers.get("x-fleet-expect-account") === (S.account ?? ACCOUNT) && /^\d+$/.test(req.headers.get("x-fleet-expect-reauth-ms") ?? "");
  switch (url.pathname) {
    case "/api/fleet/v1/session": return S.sessionFail ? json(503, {}) : json(200, session());
    case "/api/fleet/v1/fleet": return S.fleet ? json(200, { fleet: S.fleet, aud: AUD }) : json(404, { error: "no_fleet" });
    case "/api/fleet/v1/chain": {
      if (req.method === "GET") {
        if (S.chainReadFail > 0) { S.chainReadFail--; return json(503, {}); }
        if (S.account) return new Response(core.chainPageBody({ head: S.otherChain.length - 1, entries: S.otherChain.map((bytes, seq) => ({ seq, bytes })) }, -1), { headers: { "content-type": "application/json" } });
        const after = url.searchParams.has("after") ? Number(url.searchParams.get("after")) : -1;
        const rows = S.chain.map((bytes, seq) => ({ seq, bytes })).filter((r) => r.seq > after);
        return new Response(core.chainPageBody({ head: S.chain.length - 1, entries: rows }, after), { headers: { "content-type": "application/json" } });
      }
      if (!expectOk()) return json(409, { error: "session_changed" });
      if (S.strictAuth && core.parseCanonical(body)?.body?.auth_time_ms !== reauthMs()) {
        // (and, to test the race, the cookie switches account right after this answer)
        if (S.switchAfterPost) { S.account = S.switchAfterPost; S.switchAfterPost = undefined; }
        return json(401, { error: "fresh_auth_required" });
      }
      if (S.mode === "fail" || (S.mode === "fail-once" && !S.failed)) { S.failed = true; return json(503, {}); }
      // (the sign-in ran out between the page's check and the POST: refused, nothing applied)
      // (an older service's name for it, which the page still reads)
      if (S.mode === "stale-once" && !S.failed) { S.failed = true; return json(403, { error: "stale_auth" }); }
      // (an identical genesis again: the server's answer, applied)
      if (S.chain.length && S.chain[0] === td.decode(body)) { S.dupAnswers.push(S.dup409 ? 409 : 200); return S.dup409 ? json(409, { error: "chain_fork" }) : json(200, { seq: 0 }); }
      const env = core.parseCanonical(body);
      const fleet = env?.body?.fleet;
      try {
        if (S.mode === "conflict-same") {
          // (the genesis arrived before, its answer lost: the server has exactly it, and says conflict)
          S.state = (await core.applyChainEntry(null, body, { aud: AUD, fleet })).state; S.chain = [td.decode(body)]; S.fleet = fleet;
          return json(409, { error: "chain_fork" });
        }
        if (S.mode === "conflict-other") {
          const other = await otherGenesis(fleet);
          S.state = (await core.applyChainEntry(null, other, { aud: AUD, fleet })).state; S.chain = [td.decode(other)]; S.fleet = fleet;
          return json(409, { error: "chain_fork" });
        }
        S.state = (await core.applyChainEntry(S.state, body, { aud: AUD, fleet })).state;
        S.chain.push(td.decode(body)); S.fleet ??= fleet;
        // (applied, but the answer lost on the way back)
        if (S.mode === "lost-once" && !S.failed) { S.failed = true; return json(503, {}); }
        return json(200, { seq: S.state.seq });
      } catch (e) { return json(400, { error: e?.code ?? "bad_form" }); }
    }
    case "/api/fleet/v1/hosts": {
      const hosts = structuredClone([...S.hostRows.values()]);
      if (S.holdHosts) { const g = S.holdHosts; S.holdHosts = null; g.arrived = true; await g.p; }
      return json(200, { hosts });
    }
    case "/api/fleet/v1/pairings/lookup": {
      const code = String(JSON.parse(td.decode(body)).code ?? "").toLowerCase().replace(/[\s-]/g, "");
      if (S.lookupDelay) await sleep(S.lookupDelay);
      if (code !== S.code || !S.host || S.paired.has(S.host.pairing)) return json(404, { error: "not_found" });
      const h = S.host;
      return json(200, { pairing: h.pairing, host: h.host, sign_key: h.sign_key, enc_key: h.enc_key, fingerprint: S.tamper ? core.b64(core.random(32)) : h.fingerprint, name: h.name, expires_at_ms: S.expired ? Date.now() - 1000 : Date.now() + 15 * 60_000 });
    }
    case "/api/fleet/v1/pairings/approve": {
      if (!expectOk()) return json(409, { error: "session_changed" });
      const b = JSON.parse(td.decode(body)), h = S.host, now = Date.now();
      if (S.paired.has(b.pairing)) return json(404, { error: "not_found" });
      // (no answer, and nothing applied: the service failed before the approval)
      if (S.approveFailBefore) return json(503, {});
      const subject = { host: h.host, sign_key: h.sign_key, enc_key: h.enc_key, fingerprint: h.fingerprint, name: h.name };
      try {
        const a = await core.verifyApproval(core.enc(b.approval), { aud: AUD, fleet: S.fleet, chain: S.state, now, expect: { kind: "host-pair", subject, requester: { pairing: h.pairing } }, current: null, used: (id) => S.approvals.some((x) => x.approval === id) });
        const c = await core.verifyHostCert(core.enc(b.cert), { aud: AUD, fleet: S.fleet, chain: S.state, now });
        if (b.pairing !== h.pairing || c.body.host !== h.host) return json(403, { error: "approval_mismatch" });
        S.lastApproval = core.parseCanonical(core.enc(b.approval)).body;
        S.approvals.push(a); S.paired.add(b.pairing);
        S.hostRows.set(h.host, { host: h.host, cert: b.cert, revocation: null, grant_gen: 0, ack: null, revoked: false, self_revocation: null, expired_ms: null });
        // (approved, but the answer lost on the way back)
        if (S.approveLost) return json(503, {});
        return json(200, { host: h.host });
      } catch (e) { return json(403, { error: e?.code ?? "bad_signature" }); }
    }
  }
  // (a host's grant, verified on THIS clock as the Worker's applyGrant verifies it: the browser's clock never counts)
  const gm = /^\/api\/fleet\/v1\/hosts\/([a-z2-7]{26})\/grants$/.exec(url.pathname);
  if (gm && req.method === "POST") {
    if (S.holdGrant) { const g = S.holdGrant; S.holdGrant = null; g.arrived = true; await g.p; }
    // (S.grantHold: the grant's answer waits until the test releases it, so a case sees the page's in-between status
    //  "Turning on its notebooks and terminals…" every run, as a slow machine does, instead of only sometimes)
    if (S.grantHold) await S.grantHold;
    // (S.grantDown: the service fails the grant once, so the machine is paired with its notebooks and terminals off)
    if (S.grantDown) { S.grantDown = false; return json(503, { error: "unavailable" }); }
    if (!expectOk()) return json(409, { error: "session_changed" });
    const row = S.hostRows.get(gm[1]);
    if (!row) return json(404, { error: "not_found" });
    // (production's postGrant rule, web/cloud/fleet/person.ts reauthCovers: the grant's auth_time_ms is exactly the
    //  session's reauth_ms, else 401 fresh_auth_required; never only "recent", Codex train #11418 on #10358)
    const at = core.parseCanonical(body)?.body?.auth_time_ms, ra = reauthMs();
    if (!(Date.now() - ra <= 900_000 && ra <= Date.now() + 300_000) || at !== ra) return json(401, { error: "fresh_auth_required" });
    const cenv = core.parseCanonical(core.enc(row.cert));
    const hash = await core.sha256b64(core.signedBytes("sb.host-cert.v1", cenv.signer, cenv.body));
    try {
      const v = await core.verifyGrant(body, { aud: AUD, fleet: S.fleet, chain: S.state, cert: { body: { host: row.host }, hash }, current: null, now: Date.now(), checkAuthTime: true });
      row.grant_gen = v.body?.gen ?? core.parseCanonical(body).body.gen; S.grants.push({ ...core.parseCanonical(body).body, _host: gm[1] });  // (_host: whose grant, from its URL)
      return json(200, { gen: row.grant_gen, reapply: false });
    } catch (e) { return json(400, { error: e?.code ?? "bad_form" }); }
  }
  return new Response("", { status: 404 });
} });
// (the page as keys-dev.sagebrush.space: Chromium maps the name to loopback and treats this origin as secure)
const site = `http://keys-dev.sagebrush.space:${server.port}`;
// (a second origin, for the framing case)
const framer = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(`<!doctype html><iframe id="f" src="${site}/fleet/"></iframe>`, { headers: { "content-type": "text/html" } }) });
const profile = mkdtempSync(join(tmpdir(), "sb-signer-page-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--host-resolver-rules=MAP keys-dev.sagebrush.space 127.0.0.1, MAP framer.test 127.0.0.1", `--unsafely-treat-insecure-origin-as-secure=${site}`, "about:blank"], { stdio: "ignore" });
const cdp = await devtoolsPort(profile, undefined, { child: chrome });
// (every request's URL and body the pages send, from the network log)
const sent = [], tabs = [];
const page = async () => {
  const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: "PUT" })).json();
  tabs.push(t.id);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await socketOpen(ws);
  let n = 0; const waiting = new Map();
  const P = { loads: 0, errors: [] };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Page.loadEventFired") P.loads++;
    else if (m.method === "Runtime.exceptionThrown") P.errors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
    else if (m.method === "Network.requestWillBeSent") sent.push((m.params.request.url ?? "") + " " + (m.params.request.postData ?? ""));
  };
  P.send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  await P.send("Page.enable"); await P.send("Runtime.enable"); await P.send("Network.enable", { maxPostDataSize: 1 << 20 });
  P.ev = async (expression) => { const r = await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  P.until = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await P.ev(expr).catch(notYet)) return; await sleep(100); } const st = await P.ev(`document.getElementById("status")?.textContent ?? ""`).catch(String); throw new Error(`timeout: ${expr} (status: ${st})`); };
  P.go = async (url) => { const k = P.loads; await P.send("Page.navigate", { url }); for (const t0 = Date.now(); P.loads === k && Date.now() - t0 < 15000; ) await sleep(50); };
  P.reload = async () => { const k = P.loads; await P.send("Page.reload", {}); for (const t0 = Date.now(); P.loads === k && Date.now() - t0 < 15000; ) await sleep(50); };
  P.click = (text) => P.ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
  P.status = () => P.ev(`document.getElementById("status").textContent`);
  P.buttons = () => P.ev(`[...document.querySelectorAll("#app button")].map((b) => b.textContent)`);
  // (this origin's fleet storage wiped between cases: each starts as a browser that never made a key)
  P.wipe = async () => {
    // (every other tab closed first: one holding the fleet's database would block its deletion, and every later open)
    for (const id of tabs.splice(0)) if (id !== t.id) await fetch(`http://127.0.0.1:${cdp}/json/close/${id}`).catch(() => {});
    tabs.push(t.id);
    // (and this tab on a page of the same origin that opens nothing, so its own connection is gone too)
    await P.go(`${site}/blank`);
    await P.ev(`new Promise((ok) => { const r = indexedDB.deleteDatabase("sagebrush-fleet-v1"); r.onsuccess = r.onerror = () => ok(true); })`);
    await P.go(`${site}/fleet/`);
  };
  return P;
};
/** What this browser keeps: the number of device keys and pins in its fleet store. */
const kept = (Q) => Q.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-fleet-v1"); r.onsuccess = () => { const db = r.result;
  if (!db.objectStoreNames.contains("keys")) { db.close(); return ok({ keys: 0, pins: 0 }); }
  const tx = db.transaction(["keys", "pins"]); const a = tx.objectStore("keys").count(), b = tx.objectStore("pins").count();
  tx.oncomplete = () => { db.close(); ok({ keys: a.result, pins: b.result }); }; }; })`);
const fresh = (mode = "ok") => Object.assign(S, { fleet: null, chain: [], state: null, mode, failed: false, dup409: false, chainReadFail: 0, sessionFail: false, strictAuth: false, reauthAt: undefined, signedInAt: Date.now() - 1000, account: undefined, otherChain: [], switchAfterPost: undefined });
/** Set this browser's pin for its one fleet (as another tab's sync would leave it). */
const setPin = (Q, seq, hash) => Q.ev(`(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-fleet-v1"); r.onsuccess = () => ok(r.result); });
  const tx = db.transaction("pins", "readwrite"); const s = tx.objectStore("pins"); const k = (await new Promise((ok) => { const r = s.getAllKeys(); r.onsuccess = () => ok(r.result); }))[0];
  s.put({ seq: ${seq}, hash: ${JSON.stringify(hash)} }, k); await new Promise((ok) => (tx.oncomplete = ok)); db.close(); return true; })()`);
/** Whether leaving the page now asks first (a cancelable beforeunload is prevented). */
const asksToLeave = (Q) => Q.ev(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`);

const chainPosts = () => S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length;
/** The sign-in dialog open on `Q`, its window's address noted instead of opened: that address, the durations, and where
 * "Continue in this tab" goes. */
const asked = async (Q) => {
  await Q.until(`!!document.querySelector("dialog[open]")`);
  return Q.ev(`(() => { let opened = null; const real = window.open; window.open = (u) => { opened = u; return {}; }; try { [...document.querySelectorAll("dialog button")].find((b) => b.textContent === "Sign in again").click(); } finally { window.open = real; }
    return { opened, choices: [...document.querySelectorAll("dialog option")].map((o) => o.value), here: document.querySelector("dialog a").getAttribute("href") }; })()`);
};
/** The person has signed in in the other window, and comes back to `Q`. */
const signedIn = async (Q, account) => { S.reauthAge = 1000; S.reauthAt = Date.now(); S.account = account; await Q.ev(`(window.dispatchEvent(new Event("focus")), true)`); };

try {
  // ---- a stale sign-in: Create asks at the click, in the sign-in dialog; cancelled, nothing is made
  {
    S.reauthAge = 10 * 60_000;
    const P = await page();
    await P.go(`${site}/fleet/`);
    await P.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`, 15000);
    await P.ev(`(() => { document.querySelector("#app input").value = "Kept name"; return true; })()`);
    await P.click("Create my fleet");
    const v = await asked(P);
    ok(/^\/auth\/login\?reauth=1&popup=[A-Za-z0-9_-]{22}$/.test(v.opened) && signerRoute("GET", new URL(v.opened, site)) !== null && JSON.stringify(v.choices) === '["","8h"]' && v.here === "/auth/login?reauth=1&return=%2Ffleet%2F",
      "P-1: a sign-in older than the window: Create opens the sign-in dialog; its window's address is one this origin takes; at most 8 hours offered", v);
    await P.click("Cancel");
    await P.until(`/recent sign-in/.test(document.getElementById("status").textContent)`);
    ok(chainPosts() === 0 && (await kept(P)).keys === 0 && !(await P.ev(`!!document.querySelector("dialog")`)) && (await P.ev(`document.querySelector("#app input").value`)) === "Kept name" && (await P.buttons()).includes("Create my fleet") && P.errors.length === 0, "P-1: cancelled: nothing sent or kept, the form as it was, no error under the page's CSP", { status: await P.status(), e: P.errors });
    S.reauthAge = 1000;
  }
  // ---- create, then the recovery code shown once, never sent
  let P = await page();
  await P.go(`${site}/fleet/`);
  await P.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`, 15000);
  ok(P.errors.length === 0, "P-2: the page runs under its CSP and Trusted Types with no error", P.errors);
  await P.ev(`(() => { const i = document.querySelector("#app input"); i.value = "Test laptop"; return true; })()`);
  await P.click("Create my fleet");
  await P.until(`!!document.querySelector(".recovery")`, 20000);
  const code = await P.ev(`document.querySelector(".recovery").textContent`);
  const g = S.state && core.parseCanonical(core.enc(S.chain[0])).body;
  ok(S.chain.length === 1 && g?.op === "genesis" && g.device.tier === "browser" && g.device.name === "Test laptop" && /^[a-z2-7]{4}(-[a-z2-7]{1,4}){6}$/.test(code), "P-3: Create my fleet: the server accepted the genesis (the chain's own rules), and the recovery code is shown", { chain: S.chain.length, code });
  ok(g && g.recovery_key.key === core.b64((await core.recoveryKey(code, S.fleet)).raw), "P-3: the code shown derives the genesis's recovery key");
  const bare = code.replace(/-/g, "");
  ok(!sent.some((x) => x.includes(code) || x.includes(bare)) && !S.requests.some((r) => r.body.includes(bare) || r.url.includes(bare)), "P-4/R5: the recovery code is in no request the page sent (the network log, and the server's)", sent.length);
  await P.click("I've saved it");
  await P.until(`[...document.querySelectorAll("#app h2")].some((h) => h.textContent === "Pair a machine")`, 15000);
  ok(!(await P.ev(`document.body.textContent.includes(${JSON.stringify(code)})`)), "P-5: after \"I've saved it\" the code is gone from the page, which shows Pair a machine");
  // ---- approve: the code field is focused on load (the card copies the code and opens this page: paste, Enter)
  S.host = await fakeHost();
  ok(await P.ev(`document.activeElement === document.querySelector("#app input") && document.querySelector("#app h2").textContent === "Pair a machine"`), "P-6a: Pair a machine opens with the code field focused, ready for a paste");
  await P.ev(`(() => { const i = document.querySelector("#app input"); i.value = "ABCD-2345"; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
  await P.until(`!!document.querySelector(".fingerprint")`);
  ok(true, "P-6a: Enter in the code field finds the machine");
  // ---- approve: the code typed, the fingerprint shown, nothing signed before the click
  const type = (c) => P.ev(`(() => { const i = document.querySelector("#app input"); i.value = ${JSON.stringify(c)}; return true; })()`);
  await type("ABCD-2345");
  await P.click("Find the machine");
  await P.until(`!!document.querySelector(".fingerprint")`, 15000);
  const fp = await P.ev(`document.querySelector(".fingerprint").textContent`);
  ok(fp === "Fingerprint: " + S.host.shown && S.approvals.length === 0 && !S.requests.some((r) => r.url === "/api/fleet/v1/pairings/approve"), "P-6: the host's fingerprint, recomputed from its keys, is shown; nothing is sent for approval before the click", fp);
  ok(S.requests.filter((r) => r.url.startsWith("/api/fleet/v1/pairings/lookup")).every((r) => r.url === "/api/fleet/v1/pairings/lookup" && r.body.includes("ABCD-2345")), "P-6: the code goes in the lookup's POST body only, never in a URL");
  await P.click("Approve this machine");
  // (the approve's final status: "Approved: … Turning on its notebooks and terminals…" comes first, and the engine
  //  grant's answer replaces it; P-8 starts only after that, or the late answer overwrites P-8's own status)
  await P.until(`(() => { const t = document.getElementById("status").textContent; return /^(Approved|Not approved)/.test(t) && !/Turning on its notebooks and terminals/.test(t); })()`, 20000);
  ok(S.approvals.length === 1 && /^Approved: /.test(await P.status()), "P-7: Approve: the server's core verifies the approval and the certificate; the page says Approved", await P.status());
  // ---- a tampered lookup (its fingerprint isn't its keys'): nothing approved
  const before = S.requests.filter((r) => r.url === "/api/fleet/v1/pairings/approve").length;
  S.tamper = true; S.host = await fakeHost(); // (a waiting machine: the one approved above is paired, its code used up)
  await type("abcd2345"); await P.click("Find the machine");
  await P.until(`/fingerprint doesn't match/.test(document.getElementById("status").textContent)`, 15000);
  ok(!(await P.ev(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Approve this machine")`)) && S.requests.filter((r) => r.url === "/api/fleet/v1/pairings/approve").length === before, "P-8/R2: a lookup whose fingerprint isn't its keys': refused, no Approve button, nothing sent");
  S.tamper = false;
  // ---- an expired code: shown, but the click approves nothing
  S.expired = true; S.host = await fakeHost();
  await type("abcd2345"); await P.click("Find the machine");
  await P.until(`!!document.querySelector(".fingerprint")`, 15000);
  await P.click("Approve this machine");
  await P.until(`/^Not approved/.test(document.getElementById("status").textContent)`, 15000);
  ok(/expired/.test(await P.status()) && S.requests.filter((r) => r.url === "/api/fleet/v1/pairings/approve").length === before, "P-9: an expired code: Not approved, nothing sent", await P.status());
  S.expired = false;
  const approveCount = () => S.requests.filter((r) => r.url === "/api/fleet/v1/pairings/approve").length;
  const showNew = async () => { await P.ev(`(document.getElementById("status").textContent = "", true)`); S.host = await fakeHost(); await type("abcd2345"); await P.click("Find the machine"); await P.until(`!!document.querySelector(".fingerprint")`, 15000); };
  // ---- the Codex review's round 1, #4: a chain read shorter than this device's pin: nothing signed
  {
    const head = S.state.head;
    await setPin(P, 1, "Q".repeat(42) + "A");
    await showNew();
    const n = approveCount();
    await P.click("Approve this machine");
    await P.until(`/^Not approved/.test(document.getElementById("status").textContent)`, 15000);
    ok(/behind/.test(await P.status()) && approveCount() === n, "P-19/#4: a chain read shorter than this device's pin: Not approved, nothing sent", await P.status());
    await setPin(P, 0, head);
  }
  // ---- #5: the sign-in aged while the page was open: Approve asks for a new one and sends nothing until it has it
  {
    await showNew();
    S.reauthAge = 10 * 60_000;
    const n = approveCount(), signed = S.approvals.length;
    await P.click("Approve this machine");
    await asked(P);
    ok(approveCount() === n, "P-20/#5: a sign-in that aged on the page: Approve asks for a new one, nothing sent", await P.status());
    // (coming back without having signed in: still asked)
    await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); await sleep(300);
    ok(approveCount() === n && (await P.ev(`!!document.querySelector("dialog[open]")`)), "P-20a: back without a sign-in: still asked, nothing sent");
    await signedIn(P);
    await P.until(`(() => { const t = document.getElementById("status").textContent; return /^(Approved|Not approved)/.test(t) && !/Turning on its notebooks and terminals/.test(t); })()`, 20000);
    ok(approveCount() === n + 1 && S.approvals.length === signed + 1 && S.lastApproval.auth_time_ms === S.reauthAt && /with notebooks and terminals on/.test(await P.status()), "P-20b: signed in again: the same click goes on, once, signed with the new sign-in", await P.status());
    // (signed in as somebody else: nothing is sent)
    await showNew();
    S.reauthAt = undefined; S.reauthAge = 10 * 60_000;
    const n2 = approveCount();
    await P.click("Approve this machine");
    await asked(P);
    await signedIn(P, "acct-test-2");
    await P.until(`/no longer signed in with this account/.test(document.getElementById("status").textContent)`);
    ok(approveCount() === n2 && !(await P.ev(`!!document.querySelector("dialog")`)), "P-20c: signed in as another account in the dialog: nothing approved", await P.status());
    S.account = undefined; S.reauthAt = undefined; S.reauthAge = 1000;
  }
  // ---- #6802: signed in with another account between the machine shown and the click: Approve sends nothing
  {
    await showNew();
    S.account = "acct-test-2";
    const n = approveCount();
    await P.ev(`(() => { if (!window.__signCount) { const o = SubtleCrypto.prototype.sign; window.__signs = 0; SubtleCrypto.prototype.sign = function (...a) { window.__signs++; return o.apply(this, a); }; window.__signCount = true; } window.__signs = 0; return true; })()`);
    await P.click("Approve this machine");
    await P.until(`/no longer signed in/.test(document.getElementById("status").textContent)`, 15000);
    ok(approveCount() === n && (await P.ev(`window.__signs`)) === 0, "P-33/#6802: another account at the Approve click: nothing signed (no signing call) or sent", await P.status());
    S.account = undefined;
  }
  // ---- #7: the approval went through but its answer was lost: unconfirmed, then a retry's 404 is said as likely done
  {
    await showNew();
    S.approveLost = true;
    await P.click("Approve this machine");
    await P.until(`/^Not confirmed/.test(document.getElementById("status").textContent)`, 15000);
    const first = await P.status();
    S.approveLost = false;
    await P.click("Approve this machine");
    await P.until(`/no longer waiting/.test(document.getElementById("status").textContent)`, 15000);
    // (Codex #7863 round 1, #4: the machine's "Turn on notebooks and terminals" is offered at once, and works)
    await P.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Turn on notebooks and terminals")`, 15000);
    const g0 = S.grants.length;
    await P.click("Turn on notebooks and terminals");
    await P.until(`/Notebooks and terminals are on/.test(document.getElementById("status").textContent)`, 15000);
    ok(S.grants.length === g0 + 1 && S.grants.at(-1).host_engine === true, "P-21/#4: the lost approval's machine is offered 'Turn on notebooks and terminals' without a reload, and it grants the engine", await P.status());
    ok(/Look at the machine/.test(first) && !/^Not approved/.test(await P.status()), "P-21/#7: an approval whose answer was lost: Not confirmed, look at the machine; the retry's not found says it most likely went through", { first, then: await P.status() });
    // (#6851: a lookup of another code that finds nothing is just "no machine waiting"; the same code, most likely done)
    await P.ev(`(document.getElementById("status").textContent = "", true)`);
    await type("wxyz-2345"); await P.click("Find the machine");
    await P.until(`document.getElementById("status").textContent !== ""`);
    const other = await P.status();
    await P.ev(`(document.getElementById("status").textContent = "", true)`);
    await type("ABCD 2345"); await P.click("Find the machine");
    await P.until(`document.getElementById("status").textContent !== ""`);
    const same = await P.status();
    ok(/No machine is waiting/.test(other) && /most likely went through/.test(same), "P-21/#6851: after an unconfirmed approval, a lookup of another code says no machine is waiting; the same code (any case, spacing) says it most likely went through", { other, same });
    // (the Codex review, #1: the code is the one sent, even if the field is edited while the lookup runs; both directions)
    {
      const A = "abcd2345", B = "wxyz2345";
      S.host = await fakeHost(); S.code = A; S.lookupDelay = 600;
      await P.ev(`(document.getElementById("status").textContent = "", true)`);
      await type(A); await P.click("Find the machine"); await type(B);
      await P.until(`!!document.querySelector(".fingerprint")`, 15000);
      S.lookupDelay = 0; S.approveLost = true;
      await P.click("Approve this machine");
      await P.until(`/^Not confirmed/.test(document.getElementById("status").textContent)`, 15000);
      S.approveLost = false;
      const look = async (c, delayEdit) => {
        await P.ev(`(document.getElementById("status").textContent = "", true)`);
        S.lookupDelay = delayEdit ? 600 : 0;
        await type(c); await P.click("Find the machine"); if (delayEdit) await type(delayEdit);
        await P.until(`document.getElementById("status").textContent !== ""`, 15000);
        S.lookupDelay = 0;
        return P.status();
      };
      const forA = await look(A), forB = await look(B), bThenA = await look(B, A);
      ok(/most likely went through/.test(forA) && /No machine is waiting/.test(forB) && /No machine is waiting/.test(bThenA), "P-34/Codex #1: the code edited while the lookup ran: the approval is A's (the code sent); B, even with A typed while it ran, is just not waiting", { forA, forB, bThenA });
    }
    // (#2: an attempt that never applied (503 before it), the same pairing then approved under a new code: no code stays
    // "unconfirmed")
    {
      const A = "cdef4567", B = "defg5672"; // (codes of its own: P-34 left its code A unconfirmed, rightly)
      S.host = await fakeHost(); S.code = A;
      await P.ev(`(document.getElementById("status").textContent = "", true)`);
      await type(A); await P.click("Find the machine");
      await P.until(`!!document.querySelector(".fingerprint")`, 15000);
      S.approveFailBefore = true;
      await P.click("Approve this machine");
      await P.until(`/^Not confirmed/.test(document.getElementById("status").textContent)`, 15000);
      S.approveFailBefore = false; S.code = B; // (the same pairing, its code rotated)
      await P.ev(`(document.getElementById("status").textContent = "", true)`);
      await type(B); await P.click("Find the machine");
      await P.until(`!!document.querySelector(".fingerprint")`, 15000);
      await P.click("Approve this machine");
      // (its final status, after the machine's notebooks and terminals are turned on, as P-7)
      await P.until(`/notebooks and terminals on|not turned on/.test(document.getElementById("status").textContent)`, 15000);
      await P.ev(`(document.getElementById("status").textContent = "", true)`);
      await type(A); await P.click("Find the machine");
      await P.until(`document.getElementById("status").textContent !== ""`, 15000);
      const after = await P.status();
      S.code = "abcd2345";
      ok(/No machine is waiting/.test(after), "P-35/Codex #2: a pairing approved (200) after an unconfirmed attempt under another code: that code's lookup is just not waiting", after);
    }
    // (TESTS review: another tab approves code E and its answer is lost; this tab, holding an unrelated unconfirmed code,
    //  looks E up: "No machine is waiting" here, and the list is read again, so E's machine is offered "Turn on")
    {
      const E = "efgh3456";
      S.host = await fakeHost(); S.code = E;
      const Q = await page();
      await Q.go(`${site}/fleet/`);
      await Q.until(`[...document.querySelectorAll("#app h2")].some((h) => h.textContent === "Pair a machine")`, 15000);
      await Q.ev(`(() => { const i = document.querySelector("#app input"); i.value = ${JSON.stringify(E)}; return true; })()`);
      await Q.click("Find the machine");
      await Q.until(`!!document.querySelector(".fingerprint")`, 15000);
      S.approveLost = true;
      await Q.click("Approve this machine");
      await Q.until(`/^Not confirmed/.test(document.getElementById("status").textContent)`, 15000);
      S.approveLost = false;
      const turnOns = () => P.ev(`[...document.querySelectorAll("button")].filter((b) => b.textContent === "Turn on notebooks and terminals").length`);
      const before = await turnOns();
      await P.ev(`(document.getElementById("status").textContent = "", true)`);
      await type(E); await P.click("Find the machine");
      await P.until(`document.getElementById("status").textContent !== ""`, 15000);
      const said = await P.status();
      await P.until(`[...document.querySelectorAll("button")].filter((b) => b.textContent === "Turn on notebooks and terminals").length > ${before}`, 15000).catch(notYet);
      const after = await turnOns();
      S.code = "abcd2345";
      ok(/No machine is waiting/.test(said) && after === before + 1, "P-36: another tab's lost approval of code E: here, E's lookup says no machine is waiting AND the list is read again, offering E's machine 'Turn on notebooks and terminals'", { said, before, after });
    }
    // (the Codex review of a15b630a: list reads that overlap, or meet a grant in flight; every ordering held on a gate)
    {
      const TURN = "Turn on notebooks and terminals";
      const hostsReads = () => P.ev(`performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/fleet/v1/hosts")).length`);
      // (the page's tasks for an answer already read run before this: two turns of its event loop)
      const flush = () => P.ev(`new Promise((r) => setTimeout(() => setTimeout(() => r(true), 0), 0))`);
      // (a held grant's answer read by the page: its POST's resource entry, then two turns of the page's event loop.  The
      //  status line can't say it: a newer action owns the line by then)
      const grantPosts = () => P.ev(`performance.getEntriesByType("resource").filter((e) => /\\/grants$/.test(e.name)).length`);
      const answered = async (n) => { await P.until(`performance.getEntriesByType("resource").filter((e) => /\\/grants$/.test(e.name)).length > ${n}`, 15000); await flush(); };
      const list = () => P.ev(`({ rows: [...document.querySelectorAll("button")].filter((b) => b.textContent === ${JSON.stringify(TURN)}).length,
        heads: [...document.querySelectorAll("#app h2")].filter((h) => h.textContent === "Machines with notebooks and terminals off").length,
        off: [...document.querySelectorAll("#app p")].map((p) => p.textContent).filter((t) => t.endsWith(": notebooks and terminals are off.")) })`);
      const firstName = () => P.ev(`[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(TURN)}).parentElement.querySelector("p").textContent.split(":")[0]`);
      const notFound = async () => {
        await P.ev(`(document.getElementById("status").textContent = "", true)`);
        await type("zzzz2345"); await P.click("Find the machine");
        await P.until(`/No machine is waiting/.test(document.getElementById("status").textContent)`, 15000);
      };
      const offHosts = () => [...S.hostRows.values()].filter((h) => !h.grant_gen).length;
      // (#1: the screen's first read held; a "not found" reads and draws the list; then the first read answers: dropped)
      const k = offHosts();
      const g1 = S.holdHosts = gate();
      await P.go(`${site}/fleet/`);
      await P.until(`[...document.querySelectorAll("#app h2")].some((h) => h.textContent === "Pair a machine")`, 15000);
      await held(g1);
      // (a machine paired meanwhile, as by another tab: in the newer read, not in the held older one)
      const extra = core.newId();
      S.hostRows.set(extra, { ...[...S.hostRows.values()].find((h) => !h.grant_gen), host: extra });
      await P.ev(`(performance.setResourceTimingBufferSize(10000), true)`);
      await notFound();
      await P.until(`[...document.querySelectorAll("button")].filter((b) => b.textContent === ${JSON.stringify(TURN)}).length === ${k + 1}`, 15000);
      const r1 = await hostsReads();
      g1.open();
      await P.until(`performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/fleet/v1/hosts")).length > ${r1}`, 15000);
      await flush();
      const v1 = await list();
      ok(k >= 2 && v1.rows === k + 1 && v1.heads === 1, "P-37/Codex #1: two list reads in flight (the first held past a 'not found''s): each machine drawn once, and the older answer, arriving last, dropped (the newer read's machine stays)", { k, ...v1 });
      S.hostRows.delete(extra);
      await notFound();
      await P.until(`[...document.querySelectorAll("button")].filter((b) => b.textContent === ${JSON.stringify(TURN)}).length === ${k}`, 15000);
      // (#2: a list row's grant in flight when a "not found"'s read answers: the machine isn't drawn again as off, and
      //  goes once the grant is on)
      {
        const name = await firstName(), gg = S.holdGrant = gate();
        await P.click(TURN); await held(gg);
        const r = await hostsReads();
        await notFound();
        await P.until(`performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/fleet/v1/hosts")).length > ${r}`, 15000);
        await flush();
        const mid = await list();
        const gp = await grantPosts();
        gg.open();
        await answered(gp);
        const v = await list();
        ok(mid.off.filter((t) => t.startsWith(name + ":")).length === 1 && v.off.every((t) => !t.startsWith(name + ":")) && v.rows === k - 1 && offHosts() === k - 1,
          "P-38/Codex #2: a 'not found''s list read answered while a machine's grant is in flight: the machine's row is kept as it is (not drawn again as off), and gone once it's on", { name, mid, v });
      }
      // (the read taken before the grant landed, answered after it: dropped and read again)
      {
        const name = await firstName(), gg = S.holdGrant = gate();
        await P.click(TURN); await held(gg);
        const gh = S.holdHosts = gate();
        await notFound(); await held(gh);
        const gp = await grantPosts();
        gg.open();
        await answered(gp);
        const r = await hostsReads();
        gh.open();
        // (the held answer, then the read again)
        await P.until(`performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/fleet/v1/hosts")).length > ${r + 1}`, 15000).catch(notYet);
        await flush();
        const v = await list();
        ok(v.off.every((t) => !t.startsWith(name + ":")) && v.rows === k - 2 && offHosts() === k - 2,
          "P-38b: a list read taken before a grant landed, answered after it: not drawn (the machine isn't offered again); the list is read again", { name, v });
      }
      // (Approve's own grant in flight when a "not found"'s read answers: the new machine never shows as off)
      {
        await showNew();
        const name = S.host.name, gg = S.holdGrant = gate();
        await P.click("Approve this machine"); await held(gg);
        const r = await hostsReads();
        await notFound();
        await P.until(`performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/fleet/v1/hosts")).length > ${r}`, 15000);
        await flush();
        const mid = await list();
        const gp = await grantPosts();
        gg.open();
        await answered(gp);
        const v = await list();
        // (the "not found" is the newer action: its line stays, never the approval's late "… on" (P-39))
        ok(/No machine is waiting/.test(await P.status()) && [...mid.off, ...v.off].every((t) => !t.startsWith(name + ":")) && v.rows === k - 2,
          "P-38c: Approve's grant in flight when a 'not found''s list read answers: the new machine is never drawn as off (no second 'Turn on')", { name, mid, v, st: await P.status() });
      }
      // (the status line follows the person's latest action (the SEC note on #14395): an earlier flow's answer arriving
      //  late never covers it, and a lookup that finds a machine leaves no stale "Turning on…")
      {
        const refusedLookup = async () => {
          S.tamper = true; S.host = await fakeHost();
          await type("abcd2345"); await P.click("Find the machine");
          await P.until(`/fingerprint doesn't match/.test(document.getElementById("status").textContent)`, 15000);
          S.tamper = false;
        };
        // (Approve's grant in flight, then a lookup refused by showHost: the refusal stays the status)
        await showNew();
        let gg = S.holdGrant = gate(), n = await grantPosts();
        await P.click("Approve this machine"); await held(gg);
        await refusedLookup();
        gg.open(); await answered(n);
        ok(/fingerprint doesn't match/.test(await P.status()), "P-39 (SEC note on #14395): Approve's grant answered after a newer lookup was refused: the refusal stays, never the earlier machine's 'Approved … on'", await P.status());
        // (Approve's grant in flight, then a lookup that finds a machine, which says nothing: no stale line, before or
        //  after the grant's answer)
        await showNew();
        gg = S.holdGrant = gate(); n = await grantPosts();
        await P.click("Approve this machine"); await held(gg);
        S.host = await fakeHost(); await type("abcd2345"); await P.click("Find the machine");
        await P.until(`!!document.querySelector(".fingerprint")`, 15000);
        const mid = await P.status();
        gg.open(); await answered(n);
        const after = await P.status();
        ok(mid === "" && after === "", "P-40 (SEC note on #14395): a lookup that finds a machine while an earlier one's grant is in flight: no stale 'Turning on…', and none after its answer", { mid, after });
        // (a list row's Turn on in flight, then a refused lookup: the refusal stays.  The row: a machine approved while
        //  the service fails its first grant, so it is paired with notebooks and terminals off)
        await showNew();
        S.grantDown = true;
        await P.click("Approve this machine");
        await P.until(`/not turned on|didn't answer/.test(document.getElementById("status").textContent)`, 15000);
        await P.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === ${JSON.stringify(TURN)})`, 15000);
        gg = S.holdGrant = gate(); n = await grantPosts();
        await P.click(TURN); await held(gg);
        await refusedLookup();
        gg.open(); await answered(n);
        ok(/fingerprint doesn't match/.test(await P.status()), "P-41 (SEC note on #14395): a list row's Turn on answered after a newer lookup was refused: the refusal stays", await P.status());
      }
    }
  }
  // ---- Codex #7863 round 1, #3: the browser's clock 120 s ahead of the service: Approve still gives the machine its
  // grant (signed on the service's clock, the session's now_ms), never one dated in the service's future
  {
    await showNew();
    await P.ev(`(() => { if (!window.__realNow) window.__realNow = Date.now; Date.now = () => window.__realNow() + 120_000; return true; })()`);
    const g0 = S.grants.length;
    // (the grant's answer is held until the page shows its in-between status, then released: the slow-machine order,
    //  every run)
    let release; S.grantHold = new Promise((r) => { release = r; });
    await P.click("Approve this machine");
    await P.until(`/^Approved/.test(document.getElementById("status").textContent)`, 15000);
    release(); S.grantHold = null;
    // (the outcome is the status after the grant's answer, never the in-between "Turning on…": wait until it's gone)
    await P.until(`(() => { const t = document.getElementById("status").textContent; return /^Approved/.test(t) && !/Turning on its notebooks/.test(t); })()`, 15000);
    const st = await P.status();
    await P.ev(`(Date.now = window.__realNow, true)`);
    // (the grant is THIS machine's: another approval's grant landing meanwhile never counts, Codex review of #10358)
    const mine = S.grants.slice(g0).filter((g) => g._host === S.host.host);
    ok(/with notebooks and terminals on/.test(st) && st.includes(S.host.name) && mine.length === 1 && mine[0].at_ms <= Date.now(), "P-30 (Codex #3): a browser clock 120 s ahead: the machine is approved AND gets its grant (dated on the service's clock)", { st, at: S.grants.at(-1)?.at_ms });
  }
  // ---- the server's chain isn't this device's (another genesis under the fleet id): nothing approved
  const fleet = S.fleet;
  const mine = S.chain, mineState = S.state;
  const before10 = approveCount();
  S.chain = [td.decode(await otherGenesis(fleet))]; S.state = (await core.applyChainEntry(null, core.enc(S.chain[0]), { aud: AUD, fleet })).state;
  S.host = await fakeHost();
  await type("abcd2345"); await P.click("Find the machine");
  await P.until(`!!document.querySelector(".fingerprint")`, 15000);
  await P.click("Approve this machine");
  await P.until(`/^Not approved/.test(document.getElementById("status").textContent)`, 15000);
  ok(approveCount() === before10, "P-10: a server chain that isn't this device's (a fork): Not approved, nothing sent", await P.status());
  S.chain = mine; S.state = mineState;
  // ---- the genesis's answer lost (409, the server has exactly it): taken as ours; another fleet under the id: refused
  for (const [mode, expect] of [["conflict-same", true], ["conflict-other", false]]) {
    fresh(mode);
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`, 15000);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery") || /^Not created/.test(document.getElementById("status").textContent)`, 20000);
    const shown = await Q.ev(`!!document.querySelector(".recovery")`);
    const k = await kept(Q);
    ok(expect ? k.keys === 1 && k.pins === 1 : k.keys === 0 && k.pins === 0, expect ? "P-11/#6730: taken as ours: the key and the pin are kept (commit) by the time the code shows" : "P-11/#6730: another genesis: nothing kept in this browser", k);
    ok(shown === expect, expect ? "P-11/(1b): a conflict where the server holds this device's own genesis: taken as ours, the code shown" : "P-11/(1b): a conflict where the server holds another genesis: Not created, the code not shown", await Q.status());
  }
  // ---- #3: an identical genesis answered with an INJECTED 409 (a conflict the page must also survive; the service itself
  // answers 200 for an identical genesis under the same session, P-31), and the chain reads failing twice: still
  // retryable, then taken as ours
  {
    fresh("lost-once"); S.dup409 = true; S.chainReadFail = 2;
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    await Q.click("Try again");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again") || !!document.querySelector(".recovery") || /^Not created:/.test(document.getElementById("status").textContent)`);
    const mid = { status: await Q.status(), again: (await Q.buttons()).includes("Try again") };
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery")`);
    const k = await kept(Q);
    ok(/couldn't be read/.test(mid.status) && mid.again && k.keys === 1 && k.pins === 1 && S.chain.length === 1, "P-22/#3: a lost answer, a 409 for the same genesis, and a failed chain read: Try again stays, then the code shows and the key is kept", { mid, k });
  }
  // ---- #6851: the service's own answer to an identical genesis (same session, same sign-in) is 200: the answer to the
  // first send lost and the chain unreadable, "Try again" resends the same entry, and the 200 alone is taken as created
  {
    fresh("lost-once"); S.strictAuth = true; S.chainReadFail = 2; S.dupAnswers = [];
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    // (the chain still unreadable on the retry (one read left failing): only the 200 itself can show it was created)
    const posts = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain");
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery")`);
    const after = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain");
    const k = await kept(Q);
    ok(after.length === posts.length + 1 && after[after.length - 1].body === posts[posts.length - 1].body && JSON.stringify(S.dupAnswers) === "[200]" && S.chainReadFail === 1 && S.chain.length === 1 && k.keys === 1, "P-31/#6851: an identical genesis resent under the same sign-in: the service's 200, the code shown, the key kept", { k });
  }
  // ---- #6802: signed in with another account between the screen and the click: Create sends and keeps nothing
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    S.account = "acct-test-2";
    const n = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length;
    await Q.click("Create my fleet");
    await Q.until(`/no longer signed in/.test(document.getElementById("status").textContent)`);
    const k = await kept(Q);
    ok(S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length === n && k.keys === 0, "P-32/#6802: another account at the Create click: nothing sent, nothing kept", { k, status: await Q.status() });
    S.account = undefined;
  }
  // ---- #5: the sign-in aged while the create screen was open: asked at the click, then created with the name typed
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.ev(`(() => { document.querySelector("#app input").value = "Aged laptop"; return true; })()`);
    S.reauthAge = 10 * 60_000; S.strictAuth = true;
    const n = chainPosts();
    await Q.click("Create my fleet");
    await asked(Q);
    const k = await kept(Q);
    ok(chainPosts() === n && k.keys === 0, "P-23/#5: Create with a sign-in that aged on the page: asked to sign in, nothing sent or kept", { k, status: await Q.status() });
    await signedIn(Q);
    await Q.until(`!!document.querySelector(".recovery")`, 20000);
    const b = core.parseCanonical(core.enc(S.chain[0])).body;
    ok(chainPosts() === n + 1 && b.device.name === "Aged laptop" && b.auth_time_ms === S.reauthAt, "P-23a: signed in again: the fleet is created by that click, under the new sign-in", b);
    fresh("ok");
  }
  // ---- the sign-in runs out between Create and its POST: the form again, with the name typed; Create then asks nothing more
  {
    fresh("stale-once");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.ev(`(() => { document.querySelector("#app input").value = "Travel laptop"; return true; })()`);
    await Q.click("Create my fleet");
    await Q.until(`/has run out/.test(document.getElementById("status").textContent) && !!document.querySelector("#app input")`);
    const again = { name: await Q.ev(`document.querySelector("#app input").value`), k: await kept(Q), leave: await asksToLeave(Q) };
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`, 20000);
    const b = core.parseCanonical(core.enc(S.chain[0])).body;
    ok(again.name === "Travel laptop" && again.k.keys === 0 && !again.leave && b.device.name === "Travel laptop", "P-23c: a genesis refused for a sign-in that ran out: the form is back with the name typed, and Create makes the fleet with it", { again, name: b.device.name });
    fresh("ok");
  }
  // ---- #13131: the service decides how old a sign-in may be (the session's own window, up to 72 hours) and by which clock:
  // whatever the page offers "Create my fleet" for, the click creates, dated on the service's clock
  for (const [what, ago, freshMs, ahead] of [["8-hour window, signed in two hours ago", 120, 480, 0], ["8-hour window, signed in 16 minutes ago", 16, 480, 0],
    ["15-minute window, signed in 14 minutes ago, the browser's clock two minutes ahead", 14, 15, 2], ["15-minute window, just signed in, the browser's clock 10 minutes behind", 0, 15, -10]]) {
    fresh("ok"); S.strictAuth = true; S.freshMs = freshMs * 60_000; S.reauthAt = Date.now() - ago * 60_000 - 1000;
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.ev(`(() => { const real = Date.now; Date.now = () => real() + ${ahead * 60_000}; return true; })()`);
    const t0 = Date.now();
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery") || /^Not created/.test(document.getElementById("status").textContent)`, 20000);
    const k = await kept(Q), body = S.chain.length === 1 ? core.parseCanonical(core.enc(S.chain[0])).body : null;
    ok(k.keys === 1 && k.pins === 1 && body?.op === "genesis" && body.auth_time_ms === S.reauthAt && body.at_ms >= t0 && body.at_ms <= Date.now(), `P-23b/#13131: ${what}: created, dated on the service's clock`, { k, at: body?.at_ms - t0, status: await Q.status() });
    S.freshMs = 5 * 60_000; fresh("ok");
  }
  // ---- #6: "I've saved it" while the session read fails: the code is gone at once
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`);
    const code6 = await Q.ev(`document.querySelector(".recovery").textContent`);
    S.sessionFail = true;
    await Q.click("I've saved it");
    await Q.until(`/couldn't reach/.test(document.getElementById("status").textContent)`);
    ok(!(await Q.ev(`document.body.textContent.includes(${JSON.stringify(code6)})`)) && (await Q.buttons()).length === 0, "P-24/#6: I've saved it during an outage: the code and the button are gone", await Q.status());
    S.sessionFail = false;
  }
  // ---- the final review: an applied genesis whose answer was lost is found on the server's chain at once
  {
    fresh("lost-once");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery") || [...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    const k = await kept(Q);
    ok((await Q.ev(`!!document.querySelector(".recovery")`)) && k.keys === 1 && S.chain.length === 1, "P-13/final: a genesis applied whose answer was lost: the server's chain shows it as ours, the code shows and the key is kept", k);
  }
  // ---- the final review's HOLD: the answer lost and the chain unreadable at first; the sign-in renewed (another tab)
  // before "Try again", so the same entry's auth_time_ms no longer is the session's: fresh_auth_required (checked before the
  // genesis compare). The chain then says it's ours: the code shows; the entry is never dropped
  for (const [reads, what] of [[1, "then readable"], [2, "unreadable once more, then readable"]]) {
    fresh("lost-once"); S.strictAuth = true; S.chainReadFail = 1;
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    S.reauthAt = Date.now(); S.chainReadFail = reads - 1;
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery") || [...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    let mid = null;
    if (reads === 2) {
      mid = { status: await Q.status(), kept: await kept(Q), link: await Q.ev(`(() => { const a = [...document.querySelectorAll("#app a")].find((x) => /Sign in again/.test(x.textContent)); return a ? { href: a.getAttribute("href"), target: a.target } : null; })()`) };
      await Q.click("Try again");
      await Q.until(`!!document.querySelector(".recovery")`);
    }
    const k = await kept(Q);
    ok((await Q.ev(`!!document.querySelector(".recovery")`)) && k.keys === 1 && k.pins === 1 && S.chain.length === 1 && (reads === 1 || (/fresh_auth_required/.test(mid.status) && mid.kept.keys === 0 && mid.link?.target === "_blank" && mid.link.href === "/auth/login?return=%2Ffleet%2F&reauth=1")),
      `P-27/final: a lost answer, a renewed sign-in, a retry refused fresh_auth_required, the chain ${what}: the code shows and the key is kept${reads === 2 ? "; in between, Try again stays with a sign-in in a new tab, nothing kept" : ""}`, { mid, k });
  }
  // ---- the security review on the final fix: the cookie switches to another account B that has a fleet of its own,
  // after this fleet's genesis landed under A with its answer lost. Whether the page sees B at its session read or only
  // through a session_changed answer (and B's chain read), "Try again" stays and nothing is dropped; back as A, it lands
  for (const [how, sessionFails] of [["at the session read", false], ["through session_changed and B's chain", true]]) {
    fresh("lost-once"); S.chainReadFail = 1;
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    S.account = "acct-test-2"; S.otherChain = [td.decode(await otherGenesis(core.newId()))]; S.sessionFail = sessionFails;
    const posts = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length;
    await Q.click("Try again");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again") || !!document.querySelector(".recovery") || /^Not created:/.test(document.getElementById("status").textContent)`);
    const mid = { status: await Q.status(), again: (await Q.buttons()).includes("Try again"), kept: await kept(Q), link: await Q.ev(`!![...document.querySelectorAll("#app a")].find((x) => /Sign in again/.test(x.textContent) && x.target === "_blank")`), posted: S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length - posts };
    S.account = undefined; S.otherChain = []; S.sessionFail = false;
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery")`);
    const k = await kept(Q);
    ok(mid.again && mid.link && mid.kept.keys === 0 && /Not created yet/.test(mid.status) && mid.posted === (sessionFails ? 1 : 0) && k.keys === 1 && S.chain.length === 1,
      `P-28/security: signed in as another account that has a fleet, seen ${how}: Try again stays with a sign-in link, nothing dropped or kept; back as the first account, the code shows and the key is kept`, { mid, k });
  }
  // ---- the Codex review's final round: a retry refused fresh_auth_required, and the cookie switched to account B (no fleet)
  // before the chain read: B's "no fleet" says nothing of A's, so Try again stays; back as A, the code shows
  {
    fresh("lost-once"); S.strictAuth = true; S.chainReadFail = 1;
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    S.reauthAt = Date.now(); S.switchAfterPost = "acct-test-2";
    await Q.click("Try again");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again") || !!document.querySelector(".recovery") || /^Not created:/.test(document.getElementById("status").textContent)`);
    const mid = { status: await Q.status(), again: (await Q.buttons()).includes("Try again"), kept: await kept(Q) };
    S.account = undefined;
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery")`);
    const k = await kept(Q);
    ok(mid.again && mid.kept.keys === 0 && /signed in differently/.test(mid.status) && k.keys === 1 && S.chain.length === 1, "P-29/final: a retry refused fresh_auth_required, then the account switched before the chain read: Try again stays, nothing dropped; back as the first account, the code shows and the key is kept", { mid, k });
  }
  // ---- the Codex review's final round: storage full when the key is kept (the server already holds the genesis):
  // the fleet stays pending, with "Save this browser's key"; once storage works, the key is kept and the code shown
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.ev(`(() => { const add = IDBObjectStore.prototype.add; window.__fail = 1; IDBObjectStore.prototype.add = function (...a) { if (window.__fail-- > 0) throw new DOMException("full", "QuotaExceededError"); return add.apply(this, a); }; return true; })()`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Save this browser's key")`);
    const mid = { status: await Q.status(), kept: await kept(Q), code: await Q.ev(`!!document.querySelector(".recovery")`), asks: await asksToLeave(Q) };
    await Q.click("Save this browser's key");
    await Q.until(`!!document.querySelector(".recovery")`);
    const k = await kept(Q);
    ok(/couldn't save its key/.test(mid.status) && mid.kept.keys === 0 && mid.code === false && mid.asks === true && k.keys === 1 && k.pins === 1 && S.chain.length === 1, "P-30/final: storage full when keeping the key: the fleet stays pending (leaving asks first) with Save this browser's key; then the key and pin are kept and the code shows", { mid, k });
  }
  // ---- a fresh_auth_required refusal when the server holds nothing: the answer stands (P-18 covers the new create after it)
  // ---- H1: a failed POST, then "Try again" with the same entry; a lost answer; a reload after a failed create
  for (const [mode, what] of [["fail-once", "a genesis POST that fails"]]) {
    fresh(mode);
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    const first = { code: await Q.ev(`!!document.querySelector(".recovery")`), status: await Q.status(), asks: await asksToLeave(Q) };
    const posts = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").slice(-1)[0]?.body;
    await Q.click("Try again");
    await Q.until(`!!document.querySelector(".recovery")`);
    const asksAfter = await asksToLeave(Q);
    ok(first.asks === true && asksAfter === false, `P-25/#2: ${what}: while the create is pending, leaving the page asks first; once the code shows, it doesn't`, { first: first.asks, after: asksAfter });
    const again = S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").slice(-1)[0]?.body;
    ok(first.code === false && /^Not created yet/.test(first.status) && again === posts && S.chain.length === 1 && S.chain[0] === again, `P-13/H1: ${what}: no code shown, "Try again" sends the same entry, then the code`, first);
  }
  {
    fresh("fail");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")`);
    const before = await kept(Q);
    await Q.reload();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    ok(before.keys === 0 && before.pins === 0 && JSON.stringify(await Q.buttons()) === JSON.stringify(["Create my fleet"]), "P-14/H1+#6730: a create the server never took keeps nothing: a reload offers Create my fleet again, no reset", { before, buttons: await Q.buttons() });
  }
  // ---- #6730 (the Codex review's final round): the sign-in ran out between the check and the POST (fresh_auth_required):
  // nothing kept, and a new create (after signing in again) goes ahead
  {
    fresh("stale-once");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`/^Not created/.test(document.getElementById("status").textContent)`);
    const refused = { status: await Q.status(), kept: await kept(Q), code: await Q.ev(`!!document.querySelector(".recovery")`) };
    await Q.reload();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`);
    const after = await kept(Q);
    ok(/sign-in this fleet was made with has run out/.test(refused.status) && refused.kept.keys === 0 && refused.kept.pins === 0 && refused.code === false, "P-18/#6730: a genesis refused for a stale sign-in: Not created, no code, nothing kept", refused);
    ok(S.chain.length === 1 && after.keys === 1 && after.pins === 1, "P-18/#6730: a new create after that goes ahead: the code shown, the key and pin kept", after);
  }
  // (H1 (b), round 2: signed in with another account than the one whose fleet this browser holds)
  {
    // (a fleet created and synced past genesis, here as an approve's sync would leave it: then this account has none)
    fresh("ok");
    const Q = await page();
    await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`);
    const seq0Text = async () => { await Q.reload(); await Q.until(`!!document.querySelector("#app h2")`); return { h: await Q.ev(`document.querySelector("#app h2").textContent`), text: await Q.ev(`document.getElementById("app").textContent`), buttons: await Q.buttons() }; };
    const keep = { fleet: S.fleet, chain: S.chain, state: S.state };
    S.fleet = null; // (another account: GET /fleet is 404)
    const at0 = await seq0Text();
    {
      // (the reset takes two clicks: the first only arms it; the key and pin are deleted only on the second)
      await Q.click("Reset this browser's unfinished fleet");
      const armed = { buttons: await Q.buttons(), kept: await kept(Q) };
      await Q.click("Click again to reset");
      await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
      const gone = await kept(Q);
      ok(JSON.stringify(armed.buttons) === JSON.stringify(["Click again to reset"]) && armed.kept.keys === 1 && gone.keys === 0 && gone.pins === 0, "P-14/H1: the reset takes a second click, then the create screen is back and nothing is kept", { armed, gone });
      // (the same fleet again, for P-17's pin past genesis)
      Object.assign(S, keep); S.chain = []; S.state = null; S.fleet = null;
      await Q.click("Create my fleet");
      await Q.until(`!!document.querySelector(".recovery")`);
      Object.assign(keep, { fleet: S.fleet, chain: S.chain, state: S.state });
      S.fleet = null;
    }
    ok(at0.h === "An unfinished fleet" && /either a create that never finished, or a fleet of another account/.test(at0.text) && /could then only be reopened with its recovery code/.test(at0.text) && at0.buttons.length === 1, "P-16/H1: a pin still at genesis: the reset is offered, saying it may be another account's fleet and what resetting costs", at0);
    // (the fleet moved past genesis, as an approve's sync leaves the pin: the pin set to seq 1 here directly)
    await Q.ev(`(async () => { const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-fleet-v1"); r.onsuccess = () => ok(r.result); });
      const tx = db.transaction("pins", "readwrite"); const s = tx.objectStore("pins"); const k = (await new Promise((ok) => { const r = s.getAllKeys(); r.onsuccess = () => ok(r.result); }))[0];
      s.put({ seq: 1, hash: "${"Q".repeat(42)}A" }, k); await new Promise((ok) => (tx.oncomplete = ok)); db.close(); return true; })()`);
    S.fleet = null;
    const past = await seq0Text();
    ok(past.h === "A fleet of another account" && past.buttons.length === 0 && /Sign in with that account/.test(past.text), "P-17/H1: a pin past genesis (a fleet the server took, of another account): no reset, sign in with that account", past);
    Object.assign(S, keep);
  }
  // ---- #1: a reset armed, then another tab signs in to the fleet's account and moves its chain: the confirming click
  // checks again and deletes nothing
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`);
    const keep = { fleet: S.fleet, chain: S.chain, state: S.state };
    S.fleet = null;
    await Q.reload();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Reset this browser's unfinished fleet")`);
    await Q.click("Reset this browser's unfinished fleet");
    S.fleet = keep.fleet;
    await setPin(Q, 1, "Q".repeat(42) + "A");
    await Q.click("Click again to reset");
    await Q.until(`/^Not reset/.test(document.getElementById("status").textContent) || /^Reset/.test(document.getElementById("status").textContent)`);
    const st = await Q.status(), k = await kept(Q);
    ok(/^Not reset/.test(st) && k.keys === 1 && k.pins === 1, "P-26/#1: a reset confirmed after the fleet moved on in another tab: Not reset, the key and pin kept", { st, k });
    Object.assign(S, keep);
  }  // ---- #6804: the pin moves on in another tab after the first click while this account still has no fleet (GET /fleet
  // stays 404): only the check inside the deleting transaction can see it; the key and pin are kept, the page says so
  {
    fresh("ok");
    const Q = await page();
    await Q.go(`${site}/fleet/`); await Q.wipe();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
    await Q.click("Create my fleet");
    await Q.until(`!!document.querySelector(".recovery")`);
    S.fleet = null;
    await Q.reload();
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Reset this browser's unfinished fleet")`);
    await Q.click("Reset this browser's unfinished fleet");
    await setPin(Q, 1, "Q".repeat(42) + "A");
    await Q.click("Click again to reset");
    await Q.until(`/^Not reset/.test(document.getElementById("status").textContent) || /^Reset/.test(document.getElementById("status").textContent)`);
    const st = await Q.status(), k = await kept(Q);
    ok(/^Not reset/.test(st) && /moved on/.test(st) && k.keys === 1 && k.pins === 1, "P-26b/#6804: a pin moved on after the first click, the account still without a fleet: Not reset (the deleting transaction's own check), the key and pin kept", { st, k });
  }

  // ---- only the signer's own hosts create a fleet (the exact audience map): 127.0.0.1 isn't one
  {
    fresh();
    const Q = await page();
    await Q.go(`http://127.0.0.1:${server.port}/fleet/`);
    await Q.until(`!!document.querySelector("#app h2")`);
    ok((await Q.buttons()).length === 0 && /created only at keys\.sagebrush\.space/.test(await Q.ev(`document.getElementById("app").textContent`)), "P-15/(1): on any other host the page creates nothing", await Q.buttons());
  }
  S.mode = "ok";
  // ---- framing by another origin: refused (frame-ancestors 'none', X-Frame-Options DENY): the page's script never runs
  {
    const n = S.requests.filter((r) => r.url === "/api/fleet/v1/session").length;
    const F = await page();
    await F.go(`http://framer.test:${framer.port}/`);
    await sleep(2000);
    ok(S.requests.filter((r) => r.url === "/api/fleet/v1/session").length === n, "P-12/R4: framed by another origin, the page doesn't run (no request from it)");
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  chrome.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  server.stop(true); framer.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
