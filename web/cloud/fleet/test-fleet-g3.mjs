// ci: web-sync.1 order=16
// G3 (Open in Sagebrush on a GPU machine): a GPU course machine is its own member's only; collaborators are refused
// server-side. Today no path grants a host outside its fleet (host grants name agents; a fleet is one person's; a browser
// reaches a host only through its own fleet's enrolled devices), so this pins that structurally (SEC, Dec 7 2026):
//   - a census of every statement under web/ that writes a host-binding table: each is decided with the gpu-course
//     guard (store.ts gpuCourseForeign), or is a narrowing (a delete, a revoke, an ack), or binds a NEW host id (pairing:
//     an id is never rebound, so it has no marker yet). A new write path that is none of these fails here, by name.
//   - the two decisions every binding write hangs on include the guard: the grant batch's chain and the lease decision.
//   - one person per fleet: fleet_accounts is written once, at genesis, only when neither the fleet nor the account is
//     bound, so nothing adds a second person to a fleet.
// The behaviour (a grant and a lease refused on a host marked under another fleet) is test-fleet-grants.mjs G-16.
// Standing rule (SEC): any team or multi-person host feature refuses gpu-course hosts, and its design goes to SEC first.
//   node web/cloud/fleet/test-fleet-g3.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 600)); } };

const root = execFileSync("git", ["-C", here, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const files = execFileSync("git", ["-C", root, "ls-files", "--", "web"], { encoding: "utf8" }).split("\n")
  .filter((f) => /\.(ts|mts|mjs|js)$/.test(f) && !/(^|\/)test-[^/]*$|\/test\/|harness|fixtures|\.d\.ts$/.test(f));
const read = (f) => readFileSync(join(root, f), "utf8");

/** The tables that bind a host to something (a fleet, a grant, an agent, a move, a lease). */
const BIND = ["fleet_hosts", "fleet_host_certs", "fleet_grants", "fleet_agents", "fleet_transfers", "fleet_host_queue", "lease_pending", "lease_clock"];
const WRITE = new RegExp(`(INSERT(?: OR [A-Z]+)? INTO|UPDATE|DELETE FROM) (${BIND.join("|")})\\b`, "g");

// ---- every write to a binding table, with the statement text that follows it (to the next statement)
const writes = [];
for (const f of files) {
  const t = read(f);
  for (const m of t.matchAll(WRITE)) {
    const rest = t.slice(m.index + m[0].length);
    const next = rest.search(/INSERT(?: OR [A-Z]+)? INTO |UPDATE [a-z_]+ (?:AS [a-z]+ )?SET|DELETE FROM |\n\s*(?:write|db\.prepare)\(/);
    writes.push({ file: f, verb: m[1].split(" ")[0], table: m[2], text: m[0] + (next < 0 ? rest : rest.slice(0, next)) });
  }
}

/** Why a write may bind without the guard, or that it is decided with it; null: neither (a failure). */
function why(w) {
  if (w.verb === "DELETE") return "narrowing (a delete)";
  if (w.verb === "UPDATE" && /SET revoked = 1\b/.test(w.text)) return "narrowing (a revocation)";
  if (w.verb === "UPDATE" && w.table === "lease_pending" && /SET acked = 1\b/.test(w.text)) return "narrowing (an ack)";
  // (only a plain INSERT INTO with no ON CONFLICT: an INSERT OR REPLACE, or an upsert, would rebind an existing id)
  if (w.file === "web/cloud/fleet/writers.ts" && (w.table === "fleet_hosts" || w.table === "fleet_host_certs") && w.text.startsWith("INSERT INTO ") && !/\bON CONFLICT\b/i.test(w.text))
    return "pairing a NEW host id (an id is never rebound, so it carries no marker)";
  if (w.file === "web/cloud/fleet/writers.ts" && /\$\{OK\}/.test(w.text)) return "decided by the grant batch (its chain holds the guard)";
  if (w.file === "web/cloud/fleet/store.ts" && w.table === "lease_clock" && /decided = 'ok'/.test(w.text)) return "decided by the lease decision (it holds the guard)";
  return null;
}

ok(writes.length >= 12, "G3-1: the census finds the binding writes", writes.map((w) => `${w.file} ${w.verb} ${w.table}`));
const undecided = writes.filter((w) => why(w) === null);
ok(undecided.length === 0, "G3-1: every write to a host-binding table is decided with the gpu-course guard, or is a narrowing or a new id",
  undecided.map((w) => `${w.file}: ${w.text.slice(0, 160)}`));
ok(writes.every((w) => w.file.startsWith("web/cloud/fleet/")), "G3-1: only the fleet Worker writes them", writes.filter((w) => !w.file.startsWith("web/cloud/fleet/")).map((w) => w.file));

// ---- the two decisions hold the guard, before their "ok"
{
  const W = read("web/cloud/fleet/writers.ts");
  const batch = W.slice(W.indexOf("async function grantBatch"));
  const g = batch.indexOf('check("not_granted", gpuCourseForeign("?2", "?3"), d.host, d.fleet);'), okAt = batch.indexOf('check("ok", "1");');
  ok(g > 0 && okAt > g, "G3-2: the grant batch's decision chain refuses a host marked under another fleet, before its ok");
  const S = read("web/cloud/fleet/store.ts");
  const decide = S.slice(S.indexOf("decide:"), S.indexOf("clock:"));
  const lg = decide.indexOf('gpuCourseForeign("?1", "?4")'), lok = decide.indexOf("ELSE 'ok'");
  ok(lg > 0 && lok > lg, "G3-2: the lease decision refuses it too, before its ok");
  ok(/export const gpuCourseForeign = \(host: string, fleet: string\) => `EXISTS \(SELECT 1 FROM fleet_host_liveness WHERE host = \$\{host\} AND fleet <> \$\{fleet\}\)`/.test(S),
    "G3-2: the guard is the marker under another fleet, exactly");
}

// ---- one person per fleet: fleet_accounts written once, at genesis, only when neither side is bound
{
  const acct = files.flatMap((f) => [...read(f).matchAll(/INSERT(?: OR [A-Z]+)? INTO fleet_accounts\b[^"`]*["`][^"`]*/g)].map((m) => ({ f, s: m[0] })));
  ok(acct.length === 1 && acct[0].f === "web/cloud/fleet/writers.ts" && /WHERE \?2 = 0 AND NOT EXISTS \(SELECT 1 FROM fleet_accounts WHERE fleet = \?1 OR account = \?6\)/.test(read(acct[0].f)),
    "G3-3: fleet_accounts is written once, at genesis (seq 0), only when neither the fleet nor the account is bound: no second person", acct);
  const upd = files.filter((f) => /UPDATE fleet_accounts\b/.test(read(f)));
  ok(upd.length === 0, "G3-3: and never rebound", upd);
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
