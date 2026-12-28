// ci: inline (ci.yml's webkit job: its Firefox step, and its WebKit step)
// Code runs in the sandboxed runner in Firefox and WebKit as in Chromium (web/notebook/runner-browser.js, web/csp.ts,
// web/runner/index.html): against the share API in Miniflare (web/share/serve-dev.mjs) and web/dist, in a fresh profile,
//   1. a shared notebook's page: Run all runs it, in the runner frame (sandbox="allow-scripts", no plain worker), whose
//      origin is opaque, with no storage, no cookies and no reach into the page; the runner's page says CORP;
//   2. the notebook page: a new notebook's cell runs, in the runner frame, never refused for want of one ("This
//      notebook can't run here", what Firefox and Safari said on every cell before: no runner was tried there);
//   3. WebKit only: the runner's worker is a data: one (WebKit refuses a blob: worker in the frame, under its COEP), and
//      from inside it there is no fetch, WebSocket, IndexedDB or script to load, where the page's own worker finds
//      them; a browser that doesn't say it is WebKit tries the blob: worker first, and runs, in the data: one if that is
//      refused;
//   4. a person's own new notebook, and a shared one, when the runner is slow, fails or can't be had (runner-worker.js):
//      the interpreter's script, or its first word, held back 15 s: sealed all the same, and the right output; a runner
//      that says its interpreter can't start: said, nothing run, no plain worker, the outputs kept; one that says nothing
//      more: waited for, and Stop works; a runner page that can't be had (or an error page in its place, or offline with
//      the service worker): the person's own notebook runs in a plain worker, with the line that says so, which moves
//      nothing; a shared one doesn't run.
//   5. what an interpreter without shared memory (WebKit 27.2) can't do is said before it is asked for: Stop's words, input(),
//      a cocalc.ai project's files, an older interpreter's script beside this page, or one that never answers, too; and nothing changes where memory
//      is shared.
//   BROWSER=firefox|webkit|chromium PLAYWRIGHT=<playwright's dir> node web/share/test-runner-engines.mjs   (CHROME=... for chromium)
import { createRequire } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startDev } from "./serve-dev.mjs";

const ENGINE = process.env.BROWSER ?? "firefox";
const require = createRequire(join(process.env.PLAYWRIGHT ?? process.cwd(), "package.json"));
let pw;
try { pw = require("playwright-core"); } catch { pw = require("playwright"); }
const A = "77777777-dddd-4777-8777-777777777777";
const dev = await startDev({ sitePort: 0, filesPort: 0, limits: { [A]: { tier: "dev", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false } } });
const J = JSON.stringify;
const sha = (b) => createHash("sha256").update(b).digest("hex");
let failures = 0, count = 0;
const ok = (c, msg) => { count++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
let browser;
try {
  // (a share, published through the API as the page publishes it)
  const signed = await fetch(dev.site + "/auth/dev", { method: "POST", headers: { origin: dev.site, "content-type": "application/json" }, body: J({ token: "dev-token", account_id: A }) });
  const cookie = signed.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const api = (p, m, b, t = "application/json") => fetch(dev.site + p, { method: m, headers: { origin: dev.site, cookie, "content-type": t }, body: b });
  const nb = Buffer.from(J({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: 3, outputs: [{ output_type: "stream", name: "stdout", text: ["saved\n"] }], source: "print(6 * 7)" }] }));
  await api("/api/share/check", "POST", J({ blobs: [{ sha256: sha(nb), size: nb.length }] }));
  await api(`/api/share/blob/${sha(nb)}`, "PUT", nb, "application/octet-stream");
  const id = (await (await api("/api/share/first-upload", "POST", J({ title: "Engines", license: "MIT", files: [{ path: "n.ipynb", sha256: sha(nb), size: nb.length }], attempt: randomBytes(16).toString("hex") }))).json()).collection;
  ok(/^[a-z2-7]{12}$/.test(id ?? ""), `(a share published: ${id})`);
  const corp = (await fetch(dev.site + "/runner/")).headers.get("cross-origin-resource-policy");
  ok(corp === "cross-origin", `the runner's page says Cross-Origin-Resource-Policy: cross-origin (${corp}): an isolated page can embed it in Firefox`);

  browser = await pw[ENGINE].launch(ENGINE === "chromium" && process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : {});
  const page = await (await browser.newContext()).newPage();
  const blocked = [];
  page.on("console", (m) => { if (/blocked|Cross-Origin-Resource-Policy/i.test(m.text())) blocked.push(m.text().slice(0, 200)); });
  ok(true, `(${ENGINE} ${browser.version()})`);

  // ---- 1. the share page
  await page.goto(`${dev.site}/s/${id}`);
  await page.waitForFunction(() => !!window.shared && !!document.querySelector("#nb .cell"), null, { timeout: 60000 });
  const env = await page.evaluate(() => ({ isolated: globalThis.crossOriginIsolated, frames: document.querySelectorAll("iframe[sandbox]").length }));
  ok(env.isolated === true, "the page is cross-origin isolated");
  await page.click("#runall");
  await page.waitForFunction(() => (document.querySelector("#nb .cell .out")?.textContent ?? "").trim() === "42" && !document.querySelector("#nb .cell.running, #nb .cell.queued"), null, { timeout: 60000 }).catch(() => {});
  const ran = await page.evaluate(() => ({ status: document.querySelector("#status")?.textContent ?? "", out: (document.querySelector("#nb .cell .out")?.textContent ?? "").trim(), sandbox: [...document.querySelectorAll("iframe[sandbox]")].map((f) => f.getAttribute("sandbox")), ours: window.shared.kernel.worker?.frame === document.querySelector("iframe[sandbox]"), plain: !!window.shared.kernel.worker?.inner }));
  ok(ran.out === "42" && J(ran.sandbox) === J(["allow-scripts"]) && ran.ours && !ran.plain, "Run all runs the shared notebook, in the runner frame, never a plain worker: " + J(ran));
  ok(!/can't run in this browser|didn't start/.test(ran.status), "...and the page never says this browser can't run it, or that the sandbox didn't start: " + J(ran.status));
  const runner = page.frames().find((f) => /\/runner\/$/.test(f.url()));
  const inside = runner ? await runner.evaluate(() => { const t = (f) => { try { return f(); } catch { return "refused"; } }; return { isolated: self.crossOriginIsolated, origin: self.origin, localStorage: t(() => typeof localStorage.length), indexedDB: t(() => (indexedDB.open("sb-probe"), "opened")), cookie: t(() => typeof document.cookie), page: t(() => typeof parent.document) }; }) : null;
  ok(inside?.isolated === true, "the runner frame is cross-origin isolated, as its shared memory needs");
  ok(!!inside && inside.origin === "null" && inside.localStorage === "refused" && inside.indexedDB === "refused" && inside.cookie === "refused" && inside.page === "refused", "inside the runner frame: an opaque origin, no storage, no cookies, no page: " + J(inside));

  // ---- 2. the notebook page
  const newOwn = async (page) => {
    await page.goto(`${dev.site}/`);
    await page.waitForFunction(() => !!window.sagebrush?.notebook && document.querySelectorAll(".cell").length > 0 && !document.body.classList.contains("opening"), null, { timeout: 90000 });
    await page.evaluate(() => document.querySelector("#filemenu [data-f=new]").click());
    await page.waitForFunction(() => document.querySelectorAll(".cell").length === 1 && !document.querySelector(".cell textarea").value, null, { timeout: 30000 });
  };
  await newOwn(page);
  const perms = await page.evaluate(() => window.sagebrush.permissions?.()?.files);
  const out = await page.evaluate(async () => { const n = window.sagebrush.notebook; const f = n.cells()[0].id; const x = await Promise.race([n.applyEdits({ set: [{ id: f, code: "print(6 * 7)" }] }), new Promise((r) => setTimeout(() => r(null), 90000))]); return x ? String(x.outputs?.[f] ?? "").trim() : "(no answer in 90 s)"; });
  // (the kernel's worker is the runner: its frame is one of the page's sandboxed frames, and it gave up for no other)
  const where = await page.evaluate(() => { const w = window.sagebrush.kernel?.worker; const fs = [...document.querySelectorAll("iframe[sandbox]")]; return { sandbox: fs.map((f) => f.getAttribute("sandbox")), runner: !!w?.frame && fs.includes(w.frame), plain: !!w?.inner, bar: !!document.querySelector("#runbar") }; });
  ok(perms === false && out === "42", `a new notebook, its file changes off (${perms}), runs its cell: ${J(out.slice(0, 200))}`);
  ok(!/can't run here/.test(out) && where.runner && !where.plain && where.sandbox.every((x) => x === "allow-scripts") && !where.bar, "...in the runner frame, never refused, and no run bar: " + J(where));
  ok(blocked.length === 0, "nothing was blocked loading the runner: " + J(blocked));

  // (and sealed: from inside the notebook's interpreter's worker, as an escape would be, its origin is opaque and our own
  // site can't be fetched; "" if it is, else why not)
  const unsealed = async (page) => {
    const inWorkers = page.workers().filter((w) => /^(blob|data):/.test(w.url()));
    if (page.workers().some((w) => /\/sagebrush-worker\.js/.test(w.url()))) return "a plain worker runs";
    if (!inWorkers.length) return "no runner's worker: " + J(page.workers().map((w) => w.url().slice(0, 60)));
    for (const w of inWorkers) {
      const r = await w.evaluate(async (site) => ({ origin: self.origin, site: await fetch(site + "/").then((x) => x.status, () => "refused") }), dev.site);
      if (r.origin !== "null" || r.site !== "refused") return J(r);
    }
    return "";
  };
  const own = await unsealed(page);
  ok(own === "", "...and sealed: inside its interpreter's worker the origin is null, and our own site can't be fetched " + own);

  // ---- 3. WebKit: the runner's worker is a data: one (a blob: worker is refused there under the frame's COEP), and
  // from inside it, as an escape would be, nothing but its own messages: no network, no WebSocket, no storage.  The
  // same probe in the page's own worker (the analyzer, a plain worker of the site's origin) finds them, so the probe
  // can tell.
  if (ENGINE === "webkit") {
    const PROBE = async (site) => {
      const t = async (f) => { try { return await f(); } catch { return "refused"; } };
      return {
        origin: self.origin,
        fetchSite: await t(async () => (await fetch(site + "/")).status),
        fetchFile: await t(async () => (await fetch(site + "/sagebrush-worker.js")).status),
        fetchElsewhere: await t(async () => (await fetch("https://example.com/")).status),
        webSocket: await t(() => new Promise((res) => { const s = new WebSocket(site.replace(/^http/, "ws") + "/"); s.onopen = () => res("open"); s.onerror = () => res("refused"); s.onclose = () => res("refused"); })),
        indexedDB: await t(() => new Promise((res) => { const q = indexedDB.open("sb-probe"); q.onsuccess = () => res("opened"); q.onerror = () => res("refused"); })),
        importScripts: await t(() => (importScripts(site + "/sagebrush-analyze.js"), "loaded")),
      };
    };
    const probe = async (w) => w.evaluate(`(${PROBE})(${J(dev.site)})`);
    // (the runners' workers: every data: worker (the page's runner frames: the kernel's, and the notebook's other one);
    // the page's: the analyzer, by its own URL.  The control can't open a WebSocket either (the dev server takes none)
    // or reach elsewhere (no network here): its fetches, IndexedDB and script are what tell the probe apart)
    const runnerWorkers = page.workers().filter((w) => w.url().startsWith("data:"));
    const analyzer = page.workers().find((w) => w.url() === dev.site + "/sagebrush-analyze.js");
    ok(runnerWorkers.length >= 1, `the runners' workers are data: ones: ${J(page.workers().map((w) => w.url().slice(0, 40)))}`);
    const refused = (x) => x === "refused";
    for (const [i, w] of runnerWorkers.entries()) {
      const r = await probe(w);
      ok(r.origin === "null" && refused(r.fetchSite) && refused(r.fetchFile) && refused(r.fetchElsewhere) && refused(r.webSocket) && refused(r.indexedDB) && refused(r.importScripts), `inside runner worker ${i + 1}: an opaque origin, no fetch (the site, its files, elsewhere), no WebSocket, no IndexedDB, no script loaded: ` + J(r));
    }
    const c = analyzer ? await probe(analyzer) : null;
    ok(!!c && c.origin === dev.site && c.fetchSite === 200 && c.fetchFile === 200 && c.indexedDB === "opened" && c.importScripts === "loaded", "control, the page's own worker: the same probe finds the site, its files, IndexedDB and a script: " + J(c));

    // a browser that says it isn't WebKit gets the blob: worker first; refused (WebKit before 27.2), the frame starts the
    // data: one
    const fresh = await browser.newContext();
    await fresh.addInitScript(() => { Object.defineProperty(Navigator.prototype, "userAgentData", { value: { brands: [] }, configurable: true }); });
    const p2 = await fresh.newPage();
    const coep = [];
    p2.on("console", (m) => { if (/Cross-Origin-Embedder-Policy/.test(m.text())) coep.push(m.text().slice(0, 120)); });
    await p2.goto(`${dev.site}/s/${id}`);
    await p2.waitForFunction(() => !!window.shared && !!document.querySelector("#nb .cell"), null, { timeout: 60000 });
    await p2.click("#runall");
    await p2.waitForFunction(() => (document.querySelector("#nb .cell .out")?.textContent ?? "").trim() === "42", null, { timeout: 60000 }).catch(() => {});
    const out2 = await p2.evaluate(() => (document.querySelector("#nb .cell .out")?.textContent ?? "").trim());
    const kinds = p2.workers().map((w) => w.url().slice(0, 5)).filter((u) => u === "blob:" || u === "data:");
    ok(out2 === "42" && J(kinds) === J([coep.length ? "data:" : "blob:"]), `the blob: worker first, ${coep.length ? `refused (${coep.length} COEP refusals), then the data: one` : "not refused"}, runs the notebook: ${J([out2, kinds])}`);
    await fresh.close();
  }

  // ---- 4. a runner that is slow, fails or can't be had
  const RUNNER = /\/runner\/$/, SCRIPT = /\/sagebrush-worker\.js$/, HELD = 15000;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // (a runner page of the test's: `answer`, what it does with the port it is sent; as today's says first that it is here,
  // or, `old`, as an older build's does not)
  const stub = (answer, old = false) => (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: `<!doctype html><script>${old ? "" : 'parent.postMessage({ sagebrushRunnerHere: 1 }, "*");'} addEventListener("message", (e) => { if (e.data?.sagebrushRunner !== 1) return; const port = e.ports[0]; ${answer} });</script>` });
  // (the site's own runner page, its worker's messages held back until HELD after its start)
  const lateWorker = async (route) => {
    const r = await route.fetch(), html = await r.text();
    const at = "const onMessage = (m) => {";
    if (!html.includes(at)) throw new Error("the runner page's onMessage wasn't found");
    const headers = { ...r.headers(), "content-security-policy": r.headers()["content-security-policy"].replace(/'sha256-[^']+'/g, "'unsafe-inline'") };
    delete headers["content-length"];
    await route.fulfill({ status: 200, headers, body: html.replace(at, `const held = new Promise((r) => setTimeout(r, ${HELD})), onMessage = (m) => void held.then(() => heardLate(m)); const heardLate = (m) => {`) });
  };
  const lateScript = async (route) => { await wait(HELD); await route.continue(); };
  // (a page in a profile of its own, no service worker, `routes` in the way)
  const fresh = async (routes, opts = {}) => {
    const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
    for (const [at, f] of routes) await ctx.route(at, f);
    const p = await ctx.newPage();
    return { ctx, p };
  };
  // (what a page shows, the notebook page or the shared one: its first cell, its status, the line, its kernel's worker)
  const shows = (p) => p.evaluate(() => { const k = window.shared?.kernel ?? window.sagebrush.kernel, c = document.querySelector(".cell"), line = document.querySelector(".runner-plain"); return { out: c.querySelector(".out").textContent.trim(), time: c.querySelector(".time")?.textContent ?? "", waits: c.classList.contains("queued") || c.classList.contains("running"), status: document.querySelector("#status").textContent, line: line && !line.hidden ? line.textContent : "", plain: !!(k.worker?.inner || k.worker?.gaveUp), ready: k.ready }; });
  const press = (p) => p.evaluate(() => { void (window.sagebrush?.notebook ?? null)?.runAll?.(); if (window.shared) document.querySelector("#runall").click(); });
  const write = (p, code) => p.evaluate(async (code) => { const n = window.sagebrush.notebook; await n.applyEdits({ set: [{ id: n.cells()[0].id, code }] }, { run: false }); }, code);
  const until = async (p, f, ms) => { let s; for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (f((s = await shows(p)))) break; return s; };
  const plainWorker = (p) => p.workers().some((w) => /\/sagebrush-worker\.js/.test(w.url()));
  const LINE = "Running without the sandbox (offline)", STARTING = "Python is starting…";
  const openShared = async (p) => { await p.goto(`${dev.site}/s/${id}`); await p.waitForFunction(() => !!window.shared && !!document.querySelector("#nb .cell"), null, { timeout: 60000 }); };
  const openOwn = async (p) => { await newOwn(p); await write(p, "print(6 * 7)"); };
  const row = async (name, routes, f, opts) => {
    const { ctx, p } = await fresh(routes, opts);
    try { await f(p, ctx); } catch (e) { ok(false, `${name}: ${String(e?.message ?? e).slice(0, 300)}`); } finally { await ctx.close(); }
  };
  const FAILS = 'port.postMessage({ runnerError: "no shared memory" });';
  const rows = [];
  for (const [what, open] of [["a person's own notebook", openOwn], ["a shared notebook", openShared]]) {
    const mine = open === openOwn;
    for (const [held, routes] of [["the interpreter's script held back 15 s", [[SCRIPT, lateScript]]], ["the interpreter's first word held back 15 s", [[RUNNER, lateWorker]]]]) rows.push(row(`${what}, ${held}`, routes, async (p) => {
      await open(p);
      await press(p);
      const slow = await until(p, (s) => s.status === STARTING && s.waits, 10000);
      const s = await until(p, (s) => s.out === "42", 60000);
      const why = await unsealed(p);
      ok(slow.status === STARTING && slow.waits && s.out === "42" && !s.plain && s.line === "" && why === "", `${what}, ${held}: "${STARTING}", then the right output, sealed: ${J([slow.status, s, why])}`);
    }));
    for (const [which, old] of [["", false], [", from a runner page of an older build", true]]) rows.push(row(`${what}, a runner that fails${which}`, [[RUNNER, stub(FAILS, old)]], async (p) => {
      await open(p);
      await press(p);
      const s = await until(p, (s) => !s.waits && (mine ? s.out !== "" : /didn't start/.test(s.status)), 20000);
      await wait(4000);
      const later = await shows(p);
      ok(!plainWorker(p) && !later.plain && !later.ready && later.line === "", `${what}, a runner that says its interpreter can't start${which}: no plain worker: ${J(later)}`);
      ok(mine ? /couldn't start in its sandbox \(no shared memory\)/.test(s.status) && /^This code wasn't run: Python couldn't start in its sandbox \(no shared memory\)/.test(s.out) : s.status.startsWith("Sagebrush's sandbox didn't start in this browser") && !/workspace/.test(s.status) && s.out === "saved", `...${mine ? "the error on the page and at the cell" : "said, the saved output kept"}: ${J(s)}`);
      if (mine) return;
      await press(p);
      await wait(1000);
      ok((await shows(p)).out === "saved", "...and kept when Run all is pressed again");
    }));
    rows.push(row(`${what}, a runner that says nothing more`, [[RUNNER, stub("port.postMessage({ runnerReady: true });")]], async (p) => {
      await open(p);
      await press(p);
      await wait(14000);
      const s = await shows(p);
      ok(!plainWorker(p) && !s.plain && s.line === "" && s.waits && s.status === STARTING, `${what}, a runner whose interpreter says nothing for 14 s: waited for, never a plain worker: ${J(s)}`);
      await p.evaluate(() => (window.shared?.kernel ?? window.sagebrush.kernel).interrupt());
      const st = await until(p, (s) => !s.waits, 5000);
      ok(!st.waits && !st.plain, "...and Stop ends the wait: " + J(st));
    }));
    for (const [why, answer] of [["can't be had", (route) => route.abort()], ["is an error page", (route) => route.fulfill({ status: 500, contentType: "text/html", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: "<!doctype html><p>error" })]]) rows.push(row(`${what}, a runner page that ${why}`, [[RUNNER, answer]], async (p) => {
      await open(p);
      if (!mine) {
        await press(p);
        const s = await until(p, (s) => /didn't start/.test(s.status), 20000);
        return ok(!plainWorker(p) && s.status.startsWith("Sagebrush's sandbox didn't start in this browser") && s.out === "saved", `${what}, a runner page that ${why}: nothing runs, said, the saved output kept: ${J(s)}`);
      }
      await until(p, (s) => s.ready, 30000);
      await press(p);
      const s = await until(p, (s) => s.out === "42", 20000);
      ok(s.out === "42" && s.plain && s.line === LINE, `${what}, a runner page that ${why}: a plain worker, and the line says so: ${J(s)}`);
      // (nothing moves for the line: every other element of the page's top where it was, wide, narrow and as a phone's)
      for (const [width, height, phone] of [[1280, 800], [800, 800], [390, 800], [390, 800, true]]) {
        await p.setViewportSize({ width, height });
        if (phone) await p.evaluate(() => document.documentElement.classList.add("phone"));
        const moved = await p.evaluate(() => {
          const line = document.querySelector(".runner-plain"), at = () => [...document.querySelectorAll("header *, .bar, .bar *, .cell")].filter((e) => e !== line && e.id !== "status").map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.className || e.tagName, r.x, r.y, r.width, r.height].join(" "); });
          const box = line.getBoundingClientRect(), shown = at();
          const seen = [box.y + 1, box.bottom - 1].every((y) => document.elementFromPoint(box.x + box.width / 2, y) === line);
          line.hidden = true;
          const hidden = at();
          line.hidden = false;
          return { moved: shown.filter((x, i) => x !== hidden[i]).slice(0, 5), seen, inside: box.width > 0 && box.x >= 0 && box.right <= innerWidth };
        });
        ok(moved.moved.length === 0 && moved.inside && moved.seen, `...at ${width} px${phone ? ", a phone's layout," : ""} the line is on the page, and nothing moves for it: ${J(moved)}`);
        if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `${ENGINE}-${width}${phone ? "-phone" : ""}.png`), clip: { x: 0, y: 0, width, height: 300 } });
      }
    }));
  }
  // (an own notebook with an output, reopened where the runner fails: Run keeps it)
  rows.push(row("an output kept", [], async (p, ctx) => {
    await openOwn(p);
    await press(p);
    await until(p, (s) => s.out === "42", 60000);
    await wait(2000);
    await ctx.route(RUNNER, stub(FAILS));
    await p.reload();
    await p.waitForFunction(() => document.querySelector(".cell .out")?.textContent.trim() === "42" && !document.body.classList.contains("opening"), null, { timeout: 60000 });
    await press(p);
    await wait(1000);
    const s = await until(p, (s) => !s.waits && /^error: /.test(s.status), 20000);
    ok(s.out === "42" && /^stale/.test(s.time) && /no shared memory/.test(s.status) && !s.waits, "a person's own notebook with an output, where the runner then fails: Run all keeps the output, still stale, and the page says why: " + J(s));
  }));
  // (what an interpreter that shares no memory with its frame can't do (WebKit 27.2) is said, and before it is asked for;
  // where it shares memory, Stop interrupts and its words stay as they were)
  const KEEPS = "Interrupt the running program (KeyboardInterrupt; variables are kept)", RESTARTS = /Python restarts and its variables will be gone/;
  const shares = (p) => p.evaluate(() => { const k = window.shared?.kernel ?? window.sagebrush.kernel; return !!(k.interruptFlag || k.worker?.interrupt); });
  const stopSays = (p) => p.evaluate(() => { const b = document.querySelector("#stop"), n = b.querySelector("small"), c = document.querySelector(".cell .runb"); return { title: b.title, html: b.innerHTML, note: n && n.getClientRects().length ? n.textContent : "", cell: c.title, hidden: b.hidden }; });
  // (after the others, by itself: a Stop has 2 s to interrupt, and a dozen interpreters starting at once can take them)
  const stopRow = () => row("Stop's words, and input()", [], async (p) => {
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    const can = await shares(p);
    ok(can || ENGINE === "webkit", `(${ENGINE}: Stop ${can ? "interrupts" : "restarts Python"} here)`);
    const generation = await p.evaluate(() => window.sagebrush.kernel.generation);
    await write(p, "kept = 41\nwhile True: pass");
    await press(p);
    await until(p, (s) => s.waits && s.time !== "", 20000);
    await wait(1500);
    const said = await stopSays(p);
    await p.setViewportSize({ width: 390, height: 800 });
    await p.evaluate(() => document.documentElement.classList.add("phone"));
    const phone = await p.evaluate(() => { const r = document.querySelector("#stop").getBoundingClientRect(); return { in: r.width > 0 && r.x >= 0 && r.right <= innerWidth, h: r.height, others: Math.max(...[...document.querySelectorAll(".bar #add, .bar #filebtn, .bar #morebtn")].map((b) => b.getBoundingClientRect().height)) }; });
    const phoneSaid = await stopSays(p);
    if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `${ENGINE}-stop-phone.png`) });
    await p.evaluate(() => document.documentElement.classList.remove("phone"));
    await p.setViewportSize({ width: 1280, height: 800 });
    if (can) ok(said.title === KEEPS && said.html === "■ Stop" && phoneSaid.html === "■ Stop" && !RESTARTS.test(said.cell), "Stop, which interrupts here, says what it said: " + J([said, phoneSaid.note]));
    else {
      ok(RESTARTS.test(said.title) && RESTARTS.test(said.cell) && !said.hidden, "Stop, and the cell's, say before they are pressed that Python restarts and its variables will be gone: " + J(said));
      ok(phoneSaid.note === "Python restarts, variables gone" && phone.in && phone.h <= phone.others + 4, "...and on a phone, on the button: " + J([phoneSaid.note, phone]));
    }
    await p.evaluate(() => document.querySelector("#stop").click());
    const st = await until(p, (s) => !s.waits && s.out !== "", 15000);
    // (Firefox often doesn't see the interrupt in a loop's first seconds, and Python is then restarted, which the cell says:
    // so before this row too, issue #26771; there either of the two, said truly, will do until that is repaired)
    const gone = /it did not stop when interrupted, so the interpreter was restarted; variables are gone/, late = can && ENGINE === "firefox" && gone.test(st.out);
    ok(late || (can ? /KeyboardInterrupt/ : /the interpreter was restarted; variables are gone/).test(st.out), `...and so it is${late ? " (Firefox, issue #26771)" : ""}: ${J(st.out.slice(-100))}`);
    await until(p, (s) => s.ready, 60000);
    if (can) {
      // Editing the interrupted cell would remove its definitions. Read kept from a new cell
      // without making the interrupted loop a dependency, then remove it before Run all.
      const after = await p.evaluate(async () => {
        const { notebook, kernel } = window.sagebrush;
        const run = notebook.applyEdits({ insert: [{ code: "print(globals()['kept'] + 1)" }] });
        const x = await Promise.race([run, new Promise(r => setTimeout(() => r(null), 30000))]);
        if (!x) throw Error("The cell after Stop did not finish");
        await notebook.applyEdits({ remove: [x.ids[0]] }, { run: false });
        return { generation: kernel.generation, value: String(x.outputs[x.ids[0]]).trim() };
      });
      ok(after.generation === generation && after.value === "42", `Stop keeps the interpreter and the variable for the next cell: ${J([generation, after])}`);
    }
    await write(p, "print(6 * 7)\nname = input('Name? ')\nprint('got', name)");
    await press(p);
    const s = await until(p, (s) => (can ? /Name\?/ : /EOFError/).test(s.out), 30000);
    if (can) {
      const field = await p.waitForSelector(".cell .out input", { timeout: 10000 }).catch(() => null);
      await field?.fill("Ada");
      await field?.press("Enter");
      const got = await until(p, (s) => /got Ada/.test(s.out), 10000);
      ok(/got Ada/.test(got.out), "input() asks for its line: " + J(got.out));
    } else ok(/input\(\) can't ask for a line here: give the value in the cell instead\./.test(s.out), "input() says it can't ask here, and what to do: " + J(s.out.slice(-160)));
  });
  rows.push(row("a shared notebook's Stop", [], async (p) => {
    await openShared(p);
    const before = await stopSays(p);
    await press(p);
    await until(p, (s) => s.out === "42" && s.ready, 60000);
    const can = await shares(p), said = await stopSays(p);
    ok(can ? J(said) === J(before) : RESTARTS.test(said.title), `a shared notebook's Stop ${can ? "says what it said" : "says Python restarts"}: ${J(said)}`);
  }));
  // (a notebook inside a cocalc.ai project, its session's files a stand-in: read where Python can wait for them; where it
  // can't, the page says so before anything runs, and neither a read nor a write passes for one of the project's)
  const inProject = (ctx) => ctx.addInitScript(() => {
    const calls = (window.__calls = []), stat = { name: "data.txt", isDir: false, size: 6, version: "v1" }, bytes = new TextEncoder().encode("theirs");
    const no = (code) => async (...a) => { calls.push([code, ...a.filter((x) => typeof x === "string")]); throw { code, message: code }; };
    window.__sagebrushProject = { projectId: "P-test", accountId: "A-test", files: {
      list: async (d) => { calls.push(["list", d]); if (d !== "") throw { code: "NOT_FOUND", message: d }; return [stat]; },
      stat: async (f) => { if (f !== "data.txt") throw { code: "NOT_FOUND", message: f }; return stat; },
      read: async (f) => { calls.push(["read", f]); if (f !== "data.txt") throw { code: "NOT_FOUND", message: f }; return { bytes: bytes.slice(), version: "v1", sha256: [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("") }; },
      create: no("create"), writeIfUnchanged: no("writeIfUnchanged"), rename: no("rename"), trash: no("trash"),
    } };
    // (what a screen reader is told)
    window.__told = [];
    new MutationObserver((ms) => { for (const m of ms) if (m.target.nodeType === 1 && m.target.matches(".sbnb-sr")) window.__told.push(m.target.textContent); }).observe(document, { childList: true, subtree: true });
  });
  rows.push(row("a project's files", [], async (p, ctx) => {
    await inProject(ctx);
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    await wait(1000);
    const can = await shares(p), first = await shows(p), AWAY = "Python can't reach this project's files in this browser";
    const run = async (code) => { await write(p, code); await press(p); await wait(500); return until(p, (s) => !s.waits && /AT:|Error/.test(s.out), 60000); };
    if (!can) ok(first.line === AWAY && first.out === "", "a project's notebook, before anything runs: the page says Python can't reach the project's files here: " + J([first.line, first.out]));
    await press(p);
    const plainly = await until(p, (s) => !s.waits && s.out !== "", 60000), told = await p.evaluate(() => window.__told);
    ok(plainly.out === "42" && told.some((t) => /finished$/.test(t)) && !told.some((t) => /error/.test(t)), "...a cell that uses none of them: its own output alone, and finished, no error, to a screen reader: " + J([plainly.out, told]));
    const read = await run("print('AT:' + open('/data.txt').read())");
    if (can) return ok(/AT:theirs/.test(read.out) && first.line === "", "a project's notebook reads the project's file, and no line: " + J([read.out, first.line]));
    if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `${ENGINE}-project.png`) });
    ok(read.out.includes(`PermissionError: [Errno 13] ${AWAY}`) && !/AT:/.test(read.out), "...a read is refused in those words, not as a file that isn't there: " + J(read.out.slice(-200)));
    const wrote = await run("import os, numpy\nopen('/tmp/x', 'w').write('mine')\nprint(open('/tmp/x').read())\nwith open('/out.txt', 'w') as f: f.write('lost')\nprint('AT:saved')");
    const after = await p.evaluate(() => ({ calls: window.__calls.filter((c) => c[0] !== "list" && c[0] !== "read"), saved: document.querySelector("#saved").textContent }));
    ok(/^mine/m.test(wrote.out) && wrote.out.includes(`PermissionError: [Errno 13] ${AWAY}`) && !/AT:/.test(wrote.out) && !after.calls.length && !/wrote|out\.txt/.test(after.saved), "...a write is refused too, never answered as saved, and Python's own scratch and modules work: " + J([wrote.out.slice(-200), after]));
    ok((await shows(p)).line === AWAY, "...and the line stays");
  }));
  // (the interpreter's script is fetched apart from the page: one from before {projectFilesOn}, whose own files a project's
  // notebook would read and write without shared memory, runs nothing there; with it, as it ever did.  Today's, deaf to
  // {projectFiles}, stands in for it (OLD_WORKER: a real one); deaf to the page's question too, it never answers)
  const MINE = "with open('/out.txt', 'w') as f: f.write('mine')\nprint('AT:' + open('/out.txt').read())";
  const deafTo = (test) => async (route) => {
    const r = await route.fetch(), real = process.env.OLD_WORKER && !/check/.test(test);
    await route.fulfill({ response: r, body: real ? readFileSync(process.env.OLD_WORKER, "utf8") : (await r.text()) + `\n;{ const h = self.onmessage; self.onmessage = (e) => { const m = e.data; if (!(m && (${test}))) return h.call(self, e); }; }` });
  };
  const older = deafTo("m.projectFiles"), dumb = deafTo("m.projectFiles || m.check !== undefined");
  const created = (p) => p.evaluate(() => window.__calls.filter((c) => c[0] === "create").length);
  rows.push(row("a project's files, an older interpreter", [], async (p, ctx) => {
    await inProject(ctx);
    await ctx.route(SCRIPT, older);
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    const can = await shares(p);
    await write(p, can ? "print(6 * 7)" : MINE);
    for (const again of ["", ", again"]) {
      await press(p);
      await wait(500);
      const s = await until(p, (s) => !s.waits && s.out !== "", 60000);
      if (can) return ok(s.out === "42", `a project's notebook, an older interpreter that shares memory: it runs as before: ${J(s.out.slice(-200))}`);
      ok(s.out === "Reload the page: Python here is an older version and can't reach this project's files." && !(await created(p)), `a project's notebook, an older interpreter that shares no memory: the code isn't run, and says what to do${again}: ${J(s.out)}`);
    }
    // (its newer script there: the page says what it can't do, set anew by each interpreter)
    await ctx.unroute(SCRIPT, older);
    await write(p, "print(6 * 7)");
    await press(p);
    const s = await until(p, (s) => s.out === "42", 60000);
    ok(s.out === "42" && s.line === "Python can't reach this project's files in this browser", "...and once the script is today's, it runs, with the page's line: " + J([s.out, s.line]));
    await ctx.route(SCRIPT, older);
    await p.evaluate(() => window.sagebrush.kernel.restart());
    await wait(500);
    const back = await until(p, (s) => /older version/.test(s.status), 60000);
    ok(back.line === "" && /older version/.test(back.status), "...and an older one after it isn't taken for it: " + J([back.line, back.status]));
  }));
  rows.push(row("a project's files, an interpreter that never answers", [], async (p, ctx) => {
    await inProject(ctx);
    await ctx.route(SCRIPT, dumb);
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    if (await shares(p)) return;
    // (each a run of its own that waits: one to its end; one stopped; one whose interpreter is restarted)
    await write(p, MINE);
    await p.evaluate(() => window.sagebrush.kernel.restart());
    await press(p);
    const slow = await until(p, (s) => s.ready && s.waits, 60000), t = Date.now();
    const s = await until(p, (s) => !s.waits && s.out !== "", 60000), ms = Date.now() - t;
    ok(slow.waits && slow.out === "" && s.out === "Reload the page: Python here didn't say whether it can reach this project's files." && ms < 20000, `an interpreter that never answers: the run waits, and ends in words some seconds after it is ready: ${J([s.out, ms])}`);
    for (const how of ["Stop", "a restart"]) {
      await p.evaluate(() => window.sagebrush.kernel.restart());
      await write(p, MINE);
      await press(p);
      await until(p, (s) => s.ready && s.waits, 60000);
      const was = await p.evaluate(() => window.sagebrush.kernel.generation);
      if (how === "a restart") await ctx.unroute(SCRIPT, dumb);
      await p.evaluate((how) => (how === "Stop" ? document.querySelector("#stop").click() : window.sagebrush.kernel.restart()), how);
      const s = await until(p, (s) => !s.waits, 5000);
      await wait(13000);
      const later = await shows(p), now = await p.evaluate(() => window.sagebrush.kernel.generation);
      ok(!s.waits && !later.waits && now === was + 1 && !/AT:|Reload/.test(later.out) && !(await created(p)), `${how} while a run waits for that answer: the run ends, and nothing of it runs later: ${J([s.out, later.out, now - was])}`);
    }
    ok((await shows(p)).line === "Python can't reach this project's files in this browser", "...the new interpreter is asked itself, and answers: " + J((await shows(p)).line));
  }));
  // (Run pressed while the notebook still waits for the runner, whose page then can't be had: that run ends as not run, a
  // cell with an output keeping it, and only the next press runs, in the page's own interpreter, which reaches the files)
  for (const [why, fails, had] of [["can't be had", (route) => route.abort(), false], ["is an error page", (route) => route.fulfill({ status: 500, contentType: "text/html", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: "<!doctype html><p>error" }), true]]) {
    const what = `a project's notebook, Run pressed before the runner's page ${why}${had ? ", the cell with an output" : ""}`;
    rows.push(row(what, [], async (p, ctx) => {
      await inProject(ctx);
      await openOwn(p);
      if (had) { await press(p); await until(p, (s) => s.out === "42" && !s.waits, 60000); }
      let release;
      const released = new Promise((r) => (release = r));
      await ctx.route(RUNNER, async (route) => { await released; await fails(route); });
      await p.evaluate(() => window.sagebrush.kernel.restart());
      await write(p, "print('AT:' + open('/data.txt').read())");
      await press(p);
      await wait(1000);
      const held = await shows(p);
      release();
      await until(p, (s) => !s.waits, 30000);
      await until(p, (s) => s.ready, 30000);
      await wait(3000);
      const s = await shows(p);
      ok(held.waits && !held.ready && !held.plain && !s.waits && s.plain && (had ? s.out === "42" && /^stale/.test(s.time) : /^This code wasn't run: the sandboxed runner didn't start/.test(s.out)), `${what}: the code isn't run, ${had ? "and the output kept" : "and says so"}: ${J([held.waits, s])}`);
      await press(p);
      const again = await until(p, (s) => /AT:/.test(s.out), 30000);
      ok(again.out === "AT:theirs" && again.line === LINE, "...and pressed again it runs, with the line that says where: " + J([again.out, again.line]));
    }));
  }
  // (offline, with the service worker: a sandboxed frame isn't served by it, so the runner's page can't be had)
  rows.push(row("offline", [], async (p, ctx) => {
    await openOwn(p);
    await p.waitForFunction(() => window.sagebrush.kernel.ready, null, { timeout: 60000 });
    const kept = await p.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 30000))]); return !!r; });
    if (!kept) return console.log("     (no service worker in this browser here: offline not tried)");
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {});
    await wait(2000); // (what was typed is saved)
    await p.reload();
    await p.waitForFunction(() => window.sagebrush?.kernel?.ready && document.querySelector(".cell textarea")?.value === "print(6 * 7)", null, { timeout: 60000 });
    const before = await shows(p);
    await wait(5000);
    await ctx.setOffline(true);
    // (Playwright's WebKit 26.0 fails every request then, those its service worker answers too)
    if (!(await p.evaluate(() => fetch("sagebrush-worker.js").then((r) => r.ok, () => false)))) return console.log("     (this browser's service worker serves nothing offline here: offline not tried)");
    await p.evaluate(() => window.sagebrush.kernel.restart());
    await until(p, (s) => s.ready, 40000);
    await press(p);
    const s = await until(p, (s) => s.out === "42", 20000);
    // (Playwright's Firefox still loads the runner's page from the browser's cache then: sealed, and no line)
    const plain = ENGINE !== "firefox" || s.plain;
    ok(!before.plain && before.line === "" && s.out === "42" && s.plain === plain && s.line === (plain ? LINE : ""), `offline with the service worker: sealed before, then ${plain ? "a plain worker, and the line says so" : "still sealed"}: ${J([before, s])}`);
    await ctx.setOffline(false);
    await wait(500);
    await p.evaluate(() => window.sagebrush.kernel.restart());
    const back = await until(p, (s) => s.ready && !s.plain, 40000);
    ok(back.ready && !back.plain && back.line === "", `...and online again, a restart is sealed, the line gone: ${J(back)}`);
  }, { serviceWorkers: "allow" }));
  await Promise.all(rows);
  await stopRow();
} catch (e) {
  failures++;
  console.log("FAIL", e.message);
} finally {
  await browser?.close();
  await dev.close();
}
console.log(failures ? `${failures} of ${count} failed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
