// ci: inline (ci.yml's webkit job: its Firefox step, and its WebKit step)
// Notebooks on the front page run Python in its frame, as on the notebook page (notebook/page-kernel.ts), in Chromium,
// Firefox and WebKit: web/site/public as the site serves it (the Agents page at /, the notebook page at /notebook) and
// web/dist (the Agents page at /agents/), each with its own headers, in a fresh profile a row:
//   1. a notebook beside the chat runs in the frame: inside its worker the origin is null, and there is no fetch of our
//      site and no IndexedDB; Stop keeps the variables; a Run after an
//      error; a reload; two notebooks at once, each in a frame of its own; the Console in one too; the agents' Python;
//   2. at /agents/ too (the frame's address is the site's, whatever the page's);
//   3. the frame's page can't be had, or is an error page, or this browser is offline (the service worker): a plain
//      worker, and the line that says so, a restart's too; online again, in the frame and no line;
//      online while the frame's page fails once: the next interpreter is in the frame; each time: one Run runs after
//      each restart, but no agent's; Stop while a new interpreter starts: what waited for it never runs;
//      a Run all that found it out ends there: every cell keeps its output, here and in the file;
//   4. a frame whose interpreter can't start: said, nothing run, never a plain worker, also after Stop in the kernel's
//      details; the Console says so, as it opens and after Ctrl+D, and its prompt can be used;
//   5. an agent's Python (run_python, notebook_check) is never outside the frame, by none of its three ways there: the
//      frame's page can't be had, an interpreter after that one, a page that isn't cross-origin isolated: each call is
//      answered as not run, with why and what helps; nor is a notebook run for an agent, one whose interpreter is outside
//      it or would be: neither run in the page's own nor asked about (test-agents-artifacts-agent.mjs J10c, J10d), here and
//      on the notebook page also where its run is what starts the interpreter anew, its permissions widened since.
//   BROWSER=firefox|webkit|chromium PLAYWRIGHT=<playwright's dir> node web/agents/test-agents-notebook-frame.mjs   (CHROME=... for chromium; ONLY=text of a row's name)
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url)), ENGINE = process.env.BROWSER ?? "firefox", J = JSON.stringify;
const require = createRequire(join(process.env.PLAYWRIGHT ?? process.cwd(), "package.json"));
let pw;
try { pw = require("playwright-core"); } catch { pw = require("playwright"); }
let failures = 0, count = 0;
const ok = (c, msg) => { count++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// (where an agent's Python has the person's files: read from its source, as node has no TypeScript here)
const CLOUD_ROOT = /CLOUD_ROOT = "([^"]+)"/.exec(readFileSync(join(here, "../workspace/cloud-at.ts"), "utf8"))[1];
const LINE = "Running without the sandbox (offline)", RUNNER = /\/runner\/$/;
const servers = [];
const serve = async (dir) => `http://127.0.0.1:${await startServe(() => { const s = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SB_DIST: join(here, "..", dir) } }); servers.push(s); return s; }).port}`;

const PANE = "#artifacts .pane-host:not([hidden])";
let browser;
try {
  const [site, dist] = [await serve("site/public"), await serve("dist")];
  browser = await pw[ENGINE].launch(ENGINE === "chromium" && process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : {});
  console.log(`     (${ENGINE} ${browser.version()})`);

  // (the page at `at`, and a person's notebook made in it: `cells`, their code)
  const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
  // (asked again and again from here: the page's policy refuses a text evaluated in it)
  const there = async (p, expr, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (await p.evaluate(expr).catch(() => false)) return; throw new Error("not there: " + expr.slice(0, 200)); };
  const load = async (p, at = `${site}/`) => {
    await p.goto(`${at}?ui=next&chat&speed=20&setup=0${p.query ?? ""}`);
    await there(p, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`);
  };
  const make = (p, name, cells, old = false) => p.evaluate(`${REG}.createByPerson(${J(`/${name}.ipynb`)}, new TextEncoder().encode(${J(J({ cells: cells.map((code, i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, execution_count: old ? i + 1 : null, outputs: old ? [{ output_type: "stream", name: "stdout", text: `OLD-${i}\n` }] : [], source: [code] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }))})).then(() => true)`);
  const open = async (p, name, first) => {
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(name + ".ipynb")})`;
    await there(p, `!!${row}`, 30000);
    await p.evaluate(`(${row}.click(), true)`);
    await p.waitForFunction(([PANE, first]) => document.querySelector(`${PANE} .nb-root .cell textarea`)?.value === first && document.querySelector(`${PANE} .hnb-saved`)?.textContent === "Saved", [PANE, first], { timeout: 60000 });
  };
  const fresh = async (p, name, cells, at, old) => { await load(p, at); await make(p, name, cells, old); await open(p, name, cells[0]); };
  const shows = (p, i = 0) => p.evaluate(([PANE, i]) => {
    const c = document.querySelectorAll(`${PANE} .nb-root .cell`)[i], line = document.querySelector(`${PANE} .runner-plain`);
    return { out: c.querySelector(".out").textContent.trim(), busy: c.classList.contains("running") || c.classList.contains("queued"), state: document.querySelector(`${PANE} .hnb-kstate`)?.textContent ?? "",
      line: line && !line.hidden && line.getClientRects().length ? line.textContent : "", plain: window.__plain.length, frames: document.querySelectorAll('iframe[src$="/runner/"]').length };
  }, [PANE, i]);
  const until = async (p, f, ms = 60000, i = 0) => { let s; for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (f((s = await shows(p, i)))) break; return s; };
  const press = (p, i = 0) => p.evaluate(([PANE, i]) => document.querySelectorAll(`${PANE} .nb-root .cell`)[i].querySelector(".runb").click(), [PANE, i]);
  const run = async (p, want, i = 0) => { await press(p, i); await wait(200); return until(p, (s) => !s.busy && s.state === "idle" && s.out.includes(want), 60000, i); };
  // (all its cells: as shown, and as the file has them)
  const all = async (p, name) => {
    const s = await p.evaluate((PANE) => { const cs = [...document.querySelectorAll(`${PANE} .nb-root .cell`)]; return { outs: cs.map((c) => c.querySelector(".out").textContent.trim()), times: cs.map((c) => c.querySelector(".time").textContent), waits: cs.some((c) => c.matches(".queued, .running")) }; }, PANE);
    const file = await p.evaluate(`${REG}.read(${J(`/${name}.ipynb`)}).then((r) => JSON.parse(new TextDecoder().decode(r.bytes)).cells.map((c) => (c.outputs ?? []).map((o) => [o.text ?? o.evalue ?? ""].flat().join("")).join("").trim()))`);
    return { ...s, file };
  };
  const allDone = async (p, name, ms = 60000) => { let s; await wait(400); for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (!(s = await all(p, name)).waits) break; await wait(2500); return all(p, name); };
  const click = (p, what) => p.evaluate(([PANE, what]) => document.querySelector(`${PANE} [data-nb="${what}"], [data-nb="${what}"]`).click(), [PANE, what]);
  const OLD = ["OLD-0", "OLD-1", "OLD-2", "OLD-3"], FOUR = ["print(11)", "print(22)", "a = 33\nprint(a)", "print(a + 11)"], RAN = ["11", "22", "33", "44"];
  // (from inside each interpreter's worker, as an escape would be; "" if all are sealed)
  const unsealed = async (p, n = 1) => {
    const plain = await p.evaluate(() => window.__plain);
    if (plain.length) return "a plain worker: " + J(plain);
    const inside = p.workers().filter((w) => /^(blob|data):/.test(w.url()));
    if (inside.length < n) return `${inside.length} workers in a frame: ` + J(p.workers().map((w) => w.url().slice(0, 60)));
    for (const w of inside) {
      const r = await w.evaluate(async (site) => ({
        origin: self.origin, site: await fetch(site + "/").then((x) => x.status, () => "refused"),
        db: await new Promise((r) => { try { const q = indexedDB.open("sagebrush"); q.onsuccess = () => r("opened"); q.onerror = () => r("refused"); } catch { r("refused"); } }),
      }), new URL(p.url()).origin);
      if (r.origin !== "null" || r.site !== "refused" || r.db !== "refused") return J(r);
    }
    return "";
  };
  const rows = [];
  const row = (name, f, { routes = [], ...opts } = {}) => {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
    rows.push(async () => {
      const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1500, height: 900 }, ...opts });
      // (the page's own workers of the interpreter's script, and the code they are given)
      await ctx.addInitScript(() => { const W = window.Worker; window.__plain = []; window.__ran = []; if (W) window.Worker = class extends W { constructor(u, o) { super(u, o); if ((this.runs = /sagebrush-worker/.test(String(u)))) window.__plain.push(String(u)); } postMessage(m, ...r) { if (this.runs && typeof m?.code === "string") window.__ran.push(m.code); return super.postMessage(m, ...r); } }; });
      for (const [at, g] of routes) await ctx.route(at, g);
      const p = await ctx.newPage();
      try { await f(p, ctx); } catch (e) { ok(false, `${name}: ${String(e?.message ?? e).slice(0, 400)}`); if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `frame-${ENGINE}-${name.replace(/\W+/g, "-").slice(0, 40)}.png`) }).catch(() => {}); } finally { await ctx.close(); }
    });
  };

  // ---- 1. in the frame
  row("a notebook runs", async (p) => {
    const A = "x = 41\nprint(x + 1)";
    await fresh(p, "one", [A, "1/0", "import time\nwhile True: time.sleep(0.01)", "print('still', x)"]);
    const before = await shows(p);
    ok(before.frames === 0 && before.plain === 0, "opened, nothing of the interpreter is there before the first Run: " + J(before));
    let s = await run(p, "42");
    let why = await unsealed(p);
    ok(s.out === "42" && s.frames === 1 && s.line === "" && why === "", `a notebook on the front page runs in the frame: ${J([s, why])}`);
    s = await run(p, "ZeroDivisionError", 1);
    ok(/ZeroDivisionError/.test(s.out), "a cell that fails says so: " + J(s.out.slice(-60)));
    s = await run(p, "42");
    ok(s.out === "42" && s.plain === 0, "...and a Run after it runs");
    const shares = await p.workers().find((w) => /^(blob|data):/.test(w.url())).evaluate(() => self.crossOriginIsolated);
    await press(p, 2);
    await until(p, (s) => s.busy, 10000, 2);
    await wait(700);
    await p.evaluate((PANE) => document.querySelector(`${PANE} [data-nb="stop"]`).click(), PANE);
    s = await until(p, (s) => !s.busy, 15000, 2);
    // (WebKit 27.2's worker in a frame shares no memory of its own with it: Stop restarts the interpreter there)
    ok(!s.busy && (shares ? /KeyboardInterrupt/ : /the interpreter was restarted/).test(s.out) && (shares || ENGINE === "webkit"), `Stop ends a run (${shares ? "the interpreter goes on" : "the interpreter restarted"}): ${J(s.out.slice(-60))}`);
    if (!shares) await run(p, "42");
    s = await run(p, "still 41", 3);
    ok(s.out === "still 41", "...and the next runs: " + J(s.out));
    await wait(2000);
    await load(p);
    await open(p, "one", A);
    s = await shows(p);
    const kept = s.out;
    s = await run(p, "42");
    why = await unsealed(p);
    ok(kept === "42" && s.out === "42" && why === "", `after a reload the output is there, and a Run is in the frame: ${J([kept, s.out, why])}`);
  });
  row("two notebooks at once", async (p) => {
    const A = "a = 1\nprint('one', a)", B = "b = 2\nprint('two', b, 'a' in globals())";
    await fresh(p, "one", [A]);
    const a = await run(p, "one 1");
    await make(p, "two", [B]);
    await open(p, "two", B);
    const b = await run(p, "two 2");
    const why = await unsealed(p, 2);
    ok(a.out === "one 1" && b.out === "two 2 False" && b.frames === 2 && why === "", `two notebooks at once, each in a frame of its own: ${J([a.out, b, why])}`);
  });
  row("the Console", async (p) => {
    const A = "print(1)";
    await fresh(p, "one", [A]);
    await p.evaluate((PANE) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Console")?.click(), PANE);
    await p.waitForFunction(() => document.querySelectorAll('iframe[src$="/runner/"]').length === 1 && /console ready/.test(document.querySelector(".sb-console:not([hidden]) .cnote")?.textContent ?? ""), null, { timeout: 60000 });
    const why = await unsealed(p);
    ok(why === "", "the Console's interpreter is in a frame " + why);
  });
  row("the agents' Python", async (p) => {
    await p.goto(`${site}/`);
    await p.waitForFunction(() => document.readyState === "complete");
    const at = p.evaluate(async () => (await import("/agents/open-models.js")).runCells(["import time\nx = 6 * 7", "assert x == 42\ntime.sleep(4)", "1/0"]));
    at.catch(() => {});
    await p.waitForFunction(() => document.querySelectorAll('iframe[src$="/runner/"]').length === 1, null, { timeout: 30000 });
    let why = "x";
    for (const t = Date.now(); why && Date.now() - t < 20000; await wait(200)) why = await unsealed(p).catch((e) => String(e?.message ?? e));
    const r = await at;
    ok(why === "" && r.map((x) => x.ok).join() === "true,true,false" && /ZeroDivisionError/.test(r[2].error), `an agent's Python runs in a frame: ${J([r, why])}`);
  });

  // ---- 2. at /agents/
  row("at /agents/", async (p) => {
    const A = "print(6 * 7)";
    await fresh(p, "one", [A], `${dist}/agents/`);
    const s = await run(p, "42"), why = await unsealed(p);
    ok(s.out === "42" && s.frames === 1 && why === "", `a notebook at /agents/ runs in the frame: ${J([s, why])}`);
  });

  // ---- 3. the frame's page can't be had
  const errorPage = (route) => route.fulfill({ status: 500, contentType: "text/html", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: "<!doctype html><p>error" });
  for (const [why, answer] of [["can't be had", (route) => route.abort()], ["is an error page", errorPage]]) row(`a frame's page that ${why}`, async (p, ctx) => {
    const A = "print(6 * 7)";
    await ctx.route(RUNNER, answer);
    await fresh(p, "one", [A]);
    await press(p);
    let s = await until(p, (s) => !s.busy && s.plain === 1 && s.out !== "", 30000);
    ok(/^This code wasn't run/.test(s.out) && s.plain === 1, "what waited for the frame isn't run outside it by itself, and says so: " + J(s));
    s = await run(p, "42");
    s = await until(p, (s) => s.line !== "", 5000);
    ok(s.out === "42" && s.line === LINE, `a frame's page that ${why}: Run again runs in a plain worker, and the line says so: ${J(s)}`);
    const moved = await p.evaluate((PANE) => {
      const line = document.querySelector(`${PANE} .runner-plain`), at = () => [...document.querySelectorAll(`${PANE} .hnb-line, ${PANE} .hnb-kstate, ${PANE} .hnb-where, ${PANE} .cell`)].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(" "); });
      const shown = at(); line.hidden = true; const hidden = at(); line.hidden = false;
      return shown.filter((x, i) => x !== hidden[i]);
    }, PANE);
    ok(moved.length === 0, "...and nothing moves for it: " + J(moved));
    if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `frame-${ENGINE}-line.png`) });
    await p.evaluate(() => document.querySelector('[data-nb="restart"]').click());
    // (online, the frame is tried again first)
    await until(p, (s) => s.plain === 2, 30000);
    s = await run(p, "42");
    s = await until(p, (s) => s.line !== "", 5000);
    ok(s.plain === 2 && s.out === "42" && s.line === LINE, "...a restart's too: " + J(s));
  });
  for (const [why, answer] of [["can't be had", (route) => route.abort()], ["is an error page", errorPage]]) row(`Run all, a frame's page that ${why}`, async (p, ctx) => {
    await ctx.route(RUNNER, answer);
    await fresh(p, "four", FOUR, undefined, true);
    await click(p, "runall");
    await until(p, (s) => s.plain === 1, 30000);
    const s = await allDone(p, "four");
    ok(J(s.outs) === J(OLD) && J(s.file) === J(OLD) && !s.waits && s.times.every((t) => t === "not run"), `Run all, a frame's page that ${why}: nothing runs, and every cell keeps its output, in the file too: ${J(s)}`);
    await click(p, "runall");
    const again = await allDone(p, "four"), line = (await shows(p)).line;
    ok(J(again.outs) === J(RAN) && J(again.file) === J(RAN) && line === LINE, `...and pressed again it all runs, with the line: ${J([again, line])}`);
  });
  for (const at of ["the front page", "the notebook page"]) row(`${at}: the frame's page fails once, online`, async (p, ctx) => {
    let asked = 0;
    // (WebKit asks for the page a second time itself, to tell whether it can be had: both are the first interpreter's)
    let fails = true;
    await ctx.route(RUNNER, (route) => (fails ? (asked++, route.fulfill({ status: 503, contentType: "text/html", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: "<!doctype html><p>error" })) : route.continue()));
    if (at === "the notebook page") {
      await p.goto(`${site}/notebook`);
      await p.waitForFunction(() => window.sagebrush?.kernel?.ready, null, { timeout: 90000 });
      const first = await p.evaluate(() => ({ plain: window.__plain.length, inner: !!window.sagebrush.kernel.worker.inner }));
      fails = false;
      await p.evaluate(() => window.sagebrush.kernel.restart());
      await p.waitForFunction(() => window.sagebrush.kernel.ready, null, { timeout: 60000 });
      const next = await p.evaluate(() => ({ plain: window.__plain.length, inner: !!window.sagebrush.kernel.worker.inner, frame: !!window.sagebrush.kernel.worker.frame, line: document.querySelector(".runner-plain")?.textContent ?? "" }));
      return ok(asked > 0 && first.inner && !next.inner && next.frame && next.plain === first.plain && next.line === "", `the notebook page: the frame's page fails once, online: the next interpreter is in the frame again: ${J([first, next])}`);
    }
    const A = "print(6 * 7)", B = "print(6 * 8)";
    await fresh(p, "one", [A]);
    await press(p);
    await until(p, (s) => !s.busy && s.plain === 1, 30000);
    fails = false;
    await make(p, "two", [B]);
    await open(p, "two", B);
    const s = await run(p, "48");
    ok(asked > 0 && s.out === "48" && s.plain === 1 && s.frames === 1 && s.line === "", `the front page: the frame's page fails once, online: the second notebook is in the frame: ${J(s)}`);
  });
  row("offline", async (p, ctx) => {
    const A = "print(6 * 7)";
    // (the site's service worker is the notebook page's; it answers for this page too, from its next load on)
    await p.goto(`${site}/notebook`);
    const kept = await p.evaluate(async () => !!(await Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 30000))])));
    if (!kept) return console.log("     (no service worker in this browser here: offline not tried)");
    await fresh(p, "one", [A]);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
    const before = await run(p, "42");
    await wait(5000);
    await ctx.setOffline(true);
    // (Playwright's WebKit 26.0 fails every request then, those its service worker answers too)
    if (!(await p.evaluate(() => fetch("/sagebrush-worker.js").then((r) => r.ok, () => false)))) return console.log("     (this browser's service worker serves nothing offline here: offline not tried)");
    await p.evaluate(() => document.querySelector('[data-nb="restart"]').click());
    await wait(12000);
    let s = await run(p, "42");
    s = await until(p, (s) => s.line !== "" || ENGINE === "firefox", 5000);
    // (Playwright's Firefox still loads the frame's page from the browser's cache then: in the frame, and no line)
    const plain = ENGINE === "firefox" ? s.plain : 1;
    ok(before.plain === 0 && before.line === "" && s.out === "42" && s.plain === plain && s.line === (plain ? LINE : ""), `offline: ${plain ? "a plain worker, and the line says so" : "still in the frame"}: ${J([before, s])}`);
    await ctx.setOffline(false);
    await wait(500);
    await p.evaluate(() => document.querySelector('[data-nb="restart"]').click());
    await wait(1000);
    s = await run(p, "42");
    s = await until(p, (s) => s.line === "", 5000);
    ok(s.out === "42" && s.plain === plain && s.frames === 1 && s.line === "", `...and online again, a restart is in the frame, the line gone: ${J(s)}`);
  }, { serviceWorkers: "allow" });

  // ---- 4. a frame whose interpreter can't start
  const cantStart = (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: `<!doctype html><script>parent.postMessage({ sagebrushRunnerHere: 1 }, "*"); addEventListener("message", (e) => { const port = e.ports[0]; port.postMessage({ runnerError: "no shared memory" }); });</script>` });
  row("an interpreter that can't start", async (p, ctx) => {
    const A = "print(6 * 7)";
    await ctx.route(RUNNER, cantStart);
    await fresh(p, "one", [A]);
    await press(p);
    let s = await until(p, (s) => !s.busy && s.out !== "", 20000);
    await wait(6000);
    s = await shows(p);
    ok(s.plain === 0 && s.line === "" && s.state === "error" && /^This code wasn't run: Python couldn't start in its sandbox \(no shared memory\)/.test(s.out), "a frame whose interpreter can't start: said, nothing run, no plain worker: " + J(s));
  });
  row("the interpreter stopped in its details, and none can start", async (p, ctx) => {
    await fresh(p, "four", FOUR, undefined, true);
    await click(p, "runall");
    const ran = await allDone(p, "four");
    await p.evaluate((PANE) => document.querySelector(`${PANE} .hnb-kstate`).click(), PANE);
    await p.evaluate(() => [...document.querySelectorAll(".hnb-kpop:not([hidden]) .hnb-kacts button")].find((b) => b.textContent === "Stop").click());
    await until(p, (s) => s.frames === 0, 10000);
    await ctx.route(RUNNER, cantStart);
    await click(p, "runall");
    const s = await allDone(p, "four"), at = await shows(p);
    ok(J(ran.outs) === J(RAN) && J(s.outs) === J(RAN) && J(s.file) === J(RAN) && !s.waits && at.plain === 0 && at.state === "error", `...stopped in its details, and none can start: every cell keeps its output, and it says error: ${J([ran.outs, s, at.state])}`);
    await ctx.unroute(RUNNER, cantStart);
    await p.evaluate(() => document.querySelector('[data-nb="restart"]').click());
    await until(p, (s) => s.state === "idle", 60000);
    await click(p, "runall");
    const again = await allDone(p, "four");
    ok(J(again.outs) === J(RAN) && again.times.every((t) => /ms|s$/.test(t)), "...and restarted once one can, it all runs: " + J(again));
  });
  row("the Console that can't start", async (p, ctx) => {
    await fresh(p, "one", ["print(1)"]);
    await ctx.route(RUNNER, cantStart);
    const text = () => p.evaluate(() => [...document.querySelectorAll(".sb-console .xterm-rows > div")].map((d) => d.textContent.trimEnd()).join("\n").trimEnd());
    const says = async (f, ms = 20000) => { let t; for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(200)) if (f((t = await text()))) break; return t; };
    const PROMPT = /(>>>|sage:)$/;
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Console")?.click());
    const opened = await says((t) => /no shared memory/.test(t) && PROMPT.test(t));
    ok(/couldn't start in its sandbox/.test(opened) && PROMPT.test(opened), "the Console where Python can't start says so, and its prompt is there: " + J(opened.slice(-300)));
    await p.click(".sb-console .cterm");
    await p.keyboard.type("print(6 * 7)");
    await p.keyboard.press("Enter");
    const typed = await says((t) => /wasn't run/.test(t) && PROMPT.test(t));
    ok(/print\(6 \* 7\)/.test(typed) && /This code wasn't run/.test(typed) && PROMPT.test(typed), "...a command is answered as not run: " + J(typed.slice(-300)));
    await p.keyboard.press("Control+d");
    const renewed = await says((t) => /Ctrl\+D tries again\./.test(t.replace(/\n/g, "")) && PROMPT.test(t));
    ok(/Ctrl\+D tries again\./.test(renewed.replace(/\n/g, "")) && PROMPT.test(renewed), "...a new session that can't start says so too: " + J(renewed.slice(-300)));
    await ctx.unroute(RUNNER, cantStart);
    await p.keyboard.press("Control+d");
    await says((t) => /A new one started/.test(t));
    await p.keyboard.type("print(6 * 7)");
    await p.keyboard.press("Enter");
    const ran = await says((t) => /\n42\n(>>>|sage:)$/.test(t));
    ok(/\n42\n(>>>|sage:)$/.test(ran), "...and once it can, Ctrl+D starts one, and a command runs: " + J(ran.slice(-200)));
  });
  row("the Console, the frame's page can't be had", async (p, ctx) => {
    await fresh(p, "one", ["print(1)"]);
    await ctx.route(RUNNER, (route) => route.abort());
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Console")?.click());
    await p.waitForFunction(() => /console ready/.test(document.querySelector(".sb-console:not([hidden]) .cnote")?.textContent ?? ""), null, { timeout: 60000 });
    await wait(500);
    const line = await p.evaluate(() => { const l = document.querySelector(".sb-console .runner-plain"); return l && l.getClientRects().length ? l.textContent : ""; });
    ok(line === LINE, "the Console's interpreter outside the frame: the line says so there: " + J(line));
  });
  row("the agents and the person's files", async (p) => {
    await p.goto(`${site}/`);
    const r = await p.evaluate(async (file) => {
      const m = await import("/agents/open-models.js"), asked = [];
      const cloud = () => ({ answer: (q, reply) => { asked.push(q.fileReq.op); reply(2, new TextEncoder().encode(JSON.stringify({ code: "EACCES", message: "the stand-in was asked" }))); }, save: async () => ({ saved: [], failed: [] }) });
      const folder = { path: "/Agents/x 1", address: "browser:/Agents/x 1/", files: async () => [], save: async () => ({ shown: "", ok: false }), cloud };
      return { ...(await m.runPython(folder, `open('${file}')`)), asked };
    }, `${CLOUD_ROOT}/My files/x.csv`);
    const shares = await p.workers().find((w) => /^(blob|data):/.test(w.url())).evaluate(() => self.crossOriginIsolated);
    ok(r.isError && (shares ? r.asked.length > 0 && /the stand-in was asked/.test(r.text) : !r.asked.length && /PermissionError.*Python can't reach the person's files in this browser/.test(r.text) && r.text.includes(`[the person's files aren't at ${CLOUD_ROOT} in this browser: use the read and write tools]`)),
      `an agent's Python ${shares ? "asks the page for the person's files, through its frame" : "is told that the person's files can't be reached here, never an empty folder"}: ${J(r)}`);
  });

  // ---- 5. an agent's Python, never outside the frame: two calls of each tool, each answered as not run
  const agents = (p) => p.evaluate(async () => {
    const m = await import("/agents/open-models.js"), folder = { path: "/Agents/x 1", address: "browser:/Agents/x 1/", files: async () => [], save: async () => ({ shown: "", ok: false }) }, out = [];
    for (let i = 0; i < 2; i++) out.push(["run_python", await m.runPython(folder, "print(6 * 7)")], ["notebook_check", await m.runCells(["print(6 * 7)"])]);
    return { out, plain: window.__plain.length };
  });
  const refusedAll = (r, why) => r.plain === 0 && r.out.length === 4 && r.out.every(([tool, x]) => { const t = tool === "run_python" ? x.isError && x.text : x.refused; return typeof t === "string" && /^not run: an agent's Python runs only in its sandbox/.test(t) && why.test(t) && /What helps:/.test(t); });
  row("an agent, the frame's page can't be had", async (p, ctx) => {
    await ctx.route(RUNNER, (route) => route.abort());
    await p.goto(`${site}/`);
    const r = await agents(p);
    ok(refusedAll(r, /couldn't be loaded from the site just now/), "an agent's Python where the frame's page can't be had: run_python and notebook_check, twice each, not run, and no plain worker: " + J(r));
    await ctx.unroute(RUNNER);
    const back = await agents(p);
    ok(back.plain === 0 && back.out.every(([t, x]) => (t === "run_python" ? x.text === "42" : x[0]?.ok)), "...and once it can, they run, in it: " + J(back));
  });
  row("an agent, offline", async (p, ctx) => {
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => false, configurable: true }));
    await ctx.route(RUNNER, (route) => route.abort());
    await p.goto(`${site}/`);
    const r = await agents(p);
    ok(refusedAll(r, /while this browser is offline/), "an agent's Python offline, after the frame was given up for the page's next interpreters: not run, each time: " + J(r));
  });
  row("an agent, a page that isn't isolated", async (p, ctx) => {
    await ctx.addInitScript(() => Object.defineProperty(globalThis, "crossOriginIsolated", { value: false }));
    await p.goto(`${site}/`);
    const r = await agents(p);
    ok(refusedAll(r, /can't start in this browser/), "an agent's Python in a page that isn't cross-origin isolated: not run, each time: " + J(r));
  });
  row("an agent, ?runner=0 on this computer", async (p) => {
    await p.goto(`${site}/?runner=0`);
    const r = await agents(p);
    ok(r.plain > 0 && r.out.every(([t, x]) => (t === "run_python" ? x.text === "42" : x[0]?.ok)), "(the tests' ?runner=0, on this computer's own address, is the one exception: it runs, in a plain worker: " + J(r) + ")");
  });
  // (an agent's run of the notebook: in the front page's pane as run_notebook does it (page/agent-pane.ts,
  // workspace/run-verbs.ts), and in the notebook page; there with a new notebook of one cell)
  const agentFront = (p) => p.evaluate(async () => {
    const r = window.__sbTestPageRun["/one.ipynb"](), said = [], i = await r.inputs();
    try { return i === "fallback" ? i : { ...(await r.cell(i.cells[0].id, { add: (t) => said.push(t) })), said: said.join("") }; } finally { r.close(); }
  });
  const agentPage = (p, one) => p.evaluate(async (id) => {
    const R = await window.__agentRunsFor(), M = await R.load(), h = R.host(), path = await h.ws.pathOf("notebook", id);
    const g = { id: "a".repeat(32), agent: "Test agent", client: "test", folders: ["/"], write: true, run: true, expires: null, created: 0, lastUsed: 0 };
    const r = await M.run("workspace.run_notebook", { path }, { agent: "Test agent", actor: "agent:Test-agent", grant: g, live: () => true, why: () => "", grantNow: () => g, onChange: () => () => {} }, h, { current: null, show() {}, hide() {} }).then((r) => r, (e) => ({ threw: e.code, message: e.message }));
    return { ok: r.ok, reason: r.reason, cells: r.cells, threw: r.threw, message: r.message };
  }, one);
  const fresh1 = async (p, code) => {
    await p.evaluate(() => document.querySelector("#filemenu [data-f=new]").click());
    await p.waitForFunction(() => document.querySelectorAll(".cell").length === 1 && !document.querySelector(".cell textarea").value, null, { timeout: 30000 });
    return p.evaluate(async (code) => { const n = window.sagebrush.notebook; await n.applyEdits({ set: [{ id: n.cells()[0].id, code }] }, { run: false }); await n.saved(); return window.sagebrush.imagesTest.ref(); }, code);
  };
  // (every new interpreter tries the frame anew while the browser is online. Where its page can't be had each time, the
  //  person presses Run again once, not after every restart; an agent's run never goes on outside it)
  for (const at of ["the front page", "the notebook page"]) row(`${at}: the frame's page can't be had, online, restart after restart`, async (p, ctx) => {
    let away = true;
    await ctx.route(RUNNER, (route) => (away ? route.abort() : route.continue()));
    const front = at === "the front page", A = "import time\nprint(time.time_ns())", RAN = /^\d{15,}$/, NOT = /^This code wasn't run: the sandboxed runner didn't start/;
    let one;
    if (front) await fresh(p, "one", [A]);
    else {
      await p.goto(`${site}/notebook`);
      await p.waitForFunction(() => window.sagebrush?.kernel?.ready, null, { timeout: 90000 });
      one = await fresh1(p, A);
      await p.waitForFunction(() => window.sagebrush.kernel.ready, null, { timeout: 60000 });
    }
    const now = async () => (front ? { ...(await shows(p)), time: await p.evaluate((PANE) => document.querySelector(`${PANE} .nb-root .cell .time`).textContent, PANE) } : p.evaluate(() => { const c = document.querySelector(".cell"), line = document.querySelector(".runner-plain:not([hidden])"), w = window.sagebrush.kernel.worker; return { frames: w?.frame && !w.inner ? 1 : 0, out: c.querySelector(".out").textContent.trim(), time: c.querySelector(".time").textContent, busy: c.matches(".running, .queued"), line: line?.textContent ?? "", plain: window.__plain.length }; }));
    const over = async () => { await wait(300); let s; for (const t = Date.now(); Date.now() - t < 60000; await wait(200)) if (!(s = await now()).busy) break; await wait(500); return now(); };
    const go = () => (front ? press(p) : p.evaluate(() => document.querySelector(".cell .runb").click()));
    // (Run pressed while the new interpreter still waits for the frame)
    const restart = () => (front ? click(p, "restart") : p.evaluate(() => window.sagebrush.kernel.restart()));
    const agent = () => (front ? agentFront(p) : agentPage(p, one));
    if (front) {
      await go();
      const first = await over();
      ok(NOT.test(first.out) && first.plain === 1, `${at}: the first run that finds out isn't run, and says so: ${J(first)}`);
    }
    const seen = [];
    for (let i = 0; i < 2; i++) {
      const before = await now();
      await restart();
      await go();
      const s = await over();
      seen.push({ ...s, plain: s.plain - before.plain, ran: RAN.test(s.out) && s.out !== before.out });
    }
    ok(seen.every((s) => s.ran && s.plain === 1 && s.line === LINE), `${at}: the frame's page can't be had, online: after each restart one Run runs, with the line: ${J(seen)}`);
    await restart();
    const r = await agent(), told = J(r);
    ok((front ? r.status === "stopped" && !r.said : r.ok === false && r.cells?.[0]?.status === "skipped" && !r.cells[0].out) && /not run: the sandboxed runner didn't start/.test(told), `...an agent's run that waited for the frame isn't run, and the agent is told: ${told}`);
    away = false;
    await restart();
    await go();
    const back = await over(); // (the notebook page's line is also of the notebook it opened with, still outside the frame)
    away = true;
    await restart();
    await go();
    const lost = await over();
    ok(RAN.test(back.out) && back.out !== seen[1].out && back.frames === 1 && (back.line === "" || !front) && lost.frames === 0 && lost.plain === back.plain + 1 && lost.out === back.out && lost.time === "not run", `...had again, in the frame; and then not: said anew: ${J([back, lost])}`);
  });
  // (Stop while a new interpreter starts, whatever the one before was: what waits for it never runs, neither in the frame,
  //  which may only be slow, nor in the page's own worker after it, and every cell keeps the output it has)
  const CELLS = [1, 2, 3].map((n) => `import time\nprint(${n}, time.time_ns())`);
  // (a notebook of those cells at `at`: what a person does there)
  const looksAt = async (p, at, query = "") => {
    const front = at === "the front page";
    let one;
    p.query = query && `&${query}`;
    // (?runner=0 at the front page's own address is the notebook page's: that page at /agents/, then)
    if (front) await fresh(p, "one", CELLS, query ? `${dist}/agents/` : undefined);
    else {
      await p.goto(`${site}/notebook${query && `?${query}`}`);
      await p.waitForFunction(() => window.sagebrush?.kernel?.ready, null, { timeout: 90000 });
      one = await fresh1(p, CELLS[0]);
      await p.evaluate(async (more) => { const n = window.sagebrush.notebook; await n.applyEdits({ insert: more.map((code) => ({ code })) }, { run: false }); await n.saved(); }, CELLS.slice(1));
      await p.waitForFunction(() => window.sagebrush.kernel.ready, null, { timeout: 60000 });
    }
    const root = front ? `${PANE} .nb-root .cell` : ".cell";
    const look = {
      front,
      now: () => p.evaluate((root) => { const cs = [...document.querySelectorAll(root)]; return { outs: cs.map((c) => c.querySelector(".out").textContent.trim()), busy: cs.some((c) => c.matches(".running, .queued")), plain: window.__plain.length, ran: window.__ran.filter((c) => /time_ns/.test(c)).length }; }, root),
      over: async () => { await wait(300); for (const t = Date.now(); Date.now() - t < 60000; await wait(200)) if (!(await look.now()).busy) break; await wait(500); return look.now(); },
      // (one after another in the page, with nothing between them: "restart", "run" the first cell, "runall", "stop")
      press: (...what) => p.evaluate(([what, root, PANE, front]) => {
        const named = (n) => document.querySelector(front ? `${PANE} [data-nb="${n}"], [data-nb="${n}"]` : `#${n}`);
        for (const w of what) w === "run" ? document.querySelector(root).querySelector(".runb").click() : w === "restart" && !front ? window.sagebrush.kernel.restart() : named(w).click();
      }, [what, root, PANE, front]),
      // (the outputs in the file)
      file: async () => {
        if (front) return (await allDone(p, "one")).file;
        await p.evaluate(() => window.sagebrush.notebook.saved());
        await p.goto(`${site}/notebook${query && `?${query}`}`);
        await p.waitForFunction(() => window.sagebrush?.kernel?.ready, null, { timeout: 90000 });
        await p.evaluate((id) => window.sagebrush.open(id), one);
        await p.waitForFunction((A) => document.querySelector(".cell textarea")?.value === A, CELLS[0], { timeout: 30000 });
        await wait(500);
        return (await look.now()).outs;
      },
    };
    return look;
  };
  const DONE3 = (s) => s.outs.length === 3 && s.outs.every((o, i) => new RegExp(`^${i + 1} \\d{15,}$`).test(o));
  for (const at of ["the front page", "the notebook page"]) row(`${at}: Stop while a new interpreter waits for the frame`, async (p, ctx) => {
    // (how long the frame's page takes, or null: it can't be had)
    let slow = null;
    await ctx.route(RUNNER, async (route) => { if (slow === null) return route.abort(); await wait(slow); await route.continue().catch(() => {}); });
    const look = await looksAt(p, at), { now, over, press } = look;
    // (Chromium gives the frame up 3 s after its error page, the others after 5 s: Stop comes within the 2 s before)
    const mid = ENGINE === "chromium" ? 1800 : 3800;
    if (look.front) { await press("run"); await over(); }
    await press("runall");
    const had = await over();
    ok(DONE3(had) && had.plain > 0, `${at}: the frame can't be had, and a Run all after that was said runs: ${J(had)}`);
    for (const [what, name] of [["run", "Run"], ["runall", "Run all"]]) {
      const before = await now();
      await press("restart", what);
      await wait(mid);
      const waits = await now();
      await press("stop");
      await wait(9000);
      const s = await now();
      ok(waits.busy && !s.busy && J(s.outs) === J(before.outs) && s.ran === before.ran, `...restart, ${name}, Stop while it waits: nothing runs, nor later in the page's own worker: ${J([before, waits, s])}`);
    }
    const before = await now();
    await press("restart", "run");
    await wait(mid);
    await press("stop", "run");
    const again = await over();
    ok(again.outs[0] !== before.outs[0] && DONE3(again) && J(again.outs.slice(1)) === J(before.outs.slice(1)) && again.ran === before.ran + 1, `...Stop, and Run again at once: that one runs, once: ${J([before, again])}`);
    slow = 1500;
    await press("restart", "runall");
    await wait(1200);
    await press("stop");
    await wait(9000);
    const late = await now();
    ok(!late.busy && J(late.outs) === J(again.outs) && late.ran === again.ran, `...Stop while the frame is only slow: nothing runs in it: ${J([again, late])}`);
    const file = await look.file();
    ok(J(file) === J(again.outs), `...and the file has every output still: ${J(file)}`);
  });
  for (const at of ["the front page", "the notebook page"]) row(`${at}: Stop while a plain interpreter starts after another`, async (p) => {
    const look = await looksAt(p, at, "runner=0"), { now, over, press } = look;
    await press("runall");
    const had = await over();
    const seen = [];
    for (const what of ["run", "runall"]) {
      await press("restart", what, "stop");
      await wait(4000);
      seen.push(await now());
    }
    ok(DONE3(had) && seen.every((s) => !s.busy && J(s.outs) === J(had.outs) && s.ran === had.ran), `${at}: without the frame, restart, Run (and Run all), Stop at once: nothing runs: ${J([had, ...seen])}`);
    await press("run");
    const next = await over();
    ok(next.ran === had.ran + 1 && next.outs[0] !== had.outs[0] && DONE3(next), `...and the next Run runs, once: ${J(next)}`);
  });
  // (its run may start the interpreter anew itself, its permissions widened since it started: offline by then, the frame
  //  given up for another notebook, that one would be outside it)
  for (const at of ["the front page", "the notebook page"]) row(`an agent, ${at}: offline, the notebook's permissions widened since it started`, async (p, ctx) => {
    let away = false;
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => !window.__away, configurable: true }));
    await ctx.route(RUNNER, (route) => (away ? route.abort() : route.continue()));
    const leave = async () => { away = true; await p.evaluate(() => { window.__away = true; }); };
    const A = "print(6 * 7)", B = "print(6 * 8)", WHY = "this browser can't start the sealed frame its code runs in";
    if (at === "the front page") {
      await fresh(p, "one", [A]);
      const first = await run(p, "42");
      await leave();
      await make(p, "two", [B]);
      await open(p, "two", B);
      await press(p);
      const gave = await until(p, (s) => !s.busy && s.plain === 1, 30000);
      await open(p, "one", A);
      const agent = () => agentFront(p);
      const same = await agent();
      ok(first.plain === 0 && gave.plain === 1 && same.status === "ok" && same.said === "42\n", `${at}: offline, an agent's run in the interpreter still in its frame: ${J([gave, same])}`);
      // (each notebook that was open here has a menu of its own: this one's)
      for (let i = 0; i < await p.evaluate(() => document.querySelectorAll('[data-f="permissions"]').length); i++) {
        await p.evaluate((i) => document.querySelectorAll('[data-f="permissions"]')[i].click(), i);
        if (await p.evaluate(() => /"one/.test(document.querySelector("dialog.nb-perms[open]").textContent))) await p.click('dialog.nb-perms button:text-is("Allow file changes anywhere")');
        await p.click('dialog.nb-perms button:text-is("Close")');
      }
      const r = await agent(), after = await shows(p), next = await agent();
      ok(r.status === "stopped" && r.ends?.trim() === `not run: ${WHY}` && !/42/.test(r.said) && after.plain === 1 && next === "fallback", `...its permissions widened: not run, the agent is told, and no plain worker: ${J([r, after, next])}`);
      const own = await run(p, "42");
      ok(own.out === "42" && own.plain === 2 && own.line === LINE, `...and the person's own Run runs it, with the line: ${J(own)}`);
      return;
    }
    await p.goto(`${site}/notebook`);
    const ready = () => p.waitForFunction(() => window.sagebrush?.kernel?.ready, null, { timeout: 90000 });
    await ready();
    const one = await fresh1(p, A);
    await ready();
    const where = () => p.evaluate(() => ({ plain: window.__plain.length, frame: !!window.sagebrush.kernel.worker?.frame && !window.sagebrush.kernel.worker.inner, out: document.querySelector(".cell .out").textContent.trim(), line: document.querySelector(".runner-plain:not([hidden])")?.textContent ?? "" }));
    const agent = () => agentPage(p, one);
    const before = await agent();
    await leave();
    await fresh1(p, B);
    await p.waitForFunction(() => window.__plain.length === 1, null, { timeout: 60000 });
    await p.evaluate((id) => window.sagebrush.open(id), one);
    await p.waitForFunction((A) => document.querySelector(".cell textarea")?.value === A, A, { timeout: 30000 });
    const same = await agent(), kept = await where();
    ok(before.cells?.[0]?.out === "42\n" && same.cells?.[0]?.out === "42\n" && kept.plain === 1 && kept.frame, `${at}: offline, an agent's run in the interpreter still in its frame: ${J([before, same, kept])}`);
    await p.evaluate(() => document.querySelector("#permsmenu").click());
    await p.click("#filesperm");
    await p.click('#permsdlg button[aria-label="Close"]');
    const r = await agent(), after = await where();
    ok(r.ok === false && r.cells?.[0]?.status === "skipped" && !r.cells[0].out && r.reason === `code cell 1 not run: ${WHY}` && after.plain === 1, `...its permissions widened: not run, the agent is told, and no plain worker: ${J([r, after])}`);
    await p.evaluate(() => void window.sagebrush.notebook.runAll());
    await p.waitForFunction(() => window.__plain.length === 2 && window.sagebrush.kernel.ready && document.querySelector(".cell .out").textContent.trim() === "42" && !document.querySelector(".cell.running, .cell.queued"), null, { timeout: 60000 });
    const own = await where();
    ok(!own.frame && own.line === LINE, `...and the person's own Run runs it, with the line: ${J(own)}`);
  });
  // (a few at a time)
  const go = async () => { for (let f; (f = rows.shift()); ) await f(); };
  await Promise.all([go(), go(), go(), go()]);
} catch (e) {
  failures++;
  console.log("FAIL", e?.stack ?? e);
} finally {
  await browser?.close();
  for (const s of servers) s.kill();
}
console.log(failures ? `${failures} of ${count} failed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
