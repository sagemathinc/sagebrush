// ci: checks.3 order=166 runner=bun
// The helper that runs a suite's parts side by side (test-parts.mjs), with small suites of its own making and no
// browser: a part that fails, dies, hangs, is skipped or says nothing makes the suite red, and nothing it started is
// left running.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "sb-parts-")), helper = new URL("./test-parts.mjs", import.meta.url).href;
let bad = 0;
const ok = (name, cond, what, got) => { if (!cond) bad++; console.log(`${cond ? "ok  " : "FAIL"} ${name}: ${what}${cond ? "" : `  got ${JSON.stringify(got)?.slice(0, 1500)}`}`); };
const running = (pid) => { try { process.kill(pid, 0); } catch { return false; } try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; } };

/** A suite of three parts, one check each; `middle` is what the second does instead, `end` how each ends, `first` what
 *  each process does before all else. */
async function run(name, { middle = 'console.log("ok   B")', end = "process.exit(0)", env = {}, args = [], stopAfter = 0, group = false, signal = "SIGTERM", settle = 200, by = process.execPath, first = "" } = {}) {
  const file = join(dir, `${name}.mjs`), pids = join(dir, `${name}.pid`);
  writeFileSync(file, `import { spawn } from "node:child_process"; import { writeFileSync } from "node:fs";
${first}
const { inParts } = await import(${JSON.stringify(helper)});
const mine = await inParts(${JSON.stringify(pathToFileURL(file).href)}, 3, 3);
const child = (stdio, env = process.env, detached = false) => { const c = spawn("sleep", ["60"], { stdio, env, detached }); writeFileSync(${JSON.stringify(pids)}, String(c.pid)); return c; };
if (mine(0)) console.log("ok   A");
if (mine(1)) { ${middle}; }
if (mine(2)) console.log("ok   C");
${end};
`);
  const { PART, PARTS, PART_LIMIT_S, SB_TEST_PART, SB_TEST_SUITE, ...clean } = process.env, began = Date.now();
  const p = spawn(by, [file, ...args], { env: { ...clean, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: group });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
  if (stopAfter) setTimeout(() => (group ? process.kill(-p.pid, signal) : p.kill(signal)), stopAfter);
  const late = setTimeout(() => { out += "\n(the suite itself hung)"; p.kill("SIGKILL"); }, 40_000);
  const code = await new Promise((r) => p.on("exit", (c, by) => r(by ?? c)));
  clearTimeout(late);
  await new Promise((r) => setTimeout(r, settle));
  let child; try { child = Number(readFileSync(pids, "utf8")); } catch {}
  const left = child ? running(child) : null;
  if (left) process.kill(child, "SIGKILL");
  return { code, out, child, left, s: (Date.now() - began) / 1000 };
}

const hang = { PART_LIMIT_S: "3" };
await Promise.all([
  run("good").then((r) => ok("PR-good", r.code === 0 && /3\/3 passed in 3 parts at once, all passed/.test(r.out), "three parts, a check each: green", r)),
  run("fail", { middle: 'console.log("FAIL B")' }).then((r) => ok("PR-fail", r.code === 1 && /2\/3 passed/.test(r.out), "a check that fails, though its part ends well: red", r)),
  run("dies", { middle: 'console.log("ok   B"); throw new Error("fell over")' }).then((r) => ok("PR-dies", r.code === 1 && /fell over/.test(r.out) && /part 1 of 3.*ended with 1/.test(r.out), "a part that dies after its check: red, with what it said", r)),
  run("killed", { middle: 'console.log("ok   B"); child("ignore"); process.kill(process.pid, "SIGKILL")' }).then((r) => ok("PR-killed", r.code === 1 && /ended with SIGKILL/.test(r.out) && r.left === false, "a part killed after its check: red, and what it had started is ended", r)),
  // (a browser clears its environment, so the part's mark can't be read there; killed at once, and after a while)
  ...[0, 100, 1500].map((ms) => run(`unmarked${ms}`, { middle: `console.log("ok   B"); child("ignore", { PATH: process.env.PATH }); if (${ms}) await new Promise((r) => setTimeout(r, ${ms})); process.kill(process.pid, "SIGKILL")` }).then((r) => ok(`PR-killed-unmarked-${ms}`, r.code === 1 && /ended with SIGKILL/.test(r.out) && r.left === false, `…and also what doesn't carry its mark, the part killed ${ms ? `after ${ms} ms` : "at once"}`, r))),
  run("apart", { middle: 'console.log("ok   B"); child("ignore", process.env, true).unref(); process.kill(process.pid, "SIGKILL")' }).then((r) => ok("PR-killed-apart", r.code === 1 && r.left === false, "…and what began a session of its own, by the mark", r)),
  // (…just begun, when Linux has no environment of it to read yet: so here for half a second from the first look on. In
  //  Node, for Bun has no way to change what the helper reads)
  run("begun", { by: "node", first: `if (process.env.PART === undefined) {
  const { default: fs } = await import("node:fs"), real = fs.readFileSync; let seen = 0; const its = () => { try { return real(${JSON.stringify(join(dir, "begun.pid"))}, "utf8"); } catch {} };
  fs.readFileSync = (f, ...a) => {
    const [, pid, what] = /^\\/proc\\/(\\d+)\\/(stat|environ)$/.exec(f) ?? [], got = real(f, ...a);
    if (!pid || pid !== its() || Date.now() - (seen ||= Date.now()) > 500) return got;
    return what === "environ" ? "" : got.replace(/( \\d+){2}( -?\\d+)\\n$/, " 0 0$2\\n");
  };
  (await import("node:module")).syncBuiltinESMExports();
}`, middle: 'console.log("ok   B"); child("ignore", process.env, true).unref(); process.kill(process.pid, "SIGKILL")' }).then((r) => ok("PR-killed-begun", r.code === 1 && /ended with SIGKILL/.test(r.out) && r.left === false, "…also when that has only just begun", r)),
  run("silent", { middle: "" }).then((r) => ok("PR-silent", r.code === 1 && /part 1 of 3: 0 checks/.test(r.out), "a part that says nothing: red", r)),
  run("skipped", { middle: "", end: 'if (mine(1)) console.log("  (nothing to do)"); if (mine(0)) console.log("ok   A2"); process.exit(0)' }).then((r) => ok("PR-silent-count", r.code === 1 && !/FAIL/.test(r.out), "a part that says nothing, the number of checks right all the same: red", r)),
  run("missing", { middle: 'console.log("ok   B"); if (mine(0) && mine(1)) console.log("ok   D")', end: 'if (mine(2)) console.log("ok   E"); process.exit(0)' }).then((r) => ok("PR-number", r.code === 1 && /FAIL \(parts\): 4 checks ran, and this suite has 3/.test(r.out), "another number of checks than the suite says: red", r)),
  // (stopped after 3 s here, five minutes in a suite)
  run("hangs", { middle: 'console.log("ok   B"); child("ignore"); await new Promise((r) => setTimeout(r, 1e9))', env: hang }).then((r) => ok("PR-hangs", r.code === 1 && /FAIL \(parts\): part 1 was still running after 3 s, and was stopped; the last it said: ok {3}B/.test(r.out) && r.left === false && r.s < 20, "a part that hangs is stopped, with what it had started: red, and says where it was", r)),
  run("deaf", { middle: 'console.log("ok   B"); child("ignore"); for (;;);', env: hang }).then((r) => ok("PR-hangs-deaf", r.code === 1 && /was still running after 3 s/.test(r.out) && r.left === false && r.s < 25, "one too busy to hear is killed, with what it had started: red", r)),
  run("holds", { middle: 'console.log("ok   B"); child("inherit").unref()' }).then((r) => ok("PR-output-held", r.code === 0 && r.left === false && r.s < 25, "a part that has ended, its output still held by something it started: the suite ends, and so does that", r)),
  // (stopped from outside, as a CI job's time limit does it: the parts do nothing about it themselves)
  run("stopped", { middle: 'child("ignore", { PATH: process.env.PATH }); await new Promise((r) => setTimeout(r, 1e9))', stopAfter: 3000 }).then((r) => ok("PR-stopped", r.code === 1 && /stopped from outside \(SIGTERM\)/.test(r.out) && r.left === false && r.s < 20, "the suite stopped from outside: its parts are too, with what they had started", r)),
  run("group", { middle: 'child("ignore"); await new Promise((r) => setTimeout(r, 1e9))', stopAfter: 3000, group: true }).then((r) => ok("PR-stopped-group", r.code === 1 && r.left === false && r.s < 20, "the whole process group told to stop: nothing is left", r)),
  ...[false, true].map((group) => run(`shot-${group}`, { middle: 'child("ignore", { PATH: process.env.PATH }); await new Promise((r) => setTimeout(r, 1e9))', stopAfter: 3000, group, signal: "SIGKILL", settle: 4000 }).then((r) => ok(`PR-suite-killed${group ? "-group" : ""}`, r.code === "SIGKILL" && r.left === false, `the suite${group ? "'s whole process group" : " itself"} killed: its parts end, with what they had started`, r))),
  // (…also when a part goes on printing, which fails now, or ends by itself, before it has looked)
  ...Object.entries({ prints: 'setInterval(() => console.log("  (still here)"), 20)', ends: 'setInterval(() => { try { process.kill(Number(process.env.SB_TEST_SUITE), 0); } catch { process.exit(0); } }, 5)' }).flatMap(([how, does]) =>
    [false, true].map((group) => run(`shot-${how}-${group}`, { middle: `child("ignore", { PATH: process.env.PATH }); ${does}; await new Promise((r) => setTimeout(r, 1e9))`, stopAfter: 3400, group, signal: "SIGKILL", settle: 4000 }).then((r) => ok(`PR-suite-killed-${how}${group ? "-group" : ""}`, r.code === "SIGKILL" && r.left === false, `the suite${group ? "'s whole process group" : " itself"} killed, a part that ${how === "prints" ? "goes on printing" : "ends by itself then"}: what it had started ends`, r)))),
  run("tidies", { middle: 'process.on("SIGTERM", () => setTimeout(() => { console.log("tidied"); process.exit(1); }, 500)); await new Promise((r) => setTimeout(r, 1e9))', stopAfter: 3000 }).then((r) => ok("PR-stopped-asked", r.code === 1 && /tidied/.test(r.out), "a part that tidies up when told to stop has the time to", r)),
  run("empty", { env: { PART: "" } }).then((r) => ok("PR-part-empty", r.code === 1 && /this suite has the parts 0 to 2/.test(r.out) && !/ok {3}A/.test(r.out), "PART set to nothing is refused, not part 0", r)),
  run("both", { env: { PART: "2" }, args: ["someCase"] }).then((r) => ok("PR-part-and-case", r.code === 1 && /a part, or cases by name, not both/.test(r.out), "a part and a case by name at once: refused", r)),
]);
rmSync(dir, { recursive: true, force: true });
console.log(bad ? `parts: ${bad} FAILED` : "parts: all passed");
process.exit(bad ? 1 : 0);
