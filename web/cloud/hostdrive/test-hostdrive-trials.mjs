// ci: web-sync.13 order=150 chrome
// Folders saved from a computer, lost and brought back: two trials end to end, on the built page of a site that has the
// recovery code open a folder before anything of it is saved (the page is told that it is on one: `ours`), against the
// site's Worker and the store's in Miniflare, with assembled hosts (host/test/drive-page-host.mjs), all data made up:
//   1. the computer and every browser gone, only the recovery code left: every file on another computer, compared by its
//      sha256; on the way there the sign-in too old, the site's answers lost, the computer killed while it waits and while
//      it saves, the page closed; and with a new recovery code, which opens the copy, and the old one gives nothing;
//   2. a removed browser that is still signed in, and signs in anew: it reads nothing, puts nothing back, deletes nothing,
//      and gets no access for a computer; it may turn saving off, and the copy stays as it is.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/hostdrive/test-hostdrive-trials.mjs
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deviceAddress, startCloud } from "../sync/test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist"), J = JSON.stringify, sha = (b) => createHash("sha256").update(b).digest("hex");
const A = "a9f2a9f2-0021-4a9f-8a9f-a9f2a9f2a921", B = "a9f2a9f2-0022-4a9f-8a9f-a9f2a9f2a922";
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 3000) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) { console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** the built scripts that name the sites of ours, with the page's own origin among them */
const ours = {};
for (const f of readdirSync(DIST, { recursive: true }).filter((x) => String(x).endsWith(".js"))) {
  const was = readFileSync(join(DIST, f), "utf8"), now = was.replace(/\["https:\/\/dev\.sagebrush\.space",\s*"https:\/\/sagebrush\.space"\]/g, '["https://dev.sagebrush.space","https://sagebrush.space",globalThis.location?.origin]');
  if (now !== was) ours["/" + f] = { type: "text/javascript", body: now };
}
ok(Object.keys(ours).some((f) => f.startsWith("/agents/")), "(the built page names the sites where a folder waits for its recovery code)", Object.keys(ours));
const root = mkdtempSync(join(tmpdir(), "hostdrive-trials-"));
const h = await startCloud({ accounts: [A, B], cloud: true, drives: true, storage_bytes: 1 << 30, edit: deviceAddress, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
const db = await h.mf.getD1Database("SHARE_DB", "sync"), store = await h.mf.getR2Bucket("BUCKET", "store");
const browsers = [], origins = [], hosts = [], sessions = [];
/** An assembled host in a folder of its own, `dir` under the test's: with `port`, the one there before, started again. */
async function host(name, files, port) {
  const dir = join(root, name.replace(/\W/g, "-"));
  mkdirSync(join(dir, "home"), { recursive: true });
  const p = spawn("bun", [join(here, "../../../host/test/drive-page-host.mjs")], { stdio: ["pipe", "pipe", "inherit"] }), said = [], waits = [];
  let buf = "";
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; ) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.startsWith("{")) { const v = JSON.parse(l); waits.length ? waits.shift()(v) : said.push(v); } } });
  const call = (x) => { p.stdin.write(J(x) + "\n"); return said.length ? Promise.resolve(said.shift()) : new Promise((r, no) => { const t = setTimeout(() => no(new Error("the host didn't answer")), 30_000); waits.push((v) => { clearTimeout(t); r(v); }); }); };
  const over = () => new Promise((r) => { if (p.exitCode !== null || p.signalCode) return r(); p.on("exit", r); });
  const H = { ...(await call({ root: dir, name, port, origins: origins.map((o) => o.origin), files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString("base64")])) })), dir, name, call,
    gone: () => { p.stdin.end(); return over(); },
    /** as when the power goes: nothing is finished */
    killed: () => { p.kill("SIGKILL"); return over(); } };
  hosts.push(H);
  return H;
}
/** every file under `at`, by its path: its sha256 */
const sums = (at) => Object.fromEntries(readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = join(e.parentPath, e.name); return [f.slice(at.length + 1), sha(readFileSync(f))]; }).sort(([a], [b]) => (a < b ? -1 : 1)));
try {
  for (let i = 0; i < 7; i++) {
    sessions.push(await h.signIn(i < 4 ? A : B));
    origins.push(await deviceOrigin({ target: h.url, cookie: sessions[i], files: DIST, pages: ours }));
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
  const copyOf = async (H) => (await db.prepare("SELECT volume FROM host_drives WHERE host = ?1 AND deleting IS NULL").bind(H.id).first())?.volume ?? null;
  const keyed = async (P, v) => ((await api(P, "/api/sync/v1/e2e/volume-key")).volumes ?? []).filter((x) => x.vid === v);
  /** what the store has of a volume */
  const stored = async (v) => (await store.list({ prefix: `vols/${v}/` })).objects.map((o) => o.key);
  const status = async (H, f, ms = 60000) => { for (const end = Date.now() + ms; ; await sleep(50)) { const s = await H.call({ fn: "status" }); if (f(s)) return s; if (Date.now() > end) throw new Error(`the host: ${J(s)}`); } };
  /** the page's dialogs of the keys, each answered by the first of `acts` whose words it shows, until `end` */
  const walk = async (P, acts, end, ms = 180000) => {
    const said = [];
    for (const until = Date.now() + ms; ; await sleep(150)) {
      if (await end()) return said;
      const t = await text(P);
      if (Date.now() > until) throw new Error(`stands at ${J(t)}, after ${J(said.map((x) => x.slice(0, 60)))}`);
      const act = t && acts.find(([words]) => words.test(t));
      if (!act) continue;
      said.push(t);
      await act[1](t);
      for (let n = 0; n < 40 && (await text(P)) === t; n++) await sleep(100);
    }
  };
  /** what's typed there, and the button after it: only where it is still there */
  const button1 = (P, ...labels) => async () => { for (const l of labels) if (await P.ev(`!!${button(MFK, l)}`)) return void (await P.ev(`(${button(MFK, l)}?.click(), true)`)); };
  let code = "";
  /** a recovery code shown: kept, and typed back, whole or as much as is asked for */
  const kit = (P) => [
    [/^Your recovery (kit|sheet)/, async () => { code = await P.ev(`${MFK}.querySelector("pre").textContent`); await button1(P, "I saved it")(); }],
    [/^Is it there\?/, async (t) => { if (!(await P.ev(`!!${MFK}?.querySelector("input:not([type=checkbox])")`))) return; await type(P, /last four|last 4/i.test(t) ? code.slice(-4) : code); await button1(P, "Go on")(); }],
  ];
  const on = (P) => P.ev(`[...document.querySelectorAll("#side-files-body .ft-place")].some((r) => /My files/.test(r.innerText) && /saved|used/.test(r.innerText)) && !${MFK}`);
  /** a new browser let in by `it`, the others removed; `renew`: with a new code */
  const recover = async (P, i, it, renew = false) => {
    await signedIn(i, 0);
    await title(P, "Approve this browser"); await press(P, "Use my recovery code"); await title(P, "Use my recovery code");
    await type(P, it); await press(P, "Go on");
    return walk(P, [...kit(P),
      [/Make a new recovery code\?/, button1(P, renew ? "Make a new code" : "Keep my code")],
      [/^Your other browsers/, async () => { await P.ev(`(${MFK}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`); await button1(P, "Remove the ticked ones")(); }],
      // (a computer that only an earlier list has is asked about by itself, before this is over or after: those that are gone)
      [/^Use this computer\?/, button1(P, "Take it off")],
      [/./, button1(P, "Get a new code", "Go on", "Done", "Close")]], () => on(P));
  };
  const chooseSave = async (P, H) => { if (!(await find(P, H.id, "/proj"))) throw new Error("no folder to save"); await menu(P, row(H.id, "/proj"), "Save in Cloud…"); await press(P, "Save in Cloud", DLG); };
  const again = async (P) => { await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); };

  // ======== 1. the computer and every browser gone
  const a = await tab(0);
  await walk(a, kit(a), () => on(a));
  const files = { "proj/notes.txt": "a line only the person has\n", "proj/data.bin": randomBytes(300_000), "proj/empty.txt": "", "proj/deep/er/still/x.json": "{}\n", "proj/Übung ∑ 1.txt": "Ω\n", "proj/with space/a b.txt": "a b\n", "other.txt": "not saved\n" };
  let L = await host("lab box", files);
  const port = L.port;
  await pair(a, 0, L);
  await signedIn(0, 3_600_000);
  await chooseSave(a, L);
  ok(await has(a, "Nothing is saved yet. Sign in again to begin.", DLG), "the sign-in an hour old: it says that nothing is saved yet, and what to do", await text(a, DLG));
  await status(L, (s) => s.state === "stopped" && s.why === "seal");
  const V = await copyOf(L);
  ok(!!V && (await stored(V)).length === 0 && (await keyed(a, V)).length === 0, "…nothing of the folder is in the store, and no key of it at the site", [await stored(V), await keyed(a, V)]);
  // (the power goes; a file more; started again)
  await L.killed();
  L = await host("lab box", { "proj/later.txt": "written while it waited\n" }, port);
  await sleep(4000);
  ok((await status(L, () => true)).why === "seal" && (await stored(V)).length === 0, "the computer killed and started again: it still waits, and nothing is saved", await stored(V));
  // (the page closed, and opened again with a new sign-in; the site takes the key, and its answer is lost)
  let lost = 0;
  origins[0].rewrite((u, s) => (u.endsWith("/api/sync/v1/e2e/volume-key/" + V) && s === 201 && !lost++ ? 503 : 0));
  await signedIn(0, 0);
  await load(a, 0);
  await there(a, L.id);
  for (let n = 0; n < 100 && (await status(L, () => true)).why === "seal"; n++) {
    if (n === 25) await menu(a, place(L.id), "Saved in Cloud…");
    if (n > 25) for (const l of ["Sign in again", "Try again"]) if (await a.ev(`!!${button(DLG, l)}`)) { await a.ev(`(${button(DLG, l)}?.click(), true)`); await again(a); }
    await sleep(200);
  }
  const s1 = await status(L, (s) => s.why !== "seal").catch((e) => e.message);
  ok(lost > 0 && typeof s1 === "object" && (await keyed(a, V)).length === 1, "the page opened anew: the key is taken once, though its answer was lost, and only then the computer begins to save", { lost, s1, keys: await keyed(a, V), dlg: await text(a, DLG) });
  origins[0].rewrite(null);
  // (killed while it saves much; what it had begun is finished after the start)
  await status(L, (s) => s.state === "saved");
  for (let i = 0; i < 24; i++) await L.call({ fn: "write", path: `proj/much/${i}.bin`, bytes: randomBytes(1_500_000).toString("base64") });
  const mid = await status(L, (s) => s.state === "saving", 20000).then(() => true, () => false);
  await L.killed();
  L = await host("lab box", { "proj/last.txt": "the last save\n" }, port);
  const want = sums(join(L.home, "proj")), n = Object.keys(want).length;
  await status(L, (s) => s.state === "saved" && s.saved?.files === n, 120000);
  ok(mid && n === 32, "killed in the middle of a save, and started again: it goes on, and says that all files are saved", { mid, n });
  ok((await (await store.get(`vols/${V}/HEAD`)).text()).length > 0 && !J(await stored(V)).includes("notes"), "(the site has the copy, and no file's name)");
  // (all of it lost)
  await L.killed(); rmSync(L.dir, { recursive: true, force: true });
  await browsers[0].close();
  const first = code, c = await tab(1);
  const steps = await recover(c, 1, first, true), second = code;
  ok(second !== first && steps.length > 0, "the computer and every browser gone: a new browser is in with the recovery code, and has a new one");
  await there(c, L.id);
  ok(await c.until(`/read only copy/.test((${place(L.id)})?.innerText ?? "")`, 40000).then(() => true, () => false), "…it has the copy, though it never met the computer", await line(c, L.id));
  const back = async (P, i, T) => {
    await pair(P, i, T); await there(P, L.id);
    await menu(P, place(L.id), "Saved in Cloud…"); await press(P, "Restore…", DLG);
    await P.until(`${DLG}?.querySelector("input")?.value === "~/proj"`, 20000).catch(() => {});
    await press(P, "Restore", DLG);
    const said = await has(P, `Restored to ~/proj: ${n} files.`, DLG, 120000), its = sums(join(T.home, "proj")), wrong = [...new Set([...Object.keys(want), ...Object.keys(its)])].filter((f) => want[f] !== its[f]);
    return { said, wrong, words: said ? null : await text(P, DLG) };
  };
  const r1 = await back(c, 1, await host("new box", {}));
  ok(r1.said && r1.wrong.length === 0, `put back on another computer: ${n} files, each the same by its sha256, and none more`, r1);
  // (that browser gone too: the old code, and the new one)
  await browsers[1].close();
  const d = await tab(2);
  await signedIn(2, 0);
  await title(d, "Approve this browser"); await press(d, "Use my recovery code"); await title(d, "Use my recovery code"); await type(d, first); await press(d, "Go on");
  await sleep(4000);
  ok(!(await on(d)) && (await line(d, L.id)) === null, "the code there was before gives nothing any more", await text(d));
  await browsers[2].close();
  const e = await tab(3);
  const asks = /^Use this computer\?[^]*“lab box”/;
  let answered = (await recover(e, 3, second)).some((t) => asks.test(t));
  // (the one it was put back on is asked about, too, first or second)
  if (!answered) await walk(e, [[/^Use this computer\?/, async (t) => { await button1(e, "Take it off")(); answered = asks.test(t); }]], async () => answered, 30000).catch(() => {});
  const r2 = await back(e, 3, await host("third box", {}));
  ok(r2.said && r2.wrong.length === 0, "the new code: the copy opens, and every file is put back, byte for byte", r2);
  ok(answered && r2.said, "the computer that's gone was asked about, and taken off the list: its saved copy still opens", { answered });
  await browsers[3].close();

  // ======== 2. a removed browser, still signed in, and signed in anew
  const own = await tab(4); await walk(own, kit(own), () => on(own));
  const M = await host("desk box", { "proj/notes.txt": "of the second account\n", "proj/data.bin": randomBytes(50_000) });
  await pair(own, 4, M); await signedIn(4, 0); await chooseSave(own, M);
  await status(M, (s) => s.state === "saved" && s.saved.files === 2);
  const W = await copyOf(M);
  await own.ev(`(${DLG}?.close(), true)`);
  const x = await tab(5);
  await title(x, "Approve this browser"); await title(own, "Is this you?"); await press(own, "Show code");
  await x.until(`!!${MFK}?.querySelector(".mfk-digits")`, 30000); await has(own, "Type the six digits");
  await type(own, await x.ev(`${MFK}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`));
  await press(own, "Go on"); await has(own, "They match"); await press(x, "They match"); await press(own, "Done"); await saved(x);
  await there(x, M.id);
  /** all that a browser can ask for with its sign-in and the keys it has, past the page's own words */
  const tries = () => x.ev(`(async () => {
    const m = await import("/sagebrush-e2e.js"), out = {}, get = (u, t) => fetch(u, { headers: t ? { authorization: "Bearer " + t } : {} }), post = (u, b, t) => fetch(u, { method: "POST", headers: { "content-type": "application/json", ...(t ? { authorization: "Bearer " + t } : {}) }, body: JSON.stringify(b) });
    const acct = (await get("/api/sync/v1/e2e/chain?from=0").then((r) => r.json())).account, host = ${J(M.id)};
    let t = null;
    try {
      const k = await m.DeviceKeys.load(acct);
      const g = await get("/api/drive/v1/device").then((r) => r.json());
      out.device = await (async () => { const p = await k.cloudProof(g.challenge), r = await post("/api/drive/v1/device", { challenge: g.challenge, ...p }), v = await r.json().catch(() => ({})); t = v.token ?? null; return r.status; })();
      out.opens = await new m.VolumeKeys(k, undefined, m.HOST_VOLUME_ID).open(${J(W)}).then((o) => o.current, (e) => String(e.why ?? e.code ?? "no"));
    } catch (e) { out.keys = String(e.code ?? e); }
    out.keysOf = (await get("/api/drive/v1/keys?host=" + host, t)).status;
    out.head = (await get("/api/drive/v1/object?host=" + host + "&key=HEAD", t)).status;
    out.restore = await post("/api/drive/v1/hosts/restore", { host }, t).then(async (r) => [r.status, "grant" in (await r.json().catch(() => ({})))]);
    out.access = await post("/api/drive/v1/hosts", { host }, t).then(async (r) => [r.status, "grant" in (await r.json().catch(() => ({})))]);
    out.remove = await post("/api/drive/v1/hosts/delete", { host }, t).then(async (r) => [r.status, "goes" in (await r.json().catch(() => ({})))]);
    return out;
  })()`);
  const theRow = () => db.prepare("SELECT volume, goes, deleting FROM host_drives WHERE host = ?1").bind(M.id).first();
  await signedIn(4, 0);
  await own.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((b) => b.textContent.startsWith("Browsers and recovery")).click(), true)`);
  await title(own, "Your browsers"); await press(own, "Remove"); await own.until(`/^Remove “/.test(${MFK}?.querySelector("h3")?.textContent ?? "")`, 20000); await press(own, "Remove");
  await walk(own, [[/Make a new recovery code\?/, button1(own, "Keep my code")], [/Removed “/, button1(own, "Done", "Close", "Go on")], [/\n(Done|Go on)\s*$/, button1(own, "Done", "Go on")]], async () => !(await text(own)) || /^Your browsers/.test((await text(own)) ?? ""));
  await own.ev(`(${MFK}?.close(), true)`);
  const shut = (r) => r.opens !== true && [r.keysOf, r.head, r.restore[0], r.access[0], r.remove[0]].every((s) => s === 401 || s === 403) && !r.restore[1] && !r.access[1] && !r.remove[1];
  for (const [how, session] of [["with the sign-in it had", null], ["signed in anew, a moment ago", true]]) {
    if (session) { sessions[5] = await h.signIn(B); origins[5].session(sessions[5]); await signedIn(5, 0); }
    await load(x, 5).catch(() => {});
    await sleep(3000);
    const r = await tries().catch((e) => ({ error: String(e) })), line5 = await line(x, M.id), now = await theRow();
    ok(!r.error && shut(r), `a removed browser, ${how}: it reads nothing of the copy, gets no access to put it back or to save, and can't delete it`, r);
    ok(!/read only copy|saved in Cloud/.test(line5 ?? "") && now?.volume === W && now.goes === null && now.deleting === null, "…its page has no such place, and the copy is as it was", [line5, now]);
  }
  await load(own, 4); await saved(own); await there(own, M.id);
  ok(sha(await download(own, 4, M.id, "/proj/data.bin")) === sha(readFileSync(join(M.home, "proj/data.bin"))), "the browser that stays reads it as before");
  const before = await stored(W), off = await x.ev(`fetch("/api/drive/v1/hosts/off", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ host: ${J(M.id)} }) }).then((r) => r.status)`);
  await M.call({ fn: "write", path: "proj/after.txt", bytes: Buffer.from("after\n").toString("base64") });
  await status(M, (s) => s.state === "stopped" && s.why === "ended").catch(() => {});
  ok(off === 200 && J(await stored(W)) === J(before) && (await theRow())?.goes === null, "it may turn saving off: the computer saves no more, and the copy stays", [off, await M.call({ fn: "status" })]);
  await load(own, 4); await saved(own); await there(own, M.id);
  ok(sha(await download(own, 4, M.id, "/proj/data.bin")) === sha(readFileSync(join(M.home, "proj/data.bin"))), "…and the person still reads it");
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
