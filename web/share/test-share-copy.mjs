// ci: web-sync.2 order=52 chrome
// A reader's own copy of a shared collection (book links B1), end to end in headless Chromium against the share API in
// Miniflare (web/share/serve-dev.mjs) and the site (SHARE_DIST=1 for web/dist). A "Book" collection (two chapters, a data file) is uploaded by a
// signed-in author through the API, then read by a signed-out reader:
//   1. /s/<id>?f=<path> opens that chapter (a chapter's link); a ?f= that isn't one says so and opens the first;
//   2. reading and running copy nothing, and don't even fetch the copy's chunk;
//   3. the first edit makes the reader's own copy, in their files (/Book/ch1.ipynb, its data beside it), and says so;
//   4. later edits are saved to the copy; a reload opens the copy, as left;
//   5. "Back to the book's version" shows the original, whose edits aren't kept; "Open your copy" goes back;
//   6. "Open my copy" opens the copy in the notebook page, and it runs there in its own folder (#634), reading the
//      data copied beside it.
//   7. a missing copy is remembered: the next visit shows the book's version and says in Trash or gone.
//   8. "Copy to my workspace" (no edit needed) makes the copy and opens it in the notebook page; the next visit's button
//      reads "Open my copy" and opens that same copy, never a second one; a copy deleted while the page shows it takes
//      an explicit new copy, which a stale tab then opens; the button pressed while an edit's copy is still being made opens that one copy.
//   9. a chapter in a language the interpreter doesn't run (GNU Octave): Run and Run all are refused, said, and the
//      reader's copy keeps every saved output.
//   Also in 1: a ?f= of a data file opens the first notebook, and says so (the test review's B8).
//   bun web/build.ts && node web/share/test-share-copy.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDev } from "./serve-dev.mjs";
import { devtoolsPort } from "../test-port.mjs";

const A = "22222222-2222-4222-8222-222222222222";
// (ports 0: startDev's servers take the system's choice and hold it, web/share/serve-dev.mjs)
const homeSite = !process.env.SHARE_DIST && existsSync(join(import.meta.dirname, "../site/public/notebook.html"));
const opened = homeSite ? "#artifacts .pane-host:not([hidden]) .nb-root" : "#cells";
const dev = await startDev({ homeSite, sitePort: 0, filesPort: 0, limits: { [A]: { tier: "dev", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false } } });
const profile = mkdtempSync(join(tmpdir(), "sb-copy-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const cdpPort = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0;
const waiting = new Map();
// (requests held by the test (Fetch.requestPaused), for step 8's race: their ids, released in order)
const paused = [];
// (the top frame's navigations, as Chrome reports them: the notebook page takes ?nb= out of its address once it has
// opened the notebook, so the address alone may never show it to a poll)
const navs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } if (m.method === "Fetch.requestPaused") paused.push(m.params.requestId); if (m.method === "Page.frameNavigated" && !m.params.frame.parentId) navs.push(m.params.frame.url); };
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const ev = async (expression, sessionId) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
const until = async (expr, ms = 30000, sessionId) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr, sessionId).catch(() => false)) return true; await sleep(100); } throw new Error("timeout: " + expr); };
let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const J = JSON.stringify;
const nbJson = (code) => J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: code }] });
const FILES = { "ch1.ipynb": nbJson("print(open('data/points.csv').read().strip().replace('\\n', ';'))"), "ch2.ipynb": nbJson("print('chapter two')"), "race.ipynb": nbJson("print('race')"), "oct.ipynb": J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "octave", display_name: "Octave", language: "octave" }, sagebrush: { mode: "octave" } }, cells: ["a = 1", "b = a + 1"].map((source, i) => ({ cell_type: "code", id: "o" + i, metadata: {}, execution_count: i + 1, outputs: [{ output_type: "stream", name: "stdout", text: `SAVED-${i}\n` }], source })) }), "data/points.csv": "x,y\n1,2\n3,4\n" };
// (the reader's own files, from the page: the copy's chunk, as the page loads it)
const mine = (p) => `import(new URL("/sagebrush-share-copy.js", location.href).href).then((m) => m.openWorkspace()).then((w) => w.read(${J(p)})).then((r) => ({ cells: r.content.cells?.map((c) => c.code ?? c.source), bytes: r.content instanceof Uint8Array || r.content instanceof ArrayBuffer ? new TextDecoder().decode(r.content) : typeof r.content === "string" ? r.content : null }), () => null)`;
const edit = (text) => ev(`(() => { const ta = document.querySelector('#nb .cell textarea'); ta.value = ${J(text)}; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const code = () => ev("document.querySelector('#nb .cell textarea').value");
// (the button pressed: the notebook page it went to, ?nb=<ref>, from the navigation Chrome reported; the ref)
const pressMine = async (sessionId) => {
  navs.length = 0;
  await ev("document.querySelector('#mine').click()", sessionId);
  for (let i = 0; i < 300; i++) {
    const u = navs.map(x => new URL(x)).find(x => x.searchParams.has("nb"));
    if (u) {
      ok(u.pathname === "/", "the copy opens at the front page, got " + u.pathname);
      return u.searchParams.get("nb");
    }
    await sleep(100);
  }
  throw new Error("the button went to no notebook page: " + JSON.stringify(navs));
};
const line = () => ev("document.querySelector('#copyline').hidden ? '' : document.querySelector('#copyline').textContent");
const copyFetched = () => ev("performance.getEntriesByType('resource').some((e) => /sagebrush-share-copy\\.js/.test(e.name))");

try {
  // ---- the author uploads the book (dev sign-in, the share API), then signs out
  await send("Page.enable");
  await send("Page.navigate", { url: dev.site + "/" });
  await until("document.readyState === 'complete'");
  ok((await ev(`fetch('/auth/dev', { method: 'POST', headers: {'content-type': 'application/json'}, body: ${J(J({ token: "dev-token", account_id: A }))} }).then((r) => r.status)`)) === 200, "the author signs in (dev)");
  const link = await ev(`(async () => {
    const files = ${J(FILES)}, out = [];
    for (const [path, text] of Object.entries(files)) {
      const b = new TextEncoder().encode(text), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const put = await fetch("/api/share/blob/" + sha, { method: "PUT", body: b });
      if (!put.ok) throw new Error("blob " + put.status + " " + await put.text());
      out.push({ path, sha256: sha, size: b.length });
    }
    const attempt = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const r = await fetch("/api/share/first-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Book", license: "MIT", files: out, attempt }) });
    const j = await r.json(); if (!r.ok) throw new Error("upload " + r.status + " " + JSON.stringify(j));
    return new URL(j.url, location.href).href;
  })()`);
  ok(/\/s\/[a-z2-7]{12}$/.test(link), "the book is shared: " + link);
  await ev("fetch('/auth/logout', { method: 'POST' }).then((r) => r.status)");
  ok((await ev("fetch('/api/share/me').then((r) => r.status)")) === 401, "…and the author signs out: the reader has no account");

  // ---- 1. a chapter's link
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" });
  await until("document.querySelector('#title').textContent === 'Book' && !!document.querySelector('#nb .cell')");
  ok((await ev("document.querySelector('#nbname').textContent")) === "ch2.ipynb" && /chapter two/.test(await code()), "?f=ch2.ipynb opens chapter 2");
  await send("Page.navigate", { url: link + "?f=nope.ipynb" });
  await until("!!document.querySelector('#nb .cell')");
  ok((await ev("document.querySelector('#nbname').textContent")) === "ch1.ipynb" && /no notebook "nope\.ipynb".*opened ch1\.ipynb instead/.test(await ev("document.querySelector('#status').textContent")), "a ?f= that isn't a notebook of it: said, and the first opened");
  // (B8: a ?f= of the collection's data file isn't a notebook either)
  await send("Page.navigate", { url: link + "?f=data/points.csv" });
  await until("!!document.querySelector('#nb .cell')");
  ok((await ev("document.querySelector('#nbname').textContent")) === "ch1.ipynb" && /no notebook "data\/points\.csv".*opened ch1\.ipynb instead/.test(await ev("document.querySelector('#status').textContent")), "?f= of a data file: said, and the first notebook opened");

  // ---- 2. reading and running copy nothing
  await send("Page.navigate", { url: link + "?f=ch1.ipynb" });
  await until("!!document.querySelector('#nb .cell')");
  await ev("document.querySelector('#runall').click()");
  await until("(() => { const c = document.querySelector('#nb .cell'); return /\\[\\d+\\]/.test(c.querySelector('.n').textContent) && !c.classList.contains('running') && !c.classList.contains('queued'); })()", 90000);
  ok((await ev("document.querySelector('#nb .cell .out').textContent")).includes("x,y;1,2;3,4"), "chapter 1 runs, reading its data file (mounted from the collection)");
  await sleep(1500);
  ok((await line()) === "" && !(await copyFetched()), "reading and running made no copy, and the copy's chunk wasn't fetched");
  ok((await ev("document.querySelector('#mine').textContent")) === "Copy to my workspace", "…and the button offers \"Copy to my workspace\"");

  // ---- 3. the first edit makes the reader's copy
  await edit("print(open('data/points.csv').read().strip().replace('\\n', ';'))\nprint('mine')");
  await until("/This is your copy/.test(document.querySelector('#copyline').textContent) && !document.querySelector('#copyline').hidden", 20000);
  ok(/kept in this browser at \/Book\/ch1\.ipynb/.test(await line()), "the first edit: \"This is your copy\", at /Book/ch1.ipynb: " + J(await line()));
  ok((await ev("document.querySelector('#mine').textContent")) === "Open my copy", "…and the button reads \"Open my copy\" at once, with no reload");
  await until(`(${mine("/Book/ch1.ipynb")}).then((r) => !!r && r.cells.some((c) => /mine/.test(c)))`, 10000);
  ok(true, "…the copy holds the edit, in the reader's own files");
  const data = await ev(mine("/Book/data/points.csv"));
  ok(data?.bytes === FILES["data/points.csv"], "…and the data file is beside it, the same bytes: " + J(data?.bytes));
  ok((await ev(mine("/Book/ch2.ipynb"))) === null, "…the other chapter isn't copied (it gets its own copy when edited)");

  // ---- 4. later edits are saved; a reload opens the copy
  await edit("print('mine, second edit')");
  await until(`(${mine("/Book/ch1.ipynb")}).then((r) => !!r && r.cells.some((c) => /second edit/.test(c)))`, 10000);
  ok(true, "a later edit is saved to the copy");
  await send("Page.navigate", { url: link + "?f=ch1.ipynb" });
  await until("!!document.querySelector('#nb .cell')");
  await until("!document.querySelector('#copyline').hidden", 10000);
  ok(/second edit/.test(await code()) && /This is your copy/.test(await line()) && /as you left it/.test(await ev("document.querySelector('#status').textContent")), "a reload opens the copy, as left, and says so");
  ok((await ev("document.querySelector('#mine').textContent")) === "Open my copy", "…and the button reads \"Open my copy\"");
  await ev("document.querySelector('#runall').click()");
  await until("(() => { const c = document.querySelector('#nb .cell'); return /\\[\\d+\\]/.test(c.querySelector('.n').textContent) && !c.classList.contains('running') && !c.classList.contains('queued'); })()", 90000);
  ok(/^Your copy, as you left it/.test(await ev("document.querySelector('#status').textContent")), "…and running it there keeps saying it's the reader's copy: " + J(await ev("document.querySelector('#status').textContent")));

  // ---- 5. the book's version, and back
  await ev("[...document.querySelectorAll('#copyline button')].find((b) => /Back to the book's version/.test(b.textContent)).click()");
  await until("/This is the book's version/.test(document.querySelector('#copyline').textContent)");
  ok(!/mine/.test(await code()), "\"Back to the book's version\": the original, without the reader's edits");
  await edit("print('an edit to the book version')");
  await sleep(1500);
  const after = await ev(mine("/Book/ch1.ipynb"));
  ok(after && after.cells.some((c) => /second edit/.test(c)) && !after.cells.some((c) => /book version/.test(c)), "an edit to the book's version isn't kept, and the copy is untouched");
  await ev("[...document.querySelectorAll('#copyline button')].find((b) => /Open your copy/.test(b.textContent)).click()");
  await until("/This is your copy/.test(document.querySelector('#copyline').textContent)");
  ok(/second edit/.test(await code()), "\"Open your copy\": back to it");

  // ---- 6. the copy in the notebook page, running there with its data
  ok(!(await ev("!!document.querySelector('#copyline a')")), "the copy line has no link of its own: the button opens the copy");
  // A module already in the reader's folder, and a CSV copied with the book.
  await ev(`import("/sagebrush-share-copy.js").then(m => m.openWorkspace()).then(w => w.create("/Book/helper.py", { content: new TextEncoder().encode("VALUE = 37\\n") }))`);
  const ref1 = await pressMine();
  ok(!!ref1, "Open my copy by reference: " + ref1);
  await until(`!!document.querySelector('${opened} .cell textarea')`, 90000);
  ok(/second edit/.test(await ev(`document.querySelector('${opened} .cell textarea').value`)), "the reader's copy opens with their edit");
  const run = "import os, sys, helper\nprint(sys.path[0], os.getcwd(), helper.VALUE, open('data/points.csv').read().strip().replace('\\n', ';'))";
  await ev(`(() => { const ta = document.querySelector('${opened} .cell textarea'); ta.value = ${J(run)}; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); return true; })()`);
  const output = `(document.querySelector('${opened} .cell .out')?.textContent ?? '').trim()`;
  if (homeSite) {
    // A notebook from elsewhere starts without access to the reader's files. Grant this
    // run access to the folder it asked about and run the cell again when Home says to.
    const ask = 'dialog.nb-files-ask[open]';
    await until(`!!document.querySelector('${ask}')`, 90000);
    ok((await ev(`document.querySelector('${ask}').innerText`)).includes("helper.py in /Book"), "Home asks to read the module beside the shared notebook");
    await sleep(700); // the question ignores a press as it opens
    const point = await ev(`(() => { const r = [...document.querySelectorAll('${ask} button')].find(b => b.textContent === "Allow once").getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    await until(`document.querySelector('#kept-said')?.textContent.includes("It can read /Book now")`);
    await ev(`document.querySelector('${opened} .cell .runb').click()`);
  }
  await until(`/37 x,y/.test(${output})`, 90000).catch(() => {});
  const ran = await ev(output);
  ok(ran === "/Book /Book 37 x,y;1,2;3,4", "the shared copy imports helper.py and reads its CSV in /Book: " + J(ran));

  // ---- 7. Keep the identity through Trash, restore, and permanent removal.
  const key = (chapter) => link.split("/").pop() + ":" + chapter + ".ipynb";
  const remembered = (chapter) => ev(`JSON.parse(localStorage.getItem("sagebrush-share-copies"))[${J("@" + key(chapter))}]`);
  const workspace = (what) => ev(`import("/sagebrush-share-copy.js").then(m => m.openWorkspace()).then(async w => ${what})`);
  const revisit = async (chapter) => {
    await ev("window.leaving = true");
    await send("Page.navigate", { url: link + "?f=" + chapter + ".ipynb" });
    await until("!window.leaving && !!document.querySelector('#nb .cell textarea')");
  };
  await revisit("ch1");
  const trash = await workspace('(await w.remove("/Book/ch1.ipynb")).path');
  await revisit("ch1");
  ok(/in Trash/.test(await line()) && !/mine/.test(await code()) && await remembered("ch1") === ref1,
    "the next visit explains Trash above the book's version and keeps the reference");
  await workspace(`w.restore(${J(trash)})`);
  await revisit("ch1");
  ok(/This is your copy/.test(await line()) && /os.getcwd/.test(await code()), "restoring the copy brings back the reader's edits");
  await workspace('{ const e = await w.remove("/Book/ch1.ipynb"); await w.emptyTrash([e.path]); }');
  await revisit("ch1");
  ok(/is gone/.test(await line()) && await remembered("ch1") === ref1 && await ev("document.querySelector('#mine').textContent") === "Make a new copy",
    "after emptying Trash the page says the copy is gone and offers a new one");
  await edit("print('an edit without a new copy')");
  await sleep(1500);
  ok(await ev(mine("/Book/ch1.ipynb")) === null && await remembered("ch1") === ref1, "an edit alone cannot silently replace the deleted copy");

  // ---- 8. "Copy to my workspace": a copy without an edit, opened in the notebook page; then "Open my copy"
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" });
  await until("!!document.querySelector('#nb .cell') && document.querySelector('#nbname').textContent === 'ch2.ipynb'", 30000);
  ok((await ev("document.querySelector('#mine').textContent")) === "Copy to my workspace" && (await ev(mine("/Book/ch2.ipynb"))) === null, "chapter 2, never copied: \"Copy to my workspace\"");
  const ref = await pressMine();
  await until(`!!document.querySelector('${opened} .cell textarea')`, 90000);
  ok(/chapter two/.test(await ev(`document.querySelector('${opened} .cell textarea').value`)), "\"Copy to my workspace\" opens the reader's copy in the notebook page: " + ref);
  const two = await ev(mine("/Book/ch2.ipynb"));
  ok(two && two.cells.some((c) => /chapter two/.test(c)), "…the copy is in the reader's files, at /Book/ch2.ipynb");
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" });
  await until("!!document.querySelector('#nb .cell') && document.querySelector('#mine').textContent === 'Open my copy'", 30000);
  ok(/This is your copy/.test(await line()), "the next visit: \"Open my copy\", and the page shows the copy");
  ok((await pressMine()) === ref, "\"Open my copy\" opens that same copy");
  // Edit this copy before leaving its text open in another tab.
  await until(`!!document.querySelector('${opened} .cell textarea')`, 90000);
  await ev(`(() => { const ta = document.querySelector('${opened} .cell textarea'); ta.value = "print('chapter two, mine')"; ta.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await until(`(${mine("/Book/ch2.ipynb")}).then((r) => r.cells.some((c) => /mine/.test(c)))`, 30000);
  ok(true, "(the copy is edited in the notebook page, and saved)");
  ok((await ev(mine("/Book/ch2 (2).ipynb"))) === null, "…and no second copy was made");

  // A shows yesterday's copy. In B throw it away and explicitly make a new one.
  await revisit("ch2");
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" }, sessionId);
  await until("/chapter two, mine/.test(document.querySelector('#nb .cell textarea')?.value)", 30000, sessionId);
  await send("Page.bringToFront");
  await workspace('w.remove("/Book/ch2.ipynb")');
  await ev("document.querySelector('#mine').click()");
  await until("location.pathname === '/' || !document.querySelector('#mine').disabled");
  ok(/in Trash/.test(await ev("document.querySelector('#status')?.textContent")) && await ev(mine("/Book/ch2.ipynb")) === null,
    "Open my copy on the still-open page explains Trash and creates nothing");
  await revisit("ch2");
  await edit("print('latest in B')");
  const ref2 = await pressMine();
  const again = await ev(mine("/Book/ch2.ipynb"));
  ok(ref2 !== ref && again?.cells.some(c => /latest in B/.test(c)), "Make a new copy keeps B's text under a new reference");
  await revisit("ch2");
  await send("Page.bringToFront", {}, sessionId);
  ok(await pressMine(sessionId) === ref2, "Open my copy in A follows the copy now remembered in B");
  await send("Target.closeTarget", { targetId });
  await revisit("ch2");
  ok(/latest in B/.test(await code()) && await remembered("ch2") === ref2 && await ev(mine("/Book/ch2 (2).ipynb")) === null,
    "a reload in B still shows the newer text, with one live copy");

  // (the button pressed while the first edit's copy is still being made: the copy's chunk held by the test until the
  // button has been pressed, then let go: one copy, the edit's, opened; never a second)
  await send("Page.navigate", { url: link + "?f=race.ipynb" });
  await until("!!document.querySelector('#nb .cell') && document.querySelector('#mine').textContent === 'Copy to my workspace'", 30000);
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  paused.length = 0;
  await send("Fetch.enable", { patterns: [{ urlPattern: "*sagebrush-share-copy.js*", requestStage: "Request" }] });
  await edit("print('raced')");
  for (let i = 0; i < 200 && !paused.length; i++) await sleep(100);
  const held = paused.length > 0;
  ok(held, "(the edit's copy is being made: its chunk is held)");
  await ev("document.querySelector('#mine').click()");
  await sleep(500);
  for (const id of paused.splice(0)) await send("Fetch.continueRequest", { requestId: id });
  for (let i = 0; i < 20; i++) { await sleep(100); for (const id of paused.splice(0)) await send("Fetch.continueRequest", { requestId: id }); }
  await send("Fetch.disable");
  // (the notebook page, which takes ?nb= out of the address once it has opened it: waited for by what it shows)
  await until(`location.pathname === '/' && /raced/.test(document.querySelector('${opened} .cell textarea')?.value ?? '')`, 90000);
  const raced = await ev(mine("/Book/race.ipynb"));
  ok(raced && raced.cells.some((c) => /raced/.test(c)) && (await ev(mine("/Book/race (2).ipynb"))) === null, "…one copy, holding the edit, opened in the notebook page; no second copy");

  // (files switched in one page: from a notebook with a copy to one in Trash, the button follows: the test review's K5)
  await send("Page.navigate", { url: link + "?f=race.ipynb" });
  await until("!!document.querySelector('#nb .cell') && document.querySelector('#mine').textContent === 'Open my copy'", 30000);
  ok((await ev(`import(new URL("/sagebrush-share-copy.js", location.href).href).then((m) => m.openWorkspace()).then((w) => w.remove("/Book/ch2.ipynb")).then(() => true)`)) === true, "(race, with its copy: \"Open my copy\"; ch2's copy deleted)");
  await ev("[...document.querySelectorAll('#files button.link')].find((b) => b.textContent === 'ch2.ipynb').click()");
  await until("document.querySelector('#nbname').textContent === 'ch2.ipynb' && /chapter two/.test(document.querySelector('#nb .cell textarea').value)", 30000);
  ok((await ev("document.querySelector('#mine').textContent")) === "Make a new copy", "ch2 picked from the list in the same page: the button reads \"Make a new copy\"");
  const ref3 = await pressMine();
  const fresh = await ev(mine("/Book/ch2.ipynb"));
  ok(!!ref3 && fresh && fresh.cells.some((c) => /chapter two/.test(c)), "…and makes ch2's own copy, opened: " + ref3);

  // Back after picking a chapter in the list, then a reload (even if Chrome had kept the old page alive).
  const back = await send("Page.getNavigationHistory");
  const source = back.entries[back.currentIndex - 1];
  ok(source.url === link + "?f=ch2.ipynb", "Back points at the chapter the copy came from: " + source.url);
  await ev("history.back()");
  await until("!!document.querySelector('#nb .cell textarea')");
  ok(await ev("document.querySelector('#nbname').textContent === 'ch2.ipynb' && new URLSearchParams(location.search).get('f') === 'ch2.ipynb'"),
    "Back from the copy returns to the chapter picked in the book");
  await send("Page.reload");
  await until("!!document.querySelector('#nb .cell textarea') && performance.getEntriesByType('navigation')[0].type === 'reload'");
  ok(/chapter two/.test(await code()), "Back and reload show the chapter picked in the list");

  // A page from before refs were recorded only has the path. Resolve it once.
  await ev(`(() => { const k = "sagebrush-share-copies", a = JSON.parse(localStorage.getItem(k));
    delete a[${J("@" + key("ch2"))}]; localStorage.setItem(k, JSON.stringify(a)); })()`);
  await revisit("ch2");
  ok(await remembered("ch2") === ref3 && /This is your copy/.test(await line()), "a legacy path binds to the notebook's current reference");

  // Move the copy while it is open and put a different notebook at its former name, with the same revision.
  const old = "/Book/ch2.ipynb", moved = "/Book/moved.ipynb";
  await ev("window.leaving = true");
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" });
  await until("!window.leaving && document.querySelector('#nbname')?.textContent === 'ch2.ipynb' && !!document.querySelector('#nb .cell textarea')");
  await ev(`import("/sagebrush-share-copy.js").then(m => m.openWorkspace()).then(async w => {
    await w.rename(${J(old)}, ${J(moved)});
    await w.create(${J(old)}, {content: {cells: [{id: 'c1', code: "print('other')"}]}});
  })`);
  await edit("print('after move')");
  await until(`Promise.all([${mine(old)}, ${mine(moved)}]).then(rs => rs.some(r => r.cells.some(c => /after move/.test(c))))`);
  ok((await ev(mine(old))).cells.some(c => /other/.test(c)), "a save leaves the notebook now at the old name untouched");
  ok((await ev(mine(moved))).cells.some(c => /after move/.test(c)), "the edit follows the copy to its new name");
  ok((await pressMine()) === ref3, "Open my copy still opens the same notebook after the move");
  await send("Page.navigate", { url: link + "?f=ch2.ipynb" });
  await until("!!document.querySelector('#nb .cell textarea')");
  ok((await line()).includes(moved) && /after move/.test(await code()), "the next visit shows the moved copy");

  // ---- 9. a language the interpreter doesn't run: no Run replaces a saved output, in the page or in the reader's copy
  await send("Page.navigate", { url: link + "?f=oct.ipynb" });
  await until("!!document.querySelector('#nb .cell') && document.querySelector('#nbname').textContent === 'oct.ipynb'", 30000);
  await edit("a = 2");
  await until("/This is your copy/.test(document.querySelector('#copyline').textContent) && !document.querySelector('#copyline').hidden", 20000);
  await ev("document.querySelector('#nb .cell [data-a=run]').click()");
  await sleep(1000);
  await ev("document.querySelector('#runall').click()");
  await sleep(1000);
  await edit("a = 3");
  await until(`(${mine("/Book/oct.ipynb")}).then((r) => !!r && r.cells.includes("a = 3"))`, 10000);
  const shown = await ev("[...document.querySelectorAll('#nb .cell .out')].map((o) => o.textContent).join('')");
  const saved = await ev(`import(new URL("/sagebrush-share-copy.js", location.href).href).then((m) => m.openWorkspace()).then((w) => w.read("/Book/oct.ipynb")).then((r) => JSON.stringify(r.content.cells.map((c) => c.outputs)))`);
  const why = await ev("document.querySelector('#status').textContent");
  ok(shown === "SAVED-0\nSAVED-1\n" && /SAVED-0/.test(saved) && /SAVED-1/.test(saved) && !/GNU Octave/.test(saved) && /GNU Octave/.test(why), "a GNU Octave chapter: Run and Run all refused, said, and the reader's copy keeps its saved outputs: " + J({ shown, saved, why }));
} catch (e) {
  failures++;
  console.log("FAIL", e.message);
  console.log("  page:", await ev("location.href + ' | ' + (document.querySelector('#status')?.textContent ?? '') + ' | ' + (document.querySelector('#copyline')?.textContent ?? '')").catch((x) => x.message));
} finally {
  chrome.kill();
  await dev.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
