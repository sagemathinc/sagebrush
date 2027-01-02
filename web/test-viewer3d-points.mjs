// ci: web-runner order=619 chrome
// The 3D viewer's points (web/viewer3d.js), alone in a page, in headless Chromium: every point's own pixels are counted in
// every frame while the scene turns.
//   - seven single points beside a curve, forty in one object, balls, sizes in the scene's units, translucent ones, sizes
//     that differ: each keeps its size in every frame;
//   - points of one size, shading and opacity that follow each other are one draw, however many objects they come in;
//   - of two points at one place the first is seen, whatever is drawn before them; a colour map's value over 1 is full colour;
//   - with WebGL2 and with WebGL1;
//   - they are drawn as triangles: here the browser's own point primitive draws nothing. (A stand-in for graphics that lose
//     such points once a view is turned; no graphics that do so was at hand.)
//   CHROME=chromium node web/test-viewer3d-points.mjs
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { devtoolsPort, launchChrome } from "./test-port.mjs";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "  " + JSON.stringify(detail).slice(0, 600))); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (on the axis the scene turns about, so none hides another; six colours that are told apart shaded or not)
const COLOURS = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff"];
const base = { version: 1, lo: [-1, -1, 0], hi: [1, 1, 4], scale: [1, 1, 1], frame: false, azimuth: 20, elevation: 10 };
const curve = { type: "lines", color: "#222222", width: 1, pos: Array.from({ length: 199 }, (_, t) => [t, t + 1].flatMap((s) => [Math.cos(s / 10), Math.sin(s / 10), s / 50])).flat() };
const at = (k, n) => [0, 0, 0.3 + 3.4 * k / Math.max(1, n - 1)];
const single = (n, size) => Array.from({ length: n }, (_, k) => ({ type: "points", color: COLOURS[k % 6], size: typeof size === "function" ? size(k) : size, pos: at(k, n) }));
const f32 = (a) => Buffer.from(new Float32Array(a).buffer).toString("base64"), u32 = (a) => Buffer.from(new Uint32Array(a).buffer).toString("base64");
const world = (n, size, more) => ({ type: "points2", color: "#ff0000", size, positions: f32(Array.from({ length: n }, (_, k) => at(k, n)).flat()),
  colors: u32(Array.from({ length: n }, (_, k) => parseInt(COLOURS[k % 6].slice(1), 16))), ...more });
const spot = (color, size, z) => ({ type: "points", color, size, pos: [0, 0, z] });
const disc = (size) => Math.PI / 4 * (2.4 * Math.sqrt(size)) ** 2;
// (each: the scene; how many points; a point's pixels, if they are known beforehand; the draws its points take)
const scenes = {
  "seven single points beside a curve": { scene: { ...base, objects: [curve, ...single(7, 12)] }, n: 7, area: disc(12), draws: 1 },
  "forty points in one object": { scene: { ...base, objects: [{ type: "points", color: "#ff0000", size: 4, pos: Array.from({ length: 40 }, (_, k) => at(k, 40)).flat() }] }, n: 40, area: disc(4), draws: 1 },
  "single points of two sizes": { scene: { ...base, objects: single(6, (k) => (k < 3 ? 9 : 25)) }, n: 6, draws: 2 },
  "twelve balls in the scene's units": { scene: { ...base, version: 2, objects: [world(12, 0.15, { shader: "3d" })] }, n: 12, draws: 1 },
  "flat points in the scene's units, in two objects": { scene: { ...base, version: 2, objects: [world(6, 0.2, { shader: "flat" }), world(6, 0.2, { shader: "flat" })] }, n: 6, draws: 1 },
  "a small point after a larger one at its place, and before both one of its size": { scene: { ...base, objects: [spot("#ff0000", 9, 3), spot("#0000ff", 100, 1), spot("#00ff00", 9, 1)] }, seen: ["#ff0000", "#0000ff"], draws: 3 },
  "the same in the scene's units": { scene: { ...base, version: 2, objects: [world(1, 0.2, { shader: "flat" }), ...["#0000ff", "#00ff00"].map((c, k) => ({ type: "points2", shader: "flat", color: c, size: k ? 0.2 : 0.5, positions: f32([0, 0, 2]) }))] }, seen: ["#ff0000", "#0000ff"], draws: 3 },
  "one point after 65,536 others": { scene: { ...base, version: 2, objects: [world(65537, 0.1, { shader: "flat", colors: undefined, positions: f32([...Array.from({ length: 65536 }, () => [0, 0, 1]), [0, 0, 3]].flat()),
    attribute: f32(Array.from({ length: 65537 }, (_, k) => +(k > 65535))), color_range: [0, 1], color_map: [0, 1, 0, 0, 1, 0, 0, 1] })] }, seen: ["#ff0000", "#0000ff"], draws: 2 },
  "a colour map with a value over 1": { scene: { ...base, version: 2, objects: [{ type: "points2", shader: "flat", color: "#0000ff", size: 0.3, positions: f32([0, 0, 2]), attribute: f32([0]), color_range: [0, 1], color_map: [0, 1.01, 0, 0, 1, 1.01, 0, 0] }] }, seen: ["#ff0000"], draws: 1 },
  "translucent points": { scene: { ...base, version: 2, objects: [world(6, 0.2, { shader: "flat", opacity: 0.5 })] }, n: 6, draws: 1 },
};
const page = `<!doctype html><style>body { margin: 0; background: #fff }</style><div id="at"></div><script>
const how = new URLSearchParams(location.search).get("gl"), G = window.WebGL2RenderingContext, own = HTMLCanvasElement.prototype.getContext;
if (how !== "2") HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind === "webgl2" ? null : own.call(this, kind, ...a); };
window.draws = 0;
for (const T of [WebGLRenderingContext, G]) {
  const p = T.prototype, clear = p.clear, arrays = p.drawArrays, elements = p.drawElements;
  // (triangles drawn since the view was last cleared: one frame's)
  p.clear = function (...a) { window.draws = 0; return clear.apply(this, a); };
  p.drawArrays = function (mode, first, n) { if (mode === 0) return; if (mode === 4) window.draws++; return arrays.call(this, mode, first, n); };
  p.drawElements = function (mode, ...a) { if (mode === 0) return; return elements.call(this, mode, ...a); };
}
const scenes = ${JSON.stringify(Object.fromEntries(Object.entries(scenes).map(([k, v]) => [k, v.scene])))};
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
// (a pixel's colour: the channels well above its least one; a shaded ball's light adds to all three alike)
function count(c) {
  const k = document.createElement("canvas"); k.width = c.width; k.height = c.height;
  const g = k.getContext("2d", { willReadFrequently: true }); g.drawImage(c, 0, 0);
  const d = g.getImageData(0, 0, k.width, k.height).data, n = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 60) { const m = Math.min(d[i], d[i + 1], d[i + 2]) + 70; n[(d[i] > m) + 2 * (d[i + 1] > m) + 4 * (d[i + 2] > m)]++; }
  return n;
}
// Mounts the scene and turns it: the pixels of each colour in each frame, and the triangle draws of the last one.
window.turn = async (name) => {
  const box = document.querySelector("#at"); box.replaceChildren();
  if (!SagebrushViewer3d.mount(box, scenes[name])) return { why: box.textContent };
  await frame();
  const c = box.querySelector("canvas"), start = c.sagebrush.view.az, frames = [count(c)], draws = [window.draws];
  const key = (type) => c.dispatchEvent(new KeyboardEvent(type, { key: "ArrowLeft", code: "ArrowLeft", bubbles: true }));
  c.focus(); key("keydown");
  for (let i = 0; i < 24; i++) { await frame(); frames.push(count(c)); draws.push(window.draws); }
  key("keyup");
  const v = c.sagebrush.view.az - start;
  document.activeElement.blur();
  return { frames, draws, turned: Math.abs(v), webgl2: !!own.call(c, "webgl2") };
};
</script><script src="/viewer3d.js"></script>`;

const viewer = readFileSync(new URL("viewer3d.js", import.meta.url));
const server = createServer((q, a) => { const js = q.url === "/viewer3d.js"; a.writeHead(200, { "content-type": js ? "text/javascript" : "text/html; charset=utf-8" }); a.end(js ? viewer : page); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { profile, close } = launchChrome("sb-viewer3d-points-", ["--headless=new", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--remote-debugging-port=0", "--window-size=900,700", "about:blank"]);
let ws;
try {
  const port = await devtoolsPort(profile);
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waits = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waits.get(d.id)?.(d); waits.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { waits.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const { result } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value; };
  const bit = (c) => (parseInt(c.slice(1, 3), 16) ? 1 : 0) + (parseInt(c.slice(3, 5), 16) ? 2 : 0) + (parseInt(c.slice(5, 7), 16) ? 4 : 0);
  for (const [how, what] of [["2", "WebGL2"], ["1", "WebGL1"]]) {
    await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?gl=${how}` });
    for (const end = Date.now() + 10_000; Date.now() < end && !(await ev(`document.readyState === "complete" && location.search === "?gl=${how}" && !!window.turn`).catch(() => false)); await sleep(50));
    for (const [name, { n, area, draws, seen }] of Object.entries(scenes)) {
      const r = await ev(`turn(${JSON.stringify(name)})`);
      if (!r.frames) { ok(false, `${what}: ${name}`, r); continue; }
      // (of each colour: how many points have it, and the pixels a point has in each frame)
      const one = name.startsWith("forty"), off = [];
      let least = Infinity;
      COLOURS.forEach((c, j) => {
        const many = seen ? +seen.includes(c) : one ? (j ? 0 : n) : Math.ceil((n - j) / 6);
        if (!many) { if (r.frames.some((f) => f[bit(c)])) off.push({ colour: c, like: 0 }); return; }
        const each = r.frames.map((f) => f[bit(c)] / many), like = area ?? each[0];
        least = Math.min(least, ...each);
        if (like < 10 || each.some((x) => Math.abs(x - like) > 0.2 * like + 2)) off.push({ colour: c, like: Math.round(like), each: each.map(Math.round) });
      });
      ok(!off.length && r.turned > 15 && r.webgl2 === (how === "2"), `${what}: ${name}: ${seen ? "what is in front has" : "each has"} its pixels in all ${r.frames.length} frames of a turn (at least ${Math.round(least)})`, { turned: r.turned, webgl2: r.webgl2, off });
      ok(r.draws.every((d) => d === draws), `…in ${draws === 1 ? "one draw" : draws + " draws"}`, r.draws);
    }
  }
} catch (e) {
  ok(false, "threw: " + (e?.stack ?? e));
} finally {
  ws?.close();
  await close();
  server.close();
}
console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `viewer3d-points: all ${checks} passed`);
process.exit(failures ? 1 : 0);
