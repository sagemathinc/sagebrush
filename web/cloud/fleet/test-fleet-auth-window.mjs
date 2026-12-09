// ci: web-sync.1 order=13
// The sign-in window a signed fleet write needs, stated in four places that must agree, or one refuses what another
// accepts: the mirrored core's AUTH_MS (web/workspace/fleet/core/chain.mjs and verify.mjs, sagebrush-agent's own, whose
// four copies its test/fleet-auth-window.test.mjs keeps equal), the service's writers.ts AUTH_MS (served to the signer
// page as fresh_ms) and pairing.ts AUTH_FRESH_MS (an approval's age at the claim). The page (web/cloud/keys/page/fleet.ts)
// has no number of its own: it reads fresh_ms from GET /api/fleet/v1/session and stops 30 s short of it.
// 15 minutes: cocalc-ai's default fresh-auth window (William, Dec 9 2026).
//
//   node web/cloud/fleet/test-fleet-auth-window.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "../..");
const WINDOW_MS = 15 * 60_000;
let failures = 0, count = 0;
function ok(cond, what, extra) {
  count++;
  if (!cond) (failures++, console.log("FAIL", what, extra === undefined ? "" : JSON.stringify(extra)));
}

// (each file's one definition, as written: "<n> * 60_000" or a plain number)
function value(file, re) {
  const all = [...readFileSync(join(web, file), "utf8").matchAll(re)];
  ok(all.length === 1, `${file}: exactly one definition`, all.length);
  if (all.length !== 1) return NaN;
  const [, a, b] = all[0];
  return b === undefined ? Number(a.replace(/_/g, "")) : Number(a) * Number(b.replace(/_/g, ""));
}
const num = "([0-9_]+)(?: \\* ([0-9_]+))?";
for (const [file, re] of [
  ["workspace/fleet/core/chain.mjs", new RegExp(`^const AUTH_MS = ${num};$`, "gm")],
  ["workspace/fleet/core/verify.mjs", new RegExp(`^const AUTH_MS = ${num};$`, "gm")],
  ["cloud/fleet/writers.ts", new RegExp(`^export const AUTH_MS = ${num};$`, "gm")],
  ["cloud/fleet/pairing.ts", new RegExp(`^export const AUTH_FRESH_MS = ${num};$`, "gm")],
]) {
  const v = value(file, re);
  ok(v === WINDOW_MS, `A-1: ${file}: the window is 15 minutes`, v);
}

// A-2: the page's check is fresh_ms as served, less its 30 s margin, and no constant of its own
const page = readFileSync(join(web, "cloud/keys/page/fleet.ts"), "utf8");
ok(/^const fresh = \(s: Session\) => s\.reauth_ms !== null && s\.now_ms - s\.reauth_ms < s\.fresh_ms - 30_000;$/m.test(page), "A-2: the page's fresh() is the served fresh_ms less 30 s");
ok(!/\b(300_000|900_000|5 \* 60_000|15 \* 60_000)\b/.test(page), "A-2: the page states no window of its own");
// A-3: what the service serves as fresh_ms is writers.ts's AUTH_MS
ok(/fresh_ms: AUTH_MS \}/.test(readFileSync(join(web, "cloud/fleet/person.ts"), "utf8")), "A-3: person.ts serves fresh_ms: AUTH_MS");

console.log(`${count - failures}/${count} auth-window checks passed`);
if (failures) process.exit(1);
