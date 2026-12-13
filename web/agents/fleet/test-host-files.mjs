// ci: web-runner order=357 runner=bun chrome
// A host's files on the hosts page (web/agents/fleet/host-files.ts, Dec 12 GPU path piece 9): the pane mounted on a
// stand-in for the host's `files` stream with the provider's verb shapes (sagebrush-agent files-provider.mjs). Folders
// list page by page, folders first, dot-names hidden until asked; a .py opens highlighted as text only; Save writes over
// the revision read (base); a change on the host meanwhile is a conflict (Reload, Overwrite over the new revision, Save
// as a copy, never over a file); a file over one request's bound is read in ranges and saved staged; one over the host's
// advertised stage bound, or not UTF-8, opens read-only; New file never writes over one; a stream that ended is opened
// again; a host's error is shown as text.
//   CHROME=google-chrome bun web/agents/fleet/test-host-files.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const out = mkdtempSync(join(tmpdir(), "sb-host-files-"));
const built = await Bun.build({ entrypoints: [join(here, "host-files.ts")], outdir: out, naming: "[name].js", target: "browser", format: "esm" });
if (!built.success) {
  console.error(built.logs.join("\n"));
  process.exit(1);
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>host files test</title><div id="box" style="width:700px;height:700px"></div>
<script type="module">
import { mountHostFiles } from "/host-files.js";
// (the host's home: path -> text (a file), null (a folder), or {base64, size} (not text); revisions bump on each write)
const disk = new Map([
  ["/train.py", "import torch\\nprint(torch.cuda.is_available())\\n"], ["/data", null], ["/data/notes.txt", "n"], ["/data/model.bin", { base64: "/w==", size: 1 }],
  ["/.bashrc", "x"], ["/evil.py", "# <img src=x onerror=window.pwned=1>\\n"], ["/big.py", "x".repeat(600 * 1024)], ["/many", null],
]);
for (let i = 0; i < 2500; i++) disk.set("/many/f" + String(i).padStart(4, "0") + ".txt", "");
let tick = 1;
const revs = new Map();
const rev = (p) => { if (!revs.has(p)) revs.set(p, "r" + tick++); return revs.get(p); };
const sizeOf = (v) => (v === null ? 0 : typeof v === "string" ? new TextEncoder().encode(v).length : v.size);
const entry = (p) => ({ path: p, kind: disk.get(p) === null ? "folder" : "file", size: sizeOf(disk.get(p)), mtime_ms: 0, revision: disk.get(p) === null ? "dir" : rev(p) });
const fail = (code, detail) => { throw Object.assign(new Error(code), { code, detail }); };
const parentOf = (p) => p.slice(0, Math.max(1, p.lastIndexOf("/")));
window.calls = [];
window.opens = 0;
window.endNext = false;
window.failVerb = null;
const PAGE = 2000;
const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const stages = new Map();
window.stageLog = [];
// (a held verb answers when released; every request and answer over the files stream's 1 MiB cap ends the stream)
window.holdVerb = null;
const call = async (verb, params) => {
  const r = await call0(verb, params);
  if (JSON.stringify(r).length > 1024 * 1024) { window.capClosed = (window.capClosed ?? 0) + 1; fail("closed"); }
  return r;
};
const call0 = async (verb, params) => {
  calls.push({ verb, params });
  if (JSON.stringify({ verb, params }).length > 1024 * 1024) { window.capClosed = (window.capClosed ?? 0) + 1; fail("closed"); }
  if (window.holdVerb === verb) { window.holdVerb = null; await new Promise((r) => (window.releaseHeld = r)); }
  if (window.endNext) { window.endNext = false; fail("closed"); }
  if (window.failVerb === verb) fail("io", "<b>bold</b>");
  if (verb === "workspace.list") {
    const f = params.folder, pre = f === "/" ? "/" : f + "/";
    if (f !== "/" && disk.get(f) !== null) fail("not_found");
    const all = [...disk.keys()].filter((p) => p.startsWith(pre) && p !== f && !p.slice(pre.length).includes("/")).sort();
    const from = params.cursor ? Number(params.cursor) : 0;
    return { entries: all.slice(from, from + PAGE).map(entry), cursor: from + PAGE < all.length ? String(from + PAGE) : null };
  }
  if (verb === "workspace.read") {
    const v = disk.get(params.path);
    if (v === undefined) fail("not_found");
    if (v !== null && typeof v === "object") return { entry: entry(params.path), content: { base64: v.base64 }, offset: 0, eof: true };
    const bytes = new TextEncoder().encode(v), R = 512 * 1024;
    if ("offset" in params) {
      if (params.length > R) fail("too_large");
      window.ranged = (window.ranged ?? 0) + 1;
      if (window.onRange) window.onRange(params);
      const part = bytes.subarray(params.offset, params.offset + params.length);
      return { entry: entry(params.path), content: { base64: b64(part) }, offset: params.offset, eof: params.offset + part.length >= bytes.length };
    }
    if (bytes.length > R) return { entry: entry(params.path), content: { base64: b64(bytes.subarray(0, R)) }, offset: 0, eof: false };
    return { entry: entry(params.path), content: { text: v }, offset: 0, eof: true };
  }
  if (verb === "workspace.write") {
    const p = params.path, has = disk.has(p), st = params.stage;
    const bytesOf = (c) => (typeof c.text === "string" ? new TextEncoder().encode(c.text) : Uint8Array.from(atob(c.base64), (x) => x.charCodeAt(0)));
    const check = () => {
      if (disk.get(p) === null) fail("is_folder");
      if (!("base" in params) && has) fail("conflict", entry(p));
      if ("base" in params && (!has || rev(p) !== params.base)) fail("conflict", has ? entry(p) : null);
      if (!disk.has(parentOf(p)) && parentOf(p) !== "/") fail("not_found");
    };
    const u = bytesOf(params.content);
    if (u.length > 512 * 1024) fail("too_large");
    if (st) {
      stageLog.push({ part: st.part, last: !!st.last, base: params.base, path: p, n: u.length });
      if (st.part === 0) { if (stages.has(st.id)) fail("bad_form"); check(); stages.set(st.id, { path: p, base: params.base, parts: [u] }); }
      else { const g = stages.get(st.id); if (!g || g.path !== p || "base" in params || g.parts.length !== st.part) fail("bad_form", "no such stage"); g.parts.push(u); }
      if (!st.last) return { stage: st.id, size: 0, next: st.part + 1 };
      const g = stages.get(st.id); stages.delete(st.id);
      if (g.base !== undefined && rev(p) !== g.base) fail("conflict", entry(p));
      const all = new Uint8Array(g.parts.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of g.parts) { all.set(x, at); at += x.length; }
      disk.set(p, new TextDecoder("utf-8", { ignoreBOM: true }).decode(all)); revs.set(p, "r" + tick++);
      return entry(p);
    }
    check();
    disk.set(p, new TextDecoder("utf-8", { ignoreBOM: true }).decode(u)); revs.set(p, "r" + tick++);
    return entry(p);
  }
  fail("bad_form");
};
window.disk = disk;
window.revs = revs;
window.__call = call;
window.hostWrite = (p, text) => { disk.set(p, text); revs.set(p, "r" + tick++); };
window.nClosed = 0;
window.view = mountHostFiles(document.getElementById("box"), async () => { opens++; return { call, close: () => { nClosed++; } }; });
window.rows = () => [...document.querySelectorAll(".hf-row")].map((r) => r.dataset.path);
window.row = (p) => document.querySelector('.hf-row[data-path="' + CSS.escape(p) + '"]');
window.btn = (t) => [...document.querySelectorAll(".hfiles button")].find((b) => b.textContent.includes(t));
window.ta = () => document.querySelector(".hf-edit textarea");
window.type = (s) => { const t = ta(); t.value = s; t.dispatchEvent(new Event("input")); };
window.st = () => document.querySelector(".hf-status")?.textContent ?? "";
window.errText = () => { const e = document.querySelector(".hf-err"); return e && !e.hidden ? e.textContent : ""; };
window.mountHostFiles = mountHostFiles;
window.ready = true;
</script>`);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/") return new Response(readFileSync(join(out, "index.html")), { headers: { "content-type": "text/html" } });
  if (p === "/host-files.js") return new Response(readFileSync(join(out, "host-files.js")), { headers: { "content-type": "text/javascript" } });
  return new Response("not found", { status: 404 });
} });

let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-host-files-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
// (the whole suite bounded too: past 120 s it fails, Chrome killed)
setTimeout(() => { console.error("FAIL: the suite didn't end in 120 s"); try { chrome.kill("SIGKILL"); } catch {} process.exit(1); }, 120_000).unref();
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
try {
  if (!port) port = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((x) => x.type === "page")) break; } catch {} await sleep(100); }
  const page = targets?.find((x) => x.type === "page");
  if (!page) throw new Error("Chrome showed no page in 30 s");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  // (every wait bounded: the socket's open, each call (CALL_MS), and a closed or failed socket ends every call waiting)
  const CALL_MS = 15000;
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("the DevTools socket didn't open in 10 s")), 10000); ws.onopen = () => { clearTimeout(t); ok(); }; ws.onerror = () => { clearTimeout(t); no(new Error("the DevTools socket failed to open")); }; });
  let n = 0;
  const waiting = new Map(), errors = [];
  const endAll = (why) => { for (const [, w] of waiting) w.no(new Error(why)); waiting.clear(); };
  ws.onclose = () => endAll("the DevTools socket closed");
  ws.onerror = () => endAll("the DevTools socket failed");
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { waiting.delete(id); no(new Error(`${method} got no answer in ${CALL_MS} ms`)); }, CALL_MS);
    waiting.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id).ok(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  };
  await send("Runtime.enable");
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r?.result?.value; };
  const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(100); } return false; };
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  await until(() => ev("window.ready === true").catch(() => false), 30000);
  if (!(await ev("window.ready === true").catch(() => false))) throw new Error("page not ready: " + JSON.stringify(errors));
  await until(() => ev("rows().length > 0"));
  const lastWrite = () => ev("JSON.stringify(calls.filter((c) => c.verb === 'workspace.write').at(-1)?.params ?? null)");

  // the home: folders first, then files by name, dot-names hidden; Show hidden reveals them
  check(JSON.stringify(await ev("rows()")) === JSON.stringify(["/data", "/many", "/big.py", "/evil.py", "/train.py"]), "the home's rows, folders first, no dot-name: " + JSON.stringify(await ev("rows()")));
  await ev("btn('Show hidden').click()");
  check(await until(() => ev("rows().includes('/.bashrc')")), "Show hidden shows dot-names");
  await ev("btn('Show hidden').click()");
  await until(() => ev("!rows().includes('/.bashrc')"));
  // a folder, page by page (2,500 entries in pages of 2,000), then Up
  await ev("row('/many').click()");
  check(await until(() => ev("rows().length === 2500")), "a folder's pages are all listed: " + (await ev("rows().length")));
  check((await ev("calls.filter((c) => c.verb === 'workspace.list' && c.params.cursor).length")) === 1, "…the second page read with the first's cursor");
  // (past the cap: an exact count of what was read past it, said as "at least" while pages are left unread; dot-names
  //  left out before the cap, so 5,000 of them never hide a visible file)
  await ev("(() => { for (let i = 0; i < 6900; i++) disk.set('/cap/f' + String(i).padStart(5, '0'), ''); disk.set('/cap', null); for (let i = 0; i < 5000; i++) disk.set('/dots/.d' + String(i).padStart(5, '0'), ''); disk.set('/dots', null); disk.set('/dots/zz.txt', ''); return 1; })()");
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/cap')"));
  await ev("row('/cap').click()");
  await until(() => ev("rows().length === 5000"));
  check((await ev("document.querySelector('.hf-list .hf-note:last-child')?.textContent")) === "At least 1000 more not shown", "past the cap: the count read, said as at least: " + (await ev("document.querySelector('.hf-list .hf-note:last-child')?.textContent")));
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/dots')"));
  await ev("row('/dots').click()");
  check(await until(() => ev("JSON.stringify(rows()) === JSON.stringify(['/dots/zz.txt'])")), "5,000 dot-names before a visible file: the file shows: " + JSON.stringify(await ev("rows().slice(0, 3)")));
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/many')"));
  await ev("row('/many').click()");
  await until(() => ev("rows().length === 2500"));
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/train.py')"));
  await ev("row('/data').click()");
  await until(() => ev("rows().includes('/data/notes.txt')"));
  check(await ev("row('/data/model.bin').classList.contains('dim')"), "a file the editor doesn't open is dimmed");
  await ev("(row('/data/model.bin').click(), 1)");
  await sleep(200);
  check(!(await ev("!!ta()")), "…and clicking it opens nothing");
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/train.py')"));

  // a .py: highlighted, as text only
  await ev("row('/evil.py').click()");
  await until(() => ev("!!ta() && ta().value.length > 0"));
  check(!(await ev("!!document.querySelector('.hf-edit pre img') || !!window.pwned")), "a file's text is drawn as text, never as HTML");
  check((await ev("document.querySelector('.hf-edit pre').textContent")).includes("<img src=x"), "…its text shown as it is");
  check(await ev("!!document.querySelector('.hf-edit pre .hc')"), "a .py is highlighted (its comment)");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));

  // edit and save over the revision read
  await ev("row('/train.py').click()");
  await until(() => ev("!!ta() && ta().value.includes('torch')"));
  const r0 = await ev("revs.get('/train.py')");
  check((await ev("st()")) === "Saved" && (await ev("btn('Save').disabled")), "opened: Saved, nothing to save");
  await ev("type('import torch\\nx = 1\\n')");
  check((await ev("st()")) === "Not saved" && !(await ev("btn('Save').disabled")), "an edit: Not saved, Save enabled");
  await ev("ta().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))");
  check(await until(() => ev("st() === 'Saved'")), "Ctrl-S saves: " + (await ev("st()")));
  const w1 = JSON.parse(await lastWrite());
  check(w1.base === r0 && atob(w1.content.base64) === "import torch\nx = 1\n", "…written over the revision read: " + JSON.stringify(w1));
  check((await ev("disk.get('/train.py')")) === "import torch\nx = 1\n", "…and the host has it");
  // a second save uses the revision the first returned
  await ev("type('y = 2\\n')");
  await ev("btn('Save').click()");
  await until(() => ev("st() === 'Saved'"));
  check(JSON.parse(await lastWrite()).base !== r0, "the next save is over the revision the last save returned");
  // Tab inserts spaces
  await ev("(ta().setSelectionRange(0, 0), ta().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })), 1)");
  check((await ev("ta().value")).startsWith("    y = 2"), "Tab indents with four spaces");

  // a change on the host meanwhile: a conflict, never written over
  await ev("hostWrite('/train.py', 'theirs\\n')");
  await ev("btn('Save').click()");
  check(await until(() => ev("!document.querySelector('.hf-bar').hidden")), "a change on the host: the conflict bar");
  check((await ev("disk.get('/train.py')")) === "theirs\n", "…and theirs isn't written over");
  // Save mine as a copy: a new name, theirs kept
  await ev("btn('as a copy').click()");
  check(await until(() => ev("disk.has('/train (my copy).py')")), "Save as a copy writes a new file");
  check((await ev("disk.get('/train (my copy).py')")).startsWith("    y = 2") && (await ev("disk.get('/train.py')")) === "theirs\n", "…with mine, theirs untouched");
  check(JSON.parse(await lastWrite()).base === undefined, "…written as a new file (no base: never over one)");
  check(await until(() => ev("st().includes('my copy')")), "…and opened, saying so: " + (await ev("st()")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // Overwrite: over the revision the host just reported
  await ev("row('/train.py').click()");
  await until(() => ev("ta()?.value === 'theirs\\n'"));
  await ev("(type('mine\\n'), hostWrite('/train.py', 'theirs2\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  const seen = await ev("revs.get('/train.py')");
  await ev("btn('Overwrite').click()");
  check(await until(() => ev("disk.get('/train.py') === 'mine\\n'")), "Overwrite writes mine");
  check(JSON.parse(await lastWrite()).base === seen, "…over the revision the host reported, not blindly");
  // Reload: theirs, mine dropped
  await ev("(type('dropped\\n'), hostWrite('/train.py', 'theirs3\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("btn('Reload').click()");
  check(await until(() => ev("ta()?.value === 'theirs3\\n' && st() === 'Saved'")), "Reload shows theirs");
  // (a second copy, the first name taken: the next free one, never over the first)
  await ev("(type('second\\n'), hostWrite('/train.py', 'theirs4\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("btn('as a copy').click()");
  check(await until(() => ev("disk.get('/train (my copy 2).py') === 'second\\n'")), "a second copy takes the next free name");
  check((await ev("disk.get('/train (my copy).py')")).startsWith("    y = 2"), "…the first copy untouched");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  await ev("row('/train.py').click()");
  await until(() => ev("ta()?.value === 'theirs4\\n'"));

  // (deleted on the host while edited: Save is a conflict, and the bar's write recreates it as a new file, mine kept)
  await ev("(type('kept\\n'), disk.delete('/train.py'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  check((await ev("btn('was deleted')?.textContent ?? ''")).includes("deleted"), "a file deleted on the host: the bar says so");
  check((await ev("ta().value")) === "kept\n", "…and mine stays in the editor");
  await ev("btn('was deleted').click()");
  check(await until(() => ev("disk.get('/train.py') === 'kept\\n' && st() === 'Saved'")), "…its button writes mine back: " + (await ev("st()")) + " " + (await ev("errText()")));
  check(JSON.parse(await lastWrite()).base === undefined, "…as a new file (no base), never over one made meanwhile");
  check((await ev("ta().value")) === "kept\n", "…and the editor still has it");
  // (and if a file was made there meanwhile: refused as a conflict again, mine still kept)
  await ev("(type('kept2\\n'), disk.delete('/train.py'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden && !!btn('was deleted')"));
  await ev("(hostWrite('/train.py', 'made meanwhile\\n'), btn('was deleted').click(), 1)");
  await sleep(300);
  check((await ev("disk.get('/train.py')")) === "made meanwhile\n" && (await ev("ta().value")) === "kept2\n", "a file made there meanwhile isn't written over, and mine stays");
  await ev("btn('Reload').click()");
  await until(() => ev("ta()?.value === 'made meanwhile\\n'"));
  // (Save as a copy: an error other than a taken name stops at once, said, one attempt)
  await ev("(type('c\\n'), hostWrite('/train.py', 'theirs4\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  const nw = await ev("calls.filter((c) => c.verb === 'workspace.write').length");
  await ev("(window.failVerb = 'workspace.write', btn('as a copy').click(), 1)");
  check(await until(() => ev("errText().includes('(io)')")), "a copy failing for another reason says why");
  check((await ev("calls.filter((c) => c.verb === 'workspace.write').length")) === nw + 1, "…after one attempt, not twenty");
  await ev("(window.failVerb = null, btn('Reload').click(), 1)");
  await until(() => ev("ta()?.value === 'theirs4\\n'"));

  // leaving with unsaved edits asks; Cancel keeps the editor
  await ev("(type('unsaved\\n'), window.confirm = () => false, btn('Files').click(), 1)");
  await sleep(200);
  check(await ev("!!ta() && ta().value === 'unsaved\\n'"), "leaving with unsaved edits asks; Cancel keeps them");
  check(await ev("view.dirty()"), "…and the view says it's dirty (the page asks before leaving)");
  await ev("(window.confirm = () => true, btn('Files').click(), 1)");
  await until(() => ev("rows().includes('/train.py')"));
  check(!(await ev("view.dirty()")), "left: not dirty");

  // a file over one request's bound (600 KiB): read in ranges, editable, saved as a staged write
  await ev("(window.ranged = 0, row('/big.py').click(), 1)");
  check(await until(() => ev("!!ta() && ta().value.length === 600 * 1024")), "a 600 KiB file is read whole, in ranges: " + (await ev("ta()?.value.length")));
  check((await ev("ranged")) === 2 && !(await ev("ta().readOnly")) && (await ev("errText()")) === "", "…two ranges, editable, no note");
  const bigRev = await ev("revs.get('/big.py')");
  await ev("(stageLog.length = 0, type('y' + ta().value.slice(1) + 'tail'), btn('Save').click(), 1)");
  check(await until(() => ev("st() === 'Saved'")), "its save lands: " + (await ev("st()")) + " " + (await ev("errText()")));
  const log = await ev("stageLog");
  check(log.length === 2 && log[0].part === 0 && log[0].base === bigRev && log[1].last && log[1].base === undefined && log[1].path === "/big.py", "…as a staged write: two parts, base on part 0 only, the last committing: " + JSON.stringify(log));
  check((await ev("disk.get('/big.py').length")) === 600 * 1024 + 4 && (await ev("disk.get('/big.py').startsWith('yx') && disk.get('/big.py').endsWith('tail')")), "…and the host has the whole new text");
  // (a change on the host between the staged save's start and its commit: a conflict, nothing written)
  await ev("(type('z' + ta().value.slice(1)), hostWrite('/big.py', 'q'.repeat(600 * 1024)), btn('Save').click(), 1)");
  check(await until(() => ev("!document.querySelector('.hf-bar').hidden")), "a staged save over a changed file is a conflict");
  check((await ev("disk.get('/big.py')[0]")) === "q", "…theirs kept");
  await ev("btn('Reload').click()");
  await until(() => ev("ta()?.value[0] === 'q'"));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (a change between ranges: read again, all of one revision)
  await ev("(window.onRange = (p) => { if (p.offset > 0 && !window.bumped) { window.bumped = true; hostWrite('/big.py', 'w'.repeat(600 * 1024)); } }, row('/big.py').click(), 1)");
  check(await until(() => ev("ta()?.value.length === 600 * 1024 && ta().value[0] === 'w' && ta().value.at(-1) === 'w'")), "a change between ranges is read again, never a mix of two revisions");
  await ev("(window.onRange = null, btn('Files').click(), 1)");
  await until(() => ev("rows().includes('/train.py')"));
  await ev("(disk.set('/blob.py', { base64: '/w==', size: 1 }), btn('Up').disabled || btn('Up').click(), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/blob.py')"));
  await ev("row('/blob.py').click()");
  check(await until(() => ev("errText().includes('not UTF-8')")), "a file that isn't UTF-8 text opens read-only: " + (await ev("errText()")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));

  // New file: written with no base (never over a file), then opened; a taken name is refused
  await ev("(window.prompt = () => 'new.py', window.alerts = [], window.alert = (m) => alerts.push(m), btn('New file').click(), 1)");
  check(await until(() => ev("disk.get('/new.py') === '' && !!ta()")), "New file makes an empty file and opens it");
  check(JSON.parse(await lastWrite()).base === undefined, "…written with no base");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/new.py')"));
  await ev("(window.prompt = () => 'train.py', btn('New file').click(), 1)");
  check(await until(() => ev("alerts.length === 1")), "New file with a taken name is refused: " + JSON.stringify(await ev("alerts")));
  check((await ev("disk.get('/train.py')")) === "theirs4\n", "…and the file there is untouched");
  await ev("(window.prompt = () => 'a/b.py', btn('New file').click(), 1)");
  check(await until(() => ev("alerts.length === 2")) && !(await ev("disk.has('/a/b.py')")), "a name with a slash is refused");

  // a stream that ended: the next verb opens a new one (getFiles again), the old one closed
  const o0 = await ev("opens");
  await ev("(window.endNext = true, btn('Show hidden').click(), 1)");
  await until(() => ev("errText().length > 0"));
  check((await ev("errText()")).includes("closed"), "a stream that ended says so: " + (await ev("errText()")));
  await ev("btn('Show hidden').click()");
  check(await until(() => ev("rows().includes('/train.py')")), "the next verb lists again");
  check((await ev("opens")) === o0 + 1 && (await ev("nClosed")) >= 1, "…on a new stream from getFiles, the old one closed: " + JSON.stringify({ o0, opens: await ev("opens"), nClosed: await ev("nClosed") }));

  // a host's error: said by its code, as text; its detail never drawn as HTML
  await ev("row('/train.py').click()");
  await until(() => ev("!!ta()"));
  await ev("(type('z\\n'), window.failVerb = 'workspace.write', btn('Save').click(), 1)");
  check(await until(() => ev("errText().includes('(io)')")), "a host's error is said by its code: " + (await ev("errText()")));
  check(!(await ev("!!document.querySelector('.hfiles b b, .hf-err b')")), "…its detail never drawn as HTML");
  check((await ev("st()")) === "Not saved", "…and the edit stays unsaved");
  await ev("(window.failVerb = null, btn('Save').click(), 1)");
  check(await until(() => ev("st() === 'Saved' && disk.get('/train.py') === 'z\\n'")), "the next save lands");

  // (Codex round 1) the editor is read-only while the file is read, and while a save or a copy is out
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  await ev("(window.holdVerb = 'workspace.read', row('/train.py').click(), 1)");
  await until(() => ev("!!ta()"));
  check(await ev("ta().readOnly"), "nothing can be typed while the file is being read");
  await ev("releaseHeld()");
  await until(() => ev("!ta().readOnly && ta().value.length > 0"));
  await ev("(type('locked\\n'), window.holdVerb = 'workspace.write', btn('Save').click(), 1)");
  await until(() => ev("st() === 'Saving…'"));
  check(await ev("ta().readOnly"), "the editor is read-only while a save is out");
  await ev("releaseHeld()");
  await until(() => ev("st() === 'Saved' && !ta().readOnly"));
  await ev("(type('copying\\n'), hostWrite('/train.py', 'other\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("(window.holdVerb = 'workspace.write', btn('as a copy').click(), 1)");
  await sleep(100);
  check(await ev("ta().readOnly"), "…and while a copy is out, so nothing typed then is dropped");
  const tabbed = await ev("(() => { const t = ta(), v = t.value; t.setSelectionRange(0, 0); const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); t.dispatchEvent(e); return t.value === v; })()");
  check(tabbed, "Tab changes nothing while the editor is read-only (a copy out)");
  await ev("releaseHeld()");
  await until(() => ev("st().includes('my copy')"));
  // (a copy still out when the person opens another file and types there: that file and its draft stay)
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  await ev("row('/train.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly"));
  await ev("(type('copy me\\n'), hostWrite('/train.py', 'theirs5\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("(window.holdVerb = 'workspace.write', btn('as a copy').click(), 1)");
  await sleep(100);
  await ev("(window.confirm = () => true, btn('Files').click(), 1)");
  await until(() => ev("rows().includes('/evil.py')"));
  await ev("row('/evil.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly"));
  await ev("(type('second draft'), releaseHeld(), 1)");
  await sleep(400);
  check((await ev("ta().value")) === "second draft" && (await ev("st()")) === "Not saved" && (await ev("document.querySelector('.hfiles b')?.textContent")) === "evil.py", "a copy finishing after the person opened another file leaves that file and its draft alone: " + JSON.stringify({ v: await ev("ta().value"), st: await ev("st()") }));
  check(await ev("[...disk.keys()].some((k) => k.startsWith('/train (my copy') && disk.get(k) === 'copy me\\n')"), "…and the copy is made");
  await ev("(type(disk.get('/evil.py')), 1)");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (Ctrl-S with nothing changed writes nothing)
  await ev("row('/train.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly"));
  const nw3 = await ev("calls.filter((c) => c.verb === 'workspace.write').length"), rv = await ev("revs.get('/train.py')");
  await ev("ta().dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))");
  await sleep(200);
  check((await ev("calls.filter((c) => c.verb === 'workspace.write').length")) === nw3 && (await ev("revs.get('/train.py')")) === rv, "Ctrl-S on an unchanged file writes nothing");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (CRLF kept: one line changed, every other line ending as it was; mixed endings open read-only)
  await ev("(hostWrite('/crlf.py', 'x = 1\\r\\ny = 2\\r\\n'), hostWrite('/mixed.py', 'a\\r\\nb\\n'), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/crlf.py')"));
  await ev("row('/crlf.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly && ta().value.includes('y = 2')"));
  await ev("(type(ta().value.replace('2', '3')), btn('Save').click(), 1)");
  await until(() => ev("st() === 'Saved'"));
  check((await ev("disk.get('/crlf.py')")) === "x = 1\r\ny = 3\r\n", "a CRLF file keeps its line endings: " + JSON.stringify(await ev("disk.get('/crlf.py')")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/mixed.py')"));
  await ev("row('/mixed.py').click()");
  check(await until(() => ev("errText().includes('mixed line endings')")), "a file mixing CRLF and LF opens read-only: " + (await ev("errText()")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (a UTF-8 BOM survives an edit)
  await ev("(hostWrite('/bom.py', '\\ufeffx = 1\\n'), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/bom.py')"));
  await ev("row('/bom.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly && ta().value.includes('x = 1')"));
  await ev("(type(ta().value.replace('1', '2')), btn('Save').click(), 1)");
  await until(() => ev("st() === 'Saved'"));
  check((await ev("disk.get('/bom.py')")) === "\ufeffx = 2\n", "a UTF-8 BOM survives an edit: " + JSON.stringify(await ev("disk.get('/bom.py')")));
  await ev("(type('# note\\n' + ta().value), btn('Save').click(), 1)");
  await until(() => ev("st() === 'Saved'"));
  check((await ev("disk.get('/bom.py')")) === "\ufeff# note\nx = 2\n", "a line typed before the first keeps the BOM at byte zero: " + JSON.stringify(await ev("disk.get('/bom.py')")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (512 KiB of characters JSON escapes: read and saved within the stream's cap, base64 both ways)
  await ev("(window.capClosed = 0, hostWrite('/quotes.py', '# ' + '\"'.repeat(512 * 1024 - 2)), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/quotes.py')"));
  await ev("row('/quotes.py').click()");
  check(await until(() => ev("!!ta() && ta().value.length === 512 * 1024 && !ta().readOnly")), "a 512 KiB file of quotes opens editable: " + (await ev("errText()")));
  await ev("(type(ta().value.slice(0, -1) + 'x'), btn('Save').click(), 1)");
  check(await until(() => ev("st() === 'Saved'")), "…and saves: " + (await ev("errText()")));
  check((await ev("capClosed")) === 0 && (await ev("disk.get('/quotes.py').endsWith('\"x')")), "…with no message over the stream's cap");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (a copy's name: past a folder with the first name, and within 255 bytes for a long name)
  await ev("(disk.set('/taken (my copy).py', null), hostWrite('/taken.py', 'a\\n'), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/taken.py')"));
  await ev("row('/taken.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly"));
  await ev("(type('mine\\n'), hostWrite('/taken.py', 'theirs\\n'), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("btn('as a copy').click()");
  check(await until(() => ev("disk.get('/taken (my copy 2).py') === 'mine\\n'")), "a folder with the copy's name is passed over: " + (await ev("errText()")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/taken.py')"));
  const long = "L".repeat(246) + ".py";
  await ev(`(hostWrite('/${long}', 'a\\n'), btn('Show hidden').click(), 1)`);
  await ev("btn('Show hidden').click()");
  await until(() => ev(`rows().includes('/${long}')`));
  await ev(`row('/${long}').click()`);
  await until(() => ev("!!ta() && !ta().readOnly"));
  await ev(`(type('mine\\n'), hostWrite('/${long}', 'theirs\\n'), btn('Save').click(), 1)`);
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("btn('as a copy').click()");
  check(await until(() => ev("[...disk.keys()].some((k) => k.includes('(my copy)') && k.startsWith('/LLL') && new TextEncoder().encode(k.slice(1)).length <= 255)")), "a long name's copy fits 255 bytes: " + (await ev("errText()")));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (New file, then another folder chosen before it's made: that folder stays open)
  await ev("(window.prompt = () => 'late.py', window.holdVerb = 'workspace.write', btn('New file').click(), 1)");
  await sleep(100);
  await ev("row('/data').click()");
  await until(() => ev("rows().includes('/data/notes.txt')"));
  await ev("releaseHeld()");
  await sleep(300);
  check(await ev("disk.has('/late.py') && !ta() && rows().includes('/data/notes.txt')"), "a new file made after the person went elsewhere isn't opened over it");
  await ev("btn('Up').click()");
  await until(() => ev("rows().includes('/train.py')"));
  // (the highlighting follows the textarea's scroll exactly, at the far bottom right too)
  await ev(`hostWrite('/wide.py', Array.from({ length: 200 }, (_, i) => '# ' + 'w'.repeat(160) + i).join('\\n'))`);
  await ev("(btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/wide.py')"));
  await ev("row('/wide.py').click()");
  await until(() => ev("!!ta() && !ta().readOnly"));
  const sc = await ev("(() => { const t = ta(); t.scrollTop = 1e9; t.scrollLeft = 1e9; t.dispatchEvent(new Event('scroll')); const m = /translate\\((-?[\\d.]+)px, (-?[\\d.]+)px\\)/.exec(document.querySelector('.hf-edit pre').style.transform); return { sl: t.scrollLeft, st: t.scrollTop, x: m && -Number(m[1]), y: m && -Number(m[2]) }; })()");
  check(sc.st > 0 && sc.sl > 0 && sc.x === sc.sl && sc.y === sc.st, "the highlighting moves exactly with the textarea's scroll: " + JSON.stringify(sc));
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/train.py')"));

  // the host's advertised bounds: a stage bound below a file's size makes it read-only, said with that bound, never read
  // past its first range; a file within it stays editable
  await ev("view.destroy()");
  await ev("(window.view = mountHostFiles(document.getElementById('box'), async () => ({ call: (v, p) => __call(v, p), close() {}, limits: { stageMax: 700 * 1024 } })), 1)");
  await until(() => ev("rows().includes('/big.py')"));
  await ev("(disk.set('/huge.py', 'h'.repeat(800 * 1024)), btn('Show hidden').click(), 1)");
  await ev("btn('Show hidden').click()");
  await until(() => ev("rows().includes('/huge.py')"));
  await ev("(window.ranged = 0, row('/huge.py').click(), 1)");
  check(await until(() => ev("errText().includes('Read-only') && errText().includes('700 KiB')")), "over the host's advertised stage bound: read-only, saying it: " + (await ev("errText()")));
  check((await ev("ranged")) === 1, "…and never read past its first range");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/big.py')"));
  await ev("row('/big.py').click()");
  check(await until(() => ev("!!ta() && ta().value.length === 600 * 1024 && !ta().readOnly")), "a file within the advertised bound stays editable");
  // (a save over the bound in force: refused here, nothing sent, mine kept)
  const nw2 = await ev("calls.filter((c) => c.verb === 'workspace.write').length");
  await ev("(type('v'.repeat(750 * 1024)), btn('Save').click(), 1)");
  check(await until(() => ev("errText().includes('too_large')")), "a save over the bound in force is refused here: " + (await ev("errText()")));
  check((await ev("calls.filter((c) => c.verb === 'workspace.write').length")) === nw2 && (await ev("ta().value.length")) === 750 * 1024, "…nothing sent, the text kept");
  await ev("(hostWrite('/big.py', 'q'.repeat(600 * 1024)), window.capClosed = 0, 1)");
  await ev("(btn('Save').click(), 1)");
  await sleep(200);
  await ev("(type('v'.repeat(600 * 1024)), btn('Save').click(), 1)");
  await until(() => ev("!document.querySelector('.hf-bar').hidden"));
  await ev("type('v'.repeat(750 * 1024))");
  const nw4 = await ev("calls.filter((c) => c.verb === 'workspace.write').length");
  await ev("btn('as a copy').click()");
  check(await until(() => ev("errText().includes('too_large')")), "Save as a copy over the bound in force is refused here too: " + (await ev("errText()")));
  check((await ev("calls.filter((c) => c.verb === 'workspace.write').length")) === nw4, "…nothing sent");
  await ev("window.confirm = () => true");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/big.py')"));
  await ev("view.destroy()");
  await ev("(window.view = mountHostFiles(document.getElementById('box'), async () => ({ call: (v, p) => __call(v, p), close() {}, limits: { stageMax: -1, readMax: 'x' } })), 1)");
  await until(() => ev("rows().includes('/big.py')"));
  await ev("row('/huge.py').click()");
  check(await until(() => ev("!!ta() && ta().value.length === 800 * 1024")), "an advertised bound that isn't a positive whole number is ignored (the default applies)");
  await ev("btn('Files').click()");
  await until(() => ev("rows().includes('/big.py')"));
  await ev("view.destroy()");
  await ev("(window.view = mountHostFiles(document.getElementById('box'), async () => { opens++; return { call: (v, p) => __call(v, p), close: () => { nClosed++; } }; }), 1)");
  await until(() => ev("rows().includes('/big.py')"));

  // the heading names the machine, and follows its name once verified after the pane opened (retitle)
  await ev("view.destroy()");
  await ev("(window.machineName = '', window.view = mountHostFiles(document.getElementById('box'), async () => { opens++; return { call: (v, p) => __call(v, p), close: () => { nClosed++; } }; }, () => machineName), 1)");
  await until(() => ev("rows().includes('/big.py')"));
  const titleBefore = await ev("document.querySelector('.hf-head .hf-title')?.textContent");
  await ev("(machineName = 'planb', view.retitle(), 1)");
  const titleAfter = await ev("document.querySelector('.hf-head .hf-title')?.textContent");
  check(titleBefore === "Files on this host" && titleAfter === "Files on planb", "the heading: 'this host' until the machine's name is known, then its name, at once: " + JSON.stringify([titleBefore, titleAfter]));

  // destroy closes the stream it opened
  const c0 = await ev("nClosed");
  await ev("view.destroy()");
  await sleep(50);
  check((await ev("nClosed")) === c0 + 1 && !(await ev("!!document.querySelector('.hfiles')")), "destroy closes the stream and removes the pane");

  for (const e of errors) fails.push("page error: " + e);
  for (const e of errors) fails.push("page error: " + e);
  ws.close();
} catch (e) {
  fails.push("threw: " + (e?.stack ?? e));
} finally {
  chrome.kill();
  server.stop(true);
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(out, { recursive: true, force: true });
}
if (fails.length) {
  console.error(`FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`ok: a host's files on the hosts page, ${checks} checks`);
process.exit(0);
