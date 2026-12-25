// A new version that comes up, and ends some seconds later, at each start; it keeps the paired devices in a newer format
// than the version before can read. For test-release-e2e.mjs. Built only by the suite.
import { cli } from "../../src/cli.ts";
import { SESSIONS } from "../../src/sessions.ts";

SESSIONS.version = 2;
SESSIONS.migrations![1] = (d) => ({ ...(d as object), since: 2 });
if (/^(run$|-)/.test(process.argv[2] ?? "run")) setTimeout(() => process.exit(9), 3000);
cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
