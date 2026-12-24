// ci: web-browser/space order=27 chrome
// Edit the MATLAB ground program through Settings, switch quality and undo in the built viewer. After bun web/build.ts run node web/space/test-pattern-edit.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8500 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-pattern-edit-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0, held = false;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Fetch.requestPaused") held = true;
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const key = async (k, down = true, extra = {}) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: k, ...extra });
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 660, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
await send("Page.bringToFront");
ok(await until("window.space3d?.space && space3d.frames > 5", 30000), "intro loads");
await ev(`window.part = n => document.querySelector('[data-c="'+n+'"]');
  window.floor = () => space3d.objects[0].parent.getObjectByName("ground").material.map;
  window.red = () => {
    const g = document.createElement("canvas").getContext("2d");
    g.drawImage(floor().image, 0, 0);
    return g.getImageData(0,0,1,1).data[0];
  };
  window.choose = value => {
    part("quality").value = value;
    part("quality").dispatchEvent(new Event("change"));
  };
  // (headless Chrome renders in software, under 30 fps, where Auto goes flat for speed; this test is about painted
  // patterns, so it starts on High)
  choose("high");
  part("settings").open = true;
  part("showpatterns").click()`);
ok(await until('part("patterns").open && !part("settings").open && floor()?.image.width === 256 && red() === 43', 90000),
  "Settings opens Patterns and the first red sample is floor(255 × (.07 + .1))");
await ev(`document.querySelectorAll(".layers strong")[1].click();
  window.ta = document.querySelector(".code-edit textarea");
  ta.focus();
  const i = ta.value.indexOf(".07");
  ta.setSelectionRange(i, i+3)`);
ok(await ev('space3d.selection.id === "waves" && document.querySelector(".mode").value === "matlab"'), "the ground layer opens the MATLAB editor");
await send("Input.insertText", { text: ".47" });
await key("Enter", true, { modifiers: 8 });
await key("Enter", false);
const painted = 'floor()?.image.width === 256 && red() === 145';
ok(await until(painted, 60000), "Shift+Enter repaints the ground at the same resolution with floor(255 × (.47 + .1))");
await ev('choose("low")');
ok(await ev('!floor() && !space3d.objects[0].userData.side.map && !space3d.objects[0].userData.post[0].material.map'), "Low hides the edited map and posts");
await ev('choose("high")');
ok(await until(painted), "High restores the edit");
await ev('part("overlay").querySelector(".close").click(); part("edit").click(); part("undo").click()');
ok(await until('floor()?.image.width === 256 && red() === 43 && !space3d.unsaved', 30000), "Undo restores the original program and its image");
await ev('part("redo").click(); part("edit").click()');
ok(await until(painted + ' && space3d.unsaved', 30000), "Redo recovers the edited program and its pixels");

const sample = { format: "sagebrush-space", title: "Tiles", nodes: [
  { id: "n", kind: "note", title: "Panel" },
  { id: "code1", kind: "code", title: "Blue", text: "[[1]]", svg: '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="7"><rect width="11" height="7" fill="blue"/></svg>' },
], textures: { ground: "code1" } };
await ev(`window.confirm = () => true; space3d.load(${JSON.stringify(sample)}, "Tiles")`);
await ev(`(async () => { window.click = (...ids) => ids.forEach(id => part(id).click());
  window.files = await import("/sagebrush-share-copy.js").then(m => m.openWorkspace());
  window.readCopy = () => files.readUpTo("/Tiles.space.json", 1<<20).then(r => JSON.parse(new TextDecoder().decode(r.content)));
  space3d.select("code1");
  document.querySelector(".surface").value = "face:n";
  document.querySelector(".use").click() })()`);
const face = "space3d.objects[0].userData.pattern?.image.width === 11";
ok(await until(face), "saved SVG appears on the note");
await ev(`part("overlay").querySelector(".close").click(); click("edit","save"); part("name").value = "Tiles"; click("apply")`);
await until('!part("compose").open');
const copy = await ev("readCopy()");
await ev('click("add","note","save")');
await until("!space3d.unsaved");
const edited = await ev("readCopy()");
// (the face texture is drawn again after the save's reload; under a loaded machine that took over 3 s once)
ok([copy, edited].every(s => s.textures.ground === "code1" && s.textures["face:n"] === "code1") && await until(face, 10000),
  "copy and next save keep both displayed bindings", [copy.textures, edited.textures]);

await ev(`part("pick").value = "n1"; part("pick").dispatchEvent(new Event("change"));
  click("delete","undo")`);
ok(await until('floor()?.image.width === 11'), "undo restores the deleted source");
await ev('click("redo","save")');
await until("!space3d.unsaved");
const deleted = await ev("readCopy()");
await ev('click("add","code")');
const fresh = await ev("space3d.space.nodes.at(-1).id");
ok(!Object.keys(deleted.textures).length && fresh !== "code1" && await ev('!document.querySelector(".layers strong") && !floor()'),
  "deleted source stays unbound with a fresh id", [deleted.textures, fresh]);
await ev('space3d.load(' + JSON.stringify(deleted) + ', "Reopened")');
await ev('click("edit","add","code")');
ok(await ev('space3d.space.nodes.at(-1).id !== "code1" && !document.querySelector(".layers strong")'), "saved deletion reserves the id after reopening");

// Check the layers and the workspace bytes separately, including after a real page reload.
const layers = () => ev('[...document.querySelectorAll(".layers strong")].map(n => n.textContent).join(",")');
const removeLayer = name => ev(`document.querySelector('[title="Remove ${name}"]')?.click()`);
const saved = () => until("!space3d.unsaved && !part('compose').open");
const setup = `window.confirm = () => true;
  window.part = n => document.querySelector('[data-c="'+n+'"]');
  window.click = (...ids) => ids.forEach(id => part(id).click());
  window.readFile = async name => {
    const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
    const r = await ws.readUpTo("/" + name + ".space.json", 8<<20);
    return JSON.parse(new TextDecoder().decode(r.content));
  }; true`;
const reload = async () => {
  await ev("window.oldPage = true");
  await send("Page.reload");
  ok(await until("!window.oldPage && window.space3d?.space && space3d.frames > 2", 30000), "reloaded workspace file");
  await ev(setup);
};
const saveCopy = async name => {
  await ev(`click("edit","save"); part("name").value = "${name}"; click("apply")`);
  ok(await saved(), "saved copy of " + name);
};
const skyText = replacement => ev(`(() => {
  document.querySelector('[title="Remove Sky"]').previousElementSibling.click();
  const field = document.querySelector(".code-edit textarea");
  if (${replacement !== undefined}) {
    field.value = ${JSON.stringify(replacement ?? "")};
    field.dispatchEvent(new Event("input"));
  }
  const text = field.value;
  part("overlay").querySelector(".close").click();
  return text;
})()`);
const project = name => ev(`fetch("project.space.json").then(r => r.json()).then(s => space3d.load(s, "${name}"))`);
await ev(setup);
await project("Project");
await removeLayer("Ground");
const program = (await skyText()).replace("n = 384", "n = 192");
await skyText(program);
const paintedSky = 'space3d.objects[0].parent.getObjectByName("sky").material.map?.image.width === 192';
await ev(`document.querySelector('[title="Remove Sky"]').previousElementSibling.click();
  document.querySelector(".run").click()`);
ok(await until(paintedSky + ' && !document.querySelector(".run").disabled && document.querySelector(".halt").hidden', 45000), "custom sky paints at 192 pixels");
await ev('part("overlay").querySelector(".close").click()');
await saveCopy("Project");
const first = await ev('readFile("Project")');
await ev('click("add","note","save")');
const again = await saved() && await ev('readFile("Project")');
const sky = s => s?.nodes?.find(n => n.id === s.textures?.sky)?.text;
const skyImage = s => s?.nodes?.find(n => n.id === s.textures?.sky)?.png;
ok(skyImage(first) && skyImage(again) === skyImage(first) && await until(paintedSky, 5000),
  "copy and note save keep the rendered sky after the cache scope changes");
ok(program.includes("n = 192") && [first, again].every(s => sky(s) === program && !s.textures.ground) &&
  again.nodes.some(n => n.kind === "note") && await skyText() === program,
  "custom sky survives copy and note save", [sky(first)?.slice(0, 45), sky(again)?.slice(0, 45)]);
await ev('click("edit")');
await skyText("[[99]]");
ok(await ev('space3d.unsaved && !part("save").disabled'), "editing a remaining default enables Save");
await ev('click("edit","undo")');
const undone = await skyText();
await ev('click("redo","save")');
const replaced = await saved() && await ev('readFile("Project")');
ok(undone === program && sky(replaced) === "[[99]]" && !skyImage(replaced), "undo and redo default code, then save without stale pixels");
await reload();
ok(await skyText() === "[[99]]" && !await ev("space3d.unsaved"), "reopened sky has the entire replacement program");

// The clean snapshot now has fewer layers than the history entry preceding the save.
await project("Folders");
await saveCopy("Folders");
await ev('click("edit")');
await removeLayer("Ground");
await ev('click("edit","save")');
const removed = await saved() && await ev('readFile("Folders")');
await ev('click("undo")');
const restored = await layers();
await ev('click("redo")');
ok(removed && !removed.textures.ground && restored === "Sky,Ground,Sides" && await layers() === "Sky,Sides" &&
  !await ev("space3d.unsaved"), "undo after saving a default removal restores Ground, redo removes it", restored);
await ev('click("undo","save")');
ok(await saved() && await layers() === "Sky,Ground,Sides" && await ev('readFile("Folders").then(s => s.textures == null || s.textures.ground === "@waves")'),
  "saving the restored defaults matches all three layers");

await project("Tree");
await saveCopy("Tree");
await ev('click("edit")');
await removeLayer("Ground");
const entered = await ev('space3d.enter("d:geometry")');
const left = await ev("space3d.leave()");
const returned = await layers();
await removeLayer("Sky");
await ev('click("edit","save")');
const folder = await saved() && await ev('readFile("Tree")');
ok(entered && left && returned === "Sky,Sides" && JSON.stringify(folder.textures) === '{"sides":"@motifs"}' &&
  folder.nodes.some(n => n.id === "@motifs"), "folder return and second removal leave only Sides in the file", [returned, folder.textures]);
await reload();
ok(await layers() === "Sides", "only Sides after reopening the tree");

// Customizing an otherwise untouched default must also materialize its source.
await project("Code");
await skyText("[[17]]");
const inside = await ev('space3d.enter("d:geometry")');
await skyText("[[42]]");
ok(inside && await ev("space3d.leave()") && await skyText() === "[[17]]", "room code cannot replace the outer sky");
await saveCopy("Code");
const codeOnly = await ev('readFile("Code")');
ok(sky(codeOnly) === "[[17]]" && codeOnly.textures.ground === "@waves", "code alone saves its source and all bindings");
await removeLayer("Sky");
ok(await ev('!part("undo").disabled'), "a layer change with Edit open enables Undo");
await ev('click("save")');
const unbound = await saved() && await ev('readFile("Code")');
ok(unbound && !unbound.textures?.sky && unbound.nodes.some(n => n.text === "[[17]]"), "unbinding keeps authored code");

await ev(`space3d.load(${JSON.stringify(sample)}, "Undo")`);
await saveCopy("Undo");
await ev('click("edit")');
await removeLayer("Ground");
await ev('click("edit","undo")');
const clean = await layers() === "Ground" && await ev('!space3d.unsaved && part("saved").textContent.includes("Saved")');
await reload();
const reopened = await layers();
const dirty = await ev("space3d.unsaved");
await ev('click("edit","add","note","save")');
const note = await saved() && await ev('readFile("Undo")');
ok(clean && !dirty && reopened === "Ground" && note.textures.ground === "code1" && note.nodes.at(-1).kind === "note",
  "undo of SVG removal stays clean and bound through reload and save", [reopened, dirty, note.textures]);
await ev(`space3d.load(${JSON.stringify(sample)}, "Reset")`);
await saveCopy("Reset");
await ev(`part("pick").value = "n1"; part("pick").dispatchEvent(new Event("change"));
  click("delete"); document.querySelector(".reset").click(); click("save")`);
const reset = await saved() && await ev('readFile("Reset")');
ok(reset && !reset.nodes.some(n => n.id === "code1") && !Object.keys(reset.textures).length && !await layers(),
  "Reset layers cannot save a deleted source", reset.textures);

// A busy program must neither hold the UI nor outlive Stop.
// Watch the real kernel and worker, including the interrupt on leaving the space.
await ev(`(async () => {
  const { WorkerKernel } = await import("/sagebrush-notebook.js");
  const interrupt = WorkerKernel.prototype.interrupt, terminate = Worker.prototype.terminate;
  window.stops = 0; window.ended = 0;
  WorkerKernel.prototype.interrupt = function (...args) { stops++; return interrupt.apply(this, args); };
  Worker.prototype.terminate = function () { ended++; return terminate.call(this); };
  window.loop = () => {
    space3d.select("busy");
    window.began = performance.now();
    document.querySelector(".run").click();
  };
})()`);
const busy = { format: "sagebrush-space", textures: {}, nodes: [{ id: "busy", kind: "code", title: "Loop", text: "while True:\n    pass" }] };
const loadLoop = () => ev(`space3d.load(${JSON.stringify(busy)}, "Loop")`);
await loadLoop();
await ev("loop()");
ok(await until('document.querySelector(".runstate").textContent.includes("running")'), "loop starts");
await loadLoop();
ok(await ev("stops > 0"), "leaving interrupts the running kernel");
// A person's own run has no wall clock. Count the 30 s timers the page arms, and make any fire after 1 s,
// so a run that still had the limit would end here. test-agent.mjs times the real limit, on an agent's run.
await ev(`const set = window.setTimeout;
  window.limits = 0;
  window.setTimeout = (f, ms, ...rest) => ms === 30000 ? (limits++, set(f, 1000, ...rest)) : set(f, ms, ...rest);
  window.typed = text => {
    const editor = document.querySelector(".code-edit textarea");
    editor.value = text;
    editor.dispatchEvent(new Event("input"));
  };
  window.state = () => document.querySelector(".runstate").textContent;
  window.shown = () => document.querySelector(".output").textContent.trim();
  window.idle = () => !document.querySelector(".run").disabled`);
const running = () => until('state().includes("running")', 30000);
ok(await ev('space3d.select("busy") && !!document.querySelector(".code-edit textarea")'), "the loop's editor opens");
// (the kernel gives a loop it interrupts 2 s, then restarts: let that pass, or it could end this run too)
await sleep(2500);
await ev("typed('kept = 41')");
await ev('document.querySelector(".run").click()');
ok(await until('idle() && state().startsWith("done")', 30000), "a first run defines a name");
await ev("typed('while True:\\n    pass'); limits = 0; window.frame = space3d.frames; loop()");
ok(await running(), "an endless run starts");
await sleep(4000);
ok(await ev('limits === 0 && !idle() && state().includes("running") && space3d.frames > frame + 1'),
  "a person's own run has no time limit, and the view keeps drawing", await ev("({limits, state: state()})"));
await ev('window.was = ended; document.querySelector(".stop").click()');
ok(await until("idle()", 20000), "Stop ends it", await ev("shown()"));
// (on a machine too loaded to answer the interrupt within 2 s the kernel restarts, and the names go with it)
const restarted = await ev("ended > was");
await ev("typed('print(kept + 1)'); document.querySelector('.run').click()");
// (ended, not only printed: the next row edits the code, and an edit during a run stops it)
ok(await until(`idle() && (shown() === "42" || (${restarted} && shown().includes("NameError")))`, 30000), "the names defined before are still there, unless Stop had to restart", { restarted });
// One that catches the interrupt: Stop ends it by replacing its worker. Its print shows it is inside the try,
// where an interrupt is caught.
await ev("typed('while True:\\n    try:\\n        print(1)\\n        while True:\\n            pass\\n    except KeyboardInterrupt:\\n        pass'); window.was = ended; loop()");
ok(await until('shown() === "1"', 30000), "a run that ignores interrupts starts");
await ev('document.querySelector(".stop").click()');
ok(await until("idle() && ended > was", 20000), "Stop ends a run that ignores interrupts", await ev("[ended - was, state(), shown().slice(-80)]"));
await ev("typed('print(42)'); document.querySelector('.run').click()");
ok(await until('shown() === "42"', 30000), "a fresh run works after it");

// Stop while the engine is still loading: hold its module back, so no kernel exists yet.
await send("Network.enable");
await send("Network.setCacheDisabled", { cacheDisabled: true });
await send("Fetch.enable", { patterns: [{ urlPattern: "*/sagebrush-notebook.js*" }] });
await ev("window.before = true");
await send("Page.reload");
ok(await until("!window.before && window.space3d?.space && space3d.frames > 5", 30000), "reloaded with the engine held back");
await loadLoop();
await ev(`space3d.select("busy"); document.querySelector(".run").click()`);
for (let i = 0; !held && i < 100; i++) await sleep(100);
// (a drawer drawn again during a run says "running…" even now, so look at its buttons, not at its words)
ok(held && await ev('document.querySelector(".run").disabled && !document.querySelector(".stop").hidden'), "the run waits for the engine");
await ev('document.querySelector(".stop").click()');
ok(await until('!document.querySelector(".run").disabled', 10000), "Stop works before the engine has loaded");
// Run all takes over the object that is starting: the run it replaced must not touch the drawer, whose Stop ends this one.
await ev(`space3d.load(${JSON.stringify({ format: "sagebrush-space", textures: {}, nodes: [["one", "print(42)"], ["two", "print(43)"]].map(([id, text]) => ({ id, kind: "code", title: id, text })) })}, "Pair")`);
await ev(`window.all = document.querySelector('[data-c="runall"]');
  window.bar = () => [document.querySelector(".runstate").textContent, document.querySelector(".run").disabled, document.querySelector(".stop").hidden, all.textContent];
  space3d.select("one"); document.querySelector(".run").click()`);
ok(await until('bar()[1] && !bar()[2]'), "the first of two objects waits for the engine");
await ev("all.click()");
await sleep(500);
const taken = await ev("bar()");
ok(taken[1] && !taken[2] && taken[3] === "Stop (1 of 2)", "Run all takes over: the drawer still offers Stop", taken);
await ev('document.querySelector(".stop").click()');
ok(await until('all.textContent === "Stop (2 of 2)"', 10000), "that Stop ends the first object only", await ev("bar()"));
await send("Fetch.disable");
ok(await until('all.textContent === "Run all"', 30000), "Run all ends once the engine has loaded");
const outputs = await ev('space3d.space.nodes.map((n) => n.output)');
ok(JSON.stringify(outputs) === '["stopped","43"]', "the first was stopped and the second ran", outputs);
await ev(`const again = document.querySelector(".code-edit textarea");
  again.value = "print(42)";
  again.dispatchEvent(new Event("input"));
  document.querySelector(".run").click()`);
ok(await until('document.querySelector(".output").textContent.trim() === "42"', 30000), "and the next run works");
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
