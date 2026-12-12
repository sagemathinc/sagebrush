// ci: web-browser/space order=25 chrome
// Drone controls, the chart and quick travel in Chromium against the built site.
//   (after bun web/build.ts) CHROME=chromium node web/space/test-drone.mjs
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
const profile = mkdtempSync(join(tmpdir(), "space-drone-"));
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
ok(await until(`/objects/.test(document.querySelector('[data-c="status"]')?.textContent ?? '')`, 30000), "the space loads");
const tap = async (k) => { await key(k); await key(k, false); };
const ui = (k) => `document.querySelector('[data-c="${k}"]')`;
const p = "space3d.camera.position", target = "space3d.controls.target", menu = ui("places");
const drone = `${ui("drone")}.getAttribute("aria-pressed") === "true"`;
const bank = `Math.abs(${p}.clone().set(1,0,0).applyQuaternion(space3d.camera.quaternion).y)`;
const speed = `Number(${ui("instruments")}.textContent.split(" ").at(-1))`;
const frames = async (n) => until(`space3d.frames >= ${await ev("space3d.frames") + n}`);
// The status appears before the first camera flight. Taking off cancels that flight,
// so wait for the opening view instead of steering with the eye and target coincident.
ok(await until(`${p}.z > ${target}.z`), "the opening view faces the space");
if (!await ev("space3d.walking")) await tap("g");
await ev(`${ui("q")}.focus()`);
await tap("f"); await tap("1"); await tap("Escape");
ok(await ev(`space3d.walking && ${ui("back")}.disabled`), "typing does not launch the drone or quick travel");
await tap("f");
ok(await ev(`${drone} && !space3d.walking && !space3d.controls.enabled`), "F takes off from walking");
await key("ArrowRight");
ok(await until(`${bank} > 0.04 && ${target}.x > ${p}.x`), "right arrow turns and banks right");
await key("ArrowRight", false);
ok(await until(`${bank} < 0.005`), "levels after the turn");
const y = await ev(p + ".y");
await key("e");
ok(await until(`${p}.y > ${y + 4} && ${speed} > 10`), "E climbs");
await key("e", false);
const release = await ev(p + ".y");
ok(await until(`${p}.y > ${release + 0.2} && ${speed} === 0`), "coasts after release, then brakes");
await key("q");
ok(await until(`${p}.y < ${release}`), "Q descends");
await key("q", false);
await tap("f");
ok(await ev("space3d.walking"), "F returns to walking");

// Nine destinations, the first with two subgroups. Explicit coordinates pin the framing and
// the chart's inverse, including the front-to-back direction. The ninth is a room.
const nodes = [-31, -29, -20, -15, -10, 0, 5, 10, 20, 30].map((x, i) => ({
  id: String(i), kind: i === 9 ? "dir" : "note", title: "Place " + i, size: [4, 3, 2],
  group: i < 2 ? "west/" + i : "area" + i, position: [x, 0, 0],
}));
await ev(`space3d.load(${JSON.stringify({format:"sagebrush-space", version:1, nodes, groundView:{from:[0,8,49],to:[0,8,0]}})})`);
ok(await until(`${menu}.children.length === 9 && ${menu}.firstChild.textContent.endsWith("west") && Math.abs(${p}.z - 49) < 0.01`), "one destination per top-level group or room");
// North-facing arrow at the bottom, with a translucent cone above it on an empty part of the chart.
const pixels = await ev(`(() => {
  const m = ${ui("map")}, g = m.getContext("2d");
  const pixel = (x,y) => [...g.getImageData(m.width*x, m.height*y, 1, 1).data];
  return [pixel(0.505,0.89), pixel(0.505,0.72), pixel(0.12,0.72)];
})()`);
ok(pixels[0].every(v => v === 255) && pixels[1][3] > 0 && pixels[1][3] < 255 && !pixels[2][3], "map arrow and northward cone", pixels);
await tap("1");
ok(await until(`${p}.x < -0.1 && ${p}.x > -29.9 && ${p}.y > 9`, 2500), "even on foot travel follows an arc");
ok(await until(`Math.abs(${target}.x + 30) < 0.01 && Math.abs(${target}.z) < 0.01`), "1 frames both west objects");
await tap("9");
ok(await until(`Math.abs(${target}.x - 30) < 0.01`), "9 reaches the room");
await tap("b");
ok(await until(`Math.abs(${target}.x + 30) < 0.01`), "Back restores the departure view");
await tap("f");
ok(await until(`space3d.walking && Math.abs(${target}.x - 30) < 0.01`), "F still goes forward after Back");
await tap("t"); await tap("ArrowDown"); await key("Enter", true, {text:"\r", windowsVirtualKeyCode:13}); await key("Enter", false);
ok(await until(`${menu}.hidden && Math.abs(${target}.x + 20) < 0.01`), "keyboard travel list selects the second destination");
const center = async (selector) => ev(`(() => { const r = ${selector}.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2}; })()`);
const map = await center(ui("map"));
for (const type of ["mousePressed","mouseReleased"]) await send("Input.dispatchMouseEvent", {type, ...map, button:"left", clickCount:1});
ok(await until(`Math.abs(${p}.x + 0.5) < 0.1 && Math.abs(${p}.z - 24) < 0.1`), "a click at chart center flies to the layout midpoint");
await tap("m"); await tap("ArrowRight"); await tap("ArrowUp"); await tap("Enter");
ok(await until(`${p}.x > 1.7 && ${p}.z < 22`), "map arrows and Enter fly east and north");

// Reduced motion also makes speed comparisons independent of the machine's frame rate.
await send("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion",value:"reduce"}]});
await tap("1"); await frames(2);
ok(await ev(`Math.abs(${target}.x + 30) < 0.01`), "reduced motion skips the travel arc");
await ev(`${ui("drone")}.click()`);
const climb = async (z) => ev(`new Promise(done => {
  ${p}.set(0,7,${z}); ${target}.set(0,7,${z - 10});
  dispatchEvent(new KeyboardEvent("keydown",{key:"e"}));
  requestAnimationFrame(() => { const v = ${speed}; dispatchEvent(new KeyboardEvent("keyup",{key:"e"})); done(v); });
})`);
const near = await climb(2), far = await climb(100);
ok(near > 0 && near < far / 2, "soft speed limit near objects", {near, far});
await key("ArrowLeft"); await frames(3);
ok(await ev(`${bank} < 0.001 && ${speed} === 0`), "reduced motion skips banking and coasting");
await key("ArrowLeft", false);
await tap("f");
await send("Emulation.setTouchEmulationEnabled", {enabled:true, maxTouchPoints:5});
await send("Emulation.setDeviceMetricsOverride", {width:390, height:844, deviceScaleFactor:1, mobile:true});
await ev(`localStorage.setItem("space3d:folded","1")`);
await send("Page.navigate", {url:`http://127.0.0.1:${port}/space/?space=project.space.json`});
ok(await until(`space3d.space?.tree && ${menu}.children.length && space3d.frames > 3`), "the project room has a fresh list");
const touch = (type, ...points) => send("Input.dispatchTouchEvent", {type, touchPoints:points});
const tapOn = async (selector) => { await touch("touchStart", await center(selector)); await sleep(80); await touch("touchEnd"); };
await tapOn(ui("drone"));
ok(await until(drone), "touch takes off with the panel folded");
const height = await ev(p + ".y");
await touch("touchStart", await center(`document.querySelector('[data-thrust="e"]')`));
ok(await until(`${p}.y > ${height + 1}`, 4000), "holding the touch control climbs");
await touch("touchEnd");
await tapOn(ui("travel"));
ok(await until(`!${menu}.hidden`), "touch opens the travel list");
await tapOn(menu + ".firstChild");
ok(await until(`${menu}.hidden && !${ui("back")}.disabled`), "touch selects a room");
// Keep the drag separate from the taps. A fast swipe can suppress a following tap in Chromium.
await frames(3);
const heading = await ev(`${target}.x - ${p}.x`);
await touch("touchStart", {x:140,y:380});
for (const x of [160,180,200,220]) await touch("touchMove", {x,y:380});
await touch("touchEnd");
ok(await until(`${target}.x - ${p}.x > ${heading + 1} && ${drone}`, 4000), "touch drag steers without switching to orbit");
await ev('space3d.enter("d:geometry")');
ok(await until(`${menu}.children.length === 1 && ${menu}.firstChild.textContent.endsWith("geometry")`), "destinations update inside a folder");
await ev("space3d.leave()");
ok(await until(`${menu}.children.length === 3 && ${menu}.firstChild.textContent.endsWith("geometry/")`), "leaving restores parent destinations");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
