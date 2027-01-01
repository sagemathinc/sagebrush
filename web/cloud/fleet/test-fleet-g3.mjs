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
  .filter((f) => /\.(ts|mts|mjs|js|sql)$/.test(f) && !/(^|\/)test-[^/]*$|\/test\/|harness|fixtures|\.d\.ts$/.test(f));
const read = (f) => readFileSync(join(root, f), "utf8");
// (a file's statements as SQLite sees them: adjacent string pieces joined ("a" + "b"), every run of whitespace, newlines
//  included, one space; so a keyword or a table name on the next line, or an ON / CONFLICT split over two, still matches)
const norm = (t) => t.replace(/(["'`])\s*\+\s*\1/g, "").replace(/\s+/g, " ");

/** The tables that bind a host to something (a fleet, a grant, an agent, a move, a lease). */
const BIND = ["fleet_hosts", "fleet_host_certs", "fleet_grants", "fleet_agents", "fleet_transfers", "fleet_host_queue", "lease_pending", "lease_clock"];
// (every SQLite form that writes a row: INSERT [OR x] INTO, REPLACE INTO, UPDATE [OR x], DELETE FROM,
//  in any letter case, since SQLite reads its keywords so)
const VERB = "INSERT(?: OR [A-Z]+)? INTO|REPLACE INTO|UPDATE(?: OR [A-Z]+)?|DELETE FROM";
const WRITE = new RegExp(`\\b(${VERB}) (${BIND.join("|")})\\b`, "gi");
const NEXT = new RegExp(`\\b(?:${VERB}) [a-z_]+\\b| (?:write|db\\.prepare)\\(`, "i");

// (where pairHost's body is, in writers.ts's normalized text: the only place a new host id is inserted)
const W_NORM = norm(read("web/cloud/fleet/writers.ts"));
const PAIR_FROM = W_NORM.indexOf("export async function pairHost("), PAIR_TO = W_NORM.indexOf("async function ", PAIR_FROM + 30);
// (pairHost renamed or gone: the exemption has no window, so it fails here rather than covering the whole file)
ok(PAIR_FROM >= 0 && PAIR_TO > PAIR_FROM, "G3-1: pairHost is found in writers.ts (the pairing exemption's window)", { PAIR_FROM, PAIR_TO });

// ---- every write to a binding table, with the statement text that follows it (to the next statement)
const census = (f, text) => {
  const t = norm(text), writes = [];
  for (const m of t.matchAll(WRITE)) {
    const rest = t.slice(m.index + m[0].length);
    const next = rest.search(NEXT);
    writes.push({ file: f, at: m.index, verb: m[1].toUpperCase(), table: m[2].toLowerCase(), text: m[0] + (next < 0 ? rest : rest.slice(0, next)) });
  }
  return writes;
};
const writes = files.flatMap((f) => census(f, read(f)));
// (putting the site back from a night's records: no computer that was in them is let in. This one statement, in this one
//  file, which the person runs by hand and no Worker serves)
const PUT_BACK = "web/cloud/records/putback.ts", PUT_BACK_ENDS = 'UPDATE fleet_hosts SET revoked = 1"); ';
const putBack = (w) => w.file === PUT_BACK && w.text.startsWith(PUT_BACK_ENDS);
// (an UPDATE's SET list, to its WHERE)
const setList = (w) => (/ SET (.*?)(?: WHERE |$)/i.exec(w.text) ?? [, ""])[1];

/** Why a write may bind without the guard, or that it is decided with it; null: neither (a failure). */
function why(w) {
  if (w.verb === "DELETE FROM") return "narrowing (a delete)";
  if (putBack(w)) return "narrowing (every computer revoked, as the site is put back)";
  // (a revocation sets revoked = 1 and nothing else: one that also moves fleet, host, agent or account is a rebind)
  if (w.verb === "UPDATE" && /^revoked = 1$/.test(setList(w).trim())) return "narrowing (a revocation)";
  if (w.verb === "UPDATE" && w.table === "lease_pending" && /^acked = 1$/.test(setList(w).trim())) return "narrowing (an ack)";
  // (pairing: only pairHost's plain INSERT INTO, never REPLACE or an upsert, which would rebind an existing id)
  if (w.file === "web/cloud/fleet/writers.ts" && (w.table === "fleet_hosts" || w.table === "fleet_host_certs") && w.verb === "INSERT INTO"
    && w.at > PAIR_FROM && w.at < PAIR_TO && !/\bON CONFLICT\b/i.test(w.text))
    return "pairing a NEW host id in pairHost (an id is never rebound, so it carries no marker)";
  if (w.file === "web/cloud/fleet/writers.ts" && /\$\{OK\}/.test(w.text)) return "decided by the grant batch (its chain holds the guard)";
  if (w.file === "web/cloud/fleet/store.ts" && w.table === "lease_clock" && /decided = 'ok'/.test(w.text)) return "decided by the lease decision (it holds the guard)";
  return null;
}

ok(writes.length >= 12, "G3-1: the census finds the binding writes", writes.map((w) => `${w.file} ${w.verb} ${w.table}`));
const undecided = writes.filter((w) => why(w) === null);
ok(undecided.length === 0, "G3-1: every write to a host-binding table is decided with the gpu-course guard, or is a narrowing or a new id",
  undecided.map((w) => `${w.file}: ${w.text.slice(0, 160)}`));
const elsewhere = (l) => l.filter((w) => !w.file.startsWith("web/cloud/fleet/") && !putBack(w));
ok(elsewhere(writes).length === 0 && writes.filter(putBack).length === 1, "G3-1: only the fleet Worker writes them, and the put-back its one line", elsewhere(writes).map((w) => `${w.file}: ${w.text.slice(0, 160)}`));
{ // (controls: any other write in that file, or that one in another, is found)
  const P = read(PUT_BACK), line = 'fleet.run("UPDATE fleet_hosts SET revoked = 1");', found = (f, t) => elsewhere(census(f, t)).length;
  const others = ['fleet.run("UPDATE fleet_hosts SET revoked = 0");', 'fleet.run("UPDATE fleet_hosts SET revoked = 1, fleet = ?");', 'fleet.run("UPDATE fleet_hosts SET revoked = 1 WHERE host = ?");', 'fleet.run("INSERT INTO fleet_hosts (host) VALUES (?)");', 'fleet.run("UPDATE fleet_grants SET revoked = 1");', 'fleet.run("DELETE FROM fleet_hosts");'];
  ok(P.split(line).length === 2 && found(PUT_BACK, P) === 0 && others.every((x) => found(PUT_BACK, P.replace(line, x)) === 1 && found(PUT_BACK, P.replace(line, `${line} ${x}`)) === 1) && found("web/cloud/records/marks.ts", line) === 1,
    "G3-1: (control) another write there, or this one elsewhere, is refused", others.map((x) => found(PUT_BACK, P.replace(line, x))));
}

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
  // (every form that writes an owner row: INSERT [OR x] INTO and REPLACE INTO; only a plain INSERT INTO keeps the first)
  const acct = files.flatMap((f) => [...norm(read(f)).matchAll(/\b(INSERT(?: OR [A-Z]+)? INTO|REPLACE INTO) fleet_accounts\b/gi)].map((m) => ({ f, verb: m[1].toUpperCase() })));
  ok(acct.length === 1 && acct[0].f === "web/cloud/fleet/writers.ts" && acct[0].verb === "INSERT INTO" && /WHERE \?2 = 0 AND NOT EXISTS \(SELECT 1 FROM fleet_accounts WHERE fleet = \?1 OR account = \?6\)/.test(W_NORM),
    "G3-3: fleet_accounts is written once, at genesis (seq 0), by a plain INSERT, only when neither the fleet nor the account is bound: no second person, no owner replaced", acct);
  const upd = files.filter((f) => /\bUPDATE(?: OR [A-Z]+)? fleet_accounts\b/i.test(norm(read(f))));
  ok(upd.length === 0, "G3-3: and never rebound", upd);
}

console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
