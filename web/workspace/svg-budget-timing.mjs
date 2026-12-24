// The SVG preview budget's timing table (web/workspace/svg-budget.ts): for each probe shape, the largest file the
// budget still previews (a binary search on its repeat count), and its draw time as an <img> in headless Chrome, from
// its Blob URL to two frames after it is in the page, at 800 x 600, the median of 5.  Not a test: run it on an idle
// machine (a loaded one gives times 1.5 to 2.5 times larger) when the budget or its weights change.
//   bun web/workspace/svg-budget-timing.mjs [path to chrome]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { svgPreviewWhy } from "./svg-budget.ts";

const chromePath = process.argv[2] ?? process.env.CHROME ?? "google-chrome";
const port = 9300 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), "svgt-"));
const chrome = spawn(chromePath, ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--window-size=1000,800", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (Chrome and its profile are this run's own: let go of however the run ends; every wait bounded)
let ws;
const cleanup = () => { try { ws?.close(); } catch {} chrome.kill(); rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); };
process.on("SIGINT", () => { cleanup(); process.exit(130); });
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what}: no answer in ${ms} ms`)), ms))]);
try {
let targets;
for (let i = 0; i < 100 && !targets; i++) { try { targets = await (await within(fetch(`http://127.0.0.1:${port}/json`), 2000, "devtools")).json(); } catch { await sleep(100); } }
if (!targets) throw new Error("Chrome's devtools didn't answer");
ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await within(new Promise((r) => (ws.onopen = r)), 10000, "devtools socket");
let n = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result); waiting.delete(m.id); } };
const send = (method, params = {}) => within(new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); }), 120000, method);
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;

const H = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="800" height="600">';
const P = (i) => `x="${(i * 37) % 790}" y="${(i * 53) % 590}"`;
const shapes = {
  "small markers (<use>)": (k) => H + '<defs><path id="m" d="M 0 1 C 0.3 1 0.5 0.9 0.7 0.7 C 0.9 0.5 1 0.3 1 0 z"/></defs><g>' + Array.from({ length: k }, (_, i) => `<use href="#m" ${P(i)}/>`).join("") + "</g></svg>",
  "full-size translucent rects": (k) => H + '<defs><rect id="r" width="800" height="600" fill="red" opacity="0.5"/></defs>' + '<use href="#r"/>'.repeat(k) + "</svg>",
  "thick translucent strokes": (k) => H + '<defs><circle id="c" cx="400" cy="300" r="450" stroke="blue" stroke-width="900" fill="none" opacity="0.3"/></defs>' + '<use href="#c"/>'.repeat(k) + "</svg>",
  "full-size rects, clipped": (k) => H + '<defs><clipPath id="k"><circle cx="400" cy="300" r="290"/></clipPath></defs>' + '<rect width="800" height="600" fill="green" opacity="0.4" clip-path="url(#k)"/>'.repeat(k) + "</svg>",
  "full-size rects, pattern fill": (k) => H + '<defs><pattern id="p" width="7" height="7" patternUnits="userSpaceOnUse"><rect width="3" height="3"/><circle cx="5" cy="5" r="2"/></pattern></defs>' + '<rect width="800" height="600" fill="url(#p)" opacity="0.5"/>'.repeat(k) + "</svg>",
  "full-size rects, gradient fill": (k) => H + '<defs><radialGradient id="g"><stop offset="0" stop-color="red"/><stop offset=".5" stop-color="blue" stop-opacity=".5"/><stop offset="1" stop-color="green"/></radialGradient></defs>' + '<rect width="800" height="600" fill="url(#g)" opacity="0.5"/>'.repeat(k) + "</svg>",
  "full-size rects, masked": (k) => H + '<defs><mask id="q"><rect width="800" height="600" fill="white"/><circle cx="400" cy="300" r="200"/></mask></defs>' + '<rect width="800" height="600" fill="teal" opacity="0.5" mask="url(#q)"/>'.repeat(k) + "</svg>",
  "large text": (k) => H + Array.from({ length: k }, (_, i) => `<text ${P(i)} font-size="120" opacity="0.3">Wg</text>`).join("") + "</svg>",
};
const enc = (s) => new TextEncoder().encode(s);
const time = async (svg) => ev(`(async () => {
  const url = URL.createObjectURL(new Blob([${JSON.stringify(svg)}], { type: "image/svg+xml" }));
  const img = new Image(); img.style.cssText = "position:fixed;left:0;top:0;width:800px;height:600px";
  const t = performance.now(); img.src = url; document.body.append(img);
  try { await img.decode(); } catch {}
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const ms = performance.now() - t; img.remove(); URL.revokeObjectURL(url); return Math.round(ms);
})()`);
await send("Runtime.enable");
for (const [name, gen] of Object.entries(shapes)) {
  let lo = 1, hi = 100000;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (svgPreviewWhy(enc(gen(mid))) === null) lo = mid; else hi = mid - 1; }
  const svg = gen(lo), ms = [];
  for (let k = 0; k < 5; k++) ms.push(await time(svg));
  ms.sort((a, b) => a - b);
  console.log(`| ${name} | ${lo} | ${(Buffer.byteLength(svg) / 1024) | 0} KB | ${ms[2]} ms | ${svgPreviewWhy(enc(gen(lo + 1)))} |`);
}
// (the real plots kept as fixtures)
for (const f of ["matplotlib-line-markers.svg", "sage-plot.svg"]) {
  const b = readFileSync(new URL(`./fixtures/svg/${f}`, import.meta.url)), ms = [];
  for (let k = 0; k < 5; k++) ms.push(await time(b.toString("utf8")));
  ms.sort((a, b) => a - b);
  console.log(`| ${f} | ${(b.length / 1024) | 0} KB | ${ms[2]} ms | ${svgPreviewWhy(new Uint8Array(b)) ?? "previewed"} |`);
}
} finally {
  cleanup();
}
process.exit(0);
