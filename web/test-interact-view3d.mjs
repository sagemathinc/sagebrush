// ci: web-browser/notebook order=31
// A 3D plot under @interact keeps the view the person turned it to, in headless Chromium: each move of a slider draws
// a new plot, which begins as the last one was turned, zoomed and moved, and goes on spinning if that one was. A plot
// nobody turned begins as its scene says; so does one whose function gives another azimuth; Home is always the
// scene's own view. Several plots in one output each keep their own, also when the output is shown bit by bit.
// Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-interact-view3d.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const profile = mkdtempSync(join(tmpdir(), "sb-iview3d-"));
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
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const until = async (expr, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
const CELLS = [
  // (`slow`: the first plot is on the page before the second is made)
  "import time\nfrom ipywidgets import interact\nfrom sage_plot3d import sphere, cube\nfrom IPython.display import display\n@interact\ndef f(n=(1, 9), az=(-60, 60, 30), slow=False, two=True):\n    display(sphere(size=n))\n    if slow: time.sleep(1.5)\n    if two: display(cube(size=n, azimuth=az))",
  // (an interact whose output has an interact with a plot, then a plot of its own; without the inner one from k = 2 on)
  "@interact\ndef outer(k=(1, 2)):\n    if k == 1:\n        @interact\n        def inner(m=(1, 3)):\n            display(sphere(size=m))\n    display(cube(size=k))",
];
const canvases = "[...sagebrush.notebook.cells()[0].out.querySelectorAll('.iout .sb3d-view canvas')]";
const KEY = "sagebrush.notebook.cells()[0].out.querySelector('.interact').dataset.key";
const views = () => ev(`${canvases}.map((c) => c.sagebrush.view)`);
// (moves the control and waits for the two new plots)
const change = async (values, count = 2) => {
  await ev(`(() => { for (const c of ${canvases}) c.old = c.sagebrush.scene; return sagebrush.notebook.setInteract(${KEY}, ${JSON.stringify(values)}).then(() => true); })()`);
  await until(`${canvases}.length === ${count} && ${canvases}.every((c) => c.old !== c.sagebrush.scene)`);
  await sleep(150);
};
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const same = (a, b) => near(a.az, b.az) && near(a.el, b.el) && near(a.zoom, b.zoom) && a.t.every((v, i) => near(v, b.t[i]));
// (a drag of the first plot, with the browser's own mouse, and a turn of the wheel once it has the keyboard)
const turn = async (i, dx, dy, wheel) => {
  const [x, y] = await ev(`(() => { const c = ${canvases}[${i}]; c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
  await mouse("mousePressed", x, y);
  for (let k = 1; k <= 5; k++) await mouse("mouseMoved", x + (dx * k) / 5, y + (dy * k) / 5);
  await sleep(200); // (held still before it is let go: no flick)
  await mouse("mouseMoved", x + dx, y + dy);
  await sleep(200);
  await mouse("mouseReleased", x + dx, y + dy);
  if (wheel) await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: wheel });
  await until(`new Promise((r) => { const c = ${canvases}[${i}], a = JSON.stringify(c.sagebrush.view); setTimeout(() => r(a === JSON.stringify(c.sagebrush.view)), 250); })`);
};
try {
  await send("Page.navigate", { url: base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  await ev(`(() => { sagebrush.notebook.replace({ mode: "python", cells: ${JSON.stringify(CELLS.map((code, i) => ({ id: "v" + i, code })))} }); return true; })()`);
  await sleep(300);
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[0]).then(() => true)");
  await until(`${canvases}.length === 2`);
  await sleep(150);
  const first = await views();

  await change({ n: 3 });
  const untouched = await views();
  ok(same(untouched[0], first[0]) && same(untouched[1], first[1]), "plots nobody turned begin as their scenes say: " + JSON.stringify(untouched));

  await turn(0, 90, -40, -300);
  const turned = (await views())[0];
  ok(Math.abs(turned.az - first[0].az) > 20 && turned.zoom > first[0].zoom * 1.05, "the mouse turns the first plot and brings it nearer: " + JSON.stringify(turned));
  await change({ n: 5 });
  const kept = await views();
  ok(same(kept[0], turned), "after the slider moved, it is as it was turned: " + JSON.stringify(kept[0]));
  ok(same(kept[1], first[1]), "and the other plot is where it was");
  await change({ n: 6 });
  await change({ n: 7 });
  ok(same((await views())[0], turned), "so it is two moves later");

  // the plots go on in the views that are there: a drag begun before the slider moves goes on after it
  {
    await ev(`(() => { ${canvases}.forEach((c, i) => { c.mark = i + 1; }); return true; })()`);
    const [x, y] = await ev(`(() => { const c = ${canvases}[0]; c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const mouse = (type, dx) => send("Input.dispatchMouseEvent", { type, x: x + dx, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await mouse("mousePressed", 0); await mouse("mouseMoved", 20); await sleep(150);
    const begun = (await views())[0].az;
    await change({ n: 2 });
    await mouse("mouseMoved", 60); await sleep(150);
    const later = await ev(`${canvases}.map((c) => [c.mark, c.sagebrush.view.az, c.sagebrush.scene === c.old])`);
    ok(Math.abs(later[0][1] - begun) > 15, "a drag goes on while the slider's plot comes: " + JSON.stringify([begun, later[0][1]]));
    ok(later[0][0] === 1 && later[1][0] === 2 && !later[0][2], "in the same view, which has the new scene");
    await sleep(200); await mouse("mouseReleased", 60);
    const lost = await ev(`${canvases}.map((c) => { const g = c.getContext("webgl2"); return g.isContextLost() || g.getError(); })`);
    ok(lost.every((e) => !e), "no complaint from WebGL: " + JSON.stringify(lost));
    // (its title, picture for saving and words for readers are the new scene's)
    const kept = await ev(`${canvases}.map((c) => { const f = c.closest("figure"), s = JSON.parse(f.sbBundle["application/vnd.sagebrush.scene3d+json"]); return [JSON.stringify(s) === JSON.stringify(c.sagebrush.scene), f.querySelectorAll(":scope > svg").length, f.querySelector(":scope > svg").style.display, f.querySelectorAll(".sb3d-view").length]; })`);
    ok(kept.every((k) => k[0] && k[1] === 1 && k[2] === "none" && k[3] === 1), "what is saved is what is shown: " + JSON.stringify(kept));
  }

  await turn(1, -60, 30, 0);
  const both = await views();
  await change({ slow: true });
  const slowly = await views();
  ok(same(slowly[0], both[0]) && same(slowly[1], both[1]), "an output shown bit by bit keeps both: " + JSON.stringify(slowly));

  await change({ az: 60, slow: false });
  const led = await views();
  ok(near(led[1].az, 60) && near(led[1].el, first[1].el) && same(led[0], both[0]), "another azimuth from the function is what is shown, the other plot as it was: " + JSON.stringify(led));

  // cut short: a slow rerun shows its first plot, then the slider moves again, before the second is made
  await change({ az: 0 });
  await turn(1, -60, 30, 0);
  const before = await views();
  await ev(`(() => { for (const c of ${canvases}) c.old = c.sagebrush.scene; window.__a = sagebrush.notebook.setInteract(${KEY}, { slow: true }); return true; })()`);
  await until(`${canvases}.length === 1 && ${canvases}[0].old !== ${canvases}[0].sagebrush.scene`);
  await change({ slow: false, n: 4 });
  const resumed = await views();
  ok(same(resumed[0], before[0]) && same(resumed[1], before[1]), "a rerun cut short after its first plot loses neither view: " + JSON.stringify(resumed));
  // a whole output without the second plot: when it comes back, it is a new one
  await change({ two: false }, 1);
  ok(await ev(`!document.querySelector(".interact").sbIt.views`), "nothing is held of the plots a finished rerun replaced");
  await change({ two: true });
  const back = await views();
  ok(same(back[0], before[0]) && near(back[1].az, 0) && near(back[1].el, 25), "a plot left out by a whole rerun begins anew when it comes back: " + JSON.stringify(back));

  await ev(`(() => { ${canvases}[0].sagebrush.home(); return true; })()`);
  await sleep(1200);
  ok(same((await views())[0], first[0]), "Home is the scene's own view, not the one kept");

  await ev(`(() => { const c = ${canvases}[0]; [...c.parentNode.querySelectorAll("button")].find((b) => b.textContent === "Spin").click(); return true; })()`);
  await change({ n: 8 });
  const a = (await views())[0].az;
  await sleep(700);
  ok(Math.abs((await views())[0].az - a) > 3, "a plot that was spinning goes on");

  // what is saved with a plot is its last run's, also when that has none (metadata, as another kernel's display has it)
  await ev(`(() => { ${canvases}[0].closest("figure").sbMd = { of: "the run before" }; return true; })()`);
  await change({ n: 9 });
  ok(await ev(`${canvases}[0].closest("figure").sbMd === undefined`), "a plot's metadata is that of the run it shows");

  // an interact's output with another interact in it: each has its own plots
  await ev("sagebrush.notebook.run(sagebrush.notebook.cells()[1]).then(() => true)");
  const own = "[...sagebrush.notebook.cells()[1].out.querySelectorAll('.sb3d-view canvas')]";
  await until(`${own}.length === 2`);
  await sleep(150);
  await ev(`(() => { ${own}[0].sagebrush.focus([0.3, 0.2, 0.1]); return true; })()`);
  await sleep(1200);
  const [inner, outer] = await ev(`${own}.map((c) => c.sagebrush.view)`);
  await ev(`sagebrush.notebook.setInteract(sagebrush.notebook.cells()[1].out.querySelector('.interact').dataset.key, { k: 2 }).then(() => true)`);
  await until(`${own}.length === 1`);
  await sleep(150);
  const [alone] = await ev(`${own}.map((c) => c.sagebrush.view)`);
  ok(!same(inner, outer) && same(alone, outer), "a plot never takes the view of one in an interact beside it: " + JSON.stringify([inner, outer, alone]));
} catch (e) { ok(false, String(e)); }
ws.close(); chrome.kill(); await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(process.exitCode ?? 0);
