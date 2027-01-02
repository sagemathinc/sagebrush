// ci: web-sync.5 order=22 chrome
// The Sync panel's end-to-end encryption section (web/workspace/sync-e2e-panel.ts; plan notes m2-e2e-opt-in-plan),
// in headless Chromium with its real WebCrypto and IndexedDB, against the sync Worker in Miniflare with E2E on, the
// section's other inputs (sync's state, the owner's reason, the enable flow) given by the test:
//   - no chain and sync unused: "Turn on encrypted sync…"; sync on or used: the line to delete the synced data first;
//   - turning on: the confirm's words, genesis, the recovery code shown once (Copy, Download as a revoked Blob URL with
//     no account id in its name, Close only once ticked), the device unconfirmed until then, confirmed after; the code
//     nowhere after close (the DOM, localStorage, IndexedDB, the console); then sync's enable, once;
//   - a device whose code may never have been saved says so; a refused chain offers Reset, whose confirm says what is
//     lost, and nothing is deleted without it; another browser's device: the words, no Reset;
//   - a genesis the server refuses over plaintext says to delete the synced data first, and nothing is turned on;
//   - the recovery code: replaced (saved first, finished later), used in a browser with no keys, and the lost one removed;
//   - the E2E routes off: no section at all;
//   - the Sync panel around it (sync-panel.ts), whole: one "Turn on sync…", which is the encrypted setup; asked once,
//     with what will be uploaded; then a client with this browser's keys; no readable sync anywhere, whatever the
//     account or this browser synced before.
//   CHROME=google-chrome node web/workspace/test-sync-e2e-panel.mjs
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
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
const IDS = { AGR: "e2e0a000-00a1-4e2e-8e2e-e2e2e2e2e2a1", ONA: "e2e0a000-0001-4e2e-8e2e-e2e2e2e2e201", UNC: "e2e0a000-0002-4e2e-8e2e-e2e2e2e2e202", FRK: "e2e0a000-0003-4e2e-8e2e-e2e2e2e2e203", ESC: "e2e0a000-0004-4e2e-8e2e-e2e2e2e2e204", NEW1: "e2e0a000-0005-4e2e-8e2e-e2e2e2e2e205", SLOW: "e2e0a000-0006-4e2e-8e2e-e2e2e2e2e206", SWA: "e2e0a000-0007-4e2e-8e2e-e2e2e2e2e207", N1A: "e2e0a000-0008-4e2e-8e2e-e2e2e2e2e208", P3: "e2e0a000-0009-4e2e-8e2e-e2e2e2e2e209", RST: "e2e0a000-000a-4e2e-8e2e-e2e2e2e2e20a", N1B: "e2e0a000-000b-4e2e-8e2e-e2e2e2e2e20b", E5A: "e2e0a000-000c-4e2e-8e2e-e2e2e2e2e20c", E6A: "e2e0a000-000d-4e2e-8e2e-e2e2e2e2e20d", E7A: "e2e0a000-000e-4e2e-8e2e-e2e2e2e2e20e", ENR: "e2e0a000-000f-4e2e-8e2e-e2e2e2e2e20f", PNL: "e2e0a000-0010-4e2e-8e2e-e2e2e2e2e210", OLD: "e2e0a000-0011-4e2e-8e2e-e2e2e2e2e211", NVR: "e2e0a000-0012-4e2e-8e2e-e2e2e2e2e212" };
const script = execFileSync("bun", ["build", join(here, "../sync/test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8", maxBuffer: 64 << 20 });
const plan = { storage_bytes: 1 << 30, max_file_bytes: 1 << 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } };
const rl = (id) => ({ SYNC_PREAUTH: { namespace_id: id, simple: { limit: 1_000_000, period: 60 } }, SYNC_INGRESS_IP: { namespace_id: "8" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ACCOUNT_INGRESS: { namespace_id: "9" + id, simple: { limit: 1_000_000, period: 60 } }, SYNC_ADMIN_LIMIT: { namespace_id: "7" + id, simple: { limit: 1_000_000, period: 60 } } });
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    modules: true, script, compatibilityDate: "2026-10-01", d1Databases: ["SHARE_DB"], r2Buckets: ["SHARE_BUCKET"],
    name: "on", routes: ["sagebrush.test/*"], outboundService: async () => Response.json(plan), ratelimits: rl("4301"),
    durableObjects: { SYNC_ACCOUNT: { className: "SyncAccount", useSQLite: true }, SYNC_DOC: { className: "SyncDoc", useSQLite: true } },
    bindings: { SESSION_KEY: "session-key", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token", COCALC_ORIGIN: "https://cocalc.test", COCALC_CLIENT_SECRET: "client-secret", PURGE_KEY: "purge-key", LIMITS_KEY: "limits-key", SYNC_ACCOUNTS: Object.values(IDS).join(","), SYNC_E2E: "1", SYNC_TEST_PIN_MS: "1000" },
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
for (const [k, id] of Object.entries(IDS)) {
  sessions[k] = await signIn(id);
  ok((await at("/api/sync/v1/enable", { method: "POST", headers: { cookie: sessions[k], origin: SITE, "content-type": "application/json" }, body: "{}" })).status === 200, `(sync on for ${k})`);
}

// ---- the page: the section, the E2E chunk itself, and a proxy to the server as the account the page names
const dir = mkdtempSync(join(tmpdir(), "sb-e2e-panel-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export * as Panel from ${J(join(here, "sync-e2e-panel.ts"))};`,
  `export * as K from ${J(join(here, "e2e-start.ts"))};`,
  `export * as S from ${J(join(here, "sync-e2e.ts"))};`,
  `export * as W from ${J(join(here, "index.ts"))};`,
  `export { e2eAccountOf } from ${J(join(here, "e2e-here.ts"))};`,
  `export { accountHash } from ${J(join(here, "..", "sync-protocol", "protocol.ts"))};`,
].join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
let as = "ONA", old = false, appends = 0, e2eOff = false;
const chunkJs = execFileSync("bun", ["build", join(here, "e2e-start.ts"), "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
const sent = [];
const html = `<!doctype html><body><div id="box"></div><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.IDS = ${J(IDS)};
window.T = { enableArgs: [], enabled: 0, reconciled: 0, confirms: [], prompts: [], answer: true, label: null, reason: undefined, sync: { on: false, used: false }, copied: null, urls: [], revoked: [], clicks: [], logs: [] };
// (what the page could leak to: the clipboard, Blob URLs, a download's click, the console)
Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { T.copied = t; } } });
const cou = URL.createObjectURL.bind(URL), rou = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (b) => { const u = cou(b); T.urls.push(u); return u; };
URL.revokeObjectURL = (u) => { T.revoked.push(u); rou(u); };
HTMLAnchorElement.prototype.click = function () { T.clicks.push({ download: this.download, href: this.href }); };
for (const k of ["log", "info", "warn", "error", "debug"]) { const o = console[k].bind(console); console[k] = (...a) => { T.logs.push(a.map(String).join(" ")); o(...a); }; }
window.as = async (k) => { window.current = k; await fetch("/__as/" + k); };
window.deps = (over = {}) => ({
  chain: async () => { const r = await fetch("/api/sync/v1/e2e/chain?from=0"); const b = r.status === 200 ? await r.json() : null; return { status: r.status, entries: b?.entries }; },
  chunk: async () => K,
  hash: async () => accountHash(IDS[window.current]),
  sync: () => T.sync,
  offer: () => T.offer !== false,
  // (as the Sync panel's own enable: asked for one account, it turns nothing on unless that is the signed-in one)
  enable: async (expect) => { T.enableArgs.push(expect ?? null); if (expect !== undefined && expect !== await accountHash(IDS[window.current])) return; T.enabled++; },
  reason: () => T.reason,
  reconcile: () => { T.reconciled++; },
  confirm: (t) => { T.confirms.push(t); return T.answer; },
  prompt: (t, v) => { T.prompts.push(t); return T.label ?? v; },
  modalHost: document.body,
  ...over,
});
window.section = (over) => { window.sec?.dispose(); const box = document.getElementById("box"); box.replaceChildren(); window.sec = Panel.e2eSection(box, deps(over)); return window.sec; };
window.text = () => document.getElementById("box").innerText;
window.buttons = () => [...document.querySelectorAll("#box button")].map((b) => b.textContent);
window.click = (label) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === label); if (!b) throw new Error("no button " + label); b.click(); return true; };
window.idb = (fn) => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction(["devices", "pins"], "readonly"); const out = fn(tx.objectStore("devices"), tx.objectStore("pins")); tx.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); tx.onerror = () => rej(tx.error); }; r.onerror = () => rej(r.error); });
window.deviceOf = async (k) => { const key = e2eAccountOf(await accountHash(IDS[k])); return idb((d) => d.get(key)); };
window.ready = true;</script>`;
let chainDown = false, elsewhere = false;
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  // (the chunk as the site serves it, for the panel, which fetches it itself; and the site without the E2E routes)
  if (u.pathname === "/sagebrush-e2e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(chunkJs);
  if (u.pathname.startsWith("/__e2eoff/")) { e2eOff = u.pathname.endsWith("1"); return res.writeHead(204).end(); }
  if (u.pathname === "/__sent") return res.writeHead(200).end(J(sent.splice(0)));
  if (u.pathname.startsWith("/__chaindown/")) { chainDown = u.pathname.endsWith("1"); return res.writeHead(204).end(); }
  if (chainDown && u.pathname === "/api/sync/v1/e2e/chain") return res.writeHead(503).end("{}");
  if (e2eOff && u.pathname.startsWith("/api/sync/v1/e2e/")) return res.writeHead(404).end("{}");
  // (PNL is an account that never had sync, as its status says until it is turned on: this server, unlike the site's
  // (web/cloud/sync), takes no keys before that)
  // (NVR: another one, whose sync isn't on, or is on in another browser: /__elsewhere/1)
  if (u.pathname.startsWith("/__elsewhere/")) { elsewhere = u.pathname.endsWith("1"); return res.writeHead(204).end(); }
  if ((as === "NVR" || (as === "PNL" && !sent.on)) && u.pathname === "/api/sync/v1/status") return res.writeHead(200, { "content-type": "application/json" }).end(J({ available: true, ...(as === "NVR" && elsewhere ? { state: "on", generation: 1 } : { state: "off" }), limit_bytes: null, used_bytes: 0, account: createHash("sha256").update("sagebrush-account\n" + IDS[as]).digest("hex") }));
  if (as === "PNL" && u.pathname === "/api/sync/v1/enable") sent.on = true;
  if (req.method !== "GET" && u.pathname.startsWith("/api/sync/")) sent.push(req.method + " " + u.pathname);
  if (u.pathname.startsWith("/__as/")) { as = u.pathname.slice(6); return res.writeHead(204).end(); }
  // (the sign-in old, or recent again: an append answered as the site's server answers an add then)
  if (u.pathname.startsWith("/__old/")) { old = u.pathname.endsWith("1"); return res.writeHead(200).end(String(appends)); }
  if (req.method === "POST" && u.pathname === "/api/sync/v1/e2e/chain") {
    appends++;
    if (old) return res.writeHead(401, { "content-type": "application/json" }).end(J({ error: "fresh_auth_required", max_age_ms: 900000, reauth: "/auth/login?reauth=1" }));
  }
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await at(u.pathname + u.search, { method: req.method, headers: { cookie: sessions[as], origin: SITE, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }).end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: ORIGIN + "/" });
  await P.until(`window.ready === true`, 15000);
  const C = await P.ev(`({ TURN_ON: Panel.TURN_ON_CONFIRM, RESET: Panel.RESET_CONFIRM, USED: Panel.USED_LINE, UNCONFIRMED: Panel.UNCONFIRMED_LINE, ON: Panel.ON_LINE, FORKED: S.FORKED, UPDATE: S.UPDATE_NEEDED, NO_DEVICE: S.NO_DEVICE, WRONG: S.WRONG_ACCOUNT })`);

  // ---- no chain: turned on only where sync was never used for the account
  {
    const r = await P.ev(`(async () => { await as("ONA"); T.sync = { on: false, used: false }; await section().refresh(); const off = { text: text(), buttons: buttons() };
      T.sync = { on: true, used: true }; await sec.refresh(); const on = { text: text(), buttons: buttons() };
      T.sync = { on: false, used: true }; await sec.refresh(); const used = { text: text(), buttons: buttons() };
      return { off, on, used }; })()`);
    ok(J(r.off.buttons) === J(["Turn on encrypted sync…"]), "no chain, sync never used here: the switch is offered", r.off);
    ok(r.on.buttons.length === 0 && r.on.text.includes(C.USED) && r.used.buttons.length === 0 && r.used.text.includes(C.USED), "no chain, sync on or used before: no switch, and its files said to be still there", { on: r.on, used: r.used });
  }

  // ---- turning on: the confirm, genesis, the code shown once, the device confirmed only after the tick, then enable
  {
    const r = await P.ev(`(async () => {
      T.sync = { on: false, used: false }; T.label = "<img src=x onerror=alert(1)> laptop"; await section().refresh();
      click("Turn on encrypted sync…");
      for (let i = 0; i < 200 && !document.querySelector(".e2e-code-dialog"); i++) await new Promise((r) => setTimeout(r, 25));
      const dlg = document.querySelector(".e2e-code-dialog"), code = dlg?.querySelector("pre")?.textContent ?? "";
      const close = [...dlg.querySelectorAll("button")].find((b) => b.textContent === "Close");
      const before = { closeDisabled: close.disabled, stored: (await deviceOf("ONA"))?.recoveryShown, enabled: T.enabled };
      click("Close");
      // (and Close forced enabled without the tick, as a script could: it still doesn't close)
      close.disabled = false; close.click(); close.disabled = true;
      const stillOpen = !!document.querySelector(".e2e-code-dialog") && dlg.open;
      click("Copy"); await new Promise((r) => setTimeout(r, 20));
      click("Download as a text file");
      dlg.querySelector("input[type=checkbox]").click();
      const enabledAfterTick = !close.disabled;
      click("Close");
      for (let i = 0; i < 200 && T.enabled === 0; i++) await new Promise((r) => setTimeout(r, 25));
      // (the section is drawn again after enable: its words read once that draw is done)
      for (let i = 0; i < 200 && (sec.busy() || !text().includes(Panel.ON_LINE)); i++) await new Promise((r) => setTimeout(r, 25));
      const dev = await deviceOf("ONA");
      const dump = JSON.stringify([await idb((d) => d.getAll()), await idb((d, p) => p.getAll())], (k, v) => (v instanceof CryptoKey ? "key" : ArrayBuffer.isView(v) ? Array.from(v).join(",") : v));
      const flat = code.replace(/[^0-9a-z]/gi, "");
      return { code, flat, before, stillOpen, enabledAfterTick, copied: T.copied === code, clicks: T.clicks, urls: T.urls, revoked: T.revoked,
        after: { dialog: !!document.querySelector(".e2e-code-dialog"), inDom: document.documentElement.outerHTML.includes(code) || document.documentElement.outerHTML.includes(flat.slice(0, 16)),
          inStorage: JSON.stringify(localStorage).includes(flat.slice(0, 16)) || dump.includes(flat.slice(0, 16)), inLogs: T.logs.some((l) => l.includes(flat.slice(0, 16))),
          stored: dev?.recoveryShown, enabled: T.enabled, reconciled: T.reconciled },
        confirm: T.confirms.at(-1), text: text(), img: !!document.querySelector("#box img, .e2e-code-dialog img") };
    })()`);
    ok(r.confirm === C.TURN_ON, "turning on asks the confirm that says what end-to-end means and what is lost with both the keys and the code", r.confirm);
    ok(r.flat.length >= 32 && r.before.closeDisabled && r.before.stored === false && r.before.enabled === 0 && r.stillOpen, "the recovery code is shown, Close disabled until ticked (a click does nothing), the device stored unconfirmed, sync not yet on", { before: r.before, stillOpen: r.stillOpen, len: r.flat.length });
    ok(r.copied && r.clicks.length === 1 && r.clicks[0].download === "sagebrush-recovery-code.txt" && r.urls.length === 1 && J(r.revoked) === J(r.urls), "Copy gives the code to the clipboard; Download is a Blob URL revoked right after its click, named with no account id", { clicks: r.clicks, urls: r.urls.length, revoked: r.revoked.length });
    ok(r.enabledAfterTick && !r.after.dialog && !r.after.inDom && !r.after.inStorage && !r.after.inLogs, "after the tick and Close: the code is nowhere in the DOM, localStorage, IndexedDB or the console", r.after);
    ok(r.after.stored === true && r.after.enabled === 1 && r.after.reconciled >= 1 && r.text.includes(C.ON) && !r.img, "the device confirmed only after the tick; then sync turned on once, the owner asked to decide again, and the section says it's on (the typed name never drawn as HTML)", { after: r.after, text: r.text });
  }

  // ---- the dialog closed by the browser (Escape, twice: the second isn't one a page can refuse): the code gone just as
  // after Close, the device left unconfirmed, and the section says so
  {
    await P.ev(`(async () => { await as("ESC"); T.sync = { on: false, used: false }; T.label = null; await section().refresh(); click("Turn on encrypted sync…");
      for (let i = 0; i < 200 && !document.querySelector(".e2e-code-dialog"); i++) await new Promise((r) => setTimeout(r, 25));
      window.escCode = document.querySelector(".e2e-code-dialog pre").textContent.replace(/[^0-9a-z]/gi, "").slice(0, 16); return true; })()`);
    const key = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }); };
    await key();
    await new Promise((r) => setTimeout(r, 200));
    const afterOne = await P.ev(`!!document.querySelector(".e2e-code-dialog")`);
    await key();
    await new Promise((r) => setTimeout(r, 200));
    await key();
    const r = await P.ev(`(async () => {
      for (let i = 0; i < 200 && document.querySelector(".e2e-code-dialog"); i++) await new Promise((r) => setTimeout(r, 25));
      for (let i = 0; i < 200 && !text().includes(Panel.UNCONFIRMED_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      return { dialog: !!document.querySelector(".e2e-code-dialog"), inDom: document.documentElement.outerHTML.includes(escCode), stored: (await deviceOf("ESC"))?.recoveryShown, text: text() };
    })()`);
    ok(r.dialog === false && !r.inDom && r.stored === false && r.text.includes(C.UNCONFIRMED), "the dialog closed by the browser (Escape, repeated): the code nowhere in the DOM, the device still unconfirmed, and the section says so: " + J({ afterOne, ...r, text: r.text.slice(0, 200) }));
  }

  // ---- a device whose code may never have been saved: said
  {
    const r = await P.ev(`(async () => { await as("UNC"); await K.DeviceKeys.create("tablet", e2eAccountOf(await accountHash(IDS.UNC))); T.reason = undefined; await section().refresh(); return text(); })()`);
    ok(r.includes(C.ON) && r.includes(C.UNCONFIRMED), "a device whose recovery code may never have been saved: the section says so", r);
  }

  // ---- a refused chain: Reset, whose confirm says what is lost; nothing deleted without it
  {
    const r = await P.ev(`(async () => {
      await as("FRK"); const made = await K.DeviceKeys.create("desk", e2eAccountOf(await accountHash(IDS.FRK))); await made.confirm();
      T.reason = S.FORKED; await section().refresh();
      const offered = buttons();
      T.answer = false; const n0 = T.reconciled; click("Reset this device…"); await new Promise((r) => setTimeout(r, 200));
      const kept = !!(await deviceOf("FRK"));
      T.answer = true; click("Reset this device…");
      for (let i = 0; i < 100 && (await deviceOf("FRK")); i++) await new Promise((r) => setTimeout(r, 25));
      const fk = e2eAccountOf(await accountHash(IDS.FRK)), gone = !(await deviceOf("FRK")), pin = await idb((d, p) => p.get(fk));
      return { offered, kept, gone, pinGone: pin === undefined, confirm: T.confirms.at(-1), reconciled: T.reconciled - n0 };
    })()`);
    ok(J(r.offered) === J(["Reset this device…"]), "a refused chain (forked): Reset this device is offered", r.offered);
    ok(r.kept && r.gone && r.pinGone && r.confirm === C.RESET && r.reconciled >= 1, "Reset's confirm says plainly that, with no other device and no recovery code, the files can't be recovered; declined, nothing is deleted; accepted, the device goes and the owner decides again", r);
    const nd = await P.ev(`(async () => { T.reason = S.NO_DEVICE; await sec.refresh(); return { text: text(), buttons: buttons() }; })()`);
    ok(nd.text.includes(C.NO_DEVICE) && J(nd.buttons) === J(["Set up this browser from another device…", "Use your recovery code…"]), "another browser's device (no device here): the words, setting this browser up from another device, no Reset", nd);
  }

  // ---- a chain a newer client wrote to: update Sagebrush, and no Reset (it would throw good keys away)
  {
    const r = await P.ev(`(async () => {
      T.reason = undefined; T.sync = { on: false, used: false };
      const older = { DeviceKeys: { load: async () => { throw Object.assign(new Error("x"), { code: "unsupported_op" }); } }, resetDevice: async () => {} };
      await as("ONA");
      await section({ chain: async () => ({ status: 200, entries: ["x"] }), chunk: async () => older }).refresh();
      return { text: text(), buttons: buttons() };
    })()`);
    ok(r.text.includes(C.UPDATE) && !r.text.includes(C.FORKED) && r.buttons.length === 0, "a chain a newer client wrote to: the section says to update, and offers no Reset", r);
    // (a setup waiting here, on such a chain: it can still be started over, and the section stops asking every few seconds)
    const p = await P.ev(`(async () => {
      let loads = 0, code = "enroll_pending";
      const waiting = { DeviceKeys: { load: async () => { loads++; throw Object.assign(new Error("x"), code === "enroll_pending" ? { code } : { code, pending: true }); } }, resetDevice: async () => {}, startOverEnrollment: async () => {} };
      const s = section({ chain: async () => ({ status: 200, entries: ["x"] }), chunk: async () => waiting });
      await s.refresh(); code = "unsupported_op"; await s.refresh();
      const at = loads, out = { text: text(), buttons: buttons() };
      await new Promise((r) => setTimeout(r, Panel.PENDING_POLL_MS * 1.5));
      return { ...out, more: loads - at };
    })()`);
    ok(p.text.includes(C.UPDATE) && J(p.buttons) === J(["Start over…"]) && p.more === 0, "and with a setup waiting here: Start over is still offered, and it isn't asked about again until a reload", p);
  }

  // ---- a genesis the server refuses over plaintext: its files are said to be still there, and nobody is told to delete anything; nothing turned on
  {
    const r = await P.ev(`(async () => {
      T.reason = undefined; T.sync = { on: false, used: false }; const n0 = T.enabled;
      const refusing = { DeviceKeys: { create: async () => { throw Object.assign(new Error("this account's sync already holds files in the clear"), { code: "plaintext_log" }); }, load: async () => null }, resetDevice: async () => {} };
      await as("ONA");
      await section({ chain: async () => ({ status: 200, entries: [] }), chunk: async () => refusing }).refresh();
      click("Turn on encrypted sync…");
      await new Promise((r) => setTimeout(r, 300));
      return { text: text(), enabled: T.enabled - n0, dialog: !!document.querySelector(".e2e-code-dialog") };
    })()`);
    ok(r.text.includes(C.USED) && /still there, and nothing changes/.test(r.text) && !/delete/i.test(r.text) && r.enabled === 0 && !r.dialog, "genesis refused over changes in the clear: the section says that they are still there, and not to delete anything; no code shown, nothing turned on", r);
  }

  // ---- a browser below the floor (a primitive that gives a wrong answer; real keys module): the section says what to do
  {
    const r = await P.ev(`(async () => {
      T.reason = undefined; T.sync = { on: false, used: false }; const n0 = T.enabled, S = crypto.subtle;
      S.sign = async (...a) => { const out = await SubtleCrypto.prototype.sign.apply(S, a); if (a[0] === "HMAC" || a[0]?.name === "HMAC") new Uint8Array(out)[0] ^= 1; return out; };
      try {
        // (an account whose keys this browser never saw: for one it did, that is what is said, below)
        await as("NEW1");
        const refusing = { ...K, DeviceKeys: { create: (name, expect) => K.DeviceKeys.create(name, expect, async () => ({ status: 200, json: { aud: "https://sagebrush.space", account: expect, entries: [] } })), load: async () => null } };
        await section({ chain: async () => ({ status: 200, entries: [] }), chunk: async () => refusing }).refresh();
        click("Turn on encrypted sync…");
        await new Promise((r) => setTimeout(r, 600));
        return { text: text(), enabled: T.enabled - n0, dialog: !!document.querySelector(".e2e-code-dialog") };
      } finally { delete S.sign; }
    })()`);
    ok(/safely \(test: hmac\), so .*Update it or use the desktop app\./.test(r.text) && r.enabled === 0 && !r.dialog, "a browser below the floor: the section names the test it failed, and says to update it or use the desktop app; no code shown, nothing turned on", r);
    const gone = await P.ev(`(async () => {
      const n0 = T.enabled; await as("ONA");
      const none = { ...K, DeviceKeys: { create: (name, expect) => K.DeviceKeys.create(name, expect, async () => ({ status: 200, json: { aud: "https://sagebrush.space", account: expect, entries: [] } })), load: async () => null } };
      await section({ chain: async () => ({ status: 200, entries: [] }), chunk: async () => none }).refresh();
      click("Turn on encrypted sync…");
      for (let i = 0; i < 100 && !text().includes(Panel.KEYS_GONE); i++) await new Promise((r) => setTimeout(r, 25));
      return { text: text(), enabled: T.enabled - n0, dialog: !!document.querySelector(".e2e-code-dialog") };
    })()`);
    ok(gone.text.includes("are gone from the server") && gone.enabled === 0 && !gone.dialog, "no keys on the server for an account whose keys this browser has seen: said, and no others are made", gone);
  }

  // ---- (E2462-1) the section follows the verified account: a key with another account reads that account's chain
  // again (here: a fresh account's switch, then one with a chain and this browser's device), the same key reads nothing,
  // and clear() empties it
  {
    const r = await P.ev(`(async () => {
      let reads = 0;
      const box = document.getElementById("box"); box.replaceChildren();
      T.reason = undefined; T.sync = { on: false, used: false };
      const d = deps({ chain: async () => { reads++; return deps().chain(); } });
      const second = Panel.e2eSection(box, d);
      // update starts a refresh without awaiting it. Wait for that account's render, including
      // the device lookup, before reading the buttons or switching the account on the server.
      const show = async (account) => {
        await as(account);
        const before = box.firstChild;
        second.update(JSON.stringify([account]));
        for (const end = performance.now() + 5000; box.firstChild === before && performance.now() < end; )
          await new Promise((r) => setTimeout(r, 25));
        return { rendered: box.firstChild !== before, text: text(), buttons: buttons(), reads };
      };
      const first = await show("NEW1");
      second.update(JSON.stringify(["NEW1"]));
      // An unchanged key must stay quiet. The final count below catches an extra read even later.
      await new Promise((r) => setTimeout(r, 300));
      const same = reads;
      const switched = await show("ONA");
      second.clear();
      return { first, same, switched, cleared: box.childNodes.length };
    })()`);
    ok(r.first.rendered && r.first.reads === 1 && J(r.first.buttons) === J(["Turn on encrypted sync…"]) && r.same === r.first.reads &&
      r.switched.rendered && r.switched.reads === r.first.reads + 1 && r.switched.text.includes(C.ON) && J(r.switched.buttons) === J(["Approve a new device…", "Replace recovery code…"]) && r.cleared === 0,
      "the section follows the account: another account's key reads its chain again (here: on, its device), the same key reads nothing, clear() empties it", r);
  }

  // ---- (E2462-2) "on in this browser" only with this browser's device: a chain and none here (reset) says so
  {
    const r = await P.ev(`(async () => { await as("FRK"); T.reason = undefined; await section().refresh(); return { text: text(), buttons: buttons() }; })()`);
    ok(!r.text.includes(C.ON) && r.text.includes(C.NO_DEVICE), "a chain and no device in this browser (reset, the owner with no reason): not \"on in this browser\", but that this browser isn't set up", r);
  }

  // ---- (E2462-3) the section closed while genesis runs: no dialog then; the device unconfirmed; the code kept in
  // this page for the account and shown when its section next opens, then confirmed once ticked, and sync turned on
  {
    const r = await P.ev(`(async () => {
      await as("SLOW"); T.reason = undefined; T.sync = { on: false, used: false }; T.label = null;
      let open; const gate = new Promise((r) => { open = r; });
      const slowK = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), create: async (...a) => { await gate; return K.DeviceKeys.create(...a); } }, resetDevice: K.resetDevice };
      const first = section({ chunk: async () => slowK });
      await first.refresh();
      const n0 = T.enabled;
      click("Turn on encrypted sync…");
      await new Promise((r) => setTimeout(r, 100));
      first.dispose();
      open();
      for (let i = 0; i < 200 && !(await deviceOf("SLOW")); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300));
      const closed = { dialog: !!document.querySelector(".e2e-code-dialog"), stored: (await deviceOf("SLOW"))?.recoveryShown, enabled: T.enabled - n0 };
      await section().refresh();
      for (let i = 0; i < 200 && !document.querySelector(".e2e-code-dialog"); i++) await new Promise((r) => setTimeout(r, 25));
      const dlg = document.querySelector(".e2e-code-dialog");
      const shown = !!dlg && (dlg.querySelector("pre")?.textContent ?? "").length > 0;
      dlg?.querySelector("input[type=checkbox]").click();
      if (dlg) click("Close");
      for (let i = 0; i < 200 && T.enabled - n0 === 0; i++) await new Promise((r) => setTimeout(r, 25));
      return { closed, shown, stored: (await deviceOf("SLOW"))?.recoveryShown, enabled: T.enabled - n0 };
    })()`);
    ok(r.closed.dialog === false && r.closed.stored === false && r.closed.enabled === 0, "the section closed while genesis ran: no dialog, the device unconfirmed, sync not turned on", r.closed);
    ok(r.shown && r.stored === true && r.enabled === 1, "the section opened again for that account: the kept code shown, the device confirmed once ticked, then sync turned on", r);
  }


  // (a turn-on whose genesis waits at a gate the row opens, on the account `k`; returns once the dialog would be next)
  await P.ev(`window.slowOn = async (k, after) => {
    await as(k); T.reason = undefined; T.sync = { on: false, used: false }; T.label = null;
    let open; const gate = new Promise((r) => { open = r; });
    const slowK = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), create: async (...a) => { await gate; return K.DeviceKeys.create(...a); } }, resetDevice: K.resetDevice };
    const s = section({ chunk: async () => slowK });
    await s.refresh();
    click("Turn on encrypted sync…");
    await new Promise((r) => setTimeout(r, 100));
    await after(s);
    open();
    for (let i = 0; i < 200 && !(await deviceOf(k)); i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 300));
    return s;
  };
  window.dialogUp = async (ms = 1500) => { for (let i = 0; i < ms / 25 && !document.querySelector(".e2e-code-dialog"); i++) await new Promise((r) => setTimeout(r, 25)); return !!document.querySelector(".e2e-code-dialog"); };
  window.saveAndClose = () => { const d = document.querySelector(".e2e-code-dialog"); d.querySelector("input[type=checkbox]").click(); click("Close"); };`);

  // ---- (T1, T2) another account signed in while genesis runs: no dialog on its page, the device unconfirmed, the code
  // kept for the account it was made for, never shown to another, and shown when that account's section opens
  {
    const r = await P.ev(`(async () => {
      const n0 = T.enabled;
      // (only the page's account changes: the genesis itself goes on as SWA's, as an in-flight request would)
      await slowOn("SWA", async () => { window.current = "NEW1"; });
      const during = { dialog: !!document.querySelector(".e2e-code-dialog"), stored: (await deviceOf("SWA"))?.recoveryShown };
      await section().refresh();
      const asOther = await dialogUp(800);
      window.current = "SWA";
      await section().refresh();
      const asOwn = await dialogUp();
      if (asOwn) saveAndClose();
      for (let i = 0; i < 200 && T.enabled === n0; i++) await new Promise((r) => setTimeout(r, 25));
      return { during, asOther, asOwn, stored: (await deviceOf("SWA"))?.recoveryShown, enabled: T.enabled - n0 };
    })()`);
    ok(r.during.dialog === false && r.during.stored === false, "another account signed in while genesis ran: no dialog, the device unconfirmed", r.during);
    ok(r.asOther === false && r.asOwn === true && r.stored === true && r.enabled === 1, "the kept code isn't shown to another account's section, and is shown to its own, confirmed once ticked, sync then on", r);
  }

  // ---- (N1) the panel closed while the dialog is open: the tick and Close still confirm, and sync is still turned on
  {
    const r = await P.ev(`(async () => {
      await as("N1A"); T.reason = undefined; T.sync = { on: false, used: false }; const n0 = T.enabled;
      const s = section(); await s.refresh();
      click("Turn on encrypted sync…");
      await dialogUp();
      s.dispose();
      saveAndClose();
      for (let i = 0; i < 200 && T.enabled === n0; i++) await new Promise((r) => setTimeout(r, 25));
      return { stored: (await deviceOf("N1A"))?.recoveryShown, enabled: T.enabled - n0 };
    })()`);
    ok(r.stored === true && r.enabled === 1, "the panel closed while the code's dialog was open: once ticked the device is confirmed and sync still turned on", r);
  }

  // ---- another account signed in while the dialog is open: the device still confirmed once ticked, but sync isn't
  // turned on for the account now signed in
  {
    const r = await P.ev(`(async () => {
      await as("N1B"); T.reason = undefined; T.sync = { on: false, used: false }; const n0 = T.enabled;
      await section().refresh();
      click("Turn on encrypted sync…");
      await dialogUp();
      window.current = "NEW1";
      saveAndClose();
      await new Promise((r) => setTimeout(r, 400));
      const out = { stored: (await deviceOf("N1B"))?.recoveryShown, enabled: T.enabled - n0 };
      window.current = "N1B";
      return out;
    })()`);
    ok(r.stored === true && r.enabled === 0, "another account signed in while the dialog was open: the device confirmed once ticked, sync not turned on for the new account", r);
  }

  // ---- (N2) a device this browser refuses as another account's: said, with Reset
  {
    const r = await P.ev(`(async () => {
      await as("ONA"); T.reason = undefined;
      const wrong = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { throw Object.assign(new Error("the key chain's answer is for another account"), { code: "wrong_account" }); } } };
      await section({ chunk: async () => wrong }).refresh();
      return { text: text(), buttons: buttons() };
    })()`);
    ok(r.text.includes(C.WRONG) && J(r.buttons) === J(["Reset this device…"]), "a device load refused as another account's: the words, and Reset", r);
  }

  // ---- (N3) a refresh in flight when the section closes opens no kept code's dialog; the code stays kept for the next open
  {
    const r = await P.ev(`(async () => {
      await slowOn("P3", async (s) => { s.dispose(); });
      let release; const slow = new Promise((r) => { release = r; });
      const s2 = section({ chain: async () => { await slow; return deps().chain(); } });
      const pending = s2.refresh();
      s2.dispose();
      release();
      await pending;
      const after = await dialogUp(800);
      await section().refresh();
      const next = await dialogUp();
      if (next) saveAndClose();
      await new Promise((r) => setTimeout(r, 300));
      return { after, next, stored: (await deviceOf("P3"))?.recoveryShown };
    })()`);
    ok(r.after === false && r.next === true && r.stored === true, "a refresh in flight when its section closed opens no dialog; the kept code is shown at the next open", r);
  }

  // ---- (SEC C1) a kept code whose device was reset meanwhile (another tab's Reset) is dropped, never shown
  {
    const r = await P.ev(`(async () => {
      await slowOn("RST", async (s) => { s.dispose(); });
      await K.resetDevice(e2eAccountOf(await accountHash(IDS.RST)));
      await section().refresh();
      const first = await dialogUp(800);
      await section().refresh();
      const second = await dialogUp(800);
      return { first, second };
    })()`);
    ok(r.first === false && r.second === false, "a kept code whose device was reset meanwhile: never shown, and dropped (the next open shows nothing either)", r);
  }

  // ---- (E2462-5) a kept code whose confirm then fails: the failure said, nothing unhandled, the section not left busy
  {
    const r = await P.ev(`(async () => {
      const unhandled = []; window.addEventListener("unhandledrejection", (e) => unhandled.push(String(e.reason)));
      await as("E5A"); T.reason = undefined; T.sync = { on: false, used: false }; T.label = null;
      let open; const gate = new Promise((r) => { open = r; });
      const failing = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), create: async (...a) => { await gate; const m = await K.DeviceKeys.create(...a); return { ...m, confirm: async () => { throw new Error("the device store couldn't be written"); } }; } }, resetDevice: K.resetDevice };
      const first = section({ chunk: async () => failing }); await first.refresh();
      click("Turn on encrypted sync…"); await new Promise((r) => setTimeout(r, 100));
      first.dispose(); open();
      for (let i = 0; i < 200 && !(await deviceOf("E5A")); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300));
      const again = section(); await again.refresh();
      const shown = await dialogUp();
      if (shown) saveAndClose();
      await new Promise((r) => setTimeout(r, 500));
      return { shown, busy: again.busy(), text: text(), unhandled, stored: (await deviceOf("E5A"))?.recoveryShown };
    })()`);
    ok(r.shown && r.busy === false && r.unhandled.length === 0 && /couldn't be turned on/.test(r.text) && r.stored === false, "a kept code whose confirm fails: the failure said, nothing unhandled, the section not left busy, the device still unconfirmed", r);
  }

  // ---- (E2462-6) a kept code met by a load that fails transiently: kept, unshown, and shown at the next open
  {
    const r = await P.ev(`(async () => {
      await slowOn("E6A", async (s) => { s.dispose(); });
      const flaky = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { throw Object.assign(new Error("the key chain couldn't be read (503)"), { code: "server" }); } } };
      await section({ chunk: async () => flaky }).refresh();
      const during = await dialogUp(800);
      await section().refresh();
      const next = await dialogUp();
      if (next) saveAndClose();
      await new Promise((r) => setTimeout(r, 300));
      return { during, next, stored: (await deviceOf("E6A"))?.recoveryShown };
    })()`);
    ok(r.during === false && r.next === true && r.stored === true, "a kept code met by a transient load failure: kept and unshown, then shown at the next open and confirmed", r);
  }

  // ---- a kept code met by a refusal (chain_reset): a definite answer, so dropped, never shown
  {
    const r = await P.ev(`(async () => {
      await slowOn("E7A", async (s) => { s.dispose(); });
      const refusing = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { throw Object.assign(new Error("reset"), { code: "chain_reset" }); } } };
      await section({ chunk: async () => refusing }).refresh();
      const during = await dialogUp(800);
      await section().refresh();
      const next = await dialogUp(800);
      return { during, next, stored: (await deviceOf("E7A"))?.recoveryShown };
    })()`);
    ok(r.during === false && r.next === false && r.stored === false, "a kept code met by a refusal (chain_reset): dropped, never shown, the device left unconfirmed", r);
  }

  // ---- the Sync panel whole: one button, the encrypted setup, and no other sync
  {
    await P.ev(`(async () => {
      window.panels = [];
      window.panel = async (k, w, opts = {}) => {
        await as(k);
        w ??= await W.Workspace.open({ name: "pnl-" + k + Math.random(), mainName: "pnlm-" + k + Math.random() });
        // (offered sync as a browser that synced before is, unless the case says not: sync-pins.ts OFFER_KEY)
        if (!opts.never) await new Promise((ok, no) => { const tx = w.ws.transaction("meta", "readwrite"); tx.objectStore("meta").put(true, "offer-sync-in-tests"); tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
        document.getElementById("box").replaceChildren();
        window.confirmed = [];
        const owner = W.SyncOwner.of(w, { origin: location.origin }).start();
        const s = W.syncSection(w, document.getElementById("box"), { say() {}, fail(e) { T.logs.push(String(e)); }, usage: () => w.usage(), confirm: (t) => { confirmed.push(t); return T.answer; }, prompt: () => "This browser" }, opts);
        return (window.pn = { w, owner, s });
      };
      window.endPanel = async () => { pn.s.dispose(); pn.owner.destroy(); };
      // (what a person sees: the encryption section's own button for the setup isn't shown)
      window.seen = () => [...document.querySelectorAll("#box button")].filter((b) => b.getClientRects().length).map((b) => b.textContent);
      // (all of the panel that is seen, each text of it on its own)
      window.shown = () => { const out = [], go = (e) => { for (const n of e.childNodes) { if (n.nodeType === 3) { const r = document.createRange(); r.selectNodeContents(n); if (n.textContent.trim() && r.getClientRects().length && r.getBoundingClientRect().height > 0) out.push(n.textContent.trim()); } else go(n); } }; go(document.getElementById("box")); return out; };
      window.wait = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 25))) { if (await f()) return true; } return false; };
      return true; })()`);
    const sentNow = async () => JSON.parse(await P.ev(`fetch("/__sent").then((r) => r.text())`));
    await sentNow();
    // (a site without the E2E routes: that, in one sentence, no button, nothing sent)
    await P.ev(`fetch("/__e2eoff/1").then(() => true)`);
    let r = await P.ev(`(async () => { T.answer = true; await panel("PNL"); await pn.w.create("/a.txt", { content: "hello" }); const said = await wait(() => /Sync is not available on this site\\./.test(text())); await new Promise((r) => setTimeout(r, 200)); return { said, seen: seen(), text: text(), client: !!pn.owner.client }; })()`);
    ok(r.said && r.seen.length === 0 && !r.client && J(await sentNow()) === "[]", "the panel on a site without encrypted sync: says sync isn't available there, no button, nothing sent", r);
    await P.ev(`endPanel().then(() => fetch("/__e2eoff/0")).then(() => true)`);
    // (an account that never had sync: one button, the setup)
    r = await P.ev(`(async () => { await panel("PNL", pn.w); const up = await wait(() => seen().includes("Turn on sync…")); await new Promise((r) => setTimeout(r, 300)); return { up, seen: seen(), text: text(), lease: !!(await pn.owner.durable()) }; })()`);
    ok(r.up && J(r.seen) === J(["Turn on sync…"]) && /encrypted in this browser before they're sent/.test(r.text) && !/Turn on encrypted sync/.test(r.text) && !r.lease, "an account with no keys: one button, Turn on sync, and that files are encrypted here first; no second choice shown", r);
    // (declined: nothing made, nothing sent)
    r = await P.ev(`(async () => { T.answer = false; click("Turn on sync…"); await wait(() => confirmed.length > 0); await new Promise((r) => setTimeout(r, 200)); T.answer = true; return { confirmed, device: !!(await deviceOf("PNL")), seen: seen() }; })()`);
    ok(r.confirmed.length === 1 && r.confirmed[0].startsWith(C.TURN_ON) && /\n\n1 data file \(5 B\) will be encrypted and uploaded\. /.test(r.confirmed[0]) && !r.device && J(r.seen) === J(["Turn on sync…"]) && J(await sentNow()) === "[]", "its question: what encrypted sync means, and what will be uploaded; declined, no keys are made and nothing is sent", r);
    // (a setup that fails is said, though the encryption section's own button stays hidden)
    r = await P.ev(`(async () => { const real = crypto.subtle.generateKey; crypto.subtle.generateKey = () => { throw new Error("no keys today"); }; click("Turn on sync…"); const said = await wait(() => [...document.querySelectorAll("#box .error")].some((e) => e.getClientRects().length && /can't be turned on here/.test(e.textContent))); crypto.subtle.generateKey = real; return { said, seen: seen(), text: text(), device: !!(await deviceOf("PNL")) }; })()`);
    ok(r.said && !r.device && J(r.seen) === J(["Turn on sync…"]), "a setup that fails: said in the panel, and the one button still there", r);
    // (the server wants a recent sign-in first: that is said, with its link, and nothing else of the encryption section is seen)
    await P.ev(`fetch("/__old/1").then(() => true)`);
    r = await P.ev(`(async () => { click("Turn on sync…"); const said = await wait(() => shown().includes(Panel.TURN_ON_SIGN_IN)); await new Promise((r) => setTimeout(r, 200)); const a = [...document.querySelectorAll("#box .sync-e2e a")].find((x) => x.getClientRects().length); return { said, shown: shown(), link: a && { text: a.textContent, href: a.getAttribute("href") }, in: document.querySelector("#box .sync-e2e").innerText }; })()`);
    await P.ev(`fetch("/__old/0").then(() => true)`);
    await sentNow();
    ok(r.said && /reauth/.test(r.link?.href ?? "") && J(r.shown.slice(0, 2)) === J(["Sync", "Turn on sync…"]) && /^Sync your files/.test(r.shown[2]) && r.shown.length === 6 && J(r.shown.slice(-2)) === J([await P.ev(`Panel.TURN_ON_SIGN_IN`), r.link.text]), "a recent sign-in is needed first: the panel shows that and its link, under the one button, and nothing else", r);
    // (accepted: the keys, the recovery code, sync on, asked once in all)
    r = await P.ev(`(async () => { click("Turn on sync…"); const code = await wait(() => !!document.querySelector(".e2e-code-dialog"), 15000); const leaseBefore = await pn.owner.durable(); saveAndClose(); const on = await wait(() => !!pn.owner.client, 15000); await wait(() => seen().includes("Turn off sync here")); return { code, leaseBefore, on, sealed: !!pn.owner.client?.opts?.e2e?.keys, asked: confirmed.length, seen: seen(), device: (await deviceOf("PNL"))?.recoveryShown, text: text() }; })()`);
    const posts = await sentNow();
    ok(r.code && r.leaseBefore === null && r.on && r.sealed && r.asked === 4 && r.device === true && r.seen.includes("Turn off sync here") && !r.seen.some((b) => /^Turn on/.test(b)), "accepted: this browser's keys and the recovery code, then sync on with a client that has the keys; asked once, not again for the upload", { ...r, posts });
    ok(J(posts.slice(0, 2)) === J(["POST /api/sync/v1/e2e/chain", "POST /api/sync/v1/enable"]), "the keys go to the account before sync is turned on", posts);
    // (turned off here and on again: this browser's keys are here, so it is only sync, asked in words of its own)
    r = await P.ev(`(async () => { click("Turn off sync here"); await wait(() => !pn.owner.client && seen().includes("Turn on sync…")); const off = seen(); confirmed.length = 0; click("Turn on sync…"); const on = await wait(() => !!pn.owner.client); return { off, on, sealed: !!pn.owner.client?.opts?.e2e?.keys, confirmed }; })()`);
    ok(r.on && r.sealed && r.confirmed.length === 1 && /^Turn on sync\?\n1 data file \(5 B\) will be encrypted and uploaded/.test(r.confirmed[0]), "off here and on again: asked once, no new setup, a client with the keys again", r);
    // (this browser's files become My files' copy, as the Agents page makes them: no sync to turn on, and where they are instead)
    r = await P.ev(`(async () => {
      const mine = async (v) => { await new Promise((ok, no) => { const tx = pn.w.ws.transaction("meta", "readwrite"), s = tx.objectStore("meta"); v ? s.put(v, "myfiles-keys") : s.delete("myfiles-keys"); tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); pn.owner.nudge("off"); };
      await mine({ account: "a".repeat(64), vid: "v", at: Date.now(), held: [] });
      const said = await wait(() => !pn.owner.client && !!document.querySelector("#box a[href='/agents/']")); await new Promise((r) => setTimeout(r, 300));
      const out = { said, seen: seen(), text: text(), link: document.querySelector("#box a[href='/agents/']")?.textContent };
      await mine(null);
      return { ...out, back: await wait(() => seen().includes("Turn on sync…") || !!pn.owner.client) }; })()`);
    ok(r.said && r.link === "Open the Agents page" && r.text.split("My files keeps these files in Cloud").length === 2 && !r.seen.some((b) => /^Turn o/.test(b)) && !/not in this browser/.test(r.text) && r.seen.includes("Approve a new device…") && r.back, "a browser whose files My files keeps: that, once, with the way to the Agents page; no Turn on sync, and its devices still here", r);
    await P.ev(`endPanel().then(() => true)`);
    // (an account whose sync was on before encryption: the same one button)
    await sentNow();
    r = await P.ev(`(async () => { await panel("OLD"); const up = await wait(() => seen().includes("Turn on sync…")); await new Promise((r) => setTimeout(r, 300)); const before = { seen: seen(), text: text() }; click("Turn on sync…"); const code = await wait(() => !!document.querySelector(".e2e-code-dialog"), 15000); saveAndClose(); const on = await wait(() => !!pn.owner.client, 15000); return { up, before, code, on, sealed: !!pn.owner.client?.opts?.e2e?.keys }; })()`);
    ok(r.up && r.before.seen.includes("Turn on sync…") && !r.before.text.includes(C.USED) && r.code && r.on && r.sealed, "an account whose sync was on before encryption: the same button, not told to delete anything first, and then a client with the keys", r);
    await P.ev(`endPanel().then(() => true)`);
    // (a setup agreed to that failed is over: when sync is turned on some other way later, as when a setup from another device
    //  lands, what will be uploaded is asked again)
    r = await P.ev(`(async () => { await panel("AGR"); await pn.w.create("/a.txt", { content: "hello" }); await wait(() => seen().includes("Turn on sync…"));
      const real = crypto.subtle.generateKey; crypto.subtle.generateKey = () => { throw new Error("no keys today"); }; click("Turn on sync…"); const failed = await wait(() => shown().some((t) => /can't be turned on here/.test(t))); crypto.subtle.generateKey = real;
      const first = confirmed.length, hash = await accountHash(IDS.AGR), m = await K.DeviceKeys.create("other", e2eAccountOf(hash)); await m.confirm();
      const D = (await import("/sagebrush-e2e.js")).DeviceKeys, load = D.load; let pending = true;
      D.load = async (...a) => { if (pending) throw Object.assign(new Error("x"), { code: "enroll_pending" }); return load.apply(D, a); };
      try {
        pn.owner.own = { ...pn.owner.own, reason: "x" }; pn.owner["changed"]();
        const waits = await wait(() => shown().includes(S.SETUP_PENDING)); pending = false; T.answer = false;
        const asked = await wait(() => confirmed.length > first, 12000); await new Promise((r) => setTimeout(r, 300));
        return { failed, first, waits, asked, confirmed, lease: await pn.owner.durable() };
      } finally { D.load = load; T.answer = true; } })()`);
    ok(r.failed && r.first === 1 && r.waits && r.asked && r.confirmed.length === 2 && /will be encrypted and uploaded/.test(r.confirmed[1]) && r.lease === null, "a setup agreed to that failed: sync turned on another way later asks what will be uploaded, and declined, stays off", r);
    await P.ev(`endPanel().then(() => true)`);
    // (the account's keys can't be read: asked again after longer and longer waits, and as before once they can)
    await P.ev(`fetch("/__chaindown/1").then(() => true)`);
    r = await P.ev(`(async () => { const waits = []; await panel("OLD", undefined, { random: () => 0.5, after: (ms, f) => { waits.push(ms); const t = setTimeout(f, 30); return () => clearTimeout(t); } }); await wait(() => waits.length >= 8); await fetch("/__chaindown/0"); const back = await wait(() => seen().length > 0); const n = waits.length; await new Promise((r) => setTimeout(r, 400)); return { waits: waits.slice(0, 8), back, seen: seen(), after: waits.length - n }; })()`);
    ok(J(r.waits) === J([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]) && r.back && r.after <= 1, "the account's keys can't be read: the panel asks again after 2 s, then twice as long each time, up to a minute, until they can", r);
    await P.ev(`endPanel().then(() => true)`);
    // ---- a browser that never synced: sync isn't offered here, nor started
    await sentNow();
    // (the panel has drawn all it draws once the status and the keys were read; what isn't there is looked for after that)
    const settled = `await wait(() => reads > 0 && !text().includes("Checking sync")); await new Promise((r) => setTimeout(r, 600));`;
    await P.ev(`(() => { window.reads = 0; const f = window.fetch; window.fetch = (...a) => { const r = f(...a); if (String(a[0]).includes("/e2e/chain")) r.then(() => reads++, () => {}); return r; }; return true; })()`);
    r = await P.ev(`(async () => { await panel("NVR", undefined, { never: true }); await pn.w.create("/a.txt", { content: "hello" }); ${settled} return { seen: seen(), text: text(), all: document.querySelectorAll("#box button").length, lease: !!(await pn.owner.durable()), client: !!pn.owner.client }; })()`);
    ok(r.text.trim() === "" && r.all === 0 && !r.lease && !r.client && J(await sentNow()) === "[]", "never synced here, an account without sync: nothing offered, nothing sent", r);
    // (this browser gets the account's keys, as My files makes them: still nothing turned on, and the keys can be managed)
    r = await P.ev(`(async () => { await endPanel(); reads = 0; const m = await K.DeviceKeys.create("here", e2eAccountOf(await accountHash(IDS.NVR))); await m.confirm(); await fetch("/__sent"); await panel("NVR", pn.w, { never: true }); ${settled} return { seen: seen(), text: text(), lease: !!(await pn.owner.durable()), client: !!pn.owner.client }; })()`);
    ok(!r.seen.some((b) => /^Turn on/.test(b)) && r.seen.includes("Approve a new device…") && !r.lease && !r.client && !J(await sentNow()).includes("/enable"), "…with this browser's keys made by something else: they can be managed, and sync isn't offered", r);
    // (the account syncs in another browser: said, and it can be deleted; no way in here)
    r = await P.ev(`(async () => { await endPanel(); reads = 0; await fetch("/__elsewhere/1"); await panel("NVR", undefined, { never: true }); ${settled} return { seen: seen(), text: text(), lease: !!(await pn.owner.durable()), client: !!pn.owner.client }; })()`);
    ok(/not in this browser/.test(r.text) && r.seen.includes("Delete my synced data…") && !r.seen.some((b) => /^Turn on/.test(b)) && !r.lease && !r.client && !J(await sentNow()).includes("/enable"), "never synced here, an account that syncs elsewhere: that is said, Delete is there, Turn on isn't", r);
    // (one that synced and turned it off is offered it as before; for another account it isn't)
    r = await P.ev(`(async () => { await endPanel(); await fetch("/__elsewhere/0"); const w = await W.Workspace.open({ name: "pnl-used" + Math.random(), mainName: "pnlm-used" + Math.random() }); await W.switchTo(w, (await accountHash(IDS.OLD)) + ":1:" + w.device); await W.syncOff(w);
      await panel("OLD", w, { never: true }); const back = await wait(() => seen().includes("Turn on sync…")); await endPanel(); reads = 0; await panel("NVR", w, { never: true }); ${settled} return { back, seen: seen() }; })()`);
    ok(r.back && !r.seen.some((b) => /^Turn on/.test(b)), "synced here before and turned off: offered to that account, not to another one", r);
    // (what was synced before encryption, cleared: that account's still)
    const lease = (w, change) => `await new Promise((ok, no) => { const tx = ${w}.ws.transaction("meta", "readwrite"), m = tx.objectStore("meta"); ${change} tx.oncomplete = ok; tx.onabort = () => no(tx.error); });`;
    r = await P.ev(`(async () => { await endPanel(); const w = pn.w; ${lease("w", `m.get("sync:current").onsuccess = (e) => m.put({ ...e.target.result, why: "encrypted", rejoins: true }, "sync:current");`)}
      const has = !!(await K.DeviceKeys.load(e2eAccountOf(await accountHash(IDS.NVR)))); reads = 0; await panel("NVR", w, { never: true }); ${settled} const nvr = seen(); await endPanel(); await panel("OLD", w, { never: true }); const back = await wait(() => seen().includes("Turn on sync…")); await endPanel(); return { has, nvr, back }; })()`);
    ok(r.has && r.back && !r.nvr.some((b) => /^Turn on/.test(b)), "…also where what was synced before encryption was cleared here, and the other account has its keys here", r);
    // (sync isn't open to an account: said only to one that synced here)
    r = await P.ev(`(async () => { const w = pn.w, f = window.fetch, out = {}; window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).includes("/api/sync/v1/status")) return r; const b = await r.json(); return new Response(JSON.stringify({ ...b, available: false, reason: "not_allowlisted", state: "off" }), { status: 200, headers: { "content-type": "application/json" } }); };
      try { for (const k of ["OLD", "NVR"]) { await panel(k, w, { never: true }); await wait(() => /not available for this account/.test(text()), 2500); await wait(() => !text().includes("Checking sync")); out[k] = text().trim(); await endPanel(); } } finally { window.fetch = f; } return out; })()`);
    ok(/not available for this account/.test(r.OLD) && r.NVR === "", "sync not available for the account: said to the one that synced here, nothing to another", r);
    // (a lease that can't be read: said, not checked for ever, whatever build left it)
    for (const [proto, says] of [[2, /couldn't read this browser's sync data/], [null, /Turn on sync…/]]) {
      r = await P.ev(`(async () => { const w = await W.Workspace.open({ name: "pnl-bad" + Math.random(), mainName: "pnlm-bad" + Math.random() }); ${lease("w", `m.put({ gen: 1, off: true }, "sync:current"); ${proto === null ? "" : `m.put(${proto}, "sync:proto");`}`)}
        await panel("NVR", w, { never: true }); await wait(() => text() && !text().includes("Checking sync")); await new Promise((r) => setTimeout(r, 600)); const out = { text: text(), on: [...document.querySelectorAll("#box button")].some((b) => /^Turn on/.test(b.textContent) && !b.disabled) }; await endPanel(); return out; })()`);
      ok(says.test(r.text) && !/Checking sync/.test(r.text) && !r.on, `a lease that names no account, ${proto === null ? "no build noted" : "from before encryption"}: the panel says what is wrong`, r);
    }
    // (an account that syncs elsewhere, and no keys of it here: no way in either)
    r = await P.ev(`(async () => { await K.resetDevice(e2eAccountOf(await accountHash(IDS.NVR))); await fetch("/__elsewhere/1"); reads = 0; await panel("NVR", undefined, { never: true }); ${settled} const out = { seen: seen(), text: text() }; await fetch("/__elsewhere/0"); return out; })()`);
    ok(/not in this browser/.test(r.text) && !r.seen.some((b) => /^(Turn on|Set up this browser|Use your recovery)/.test(b)), "…and with no keys here: neither Turn on, nor a set-up, nor a recovery code is offered", r);
    await P.ev(`endPanel().then(() => true)`);
    // (another browser of an account that has keys: the section's own way in, no Turn on)
    r = await P.ev(`(async () => { await K.resetDevice(e2eAccountOf(await accountHash(IDS.OLD))); await panel("OLD"); await wait(() => seen().some((b) => /^Set up this browser/.test(b))); return { seen: seen(), text: text(), client: !!pn.owner.client }; })()`);
    ok(r.seen.includes("Set up this browser from another device…") && !r.seen.some((b) => /^Turn on/.test(b)) && !r.client && /not in this browser/.test(r.text), "a browser with no keys for an account that has some: how to set it up, no Turn on", r);
    await P.ev(`endPanel().then(() => { T.sync = { on: false, used: false }; T.reason = undefined; document.getElementById("box").replaceChildren(); return true; })`);
  }

  // ---- second-device enrollment through the section, two browsers (two origins, so two IndexedDBs) on one account:
  // E (this tab) has a device; N (a localhost tab) sets itself up from it
  const Q = await B.tab();
  await Q.send("Page.navigate", { url: ORIGIN.replace("127.0.0.1", "localhost") + "/" });
  await Q.until(`window.ready === true`, 15000);
  const E = { ...C, ...(await P.ev(`({ INTRO: Panel.SETUP_INTRO, HERE: Panel.COMPARE_HERE, THERE: Panel.COMPARE_THERE, MISMATCH: Panel.MISMATCH_LINE, PENDING: S.SETUP_PENDING, START_OVER: Panel.START_OVER_CONFIRM })`)) };
  for (const T of [P, Q]) await T.ev(`(() => {
    window.dlg = () => document.querySelector(".e2e-enroll-dialog");
    window.dlgText = () => dlg()?.innerText ?? "";
    window.dlgButtons = () => [...(dlg()?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
    window.bigOf = () => dlg()?.querySelector("pre")?.textContent ?? "";
    window.pendingN = () => new Promise((res, rej) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const tx = r.result.transaction("pending", "readonly"); const q = tx.objectStore("pending").getAll(); tx.oncomplete = () => { r.result.close(); res(q.result.filter((x) => x.role === "N")); }; }; r.onerror = () => rej(r.error); });
    return true; })()`);
  await P.ev(`(async () => { await as("ENR"); const m = await K.DeviceKeys.create("desk", e2eAccountOf(await accountHash(IDS.ENR))); await m.confirm(); window.enrCode = m.recoveryCode; window.current = "ENR"; return true; })()`);
  await Q.ev(`(window.current = "ENR", true)`);
  // (the digits typed in the approving browser, and its Approve)
  const typeCode = (code) => P.ev(`(() => { dlg().querySelector("input").value = ${J(code)}; click("Approve"); return true; })()`);
  const MARKUP = `Lena's <img src=x onerror="window.pwned=1"><b>laptop</b>`;
  const enrollRound = async (label) => {
    // (N: the section offers the setup; the setup code shown)
    // (the setup object spied on: when the page itself calls confirmCode and approved, SEC A C1)
    const n = await Q.ev(`(async () => { T.reason = undefined; T.label = ${J(label)}; T.enabled = 0; T.reconciled = 0;
      window.spy = { confirm: [], approved: 0 };
      const spyK = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), enroll: async (...a) => { const en = await K.DeviceKeys.enroll(...a); const c = en.confirmCode.bind(en), ap = en.approved.bind(en); en.confirmCode = (x) => { spy.confirm.push(x); return c(x); }; en.approved = (o) => { spy.approved++; return ap({ ...o, onCommit: () => { o?.onCommit?.(); spy.atCommit = dlgButtons(); } }); }; return en; } } };
      await section({ chunk: async () => spyK }).refresh(); const b = buttons(); click("Set up this browser from another device…");
      for (let i = 0; i < 200 && !bigOf(); i++) await new Promise((r) => setTimeout(r, 25)); return { buttons: b, setup: bigOf(), text: dlgText() }; })()`);
    // (E: the section offers the approval; the setup code typed, with its spaces)
    const e = await P.ev(`(async () => { T.reason = undefined; T.label = ${J(n.setup)};
      window.spyE = {};
      const spyK = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async (...a) => { const k = await K.DeviceKeys.load(...a); if (!k) return k; const ae = k.approveEnrollment.bind(k);
        k.approveEnrollment = async (...b) => { const ap = await ae(...b); const c = ap.complete.bind(ap); ap.complete = (o) => c({ ...o, onCommit: () => { o?.onCommit?.(); spyE.atCommit = dlgButtons(); } }); return ap; }; return k; } } };
      await section({ chunk: async () => spyK }).refresh(); const b = buttons(); click("Approve a new device…"); return { buttons: b }; })()`);
    await Q.until(`dlgButtons().includes("They match")`, 20000);
    await P.until(`dlgButtons().includes("Approve")`, 20000);
    const codes = { n: await Q.ev(`bigOf()`), e: await P.ev(`bigOf()`), eText: await P.ev(`dlgText()`), nText: await Q.ev(`dlgText()`), spy: await Q.ev(`({ ...spy, confirm: [...spy.confirm] })`) };
    return { n, e, codes };
  };

  // ---- the whole setup: both sides show the same code; N posts nothing more until its own person taps; then N is a
  // device, sync turned on there, and E says the new browser was added
  {
    const r = await enrollRound(MARKUP);
    ok(J(r.n.buttons) === J(["Set up this browser from another device…", "Use your recovery code…"]) && r.n.text.includes(E.INTRO) && /^[a-z2-7]{5}( [a-z2-7]{1,5}){5}$/.test(r.n.setup), "a chain and no device here: the section offers setting this browser up; the setup code shown in groups of five", r.n);
    ok(J(r.e.buttons) === J(["Approve a new device…", "Replace recovery code…"]), "a browser with a device: the section offers approving a new one", r.e);
    ok(/^\d{3} \d{3}$/.test(r.codes.n) && r.codes.e === "" && !r.codes.eText.replace(/\s/g, "").includes(r.codes.n.replace(" ", "")) && r.codes.nText.includes(E.HERE) && r.codes.eText.includes(E.THERE) && r.codes.eText.includes(MARKUP), "the new browser shows six digits; the approving one shows none, asks for them, and shows the new browser's name", r.codes);
    // (SEC A C2: the name, which may hold "<", is text on both devices: no element made from it, no handler run)
    const inert = async (T) => T.ev(`({ els: document.querySelectorAll(".e2e-enroll-dialog img, .e2e-enroll-dialog b, #box img, #box b").length, pwned: window.pwned === 1 })`);
    const [iE, iN] = [await inert(P), await inert(Q)];
    ok(iE.els === 0 && !iE.pwned && iN.els === 0 && !iN.pwned, "a name with markup is shown as text on the approving browser, and nothing of it becomes an element on either", { iE, iN });
    // (SEC A C1: the code shown on this browser, and its person hasn't tapped: the page itself confirmed nothing)
    ok(r.codes.spy.confirm.length === 0 && r.codes.spy.approved === 0, "the code shown, no tap yet: the page hasn't called confirmCode or approved()", r.codes.spy);
    await typeCode("000 00");
    await P.until(`dlgText().includes(Panel.NOT_THOSE)`, 5000);
    await new Promise((r) => setTimeout(r, 1500));
    ok(await Q.ev(`(async () => { const [p] = await pendingN(); return (await fetch("/api/sync/v1/e2e/enroll/" + p.session + "/4")).status; })()`) === 404, "other digits: asked again, and nothing is approved");
    await typeCode(r.codes.n);
    await P.until(`dlgText().includes('click "They match" in the new browser')`, 20000);
    // (SEC A C1/N1: E approved, and N still posts no phase 5 and keeps no commit before its own person's tap)
    await new Promise((r) => setTimeout(r, 2500));
    const before = await Q.ev(`(async () => { const s = bigOf(); const p = await pendingN(); const session = p[0]?.session; const m = session ? (await fetch("/api/sync/v1/e2e/enroll/" + session + "/5")).status : null; return { p: p.map((x) => ({ phase: x.phase, commit: !!x.commit })), m, dev: !!(await deviceOf("ENR")) }; })()`);
    ok(before.p.length === 1 && before.p[0].phase === 3 && !before.p[0].commit && before.m === 404 && !before.dev, "approved on the other device only: this browser has posted no last step, recorded no commit and kept no device before its own person says the codes match", before);
    const stillNone = await Q.ev(`({ ...spy, confirm: [...spy.confirm] })`);
    ok(stillNone.confirm.length === 0 && stillNone.approved === 0, "the other device approved: still no confirmCode and no approved() here before this person's tap", stillNone);
    await Q.ev(`click("They match")`);
    const tapped = await Q.ev(`({ ...spy, confirm: [...spy.confirm] })`);
    ok(J(tapped.confirm) === J([r.codes.n.replace(" ", "")]) && tapped.approved === 1, "the tap: confirmCode called once, with the code shown, then approved()", { tapped, shown: r.codes.n });
    // (the section is drawn again once the setup ends: its words read after that)
    await Q.until(`T.enabled === 1 && !dlg() && !sec.busy() && text().includes(Panel.ON_LINE)`, 30000).catch(() => {});
    await P.until(`!dlg()`, 30000);
    const after = await Q.ev(`(async () => ({ dev: !!(await deviceOf("ENR")), pending: (await pendingN()).length, text: text(), reconciled: T.reconciled, enabled: T.enabled }))()`);
    const eAfter = await P.ev(`(async () => { for (let i = 0; i < 100 && !text().includes("Added"); i++) await new Promise((r) => setTimeout(r, 25)); return text(); })()`);
    ok(after.dev && after.pending === 0 && after.enabled === 1 && after.reconciled >= 1 && after.text.includes(C.ON), "this browser's own tap: it becomes a device of the account, its setup record cleared, sync turned on once, the owner asked to decide again, the section says it's on", after);
    const commits = { n: await Q.ev(`spy.atCommit ?? null`), e: await P.ev(`spyE.atCommit ?? null`) };
    ok(Array.isArray(commits.n) && !commits.n.includes("Cancel") && Array.isArray(commits.e) && !commits.e.includes("Cancel"), "at each browser's commit boundary the dialog is redrawn in the same tick with no Cancel: no click can come after the last check (SEC B)", commits);
    ok(eAfter.includes("Added " + MARKUP) && (await inert(P)).els === 0, "the approving browser says the new one was added, by its name, as text", eAfter);
  }

  // ---- turned on without a recent sign-in: asked to confirm it, nothing is on
  {
    const o = await P.ev(`(async () => {
      await as("NEW1"); await fetch("/__old/1"); T.sync = { on: false, used: false }; T.enabled = 0; T.label = null;
      await section().refresh(); click("Turn on encrypted sync…");
      for (let i = 0; i < 200 && !text().includes(Panel.TURN_ON_SIGN_IN); i++) await new Promise((r) => setTimeout(r, 25));
      const out = { asks: text().includes(Panel.TURN_ON_SIGN_IN) && !!document.querySelector("#box a[href^='/auth/login?reauth=1']"), errors: document.querySelectorAll("#box .error").length, enabled: T.enabled, dev: !!(await deviceOf("NEW1")), code: !!document.querySelector("dialog"), buttons: buttons() };
      await fetch("/__old/0"); await as("ENR"); return out; })()`);
    ok(o.asks && o.errors === 0 && o.enabled === 0 && !o.dev && !o.code && o.buttons.includes("Turn on encrypted sync…"), "turning on without a recent sign-in: asked to confirm it, and nothing is on", o);
  }

  // ---- a command-line device removed: a sign-in wanted, and what the removal has left to do, are said
  {
    const o = await P.ev(`(async () => {
      const wait = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 25)); return f(); };
      let clis = [{ device: { id: "c1", name: "server", kind: "cli" } }], refuse = "sign_in", volumes = [], seal = { left: 1, why: "failed" }, sealed = 0; const out = {};
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => [], devices: async () => clis,
        removeDevice: async () => { if (refuse) throw Object.assign(new Error("x"), { code: refuse }); clis = []; volumes = ["v"]; }, codeKnownTo: () => [], codeMadeBy: () => null };
      const chunk = async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev }, removeBrowser: (k, id, o) => k.removeDevice(id, o), unfinished: async () => volumes, sealAgain: async () => { sealed++; if (!seal.left) volumes = []; return seal; } });
      const link = () => !!document.querySelector("#box a[href^='/auth/login?reauth=1']");
      await section({ chunk }).refresh();
      out.quiet = sealed === 0 && !text().includes("isn't finished");
      click("Remove…"); out.signIn = await wait(() => text().includes(Panel.REMOVE_SIGN_IN) && link()) && !text().includes("couldn't be removed");
      refuse = "keys_left"; click("Remove…"); out.keys = await wait(() => text().includes(Panel.removeKeysLeft("server"))) && clis.length === 1;
      refuse = false; click("Remove…");
      out.said = await wait(() => text().includes(Panel.UNFINISHED_LINE) && text().includes("Removed “server”"));
      await section({ chunk }).refresh();
      out.later = await wait(() => text().includes(Panel.UNFINISHED_LINE)); out.tried = sealed;
      // (a new recovery code waits for it)
      const rc = { begun: 0 }, c0 = T.confirms.length; dev.recoveryCode = () => ({ status: async () => null, begin: async () => { rc.begun++; return "x"; }, drop: async () => "none" });
      click("Replace recovery code…"); out.waits = await wait(() => text().includes(Panel.REPLACE_WAITS) && buttons().includes("Finish now")) && rc.begun === 0 && T.confirms.length === c0;
      seal = { left: 1, why: "sign_in" }; click("Replace recovery code…"); out.waitsSign = await wait(() => text().includes(Panel.REPLACE_WAITS_SIGN_IN) && link()) && rc.begun === 0;
      seal = { left: 1, why: "sign_in" }; click("Finish now");
      out.confirm = await wait(() => text().includes(Panel.UNFINISHED_SIGN_IN) && link());
      seal = { left: 0 }; click("Finish now");
      out.done = await wait(() => text().includes("Removing the device is finished.")) && !buttons().includes("Finish now");
      await section({ chunk }).refresh(); await new Promise((r) => setTimeout(r, 200));
      out.after = !text().includes("finished");
      // (what is left to do can't be read)
      let down = true; const n = sealed; clis = [{ device: { id: "c2", name: "laptop", kind: "cli" } }]; seal = { left: 0 };
      const dark = async () => ({ ...(await chunk()), unfinished: async () => { if (down) throw new Error("503"); return volumes; } });
      await section({ chunk: dark }).refresh(); click("Remove…");
      out.unread = await wait(() => text().includes(Panel.UNFINISHED_UNREAD) && text().includes("Removed “laptop”") && buttons().includes("Check again")) && sealed === n;
      down = false; click("Check again");
      out.read = await wait(() => text().includes("Removing the device is finished.")) && !text().includes(Panel.UNFINISHED_UNREAD) && sealed === n + 1;
      // (a recovery code replaced where nothing is sealed: its epoch is begun all the same)
      const m = sealed; volumes = []; clis = []; Object.assign(dev, { codeUnfinished: true, ofCode: true }); seal = { left: 1, why: "failed" };
      await section({ chunk }).refresh();
      out.code = await wait(() => text().includes(Panel.CODE_UNFINISHED.failed)) && sealed === m + 1;
      dev.codeUnfinished = false; volumes = ["v"]; await section({ chunk }).refresh();
      out.codeLater = await wait(() => text().includes(Panel.CODE_UNFINISHED.failed) && !text().includes(Panel.UNFINISHED_LINE)); seal = { left: 0 }; click("Finish now");
      out.codeDone = await wait(() => text().includes(Panel.CODE_UNFINISHED.done));
      return out; })()`);
    ok(o.signIn && o.quiet, "Remove without a recent sign-in: asks to confirm it, with the link", o);
    ok(o.keys, "…and one whose keys can't be brought along: nothing was changed, and where it can be removed all the same", o);
    ok(o.said && o.later && o.tried === 2, "a removal that isn't finished is said, and tried again when the section opens again", o);
    ok(o.waits, "…and a new recovery code waits for it: none is made, nothing is asked, and the one there is still works", o);
    ok(o.waitsSign, "…where the sign-in has to be confirmed first: it says that, with the link", o);
    ok(o.confirm && o.done && o.after, "Finish now: the sign-in asked for when it is wanted, then finished, and no longer said", o);
    ok(o.unread && o.read, "what a removal has left to do can't be read: that is said, and Check again finishes it", o);
    ok(o.code, "a new recovery code on an account that syncs nothing yet: its epoch is begun too, and said while it isn't", o);
    ok(o.codeLater && o.codeDone, "…and what is left to seal after it is said to be the code's, not a removal's", o);
  }

  // ---- the codes differ: "They're different" on the new one, three other codes typed in the approving one, end it; no device, nothing left pending, the words said
  {
    await Q.ev(`(async () => { const k = e2eAccountOf(await accountHash(IDS.ENR)); await K.resetDevice(k); return true; })()`);
    const r = await enrollRound("second try");
    for (let i = 0; i < 3; i++) await typeCode("12345");
    await Q.ev(`click("They're different")`);
    await Q.until(`!dlg() && text().includes(Panel.MISMATCH_LINE)`, 20000);
    await P.until(`!dlg() && text().includes(Panel.MISMATCH_LINE)`, 20000);
    const q = await Q.ev(`(async () => ({ dev: !!(await deviceOf("ENR")), pending: (await pendingN()).length, enabled: T.enabled, buttons: buttons() }))()`);
    ok(!q.dev && q.pending === 0 && q.enabled === 0 && J(q.buttons) === J(["Set up this browser from another device…", "Use your recovery code…"]), "the codes differ: no device here, nothing pending, sync not turned on, the setup offered again", { q, codes: r.codes });
  }

  // ---- the server wants a recent sign-in: the section asks, by the new browser's name; it adds only at the click
  {
    const NAME = `<img src=x onerror="window.pwned=1"> tablet`;
    const oldSignIn = (v) => P.ev(`fetch("/__old/${v}").then((r) => r.text()).then(Number)`);
    await enrollRound(NAME);
    await oldSignIn(1);
    await typeCode((await Q.ev(`bigOf()`)));
    await Q.ev(`click("They match")`);
    await P.until(`!dlg() && !sec.busy() && buttons().includes("Finish adding it")`, 30000);
    const look = () => P.ev(`({ text: text(), buttons: buttons(), href: document.querySelector("#box a[href^='/auth/']")?.getAttribute("href"), tab: document.querySelector("#box a[href^='/auth/']")?.target, els: document.querySelectorAll("#box img").length, pwned: window.pwned === 1, errors: document.querySelectorAll("#box .error").length })`);
    const held = await look(), line = await P.ev(`Panel.heldLine(${J(NAME)})`), at0 = await oldSignIn(0);
    ok(held.text.includes(line) && !held.text.includes("Added") && held.href === "/auth/login?reauth=1&return=%2F" && held.tab === "_blank" && held.els === 0 && !held.pwned && held.errors === 0 && J(held.buttons.filter((b) => b !== "Remove…")) === J(["Finish adding it", "Don't add it", "Approve a new device…", "Replace recovery code…"]), "the add refused for want of a recent sign-in: the section names the device, as text, links to confirming the sign-in in a tab of its own, offers to finish or not, and says nothing failed", held);
    // (the sign-in is recent again: drawn afresh three times, as pages opened later would, nothing is sent)
    for (let i = 0; i < 3; i++) await P.ev(`section().refresh().then(() => new Promise((r) => setTimeout(r, 300)))`);
    ok((await oldSignIn(1)) === at0 && (await look()).text.includes(line), "the sign-in recent again: opening the section sends nothing by itself");
    await P.ev(`click("Finish adding it")`);
    await P.until(`!sec.busy() && text().includes(Panel.STILL_HELD)`, 20000);
    ok((await look()).text.includes(line), "finished before the sign-in is confirmed: said so, and still offered");
    await oldSignIn(0);
    await P.ev(`click("Finish adding it")`);
    await P.until(`!sec.busy() && text().includes("Added")`, 20000);
    const done = await look();
    ok(done.text.includes("Added " + NAME) && !done.text.includes(line) && J(done.buttons.filter((b) => b !== "Remove…")) === J(["Approve a new device…", "Replace recovery code…"]) && done.els === 0, "the sign-in confirmed, and the click: added, and no longer asked about", done);
    await Q.until(`!dlg() && !sec.busy() && text().includes(Panel.ON_LINE)`, 30000);
    ok(await Q.ev(`deviceOf("ENR").then((d) => !!d)`), "the new browser, which only waited, is a device");
    await Q.ev(`(async () => { await K.resetDevice(e2eAccountOf(await accountHash(IDS.ENR))); return true; })()`);
    const drop = await P.ev(`(async () => { const calls = []; let left = [{ session: "s1", name: "one" }, { session: "s2", name: "two" }];
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => left, finishEnrollment: async (x) => { calls.push("finish " + x.session); return "stale"; }, dropEnrollment: async (x) => { calls.push("drop " + x.session); left = left.filter((y) => y !== x); return "dropped"; } };
      await section({ chunk: async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const none = [...calls]; [...document.querySelectorAll("#box button")].filter((b) => b.textContent === "Don't add it")[1].click();
      for (let i = 0; i < 100 && (sec.busy() || text().includes("two")); i++) await new Promise((r) => setTimeout(r, 25));
      const after = text(); click("Finish adding it"); for (let i = 0; i < 100 && !text().includes(Panel.LAPSED_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      return { none, calls, after, lapsed: text().includes(Panel.LAPSED_LINE) }; })()`);
    ok(drop.none.length === 0 && J(drop.calls) === J(["drop s2", "finish s1"]) && drop.after.includes("“one”") && !drop.after.includes("“two”") && drop.lapsed, "two waiting: Don't add it drops that one alone; one that lapsed says so", drop);
    const told = await P.ev(`(async () => { const out = []; for (const [r, cli] of [["done"], ["pending"], ["done", true]]) {
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => [{ session: "s1", name: "one", ...(cli ? { cli } : {}) }], dropEnrollment: async () => r };
      await section({ chunk: async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const want = cli ? Panel.CLI_TOO_LATE_LINE : r === "done" ? Panel.TOO_LATE_LINE : Panel.UNTOLD_LINE; click("Don't add it"); for (let i = 0; i < 100 && !text().includes(want); i++) await new Promise((r) => setTimeout(r, 25)); out.push(text().includes(want)); }
      return out; })()`);
    ok(J(told) === "[true,true,true]", "Don't add it for a browser or a command-line device that was added already, or when that can't be checked: said so", told);
    const how = await P.ev(`[Panel.TOO_LATE_LINE, Panel.CLI_TOO_LATE_LINE, Panel.START_OVER_CONFIRM]`);
    ok(how.every((t) => /choose Remove beside its name/.test(t) && !/can't be removed/.test(t)), "a browser added after all can be removed: said where, as the list now has it", how);
    // (its record gone while it is asked about, and the chain unreadable: still asked about, until it is known)
    const kept = await P.ev(`(async () => { const said = ["pending", "throw", "pending", "done"], calls = []; let left = [{ session: "s1", name: "one", device: "d1" }]; const out = [];
      const act = (what) => async (x) => { calls.push(what + " " + x.device); left = []; const r = said.shift(); if (r === "throw") throw new Error("offline"); return r; };
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => left, dropEnrollment: act("drop"), finishEnrollment: act("finish") };
      await section({ chunk: async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const says = [() => text().includes(Panel.UNTOLD_LINE), () => !!document.querySelector("#box .error"), () => text().includes("couldn't be confirmed yet"), () => text().includes(Panel.TOO_LATE_LINE)];
      for (const [k, label] of ["Don't add it", "Don't add it", "Finish adding it", "Don't add it"].entries()) { click(label); for (let i = 0; i < 400 && !(calls.length > k && says[k]()); i++) await new Promise((r) => setTimeout(r, 25)); out.push(buttons().includes("Don't add it")); }
      return { out, calls, told: text().includes(Panel.TOO_LATE_LINE) }; })()`);
    ok(J(kept) === J({ out: [true, true, true, false], calls: ["drop d1", "drop d1", "finish d1", "drop d1"], told: true }), "its record gone and the chain unreadable: still asked about, until the answer is known, and then said", kept);
    // (settled by the page's own load, not by a click: said too)
    const load = await P.ev(`(async () => { const out = []; for (const outcome of ["done", "stale"]) { let left = [{ session: "s1", name: "one", device: "d1" }];
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => { const r = left.length ? [{ session: "s1", outcome }] : []; left = []; return r; }, heldEnrollments: async () => left };
      await section({ chunk: async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const want = outcome === "done" ? "Added one" : Panel.LAPSED_LINE; for (let i = 0; i < 400 && !text().includes(want); i++) await new Promise((r) => setTimeout(r, 25)); out.push(text().includes(want) && !buttons().includes("Don't add it")); }
      return out; })()`);
    ok(J(load) === "[true,true]", "one asked about that this page's load finds added, or lapsed: said so", load);
    const settled = await P.ev(`(async () => { let left = [{ session: "s1", name: "one" }], drawn = 0;
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => { await new Promise((r) => setTimeout(r, 100)); left = []; return []; }, heldEnrollments: async () => (drawn++, left) };
      await section({ chunk: async () => ({ ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const first = buttons().includes("Finish adding it"); for (let i = 0; i < 100 && buttons().includes("Finish adding it"); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 400)); return { first, after: buttons().includes("Finish adding it"), drawn }; })()`);
    ok(settled.first && !settled.after && settled.drawn === 4, "one asked about that turns out to be settled: the section is drawn again without it, once", settled);
  }

  // ---- Cancel while waiting for the other device: no device, nothing pending, nothing said
  {
    const r = await Q.ev(`(async () => { T.label = null; await section().refresh(); click("Set up this browser from another device…");
      for (let i = 0; i < 200 && !bigOf(); i++) await new Promise((r) => setTimeout(r, 25));
      click("Cancel");
      for (let i = 0; i < 200 && dlg(); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300));
      return { dialog: !!dlg(), pending: (await pendingN()).length, dev: !!(await deviceOf("ENR")), text: text(), errors: document.querySelectorAll("#box .error").length };
    })()`);
    ok(!r.dialog && r.pending === 0 && !r.dev && r.errors === 0 && r.text.includes(C.NO_DEVICE), "Cancel while waiting: the dialog gone, no device, nothing pending, no failure said", r);
  }

  // ---- the dialog closed by the browser (Escape, repeated) while waiting: as Cancel, no device, nothing pending
  {
    await Q.ev(`(async () => { T.label = null; await section().refresh(); click("Set up this browser from another device…");
      for (let i = 0; i < 200 && !bigOf(); i++) await new Promise((r) => setTimeout(r, 25)); return true; })()`);
    for (let i = 0; i < 3; i++) {
      for (const type of ["keyDown", "keyUp"]) await Q.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
      await new Promise((r) => setTimeout(r, 200));
    }
    const r = await Q.ev(`(async () => { for (let i = 0; i < 200 && (dlg() || sec.busy()); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300));
      return { dialog: !!dlg(), busy: sec.busy(), pending: (await pendingN()).length, dev: !!(await deviceOf("ENR")), errors: document.querySelectorAll("#box .error").length };
    })()`);
    ok(!r.dialog && !r.busy && r.pending === 0 && !r.dev && r.errors === 0, "the setup's dialog closed by the browser (Escape, repeated): as Cancel, the section not left busy, no device, nothing pending", r);
  }

  // ---- a typed setup code that isn't one: said, no dialog, no request
  {
    const r = await P.ev(`(async () => { T.label = "not a code"; await section().refresh(); click("Approve a new device…"); await new Promise((r) => setTimeout(r, 200)); return { dialog: !!dlg(), text: text() }; })()`);
    ok(!r.dialog && /isn't a setup code/.test(r.text), "a typed setup code that isn't one: said, and no setup starts", r);
  }

  // ---- a setup past its last step but not on the chain yet: the reason and Start over, whose confirm says what
  // happens; declined, nothing changes; accepted, the record goes and the owner decides again
  {
    const r = await Q.ev(`(async () => {
      let started = 0;
      const pend = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { throw Object.assign(new Error("finishing setup"), { code: "enroll_pending" }); } }, startOverEnrollment: async () => { started++; } };
      await section({ chunk: async () => pend }).refresh();
      const shown = { text: text(), buttons: buttons() };
      const n0 = T.reconciled;
      T.answer = false; click("Start over…"); await new Promise((r) => setTimeout(r, 100));
      const declined = started;
      T.answer = true; click("Start over…"); for (let i = 0; i < 100 && !started; i++) await new Promise((r) => setTimeout(r, 25));
      return { shown, declined, started, confirm: T.confirms.at(-1), reconciled: T.reconciled - n0 };
    })()`);
    ok(r.shown.text.includes(E.PENDING) && J(r.shown.buttons) === J(["Start over…"]) && r.declined === 0 && r.started === 1 && r.confirm === E.START_OVER && r.reconciled >= 1, "a setup still finishing: the reason, and Start over, which asks first and then clears it", r);
  }

  // ---- (review round 1) a setup finishing here is followed: the section asks again while pending, and when the add
  // lands it says so and starts sync; this device's stored approvals are finished from the panel too
  {
    const r = await Q.ev(`(async () => {
      let landed = false, resumed = 0; const n0 = { e: T.enabled, r: T.reconciled };
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => { resumed++; return []; } };
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { if (!landed) throw Object.assign(new Error("finishing"), { code: "enroll_pending" }); return dev; } } };
      await section({ chunk: async () => ch }).refresh();
      const before = text();
      landed = true;
      for (let i = 0; i < 400 && !text().includes(Panel.ON_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 100));
      return { before: before.includes(S.SETUP_PENDING), after: text().includes(Panel.ON_LINE), enabled: T.enabled - n0.e, reconciled: T.reconciled - n0.r, resumed, arg: T.enableArgs.at(-1), hash: await accountHash(IDS[window.current]) };
    })()`);
    ok(r.before && r.after && r.enabled === 1 && r.reconciled >= 1 && r.resumed >= 1 && r.arg === r.hash, "a setup finishing here: the section asks again by itself, and when the add lands says it's on and starts sync once; stored approvals are resumed from the panel", r);
  }

  // ---- (SEC B round 2) a setup seen finishing for one account starts sync only for that account: another signed in
  // meanwhile, whose device loads, is never turned on by it
  {
    const r = await Q.ev(`(async () => {
      let landed = false; const n0 = { e: T.enabled, r: T.reconciled };
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [] };
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { if (!landed) throw Object.assign(new Error("finishing"), { code: "enroll_pending" }); return dev; } } };
      window.current = "ENR";
      await section({ chunk: async () => ch }).refresh();
      const before = text().includes(S.SETUP_PENDING);
      window.current = "NEW1"; landed = true;
      for (let i = 0; i < 400 && !text().includes(Panel.ON_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 200));
      const out = { before, on: text().includes(Panel.ON_LINE), enabled: T.enabled - n0.e, reconciled: T.reconciled - n0.r };
      window.current = "ENR";
      return out;
    })()`);
    ok(r.before && r.on && r.enabled === 0 && r.reconciled === 0, "a setup seen finishing for one account, then another account signed in: sync isn't turned on for the other account", r);
  }

  // ---- (SEC B round 2) the account switches DURING the pending load: what is remembered is the account that load was
  // for, so the other account's device, when it loads, is never turned on by it
  {
    const r = await Q.ev(`(async () => {
      let landed = false; const n0 = { e: T.enabled, r: T.reconciled };
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [] };
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { if (!landed) { window.current = "NEW1"; throw Object.assign(new Error("finishing"), { code: "enroll_pending" }); } return dev; } } };
      window.current = "ENR";
      await section({ chunk: async () => ch }).refresh();
      landed = true;
      for (let i = 0; i < 400 && !text().includes(Panel.ON_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 200));
      const out = { on: text().includes(Panel.ON_LINE), enabled: T.enabled - n0.e, reconciled: T.reconciled - n0.r };
      window.current = "ENR";
      return out;
    })()`);
    ok(r.on && r.enabled === 0 && r.reconciled === 0, "the account switched while the pending setup was being read: sync isn't turned on for the account signed in after", r);
  }

  // ---- (review round 2) one failed check (a 503) while a setup is finishing doesn't end the polling: the add that lands
  // afterwards is followed, and sync turned on for that account
  {
    const r = await Q.ev(`(async () => {
      let landed = false, fail503 = 0; const n0 = { e: T.enabled };
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [] };
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { if (!landed) throw Object.assign(new Error("finishing"), { code: "enroll_pending" }); return dev; } } };
      window.current = "ENR";
      let polls = 0;
      await section({ chunk: async () => ch, chain: async () => { polls++; if (polls === 2) { fail503++; return { status: 503 }; } return deps().chain(); } }).refresh();
      for (let i = 0; i < 400 && polls < 3; i++) await new Promise((r) => setTimeout(r, 25));
      landed = true;
      for (let i = 0; i < 400 && !text().includes(Panel.ON_LINE); i++) await new Promise((r) => setTimeout(r, 25));
      return { fail503, on: text().includes(Panel.ON_LINE), enabled: T.enabled - n0.e };
    })()`);
    ok(r.fail503 === 1 && r.on && r.enabled === 1, "a 503 on one of the checks while a setup is finishing: the section keeps checking, follows the add when it lands, and turns sync on once", r);
  }

  // ---- (review round 1) a browser whose device was removed elsewhere: said, with Reset (never a setup that can't work)
  {
    const r = await Q.ev(`(async () => {
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: async () => { throw Object.assign(new Error("removed"), { code: "no_device" }); } } };
      await section({ chunk: async () => ch }).refresh();
      return { text: text(), buttons: buttons() };
    })()`);
    ok(r.text.includes(await P.ev(`Panel.REMOVED_LINE`)) && J(r.buttons) === J(["Reset this device…"]), "a device here the chain no longer lists: the words, and Reset; no setup offered", r);
  }

  // ---- (review round 1) a name of 64 characters ending in an emoji is kept whole; the setup starts
  {
    const r = await Q.ev(`(async () => {
      T.label = "a".repeat(63) + "\u{1F600}"; let named = null;
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), enroll: (name, ...a) => { named = name; return K.DeviceKeys.enroll(name, ...a); } } };
      await section({ chunk: async () => ch }).refresh();
      click("Set up this browser from another device…");
      for (let i = 0; i < 200 && !bigOf(); i++) await new Promise((r) => setTimeout(r, 25));
      const shown = !!bigOf();
      if (dlg()) click("Cancel");
      for (let i = 0; i < 200 && (dlg() || sec.busy()); i++) await new Promise((r) => setTimeout(r, 25));
      return { shown, named, errors: document.querySelectorAll("#box .error").length };
    })()`);
    ok(r.shown && r.named === "a".repeat(63) + "\u{1F600}" && r.errors === 0, "a 64-character name ending in an emoji: kept whole (never cut inside the emoji), and the setup code shown", { shown: r.shown, len: r.named && [...r.named].length, errors: r.errors });
  }

  // ---- (review round 1) the section closed while the setup starts: no dialog over the page, nothing left pending
  {
    const r = await Q.ev(`(async () => {
      T.label = null; let open; const gate = new Promise((ok) => { open = ok; });
      const ch = { ...K, DeviceKeys: { ...K.DeviceKeys, load: (...a) => K.DeviceKeys.load(...a), enroll: async (...a) => { await gate; return K.DeviceKeys.enroll(...a); } } };
      const s = section({ chunk: async () => ch }); await s.refresh();
      click("Set up this browser from another device…");
      await new Promise((r) => setTimeout(r, 100));
      s.dispose(); open();
      for (let i = 0; i < 200 && s.busy(); i++) await new Promise((r) => setTimeout(r, 25));
      await new Promise((r) => setTimeout(r, 300));
      return { dialog: !!dlg(), pending: (await pendingN()).length, busy: s.busy() };
    })()`);
    ok(!r.dialog && r.pending === 0 && !r.busy, "the section closed while the setup started: no dialog opens, nothing is left pending", r);
  }

  // ---- the recovery code replaced: the old one goes on until the new one is saved; then a lost browser, set up again with
  // the code alone, through the section; and the lost one removed
  {
    await Q.ev(`(async () => { await K.resetDevice(e2eAccountOf(await accountHash(IDS.ENR))); return true; })()`);
    for (const T of [P, Q]) await T.ev(`(() => {
      window.wait = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (f()) return true; await new Promise((r) => setTimeout(r, 25)); } return false; };
      window.codeOf = async () => { await wait(() => document.querySelector(".e2e-code-dialog")); return document.querySelector(".e2e-code-dialog pre")?.textContent; };
      // (as the browser closes it; a tab in the background isn't told of its own close, so it is told here)
      window.escapeCode = () => { const d = document.querySelector(".e2e-code-dialog"); d.close(); d.dispatchEvent(new Event("close")); };
      window.typeRecovery = (code, yes) => { const f = dlg().querySelector("textarea"); f.value = code; f.oninput(); click(yes); };
      window.idle = () => !dlg() && !document.querySelector(".e2e-code-dialog") && !sec.busy();
      window.saveAndClose = () => { const d = document.querySelector(".e2e-code-dialog"); d.querySelector("input[type=checkbox]").click(); click("Close"); };
      T.label = null; T.answer = true; T.reason = undefined; return true; })()`);
    // (closed without the tick: never saved, so never in use)
    const kept = await P.ev(`(async () => { await as("ENR"); await section().refresh(); click("Replace recovery code…"); const code = await codeOf(); escapeCode(); await wait(() => idle() && text().includes(Panel.REPLACE_LEFT)); return { code, text: text(), confirm: T.confirms.at(-1), same: Panel.REPLACE_CONFIRM, buttons: buttons() }; })()`);
    ok(kept.code && kept.confirm === kept.same && kept.text.includes("still works") && kept.buttons.includes("Replace recovery code…"), "a new recovery code shown and never said to be saved: not put in use, and the section says that the old one still works", kept);
    // (saved, but the sign-in is old: begun, said over a reload, and finished by typing the new code)
    const half = await P.ev(`(async () => { await fetch("/__old/1"); click("Replace recovery code…"); const code = await codeOf(); saveAndClose(); await wait(() => idle() && text().includes(Panel.REPLACE_SIGN_IN));
      const asked = !!document.querySelector("#box a[href^='/auth/login?reauth=1']"); await fetch("/__old/0"); await section().refresh(); return { code, asked, text: text(), buttons: buttons() }; })()`);
    ok(half.asked && half.text.includes("isn't in use yet") && half.buttons.includes("Finish replacing recovery code…"), "saved, and the sign-in too old: asked to confirm it, and the section opened later says that the new code isn't in use yet", half);
    const old = await P.ev(`enrCode`);
    ok((await Q.ev(`(async () => { await as("ENR"); await section().refresh(); return buttons(); })()`)).includes("Use your recovery code…"), "(the other browser has no keys)");
    const look = async (code) => Q.ev(`(async () => { try { await K.DeviceKeys.recover(${J(code)}, "never", e2eAccountOf(await accountHash(IDS.ENR)), async () => { throw Object.assign(new Error("only looked"), { code: "looked" }); }); return "in"; } catch (e) { return e.code; } })()`);
    ok((await look(old)) === "looked" && (await look(half.code)) === "recovery_failed", "until then the old code opens the account and the new one doesn't");
    const fin = await P.ev(`(async () => { click("Finish replacing recovery code…"); await wait(() => dlg()?.querySelector("textarea")); typeRecovery(${J(old)}, "Finish"); const wrong = await wait(() => dlgText().includes(Panel.REPLACE_NOT_NEW));
      typeRecovery(${J(half.code)}, "Finish"); await wait(() => idle() && text().includes(Panel.REPLACE_DONE)); return { wrong, text: text(), buttons: buttons() }; })()`);
    ok(fin.wrong && fin.text.includes("is in use") && fin.buttons.includes("Replace recovery code…"), "finished with the new code (another is refused in the dialog): said, and nothing is left to finish", fin);
    ok((await look(old)) === "recovery_failed" && (await look(half.code)) === "looked", "then only the new one opens it");

    // (another tab of this browser, meanwhile: it keeps the old code, or finishes with the new one. What the panel then says is so)
    const tab = `(await K.DeviceKeys.load(e2eAccountOf(await accountHash(IDS.ENR)))).recoveryCode()`;
    const gave = await P.ev(`(async () => { click("Replace recovery code…"); const code = await codeOf(), was = await ${tab}.drop(); saveAndClose(); await wait(() => idle() && text().includes(Panel.REPLACE_NOT_USED)); return { code, was, text: text(), buttons: buttons() }; })()`);
    ok(gave.was === "dropped" && gave.text.includes("isn't in use, and won't be") && !gave.text.includes("Your new recovery code is in use") && (await look(gave.code)) === "recovery_failed" && (await look(half.code)) === "looked", "the change given up in another tab before the new code is said to be saved: it says that this one isn't in use, and the old one opens the account", gave);
    const typing = await P.ev(`(async () => { await fetch("/__old/1"); click("Replace recovery code…"); const code = await codeOf(); saveAndClose(); await wait(() => idle() && text().includes(Panel.REPLACE_SIGN_IN)); await fetch("/__old/0"); await section().refresh();
      click("Finish replacing recovery code…"); await wait(() => dlg()?.querySelector("textarea")); const was = await ${tab}.drop(); typeRecovery(code, "Finish"); await wait(() => idle() && text().includes(Panel.REPLACE_NOT_USED)); return { code, was, text: text() }; })()`);
    ok(typing.was === "dropped" && typing.text.includes("isn't in use, and won't be") && !typing.text.includes("Your new recovery code is in use") && (await look(half.code)) === "looked", "…and given up while the dialog to finish is open: the same", typing);
    const did = await P.ev(`(async () => { click("Replace recovery code…"); const code = await codeOf(), left = await ${tab}.finish(code); saveAndClose(); await wait(() => idle() && text().includes(Panel.REPLACE_DONE)); return { code, left, text: text() }; })()`);
    ok(J(did.left) === "[]" && did.text.includes("Your new recovery code is in use") && (await look(did.code)) === "looked" && (await look(half.code)) === "recovery_failed", "finished with this code in another tab: it says that it's in use, as it is", did);
    // (closed without the tick, after another tab finished with it, or gave it up: what is said is so then too)
    const shut = await P.ev(`(async () => { click("Replace recovery code…"); const code = await codeOf(); await ${tab}.finish(code); escapeCode(); await wait(() => idle() && text().includes("recovery code")); return { code, text: text() }; })()`);
    ok(shut.text.includes("Your new recovery code is in use") && !shut.text.includes("still works") && (await look(shut.code)) === "looked" && (await look(did.code)) === "recovery_failed", "finished in another tab, then closed here without the tick: it doesn't say that the old one still works", shut);
    const ended = await P.ev(`(async () => { click("Replace recovery code…"); const code = await codeOf(); await ${tab}.drop(); escapeCode(); await wait(() => idle() && text().includes(Panel.REPLACE_ENDED)); return { code, text: text() }; })()`);
    ok(ended.text.includes("isn't being replaced here any more") && (await look(shut.code)) === "looked" && (await look(ended.code)) === "recovery_failed", "given up in another tab, then closed here without the tick: it says that nothing is being replaced any more", ended);
    did.code = shut.code;
    // (the request that puts it in use is lost, and comes to the server late: "Keep the old one" says what came of it)
    const late = await P.ev(`(async () => { const real = window.fetch; window.lateReq = null;
      window.fetch = (u, o) => { if (o?.method === "POST" && String(u?.url ?? u).includes("/e2e/")) { window.lateReq = () => real(u, o); return Promise.reject(new TypeError("Failed to fetch")); } return real(u, o); };
      click("Replace recovery code…"); const code = await codeOf(); saveAndClose(); const unsure = await wait(() => idle() && text().includes(Panel.REPLACE_UNSURE)); window.fetch = real;
      const keep = async (said, f) => { await section().refresh(); click("Finish replacing recovery code…"); await wait(() => dlg()?.querySelector("textarea")); await f?.(); click("Keep the old one"); await wait(() => idle() && text().includes(said)); return text(); };
      const first = await keep(Panel.REPLACE_BEGUN); let status; const second = await keep(Panel.REPLACE_DONE, async () => { status = (await lateReq()).status; });
      return { code, unsure, first, second, status, buttons: buttons() }; })()`);
    ok(late.unsure && late.first.includes("can't be kept any more"), "the request lost, then Keep the old one: it says that it can't be kept any more, and to finish", late);
    ok(late.second.includes("Your new recovery code is in use") && late.buttons.includes("Replace recovery code…") && (await look(late.code)) === "looked" && (await look(did.code)) === "recovery_failed", "…and the request in effect while the dialog is open: it says that the new one is in use", late);
    half.code = late.code;

    // (the browser with no keys: Cancel changes nothing; an old sign-in is asked for; the old code is refused in the dialog)
    const n0 = await P.ev(`fetch("/api/sync/v1/e2e/chain?from=0").then((r) => r.json()).then((c) => c.entries.length)`);
    const open = `click("Use your recovery code…"); await wait(() => dlg()?.querySelector("textarea"));`;
    const no = await Q.ev(`(async () => { T.enabled = 0; T.label = "found again"; ${open} const empty = [...dlg().querySelectorAll("button")].find((b) => b.textContent === "Set up this browser").disabled; click("Cancel"); await wait(idle);
      await fetch("/__old/1"); ${open} typeRecovery(${J(half.code)}, "Set up this browser"); const asked = await wait(() => idle() && text().includes(Panel.RECOVER_SIGN_IN)); await fetch("/__old/0");
      return { empty, asked, link: !!document.querySelector("#box a[href^='/auth/login?reauth=1']"), dev: !!(await deviceOf("ENR")), enabled: T.enabled, errors: document.querySelectorAll("#box .error").length }; })()`);
    ok(no.empty && no.asked && no.link && !no.dev && no.enabled === 0 && no.errors === 0, "Cancel, or an old sign-in: this browser isn't set up, and the sign-in is asked for", no);
    const wrong = await Q.ev(`(async () => { ${open} const out = []; for (const [c, words] of [[${J(old)}, "That recovery code was replaced on "], ["not a code", Panel.RECOVER_WRONG]]) { const was = dlg().querySelector("textarea"); typeRecovery(c, "Set up this browser"); out.push(await wait(() => dlg()?.querySelector("textarea") && dlg().querySelector("textarea") !== was && dlgText().includes(words) && dlg().querySelector("textarea").value === "")); } return out; })()`);
    ok(J(wrong) === J([true, true]) && (await P.ev(`fetch("/api/sync/v1/e2e/chain?from=0").then((r) => r.json()).then((c) => c.entries.length)`)) === n0, "a code replaced since: when, in the dialog; none at all: that it doesn't open the account; the dialog stays open, nothing changed", wrong);
    const back = await Q.ev(`(async () => { typeRecovery(${J(half.code)}, "Set up this browser"); let sheet = false;
      await wait(() => { sheet ||= !!document.querySelector(".e2e-code-dialog"); return dlgText().includes(Panel.OTHERS_INTRO); }); click("I still have all of these"); await wait(() => /These can still open your files/.test(dlgText())); click("Go on");
      await wait(() => { sheet ||= !!document.querySelector(".e2e-code-dialog"); return idle() && text().includes(Panel.RECOVER_DONE); });
      const typed = ${J(half.code)}.replace(/[^0-9a-z]/gi, "").slice(0, 16), page = document.documentElement.outerHTML.replace(/[^0-9a-z]/gi, "") + JSON.stringify(localStorage) + T.logs.join("");
      return { sheet, leak: page.includes(typed), stored: (await deviceOf("ENR"))?.recoveryShown, enabled: T.enabled, text: text(), buttons: buttons() }; })()`);
    ok(!back.sheet && back.stored === true && back.enabled === 1 && back.text.includes(C.ON) && !back.leak && (await P.ev(`(async () => { try { await K.DeviceKeys.recover(${J(half.code)}, "never", e2eAccountOf(await accountHash(IDS.ENR)), async () => { throw Object.assign(new Error("x"), { code: "looked" }); }); } catch (e) { return e.code; } })()`)) !== "recovery_failed", "the right code: set up, sync on, and the code goes on working; it isn't left in the page", back);
    ok(back.text.includes("desk") && back.buttons.includes("Remove…") && back.buttons.includes("Approve a new device…"), "the account's other devices are listed there, each with Remove", back);
    ok((await P.ev(`(async () => { await section().refresh(); return text(); })()`)).includes("found again"), "and the new one in theirs");
    // (the lost one removed: asked first, by its name)
    const gone = await Q.ev(`(async () => { const rm = () => [...document.querySelectorAll("#box li")].find((l) => l.textContent.startsWith("desk, added ")).querySelector("button").click(); T.answer = false; rm(); await new Promise((r) => setTimeout(r, 300)); const kept = text().includes("desk");
      T.answer = true; rm(); await wait(() => idle() && text().includes("Removed “desk”")); return { kept, confirm: /^Remove the device “desk”, added .*[0-9]/.test(T.confirms.at(-1)), listed: [...document.querySelectorAll("#box li")].some((l) => l.textContent.startsWith("desk, added ")) }; })()`);
    ok(gone.kept && gone.confirm && !gone.listed, "a lost browser removed from the list, after a confirm that names it and says when it was added", gone);
    ok((await P.ev(`(async () => { await section().refresh(); return text(); })()`)).includes("removed from your account"), "and it says so itself when it opens again");
  }

  // ---- a recovery whose earlier try had gone through: no code to show, said so, and sync on; one that another tab is doing
  {
    const o = await P.ev(`(async () => {
      await as("ENR"); const now = { device: { id: "d" }, recoveryUnconfirmed: true, resumeEnrollments: async () => [], heldEnrollments: async () => [], devices: async () => [], recoveryCode: () => ({ status: async () => null }) };
      let there = null, answer = async () => { throw Object.assign(new Error("x"), { code: "busy" }); };
      const chunk = async () => ({ ...K, unfinished: async () => [], DeviceKeys: { ...K.DeviceKeys, load: async () => there, recover: (...a) => answer(...a) } });
      T.enabled = 0; await section({ chunk }).refresh(); const go = async () => { click("Use your recovery code…"); await wait(() => dlg()?.querySelector("textarea")); typeRecovery("abc", "Set up this browser"); };
      await go(); const busy = await wait(() => idle() && /Another tab/.test(text())), none = T.enabled;
      answer = async () => { there = now; return now; };
      await go(); const said = await wait(() => idle() && text().includes(Panel.RECOVER_BEFORE)); return { busy, none, said, on: text().includes(Panel.ON_LINE), warned: text().includes(Panel.UNCONFIRMED_LINE), enabled: T.enabled, buttons: buttons() }; })()`);
    ok(o.busy && o.none === 0, "another tab is recovering this browser: said, and nothing is on", o);
    ok(o.said && o.on && o.warned && o.enabled === 1 && o.buttons.includes("Replace recovery code…"), "an earlier try that went through: sync is on, no code is shown, and it says to get a new one", o);
  }

  // ---- a code from before the one in use: said to be replaced, and when
  {
    const o = await P.ev(`(async () => {
      await as("ENR"); const out = []; for (const at of [Date.UTC(2026, 4, 6, 12), null]) {
        const chunk = async () => ({ ...K, unfinished: async () => [], DeviceKeys: { ...K.DeviceKeys, load: async () => null, recover: async () => { throw Object.assign(new Error("x"), { code: "recovery_failed", replaced: at }); } } });
        await section({ chunk }).refresh(); click("Use your recovery code…"); await wait(() => dlg()?.querySelector("textarea")); typeRecovery("abc", "Set up this browser"); out.push(await wait(() => dlgText().includes(Panel.recoverReplaced(at)))); click("Cancel"); await wait(idle);
      } return { out, says: [Panel.recoverReplaced(Date.UTC(2026, 4, 6, 12)), Panel.recoverReplaced(null)] }; })()`);
    ok(J(o.out) === "[true,true]" && /replaced on .*2026.*newer one/.test(o.says[0]) && o.says[1] === "That recovery code was replaced. Enter the newer one.", "a code from before the one in use: the dialog says that it was replaced, and when", o);
  }

  // ---- devices with the same name: told apart in the list and in the question
  {
    const t0 = Date.UTC(2026, 10, 3, 12, 0, 5);
    const o = await P.ev(`(async () => {
      const removed = [], d = (id, name, at, kind = "browser") => ({ device: { id, name, kind }, current: false, at });
      const list = [d("aaaaaaaa1", "Tablet", ${t0}), d("bbbbbbbb1", "Tablet", ${t0 + 30_000}), d("cccccccc1", "Desk", ${t0}), d("dddddddd1", "Phone", ${t0}), d("eeeeeeee1", "Phone", ${t0 + 200}), d("ffffffff1", "Lap  top", null), d("ffffffff2", "Lap top", null), d("gggggggg1", "Tablet", ${t0}, "cli")];
      const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => [], devices: async () => list, removeDevice: async (id) => { removed.push(id); }, codeKnownTo: (ids) => (ids[0] === "bbbbbbbb1" ? [{}] : []), codeMadeBy: (ids) => (ids[0] === "dddddddd1" ? {} : null), recoveryCode: () => ({ status: async () => null }) };
      await section({ chunk: async () => ({ ...K, removeBrowser: (k, id) => k.removeDevice(id), unfinished: async () => [], DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }).refresh();
      const lis = [...document.querySelectorAll("#box li")], rows = lis.map((l) => l.innerText), asked = [];
      T.answer = false; for (const l of lis) { l.querySelector("button").click(); asked.push(T.confirms.at(-1).split("\\n")[0].replace(/ +/g, " ")); } T.answer = true;
      lis[1].querySelector("button").click(); await wait(() => removed.length && !sec.busy()); const offers = () => text().includes(Panel.removedKnows("Tablet")) && buttons().includes("Make a new code…"), after = await wait(offers);
      lis[2].querySelector("button").click(); await wait(() => removed.length > 1 && !sec.busy()); await wait(() => text().includes("Removed “Desk”")); const may = [offers(), text().includes(Panel.removedMay("Desk")) && buttons().includes("Make a new code…")];
      lis[3].querySelector("button").click(); await wait(() => removed.length > 2 && !sec.busy()); const made = await wait(() => text().includes(Panel.removedMade("Phone")) && buttons().includes("Make a new code…")); return { rows, asked, removed: removed.slice(0, 1), offers: [after, ...may, made] }; })()`);
    ok(J(o.offers) === "[true,false,true,true]", "a device removed: a new code is offered, for one that came in with the recovery code, one that made it, and any other, and why", o.offers);
    ok(o.rows.length === 8 && new Set(o.rows).size === 8 && new Set(o.asked).size === 8, "devices of one name added in the same minute, in the same second, or nobody knows when: no two read alike, in the list or in the question", o);
    ok(/:05/.test(o.rows[0]) && /:35/.test(o.rows[1]) && !/:05/.test(o.rows[2]) && !/:05/.test(o.rows[7]) && !/\(device/.test(o.rows[0]) && /\(device dddddddd\)/.test(o.rows[3]) && /\(device ffffffff2\)/.test(o.rows[6]) && o.asked[1].includes(":35") && J(o.removed) === J(["bbbbbbbb1"]), "…the seconds only where two are alike, then the start of the id; Remove takes the one it's beside", o);
  }

  // ---- the panel closed while what's left of a replacement is read: nothing is asked
  {
    const o = await P.ev(`(async () => {
      const out = []; for (const half of [null, { has: [], left: [] }]) {
        let slow = false, tell = null, began = 0;
        const rc = { status: () => (slow ? new Promise((r) => { tell = () => r(half); }) : Promise.resolve(half)), begin: async () => { began++; return "new code"; }, drop: async () => "dropped" };
        const dev = { device: { id: "d" }, recoveryUnconfirmed: false, resumeEnrollments: async () => [], heldEnrollments: async () => [], devices: async () => [], recoveryCode: () => rc };
        const over = { chunk: async () => ({ ...K, unfinished: async () => [], DeviceKeys: { ...K.DeviceKeys, load: async () => dev } }) }, press = () => click(half ? "Finish replacing recovery code…" : "Replace recovery code…");
        await section(over).refresh(); slow = true; const n = T.confirms.length; press(); await wait(() => tell); const s = sec; s.dispose(); tell();
        let opened = false; for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 100)); opened ||= !!dlg() || !!document.querySelector(".e2e-code-dialog"); }
        out.push({ asked: T.confirms.length - n, opened, began, busy: s.busy() });
      } return out; })()`);
    ok(o.every((x) => x.asked === 0 && !x.opened && x.began === 0 && !x.busy), "Replace recovery code, the panel closed before it is known what is left of an earlier one: no question, no dialog", o);
  }

  // ---- the E2E routes off: no section at all
  {
    const r = await P.ev(`(async () => { await section({ chain: async () => ({ status: 404 }) }).refresh(); return document.getElementById("box").childNodes.length; })()`);
    ok(r === 0, "the E2E routes off (404): nothing of end-to-end encryption is drawn", r);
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
