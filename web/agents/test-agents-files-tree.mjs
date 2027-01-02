// ci: web-artifacts-files.1 order=22 runner=bun chrome
// The Agents page's next UI (?ui=next), page landing N3: the Files tree (web/workspace/files-tree.ts) on This browser's
// location (web/workspace/location-browser.ts, through place-io.ts). The New menu's nine items, each with what it makes;
// New notebook typed in place, made as a notebook in this browser and opened beside the chat, its row marked as the file
// shown; New folder; Rename (F2) and its Undo; Delete to the Trash and its Undo; the Trash's own list; Copy then Paste
// into a folder, and across places (into a stand-in machine registered in the page's own registry); a drag onto a
// folder (moved; copied with Ctrl), and the tree's drag type from anywhere but this tree or another tab of this site
// (that one drag's mark, each item checked) doing nothing; Copy address (the canonical browser:/… address); hidden files hidden until shown;
// a large folder drawn by the rows in view; Upload. The classic UI (?ui=classic) keeps its file browser, no tree.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-files-tree.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-ftree-"));
const upDir = mkdtempSync(join(tmpdir(), "sb-agents-ftree-up-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const key = async (k, { code = k, vk = 0, modifiers = 0 } = {}) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh page: storage cleared (this browser's workspace too), then the page at `query`. */
  const fresh = async (query) => {
    // (&chat: the chat view, where the next UI opens on Home (N1); harmless where it doesn't)
    const url = `${origin}/agents/?speed=20&chat${query}`;
    // (cleared from a page of this origin with no app in it, which would write its workspace's marks again as it's left)
    await send("Page.navigate", { url: `${origin}/agents/no-such-page` });
    await until(`location.pathname === '/agents/no-such-page' && document.readyState === 'complete'`);
    await send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await ev(`(sessionStorage.clear(), true)`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 30000);
  };
  // (this browser's location, from the page's one registry: what the tree shows and the tools use)
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const text = (p, loc = REG) => ev(`${loc}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const there = (p, loc = REG) => ev(`${loc}.versions([${JSON.stringify(p)}]).then((v) => !('missing' in v[0]))`);
  const state = (...ps) => ev(`Promise.all(${JSON.stringify(ps)}.map((p) => ${REG}.list(p.slice(0, p.lastIndexOf('/')) || '/').then((es) => es.find((e) => e.path === p)).then((e) => !e ? null : e.kind === 'folder' ? 'folder' : ${REG}.read(p).then((r) => new TextDecoder().decode(r.bytes))))).then((xs) => JSON.stringify(xs))`);
  /** Until the files at `ps` are as `want` (each its text, "folder", or null: not there): true, or false after 10 s. */
  const settled = (want, ...ps) => until(`Promise.all(${JSON.stringify(ps)}.map((p) => ${REG}.list(p.slice(0, p.lastIndexOf('/')) || '/').then((es) => es.find((e) => e.path === p)).then((e) => !e ? null : e.kind === 'folder' ? 'folder' : ${REG}.read(p).then((r) => new TextDecoder().decode(r.bytes))))).then((xs) => JSON.stringify(xs) === ${JSON.stringify(JSON.stringify(want))})`, 10000).catch(() => false);
  const make = (p, t) => ev(`${REG}.create(${JSON.stringify(p)}, new TextEncoder().encode(${JSON.stringify(t)})).then(() => true)`);
  // (a row: by its place (the location's id) and path, as the tree says them on each row)
  const row = (path, place = "browser") => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === ${JSON.stringify(place)} && r.dataset.path === ${JSON.stringify(path)} && !r.classList.contains('ft-place') && !r.classList.contains('ft-trashrow') && !r.classList.contains('ft-note'))`;
  const placeRow = (place = "browser") => `[...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === ${JSON.stringify(place)})`;
  const names = (place = "browser") => ev(`[...document.querySelectorAll('#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)')].filter((r) => r.dataset.place === ${JSON.stringify(place)}).map((r) => r.dataset.path)`);
  const click = (sel) => ev(`(${sel}.click(), true)`);
  // (a row focused, as the arrow keys focus one: never a click, which opens a file beside the chat)
  const focusRow = (sel) => ev(`(${sel}.focus(), true)`);
  const menuItems = () => ev(`[...document.querySelectorAll('.ft-menu button')].map((b) => ({ t: b.firstElementChild.textContent, ext: b.querySelector('.ft-ext')?.textContent ?? "", off: b.disabled }))`);
  const pick = (label) => ev(`(() => { const b = [...document.querySelectorAll('.ft-menu button')].find((x) => x.firstElementChild.textContent === ${JSON.stringify(label)}); b.click(); return true; })()`);
  const rightClick = (sel) => ev(`(() => { const r = ${sel}, b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
  const toastText = () => ev(`document.querySelector('#toast:not([hidden])')?.textContent ?? ""`);
  const undo = () => ev(`(document.querySelector('#toast:not([hidden]) .toast-act').click(), true)`);
  /** A name typed into the tree's field (a new file's, a rename's) over what it has selected (its name without its
   *  extension; `all`: the whole of it), then Enter. */
  const typeName = async (name, all = false) => {
    await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
    await sleep(50);
    await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); i.focus(); if (${all}) i.select(); return true; })()`);
    await send("Input.insertText", { text: name });
    await key("Enter", { vk: 13 });
  };

  await fresh("&ui=next");
  await until(`!!${placeRow()}`, 20000);
  ok("FT-place", await ev(`${placeRow()}.getAttribute('aria-expanded') === 'true' && /This browser/.test(${placeRow()}.textContent)`), "This browser is a place of the tree, open the first time it's seen");
  ok("FT-no-classic", await ev(`!document.querySelector('#side-files-body .sbfiles')`), "the next UI's Files is the tree, not the classic file browser");

  // ---- a place's heading: its dot beside its name, its buttons on the same line, and nothing below moves as they show
  {
    const AT = () => `(() => { const r = ${placeRow()}, t = (q) => { const b = r.querySelector(q).getBoundingClientRect(); return { y: b.top + b.height / 2, w: b.width, right: b.right }; }, n = r.querySelector(".ft-name"); return { h: r.getBoundingClientRect().height, right: r.getBoundingClientRect().right, name: t(".ft-name"), dot: t(".ft-dot"), acts: t(".ft-acts"), said: r.querySelector(".ft-dot").getAttribute("aria-label"), cut: n.scrollWidth > n.clientWidth }; })()`, at = () => ev(AT());
    const inLine = (a, h) => a.h === h && a.acts.w > 40 && Math.abs(a.dot.y - a.name.y) < 4 && Math.abs(a.acts.y - a.name.y) < 4 && a.acts.right <= a.right;
    await ev(`(document.activeElement?.blur(), true)`);
    const still = await at();
    // (all of them, as for a pointer over it: a browser with no pointer shows one, till the row is chosen)
    const shown = await ev(`(() => { ${placeRow()}.classList.add("sel"); return ${AT()}; })()`);
    ok("FT-heading", still.acts.w < shown.acts.w && inLine(shown, still.h) && !shown.cut && shown.said === "on this device", "This browser's buttons show beside its name and its dot, its row as high as before", { still, shown });
    // (chosen and named in one go with the look at it: the tree may be drawn again in between)
    const long = await ev(`(() => { ${placeRow()}.classList.add("sel"); ${placeRow()}.querySelector(".ft-name").textContent = "Development workstation in the lab"; return ${AT()}; })()`);
    ok("FT-heading-long", inLine(long, still.h) && long.cut, "a long name is cut short: neither its dot nor its buttons go to another line", long);
    await ev(`(${placeRow()}.querySelector(".ft-name").textContent = "This browser", ${placeRow()}.classList.remove("sel"), true)`);
  }
  // (a model named by a long id, on a phone: its words break rather than run out of the chat)
  {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    const r = await ev(`(() => { const d = document.createElement("div"); d.className = "turn"; d.innerHTML = '<div class="who"><span class="avatar">*</span>Claude <span class="who-info">custom_instruction_model_v2_with_an_even_longer_name_than_that_which_no_phone_shows_on_one_line · thinking: low</span></div>'; document.getElementById("log").append(d); const b = d.querySelector(".who-info").getBoundingClientRect(); d.remove(); return { right: b.right, w: b.width }; })()`);
    ok("FT-phone-model", r.w > 100 && r.right <= 390, "a model's long id breaks within the phone's width", r);
    await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    // (beside a mouse and a touch screen both: by its rule, as a page can't be given both here)
    ok("FT-touch-plus", await ev(`[...document.styleSheets].flatMap((s) => [...s.cssRules]).some((x) => x.conditionText === "(any-pointer: coarse)" && [...x.cssRules].some((y) => /tnew-host/.test(y.selectorText) && y.style.opacity === "1"))`), "a section's + always shows where there's a touch screen, also beside a mouse");
  }

  // ---- the New menu: its nine items, each with the extension it makes
  await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
  await until(`!!document.querySelector('.ft-menu')`, 5000);
  const items = await menuItems();
  ok("FT-new-menu", JSON.stringify(items.map((x) => x.t)) === JSON.stringify(["New notebook", "New Markdown file", "New LaTeX document", "New whiteboard", "New whitespace (3D)", "New file…", "New folder", "Upload…", "Examples…"]), "the New menu: the nine items, in order", items);
  ok("FT-new-ext", JSON.stringify(items.slice(0, 5).map((x) => x.ext)) === JSON.stringify([".ipynb", ".md", ".tex", ".board.json", ".space.json"]) && items.every((x) => !x.off), "…each document's extension beside it, none off", items);

  // ---- New notebook: its name typed in place (Untitled offered, without its extension selected), then made and opened
  await pick("New notebook");
  await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  const offered = await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); return { v: i.value, sel: i.value.slice(i.selectionStart, i.selectionEnd) }; })()`);
  ok("FT-new-offered", offered.v === "Untitled.ipynb" && offered.sel === "Untitled", "New notebook offers Untitled.ipynb, its name (not its extension) selected", offered);
  await typeName("Primes");
  await until(`!!${row("/Primes.ipynb")} && !${row("/Primes.ipynb")}.classList.contains('pending')`, 10000);
  const nb = await text("/Primes.ipynb");
  ok("FT-new-made", !!nb && /"cells"/.test(nb), "the notebook made in this browser, a notebook (its cells)", nb?.slice(0, 200));
  await until(`[...document.querySelectorAll('#artifacts [data-tab]')].some((t) => /Primes\\.ipynb/.test(t.textContent))`, 15000);
  ok("FT-new-opened", true, "…and opened beside the chat, in a tab");
  await until(`${row("/Primes.ipynb")}?.classList.contains('shown')`, 5000).catch(() => {});
  ok("FT-shown", await ev(`${row("/Primes.ipynb")}?.classList.contains('shown') === true`), "the file shown beside the chat is marked in the tree");

  // A notebook with its interpreter started stays open through the rename, including the store's change of title.
  const pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`;
  const saved = `${pane}?.querySelector(".hnb-saved")?.textContent`;
  await until(`!!${pane}?.querySelector(".file-body:not(.nb-opening) .cell .ed textarea")`);
  const kernel = `${pane}.querySelector(".hnb-kstate")`;
  await click(kernel);
  await click(`${pane}.querySelector(".hnb-kacts button")`);
  await until(`${kernel}.dataset.state === "idle" && ${saved} === "Saved"`, 60000);
  // Wait for the editor's subscription as well as the change to the file tab.
  const title = async (name, act) => {
    await ev(`(() => { window.__retitled = false; const ch = new BroadcastChannel("sagebrush-notebooks"); ch.onmessage = (e) => { if (e.data.doc?.name === ${JSON.stringify(name)}) { window.__retitled = true; ch.close(); } }; })()`);
    await act();
    await until(`window.__retitled && !!document.querySelector('#artifacts [data-tab="/${name}.ipynb"]')`);
    return ev(saved);
  };
  const rename = async () => {
    await click(`${row("/Primes.ipynb")}.querySelector(".ft-more")`);
    await pick("Rename");
    await typeName("Numbers");
  };
  const blank = await title("Numbers", rename);
  await until(`!!document.querySelector("#toast:not([hidden]) .toast-act")`);
  const back = await title("Primes", undo);
  ok("FT-rename-blank", blank === "Saved" && back === "Saved", "Rename and Undo keep an untouched notebook Saved after starting its interpreter", { blank, back });
  await ev(`(${pane}.querySelector(".cell .ed textarea").focus(), true)`);
  await send("Input.insertText", { text: "print(41)" });
  await click(`${pane}.querySelector(".cell .runb")`);
  await until(`${pane}?.querySelector(".cell .out")?.innerText.trim() === "41" && ${saved} === "Saved"`, 60000);
  await title("Numbers", rename);
  ok("FT-rename-notebook", await ev(`${saved} === "Saved" && ${pane}.querySelector(".cell .out")?.innerText.trim() === "41"`), "Rename here: the open notebook still says Saved and keeps its output", await ev(saved));

  // ---- New folder
  await ev(`(${placeRow()}.click(), ${placeRow()}.click(), true)`);
  await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
  await pick("New folder");
  await typeName("docs", true);
  await until(`!!${row("/docs")}`, 10000);
  ok("FT-new-folder", (await settled(["folder"], "/docs")) && (await until(`${row("/docs")}?.classList.contains('ft-dir') && !${row("/docs")}.classList.contains('pending')`, 10000).catch(() => false)), "New folder: made, drawn as a folder", await state("/docs"));

  // ---- Rename (F2) and its Undo
  await make("/notes.md", "# Notes\n\nalpha\n");
  await until(`!!${row("/notes.md")}`, 10000);
  await focusRow(row("/notes.md"));
  await key("F2", { vk: 113 });
  await typeName("renamed");
  await until(`!!${row("/renamed.md")}`, 10000);
  ok("FT-rename", await settled(["# Notes\n\nalpha\n", null], "/renamed.md", "/notes.md"), "F2: renamed in place, its text kept", await state("/renamed.md", "/notes.md"));
  ok("FT-rename-toast", /Renamed notes\.md to renamed\.md/.test(await toastText()) && (await ev(`!!document.querySelector('#toast:not([hidden]) .toast-act')`)), "…said, with Undo", await toastText());
  await undo();
  await until(`!!${row("/notes.md")}`, 10000);
  ok("FT-rename-undo", (await there("/notes.md")) && !(await there("/renamed.md")), "Undo: named back");

  // ---- Delete: to the Trash, with Undo
  await focusRow(row("/notes.md"));
  const beside = await ev(`(() => { const l = [...${row("/notes.md")}.parentElement.querySelectorAll('.ft-row')], i = l.indexOf(${row("/notes.md")}), n = l[i].dataset.path, up = (r) => r.dataset.path?.split("/").length === n.split("/").length && !r.classList.contains("place") && r.dataset.place === l[i].dataset.place; return (l.slice(i + 1).find(up) ?? l[i - 1])?.dataset.path; })()`);
  await key("Delete", { vk: 46 });
  await until(`!${row("/notes.md")}`, 5000);
  ok("FT-trash-focus", (await ev(`document.activeElement?.dataset?.path`)) === beside && !!beside, "Delete: the row beside it has the focus, not the top of the list", [await ev(`document.activeElement?.dataset?.path ?? document.activeElement?.className`), beside]);
  ok("FT-trash", /notes\.md moved to This browser's Trash/.test(await toastText()) && (await settled([null], "/notes.md")), "Delete: gone from its folder at once, to This browser's Trash, said with Undo", [await toastText(), await state("/notes.md")]);
  // (Copy in the chat says so meanwhile: beside that message, whose Undo stays, also once the other has gone)
  await ev(`(navigator.clipboard.writeText = () => Promise.resolve(), document.querySelector('#copychat').click(), true)`);
  const both = await until(`/Copied the chat/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 3000).catch(() => false) && await toastText();
  const goneAgain = await until(`!/Copied the chat/.test(document.querySelector('#toast').textContent)`, 5000).catch(() => false);
  ok("FT-undo-stays", /Copied the chat/.test(both) && /notes\.md moved to This browser's Trash/.test(both) && goneAgain && /^notes\.md moved to This browser's Trash.*Undo/.test(await toastText()), "a chat copied just then: said too, and the Undo stays", [both, await toastText()]);
  await undo();
  await until(`!!${row("/notes.md")}`, 10000);
  ok("FT-trash-undo", await settled(["# Notes\n\nalpha\n"], "/notes.md"), "Undo: put back where it was, its text kept", await state("/notes.md"));
  // (what is said of the files next is in that message's place: a delete that fails; below, a file put back from the Trash,
  //  and an upload)
  await ev(`(() => { const l = ${REG}, was = Object.getOwnPropertyDescriptor(l, "trash"); window.__trashBack = () => { delete l.trash; if (was) Object.defineProperty(l, "trash", was); }; l.trash = async () => { await new Promise((r) => setTimeout(r, 300)); throw new Error("Permission denied"); }; return true; })()`);
  await focusRow(row("/notes.md"));
  await key("Delete", { vk: 46 });
  await until(`/Not deleted/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 8000).catch(() => {});
  const failed = await toastText();
  await ev(`(window.__trashBack(), true)`);
  ok("FT-trash-failed", /^Not deleted: .*Permission denied/.test(failed) && !/moved to|Undo/.test(failed), "a delete that fails: that alone is said, with no Undo", failed);
  await until(`!!${row("/notes.md")}`, 10000);
  // (the Trash's own list: a file deleted, listed there, put back from it)
  await make("/old.txt", "old");
  await until(`!!${row("/old.txt")}`, 10000);
  await focusRow(row("/old.txt"));
  await key("Delete", { vk: 46 });
  await until(`!${row("/old.txt")}`, 5000);
  await sleep(300);
  await click(`[...document.querySelectorAll('#side-files-body .ft-trashrow')].find((r) => r.dataset.place === 'browser')`);
  await until(`!!document.querySelector('.ft-trash .ft-trash-item:not(.ft-trash-head)')`, 10000);
  const listed = await ev(`[...document.querySelectorAll('.ft-trash .ft-trash-name')].map((x) => x.textContent)`);
  ok("FT-trash-list", listed.includes("old.txt"), "the Trash row: what was deleted, listed", listed);
  await ev(`([...document.querySelectorAll('.ft-trash .ft-trash-item')].find((x) => x.querySelector('.ft-trash-name')?.textContent === 'old.txt').querySelector('button.primary').click(), true)`);
  await until(`/old\\.txt/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '') && !/moved to/.test(document.querySelector('#toast').firstChild.textContent)`, 8000).catch(() => {});
  ok("FT-trash-restored", /old\.txt/.test(await toastText()) && !/moved to|Undo/.test(await toastText()), "put back from the Trash just after it was deleted: that is said, and the Undo is gone", await toastText());
  await until(`!!${row("/old.txt")}`, 10000);
  ok("FT-trash-restore", await there("/old.txt"), "…and put back from there");
  await ev(`(document.querySelector('.ft-trash button:not(.primary)')?.click(), document.querySelector('.ft-trash')?.remove(), true)`);

  // ---- Copy, then Paste into a folder
  await focusRow(row("/notes.md"));
  await key("c", { code: "KeyC", vk: 67, modifiers: 2 });
  await focusRow(row("/docs"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`${REG}.versions(['/docs/notes.md']).then((v) => !('missing' in v[0]))`, 10000);
  ok("FT-paste", await settled(["# Notes\n\nalpha\n", "# Notes\n\nalpha\n"], "/docs/notes.md", "/notes.md"), "Copy, then Paste into docs: a copy there, the original where it was", await state("/docs/notes.md", "/notes.md"));
  // (again into the same folder: beside it, under a free name)
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`${REG}.versions(['/docs/notes (copy).md']).then((v) => !('missing' in v[0]))`, 10000);
  ok("FT-paste-again", true, "pasted again: beside it, as notes (copy).md");

  // ---- across places: a stand-in machine in the page's own registry, writable, in memory
  await ev(`(() => {
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = new Map(), dirs = new Set(["/"]);
    let gen = 1; const subs = new Set();
    const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
    const tell = () => { for (const f of [...subs]) f(); };
    const ent = (p) => files.has(p) ? { path: p, kind: "file", size: files.get(p).b.length, mtime_ms: 0, version: String(files.get(p).v) } : { path: p, kind: "folder", size: 0, mtime_ms: 0, version: "d" };
    const kids = (d) => [...files.keys(), ...dirs].filter((p) => p !== "/" && p.slice(0, p.lastIndexOf("/") || 1) === d);
    const loc = {
      id: "machine:test", label: "Test machine", kind: "machine", caps: {}, place: { name: "testbox" },
      writable: () => true, status: () => "online", onChange: (cb) => (subs.add(cb), () => subs.delete(cb)),
      async list(d) { return kids(d).map(ent); },
      async read(p) { if (window.__slowReadMs) await new Promise((r) => setTimeout(r, window.__slowReadMs)); const f = files.get(p); if (!f) throw new Error("no such file"); return { bytes: f.b, version: String(f.v), sha256: await sha(f.b) }; },
      async versions(ps) { return ps.map((p) => files.has(p) || dirs.has(p) ? { path: p, version: ent(p).version } : { path: p, missing: true }); },
      async writeIfUnchanged() { return { missing: true }; },
      async create(p, b) { if (window.__slowMs) await new Promise((r) => setTimeout(r, window.__slowMs)); if (files.has(p) || dirs.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(p, { b: b.slice(), v: ++gen }); tell(); return ent(p); },
      async rename() { throw new Error("no"); }, async trash(p) { const e = ent(p); for (const q of [...files.keys()]) if (q === p || q.startsWith(p + "/")) files.delete(q); for (const q of [...dirs]) if (q === p || q.startsWith(p + "/")) dirs.delete(q); tell(); return { ...e, path: "/.trash" + p }; }, async unlink() {},
      ["mk" + "dir"]: async (p) => { dirs.add(p); tell(); return ent(p); },
    };
    window.__testLoc = { files, text: (p) => files.has(p) ? dec.decode(files.get(p).b) : null };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")];
    R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f();
    return true;
  })()`);
  await until(`!!${placeRow("machine:test")}`, 10000);
  await focusRow(row("/notes.md"));
  await key("c", { code: "KeyC", vk: 67, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`window.__testLoc.text("/notes.md") !== null`, 10000);
  ok("FT-paste-across", (await ev(`window.__testLoc.text("/notes.md")`)) === "# Notes\n\nalpha\n" && (await settled(["# Notes\n\nalpha\n"], "/notes.md")), "Paste across places: This browser's file copied onto the machine (read there, written here), the original kept");
  await until(`!!${row("/notes.md", "machine:test")}`, 10000);
  ok("FT-paste-across-row", true, "…and shown under that place");

  // ---- a notebook across places: its .ipynb there (never this browser's own record of it), copied and moved
  const NB = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "sagemath", display_name: "SageMath", language: "sage" } }, cells: [{ id: "c1", cell_type: "markdown", source: "# Powers", metadata: {} }, { id: "c2", cell_type: "code", source: "print(2^3)", metadata: {}, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: "8\n" }] }] };
  await make("/calc.ipynb", JSON.stringify(NB));
  await until(`!!${row("/calc.ipynb")}`, 10000);
  const there4 = (p) => ev(`(() => { const j = JSON.parse(window.__testLoc.text(${JSON.stringify(p)}) ?? "{}"); return { v: j.nbformat, types: (j.cells ?? []).map((c) => c.cell_type).join(), src: (j.cells ?? []).map((c) => [c.source].flat().join("")).join("|"), out: [j.cells?.[1]?.outputs?.[0]?.text].flat().join(""), kernel: j.metadata?.kernelspec?.name }; })()`);
  const want4 = JSON.stringify({ v: 4, types: "markdown,code", src: "# Powers|print(2^3)", out: "8\n", kernel: "sagemath" });
  await focusRow(row("/calc.ipynb"));
  await key("c", { code: "KeyC", vk: 67, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`window.__testLoc.text("/calc.ipynb") !== null`, 10000);
  ok("FT-notebook-across", JSON.stringify(await there4("/calc.ipynb")) === want4, "a notebook copied to the machine: its .ipynb (nbformat 4), its cells, output and kernel", await there4("/calc.ipynb"));
  await focusRow(row("/calc.ipynb"));
  await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`window.__testLoc.text("/calc (copy).ipynb") !== null`, 10000);
  ok("FT-notebook-moved", JSON.stringify(await there4("/calc (copy).ipynb")) === want4 && (await settled([null], "/calc.ipynb")), "…and moved there: whole, before the original goes to the Trash", await there4("/calc (copy).ipynb"));

  // (moved to where the tab of another of its name still is, whose file has gone since: one tab, and said to be moved)
  await make("/same.ipynb", JSON.stringify(NB));
  await until(`!!${row("/same.ipynb")}`, 10000);
  await focusRow(row("/same.ipynb"));
  await key("c", { code: "KeyC", vk: 67, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`!!${row("/same.ipynb", "machine:test")}`, 10000);
  const sameTabs = () => ev(`[...document.querySelectorAll("#artifacts .tabs button.tab")].map((t) => t.dataset.tab).filter((t) => /same\\.ipynb/.test(t))`);
  const pinned = async (sel) => { await click(sel); await until(`!!document.querySelector("#artifacts .pane-host:not([hidden]) .cell")`, 15000); await ev(`[...document.querySelectorAll("#artifacts .tab")].filter((t) => /same\\.ipynb/.test(t.dataset.tab ?? "")).forEach((t) => t.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))), true`); };
  await pinned(row("/same.ipynb", "machine:test"));
  await pinned(row("/same.ipynb"));
  const open2 = (await sameTabs()).length;
  await ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test").trash("/same.ipynb").then(() => true)`);
  await sleep(700);
  await focusRow(row("/same.ipynb"));
  await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`/Moved same|Not moved/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 10000).catch(() => {});
  ok("FT-notebook-moved-over", open2 === 2 && /^.?Moved same/.test(await toastText()) && (await sameTabs()).length === 1 && JSON.stringify(await there4("/same.ipynb")) === want4, "a notebook moved to where another's tab still is, its file gone since: moved, said so, in one tab", [open2, await toastText(), await sameTabs()]);
  // (open there, deleted there, and that undone)
  await ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"), was = window.__testLoc.text("/same.ipynb"); l.caps.restore = true; l.restore = (p) => l.create("/same.ipynb", new TextEncoder().encode(was)); return true; })()`);
  const errors0 = exceptions.length;
  await focusRow(row("/same.ipynb", "machine:test"));
  await key("Delete", { vk: 46 });
  await until(`window.__testLoc.text("/same.ipynb") === null && !!document.querySelector('#toast:not([hidden]) .toast-act')`, 8000).catch(() => {});
  await undo();
  const putBack = await until(`/Put back/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 8000).catch(() => false);
  await sleep(1800);
  ok("FT-notebook-put-back", putBack && JSON.stringify(await there4("/same.ipynb")) === want4 && exceptions.length === errors0, "a notebook of the machine's, open, deleted, and that undone: back, with no error in the page", [putBack, exceptions.slice(errors0)]);
  await ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"); l.caps.restore = false; delete l.restore; return true; })()`);

  // (with a picture that can't be read here: copied without it, and said; not moved, for the original would go)
  await make("/pic.ipynb", JSON.stringify({ ...NB, cells: [{ id: "c1", cell_type: "markdown", source: "![p](attachment:p.png)", metadata: {}, attachments: { "p.png": { "sagebrush/file": "/Attachments/gone/p.png" } } }] }));
  await until(`!!${row("/pic.ipynb")}`, 10000);
  await focusRow(row("/pic.ipynb"));
  await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`/Not moved: a picture in pic\\.ipynb can't be read here/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 8000).catch(() => {});
  ok("FT-notebook-picture", /Not moved: a picture in pic\.ipynb/.test(await toastText()) && (await there("/pic.ipynb")) && (await ev(`window.__testLoc.text("/pic.ipynb")`)) === null, "a notebook with a picture that can't be read here isn't moved: it stays, whole, and the toast says why", [await toastText(), await there("/pic.ipynb"), await ev(`window.__testLoc.text("/pic.ipynb")`)]);

  // ---- a whiteboard copied beside itself: still a whiteboard by its name
  await make("/plan.board.json", JSON.stringify({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [], edges: [] }));
  await until(`!!${row("/plan.board.json")}`, 10000);
  await focusRow(row("/plan.board.json"));
  await key("c", { code: "KeyC", vk: 67, modifiers: 2 });
  await focusRow(placeRow());
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  ok("FT-board-copy", await until(`!!${row("/plan (copy).board.json")}`, 10000).catch(() => false), "a whiteboard's copy keeps .board.json: plan (copy).board.json", await names());

  // ---- Cancel while several files move: the one it's on finishes, the others stay, and are still cut
  for (const f of ["m1.txt", "m2.txt", "m3.txt"]) await make("/" + f, f);
  await until(`!!${row("/m3.txt")}`, 10000);
  await focusRow(row("/m1.txt"));
  await ev(`(() => { for (const r of [${row("/m1.txt")}, ${row("/m2.txt")}, ${row("/m3.txt")}].map((x) => x.dataset.path)) { const el = [...document.querySelectorAll('#side-files-body .ft-row')].find((x) => x.dataset.place === 'browser' && x.dataset.path === r); if (el.getAttribute('aria-selected') !== 'true') el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })); } return true; })()`);
  await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
  await ev(`(window.__slowMs = 1500, true)`);
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`!!document.querySelector('.ft-transfer-cancel')`, 5000);
  await click(`document.querySelector('.ft-transfer-cancel')`);
  await until(`/Cancelled: 1 of 3 items moved/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 10000).catch(() => {});
  await sleep(300);
  const after = await ev(`[1, 2, 3].map((i) => window.__testLoc.text("/m" + i + ".txt"))`);
  ok("FT-cancel-move", JSON.stringify(after) === JSON.stringify(["m1.txt", null, null]) && (await state("/m1.txt", "/m2.txt", "/m3.txt")) === JSON.stringify([null, "m2.txt", "m3.txt"]), "Cancel: the file it was on moved, the others not", [after, await state("/m1.txt", "/m2.txt", "/m3.txt"), await toastText()]);
  await ev(`(window.__slowMs = 0, true)`);
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  ok("FT-cancel-rest", await until(`window.__testLoc.text("/m2.txt") === "m2.txt" && window.__testLoc.text("/m3.txt") === "m3.txt" && window.__testLoc.text("/m1 (copy).txt") === null`, 10000).catch(() => false), "…and pasted again: the others go, the first not again");

  // (a folder's move cancelled partway, then made again: whole there, once; no half of it left beside it)
  await ev(`(async () => { for (let i = 0; i < 9; i++) await ${REG}.create('/proj/f' + i + '.txt', new Uint8Array([65])); return true; })()`);
  await until(`!!${row("/proj")}`, 10000);
  await focusRow(row("/proj"));
  await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
  await ev(`(window.__slowMs = 900, true)`);
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`!!document.querySelector('.ft-transfer-cancel')`, 5000);
  await click(`document.querySelector('.ft-transfer-cancel')`);
  await until(`/Cancelled: proj stays where it was/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 10000).catch(() => {});
  const half = await ev(`[...window.__testLoc.files.keys()].filter((p) => p.startsWith("/proj")).length`);
  await ev(`(window.__slowMs = 0, true)`);
  await focusRow(placeRow("machine:test"));
  await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
  await until(`${REG}.versions(['/proj']).then((v) => 'missing' in v[0])`, 10000).catch(() => {});
  const whole = await ev(`[...window.__testLoc.files.keys()].filter((p) => p.startsWith("/proj")).sort()`);
  ok("FT-cancel-folder", half === 0 && whole.length === 9 && whole.every((p) => p.startsWith("/proj/")) && !(await there("/proj")), "a folder's move cancelled: no half of it left there; made again: whole, once", { half, whole });

  // ---- drag and drop onto a folder: moved; with Ctrl, copied
  await make("/drag.txt", "dragged");
  await until(`!!${row("/drag.txt")}`, 10000);
  const drag = (from, to, ctrl) => ev(`(() => {
    const a = ${from}, b = ${to}, dt = new DataTransfer();
    a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    b.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt, ctrlKey: ${ctrl} }));
    b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, ctrlKey: ${ctrl} }));
    const lit = b.classList.contains('dropto');
    b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, ctrlKey: ${ctrl} }));
    a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return { lit, types: [...dt.types], text: dt.getData('text/plain') };
  })()`);
  // ---- a folder's move stopped partway takes back only what it wrote: a file moved into that folder meanwhile stays,
  //      so does one of its own changed there since; the same when a name it needs is taken
  const inTree = (p) => ev(`(async () => { const L = ${REG}, out = []; const walk = async (d) => { for (const e of await L.list(d)) { if (e.kind === "folder") await walk(e.path); else out.push(e.path); } }; if (!("missing" in (await L.versions([${JSON.stringify(p)}]))[0])) { out.push(${JSON.stringify(p + "/")}); await walk(${JSON.stringify(p)}); } return out.sort(); })()`);
  const textOf = (p) => ev(`${REG}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const onMachine = (p, n) => ev(`(async () => { const L = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("machine:test"); await L["mk" + "dir"](${JSON.stringify(p)}); for (let i = 0; i < ${n}; i++) await L.create(${JSON.stringify(p)} + "/f" + i + (i === 1 ? ".ipynb" : ".txt"), new TextEncoder().encode(i === 1 ? JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [] }) : "f" + i)); return true; })()`);
  const thereStill = (p) => ev(`[...window.__testLoc.files.keys()].filter((x) => x.startsWith(${JSON.stringify(p + "/")})).length`);
  const moveHere = async (p, ms) => {
    await until(`!!${row(p, "machine:test")}`, 10000);
    await focusRow(row(p, "machine:test"));
    await key("x", { code: "KeyX", vk: 88, modifiers: 2 });
    await ev(`(window.__slowReadMs = ${ms}, true)`);
    await focusRow(placeRow());
    await key("v", { code: "KeyV", vk: 86, modifiers: 2 });
    await until(`!!document.querySelector('.ft-transfer-cancel')`, 5000);
  };
  const cancelled = async (name) => { await click(`document.querySelector('.ft-transfer-cancel')`); await until(`/Cancelled: ${name} stays where it was/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 15000).catch(() => {}); await ev(`(window.__slowReadMs = 0, true)`); return toastText(); };
  const made = (p) => until(`${REG}.versions([${JSON.stringify(p)}]).then((v) => !('missing' in v[0]))`, 15000);
  await onMachine("/slow1", 20); await make("/only.txt", "only copy");
  await until(`!!${row("/only.txt")}`, 10000);
  await moveHere("/slow1", 1200);
  await made("/slow1/f0.txt"); await made("/slow1/f1.ipynb"); await until(`!!${row("/slow1")}`, 5000);
  await drag(row("/only.txt"), row("/slow1"), false);
  await made("/slow1/only.txt");
  await ev(`(async () => { const L = ${REG}, r = await L.read("/slow1/f2.txt"); await L.writeIfUnchanged("/slow1/f2.txt", new TextEncoder().encode("edited there"), r.sha256); return true; })()`);
  const t1 = await cancelled("slow1"), left1 = await inTree("/slow1");
  ok("FT-cancel-others", left1.join() === "/slow1/,/slow1/f2.txt,/slow1/only.txt" && (await textOf("/slow1/only.txt")) === "only copy" && (await textOf("/slow1/f2.txt")) === "edited there" && (await thereStill("/slow1")) === 20 && /other files too/.test(t1), "a folder's move cancelled: a file moved into it meanwhile stays there, so does one edited there, the move's own files go, the folder is whole where it was", { left1, t1, n: await thereStill("/slow1") });
  await onMachine("/slow2", 20);
  await moveHere("/slow2", 1200);
  await made("/slow2/f0.txt");
  await ev(`${REG}.create("/slow2/f9.txt", new TextEncoder().encode("another's"))`);
  await until(`/Not moved: f9.txt is already there/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 20000).catch(() => {});
  const t2 = await toastText(); await ev(`(window.__slowReadMs = 0, true)`);
  const left2 = await inTree("/slow2");
  ok("FT-conflict-others", left2.join() === "/slow2/,/slow2/f9.txt" && (await textOf("/slow2/f9.txt")) === "another's" && (await thereStill("/slow2")) === 20 && /Not moved/.test(t2), "…a name it needs taken there meanwhile: that file stays, the move's own go", { left2, t2, n: await thereStill("/slow2") });
  // (one of a few files, cancelled before the first is read: not moved; nothing left there)
  await onMachine("/slow3", 2);
  await moveHere("/slow3", 1500);
  const t3 = await cancelled("slow3");
  ok("FT-cancel-small", /stays where it was$/.test(t3.replace(/\s*[×✕]?\s*$/, "")) && (await thereStill("/slow3")) === 2 && (await inTree("/slow3")).length === 0, "a small folder's move cancelled as its files are read: it stays where it was, nothing is left there", { t3, n: await thereStill("/slow3"), there: await inTree("/slow3") });
  // (the place it was moved to doesn't answer as it stops: what's there is said to be there still, not to be others')
  await onMachine("/slow4", 8);
  await moveHere("/slow4", 1200);
  await made("/slow4/f0.txt");
  await ev(`(() => { const L = ${REG}; window.__versions = L.versions; L.versions = async () => { throw new Error("the place is away"); }; return true; })()`);
  const t4 = await cancelled("slow4");
  await ev(`(() => { ${REG}.versions = window.__versions; return true; })()`);
  ok("FT-cancel-away", /what was copied of it is still in This browser, as slow4/.test(t4) && (await thereStill("/slow4")) === 8 && (await inTree("/slow4")).includes("/slow4/f0.txt"), "a move stopped while the place it goes to doesn't answer: nothing is gone, and what was copied is said to be there still", { t4, there: await inTree("/slow4") });

  const d1 = await drag(row("/drag.txt"), row("/docs"), false);
  await until(`${REG}.versions(['/docs/drag.txt']).then((v) => !('missing' in v[0]))`, 10000);
  ok("FT-drop-move", !(await there("/drag.txt")) && (await text("/docs/drag.txt")) === "dragged" && d1.lit, "a file dragged onto a folder: the folder lit, the file moved there", d1);
  ok("FT-drag-address", d1.text === "browser:/drag.txt", "…its address carried as the drag's text", d1);
  await until(`!!${row("/docs/drag.txt")}`, 10000);
  await drag(row("/docs/drag.txt"), placeRow(), true);
  await until(`${REG}.versions(['/drag.txt']).then((v) => !('missing' in v[0]))`, 10000);
  ok("FT-drop-copy", (await there("/docs/drag.txt")) && (await text("/drag.txt")) === "dragged", "with Ctrl held: copied, the original kept");
  // (a drop of the tree's own drag type that isn't this tree's drag: only with the mark of a drag going on in
  //  this browser, each item checked, and once; anything else does nothing)
  // (another tab's drag going on: its mark, as that tab leaves it in this site's storage)
  const DRAG = "d".repeat(32);
  const otherTabDrags = () => ev(`(localStorage.setItem('sb-files-drag-v2', '${DRAG}'), true)`);
  const foreignDrop = (payload, to) => ev(`(() => {
    const b = ${to}, dt = new DataTransfer();
    dt.setData('application/x-sb-files', ${JSON.stringify(JSON.stringify(payload))});
    for (const t of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
    return true;
  })()`);
  await make("/keep.txt", "keep");
  await until(`!!${row("/keep.txt")}`, 10000);
  const item = { place: "browser", path: "/keep.txt", kind: "file", size: 4 };
  await otherTabDrags();
  await foreignDrop([item], row("/docs"));
  await foreignDrop({ items: [item] }, row("/docs"));
  await foreignDrop({ mark: "0".repeat(32), items: [item] }, row("/docs"));
  await sleep(1500);
  ok("FT-drop-foreign", (await state("/keep.txt", "/docs/keep.txt")) === JSON.stringify(["keep", null]), "a drop of the tree's drag type without the drag's mark, or with a wrong one: nothing moved", await state("/keep.txt", "/docs/keep.txt"));
  await otherTabDrags();
  await foreignDrop({ mark: DRAG, items: [{ ...item, place: "elsewhere" }] }, row("/docs"));
  await otherTabDrags();
  await foreignDrop({ mark: DRAG, items: [{ ...item, path: "/docs/../keep.txt" }] }, row("/docs"));
  await otherTabDrags();
  await foreignDrop({ mark: DRAG, items: [{ ...item, kind: "device" }] }, row("/docs"));
  await sleep(1500);
  ok("FT-drop-unchecked", (await state("/keep.txt", "/docs/keep.txt")) === JSON.stringify(["keep", null]), "with the mark but an item that isn't one (an unknown place, a path with .., another kind): nothing moved", await state("/keep.txt", "/docs/keep.txt"));
  await otherTabDrags();
  await foreignDrop({ mark: DRAG, items: [item] }, row("/docs"));
  ok("FT-drop-other-tab", await settled([null, "keep"], "/keep.txt", "/docs/keep.txt"), "a drag from another tab of this site, with that drag's mark: moved", await state("/keep.txt", "/docs/keep.txt"));
  // (the mark is that drag's: used once, and none is left once a drag of this tree is over)
  await make("/keep.txt", "again");
  await until(`!!${row("/keep.txt")}`, 10000);
  await foreignDrop({ mark: DRAG, items: [item] }, row("/docs"));
  await sleep(1000);
  await until(`localStorage.getItem('sb-files-drag-v2') === null`, 8000).catch(() => {}); // (a drag just dropped: its mark goes soon after)
  const once = [await state("/keep.txt"), await ev(`localStorage.getItem('sb-files-drag-v2')`)];
  await drag(row("/keep.txt"), row("/keep.txt"), true);
  await until(`localStorage.getItem('sb-files-drag-v2') === null`, 8000).catch(() => {});
  ok("FT-drop-once", JSON.stringify(once) === JSON.stringify([JSON.stringify(["again"]), null]) && (await ev(`localStorage.getItem('sb-files-drag-v2')`)) === null, "the mark works once: the same drop again does nothing, and none is left after a drag", once);

  // ---- Copy address: the canonical address, to the clipboard
  await ev(`(navigator.clipboard.writeText = async (t) => { window.__copied = t; }, true)`);
  // (what is said is there for 2.5 s: noted when it's shown, so that a slow machine doesn't look for it too late)
  await ev(`(() => { const t = document.querySelector('#toast'); window.__said = []; (window.__saying = new MutationObserver(() => { if (t.matches(':not([hidden])') && t.offsetHeight) window.__said.push(t.textContent); })).observe(t, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] }); return true; })()`);
  await rightClick(row("/notes.md"));
  await until(`!!document.querySelector('.ft-menu')`, 5000);
  const ctx = await menuItems();
  ok("FT-context-menu", ["Open", "New notebook", "Cut", "Copy", "Paste", "Copy address", "Rename", "Delete"].every((t) => ctx.some((x) => x.t === t)), "right-click: Open, the New section, Cut, Copy, Paste, Copy address, Rename, Delete", ctx.map((x) => x.t));
  await pick("Copy address");
  const saidCopied = await until(`window.__copied !== undefined && window.__said.some((x) => x.includes("Copied browser:/notes.md"))`, 20000).catch(() => false);
  ok("FT-copy-address", saidCopied && (await ev(`window.__copied`)) === "browser:/notes.md", "Copy address: browser:/notes.md copied, said", await ev(`[window.__copied ?? null, window.__said]`));
  await ev(`(window.__saying.disconnect(), true)`);

  // ---- hidden files: hidden until shown (the place's menu)
  await make("/.secret.txt", "s");
  await sleep(600);
  ok("FT-hidden", !(await names()).includes("/.secret.txt"), "a file named with a leading dot: not shown");
  await rightClick(placeRow());
  await until(`!!document.querySelector('.ft-menu')`, 5000);
  await pick("Show hidden files");
  await until(`!!${row("/.secret.txt")}`, 5000);
  ok("FT-show-hidden", true, "Show hidden files: shown");

  // ---- a large folder: only the rows in view are drawn, every one reachable by scrolling
  await ev(`(async () => { for (let i = 0; i < 420; i++) await ${REG}.create('/many/f' + String(i).padStart(3, '0') + '.txt', new Uint8Array([65])); return true; })()`);
  await until(`!!${row("/many")}`, 10000);
  await click(row("/many"));
  await until(`!!${row("/many/f000.txt")}`, 20000);
  const drawn = await ev(`document.querySelectorAll('#side-files-body .ft-row').length`);
  ok("FT-virtual", drawn < 300, "420 files: only the rows in view (and a few more) drawn", drawn);
  await ev(`(() => { const s = document.querySelector('#side-files-body .ft-scroll'); s.scrollTop = s.scrollHeight; return true; })()`);
  await until(`!!${row("/many/f419.txt")}`, 5000);
  ok("FT-virtual-scroll", true, "scrolled to the end: the last file drawn");
  await ev(`(() => { const s = document.querySelector('#side-files-body .ft-scroll'); s.scrollTop = 0; return true; })()`);
  await until(`!!${placeRow()}`, 5000);

  // ---- Upload (the tree's own file field)
  const up = join(upDir, "uploaded.txt");
  writeFileSync(up, "from this computer");
  await rightClick(placeRow());
  await until(`!!document.querySelector('.ft-menu')`, 5000);
  const docNode = await send("DOM.getDocument", { depth: -1 });
  const q = await send("DOM.querySelectorAll", { nodeId: docNode.root.nodeId, selector: "#side-files-body input[type=file]" });
  await ev(`(document.querySelector('.ft-menu')?.remove(), true)`);
  // (Upload… chosen: the field's files set, as the file chooser would)
  await ev(`(document.querySelector('#side-files-body input[type=file]').click = () => {}, true)`);
  await ev(`(${placeRow()}.querySelector('.ft-plus').click(), true)`);
  await pick("Upload…");
  await send("DOM.setFileInputFiles", { files: [up], nodeId: q.nodeIds[0] });
  await ev(`(document.querySelector('#side-files-body input[type=file]').dispatchEvent(new Event('change')), true)`);
  await until(`${REG}.versions(['/uploaded.txt']).then((v) => !('missing' in v[0]))`, 10000);
  ok("FT-upload", (await text("/uploaded.txt")) === "from this computer" && /Uploaded 1 file/.test(await toastText()), "Upload…: the file written to the folder, said", await toastText());

  await until(`!!${row("/many/f000.txt")}`, 5000);
  await focusRow(row("/many/f000.txt"));
  await key("Delete", { vk: 46 });
  await until(`!!document.querySelector('#toast:not([hidden]) .toast-act')`, 8000);
  // (the location chosen: + uploads into the folder of what is chosen, here /many otherwise)
  await focusRow(placeRow());
  // (two uploads of one name at once: both kept, the second as a copy)
  await ev(`(() => {
    const i = document.querySelector('#side-files-body input[type=file]');
    for (const t of ["first", "second"]) { const d = new DataTransfer(); d.items.add(new File([t], "work.txt")); ${placeRow()}.querySelector('.ft-plus').click(); [...document.querySelectorAll('.ft-menu button')].find((x) => x.firstElementChild.textContent === "Upload…").click(); i.files = d.files; i.dispatchEvent(new Event('change')); }
    return true;
  })()`);
  ok("FT-upload-two", await settled(["first", "second"], "/work.txt", "/work (copy).txt"), "two uploads of work.txt at once: both there, the second as work (copy).txt", await state("/work.txt", "/work (copy).txt"));
  await until(`/^Uploaded/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? '')`, 8000).catch(() => {});
  const near = await ev(`(() => { const t = document.querySelector('#toast'); return { text: t.textContent, near: t.classList.contains('near'), close: !!t.querySelector('.toast-x'), undo: !!t.querySelector('.toast-act') }; })()`);
  ok("FT-upload-near", /^Uploaded/.test(near.text) && near.near && near.close && !near.undo, "an upload's message soon after a delete's: beside the side panel, with its Close", near);

  ok("FT-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- a computer that goes and comes back (registered anew under its id): its open folder listed again, and a picture
  //      shown from it read again: one deleted meanwhile isn't there, nor shown
  await fresh("&ui=next");
  await until(`!!${placeRow()}`, 20000);
  await ev(`(() => {
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")], enc = new TextEncoder();
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const files = new Map([["/pics/a.png", png], ["/pics/b.txt", enc.encode("b")], ["/shut/c.txt", enc.encode("c")]]);
    window.__back = { files, on: () => {
      const ent = (p) => files.has(p) ? { path: p, kind: "file", size: files.get(p).length, mtime_ms: 0, version: "1" } : { path: p, kind: "folder", size: 0, mtime_ms: 0, version: "d" };
      const dirs = ["/pics", "/shut"], kids = (d) => [...files.keys(), ...dirs].filter((p) => p.slice(0, p.lastIndexOf("/") || 1) === d);
      const loc = { id: "machine:back", label: "Laptop", kind: "machine", caps: {}, place: { name: "laptop" }, writable: () => false, status: () => "online", onChange: () => () => {},
        async list(d) { return kids(d).map(ent); }, async read(p) { const b = files.get(p); if (!b) throw new Error("no such file"); return { bytes: b, version: "1", sha256: "x" }; },
        async versions(ps) { return ps.map((p) => files.has(p) || dirs.includes(p) ? { path: p, version: "1" } : { path: p, missing: true }); } };
      R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f(); },
      off: () => { R.registered.delete("machine:back"); for (const f of [...R.watchers]) f(); } };
    window.__back.on(); return true;
  })()`);
  const on = "machine:back";
  await until(`!!${row("/pics", on)}`, 10000);
  await click(row("/shut", on)); await until(`!!${row("/shut/c.txt", on)}`, 10000); await click(row("/shut", on));
  await click(row("/pics", on)); await until(`!!${row("/pics/a.png", on)}`, 10000);
  await click(row("/pics/a.png", on));
  await until(`!!document.querySelector('#artifacts img')`, 10000);
  await ev(`(window.__back.off(), true)`);
  await until(`!${placeRow(on)}`, 10000);
  await ev(`(() => { const f = window.__back.files, t = new TextEncoder().encode("n"); f.delete("/pics/a.png"); f.set("/pics/new.txt", t); f.set("/shut/new.txt", t); window.__back.on(); return true; })()`);
  ok("FT-back-listed", await until(`!!${row("/pics/new.txt", on)} && !${row("/pics/a.png", on)}`, 10000).catch(() => false), "back again: its open folder as it is now, the picture deleted meanwhile gone, a new file there", await names(on));
  ok("FT-back-picture", await until(`!document.querySelector('#artifacts img') && /Couldn't read it/.test(document.querySelector('#artifacts').textContent)`, 10000).catch(() => false), "…and its picture isn't shown beside the chat any more: said it can't be read", await ev(`document.querySelector('#artifacts').textContent.slice(0, 200)`));
  await click(row("/shut", on));
  ok("FT-back-closed", await until(`!!${row("/shut/new.txt", on)}`, 10000).catch(() => false), "…and a folder that was closed, opened now: as it is now", await names(on));

  // ---- an open file renamed to another kind: shown as that kind
  await make("/readme.txt", "# Big title\n\nwords\n");
  await until(`!!${row("/readme.txt")}`, 10000);
  await click(row("/readme.txt"));
  await until(`!!document.querySelector('#artifacts [data-tab="/readme.txt"], #artifacts [data-tab="loc:browser:/readme.txt"]')`, 10000);
  await focusRow(row("/readme.txt"));
  await key("F2", { vk: 113 });
  await typeName("readme.md", true);
  ok("FT-rename-kind", await until(`!!document.querySelector('#artifacts [data-tab="/readme.md"]') && [...document.querySelectorAll('#artifacts h1')].some((h) => h.textContent.trim() === "Big title")`, 10000).catch(() => false), "readme.txt, open, renamed to readme.md: shown as Markdown, its heading a heading", await ev(`[[...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab), document.querySelector('#artifacts').textContent.slice(0, 200)]`));
  // (open in Home, renamed while a chat is shown: Home has it open still)
  await make("/homely.md", "# Homely\n");
  await ev(`(document.querySelector("#brand").click(), true)`);
  await until(`document.querySelector("#side-files-body") && document.body.classList.contains("file-main")`, 10000);
  await until(`!!${row("/homely.md")}`, 10000);
  await click(row("/homely.md"));
  await until(`!!document.querySelector('#artifacts [data-tab="/homely.md"]')`, 10000);
  await ev(`([...document.querySelectorAll("#threads .thread")].find((b) => b.dataset.thread).click(), true)`);
  await until(`!document.body.classList.contains("file-main")`, 10000);
  await focusRow(row("/homely.md"));
  await key("F2", { vk: 113 });
  await typeName("homelier.md", true);
  await until(`!!${row("/homelier.md")}`, 10000);
  await ev(`(document.querySelector("#brand").click(), true)`);
  ok("FT-rename-home", await until(`!!document.querySelector('#artifacts .tab-wrap.on [data-tab="/homelier.md"]') && [...document.querySelectorAll('#artifacts h1')].some((h) => h.textContent.trim() === "Homely")`, 10000).catch(() => false), "open in Home and renamed while a chat is shown: Home shows it still", await ev(`[location.href, [...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab)]`));
  // (two files of one name open in Home, and one of another)
  const pair = ["/morning", "/evening"];
  await ev(`(document.querySelector('#artifacts [data-tab="/homelier.md"]').dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
  for (const dir of pair) {
    const path = dir + "/talk.txt", tab = `document.querySelector('#artifacts [data-tab="${path}"]')`;
    await ev(`${REG}.mkdir("${dir}").then(() => true)`);
    await make(path, dir);
    await until(`!!${row(dir)}`, 10000);
    await click(row(dir));
    await until(`!!${row(path)}`, 10000);
    await click(row(path));
    await until(`!!${tab}`, 10000);
    if (dir === pair[0]) await ev(`(${tab}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`);
  }
  const labels = await ev(`[...document.querySelectorAll('#artifacts [data-tab]')].map((b) => [b.dataset.tab, b.title, b.getAttribute("aria-label"), b.nextElementSibling.title, b.nextElementSibling.getAttribute("aria-label")])`);
  const talks = labels.filter(([p]) => p.endsWith("/talk.txt")), rest = labels.filter(([p]) => !p.endsWith("/talk.txt"));
  ok("FT-tab-where", talks.length === 2 && talks.every(([p, ...words]) => words.every((w) => w?.includes(p))) && rest.length > 0 && rest.every(([p, title, name]) => !title.includes(p) && name === null), "two tabs of one name: each says on hover, and to a screen reader, where its file lies, its ✕ too; another tab doesn't", labels);
  ok("FT-back-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  // ---- the classic UI: its file browser, as before; no tree
  await fresh("&ui=classic");
  await until(`!!document.querySelector('#side-files-body .sbfiles')`, 20000);
  ok("FT-classic", (await ev(`document.querySelectorAll('#side-files-body .ft-row').length`)) === 0, "the classic UI: the file browser, no tree");
  ok("FT-classic-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(upDir, { recursive: true, force: true });
}
process.exit(code);
