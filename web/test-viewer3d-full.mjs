// ci: web-runner order=619 chrome
// The 3D viewer (web/viewer3d.js) alone in a page, in headless Chromium:
//   - full screen where the browser has none for elements (Safari on an iPhone; taken away here), and where it refuses it:
//     the view covers the page, out of a box that clips (contain: paint, as an output's), with a Close button on top; the
//     button, Escape and the browser's Back each end it, with the page where it was; its popstate listener can tell;
//   - a window turned meanwhile: drawn again to its size, the whole scene in it, upright too;
//   - the keyboard stays in it, and its step in the history goes with it, also when its output is replaced;
//   - where the browser has it, its own is used;
//   - a phone turned upright, or a flat scene seen from its edge: all of it is in the view, in the page and full screen;
//   - in a page as narrow as a phone's, the view is as wide as its place and square, and a scene without a frame fills it.
//   CHROME=chromium node web/test-viewer3d-full.mjs
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { devtoolsPort, launchChrome } from "./test-port.mjs";

let failures = 0, checks = 0;
const ok = (c, msg, detail) => { checks++; console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "  " + JSON.stringify(detail).slice(0, 500))); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (a square plate seen from above: its picture's edges say how much of the view it fills)
const plate = { type: "mesh", pos: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], idx: [0, 1, 2, 0, 2, 3], color: "#cc2200" };
const scene = { version: 1, lo: [0, 0, -0.5], hi: [1, 1, 0.5], scale: [2, 2, 2], frame: false, azimuth: -90, elevation: 89, objects: [plate] };
const page = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body { margin: 0; background: #fbfaf7 } .box { contain: paint; isolation: isolate; margin: 0 12px } p { height: 600px }</style>
<p>above</p><div class="box"><div id="at"></div></div><p>below</p><textarea id="under"></textarea><script src="/viewer3d.js"></script><script>
window.heard = 0; addEventListener("popstate", () => { if (!document.querySelector(".sb3d-view[popover]")) window.heard++; });
if (location.search !== "?own") {
  if (location.search === "?refused") Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("not allowed"));
  else delete Element.prototype.requestFullscreen;
}
window.shown = SagebrushViewer3d.mount(document.querySelector("#at"), ${JSON.stringify(scene)});
</script>`;
const viewer = readFileSync(new URL("viewer3d.js", import.meta.url));
const server = createServer((q, a) => { const js = q.url === "/viewer3d.js"; a.writeHead(200, { "content-type": js ? "text/javascript" : "text/html; charset=utf-8" }); a.end(js ? viewer : page); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const { profile, close } = launchChrome("sb-viewer3d-full-", ["--headless=new", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--remote-debugging-port=0", "--window-size=900,700", "about:blank"]);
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
  const ev = async (expression, userGesture = false) => { const { result } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "the page threw"); return result.result.value; };
  const until = async (e, ms = 10_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ev(e)) return true; return false; };
  const size = (width, height, mobile = true) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const go = async (path) => { await send("Page.navigate", { url: origin + path }); return until(`document.readyState === "complete" && location.href === ${JSON.stringify(origin + path)} && window.shown === true && !!document.querySelector("canvas")?.style.width`); };
  const button = (text) => `[...document.querySelectorAll(".sb3d-buttons button")].find((b) => b.textContent === ${JSON.stringify(text)})`;
  const press = (key, code = key, windowsVirtualKeyCode = 27) => send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode });
  const state = () => ev(`(() => { const v = document.querySelector(".sb3d-view"), c = v.querySelector("canvas"), b = c.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, top: v.contains(document.elementFromPoint(3, 3)) && v.contains(document.elementFromPoint(innerWidth - 3, innerHeight - 3)), close: !!v.querySelector(".sb3d-close"), again: !!${button("Full screen")}?.offsetParent, scroll: scrollY, heard: window.heard, own: !!document.fullscreenElement }; })()`);
  // (how much of the canvas the plate takes, each way, and whether it touches an edge)
  const filled = () => ev(`(() => { const c = document.querySelector("canvas"), k = document.createElement("canvas"); k.width = c.width; k.height = c.height; const g = k.getContext("2d"); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, k.width, k.height).data; let l = 1e9, r = -1, t = 1e9, b = -1; for (let y = 0; y < k.height; y++) for (let x = 0; x < k.width; x++) if (d[4 * (y * k.width + x) + 3] > 128) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } return { w: (r - l + 1) / k.width, h: (b - t + 1) / k.height, edge: l === 0 || t === 0 || r === k.width - 1 || b === k.height - 1 }; })()`);
  await send("Page.enable"); await send("Runtime.enable");

  await size(390, 760);
  ok(await go("/"), "a page 390 wide, whose browser has no full screen for elements");
  await ev(`window.scrollTo(0, 420)`); await sleep(400);
  const before = await state(), fill = await filled();
  ok(before.w === 366 && before.h === 366, "the view is as wide as its place, and square", before);
  ok(fill.w > 0.85 && fill.w < 1 && !fill.edge, "a scene without a frame fills it", fill);
  const row = await ev(`(() => { const b = document.querySelector(".sb3d-buttons"), r = b.getBoundingClientRect(), c = document.querySelector("canvas").getBoundingClientRect(); return { under: r.top >= c.bottom, wide: r.right <= c.right, seen: getComputedStyle(b).opacity }; })()`);
  ok(row.under && row.wide && row.seen === "1", "its buttons are on a line of their own under it", row);
  const inFull = (s, w, h) => s.x === 0 && s.y === 0 && s.w === w && s.h === h && s.top && s.close && !s.again;
  const back = (s) => s.w === before.w && s.h === before.h && s.y === before.y && s.scroll === before.scroll && !s.close && s.again && s.heard === 0;
  const open = async () => { await ev(`${button("Full screen")}.click(), 1`, true); await until(`!!document.querySelector(".sb3d-close") && document.querySelector("canvas").getBoundingClientRect().height === innerHeight`); return state(); };
  const closed = async () => { await until(`!document.querySelector(".sb3d-close") && document.querySelector("canvas").getBoundingClientRect().height < 400`); await sleep(100); return state(); };
  let s = await open();
  ok(inFull(s, 390, 760), "Full screen: the view covers the page, with its Close button and no second \"Full screen\"", s);
  let f = await filled();
  ok(f.w > 0.7 && !f.edge, "…upright, the whole scene is in it, about as wide as before", f);
  await size(760, 390);
  await until(`document.querySelector("canvas").getBoundingClientRect().width === 760`);
  s = await state(); f = await filled();
  ok(inFull(s, 760, 390) && f.h > 0.7 && !f.edge, "the window turned: drawn again to its size, the whole scene in it", { s, f });
  await size(390, 760);
  await until(`document.querySelector("canvas").getBoundingClientRect().width === 390`);
  const at = await ev(`(() => { const b = document.querySelector(".sb3d-close").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, h: b.height }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  s = await closed();
  ok(at.h >= 44 && back(s), "Close: the page as it was, where it was", { at, s });
  s = await open();
  await ev(`history.back(), 1`);
  const s1 = await closed();
  ok(inFull(s, 390, 760) && back(s1) && (await ev(`location.href`)) === origin + "/", "the browser's Back ends it, no more", s1);
  s = await open();
  await press("Escape");
  const s2 = await closed();
  ok(inFull(s, 390, 760) && back(s2), "Escape ends it", s2);
  // (the keyboard: Tab stays among its own buttons, the page under it isn't typed into)
  await open();
  const tabbed = [];
  for (let i = 0; i < 9; i++) { await press("Tab", "Tab", 9); tabbed.push(await ev(`(document.activeElement.closest(".sb3d-view") ? "view " : "page ") + (document.activeElement.textContent || document.activeElement.tagName)`)); }
  await send("Input.insertText", { text: "x" });
  const under = await ev(`document.querySelector("#under").value`);
  await press("Escape");
  const s3 = await closed();
  ok(tabbed.every((x) => x.startsWith("view ")) && tabbed.some((x) => /Close/.test(x)) && tabbed.some((x) => /Home/.test(x)) && under === "" && back(s3), "Tab goes round its own buttons, never into the page under it, and Escape ends it", { tabbed, under, s3 });
  // (with a point that glows, whose light is a canvas of its own over the picture, and a handle)
  await ev(`(() => { const at = document.querySelector("#at"); at.replaceChildren(); at.sbHandle = () => {}; SagebrushViewer3d.mount(at, ${JSON.stringify({ ...scene, objects: [plate, { type: "points", pos: [0.5, 0.5, 0.2], color: "#ff0000", size: 20, glow: 1 }, { type: "handle", id: "a", points: [[0.2, 0.2, 0], [0.8, 0.2, 0]], value: [0] }] })}); return 1; })()`);
  await until(`!!document.querySelector("canvas")?.style.width`);
  await open();
  const light = await until(`!!document.querySelector(".sb3d-light")?.getClientRects().length`);
  const round = [];
  for (let i = 0; i < 14; i++) { await press("Tab", "Tab", 9); round.push(await ev(`((e) => e.className === "sb3d-handle" ? "handle" : e.textContent || e.tagName)(document.activeElement)`)); }
  await press("Escape");
  await closed();
  const turn = round.indexOf(round[0], 1);
  ok(light && turn > 0 && round.every((x, i) => x === round[i % turn]) && new Set(round.slice(0, turn)).size === turn && ["CANVAS", "handle", "Home"].every((x) => round.includes(x)) && round.some((x) => /Close/.test(x)), "…also with a glowing point and a handle in the scene", { light, round });
  // (its output replaced meanwhile)
  await ev(`window.steps = history.length, 1`);
  await open();
  await ev(`document.querySelector("#at").textContent = "", 1`);
ok(await ev(`!document.querySelector(".sb3d-view") && document.elementFromPoint(3, 3) === document.documentElement || !document.elementFromPoint(3, 3)?.closest(".sb3d-view")`), "the view gone from the page: nothing over it");
  await until(`!history.state?.sb3dFull`, 5000);
  ok(await ev(`!history.state?.sb3dFull && window.heard === 0 && !document.querySelector(".sb3d-view")`), "…and its step in the history is gone, the page's own listener not told", await ev(`({ state: history.state, heard: window.heard })`));

  // ---- a phone turned, and a flat scene seen from its edge
  const load = async (o) => { await ev(`document.querySelector("#at").replaceChildren(), SagebrushViewer3d.mount(document.querySelector("#at"), ${JSON.stringify(o)}), 1`); await until(`!!document.querySelector("canvas")?.style.width`); await sleep(200); };
  const flat = { ...scene, hi: [1, 0.5, 0.5], objects: [{ ...plate, pos: [0, 0, 0, 1, 0, 0, 1, 0.5, 0, 0, 0.5, 0] }] };
  for (const [what, o] of [["orthographic", { ...flat, projection: "orthographic" }], ["perspective", flat]]) {
    await size(760, 390); await sleep(300);
    await load(o);
    const before = await filled();
    await size(390, 760); await until(`document.querySelector("canvas").getBoundingClientRect().width === 366`); await sleep(200);
    const turned = await filled();
    await open(); await sleep(200);
    const whole = await filled();
    await press("Escape"); await closed();
    ok([before, turned, whole].every((x) => !x.edge) && turned.w > 0.6 && whole.w > 0.6, `loaded wide, then the phone turned upright (${what}): all of it in the view, and full screen`, { before, turned, whole });
  }
  for (const [az, el, hy] of [[0, 5, 0.5], [0, 5, 0.2], [90, 5, 0.5], [37, 12, 0.5]]) {
    await load({ ...flat, hi: [1, hy, 0.5], objects: [{ ...plate, pos: [0, 0, 0, 1, 0, 0, 1, hy, 0, 0, hy, 0] }], azimuth: az, elevation: el });
    const inPage = await filled();
    await open(); await sleep(200);
    const whole = await filled();
    await press("Escape"); await closed();
    ok(!inPage.edge && !whole.edge && Math.max(inPage.w, inPage.h) > 0.6, `a plate 1 by ${hy} seen from ${az}\u00b0, ${el}\u00b0 up: all of it in the view, and full screen`, { inPage, whole });
  }

  ok(await go("/?refused"), "a page that isn't allowed the browser's full screen");
  s = await open();
  ok(inFull(s, 390, 760) && !s.own, "the page's own, then", s);

  await size(900, 700, false);
  ok(await go("/?own"), "a browser that has it, in a wide window");
  const wide = await state();
  ok(wide.w === 640 && wide.h === Math.round(640 * 0.82), "the view as wide windows had it", wide);
  await ev(`${button("Full screen")}.click(), 1`, true);
  ok(await until(`!!document.fullscreenElement`) && !(await state()).close, "the browser's own full screen is used", await state());
} catch (e) {
  ok(false, "threw: " + (e?.stack ?? e));
} finally {
  ws?.close();
  await close();
  server.close();
}
console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `viewer3d-full: all ${checks} passed`);
process.exit(failures ? 1 : 0);
