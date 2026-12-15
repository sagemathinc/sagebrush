// ci: web-browser/space order=22 chrome
// The mathematical textures in headless Chromium against the built site.
//   (after bun web/build.ts)   node web/space/test-patterns.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8500 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-patterns-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=960,640", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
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
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 960, height: 640, deviceScaleFactor: 1, mobile: false });
// (headless Chrome renders in software, under 30 fps, where Auto goes flat for speed; these checks are about painted
// patterns, so the first load starts on High; later reloads keep whatever the test chose)
await send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!sessionStorage.getItem("high-once")) { sessionStorage.setItem("high-once", "1"); try { localStorage.setItem("space3d:quality", "high"); } catch {} }` });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
const ready = "window.space3d?.objects.length > 0 && space3d.frames > 4";
ok(await until(ready, 30000), "the space loads");
await ev(`window.part = name => document.querySelector('[data-c="'+name+'"]');
  window.mesh = name => space3d.objects[0].parent.getObjectByName(name);
  window.tex = i => space3d.objects[i].userData.side.map;
  window.pixel = (t,x,y,k=0) => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    g.drawImage(t.image, x, y, 1, 1, 0, 0, 1, 1);
    return g.getImageData(0,0,1,1).data[k];
  }; true`);
const full = 'document.querySelectorAll(".layers img").length === 3 && document.querySelector(".halt").hidden';
ok(await until(full, 90000) && await ev(`part("quality").value === "high" && mesh("sky").visible &&
  ["ground","sky"].every(k => mesh(k).material.map.image instanceof HTMLImageElement)`), "the sky and ground are painted from the worker");
ok(await ev(`(() => {
  const sky = mesh("sky").material.map, floor = mesh("ground").material.map;
  return pixel(floor,64,0,1) > 140 && pixel(floor,16,16,1) < 40 &&
    pixel(sky,192,192,0) > pixel(sky,0,0,0);
})()`), "a wave crest, a trough and the bright Julia centre");
ok(await ev(`space3d.objects.every(o => {
  const b = o.children[0], { uv, normal } = b.geometry.attributes;
  const front = b.geometry.groups.find(g => b.material[g.materialIndex] === o.userData.face);
  const corners = new Set();
  for (let i = front.start; i < front.start + front.count; i++) {
    const v = b.geometry.index.getX(i);
    if (normal.getZ(v) !== 1) return false;
    corners.add(uv.getX(v) + "," + uv.getY(v));
  }
  return [...corners].sort().join(" ") === "0,0 0,1 1,0 1,1";
})`), "a single text face covers the whole front");
const y = await ev('mesh("sky").rotation.y');
ok(await until(`mesh("sky").rotation.y > ${y}`), "the sky drifts");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await until('matchMedia("(prefers-reduced-motion: reduce)").matches');
ok(await ev(`(async () => {
  const sky = mesh("sky"), angle = sky.rotation.y, glyph = space3d.objects[0].userData.glyph, spin = glyph.rotation.y;
  for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
  return sky.rotation.y === angle && glyph.rotation.y === spin;
})()`), "reduced motion freezes the sky and glyphs");
const nodes = ["code", "b", "notes", "plots", "code"].map((group, i) =>
  ({ kind: "note", id: String(i), title: "Tile " + i, group, position: [i * 10, 0, 0] }));
const load = (nodes) => ev(`space3d.load({format:"sagebrush-space",nodes:${JSON.stringify(nodes)}}).then(() => true)`);
await load(nodes);
ok(await until(full, 90000), "spaces without bindings get an editable motif sheet", await ev('part("patterns").textContent'));
ok(await ev(`tex(0) === tex(4) && space3d.objects.every((o,i) => o.userData.post[0].material.map === tex(i)) &&
  space3d.objects.map((o,i) => tex(i).name).join("|") === "Rule 30|Sine wave|Truchet tiles|Lissajous curve|Rule 30"`), "the group determines the shared side and post motif");
ok(await ev(`[0,1,2].map(y => Array.from({length:16}, (_,x) => pixel(tex(0),x*8+4,y*8+4) < 150 ? x : null)
  .filter(x => x !== null).join(",")).join("|") === "13|12,13,14|11,12,15"`), "Rule 30 grows from the seed for code");
await ev("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
await ev(`space3d.camera.position.set(0,8,12); space3d.controls.target.set(0,7,0); space3d.controls.update(); space3d.camera.updateMatrixWorld(); true`);
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 480, y: 320 });
ok(await until('part("hover").textContent.includes("About this pattern · Rule 30")'), "hover names the pattern on this object");
await ev("window.savedTile = tex(2); true");
await load(nodes.slice(2));
ok(await until(full, 30000) && await ev("tex(0) === savedTile && !savedTile.userData.gone"), "the same group keeps its tile across room changes");
const choose = (mode) => ev(`{ const q = document.querySelector('[data-c="quality"]'); q.value = "${mode}"; q.dispatchEvent(new Event("change")); }`);
await choose("high");
ok(await ev('part("quality").value === "high" && tex(0) === savedTile'), "High keeps the motifs");
await ev('window.oldFloor = mesh("ground").material.color.clone(); part("theme").click(); true');
ok(await ev('!oldFloor.equals(mesh("ground").material.color) && tex(0) === savedTile'), "the floor follows the theme, the motif stays");
await choose("low");
const flat = `!mesh("sky").visible && !mesh("ground").material.map && space3d.objects.every(o => !o.userData.side.map && !o.userData.post[0].material.map)`;
ok(await until(flat), "Low uses flat colours");
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  window.starts = 0;
  window.Worker = class extends Worker { constructor(...args) { super(...args); starts++; } };
` });
await send("Page.reload");
ok(await until(ready + ' && !window.mesh && document.querySelector(\'[data-c="quality"]\').value === "low"', 30000), "Low persists");
await ev(`window.mesh = name => space3d.objects[0].parent.getObjectByName(name); true`);
ok(await ev(flat + " && starts === 0"), "a new space starts flat without starting any worker");
await choose("auto");
ok(await until('mesh("sky").visible && !!mesh("ground").material.map && !!space3d.objects[0].userData.side.map'), "back to Auto");
ok(!errors.length, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
