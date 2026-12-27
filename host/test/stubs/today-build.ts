// A version from before a host kept copies of its state files: any that are there mean nothing to it, and its service runs
// bin/current itself. For test-release-e2e.mjs. Built only by the suite.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli } from "../../src/cli.ts";
import { dirOf } from "../../src/options.ts";
import { STARTER_ENV } from "../../src/release/starter.ts";

if (/^(run$|-)/.test(process.argv[2] ?? "run")) {
  const state = join(dirOf(process.argv.slice(2)), "state");
  try { for (const n of readdirSync(state)) if (n.startsWith("before-")) rmSync(join(state, n), { recursive: true, force: true }); } catch {}
  // (nor of the starts counted: it leaves them there)
  const f = join(state, "..", "upgrade-starts");
  try { const t = readFileSync(f, "utf8"); setTimeout(() => { if (!existsSync(f)) writeFileSync(f, t); }, 300); } catch {}
  process.env[STARTER_ENV] = "1"; // (so it leaves its service as it is)
}
cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
