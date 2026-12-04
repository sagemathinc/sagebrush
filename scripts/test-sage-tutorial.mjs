// ci: web-runner-sync.2 order=30
// The Sage Tutorial's expected-pass ratchet runs only in the long tier.
import { spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const tests = fileURLToPath(new URL("../test/sage-tutorial/test_replay.py", import.meta.url));
const checked = spawnSync("python3", [tests], { stdio: "inherit" });
if (checked.error) console.error(checked.error.message);
if (checked.status !== 0) process.exit(checked.status ?? 1);

const runner = fileURLToPath(new URL("../test/sage-tutorial/run.py", import.meta.url));
const jobs = Math.min(4, Number(process.env.SAGEBRUSH_CPUS) || availableParallelism());
const result = spawnSync("python3", [runner, "--jobs", String(jobs)], { stdio: "inherit" });
if (result.error) console.error(result.error.message);
if (result.signal) console.error(`Sage Tutorial ratchet terminated by ${result.signal}`);
process.exitCode = result.status ?? 1;
