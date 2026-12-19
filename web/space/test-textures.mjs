// ci: web-browser/space order=81 chrome
// Real workers, the displayed pixels and the maps on the three.js objects. After bun web/build.ts:
//   node web/space/test-textures.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8700 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-textures-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1024,720", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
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
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 720, deviceScaleFactor: 1, mobile: false });
await send("Page.enable");
// (headless Chrome renders in software, under 30 fps, where Auto goes flat for speed; these checks are about painted
// patterns, so the first load starts on High; later reloads keep whatever the test chose)
await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.getItem("high-once")) { sessionStorage.setItem("high-once", "1"); try { localStorage.setItem("space3d:quality", "high"); } catch {} }` });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.started = 0;
  window.Worker = class extends Worker { constructor(...args) { super(...args); started++; } };
  window.q = (s) => document.querySelector(s);
  window.surface = (name) => space3d.objects[0].parent.getObjectByName(name);
  window.img = (name) => surface(name)?.material.map?.image;
  window.pixels = (img) => {
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    return [...g.getImageData(0, 0, img.width, img.height).data];
  };
  window.change = (value) => { const ta = q(".code-edit textarea"); ta.value = value; ta.dispatchEvent(new Event("input")); };
  window.use = (name) => { q(".surface").value = name; q(".use").click(); };
  window.widths = [];
  function frame() {
    if (window.space3d?.objects.length) {
      const w = img("sky")?.width ?? 0;
      if (widths.at(-1) !== w) widths.push(w);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
` });
const open = () => send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
await open();
const ready = `document.querySelectorAll(".layers img").length === 3 && q(".halt").hidden && /ms|cached/.test(q(".layers").textContent)`;
ok(await until(ready, 90000), "the three programs finish", await ev('q(".layers").textContent'));
ok(await ev('widths.join() === "0,72,384" && surface("sky").visible && surface("sky").scale.x < space3d.camera.far'), "flat first, preview and full Julia set inside the far plane", await ev("widths"));
ok(await ev('img("ground")?.width === 256 && space3d.objects.every(o => o.userData.side.map.image.width === 128)'), "MATLAB ground and Rule 110 sides");
ok(await ev('/fps/.test(q("[data-c=fps]").textContent) && document.querySelectorAll(".layers small").length === 3'), "fps and layer timings");
// Several turns with the new sky in view. Looking changes only the direction, even between rendered frames.
ok(await ev(`(async () => {
  if (!space3d.walking) q("[data-c=move]").click();
  const eye = space3d.camera.position.clone(), aim = space3d.controls.target.clone();
  for (let i = 0; i < 5; i++) {
    q("canvas").dispatchEvent(new PointerEvent("pointermove", { buttons: 1, pointerType: "mouse", movementX: 30 }));
    await new Promise(requestAnimationFrame);
  }
  return !aim.equals(space3d.controls.target) && eye.equals(space3d.camera.position);
})()`), "turning to look at the sky keeps the walking eye exactly in place");
await ev('q("[data-c=helpbtn]").click(); q("[data-c=about]").click()');
ok(await ev('space3d.selection.id === "julia" && q("textarea").value.includes("-0.8 + 0.156j")'), "About opens the live code object");
await ev('window.before = img("sky"); change(q("textarea").value.replace("-0.8 + 0.156j","-0.4 + 0.6j").replace("384","96")); q(".run").click()');
ok(await until('img("sky") !== before && img("sky").width === 96 && q(".halt").hidden', 60000), "editing c and rerunning repaints the sky");
await ev('use("face:intro")');
const front = "space3d.objects[0].userData.face.map.image";
ok(await until(`${front}.width === 96 && q(".halt").hidden`), "the same output on an object's face");
await ev('q("[data-c=theme]").click()');
ok(await until(`${front}.width === 96 && space3d.objects[0].userData.level === 3`), "a theme redraw keeps the face");
// Intercept the download in memory. Its input must be plain space JSON, without the viewer's circular links.
ok(await ev(`(async () => {
  const click = HTMLAnchorElement.prototype.click;
  let blob;
  HTMLAnchorElement.prototype.click = function () { blob = fetch(this.href).then(r => r.json()); };
  q("[data-c=export]").click();
  HTMLAnchorElement.prototype.click = click;
  const s = await blob;
  return s?.textures["face:intro"] === "julia" && s.nodes.find(n => n.id === "julia").text.includes("-0.4 + 0.6j")
    && s.nodes.every(n => !("_in" in n || "_out" in n || "_file" in n));
})()`), "Save includes bindings and edited code in plain space JSON");
await send("Page.reload");
await sleep(500);
ok(await until(`q(".layers")?.textContent.match(/cached/g)?.length === 4 && ${front}.width === 96`, 30000), "keep restores the edited program and both targets", await ev('q(".layers")?.textContent'));
ok(await ev('started === 0 && space3d.space.textures["face:intro"] === "julia"'), "a warm load needs no interpreter", await ev("started"));

// File-supplied code must wait for Run, even when it calls itself a built-in.
const file = { format: "sagebrush-space", nodes: [{ id: "field", kind: "code", pattern: "julia", lang: "python", title: "Colors",
  text: "import numpy as np\nnp.array([[0., 0.5, 1.]])" }], textures: { ground: "field", "face:missing": "field" } };
await ev(`space3d.load(${JSON.stringify(file)}, "colors")`);
ok(await until('q(".layers").textContent.includes("Press Run") && started === 0 && !surface("sky").visible'), "a new file cannot run its text on open or inherit the sky");
await ev('space3d.select("field"); q(".run").click()');
// Reference pixels from NumPy 2.5.1 and matplotlib 3.11.1, colormaps["viridis"](a, bytes=True).
// The ground is repainted by its own job after the run ends, so wait for this
// run's picture; a wrong picture still fails after the wait, with its pixels.
const row = async (width, expected, label) => {
  const want = JSON.stringify(expected);
  const shown = `!q(".run").disabled && q(".halt").hidden && img("ground")?.width === ${width} && img("ground")?.height === 1`;
  const done = await until(`${shown} && JSON.stringify(pixels(img("ground"))) === ${JSON.stringify(want)}`, 30000);
  const got = done ? expected : await ev(`(${shown}) ? pixels(img("ground")) : null`);
  ok(done, label, got ?? await ev('img("ground") ? q(".runstate").textContent : "no ground image"'));
};
await row(3, [68,1,84,255, 32,144,140,255, 253,231,36,255], "a scalar field through viridis");
// Start a run only once the previous one is idle (a disabled Run ignores the
// click), and wait until this run has begun, so the next check never reads
// the previous run's state or picture.
const run = async (text) => {
  if (!await until('!q(".run").disabled && q(".stop").hidden && q(".halt").hidden', 30000)) ok(false, "the previous run finished", await ev('q(".runstate").textContent'));
  await ev(`change(${JSON.stringify(text)}); q(".runstate").textContent = "queued"; q(".run").click()`);
  if (!await until('q(".runstate").textContent !== "queued"', 30000))
    ok(false, "the run started: " + text.split("\n")[0], await ev('q(".runstate").textContent'));
};
await run('cmap = "plasma"\nnp.array([[0.,1.]])');
await row(2, [12,7,134,255, 239,248,33,255], "an edited colormap");
await run("np.array([[[1.,0.,.5],[0.,1.,0.]]])");
await row(2, [255,0,127,255, 0,255,0,255], "float RGB");
await run("np.array([[[255,0,0,128],[0,255,0,255]]], dtype=np.uint8)");
await row(2, [255,0,0,128, 0,255,0,255], "integer RGBA");
await run('class Figure:\n    def _repr_svg_(self):\n        return \'<svg xmlns="http://www.w3.org/2000/svg" width="11" height="7"><rect width="11" height="7" fill="blue"/></svg>\'\nFigure()');
ok(await until('img("ground")?.width === 11 && img("ground")?.height === 7 && q(".halt").hidden'), "an SVG figure");
await run("np.zeros((1500,1500))");
ok(await until('q(".output").textContent.includes("MemoryError") && img("ground")?.width === 11 && !q(".run").disabled'), "a field over the decoded byte budget fails cleanly");
await run("while True:\n    pass");
ok(await until('!q(".stop").hidden && q(".runstate").textContent.includes("running")', 30000), "Stop offered on recompute", await ev('q(".runstate").textContent'));
await ev('q(".stop").click()');
ok(await until('q(".stop").hidden && img("ground")?.width === 11'), "Stop leaves the last good map in place");
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
