// ci: web-runner order=619 chrome
// Moving around a 3D drawing (web/move3d.js) by itself, without the 3D viewer: a page whose drawing is a few points on a
// 2D canvas, moved with the browser's own mouse, touch and keyboard input in headless Chrome. The page's clock and its
// frames are the test's, so that a flick, a glide and a walk are the same on any machine.
//   node web/test-move3d.mjs             (CHROME=...; it needs no build and no server)
import { readFileSync } from "node:fs";
import { CHROME_START_MS, devtoolsPort, launchChrome } from "./test-port.mjs";

let failures = 0;
const ok = (c, msg, detail) => {
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""));
  if (!c) failures++;
};
const near = (a, b, eps = 1e-6) => [a].flat().every((x, i) => Math.abs(x - [b].flat()[i]) <= eps);

const chrome = launchChrome("sb-move3d-", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--window-size=800,700", "about:blank"]);
const port = await devtoolsPort(chrome.profile, CHROME_START_MS, { child: chrome.chrome });
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { pending.get(m.id)?.(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
// (every call bounded: a hung page fails the check instead of the run)
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id, timer = setTimeout(() => reject(new Error("no answer: " + method)), 30000);
  pending.set(i, (m) => { clearTimeout(timer); if (m.error) reject(new Error(method + ": " + m.error.message)); else resolve(m.result); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

// ---- the page: its clock and frames, and a drawing of its own
function page() {
  let clock = 1000, queue = [], n = 0;
  performance.now = () => clock;
  window.requestAnimationFrame = (f) => { queue.push([++n, f]); return n; };
  window.cancelAnimationFrame = (i) => { queue = queue.filter(([j]) => j !== i); };
  window.wait = (ms) => { clock += ms; };
  // `count` frames, 16 ms apart; how many had something to do
  window.frames = (count) => {
    let ran = 0;
    for (let i = 0; i < count; i++) { clock += 16; const now = queue; queue = []; if (now.length) ran++; for (const [, f] of now) f(clock); }
    return ran;
  };
  document.body.innerHTML = '<canvas id="c" width="400" height="300" style="position:absolute;left:50px;top:40px;width:400px;height:300px"></canvas><div style="height:5000px"></div>';
  window.POINTS = [[0, 0, 0], [0.8, 0.2, 0.3], [-0.5, 0.6, -0.4]];
  // the pixel a point is drawn at, from camera() alone
  window.project = (p, move = window.move, ortho = false) => {
    const { eye, dist, f, r, u } = move.camera(), v = p.map((x, i) => x - eye[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const s = 150 / Math.tan(15 * Math.PI / 180) / (ortho ? dist : dot(v, f));
    return [200 + s * dot(v, r), 150 - s * dot(v, u)];
  };
  window.start = (options = {}) => {
    const c = document.getElementById("c"), g = c.getContext("2d");
    window.drawn = 0; window.modes = [];
    window.move = window.SagebrushMove3d.attach(c, {
      draw() {
        window.drawn++;
        g.clearRect(0, 0, 400, 300);
        for (const p of window.POINTS) { const [x, y] = window.project(p); g.fillRect(x - 4, y - 4, 8, 8); }
      },
      pick: (x, y) => window.POINTS.find((p) => { const q = window.project(p); return Math.hypot(q[0] - x, q[1] - y) < 8; }) ?? null,
      mode: (what) => window.modes.push(what), ...options });
    window.move.redraw();
    window.frames(1);
  };
}
const view = () => ev("move.view");
const frames = (n) => ev(`frames(${n})`);
const fresh = async (options = "{}") => { await ev(`window.move?.release(); document.activeElement?.blur(); scrollTo(0, 0); start(${options}); 1`); };
const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x: 50 + x, y: 40 + y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
const drag = async (dx, dy, { steps = 5, rest = 200, ...more } = {}) => {
  await mouse("mousePressed", 200, 150, more);
  for (let i = 1; i <= steps; i++) { await ev("wait(10)"); await mouse("mouseMoved", 200 + dx * i / steps, 150 + dy * i / steps, more); }
  await ev(`wait(${rest})`);
  await mouse("mouseReleased", 200 + dx, 150 + dy, more);
};
const key = (type, code, k = code) => send("Input.dispatchKeyEvent", { type, code, key: k, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0 });
const press = async (code, k) => { await key("rawKeyDown", code, k); await key("keyUp", code, k); };
const wheel = (x, y, deltaY) => send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 50 + x, y: 40 + y, deltaX: 0, deltaY });
const touch = (type, ...points) => send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], i) => ({ x: 50 + x, y: 40 + y, id: i + 1 })) });
// what listens on the element, the document and the window
const listeners = async () => {
  const found = [];
  for (const what of ["document.getElementById('c')", "document", "window"]) {
    const { result } = await send("Runtime.evaluate", { expression: what });
    for (const l of (await send("DOMDebugger.getEventListeners", { objectId: result.objectId })).listeners) found.push(what + " " + l.type);
  }
  return found.sort();
};

try {
  await send("Runtime.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await ev(`(${page})()`);
  const none = await listeners();
  await ev(readFileSync(new URL("move3d.js", import.meta.url), "utf8"));
  ok(await ev("!window.SagebrushViewer3d && !!window.SagebrushMove3d"), "the module is there without the viewer");

  await fresh("{ home: { az: 10, el: 20 } }");
  ok(near(await ev("[move.view.az, move.view.el, move.view.zoom, ...move.view.t]"), [10, 20, 1, 0, 0, 0]), "it begins at home (what home leaves out has its usual value)");
  await ev("move.set({ az: 50, t: [1, 0, 0] })");
  ok(await ev("move.view.az === 50 && move.view.el === 20 && JSON.stringify(move.start) === JSON.stringify({ az: 10, el: 20, zoom: 1, t: [0, 0, 0] })"), "set() is there at once, and start stays home");
  for (const ortho of [false, true]) {
    await fresh(`{ ortho: ${ortho}, home: { zoom: 1.7, t: [0.1, 0.2, 0.3] } }`);
    const off = await ev(`(() => { const p = POINTS[1], [x, y] = project(p, move, ${ortho}), { o, dir } = move.ray(x, y), v = p.map((a, i) => a - o[i]), s = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]; return Math.hypot(...v.map((a, i) => a - s * dir[i])); })()`);
    ok(off < 1e-9, `the ray through a point's pixel goes through the point (${ortho ? "parallel" : "perspective"})`, off);
  }

  // ---- the mouse
  await fresh();
  let a = await view();
  await drag(60, 20);
  let b = await view(), n = await ev("drawn");
  ok(near([b.az, b.el, b.zoom, ...b.t], [a.az - 30, a.el + 10, 1, 0, 0, 0]), "a drag turns, half a degree a pixel", b);
  await frames(1);
  ok((await ev("drawn")) === n + 1, "and the page draws once for all its moves");
  ok((await frames(20)) === 0 && near((await view()).az, b.az), "let go after a rest, it stays and draws no more");

  await drag(60, 0, { rest: 5 });
  b = await view();
  await frames(10);
  const c = await view();
  await frames(400);
  const d = await view();
  ok(c.az < b.az - 5 && d.az < c.az, "a flick spins on", [b.az, c.az, d.az]);
  ok((await frames(5)) === 0, "and comes to rest");

  for (const [how, more] of [["shift-drag", { modifiers: 8 }], ["right-drag", { button: "right", buttons: 2 }]]) {
    await fresh();
    a = await view();
    const q = await ev("project([0, 0, 0])");
    await drag(40, 30, more);
    b = await view();
    ok(b.az === a.az && b.el === a.el && near(await ev("project([0, 0, 0])"), [q[0] + 40, q[1] + 30], 1e-6), `a ${how} pans: the target's plane goes with the pointer`, b);
  }

  // ---- the wheel (the point of the target's plane that is under the pointer, and where it is drawn after)
  const under = "(() => { const { o, dir } = move.ray(320, 90), { dist, eye, f } = move.camera(), d3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const s = (dist + d3(eye.map((x, i) => x - o[i]), f)) / d3(dir, f); return o.map((x, i) => x + s * dir[i]); })()";
  for (const ortho of [false, true]) {
    await fresh(`{ ortho: ${ortho} }`);
    await ev("document.getElementById('c').focus()");
    const p = await ev(under), q = `project(${JSON.stringify(p)}, move, ${ortho})`, before = await ev(q);
    await wheel(320, 90, -200);
    b = await view();
    ok(b.zoom > 1.3 && near(before, [320, 90]) && near(await ev(q), before), `the wheel zooms and keeps the point under the pointer (${ortho ? "parallel" : "perspective"})`, [b, before, await ev(q)]);
  }
  for (const ortho of [false, true]) {
    await fresh(`{ ortho: ${ortho} }`);
    await ev("document.getElementById('c').focus()");
    await wheel(200, 150, -200);
    await drag(90, 0);
    b = await view();
    ok(b.zoom > 1.3 && near(b.t, [0, 0, 0]) && near(await ev(`project([0, 0, 0], move, ${ortho})`), [200, 150]), `zoomed at its middle and then turned, the drawing stays in the middle (${ortho ? "parallel" : "perspective"})`, b);
  }
  await fresh();
  await wheel(200, 150, -200);
  ok((await view()).zoom === 1, "without the focus the wheel is the page's");
  await fresh("{ wheel: () => true }");
  await wheel(200, 150, -200);
  ok((await view()).zoom > 1.3, "unless the page gives it to the drawing");

  // ---- double click
  await fresh();
  const p = await ev("project(POINTS[1])");
  for (const clickCount of [1, 2]) { await mouse("mousePressed", ...p, { clickCount }); await mouse("mouseReleased", ...p, { clickCount }); }
  await frames(10);
  b = await view();
  await frames(60);
  a = await view();
  ok(!near(b.t, [0.8, 0.2, 0.3]) && near(a.t, [0.8, 0.2, 0.3]) && a.zoom > 1, "a double click glides to the point under it", [b, a]);
  ok(near(await ev("project(POINTS[1])"), [200, 150]), "which is then in the middle");
  for (const clickCount of [1, 2]) { await mouse("mousePressed", 5, 5, { clickCount }); await mouse("mouseReleased", 5, 5, { clickCount }); }
  await frames(60);
  a = await view();
  ok(near([a.zoom, ...a.t], [1, 0, 0, 0]), "beside every point it goes home", a);

  // ---- keys
  await drag(100, -40, { modifiers: 8 }); await drag(30, 30);
  await press("Digit0", "0");
  await frames(60);
  a = await view();
  ok(near([(a.az + 60) % 360, a.el, a.zoom, ...a.t], [0, 25, 1, 0, 0, 0]), "0 goes home", a);
  const f = await ev("move.camera().f");
  await key("rawKeyDown", "KeyW", "w");
  await frames(30);
  await key("keyUp", "KeyW", "w");
  b = await view();
  const along = b.t[0] * f[0] + b.t[1] * f[1] + b.t[2] * f[2];
  ok(along > 0.3 && near(b.t, f.map((x) => x * along), 1e-9), "W moves forward", b);
  await frames(200);
  ok((await frames(5)) === 0, "and let go, it comes to rest");
  await key("rawKeyDown", "KeyD", "d");
  await frames(5);
  await ev("document.activeElement.blur()");
  await frames(200);
  ok((await frames(5)) === 0, "a key held while the focus goes away is let go");
  await key("keyUp", "KeyD", "d");

  await ev("document.getElementById('c').focus(), move.home()");
  await frames(60);
  await press("KeyF", "f");
  ok(await ev("move.fly && modes.includes('fly') && document.getElementById('c').style.cursor === 'crosshair'"), "F flies");
  await wheel(200, 150, -300);
  ok(await ev("move.speed > 1.5 && move.view.zoom === 1 && modes.at(-1) === 'speed'"), "there the wheel sets the speed");
  const eye = await ev("move.camera().eye"), az = (await view()).az;
  await key("rawKeyDown", "ArrowLeft"); await frames(10); await key("keyUp", "ArrowLeft");
  ok(near(await ev("move.camera().eye"), eye, 1e-9) && (await view()).az > az, "and turning turns about the eye");
  await press("KeyF", "f");
  ok(await ev("!move.fly && document.getElementById('c').style.cursor === 'grab'"), "F again: back to turning the drawing");

  // ---- two fingers
  await fresh();
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await touch("touchStart", [180, 150], [220, 150]);
  for (let i = 1; i <= 4; i++) await touch("touchMove", [180 - 10 * i, 150], [220 + 10 * i, 150]);
  await touch("touchEnd");
  b = await view();
  ok(near(b.zoom, 3) && b.az === -60 && b.el === 25, "two fingers three times as far apart: three times as near", b);
  await fresh();
  await touch("touchStart", [150, 150], [250, 150]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [150, 150 + 5 * i], [250, 150 + 5 * i]);
  await touch("touchEnd");
  b = await view();
  ok(near(b.zoom, 1) && b.az === -60 && b.el === 25 && near(await ev("project([0, 0, 0])"), [200, 190], 0.5), "two fingers moved together pan", [b, await ev("project([0, 0, 0])")]);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });

  // ---- less motion
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await fresh();
  await ev("move.focus([0.8, 0.2, 0.3])");
  ok(near((await view()).t, [0.8, 0.2, 0.3]) && (await frames(5)) === 1, "with less motion asked for, it is at the point at once, drawn once");
  await drag(60, 0, { rest: 5 });
  b = await view();
  ok((await frames(5)) === 1 && (await view()).az === b.az, "and a flick doesn't spin");
  await ev("move.setTurntable(true)");
  await frames(10);
  ok((await view()).az < b.az - 1, "but the turntable that was asked for turns");
  await send("Emulation.setEmulatedMedia", { features: [] });

  // ---- letting go
  const during = await listeners();
  await mouse("mousePressed", 200, 150);
  await ev("move.setTurntable(true), move.release(), move.release()");
  await mouse("mouseReleased", 200, 150);
  const after = await listeners();
  ok(during.length > none.length + 10 && JSON.stringify(after) === JSON.stringify(none), "release() leaves no listener behind, on the element, the document or the window", after);
  ok((await ev("(() => { const c = document.getElementById('c'); return c.style.cursor + c.style.touchAction + (c.getAttribute('tabindex') ?? ''); })()")) === "", "and gives the element back as it was");
  n = await ev("drawn");
  await ev("move.redraw()");
  ok((await frames(5)) === 0 && (await ev("drawn")) === n, "nothing is drawn after it");
  ok(errors.length === 0, "no page errors", errors);
} finally {
  await chrome.close();
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
