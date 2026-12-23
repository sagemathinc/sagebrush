// `sagebrush host ...` (packages/sagebrush/bin/sagebrush.cjs): the sagebrush command hands its arguments to the
// sagebrush-host program found beside it or on the PATH, and passes on its exit code; with none, it says how to get one;
// a file named host in the folder is still a program for sagebrush to run, never handed over.
//   bun host/test/test-host-command.mjs
// ci: checks.1 order=71 runner=bun
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("host-command");
const launcher = new URL("../../packages/sagebrush/bin/sagebrush.cjs", import.meta.url).pathname;
const home = tempHome("sbcmd-"), bin = join(home, "bin"), work = join(home, "work");
mkdirSync(bin); mkdirSync(work);
writeFileSync(join(bin, "sagebrush-host"), `#!/bin/sh\nprintf '%s|' "$@" > "${home}/args"\nexit 7\n`, { mode: 0o755 });
const node = Bun.which("node");
const run = (args, path, extra = {}) => Bun.spawnSync([node, launcher, ...args], { cwd: work, env: { HOME: home, PATH: path, SAGEBRUSH_NO_WORKER: "1", ...extra }, stdout: "pipe", stderr: "pipe" });
let r = run(["host", "upgrade", "--now", "--dir", "a b"], `${bin}:/usr/bin:/bin`);
ok(r.exitCode === 7 && readFileSync(join(home, "args"), "utf8") === "upgrade|--now|--dir|a b|", "sagebrush host hands every argument, as it is, to sagebrush-host, and passes on its exit code", { code: r.exitCode, err: r.stderr.toString() });
r = run(["host", "version"], "/usr/bin:/bin");
ok(r.exitCode === 2 && /no sagebrush-host here/.test(r.stderr.toString()), "no sagebrush-host anywhere: it says how to get one");
writeFileSync(join(work, "host"), "print(1)\n");
writeFileSync(join(home, "args"), "");
r = run(["host"], `${bin}:/usr/bin:/bin`);
ok(readFileSync(join(home, "args"), "utf8") === "", "a file named host in the folder is a program to run, not handed over");
rmSync(join(work, "host"));
// (where the installer put it: ~/.sagebrush-host/bin/current, not on the PATH)
const inst = join(home, ".sagebrush-host"), v = join(inst, "versions", "0.1.2");
mkdirSync(v, { recursive: true }); mkdirSync(join(inst, "bin"), { recursive: true });
writeFileSync(join(v, "sagebrush-host"), `#!/bin/sh\necho installed "$@"\n`, { mode: 0o755 });
symlinkSync("../versions/0.1.2/sagebrush-host", join(inst, "bin", "current"));
r = run(["host", "version"], "/usr/bin:/bin");
ok(r.exitCode === 0 && r.stdout.toString().trim() === "installed version", "the one-line install's host (~/.sagebrush-host/bin/current), not on the PATH: found", { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() });
const alt = join(home, "alt"); mkdirSync(join(alt, "bin"), { recursive: true });
writeFileSync(join(alt, "bin", "current"), `#!/bin/sh\necho alt\n`, { mode: 0o755 });
r = run(["host"], "/usr/bin:/bin", { SB_HOST_DIR: alt });
ok(r.stdout.toString().trim() === "alt", "…or SB_HOST_DIR's");
// (a folder named host isn't a program: still handed over)
mkdirSync(join(work, "host"));
writeFileSync(join(home, "args"), "");
r = run(["host", "version"], `${bin}:/usr/bin:/bin`);
ok(r.exitCode === 7 && readFileSync(join(home, "args"), "utf8") === "version|", "a folder named host in this folder doesn't stop the hand-over", { code: r.exitCode, err: r.stderr.toString() });
rmSync(join(work, "host"), { recursive: true });
// (a sagebrush-host earlier on the PATH that can't run: skipped for the next one)
const early = join(home, "early"); mkdirSync(early);
writeFileSync(join(early, "sagebrush-host"), "not a program\n", { mode: 0o644 });
writeFileSync(join(home, "args"), "");
r = run(["host", "version"], `${early}:${bin}:/usr/bin:/bin`);
ok(r.exitCode === 7 && readFileSync(join(home, "args"), "utf8") === "version|", "a sagebrush-host on the PATH that can't run is skipped for one that can", { code: r.exitCode, err: r.stderr.toString() });
done();
