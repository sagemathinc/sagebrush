// ci: web-runner-sync.2 order=30
// The Python Tutorial corpus ratchet (test/python-tutorial/README.md) in CI's long tier, after the Numbl corpus in
// web-runner-sync's long-tier step (that job sets up Python 3.14 and builds the CLI this runs).
//   node scripts/web-tests.mjs run web-runner-sync.2    (or: node scripts/test-python-tutorial.mjs, after the CLI build)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(new URL("../test/python-tutorial/run.py", import.meta.url));
const quota = Number(process.env.SAGEBRUSH_CPUS) || 4;
const jobs = String(Math.max(1, Math.min(4, Math.floor(quota))));
const result = spawnSync("python3", [runner, "--node", process.execPath, "--jobs", jobs], {
  stdio: "inherit",
});
if (result.error) console.error(result.error.message);
if (result.signal) console.error(`Python Tutorial runner terminated by ${result.signal}`);
process.exitCode = result.status ?? 1;
