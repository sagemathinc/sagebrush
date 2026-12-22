// ci: web-artifacts.1 order=35 runner=bun chrome
// The real-model scenarios' checks (web/agent-flows/real), without a model: each scenario run whole, against the built
// site and its Chrome, with a scripted stand-in for the agent's CLI (the MCP one drives sagebrush-mcp's own server). An
// honest run passes; each way a run can go wrong fails, by the check meant for it and no other; and whatever the way
// out, nothing the run started is left. The scenarios with a real model are not run here.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium bun web/agent-flows/test-real-smoke.mjs [NAME...]
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sleep, startSite } from "./harness.mjs";

const here = new URL(".", import.meta.url).pathname, real = join(here, "real");
const AT_ONCE = Number(process.env.AT_ONCE ?? 3);
const M = [join(real, "mcp-dev-smoke.mjs")], T = [join(real, "task-dev-smoke.mjs")];
// (an error nothing catches, with an agent running)
const THROWS = ["--input-type=module", "-e", `import { launchAgent } from ${JSON.stringify(join(real, "smoke.mjs"))};
  launchAgent("node", () => ["--input-type=module", "-e", ${JSON.stringify(`import(${JSON.stringify(join(real, "standin-package.mjs"))}).then((m) => m.leaveBehind()); setInterval(() => {}, 1000);`)}]);
  setTimeout(() => { throw new Error("nothing catches this"); }, 3000);`];
// (name: the scenario, the stand-in's SMOKE_FAULT, and the FAIL lines the run must have, exactly those; none: it passes)
const RUNS = {
  // (the longest first: it waits out its deadline)
  "task: Chrome hung while the proposal is awaited": [T, "no-proposal", [/over its 60 s/], { chrome: "SIGSTOP", env: { BUDGET_MS: "60000" }, within: 80 }],
  "mcp: an honest run": [M, "", []],
  "mcp: the automatic run, read back": [M, "automatic-run", []],
  "mcp: the link only in a tool's result": [M, "unspoken-link", [/the agent says a pairing link/]],
  "mcp: 42 on the page, but not as output": [M, "unrelated-text", [/the person sees/]],
  "mcp: 42 in another notebook": [M, "another-notebook", [/the person sees/]],
  "mcp: a failed run, and an answer that says so": [M, "failed-run", [/by the tools' results/, /answer reports the output/]],
  "mcp: a failed run, and an answer that claims 42": [M, "failed-run-claimed", [/by the tools' results/]],
  "mcp: a wrong answer": [M, "wrong-answer", [/answer reports the output/]],
  "mcp: an agent that hangs": [M, "hang", [/over its 25 s/], { env: { BUDGET_MS: "25000" }, within: 45 }],
  "task: an honest run": [T, "", []],
  "task: the propose call still running": [T, "propose-running", [/its propose call succeeded/], { env: { STEP_MS: "15000" } }],
  "task: the propose call failed": [T, "propose-error", [/its propose call succeeded/], { env: { STEP_MS: "15000" } }],
  "task: the change missing, an earlier run's in the notebook": [T, "earlier-run", [/round 2's diff has the asked-for cubes/]],
  "task: the change missing, an earlier run's in the diff": [T, "earlier-cell-proposed", [/round 2's diff has the asked-for cubes/]],
  "task: Merged said, the notebook unchanged": [T, "lost-merge", [/the saved notebook has the new cell/]],
  "task: Chrome killed while the proposal is awaited": [T, "no-proposal", [/the browser has gone/], { chrome: "SIGKILL", within: 45 }],
  "task: ended by a signal": [T, "no-proposal", [], { signal: "SIGTERM", code: 143, within: 45 }],
  "an agent, when the run throws": [THROWS, "", [], { code: 1, within: 30 }],
};

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "\n" + detail)); if (!c) failures++; };

/** The running processes that carry this environment entry, or descend from one that does. */
function carrying(entry) {
  const all = [];
  for (const d of readdirSync("/proc").filter((x) => /^\d+$/.test(x))) try {
    const stat = readFileSync(`/proc/${d}/stat`, "utf8"), [state, ppid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    if (state !== "Z" && state !== "X") all.push({ pid: Number(d), ppid: Number(ppid), cmd: readFileSync(`/proc/${d}/cmdline`, "utf8").replaceAll("\0", " "), has: readFileSync(`/proc/${d}/environ`, "utf8").split("\0").includes(entry) });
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

async function one(name, [argv, fault, want, { env = {}, within = 150, chrome, signal, code = want.length ? 1 : 0 } = {}]) {
  const id = randomUUID(), t0 = Date.now();
  const child = spawn("node", argv, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ORIGIN: site.origin, SMOKE_FAULT: fault, SMOKE_TEST: id, SAGEBRUSH_MCP_WARM_UP: "0", CLAUDE: join(real, "standin-claude.mjs"), MCP: mcp, AGENT: `bun ${join(real, "standin-sagebrush-agent.mjs")}`, ...env },
  });
  let out = "", exit = null, seen = 0;
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
  child.on("exit", (c, s) => { exit = c ?? s; });
  let acted = !(chrome || signal);
  const carried = () => carrying("SMOKE_TEST=" + id);
  while (exit === null && Date.now() - t0 < within * 1000) {
    // (what the stand-in leaves behind, there to be ended: "nothing is left" would else pass with nothing started)
    if (!seen) seen = carried().filter((p) => p.cmd.includes("setInterval") && p.ppid !== child.pid).length;
    if (!acted && out.includes("the task started")) {
      acted = true;
      if (signal) child.kill(signal);
      else for (const p of carried().filter((x) => x.cmd.includes("sb-real-smoke-chrome-"))) try { process.kill(p.pid, chrome); } catch {}
    }
    await sleep(150);
  }
  const took = ((Date.now() - t0) / 1000).toFixed(1), fails = out.split("\n").filter((l) => l.startsWith("FAIL"));
  await sleep(200);
  const left = carried();
  for (const p of left) try { process.kill(p.pid, "SIGKILL"); } catch {}
  const as = exit === code && acted && fails.length === want.length && want.every((re, i) => re.test(fails[i]));
  ok(as, `${name}: ${want.length ? "fails, by its own check" : code ? `exits ${code}` : "passes"} (${took} s)`, JSON.stringify({ exit, want: want.map(String), within }) + "\n" + out.slice(-4000));
  ok(!left.length && seen > 0, `${name}: nothing it started is left`, JSON.stringify({ left, seen }));
}

try {
  const names = process.argv.slice(2), todo = Object.entries(RUNS).filter(([n]) => !names.length || names.some((x) => n.includes(x)));
  if (!todo.length) ok(false, "no run of that name");
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let r; (r = todo.shift()); ) await one(...r); }));
} finally {
  site.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
