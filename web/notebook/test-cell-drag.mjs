// ci: web-runner order=411 runner=bun chrome
// Dragging a cell of a notebook longer than its window, by the mouse and by touch, in headless Chromium through the real
// notebook component:
// - held near the top or bottom edge it scrolls, faster the nearer the edge, for as long as the pointer stays; the mark of
//   where the cell will land follows, and it lands there;
// - both where the page scrolls and where the notebook is in a pane of its own that does (as beside a chat), each with a
//   bar that stays at its top; in a narrow window; with a cell taller than the window;
// - the mouse wheel scrolls during a drag; Escape puts the cell back; let go elsewhere, its cell deleted, the notebook
//   locked or the window left meanwhile: nothing moves, nothing goes on scrolling, no mark stays;
// - a finger that moves at once scrolls the page; one that holds the cell first drags it, also if it
//   trembles.
//   CHROME=google-chrome bun web/notebook/test-cell-drag.mjs      (SHOTS=<folder>: a picture during a drag)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-drag-site-")), profile = mkdtempSync(join(tmpdir(), "sb-drag-chrome-"));
let server, chrome, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : "  " + J(detail).slice(0, 400))); if (!ok) fails.push(what); };
const PAGE = `
import { createNotebook } from "./all.js";
window.make = async (where, tall) => {
  document.body.className = where;
  document.body.innerHTML = '<div id="chat"><textarea></textarea></div><div id="pane"><div id="bar">bar</div><div id="nb"></div></div>';
  const cells = Array.from({ length: 30 }, (_, i) => ({ id: "c" + i, type: "code", code: i === tall ? Array.from({ length: 80 }, (_, k) => "line" + k).join("\\n") : "cell" + i }));
  window.nb = createNotebook(document.getElementById("nb"), {});
  await nb.attach({ load: async () => ({ name: "d", mode: "python", cells }), save: async () => "saved" });
  window.box = where === "pane" ? document.getElementById("pane") : document.scrollingElement;
  box.scrollTop = 0;
};
window.order = () => nb.snapshot().cells.map((c) => c.id);
window.line = () => { const l = [...document.querySelectorAll(".sbnb-dropline")].at(-1); return l.hidden ? null : l.getBoundingClientRect().top + 2; };
window.grip = (i) => { const r = nb.cells()[i].el.querySelector(".gutter").getBoundingClientRect(); return { x: r.left + 6, y: Math.max(r.top + 8, r.height > innerHeight ? 300 : 0) }; };
window.view = () => { const r = window.box === document.scrollingElement ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect(); return { top: Math.max(r.top, document.getElementById("bar").getBoundingClientRect().bottom), bottom: r.bottom }; };
window.ready = true;
`;
try {
  writeFileSync(join(site, "entry.js"), `export { createNotebook } from ${J(join(here, "notebook.js"))};`);
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  writeFileSync(join(site, "page.js"), PAGE);
  writeFileSync(join(site, "nb.css"), await Bun.file(join(here, "notebook.css")).text());
  writeFileSync(join(site, "index.html"), `<!doctype html><link rel="stylesheet" href="/nb.css"><style>
    body { margin: 0; font: 14px sans-serif; --bg: #fff; --fg: #222; --line: #ddd; --cell: #fff; --code: #f6f6f6; --muted: #777; --accent: #26a; }
    #bar { position: sticky; top: 0; z-index: 9; height: 44px; background: #eee; }
    #chat { display: none; } #nb { min-height: 10px; }
    body.pane { display: flex; height: 100vh; overflow: hidden; } .pane #chat { display: block; width: 200px; } .pane #pane { flex: 1; min-width: 0; overflow: auto; margin-top: 40px; }
  </style><body><script type="module" src="/page.js"></script>`);
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/nb.css": "nb.css" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception");
  };
  const send = (method, params = {}) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); ws.send(J({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await size(1000, 700);
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);

  // (a drag: begun by a press and moves on the cell's prompt; `hold` keeps the pointer in one place, still)
  const mouse = (type, p, more = {}) => send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
  const begin = async (i) => {
    await ev(`(nb.cells()[${i}].el.scrollIntoView({ block: "center" }), 1)`);
    const p = await ev(`grip(${i})`);
    await mouse("mousePressed", p);
    for (const d of [3, 8, 14]) await mouse("mouseMoved", { x: p.x + d, y: p.y + d });
    return p;
  };
  const hold = async (p, ms) => { await mouse("mouseMoved", p); await sleep(ms); };
  const drop = async (p) => { await mouse("mouseMoved", p); await mouse("mouseReleased", p); await sleep(60); };
  const key = async (key, code) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code }); };
  const top = () => ev("box.scrollTop"), far = () => ev("box.scrollHeight - box.clientHeight");
  const ids = Array.from({ length: 30 }, (_, i) => `c${i}`);

  for (const [name, where, w] of [["the page scrolls", "page", 1000], ["a pane beside a chat scrolls", "pane", 1000], ["a narrow window", "page", 380]]) {
    await size(w, 700);
    await ev(`make(${J(where)})`);
    const p = await begin(27), x = p.x + 30, v = await ev("view()");
    const from = await top();
    // (away from the edges: nothing scrolls)
    await hold({ x, y: (v.top + v.bottom) / 2 }, 300);
    check((await top()) === from, `${name}: in the middle, nothing scrolls`, [from, await top()]);
    // (at the start of the edge's part, then nearer: faster)
    await hold({ x, y: v.top + 70 }, 400);
    const slow = from - (await top());
    await hold({ x, y: v.top + 5 }, 400);
    const fast = from - slow - (await top());
    check(slow > 10 && fast > slow * 2, `${name}: held near the top it scrolls up, faster the nearer`, { slow, fast });
    const line = await ev("line()");
    check(line !== null && line >= v.top - 3 && line <= v.top + 120, `${name}: the mark follows`, { line, v });
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `drag-${where}-${w}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    for (let k = 0; k < 40 && (await top()) > 0; k++) await hold({ x, y: v.top + 5 }, 200);
    // (at its very top, let go over the bar that stays there: the first place)
    await hold({ x, y: v.top - 20 }, 80);
    await drop({ x, y: v.top - 20 });
    check(J(await ev("order()")) === J(["c27", ...ids.filter((i) => i !== "c27")]) && (await ev("line()")) === null, `${name}: from near the end to the very top in one drag`, (await ev("order()")).slice(0, 4));
    // (and down again, past the last cell)
    await begin(0);
    for (let k = 0; k < 40 && (await far()) - (await top()) > 1; k++) await hold({ x, y: v.bottom - 4 }, 200);
    await drop({ x, y: v.bottom - 4 });
    check((await ev("order()")).at(-1) === "c27", `${name}: …and to the very bottom`, (await ev("order()")).slice(-4));
  }

  await size(1000, 700);
  for (const where of ["page", "pane"]) {
    await ev(`make("${where}", 15)`);
    const v = await ev("view()"), mid = (v.top + v.bottom) / 2;
    // ---- a cell taller than the window, passed and itself dragged
    let p = await begin(20), x = p.x + 30;
    for (let k = 0; k < 60 && !(await ev(`(() => { const r = nb.cells()[14].el.getBoundingClientRect(); return r.top > ${v.top + 100}; })()`)); k++) await hold({ x, y: v.top + 5 }, 100);
    const to = await ev(`nb.cells()[14].el.getBoundingClientRect().top + 4`);
    await hold({ x, y: to }, 60);
    await drop({ x, y: to });
    check((await ev("order()")).indexOf("c20") === 14, `${where}: past a cell taller than the window`, [to, await ev("order().join()")]);
    p = await begin(16); // (the tall one)
    for (let k = 0; k < 60 && (await top()) > 0; k++) await hold({ x, y: v.top + 5 }, 100);
    await drop({ x, y: v.top + 5 });
    check((await ev("order()"))[0] === "c15", `${where}: …and itself, to the top`, (await ev("order()")).slice(0, 4));

    // ---- the wheel during a drag
    await ev(`make("${where}")`);
    await begin(3);
    await hold({ x, y: mid }, 100);
    const was = await top();
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y: mid, deltaX: 0, deltaY: 400 });
    await sleep(300);
    const marked = await ev("line()");
    check((await top()) > was + 200 && marked !== null && Math.abs(marked - mid) < 80, `${where}: the wheel scrolls during a drag, and the mark is at the pointer still`, { was, now: await top(), marked, mid });

    // ---- every way it ends
    const still = async (what) => {
      const a = await top();
      await sleep(400);
      check((await top()) === a && (await ev("line()")) === null && !(await ev("!!document.querySelector('.cell.dragging')")) && J(await ev("order()")) === J(await ev("window.had")), `${where}: ${what}: nothing moves or goes on scrolling, no mark stays`, { a, now: await top(), line: await ev("line()"), dim: await ev("document.querySelectorAll('.cell.dragging').length"), order: (await ev("order()")).join(), had: (await ev("window.had")).join() });
    };
    await ev("(window.had = order(), 1)");
    await hold({ x, y: v.bottom - 5 }, 150);
    await key("Escape", 27);
    await still("Escape");
    await mouse("mouseReleased", { x, y: v.bottom - 5 });
    await still("Escape, and then let go");
    await begin(4);
    await hold({ x, y: v.bottom - 5 }, 150);
    await ev("(dispatchEvent(new Event('blur')), 1)");
    await still("the window left");
    await mouse("mouseReleased", { x, y: v.bottom - 5 });
    await begin(4);
    await hold({ x, y: v.bottom - 5 }, 150);
    await ev("(nb.setReadOnly(true), 1)");
    await drop({ x, y: v.bottom - 5 });
    await ev("(nb.setReadOnly(false), 1)");
    await still("locked meanwhile");
    await begin(4);
    await hold({ x, y: v.bottom - 5 }, 150);
    await ev(`nb.applyEdits({ remove: [nb.cells()[4].id] }, { run: false }).then(() => { window.had = order(); return 1; })`);
    await drop({ x, y: v.bottom - 5 });
    await still("its cell deleted meanwhile");
    if (where === "pane") {
      await begin(4);
      await hold({ x, y: mid }, 80);
      const chat = await ev("(() => { const r = document.querySelector('#chat textarea').getBoundingClientRect(); return { x: r.left + 9, y: r.top + 9 }; })()");
      await hold(chat, 80);
      check((await ev("line()")) === null, "pane: over the chat beside it, no mark");
      await drop(chat);
      await still("let go beside the notebook");
    }
  }

  // ---- by touch
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await size(390, 700);
  await ev(`make("page")`);
  const finger = (type, p) => send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  const f = await ev("grip(6)");
  await finger("touchStart", f);
  for (let d = 10; d <= 120; d += 10) { await finger("touchMove", { x: f.x, y: f.y - d }); await sleep(16); }
  await finger("touchEnd");
  await sleep(200);
  check((await top()) > 40 && J(await ev("order()")) === J(ids), "touch: a finger that moves at once scrolls the page", [await top(), (await ev("order()")).slice(0, 8)]);
  await ev("(box.scrollTop = 600, 1)");
  await sleep(100);
  const nth = await ev("nb.cells().findIndex((c) => c.el.getBoundingClientRect().top > 300)"), g = await ev(`grip(${nth})`), v = await ev("view()");
  await finger("touchStart", g);
  await sleep(600);
  for (let y = g.y; y > v.top + 6; y -= 30) { await finger("touchMove", { x: g.x, y }); await sleep(16); }
  await finger("touchMove", { x: g.x, y: v.top + 5 });
  for (let k = 0; k < 40 && (await top()) > 0; k++) await sleep(100);
  await finger("touchEnd");
  await sleep(100);
  check((await top()) === 0 && (await ev("order()"))[0] === `c${nth}`, "touch: one that holds the cell first drags it, and the page scrolls at its edge", [await top(), (await ev("order()")).slice(0, 4)]);
  // (on the cell's number, and never quite still, as a finger is)
  await ev(`make("page")`);
  const t = await ev(`(() => { const r = nb.cells()[2].el.querySelector(".gutter .n").getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return { x, y, n: !!document.elementFromPoint(x, y)?.matches(".n") }; })()`), under = await ev("nb.cells()[5].el.getBoundingClientRect().bottom - 4");
  await finger("touchStart", { x: t.x, y: t.y });
  for (let k = 0; k < 10; k++) { await sleep(60); await finger("touchMove", { x: t.x + 2 + (k % 3), y: t.y + 2 + (k % 2) }); }
  const held = await ev(`document.querySelectorAll(".sbnb-dragged").length`);
  for (let k = 1; k <= 8; k++) { await finger("touchMove", { x: t.x, y: t.y + ((under - t.y) * k) / 8 }); await sleep(16); }
  await finger("touchEnd");
  await sleep(100);
  check(t.n && held === 1 && J((await ev("order()")).slice(0, 7)) === J(["c0", "c1", "c3", "c4", "c5", "c2", "c6"]), "touch: a finger on the cell's number that trembles as it holds drags the cell", { on: t.n, held, order: (await ev("order()")).slice(0, 7) });
  check(!errors.length, "no error in the page", errors);
} catch (e) { fails.push(String(e?.stack ?? e)); }
finally {
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `${fails.length} of ${checks} failed:\n  ${fails.join("\n  ")}` : `${checks}/${checks} passed`);
process.exit(fails.length ? 1 : 0);
