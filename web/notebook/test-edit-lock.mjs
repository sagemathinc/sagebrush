// ci: web-runner order=410 runner=bun chrome
// The notebook's edit lock (notebook.js lockEdits, #6279), in headless Chromium through the real notebook component:
// a Markdown cell being written as blocks can't be typed into while the notebook is read-only (its block editor is
// closed, and opened again once editable), and holds are counted: a CoCalc reconnect's read and a sign-out each hold
// the editor; what setReadOnly asks meanwhile (the page opening the file) applies once the last hold goes, so a refused
// sign-out after the read leaves the editor editable, not stuck read-only (#7736 review round 2).
//   CHROME=google-chrome bun web/notebook/test-edit-lock.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-lock-site-")), profile = mkdtempSync(join(tmpdir(), "sb-lock-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
// (the page: one Markdown cell being written as blocks, over a store that keeps what it is given)
const PAGE = `
import { createNotebook } from "./all.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
window.run = async () => {
  const saved = [];
  const store = { load: async () => ({ name: "lock", mode: "python", cells: [{ id: "m1", type: "markdown", code: "Draft" }] }), save: async (d) => { saved.push(d); return "saved"; } };
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, {});
  await nb.attach(store);
  const cell = nb.cells()[0];
  cell.md.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  await sleep(50);
  const blockField = () => root.querySelector(".mb textarea");
  const state = () => ({ readonly: root.classList.contains("readonly"), blocks: !!root.querySelector(".mb"), taReadOnly: cell.ta.readOnly, field: blockField() ? !blockField().readOnly : false });
  const r = { opened: state() };
  // (a reconnect's hold, then a sign-out's, then the page's open setting the editor for the file (editable))
  nb.lockEdits(true);
  r.locked = state();
  nb.lockEdits(true);
  nb.setReadOnly(false);
  r.openedUnderLocks = state();
  nb.lockEdits(false);
  r.oneHoldLeft = state();
  nb.lockEdits(false);
  r.released = state();
  await sleep(50);
  // (asked read-only: a hold and its release keep it read-only)
  nb.setReadOnly(true);
  nb.lockEdits(true); nb.lockEdits(false);
  r.askedReadOnly = state();
  nb.setReadOnly(false);
  r.text = cell.ta.value;
  return r;
};
// (#7736 review round 3: asked read-only by itself, no hold: a Markdown cell's block editor open before stays shown, but
// nothing typed into it is taken and Alt+Down moves no cell, so nothing reordered or edited is saved)
window.run2 = async () => {
  const saved = [];
  const store = { load: async () => ({ name: "ro", mode: "python", cells: [{ id: "m1", type: "markdown", code: "# first" }, { id: "c1", type: "code", code: "second = 2" }, { id: "m2", type: "markdown", code: "Last" }] }), save: async (d) => { saved.push(d); return "saved"; } };
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, {});
  await nb.attach(store);
  const cell = nb.cells()[0];
  cell.md.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  await sleep(50);
  const field = () => root.querySelector(".mb textarea");
  const opened = !!field();
  nb.setReadOnly(true);
  const f = field();
  if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); document.execCommand("insertText", false, " edited"); }
  (field() ?? f)?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", altKey: true, bubbles: true, cancelable: true }));
  await sleep(700);
  const cells = nb.snapshot().cells.map((c) => c.code);
  return { opened, cells, savedCells: saved.map((d) => d.cells.map((c) => c.code)) };
};
// (#14811, #14812: a cell's menu opened, or a cell's drag begun, before the notebook is locked: neither deletes nor moves
// a cell after it; the same gestures in an editable notebook do)
window.run3 = async (how) => {
  const saved = [];
  const store = { load: async () => ({ name: "g", mode: "python", cells: [{ id: "a", type: "code", code: "1" }, { id: "b", type: "code", code: "2" }, { id: "c", type: "code", code: "3" }] }), save: async (d) => { saved.push(d.cells.map((c) => c.code).join()); return "saved"; } };
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, {});
  await nb.attach(store);
  const lock = () => { if (how === "readOnly") nb.setReadOnly(true); else if (how === "runOnly") nb.setRunOnly(true); else if (how === "hold") nb.lockEdits(true); };
  const order = () => nb.snapshot().cells.map((c) => c.code).join();
  const [a, , c] = nb.cells();
  // (a lock let go again: what was begun before it stays dropped)
  const unlock = () => { nb.setReadOnly(false); nb.setRunOnly(false); if (how === "hold") nb.lockEdits(false); };
  const drag = (type, el, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "mouse", buttons: 1, clientX: a.el.getBoundingClientRect().left + 20, clientY: y }));
  drag("pointerdown", a.el.querySelector(".gutter"), 0);
  drag("pointermove", c.el, 1e5);
  lock(); const line = [...document.querySelectorAll(".sbnb-dropline")].some((e) => !e.hidden);
  drag("pointerup", c.el, 1e5);
  const dropped = order();
  if (how) unlock();
  drag("pointerup", c.el, 1e5);
  const droppedLater = order();
  const first = nb.cells()[0], menu = [...document.querySelectorAll('[data-m="delete"]')].at(-1);
  first.menuBtn.click();
  const shown = !!menu.offsetParent;
  lock(); const still = !!menu.offsetParent;
  menu.click();
  const deleted = order();
  if (how) { first.menuBtn.click(); }
  const reopened = !!menu.offsetParent;
  await sleep(700);
  return { line, dropped, droppedLater, shown, still, deleted, reopened, saved };
};
// (locked as a drag has just begun, which dims the cell: it isn't left dimmed)
window.run4 = async (how) => {
  const nb = createNotebook(document.body.appendChild(document.createElement("div")), {});
  await nb.attach({ load: async () => ({ name: "g", mode: "python", cells: [{ id: "a", type: "code", code: "1" }] }), save: async () => "saved" });
  const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const el = nb.cells()[0].el, drag = (type, x = 0) => el.querySelector(".gutter").dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "mouse", buttons: 1, clientX: x }));
  drag("pointerdown");
  drag("pointermove", 20);
  if (how === "readOnly") nb.setReadOnly(true); else if (how === "runOnly") nb.setRunOnly(true); else if (how === "hold") nb.lockEdits(true);
  await frame();
  const during = el.classList.contains("dragging");
  drag("pointerup", 20);
  if (how === "hold") nb.lockEdits(false); nb.setReadOnly(false); nb.setRunOnly(false);
  await frame();
  return { during, after: el.classList.contains("dragging") };
};
// (a file whose output's metadata nests thousands deep opens, and is saved as it was)
window.run5 = async () => {
  const deep = JSON.parse('{"x":'.repeat(10000) + "1" + "}".repeat(10000));
  const nb = createNotebook(document.body.appendChild(document.createElement("div")), {});
  await nb.attach({ load: async () => ({ name: "g", mode: "python", cells: [{ id: "a", type: "code", code: "42", outputs: [{ output_type: "display_data", data: { "text/plain": "42" }, metadata: deep }] }] }), save: async () => "saved" });
  const c = nb.snapshot().cells[0];
  return { shown: nb.cells()[0].out.textContent.includes("42"), same: JSON.stringify(c.outputs[0].metadata) === JSON.stringify(deep) };
};
window.ready = true;
`;
try {
  writeFileSync(join(site, "entry.js"), `export { createNotebook } from ${J(join(here, "notebook.js"))};`);
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  writeFileSync(join(site, "page.js"), PAGE);
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  const r = await ev("window.run()", 30000);
  check(r?.opened?.blocks && r.opened.field && !r.opened.readonly, "a Markdown cell being written: its block editor open and editable", r?.opened);
  check(r?.locked?.readonly && !r.locked.blocks && r.locked.taReadOnly, "locked: the block editor closed, the cell's text read-only (nothing can be typed)", r?.locked);
  check(r?.openedUnderLocks?.readonly && !r.openedUnderLocks.blocks, "two holds out: setReadOnly(false) (the page opening the file) keeps it read-only", r?.openedUnderLocks);
  check(r?.oneHoldLeft?.readonly && r.oneHoldLeft.taReadOnly, "…one hold let go (the reconnect's), the other (sign-out's) still out: read-only", r?.oneHoldLeft);
  check(r?.released && !r.released.readonly && !r.released.taReadOnly && r.released.blocks, "…the last let go (sign-out refused): editable, as the open asked, the block editor open again", r?.released);
  check(r?.askedReadOnly?.readonly, "asked read-only: a hold let go keeps it read-only", r?.askedReadOnly);
  check(r?.text === "Draft", "the cell's text kept throughout", r?.text);
  const r2 = await ev("window.run2()", 30000);
  const orig = J(["# first", "second = 2", "Last"]);
  check(r2?.opened && J(r2.cells) === orig && r2.savedCells.every((c) => J(c) === orig),
    "asked read-only by itself (no hold), a block editor open: typing and Alt+Down change nothing, nothing reordered or edited saved", r2);
  const free = await ev("window.run3('')", 30000);
  check(free?.dropped === "2,3,1" && free.shown && free.still && free.deleted === "3,1" && free.saved.at(-1) === "3,1", "editable: a drag moves the cell, the menu's Delete deletes it", free);
  for (const how of ["readOnly", "runOnly", "hold"]) {
    const g = await ev(`window.run3(${J(how)})`, 30000);
    check(g?.dropped === "1,2,3" && g.droppedLater === "1,2,3" && !g.line, `${how} begun during a drag: the drop moves nothing, then or once editable`, g);
    check(g?.shown && !g.still && g.deleted === "1,2,3" && !g.reopened, `${how} begun with a cell's menu open: it closes, and its Delete deletes nothing`, g);
    check(g?.saved.every((s) => s === "1,2,3"), `${how}: nothing changed is saved`, g?.saved);
  }
  for (const how of ["", "readOnly", "runOnly", "hold"]) {
    const g = await ev(`window.run4(${J(how)})`, 30000);
    check(g && g.during === !how && !g.after, `${how || "editable"}: a drag ${how ? "locked as it begins leaves" : "dims its cell, and its end leaves"} no cell dimmed`, g);
  }
  const deep = await ev("window.run5()", 30000).catch((e) => String(e).slice(0, 300));
  check(deep?.shown && deep?.same, "an output whose metadata nests 10,000 deep loads, and is kept as it was", deep);
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `${fails.length} of ${checks} failed:\n  ${fails.join("\n  ")}` : `${checks}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
