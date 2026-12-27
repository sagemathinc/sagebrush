// ci: web-browser/board-a order=90
// Drawing on a board (Edit: the Draw and Erase tools, pen.ts's row,
// board.ts): the toolbar's Draw shows the pen row; a drag draws, shown as
// it goes, kept when let go, in the row's color and width; a mouse's
// pressure is its speed's, a pen's its own; a finger draws, until a pen has
// drawn (then it pans: a palm on the screen draws nothing); a second finger
// drops the stroke and pinches; the eraser removes what a drag goes across,
// and one Undo brings it all back; Esc stops.  With Draw off, a stroke is
// an item: picked on it (not in a loop's empty middle, where the note under
// it is), dragged, deleted, selected by a rectangle.  Serve web/dist first
// (python3 web/serve.py 8765), then
//   node web/board/test-ink-draw.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
let port = Number(process.env.CDP_PORT) || 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "sb-draw-prof-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", `--remote-debugging-port=${port}`, "--window-size=1200,1100", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? JSON.stringify(m.params.exceptionDetails));
};
// (an answer that never comes, the page or the browser gone, fails by name instead of leaving node nothing to wait for)
const send = (method, params = {}, ms = 60000) => new Promise((resolve, reject) => { const id = ++n, timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: no answer within ${ms / 1000} s`)); }, ms); waiting.set(id, (r) => { clearTimeout(timer); resolve(r); }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; };
const until = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const B = "window.sagebrush.board";
const strokes = () => ev(`${B}.snapshot().doc.nodes.filter((x) => x.kind === "ink")`);
const notes = () => ev(`${B}.snapshot().doc.nodes.filter((x) => x.kind !== "ink").map((x) => x.id).join()`);
const camera = () => ev("({ ...window.board.camera })");
const toClient = (x, y) => ev(`(() => { const r = window.board.el.getBoundingClientRect(), c = window.board.camera; return { x: r.left + (${x} - c.x) * c.z, y: r.top + (${y} - c.y) * c.z }; })()`);
const pixel = async (x, y) => {
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: x - 1, y: y - 1, width: 3, height: 3, scale: 1 } });
  return ev(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement("canvas"); c.width = 3; c.height = 3; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, 3, 3).data; let best = [255, 255, 255]; for (let k = 0; k < 36; k += 4) if (d[k] + d[k + 1] + d[k + 2] < best[0] + best[1] + best[2]) best = [d[k], d[k + 1], d[k + 2]]; ok(best); }; i.src = "data:image/png;base64,${r.data}"; })`);
};
const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra });
// a drag through screen points (a mouse, or a pen with a force at each)
const drag = async (pts, extra = () => ({})) => {
  await mouse("mousePressed", pts[0][0], pts[0][1], extra(0));
  for (let i = 1; i < pts.length; i++) await mouse("mouseMoved", pts[i][0], pts[i][1], extra(i));
  await mouse("mouseReleased", pts.at(-1)[0], pts.at(-1)[1], extra(pts.length - 1));
  await sleep(250);
};
const touch = (type, points) => send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
const key = async (k, code, mods = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, modifiers: mods }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code, modifiers: mods }); await sleep(250); };
const line = (x0, y0, x1, y1, k = 25) => Array.from({ length: k }, (_, i) => [x0 + ((x1 - x0) * i) / (k - 1), y0 + ((y1 - y0) * i) / (k - 1)]);

try {
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Page.navigate", { url: `${base}board/?runner=0&gate=0&doc=${encodeURIComponent("examples/primes.board.json")}` });
  await until(`${B}?.snapshot().items.length > 0`, 60000);
  await ev("localStorage.clear(), 1");
  await ev(`${B}.load({ title: "Draw", nodes: [{ id: "n1", title: "A note", text: "Draw over me, and around me.", x: 0, y: 0, w: 240 }] }).then(() => 1)`);
  await ev("window.board.setCamera({ x: -300, y: -250, z: 1 }), window.board.render(), 1");
  await ev("document.querySelector('[data-sbb=edit]').click(), 1");
  await until("!document.querySelector('.board-toolbar').hidden", 3000);
  // Draw, on the toolbar: the pen row, its choice the person's default
  check(await ev("!!document.querySelector('.board-toolbar [data-tool=draw]')"), "Draw is on the Edit toolbar");
  await ev("document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  check(await until("!document.querySelector('.ink-row').hidden", 2000), "Draw shows the pen row");
  check(await ev("(() => { const r = document.querySelector('.ink-row').getBoundingClientRect(), t = document.querySelector('.board-toolbar').getBoundingClientRect(); return r.top >= t.bottom && r.top - t.bottom < 12; })()"), "...just under the Edit toolbar");
  check(await ev("[...document.querySelectorAll('.ink-row [aria-pressed=true]')].map((b) => b.title).join() === 'Black,Medium'"), "...black, medium: " + await ev("[...document.querySelectorAll('.ink-row [aria-pressed=true]')].map((b) => b.title).join()"));
  // blue, thick: a drag draws, shown as it goes, kept when let go
  await ev("document.querySelector('.ink-row [title=Blue]').click(), document.querySelector('.ink-row [title=Thick]').click(), 1");
  const a = await toClient(-100, 150);
  await mouse("mousePressed", a.x, a.y);
  for (const [x, y] of line(a.x, a.y, a.x + 300, a.y, 30).slice(1)) await mouse("mouseMoved", x, y);
  await sleep(100);
  const mid = await pixel(a.x + 150, a.y);
  check(mid[2] > mid[0] + 60 && (await strokes()).length === 0, `a stroke shows as it is drawn (blue ${mid}), and is kept only when let go`);
  await mouse("mouseReleased", a.x + 300, a.y);
  await sleep(250);
  let ss = await strokes();
  check(ss.length === 1 && ss[0].color === "#1d4ed8" && ss[0].size === 6 && ss[0].points.length >= 6, "let go, the stroke is the board's, in the row's color and width: " + JSON.stringify(ss).slice(0, 200));
  check(Math.abs(ss[0].x - (-100 - 6)) < 2 && Math.abs(ss[0].y - (150 - 6)) < 2, "...where it was drawn: " + JSON.stringify([ss[0].x, ss[0].y]));
  check(await ev("JSON.parse(localStorage.getItem('sagebrush-board-pen')).color === '#1d4ed8'"), "the pen's choice is kept, the person's");
  // a mouse: its pressure is its speed's (slow, then fast)
  await ev("document.querySelector('.ink-row [title=Medium]').click(), 1");
  const b = await toClient(-100, 250);
  await drag([...line(b.x, b.y, b.x + 60, b.y, 30), ...line(b.x + 60, b.y, b.x + 400, b.y, 6).slice(1)]);
  ss = await strokes();
  // (its points' pressure where it went slowly, and where fast)
  const at = (s, x0, x1) => { const ps = []; for (let i = 0; i < s.points.length; i += 3) if (s.x + s.points[i] >= x0 && s.x + s.points[i] <= x1) ps.push(s.points[i + 2]); return ps; };
  const slow = at(ss[1], -95, -30), fast = at(ss[1], 100, 300);
  check(slow.length && fast.length && Math.min(...slow) > Math.max(...fast) + 0.05, `a mouse's pressure is its speed's: slow ${slow.map((p) => p.toFixed(2))}, fast ${fast.map((p) => p.toFixed(2))}`);
  // a finger draws (no pen yet)
  const c = await toClient(-100, 330);
  await touch("touchStart", [[c.x, c.y]]);
  for (const [x, y] of line(c.x, c.y, c.x + 200, c.y + 30, 15).slice(1)) await touch("touchMove", [[x, y]]);
  await touch("touchEnd", []);
  await sleep(250);
  check((await strokes()).length === 3, "a finger draws, while no pen has drawn");
  // a second finger: the stroke is dropped, the two pinch
  const z0 = (await camera()).z, d = await toClient(-100, 420);
  await touch("touchStart", [[d.x, d.y]]);
  await touch("touchMove", [[d.x + 20, d.y]]);
  await touch("touchStart", [[d.x + 20, d.y], [d.x + 120, d.y]]);
  for (let k = 1; k <= 8; k++) await touch("touchMove", [[d.x + 20 - k * 10, d.y], [d.x + 120 + k * 10, d.y]]);
  await touch("touchEnd", []);
  await sleep(250);
  check((await strokes()).length === 3 && (await camera()).z > z0 * 1.2, `a second finger drops the stroke and pinches: ${(await strokes()).length} strokes, zoom ${z0} to ${(await camera()).z}`);
  await ev("window.board.setCamera({ x: -300, y: -250, z: 1 }), window.board.render(), 1");
  // a pen: its own pressure
  const e = await toClient(-100, 500);
  await drag(line(e.x, e.y, e.x + 300, e.y, 20), (i) => ({ pointerType: "pen", force: 0.1 + (0.8 * i) / 19 }));
  ss = await strokes();
  const pp = ss[3]?.points.filter((_, i) => i % 3 === 2) ?? [];
  check(ss.length === 4 && pp[0] < 0.2 && pp.at(-1) > 0.8, "a pen draws with its own pressure: " + pp.map((p) => p.toFixed(2)).join(" "));
  // ...and from then on a finger pans (a palm on the screen draws nothing)
  const cx = (await camera()).x, f = await toClient(-100, 560);
  await touch("touchStart", [[f.x, f.y]]);
  for (const [x, y] of line(f.x, f.y, f.x + 200, f.y, 10).slice(1)) await touch("touchMove", [[x, y]]);
  await touch("touchEnd", []);
  await sleep(250);
  check((await strokes()).length === 4 && (await camera()).x < cx - 100, `once a pen has drawn, a finger pans: ${(await strokes()).length} strokes, camera x ${cx} to ${(await camera()).x}`);
  await ev("window.board.setCamera({ x: -300, y: -250, z: 1 }), window.board.render(), 1");
  // the eraser: what a drag goes across goes (shown faded meanwhile); one Undo brings it all back
  await ev("document.querySelector('.ink-row .ink-e').click(), 1");
  check(await ev("document.querySelector('.ink-row .ink-e').getAttribute('aria-pressed') === 'true' && window.board.el.classList.contains('erasing')"), "the row's eraser: Erase on");
  const g = await toClient(0, 130);
  await drag(line(g.x, g.y, g.x, g.y + 140, 20));
  ss = await strokes();
  // (the first two, at y 150 and 250, were across its way; the finger's and the pen's, below, not)
  check(ss.length === 2 && ss.every((s) => s.y > 300), `the eraser removes the strokes a drag goes across: ${ss.length} left: ${JSON.stringify(ss.map((s) => [s.x, s.y]))}`);
  await key("z", 90, 2);
  check((await strokes()).length === 4, "one Undo brings them all back");
  // Esc: no more drawing or erasing (and the camera stays where it is)
  const before = await camera();
  await key("Escape", 27);
  const after = await camera();
  check(JSON.stringify(before) === JSON.stringify(after), `Esc stopping a tool leaves the camera where it is: ${JSON.stringify(before)} then ${JSON.stringify(after)}`);
  check(await ev("document.querySelector('.ink-row').hidden && !window.board.el.classList.contains('erasing') && !window.board.el.classList.contains('drawing')"), "Esc stops erasing (and drawing): the row goes");
  // with Draw off, a stroke is an item: picked on it, 3 pixels from it, not in a loop's empty middle
  const pen = (await strokes()).find((s) => s.points.length && s.points[2] < 0.2);
  // (half way along it: a straight stroke keeps only its ends)
  const k = pen.points.length - 3, h = await toClient(pen.x + (pen.points[0] + pen.points[k]) / 2, pen.y + (pen.points[1] + pen.points[k + 1]) / 2);
  await mouse("mousePressed", h.x, h.y - 4); await mouse("mouseReleased", h.x, h.y - 4);
  await sleep(150);
  const picked = await ev("[...window.board.selection].join()");
  await key("Delete", 46);
  check((await strokes()).length === 3 && !(await strokes()).some((s) => s.id === pen.id), "a click a few pixels from a thin stroke picks it (Delete removes it): selected " + picked + ", the pen's " + pen.id);
  await key("z", 90, 2);
  // a loop around the note: a click in its middle is the note's
  await ev("document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  const loop = [];
  for (let k = 0; k <= 40; k++) { const p = await toClient(120 + Math.cos((k / 40) * 2 * Math.PI) * 190, 40 + Math.sin((k / 40) * 2 * Math.PI) * 90); loop.push([p.x, p.y]); }
  await drag(loop);
  await key("Escape", 27);
  const lid = (await strokes()).at(-1).id;
  const m = await toClient(120, 40);
  await mouse("mousePressed", m.x, m.y); await mouse("mouseReleased", m.x, m.y);
  await sleep(150);
  await key("Delete", 46);
  check((await notes()) === "" && (await strokes()).some((s) => s.id === lid), "a click in a loop's empty middle picks the note under it, not the loop");
  await key("z", 90, 2);
  // dragged, it moves
  const L = (await strokes()).find((s) => s.id === lid), lp = await toClient(L.x + L.points[0], L.y + L.points[1]);
  // (Alt: not snapped to the others)
  await drag(line(lp.x, lp.y, lp.x + 100, lp.y + 50, 10), () => ({ modifiers: 1 }));
  const L2 = (await strokes()).find((s) => s.id === lid), zz = (await camera()).z;
  check(Math.abs(L2.x - L.x - 100 / zz) < 2 && Math.abs(L2.y - L.y - 50 / zz) < 2, `a stroke is dragged: moved by (${(L2.x - L.x).toFixed(1)}, ${(L2.y - L.y).toFixed(1)})`);
  // a rectangle selects strokes (Select's drag), Delete removes them
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  await ev("[...document.querySelectorAll('.board-toolbar-panel .tb-use')].find((b) => /Select/.test(b.textContent))?.click(), document.querySelector('.board-toolbar .tb-more').click(), 1");
  await sleep(150);
  const r0 = await toClient(-130, 120), r1 = await toClient(260, 210);
  await drag(line(r0.x, r0.y, r1.x, r1.y, 8));
  const inRect = await ev("[...window.board.selection].join()");
  await key("Delete", 46);
  ss = await strokes();
  check(ss.length === 3 && !ss.some((s) => s.y < 200), `a rectangle selects the strokes it holds: ${ss.length} strokes left; selected ${inRect}; selecting ${await ev("window.board.el.classList.contains('selecting')")}`);

  // nothing already shown moves when something is added (William's B1): a
  // page laid out as a grid, with a group in it laid out as a row; a stroke
  // drawn across it, then a note, a code item, a group and a sticker added
  const GRID = { title: "Grid", layout: "grid", columns: 2, nodes: [
    { id: "q1", title: "One", text: "The first" }, { id: "q2", title: "Two", text: "The second" },
    { id: "q3", title: "Three", text: "The third" },
    { id: "qg", kind: "group", title: "A group", layout: "row", children: [{ id: "q4", title: "Four" }, { id: "q5", title: "Five" }] },
    { id: "q6", title: "Six", text: "The last" }] };
  await ev(`${B}.load(${JSON.stringify(GRID)}).then(() => 1)`);
  await until("!!window.board.item('q6')", 10000);
  await ev(`${B}.editing(true), window.board.setCamera({ x: -150, y: -150, z: 0.8 }), window.board.render(), 1`);
  await until("!document.querySelector('.board-toolbar').hidden", 3000);
  const ids = ["q1", "q2", "q3", "qg", "q4", "q5", "q6"];
  const shown = () => ev(`JSON.stringify(Object.fromEntries(${JSON.stringify(ids)}.map((id) => { const it = window.board.item(id); return [id, it ? [Math.round(it.x), Math.round(it.y), Math.round(it.w), Math.round(it.h)] : null]; })))`);
  const was = await shown();
  const unmoved = async (what) => { await sleep(300); const now = await shown(); check(now === was, `${what}: nothing already shown moves: ${was} then ${now}`); };
  const pressed = (t) => ev(`document.querySelector('.board-toolbar [data-tool=${t}]').getAttribute('aria-pressed') === 'true'`);
  if (!(await pressed("draw"))) await ev("document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  const n0 = (await strokes()).length, g0 = await toClient(-80, -60), g1 = await toClient(900, 500);
  await drag(line(g0.x, g0.y, g1.x, g1.y, 30));
  await sleep(300);
  check((await strokes()).length === n0 + 1, "a stroke drawn across the grid is kept");
  await unmoved("a stroke drawn across a grid page");
  await ev("document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  for (const t of ["note", "code", "group"]) {
    // (a new id: the one left empty before may still be going)
    const known = JSON.stringify(await ev(`${B}.snapshot().doc.nodes.map((n) => n.id)`));
    await ev(`document.querySelector('.board-toolbar [data-tool=${t}]').click(), 1`);
    check(await until(`${B}.snapshot().doc.nodes.some((n) => !${known}.includes(n.id))`, 3000), `${t}: added`);
    await unmoved(`a new ${t}`);
    await key("Escape", 27);
    await sleep(300);
    if (await ev("!!window.board.editing")) { await key("Escape", 27); await sleep(200); }
    // (an Esc with nothing left to stop goes back to View, web/doc-mode.ts: Edit again for the next tool)
    await ev(`${B}.editing(true), 1`);
  }
  await ev("document.querySelector('.board-toolbar .tb-more').click(), 1");
  await ev("document.querySelector('.board-toolbar-panel .tb-use[data-tool=sticker]').click(), 1");
  await until("!!document.querySelector('[data-sbb=stickers] .bs-emoji')", 3000);
  const known1 = JSON.stringify(await ev(`${B}.snapshot().doc.nodes.map((n) => n.id)`));
  await ev("document.querySelector('[data-sbb=stickers] .bs-emoji').click(), 1");
  check(await until(`${B}.snapshot().doc.nodes.some((n) => n.kind === "sticker" && !${known1}.includes(n.id))`, 3000), "sticker: added");
  await unmoved("a new sticker");

  // a stroke in a group moved left (or up) past the group's corner: the
  // group's other items stay where they are, the stroke moves as far as it
  // was moved (the correctness review's UI-FD2-1), in a group, and in a group in a group
  const nudgeCases = [
    ["a group", { layout: "row", nodes: [
      { id: "g", kind: "group", x: 100, y: 100, children: [{ id: "a", title: "A", x: 0, y: 0 }, { id: "b", title: "B", x: 300, y: 0 }, { id: "s", kind: "ink", x: 10, y: 120, points: [0, 0, 0.5, 60, 0, 0.5], size: 3 }] },
      { id: "c", title: "Outside", x: 900, y: 100 }] }, ["a", "b", "c"], [["ArrowLeft", 37, -10, 0]]],
    ["a group in a group", { layout: "row", nodes: [
      { id: "o", kind: "group", x: 100, y: 100, children: [
        { id: "i", kind: "group", x: 0, y: 0, children: [{ id: "a", title: "A", x: 20, y: 20 }, { id: "s", kind: "ink", x: 2, y: 2, points: [0, 0, 0.5, 60, 0, 0.5], size: 3 }] },
        { id: "b", title: "B", x: 400, y: 0 }] },
      { id: "c", title: "Outside", x: 1100, y: 100 }] }, ["a", "b", "c"], [["ArrowLeft", 37, -10, 0], ["ArrowUp", 38, 0, -10]]],
  ];
  for (const [what, nd, still, moves] of nudgeCases) {
    await ev(`${B}.load(${JSON.stringify({ title: "Nudge", ...nd })}).then(() => 1)`);
    await until("!!window.board.item('s') && !!window.board.item('c')", 10000);
    await ev(`${B}.editing(true), window.board.setCamera({ x: 0, y: 0, z: 1 }), window.board.render(), 1`);
    await sleep(300);
    const at = (id) => ev(`(() => { const i = window.board.item(${JSON.stringify(id)}); return [Math.round(i.x * 10) / 10, Math.round(i.y * 10) / 10]; })()`);
    const before = await Promise.all(still.map(at)), s0 = await at("s");
    const sc = await ev("(() => { const i = window.board.item('s'); return { x: i.x + i.w / 2, y: i.y + i.h / 2 }; })()"), p = await toClient(sc.x, sc.y);
    await mouse("mousePressed", p.x, p.y);
    await mouse("mouseReleased", p.x, p.y);
    await sleep(200);
    let dx = 0, dy = 0;
    for (const [k, code, mx, my] of moves) { await key(k, code, 8); dx += mx; dy += my; await sleep(300); }
    const after = await Promise.all(still.map(at)), s1 = await at("s");
    check(JSON.stringify(after) === JSON.stringify(before), `${what}: its stroke moved past the group's corner, its other items stay: ${JSON.stringify(before)} then ${JSON.stringify(after)}`);
    check(Math.abs(s1[0] - s0[0] - dx) < 0.6 && Math.abs(s1[1] - s0[1] - dy) < 0.6, `${what}: ...and the stroke moves (${dx}, ${dy}): ${JSON.stringify([s0, s1])}`);
  }
  // any other color: the row's last color button opens the color picker (web/color-picker.ts); the pen follows it as
  // it changes, Esc puts back the color it opened with, and the color chosen is drawn with and kept
  await ev(`${B}.load({ title: "Colors", nodes: [] }).then(() => 1)`);
  await ev(`${B}.editing(true), window.board.setCamera({ x: 0, y: 0, z: 1 }), window.board.render(), 1`);
  await ev("document.querySelector('.board-toolbar [data-tool=draw]')?.getAttribute('aria-pressed') !== 'true' && document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  await until("!document.querySelector('.ink-row').hidden", 2000);
  const opened = await ev("JSON.parse(localStorage.getItem('sagebrush-board-pen') ?? '{}').color ?? '#1d241a'");
  await ev("document.querySelector('.ink-row .ink-x').click(), 1");
  check(await until("!!document.querySelector('.sbcp[role=dialog]')", 2000), "Another color… opens the color picker");
  const placed = await ev("(() => { const p = document.querySelector('.sbcp').getBoundingClientRect(), b = document.querySelector('.ink-row .ink-x').getBoundingClientRect(); return p.top >= b.bottom && p.top - b.bottom < 12 && p.right <= innerWidth && p.left >= 0; })()");
  check(placed, "...just under its button, on the screen");
  check(await ev("[...document.querySelectorAll('.sbcp-sw .sbcp-s')].slice(0, 6).map((b) => b.dataset.color).join() === '#1d241a,#1d4ed8,#c0392b,#2a6f2f,#d97706,#7c3aed'"), "...the row's colors offered first");
  // (a drag in the square: the pen's color follows it, the button pressed)
  const sq = await ev("(() => { const r = document.querySelector('.sbcp-sv').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
  // (past the corner: the knob stays at it, the pointer captured)
  await drag(line(sq.x + sq.w * 0.2, sq.y + sq.h * 0.8, sq.x + sq.w + 30, sq.y - 30, 8));
  const dragged = await ev("JSON.parse(localStorage.getItem('sagebrush-board-pen'))");
  // (and the knob stays on the square: pointer coordinates clamped, as the keys' are)
  const knob = await ev("(() => { const k = document.querySelector('.sbcp-knob'), sv = document.querySelector('.sbcp-sv'); return { left: parseFloat(k.style.left), top: parseFloat(k.style.top), now: sv.getAttribute('aria-valuenow') }; })()");
  check(knob.left >= 0 && knob.left <= 100 && knob.top >= 0 && knob.top <= 100 && knob.now === "100", "a drag past the square's corner leaves the knob on the square: " + JSON.stringify(knob));
  const full = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...v) === 255 && Math.min(...v) === 0; };
  check(dragged.color !== opened && full(dragged.color) && dragged.custom === dragged.color && await ev("document.querySelector('.ink-row .ink-x').getAttribute('aria-pressed') === 'true'"), "a drag past the square's corner gives the pen its hue at full saturation and brightness, at once: " + JSON.stringify(dragged));
  // (typed: a CSS name; then Esc puts back the color it opened with)
  await ev("(() => { const i = document.querySelector('.sbcp-hexf input'); i.focus(); i.value = 'rebeccapurple'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); return 1; })()");
  check(await ev("JSON.parse(localStorage.getItem('sagebrush-board-pen')).color === '#663399' && document.querySelector('.sbcp-n input').value === '102'"), "a color typed by its CSS name: #663399, red 102");
  await key("Escape", 27);
  check(await ev(`!document.querySelector('.sbcp') && JSON.parse(localStorage.getItem('sagebrush-board-pen')).color === ${JSON.stringify(opened)} && document.activeElement === document.querySelector('.ink-row .ink-x')`), "Esc closes it and puts back the color it opened with, the focus on its button: " + await ev("localStorage.getItem('sagebrush-board-pen')"));
  // (chosen and kept: the hex typed, then a click outside)
  await ev("document.querySelector('.ink-row .ink-x').click(), 1");
  await until("!!document.querySelector('.sbcp')", 2000);
  await ev("(() => { const i = document.querySelector('.sbcp-hexf input'); i.focus(); i.value = '#0a8f6c'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); return 1; })()");
  const had0 = (await strokes()).length;
  const away = await toClient(400, 400);
  await mouse("mousePressed", away.x, away.y); await mouse("mouseReleased", away.x, away.y); await sleep(200);
  check(await ev("!document.querySelector('.sbcp')") && (await strokes()).length === had0, "a click outside closes it, and draws nothing");
  const had = (await strokes()).length;
  const c0 = await toClient(150, 250);
  await drag(line(c0.x, c0.y, c0.x + 200, c0.y, 10));
  const drawn = await strokes();
  check(drawn.length === had + 1 && drawn.at(-1).color === "#0a8f6c", "the pen draws in the color chosen: " + JSON.stringify(drawn.at(-1)?.color));
  check(await ev("JSON.parse(localStorage.getItem('sagebrush-recent-colors') ?? '[]')[0] === '#0a8f6c'"), "...and it is among the recent colors");
  // (a stroke keeps the color it was drawn with when the pen's changes; the person's own color is still theirs after a
  // reload: the button shows it, and is pressed while the pen draws with it)
  const firstColor = drawn.at(-1).color;
  await ev("document.querySelector('.ink-row [title=Blue]').click(), 1");
  const c1 = await toClient(150, 320);
  await drag(line(c1.x, c1.y, c1.x + 150, c1.y, 8));
  const both = (await strokes()).slice(-2).map((x) => x.color);
  check(JSON.stringify(both) === JSON.stringify([firstColor, "#1d4ed8"]), "a stroke keeps its own color after the pen's changes: " + JSON.stringify(both));
  // (and is drawn so: the first stroke's pixels are still its green, not the pen's blue)
  const px = await pixel(c0.x + 100, c0.y);
  check(px[1] > px[0] + 60 && px[1] > px[2], "...and drawn in it: " + JSON.stringify(px));
  await ev("document.querySelector('.ink-row .ink-x').click(), 1");
  await until("!!document.querySelector('.sbcp')", 2000);
  await key("Escape", 27);
  await send("Page.reload");
  await until(`${B}?.opened?.()`, 60000).catch(() => {});
  await until("!!document.querySelector('[data-sbb=edit]')", 30000);
  await ev("document.querySelector('[data-sbb=edit]').click(), 1");
  await until("!document.querySelector('.board-toolbar').hidden", 5000);
  await ev("document.querySelector('.board-toolbar [data-tool=draw]').click(), 1");
  await until("!document.querySelector('.ink-row').hidden", 3000);
  const kept = await ev("(() => { const b = document.querySelector('.ink-row .ink-x'); return { dot: b.querySelector('i').style.getPropertyValue('--c'), pressed: b.getAttribute('aria-pressed'), pen: JSON.parse(localStorage.getItem('sagebrush-board-pen')) }; })()");
  check(kept.dot === "#0a8f6c" && kept.pen.custom === "#0a8f6c", "the person's own color is kept after a reload, shown on its button: " + JSON.stringify(kept));
  check(!errors.length, "errors: " + errors.join(" | "));
} catch (e) {
  fails.push(String(e?.stack ?? e));
} finally {
  chrome.kill();
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(`${checks - fails.length}/${checks} checks passed`);
for (const f of fails) console.log("FAIL", f);
process.exit(fails.length ? 1 : 0);
