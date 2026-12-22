// ci: none (started by test-real-smoke.mjs, not a suite itself)
// smoke.mjs's launchAgent on its own: the ways an agent's processes end that a scenario doesn't show.  SMOKE_FAULT:
//   throws              an error nothing catches, on SIGUSR2, with a process left behind
//   unmarked            a child with an environment of its own, its parent ended first (by the Ctrl-C the child ignores)
//   unmarked-orphan     the same, its parent gone before the end
//   unmarked-at-once    the same, its parent gone at once, before anything could see the child
//   grouped             the same, and the whole group told to stop at that moment, as timeout(1) does
//   signalled           the agent ended by a signal of its own: that is what its end is said to be
//   reused-pid          the agent gone, and its pid, and one seen before, another process's now
//   environment         which variables the agent is given
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchAgent, sleep } from "./smoke.mjs";

const MODE = process.env.SMOKE_FAULT, SIGNAL = process.env.GROUP_SIGNAL, PACKAGE = JSON.stringify(join(import.meta.dirname, "standin-package.mjs"));
let dir;
const start = (code) => launchAgent("node", (d) => { dir = d; return ["--input-type=module", "-e", code]; });
process.on("SIGUSR2", () => { if (MODE === "throws") throw new Error("nothing catches this"); go(); });
let go;
const told = new Promise((r) => { go = r; });
const say = (agent) => { const left = agent.close(); console.log(left.length ? "FAIL left: " + left : "ok   it says all of them ended"); process.exit(left.length ? 1 : 0); };

if (MODE === "throws") {
  start(`import { leaveBehind } from ${PACKAGE}; leaveBehind(); setInterval(() => {}, 1000);`);
  setInterval(() => {}, 1000);
} else if (MODE === "unmarked" || MODE === "unmarked-orphan") {
  // (the agent goes at Ctrl-C, or when its folder says so)
  const agent = start(`import { existsSync } from "node:fs"; import { startUnmarked } from ${PACKAGE}; startUnmarked(); setInterval(() => { if (existsSync("go")) process.exit(0); }, 50);`);
  await told;
  if (MODE === "unmarked-orphan") {
    while (agent.known.size < 3) await sleep(50);
    writeFileSync(join(dir, "go"), "");
    await agent.exited;
  }
  say(agent);
} else if (MODE === "unmarked-at-once") {
  const agent = start(`import { startUnmarked } from ${PACKAGE}; startUnmarked().unref(); process.exit(7);`);
  const code = await agent.exited;
  await told;
  if (code !== 7) { console.log("FAIL its exit code: " + code); process.exit(1); }
  say(agent);
} else if (MODE === "grouped") {
  // (told once the test has seen the first process left behind; the second is begun, and its parent gone, just before)
  const agent = start(`import { existsSync } from "node:fs"; import { leaveBehind, startUnmarked } from ${PACKAGE}; leaveBehind(); setInterval(() => { if (existsSync("go")) { startUnmarked().unref(); process.exit(0); } }, 5);`);
  await told;
  writeFileSync(join(dir, "go"), "");
  await agent.exited;
  process.kill(0, SIGNAL);
  setInterval(() => {}, 1000);
} else if (MODE === "signalled") {
  const agent = start(`process.kill(process.pid, "SIGTERM"); setInterval(() => {}, 1000);`), how = await agent.exited, gone = await launchAgent("no-such-program", () => []).exited;
  console.log("its end: " + how + ", " + gone);
  say(agent);
} else if (MODE === "reused-pid") {
  const agent = start("");
  await agent.exited;
  const others = [0, 1].map(() => spawn("node", ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }));
  const ended = others.map((o) => new Promise((r) => o.on("exit", () => r(true))));
  Object.defineProperty(agent.child, "pid", { value: others[0].pid });
  agent.known.set(others[1].pid, "1");
  agent.close();
  // (a signal sent has ended it by the time a later one's end is seen)
  const alive = await Promise.all(ended.map((e) => Promise.race([e.then(() => false), sleep(1500).then(() => true)])));
  for (const o of others) o.kill("SIGKILL");
  console.log(alive.every(Boolean) ? "ok   neither other process was ended" : "FAIL another process was ended " + alive);
  process.exit(alive.every(Boolean) ? 0 : 1);
} else if (MODE === "environment") {
  const agent = start(`console.log(process.env.SMOKE_NAMES.split(" ").filter((n) => n in process.env).join(" "))`);
  let out = "";
  agent.child.stdout.on("data", (d) => { out += d; });
  await new Promise((r) => agent.child.stdout.on("close", r));
  console.log("the agent has: " + out.trim());
  say(agent);
}
