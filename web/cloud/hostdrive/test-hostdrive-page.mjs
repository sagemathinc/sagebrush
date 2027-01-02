// ci: web-sync.1 order=22 runner=bun chrome
// A host's folder saved in Cloud, as the person has it (host/docs/drive.md), in headless Chrome: the built page on a
// self-hosted site (web/cloud/portable) with a place for hosts' folders, and the assembled host paired over loopback.
// Turned on from Files, its size said before anything is sent; saved, and the host's line says so; the host off: its
// folders open from the copy, its files too, read only and said to be, also after a reload; back, and an open file is
// the host's again. The site never has a word of the files. Signed out, nothing in the browser opens the copy.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/cloud/hostdrive/test-hostdrive-page.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { devtoolsPort } from "../../test-port.mjs";
import { startHost } from "../../../host/test/host-yes.mjs";
import { check } from "../../../host/test/kit.mjs";
import { PortableDiskBucket } from "../portable/r2-disk.ts";
import { PortableAssets } from "../portable/assets.ts";
import { buildAssetManifest } from "../portable/asset-manifest.ts";
import { insertAccount, issueSession, SESSION } from "../portable/auth/store.ts";

// (the site's build-id.ts is written by the site's build, which this suite's job doesn't run: a stub, as signer-harness has)
Bun.plugin({ name: "build-id", setup(b) {
  b.onResolve({ filter: /\/build-id\.ts$/ }, () => ({ path: "build-id", namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: 'export const BUILD = "test-build";', loader: "ts" }));
} });
const { startSyncServer } = await import("../portable/sync-server.ts");

const { ok, done } = check("hostdrive-page"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DIST = new URL("../../dist/", import.meta.url).pathname, STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
const root = mkdtempSync(join(tmpdir(), "sb-hostdrive-page-"));
for (const d of ["data", "state", "home/proj/sub", "chrome"]) mkdirSync(join(root, d), { recursive: true });
const home = join(root, "home"), key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const free = () => { const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }), p = l.port; l.stop(true); return p; };
const port = free(), origin = `http://127.0.0.1:${port}`;
const site = await startSyncServer({
  port, dataDir: join(root, "data"), stateDir: join(root, "state"), bucket: new PortableDiskBucket(join(root, "bucket")),
  auth: { mode: "builtin", origin },
  site: { origin, filesOrigin: "http://files.localhost:1", assets: new PortableAssets(DIST, await buildAssetManifest(DIST)), engines: new PortableDiskBucket(join(root, "engines")), filesPort: 0, dailyHourUtc: 24 },
  vars: { SESSION_KEY: "page", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }) },
  drives: { accounts: "*", store_key: key(), admin_key: key() },
});
const account = insertAccount(site.d1.db, { email: "person@example.org", role: "user", actor: "host", v: null });
const { credential_generation } = site.d1.db.query("SELECT credential_generation FROM selfhost_accounts WHERE account_id = ?").get(account);
const token = issueSession(site.d1.db, { account_id: account, credential_generation }).token;

const SECRET = "a line only the person has";
writeFileSync(join(home, "proj", "notes.txt"), `${SECRET}\n`);
writeFileSync(join(home, "proj", "other.txt"), "the other one, saved\n");
writeFileSync(join(home, "proj", "sub", "deep.txt"), "deep down\n");
writeFileSync(join(home, "proj", "sub", "sums.ipynb"), JSON.stringify({ cells: [{ cell_type: "markdown", id: "a", metadata: {}, source: ["kept words"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }));
process.env.STUB_LOG = join(root, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(root, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, drive: { times: { quiet: 300, gap: 300, start: 300, retry: 500, retryMost: 1000 } } };
let H = startHost({ ...hostOpts, port: 0 }), on = true;
const id = H.transport.keys.id, hostPort = H.transport.loopbackPort, LOC = `machine:${id}`;
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${join(root, "chrome")}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

try {
  const cdpPort = await devtoolsPort(join(root, "chrome"), undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets?.some((t) => t.type === "page"); i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0, exceptions = [], requests = [], who = []; // (who: what the page hears of who is signed in, while that's this test's to say)
  const waiting = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused") { const a = who.length > 1 ? who.shift() : who[0]; void send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: a ? a[0] : 503, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify(a?.[1] ?? {})).toString("base64") }); }
    else if (m.method === "Network.requestWillBeSent") requests.push(m.params.request.url);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++n; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split("\n")[0]}, asked: ${expression.slice(0, 300)}`); return r.result?.value; };
  const seen = async (expr, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ev(expr).catch(() => false)) return true; return false; };
  /** done as soon as what it's done to is there: the page draws its rows and dialogs anew at any time, and a press that comes
   *  before is made once it has. (Only what isn't there throws here; past `ms` that's said) */
  const act = async (expression, ms = 15_000) => { for (const end = Date.now() + ms; ; await sleep(50)) try { return await ev(expression); } catch (e) { if (Date.now() >= end) throw e; } };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: join(root, "state") });
  await send("Network.setCookie", { name: SESSION, value: token, url: origin, secure: true, httpOnly: true, path: "/", sameSite: "Lax" });
  const go = async (url) => { await send("Page.navigate", { url }); await sleep(300); if (!(await seen(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20_000))) throw new Error("the page didn't load"); };
  const ROWS = "#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)";
  const row = (name) => `[...document.querySelectorAll(${JSON.stringify(ROWS)})].find((r) => r.dataset.place === ${JSON.stringify(LOC)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name)})`;
  /** a place or folder opened, if it isn't: it may be open and its rows still on their way, and a press would close it */
  const unfold = (sel) => act(`(() => { const r = ${sel}; if (r.getAttribute("aria-expanded") !== "true") r.click(); return true; })()`);
  const place = `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})`;
  const line = () => ev(`(${place})?.textContent ?? ""`);
  const press = (sel) => act(`(${sel}.click(), true)`);
  const menu = async (sel) => { await act(`(() => { const r = ${sel}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`); return ev(`[...document.querySelectorAll('.ft-menu button')].map((b) => b.textContent)`); };
  const pick = (label) => press(`[...document.querySelectorAll('.ft-menu button')].find((b) => b.textContent.startsWith(${JSON.stringify(label)}))`);
  const dlg = `document.querySelector('dialog.sb-drive-dlg[open]')`, inDlg = (label) => `[...${dlg}.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)})`;
  const art = `document.querySelector('#artifacts')?.textContent ?? ""`;
  const vers = `[...${dlg}.querySelectorAll('.sb-versions:not([hidden]) .row')]`, pre = `${dlg}?.querySelector('.sb-versions:not([hidden]) pre')?.textContent`;
  const versionsOf = async (name, n) => { items = await menu(row(name)); await pick("Earlier versions…"); return seen(`${vers}.length === ${n} && /(Nothing older|No other version) is kept\\./.test(${dlg}.querySelector('.sb-hosts-msg').textContent)`); };
  const until = async (f, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await Promise.resolve().then(f).catch(() => false)) return true; return false; };
  const start = () => { H = startHost({ ...hostOpts, port: hostPort }); on = true; };

  // ---- signed in, paired
  await go(`${origin}/agents/?speed=20&setup=1`);
  ok((await ev(`fetch("/api/share/me").then((r) => r.status)`)) === 200, "(signed in)");
  await ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await seen(`!!document.querySelector('dialog[open] .sb-yes')`);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  ok(await seen(`!!${row("proj")}`), "(paired: the host's home folder in Files)", await line());
  const drives = () => ev(`fetch("/api/drive/v1/hosts").then((r) => r.json()).then((x) => x.hosts.length)`);

  // ---- turned on for a folder: its size first, nothing sent before it's pressed
  let items = await menu(row("proj"));
  ok(items.some((x) => x.startsWith("Save in Cloud…")), "a folder's menu offers to save it in Cloud", items);
  // (the host elsewhere, where this address is nothing: its own requests to the site fail)
  const real = globalThis.fetch, look = H.drive.look.bind(H.drive);
  let lost = "all", looked = 0;
  globalThis.fetch = (u, o) => (String(u).startsWith(origin) && (lost === "all" || (lost === "grant" && o?.headers?.authorization)) ? Promise.reject(new TypeError("refused")) : real(u, o));
  H.drive.look = (o) => { looked++; return look(o); };
  await pick("Save in Cloud…");
  const cant = `(${dlg}?.textContent ?? "").includes("lab box can't reach this site at ${origin}, so it can't save there.")`;
  ok(await seen(cant, 3000) && looked === 0 && !(await ev(`!!${inDlg("Save in Cloud")} || !!${dlg}.querySelector('select')`)), "a host that can't reach this site: that's said at once, nothing measured, nothing to press", await ev(`${dlg}?.textContent`));
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-unreached.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  ok((await drives()) === 0 && H.drive.status().state === "off", "…nothing on the site, nothing on the host");
  lost = "grant";
  await press(inDlg("Try again"));
  await seen(`!!${inDlg("Save in Cloud")} && !${inDlg("Save in Cloud")}.disabled`);
  await press(inDlg("Save in Cloud"));
  ok(await seen(`/can't reach .* nothing is saved/.test(${dlg}?.querySelector('.sb-hosts-msg')?.textContent ?? "")`) && await seen(`fetch("/api/drive/v1/hosts").then((r) => r.json()).then((x) => x.hosts.length === 0)`) && H.drive.status().state === "off", "it goes away as Save is pressed: said, and nothing half on", await ev(`${dlg}?.textContent`));
  lost = "";
  await press(inDlg("Cancel"));
  await menu(row("proj"));
  await pick("Save in Cloud…");
  ok(await seen(`/^4 files, \\d+ B\\. Sending it takes under a minute/.test(${dlg}?.querySelector('.sb-drive-size')?.textContent ?? "")`), "the dialog counts first: the files, their size and how long", await ev(`${dlg}?.textContent`));
  // (more files than can be saved, as a host would say it: which folders to leave out, before anything is made or sent)
  const said = [], normal = H.drive.look, crowd = { files: 426500, bytes: 1_200_000_000, folders: 8, stopped: "files", counted: true, most: 300000, leave: [{ rule: "data/frames", files: 420000 }], left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, full: 0, fullFiles: 0, names: [] } };
  const words = () => ev(`[${dlg}.querySelector('.sb-drive-size').textContent, ${dlg}.querySelector('.sb-drive-fewer').innerText.replace(/\\s+/g, " "), ${inDlg("Save in Cloud")}.disabled].join(" | ")`), toggle = () => ev(`(() => { const g = ${dlg}.querySelector('input[type=checkbox]'); g.checked = !g.checked; g.dispatchEvent(new Event("change")); return true; })()`);
  H.drive.look = async (o) => { said.push(o.skip.join()); return said.length === 1 ? { ...crowd, folder: o.folder } : said.length === 2 ? { ...crowd, folder: o.folder, stopped: null, files: 6500, bytes: 7_000_000, left: { ...crowd.left, folders: 1, full: 1, fullFiles: 350000, names: [{ path: "big", why: "full" }] } } : normal(o); };
  await toggle();
  ok(await seen(`!!${inDlg("Leave it out")}`) && (await words()) === "426,500 files, 1.12 GB. At most 300,000 can be saved. The rest fits without: | data/frames: 420,000 files Leave it out | true", "too many files: said before anything else, with the folder to leave out", await words());
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-many.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  await press(inDlg("Leave it out"));
  ok(await seen(`!${inDlg("Save in Cloud")}.disabled`) && said.join("|") === "|data/frames" && /^6,500 files, .*Sending it takes under a minute/.test(await words()) && /350,000 files in 1 folder with too many/.test(await ev(`${dlg}.querySelector('.sb-drive-left').textContent`)), "left out: counted again without it, and what's left out is said", [said, await words(), await ev(`${dlg}.querySelector('.sb-drive-left').textContent`)]);
  H.drive.look = normal; await ev(`(() => { const p = ${dlg}.querySelector('select'), f = p.value; p.dispatchEvent(new Event("change")); return true; })()`); await toggle();
  await seen(`/^4 files/.test(${dlg}.querySelector('.sb-drive-size').textContent) && !${inDlg("Save in Cloud")}.disabled`);
  ok((await ev(`${dlg}.querySelector('select').value`)) === "/proj" && (await drives()) === 0 && H.drive.status().on === false, "for the folder it was opened on; nothing is made or sent till it's pressed");
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-choose.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  // (once it's pressed, what was counted is what is saved: nothing else can be chosen till it's over)
  const chosen = await ev(`(() => { const p = ${dlg}.querySelector('select'), g = ${dlg}.querySelector('input[type=checkbox]'); ${inDlg("Save in Cloud")}.click(); const off = [p.disabled, g.disabled]; p.value = "/"; p.dispatchEvent(new Event("change")); g.checked = true; g.dispatchEvent(new Event("change")); return off; })()`);
  ok(await seen(`/~\\/proj: saved in Cloud just now/.test(${dlg}?.textContent ?? "")`, 20_000), "pressed: saved, and the dialog says so", await ev(`${dlg}?.textContent`));
  ok(chosen.join() === "true,true" && H.drive.status().folder.endsWith("/proj") && H.drive.status().git === false, "while it's asked for, folder and .git are what was counted, whatever is chosen meanwhile", [chosen, H.drive.status().folder, H.drive.status().git]);
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-saved.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  await press(inDlg("Close"));
  ok(await seen(`/saved in Cloud just now/.test((${place})?.textContent ?? "")`), "the host's line in Files: saved in Cloud", await line());
  const stored = () => { let s = ""; const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else s += p + "\n" + readFileSync(p, "latin1"); } }; walk(join(root, "data")); return s; };
  const all = stored();
  ok(all.length > 1000 && !all.includes(SECRET) && !all.includes("notes.txt") && !all.includes(H.drive.access().password), "nothing the site keeps has a line of a file, a file's name, or the key");

  const objects = () => readdirSync(join(root, "data", "host-drives"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.parentPath.includes("/vols/")).length;
  ok(objects() > 4, "(its objects are there)", objects());

  // ---- a file open from the host, and the host off
  await press(row("proj"));
  await seen(`!!${row("notes.txt")}`);
  await press(row("notes.txt"));
  ok(await seen(`(${art}).includes(${JSON.stringify(SECRET)})`), "(a file open from the host)");
  const isDb = () => ev(`indexedDB.databases().then((x) => x.map((d) => d.name))`);
  const dbs = await isDb();
  stop();
  ok(await seen(`/offline · read only copy, just now/.test((${place})?.textContent ?? "")`), "the host off: its line says so, that this is the saved copy, and that it's read only", await line());
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-off.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  ok((await ev(art)).includes(SECRET), "the open file stays");

  // ---- the page loaded again with the host off
  requests = [];
  await go(`${origin}/agents/?speed=20`);
  // (its rows as they were on the last visit are there at once; from then on, whether they're ever gone)
  await seen(`!!${row("other.txt")}`);
  await ev(`(() => { window.gone = 0; const look = () => { if (!${row("other.txt")}) window.gone++; }; window.watch = new MutationObserver(look); window.watch.observe(document.querySelector("#side-files-body"), { childList: true, subtree: true }); look(); return true; })()`);
  ok(await seen(`/offline · read only copy/.test((${place})?.textContent ?? "")`), "the page loaded again, the host still off: the copy is there", await line());
  await unfold(place);
  ok(await seen(`!!${row("proj")}`), "the way to the saved folder is listed");
  await unfold(row("proj"));
  ok(await seen(`!!${row("other.txt")} && !!${row("sub")}`), "the folder opens");
  // (the copy's own listing in place of what was kept: once its parts were asked for, and nothing more is for a while)
  const parts = () => requests.filter((u) => /key=repo%2F(snapshots|data)/.test(u)).length;
  await until(async () => { const n = parts(); await sleep(600); return n > 1 && parts() === n; });
  ok(requests.some((u) => u.includes("/api/drive/v1/object")) && !requests.some((u) => /sb-store/.test(u)), "read through the site by the person's session, never from the store itself");
  ok(await ev(`(window.watch.disconnect(), window.gone === 0)`), "…and the rows never went while the copy was being read", await ev("window.gone"));
  // (the site doesn't give the copy's parts for a moment, from the page's start, so none was read before: said, and asked
  //  for again it's read, though the host is still off)
  const cut = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.fetch0 = fetch; window.fetch = (u, o) => (String(u?.url ?? u).includes("key=repo%2F") ? Promise.reject(new TypeError("Failed to fetch")) : fetch0(u, o));` })).identifier;
  await go(`${origin}/agents/?speed=20`);
  await seen(`!!${row("proj")}`);
  await unfold(row("proj"));
  const note = `[...document.querySelectorAll("#side-files-body .ft-note")].some((x) => /Couldn't list it/.test(x.textContent))`;
  ok(await seen(note), "(a folder in it that can't be read just now)");
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: cut });
  await ev(`(window.fetch = fetch0, true)`);
  await menu(row("proj"));
  await pick("Refresh");
  ok(await seen(`!!${row("sub")} && !${note}`), "…asked for again: from the saved copy");
  await unfold(row("sub"));
  ok(await seen(`!!${row("deep.txt")}`), "…and a folder in it");
  await press(row("sums.ipynb"));
  const nbSays = `(document.querySelector('#artifacts .hnb-saved:not([hidden])')?.textContent ?? "")`;
  ok(await seen(`(${art}).includes("kept words") && /^Read only · saved copy, (just now|\\d+ min ago)$/.test(${nbSays})`, 40_000), "a notebook opens from the saved copy, and says so, not only that its host is away", await ev(nbSays));
  await press(row("other.txt"));
  ok(await seen(`(${art}).includes("the other one, saved") && /[Rr]ead only · saved copy, just now/.test(${art})`), "a file opens, said to be read only and from the saved copy", await ev(art));
  ok(await ev(`![...document.querySelectorAll('#artifacts .mode-toggle')].some((b) => !b.hidden && b.offsetParent !== null && /Edit/.test(b.textContent))`), "no editing is offered");
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-off-file.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  items = await menu(row("other.txt"));
  ok(items.some((x) => x.startsWith("Download")), "a file's menu has Download", items);
  ok(await ev(`[...document.querySelectorAll('.ft-menu button')].filter((b) => /^(Rename|Delete|Cut)/.test(b.textContent)).every((b) => b.disabled)`), "…and nothing that changes it");
  await pick("Download");
  const got = join(root, "state", "other.txt");
  for (let i = 0; i < 100 && !(() => { try { return readFileSync(got, "utf8"); } catch { return ""; } })(); i++) await sleep(50);
  ok((() => { try { return readFileSync(got, "utf8"); } catch { return null; } })() === "the other one, saved\n", "…which gives the file");
  await menu(row("sub"));
  await pick("Download");
  const zip = join(root, "state", "sub.zip"), zipped = () => { try { return readFileSync(zip); } catch { return Buffer.alloc(0); } };
  for (let i = 0; i < 200 && !zipped().length; i++) await sleep(50);
  ok(zipped().includes("sub/deep.txt") && zipped().includes(readFileSync(join(home, "proj", "sub", "deep.txt"))), "…and a folder is downloaded as a .zip", zipped().length);

  ok(await versionsOf("other.txt", 1), "its earlier versions are there with the host off, too", await ev(`${dlg}?.textContent`));
  await press(inDlg("Close"));

  // ---- the host back, the file changed there meanwhile
  writeFileSync(join(home, "proj", "other.txt"), "the other one, newer on the host\n");
  const changed = Date.now();
  start();
  // (told of its saving over and over as the page connects: before it knows the host's home folder, too)
  const telling = setInterval(() => H.transport.notify("drive.changed", H.drive.status()), 1);
  ok(await seen(`(${art}).includes("newer on the host") && !/saved copy/.test(${art})`, 40_000), "the host back: the open file is the host's again, as it is there now", await ev(art));
  ok(await seen(`!/offline/.test((${place})?.textContent ?? "") && [...document.querySelectorAll('#artifacts .mode-toggle')].some((b) => !b.hidden && b.offsetParent !== null && /Edit/.test(b.textContent))`), "…and can be edited", await line());
  ok(await seen(`/saved in Cloud/.test((${place})?.textContent ?? "")`) , "…its line says saved in Cloud again", await line());
  clearInterval(telling);

  // ---- a file as it was before
  const newest = "the other one, once more\n", copyNow = async () => (await ev(`fetch("/api/drive/v1/object?key=HEAD&host=${id}").then((r) => r.json())`)).snapshot;
  ok(await until(() => { const s = H.drive.status(); return s.state === "saved" && s.saved.time >= changed; }, 40_000), "(what changed on the host is saved)", H.drive.status());
  const last = await copyNow();
  writeFileSync(join(home, "proj", "other.txt"), newest);
  ok(await until(async () => (await copyNow()) !== last, 40_000), "(a file changed again, and saved)");
  ok(await versionsOf("other.txt", 3) && items.includes("Earlier versions…"), "a file's menu has its earlier versions: every one that was saved, till nothing older is kept", await ev(`${dlg}?.textContent`));
  ok(await ev(`/the last one saved/.test(${vers}[0].textContent) && !/the last one saved/.test(${vers}[1].textContent)`), "the newest first, said to be the last one saved");
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-versions.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  const inRow = (i, label) => `[...${vers}[${i}].querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)})`;
  const box = () => ev(`(() => { const d = ${dlg}, r = d.getBoundingClientRect(), b = [...d.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); return { at: [r.top, r.left, r.width, r.height].join(), fits: d.scrollWidth <= d.clientWidth && b.every((x) => x.right <= r.right) }; })()`), listed = await box();
  ok(listed.fits, "all of it fits in the dialog", listed);
  await press(inRow(2, "Open"));
  ok(await seen(`${pre} === "the other one, saved\\n"`), "the oldest opened: as it was then", await ev(pre));
  ok((await box()).at === listed.at, "…in the same place: nothing moves", [listed, await box()]);
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-version.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  await press(inDlg("Back"));
  await press(inRow(1, "Open"));
  ok(await seen(`${pre} === "the other one, newer on the host\\n"`), "…and the one between", await ev(pre));
  await press(inDlg("Back"));
  await ev(`(${inRow(2, "Download")}.click(), ${inRow(2, "Download")}.click(), true)`);
  const past = () => readdirSync(join(root, "state")).filter((f) => /^other \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.txt$/.test(f)).map((f) => readFileSync(join(root, "state", f), "utf8"));
  ok(await until(() => past()[0] === "the other one, saved\n"), "downloaded as it was, with when in its name", past());
  await sleep(500);
  const others = () => readdirSync(join(root, "state")).filter((f) => /^other \d/.test(f)).length;
  ok(others() === 1, "…once, though pressed twice", others());
  ok(readFileSync(join(home, "proj", "other.txt"), "utf8") === newest, "the file on the host is as it is");
  await press(inDlg("Close"));
  // (the site stops answering on the way: what was found stays, and it goes on from there, none listed twice)
  await ev(`(() => { const f = window.fetch0 = window.fetch; let n = 0; window.fetch = (u, o) => (/key=repo%2Fsnapshots/.test(String(u)) && ++n > 2 ? Promise.reject(new TypeError("Failed to fetch")) : f(u, o)); return true; })()`);
  await menu(row("other.txt")); await pick("Earlier versions…");
  ok(await seen(`/can't be read now/.test(${dlg}?.querySelector('.sb-hosts-msg')?.textContent ?? "") && !!${inDlg("Try again")}`), "the site doesn't answer any more: said, and Try again", await ev(`${dlg}?.textContent`));
  const sofar = await ev(`${vers}.length`);
  await ev(`(window.fetch = window.fetch0, true)`);
  await press(inDlg("Try again"));
  ok(await seen(`${vers}.length === 3 && /Nothing older is kept\\./.test(${dlg}.querySelector('.sb-hosts-msg').textContent) && !${inDlg("Try again")}`) && sofar < 3, "…which goes on from there", [sofar, await ev(`${dlg}?.textContent`)]);
  await press(inDlg("Close"));
  // (more of them than are looked for at a time)
  const missed = [];
  for (let i = 0; i < 19; i++) { const was = await copyNow(); writeFileSync(join(home, "proj", "other.txt"), `${"x".repeat(i + 1)}\n`); if (!(await until(async () => (await copyNow()) !== was, 20_000))) missed.push([i + 1, H.drive.status().state]); }
  ok(!missed.length, "nineteen changes, one right after the other: each is saved", missed);
  await menu(row("other.txt")); await pick("Earlier versions…");
  ok(await seen(`!!${inDlg("Look further back")} && ${vers}.length === 20`), "twenty at first, and Look further back", await ev(`${vers}.length`));
  await press(inDlg("Look further back"));
  ok(await seen(`${vers}.length === 22 && /Nothing older is kept\\./.test(${dlg}.textContent) && !${inDlg("Look further back")}`), "…which finds the rest", await ev(`${dlg}?.textContent`));
  await press(inDlg("Close"));
  // (what the site is asked for, held back from the `n`th on: let go one by one, or all. What reads the copy does one thing
  //  at a time, so what's pressed waits for the one it's at)
  const hold = (what, n) => ev(`(() => { const f = window.fetch0 = window.fetch, held = []; let k = 0; window.holds = held; window.next = () => { held.shift()?.(); return true; }; window.go = () => { window.fetch = f; k = -1e9; held.splice(0).forEach((r) => r()); return true; }; window.fetch = async (u, o) => { if (String(u).includes("key=repo%2F${what}") && ++k >= ${n}) await new Promise((r) => held.push(r)); return f(u, o); }; return true; })()`);
  const listed1 = "x".repeat(19) + "\n", isHeld = () => seen("window.holds.length === 1");
  await hold("snapshots", 4);
  await menu(row("other.txt")); await pick("Earlier versions…");
  await isHeld(); await seen(`${vers}.length > 1`);
  await press(inRow(0, "Open")); await ev("next()");
  ok(await seen(`${pre} === ${JSON.stringify(listed1)}`) && await isHeld(), "one opened while the others are still looked for", await ev(pre));
  await press(inDlg("Back"));
  ok(await ev(`${vers}.length < 20 && !${inDlg("Look further back")} && /Looking/.test(${dlg}.textContent)`), "…and back: still looking, and not to be asked for twice", await ev(`${dlg}?.textContent`));
  await press(inRow(0, "Open")); await ev("next()");
  await seen(`${pre} === ${JSON.stringify(listed1)}`);
  await ev("go()"); await seen(`${dlg}.querySelectorAll('.sb-versions[hidden] .row').length === 20`); await sleep(300);
  ok((await ev(pre)) === listed1, "the last one found: what's open stays open", await ev(`${dlg}?.textContent`));
  await press(inDlg("Back"));
  ok(await ev(`${vers}.length === 20 && !!${inDlg("Look further back")}`), "…and all of them are in the list", await ev(`${dlg}?.textContent`));
  await press(inDlg("Close"));
  await hold("snapshots", 3);
  await menu(row("other.txt")); await pick("Earlier versions…");
  await isHeld();
  await press(inDlg("Close"));
  requests = [];
  await ev("go()"); await sleep(700);
  ok(requests.filter((u) => /key=repo%2Fsnapshots/.test(u)).length <= 1, "closed while it looks: nothing more is asked for", requests);
  await menu(row("other.txt")); await pick("Earlier versions…");
  await seen(`!!${inDlg("Look further back")}`);
  await hold("data", 1);
  await press(inRow(9, "Download"));
  if (await isHeld()) {
    await press(inDlg("Close"));
    await ev("go()"); await sleep(700);
    ok(others() === 1, "closed before it was read: not downloaded any more", others());
  } else ok(false, "(its bytes are asked for once it's pressed)");
  writeFileSync(join(home, "proj", "other.txt"), newest);
  ok(await versionsOf("notes.txt", 1), "a file that never changed: one, and that no other is kept", await ev(`${dlg}?.textContent`));
  await press(inDlg("Close"));
  writeFileSync(join(home, "outside.txt"), "not in the saved folder\n");
  ok(await seen(`!!${row("outside.txt")}`) && !(await menu(row("outside.txt"))).includes("Earlier versions…") && !(await menu(row("proj"))).includes("Earlier versions…"), "a file outside the saved folder, or a folder: not offered");

  // ---- the site names another account while something of Files is open, and is asked once more (page/signed-out.ts): till
  //      that is answered nothing of the copy is shown or deleted, whatever was open and is pressed then
  const doubt = async () => {
    await ev(`(() => { const f = window.fetch; let k = 0, go; const held = new Promise((r) => { go = r; }); window.settle = () => { window.fetch = f; go(); return true; }; window.fetch = async (u, o) => { if (!String(u).startsWith("/api/share/me")) return f(u, o); if (!k++) return Response.json({ account_id: "somebody-else", name: "Ben", email: "ben@example.org", usage: 0, limits: null }); await held; return f(u, o); }; return true; })()`);
    await sleep(5100); await ev(`(window.dispatchEvent(new Event("focus")), true)`);
    return seen(`/Checking who is signed in here/.test(document.querySelector("#signed-out")?.innerText ?? "")`);
  };
  const settled = async () => { await ev("settle()"); return seen(`!document.querySelector("#signed-out") && !!${row("other.txt")} && /saved in Cloud/.test((${place})?.textContent ?? "")`, 40_000); };
  const keepItems = () => ev(`(window.items = [...document.querySelectorAll('.ft-menu button')], items.length)`), pressKept = (label) => ev(`(items.find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click(), true)`);
  const oldWords = "the other one, saved", gone = `!document.querySelector('.ft-menu')`, deleted = () => requests.filter((u) => /hosts\/(delete|off)/.test(u)).length;
  await menu(row("other.txt")); await keepItems();
  let checks = await doubt(), closed = await ev(gone);
  ok(checks && closed, "a file's menu open as the site names another account: closed with everything else", [checks, closed]);
  await pressKept("Earlier versions…"); await sleep(1500);
  const opened = await ev(`!!${dlg}`);
  if (opened) { await seen(`${vers}.length > 0`, 5000); await ev(`(${vers}.at(-1)?.querySelector('button')?.click(), true)`); await sleep(1500); }
  ok(!opened && !(await ev(`document.body.innerText + [...document.querySelectorAll("pre")].map((p) => p.textContent).join(" ")`)).includes(oldWords), "…its Earlier versions, pressed then, show nothing", await ev(`${dlg}?.textContent`));
  await ev(`(${dlg}?.close(), true)`);
  ok(await settled(), "…it's the person after all: Files is back", await line());
  ok(await versionsOf("notes.txt", 1), "…and the earlier versions of a file too", await ev(`${dlg}?.textContent`));
  await press(inDlg("Close"));
  requests = [];
  await menu(place); await keepItems();
  checks = await doubt(); closed = await ev(gone);
  await pressKept("Saved in Cloud…"); await sleep(500);
  const saw = await ev(`!!${dlg}`);
  if (saw) { await press(inDlg("Delete the copy")); await press(inDlg("Delete it")); await sleep(1500); }
  ok(checks && closed && !saw && !deleted() && (await drives()) === 1 && H.drive.status().on, "a host's menu open as it does: Saved in Cloud, pressed then, opens nothing, and the copy stays", [checks, closed, saw, deleted(), await drives(), H.drive.status().on]);
  await ev(`(${dlg}?.close(), true)`);
  await settled();
  await menu(place); await pick("Saved in Cloud…"); await seen(`!!${inDlg("Delete the copy")}`);
  await press(inDlg("Delete the copy"));
  await seen(`!!${inDlg("Delete it")}`);
  await ev(`(window.items = [...${dlg}.querySelectorAll('button')], true)`);
  checks = await doubt(); closed = !(await ev(`!!${dlg}`));
  await pressKept("Delete it"); await sleep(1500);
  ok(checks && closed && !deleted() && (await drives()) === 1 && H.drive.status().on, "the dialog open, its last question asked: closed, and Delete it, pressed as it goes, deletes nothing", [checks, closed, deleted(), await drives(), H.drive.status().on]);
  ok(await settled(), "…and all of it is back", await line());

  // ---- paused, and turned off
  {
    // (a folder outside the home folder that stopped being saved, as its host would say it: what to leave out is asked of
    //  that one, as it's saved)
    const D = H.drive, was = [D.status, D.look], skip = Array.from({ length: 99 }, (_, i) => `n${i}`), full = [{ path: "raw/in", files: 350_000 }], asked = [];
    const names = [{ path: "raw/in", why: "full" }, ...Array.from({ length: 19 }, (_, i) => ({ path: `link${i}`, why: "other" }))];
    let rules = skip;
    D.status = () => ({ ...was[0].call(D), state: "stopped", why: "many", full, folder: "/srv/data", git: true, skip: rules });
    D.look = async (o) => { asked.push([o.folder, o.git, o.skip.length]); return { ...crowd, folder: o.folder, files: 900, full, leave: o.skip.length < 100 ? [{ rule: "/raw in/", files: 350_000 }] : [], left: { ...crowd.left, other: 19, full: 1, fullFiles: 350_000, names } }; };
    const say = () => { H.transport.notify("drive.changed", D.status()); return seen(`/too many files right in raw\\/in \\(350,000\\)/.test((${place})?.textContent ?? "")`); };
    const named = await say();
    await menu(place); await pick("Saved in Cloud…"); await seen(`!!${inDlg("Leave some out…")}`);
    await press(inDlg("Leave some out…"));
    ok(named && await seen(`!!${inDlg("Leave it out")}`) && JSON.stringify(asked) === '[["/srv/data",true,99]]' && (await ev(`${dlg}.querySelector('select').selectedOptions[0].textContent`)) === "/srv/data", "a folder outside the home folder with too many files by now: that one is counted, as it's saved, not the home folder", [named, asked, await words()]);
    ok((await words()) === "900 files, 1.12 GB. Too many files right in raw/in (350,000). The rest fits without: | raw in: 350,000 files Leave it out | true" && (await ev(`[...${dlg}.querySelectorAll('.sb-drive-left div')].map((x) => x.textContent)[0]`)) === "raw/in" && (await ev(`${dlg}.querySelectorAll('.sb-drive-left div').length`)) === 20, "…the folder is named, first among what's left out, and what to leave out", await words());
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-full.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    const choose = (v) => ev(`(() => { const p = ${dlg}.querySelector('select'); p.value = ${JSON.stringify(v)}; p.dispatchEvent(new Event("change")); return p.value; })()`);
    await choose("/"); await until(() => asked.length === 2); await choose("//srv/data"); await until(() => asked.length === 3);
    ok(asked[1][0] === home && asked[1][2] === 0 && JSON.stringify(asked[2]) === '["/srv/data",true,99]', "another one, and that one again: as it's saved", asked);
    await press(inDlg("Leave it out"));
    ok(await seen(`/100 names and folders are left out already, and that's the most: choose a smaller folder\\./.test(${dlg}.querySelector('.sb-drive-size').textContent) && !${inDlg("Leave it out")}`) && asked.at(-1)[2] === 100, "with the list of what's left out full: that's said, and no button that can't work", await words());
    await press(inDlg("Cancel"));
    [D.status, D.look] = was; H.transport.notify("drive.changed", D.status());
    await seen(`/saved in Cloud/.test((${place})?.textContent ?? "") && !/not saved/.test((${place})?.textContent ?? "")`);
  }
  {
    // (the account's room, and its plan ended: as the site and the host would say it)
    const D = H.drive, was = D.status, GB = 1e9, room = { max: 5 * GB, used: 3 * GB, parts: { files: GB, computers: 2 * GB, links: 0 } };
    const says = (r) => ev(`(() => { window.fetch1 ??= fetch; const add = ${JSON.stringify(r)}; window.fetch = async (u, o) => { const a = await fetch1(u, o); if (!String(u?.url ?? u).endsWith("/api/drive/v1/hosts") || (o?.method ?? "GET") !== "GET" || !a.ok) return a; const v = await a.json(); return Response.json({ ...v, room: add, hosts: v.hosts.map((h) => ({ ...h, bytes: ${GB} })) }); }; return true; })()`);
    const at = (sel) => `(${dlg}?.querySelector(${JSON.stringify(sel)})?.textContent ?? "")`, tell = (more) => { D.status = () => ({ ...was.call(D), ...more }); H.transport.notify("drive.changed", D.status()); };
    ok(!(await ev(`!!document.querySelector(".sb-drive-room, .sb-drive-reading")`)), "a site that says nothing of the room: nothing is said of it");
    await says({ ...room, max: 256 * 2 ** 20, reading_only: true });
    tell({ state: "stopped", why: "reading" });
    const stopped = await seen(`/^.*saved in Cloud .*, nothing new since: your account has no plan now/.test((${place})?.textContent ?? "")`), its = await line();
    await menu(place); await pick("Saved in Cloud…");
    const plain = await seen(`${at(".sb-drive-reading")} === "Your account has no plan now, so nothing new is saved. You can still open the saved copy, restore it or delete it. What changes on lab box stays there, and is saved by itself once you have a plan again."`);
    ok(stopped && plain && await ev(`!!${inDlg("Restore…")} && !${inDlg("Restore…")}.disabled && !!${inDlg("Delete the copy")}`), "no plan now: the host's line and the dialog say so, and that the copy stays, to be restored or deleted", [its, await ev(at(".sb-drive-reading"))]);
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-reading.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await press(inDlg("Another folder…"));
    ok(await seen(`/no plan now, so nothing new is saved/.test(${at(".sb-drive-size")})`) && await ev(`${inDlg("Save in Cloud")}.disabled`), "…another folder is counted, and can't be saved", await ev(at(".sb-drive-size")));
    await press(inDlg("Cancel"));
    // (an older host says only that it has no access just now)
    tell({ state: "offline", why: undefined });
    ok(await seen(`/nothing new since: your account has no plan now/.test((${place})?.textContent ?? "")`), "a host that doesn't know why: the page says it", await line());
    // (a save that ran out of room in the middle; there's a plan again, which the page asks the site for once the host says so)
    await says(room);
    tell({ state: "stopped", why: "reading" });
    await seen(`/no plan now/.test((${place})?.textContent ?? "")`);
    tell({ state: "stopped", why: "full", whose: "account", mixed: true });
    ok(await seen(`/not finished in Cloud: Cloud is full/.test((${place})?.textContent ?? "")`), "a save cut short for want of room: not finished, never saved", await line());
    tell({ state: "stopped", why: "full", whose: "computer" });
    ok(await seen(`/not saved in Cloud: it has reached the most you set for its computer/.test((${place})?.textContent ?? "")`), "the person's own limit for this computer: that's said, not that Cloud is full", await line());
    const left = { ...crowd.left, folders: 3, git: 2, full: 0, fullFiles: 0, names: [] };
    tell({ state: "offline", mixed: true, saved: { ...was.call(D).saved, left } });
    ok(await seen(`/not finished in Cloud yet: trying again/.test((${place})?.textContent ?? "")`), "…offline in the middle of one, the same", await line());
    await menu(place); await pick("Saved in Cloud…");
    ok(await seen(`/some files in it are new, and others are still from before/.test(${at(".sb-drive-mixed")})`) && (await ev(at(".sb-drive-left"))) === "Left out: 2 .git folders, 1 folder a program makes again or you left out.", "the dialog says what that means; and .git folders left out are named as such", await ev(`${dlg}?.textContent`));
    await press(inDlg("Close"));
    // (files deleted by hand, and what isn't in the copy)
    const answers = [], answer = D.answer, away = { n: 77, asks: { files: 20, bytes: 1.2e9, folders: [{ path: "big", files: 20, bytes: 1.2e9 }] } };
    D.answer = (a) => { answers.push(a); return D.status(); };
    const large = { ...left, big: 60, bigBytes: 9e9, bigs: [{ path: "films/<b>one</b>.mov", size: 5e9 }, { path: "two.iso", size: 2e8 }], out: [{ why: "git", n: 1, paths: [".git"] }, { why: "rule", n: 70, paths: ["a.tmp", "b.tmp"] }] };
    tell({ state: "saved", away, saved: { ...was.call(D).saved, left: large } });
    ok(await seen(`/saved in Cloud .*, but 20 files are gone from the folder \\(without 60 files over 64 MB\\)/.test((${place})?.textContent ?? "")`), "much deleted by hand: the host's line says so, and that large files aren't in the copy", await line());
    await menu(place); await pick("Saved in Cloud…");
    ok(await seen(`${at(".sb-drive-gone")} === "20 files (1.12 GB) in big/ are no longer in this folder. Your saved copy still has them."`), "the dialog says what's gone, and that the copy has it", await ev(at(".sb-drive-gone")));
    ok(await ev(`${at(".sb-drive-big summary")} === "60 files aren't in the copy: too large (over 64 MB each), 8.38 GB in all." && ${at(".sb-drive-big")}.includes("films/<b>one</b>.mov, 4.66 GB") && ${at(".sb-drive-big")}.endsWith("and 58 more")`), "files too large to be saved: a line of their own, by name and size", await ev(at(".sb-drive-big")));
    ok(await ev(`${at(".sb-drive-left summary")} === "Not in the copy: 1 .git folder, 70 files and folders you left out." && ${at(".sb-drive-left")}.endsWith("a.tmpb.tmpand 68 more")`), "all else that's left out: by reason and by name", await ev(at(".sb-drive-left")));
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-gone.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await press(inDlg("Remove them from the copy"));
    const sure = "Remove: only its earlier versions have them then";
    ok(await ev(`!!${inDlg(sure)}`) && !answers.length, "Remove them: asked again first", answers);
    await ev(`(${inDlg(sure)}.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 })), true)`); await new Promise((r) => setTimeout(r, 100));
    ok(!answers.length && (await ev(`!!${inDlg(sure)}`)), "…and a double click is one press, not both", answers);
    await press(inDlg(sure)); await until(() => answers.length === 1);
    await press(inDlg("Keep them in Cloud")); await until(() => answers.length === 2);
    ok(JSON.stringify(answers) === JSON.stringify([{ keep: false, n: 77 }, { keep: true, n: 77 }]), "either word reaches the host, with the question's number", answers);
    tell({ state: "saved", away: { ...away, asks: { ...away.asks, empty: 20 } } });
    ok(await seen(`${at(".sb-drive-gone")} === "20 files (1.12 GB) in big/ are empty now. Your saved copy still has what was in them."`) && await seen(`/but 20 files are empty now/.test((${place})?.textContent ?? "")`), "files that became empty: the dialog and the host's line say so", [await ev(at(".sb-drive-gone")), await line()]);
    tell({ state: "saved", away: { ...away, answered: true } });
    ok(await seen(`/What you chose is done with the next save\\.$/.test(${at(".sb-drive-gone")})`) && !(await ev(`!!${inDlg("Keep them in Cloud")}`)), "answered: said, and not asked again");
    tell({ state: "saved", away: { kept: away.asks } });
    ok(await seen(`${at(".sb-drive-kept")} === "Only in Cloud, as you chose: 20 files (1.12 GB) in big/. Restore brings them back."`) && await seen(`!/gone from the folder/.test((${place})?.textContent ?? "gone from the folder")`), "kept in Cloud: said, with the way back, and the line in Files asks no more", [await ev(at(".sb-drive-kept")), await line()]);
    await press(inDlg("Restore…"));
    ok(await seen(`${dlg}?.querySelector("input")?.value === "~/proj"`), "…and Restore goes into the folder itself", await ev(`${dlg}?.querySelector("input")?.value`));
    await press(inDlg("Cancel")); await press(inDlg("Close"));
    D.answer = answer;
    D.status = was; H.transport.notify("drive.changed", D.status());
    await seen(`/saved in Cloud/.test((${place})?.textContent ?? "") && !/no plan/.test((${place})?.textContent ?? "")`);
    await menu(place); await pick("Saved in Cloud…");
    ok(await seen(`${at(".sb-drive-room")} === "3 GB of your 5 GB in Cloud are used: My files 1 GB, computers' folders 2 GB, shared links 0 B. This copy takes 1 GB."`) && !(await ev(`!!${dlg}.querySelector(".sb-drive-reading")`)), "a plan again: how much of the room is used, by what, and by this copy", await ev(`${dlg}?.textContent`));
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-room.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await says({ max: 5 * GB });
    await press(inDlg("Close")); await menu(place); await pick("Saved in Cloud…");
    ok(await seen(`/^Your room in Cloud is 5 GB\\. How much of it is used isn't known right now\\./.test(${at(".sb-drive-room")})`), "how much is used isn't known: said, and no number in its place", await ev(at(".sb-drive-room")));
    await press(inDlg("Close"));
    await ev(`(window.fetch = fetch1, true)`);
  }
  await menu(place);
  await pick("Saved in Cloud…");
  await press(inDlg("Pause"));
  ok(await seen(`/saving in Cloud paused/.test(${dlg}?.textContent ?? "") && !!${inDlg("Go on")}`) && H.drive.status().state === "paused", "paused from the dialog");
  await press(inDlg("Turn off"));
  ok(await seen(`/off\\. The copy stays, read only/.test(${dlg}?.textContent ?? "")`) && H.drive.status().on === false && (await drives()) === 1, "turned off: the copy stays, and the dialog says so", await ev(`${dlg}?.textContent`));

  // ---- turned on again, and something doesn't answer: the copy is never deleted for that
  const had = objects(), turnOn = H.drive.turnOn.bind(H.drive), posts = () => requests.filter((u) => /\/hosts(\/|$)/.test(u)).length;
  const isOn = () => ev(`fetch("/api/drive/v1/hosts").then((r) => r.json()).then((x) => x.hosts[0]?.on)`);
  const again = async () => { await press(`[...${dlg}.querySelectorAll('button')].find((b) => /^(Turn on…|Another folder…)$/.test(b.textContent))`); await seen(`[...(${dlg}?.querySelectorAll('option') ?? [])].some((o) => o.value === "/proj")`); await ev(`(() => { const s = ${dlg}.querySelector('select'); s.value = "/proj"; s.onchange(); return true; })()`); await seen(`!!${inDlg("Save in Cloud")} && !${inDlg("Save in Cloud")}.disabled`); };
  const msg = `(${dlg}?.querySelector('.sb-hosts-msg')?.textContent ?? "")`;
  let asked = 0;
  H.drive.turnOn = async () => { asked++; throw new Error("not now"); };
  await again();
  // (the page's question fails once, or the answer isn't one)
  for (const [what, answer] of [["503", `new Response("{}", { status: 503 })`], ["another program's page", `new Response("<html>", { status: 200 })`], ["no answer", `null`]]) {
    await ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { if (!o?.method && String(u).endsWith("/drive/v1/hosts")) { window.fetch = f; const r = ${answer}; if (!r) throw new TypeError("no answer"); return r; } return f(u, o); }; return true; })()`);
    await press(inDlg("Save in Cloud"));
    ok(await seen(`${msg}.includes("The site didn't answer") && !${inDlg("Save in Cloud")}.disabled`) && asked === 0 && (await drives()) === 1 && (await isOn()) === false && objects() === had, `what the site has isn't known (${what}): said, and nothing is asked of either`, await ev(msg));
  }
  await press(inDlg("Save in Cloud"));
  ok(await until(async () => asked === 1 && (await ev(msg)) !== "" && (await isOn()) === false) && (await drives()) === 1 && objects() === had, "the host refuses: its access ends again, the copy is there", [asked, await ev(msg), await drives(), objects()]);
  // (the host slower than most answers)
  H.drive.turnOn = async (o) => { await sleep(17_000); return turnOn(o); };
  await press(inDlg("Save in Cloud"));
  ok(await seen(`/~\\/proj: saved in Cloud just now/.test(${dlg}?.textContent ?? "")`, 40_000) && (await drives()) === 1 && (await isOn()) === true && H.drive.status().state !== "stopped", "the host answers late: on, and nothing was ended meanwhile", [await ev(`${dlg}?.textContent`), await drives(), await isOn(), H.drive.status()]);
  // (on, and another one chosen: the site refuses, then the host does. What was on goes on, and that's said)
  await again();
  for (const [what, why, refuse] of [["site", "not for now", () => ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { if (o?.method === "POST" && String(u).endsWith("/drive/v1/hosts")) { window.fetch = f; return new Response('{"error":"not for now"}', { status: 403 }); } return f(u, o); }; return true; })()`)], ["host", "the operation failed", () => { H.drive.turnOn = async () => { throw new Error("no"); }; }]]) {
    await refuse();
    await press(inDlg("Save in Cloud"));
    ok(await seen(`${msg} === "Nothing was changed: ~/proj is still being saved. ${why}."`) && (await isOn()) === true && "creds" in (await H.drive.creds()), `the ${what} refuses another choice: what was on goes on, and the dialog says so`, [await ev(msg), await isOn()]);
  }
  await ev(`(${dlg}?.close(), true)`);
  await menu(place); await pick("Saved in Cloud…");
  // (it did it, and the answer never came)
  H.drive.turnOn = async (o) => { await turnOn(o); stop(); return new Promise(() => {}); };
  await again();
  await press(inDlg("Save in Cloud"));
  ok(await until(async () => /didn't answer|isn't connected/.test(await ev(`${dlg}?.textContent ?? ""`)) || /read only/.test(await ev(`${dlg}?.textContent ?? ""`))) && (await drives()) === 1 && (await isOn()) === true && objects() >= had, "the connection goes as the host does it: its access and the copy stay", [await ev(`${dlg}?.textContent`), await isOn()]);
  await ev(`(${dlg}?.close(), true)`);
  start();
  ok(await seen(`/saved in Cloud/.test((${place})?.textContent ?? "")`, 40_000) && H.drive.status().state !== "stopped", "…and the host goes on saving once it's back", [await line(), H.drive.status()]);
  await menu(place); await pick("Saved in Cloud…");
  // (off, while the site doesn't say: the host is off all the same, and it's said)
  await ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { if (String(u).endsWith("/drive/v1/hosts/off")) { window.fetch = f; return new Response("{}", { status: 503 }); } return f(u, o); }; return true; })()`);
  await press(inDlg("Turn off"));
  ok(await seen(`${msg}.includes("The site didn't answer") && !!${inDlg("Turn off")}`) && H.drive.status().on === false, "turned off while the site doesn't answer: the host stops, and it's said", await ev(`${dlg}?.textContent`));
  await press(inDlg("Turn off"));
  ok(await until(async () => (await isOn()) === false) && (await seen(`/off\\. The copy stays, read only/.test(${dlg}?.textContent ?? "")`)), "…and once more: the site too");

  // ---- the copy put back, beside the folder
  await press(inDlg("Restore…"));
  ok(await seen(`${dlg}?.querySelector('input')?.value === "~/proj restored" && !${inDlg("Restore")}.disabled`), "Restore: beside the folder itself, on this host, unless the person says otherwise", await ev(`${dlg}?.innerHTML`));
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-restore.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  lost = "all";
  await press(inDlg("Restore"));
  ok(await seen(`(${dlg}?.textContent ?? "").includes("lab box can't reach this site at ${origin}, so it can't restore from there.")`) && !H.drive.status().restore, "Restore on a host that can't reach this site: said, and nothing begun", await ev(`${dlg}?.textContent`));
  lost = "";
  await press(inDlg("Restore"));
  ok(await seen(`/Restored to ~\\/proj restored: 4 files\\./.test(${dlg}?.textContent ?? "")`), "restored, and the dialog says so", await ev(`${dlg}?.textContent`));
  ok(readFileSync(join(home, "proj restored", "notes.txt"), "utf8") === `${SECRET}\n` && readFileSync(join(home, "proj restored", "sub", "deep.txt"), "utf8") === "deep down\n" && readFileSync(join(home, "proj", "other.txt"), "utf8") === newest, "the files are there, and the folder itself is as it was");
  {
    // (a copy that an older program saved: once it's back, what it didn't keep is said, and what was made again)
    const is = H.drive.status(), done = { files: 4, bytes: 20, had: 0, kept: 0, missing: 0, names: [], settings: 0 }, words = () => ev(`${dlg}?.querySelector('.sb-drive-back')?.textContent`), whole = await words();
    const told = async (more) => { const t = setInterval(() => H.transport.notify("drive.changed", { ...is, restore: { folder: join(home, "proj restored"), state: "done", done: { ...done, ...more } } }), 100); await until(async () => (await words()) !== whole); const w = await words(); clearInterval(t); H.transport.notify("drive.changed", is); await until(async () => (await words()) === whole); return w; };
    const all = [whole, await told({ bare: true }), await told({ bare: true, mended: 2 }), await told({ bare: true, partial: 1, part: "lost/.git" }), await told({ mended: 1 }), await told({ unfinished: true, partial: 1, part: "lost/.git" })], says = " This copy may have been saved without its empty folders.";
    ok(all.join("|") === [whole, whole + says, `${whole + says} Those a repository needs were made again, in 2 repositories.`, `${whole + says} 1 repository not complete in the copy, left as saved, the first: lost/.git.`, `${whole} Empty folders that a repository needs were made again, in 1 repository.`, `${whole} The last save of this copy wasn't finished: files may be missing. 1 repository not complete in the copy, left as saved, the first: lost/.git.`].join("|") && !whole.includes("empty"), "a copy without its empty folders: said once it's back, with what was made again and what isn't complete; of one that has them nothing is said", all);
  }
  // (the folder's own copy not whole there: nothing of it is saved till it is, or till the person says to leave the rest out)
  const saveNow = H.drive.saveNow.bind(H.drive), was = H.drive.status(), saves = [];
  H.drive.saveNow = (emptied) => { saves.push(emptied); return H.drive.status(); };
  const held = setInterval(() => H.transport.notify("drive.changed", { ...was, on: true, state: "stopped", why: "restore", restore: { folder: join(home, "proj"), state: "done", done: { files: 2, bytes: 20, had: 0, kept: 1, missing: 1, names: ["sub/deep.txt"] } } }), 100);
  const asIs = "Save it as it is", rest = "Leave the rest out of the copy";
  ok(await seen(`/not saved in Cloud: the rest of its copy isn't back in the folder yet/.test(${dlg}?.textContent ?? "") && /1 file not restored, the first: sub\\/deep\\.txt\\. 1 of them can't be written there\\.$/.test(${dlg}.querySelector('.sb-drive-back').textContent) && !!${inDlg(asIs)} && !${inDlg("Save now")}`), "its own folder, not whole again: that's said, and what to do", await ev(`${dlg}?.textContent`));
  await press(inDlg(asIs));
  ok(await ev(`!!${inDlg(rest)}`) && saves.length === 0, "…saving it as it is asks again first");
  await press(inDlg(rest));
  ok(await until(() => saves.length === 1) && saves[0] === true, "…and then says so to the host", saves);
  await seen(`!!${inDlg(asIs)}`);
  await press(inDlg("Restore…"));
  ok(await seen(`${dlg}?.querySelector('input')?.value === "~/proj"`), "…and Restore goes on in that folder", await ev(`${dlg}?.querySelector('input')?.value`));
  clearInterval(held);
  H.drive.saveNow = saveNow;
  await press(inDlg("Cancel"));
  stop();
  ok(await seen(`/offline · read only copy/.test((${place})?.textContent ?? "")`), "…and still opens while the host is off", await line());
  await press(inDlg("Delete the copy"));
  ok((await drives()) === 1 && (await ev(`!!${inDlg("Delete it")}`)), "Delete the copy asks again before it does");
  await press(`${dlg}.querySelector('.row button:last-child')`);

  // ---- a picture open from the host, whose saved copy is an older one
  {
    const png = (w) => { const part = (t, b) => { const x = Buffer.concat([Buffer.from(t), b]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(b.length); c.writeUInt32BE(crc32(x) >>> 0); return Buffer.concat([n, x, c]); }, h = Buffer.alloc(13); h.writeUInt32BE(w, 0); h.writeUInt32BE(8, 4); h[8] = 8; return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", h), part("IDAT", deflateSync(Buffer.from(Array.from({ length: (w + 1) * 8 }, (_, i) => (i % (w + 1) ? 90 : 0))))), part("IEND", Buffer.alloc(0))]); };
    const width = `document.querySelector('#artifacts .host-file img')?.naturalWidth`, says = `(document.querySelector('#artifacts .place-head .saved')?.textContent ?? "")`;
    start();
    writeFileSync(join(home, "proj", "pic.png"), png(10)); writeFileSync(join(home, "proj", "still.png"), png(30));
    const board = (name) => writeFileSync(join(home, "proj", "plan.board.json"), JSON.stringify({ format: "sagebrush-board", version: 1, title: name, nodes: [{ id: "a", title: name, text: name }] }));
    board("as saved");
    await seen(`!/offline/.test((${place})?.textContent ?? "")`, 40_000);
    await unfold(place); await seen(`!!${row("proj")}`);
    const t0 = Date.now();
    await menu(row("proj")); await pick("Saved in Cloud…"); await seen(`!!${inDlg("Save in Cloud")} && !${inDlg("Save in Cloud")}.disabled`);
    await press(inDlg("Save in Cloud")); await seen(`/saved in Cloud just now/.test(${dlg}?.textContent ?? "")`, 40_000); await press(inDlg("Close"));
    await until(() => { const x = H.drive.status(); return x.state === "saved" && x.saved.time > t0; }, 40_000);
    H.drive.set({ paused: true });
    writeFileSync(join(home, "proj", "pic.png"), png(20)); board("newer on the host");
    await unfold(row("proj"));
    await seen(`!!${row("pic.png")}`); await press(row("pic.png"));
    ok(await seen(`${width} === 20 && /read only/.test(${says})`), "(a picture open from the host, newer than its copy)", [await ev(width), await ev(says)]);
    stop();
    await seen(`/offline · read only copy/.test((${place})?.textContent ?? "")`);
    ok(await seen(`/Read only · lab box isn't connected/.test(${says})`) && (await sleep(1500), (await ev(width)) === 20), "the host off: it stays the host's, never the copy's older one, and says that the host isn't connected", [await ev(width), await ev(says)]);
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "drive-picture-off.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    await press(row("still.png"));
    ok(await seen(`${width} === 30 && /read only · saved copy/.test(${says})`), "one opened now: from the copy, and said to be", [await ev(width), await ev(says)]);
    start();
    ok(await seen(`${width} === 30 && /read only/.test(${says}) && !/copy|connected/.test(${says})`, 40_000), "the host back, the same picture there: not said to be the copy any more", await ev(says));
    // (a board, which is edited in its place: the same)
    await press(row("plan.board.json"));
    const first = await seen(`!!document.querySelector('#artifacts iframe.board-frame') && ${says} === "Saved"`);
    stop();
    ok(first && await seen(`/^Not connected/.test(${says})`) && (await sleep(1000), /^Not connected/.test(await ev(says))), "a board open from the host: it stays the host's while that's off", await ev(says));
    start();
    ok(await seen(`${says} === "Saved"`, 40_000), "…and is its file again after", await ev(says));
    // (the site has no place for hosts' folders any more, while this host's is saved)
    H.drive.set({ paused: false });
    ok(await seen(`/saved in Cloud/.test((${place})?.textContent ?? "")`, 40_000), "(its line, and a file's versions, while the site has a place for it)", await line());
    const no = (await send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const f = window.fetch; window.fetch = (u, o) => (String(u?.url ?? u).includes("/api/drive/v1/") ? Promise.resolve(new Response('{"error":"not found"}', { status: 404, headers: { "content-type": "application/json" } })) : f(u, o)); }` })).identifier;
    await go(`${origin}/agents/?speed=20`);
    await seen(`!!(${place}) && !/offline|connecting/i.test((${place}).textContent)`, 40_000);
    await unfold(place); await seen(`!!${row("proj")}`); await unfold(row("proj")); await seen(`!!${row("notes.txt")}`); await sleep(1500);
    const said = [await line(), ...(await menu(row("notes.txt"))), ...(await menu(row("proj")))];
    ok(said.length > 5 && H.drive.status().on && said.every((x) => !/Cloud|Earlier versions/.test(x)), "a site without this: nothing of it is shown, also while the host has a saved folder", said);
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: no });
    await go(`${origin}/agents/?speed=20`);
    await seen(`/saved in Cloud/.test((${place})?.textContent ?? "")`, 40_000);
    await ev(`fetch("/api/drive/v1/hosts/off", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ host: ${JSON.stringify(id)} }) }).then((r) => r.status)`);
    H.drive.off();
    rmSync(join(home, "proj", "pic.png")); rmSync(join(home, "proj", "still.png")); rmSync(join(home, "proj", "plan.board.json"));
    stop();
    await seen(`/offline · read only copy/.test((${place})?.textContent ?? "")`);
  }

  // (the list of computers can't be read: that isn't a list with none)
  await ev(`(() => { const k = "sb-hosts-v1", v = localStorage.getItem(k); localStorage.setItem(k, "{"); window.dispatchEvent(new Event("sb-hosts-changed")); return new Promise((r) => setTimeout(() => { localStorage.setItem(k, v); window.dispatchEvent(new Event("sb-hosts-changed")); r(true); }, 700)); })()`);
  // (what's in it: an empty one is made by whoever looks)
  const count = () => ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-host-copies-v1"); r.onerror = () => done(-1); r.onsuccess = () => { const db = r.result, end = (n) => { db.close(); done(n); }; if (!db.objectStoreNames.contains("rows")) return end(0); const q = db.transaction("rows").objectStore("rows").count(); q.onsuccess = () => end(q.result); q.onerror = () => end(-1); }; })`);
  const rows = await count();
  ok(rows === 1, "the list of hosts unreadable for a moment: what opens their copies stays", rows);

  // ---- it isn't certain who is signed in, or nobody is: the copy is out of sight, isn't asked for, and what opens it stays
  for (const [it, says] of [["it isn't certain who is signed in", [[200, { account_id: "somebody-else", name: "Ada", email: "ada@example.com", usage: 0, limits: null }], null]], ["nobody is signed in", [[401, { error: "sign in first" }]]]]) {
    // (signed out, the page loads itself again: for a moment it has no body)
    const notice = `!!document.getElementById("signed-out")`, text = `((document.body?.innerText ?? "") + [...document.querySelectorAll("textarea, dialog")].map((e) => e.value ?? e.textContent).join())`, look = async () => { await sleep(5100); await ev(`(window.dispatchEvent(new Event("focus")), true)`); };
    const opened = async () => { await seen(`/read only copy/.test((${place})?.textContent ?? "")`, 40_000); await unfold(place); await seen(`!!${row("proj")}`); await unfold(row("proj")); await seen(`!!${row("notes.txt")}`); await press(row("notes.txt")); return seen(`(${art}).includes(${JSON.stringify(SECRET)}) || ${text}.includes(${JSON.stringify(SECRET)})`); };
    ok(await opened() && await versionsOf("notes.txt", 1), "(a file open from the copy, and its versions)", await ev(text));
    who = says; await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
    await look();
    const gone = `${notice} && !/notes\\.txt|lab box/.test(${text}) && !${text}.includes(${JSON.stringify(SECRET)}) && !document.querySelector("dialog.sb-drive-dlg")`;
    ok(await seen(gone), `${it}: the file, its versions and its host are out of sight`, await ev(text));
    await sleep(500); requests = [];
    await go(`${origin}/agents/?speed=20`); await sleep(1500);
    ok(await seen(gone, 3000) && !requests.some((u) => u.includes("/api/drive/")), "…also in a page loaded then, which asks the site for nothing of it", [await ev(text), requests.filter((u) => u.includes("/api/drive/"))]);
    ok((await count()) === 1, "…and what opens the copy is still here", await count());
    await send("Fetch.disable"); await look();
    ok(await seen(`!${notice}`) && await opened(), "the same person after all: the copy opens again", await line());
  }

  // ---- signed out: nothing here opens the copy
  ok(dbs.includes("sagebrush-host-copies-v1") , "(what opens the copy is kept in this browser)", dbs);
  exceptions = exceptions.filter((x) => !/ResizeObserver/.test(x));
  ok(exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));
  await go(`${origin}/agents/?speed=20`);
  await seen(`/offline · read only copy/.test((${place})?.textContent ?? "")`);
  // (the dialog of a file's versions, when the hosts are forgotten here: gone, with what it shows)
  await unfold(place);
  await seen(`!!${row("proj")}`);
  await unfold(row("proj"));
  await seen(`!!${row("notes.txt")}`);
  await versionsOf("notes.txt", 1);
  await ev(`(window.dispatchEvent(new Event("sb-hosts-forgotten")), true)`);
  ok(await seen(`!document.querySelector('dialog.sb-drive-dlg')`), "a file's versions open as the hosts are forgotten: closed");
  await press(`document.querySelector('.sbacct-btn')`);
  const out = `[...document.querySelectorAll('.sbacct-menu *')].find((b) => b.children.length === 0 && b.textContent.trim() === "Sign out")`;
  await seen(`!!${out}`);
  await press(out);
  const sure = `[...document.querySelectorAll('dialog.sbacct-ask[open] button')].find((b) => b.textContent === "Sign out")`;
  await seen(`!!${sure}`);
  await press(sure);
  await sleep(1500);
  ok(await seen(`indexedDB.databases().then((x) => !x.some((d) => d.name === "sagebrush-host-copies-v1"))`), "signed out: what opened the copy is gone from this browser", await isDb());

  // ---- paired again, and the host forgotten: its copy asked about
  await send("Network.setCookie", { name: SESSION, value: issueSession(site.d1.db, { account_id: account, credential_generation }).token, url: origin, secure: true, httpOnly: true, path: "/", sameSite: "Lax" });
  start();
  await go(`${origin}/agents/?speed=20`);
  await go(`${origin}/agents/?speed=20&again=1#${H.transport.pairing().query}`);
  await seen(`!!document.querySelector('dialog[open] .sb-yes')`);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  ok(await seen(`!!${row("proj")}`) && await seen(`indexedDB.databases().then((x) => x.some((d) => d.name === "sagebrush-host-copies-v1"))`), "paired again: the host gives this browser what opens the copy again", await line());
  await press(`document.getElementById("sb-hosts-btn")`);
  await seen(`!!document.querySelector('.sb-hosts-list .sb-forget')`);
  await press(`document.querySelector('.sb-hosts-list .sb-forget')`);
  ok(await seen(`/Delete its saved copy too\?/.test(${dlg}?.textContent ?? "")`), "the host forgotten: whether to delete its saved copy too is asked");
  ok(await seen(`indexedDB.databases().then((x) => !x.some((d) => d.name === "sagebrush-host-copies-v1"))`) && (await drives()) === 1, "…nothing here opens it any more, and it isn't deleted unasked", await isDb());
  await press(inDlg("Delete it"));
  const day = /It will be deleted on .+\. Until then you can keep it\./;
  ok(await seen(`${day}.test(${dlg}?.textContent ?? "")`) && (await drives()) === 1 && objects() > 0, "Delete it: it goes on a day that is said, and is there till then", await ev(`${dlg}?.textContent ?? ""`));
  await press(inDlg("Keep it"));
  ok(await seen(`/The copy stays\\./.test(${dlg}?.textContent ?? "")`) && (await drives()) === 1 && objects() > 0, "Keep it: it stays");
} catch (e) {
  ok(false, "the suite ran to its end", String(e?.stack ?? e).slice(0, 600));
} finally {
  stop();
  chrome.kill("SIGKILL");
  await site.drives?.stop();
  site.server.stop(true); site.filesServer?.stop(true); site.runtime.closeAll();
  await sleep(200);
  if (process.env.KEEP !== "1") rmSync(root, { recursive: true, force: true }); else console.log(root);
}
done();
function stop() { if (on) { on = false; H.stop(); } }
