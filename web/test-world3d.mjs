// ci: web-runner order=620 chrome
// Solids given by a formula and the light of points and lines, as pictures, in headless Chrome:
//   node web/test-world3d.mjs             (CHROME=...; it needs no build and no server)
// A solid's outline is where the sphere's is (by the camera's own arithmetic), smooth, in both projections, and its depth is
// right among other things; every material draws without a complaint of WebGL, and a clear flat face is even; a picture at rest, under the layer that
// breathes, is the moving one to the pixel; the light breathes and a point answers the pointer or a finger; what the light costs is bounded; with reduced motion, or
// alive: false, nothing of that; a plot without solids or light has none of it.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const profile = mkdtempSync(join(tmpdir(), "sb-world3d-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const port = await devtoolsPort(profile, undefined, { child: chrome });
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(), said = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); } else if (m.method === "Runtime.consoleAPICalled" || m.method === "Runtime.exceptionThrown") said.push(JSON.stringify(m.params).slice(0, 300)); };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result?.value; };
const shot = async () => (await send("Page.captureScreenshot", { format: "png" })).data;
const mount = (s) => ev(`(() => { document.body.innerHTML = '<div id="c" style="width:640px"></div>'; document.body.style.margin = 0; const shown = SagebrushViewer3d.mount(document.getElementById("c"), ${JSON.stringify(s)}); window.c = document.querySelector("canvas"); window.g = c?.getContext("webgl2"); return [shown, g?.getError(), document.body.innerText, document.querySelector(".sb3d-light")?.style.display === ""]; })()`);
// (the pixels of the canvas, each as its opacity, or its red, green and blue)
const PIXELS = `(() => { const w = c.width, h = c.height, p = new Uint8Array(4 * w * h); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, p); return [w, h, p]; })()`;
const scene = (objects, more = {}) => ({ version: 1, lo: [-1.2, -1.2, -1.2], hi: [1.2, 1.2, 1.2], scale: [0.8, 0.8, 0.8], frame: false, azimuth: -60, elevation: 25, objects, ...more });
const ball = (r, more = {}) => ({ type: "solid", f: ["x", "^2", "y", "^2", "+", "z", "^2", "+", r * r, "-"], bounds: [-1.2, 1.2, -1.2, 1.2, -1.2, 1.2], color: "#4080ff", ...more });
try {
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 660, height: 560, deviceScaleFactor: 1, mobile: false });
  await ev(readFileSync(new URL("./viewer3d.js", import.meta.url), "utf8"));

  for (const projection of ["perspective", "orthographic"]) {
    await mount(scene([ball(1)], { projection }));
    const [area, inside, outside, soft, zoom, H] = await ev(`(() => {
      const [w, h, p] = ${PIXELS}, zoom = c.sagebrush.view.zoom, dist = 5.2 / zoom, r = 0.8, half = Math.tan(Math.PI / 12);
      // the outline of a ball of radius r in the middle: a circle, of this radius in pixels
      const R = h / 2 * (${JSON.stringify(projection)} === "perspective" ? r / Math.sqrt(dist * dist - r * r) / half : r / (dist * half));
      let area = 0, inside = 0, outside = 0, soft = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = p[4 * (y * w + x) + 3] / 255, d = Math.hypot(x + .5 - w / 2, y + .5 - h / 2) - R;
        area += a; if (d < -1 && a < 1) inside++; if (d > 1.6 && a > 0) outside++; if (a > .02 && a < .98) soft++;
      }
      return [Math.sqrt(area / Math.PI) - R, inside, outside, soft / (2 * Math.PI * R), zoom, h];
    })()`);
    ok(inside === 0 && outside === 0 && Math.abs(area) < 0.8, `${projection}: the solid's outline is the sphere's (${area.toFixed(2)} px larger; ${inside} holes, ${outside} pixels outside)`);
    ok(soft > 0.5, `${projection}: and smooth (${soft.toFixed(2)} half covered pixels for each pixel of its length)`);
  }

  // among other things: a red triangle through the middle of the ball, seen where it is in front of it and beyond it only
  await mount(scene([ball(0.6), { type: "mesh", pos: [-1.2, -1.2, 0, 1.2, -1.2, 0, 0, 1.2, 0], idx: [0, 1, 2], color: "#ff0000", lit: false }], { elevation: 89, azimuth: -90 }));
  const mid = await ev(`(() => { const [w, h, p] = ${PIXELS}; const at = (x, y) => [...p.slice(4 * (y * w + x), 4 * (y * w + x) + 3)]; return [at(w >> 1, h >> 1), at(w >> 1, Math.round(h * .2))]; })()`);
  ok(mid[0][2] > 100 && mid[0][0] < mid[0][2] && mid[1][0] === 255 && mid[1][2] === 0, "a plane through its middle is hidden by its upper half and seen beside it: " + JSON.stringify(mid));

  for (const material of ["plain", "porcelain", "metal", "glass", "film", "crystal"]) {
    const [shown, error] = await mount(scene([ball(1, { material })]));
    const [lit, colours] = await ev(`(() => { const [w, h, p] = ${PIXELS}; let n = 0; const s = new Set(); for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 8) { n++; s.add(p[i] >> 3 << 10 | p[i + 1] >> 3 << 5 | p[i + 2] >> 3); } return [n, s.size]; })()`);
    ok(shown && !error && lit > 20000 && colours > 25, `${material}: drawn (${lit} pixels, ${colours} shades)`);
  }

  // a flat clear face is even: no speckle where a ray passed close by the face before it met it
  for (const material of ["glass", "crystal"]) {
    await mount(scene([ball(1, { material, f: ["x", "abs", "y", "abs", "max", "z", "abs", "max", 0.8, "-"] })], { background: "#070813", alive: false, elevation: 22 }));
    const [rough, all] = await ev(`(() => { const [w, h, p] = ${PIXELS}; let n = 0, all = 0; const at = (x, y) => p[4 * (y * w + x) + 1];
      for (let y = 0; y < h; y++) for (let x = 2; x < w - 2; x++) if ([-2, -1, 0, 1, 2].every((i) => at(x + i, y) > 24)) { all++; const l = at(x - 1, y), m = at(x, y), r = at(x + 1, y); if ((m > l + 1 && m > r + 1) || (m < l - 1 && m < r - 1)) n++; }
      return [n, all]; })()`);
    ok(all > 20000 && rough < all / 50, `${material}: a flat face is even (${rough} of ${all} pixels stand out from both beside them)`);
  }

  // …and so is one where the plot's box cuts the solid, in front, behind, and across the formula's own edges
  for (const [what, f, bounds, elevation] of [
    ["a half ball cut in front", [...ball(1).f, "z", "neg", "max"], [-1.2, 1.2, -1.2, 1.2, -1.2, 0.75], 89],
    ["a half ball cut behind", [...ball(1).f, "z", "neg", "max"], [-1.2, 1.2, -1.2, 1.2, -1.2, 0.75], -85],
    ["a cube cut in front", ["x", "abs", "y", "abs", "max", "z", "abs", "max", 0.8, "-"], [-1.2, 1.2, -1.2, 1.2, -1.2, 0.2], 85],
    ["a cube cut behind", ["x", "abs", "y", "abs", "max", "z", "abs", "max", 0.8, "-"], [-1.2, 1.2, -1.2, 1.2, -1.2, 0.2], -85],
  ]) {
    await mount(scene([ball(1, { material: "crystal", f, bounds })], { background: "#070813", alive: false, projection: "orthographic", azimuth: -90, elevation }));
    const [least, most] = await ev(`(() => { const [w, h, p] = ${PIXELS}; const all = []; for (let y = -40; y <= 40; y++) for (let x = -40; x <= 40; x++) all.push(p[4 * (((h >> 1) + y) * w + (w >> 1) + x) + 1]); return [Math.min(...all), Math.max(...all)]; })()`);
    ok(least > 20 && most - least <= 2, `crystal, ${what}: its flat face is even (green ${least} to ${most})`);
  }

  // a view that goes on with another scene shows what a new one would, to the pixel, and can do so again and again
  {
    const b64 = (a) => Buffer.from(a.buffer).toString("base64");
    const all = (r, more = {}) => ({ ...scene([ball(r, { material: "porcelain" }), ball(r / 2, { material: "glass", f: ["x", "^2", "y", "^2", "+", "z", 0.8, "-", "^2", "+", r * r / 4, "-"] }),
      { type: "sheet", f: ["x", "^2", "y", "^2", "+", 1, "-"], at: [0, 0, 0], u: [1.2, 0, 0], v: [0, 1.2, 0], color: "#ffcc66" },
      { type: "balls", positions: b64(Float32Array.from([-1, -1, 0, 1, 1, r])), radius: 0.1, color: "#ff8800" },
      { type: "lines", pos: [-1, -1, 0, 1, -1, r], color: "#58f0c8", width: 1.5, glow: 1 }, { type: "points", pos: [-1, 1, r], color: "#ffd98f", size: 60, glow: 1 },
      { type: "text", pos: [0, 0, 1], text: "r = " + r }], { background: "#070813", alive: false, title: "radius " + r }), ...more });
    const become = (s) => ev(`(() => [c.sagebrush.become(${JSON.stringify(s)}), g.getError(), document.querySelector("#c").textContent.includes("radius " + ${JSON.stringify(s.title.slice(7))}), document.querySelectorAll("#c canvas").length])()`);
    const wide = { lo: [-2, -2, -2], hi: [2, 2, 2], scale: [0.4, 0.4, 0.4] };
    const fresh = [];
    for (const s of [all(0.5), all(0.9), all(0.7, wide)]) { await mount(s); fresh.push(await shot()); }
    await mount(all(0.5));
    const seen = [];
    for (const [s, i] of [[all(0.9), 1], [all(0.7, wide), 2], [all(0.5), 0], [all(0.9), 1]]) { const [took, err, title, n] = await become(s); seen.push(took && !err && title && n === 1 && (await shot()) === fresh[i]); }
    ok(seen.every(Boolean) && new Set(fresh).size === 3, "a view that goes on with another scene shows what a new one would: " + JSON.stringify(seen));
    // (the light that answers a pointer is asked for what is shown now, not what was shown first)
    const many = (n) => all(0.5, {}).objects.filter((o) => o.type !== "points").concat({ type: "points", pos: Array.from({ length: n }, (_, i) => (i ? [1.1, 1.1, 1.1] : [0, 0, 0])).flat(), color: "#ffd98f", size: 60, glow: 1 });
    const near = async () => { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); const [x, y] = await ev(`(() => { const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await sleep(100); return ev(`document.querySelector(".sb3d-light").nextElementSibling.style.opacity`); };
    await mount(all(0.5, { alive: true, objects: many(2001) }));
    const crowd = await near();
    await become(all(0.5, { alive: true, objects: many(1) }));
    ok(crowd !== "1" && (await near()) === "1", "a point answers the pointer in the scene shown now, however many the first one had");
    // the graphics card taken away after that: the still picture on the page, and one title when it is shown again
    await mount(all(0.5));
    const lost = await ev(`(async () => {
      const box = document.getElementById("c"), svg = () => document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const first = svg(); box.prepend(first); first.style.display = "none";
      c.sagebrush.become(${JSON.stringify(all(0.9))});
      const now = svg(); now.style.display = "none"; first.replaceWith(now);
      g.getExtension("WEBGL_lose_context").loseContext();
      for (let i = 0; i < 40 && box.querySelector("canvas"); i++) await new Promise((r) => setTimeout(r, 50));
      const shown = now.style.display === "" && !box.textContent.includes("radius");
      box.querySelector(".sb3d-again").click();
      return [shown, box.textContent.split("radius 0.9").length - 1, now.style.display, box.querySelectorAll("canvas").length];
    })()`);
    ok(lost[0] && lost[1] === 1 && lost[2] === "none" && lost[3] === 1, "when the graphics card is taken away, the picture of the last scene stands there, and comes back with one title: " + JSON.stringify(lost));
    const [took] = await become(all(0.5, { background: "#ffffff" }));
    ok(took === false, "and doesn't take one that asks for another kind of view");
  }

  // a browser whose graphics can't draw a formula keeps the still picture, whole, and says why
  for (const [what, spoil] of [["with WebGL 1 only", `HTMLCanvasElement.prototype.getContext = function (t, o) { return t === "webgl2" ? null : real.call(this, t, o); }`],
    ["whose compiler refuses the formula", `WebGL2RenderingContext.prototype.shaderSource = function (s, t) { return source.call(this, s, t.includes("dist") || t.includes("steps") || t.includes("march") ? "no" : t); }`]]) {
    const [shown, svg, why, views] = await ev(`(() => {
      const real = HTMLCanvasElement.prototype.getContext, source = WebGL2RenderingContext.prototype.shaderSource;
      ${spoil};
      try {
        document.body.innerHTML = '<div id="c" style="width:600px"><svg></svg></div>';
        const box = document.getElementById("c"), shown = SagebrushViewer3d.mount(box, ${JSON.stringify(scene([ball(1), { type: "mesh", pos: [-1.2, -1.2, 0, 1.2, -1.2, 0, 0, 1.2, 0], idx: [0, 1, 2], color: "#ff0000" }]))});
        return [shown, box.querySelector("svg").style.display, box.textContent, box.querySelectorAll("canvas").length];
      } finally { HTMLCanvasElement.prototype.getContext = real; WebGL2RenderingContext.prototype.shaderSource = source; }
    })()`);
    ok(shown === false && svg === "" && /still picture.*formula/.test(why) && !views, `a browser ${what} shows the still picture and says why: ${why}`);
  }
  said.length = 0; // (the refused formula's own complaint)

  const lights = scene([ball(0.5, { material: "film" }), { type: "lines", pos: [-1, -1, 0, 1, -1, 0, 1, -1, 0, 1, 1, 0], color: "#58f0c8", width: 1.5, glow: 1 }, { type: "points", pos: [-1, 1, 0, 0, 0, 0], color: "#ffd9a0", size: 12, glow: 1 }], { background: "#070813", ink: "#f6f4ff" });
  const layer = `document.querySelector(".sb3d-light")`, resting = `${layer}?.style.display === ""`;
  // (alive: false is the picture as it is while the view moves, however long the machine takes for it)
  await ev(`(document.head.append(Object.assign(document.createElement("style"), { textContent: ".sb3d-buttons { display: none !important }" })), 1)`); // (they fade in and out)
  await mount({ ...lights, alive: false });
  const moving = await shot();
  ok(!(await mount(lights))[3], "while a view moves its light is in the picture");
  for (let i = 0; i < 400 && !(await ev(resting)); i++) await sleep(50);
  ok(await ev(resting), "at rest there is the layer that breathes");
  const at = async (t) => { await ev(`(() => { const a = ${layer}.getAnimations()[0]; a.pause(); a.currentTime = ${t}; })()`); return shot(); };
  ok((await at(0)) === moving, "and the picture is the moving one's, to the pixel");
  ok((await at(2300)) !== moving && (await at(4599.9)) === moving, "the light breathes, and comes back");
  const where = await ev(`(() => { const p = SagebrushViewer3d, b = c.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
  const answer = () => ev(`+getComputedStyle(${layer}.nextElementSibling).opacity`);
  // (what is to come is waited for, up to 10 s: a busy machine shows it late; what is not to come has its fixed time)
  const answers = async (want) => { let a; for (let i = 0; i < 200 && (a = await answer()) !== want; i++) await sleep(50); return a; };
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: where[0] + 5, y: where[1] + 5 }); await sleep(350);
  const away = await answer();
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: where[0] + where[2] / 2 + 6, y: where[1] + where[3] / 2 + 4 });
  ok(away === 0 && (await answers(1)) === 1, "the point under the pointer answers with more light, and no other place does");

  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: where[0] + 5, y: where[1] + 5 }); await sleep(350);
  const finger = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: where[0] + x, y: where[1] + y }] });
  await finger("touchStart", where[2] / 2 + 20, where[3] / 2 + 20);
  const touched = await answers(1);
  await finger("touchEnd");
  ok(touched === 1 && (await answers(0)) === 0, "a point answers a finger near it, and rests again after it (" + touched + ")");
  await finger("touchStart", where[2] / 2 + 20, where[3] / 2 + 20); await finger("touchEnd"); await sleep(500);
  await finger("touchStart", where[2] / 2 + 20, where[3] / 2 + 20); await sleep(1300);
  ok((await answers(1)) === 1, "a second touch soon after the first is answered as long as it lasts");
  await finger("touchEnd"); await answers(0);
  await finger("touchStart", 8, 8); await sleep(350);
  ok((await answer()) === 0, "a finger elsewhere is answered by none");
  await finger("touchEnd");

  // a point's light by the distance from it, in its own radii: as strong as in the picture it is taken from, and gone at 3.4 of them
  await mount(scene([{ type: "points", pos: [0, 0, 0], color: "#ffffff", size: 100, glow: 1 }], { background: "#000000", ink: "#ffffff", alive: false }));
  const halo = await ev(`(() => { const [w, h, p] = ${PIXELS}, s = 13 * devicePixelRatio; return [1.5, 2, 2.5, 3, 3.6].map((r) => p[4 * ((h >> 1) * w + Math.round(w / 2 + r * s)) + 1] / 255); })()`);
  ok(halo.every((v, i) => Math.abs(v - [0.319, 0.235, 0.151, 0.067, 0][i]) < 0.02), `a point's light falls off evenly to nothing (${halo.map((v) => v.toFixed(3))})`);

  // a pearl sits whole on its curve, however the curve runs through it, and what is in front of it hides it
  for (const projection of ["perspective", "orthographic"]) {
    const pearl = { type: "points", pos: [0, 0, 0], color: "#ffd9a0", size: 100, glow: 1 }, seen = async (...others) => {
      await mount(scene([...others, pearl], { projection, background: "#000000", ink: "#ffffff", alive: false }));
      return ev(`(() => { const [w, h, p] = ${PIXELS}, n = [0, 0, 0]; for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 64) { const i = 4 * (((h >> 1) + y) * w + (w >> 1) + x); n[p[i + 1] > p[i] + 30 ? 1 : p[i + 2] > p[i] + 30 ? 2 : 0]++; } return n; })()`);
    };
    const [bead, green] = await seen({ type: "lines", pos: [0, -1, 0, 0, 1, 0], color: "#00ff40", width: 3 }), [left, ...over] = await seen(ball(0.5));
    ok(bead > 150 && green === 0, `${projection}: a curve through a pearl doesn't cross it (${green} of ${bead + green} pixels)`);
    ok(over[0] + over[1] > 150 && left === 0, `${projection}: a pearl inside a ball is hidden by it (${left} pixels of it seen)`);
  }

  // …and one just behind a surface leaves no more light on it than at its own rim
  {
    const pearl = (z) => scene([{ type: "points", pos: [0, 0, 0], color: "#ff0000", size: 100, glow: 1 }, { type: "mesh", pos: [-1.2, -1.2, z, 1.2, -1.2, z, 0, 1.2, z], idx: [0, 1, 2], color: "#00ff40", lit: false }], { projection: "orthographic", elevation: 89, azimuth: -90, background: "#000000", ink: "#ffffff", alive: false });
    await mount(pearl(1));
    const unit = await ev(`c.height / 2 / (5.2 / c.sagebrush.view.zoom * Math.tan(Math.PI / 12)) * 0.8`); // (pixels to a unit of the plot)
    await mount(pearl(1.5 * 12 / unit));
    const [r, g] = await ev(`(() => { const [w, h, p] = ${PIXELS}, i = 4 * ((h >> 1) * w + (w >> 1)); return [p[i], p[i + 1]]; })()`);
    ok(g === 255 && r < 115, `a pearl just behind a surface: hidden, and little light over it (${r} of 255)`);
  }

  // what the light costs is bounded: many pieces have a narrower one, a slow device too
  const [few, many, most, fast, slowly, least] = await ev(`(() => {
    const G = SagebrushGlow3d, run = (gap, n) => { const p = G.pace(); let part = 1; for (let i = 0; i < n; i++) part = p(1000 + gap * i); return part; };
    const w = G.bounded(1e8, 3e7, 800, 600);
    return [G.bounded(1e5, 1e5, 800, 600), w, (1e8 * w * w + 3e7 * w) / (800 * 600), run(16, 300), run(40, 12), run(40, 300)];
  })()`);
  ok(few === 1 && many < 0.3 && Math.abs(most - 8) < 1e-6, `the light draws over 8 pictures at most (${most.toFixed(3)}, ${many.toFixed(3)} of its width)`);
  ok(fast === 1 && slowly < 1 && slowly >= 0.7 && Math.abs(least - 1 / 3) < 1e-9, `and is narrower on a slow device (${slowly}, at the least ${least.toFixed(2)})`);
  const crowd = []; for (let i = 0; i < 20000; i++) crowd.push(Math.sin(i * 1.7) * 1.1, Math.sin(i * 2.9) * 1.1, Math.sin(i * 0.61) * 1.1);
  const lit3 = (glow) => mount(scene([{ type: "points", pos: crowd, color: "#58f0c8", size: 6, glow }], { background: "#070813", ink: "#f6f4ff" }));
  await lit3(1);
  ok((await ev(`(() => { const [w, h, p] = ${PIXELS}; let dark = 0; for (let i = 0; i < p.length; i += 4) if (p[i + 1] < 40) dark++; return dark / (w * h); })()`)) > 0.2, "twenty thousand glowing points are no fog: the ground is still seen between them");

  await mount({ ...lights, alive: false }); await sleep(700);
  ok(!(await ev(`!!${layer}`)) && (await shot()) === moving, "alive: false: the light stands still");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await mount(lights); await sleep(700);
  ok(!(await ev(resting)) && (await shot()) === moving, "with reduced motion too, and the picture is the same");
  {
    // what is see-through glows less, and what can't be seen doesn't glow, also in front of a solid
    const night = { background: "#070813", ink: "#f6f4ff", alive: false }, solid = ball(0.5);
    const with_ = (opacity) => scene([solid, { type: "points", pos: [0, -1, 0], color: "#ffd98f", size: 60, glow: 1, opacity }, { type: "lines", pos: [-1, -1, 0, 1, -1, 0], color: "#58f0c8", width: 1.5, glow: 1, opacity }], night);
    await mount(scene([solid], night)); const none = await shot();
    await mount(with_(0)); const unseen = await shot();
    const lightOf = async (o) => { await mount(with_(o)); return ev(`(() => { const [w, h, p] = ${PIXELS}; let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1]; return s; })()`); };
    const [half, whole] = [await lightOf(0.3), await lightOf(1)];
    ok(unseen === none && half < whole, "with opacity=0 a point and a line leave no light: " + JSON.stringify([unseen === none, half, whole]));
  }
  await mount(scene([{ type: "lines", pos: [-1, -1, 0, 1, 1, 0], color: "#000000", width: 1.5 }]));
  ok(!(await ev(`!!${layer} || g.getContextAttributes().premultipliedAlpha || g.getContextAttributes().stencil`)), "a plot without solids or light has nothing of all this");
  ok(!said.length, "no complaint in the console" + (said.length ? ": " + said.join(" ") : ""));
} catch (e) { ok(false, String(e)); }
ws.close(); chrome.kill(); await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(process.exitCode ?? 0);
