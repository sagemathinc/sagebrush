// ci: web-sync.2 order=57 chrome
// A talk's Share… (the LaTeX editor's File menu), end to end in headless Chromium against the share API in Miniflare
// (web/share/serve-dev.mjs) and web/dist: the page's talk host (index.html openTalkShare, through its test seam
// window.sagebrush.shareTalk, with a stand-in for the editor's { fid, path, data(), save() }) opens the Share folder
// dialog for the talk's folder.
//   1. a talk at the top of the files: board's line, nothing listed, nothing offered;
//   2. the talk's save failing, or its saved bytes not the text on screen: board's line, nothing listed or uploaded;
//   3. the talk's folder listed, ticked, with the scope line; Upload: one collection, the talk, its results and its
//      folder's files at their paths in the folder (not the parent's); a link per talk, the talk shared from first; the
//      folder holds its share;
//   4. the save failing at Upload: board's line, nothing uploaded, the share as it was;
//   5. the talks unticked (no notebook): nothing to upload.
//   bun web/build.ts && node web/share/test-share-talk-publish.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDev } from "./serve-dev.mjs";
import { devtoolsPort } from "../test-port.mjs";

const A = "44444444-4444-4444-8444-444444444444";
// (ports 0: startDev's servers take the system's choice and hold it, web/share/serve-dev.mjs)
const dev = await startDev({ sitePort: 0, filesPort: 0, limits: { [A]: { tier: "dev", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false } } });
const profile = mkdtempSync(join(tmpdir(), "sb-talkpub-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cdpPort = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const J = JSON.stringify;
const W = "window.sagebrush.workspace";
// (the folder's share record: the page's own workspace, as its test seam gives it; an agent's view has no such verb)
const shareOf = (fid) => ev(`window.sagebrush.shareTest.workspace().then((w) => w.folderShare(${J(fid)}))`);
const HEX32 = "0123456789abcdef0123456789abcdef"; // (a made-up key)
const nb = (name, code) => `{ name: ${J(name)}, mode: "python", cells: [{ id: "c1", type: "code", code: ${J(code)} }] }`;
const bytes = (s) => `new TextEncoder().encode(${J(s)})`;
const make = (p, content) => ev(`${W}.create(${J(p)}, { content: ${content} }).then((e) => e.path)`);
// (a row's ⋯ in the Files sidebar, then a menu item by its label: the items offered)
const menuOf = async (path) => {
  await ev(`(() => { const b = document.querySelector('#wsfilesbtn'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); return 1; })()`);
  const row = `document.querySelector('.frow[data-path=' + JSON.stringify(${J(path)}) + ']')`;
  await until(`!!${row}`);
  await ev(`(() => { document.querySelectorAll('.sbfmenu').forEach((m) => m.remove()); ${row}.querySelector('.more').click(); return 1; })()`);
  await until("!!document.querySelector('.sbfmenu')");
  return ev("[...document.querySelectorAll('.sbfmenu button')].map((b) => b.textContent)");
};
const shareFolder = async (path) => {
  const items = await menuOf(path);
  await ev("[...document.querySelectorAll('.sbfmenu button')].find((b) => b.textContent === 'Share folder…').click()");
  await until("document.querySelector('#sbfolderdlg')?.open");
  return items;
};
const ready = () => until("(() => { const d = document.querySelector('#sbfolderdlg'); return !!d && !/^Checking|^Listing/.test(d.querySelector('[role=status]').textContent); })()", 60000);
const rows = () => ev("[...document.querySelectorAll('#sbfolderdlg .row input')].map((i) => [i.dataset.rel, i.checked])");
const upload = async () => {
  await ev("(() => { document.querySelector('#sbfolderdlg .links').textContent = ''; [...document.querySelectorAll('#sbfolderdlg button')].find((b) => b.textContent === 'Upload').click(); return 1; })()");
  await until("!!document.querySelector('#sbfolderdlg .links a, #sbfolderdlg .links p')", 60000);
  return ev("({ url: document.querySelector('#sbfolderdlg .links a')?.href ?? null, chapters: [...document.querySelectorAll('#sbfolderdlg .links .chapter a')].map((a) => [a.textContent, a.href]), notes: [...document.querySelectorAll('#sbfolderdlg .links p')].map((p) => p.textContent), progress: document.querySelector('#sbfolderdlg .note:not([role])') && [...document.querySelectorAll('#sbfolderdlg span.note')].map((s) => s.textContent).join('') })");
};
const closeDlg = () => ev("(() => { document.querySelector('#sbfolderdlg')?.close(); return 1; })()");
const mine = () => ev("fetch('/api/share/mine').then((r) => r.json()).then((j) => (j.collections ?? []).map((c) => c.id))");
const manifest = (id) => ev(`fetch('/api/share/c/${id}').then((r) => r.json()).then((j) => j.manifest.files.map((f) => f.path))`);
const idOf = (url) => new URL(url).pathname.split("/").pop();

// (the talk shared from its folder: it \inputs a part beside it)
const ST_TEX = "\\documentclass{beamer}\\begin{document}\\begin{frame}\\input{part}\\end{frame}\\end{document}\n";
const TEX = "\\documentclass{beamer}\\begin{document}\\begin{frame}A\\end{frame}\\end{document}\n";
const TALK_SAVE_FAILED = "Couldn't save the document, so nothing was shared. Try again in a moment.";
const TALK_SCOPE = "Shares this document and the files it uses, ticked below. The other files in its folder are listed unticked: tick any it needs that weren't found.";
const statusText = () => ev("document.querySelector('#sbfolderdlg [role=status]')?.textContent ?? ''");
// (the status line once the dialog has settled: its rows drawn and the line the same for 200 ms, read once; a check
//  read right after shareTalk() could meet a line still changing, as a CI run did)
// (the dialog's status once its work is done: never one of its in-progress lines ("Checking the files for keys…",
// "Listing…"), which can stay unchanged for a long while under load, #14395; then unchanged for 200 ms)
const busyStatus = (s) => /^Checking|^Listing/.test(s);
const settledStatus = async () => {
  await until("document.querySelectorAll('#sbfolderdlg .row').length > 0", 15000);
  let last = await statusText(), since = Date.now();
  for (const t0 = Date.now(); Date.now() - t0 < 60000 && (busyStatus(last) || Date.now() - since < 200); await sleep(25)) {
    const now = await statusText(); if (now !== last) { last = now; since = Date.now(); }
  }
  return last;
};
const hasUpload = () => ev("[...document.querySelectorAll('#sbfolderdlg button')].some((b) => b.textContent === 'Upload')");
// (the editor's side, stood in for: its fid and path, the text on screen, and its save, which window.__talk steers)
const shareTalk = async (path, fid, text = TEX) => {
  await closeDlg();
  await ev(`(() => { window.__talk = { saveFails: false, shown: ${J(text)} }; void window.sagebrush.shareTalk({ fid: ${J(fid)}, path: ${J(path)},
    data: () => new TextEncoder().encode(window.__talk.shown),
    save: async () => { if (window.__talk.saveFails) throw new Error("the editor couldn't save"); } }); return 1; })()`);
  await until("document.querySelector('#sbfolderdlg')?.open");
  await ready();
};

try {
  await send("Page.navigate", { url: dev.site + "/" });
  await until("document.querySelector('#status')?.textContent.startsWith('ready')", 90000);
  await until(`!!${W}`, 60000);
  await ev(`(async () => { for (const d of ["/Talks", "/Talks/talks"]) await ${W}.mkdir(d); return 1; })()`);
  await make("/Talks/talks/st.tex", bytes(ST_TEX));
  await make("/Talks/talks/part.tex", bytes("A part."));
  await make("/Talks/talks/st.tex.results.json", bytes(J({ format: "sagebrush-latex-results", version: 1, wrapper: "W", items: [] })));
  await make("/Talks/talks/helper.py", bytes("def v():\n    return 42\n"));
  // (another talk in the same folder, before it by name: the talk shared from is still the first link)
  await make("/Talks/talks/a.tex", bytes(TEX));
  await make("/Talks/outside.txt", bytes("not the talk's\n"));
  await make("/top.tex", bytes(TEX));
  const texFid = await ev(`${W}.stat("/Talks/talks/st.tex").then((e) => e.fid)`), topFid = await ev(`${W}.stat("/top.tex").then((e) => e.fid)`);
  const folderFid = await ev(`${W}.stat("/Talks/talks").then((e) => e.fid)`);
  ok(!!texFid && !!topFid && !!folderFid, "(the talk, a top-level talk and the talk's folder have their ids)");
  ok((await ev(`fetch('/auth/dev', { method: 'POST', headers: {'content-type': 'application/json'}, body: ${J(J({ token: "dev-token", account_id: A }))} }).then((r) => r.status)`)) === 200, "(the author signs in: dev)");

  // ---- 1. a document at the top of the files (William, Nov 12: no moving it into a folder first): it and what it uses
  // at the top, ticked; nothing from the folders below that it doesn't use (its helper.py isn't at the top)
  await shareTalk("/top.tex", topFid);
  const topStatus = await settledStatus();
  ok(topStatus === "", "a document at the top of the files: no line about moving it (" + topStatus + ")");
  ok(J(await rows()) === J([["Welcome.ipynb", false], ["top.tex", true]]) && (await hasUpload()), `…listed with Upload: itself ticked, the other file at the top unticked, nothing from the folders below (${J(await rows())})`);
  ok((await ev("document.querySelector('#sbfolderdlg b').textContent")) === "Share “top.tex”", "…titled for the document, not for a folder");
  const r0 = await upload();
  ok(J(await manifest(idOf(r0.url))) === J(["top.tex"]), `…uploaded: itself only (${J(r0.url && (await manifest(idOf(r0.url))))})`);
  ok(J(await shareOf(topFid)) === J({ share_id: idOf(r0.url), share_attempt: null }), "…its share kept by the document itself");

  // ---- 2. the talk's save failing, or not holding the text on screen
  const before0 = (await mine()).length;
  await closeDlg();
  await ev(`(() => { window.__talk = { saveFails: true, shown: ${J(TEX)} }; void window.sagebrush.shareTalk({ fid: ${J(texFid)}, path: "/Talks/talks/st.tex",
    data: () => new TextEncoder().encode(window.__talk.shown), save: async () => { if (window.__talk.saveFails) throw new Error("x"); } }); return 1; })()`);
  await until("document.querySelector('#sbfolderdlg')?.open");
  await ready();
  ok((await statusText()) === TALK_SAVE_FAILED && (await rows()).length === 0 && !(await hasUpload()), "the talk's save failing: board's line, nothing listed or offered");
  await closeDlg();
  await ev(`(() => { void window.sagebrush.shareTalk({ fid: ${J(texFid)}, path: "/Talks/talks/st.tex",
    data: () => new TextEncoder().encode("an edit the save didn't keep"), save: async () => {} }); return 1; })()`);
  await until("document.querySelector('#sbfolderdlg')?.open");
  await ready();
  ok((await statusText()) === TALK_SAVE_FAILED && (await rows()).length === 0, "the saved talk not the text on screen: the same line, nothing listed");
  await closeDlg();
  await ev(`(() => { void window.sagebrush.shareTalk({ fid: "not-this-talk", path: "/Talks/talks/st.tex",
    data: () => new TextEncoder().encode(${J(TEX)}), save: async () => {} }); return 1; })()`);
  await until("document.querySelector('#sbfolderdlg')?.open");
  await ready();
  ok((await statusText()) === TALK_SAVE_FAILED && (await rows()).length === 0, "the file at that path not this talk (another fid): the same line, nothing listed");
  await closeDlg();
  await ev(`(() => { void window.sagebrush.shareTalk({ fid: ${J(texFid)}, path: "/Talks/talks/st.tex", data: () => new TextEncoder().encode(${J(TEX)}) }); return 1; })()`);
  await until("document.querySelector('#sbfolderdlg')?.open");
  await ready();
  ok((await statusText()) === TALK_SAVE_FAILED && (await rows()).length === 0, "an editor without save(): the same line, nothing listed (never taken as saved)");
  ok((await mine()).length === before0 && (await shareOf(folderFid)) === undefined, "…and nothing was uploaded, the folder holds no share");

  // ---- 3. the talk's folder
  await shareTalk("/Talks/talks/st.tex", texFid, ST_TEX);
  ok(J(await rows()) === J([["a.tex", false], ["helper.py", false], ["part.tex", true], ["st.tex", true], ["st.tex.results.json", true]]), `the document's folder listed: it, its results and the part it \\inputs ticked; what it doesn't use (another document, a module no code imports) unticked; nothing from outside it (${J(await rows())})`);
  const notes = await ev("[...document.querySelectorAll('#sbfolderdlg p.note')].map((p) => p.textContent)");
  ok(notes.includes(TALK_SCOPE), "…with the scope line");
  ok(notes.some((t) => t.startsWith("Publishes a copy of this document and the files it uses")), "…and the note says this document and the files it uses");
  const stStatus = await settledStatus();
  ok(stStatus === "", "…something to share (no \"no notebook\" line) (" + stStatus + ")");
  const r1 = await upload();
  ok(/\/s\/[a-z2-7]{12}$/.test(r1.url ?? ""), `uploaded: ${r1.url} (${J(r1.notes)})`);
  const id = idOf(r1.url);
  ok((await mine()).length === before0 + 1, "one collection made");
  ok(J(await manifest(id)) === J(["part.tex", "st.tex", "st.tex.results.json"]), `the ticked files only, at their paths in its folder (${J(await manifest(id))})`);
  ok(J(r1.chapters) === J([["st.tex", `${r1.url}?f=st.tex`]]), `a link to it (${J(r1.chapters)})`);
  ok(J(await shareOf(texFid)) === J({ share_id: id, share_attempt: null }) && (await shareOf(folderFid)) === undefined, "the document holds its share, not its folder");
  const v1 = await ev(`fetch('/api/share/c/${id}').then((r) => r.json()).then((j) => j.version)`);

  // ---- 4. the save failing at Upload
  await shareTalk("/Talks/talks/st.tex", texFid, ST_TEX);
  await ev("(() => { window.__talk.saveFails = true; document.querySelector('#sbfolderdlg .links').textContent = ''; [...document.querySelectorAll('#sbfolderdlg button')].find((b) => b.textContent === 'Upload').click(); return 1; })()");
  await until(`[...document.querySelectorAll('#sbfolderdlg span.note')].some((s) => s.textContent === ${J(TALK_SAVE_FAILED)})`, 30000);
  await sleep(1000);
  ok((await ev("document.querySelectorAll('#sbfolderdlg .links a').length")) === 0, "the save failing at Upload: board's line, no link");
  ok((await mine()).length === before0 + 1 && (await ev(`fetch('/api/share/c/${id}').then((r) => r.json()).then((j) => j.version)`)) === v1 && J(await shareOf(texFid)) === J({ share_id: id, share_attempt: null }), "…nothing uploaded: no collection, no new version, its share as it was");

  // ---- 5. the talks unticked
  await ev("(() => { for (const r of ['st.tex', 'a.tex']) { const b = document.querySelector(`#sbfolderdlg input[data-rel=\"${r}\"]`); b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true })); } return 1; })()");
  ok(await ev("[...document.querySelectorAll('#sbfolderdlg button')].find((b) => b.textContent === 'Upload').disabled"), "the talks unticked, no notebook: nothing to upload");
} catch (e) {
  ok(false, "the test failed: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  await dev.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(failures ? `${failures} FAILED` : "all ok");
process.exit(failures ? 1 : 0);
