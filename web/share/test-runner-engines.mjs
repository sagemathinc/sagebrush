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
//   6. a start that is refused or fails ends all that was asked for before it, in a notebook of several cells, reactive or
//      not: every cell keeps its output and none after the first runs, until Run is pressed again; the line is there after
//      a restart too; the error stays on the page; the Console says it, and its prompt works; a recompute ends.
//   BROWSER=firefox|webkit|chromium PLAYWRIGHT=<playwright's dir> node web/share/test-runner-engines.mjs   (CHROME=... for chromium; ONLY=text of a row's name, 4 on)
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
  const shows = (p) => p.evaluate(() => { const k = window.shared?.kernel ?? window.sagebrush.kernel, c = document.querySelector(".cell"), line = document.querySelector(".runner-plain"); return { out: c.querySelector(".out").textContent.trim(), time: c.querySelector(".time")?.textContent ?? "", waits: c.classList.contains("queued") || c.classList.contains("running"), status: document.querySelector("#status").textContent, line: line && !line.hidden ? line.textContent : "", plain: !!(k.worker?.inner || k.worker?.outside), ready: k.ready }; });
  const press = (p) => p.evaluate(() => { void (window.sagebrush?.notebook ?? null)?.runAll?.(); if (window.shared) document.querySelector("#runall").click(); });
  const write = (p, code) => p.evaluate(async (code) => { const n = window.sagebrush.notebook; await n.applyEdits({ set: [{ id: n.cells()[0].id, code }] }, { run: false }); }, code);
  const until = async (p, f, ms) => { let s; for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (f((s = await shows(p)))) break; return s; };
  const plainWorker = (p) => p.workers().some((w) => /\/sagebrush-worker\.js/.test(w.url()));
  const LINE = "Running without the sandbox (offline)", STARTING = "Python is starting…";
  const openShared = async (p) => { await p.goto(`${dev.site}/s/${id}`); await p.waitForFunction(() => !!window.shared && !!document.querySelector("#nb .cell"), null, { timeout: 60000 }); };
  const openOwn = async (p) => { await newOwn(p); await write(p, "print(6 * 7)"); };
  const row = (name, routes, f, opts) => async () => {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
    const { ctx, p } = await fresh(routes, opts);
    try { await f(p, ctx); } catch (e) { ok(false, `${name}: ${String(e?.message ?? e).slice(0, 300)}`); } finally { await ctx.close(); }
  };
  const FAILS = 'port.postMessage({ runnerError: "no shared memory" });';
  // A shared notebook shows its saved output even while Python is starting. Wait for the refusal and the end of
  // the run together, with the same outer limit as a shared run above. Include the last state on a timeout.
  const refused = (s) => !s.waits && s.out === "saved" && s.status.startsWith("Sagebrush's sandbox didn't start in this browser");
  const sharedRefusal = async (p) => {
    const start = Date.now();
    const s = await until(p, refused, 60000);
    return { ...s, elapsedMs: Date.now() - start };
  };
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
      const s = mine ? await until(p, (s) => !s.waits && s.out !== "", 20000) : await sharedRefusal(p);
      await wait(4000);
      const later = await shows(p);
      ok(!plainWorker(p) && !later.plain && !later.ready && later.line === "", `${what}, a runner that says its interpreter can't start${which}: no plain worker: ${J(later)}`);
      ok(mine ? /couldn't start in its sandbox \(no shared memory\)/.test(s.status) && /^This code wasn't run: Python couldn't start in its sandbox \(no shared memory\)/.test(s.out) : refused(s) && !/workspace/.test(s.status), `...${mine ? "the error on the page and at the cell" : "said, the saved output kept"}: ${J(s)}`);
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
        const s = await sharedRefusal(p);
        return ok(!plainWorker(p) && refused(s), `${what}, a runner page that ${why}: nothing runs, said, the saved output kept: ${J(s)}`);
      }
      await until(p, (s) => s.ready, 30000);
      await press(p);
      const s = await until(p, (s) => s.out === "42", 20000);
      ok(s.out === "42" && s.plain && s.line === LINE, `${what}, a runner page that ${why}: a plain worker, and the line says so: ${J(s)}`);
      // (nothing moves for the line: every other element of the page's top where it was, wide, narrow and as a phone's)
      for (const [width, height, phone] of [[1280, 800], [800, 800], [390, 800], [390, 800, true]]) {
        await p.setViewportSize({ width, height });
        if (phone) await p.evaluate(() => document.documentElement.classList.add("phone"));
        const moved = await p.evaluate(async (inset) => {
          const line = document.querySelector(".runner-plain"), at = () => [...document.querySelectorAll("header *, .bar, .bar *, .cell")].filter((e) => e !== line && e.id !== "status").map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.className || e.tagName, r.x, r.y, r.width, r.height].join(" "); });
          // Check the whole box for clipping, independently of WebKit rounding the phone's bottom hit.
          const visible = await new Promise((resolve) => {
            const observer = new IntersectionObserver(([entry]) => { observer.disconnect(); resolve(entry.intersectionRatio); });
            observer.observe(line);
          });
          const box = line.getBoundingClientRect(), shown = at();
          const seen = [box.y + 1, box.bottom - inset].every((y) => document.elementFromPoint(box.x + box.width / 2, y) === line);
          line.hidden = true;
          const hidden = at();
          line.hidden = false;
          return { moved: shown.filter((x, i) => x !== hidden[i]).slice(0, 5), seen, visible, inside: box.width > 0 && box.x >= 0 && box.right <= innerWidth };
        }, ENGINE === "webkit" && phone ? 2 : 1);
        ok(moved.moved.length === 0 && moved.inside && moved.seen && moved.visible === 1, `...at ${width} px${phone ? ", a phone's layout," : ""} the line is on the page, and nothing moves for it: ${J(moved)}`);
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
    ok(s.out === "42" && s.time === "not run" && /no shared memory/.test(s.status) && !s.waits, "a person's own notebook with an output, where the runner then fails: Run all keeps the output, not run, and the page says why: " + J(s));
  }));
  // (what an interpreter that shares no memory with its frame can't do (WebKit 27.2) is said, and before it is asked for;
  // where it shares memory, Stop interrupts and its words stay as they were)
  const KEEPS = "Interrupt the running program (KeyboardInterrupt; variables are kept)", RESTARTS = /Python restarts and its variables will be gone/;
  const shares = (p) => p.evaluate(() => { const k = window.shared?.kernel ?? window.sagebrush.kernel; return !!(k.interruptFlag || k.worker?.interrupt); });
  const stopSays = (p) => p.evaluate(() => { const b = document.querySelector("#stop"), n = b.querySelector("small"), c = document.querySelector(".cell .runb"); return { title: b.title, html: b.innerHTML, note: n && n.getClientRects().length ? n.textContent : "", cell: c.title, hidden: b.hidden }; });
  // Stop pressed, and what the page then did, by the page's clock: when it sent the interrupt, when it restarted Python (or null)
  const stopped = async (p) => {
    await p.evaluate(() => {
      const k = window.shared?.kernel ?? window.sagebrush.kernel, how = (window.__how = { sent: null, restarted: null }), or = Atomics.or, restart = k.restart, w = k.worker, own = w?.interrupt;
      Atomics.or = (a, i, v) => { if (a === k.interruptFlag && i === 0 && v === 1) how.sent ??= Math.round(performance.now()); return or(a, i, v); };
      // (the runner's is a getter of its class)
      if (own) Object.defineProperty(w, "interrupt", { configurable: true, value: (...a) => { how.sent ??= Math.round(performance.now()); return own.apply(w, a); } });
      k.restart = function (...a) { how.restarted ??= Math.round(performance.now()); return restart.apply(this, a); };
      window.__unhook = () => { Atomics.or = or; delete k.restart; if (own) delete w.interrupt; };
      document.querySelector("#stop").click();
    });
    const st = await until(p, (s) => !s.waits && s.out !== "", 15000);
    return { st, how: await p.evaluate(() => { window.__unhook(); return window.__how; }) };
  };
  // `kept` as the interpreter has it, plus 1, asked in a cell of its own (through globals: so the stopped cell isn't run again for it)
  const keptIs = (p) => p.evaluate(async () => {
    const x = await Promise.race([window.sagebrush.notebook.applyEdits({ insert: [{ code: "print(globals().get('kept', 0) + 1)" }] }), new Promise((r) => setTimeout(() => r(null), 30000))]);
    return String(x?.outputs?.[x.ids[0]] ?? "").trim();
  });
  // (after the others, by itself: a Stop has 2 s to interrupt, and a dozen interpreters starting at once can take them)
  const stopRow = row("Stop's words, and input()", [], async (p) => {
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
    const { st, how } = await stopped(p);
    ok((can ? /KeyboardInterrupt/.test(st.out) && how.restarted === null : /the interpreter was restarted; variables are gone/.test(st.out)), `...and so it is: ${J([st.out.slice(-100), how])}`);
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
    if (can) {
      // (a loop that sleeps sees the interrupt at once in every browser: nothing is restarted there)
      await until(p, (s) => s.ready, 60000);
      await openOwn(p);
      await until(p, (s) => s.ready, 60000);
      await write(p, "import time\nkept = 41\nwhile True: time.sleep(0.02)");
      await press(p);
      await until(p, (s) => s.waits && s.time !== "", 20000);
      await wait(1000);
      const { st, how } = await stopped(p);
      ok(/KeyboardInterrupt/.test(st.out) && how.sent !== null && how.restarted === null, `Stop while a loop sleeps interrupts it, and Python isn't restarted: ${J([st.out.slice(-100), how])}`);
      ok((await keptIs(p)) === "42", "...and the variables are kept");
    }
    await until(p, (s) => s.ready, 60000);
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
    await press(p);
    await wait(500);
    const kept = await until(p, (s) => !s.waits, 60000);
    ok(kept.out === "42" && kept.time === "not run" && /older version/.test(await p.evaluate(() => document.querySelector(".cell .time").title)), "...and pressed again, the output stays, not run, with why beside it: " + J(kept));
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
      await p.evaluate(() => window.sagebrush.notebook.clearOutputs());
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
      ok(held.waits && !held.ready && !held.plain && !s.waits && s.plain && (had ? s.out === "42" && s.time === "not run" : /^This code wasn't run: the sandboxed runner didn't start/.test(s.out)), `${what}: the code isn't run, ${had ? "and the output kept" : "and says so"}: ${J([held.waits, s])}`);
      await press(p);
      const again = await until(p, (s) => /AT:/.test(s.out), 30000);
      ok(again.out === "AT:theirs" && again.line === LINE, "...and pressed again it runs, with the line that says where: " + J([again.out, again.line]));
    }));
  }
  // ---- 6. a start that is refused or fails, in a notebook of several cells whose outputs were there before (OLD-1…)
  const ERROR_PAGE = (route) => route.fulfill({ status: 500, contentType: "text/html", headers: { "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" }, body: "<!doctype html><p>error" });
  const all = (p) => p.evaluate(() => { const cs = [...document.querySelectorAll(".cell")]; return { outs: cs.map((c) => c.querySelector(".out").textContent.trim()), times: cs.map((c) => c.querySelector(".time").textContent), waits: cs.some((c) => c.matches(".queued, .running")) }; });
  const allDone = async (p, ms = 60000) => { let s; for (const t = Date.now(); Date.now() - t < ms; await wait(200)) if (!(s = await all(p)).waits) break; return s; };
  // (`reactive`; the kernel starts anew, with `routes` in its way, and Run is pressed while it does)
  const several = async (p, ctx, reactive, codes = ["print(11)", "print(22)", "a = 33\nprint(a)", "print(a + 11)"]) => {
    await openOwn(p);
    await p.evaluate(async ([reactive, codes]) => {
      const n = window.sagebrush.notebook;
      n.setReactive(reactive);
      n.replace({ mode: "python", cells: codes.map((code, i) => ({ id: `s${i}`, code, outputs: [{ output_type: "stream", name: "stdout", text: `OLD-${i}\n` }], n: i + 1 })) });
      await n.saved();
    }, [reactive, codes]);
    await p.waitForFunction((n) => document.querySelectorAll(".cell .out").length === n && /OLD-/.test(document.querySelector(".cell .out").textContent), codes.length, { timeout: 20000 });
  };
  const OLD = ["OLD-0", "OLD-1", "OLD-2", "OLD-3"];
  for (const reactive of [true, false]) for (const [why, answer] of [["can't be had", (route) => route.abort()], ["is an error page", ERROR_PAGE], ["fails", stub(FAILS)]]) {
    const what = `Run all, ${reactive ? "reactive" : "not reactive"}, a runner whose page ${why}`;
    rows.push(row(what, [], async (p, ctx) => {
      await several(p, ctx, reactive);
      let release;
      const released = new Promise((r) => (release = r));
      const held = async (route) => { await released; await answer(route); };
      await ctx.route(RUNNER, held);
      await p.evaluate(() => { const s = window.sagebrush, n = s.notebook; s.kernel.restart(); void n.runAll(); });
      await wait(800);
      const during = await all(p);
      // (and another Run, pressed behind it: refused with it)
      await p.evaluate(() => { const n = window.sagebrush.notebook; void n.run(n.cells()[3]); });
      release();
      await allDone(p);
      await wait(5000);
      const s = await all(p), at = await shows(p);
      ok(during.waits && J(during.outs) === J(OLD) && !s.waits && J(s.outs) === J(OLD) && s.times.every((t) => t === "not run"), `${what}: every cell keeps its output, not run, the later ones and a Run pressed behind it too: ${J([during.outs, s])}`);
      if (why === "fails") {
        ok(/^error: Python couldn't start in its sandbox \(no shared memory\)/.test(at.status) && !plainWorker(p), "...and the page's error stays: " + J(at.status));
        await ctx.unroute(RUNNER, held);
        await p.evaluate(() => window.sagebrush.kernel.restart());
      }
      await press(p);
      await wait(300);
      const again = await allDone(p), then = await shows(p);
      ok(J(again.outs) === J(["11", "22", "33", "44"]) && then.line === (why === "fails" ? "" : LINE), `...and pressed again${why === "fails" ? " after a restart" : ""}, all of it runs: ${J([again, then.line])}`);
      if (why === "fails") return;
      // (…the line there after a restart as well: the interpreter is made plain at once then)
      await p.evaluate(() => window.sagebrush.kernel.restart());
      await until(p, (s) => s.ready, 30000);
      await press(p);
      await wait(300);
      await allDone(p);
      await press(p);
      await wait(300);
      const more = [await allDone(p), await shows(p)];
      ok(J(more[0].outs) === J(["11", "22", "33", "44"]) && more[1].plain && more[1].line === LINE, "...and after a restart too, with the line: " + J(more));
    }));
  }
  // (the action ended while its second cell runs, by WorkerKernel.endRuns, as a file question answered no does, or by Stop)
  // (long: on a busy computer its output is seen, and the action ended, seconds after it began)
  const TWO = "import time\nprint('two')\nfor _ in range(100): time.sleep(0.1)";
  for (const reactive of [true, false]) for (const how of ["ended", "Stop"]) {
    const what = `Run all, ${reactive ? "reactive" : "not reactive"}, ${how} while its second cell runs`;
    rows.push(row(what, [], async (p, ctx) => {
      await several(p, ctx, reactive, ["print(11)", TWO, "a = 33\nprint(a)", "print(a + 11)"]);
      await until(p, (s) => s.ready, 60000);
      const can = await shares(p);
      await p.evaluate(() => void window.sagebrush.notebook.runAll());
      let mid;
      for (const t = Date.now(); Date.now() - t < 60000; await wait(100)) if ((mid = await all(p)).outs[1] === "two") break;
      await p.evaluate((how) => (how === "Stop" ? document.querySelector("#stop").click() : window.sagebrush.kernel.endRuns("not run: the change wasn't allowed")), how);
      await allDone(p);
      await wait(1000);
      const s = await all(p), titles = await p.evaluate(() => [...document.querySelectorAll(".cell .time")].map((t) => t.title));
      ok(J(mid.outs) === J(["11", "two", "OLD-2", "OLD-3"]) && J(s.outs.slice(2)) === J(["OLD-2", "OLD-3"]) && s.outs[0] === (how === "Stop" && !can ? s.outs[0] : "11")
        && (how === "Stop" || (s.outs[1] === "two" && s.times.slice(2).every((t) => t === "not run") && titles.slice(2).every((t) => /the change wasn't allowed/.test(t)))), `${what}: the later cells keep their output: ${J([mid, s, titles])}`);
      await until(p, (s) => s.ready, 60000);
      await press(p);
      await p.evaluate(() => void window.sagebrush.notebook.runAll());
      await wait(300);
      const again = await allDone(p, 60000);
      ok(J(again.outs) === J(["11", "two", "33", "44"]), "...and pressed again, all of it runs: " + J(again));
    }));
  }
  // (a cell without code runs nothing, and is cleared only when its turn comes: its output kept, in the file too, where Run
  // all goes no further than a cell above it, or nothing can start)
  const reopened = async (p, n) => {
    await p.evaluate(() => window.sagebrush.notebook.saved());
    await wait(1500);
    await p.reload();
    await p.waitForFunction((n) => document.querySelectorAll(".cell .out").length === n && !document.body.classList.contains("opening"), n, { timeout: 60000 });
    return (await all(p)).outs;
  };
  for (const reactive of [true, false]) {
    const what = `Run all, ${reactive ? "reactive" : "not reactive"}, cells without code`;
    rows.push(row(`${what}, ended`, [], async (p) => {
      await several(p, null, reactive, ["print(11)", TWO, "", "print(44)", " "]);
      await until(p, (s) => s.ready, 60000);
      await p.evaluate(() => void window.sagebrush.notebook.runAll());
      let mid;
      for (const t = Date.now(); Date.now() - t < 60000; await wait(100)) if ((mid = await all(p)).outs[1] === "two") break;
      await p.evaluate(() => window.sagebrush.kernel.endRuns("not run: the change wasn't allowed"));
      const s = await allDone(p), kept = ["11", "two", "OLD-2", "OLD-3", "OLD-4"], file = await reopened(p, 5);
      ok([mid.outs, s.outs, file].every((x) => J(x) === J(kept)), `${what}, ended while the cell above runs: each keeps its output, in the file too: ${J([mid.outs, s.outs, file])}`);
      await until(p, (s) => s.ready, 60000);
      await press(p);
      await wait(300);
      const again = await allDone(p, 60000);
      ok(J(again.outs) === J(["11", "two", "", "44", ""]), "...and pressed again, they are cleared: " + J(again.outs));
    }));
    rows.push(row(`${what}, refused`, [], async (p, ctx) => {
      await several(p, ctx, reactive, ["", "print(22)", "", "print(44)"]);
      await ctx.route(RUNNER, stub(FAILS));
      await p.evaluate(() => { const s = window.sagebrush; s.kernel.restart(); void s.notebook.runAll(); });
      await until(p, (s) => /no shared memory/.test(s.status), 30000);
      const s = await allDone(p), file = await reopened(p, 4);
      ok([s.outs, file].every((x) => J(x) === J(OLD)), `${what}, where Python can't start: each keeps its output, in the file too: ${J([s, file])}`);
    }));
  }
  // (a change of a file that the person says no to, by the button or by closing the question, the error caught or not, the
  // next cell without code or with: nothing after the cell that asked is run, and each keeps its output, in the file too)
  for (const reactive of [true, false]) for (const [how, caught, third] of [["Don't allow", false, ""], ["Escape", true, "print(33)"], ["Escape", false, ""], ["Don't allow", true, "print(33)"]]) {
    const what = `Run all, ${reactive ? "reactive" : "not reactive"}, a file question answered by ${how}${caught ? ", the error caught" : ""}${third ? "" : ", a blank cell next"}`;
    rows.push(row(what, [], async (p, ctx) => {
      const write = "open('out.csv', 'w').close()";
      await several(p, ctx, reactive, ["print(11)", `print('began')\n${caught ? `try: ${write}\nexcept PermissionError: print('caught')` : write}`, third, "print(44)"]);
      await until(p, (s) => s.ready, 60000);
      await p.evaluate(() => { window.__said = new Set(); new MutationObserver(() => window.__said.add(document.querySelector("#status").textContent)).observe(document.querySelector("#status"), { childList: true, characterData: true, subtree: true }); void window.sagebrush.notebook.runAll(); });
      await p.waitForSelector("#filesbar[open]", { timeout: 60000 });
      await wait(1000);
      const mid = await all(p);
      if (how === "Escape") await p.keyboard.press("Escape"); else await p.click("#fbdeny");
      await wait(300);
      await allDone(p);
      await wait(1000);
      const s = await all(p), can = await shares(p), said = await p.evaluate(() => [[...document.querySelectorAll(".cell .time")].at(-1).title, [...window.__said].some((t) => /^Not allowed: .*out\.csv.* stays as it is, and nothing after this cell is run$/.test(t)), !!document.querySelector("#filesbar[open]")]);
      const kept = (x) => J(x.slice(2)) === J(["OLD-2", "OLD-3"]), file = await reopened(p, 4);
      ok(mid.outs[0] === "11" && kept(mid.outs) && s.outs[0] === "11" && /^began/.test(s.outs[1]) && (caught ? /caught$/ : /PermissionError/).test(s.outs[1]) && kept(s.outs) && kept(file) && file[1].startsWith("began"), `${what}: the later cells keep their output, in the file too: ${J([mid.outs, s.outs, file])}`);
      ok(s.times[3] === "not run" && (can ? /the change to .*out\.csv.* wasn't allowed/ : /the change to .*out\.csv.* isn't allowed yet/).test(said[0]) && (said[1] || !can) && !said[2], "...and it is said, once and beside the cell: " + J([s.times, said]));
      await until(p, (s) => s.ready, 60000);
      await press(p);
      await p.waitForSelector("#filesbar[open]", { timeout: 20000 }).then(async () => { await wait(1000); await p.click("#fbdeny"); }, () => {});
      await wait(300);
      const n = await p.evaluate(() => { const n = window.sagebrush.notebook; return n.run(n.cells()[3]).then(() => 1); });
      const again = await allDone(p, 60000);
      ok(n === 1 && again.outs[3] === "44", "...and the last one pressed by itself runs: " + J(again.outs));
    }));
  }
  // (a no is kept for its folder till the page is closed: not asked again, as any other error, and said each time)
  for (const reactive of [true, false]) rows.push(row(`Run all, ${reactive ? "reactive" : "not reactive"}, a file question answered before`, [], async (p, ctx) => {
    await several(p, ctx, reactive, ["print(11)", "print('began')\nopen('/box/out.csv', 'w').close()", "print(33)", "print(44)"]);
    await p.evaluate(() => window.sagebrush.workspace.create("/box/there.txt", { content: new TextEncoder().encode("there") }).then(() => 1));
    await until(p, (s) => s.ready, 60000);
    const runs = [];
    for (const no of [true, false, false]) {
      await press(p);
      if (no) { await p.waitForSelector("#filesbar[open]", { timeout: 60000 }); await wait(1000); await p.click("#fbdeny"); }
      await wait(300);
      const s = await allDone(p, 60000);
      runs.push([s.outs.slice(2), await p.evaluate(() => /^The change to out\.csv wasn't made: you didn't allow this notebook to change files in \/box\. File > Permissions… changes that\.$/.test(document.querySelector("#status").textContent)), await p.evaluate(() => !!document.querySelector("#filesbar[open]"))]);
    }
    const then = [["33", "44"], true, false];
    ok(J(runs) === J([[["OLD-2", "OLD-3"], false, false], then, then]), `Run all, ${reactive ? "reactive" : "not reactive"}, after Don't allow: not asked again, the later cells run, and it says why the file isn't there: ${J(runs)}`);
  }));
  // (the page's tools for an agent in the browser (WebMCP): each cell that wasn't run is said, and its output of before never
  // given as the run's)
  const TOOLS = () => { window.__tools = {}; Object.defineProperty(navigator, "modelContext", { value: { registerTool(t) { window.__tools[t.name] = t; } }, configurable: true }); };
  const tool = (p, name, args) => p.evaluate(([name, args]) => window.__tools[name].execute(args).then((r) => (window.__told = r)), [name, args]).then((r) => { const text = r.content[0].text; try { return JSON.parse(text); } catch { return text; } });
  const WRITES = "try: open('out.csv', 'w').close()\nexcept PermissionError: print('skipped export')";
  for (const reactive of [true, false]) for (const how of ["Don't allow", "Escape"]) rows.push(row(`edit_notebook, ${reactive ? "reactive" : "not reactive"}, a file question answered by ${how}`, [], async (p, ctx) => {
    await ctx.addInitScript(TOOLS);
    await several(p, ctx, reactive, ["print(6 * 6)", "print(6 * 7)"]);
    await until(p, (s) => s.ready, 60000);
    const no = async () => { await p.waitForSelector("#filesbar[open]", { timeout: 60000 }); await wait(1000); if (how === "Escape") await p.keyboard.press("Escape"); else await p.click("#fbdeny"); };
    const [r] = await Promise.all([tool(p, "edit_notebook", { set: [{ id: "s0", code: WRITES }, { id: "s1", code: "print(13)" }] }), no()]);
    const s = await allDone(p);
    ok(J(r.outputs) === J({ s0: "skipped export\n" }) && J(r.notRun) === J(["s1"]) && /the change to .*out\.csv.* (wasn't|isn't) allowed/.test(r.reason) && s.outs[1] === "OLD-1", `edit_notebook, ${reactive ? "reactive" : "not reactive"}, ${how}: the cell after it is said as not run, without its old output: ${J([r, s.outs])}`);
    const again = await tool(p, "edit_notebook", { set: [{ id: "s0", code: "print(12)" }, { id: "s1", code: "print(13)" }] });
    ok(!again.notRun && J(again.outputs) === J({ s0: "12\n", s1: "13\n" }), "...and edited again, it runs: " + J(again));
  }));
  for (const reactive of [true, false]) rows.push(row(`the tools, ${reactive ? "reactive" : "not reactive"}, where Python can't start`, [], async (p, ctx) => {
    await ctx.addInitScript(TOOLS);
    await several(p, ctx, reactive, ["print(6 * 6)", "print(6 * 7)", ""]);
    await until(p, (s) => s.ready, 60000);
    await ctx.route(RUNNER, stub(FAILS));
    await p.evaluate(() => window.sagebrush.kernel.restart());
    const r = await tool(p, "edit_notebook", { set: [{ id: "s0", code: "print(12)" }, { id: "s1", code: "print(13)" }] });
    ok(J(r.outputs) === "{}" && J(r.notRun) === J(["s0", "s1"]) && /no shared memory/.test(r.reason), `edit_notebook, ${reactive ? "reactive" : "not reactive"}, where Python can't start: every cell not run, the first too, and why: ${J(r)}`);
    const run = await tool(p, "run_python", { code: "print(14)" });
    ok(/(wasn't|not) run.*no shared memory/s.test(run) && !/OLD/.test(run), "...run_python in the last cell, blank with an output: not run, and why, never that output: " + J(run));
  }));
  for (const reactive of [true, false]) rows.push(row(`verify_notebook, ${reactive ? "reactive" : "not reactive"}, a file question answered by Don't allow`, [], async (p, ctx) => {
    await ctx.addInitScript(TOOLS);
    await several(p, ctx, reactive, [WRITES, "print(13)"]);
    await until(p, (s) => s.ready, 60000);
    const [r] = await Promise.all([tool(p, "verify_notebook", {}), p.waitForSelector("#filesbar[open]", { timeout: 60000 }).then(async () => { await wait(1000); await p.click("#fbdeny"); })]);
    ok(r.same === 0 && r.changed.length === 1 && r.changed[0].after === "skipped export\n" && J(r.notRun) === J(["s1"]) && /allowed/.test(r.reason), `verify_notebook, ${reactive ? "reactive" : "not reactive"}: a cell that wasn't run isn't counted as the same: ${J(r)}`);
  }));
  // (however many runs wait behind the one a Stop reaches, they are over with it, not each asked of the interpreter)
  rows.push(row("Stop, 3,000 runs waiting", [], async (p) => {
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    const r = await p.evaluate(async () => {
      const k = window.sagebrush.kernel, asked = k.refusals, ends = { done: 0, skipped: 0, stopped: 0 }, all = [], gen = k.generation;
      let began;
      const begun = new Promise((go) => (began = go));
      const one = (code, out) => all.push(new Promise((over) => { const end = (how) => () => { ends[how]++; over(); }; k.execute(code, { mode: "python", asked }, { start() {}, out, display() {}, interact() {}, clear() {}, done: end("done"), skipped: end("skipped"), stopped: end("stopped") }); }));
      const says = (code) => new Promise((over) => { let t = ""; const end = () => over(t.trim()); k.execute(code, { mode: "python", asked: k.refusals }, { start() {}, out: (x) => (t += x), display() {}, interact() {}, clear() {}, done: end, skipped: end, stopped: end }); });
      await says("kept = 41");
      // (Stop once it is at its loop, which its output says: a busy computer may take seconds to have it there)
      one("import time\nprint('on')\nwhile True: time.sleep(0.01)", () => began());
      for (let i = 0; i < 3000; i++) one("kept += 1", () => {});
      await begun;
      await new Promise((go) => setTimeout(go, 300));
      const w = k.worker, post = w.postMessage;
      let sent = 0;
      w.postMessage = function (m, ...x) { if (m?.code !== undefined) sent++; return post.call(this, m, ...x); };
      const t = performance.now();
      k.interrupt();
      await Promise.all(all);
      const ms = Math.round(performance.now() - t);
      delete w.postMessage;
      return { ms, sent, kept: (await says("print(kept)")).slice(-80), ends, same: k.generation === gen, waiting: k.pending.size + k.unsent.size };
    });
    const can = await shares(p);
    ok(r.waiting === 0 && (can ? r.ms < 1000 && r.sent === 0 && r.same && J(r.ends) === J({ done: 1, skipped: 3000, stopped: 0 }) && r.kept === "41" : /NameError/.test(r.kept)), `Stop, 3,000 runs waiting: ${can ? "over at once, and the variables are kept" : "(no memory shared here: the interpreter starts anew)"}: ${J(r)}`);
  }));
  // (another notebook shown while the cell before the change still runs: nobody can be asked, so the same, and said on return)
  for (const reactive of [true, false]) rows.push(row(`Run all, ${reactive ? "reactive" : "not reactive"}, a file question with another notebook shown`, [], async (p, ctx) => {
    await several(p, ctx, reactive, ["print(11)", "import time\nprint('WAIT')\nfor _ in range(50): time.sleep(0.1)\nopen('late.csv', 'w').close()", "", "print(44)"]);
    await until(p, (s) => s.ready, 60000);
    const id = await p.evaluate(() => { const id = localStorage.getItem("sagebrush-current"); void window.sagebrush.notebook.runAll(); return id; });
    for (const t = Date.now(); Date.now() - t < 30000 && (await all(p)).outs[0] !== "11"; ) await wait(100);
    await wait(500);
    await p.evaluate(() => document.querySelector("#filemenu [data-f=new]").click());
    await p.waitForFunction((id) => localStorage.getItem("sagebrush-current") !== id && document.querySelectorAll(".cell").length === 1, id, { timeout: 30000 });
    // (until its code came to the change: the interpreter starts anew when its notebook is shown again)
    await p.waitForFunction((id) => window.sagebrush.kernels.get(id).kernel.refusedFiles.length > 0, id, { timeout: 90000 });
    await wait(1000);
    const asked = await p.evaluate(() => !!document.querySelector("#filesbar[open]"));
    await p.evaluate((id) => window.sagebrush.open(id), id);
    await p.waitForFunction((id) => localStorage.getItem("sagebrush-current") === id && document.querySelectorAll(".cell .out").length === 4, id, { timeout: 30000 });
    // (its interpreter may start anew on return: said all the same once that is ready)
    await until(p, (s) => s.ready, 60000);
    await wait(1500);
    const said = await p.evaluate(() => document.querySelector("#status").textContent);
    const s = await allDone(p), file = await reopened(p, 4);
    ok(!asked && [s.outs, file].every((x) => x[0] === "11" && J(x.slice(2)) === J(["OLD-2", "OLD-3"])), `Run all, ${reactive ? "reactive" : "not reactive"}, another notebook shown when a file is to change: the later cells keep their output, in the file too: ${J([asked, s.outs, file])}`);
    ok(said === "The change to late.csv wasn't made: another notebook was shown, so you couldn't be asked", "...and it is said on return: " + J(said));
  }));
  rows.push(row("a stop before the start", [], async (p, ctx) => {
    await several(p, ctx, true);
    await ctx.route(RUNNER, async (route) => { await wait(20000); await route.abort().catch(() => {}); });
    await p.evaluate(() => { const s = window.sagebrush; s.kernel.restart(); void s.notebook.runAll(); });
    await wait(800);
    await p.evaluate(() => document.querySelector("#stop").click());
    const s = await allDone(p, 8000);
    ok(!s.waits && J(s.outs) === J(OLD), "Stop pressed while Python starts: every cell keeps its output: " + J(s));
  }));
  // (settings the engine refuses: the error stays, though Python "is starting" 3 s later)
  rows.push(row("settings refused", [], async (p, ctx) => {
    await several(p, ctx, true);
    await p.evaluate(() => { const s = window.sagebrush; s.kernel.limits = "x".repeat(4097); s.kernel.restart(); void s.notebook.runAll(); });
    await until(p, (s) => /settings are invalid/.test(s.status), 30000);
    await wait(4500);
    const s = await all(p), at = await shows(p);
    ok(/^error: This engine's settings are invalid/.test(at.status) && !s.waits && J(s.outs) === J(OLD), "settings the engine refuses: the page's error stays, and every cell its output: " + J([at.status, s]));
  }));
  // (what waits for an interpreter to be ready ends when it can't start)
  rows.push(row("a recompute", [], async (p, ctx) => {
    await several(p, ctx, true);
    await ctx.route(RUNNER, stub(FAILS));
    const r = await p.evaluate(() => Promise.race([window.sagebrush.notebook.verify(), new Promise((r) => setTimeout(() => r("(nothing in 30 s)"), 30000))]));
    const s = await all(p);
    ok(/no shared memory/.test(r.unstarted ?? "") && J(s.outs) === J(OLD), "a notebook recomputed from nothing where Python can't start: it ends, says why, and every cell keeps its output: " + J([r, s.outs]));
  }));
  rows.push(row("the Console", [], async (p, ctx) => {
    await openOwn(p);
    await until(p, (s) => s.ready, 60000);
    const answer = stub(FAILS);
    await ctx.route(RUNNER, answer);
    const text = () => p.evaluate(() => [...document.querySelectorAll("#term .xterm-rows > div")].map((d) => d.textContent.trimEnd()).join("\n").trimEnd());
    const says = async (f, ms = 20000) => { let t; for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(200)) if (f((t = await text()))) break; return t; };
    await p.evaluate(() => document.querySelector("#consolebtn").click());
    const opened = await says((t) => /no shared memory/.test(t) && /(>>>|sage:)$/.test(t));
    const status = (await shows(p)).status;
    ok(/couldn't start in its sandbox/.test(opened) && /(>>>|sage:)$/.test(opened) && /^console: .*no shared memory/.test(status), "the Console where Python can't start: said, in it and on the page, and the prompt is there: " + J([opened.slice(-300), status]));
    await p.click("#term");
    await p.keyboard.type("print(6 * 7)");
    await p.keyboard.press("Enter");
    const typed = await says((t) => /wasn't run/.test(t) && /(>>>|sage:)$/.test(t));
    ok(/print\(6 \* 7\)/.test(typed) && /This code wasn't run/.test(typed) && /(>>>|sage:)$/.test(typed), "...a command isn't dropped: it says it wasn't run, and the prompt is back: " + J(typed.slice(-300)));
    await p.keyboard.press("Control+d");
    const renewed = await says((t) => /couldn't start\. Ctrl\+D/.test(t.replace(/\n/g, " ")) && /(>>>|sage:)$/.test(t));
    ok(/Ctrl\+D tries again\./.test(renewed.replace(/\n/g, "")) && /(>>>|sage:)$/.test(renewed), "...a new session that can't start either says so, and the prompt is back: " + J(renewed.slice(-300)));
    await ctx.unroute(RUNNER, answer);
    await p.keyboard.press("Control+d");
    await says((t) => /A new one started/.test(t));
    await p.keyboard.type("print(6 * 7)");
    await p.keyboard.press("Enter");
    const ran = await says((t) => /\n42\n(>>>|sage:)$/.test(t));
    ok(/\n42\n(>>>|sage:)$/.test(ran), "...and once it can, Ctrl+D starts one, and a command runs: " + J(ran.slice(-200)));
  }));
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
  // Opening all the profiles at once in Firefox can take the whole navigation timeout.
  // Each slot starts another row only after the previous context closes.
  const pending = rows.values();
  const runRows = async () => { for (const run of pending) await run(); };
  await Promise.all(Array.from({ length: ENGINE === "firefox" ? 6 : rows.length }, runRows));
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
