// ci: checks.3 order=141
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, deadline, runChild, waitFor, WAIT_MS, TestTimeout } from "../web/test-deadline.mjs";
import { until } from "../web/test-broker-lib.mjs";
import { waitForPort } from "./wait-for-port.mjs";

assert.equal(WAIT_MS, 30000);
assert.equal(await deadline("evaluate", "2 + 2", () => 4), 4);
let signal;
const start = performance.now();
await assert.rejects(deadline("evaluate", "never settles", (s) => { signal = s; return new Promise(() => {}); }, 30),
  e => e instanceof TestTimeout && /evaluate\(never settles\) timed out after [\d.]+ s/.test(e.message));
assert(signal.aborted);
assert(performance.now() - start < 1000);
await assert.rejects(deadline("bad", "budget", () => 1, Infinity), /finite and positive/);
let polls = 0;
assert.equal(await waitFor("waitFor", "bar visible", () => ++polls === 2, 500), true);
await assert.rejects(waitFor("waitFor", "bar visible", () => false, 30), /waitFor\(bar visible\) timed out/);
await assert.rejects(until(() => new Promise(() => {}), 30, "hung evaluation"), /broker.until\(hung evaluation\) timed out/);
// An explicitly longer legitimate operation succeeds.
assert.equal(await deadline("evaluate", "slow but legitimate", () => new Promise(r => setTimeout(() => r(7), 60)), 250), 7);

// browserCall: a suite's DevTools call. Sent at once; one Chrome never answers (an evaluated promise that never settles,
// an indexedDB.deleteDatabase without an event) fails naming the method and the expression, and one nobody waits for
// (`void send(…)`) isn't an unhandled rejection when it expires.
{
  const sent = [], asks = [], send = (method, params = {}) => browserCall(method, params, (r) => { sent.push(method); asks.push(r); }, 30);
  const answered = send("Page.enable");
  assert.deepEqual(sent, ["Page.enable"]);
  asks[0]({ ok: 1 });
  assert.deepEqual(await answered, { ok: 1 });
  await assert.rejects(send("Runtime.evaluate", { expression: "never()" }), e => e instanceof TestTimeout && /^send\(Runtime\.evaluate never\(\)\) timed out after/.test(e.message));
  await assert.rejects(send("Page.navigate", { url: "http://x/" }), /^TestTimeout: send\(Page\.navigate http:\/\/x\/\) timed out/);
  void send("Page.reload");
  await new Promise(r => setTimeout(r, 60));
  let asked;
  await clearDatabases(async (method, params) => { asked = [method, params]; return {}; }, "http://x");
  assert.deepEqual(asked, ["Storage.clearDataForOrigin", { origin: "http://x", storageTypes: "indexeddb,file_systems" }]);
  await assert.rejects(clearDatabases(async () => ({ code: -32601, message: "not found" }), "http://x"), /clearDataForOrigin http:\/\/x: not found/);
  // (a suite that has a page delete a database, which Chrome may never answer, makes no call without a limit)
  const root = fileURLToPath(new URL("..", import.meta.url));
  const suites = execFileSync("git", ["ls-files", "web/*test-*.mjs"], { cwd: root, encoding: "utf8" }).trim().split("\n").map(f => [f, readFileSync(join(root, f), "utf8")]).filter(([, src]) => /\bdeleteDatabase\(|\bclearDatabases\(/.test(src));
  assert(suites.length > 20, `${suites.length} suites`);
  for (const [f, src] of suites) assert(!/send = \(method[^\n]*?=> new Promise\(\(r\) =>/.test(src), `${f}: its browser calls have no limit (browserCall, web/test-deadline.mjs)`);
}

const server = createServer();
server.listen(0, "127.0.0.1"); await once(server, "listening");
const port = server.address().port;
await waitForPort(port, 500);
await new Promise(r => server.close(r));
await assert.rejects(waitForPort(port, 40), /waitForPort\(127.0.0.1:\d+ listening\) timed out/);
const delayed = createServer();
const listening = setTimeout(() => delayed.listen(port, "127.0.0.1"), 80);
try { await waitForPort(port, 1000); }
finally { clearTimeout(listening); await new Promise(r => delayed.close(r)); }

const dir = mkdtempSync(join(tmpdir(), "test-deadlines-"));
try {
  const file = join(dir, "probe.test.mjs");
  const run = source => {
    writeFileSync(file, 'import {test} from "node:test";\n' + source);
    return spawnSync(process.execPath, ["--test", "--test-timeout=100", file], { encoding: "utf8", timeout: 3000 });
  };
  const hung = run('test("named hung test", async () => { await new Promise(r => setTimeout(r, 2000)); });');
  assert.notEqual(hung.status, 0);
  assert.match(hung.stdout, /named hung test/);
  assert.match(hung.stdout, /timed out|testTimeoutFailure/);
  const longer = run('test("legitimate longer test", {timeout:500}, async () => { await new Promise(r => setTimeout(r, 150)); });');
  assert.equal(longer.status, 0, longer.stdout + longer.stderr);
} finally { rmSync(dir, { recursive: true, force: true }); }

// runChild (#5715): a suite's watchdog fires while the child it awaits still runs (execFileSync blocked it until the
// child ended) and can kill it; a failed exit, a signal and a spawn error reject, naming the command; piped stdout is kept.
{
  const t0 = performance.now();
  let firedAt;
  const sleeper = runChild(process.execPath, ["-e", "setTimeout(() => {}, 5000)"]);
  const watchdog = setTimeout(() => { firedAt = performance.now() - t0; sleeper.kill(); }, 30);
  await assert.rejects(sleeper, /setTimeout.* exited with signal SIGKILL/);
  clearTimeout(watchdog);
  assert(firedAt !== undefined && firedAt < 2000, `watchdog fired at ${firedAt} ms`);
  assert(performance.now() - t0 < 4000);
  assert.throws(() => process.kill(sleeper.child.pid, 0), { code: "ESRCH" });
  await assert.rejects(runChild(process.execPath, ["-e", "process.exit(3)"]), /exited with code 3$/);
  await assert.rejects(runChild(join(tmpdir(), "no-such-command-5715"), []), /no-such-command-5715: .*ENOENT/);
  // (a launch spawn refuses at once, ENOTDIR here, is a rejection naming the command too, not a bare synchronous throw)
  const notDir = runChild(join(fileURLToPath(import.meta.url), "bun"), ["build"]);
  assert.equal(notDir.child, undefined);
  notDir.kill();
  await assert.rejects(notDir, /test-test-timeouts\.mjs\/bun build: spawn ENOTDIR/);
  // (the watchdog's kill stops what the child started too: a grandchild, stopped as a suspended compiler is, and one
  //  left running when the suite exits with the child still running)
  const tree = (pids) => `const { spawn } = require("node:child_process"); const g = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); ${pids}; setInterval(() => {}, 1000);`;
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { assert.equal(e.code, "ESRCH"); return false; } };
  const gone = async (pid) => { for (let i = 0; i < 100 && alive(pid); i++) await new Promise((r) => setTimeout(r, 20)); return !alive(pid); };
  const parent = runChild(process.execPath, ["-e", tree(`process.kill(g.pid, "SIGSTOP"); process.stdout.write(g.pid + "\\n")`)], { stdio: ["ignore", "pipe", "inherit"] });
  const grandchild = await new Promise((r) => parent.child.stdout.once("data", (d) => r(Number(String(d).trim()))));
  assert(alive(grandchild));
  parent.kill();
  await assert.rejects(parent, /exited with signal SIGKILL/);
  assert(await gone(grandchild), `grandchild ${grandchild} still running`);
  const suite = spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { runChild } from ${JSON.stringify(new URL("../web/test-deadline.mjs", import.meta.url).href)};
     const c = runChild(process.execPath, ["-e", ${JSON.stringify(tree(`console.log(process.pid + " " + g.pid)`))}], { stdio: ["ignore", "pipe", "inherit"] });
     c.child.stdout.once("data", (d) => { process.stdout.write(d); process.exit(1); });`], { encoding: "utf8", timeout: 10000 });
  assert.equal(suite.status, 1, suite.stderr);
  const [child, grand] = suite.stdout.trim().split(" ").map(Number);
  assert(child > 0 && grand > 0, suite.stdout);
  assert(await gone(child) && await gone(grand), `the suite exited, its child ${child} or grandchild ${grand} still running`);
  // (Ctrl-C, or a SIGTERM/SIGHUP, to the suite while its child runs: the child's group is outside the terminal's
  //  foreground group, so the suite kills it, child and grandchild, and still dies of that signal, as before)
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const s = spawn(process.execPath, ["--input-type=module", "-e",
      `import { runChild } from ${JSON.stringify(new URL("../web/test-deadline.mjs", import.meta.url).href)};
       const c = runChild(process.execPath, ["-e", ${JSON.stringify(tree(`console.log(process.pid + " " + g.pid)`))}], { stdio: ["ignore", "pipe", "inherit"] });
       c.child.stdout.once("data", (d) => process.stdout.write(d)); await c;`], { stdio: ["ignore", "pipe", "inherit"] });
    const [c, g] = await new Promise((r) => s.stdout.once("data", (d) => r(String(d).trim().split(" ").map(Number))));
    assert(alive(c) && alive(g));
    s.kill(sig);
    const [code, signal] = await once(s, "exit");
    assert.equal(signal, sig, `the suite ended with ${code ?? signal}, not ${sig}`);
    assert(await gone(c) && await gone(g), `${sig} to the suite: its child ${c} or grandchild ${g} still running`);
  }

  assert.equal(await runChild(process.execPath, ["-e", "console.log('a'); console.log('b')"], { stdio: ["ignore", "pipe", "inherit"] }), "a\nb\n");
  assert.equal(await runChild(process.execPath, ["-e", "0"]), "");
  // (the suites that build before their browser checks build this way, under their watchdog)
  for (const f of ["test-cocalc-entry-page.mjs", "test-cocalc-entry-tabs.mjs", "test-pkgset-page.mjs", "cocalc/test-signout-tabs-browser.mjs"]) {
    const src = readFileSync(new URL(`../web/${f}`, import.meta.url), "utf8");
    assert(!/\b(execFileSync|execSync|spawnSync)\b/.test(src) && /\brunChild\(/.test(src) && /\?\.kill\(\); process\.exit\(1\)/.test(src), f);
  }
}

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
for (const line of ci.split("\n").filter(l => l.includes("node --test "))) assert(line.includes("--test-timeout=300000"), line);
const servers = [...ci.matchAll(/python3 web\/serve\.py 8765 &[\s\S]*?kill -0 "\$server_pid"/g)];
assert.equal(servers.length, 10);
for (const [block] of servers) {
  assert(block.indexOf("trap cleanup_server EXIT") < block.indexOf("node scripts/wait-for-port.mjs 8765"));
  assert(block.includes("node scripts/wait-for-port.mjs 8765"));
  assert(!block.includes("sleep 1"));
}
console.log("test-test-timeouts: deadlines, browser calls, hung polls, awaited children, readiness, node per-test override and CI wiring pass");
