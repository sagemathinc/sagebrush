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
ok([copy, edited].every(s => s.textures.ground === "code1" && s.textures["face:n"] === "code1") && await until(face, 3000),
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

// A busy program must neither hold the UI nor keep its worker after the deadline.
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
await ev("window.was = ended; window.frame = space3d.frames; loop()");
const timed = await until('document.querySelector(".output").textContent.includes("Time limit (30 s)") && !document.querySelector(".run").disabled', 40000);
const elapsed = await ev("Math.round(performance.now() - began)");
ok(timed && elapsed >= 29900 && elapsed < 35000 && await ev("ended > was && space3d.frames > frame + 1"),
  "30 s wall limit terminates the worker and the view keeps drawing", elapsed);
await ev(`const editor = document.querySelector(".code-edit textarea");
  editor.value = "print(42)";
  editor.dispatchEvent(new Event("input"));
  document.querySelector(".run").click()`);
ok(await until('document.querySelector(".output").textContent.trim() === "42"'), "a fresh run works after timeout");
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
