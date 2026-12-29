// ci: web-browser/notebook order=32
// Handles (sagebrush.world's handle, web/handle3d.js) in headless Chromium: a point of a plane, a number of an interval
// and an element of a list are moved in the 3D picture of an @interact, by the mouse, a finger and the arrow keys, and
// the function runs again with that very element. The view and the hand's hold stay through the runs.
// Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-handle3d.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const profile = mkdtempSync(join(tmpdir(), "sb-handle-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--remote-debugging-port=0", "--window-size=1000,1400", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const port = await devtoolsPort(profile, undefined, { child: chrome });
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600)); return r.result.value; };
const until = async (expr, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(30); } throw new Error("timeout: " + expr); };
const CELLS = [
  `from sagebrush.world import handle, plane, interval, solid, dist
from ipywidgets import interact
@interact
def _(p=handle(plane, (-0.44, 1.04)), q=handle(plane, (0.6, 0.08)), t=handle(interval(-1, 1), 0, at=lambda t: (0, 0, t), label="height")):
    solid(dist(p) * dist(q) <= 1, material="film", elevation=60).show()
    print("p =", *p, "| t =", t)`,
  `from sagebrush.world import handle, plane, interval, solid, dist
from sage_plot3d import point3d
from ipywidgets import interact
@interact
def _(v=handle("abcd", "b", at=lambda v: {"a": (0, 0, 0), "b": (1, 0, 0), "c": (0, 1, 0), "d": (0, 0, 1)}[v])):
    point3d([(0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1)]).show()
    print("v =", v)`];
const cell = (i) => `sagebrush.notebook.cells()[${i}].out`;
const text = (i) => ev(`${cell(i)}.querySelector(".iout").innerText`);
const pearl = (i, label) => `[...${cell(i)}.querySelectorAll(".sb3d-handle")].find((h) => h.getAttribute("aria-label") === ${JSON.stringify(label)})`;
const where = (i, label) => ev(`(() => { const r = ${pearl(i, label)}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
const run = async (i) => { await ev(`sagebrush.notebook.run(sagebrush.notebook.cells()[${i}]).then(() => true)`); await until(`!!${cell(i)}.querySelector(".sb3d-view canvas")`); await ev(`(${cell(i)}.querySelector("canvas").scrollIntoView({ block: "center" }), 1)`); await sleep(200); };
const value = async (i, name) => new RegExp(name + " = ([^|\\n]*)").exec(await text(i))?.[1].trim();
try {
  await send("Page.navigate", { url: base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  await ev(`(() => { sagebrush.notebook.replace({ mode: "python", cells: ${JSON.stringify(CELLS.map((code, i) => ({ id: "h" + i, code })))} }); return true; })()`);
  await sleep(300);
  await run(0);
  ok((await value(0, "p")) === "-11/25 26/25 0" && (await value(0, "t")) === "0", "a handle begins where it was put, as an exact point: " + (await text(0)).trim());
  const three = await ev(`(() => { const c = ${cell(0)}.querySelector("canvas"); c.mark = 1; return [c.sagebrush.handles().length, ${cell(0)}.querySelectorAll(".sb3d-handle").length, ${cell(0)}.querySelector(".interact .controls").innerText.trim(), ${pearl(0, "p")}.getBoundingClientRect().width]; })()`);
  ok(three[0] === 3 && three[1] === 3 && three[2] === "" && three[3] >= 44, "all stand in the picture, wide enough for a thumb, and no control beside it: " + JSON.stringify(three));

  // a drag of p, in steps; the picture answers while it is held
  let [x, y] = await where(0, "p");
  const scene = () => ev(`JSON.stringify(${cell(0)}.querySelector("canvas").sagebrush.scene.values)`);
  const before = await scene(), view = await ev(`JSON.stringify(${cell(0)}.querySelector("canvas").sagebrush.view)`);
  await mouse("mousePressed", x + 5, y - 3);
  for (let k = 1; k <= 8; k++) { await mouse("mouseMoved", x + 5 + 6 * k, y - 3 + 5 * k); await sleep(30); }
  await until(`JSON.stringify(${cell(0)}.querySelector("canvas").sagebrush.scene.values) !== ${JSON.stringify(before)}`, 5000);
  const during = await value(0, "p"), [hx, hy] = await where(0, "p");
  ok(during !== "-11/25 26/25 0", "the function runs while the hand still holds it: p = " + during);
  ok(Math.hypot(hx - x - 48, hy - y - 40) < 3, "the point is under the hand: " + JSON.stringify([hx - x, hy - y]));
  await mouse("mouseMoved", x + 5 - 20, y - 3 + 30);
  await mouse("mouseReleased", x + 5 - 20, y - 3 + 30);
  await sleep(100);
  await until(`!${cell(0)}.closest(".cell").classList.contains("running") && !${cell(0)}.closest(".cell").classList.contains("queued")`);
  await sleep(150);
  const [ex, ey] = await where(0, "p"), p = await value(0, "p");
  const told = await ev(`${cell(0)}.querySelector("canvas").sagebrush.scene.objects.find((o) => o.id === "p").value`);
  const exact = p.split(" ").map((s) => { const [a, b = 1] = s.split("/").map(Number); return a / b; });
  ok(Math.hypot(ex - x + 20, ey - y - 30) < 3 && Math.round(exact[0] * 100) === told[0] && Math.round(exact[1] * 100) === told[1] && exact[2] === 0, "let go, picture and function have the same point: " + p + ", " + JSON.stringify(told));
  ok(await ev(`${cell(0)}.querySelector("canvas").mark === 1 && JSON.stringify(${cell(0)}.querySelector("canvas").sagebrush.view) === ${JSON.stringify(view)}`), "in the same view, not turned by it");

  // the solid follows the hand by itself, at every frame, and is then what the function's answer shows
  {
    const pixels = `(() => { const c = ${cell(0)}.querySelector("canvas"), g = c.getContext("webgl2"), p = new Uint8Array(4 * c.width * c.height); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, p); return p; })()`;
    const apart = (a, b) => ev(`(() => { let n = 0; for (let i = 0; i < ${a}.length; i += 4) if (Math.abs(${a}[i] - ${b}[i]) + Math.abs(${a}[i + 3] - ${b}[i + 3]) > 24) n++; return n; })()`);
    await ev(`(() => { const f = ${cell(0)}.querySelector("figure"); window.A = ${pixels}; f.answer = f.sbHandle; f.sbHandle = (...a) => { f.asked = a; }; return 1; })()`);
    const [x, y] = await where(0, "p");
    await mouse("mousePressed", x, y); await mouse("mouseMoved", x + 20, y - 10); await mouse("mouseMoved", x + 40, y - 20); await sleep(120);
    await mouse("mouseReleased", x + 40, y - 20); await sleep(80);
    await ev(`(() => { window.B = ${pixels}; const f = ${cell(0)}.querySelector("figure"); f.sbHandle = f.answer; window.last = ${cell(0)}.querySelector("canvas").sagebrush.scene; f.answer(...f.asked); return 1; })()`);
    const moved = await apart("A", "B");
    await until(`${cell(0)}.querySelector("canvas").sagebrush.scene !== last`, 20000);
    await sleep(150);
    await ev(`(window.C = ${pixels}, 1)`);
    const other = await apart("B", "C");
    ok(moved > 1500 && other < moved / 50, `the solid follows the hand before anybody answers (${moved} pixels), and the answer shows the same (${other} other)`);
  }

  // the arrow keys, and Shift
  const key = async (k, shift) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, modifiers: shift ? 8 : 0 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k }); };
  await ev(`(${pearl(0, "height")}.focus(), 1)`);
  await key("ArrowUp"); await key("ArrowUp", true); await key("ArrowDown");
  await until(`/t = 1\\/10\\b/.test(${cell(0)}.querySelector(".iout").innerText)`, 5000).catch(() => 0);
  ok((await value(0, "t")) === "1/10", "the arrow keys move one, by a step, with Shift by ten: t = " + (await value(0, "t")));
  ok(await ev(`document.activeElement === ${pearl(0, "height")}`), "and it keeps the keyboard");

  await until(`${cell(0)}.querySelector(".interact").sbIt.held === false && !${cell(0)}.querySelector(".interact").sbIt.busy`, 9000).catch(() => 0);
  ok(await ev(`${cell(0)}.querySelector(".interact").sbIt.quick === false`), "and when it rests the picture for saving is made once more, finely");

  // a finger
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  [x, y] = await where(0, "q");
  const q0 = await ev(`${cell(0)}.querySelector("canvas").sagebrush.scene.objects.find((o) => o.id === "q").value`);
  const touch = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await touch("touchStart", x, y);
  for (let k = 1; k <= 5; k++) { await touch("touchMove", x + 8 * k, y); await sleep(30); }
  await touch("touchEnd");
  await until(`JSON.stringify(${cell(0)}.querySelector("canvas").sagebrush.scene.objects.find((o) => o.id === "q").value) !== ${JSON.stringify(JSON.stringify(q0))}`, 5000).catch(() => 0);
  const q1 = await where(0, "q");
  ok(Math.abs(q1[0] - x - 40) < 3, "a finger moves one too: " + (q1[0] - x).toFixed(1) + " px");
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });

  // an element of a list: from place to place
  await run(1);
  ok((await value(1, "v")) === "b", "an element of a list: v = " + (await value(1, "v")));
  [x, y] = await where(1, "v");
  await mouse("mousePressed", x, y);
  // (c's place on the screen, as the handle itself has it when it is there)
  const places = {};
  for (const k of ["a", "c", "d"]) { await ev(`sagebrush.notebook.setInteract(${cell(1)}.querySelector(".interact").dataset.key, { v: [${"abcd".indexOf(k)}] }).then(() => true)`).catch(() => 0); }
  await mouse("mouseReleased", x, y);
  for (const k of ["a", "d", "c"]) { await ev(`sagebrush.notebook.setInteract(${cell(1)}.querySelector(".interact").dataset.key, { v: [${"abcd".indexOf(k)}] }).then(() => true)`); await sleep(150); places[k] = await where(1, "v"); }
  [x, y] = places.c;
  await mouse("mousePressed", x, y);
  for (let k = 1; k <= 6; k++) await mouse("mouseMoved", x + ((places.d[0] - x) * k) / 6 + 7, y + ((places.d[1] - y) * k) / 6 - 6);
  await sleep(100);
  const landed = await where(1, "v");
  await mouse("mouseReleased", places.d[0] + 7, places.d[1] - 6);
  await until(`/v = d/.test(${cell(1)}.querySelector(".iout").innerText)`, 5000).catch(() => 0);
  ok((await value(1, "v")) === "d" && Math.hypot(landed[0] - places.d[0], landed[1] - places.d[1]) < 1, "dragged near another place it stands there exactly: v = " + (await value(1, "v")));
} catch (e) { ok(false, String(e)); }
ws.close(); chrome.kill(); await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(process.exitCode ?? 0);
