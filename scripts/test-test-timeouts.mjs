// ci: checks.3 order=141
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { createRequire } from "node:module";
import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, clearDatabases, deadline, notYet, runChild, socketOpen, waitFor, WAIT_MS, TestTimeout } from "../web/test-deadline.mjs";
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
  // (what waits for an answer goes as its call expires, not before; and one that can't be sent fails at once)
  const waiting = new Map(), kept = (method) => browserCall(method, {}, (r) => { const id = waiting.size + 1; waiting.set(id, r); return () => waiting.delete(id); }, 30);
  const three = ["a", "b", "c"].map(kept);
  await new Promise(r => setTimeout(r, 5));
  assert.equal(waiting.size, 3);
  for (const x of three) await assert.rejects(x, TestTimeout);
  assert.equal(waiting.size, 0);
  await assert.rejects(browserCall("Page.enable", {}, () => { throw new Error("the socket is closed"); }, 5000), /^Error: the socket is closed/);
  // (a poll goes on after a probe that failed, and ends at one never answered)
  assert.equal(await Promise.reject(new Error("no such element")).catch(notYet), false);
  await assert.rejects(send("Runtime.evaluate", { expression: "window.ready" }).catch(notYet), /^TestTimeout: send\(Runtime\.evaluate window\.ready\) timed out/);
  // (a socket refused, and one never answered)
  const held = [], web = httpServer((q, a) => { a.statusCode = 404; a.end(); }).on("upgrade", (q, sock) => { held.push(sock); if (q.url === "/no") sock.end("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n"); });
  web.listen(0, "127.0.0.1"); await once(web, "listening");
  const at = `ws://127.0.0.1:${web.address().port}`;
  await assert.rejects(socketOpen(new WebSocket(`${at}/no`), 5000), /^Error: open\(ws:.*\/no\): refused, or closed before it was open/);
  const never = new WebSocket(`${at}/never`);
  await assert.rejects(socketOpen(never, 100), /^TestTimeout: open\(ws:.*\/never\) timed out/);
  never.onerror = null; for (const x of held) x.destroy(); web.close();
  let asked;
  await clearDatabases(async (method, params) => { asked = [method, params]; return {}; }, "http://x");
  assert.deepEqual(asked, ["Storage.clearDataForOrigin", { origin: "http://x", storageTypes: "indexeddb,file_systems" }]);
  await assert.rejects(clearDatabases(async () => ({ code: -32601, message: "not found" }), "http://x"), /clearDataForOrigin http:\/\/x: not found/);
  // (a suite that has a page delete a database, which Chrome may never answer, makes no call without a limit)
  const root = fileURLToPath(new URL("..", import.meta.url));
  const suites = execFileSync("git", ["ls-files", "web/*test-*.mjs"], { cwd: root, encoding: "utf8" }).trim().split("\n").map(f => [f, readFileSync(join(root, f), "utf8")]).filter(([, src]) => /\bdeleteDatabase\(|\bclearDatabases\(/.test(src));
  assert(suites.length > 20, `${suites.length} suites`);
  // (by its syntax: a call sent, `x.send(JSON.stringify({ …method… }))`, in a promise made there, whatever its names and
  //  line breaks, unless it's one browserCall or deadline waits for, or one with a timer of its own)
  const acorn = createRequire(import.meta.url)("./vendor/acorn-8.19.0/acorn.js");
  const unbounded = (src) => {
    const found = [], named = (n, name) => n?.type === "Identifier" && n.name === name;
    const isCall = (n) => n.type === "CallExpression" && n.callee.type === "MemberExpression" && named(n.callee.property, "send") && n.arguments[0]?.type === "CallExpression"
      && n.arguments[0].callee.type === "MemberExpression" && named(n.arguments[0].callee.property, "stringify") && !!n.arguments[0].arguments[0]?.properties?.some((p) => named(p.key, "method"));
    const timed = (n) => !!n && typeof n === "object" && ((n.type === "CallExpression" && named(n.callee, "setTimeout")) || Object.keys(n).some((k) => k !== "loc" && timed(n[k])));
    const walk = (n, promised) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { for (const x of n) walk(x, promised); return; }
      if (promised !== null && n.type === "NewExpression" && named(n.callee, "Promise")) promised = timed(n.arguments) ? null : true;
      if (n.type === "CallExpression" && (named(n.callee, "browserCall") || named(n.callee, "deadline"))) { for (const x of n.arguments) walk(x, null); return; }
      if (promised && isCall(n)) found.push(n.loc.start.line);
      for (const k of Object.keys(n)) if (k !== "loc") walk(n[k], promised);
    };
    walk(acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true, allowHashBang: true }), false);
    return found;
  };
  for (const [f, src] of suites) assert.deepEqual(unbounded(src), [], `${f}: a browser call sent there has no limit (browserCall, web/test-deadline.mjs)`);
  const ask = "{ const id = ++n; waiting.set(id, RESOLVE); cdp.send(JSON.stringify({ id, method, params })); }";
  for (const bare of [`const send = (method, params = {}) => new Promise((r) => ${ask.replace("RESOLVE", "r")});`, `const send = (method, params = {}) => new Promise((resolve) => ${ask.replace("RESOLVE", "resolve")});`,
    `function call(method, params) {\n  return new Promise(\n    function (done) ${ask.replace("RESOLVE", "done")},\n  );\n}`]) assert.equal(unbounded(bare).length, 1, bare);
  assert.deepEqual(unbounded(`const send = (method, params = {}) => browserCall(method, params, (r) => ${ask.replace("RESOLVE", "r")}); cdp.onmessage = () => cdp.send(JSON.stringify({ id: 1, method: "Page.handleJavaScriptDialog" }));`), []);
  // (and a suite whose calls have that limit doesn't throw it away: what waits for one (send, ev, until, and whatever in the
  //  suite calls these, by name) has no `.catch(() => …)`, `.then(…, () => …)` or `catch { … }` round it that doesn't look at
  //  the error, where notYet lets a TestTimeout through)
  const swallowed = (src) => {
    const found = [], fns = [], held = new Set(), waits = new Set(["browserCall"]), isFn = (n) => /Function/.test(n?.type ?? "");
    const last = (n) => (n?.type === "MemberExpression" && !n.computed ? n.property.name : n?.type === "ChainExpression" ? last(n.expression) : n?.type === "Identifier" ? n.name : null);
    const memo = (f) => { const m = new Map(); return (n) => { if (!m.has(n)) m.set(n, f(n)); return m.get(n); }; };
    const kids = memo((n) => Object.keys(n).filter((k) => k !== "loc").flatMap((k) => n[k]).filter((x) => x?.type));
    const each = (n, f) => { f(n); for (const x of kids(n)) each(x, f); };
    const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true, allowHashBang: true });
    const bound = (n) => (n.type === "VariableDeclarator" ? [n.id, n.init] : n.type === "AssignmentExpression" ? [n.left, n.right] : n.type === "FunctionDeclaration" ? [n.id, n] : n.type === "Property" ? [n.key, n.value] : []);
    each(ast, (n) => { const [id, f] = bound(n), calls = new Set(); if (!isFn(f) || !last(id)) return; each(f.body, (x) => { if (x.type === "CallExpression") calls.add(last(x.callee)); }); fns.push([last(id), calls]); });
    for (let was = 0; was !== waits.size;) { was = waits.size; for (const [name, calls] of fns) if ([...calls].some((c) => waits.has(c))) waits.add(name); }
    // (does this value come from such a call: one made here, chained on, among several, or made by a function called here)
    const asks = memo((n) => n.type === "Identifier" ? held.has(n.name) : n.type === "AwaitExpression" ? asks(n.argument) : n.type === "ChainExpression" ? asks(n.expression)
      : n.type === "ArrayExpression" ? n.elements.some((x) => !!x && asks(x)) : n.type === "ConditionalExpression" ? asks(n.consequent) || asks(n.alternate) : n.type === "LogicalExpression" ? asks(n.left) || asks(n.right)
      : n.type === "CallExpression" && (waits.has(last(n.callee)) || (isFn(n.callee) && asked(n.callee.body)) || (n.callee.type === "MemberExpression"
        && ((["then", "catch", "finally"].includes(last(n.callee)) && asks(n.callee.object)) || (last(n.callee.object) === "Promise" && n.arguments.some(asks)) || (last(n.callee) === "map" && isFn(n.arguments[0]) && asked(n.arguments[0].body))))));
    const asked = memo((n) => asks(n) || kids(n).some(asked));
    const awaited = (n) => !isFn(n) && ((n.type === "AwaitExpression" && asked(n.argument)) || kids(n).some(awaited));
    const uses = (param, body) => { let used = false; if (param) each(body, (x) => { used ||= param.type !== "Identifier" || (x.type === "Identifier" && x.name === param.name); }); return used; };
    const blind = (h) => (isFn(h) ? !uses(h.params[0], h.body) : !h || h.type === "Literal" || h.name === "undefined");
    each(ast, (n) => { if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.init && n.init.type !== "AwaitExpression" && !isFn(n.init) && asks(n.init)) held.add(n.id.name); });
    const quiet = new Set(); // (`p.catch(() => {});` by itself: only says p is waited for later)
    each(ast, (n) => {
      if (n.type === "ExpressionStatement" && n.expression.type === "CallExpression" && n.expression.callee.object?.type === "Identifier") quiet.add(n.expression);
      if (n.type === "TryStatement" && n.handler && awaited(n.block) && !uses(n.handler.param, n.handler.body)) found.push(n.handler.loc.start.line);
      if (n.type !== "CallExpression" || n.callee.type !== "MemberExpression" || quiet.has(n) || !asks(n.callee.object)) return;
      const at = last(n.callee) === "catch" ? 0 : last(n.callee) === "then" && n.arguments.length > 1 ? 1 : -1;
      if (at >= 0 && blind(n.arguments[at])) found.push(n.arguments[at]?.loc.start.line ?? n.loc.start.line);
    });
    return found;
  };
  const limited = execFileSync("git", ["ls-files", "web/*test-*.mjs"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter((f) => f !== "web/test-deadline.mjs").map((f) => [f, readFileSync(join(root, f), "utf8")]).filter(([, src]) => /\bbrowserCall\(/.test(src));
  assert(limited.length > 20, `${limited.length} suites with limited calls`);
  assert.deepEqual(limited.flatMap(([f, src]) => swallowed(src).map((line) => `${f}:${line}`)), [], "a TestTimeout is thrown away there: let it through (notYet, web/test-deadline.mjs)");
  const has = `const send = (method, params) => browserCall(method, params, (r) => {}), ev = async (x) => (await send("Runtime.evaluate", { expression: x })).result;
    const until = async (x) => { while (!(await ev(x).catch(notYet))) await sleep(50); return true; }, P = {}; P.until = (x) => until(x);\n`;
  for (const bad of ["await until(x).then(() => true, () => false);", "const no = await P.until(x).then(() => false,\n  function () { return true; });", "await ev(x).catch(() => null);", "await until(x).then((v) => v).catch((_) => {});",
    "let ok = true; try { await until(x); } catch { ok = false; }", "try { if (await ev(x)) go(); } catch (e) { ok = false; }", "await Promise.all([sleep(5), ev(x)]).catch(() => {});", "const soon = (x) => until(x); await soon(x).catch(() => 0);",
    "const late = ev(x); const v = await late.catch(() => null);", "await until(x).catch();"]) assert.equal(swallowed(has + bad).length, 1, bad);
  for (const good of ["await until(x).then(() => true, notYet);", "await until(x).catch((e) => notYet(e) || again());", "try { await until(x); } catch (e) { fails.push(e.message); }", "await fetch(x).catch(() => null);", "const late = ev(x); late.catch(() => {}); await late;",
    "try { JSON.parse(x); } catch { bad = true; }", "await ev(x).then((v) => v);"]) assert.deepEqual(swallowed(has + good), [], good);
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
