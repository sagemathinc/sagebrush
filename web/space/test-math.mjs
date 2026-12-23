// ci: web-browser/space order=82 chrome
// After bun web/build.ts run node web/space/test-math.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8700 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-math-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1024,720", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0, paused = false;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Fetch.requestPaused") paused = true;
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1360, height: 800, deviceScaleFactor: 1, mobile: false });
await send("Page.enable");
setTimeout(() => process.exit(1), 240000).unref();
async function screenshot(name) {
  if (!process.env.SPACE_MEDIA) return;
  const shot = await send("Page.captureScreenshot");
  writeFileSync(join(process.env.SPACE_MEDIA, name + ".png"), Buffer.from(shot.result.data, "base64"));
}
await send("Page.addScriptToEvaluateOnNewDocument", { source: `
  localStorage.setItem("space3d:quality", "low");
  localStorage.setItem("space3d:folded", "1");
  window.created = window.closedJobs = 0;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args); created++;
      if (window.hold) this.addEventListener("message", e => e.stopImmediatePropagation());
    }
    postMessage(data, ...args) {
      if (window.grids && data.code?.startsWith("plot_points = ")) {
        const n = parseInt(data.code.slice("plot_points = ".length));
        grids.push(n);
        if (window.hold40 && n === 40) return;
      }
      if (typeof data.code === "string" && data.code.startsWith("plot_points = 20")) window.finer = true;
      super.postMessage(data, ...args);
    }
    terminate() { closedJobs++; window.ended = performance.now(); super.terminate(); }
  };
  window.q = s => document.querySelector(s);
  window.click = id => q('[data-c="'+id+'"]').click();
  window.state = () => q(".runstate")?.textContent;
  window.plot = () => space3d.objects[0]?.userData.plot;
  window.mesh = () => plot()?.children[0].children[0];
  window.observe = () => {
    window.first = null; window.blanks = 0; window.overlap = false; window.counts = [];
    const start = performance.now();
    function frame() {
      const m = mesh();
      if (m) {
        if (first == null) first = Math.round(performance.now()-start);
        const n = m.geometry.attributes.position.count;
        if (counts.at(-1) !== n) counts.push(n);
        const draws = plot().parent.children.filter(g => g.isGroup && g.children[0]?.children[0]?.isMesh);
        const opacity = draws.map(g => g.children[0].children[0].material.opacity);
        if (opacity.every(a => !a)) blanks++;
        if (opacity.filter(a => a > 0 && a < 1).length >= 2) overlap = true;
      } else if (first != null) blanks++;
      window.watch = requestAnimationFrame(frame);
    }
    frame();
  };
` });
const url = `http://127.0.0.1:${port}/space/?space=intro.space.json`;
await send("Page.navigate", { url });
await send("Page.bringToFront");
const ready = "window.space3d?.space && space3d.frames > 3";
ok(await until(ready, 30000), "viewer loads", errors);
const space = (node) => ({ format: "sagebrush-space", version: 1, title: "Surfaces", textures: {}, nodes: node ? [node] : [] });
const load = async (node) => ev(`space3d.load(${JSON.stringify(space(node))}, "Surfaces")`);
for (const bad of [{ resolution: 2 }, { resolution: 3.5 }, { budget: -1 }, { mode: "invalid" }, { code: 42 }]) {
  const invalid = space({ kind: "math", id: "m", code: "", ...bad });
  ok(await ev(`space3d.load(${JSON.stringify(invalid)}).then(() => false, () => true)`), "invalid math object refused", bad);
}
await load();
await ev('click("edit"); click("add"); observe(); click("math")');
const example = await ev("space3d.space.nodes[0]");
ok(example?.kind === "math" && /^math-[a-f0-9]{32}$/.test(example.id) && example.mode === "sage" && example.budget === 20 && example.resolution === 40, "Add places a math object", example);
await ev('click("edit"); space3d.select(space3d.space.nodes[0].id); space3d.flyTo(0)');
ok(await until("first != null"), "starter appears", await ev("[first,state(),counts]"));
// Sage 10.10 bounding boxes for the cubic, plane and saddle, before fitting to the space.
const bounds = () => ev(`(() => {
  const g = mesh().geometry;
  g.computeBoundingBox();
  return [g.boundingBox.min.toArray(), g.boundingBox.max.toArray()];
})()`);
ok(JSON.stringify(await bounds()) === "[[-2,-2,-2],[2,2,2]]", "Cayley bounds", await bounds());
await sleep(1100);
await screenshot("coarse");
ok(await until('state() === "40 points" && mesh()?.material.opacity === 1', 30000), "refines to target", await ev("[state(),counts]"));
await ev("cancelAnimationFrame(watch)");
ok(await ev("!blanks && overlap && counts.join() === '757,2595,10963'"), "Cayley grids cross-fade without a blank frame", await ev("[counts,overlap,blanks,first]"));
await screenshot("cayley");
// Start a fresh JS realm. Only the persistent cache can supply the second copy.
await ev('q(".close").click(); click("edit"); click("undo"); click("edit")');
ok(await ev("!space3d.unsaved"), "undo removes the math object");
await send("Page.reload");
await sleep(400);
ok(await until(ready, 30000), "fresh viewer");
const cubic = { id: "m", title: "Cayley cubic", kind: "math", code: example.code, position: [3, 0, 2] };
await load(cubic);
await ev('space3d.select("m")');
ok(await until('state() === "40 points · cached"'), "reload restores finest mesh", await ev("state()"));
await sleep(500);
ok(await ev("created === 0 && mesh().geometry.attributes.position.count === 10963 && plot().parent.position.x === 3"),
  "no worker, same surface in a new position", await ev("[created,closedJobs]"));
const graph = "x,y = var('x y')\nplot3d(x+y, (x,-1,1), (y,-1,1), plot_points=37)";
const slow = { ...cubic, title: "A plane", code: "if plot_points > 10:\n    while True: pass\n" + graph, budget: 5 };
await load(slow);
await ev('space3d.select("m")');
ok(await ev('!plot() && created === 0'), "custom code needs Run");
await ev('window.start = performance.now(); q(".run").click()');
ok(await until('state() === "10 points · refining…"', 5400), "coarse pass finishes before the deliberate stall", await ev("state()"));
await ev("window.beforeStop = space3d.frames");
ok(await until('state() === "stopped at 10 points (budget)"', 6500), "budget reported", await ev("state()"));
const elapsed = await ev("Math.round(ended - start)");
ok(elapsed >= 4900 && elapsed < 6500 && await ev("closedJobs === 1 && created === 1 && space3d.frames > beforeStop && mesh().geometry.attributes.position.count === 121"),
  "one deadline terminates the worker, retains the plane and keeps rendering", elapsed);
await screenshot("budget");
await load({ ...slow, budget: 500 });
await ev('space3d.select("m")');
ok(await until('state() === "10 points · cached" && q(".hint").parentElement.textContent.includes("60 s budget")'), "partial cache and site budget ceiling", await ev("state()"));
await ev('window.finer = false; q(".run").click()');
ok(await until('finer && state() === "10 points · refining…" && created === 2'), "explicit Run starts another worker");
await sleep(500);
await load(cubic);
ok(await until("closedJobs === 2 && mesh()?.geometry.attributes.position.count === 10963"), "leaving closes the worker and drops late results");

for (const change of [{ resolution: 39 }, { mode: "python" }]) {
  await load({ ...slow, ...change });
  await sleep(200);
  ok(await ev("!plot() && created === 2"), "grid and mode participate in the key", change);
}
// Even an interrupt before the first pass has a deadline and leaves room for the next run.
await load({ ...cubic, budget: 0.1, code: "while True: pass" });
await ev('space3d.select("m"); q(".run").click()');
ok(await until('state() === "stopped at 0 points (budget)" && !plot() && closedJobs === created', 3000), "startup is inside the budget");
await ev("window.initial = created");
await load({ ...cubic, resolution: 12, code: graph });
await ev('space3d.select("m"); q(".run").click()');
ok(await until('state() === "12 points"'), "non-doubling target", await ev("state()"));
ok(JSON.stringify(await bounds()) === "[[-1,-1,-2],[1,1,2]]" && await ev("mesh().geometry.attributes.position.count === 169"),
  "plot3d(x+y) on the requested grid", await bounds());
const saddle = "x,y = var('x y')\nparametric_plot3d((x,y,x*y), (x,-1,1), (y,-1,1), color='purple')";
await ev(`window.ta = q(".code-edit textarea"); ta.value = ${JSON.stringify(saddle)}; ta.dispatchEvent(new Event("input"))`);
ok(await ev('state().includes("Earlier surface") && !!plot()'), "editing marks the old surface stale");
await ev('q(".run").click()');
ok(await until('state() === "12 points" && mesh()?.material.opacity === 1 && !mesh().material.transparent && created === initial + 2 && closedJobs === created'), "edit and rerun", await ev("[state(),created,closedJobs]"));
ok(JSON.stringify(await bounds()) === "[[-1,-1,-1],[1,1,1]]" && await ev("space3d.unsaved"), "parametric saddle and edit history", await bounds());
await screenshot("saddle");
await ev('q(".close").click(); click("edit"); click("undo"); click("edit")');
ok(await until('mesh()?.geometry.attributes.position.count === 169 && !space3d.unsaved && created === initial + 2'),
  "undo reuses the previous mesh");
const py = { ...cubic, mode: "python", resolution: 7, code: "plot3d(lambda x,y: x+y, (-1,1), (-1,1))" };
await load(py);
await ev('space3d.select("m"); q(".run").click()');
ok(await until('state() === "7 points" && mesh()?.geometry.attributes.position.count === 64'), "Python callable below the starter resolution", await ev("state()"));
ok(JSON.stringify(await bounds()) === "[[-1,-1,-2],[1,1,2]]", "Python plane bounds", await bounds());

// A larger persistent mesh survives an actual reload and a full edit cache.
const genus = { ...cubic, title: "Genus 2", resolution: 60,
  code: "x,y,z = var('x y z')\nimplicit_plot3d(((x-1)^2+y^2-.36)*((x+1)^2+y^2-.36)*(x^2+y^2-3.24)+12*z^2 == 0, (x,-2,2), (y,-2,2), (z,-2,2))" };
await load(genus);
await ev('space3d.select("m"); space3d.flyTo(0); click("runall")');
ok(await until('state() === "60 points" && mesh()?.material.opacity === 1', 30000), "Run all reaches 60 points", await ev("state()"));
await screenshot("genus");
await ev("window.oldPage = true");
await send("Page.reload");
ok(await until("!window.oldPage && " + ready, 30000), "fresh viewer for genus 2");
await ev(`window.entries = () => Object.keys(localStorage).filter(k => k.startsWith("space3d:edit:"));
  window.kept = entries().find(k => JSON.parse(localStorage[k]).points === 60);
  for (const k of entries()) if (k !== kept) localStorage.removeItem(k);
  if (kept) localStorage[kept] = JSON.stringify({...JSON.parse(localStorage[kept]), at: 0});
  for (let i = 1; i < 200; i++) localStorage["space3d:edit:test:" + i] = JSON.stringify({at: i});`);
await load(genus);
await ev('space3d.select("m")');
ok(await until('state() === "60 points · cached" && mesh()?.geometry.attributes.position.count === 29046 && created === 0'),
  "genus 2 reopens without a worker", await ev("[state(),created]"));
await load({ ...cubic, resolution: 10 });
ok(await until('!!plot() && entries().length === 200 && !!localStorage[kept] && !localStorage["space3d:edit:test:1"]'),
  "touching a mesh protects it from eviction");

// Hold the real module request in a fresh realm. All three cancellations must
// finish before the download is released, including the Run all loop on delete.
await ev("localStorage.clear(); window.oldPage = true");
await send("Page.addScriptToEvaluateOnNewDocument", { source: 'Object.defineProperty(navigator, "xr", { value: { isSessionSupported: async () => true } })' });
await send("Page.reload");
ok(await until("!window.oldPage && space3d.xr.open && " + ready, 30000), "fresh viewer with headset panel");
// (the page's cache off first: the test server sends no Cache-Control, so about an hour after a build Chrome would
//  serve the module from its heuristic cache and the request would never be paused)
await send("Network.enable");
await send("Network.setCacheDisabled", { cacheDisabled: true });
await send("Fetch.enable", { patterns: [{ urlPattern: "*/sagebrush-notebook.js" }] });
await ev("window.confirm = () => true");
const addNote = 'q(".close").click(); click("edit"); click("add"); click("note"); click("edit"); space3d.select(space3d.space.nodes[0].id)';
const stall = { ...py, resolution: 20, budget: 5, code: "if plot_points > 10:\n    while True: pass\n" + py.code };
for (const phase of ["download", "worker startup", "pass"]) {
  for (const action of ["Stop", "delete", "language"]) {
    const during = phase === "pass", hold = phase === "worker startup";
    await load(stall);
    await ev(`space3d.select("m"); window.finer = false; window.hold = ${hold}; window.before = created;
      ${action === "delete" ? 'click("runall")' : 'q(".run").click()'}`);
    if (phase === "download") {
      for (let i = 0; !paused && i < 100; i++) await sleep(20);
      ok(paused && await ev('state() === "Starting…" && !created'), action + " during module download");
    } else {
      ok(await until(during ? 'finer && state() === "10 points · refining…"' : 'created > before && state() === "Starting…"'),
        action + " during " + phase, await ev("[state(),created,closedJobs]"));
    }
    if (during && action === "Stop") {
      await ev(addNote);
      ok(await ev('state() === "10 points · refining…" && !q(".stop").hidden && closedJobs === before && created === before + 1'),
        "manual refinement survives a redraw and still offers Stop");
    }
    await ev(`window.cancelAt = performance.now(); ` + ({
      Stop: 'q(".stop").click()',
      delete: 'q(".close").click(); click("edit"); var pick = q("[data-c=pick]"); pick.value = "n0"; pick.onchange(); click("delete"); click("edit")',
      language: 'q(".mode").value = "sage"; q(".mode").dispatchEvent(new Event("change"))',
    })[action]);
    const done = action === "delete" ? '!space3d.space.nodes.length && q("[data-c=runall]").textContent === "Run all"'
      : '!q(".run").disabled && q(".stop").hidden && ' + (action === "Stop" ? 'state() === "Stopped"' : 'q(".mode").value === "sage" && state().endsWith("Press Run")');
    ok(await until(`closedJobs === created && ${done}`, 1200), action + " cancels " + phase + " immediately",
      await ev("[state(),created,closedJobs,Math.round(performance.now()-cancelAt)]"));
    if (during && action !== "delete") ok(await ev("mesh()?.geometry.attributes.position.count === 121"), "keeps last completed pass");
  }
  if (phase === "download") {
    await send("Fetch.disable");
    await ev('import("/sagebrush-notebook.js").then(() => true)');
    ok(await ev('created === 0 && !plot() && state() === "Press Run"'), "late module completion cannot restart or overwrite an edit");
  }
}

// The resolution overrides the program's global, including on a cache hit.
const override = { ...py, resolution: 12, code: "plot_points=5\n" + py.code };
for (const cached of [false, true]) {
  await load(override);
  await ev('space3d.select("m"); window.before = created');
  if (!cached) await ev('q(".run").click()');
  const label = cached ? "12 points · cached" : "12 points";
  ok(await until(`state() === "${label}"`) && await ev(`mesh()?.geometry.attributes.position.count === 169 && created === before + ${cached ? 0 : 1}`),
    "global cannot override " + label, await ev("[state(),mesh()?.geometry.attributes.position.count]"));
}

await load();
await ev('window.before = created; click("edit"); click("add"); click("math"); click("edit"); space3d.select(space3d.space.nodes[0].id)');
ok(await until('state() === "10 points · refining…" && created > before'), "starter is refining");
await ev(addNote);
ok(await ev('space3d.space.nodes.length === 2 && closedJobs === before') &&
  await until('state() === "40 points" && mesh()?.geometry.attributes.position.count === 10963 && created === before + 1', 25000),
  "adding a note leaves starter refinement running", await ev("[state(),created,closedJobs,mesh()?.geometry.attributes.position.count]"));

await load({ ...py, resolution: 320, budget: 60 });
await ev('space3d.select("m"); window.start = performance.now(); q(".run").click()');
ok(await until('state() === "320 points" && mesh()?.geometry.attributes.position.count === 103041', 60000),
  "plane larger than the edit cache", await ev("[state(),Math.round(performance.now()-start)]"));
await ev('window.finished = mesh(); window.before = created; ' + addNote);
await sleep(500);
ok(await ev('space3d.space.nodes.length === 2 && state() === "320 points" && mesh() === finished && created === before && mesh()?.geometry.attributes.position.count === 103041'),
  "redraw keeps the finest live mesh", await ev("[state(),mesh()?.geometry.attributes.position.count]"));

// Read the text painted on the actual headset canvas, including syntax-coloured fragments.
for (const text of ["Old caption", undefined]) {
  await load({ ...py, title: "Plane", text, lang: "sage" });
  const drawn = await ev(`(() => {
    const p = CanvasRenderingContext2D.prototype, paint = p.fillText, words = [];
    p.fillText = function(word, ...args) { words.push(word); return paint.call(this, word, ...args); };
    try { space3d.xr.open(space3d.space.nodes[0]); } finally { p.fillText = paint; }
    return words.join("");
  })()`);
  ok(drawn.includes("math · python") && drawn.includes(py.code) && !drawn.includes("Old caption") && drawn.includes("▶ Run"),
    "headset shows runnable program and language", drawn);
  await ev('window.before = created; space3d.xr.press("run")');
  ok(await until('space3d.xr.panel?.state === "done" && created === before + 1 && mesh()?.geometry.attributes.position.count === 64'), "headset runs the displayed plane");
  await ev('space3d.xr.press("close")');
}

// Run all counts a math error and continues to the next object.
const pair = space({ ...py, id: "bad", code: "raise ValueError('bad surface')" });
pair.nodes.push(py);
await ev(`space3d.load(${JSON.stringify(pair)}, "Surfaces")`);
await ev('window.before = created; click("runall")');
ok(await until('q("[data-c=runall]").textContent === "Run all"') &&
  await ev('created === before + 2 && q("[data-c=status]").textContent === "ran 2 of 2, 1 failed" && !!space3d.objects[1].userData.plot'),
  "Run all continues after a math error", await ev('q("[data-c=status]").textContent'));

// Run all while the starter is refining: it waits for that run, which counts, and starts no other; Stop stops it.
// (each on a grid of its own: nothing kept of it)
for (const [stop, resolution] of [[false, 38], [true, 39]]) {
  await ev("window.before = created");
  await load({ ...cubic, resolution });
  await ev('space3d.select("m")');
  ok(await until('created === before + 1 && /refining/.test(state())', 10000), "the starter is refining", await ev("[state(), created - before]"));
  await ev('click("runall")');
  await sleep(100);
  ok(await ev('q("[data-c=runall]").textContent.startsWith("Stop")'), "Run all waits for it", await ev('q("[data-c=status]").textContent'));
  if (stop) await ev('click("runall")');
  ok(await until('q("[data-c=runall]").textContent === "Run all"', 30000) && await ev(`q("[data-c=status]").textContent === ${JSON.stringify(stop ? "stopped after 0 of 1" : "ran 1 of 1")} && created === before + 1`),
    stop ? "...and Stop ends both" : "...and counts it", await ev('[q("[data-c=status]").textContent, created - before]'));
}
// ... and one its own Run is refining
await ev("window.before = created");
await load({ ...cubic, code: cubic.code + "\n# its own", resolution: 37 });
await ev('space3d.select("m")');
await sleep(300);
ok(await ev("created === before"), "a changed program doesn't start by itself");
await ev('q(".run").click()');
ok(await until('created === before + 1 && /refining/.test(state())', 10000), "its own Run is refining it", await ev("[state(), created - before]"));
await ev('click("runall")');
ok(await until('q("[data-c=runall]").textContent === "Run all"', 30000) && await ev('q("[data-c=status]").textContent === "ran 1 of 1" && created === before + 1'),
  "Run all waits for that too", await ev('[q("[data-c=status]").textContent, created - before]'));
// ... also after the space was drawn anew, and when it comes later in the order: it goes on meanwhile
const sleepy = { ...py, code: "import time\nif plot_points > 10: time.sleep(3)\n" + py.code };
for (const how of ["redrawn", "later"]) {
  await ev("window.before = created");
  if (how === "later") await ev(`space3d.load(${JSON.stringify({ ...space(), nodes: [{ ...py, id: "first", title: "Plane", resolution: 5, position: [-3, 0, 2] }, { ...py, id: "second", title: "Plane 2", resolution: 6, position: [-6, 0, 2] }, { ...sleepy, resolution: 36 }] })}, "Surfaces")`);
  else await load({ ...sleepy, resolution: 35 });
  await ev('space3d.select("m")');
  await ev('q(".run").click()');
  ok(await until('created === before + 1 && /refining/.test(state())', 10000), "its own Run is refining", await ev("[state(), created - before]"));
  if (how === "redrawn") await ev(addNote.replace("space3d.space.nodes[0].id", '"m"'));
  await ev('window.said = []; window.saying = setInterval(() => { if (said.at(-1) !== state()) said.push(state()); }, 5); click("runall")');
  ok(await until('q("[data-c=runall]").textContent === "Run all"', 30000) && await ev(`clearInterval(saying), q("[data-c=status]").textContent === ${JSON.stringify(how === "later" ? "ran 3 of 3" : "ran 1 of 1")} && created === before + ${how === "later" ? 3 : 1} && !said.includes("Stopped")`),
    how === "later" ? "Run all runs two others first, and it goes on" : "Run all waits for it after a note was added", await ev('[q("[data-c=status]").textContent, created - before, said]'));
}
// ... and Stop, before Run all came to it, ends it too
await ev("window.before = created");
await ev(`space3d.load(${JSON.stringify({ ...space(), nodes: [{ ...sleepy, id: "first", title: "Plane", resolution: 34, position: [-3, 0, 2] }, { ...sleepy, resolution: 33 }] })}, "Surfaces")`);
await ev('space3d.select("m")');
await ev('q(".run").click()');
ok(await until('created === before + 1 && /refining/.test(state())', 10000), "its own Run is refining");
await ev('click("runall")');
ok(await until("created === before + 2", 5000), "Run all runs the first");
await ev('click("runall")');
ok(await until('state() === "Stopped" && closedJobs === created && q("[data-c=runall]").textContent === "Run all"', 1500), "Stop ends both", await ev('[state(), created - before, q("[data-c=status]").textContent]'));
// A math object's program is searched, as other objects' code is.
await load(py);
await ev('(() => { const s = space3d.space.nodes.length && q("[data-c=q]"); s.value = "LAMBDA"; s.dispatchEvent(new Event("input", { bubbles: true })); })()');
ok(await until('/Cayley cubic/.test(q("[data-c=results]").textContent) && /lambda/.test(q("[data-c=results]").textContent)', 3000), "search finds a word of its code", await ev('q("[data-c=results]")?.textContent'));
// (and as it is now, once edited)
await ev('space3d.select("m")');
await ev('(() => { const t = q(".code-edit textarea"); t.value = t.value + "\\n# newtoken"; t.dispatchEvent(new Event("input", { bubbles: true })); })()');
await ev('(() => { q(".close").click(); const s = q("[data-c=q]"); s.value = "newtoken"; s.dispatchEvent(new Event("input", { bubbles: true })); })()');
ok(await ev('/Cayley cubic/.test(q("[data-c=results]").textContent)'), "...and one just typed into it", await ev('[q("[data-c=results]")?.textContent, space3d.space.nodes[0].code]'));

// Seed the actual storage key on its first read, without duplicating the build hash.
async function fresh() {
  await ev("localStorage.clear(); window.oldPage = true");
  await send("Page.reload");
  ok(await until("!window.oldPage && " + ready, 30000), "fresh mesh cache");
  await ev(`window.grids = [];
    const request = window.fetch;
    window.fetch = (...args) => {
      if (args[0] === "/space/cayley.json") window.requestedPreview = true;
      return request(...args);
    };
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function(k) {
      if (k.startsWith("space3d:edit:mesh:")) {
        window.key ??= k;
        if (window.seed) { this.setItem(k, JSON.stringify(seed)); window.seed = null; }
      }
      return get.call(this, k);
    };`);
}
async function openMesh(node, seed = "null") {
  await ev(`window.key = null; window.seed = ${seed}; window.before = created`);
  await load(node);
  await ev('space3d.select("m")');
}
await fresh();
for (const suffix of [" ", "\n"]) {
  await openMesh({ ...cubic, code: cubic.code + suffix });
  ok(await until("!!key") && await ev('state() === "Press Run" && !plot() && created === before && !window.requestedPreview'),
    "only the exact starter runs on open", suffix);
}

const triangle = { type: "mesh", pos: [0,0,0, 1,0,0, 0,1,0], idx: [0,1,2] };
const plane = { ...py, resolution: 12 };
for (const [i, bad] of [
  { pos: "garbage" }, { idx: "012" }, { colors: [255,0,0] }, { pos: [0,0,0, 1,0,0, 0,1,0,0] },
  { idx: [0,1,2,0] }, { idx: [0,1,3] }, { idx: [0,1,1.5] }, { idx: [-1,1,2] },
  { pos: [NaN,0,0, 1,0,0, 0,1,0] }, { idx: [0,1,NaN] },
].entries()) {
  // JSON storage turns NaN into null. A good first mesh must not hide a bad second one.
  const scene = JSON.stringify({ objects: [triangle, { ...triangle, ...bad }] });
  await openMesh({ ...plane, code: plane.code + "\n# " + i }, JSON.stringify({ points: 12, scene }));
  ok(await until("!!key") && await ev('!plot() && !localStorage[key] && state() === "Press Run" && created === before'),
    "reject corrupt mesh " + i, await ev("[state(),!!plot()]"));
}
await ev('q(".run").click()');
ok(await until('state() === "12 points" && mesh()?.geometry.attributes.position.count === 169 && JSON.parse(localStorage[key]).points === 12'),
  "Run replaces corrupt storage with the requested plane");
await ev("window.good = JSON.parse(localStorage[key])");
const corrupt = JSON.stringify({ objects: [{ ...triangle, idx: [0,1,3] }] });
await openMesh({ ...cubic, resolution: 12 }, JSON.stringify({ points: 12, scene: corrupt }));
ok(await until('state() === "12 points" || state() === "12 points · cached"') &&
  await ev('state() === "12 points" && created === before + 1 && grids.at(-1) === 12 && mesh()?.geometry.attributes.position.count > 757 && JSON.parse(localStorage[key]).points === 12'),
  "starter recomputes a corrupt hit on open", await ev("[state(),mesh()?.geometry.attributes.position.count]"));

await openMesh(plane, "({...good, points: 13})");
ok(await until("!!key") && await ev('!plot() && !localStorage[key] && state() === "Press Run"'), "remove over-resolution entry");
await ev('q(".run").click()');
ok(await until('state() === "12 points"') && await ev("JSON.parse(localStorage[key]).points === 12"),
  "over-resolution entry cannot block replacement", await ev("JSON.parse(localStorage[key]).points"));
await openMesh(plane);
ok(await until('state() === "12 points · cached" && mesh()?.geometry.attributes.position.count === 169 && created === before', 2000),
  "replacement is reusable");

// Two padded scenes fit the memory byte budget, three do not. Clear storage
// between opens so it cannot turn a memory miss into a hit.
const padded = "({...good, scene: good.scene.padEnd(1536 * 1024)})";
for (const [name, seed, hit] of [["A", padded, true], ["B", padded, true], ["A", null, true],
  ["C", padded, true], ["B", null, false], ["A", null, true], ["C", null, true]]) {
  await ev("localStorage.clear()");
  await openMesh({ ...plane, code: plane.code + "\n# " + name }, seed);
  ok(await until("!!key || !!plot()", 2000) && await ev(`created === before && ${hit
    ? 'state() === "12 points · cached" && mesh()?.geometry.attributes.position.count === 169'
    : 'state() === "Press Run" && !plot()'}`), "memory LRU " + name + (hit ? " hit" : " miss"), await ev("state()"));
}

// Leave before 20, then reopen a legacy 10-point entry. Hold the last pass
// so the next reload can only restore the completed 20-point mesh.
await fresh();
await ev("window.hold = true");
await openMesh(cubic);
ok(await until('state() === "10 points · refining…" && created === 1') && await ev("!localStorage[key]"),
  "unfinished starter does not persist the bundled preview", await ev("state()"));
await load();
ok(await until("closedJobs === 1"), "leaving the preview cancels its worker");
await fresh();
await ev('fetch("/space/cayley.json").then(r => r.text()).then(s => { window.preview = s; window.hold = true; })');
await openMesh({ ...cubic, budget: 1 }, "({points: 10, scene: preview})");
ok(await until('state() === "stopped at 10 points (budget)" && closedJobs === 1 && mesh()?.geometry.attributes.position.count === 757', 3000),
  "resumed starter keeps the cached grid at the deadline", await ev("state()"));
await ev("window.previewKey = key; window.hold = false; window.hold40 = true; grids.length = 0");
await openMesh(cubic);
ok(await until('grids.includes(40) || state() === "10 points · cached"') &&
  await ev('grids.join() === "20,40" && state() === "20 points · refining…" && mesh()?.geometry.attributes.position.count === 2595 && JSON.parse(localStorage[previewKey]).points === 20'),
  "resume a cached preview from 20 and save only the finished grid", await ev("[state(),grids]"));
await screenshot("resume20");
await ev("window.oldPage = true");
await send("Page.reload");
ok(await until("!window.oldPage && " + ready, 30000), "fresh viewer after interrupted refinement");
await ev("window.grids = []; window.start = performance.now()");
await openMesh(cubic);
ok(await until('state() === "40 points" || state()?.endsWith("cached")', 25000) &&
  await ev('grids.join() === "40" && state() === "40 points" && mesh()?.geometry.attributes.position.count === 10963 && created === 1'),
  "resume from 20 directly to 40", await ev("[state(),grids,Math.round(performance.now()-start)]"));
await screenshot("resume40");
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
