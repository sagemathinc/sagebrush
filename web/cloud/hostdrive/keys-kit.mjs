// What the suites of a host's saved folder and the account's keys share (test-hostdrive-keys.mjs, test-hostdrive-lost.mjs): the site's Worker, its key
// chain and the store's Worker in Miniflare, browsers of their own at the built Agents page, assembled hosts (host/test/drive-page-host.mjs), and
// what a person does in Files and in the page's dialogs.
//   accounts   whose each session is, in order: one browser each
//   run        the story; it gives back the tabs whose exceptions count. This ends the process
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deviceAddress, startCloud } from "../sync/test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist"), J = JSON.stringify;
export async function stage(accounts, run) {
  let failures = 0, count = 0;
  const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 6000) : "")); if (!c) failures++; };
  if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) { console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const root = mkdtempSync(join(tmpdir(), "hostdrive-kit-")), BYTES = randomBytes(300_000);
  const h = await startCloud({ accounts: [...new Set(accounts)], cloud: true, drives: true, storage_bytes: 1 << 30, edit: deviceAddress, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
  const db = await h.mf.getD1Database("SHARE_DB", "sync"), store = await h.mf.getR2Bucket("BUCKET", "store");
  const browsers = [], origins = [], hosts = [], sessions = [];
  /** an assembled host */
  async function host(name, files) {
    const dir = join(root, name.replace(/\W/g, "-"));
    mkdirSync(join(dir, "home"), { recursive: true });
    const p = spawn("bun", [join(here, "../../../host/test/drive-page-host.mjs")], { stdio: ["pipe", "pipe", "inherit"] }), said = [], waits = [];
    let buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const l = buf.slice(0, i); if (l.startsWith("{")) { const v = JSON.parse(l); waits.length ? waits.shift()(v) : said.push(v); } } });
    const call = (x) => { p.stdin.write(J(x) + "\n"); return said.length ? Promise.resolve(said.shift()) : new Promise((r, no) => { const t = setTimeout(() => no(new Error("the host didn't answer")), 30_000); waits.push((v) => { clearTimeout(t); r(v); }); }); };
    const H = { ...(await call({ root: dir, name, origins: origins.map((o) => o.origin), files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) })), dir, call, gone: () => new Promise((r) => { if (p.exitCode !== null) return r(); p.on("exit", r); p.stdin.end(); }) };
    hosts.push(H);
    return H;
  }
  try {
    for (const a of accounts) {
      sessions.push(await h.signIn(a));
      origins.push(await deviceOrigin({ target: h.url, cookie: sessions.at(-1), files: DIST }));
      browsers.push(await device());
    }
    /** when a session's sign-in was last confirmed: so long ago */
    const signedIn = (i, ago) => db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(sessions[i].split("=")[1]).digest("hex"), Date.now() - ago).run();
    const down = (i) => join(root, `down${i}`);
    const load = async (P, i, hash = "") => {
      const n = P.loads;
      await P.send("Page.navigate", { url: `${origins[i].origin}/agents/?ui=next&chat&speed=20&n=${n}${hash}` });
      for (let t = 0; t < 150 && P.loads === n; t++) await sleep(100);
      await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000).catch(async (e) => { throw new Error(`the page: ${J([await P.ev("[location.href, document.readyState, document.body?.innerText?.slice(0, 300), window.__asked?.slice(-12)]"), P.errors.slice(-5)])}: ${e.message}`); });
    };
    const tab = async (i) => {
      const P = await browsers[i].tab();
      browsers[i].handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
      mkdirSync(join(root, `down${i}`), { recursive: true });
      await P.send("Page.enable", {});
      await P.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: down(i) });
      await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("sb-hosts-preview", "1"); } catch {} window.__asked = []; { const f = window.fetch; window.fetch = (u, o) => { window.__asked.push((o?.method ?? "GET") + " " + String(u?.url ?? u)); return f(u, o); }; } window.open = (u) => { window.__opened = String(u); return null; };` });
      await load(P, i);
      return P;
    };
    const MFK = `document.querySelector("dialog.mfk[open]")`, DLG = `document.querySelector("dialog.sb-drive-dlg[open]")`;
    const text = (P, d = MFK) => P.ev(`${d}?.innerText ?? null`);
    const button = (d, label) => `[...(${d}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${J(label)} && !b.disabled)`;
    const press = async (P, label, d = MFK) => { await P.until(`!!${button(d, label)}`, 30000).catch(async (e) => { throw new Error(`no button ${label}: ${J([await text(P, d), await P.ev(`document.querySelector("#side-files-body")?.innerText`)])}: ${e.message}`); }); return P.ev(`(${button(d, label)}.click(), true)`); };
    const has = (P, t, d = MFK, ms = 30000) => P.until(`(${d}?.innerText ?? "").includes(${J(t)})`, ms).then(() => true, () => false);
    const title = (P, t, ms = 40000) => P.until(`${MFK}?.querySelector("h3")?.textContent === ${J(t)}`, ms).catch(async (e) => { throw new Error(`no dialog ${t}: ${J(await text(P))}: ${e.message}`); });
    const type = async (P, value) => { await P.until(`!!${MFK}?.querySelector("input:not([type=checkbox])")`, 30000); return P.ev(`(${MFK}.querySelector("input:not([type=checkbox])").value = ${J(value)}, true)`); };
    const saved = (P) => P.until(`[...document.querySelectorAll("#side-files-body .ft-place")].some((r) => /My files/.test(r.innerText) && /saved|used/.test(r.innerText))`, 60000).catch(async (e) => { throw new Error(`My files isn't on: ${J([await text(P), await P.ev(`document.querySelector("#side-files-body")?.innerText`)])}: ${e.message}`); });
    const sheet = async (P) => {
      await title(P, "Your recovery kit");
      const code = await P.ev(`${MFK}.querySelector("pre").textContent`);
      await press(P, "I saved it");
      await title(P, "Is it there?");
      await type(P, code);
      await press(P, "Go on");
      return code;
    };
    // ---- Files
    const place = (id) => `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === ${J("machine:" + id)})`;
    const row = (id, path) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${J("machine:" + id)} && r.dataset.path === ${J(path)})`;
    const line = (P, id) => P.ev(`(${place(id)})?.innerText ?? null`);
    const there = (P, id, ms = 30000) => P.until(`!!${place(id)}`, ms).then(() => true, () => false);
    const unfold = (P, sel) => P.ev(`(() => { const r = ${sel}; if (r.getAttribute("aria-expanded") !== "true") r.click(); return true; })()`);
    const find = async (P, id, path, ms = 30000) => {
      await unfold(P, place(id));
      const parts = path.split("/").slice(1);
      for (let i = 1; i <= parts.length; i++) {
        const at = row(id, "/" + parts.slice(0, i).join("/"));
        if (!(await P.until(`!!${at}`, ms).then(() => true, () => false))) return false;
        if (i < parts.length) await unfold(P, at);
      }
      return true;
    };
    const menu = async (P, sel, label) => {
      // (a folder is listed before the host, and the site, have said whether it can be saved: opened again till they have)
      for (const end = Date.now() + 30000; ; await sleep(300)) {
        await P.ev(`(() => { const r = ${sel}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
        const items = await P.ev(`[...document.querySelectorAll(".ft-menu button")].map((b) => b.textContent)`);
        if (items.some((x) => x.startsWith(label))) break;
        if (Date.now() > end) throw new Error(`no ${label} in ${J(items)}`);
      }
      return P.ev(`([...document.querySelectorAll(".ft-menu button")].find((b) => b.textContent.startsWith(${J(label)})).click(), true)`);
    };
    /** the file at `path`, as Download gives it */
    const download = async (P, i, id, path) => {
      const at = join(down(i), path.split("/").pop());
      rmSync(at, { force: true });
      if (!(await find(P, id, path))) throw new Error(`no ${path}: ${J([await P.ev(`document.querySelector("#side-files-body")?.innerText`), P.errors.slice(-3)])}`);
      await menu(P, row(id, path), "Download");
      for (let n = 0; n < 200; n++, await sleep(100)) if (existsSync(at) && !readdirSync(down(i)).some((f) => f.endsWith(".crdownload"))) return readFileSync(at);
      throw new Error(`no download of ${path}`);
    };
    const pair = async (P, i, H) => {
      await load(P, i, "#" + H.query);
      await P.until(`!!document.querySelector("dialog[open] .sb-yes")`, 30000);
      await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
      if (!(await there(P, H.id))) throw new Error("not paired");
    };
    const api = (P, path) => P.ev(`fetch(${J(path)}).then((r) => r.json())`);
    const copies = async () => (await db.prepare("SELECT account_id, host, volume FROM host_drives WHERE deleting IS NULL ORDER BY created").all()).results;
    const keyed = async (P) => (await api(P, "/api/sync/v1/e2e/volume-key")).volumes.filter((v) => v.vid.startsWith("v_"));
    const status = async (H, f, ms = 30000) => { for (const end = Date.now() + ms; ; await sleep(100)) { const s = await H.call({ fn: "status" }); if (f(s)) return s; if (Date.now() > end) throw new Error(`the host: ${J(s)}`); } };
    const save = async (P, H) => {
      if (!(await find(P, H.id, "/proj"))) throw new Error("no folder to save");
      await menu(P, row(H.id, "/proj"), "Save in Cloud…");
      await press(P, "Save in Cloud", DLG);
      await status(H, (s) => s.state === "saved");
    };
    const errors = (await run({ ok, sleep, BYTES, h, db, store, root, browsers, origins, hosts, sessions, host, signedIn, down, load, tab, MFK, DLG, text, button, press, has, title, type, saved, sheet, place, row, line, there, find, menu, download, pair, api, copies, keyed, status, save })).flatMap((P) => P.errors).filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
    ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));
  } catch (e) {
    ok(false, "the test ran to its end: " + (e?.stack ?? e));
  } finally {
    for (const b of browsers) await b.close?.().catch(() => {});
    for (const x of hosts) await x.gone().catch(() => {});
    for (const o of origins) await o.close?.();
    await h.stop();
    rmSync(root, { recursive: true, force: true });
  }
  console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
  process.exit(failures ? 1 : 0);
}
