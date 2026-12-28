// What the agents that run on while their host is away may take of the machine (share.ts agentsShare): on this computer's
// own systemd, in a slice of the test's. A command that takes all the memory is ended, and neither its agent nor what keeps
// it; whose it was is known, also once the agent's cgroup is gone. Without a systemd of this user: said, and nothing else.
//   bun host/test/test-agents-share.mjs
// ci: checks.1 order=90 runner=bun
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { agentsShare } from "../src/share.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("agents-share"), home = tempHome(), read = (f) => { try { return readFileSync(f, "utf8").trim(); } catch { return null; } };
const none = [], linux = process.platform === "linux";
ok(agentsShare("t", (l) => none.push(l), { run: join(home, "nothing") }) === null && none.length === (linux ? 1 : 0) && (!linux || /no systemd of this user/.test(none[0]) && /stopping it ends them/.test(none[0])), "without a systemd of this user: none, and what that means is said", none);

const said = [], top = `sbtest${process.pid}`, S = agentsShare("t", (l) => said.push(l), { top, total: 600 << 20 });
if (!S) console.log("     (the rest left out: no systemd of this user here)");
else {
  const env = { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR };
  // (the keeper's part here is a shell's: it starts the agent, stays, and says how it ended. The agent does what a line on its input says)
  const PY = "import sys,os,subprocess\nfor l in sys.stdin:\n  l=l.strip()\n  if l=='big': x=[bytearray(50<<20) for _ in range(40)]\n  elif l=='child': print('child',subprocess.run([sys.executable,'-c','x=[bytearray(50<<20) for _ in range(40)]']).returncode,flush=True)\n  elif l=='die': os.kill(os.getpid(),9)\n  else: print(open('/proc/self/oom_score_adj').read().strip(),os.nice(0),flush=True)\n";
  const agent = (name) => {
    const u = S.unit(name, ["bash", "-c", 'echo "keeper $(cat /proc/self/oom_score_adj)"; "$@"; echo "ended $?"; read x < <(sleep "$AFTER")', "bash", ...S.program(["python3", "-c", PY])]), p = spawn(u.argv[0], u.argv.slice(1), { env: { ...env, AFTER: name.startsWith("stays") ? "1.5" : "0.01", ITS_KEY: "for-its-eyes" }, stdio: ["pipe", "pipe", "inherit"] }), a = { p, cgroup: u.cgroup, out: "", place: S.place(u.cgroup) };
    p.stdout.on("data", (b) => { a.out += b; }); p.stdin.on("error", () => {});
    a.say = async (l, re) => { p.stdin.write(`${l}\n`); await until(() => re.test(a.out), 30_000); return re.exec(a.out); };
    a.over = new Promise((r) => p.once("exit", r));
    return a;
  };
  const cg = `/sys/fs/cgroup/user.slice/user-${process.getuid()}.slice/user@${process.getuid()}.service/${top}.slice`;
  // (where the machine has swap, what's over the limit goes there and nothing is ended: these have none)
  const noSwap = () => spawnSync("systemctl", ["--user", "set-property", "--runtime", `${top}-agents.slice`, "MemorySwapMax=0"], { env }).status === 0;
  const ends = (a) => Promise.race([a.over, new Promise((_, no) => setTimeout(() => no(new Error(`it hasn't ended: ${JSON.stringify(a.out)}`)), 60_000).unref())]);
  try {
    ok(await S.limits && noSwap() && !said.length, "the limits are set", said);
    const a = agent("one"), b = agent("two"), its = await a.say("who", /^keeper (\S+)\n(\d+) (\d+)$/m);
    ok(read(join(cg, `${top}-agents.slice`, "memory.max")) === String(344 << 20) && Number(read(join(cg, "cpu.weight")) ?? 0) < 100 && existsSync(a.cgroup), "all agents together: the memory but for a reserve, and less of the CPU than what else runs", [read(join(cg, `${top}-agents.slice`, "memory.max")), read(join(cg, "cpu.weight"))]);
    ok(its && Number(its[2]) > Number(its[1]) && Number(its[3]) >= 5 && a.cgroup.endsWith("/t-one.scope"), "an agent is ended before its keeper when the memory is full, and gives way to the host", its?.slice(1));
    // (any user of the computer may read what a process was started with, and systemd says it of a unit)
    const shown = spawnSync("systemctl", ["--user", "show", "t-one.scope"], { env, encoding: "utf8" }).stdout, args = readFileSync(`/proc/${a.p.pid}/cmdline`, "utf8"), pids = read(join(a.cgroup, "cgroup.procs")).split("\n");
    ok(/^Id=t-one\.scope$/m.test(shown) && args.includes("keeper") && !(shown + args).includes("for-its-eyes") && pids.every((p) => !(read(`/proc/${p}/cmdline`) ?? "").includes("for-its-eyes") && readFileSync(`/proc/${p}/environ`, "utf8").includes("for-its-eyes")), "what an agent is given in its environment is there alone: not in its unit, nor in any command's arguments", pids);
    const c = await a.say("child", /^child (\S+)$/m);
    ok(c?.[1] === "-9" && a.place.outOfMemory() && !a.place.outOfMemory() && !b.place.outOfMemory(), "a command that takes all the memory is ended, and known to have been ended for that, once; the other agent's isn't said to be", c);
    ok(await a.say("who", /ended|^\d+ \d+\n[^]*^\d+ \d+$/m) && !/ended/.test(a.out) && a.p.exitCode === null, "…its agent and its keeper run on", a.out);
    a.p.stdin.write("big\n"); await ends(a); await until(() => !existsSync(a.cgroup), 5000);
    ok(/ended 137/.test(a.out) && !existsSync(a.cgroup) && !b.place.outOfMemory() && a.place.outOfMemory(), "an agent that takes it itself, and whose cgroup is gone by then: known", a.out);
    a.place.over(); ok(!a.place.outOfMemory(), "…and said once");
    b.p.stdin.write("die\n"); await ends(b); await until(() => !existsSync(b.cgroup), 5000); b.place.over();
    ok(/ended 137/.test(b.out) && !b.place.outOfMemory(), "one that was killed for another reason isn't said to have been ended for memory", b.out);
    // (as a host that was started again finds one: what was before isn't news)
    const d = agent("stays"); await d.say("child", /^child (\S+)$/m); const later = S.place(d.cgroup);
    ok(!later.outOfMemory() && d.place.outOfMemory(), "a host that comes back to an agent takes what was before for no news");
    d.p.stdin.end(); await ends(d);
  } finally { for (const u of [`${top}.slice`, `${top}-agents.slice`]) { spawnSync("systemctl", ["--user", "revert", u], { env }); spawnSync("systemctl", ["--user", "stop", u], { env }); } }
}
done();
