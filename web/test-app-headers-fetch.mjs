// ci: web-browser/terminal.4 order=60 chrome
// The app's self-test logs its page's response headers (web/index.html, the block after "selftest_file") from a fetch
// of the page itself, and must not leave that body unread.  The app's server (lib.rs serve_page, tiny_http)
// answers one request at a time and writes each body in full before the next: a body the page never reads stops
// being taken in once the loopback buffers are full, and the server waits there, holding every later request.  On
// Windows, whose buffers are small, the 940 KB page was enough: the self-test module's import timed out at 15 s
// (#1025's Windows self-test).  Here a server that answers the same way, and a page large enough to fill Linux's
// buffers too, run that block as web/index.html has it: the module it then imports must load.  The block with its
// body cancel taken out is the control: its import must still be waiting when the bound ends (without the cancel,
// as on master before it, the first case fails).  Each page also says, to a second server, what the block's
// diagnosis (window.__sbSelftestHeld, which selftest() logs only when the import times out) says at the bound: the
// control's page fetch answered with its body never read, the block's own read or cancelled; and of the module's
// request, begun after the import, whether a matching completed timing entry exists.
//   CHROME=google-chrome node web/test-app-headers-fetch.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
const BOUND = 5000;
const PAD = 64 << 20;
let failures = 0;
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) failures++; };
setTimeout(() => { console.log("FAIL the test did not end within 90 s"); process.exit(1); }, 90_000).unref();

// (the block, as the page has it: from its first line to the line that closes it)
const START = 'if (TAURI) TAURI.core.invoke("selftest_file").then((st) => {';
const from = html.indexOf(START), to = html.indexOf("\n});\n", from);
const block = from < 0 || to < 0 ? "" : html.slice(from, to + 4);
ok(block.includes("fetch(location.href)"), "web/index.html's self-test block, with its fetch of the page, is found");
const CANCEL = " r.body?.cancel().catch(() => {});";
const control = block.replace(CANCEL, "");
ok(control !== block, "the block cancels the body of that fetch (the control takes the cancel out)");

// A server that answers as the app's does: one request at a time, in order, each body written in full (to the
// socket's end, or until the client goes) before the next request is looked at.
// The page's own fetch of itself (the second request for "/") is answered, and held, deterministically (#7921: on the
// pretest shadow's c2d-standard-4 the control's fetch ended within the bound, the browser taking in the whole unread
// body by itself):
//   - answered only once the import has begun (`began`: the page's "late" request, sent as the import begins), so
//     that fetch is always in flight when the import begins, as in the app, however fast the page itself loads;
//   - then held as a full loopback buffer holds the app's server: its headers and first 1 MB written, the rest only
//     once `release` resolves (the page's diagnosis has reached the report server) or the client goes (the block's
//     cancel closes the connection). So in the control, whose body is never read, that fetch can't end, and the
//     server can't move on to the module's request, before the diagnosis is read, however much of the body a browser
//     would buffer by itself.
const HOLD_AFTER = 1 << 20;
const serve = (page, began, release) => new Promise((resolve) => {
  const queue = [], seen = [];
  let busy = false, pages = 0;
  const pump = async () => {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const { sock, path } = queue.shift();
      const body = path === "/" ? page : path === "/mod.js" ? Buffer.from("export const loaded = true;") : Buffer.alloc(0);
      const type = path === "/mod.js" ? "text/javascript" : "text/html";
      const head = Buffer.from(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\nCache-Control: no-cache\r\n\r\n`);
      const held = path === "/" && ++pages === 2;
      const write = (bytes) => new Promise((done) => {
        if (sock.destroyed) return done(false);
        const gone = () => done(false);
        sock.once("close", gone);
        sock.write(bytes, () => { sock.off("close", gone); done(true); });
      });
      if (held) {
        await new Promise((go) => { if (sock.destroyed) return go(); sock.once("close", go); began.then(go); });
        if (await write(Buffer.concat([head, body.subarray(0, HOLD_AFTER)]))) {
          await new Promise((go) => { if (sock.destroyed) return go(); sock.once("close", go); release.then(go); });
          await write(body.subarray(HOLD_AFTER));
        }
      } else await write(Buffer.concat([head, body]));
      seen.push({ path, at: Date.now() });
    }
    busy = false;
  };
  const server = createServer((sock) => {
    let buf = "";
    sock.on("error", () => {});
    sock.on("data", (d) => {
      buf += d.toString("latin1");
      for (let i; (i = buf.indexOf("\r\n\r\n")) >= 0; buf = buf.slice(i + 4)) queue.push({ sock, path: buf.slice(0, i).split(" ")[1] });
      pump();
    });
  });
  server.listen(0, "127.0.0.1", () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}/` }));
});

// what each page's diagnosis says, sent to a server of its own (the page's may be held)
const said = [];
let released = () => {}, begun = () => {};
const reports = httpServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { if (req.url === "/late") begun(); if (req.method === "POST") { said.push(b); released(); } res.end(); }); });
await new Promise((r) => reports.listen(0, "127.0.0.1", r));
const REPORT = `http://127.0.0.1:${reports.address().port}/`;
// (a port with nothing listening: a fetch to it must still reject through the block's wrapper)
const closed = httpServer();
await new Promise((r) => closed.listen(0, "127.0.0.1", r));
const CLOSED = `http://127.0.0.1:${closed.address().port}/`;
await new Promise((r) => closed.close(r));

// the page: the app's bridge stood in for, the block, then the module's import 300 ms later, bounded; padded past
// the loopback buffers.  Before the import, one small resource from the report server, ended before the import
// begins, and one fetch to a closed port; as the import begins, one more small resource from the report server; at
// the bound, the block's diagnosis for that import goes to the report server, with how the refused fetch ended
const pageWith = (b) => Buffer.concat([Buffer.from(`<!doctype html><script>
const TAURI = { core: { invoke: async (c) => (c === "selftest_file" ? "selftest.ipynb" : null) } };
${b}
setTimeout(async () => {
  await fetch(${JSON.stringify(REPORT + "early")}, { mode: "no-cors" }).then((r) => r.blob());
  const refused = await fetch(${JSON.stringify(CLOSED)}).then((r) => "resolved " + typeof r, (e) => "rejected " + e?.name);
  const at = performance.now();
  fetch(${JSON.stringify(REPORT + "late")}, { mode: "no-cors" }).then((r) => r.blob());
  const r = await Promise.race([import("/mod.js").then((m) => (m.loaded ? "loaded" : "empty")), new Promise((ok) => setTimeout(() => ok("waiting"), ${BOUND}))]);
  navigator.sendBeacon(${JSON.stringify(REPORT)}, JSON.stringify({ held: window.__sbSelftestHeld?.(at, "mod.js") ?? null, refused }));
  fetch("/result?" + r);
}, 300);
</script><!--`), Buffer.alloc(PAD, 0x2e), Buffer.from("-->")]);

// one page in its own Chrome: the paths the server answered, once the page's result is answered or BOUND + 3 s after
// the page's first answer
const run = async (b) => {
  // (the held fetch: answered once the import has begun, released once this page's diagnosis reaches the report server;
  //  the paths the server answered by then are what the control held, or not)
  const began = new Promise((r) => (begun = r));
  let before = null;
  const release = new Promise((r) => (released = () => { before = seen.map((s) => s.path); r(); }));
  const { server, seen, url } = await serve(pageWith(b), began, release);
  // (the reports so far: this page's may come before its first answer is written in full, as its script runs first)
  const n = said.length;
  const profile = mkdtempSync(join(tmpdir(), "sb-headers-fetch-"));
  const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", `--user-data-dir=${profile}`, url], { stdio: "ignore", detached: true });
  const t0 = Date.now();
  while (!seen.length && Date.now() - t0 < 30_000) await new Promise((r) => setTimeout(r, 100));
  const t1 = Date.now();
  while (!(seen.some((s) => s.path.startsWith("/result")) && said.length > n) && Date.now() - t1 < BOUND + 3000) await new Promise((r) => setTimeout(r, 100));
  try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  const r = said.length > n ? JSON.parse(said.at(-1)) : {};
  return { paths: seen.map((s) => s.path), before: before ?? seen.map((s) => s.path), held: r.held ?? null, refused: r.refused ?? null, url };
};

const fixed = await run(block);
ok(fixed.paths.includes("/result?loaded"), "the module the page imports after the block loads: " + JSON.stringify(fixed.paths.slice(0, 6)));
const held = await run(control);
ok(held.before[0] === "/" && !held.before.includes("/mod.js") && held.held !== null, "the control (the body left unread) holds the server, the import's request with it, until its diagnosis is read: " + JSON.stringify(held.before.slice(0, 6)));
// (the diagnosis: the page's own fetch, answered, its body never read in the control and cancelled in the block)
const page = (h, u) => (h ?? []).find((l) => l.startsWith(`fetch ${u}: began `)) ?? "";
ok(/^the import began at \d+ ms$/.test(held.held?.[0] ?? "") && / answered \d+ ms \(200\), body never read$/.test(page(held.held, held.url)),
  "the control's diagnosis names the page's fetch, answered and its body never read: " + JSON.stringify(held.held));
ok(/ answered \d+ ms \(200\), body read or cancelled$/.test(page(fixed.held, fixed.url)), "the block's diagnosis has that fetch's body cancelled: " + JSON.stringify(fixed.held));
// (the resources that were loading when the import began and have ended since: the block's page fetch is one; the
// control's, never ended, is not, as a timing entry appears only once a resource has ended)
const res = (h, u) => (h ?? []).some((l) => new RegExp(`^resource ${u.replace(/[.]/g, "\\.")}: began \\d+ ms, first byte \\d+ ms, ended \\d+ ms, \\d+ B$`).test(l));
ok(res(fixed.held, fixed.url) && !res(held.held, held.url), "a resource loading when the import began is listed once it has ended, and not before");
ok(![...(fixed.held ?? []), ...(held.held ?? [])].some((l) => l.startsWith(`resource ${REPORT}early`)), "a resource that ended before the import began is not listed");
// (the module's own request: begun after the import began, so listed once its timing entry exists, and its line
// says whether a matching completed entry exists: in the block one does; in the control the held server never
// answered it)
ok([fixed, held].every((x) => res(x.held, REPORT + "late")), "a resource begun after the import began is listed once it has ended, in both");
const mod = (h) => (h ?? []).find((l) => l.startsWith("module mod.js: ")) ?? "";
ok(res(fixed.held, fixed.url + "mod.js") && /^module mod\.js: its request ended at \d+ ms$/.test(mod(fixed.held)),
  "the block's diagnosis lists the module's request, begun after the import, and says it has ended: " + JSON.stringify(mod(fixed.held)));
ok(!res(held.held, held.url + "mod.js") && mod(held.held) === "module mod.js: no timing entry: its request never ended, or was never made",
  "the control's says the module's request has no timing entry: " + JSON.stringify(mod(held.held)));
// (selftest() says the diagnosis only when the import has timed out: on success, nothing more is logged; any other
// failure goes on without it, and without the retry)
ok(/catch \(e\) \{\n\s*console\.log\("diagnose import: " \+ e\);\n(\s*\/\/.*\n)?\s*if \(!\/\^timed out\/\.test\(e\?\.message \?\? ""\)\) throw e;\n\s*for \(const l of window\.__sbSelftestHeld\?\.\(importAt\)/.test(html),
  "selftest() logs the diagnosis only in the first import's catch, and only for a timeout");
ok(html.split("__sbSelftestHeld").length === 3, "the diagnosis is defined once and used there only");
// (the wrapper passes a failed fetch on as it was: it rejects, with the browser's TypeError, and stays "not answered")
ok(fixed.refused === "rejected TypeError" && page(fixed.held, CLOSED).endsWith(", not answered"),
  `a fetch to a closed port still rejects through the wrapper and is listed as not answered: ${fixed.refused}; ${JSON.stringify(page(fixed.held, CLOSED))}`);
reports.close();
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
