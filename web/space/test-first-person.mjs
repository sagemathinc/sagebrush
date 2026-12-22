// ci: web-browser/space order=21 chrome
// First-person walking in headless Chromium. Real pointer lock and keyboard, and a standard
// controller supplied through the Gamepad API. After bun web/build.ts, node web/space/test-first-person.mjs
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
const profile = mkdtempSync(join(tmpdir(), "space-first-person-"));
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
const tap = async (k) => { await key(k); await key(k, false); };
const click = async (x, y) => {
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
const ready = () => until("space3d.space?.nodes?.length && space3d.frames > 4", 30000);
const init = () => ev(`window.s = space3d; window.c = document.querySelector('canvas');
  window.part = name => document.querySelector('[data-c="'+name+'"]');
  window.p = s.camera.position; window.t = s.controls.target;
  window.face = () => { const o = s.objects[0]; p.copy(o.position); p.z += 15; p.y = 8; t.copy(o.position); };
  window.pad = { mapping: "standard", axes: [0,0,0,0], buttons: Array.from({length: 16}, () => ({pressed: false})) };
  Object.defineProperty(navigator, "getGamepads", { value: () => [null, pad] }); true`);
ok(await ready(), "the intro loads");
await init();
ok(await ev('part("walkhint").offsetWidth > 0'), "the controls hint is visible on first entry");
await ev('part("walkhint").querySelector(".close").click()');
ok(await ev('part("walkhint").hidden'), "the hint can be dismissed");
await send("Page.reload");
await sleep(500);
ok(await ready(), "the intro reloads");
await init();
ok(await ev('part("walkhint").hidden'), "dismissal survives a reload");
if (!(await ev("s.walking"))) await tap("g");
const locked = 'document.pointerLockElement === c && !part("aim").hidden';
const released = '!document.pointerLockElement && part("aim").hidden';
await click(620, 35);
ok(await until(locked, 4000), "a click on empty sky enters mouse look");
const look = () => ev(`face(); c.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, movementX: 90, movementY: 70 }));
  [t.x - p.x, t.y - p.y]`);
const normal = await look();
ok(normal[0] > 2 && normal[1] < -2, "relative mouse motion looks right and down without dragging", normal);
await tap("Escape");
ok(await until(released, 4000), "Escape releases the mouse and clears the sight");
await ev('part("settings").open = true');
await ev('part("invert").focus(); part("invert").click()');
await tap("Escape");
await ev("c.focus()");
await tap("Enter");
ok(await until(locked, 4000), "Enter on the canvas locks too");
const inverted = await look();
ok(inverted[0] > 2 && inverted[1] > 0, "invert Y reverses pitch only", inverted);
const target = 'part("target").textContent === s.space.nodes[0].title && !!s.objects[0].getObjectByName("hover rim")';
const opened = 's.selection?.id === s.space.nodes[0].id && !part("overlay").hidden && !document.pointerLockElement';
await ev("face()");
ok(await until(target, 4000), "the centred object lights up and is named");
await tap("e");
ok(await until(opened, 4000), "E opens that object and returns the pointer to the drawer");
const reset = async () => { await tap("Escape"); await sleep(1100); await ev("face(); c.focus()"); };
await reset();
await tap("Enter");
ok(await until(locked + " && " + target, 4000), "the sight picks again without a mouse move");
for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: 960, y: 35, button: "left", clickCount: 1 });
ok(await until(opened, 4000), "left click opens the same drawer");
await reset();

// Measure speed per simulation second (the frame loop clamps dt at 100 ms).
const speeds = await ev(`(async () => {
  const frame = () => new Promise(requestAnimationFrame), z = [];
  let prev = await frame(), before = p.z;
  for (let i = 0; i < 28; i++) {
    if (i === 0 || i === 10) dispatchEvent(new KeyboardEvent(i ? "keyup" : "keydown", {key:"ArrowUp"}));
    const now = await frame();
    z.push((before - p.z) / Math.min(0.1, (now - prev) / 1000));
    before = p.z; prev = now;
  }
  return z;
})()`);
ok(speeds[0] > 0 && speeds[0] < speeds[9] && speeds[9] <= 18.01 && speeds[10] > 0 && speeds[10] < speeds[9] && speeds.at(-1) < 0.5,
  "arrows accelerate up to walking speed and brake smoothly", speeds);
await key("Shift"); await key("d");
ok(await until("s.camera.fov > 57 && s.camera.fov <= 59", 4000), "Shift widens the field while moving");
const sprint = await ev(`(async () => {
  const frame = () => new Promise(requestAnimationFrame);
  const t0 = await frame(), x = p.x, t1 = await frame();
  return (p.x - x) / Math.min(.1, (t1 - t0) / 1000);
})()`);
ok(sprint > 22 && sprint <= 40.01, "Shift + D strafes faster than walking", sprint);
await key("d", false); await key("Shift", false);
ok(await until("s.camera.fov === 55", 5000), "the field settles back");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await ev("face(); window.x0 = p.x; pad.axes[0] = .1");
await sleep(500);
ok(await ev("Math.abs(p.x - x0) < .01 && " + released), "stick drift leaves the mouse alone");
await ev("pad.axes[0] = 1; pad.axes[2] = .45; pad.buttons[7].pressed = true");
ok(await until('p.x > x0 + 3 && t.x > p.x + .3 && !part("aim").hidden', 4000), "left stick moves, right stick turns");
ok(await ev("s.camera.fov === 55"), "reduced motion suppresses the sprint kick");
await send("Emulation.setEmulatedMedia", { features: [] });
ok(await until("s.camera.fov > 57", 4000), "right trigger sprints");
await ev("pad.axes.fill(0); pad.buttons[7].pressed = false; pad.buttons[0].pressed = true");
ok(await until("s.feet > 4", 4000), "A jumps");
ok(await until("Math.abs(s.feet - s.floorY) < .01 && s.camera.fov === 55", 5000), "land back on the floor");
await ev("pad.buttons[0].pressed = false; face()");
ok(await until(target, 4000), "the controller aims at the same object");
await ev("pad.buttons[2].pressed = true");
ok(await until(opened, 4000), "X opens it");
await ev("pad.buttons[1].pressed = true");
ok(await until('part("overlay").hidden', 4000), "B closes it");
await sleep(450);
ok(await ev('part("overlay").hidden'), "holding X does not reopen the drawer");
await ev('pad.buttons.forEach(b => b.pressed = false); part("q").focus(); pad.axes[0] = 1');
await sleep(700);
ok(await ev(released), "search keeps focus without controller takeover");
await ev('part("q").blur(); pad.axes.fill(0); c.focus(); c.requestPointerLock = () => Promise.reject(new Error("denied"))');
await tap("Enter");
ok(await until('part("hover").textContent.includes("unavailable") && ' + released, 4000), "a denied lock leaves the canvas usable");
await ev('part("patterns").open = true; part("settings").open = true');
ok(await ev(`part("hover").clientHeight > 0 && part("hover").scrollHeight <= part("hover").clientHeight &&
  part("hover").getBoundingClientRect().bottom <= part("status").getBoundingClientRect().top`),
  "the mouse look fallback fits above the object count with Patterns open");
await ev('c.dispatchEvent(new PointerEvent("pointerdown", {pointerType: "touch"}))');
ok(await ev("!s.walking && s.controls.enabled && " + released), "touch still switches to orbit");
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
