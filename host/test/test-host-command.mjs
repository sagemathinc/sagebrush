// `sagebrush host ...` (packages/sagebrush/bin/sagebrush.cjs): the sagebrush command hands its arguments to the
// sagebrush-host program found beside it or on the PATH, and passes on its exit code; with none, it says how to get one;
// a file named host in the folder is still a program for sagebrush to run, never handed over.
//   bun host/test/test-host-command.mjs
// ci: checks.1 order=71 runner=bun
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("host-command");
const launcher = new URL("../../packages/sagebrush/bin/sagebrush.cjs", import.meta.url).pathname;
const home = tempHome("sbcmd-"), bin = join(home, "bin"), work = join(home, "work");
mkdirSync(bin); mkdirSync(work);
writeFileSync(join(bin, "sagebrush-host"), `#!/bin/sh\nprintf '%s|' "$@" > "${home}/args"\nexit 7\n`, { mode: 0o755 });
const node = Bun.which("node");
const run = (args, path) => Bun.spawnSync([node, launcher, ...args], { cwd: work, env: { HOME: home, PATH: path, SAGEBRUSH_NO_WORKER: "1" }, stdout: "pipe", stderr: "pipe" });
let r = run(["host", "upgrade", "--now", "--dir", "a b"], `${bin}:/usr/bin:/bin`);
ok(r.exitCode === 7 && readFileSync(join(home, "args"), "utf8") === "upgrade|--now|--dir|a b|", "sagebrush host hands every argument, as it is, to sagebrush-host, and passes on its exit code", { code: r.exitCode, err: r.stderr.toString() });
r = run(["host", "version"], "/usr/bin:/bin");
ok(r.exitCode === 2 && /no sagebrush-host here/.test(r.stderr.toString()), "no sagebrush-host anywhere: it says how to get one");
writeFileSync(join(work, "host"), "print(1)\n");
writeFileSync(join(home, "args"), "");
r = run(["host"], `${bin}:/usr/bin:/bin`);
ok(readFileSync(join(home, "args"), "utf8") === "", "a file named host in the folder is a program to run, not handed over");
done();
