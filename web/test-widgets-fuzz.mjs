// ci: web-browser/notebook order=33
// The widget renderer (web/notebook/notebook.js renderInteract, control, updateInteract) given malformed and hostile
// widget descriptions, as a kernel (lib/ipywidgets, lib/_interact.py) or a notebook crafted to misuse it could send:
// every field of every kind of control given wrong types, out-of-range numbers, huge strings and lists, odd names
// (__proto__, constructor, quotes, markup) and markup or script in every string. Then redraws of its controls, and
// the page's own events on what was drawn. After each case:
//   1. nothing ran: a canary any payload would set (an onerror, a <script>, a javascript: URL, an SVG onload, a
//      srcdoc) stays unset;
//   2. what was drawn has no script, frame, object or embed element, no on* attribute, and no URL but data: pictures,
//      sounds and videos, blob:, a same-page #, or a link's http(s) (sanitized HTML's own);
//   3. nothing throws: not interact() or a redraw (a control that can't be drawn says so in its place), and no
//      uncaught exception or rejection reaches the page;
//   4. no case holds the page for more than 10 s (its drawing, redrawing and events, timed in the page; a bound for a
//      hang or a blow-up, not for a slow machine), the page answers within 10 s after it, and one case draws at most
//      200,000 nodes;
//   5. its interacts are forgotten with their box (the registry doesn't grow).
// Before those cases, every slider, range, progress bar and Play whose ends, step and value are each an ordinary or an
// extreme number (the largest and smallest floats, a step of 0 or less, none at all): each is drawn, read and played
// at once, the same way, and every value it gives is a number within its ends.
// A seeded generator: SB_FUZZ_SEED (default 20261213) and SB_FUZZ_N (default 400) cases; a failure prints the seed,
// the case's index and its description, so it reproduces.  Serve web/dist first:
//   bun web/build.ts && (cd web/dist && python3 ../serve.py 8765) &
//   node web/test-widgets-fuzz.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "./test-port.mjs";
const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const SEED = Number(process.env.SB_FUZZ_SEED) || 20261213;
const N = Number(process.env.SB_FUZZ_N) || 400;
let port = Number(process.env.CDP_PORT) || 0;
const profile = mkdtempSync(join(tmpdir(), "sb-wfuzz-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, "--window-size=1000,700", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
if (!port) port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) process.exitCode = 1; };
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression, ms = 0) => {
  const p = send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  const r = await (ms ? Promise.race([p, sleep(ms).then(() => ({ timedOut: true }))]) : p);
  if (r.timedOut) return { timedOut: true };
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result?.value;
};
const until = async (expr, ms = 120000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(100); } throw new Error("timeout: " + expr); };

// ---- in the page: the generator, one case, and the checks (sent as source; nothing here runs in node)
function harness(seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const int = (n) => Math.floor(rnd() * n);
  const lazy = (fs) => pick(fs)(); // (each choice made lazily: pick() of thunks)
  const CANARY = "window.__sbFuzzRan=1";
  const hostile = [
    `<img src=x onerror="${CANARY}">`, `<script>${CANARY}</script>`, `javascript:${CANARY}`, `"><svg onload="${CANARY}">`,
    `<iframe srcdoc="<script>parent.${CANARY.slice(7)}</script>"></iframe>`, `<a href="javascript:${CANARY}">x</a>`,
    `<object data="javascript:${CANARY}"></object>`, `<embed src="javascript:${CANARY}">`, `<style>*{background:url(javascript:${CANARY})}</style>`,
    `<math><mtext><img src=x onerror="${CANARY}"></mtext></math>`, `<form action="javascript:${CANARY}"><button>b</button></form>`,
    `data:text/html,<script>${CANARY}</script>`, `<details open ontoggle="${CANARY}">`, `<b>bold</b><i>it</i>`, `$x^2$`, "{{constructor}}",
  ];
  const names = ["__proto__", "constructor", "toString", "hasOwnProperty", "", "a", "x y", `"'><b>`, "0", "-1", "_w0", "\u0000", "é", "a".repeat(300)];
  const kinds = ["text", "slider", "range", "selector", "multi", "checkbox", "color", "tags", "date", "time", "datetime", "upload", "media", "progress", "html", "valid", "play", "button", "toggle", "input", "nonsense", "", null, 7];
  const str = () => lazy([() => pick(hostile), () => pick(names), () => "x".repeat(pick([0, 1, 1000, 20000])), () => String(rnd()), () => pick(["#1f77b4", "2026-12-13", "12:30", "2026-12-13T12:30", "red"])]);
  const num = () => pick([0, 1, -1, 2.5, NaN, Infinity, -Infinity, 1e308, -1e308, 2 ** 53, Number.MAX_VALUE, Number.MIN_VALUE, int(100), "5", "abc", null, true]);
  const nested = (d) => { if (d <= 0) return str(); const inner = nested(d - 1), w = int(3); return w === 0 ? [inner] : w === 1 ? { a: inner } : inner; };
  const any = () => lazy([str, num, () => null, () => undefined, () => [], () => ({}), () => [str(), num()], () => ({ __proto__: { polluted: 1 }, x: 1 }), () => nested(int(50)), () => Array.from({ length: pick([0, 3, 100]) }, str)]);
  const list = () => lazy([() => Array.from({ length: pick([0, 1, 3, 50, 500, 5000]) }, () => lazy([str, num, () => [str(), num()]])), any]);
  const fields = {
    name: () => pick(names), label: () => lazy([str, any]), kind: () => pick(kinds), value: () => lazy([any, list, num, str]),
    min: num, max: num, step: () => lazy([num, () => "any"]), base: num, options: list, labels: list, titles: list, rows: num,
    password: () => pick([true, false, "yes", 1]), placeholder: str, tooltip: str, format: () => lazy([() => pick(["png", "svg+xml", "mp4", "mp3", "html"]), str]),
    width: () => lazy([num, str]), height: () => lazy([num, str]), buttons: () => pick([true, false, 1]), radio: () => pick([true, false]),
    multiple: () => pick([true, false]), accept: str, allowed: list, ints: () => pick([true, false]), dups: () => pick([true, false]),
    ensure: () => pick([true, false]), readout: () => lazy([() => true, () => false, str]), vertical: () => pick([true, false]), interval: num,
    repeat: () => pick([true, false]), show_repeat: () => pick([true, false]), bar_style: str, button_style: str, color: str, tz: str,
    autoplay: () => pick([true, false]), loop: () => pick([true, false]), count: num, text: str, readonly: () => pick([true, false]),
  };
  // (a control as lib/ipywidgets and lib/_interact.py describe it, then up to 3 of its fields, and sometimes any other
  // field, made wrong; strings often markup or script: so most cases reach every control's drawing, not just the first
  // check that refuses garbage)
  const TEMPLATES = [
    () => ({ kind: "slider", min: 0, max: 10, step: 1, value: 5, readout: true }),
    () => ({ kind: "range", min: 0, max: 10, step: 1, value: [2, 5] }),
    () => ({ kind: "selector", options: ["a", "b", "c"], value: 0, buttons: pick([true, false]), radio: pick([true, false]), rows: pick([null, 3]) }),
    () => ({ kind: "multi", options: ["a", "b", "c"], value: [0, 2], rows: 3 }),
    () => ({ kind: "checkbox", value: true }), () => ({ kind: "toggle", value: false, button_style: "" }),
    () => ({ kind: "color", value: "#ff0000" }),
    () => ({ kind: "text", value: "x", password: pick([true, false]), rows: pick([null, 3]), placeholder: "p", options: pick([null, ["red", "green"]]), ensure: pick([true, false]) }),
    () => ({ kind: "input", value: "1" }),
    () => ({ kind: "tags", type: pick(["str", "int", "float", "color"]), value: ["a"], allowed: [], dups: false }),
    () => ({ kind: "date", type: pick(["date", "time", "datetime", "naive"]), value: "2026-12-13", min: null, max: null, step: 1 }),
    () => ({ kind: "upload", value: [], accept: "", multiple: false }),
    () => ({ kind: "media", value: "data:image/png;base64,iVBORw0KGgo=", format: pick(["png", "svg+xml", "mp4", "mp3", "webm"]), width: 20, height: "", autoplay: false, loop: false }),
    () => ({ kind: "html", value: "<b>bold</b> and $x^2$", math: pick([true, false]) }),
    () => ({ kind: "progress", value: 3, min: 0, max: 10, bar_style: "", color: "", vertical: false }),
    () => ({ kind: "valid", value: true, readout: "ok" }),
    () => ({ kind: "play", value: 0, min: 0, max: 5, step: 1, interval: 100, repeat: false, show_repeat: true }),
    () => ({ kind: "button", value: 0, text: "Go", tooltip: "t", button_style: "" }),
    () => ({ kind: "text", value: "" }),
  ];
  const control = () => {
    const c = { ...pick(TEMPLATES)(), name: pick(names) + int(1000), label: rnd() < 0.5 ? pick(hostile) : "lbl" };
    const keys = Object.keys(c);
    for (let m = int(4); m > 0; m--) {
      const f = rnd() < 0.7 ? pick(keys) : pick(Object.keys(fields));
      c[f] = rnd() < 0.5 && typeof c[f] === "string" ? pick(hostile) : (fields[f] ?? any)();
    }
    if (rnd() < 0.03) c.kind = pick(kinds);
    if (rnd() < 0.05) Object.defineProperty(c, "__proto__", { value: { kind: "html", value: hostile[0] }, enumerable: true });
    return c;
  };
  // (a tree of at most `budget` boxes, as deep as `d`: deep and wide both, never exponential)
  const layout = (d, ctls, budget = { n: 300 }) => (d <= 0 || budget.n-- <= 0 || rnd() < 0.3 ? pick(ctls.map((c) => c?.name).concat([str()])) : { box: pick(["vbox", "hbox", "grid", "tab", "accordion", "stack", str(), null]), children: Array.from({ length: int(5) }, () => layout(d - 1, ctls, budget)), cols: num(), titles: list(), ctl: pick(ctls.map((c) => c?.name).concat([null])) });
  const spec = (id) => {
    const controls = rnd() < 0.9 ? Array.from({ length: 1 + int(6) }, control) : lazy([() => [], any]);
    const sp = { id: pick([id, id, id, str(), null, -1]), name: pick([str(), any()]), controls };
    if (rnd() < 0.3 && Array.isArray(controls)) sp.layout = layout(pick([1, 3, 60]), controls);
    return sp;
  };
  // (what the renderer may draw: data: pictures, sounds and videos; blob:; a same-page #; a link's http(s), as the page's
  // sanitizer keeps it in HTML (web/notebook/safe-html))
  const urlOk = (attr, v, el) => /^(data:(image|audio|video)\/|blob:|#)/i.test(v) || (attr === "href" && el.tagName === "A" && /^https?:\/\//i.test(v)) || v === "";
  const URL_ATTRS = ["href", "src", "srcset", "xlink:href", "action", "formaction", "data", "poster", "background", "srcdoc"];
  function check(box) {
    const bad = [];
    for (const el of box.querySelectorAll("script, iframe, frame, object, embed, base, meta, link")) bad.push("element " + el.tagName);
    let nodes = 0;
    for (const el of box.querySelectorAll("*")) {
      nodes++;
      for (const a of el.attributes) {
        const name = a.name.toLowerCase();
        if (name.startsWith("on")) bad.push(`attribute ${name} on ${el.tagName}`);
        if (URL_ATTRS.includes(name) && !urlOk(name, a.value.trim(), el)) bad.push(`${name}=${a.value.slice(0, 80)} on ${el.tagName}`);
        if (name === "style" && /javascript:|url\(\s*['"]?\s*(?!data:image|#)/i.test(a.value)) bad.push(`style ${a.value.slice(0, 80)}`);
      }
    }
    for (const el of box.querySelectorAll("style")) if (/javascript:|url\(\s*['"]?\s*(?!data:image|#)/i.test(el.textContent)) bad.push("style element " + el.textContent.slice(0, 80));
    return { bad, nodes };
  }
  const MAX = Number.MAX_VALUE, TINY = Number.MIN_VALUE;
  // (one kind over every pair of ends and every step; what went wrong, in words)
  const sweepKind = async (kind) => {
    const bad = [], ends = [-MAX, -1e308, -1, 0, TINY, 1, 1e308, MAX], steps = ["any", 0, -1, NaN, null, TINY, 0.1, 1, 1e300, MAX, Infinity];
    let drawn = 0;
    for (const min of ends) for (const max of ends) for (const step of steps) for (const extra of kind === "slider" ? [{}, { ints: true }, { base: 10 }] : [{}]) {
      if (max < min) continue;
      const box = document.body.appendChild(document.createElement("div"));
      box.className = "sbnb";
      const value = kind === "range" ? [min, max] : min, what = `${kind} ${min}..${max} step ${step} ${JSON.stringify(extra)}`;
      sagebrush.notebook.output.interact(box, { id: 800000 + drawn++, name: "f", controls: [{ kind, name: "x", label: "x", min, max, step, value, interval: 10, ...extra }] }, false);
      const key = box.querySelector(".interact")?.dataset.key, it = sagebrush.notebook.interacts.get(key);
      if (!it) bad.push("not drawn: " + what);
      else {
        it.busy = true; // (nothing sent to the interpreter)
        const see = (did) => { for (const v of [it.values.x].flat()) if (kind !== "progress" && !(typeof v === "number" && v >= min && v <= max)) bad.push(`${did} gave ${v}: ${what}`); };
        for (const b of box.querySelectorAll("button.play")) { b.click(); see("play"); b.click(); }
        const track = box.querySelector(".range2");
        // (a press at a fifth of the track: near a fifth of the way, whatever the ends)
        if (track && max > min) {
          const r = track.getBoundingClientRect();
          track.setPointerCapture = () => {};
          track.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: r.left + r.width / 5, clientY: r.top + 2 }));
          track.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: r.left + r.width / 5 }));
          see("a press");
          if (max === MAX && min === -MAX && step === "any" && !(it.values.x[0] / MAX > -0.8 && it.values.x[0] / MAX < -0.4 && it.values.x[1] === MAX)) bad.push(`a press at a fifth gave ${it.values.x}: ${what}`);
        }
        if (/NaN|Infinity/.test(box.querySelector(".fill")?.getAttribute("style") ?? "")) bad.push("its bar: " + what);
      }
      sagebrush.notebook.output.forget(box);
      box.remove();
    }
    return { drawn, bad: bad.length, first: bad.slice(0, 6) };
  };
  const EVENTS = ["input", "change", "click", "keydown", "focus", "blur", "pointerdown"];
  return {
    sweepKind,
    // one case: drawn as a local or remote kernel's, redrawn, poked; then checked, removed, forgotten
    // (the case's description made first and kept, so that a case that hangs the page can still be printed)
    prepare(i) {
      this.sp = spec(900000 + i);
      return this.describe(this.sp);
    },
    describe(sp) {
      return JSON.stringify(sp, (_, v) => (typeof v === "string" && v.length > 200 ? v.slice(0, 200) + `…(${v.length})` : Array.isArray(v) && v.length > 20 ? [...v.slice(0, 20), `…(${v.length})`] : typeof v === "number" && !Number.isFinite(v) ? String(v) : v)).slice(0, 3000);
    },
    run() {
      const nb = sagebrush.notebook, k = sagebrush.kernel;
      const sp = this.sp, remote = rnd() < 0.5, t0 = performance.now();
      const box = document.body.appendChild(document.createElement("div"));
      box.className = "sbnb"; // (the notebook's own styles)
      let threw = null;
      try { nb.output.interact(box, sp, remote); } catch (e) { threw = String(e?.message ?? e).slice(0, 120); }
      const key = box.querySelector(".interact")?.dataset.key;
      const it = key ? nb.interacts.get(key) : null;
      if (it) it.busy = true; // (the page's events stay on the page: changes wait, never sent to the interpreter)
      for (let u = 0; u < int(4); u++) {
        const ctls = Array.isArray(sp.controls) ? sp.controls : [];
        const controls = {};
        for (let j = 0; j < 1 + int(3); j++) { const c = control(); controls[pick(ctls)?.name ?? c.name] = rnd() < 0.2 ? any() : c; }
        try { k.interactUpdate?.(rnd() < 0.1 ? any() : { id: sp.id, controls }); } catch (e) { threw ??= "update: " + String(e?.message ?? e).slice(0, 120); }
      }
      const els = [...box.querySelectorAll("input, select, textarea, button, [tabindex]")];
      for (let e = 0; e < Math.min(20, els.length * 2); e++) {
        const el = pick(els);
        try {
          if ("value" in el && el.type !== "file" && rnd() < 0.7) el.value = String(pick([str(), num(), ""]));
          const type = pick(EVENTS);
          el.dispatchEvent(type === "keydown" ? new KeyboardEvent("keydown", { key: pick(["Enter", ",", "Backspace", "a", "ArrowUp"]), bubbles: true }) : new Event(type, { bubbles: true }));
        } catch (err) { threw ??= "event: " + String(err?.message ?? err).slice(0, 120); }
      }
      const ms = performance.now() - t0; // (how long the page was held: drawing, redrawing and the events)
      const r = check(box);
      nb.output.forget(box);
      box.remove();
      return { ...r, threw, ms };
    },
  };
}

try {
  await send("Page.navigate", { url: base });
  await until("window.sagebrush && document.querySelector('#status').textContent.startsWith('ready')");
  // (an uncaught error or rejection anywhere on the page is recorded)
  await ev(`(() => { window.__sbFuzzRan = 0; window.__sbFuzzErrors = []; addEventListener("error", (e) => __sbFuzzErrors.push(String(e.message ?? e.error ?? e.type).slice(0, 200)), true); addEventListener("unhandledrejection", (e) => __sbFuzzErrors.push("rejection: " + String(e.reason?.message ?? e.reason).slice(0, 200))); window.__sbFuzz = (${harness.toString()})(${SEED}); return true; })()`);
  const before = await ev("sagebrush.notebook.interacts.size");
  for (const kind of ["slider", "range", "progress", "play"]) {
    const r = await ev(`__sbFuzz.sweepKind(${JSON.stringify(kind)})`, 60000);
    ok(r && !r.timedOut && r.drawn > 300 && r.bad === 0, `every ${kind} with ordinary and extreme ends and steps drawn and used, its values numbers within its ends: ${r?.timedOut ? "it hung the page" : JSON.stringify(r)}`);
    if (r?.timedOut) throw new Error("the page hangs");
  }
  console.log(`seed ${SEED}, ${N} cases`);
  let maxNodes = 0, maxMs = 0, failures = 0;
  for (let i = 0; i < N && failures < 5; i++) {
    if (process.env.SB_FUZZ_TRACE) console.error(`case ${i}`);
    const desc = await ev(`__sbFuzz.prepare(${i})`, 30000);
    if (desc?.timedOut) { ok(false, `case ${i} (seed ${SEED}): making its description hung the generator`); failures++; break; }
    const r = await ev("__sbFuzz.run()", 30000);
    if (r?.timedOut) { ok(false, `case ${i} (seed ${SEED}) hung the page\n  spec: ${desc}`); failures++; break; }
    if (i % 50 === 49) console.log(`     ${i + 1} cases`);
    maxNodes = Math.max(maxNodes, r.nodes); maxMs = Math.max(maxMs, r.ms);
    // (the page busy after the case (a timer it left spinning): the same as a hang)
    const alive = await ev("1", 10000);
    if (alive?.timedOut) { ok(false, `case ${i} (seed ${SEED}) left the page busy: it didn't answer within 10 s\n  spec: ${desc}`); failures++; break; }
    const errors = await ev("__sbFuzzErrors.splice(0)");
    const ran = await ev("window.__sbFuzzRan");
    const problems = [...r.bad, ...(ran ? ["a payload ran"] : []), ...(r.threw ? ["threw: " + r.threw] : []), ...errors.map((e) => "uncaught: " + e), ...(r.nodes > 200000 ? [`${r.nodes} nodes`] : []), ...(r.ms > 10000 ? [`it held the page for ${Math.round(r.ms)} ms`] : [])];
    if (problems.length) { failures++; ok(false, `case ${i} (seed ${SEED}): ${problems.slice(0, 5).join("; ")}\n  spec: ${desc}`); }
  }
  const after = await ev("sagebrush.notebook.interacts.size");
  ok(failures === 0, `${N} malformed and hostile descriptions drawn, redrawn and poked: nothing ran, nothing unsafe drawn, nothing thrown or uncaught, the page answering within 10 s (seed ${SEED}; at most ${maxNodes} nodes and ${Math.round(maxMs)} ms in one case)`);
  ok(after === before, `their interacts are forgotten with their boxes: ${before} before, ${after} after`);
} finally {
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
}
