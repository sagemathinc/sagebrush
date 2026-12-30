// ci: web-sync.13 order=44 chrome
// A host's folder saved in Cloud, opened with the account's keys (web/workspace/hostlink/copy-keys.ts), end to end: the
// built Agents page in browsers of their own (headless Chromiums) against the site's Worker, its key chain and the store's
// Worker in Miniflare, and assembled hosts (host/test/drive-page-host.mjs):
//   - saved from a browser signed in long ago: the dialog says who opens the copy, and after a sign-in the recovery code does;
//   - a second browser of the account's, never paired with the host: the copy is a place in its Files, a file is there byte
//     for byte, and goes on under the host's new name and with what's saved later; removed: nothing there opens any more;
//   - the host gone, and every browser: a new one with the recovery code reads it, and puts it back on another host;
//   - an older version of the copy handed out again, and another host's copy under this one's name: not opened, and said;
//   - deleted: nothing of its keys is left; saved again, a removed browser gets nothing of that either;
//   - an account without a key chain: as before, and nothing of this is said or sent.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/hostdrive/test-hostdrive-keys.mjs
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "../sync/test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist"), J = JSON.stringify;
const A = "a9f2a9f2-0011-4a9f-8a9f-a9f2a9f2a911", PLAIN = "a9f2a9f2-0012-4a9f-8a9f-a9f2a9f2a912";
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) { console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = mkdtempSync(join(tmpdir(), "hostdrive-keys-")), BYTES = randomBytes(300_000), SECRET = "a line only the person has";
const h = await startCloud({ accounts: [A, PLAIN], cloud: true, drives: true, storage_bytes: 1 << 30, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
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
  for (let i = 0; i < 4; i++) {
    sessions.push(await h.signIn(i === 3 ? PLAIN : A));
    origins.push(await deviceOrigin({ target: h.url, cookie: sessions[i], files: DIST }));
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
    await title(P, "Your recovery sheet");
    const code = await P.ev(`${MFK}.querySelector("pre").textContent`);
    await press(P, "I saved it");
    await title(P, "Is it there?");
    await type(P, code.slice(-4));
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

  // ---- the first browser: My files, a host, its folder saved; the person signed in long ago
  const a = await tab(0), code = await sheet(a);
  await saved(a);
  const H1 = await host("lab box", { "proj/notes.txt": SECRET + "\n", "proj/data.bin": BYTES, "other.txt": "not saved\n" });
  await pair(a, 0, H1);
  await signedIn(0, 3_600_000);
  await save(a, H1);
  ok(await has(a, "Only browsers paired with the host open this copy yet, not your recovery code.", DLG) && (await keyed(a)).length === 0, "saved, the sign-in an hour old: it's said that the recovery code doesn't open the copy yet", await text(a, DLG));
  ok(await a.until(`/only for browsers paired with it/.test((${place(H1.id)})?.innerText ?? "")`, 10000).then(() => true, () => false), "…on the host's line in Files too", await line(a, H1.id));
  await press(a, "Sign in again", DLG);
  await a.until(`!!window.__opened`, 10000);
  await signedIn(0, 0);
  await a.ev(`(window.dispatchEvent(new Event("focus")), true)`);
  ok(await has(a, "Your other browsers and your recovery code open this copy too.", DLG) && /reauth=1/.test(await a.ev(`window.__opened`)), "signed in again: they do", await text(a, DLG));
  const V1 = (await copies()).find((c) => c.host === H1.id).volume, sealed = await keyed(a);
  ok(sealed.length === 1 && sealed[0].vid === V1, "one more key under the account's chain: that copy's", sealed);
  {
    // (what the site has of it: the row, and HEAD)
    const rows = J(await api(a, `/api/sync/v1/e2e/volume-key/${V1}`)), head = await (await store.get(`vols/${V1}/HEAD`)).text(), password = JSON.parse(readFileSync(join(H1.home, ".sagebrush-host", "drive", "drive.json"), "utf8")), pw = password.data?.drive?.password ?? password.drive?.password;
    ok(typeof pw === "string" && pw.length === 43 && ![rows, head].some((x) => x.includes(pw) || x.includes(Buffer.from(pw, "base64url").toString("base64").slice(0, 40))) && !/lab box|proj|home/.test(head) && typeof JSON.parse(head).about === "string", "the site has neither the password nor the host's name or a folder's", head.slice(0, 300));
  }
  await a.ev(`(${DLG}.close(), true)`);

  // ---- a second browser, never paired with it
  const b = await tab(1);
  await title(b, "Approve this browser");
  ok(!(await line(b, H1.id)), "(a browser that isn't the account's yet: no such place)");
  await title(a, "Is this you?");
  await press(a, "Show code");
  await b.until(`!!${MFK}?.querySelector(".mfk-digits")`, 30000);
  await has(a, "Type the six digits");
  await type(a, await b.ev(`${MFK}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`));
  await press(a, "Go on");
  await has(a, "They match");
  await press(b, "They match");
  await press(a, "Done");
  await saved(b);
  ok(await b.until(`/^\\W*lab box\\s+saved in Cloud/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false), "approved, it has the host itself in its Files, as the first one has it: the account's hosts are its hosts", await line(b, H1.id));
  ok((await download(b, 1, H1.id, "/proj/data.bin")).equals(BYTES), "a file there is what's on the host, byte for byte");
  ok(await find(b, H1.id, "/proj/notes.txt") && (await find(b, H1.id, "/other.txt")), "and what isn't saved is there too");
  // (another name, and something new in the folder)
  await H1.call({ fn: "name", name: "lab two" });
  await H1.call({ fn: "write", path: "proj/later.txt", bytes: Buffer.from("saved later\n").toString("base64") });
  await status(H1, (s) => s.state === "saved" && s.saved.files === 3);
  await load(b, 1);
  await saved(b);
  ok(await b.until(`/lab box\\s+saved in Cloud/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false) && (await download(b, 1, H1.id, "/proj/later.txt")).toString() === "saved later\n", "the host names itself anew and its folder changes: what's new is there after a reload, the host under the name it was paired by", await line(b, H1.id));

  // (one saved from there, which the first browser hasn't met yet)
  const H0 = await host("other box", { "proj/own.txt": "saved from the second browser\n" });
  await pair(b, 1, H0);
  await signedIn(1, 0);
  await save(b, H0);
  await has(b, "Your other browsers and your recovery code open this copy too.", DLG);
  const V0 = (await copies()).find((c) => c.host === H0.id).volume;

  // ---- that browser removed: it opens nothing any more; the first one still does
  await signedIn(0, 0);
  await a.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent.startsWith("Browsers and recovery")).click(), true)`);
  await title(a, "Your browsers");
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${MFK}?.querySelector("h3")?.textContent ?? "")`, 20000);
  await press(a, "Remove");
  const epochs = async () => (await keyed(a)).filter((v) => v.vid === V1 || v.vid === V0).map((v) => v.epoch).join();
  for (let n = 0; n < 300 && (await epochs()) !== "1,1"; n++) await sleep(100);
  ok((await epochs()) === "1,1", "a browser removed: what opens the copies is sealed again, for those that stay, also of one saved from the browser that's removed", await keyed(a));
  await load(b, 1);
  await title(b, "Approve this browser").catch(() => {});
  await sleep(1500);
  ok((await line(b, H1.id)) === null, "removed: the copy's place is gone there", await line(b, H1.id));
  // (its session is still good, so what the site has it can ask for: nothing there opens with the keys it had)
  const opened = await b.ev(`(async () => { const m = await import("/sagebrush-e2e.js"); try { const d = await m.DeviceKeys.load(${J((await api(b, "/api/sync/v1/e2e/chain?from=0")).account)}); const k = new m.VolumeKeys(d, undefined, m.HOST_VOLUME_ID); return (await k.open(${J(V1)})).current; } catch (e) { return String(e.code ?? e.why ?? e); } })()`);
  ok(typeof opened === "string", "…and its keys open nothing that is sealed now", opened);

  // ---- a host that stops and every browser lost: the recovery code
  const at1 = await (await store.get(`vols/${V1}/HEAD`)).arrayBuffer();
  await H1.call({ fn: "write", path: "proj/last.txt", bytes: Buffer.from("the last save\n").toString("base64") });
  await status(H1, (s) => s.state === "saved" && s.saved.files === 4);
  await H1.gone();
  await browsers[0].close(); await browsers[1].close();
  const c = await tab(2);
  await title(c, "Approve this browser");
  await press(c, "Use my recovery code");
  await title(c, "Use my recovery code");
  await signedIn(2, 0);
  await type(c, code);
  await press(c, "Go on");
  await title(c, "Your recovery sheet");
  await sleep(1500);
  ok((await line(c, H1.id)) === null, "in with the recovery code: nothing opens till it's said which other browsers stay", await line(c, H1.id));
  const code2 = await sheet(c);
  await title(c, "Your other browsers"); await has(c, "Keep all", MFK);
  await c.ev(`(${MFK}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`); await press(c, "Remove the ticked ones");
  await c.until(`!!${button(MFK, "Go on")}`, 60000);
  ok(/lab box isn't connected, and still lets it in until one of your browsers reaches it\./.test(await text(c)), "the others removed: the host that's off is named", await text(c));
  await press(c, "Go on");
  await title(c, "Your hosts");
  ok(/Your hosts are listed again: lab box\./.test(await text(c)), "…and the account's hosts are listed, with the way in at each; not the one that was forgotten with the browser that added it", await text(c));
  await press(c, "Go on");
  await c.until(`!${MFK} || !!${button(MFK, "Done")} || !!${button(MFK, "Close")}`, 60000);
  await c.ev(`(${MFK}?.close(), true)`);
  await saved(c);
  ok(code2 !== code && (await c.until(`/lab box\\s+offline · read only copy/.test((${place(H1.id)})?.innerText ?? "")`, 30000).then(() => true, () => false)), "the host and every browser lost: with the recovery code, a new browser has the copy", await line(c, H1.id));
  ok((await download(c, 2, H1.id, "/proj/data.bin")).equals(BYTES) && (await download(c, 2, H1.id, "/proj/last.txt")).toString() === "the last save\n", "…each file byte for byte, the last save's too");
  ok((await there(c, H0.id)) && (await download(c, 2, H0.id, "/proj/own.txt")).toString() === "saved from the second browser\n", "…and the other host's, saved from a browser that was removed since");
  ok((await keyed(c)).every((v) => v.epoch === 3 || v.epoch === 2) && J(await c.ev(`indexedDB.databases().then((x) => x.map((d) => d.name))`)).includes("sagebrush-host-copies-v1"), "(sealed again for the chain as it is now)", await keyed(c));

  // ---- put back on another host
  const H2 = await host("new box", { "x.txt": "x\n" });
  await pair(c, 2, H2);
  await there(c, H1.id);
  await menu(c, place(H1.id), "Saved in Cloud…");
  ok(await has(c, "lab box is off. Its saved copy is read only.", DLG), "its dialog says that the host is off", await text(c, DLG));
  await press(c, "Restore…", DLG);
  await c.until(`${DLG}?.querySelector("input")?.value === "~/proj"`, 15000).catch(() => {});
  await press(c, "Restore", DLG);
  ok(await has(c, "Restored to ~/proj: 4 files.", DLG) && readFileSync(join(H2.home, "proj", "data.bin")).equals(BYTES), "put back on another host, by a browser that never met the first one", await text(c, DLG));
  await c.ev(`(${DLG}?.close(), true)`);

  // ---- what the site may do: an older version, another host's copy
  const now = await (await store.get(`vols/${V1}/HEAD`)).arrayBuffer();
  await store.put(`vols/${V1}/HEAD`, at1);
  await load(c, 2);
  await saved(c);
  await there(c, H1.id);
  const older = await c.until(`/Cloud has an older copy than this browser has seen/.test((${place(H1.id)})?.innerText ?? "")`, 15000).then(() => true, () => false);
  ok(older, "an older version handed out as the present one: said on the copy's line, and nothing is read from it", await line(c, H1.id));
  // (the names listed before are remembered, as any place's; no file opens)
  await find(c, H1.id, "/proj/notes.txt", 5000);
  ok(await download(c, 2, H1.id, "/proj/notes.txt").then(() => false, () => true), "…no file of it can be downloaded");
  // (the same with a number made higher: what the host wrote of it is of another)
  await store.put(`vols/${V1}/HEAD`, J({ ...JSON.parse(Buffer.from(at1).toString()), generation: 99 }));
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  ok(/lab box\s+offline$/.test(await line(c, H1.id)), "…nor under a higher number", await line(c, H1.id));
  await store.put(`vols/${V1}/HEAD`, now);
  const strange = "z".repeat(26);
  await db.prepare("UPDATE host_drives SET host = ?2 WHERE volume = ?1").bind(V1, strange).run();
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  ok((await line(c, strange)) === null && /lab box\s+offline$/.test(await line(c, H1.id)), "the copy under another host's name: not opened", [await line(c, strange), await line(c, H1.id)]);
  await db.prepare("UPDATE host_drives SET host = ?2 WHERE volume = ?1").bind(V1, H1.id).run();
  await load(c, 2);
  ok(await there(c, H1.id) && (await find(c, H1.id, "/proj/last.txt")), "(as it was: there again)");

  // ---- saved for the new host, and the first copy deleted: its key goes with it
  await signedIn(2, 0);
  await save(c, H2);
  ok(await has(c, "Your other browsers and your recovery code open this copy too.", DLG) && (await keyed(c)).length === 3, "another host's folder saved, the sign-in a new one: the recovery code opens it at once", await text(c, DLG));
  await c.ev(`(${DLG}.close(), true)`);
  await menu(c, place(H1.id), "Saved in Cloud…");
  const shown = await line(c, H1.id);
  await press(c, "Delete the copy", DLG);
  await press(c, "Delete it for good", DLG);
  await c.until(`!${DLG}`, 40000).catch(() => {});
  ok(/read only copy/.test(shown) && (await c.until(`/lab box\\s+offline$/.test((${place(H1.id)})?.innerText ?? "")`, 10000).then(() => true, () => false)), "its line in Files says so at once: offline, and no copy to read", [shown, await line(c, H1.id)]);
  await load(c, 2);
  await saved(c);
  await sleep(2500);
  const at2 = [await text(c, DLG), (await db.prepare("SELECT * FROM host_drives").all()).results];
  ok(/lab box\s+offline$/.test(await line(c, H1.id)) && (await keyed(c)).every((v) => v.vid !== V1) && (await keyed(c)).length === 2, "the copy deleted: the host is only off then, and what opened the copy is gone from the site", [await line(c, H1.id), await keyed(c), at2]);
  const V2 = (await copies()).find((x) => x.host === H2.id).volume;
  const put = (i, v) => fetch(`${origins[i].origin}/api/sync/v1/e2e/volume-key/${v}`, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status);
  ok((await put(2, V2)) !== 404 && (await put(2, V1)) === 404 && (await put(3, V2)) === 404, "a key is taken for the account's own copies only: not for one that's deleted, nor another account's", [await put(2, V2), await put(2, V1), await put(3, V2)]);

  // ---- an account without a key chain
  // (its sign-in is an hour old, so none is begun)
  await signedIn(3, 3_600_000);
  const d = await tab(3);
  await press(d, "Not now");
  const H3 = await host("plain box", { "proj/notes.txt": "plain\n" });
  await pair(d, 3, H3);
  await save(d, H3);
  await sleep(1500);
  const said = await text(d, DLG), sent = await d.ev(`window.__asked.filter((x) => /volume-key/.test(x))`), chain = (await api(d, "/api/sync/v1/e2e/chain?from=0")).entries?.length ?? 0;
  ok(/saved in Cloud/.test(said) && !/recovery code|other browsers/.test(said) && sent.length === 0 && chain === 0, "an account without a key chain: saved as before, nothing said of a recovery code and no key sent", { said, sent, chain });
  const errors = [...c.errors, ...d.errors].filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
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
