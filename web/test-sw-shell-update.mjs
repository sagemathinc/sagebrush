// ci: web-sync.2 order=55 chrome solo
// A new build's service worker keeps the shell's new bytes, whatever the browser's own cache holds (web/sw.js install):
// a shell file whose name stays the same across builds (sagebrush-gradescope.js here) is asked of the server again as
// the worker installs, never taken from the HTTP cache as it is.  Build A installs with that file in the HTTP cache,
// fresh by its age (its modification time set a day back, so the cache may reuse it for hours); build B is the same
// worker with another VERSION and the file's new digest, the server giving the file's new bytes.  B's kept copy must be
// the new bytes: first use offline would otherwise find a copy that fails B's own digest check.  Build C, once more, with
// the server failing (503) for the page's hashed script and for another shell file the HTTP cache holds fresh: those are
// taken as the HTTP cache has them, so a passing failure of an unchanged file blocks no update.
//
//   bun web/build.ts && node web/test-sw-shell-update.mjs      (CHROME=... for the browser)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort, freePort } from "./test-port.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; return cond; };
const here = new URL(".", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "sb-sw-update-"));
const FILE = "sagebrush-gradescope.js", distFile = join(here, "dist", FILE);
const SW = readFileSync(join(here, "dist", "sw.js"), "utf8");
const A = /^const VERSION = "([0-9a-f]{16})";$/m.exec(SW)[1];
const DIGESTS = JSON.parse(/^const DIGESTS = (.*);$/m.exec(SW)[1]);
if (!JSON.parse(/^const SHELL = (.*);$/m.exec(SW)[1]).includes(FILE) || !DIGESTS[FILE]) throw new Error(`web/dist/sw.js: ${FILE} is not in SHELL and DIGESTS`);
// (build B: the file with one more line, and the worker with another VERSION and that file's digest)
const newBytes = Buffer.concat([readFileSync(distFile), Buffer.from("\n// another build\n")]);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const B = sha(Buffer.from("build B " + A)).slice(0, 16);
const swB = SW.replace(`const VERSION = "${A}";`, `const VERSION = "${B}";`)
  .replace(/^const DIGESTS = .*;$/m, () => `const DIGESTS = ${JSON.stringify({ ...DIGESTS, [FILE]: { ...DIGESTS[FILE], size: newBytes.length, sha256: sha(newBytes) } })};`);
if (swB === SW || !swB.includes(B)) throw new Error("build B's worker was not made");
const newFile = join(tmp, FILE), swBFile = join(tmp, "sw.js");
writeFileSync(newFile, newBytes);
writeFileSync(swBFile, swB);
// (build C: the file changed again; the page's hashed script and sagebrush-console.js unchanged, the server failing them)
const SHELL = JSON.parse(/^const SHELL = (.*);$/m.exec(SW)[1]);
const APP = SHELL.find((p) => p.startsWith("sagebrush-app.js?h=")), OTHER = "sagebrush-console.js", otherFile = join(here, "dist", OTHER);
if (!APP || !SHELL.includes(OTHER)) throw new Error("web/dist/sw.js: no hashed page script or sagebrush-console.js in SHELL");
const cBytes = Buffer.concat([newBytes, Buffer.from("// and another\n")]);
const C = sha(Buffer.from("build C " + A)).slice(0, 16);
const swC = SW.replace(`const VERSION = "${A}";`, `const VERSION = "${C}";`)
  .replace(/^const DIGESTS = .*;$/m, () => `const DIGESTS = ${JSON.stringify({ ...DIGESTS, [FILE]: { ...DIGESTS[FILE], size: cBytes.length, sha256: sha(cBytes) } })};`);
const cFile = join(tmp, "c-" + FILE), swCFile = join(tmp, "sw-c.js");
writeFileSync(cFile, cBytes);
writeFileSync(swCFile, swC);

// (the file's modification time a day back, restored after: the HTTP cache's heuristic keeps A's copy fresh for hours)
const { atime, mtime } = statSync(distFile), other = statSync(otherFile);
const dayAgo = new Date(Date.now() - 86400_000);
utimesSync(distFile, dayAgo, dayAgo);
utimesSync(otherFile, dayAgo, dayAgo);
const overridesFile = join(tmp, "overrides.json"), logFile = join(tmp, "requests.log");
writeFileSync(overridesFile, "{}");
writeFileSync(logFile, "");
const requested = () => readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).path).filter((p) => p.split("?")[0] === "/" + FILE).length;
const port = await freePort();
const server = spawn("python3", [join(here, "serve.py"), String(port)], { stdio: "ignore", env: { ...process.env, SB_SERVE_OVERRIDES: overridesFile, SB_SERVE_LOG: logFile } });
await sleep(800);
const profile = mkdtempSync(join(tmpdir(), "sb-sw-update-p-"));
// (Chrome in a process group of its own, and its own temporary directory, com.google.Chrome.*, made inside the profile,
// so it goes with it)
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true, env: { ...process.env, TMPDIR: profile } });
// (the profile removed once all of Chrome's processes have exited: its helpers outlive the browser process and write to
// the profile after it)
const groupAlive = () => { try { process.kill(-chrome.pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };
const cleanup = async () => {
  try { process.kill(-chrome.pid, "SIGKILL"); } catch { chrome.kill("SIGKILL"); }
  server.kill();
  utimesSync(distFile, atime, mtime);
  utimesSync(otherFile, other.atime, other.mtime);
  for (let i = 0; i < 100 && groupAlive(); i++) await sleep(50);
  for (const d of [tmp, profile]) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
};
let at = "starting";
setTimeout(async () => { console.log(`FAIL the run did not finish in 120 s; it was at: ${at}`); await cleanup(); process.exit(1); }, 120_000).unref();

try {
  const cdpPort = await devtoolsPort(profile);
  let targets;
  for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  const until = async (f, ms) => { for (let i = 0; i < ms / 100; i++) { if (await f()) return true; await sleep(100); } return false; };
  const J = JSON.stringify;
  // (the kept copy of the file in build v's cache: its SHA-256, or null)
  const keptSha = (v) => ev(`caches.open(${J("sagebrush-" + v)}).then((c) => c.match(${J(FILE)})).then(async (r) => r ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join("") : null)`);

  at = "build A installed";
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
  let controlled = await until(async () => (await ev("!!navigator.serviceWorker?.controller")) === true, 15000);
  if (!controlled) { await send("Page.reload"); controlled = await until(async () => (await ev("!!navigator.serviceWorker?.controller")) === true, 30000); }
  ok(controlled && (await keptSha(A)) === DIGESTS[FILE].sha256, `build A controls the page and keeps ${FILE} as built`);

  at = "build B installed";
  writeFileSync(overridesFile, J({ "/sw.js": { file: swBFile }, ["/" + FILE]: { file: newFile } }));
  const mark = requested();
  await ev(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, () => false)`);
  const installed = await until(async () => (await ev(`caches.keys().then((k) => k.includes(${J("sagebrush-" + B)}))`)) && (await keptSha(B)) !== null, 30000);
  const got = installed ? await keptSha(B) : null;
  ok(installed && got === sha(newBytes), `build B keeps ${FILE}'s new bytes, not the copy the HTTP cache held (${got === sha(newBytes) ? "new" : got === DIGESTS[FILE].sha256 ? "the old build's" : got})`);
  ok(requested() > mark, `...asked of the server as B installs (${requested() - mark} request(s))`);

  // (B's install and activation over, nothing installing or waiting, before the next deploy: an update while B is still
  // installing would be lost)
  const settled = () => until(() => ev(`navigator.serviceWorker.getRegistration().then((r) => !!r && !r.installing && !r.waiting && r.active?.state === "activated")`), 30000);
  ok(await settled(), "(build B activated, nothing installing or waiting)");
  at = "build C installed, the server failing two unchanged files";
  writeFileSync(overridesFile, J({ "/sw.js": { file: swCFile }, ["/" + FILE]: { file: cFile }, ["/" + APP]: { status: 503 }, ["/" + OTHER]: { status: 503 } }));
  await ev(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, () => false)`);
  const cInstalled = await until(async () => (await keptSha(C)) !== null, 30000);
  const cGot = cInstalled ? await keptSha(C) : null;
  ok(cInstalled && cGot === sha(cBytes), `build C installs though the server fails the page's hashed script and ${OTHER} (unchanged, as the HTTP cache has them), and keeps ${FILE}'s new bytes (${cGot === sha(cBytes) ? "new" : cGot})`);
} catch (e) {
  ok(false, `${at}: ${e?.stack ?? e}`);
} finally {
  await cleanup();
}
ok(!existsSync(tmp) && !existsSync(profile), "the fixture directory and Chrome's profile (with its temporary directory) are removed");
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
