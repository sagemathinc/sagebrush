// ci: web-sync.1 order=13
// The sign-in window a signed fleet write needs: at most AUTH_MAX_AGE_MS old (15 minutes, cocalc-ai's default
// fresh-auth window; William, Dec 9 2026) and at most AUTH_SKEW_MS ahead (the 5-minute clock skew). Stated in places
// that must agree, or one refuses what another accepts: the mirrored core's chain.mjs and verify.mjs (sagebrush-agent's
// own, whose four copies its test/fleet-auth-window.test.mjs keeps equal), the service's writers.ts (served to the
// signer page as fresh_ms; person.ts and pairing.ts import it) and fleet-device.ts's createFleet, in the browser. The signer page (web/cloud/keys/page/fleet.ts) has no
// number of its own: it reads fresh_ms and stops 30 s short of it. The agents page (web/agents/fleet/page.ts) checks an
// entry through fleet-verify.ts: the sign-in window (the core's stale_auth) and the entry's own 5-minute time (entry_time) both.
//
//   node web/cloud/fleet/test-fleet-auth-window.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "../..");
const AGE_MS = 15 * 60_000, SKEW_MS = 5 * 60_000;
let failures = 0, count = 0;
function ok(cond, what, extra) {
  count++;
  if (!cond) (failures++, console.log("FAIL", what, extra === undefined ? "" : JSON.stringify(extra)));
}
const read = (file) => readFileSync(join(web, file), "utf8");

// (each file's one definition, as written: "<n> * 60_000" or a plain number)
function value(file, re) {
  const all = [...read(file).matchAll(re)];
  ok(all.length === 1, `${file}: exactly one definition of ${re.source}`, all.length);
  if (all.length !== 1) return NaN;
  const [, a, b] = all[0];
  return b === undefined ? Number(a.replace(/_/g, "")) : Number(a) * Number(b.replace(/_/g, ""));
}
const num = "([0-9_]+)(?: \\* ([0-9_]+))?";
const def = (prefix, name) => new RegExp(`^${prefix}${name} = ${num};$`, "gm");

// A-1: every copy of both sides
for (const [file, prefix] of [["workspace/fleet/core/chain.mjs", "const "], ["workspace/fleet/core/verify.mjs", "const "], ["cloud/fleet/writers.ts", "export const "], ["workspace/fleet-device.ts", "const "]]) {
  ok(value(file, def(prefix, "AUTH_MAX_AGE_MS")) === AGE_MS, `A-1: ${file}: AUTH_MAX_AGE_MS is 15 minutes`);
  ok(value(file, def(prefix, "AUTH_SKEW_MS")) === SKEW_MS, `A-1: ${file}: AUTH_SKEW_MS is 5 minutes`);
}
// A-1: no copy keeps a single constant for both sides, and the service's checks use the split one
for (const file of ["workspace/fleet/core/chain.mjs", "workspace/fleet/core/verify.mjs", "cloud/fleet/writers.ts", "cloud/fleet/person.ts", "cloud/fleet/pairing.ts", "workspace/fleet-device.ts"]) {
  const src = read(file);
  ok(!/\bAUTH_MS\b|\bAUTH_FRESH_MS\b/.test(src), `A-1: ${file}: no AUTH_MS or AUTH_FRESH_MS`);
  ok(!/\+ AUTH_MAX_AGE_MS\b/.test(src), `A-1: ${file}: AUTH_MAX_AGE_MS never bounds the future side`);
}
// (fresh-auth 1b: the gate (cloud/auth/sensitive.ts) and person.ts's check at the write judge a grant by one function)
ok(value("cloud/auth/sensitive.ts", def("export const ", "FRESH_SKEW_MS")) === SKEW_MS, "A-1: cloud/auth/sensitive.ts: FRESH_SKEW_MS is 5 minutes");
ok(/import \{[^}]*\bAUTH_MAX_AGE_MS\b[^}]*\} from "\.\/writers\.ts";/.test(read("cloud/fleet/person.ts")) && /return freshCovers\(\{ reauthMs, freshUntil \}, now\) && authTimeMs === reauthMs;/.test(read("cloud/fleet/person.ts")), "A-1: cloud/fleet/person.ts serves writers.ts's window, and checks a write by freshCovers and the exact sign-in");
// (createFleet checks the window it is given, 15 minutes when given none; the page gives it the session's own: A-2)
const device = read("workspace/fleet-device.ts");
ok(/freshMs = opts\.freshMs \?\? AUTH_MAX_AGE_MS;/.test(device) && /if \(now - opts\.authTimeMs > freshMs \|\| opts\.authTimeMs > now \+ AUTH_SKEW_MS\) throw/.test(device), "A-1: fleet-device.ts's createFleet checks the sign-in with the window given, AUTH_MAX_AGE_MS without one");
// (fresh-auth 1a: the pairing claim checks the approving session's own grant through person.ts reauthCovers, and an
//  approval's own claim window, never a window of its own for the sign-in)
const pairing = read("cloud/fleet/pairing.ts");
ok(/reauthCovers\(reauthMs, freshUntil, a\.auth_time_ms, tc\)/.test(pairing) && /tc > a\.at_ms \+ APPROVAL_CLAIM_MS/.test(pairing) && !/AUTH_MAX_AGE_MS/.test(pairing), "A-1: pairing.ts checks the session's grant (reauthCovers) and the approval's 15-minute claim window, and no sign-in age of its own");

// A-1b: an entry's own time (at_ms) has the service's tighter limit, ENTRY_SKEW_MS (5 minutes), checked the same in the
// browser verifier before an entry is shown (fleet-verify.ts checkEntry: entry_time), and the sign-in's age is
// judged by the session's own window, as the service does (#23107)
ok(value("cloud/fleet/writers.ts", def("export const ", "ENTRY_SKEW_MS")) === SKEW_MS, "A-1b: writers.ts ENTRY_SKEW_MS is 5 minutes");
ok(value("workspace/fleet-verify.ts", def("export const ", "ENTRY_SKEW_MS")) === SKEW_MS, "A-1b: fleet-verify.ts ENTRY_SKEW_MS is 5 minutes");
ok(/now - body\.at_ms > ENTRY_SKEW_MS \|\| body\.at_ms - Math\.max\(now, latest\) > ENTRY_SKEW_MS\) refuseEntry\("entry_time"\)/.test(read("workspace/fleet-verify.ts")), "A-1b: checkEntry refuses an entry outside ENTRY_SKEW_MS on either side (entry_time)");
ok(value("workspace/fleet-verify.ts", def("const ", "AUTH_SKEW_MS")) === SKEW_MS, "A-1b: fleet-verify.ts AUTH_SKEW_MS is 5 minutes");
const agents = read("agents/fleet/page.ts");
ok(/now - body\.auth_time_ms <= freshMs && body\.auth_time_ms <= now \+ AUTH_SKEW_MS\)\) refuseEntry\("stale_auth"\)/.test(read("workspace/fleet-verify.ts")) && (read("workspace/fleet-verify.ts").match(/^ +judgeAge\(\);$/gm) ?? []).length === 2, "A-1b: checkEntry judges the sign-in, for both kinds of entry, by the window it is given");
ok(/clock\(\), sess\?\.freshMs\)/.test(agents) && /clock\(\), sess\.freshMs\)/.test(agents) && /clock\(\) - s\.authTime > sess\.freshMs/.test(agents) && !/\b(900_000|15 \* 60_000|15 minutes)\b/.test(agents), "A-1b: the agents page uses the session's own window at Check, at Submit and in its warning, and states none of its own");

// A-2: the page's check is fresh_ms as served, less its 30 s margin, and no constant of its own
const page = read("cloud/keys/page/fleet.ts");
ok(/^const fresh = \(s: Session\) => s\.reauth_ms !== null && s\.now_ms - s\.reauth_ms < s\.fresh_ms - 30_000;$/m.test(page), "A-2: the page's fresh() is the served fresh_ms less 30 s");
ok(!/\b(300_000|900_000|5 \* 60_000|15 \* 60_000)\b/.test(page), "A-2: the page states no window of its own");
ok(/createFleet\(fleet, \{[^}]*\bnow: s\.now_ms, freshMs: s\.fresh_ms \}\)/.test(page), "A-2: the page creates a fleet with the served window and the service's clock (#13131)");
// A-3: what the service serves as fresh_ms is the age
// (fresh-auth 1a: the session's own grant, fresh_until - reauth_ms, and the default without one)
ok(/fresh_ms: r === null \? AUTH_MAX_AGE_MS : f !== null \? f - r : 0, fresh_until: f \}/.test(read("cloud/fleet/person.ts")), "A-3: person.ts serves fresh_ms as the session's own grant, 0 for a re-authentication without one, AUTH_MAX_AGE_MS for none");

console.log(`${count - failures}/${count} auth-window checks passed`);
if (failures) process.exit(1);
