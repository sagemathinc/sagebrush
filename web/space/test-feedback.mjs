// ci: web-browser/space order=80 chrome
// The 3D view in headless Chromium after bun web/build.ts. Exercise its real
// WebGL scene and Web Audio graph, including live changes to reduced motion.
//   node web/space/test-feedback.mjs
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome, startServe } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const { child: server, port: ready } = startServe(() => spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "ignore"] }));
const port = await ready;
const profile = mkdtempSync(join(tmpdir(), "space-feedback-"));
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
const ev = async (expr, ms) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, ms); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const key = async (k, down = true, extra = {}) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: k, ...extra });
await send("Runtime.enable");
await send("Page.enable");
setTimeout(() => { console.log("FAIL timed out"); process.exit(1); }, 240_000).unref();
await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 640, deviceScaleFactor: 1, mobile: false });
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  // Count voices without substituting for sound generation or playback.
  window.voices = [];
  const oscillator = AudioContext.prototype.createOscillator;
  AudioContext.prototype.createOscillator = function () {
    const voice = oscillator.call(this);
    voices.push(voice);
    return voice;
  };
  // Give the renderer reproducible intervals for the quality and easing checks: while window.clockStep is set, the
  // clock advances by exactly that once per browser frame, before any callback of that frame sees it (every callback
  // of one frame gets the same timestamp t), so each frame's gap is exactly the step, whichever callback runs first.
  const raf = requestAnimationFrame.bind(window);
  let lastT = null, exact = null, shown;
  window.requestAnimationFrame = f => raf(t => {
    if (window.clockStep && t !== lastT) {
      lastT = t;
      // (exact: the unrounded clock, picked up again whenever the test sets window.clock itself; clockRound: timestamps
      //  rounded to 0.1 ms, as browsers report them)
      exact = (window.clock === shown && exact !== null ? exact : window.clock ?? t) + window.clockStep;
      shown = window.clock = window.clockRound ? Math.round(exact * 10) / 10 : exact;
      window.clockFrames--;
    }
    f(window.clock ?? t);
  });
` });
const sound = 'document.querySelector(\'[data-c="sound"]\')', quality = 'document.querySelector(\'[data-c="quality"]\')';
const width = 'document.querySelector("canvas").width';
async function open() {
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
  ok(await until("window.space3d?.space && space3d.frames > 3 && !window.sign", 30000), "intro loads");
  await ev(`window.sign = () => space3d.objects[0].children[0], window.scene = () => space3d.objects[0].parent, true`);
}
const frames = (count, ms) => ev(`new Promise(resolve => {
  window.clockFrames = ${count};
  window.clockStep = ${ms};
  (function wait() {
    if (window.clockFrames > 0) return requestAnimationFrame(wait);
    window.clockStep = 0;
    resolve(true);
  })();
})`, Math.max(30000, count * 250)); // (each step waits for a real frame, which is slow in headless Chromium)
const choose = (mode) => ev(`${quality}.value = "${mode}", ${quality}.dispatchEvent(new Event("change"))`);
await open();
ok(await ev(`${quality}.value === "auto" && ${sound}.getAttribute("aria-pressed") === "false" && !voices.length`), "Auto, silent by default");
await frames(18, 110);
ok(await ev(`${width} === 700`), "sustained slow frames lower Auto resolution");
await frames(65, 16);
ok(await ev(`${width} === 700`), "a short recovery does not oscillate");
// (still under 30 fps at the lowest resolution: Auto goes flat by itself and says so; sustained headroom brings it back)
const autoLow = 'document.querySelector(\'[data-c="autolow"]\')', autoLabel = `${quality}.querySelector('option[value="auto"]').textContent`;
ok(await ev(`${autoLabel} === "Auto" && ${autoLow}.hidden`), "Auto starts with full patterns");
await frames(40, 110);
await frames(2, 110);
ok(await ev(`${quality}.value === "auto" && ${autoLabel} === "Auto (low)" && !${autoLow}.hidden && /Patterns paused for speed/.test(${autoLow}.textContent)`),
  "under 30 fps at the lowest resolution, Auto goes flat and says why", await ev(autoLabel));
ok(await ev(`document.querySelector('[data-c="fps"]').textContent.includes("Auto (low)")`), "the frame meter names the mode");
await frames(520, 16);
ok(await ev(`${autoLabel} === "Auto" && ${autoLow}.hidden`), "6 s at 55+ fps restores the patterns");
// (the thresholds themselves, at their edges: 10 s at 10 fps goes flat and 7 s at 55 fps brings the patterns back;
//  just over 30 fps (30.1) stays, and 29.9 fps at the lowest resolution goes flat)
await frames(100, 100);
ok(await ev(`${autoLabel} === "Auto (low)"`), "10 s at 10 fps goes flat");
await frames(385, 1000 / 55);
ok(await ev(`${autoLabel} === "Auto" && ${autoLow}.hidden`), "7 s at 55 fps restores the patterns", await ev(autoLabel));
await frames(100, 100);
await ev("window.clockRound = true");
await frames(385, 1000 / 55);
await ev("window.clockRound = false");
ok(await ev(`${autoLabel} === "Auto" && ${autoLow}.hidden`), "7 s at 55 fps with timestamps rounded to 0.1 ms restores the patterns", await ev(autoLabel));
await frames(150, 1000 / 30.1);
ok(await ev(`${autoLabel} === "Auto"`), "5 s at 30.1 fps stays with patterns", await ev(autoLabel));
await frames(150, 1000 / 29.9);
ok(await ev(`${autoLabel} === "Auto (low)"`), "5 s at 29.9 fps at the lowest resolution goes flat", await ev(autoLabel));
await choose("high");
ok(await ev(`${width} === 1000`), "High restores native resolution");
await choose("low");
ok(await ev(`${width} === 700 && document.querySelector("canvas").clientWidth === 1000`), "Low trims pixels without resizing the view", await ev(width));
await ev("delete window.clock");
await ev("space3d.load({format:'sagebrush-space',nodes:[{id:'a',title:'One',kind:'note',position2d:[4,0]},{id:'b',title:'Two',kind:'note',position2d:[-4,0]}],edges:[{from:'a',to:'b'}]}).then(()=>{window.clock=performance.now()+60})");
await frames(1, 10);
ok(await ev("sign().scale.x < 1 && sign().scale.x > 0 && sign().scale.x > space3d.objects[1].children[0].scale.x"), "staggered entrance");
await frames(8, 100);
ok(await ev(`sign().scale.x === 1 && scene().fog.color.equals(scene().background) && scene().getObjectByName("stand shadows").count === 6`), "signs settle, fog matches the sky, slab, post and contact shadows per stand");
// Check actual pixels too. An instanced patch can be present but hidden by the depth test.
const shadow = await ev(`(async () => {
  const batch = scene().getObjectByName("stand shadows"), gl = document.querySelector("canvas").getContext("webgl2");
  const p = space3d.camera.position.clone().fromArray(batch.instanceMatrix.array, 12).project(space3d.camera);
  const pixel = () => new Promise(resolve => requestAnimationFrame(() => {
    const rgba = new Uint8Array(4);
    gl.readPixels((1+p.x)*gl.drawingBufferWidth/2, (1+p.y)*gl.drawingBufferHeight/2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    resolve(rgba[0]);
  }));
  const shaded = await pixel();
  batch.visible = false;
  const lit = await pixel();
  batch.visible = true;
  return [shaded, lit];
})()`);
ok(shadow[1] - shadow[0] > 10, "the projected shadow darkens the floor", shadow);
await choose("high"); // Low has no sky. Check all three animations at full detail.
const state = '[scene().getObjectByName("sky").rotation.y, space3d.floorLinks.material.map.offset.x, space3d.objects[0].userData.glyph.rotation.y]';
const before = await ev(state);
await frames(3, 50);
ok((await ev(state)).every((v, i) => v !== before[i]), "sky, link ink and glyphs move");
const [x, y] = await ev("(()=>{const p=space3d.objects[0].position.clone().project(space3d.camera); return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2]})()");
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
ok(await until('!!sign().getObjectByName("hover rim")'), "pointer finds a rim on the slab");
await ev('space3d.select("a"), window.clock = performance.now() + 75');
await frames(1, 5);
ok(await ev('sign().scale.x > 1 && !!sign().getObjectByName("selection glow") && !voices.length'), "opening pops and glows, still silent");
await frames(10, 100);
ok(await ev('sign().scale.x === 1 && !!sign().getObjectByName("selection glow")'), "pop settles, glow stays");
await key("Escape"); await key("Escape", false);
ok(await ev('!scene().getObjectByName("selection glow")'), "closing clears the glow");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await frames(2, 40);
const still = await ev(state);
await frames(4, 50);
ok(JSON.stringify(await ev(state)) === JSON.stringify(still), "live reduced motion freezes sky, links and glyphs");
await ev('space3d.setGround(false)');
await frames(2, 50);
ok(await ev(`!space3d.floorLinks.visible && !scene().getObjectByName("stand shadows") &&
  scene().children.some(m => m.isLineSegments && m.visible && m.material.map === space3d.floorLinks.material.map && m.geometry.attributes.uv.getX(1) >= 1)`), "Float switches immediately to ink on the straight lines, no shadows");
await ev('space3d.select("b"), window.clock = performance.now() + 80');
await frames(1, 5);
ok(await ev('space3d.objects[1].children[0].scale.x === 1'), "no pop with reduced motion");
await key("Escape"); await key("Escape", false);
await choose("low");
const toggle = async () => {
  await ev('document.querySelector("[data-c=settings]").open = true');
  const [x, y] = await ev(`(()=>{const r=${sound}.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
await toggle();
ok(await until('voices.length === 5 && voices[0].context.state === "running"'), "sound starts a four-voice pad and one button click");
await open();
ok(await ev(`${sound}.getAttribute("aria-pressed") === "true" && ${quality}.value === "low" && !voices.length`), "preferences survive reload, audio waits for a gesture");
await key("h"); await key("h", false);
ok(await until('voices.length === 4 && voices[0].context.state === "running"'), "a key restarts the pad");
await toggle();
ok(await until('voices[0].context.state === "closed"'), "off closes the graph");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
