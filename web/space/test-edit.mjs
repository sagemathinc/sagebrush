// ci: web-browser/space order=24 chrome
// In-place editing against the built site. After bun web/build.ts run node web/space/test-edit.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8700 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-edit-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const key = async (k, down = true, extra = {}) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: k, ...extra });
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
setTimeout(() => process.exit(1), 150000).unref();
const tap = async (k, modifiers = 0) => { await key(k, true, { modifiers }); await key(k, false); };
const el = (id) => `document.querySelector('[data-c="${id}"]')`;
const click = (id) => ev(`${el(id)}.click()`);
const fill = (selector, value) => ev(`(() => { const field = ${selector}; field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const choose = (value) => ev(`(() => { const s = ${el("pick")}; s.value = "${value}"; s.dispatchEvent(new Event("change")); })()`);
const nodes = "space3d.space.nodes", edges = "space3d.space.edges", pos = "space3d.objects[0].position";
ok(await until("space3d.frames > 3 && !!space3d.space", 30000), "intro loads", errors);
const sample = { format: "sagebrush-space", version: 1, title: "Sketch", extra: { field: true }, nodes: [
  { id: "a", title: "One", kind: "note", text: "Initial", position2d: [0, 0] },
  { id: "b", title: "Two", kind: "code", text: "print(1)", lang: "python", position2d: [10, 0] },
], edges: [], tours: [{ title: "Visit", steps: [{ node: "a" }] }], groundView: { from: [0, 12, 20], to: [0, 7, 0] } };
await ev(`space3d.load(${JSON.stringify(sample)}, "Sketch")`);
await until("Math.abs(space3d.camera.position.y - 12) < 0.01");
await tap("n");
ok(await ev(`${el("tools")}.hidden && !space3d.unsaved`), "exploring is safe");
await tap("i");
await tap("n");
ok(await ev(`!${el("kinds")}.hidden`), "I then N offers both kinds");
await click("note");
ok(await ev(`${nodes}.length === 3 && ${nodes}[2].kind === 'note' && ${nodes}[2].groundPosition[1] !== 0 && space3d.unsaved`), "placing at an occupied sight finds room");
ok(await ev(`!dispatchEvent(new Event("beforeunload", {cancelable:true}))`), "leaving would warn about the draft");
await tap("z", 2);
ok(await ev(`${nodes}.length === 2 && !space3d.unsaved`), "undo to clean");
await tap("z", 12);
ok(await ev(`${nodes}.length === 3`), "Shift + Cmd + Z redoes");
await click("undo");

// Drag the centre of One by one world unit and a tenth, then try to move it onto Two.
const mouse = (type, x) => send("Input.dispatchMouseEvent", { type, x, y: 450, button: "left", buttons: type === "mouseReleased" ? 0 : 1 });
const drag = async (a, b) => { await mouse("mousePressed", a); await mouse("mouseMoved", b); await mouse("mouseReleased", b); };
// Undo rebuilt the meshes. Wait for a frame to update the transforms used for picking.
ok(await until(`space3d.frames > ${await ev("space3d.frames")}`), "the restored boards have rendered");
await drag(700, 746);
ok(await ev(`${pos}.x === 1 && ${nodes}[0].groundPosition[0] === 1 && space3d.objects[1].position.x === 10`), "drag snaps and leaves its neighbour fixed", await ev(`${pos}.toArray()`));
await drag(742, 1119);
ok(await ev(`${pos}.x === 1`), "the occupied drop is blocked");
await tap("ArrowRight");
ok(await ev(`${pos}.x === 2`), "keyboard nudge");
await click("undo");
await click("undo");
ok(await ev(`${pos}.x === 0 && !space3d.unsaved`), "a drag is one undo");
await send("Emulation.setTouchEmulationEnabled", { enabled: true });
for (const [type, x] of [["touchStart", 700], ["touchMove", 784], ["touchEnd", 0]])
  await send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 450 }] : [] });
ok(await until(`${pos}.x === 2`, 3000), "touch drag", await ev(`${pos}.toArray()`));
await choose("n0");
await click("text");
await fill(`${el("draft")}.querySelector("textarea")`, "**Live** <script>bad()</script>");
ok(await ev(`${el("preview")}.querySelector('strong')?.textContent === 'Live' && !${el("preview")}.querySelector('script')`), "live Markdown, no script");
await click("apply");
await click("undo");
ok(await ev(`${nodes}[0].text === 'Initial'`), "note undo");
await click("redo");
await click("link");
await choose("n1");
ok(await ev(`${edges}[0]?.from === 'a' && ${edges}[0].to === 'b'`), "link two objects");
const [mx, my] = await ev(`(() => {
  const p = space3d.objects[0].position.clone().lerp(space3d.objects[1].position, 0.5).setY(0).project(space3d.camera);
  return [700 * (1 + p.x), 450 * (1 - p.y)];
})()`);
for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: mx, y: my, button: "left" });
ok(await ev(`${el("pick")}.value === "e0"`), "a click on the floor ribbon selects that link");
await choose("e0");
await click("delete");
ok(await ev(`${edges}.length === 0`), "select a link to unlink");
await click("undo");
await choose("n0");
await tap("Delete");
ok(await ev(`${nodes}.length === 1 && !${edges}.length && !space3d.space.tours[0].steps.length`), "delete also removes links and stops");
await click("undo");
ok(await ev(`${nodes}.length === 2 && ${edges}.length === 1 && space3d.space.tours[0].steps.length === 1`), "undo restores the graph and tour");
await click("add");
await click("code");
await click("text");
await fill(`${el("draft")}.querySelector("textarea")`, "print(42)");
await click("apply");
await tap("z", 2);
ok(await ev(`${nodes}[2].text === ""`), "undo code");
await click("redo");
ok(await ev(`${nodes}[2].text === "print(42)" && ${el("save")}.textContent === "Save a copy"`), "redo code in a read-only space");
await click("save");
await fill(el("name"), "Sketch");
await click("apply");
ok(await until(`!space3d.unsaved && location.search.includes("file=")`, 8000), "copy in the workspace", await ev(`${el("problem")}.textContent`));
if (!await ev("space3d.unsaved")) {
  await ev("window.beforeReload = true");
  await send("Page.reload");
  ok(await until(`!window.beforeReload && space3d.frames > 3 && ${nodes}[2]?.text === "print(42)"`, 30000) &&
    await ev(`${pos}.x === 2 && ${nodes}[0].text.startsWith("**Live") && space3d.space.extra.field && ${edges}.length === 1`), "reopen the copy with all edits and extra fields");
  await ev("space3d.select('b')");
  await fill(`${el("overlay")}.querySelector(".editor textarea")`, "print(99)");
  await ev(`${el("overlay")}.querySelector(".close").click()`);
  await click("edit");
  await click("undo");
  ok(await ev(`${nodes}[1].text === "print(1)" && !space3d.unsaved`), "ordinary Run drawer edits join the same history");
  await choose("n1");
  await click("delete");
  await tap("s", 2);
  ok(await until(`!space3d.unsaved && ${el("saved")}.textContent.includes("Saved")`), "save to the same file");
  await ev(`(async () => {
    const ws = window.testFiles = await (await import("/sagebrush-share-copy.js")).openWorkspace();
    const r = await ws.readUpTo("/Sketch.space.json", 1 << 20);
    window.stored = JSON.parse(new TextDecoder().decode(r.content));
    await ws.write("/Sketch.space.json", JSON.stringify({...stored, title: "External"}), {base: r.entry.rev});
  })()`);
  ok(await ev("stored.nodes.length === 2 && !stored.edges.length && stored.nodes.every(n => !('_file' in n || '_in' in n || '_out' in n))"), "valid JSON without viewer fields");
  await click("undo");
  await click("save");
  ok(await until(`space3d.unsaved && !${el("copy")}.hidden`) && await ev(`testFiles.readUpTo("/Sketch.space.json", 1<<20).then(r => JSON.parse(new TextDecoder().decode(r.content)).title === "External")`), "stale save keeps both versions");
  await click("copy");
  await fill(el("name"), "Sketch");
  await click("apply");
  ok(await until(`!!${el("problem")}.textContent && space3d.unsaved`, 5000), "Save a copy refuses an occupied name");
  await click("cancel");
}

// Read back the workspace bytes, independently of the renderer and its browser cache.
await ev(`window.confirm = () => true;
  window.readSpace = path => testFiles.readUpTo(path, 1<<20).then(r => JSON.parse(new TextDecoder().decode(r.content)));
  window.switchTo = path => {
    const s = ${el("space")};
    s.value = path;
    s.dispatchEvent(new Event("change"));
  }; true`);
const copy = async (name) => {
  await click("edit");
  await click("save");
  await fill(el("name"), name);
  await click("apply");
  ok(await until(`!space3d.unsaved && ${el("compose")}.open === false`), "created " + name);
  await click("edit");
};
const fixture = { format: "sagebrush-space", version: 1, title: "Programs", textures: {}, nodes: [
  { id: "array", kind: "code", text: "[[1]]" },
  { id: "plot", kind: "plot3d", text: "sphere()" },
  { id: "print", kind: "code", text: "print(1)", output: "1", ranAt: 1, outputError: false, displays: ["1"], scene: { objects: [] }, svg: "<svg/>", png: "AA==" },
  { id: "mesh", kind: "math", code: "sphere()", output: "old" },
] };
await ev(`space3d.load(${JSON.stringify(fixture)}, "Programs")`);
await copy("Programs");
await ev("space3d.select('array')");
await fill(`${el("overlay")}.querySelector(".editor textarea")`, "[[99]]");
await ev(`${el("overlay")}.querySelector(".close").click(); window.confirm = () => false; switchTo("intro.space.json")`);
ok(await ev(`space3d.unsaved && ${nodes}[0].text === "[[99]]"`), "declining discard keeps the draft");
await ev('window.confirm = () => true; switchTo("intro.space.json")');
await until('space3d.space.title !== "Programs"');
await ev('switchTo("/Programs.space.json")');
await until('space3d.space.title === "Programs"');
await ev("space3d.select('array')");
const shown = await ev(`${el("overlay")}.querySelector(".editor textarea").value`);
await click("edit");
await click("add");
await click("note");
await click("save");
await until("!space3d.unsaved");
const readPrograms = () => ev('readSpace("/Programs.space.json")');
const back = await readPrograms();
ok(shown === "[[1]]" && back.nodes[0].text === shown && back.nodes.at(-1).kind === "note", "discard forgets Run code on return and save", [shown, back.nodes[0].text]);

await choose("n1");
await click("text");
const language = await ev(`${el("language")}.value`);
await fill(el("name"), "Globe");
await click("apply");
await choose("n3");
await click("text");
const mathLanguages = await ev(`[...${el("language")}.options].map(o => o.value)`);
await fill(el("language"), "python");
await fill(`${el("draft")}.querySelector("textarea")`, "plot3d(lambda x,y:x+y, (-1,1), (-1,1))");
await click("apply");
await choose("n2");
await click("text");
await fill(`${el("draft")}.querySelector("textarea")`, "print(2)");
await click("apply");
await click("save");
await until("!space3d.unsaved");
const [, plot, print, mathNode] = (await readPrograms()).nodes;
ok(mathLanguages.join() === "sage,python" && mathNode.mode === "python" && mathNode.code.startsWith("plot3d(") &&
  !("text" in mathNode || "lang" in mathNode || "output" in mathNode), "Text saves the surface program and clears its old output", mathNode);
await click("edit");
await ev('space3d.select("plot")');
ok(language === "sage" && plot.title === "Globe" && plot.text === "sphere()" && !("lang" in plot) &&
  await ev('document.querySelector(".mode").value === "sage"'), "renaming preserves implicit Sage mode", plot);
await ev('space3d.select("print")');
ok(print.text === "print(2)" && !["ranAt", "output", "outputError", "displays", "png", "svg", "scene"].some(k => k in print)
  && await ev('document.querySelector(".output").textContent.includes("Not run") && !space3d.objects[2].userData.plot'),
  "Text clears stale output in the file and drawer", print);
await ev(`${el("overlay")}.querySelector(".close").click()`);

await ev("window.sceneTools = space3d.startAgent(); true");
await click("chatfold");
// Hold the response until after the attempted edit. No timing race with the server.
await ev(`const fetchNow = window.fetch;
  window.fetch = (...args) => new Promise(resolve => {
    window.releaseLoad = () => { window.fetch = fetchNow; resolve(fetchNow(...args)); };
  });
  switchTo("intro.space.json")`);
await until("!!window.releaseLoad");
const locked = await ev(`[${el("edit")}, ${el("add")}, ${el("apply")}].every(b => b.disabled && b.textContent === "loading…")`);
await tap("i");
if (await ev(`!${el("tools")}.hidden`)) {
  await click("add");
  await click("note");
  await click("text");
  await fill(`${el("draft")}.querySelector("textarea")`, "pending");
  await click("apply");
}
// Bypass inert controls. The code entry point must refuse even a source outside
// the document, before any lookup. A binding change goes straight to commit.
const refused = await ev(`import("./space.js").then(({ editorForTests: api }) =>
  api && [api.code(-1, { id: "missing", text: "pending" }), api.code(0, { text: "pending" }), api.bindings({ ground: "array" }), api.code(3, { code: "pending" })])`);
ok(refused?.[0] === false && refused[1] === false, "pending load refuses code at the editor boundary");
ok(refused?.[2] === false, "pending load refuses a binding commit");
ok(refused?.[3] === false && await ev(`${el("math")}.disabled`), "pending load refuses math edits and addition");
ok(await ev(`[
  () => sceneTools.addObject({ kind: "note", title: "Pending", text: "wait" }),
  () => sceneTools.updateObject("print", { code: "print(3)" })
].every(edit => { try { edit(); return false; } catch (e) { return e.message.includes("load"); } })`),
  "pending load refuses both scene edits before lookup or placement");
const accepted = await ev("space3d.unsaved");
await ev("releaseLoad()");
ok(await until(`space3d.space.title !== "Programs" && !${el("edit")}.disabled`) && locked && !accepted,
  "pending switch locks editing until the response", { locked, accepted });

// The introduction's saddle comes from a saved grid, not a worker scene.
const saddle = `${nodes}.find(n => n.id === "saddle")`;
const mesh = `space3d.objects[${nodes}.indexOf(${saddle})].userData.plot`;
ok(await ev(`!!${saddle}.surface && !!${mesh} && space3d.select("saddle")`), "the saved surface is visible");
await fill(`${el("overlay")}.querySelector(".editor textarea")`, "print(42)");
ok(await ev(`!${saddle}.surface && !${mesh}`), "a drawer edit removes the surface immediately");
await click("edit");
await click("undo");
await click("edit");
ok(await ev(`!!${saddle}.surface && !!${mesh}`), "undo restores the surface");
await ev(`window.tools = space3d.startAgent(); true`);
await click("chatfold");
await ev(`tools.run("print(42)").then(() => tools.updateObject("saddle", {code:"print(42)"}))`);
await copy("Surface");
const replaced = await ev(`readSpace("/Surface.space.json").then(s => s.nodes.find(n => n.id === "saddle"))`);
ok(replaced.output === "42" && !replaced.surface && await ev(`!${saddle}.surface && !${mesh}`), "scene edit saves 42 without the old grid or mesh");

const tree = { format: "sagebrush-space", version: 1, title: "Files", tree: { name: "Files", base: "/files/", files: [["a.md", 1]], pyimports: {} },
  textures: {}, tours: [{ title: "Visit", steps: [{ node: "p:a.md" }] }], foo: 42 };
await ev(`space3d.load(${JSON.stringify(tree)}, "Files")`);
await copy("Files");
await click("edit");
await click("add");
await click("note");
await click("save");
await until("!space3d.unsaved");
const savedTree = await ev('readSpace("/Files.space.json")');
ok(Object.keys(tree).every(k => JSON.stringify(tree[k]) === JSON.stringify(savedTree[k])) &&
  !savedTree.room && savedTree.nodes.length === 1 && savedTree.nodes[0].kind === "note", "tree save keeps metadata and excludes generated files", savedTree);
await ev(`space3d.load(${JSON.stringify(savedTree)})`);
ok(await ev(`${nodes}.length === 2 && ${nodes}.some(n => n.id === "p:a.md") && ${nodes}.some(n => n.kind === "note")`),
  "reopened tree regenerates the directory alongside the note");
// A local run and a subsequent file update produce different results for identical code.
const clock = "import time; print(time.time())";
await ev(`space3d.load({format:"sagebrush-space", version:1, textures:{}, nodes:[
  {id:"clock", kind:"code", lang:"sage", text:${JSON.stringify(clock)}}]})`);
await copy("Clock");
await ev(`space3d.select("clock"); document.querySelector(".run").click()`);
ok(await until(`Number(${nodes}[0].output) > 0 && !document.querySelector(".run").disabled`, 30000), "drawer ran the clock");
const earlier = await ev(`${nodes}[0].output`);
const drawerAt = await ev(`${nodes}[0].ranAt`);
ok(drawerAt > 0 && drawerAt === await ev('JSON.parse(localStorage.getItem("space3d:edit:/Clock.space.json:clock")).at'),
  "drawer result and local entry share a timestamp");
await ev(`window.tools = space3d.startAgent(); true`);
await click("chatfold");
const later = await ev(`(async () => {
  const code = ${nodes}[0].text, result = await tools.run(code);
  window.finished = Date.now();
  await new Promise(r => setTimeout(r, 20));
  tools.updateObject("clock", {code});
  return result.out.trim();
})()`);
await click("edit");
await click("save");
ok(await until("!space3d.unsaved") && Number(later) > Number(earlier) &&
  await ev(`readSpace("/Clock.space.json").then(s => s.nodes[0].output)`) === later, "saved the newer clock reading", { earlier, later });
const savedAt = await ev(`readSpace("/Clock.space.json").then(s => s.nodes[0].ranAt)`);
ok(savedAt > drawerAt && savedAt <= await ev("finished"), "scene tools save the run time even after a delayed update");
await ev("window.beforeReload = true");
await send("Page.reload");
ok(await until(`!window.beforeReload && space3d.frames > 3 && space3d.select("clock")`, 30000), "reopened the clock");
const reopened = await ev(`document.querySelector(".output").textContent.trim()`);
ok(reopened === later && await ev(`${nodes}[0].ranAt`) === savedAt, "saved output wins over the earlier drawer run", { earlier, later, reopened });
// The second program hasn't changed, but its input from the first program has.
const squares = `{format:"sagebrush-space", version:1, textures:{}, nodes:[
  {id:"x", kind:"code", lang:"sage", text:"x = 7", groundPosition:[0,0]},
  {id:"square", kind:"code", lang:"sage", text:"print(x^2)", output:"49", ranAt:1, groundPosition:[10,0]}]}`;
// space3d.load does nothing while the page is still reopening its own file
// after a reload. Wait for that, then for the drawer to show the new space.
const drawer = `${el("overlay")}.querySelector(".editor textarea")`;
// A selection in the address (#sel=ID) is restored shortly after a reload and
// would move the drawer to that object. These reloads are about saved runs.
const reload = async () => {
  await ev(`history.replaceState(null, "", location.pathname + location.search); window.beforeReload = true`);
  await send("Page.reload");
};
const ready = async (name) =>
  ok(await until(`!${el("edit")}.disabled && ${el("edit")}.textContent !== "loading…"`, 30000), "ready to open " + name);
const open = async (data, name) => {
  await ready(name);
  await ev(`space3d.load(${data}, "${name}")`);
  ok(await until(`space3d.space.nodes[0]?.text === "x = 7" && space3d.select("x") && ${drawer}?.value === "x = 7"`, 30000), name + " drawer shows x");
};
await open(squares, "space");
await copy("Squares");
await ev('space3d.select("x")');
await fill(`${el("overlay")}.querySelector(".editor textarea")`, "x = 8");
await ev('space3d.select("square"); window.started = performance.now()');
await click("runall");
const square = 'document.querySelector(".output").textContent.trim()';
const local = 'JSON.parse(localStorage.getItem("space3d:edit:/Squares.space.json:square"))';
ok(await until(`${square} === "64" && ${el("runall")}.textContent === "Run all"`, 30000),
  "Run all computes 64", await ev("({ms:Math.round(performance.now()-started)})"));
const kept = await ev(local);
ok(kept?.output === "64" && kept.at === await ev(`${nodes}[1].ranAt`), "kept the run at its computation time");
await ev("window.beforeReload = true");
await send("Page.reload");
ok(await until(`!window.beforeReload && space3d.frames > 3 && space3d.select("square")`, 30000), "reopened Squares");
const restored = await ev(`({x:${nodes}[0].text, output:${square}, local:${local}?.output, ranAt:${nodes}[1].ranAt})`);
ok(restored.x === "x = 8" && restored.output === "64" && restored.ranAt === kept.at, "newer Run all result and draft survive reload", restored);
ok(restored.local === "64" && await ev(`${local}.at`) === kept.at, "reload keeps the newer local run", restored);

await click("edit");
// Before the first save, only the displayed copy has the recovered run.
await choose("n1");
await click("text");
await fill(el("name"), "Temporary title");
await click("apply");
const recovered = `${nodes}[1].output === "64" && ${nodes}[1].ranAt === ${kept.at}`;
ok(await ev(`${nodes}[1].title === "Temporary title" && ${recovered}`), "rename carries a recovered run before save");
await click("undo");
ok(await ev(recovered), "undo carries the recovered run back");
await click("add");
await click("note");
await click("save");
ok(await until("!space3d.unsaved") && await ev(`(async () => {
  const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
  const file = JSON.parse(new TextDecoder().decode((await ws.readUpTo("/Squares.space.json", 1<<20)).content));
  return file.nodes[0].text === "x = 8" && file.nodes[0].ranAt > 0 &&
    file.nodes[1].output === "64" && file.nodes[1].ranAt === ${kept.at};
})()`), "save includes the recovered Run all results and their original times");

// Run before making the copy so the new file has no local result to mask stale bytes.
for (const edit of ["Title", "Position"]) {
  await open(squares, edit);
  await fill(`${el("overlay")}.querySelector(".editor textarea")`, "x = 8");
  await click("runall");
  const board = `${nodes}[1]`;
  ok(await until(`${board}.output === "64" && ${el("runall")}.textContent === "Run all"`, 30000), edit + " ran both programs");
  const at = await ev(`${board}.ranAt`);
  const current = `${board}.output === "64" && ${board}.ranAt === ${at}`;
  const bytes = () => ev(`(async () => {
    const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
    const r = await ws.readUpTo("/${edit}.space.json", 1<<20);
    return JSON.parse(new TextDecoder().decode(r.content)).nodes[1];
  })()`);
  await copy(edit);
  const first = await bytes();
  ok(first.output === "64" && first.ranAt === at && at > 1, edit + " copy saved the new result", first);
  await click("edit");
  await choose("n1");
  if (edit === "Title") {
    await click("text");
    await fill(el("name"), "Squared");
    await click("apply");
  } else await tap("ArrowRight");
  await click("save");
  ok(await until("!space3d.unsaved"), edit + " saved");
  const second = await bytes();
  ok((edit === "Title" ? second.title === "Squared" : second.groundPosition[0] === 11) &&
    second.output === "64" && second.ranAt === at, edit + " alone preserves saved output and time", second);
  await click("undo");
  ok(await ev(`!${board}.title && ${board}.groundPosition[0] === 10 && ${current}`), edit + " undo keeps 64");
  await click("redo");
  ok(await ev(`!space3d.unsaved && ${current}`), edit + " redo keeps 64");
  // With the object gone there is no displayed result to carry back on undo.
  await click("delete");
  ok(await ev(`${nodes}.length === 1`), "removed the computed object");
  await click("undo");
  ok(await ev(`!space3d.unsaved && ${current}`), edit + " saved document itself holds 64");
  if (edit === "Title") {
    await click("text");
    await fill(el("language"), "python");
    await click("apply");
    ok(await ev(`${board}.lang === "python" && !("output" in ${board}) && !("ranAt" in ${board})`), "mode edit clears the saved run");
    await click("undo");
    ok(await ev(`${board}.lang === "sage" && ${current}`), "undo restores the saved program and its run");
  }
  await reload();
  ok(await until(`!window.beforeReload && space3d.frames > 3 && space3d.select("square")`, 30000) &&
    await ev(`${square} === "64" && ${current}`), edit + " reload keeps 64 and its time");
}

// Older history revisions still hold the result from before Run all. Undo
// across a save, then a delete or a code edit, must not bring that one back.
for (const way of ["Delete", "Code"]) {
  const name = "Undo" + way, board = `${nodes}[1]`;
  await open(squares, name);
  await fill(`${el("overlay")}.querySelector(".editor textarea")`, "x = 8");
  await click("runall");
  ok(await until(`${board}.output === "64" && ${el("runall")}.textContent === "Run all"`, 30000), way + " ran both programs");
  const at = await ev(`${board}.ranAt`);
  const current = `${board}.text === "print(x^2)" && ${board}.output === "64" && ${board}.ranAt === ${at}`;
  const bytes = () => ev(`(async () => {
    const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
    const r = await ws.readUpTo("/${name}.space.json", 1<<20);
    return JSON.parse(new TextDecoder().decode(r.content)).nodes[1];
  })()`);
  await click("edit");
  await choose("n1");
  await click("text");
  await fill(el("name"), "Squared");
  await click("apply");
  await click("edit");
  await copy(name);
  const first = await bytes();
  ok(first.title === "Squared" && first.output === "64" && first.ranAt === at, way + " copy saved 64", first);
  await click("edit");
  await click("undo");
  ok(await ev(`!${board}.title && ${current}`), way + " undoing the rename shows 64");
  await choose("n1");
  if (way === "Delete") {
    await click("delete");
    ok(await ev(`${nodes}.length === 1`), "removed the square object");
  } else {
    await click("text");
    await fill(`${el("draft")}.querySelector("textarea")`, "print(x^3)");
    await click("apply");
    ok(await ev(`${board}.text === "print(x^3)" && !("output" in ${board})`), "code edit clears the run");
  }
  await click("undo");
  ok(await ev(current), way + " undo brings back 64, not 49");
  await click("save");
  ok(await until("!space3d.unsaved"), way + " saved");
  const second = await bytes();
  ok(!second.title && second.output === "64" && second.ranAt === at, way + " save writes 64 and its time", second);
  await reload();
  ok(await until(`!window.beforeReload && space3d.frames > 3 && space3d.select("square")`, 30000) &&
    await ev(`${square} === "64" && ${current}`), way + " reload keeps 64 and its time");
}

// Typing a program back is a fresh edit, not undo: its old run stays gone.
{
  const name = "Retyped", board = `${nodes}[1]`;
  await open(squares, name);
  await fill(`${el("overlay")}.querySelector(".editor textarea")`, "x = 8");
  const program = async (text) => {
    await click("edit");
    await choose("n1");
    await click("text");
    await fill(`${el("draft")}.querySelector("textarea")`, text);
    await click("apply");
    await click("edit");
  };
  await program("print(x^3)");
  await click("runall");
  ok(await until(`${board}.output === "512" && ${el("runall")}.textContent === "Run all"`, 30000), "cube ran");
  await program("print(x^2)");
  const fresh = `${nodes}[0].text === "x = 8" && ${board}.text === "print(x^2)" && !("output" in ${board}) && !("ranAt" in ${board})`;
  ok(await ev(fresh), "retyped square shows no run");
  await copy(name);
  const saved = await ev(`(async () => {
    const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
    const r = await ws.readUpTo("/${name}.space.json", 1<<20);
    return JSON.parse(new TextDecoder().decode(r.content)).nodes[1];
  })()`);
  ok(saved.text === "print(x^2)" && !("output" in saved) && !("ranAt" in saved), "retyped copy saves no old run", saved);
  await reload();
  ok(await until(`!window.beforeReload && space3d.frames > 3 && space3d.select("square")`, 30000) && await ev(fresh),
    "retyped reload shows no run", await ev(`${board}`));
}

const fileNode = (name, i) => ev(`(async () => {
  const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
  const r = await ws.readUpTo("/${name}.space.json", 1<<20);
  return JSON.parse(new TextDecoder().decode(r.content)).nodes[${i}];
})()`);
const runAll = async (expect, message) => {
  await click("runall");
  ok(await until(`${expect} && ${el("runall")}.textContent === "Run all"`, 30000), message);
};
const retitle = async (i, title) => {
  await click("edit");
  await choose("n" + i);
  await click("text");
  await fill(el("name"), title);
  await click("apply");
};
await ev("window.confirm = () => true");

// The page API may pass the same objects to a second load. Runs seen before
// that reopen stay with it.
{
  const board = `${nodes}[1]`;
  await ready("Same");
  await ev(`window.F = ${squares}; space3d.load(F, "Same")`);
  ok(await until(`space3d.select("x") && ${drawer}?.value === "x = 7"`, 30000), "Same drawer shows x");
  await fill(drawer, "x = 8");
  await runAll(`${board}.output === "64"`, "Same ran both programs");
  for (let k = 0; k < 2; k++) {
    await retitle(1, "Squared");
    await click("undo");
    await click("edit");
  }
  // Without the local copies of those runs, which a reopen may recover on purpose.
  await ev(`Object.keys(localStorage).filter(k => k.startsWith("space3d:edit:Same:")).forEach(k => localStorage.removeItem(k));
    space3d.load(F, "Same")`);
  ok(await until(`${nodes}[0].text === "x = 7"`, 30000), "Same reopened");
  await retitle(0, "Input");
  await click("edit");
  ok(await ev(`${board}.output === "49" && ${board}.ranAt === 1`), "a reopen shows only its own run");
  await copy("Same");
  const saved = await fileNode("Same", 1);
  ok(saved.output === "49" && saved.ranAt === 1, "a reopen saves only its own run", saved);
}

// A drawer edit is history too: undoing it shows the run made before it.
{
  const board = `${nodes}[1]`;
  await open(squares, "Drawer");
  await fill(drawer, "x = 8");
  await runAll(`${board}.output === "64"`, "Drawer ran both programs");
  const at = await ev(`${board}.ranAt`);
  ok(await until(`space3d.select("x") && ${drawer}?.value === "x = 8"`, 30000), "drawer back on x");
  await fill(drawer, "x = 9");
  await click("edit");
  await click("undo");
  ok(await ev(`${nodes}[0].text === "x = 8" && ${board}.output === "64" && ${board}.ranAt === ${at}`), "undoing a drawer edit keeps 64");
  await click("edit");
  await copy("Drawer");
  const saved = await fileNode("Drawer", 1);
  ok(saved.output === "64" && saved.ranAt === at, "undoing a drawer edit saves 64", saved);
}

// A rename, a new run and an undo show the newest reading, not the one from before the rename.
{
  const board = `${nodes}[0]`;
  await ready("Ticks");
  await ev(`space3d.load({format:"sagebrush-space", version:1, textures:{}, nodes:[
    {id:"clock", kind:"code", lang:"sage", text:${JSON.stringify(clock)}}]}, "Ticks")`);
  ok(await until(`space3d.select("clock") && ${drawer}?.value === ${JSON.stringify(clock)}`, 30000), "Ticks drawer shows the clock");
  await runAll(`Number(${board}.output) > 0`, "first reading");
  const first = await ev(`${board}.ranAt`);
  await retitle(0, "Ticking");
  await click("edit");
  await runAll(`${board}.ranAt > ${first}`, "second reading");
  const second = await ev(`[${board}.output, ${board}.ranAt]`);
  await click("edit");
  await click("undo");
  ok(await ev(`!${board}.title && ${board}.output === ${JSON.stringify(second[0])} && ${board}.ranAt === ${second[1]}`),
    "undo after a rename and a new run shows the newest reading", await ev(board));
  await click("edit");
}

// Compare the same local result with a newer file and with an older, undated space.
await ready("Times");
await ev(`window.confirm = () => true;
  for (const id of ["newer", "legacy", "tie", "mode"]) localStorage.setItem("space3d:edit:Times:" + id,
    JSON.stringify({at:2, base:"print(x)", lang:id === "mode" ? "python" : "sage", output:"8"}));
  for (const [id, at] of [["missing"], ["invalid", "99"]]) localStorage.setItem("space3d:edit:Times:" + id,
    JSON.stringify({at, base:"print(x)", lang:"sage", output:"8"}));
  space3d.load({format:"sagebrush-space", version:1, textures:{}, nodes:[
    {id:"newer", kind:"code", lang:"sage", text:"print(x)", output:"9", ranAt:3},
    {id:"tie", kind:"code", lang:"sage", text:"print(x)", output:"9", ranAt:2},
    {id:"mode", kind:"code", lang:"sage", text:"print(x)", output:"9", ranAt:3},
    {id:"legacy", kind:"code", lang:"sage", text:"print(x)", output:"7", svg:"<svg/>"},
    {id:"missing", kind:"code", lang:"sage", text:"print(x)", output:"9", ranAt:3},
    {id:"invalid", kind:"code", lang:"sage", text:"print(x)", output:"9", ranAt:3}]}, "Times")`);
ok(await ev(`${nodes}[0].output === "9" && ${nodes}[0].ranAt === 3`), "newer file result wins");
ok(await ev(`${nodes}[1].output === "9" && !!localStorage.getItem("space3d:edit:Times:tie")`), "equal times keep both copies");
ok(await ev(`${nodes}[2].lang === "python" && ${nodes}[2].output === "8" && ${nodes}[2].ranAt === 2`), "mode draft keeps its own result");
ok(await ev(`${nodes}[3].output === "8" && ${nodes}[3].ranAt === 2 && !${nodes}[3].svg`),
  "local run replaces the whole undated result, including its old figure");
ok(await ev(`${nodes}[4].output === "9" && ${nodes}[4].ranAt === 3`), "missing local time loses to the file");
ok(await ev(`${nodes}[5].output === "9" && ${nodes}[5].ranAt === 3`), "non-numeric local time loses to the file");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
