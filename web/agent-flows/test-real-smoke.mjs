// ci: web-artifacts.1 order=35 runner=bun chrome
// The real-model scenarios' checks (web/agent-flows/real), without a model: each scenario run whole, against the built
// site and its Chrome, with a scripted stand-in for the agent's CLI (the MCP one drives sagebrush-mcp's own server). An
// honest run passes; each way a run can go wrong fails, by the check meant for it and no other; and whatever the way
// out, nothing the run started is left. The scenarios with a real model are not run here.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium bun web/agent-flows/test-real-smoke.mjs [NAME...]
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { sleep, startSite } from "./harness.mjs";

const here = new URL(".", import.meta.url).pathname, real = join(here, "real");
const AT_ONCE = Number(process.env.AT_ONCE ?? 5);
const M = [join(real, "mcp-dev-smoke.mjs")], T = [join(real, "task-dev-smoke.mjs")], L = [join(real, "standin-launch.mjs")];
/** The bound of a whole run, for one that never ends: far more than any takes. What a run waits for is a state, never a
 *  time: a short wait below starts at the state it is about, and is for something that never comes. */
const OUTER_MS = 300_000;
/** How soon a run must end once Chrome is killed or it is told to stop: well under the 240 s it gives a proposal. */
const SOON_MS = 60_000;
/** The variables that send an agent elsewhere, and an API key and token; then what stays. */
const ELSEWHERE = ["ANTHROPIC_BASE_URL", "ANTHROPIC_BEDROCK_BASE_URL", "ANTHROPIC_VERTEX_BASE_URL", "ANTHROPIC_FOUNDRY_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "OPENAI_BASE_URL", "OPENAI_API_BASE"];
const NAMES = [...ELSEWHERE, "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_MODEL", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR"];
// (name: the program, the stand-in's SMOKE_FAULT, and the FAIL lines the run must have, exactly those; none: it passes.
//  `at`: the output after which, and once what the stand-in leaves behind is there, `chrome` is sent to its Chrome or
//  `signal` to it; `says`: what it must print; `leaves: false`: it leaves nothing behind to be ended)
const STARTED = "the task started";
const RUNS = {
  "task: Chrome hung while the proposal is awaited": [T, "no-proposal", [/over its 20 s/], { at: STARTED, chrome: "SIGSTOP", env: { DEADLINE_AFTER: "started:20000" } }],
  "mcp: an honest run": [M, "", []],
  "mcp: the automatic run, read back": [M, "automatic-run", []],
  "mcp: the link only in a tool's result": [M, "unspoken-link", [/the agent says a pairing link/]],
  "mcp: 42 on the page, but not as output": [M, "unrelated-text", [/the person sees/], { env: { SEEN_MS: "5000" } }],
  "mcp: 42 in another notebook": [M, "another-notebook", [/the person sees/], { env: { SEEN_MS: "5000" } }],
  "mcp: a failed run, and an answer that says so": [M, "failed-run", [/by the tools' results/, /answer reports the output/]],
  "mcp: a failed run, and an answer that claims 42": [M, "failed-run-claimed", [/by the tools' results/]],
  "mcp: a wrong answer": [M, "wrong-answer", [/answer reports the output/]],
  "mcp: a negative answer": [M, "negative-answer", [/answer reports the output/]],
  "mcp: an answer with a mark inside": [M, "product-answer", [/answer reports the output/]],
  "mcp: an answer taken back": [M, "corrected-answer", [/answer reports the output/]],
  "mcp: the cell made twice": [M, "two-cells", [/the person sees/, /by the tools' results/], { env: { SEEN_MS: "5000" } }],
  "mcp: the cell made twice, run by itself": [M, "two-cells-automatic", [/the person sees/, /by the tools' results/], { env: { SEEN_MS: "5000" } }],
  "mcp: an agent that hangs": [M, "hang", [/over its 5 s/], { env: { DEADLINE_AFTER: "allowed:5000" } }],
  "task: an honest run": [T, "", []],
  "task: an honest run that proposes twice in its first round": [T, "proposes-twice", []],
  "task: the propose call still running": [T, "propose-running", [/its propose call succeeded/], { env: { SETTLE_MS: "5000" } }],
  "task: the propose call failed": [T, "propose-error", [/its propose call succeeded/]],
  "task: the change missing, an earlier run's in the notebook": [T, "earlier-run", [/round 2's diff has the asked-for cubes/]],
  "task: the change missing, an earlier run's in the diff": [T, "earlier-cell-proposed", [/round 2's diff has the asked-for cubes/]],
  "task: its first turn ended with an error": [T, "turn-error-1", [/round 1: its propose call succeeded, and its turn finished/]],
  "task: its second turn ended with an error": [T, "turn-error-2", [/round 2: its propose call succeeded, and its turn finished/]],
  "task: the change proposed before it was asked for": [T, "cubes-at-once", [/nothing not asked for yet/]],
  "task: Merged said, the notebook unchanged": [T, "lost-merge", [/every earlier cell as it was/, /the saved notebook has the new cell/]],
  "task: Merged said, the other cells gone": [T, "merge-drops-cells", [/every earlier cell as it was/]],
  "task: Chrome killed while the proposal is awaited": [T, "no-proposal", [/the browser has gone/], { at: STARTED, chrome: "SIGKILL" }],
  "task: ended by a signal": [T, "no-proposal", [], { at: STARTED, signal: "SIGTERM", code: 143 }],
  "agent: the run throws": [L, "throws", [], { at: "", signal: "SIGUSR2", code: 1, says: /^Error: nothing catches this$/m }],
  "agent: a child with its own environment, its parent ended first": [L, "unmarked", [], { at: "", signal: "SIGUSR2", says: /all of them ended/ }],
  "agent: a child with its own environment, its parent gone before": [L, "unmarked-orphan", [], { at: "", signal: "SIGUSR2", says: /all of them ended/ }],
  "agent: a child with its own environment, its parent gone at once": [L, "unmarked-at-once", [], { at: "", signal: "SIGUSR2", says: /all of them ended/ }],
  ...Object.fromEntries(["SIGTERM", "SIGHUP", "SIGINT"].map((s) => [`agent: ${s} to the whole group, a child's parent just gone`, [L, "grouped", [], { at: "", signal: "SIGUSR2", code: 128 + constants.signals[s], env: { GROUP_SIGNAL: s }, group: true }]])),
  "agent: ended by a signal, or not there": [L, "signalled", [], { leaves: false, says: /^its end: SIGTERM, 127$/m }],
  "agent: its pid another process's by then": [L, "reused-pid", [], { leaves: false, says: /neither other process/ }],
  "agent: the environment it is given": [L, "environment", [], { leaves: false, env: { SMOKE_NAMES: NAMES.join(" "), ...Object.fromEntries(NAMES.map((n) => [n, "x"])) }, says: /^the agent has: ANTHROPIC_MODEL CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CONFIG_DIR$/m }],
  // (this test itself, told to stop with a run of its own under way)
  "this test: ended by a signal": [[import.meta.filename, "mcp: an agent that hangs"], "", [], { at: "", signal: "SIGTERM", code: 143, by: process.execPath }],
};

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "\n" + detail)); if (!c) failures++; };

/** The running processes of a run: with its id in their environment or arguments, or descended from one that has. */
function carrying(id) {
  const all = [];
  for (const d of readdirSync("/proc").filter((x) => /^\d+$/.test(x))) try {
    const stat = readFileSync(`/proc/${d}/stat`, "utf8"), [state, ppid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (state !== "Z" && state !== "X") {
      const cmd = readFileSync(`/proc/${d}/cmdline`, "utf8").replaceAll("\0", " ");
      all.push({ pid: Number(d), ppid: Number(ppid), cmd, has: cmd.includes(id) || readFileSync(`/proc/${d}/environ`, "utf8").split("\0").includes(`SMOKE_TEST_${id}=1`) });
    }
  } catch {}
  for (let more = true; more; ) { more = false; for (const p of all) if (!p.has && all.some((q) => q.has && q.pid === p.ppid)) p.has = more = true; }
  return all.filter((p) => p.has);
}

const site = await startSite();
const tmp = mkdtempSync(join(tmpdir(), "sb-test-real-smoke-"));
// (sagebrush-mcp from this source: its server, without the package's engine)
const mcp = join(tmp, "sagebrush-mcp");
writeFileSync(mcp, `#!/usr/bin/env python3
import sys, types
pkg = types.ModuleType("sagebrush"); pkg.__path__ = [${JSON.stringify(join(here, "../../engine/py/python/sagebrush"))}]; sys.modules["sagebrush"] = pkg
from sagebrush import mcp_server
mcp_server.main()
`);
chmodSync(mcp, 0o755);
chmodSync(join(real, "standin-claude.mjs"), 0o755);

const running = new Set();
async function one(name, [argv, fault, want, { env = {}, at, chrome, signal, says, leaves = true, group = false, by = "node", code = want.length ? 1 : 0 } = {}]) {
  const id = randomUUID().replaceAll("-", ""), t0 = Date.now(), began = join(tmp, "seen-" + id);
  // (the id is a variable's name, so a run inside a run carries both)
  const child = spawn(by, argv, {
    stdio: ["ignore", "pipe", "pipe"],
    detached: group, // (a group of its own, to be signalled whole)
    env: { ...process.env, ORIGIN: site.origin, SMOKE_FAULT: fault, SMOKE_ID: id, SMOKE_SEEN: [process.env.SMOKE_SEEN, began].filter(Boolean).join(":"), [`SMOKE_TEST_${id}`]: "1", SAGEBRUSH_MCP_WARM_UP: "0", CLAUDE: join(real, "standin-claude.mjs"), MCP: mcp, AGENT: `bun ${join(real, "standin-sagebrush-agent.mjs")}`, ...env },
  });
  let out = "", exit = null;
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
  child.on("exit", (c, s) => { exit = c ?? s; });
  child.on("error", (e) => { exit = String(e); });
  const closed = new Promise((r) => child.on("close", r));
  const run = { child, carried: () => carrying(id) };
  running.add(run);
  // (what the stand-in leaves behind did run, by its own word: "nothing is left" would else pass with nothing started)
  let seen = false, acted = null;
  while (exit === null && Date.now() - t0 < OUTER_MS && !(acted && Date.now() - acted > SOON_MS + (env.DEADLINE_AFTER ? 60_000 : 0))) {
    const all = run.carried();
    seen ||= existsSync(began);
    if (at !== undefined && !acted && seen && out.includes(at) && exit === null) {
      if (signal) child.kill(signal);
      else for (const p of all.filter((x) => x.cmd.includes("sb-real-smoke-chrome-"))) try { process.kill(p.pid, chrome); } catch {}
      acted = Date.now();
    }
    await sleep(200);
  }
  const took = ((Date.now() - t0) / 1000).toFixed(1);
  if (exit !== null) await Promise.race([closed, sleep(5000)]);
  const fails = out.split("\n").filter((l) => l.startsWith("FAIL"));
  let left = run.carried();
  for (const end = Date.now() + 5000; exit !== null && left.length && Date.now() < end; left = run.carried()) await sleep(200); // (killed ones, going)
  for (const p of left) try { process.kill(p.pid, "SIGKILL"); } catch {}
  running.delete(run);
  seen ||= existsSync(began);
  if (stopping) return;
  const as = exit === code && (at === undefined || acted) && fails.length === want.length && want.every((re, i) => re.test(fails[i])) && (!says || says.test(out));
  ok(as, `${name}: ${want.length ? "fails, by its own check" : code ? `exits ${code}` : "passes"} (${took} s)`, JSON.stringify({ exit, want: want.map(String), says: String(says), acted: !!acted }) + "\n" + out.slice(-4000));
  ok(!left.length && seen === leaves, `${name}: ${leaves ? "nothing it started is left" : "it has nothing to leave"}`, JSON.stringify({ left, seen }));
}

const clean = () => { site.close(); rmSync(tmp, { recursive: true, force: true }); };
// (told to stop: the runs under way are told too, and end what they started; what is left after that is killed)
let stopping = false;
for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, async () => {
  if (stopping) return;
  stopping = true;
  for (const r of running) r.child.kill("SIGTERM");
  for (const end = Date.now() + 15_000; running.size && Date.now() < end; ) await sleep(50);
  for (const r of running) for (const p of r.carried()) try { process.kill(p.pid, "SIGKILL"); } catch {}
  clean();
  process.exit(128 + constants.signals[s]);
});
try {
  const names = process.argv.slice(2), todo = Object.entries(RUNS).filter(([n]) => !names.length || names.some((x) => n.includes(x)));
  if (!todo.length) ok(false, "no run of that name");
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let r; !stopping && (r = todo.shift()); ) await one(...r); }));
  if (stopping) await new Promise(() => {}); // (the handler above ends this process)
} finally {
  if (!stopping) clean();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
