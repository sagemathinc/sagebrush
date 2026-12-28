// The host as the service it is (systemd, KillMode=control-group): it's stopped and started as an update does it, in the
// middle of a turn, and its keepers, each in a scope of its own, don't notice. `end` ends a scope whole.
//   bun service.ts            KEEPER=<program>; needs a systemd of this user (XDG_RUNTIME_DIR)
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { KEEPER, kit } from "./kill-kit.ts";
const sh = (...a: string[]) => { const r = spawnSync(a[0], a.slice(1), { encoding: "utf8" }); return { ok: r.status === 0, out: (r.stdout + r.stderr).trim() }; };
const k = kit(), unit = `sbk-test-${process.pid}`, wrong: string[] = [];
const start = () => { const r = sh("systemd-run", "--user", "--collect", `--unit=${unit}`, "-p", "KillMode=control-group", `--setenv=UNIT=sagebrush-agent-${unit}`, `--setenv=XDG_RUNTIME_DIR=${process.env.XDG_RUNTIME_DIR}`, "--setenv=ACTS=1", process.execPath, new URL("host-side.ts", import.meta.url).pathname, k.dir, KEEPER); if (!r.ok) throw new Error(r.out); };
k.say({ id: "m1", lines: 200, ms: 40 }); start();
await k.until(() => k.log().length > 20); const pid = k.keeperPid(), group = readFileSync(`/proc/${pid}/cgroup`, "utf8").trim();
for (let i = 0; i < 4; i++) { const t = performance.now(); sh("systemctl", "--user", "stop", `${unit}.service`); if (k.keeperPid() !== pid || !readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("sb-keeper")) wrong.push("its keeper is gone with the service"); start(); console.log(`stopped and started in ${Math.round(performance.now() - t)} ms`); await Bun.sleep(1200); }
if (!(await k.until(() => k.done(["m1"]), 40_000))) wrong.push("never came to an end"); await Bun.sleep(100); wrong.push(...k.wrong(["m1"])); if (k.log().some((e) => e.t === "over")) wrong.push("the turn was cut off");
// (a cgroup that isn't an agent's own is never ended, whoever names it: here another program's)
const other = `sbk-other-${process.pid}.scope`; spawn("systemd-run", ["--user", "--scope", "--collect", "--quiet", `--unit=${other}`, "--slice=sagebrush-agents.slice", "sleep", "60"], { stdio: "ignore" }); await Bun.sleep(700);
const about = JSON.parse(k.read("k/a.1/about")), its = about.cgroup.replace(/[^/]+$/, other), lives = () => (readFileSync(`${its}/cgroup.procs`, "utf8").trim() ? true : false);
if (!lives()) wrong.push("no other program"); sh(KEEPER, "end", `SB_KEEPER=${"e".repeat(24)}`, its); await Bun.sleep(200); try { if (!lives()) throw 0; } catch { wrong.push("another program was ended"); } sh("systemctl", "--user", "stop", other);
sh(KEEPER, "end", `SB_KEEPER=${about.mark}`, about.cgroup); await Bun.sleep(300);
sh("systemctl", "--user", "stop", `${unit}.service`); console.log(JSON.stringify({ group: group.replace(/user-?@?\d+/g, "user"), cgroup: about.cgroup.endsWith(group.split("/").at(-1)!), wrong })); k.end(); process.exit(wrong.length ? 1 : 0);
