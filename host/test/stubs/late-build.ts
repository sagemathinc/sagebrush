// A new version that comes up, and ends some seconds later, at each start; it keeps the paired devices in a newer format
// than the version before can read. With a file `<its folder>.hang` it stands still instead, as soon as it has done that,
// and answers nothing. For test-release-e2e.mjs. Built only by the suite.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cli } from "../../src/cli.ts";
import { dirOf } from "../../src/options.ts";
import { SESSIONS } from "../../src/sessions.ts";

SESSIONS.version = 2;
SESSIONS.migrations![1] = (d) => ({ ...(d as object), since: 2 });
if (/^(run$|-)/.test(process.argv[2] ?? "run")) {
  const dir = dirOf(process.argv.slice(2)), hang = existsSync(`${dir}.hang`);
  const newer = () => { try { return JSON.parse(readFileSync(join(dir, "sessions.json"), "utf8")).v === 2; } catch { return false; } };
  // (longer than an install waits, and then gone, as when the service manager kills it)
  if (hang) setInterval(() => { if (newer()) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 33_000); process.exit(9); } }, 1);
  else setTimeout(() => process.exit(9), 3000);
}
cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
