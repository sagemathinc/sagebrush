// A process is ended by its number only if it began when the keeper's files say: never another that has that number
// since. On both branches of the host: a Mac's asks the keeper's program, which counts there in microseconds. On Linux
// the program counts as Linux does in both; so .github/workflows/host-keeper.yml runs this on a real Mac too, where it's
// that branch alone. The numbers and the starts are those a real keeper wrote of its agent.
//   KEEPER=<sb-keeper> bun host/test/keeper/numbers.mjs
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nap, until } from "./host-kit.mjs";

const { KEEPER } = process.env, [plat] = process.argv.slice(2);
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 800)}` : ""}`); };
/** A `sleep` under a keeper of its own: its number, when it began as that keeper wrote it, and the signal that ended it (null: none yet). */
async function agent(secs) {
  const d = mkdtempSync("/tmp/sbkn-"), k = spawn(KEEPER, ["run", d, "/tmp", "--", "sleep", String(secs)], { stdio: "ignore", env: { ...process.env, SB_KEEPER: "0123456789abcdef01234567" } });
  await until(() => existsSync(join(d, "agent")), 5000, "the keeper's agent");
  const [pid, at] = readFileSync(join(d, "agent"), "utf8").trim().split(" ").map(Number);
  return { pid, at, get end() { try { const [, , sig] = readFileSync(join(d, "ended"), "utf8").split(" "); return Number(sig); } catch { return null; } }, async over() { if (this.end === null) try { process.kill(pid, "SIGKILL"); } catch {} await until(() => this.end !== null && k.exitCode !== null, 5000, "the keeper's end"); rmSync(d, { recursive: true, force: true }); } };
}
if (!plat) {
  const p = await agent(60), { at } = p;
  const run = (...a) => spawnSync(KEEPER, a.map(String)).status, no = at + 1;
  ok(run("is", p.pid, at) === 0 && run("is", p.pid, no) === 1 && run("kill", p.pid, no) === 1 && run("is", p.pid, at) === 0, "sb-keeper is, kill: of a number that began at another time, no, and it isn't ended");
  ok([["is", 0, at], ["kill", 1, 1], ["kill", -1, at], ["kill", p.pid, 0], ["kill", p.pid], ["kill", 2 ** 32 + p.pid, at], ["kill", "x", at]].every((a) => run(...a) === 2) && run("is", p.pid, at) === 0, "what isn't a process's number and its start is refused");
  ok(run("kill", p.pid, at) === 0 && (await until(() => p.end !== null, 5000, "its end"), p.end) === 9 && run("is", p.pid, at) === 1 && run("kill", p.pid, at) === 1, "the one that began then is ended, and isn't there any more");
  await p.over();
  for (const x of process.platform === "linux" ? ["linux", "darwin"] : [process.platform]) { const r = spawnSync(process.execPath, [new URL(import.meta.url).pathname, x], { encoding: "utf8", timeout: 100_000 }); process.stdout.write(r.stdout + r.stderr); if (r.status !== 0) bad++; }
  console.log(bad ? `${bad} wrong` : "all right");
  process.exit(bad ? 1 : 0);
}
Object.defineProperty(process, "platform", { value: plat });
const { openKeepers, Run, found } = await import("../../src/keeper/run.ts"), { folderOf } = await import("../../src/keeper/whose.ts");
/** A run whose files name two other programs, and what becomes of them when it's to end. `boot`: the journal's; `at`: how the start they name differs. */
async function one(what, { boot, keeperOff, agentOff, ends, unread }) {
  const host = mkdtempSync(join(tmpdir(), "sbkp-")), root = join(host, "run"), log = [], k = openKeepers({ root, keeper: KEEPER, hostVersion: "x", log: (l) => log.push(l) });
  const a = new Run(k, { key: "chat1", n: 1000, program: "claude", version: null, argv: ["x"], cwd: "/tmp", data: {} }); a.leave();
  if (boot) for (const f of readdirSync(root)) if (f.endsWith(".log")) writeFileSync(join(root, f), readFileSync(join(root, f), "utf8").replace(/"boot":"[^"]*"/, `"boot":"${boot}"`));
  const its = [await agent(30), await agent(30)], d = join(root, `${a.name}.1`);
  mkdirSync(d, { mode: 0o700 });
  writeFileSync(join(d, "about"), JSON.stringify({ keeper: 1, program: "claude", version: null, host: "x", mark: "abcdefabcdefabcdefabcdef", cgroup: null, of: folderOf(host) }));
  writeFileSync(join(d, "began"), `keeper 1 ${its[0].pid} ${its[0].at + keeperOff} b\n`); writeFileSync(join(d, "agent"), `${its[1].pid} ${unread ? 0 : its[1].at + agentOff}\n`);
  const [r] = found(k), pid = r.pid;
  ok(pid === (ends ? its[1].pid : 0), `${plat}: ${what}: its process is ${ends ? "that one" : "nobody"}`, pid);
  let gone = 0; const t = Date.now(); void r.gone.then(() => (gone = Math.max(1, Date.now() - t)));
  r.discard();
  // (a keeper that's still there writes how its agent ended)
  if (ends) { await until(() => its[1].end !== null, 10_000).catch(() => {}); writeFileSync(join(d, "ended"), "ended 0 9 0 0 0\n"); }
  await until(() => gone, 15_000).catch(() => {}); r.kill(); await nap(300);
  ok(its[1].end === (ends ? 9 : null) && its[0].end === null, `${plat}: ${what}: ${ends ? "it's ended, and no other" : "neither of the two that have the numbers is ended"}`, its.map((x) => x.end));
  ok(gone && !readdirSync(root).some((f) => f !== "epoch" && f !== ".sagebrush-keepers"), `${plat}: ${what}: nothing of the run is left`, { left: readdirSync(root), gone: gone ? `after ${gone} ms` : `not after ${Date.now() - t} ms`, "a look at a number": `${look()} ms` });
  const said = log.filter((l) => /can't be told/.test(l));
  ok(unread ? said.length === 1 && said[0] === `[keepers] chat1: when process ${its[1].pid} began can't be told, so it isn't ended by its number` : !said.length, `${plat}: ${what}: ${unread ? "the host's log says so once, with the chat and the number" : "nothing of that in the host's log"}`, log);
  for (const x of its) await x.over();
  rmSync(host, { recursive: true, force: true });
}
/** How long the keeper's program takes to say whose a number is: a Mac's host asks it at each look. */
const look = () => { const t = Date.now(); for (let i = 0; i < 10; i++) spawnSync(KEEPER, ["is", String(process.pid), "1"], { stdio: "ignore" }); return (Date.now() - t) / 10; };
console.log(`     ${plat}: a look at a number takes ${look()} ms`);
await one("the computer was started anew, and both numbers are others' now", { boot: "before", keeperOff: 1, agentOff: 1 });
await one("…and they began at the very same count", { boot: "before", keeperOff: 0, agentOff: 0 });
await one("the same start of the computer, and the agent's number is another's", { keeperOff: 0, agentOff: 1 });
await one("…and the keeper's too", { keeperOff: 1, agentOff: 1 });
await one("when the agent began couldn't be read", { keeperOff: 0, agentOff: 0, unread: true });
await one("the agent's own", { keeperOff: 0, agentOff: 0, ends: true });
process.exit(bad ? 1 : 0);
