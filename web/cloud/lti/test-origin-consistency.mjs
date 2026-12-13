// ci: web-sync.8 order=40 runner=bun
// One origin everywhere (security finding F1; the coordinator's ruling of Dec 12 2026): for every spelling of a token
// endpoint or audience, the key a new write stores (policy.ts canonicalUrl + originsOf, the URL parser's), the key
// migration 0007 stores for a legacy row, and what the pre-deploy query (predeploy/0007-check.sql) says about it agree.
// A spelling SQL can't read as the parser does (a %-escaped host, ":0443") is never stored by 0007 under another key:
// 0007 fails on it and changes nothing, and the pre-deploy query lists it. Run in bun's own SQLite, statement by
// statement inside one transaction, as D1 applies a migration file.
//   bun web/cloud/lti/test-origin-consistency.mjs
import { Database } from "bun:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { canonicalUrl, originsOf } from "./policy.ts";
import { splitSql } from "./db.ts";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) failures++; };
const MIG = join(here, "migrations");
const before = readdirSync(MIG).filter((f) => f.endsWith(".sql") && f < "0007").sort();
const m7 = splitSql(readFileSync(join(MIG, "0007_client_aud.sql"), "utf8"));
const check = readFileSync(join(here, "predeploy", "0007-check.sql"), "utf8");

/** A registry at 0006 holding `rows` ([client, policy]), approved. */
function registry(rows) {
  const d = new Database(":memory:");
  for (const f of before) for (const s of splitSql(readFileSync(join(MIG, f), "utf8"))) d.run(s);
  rows.forEach(([client, policy], i) => {
    const rid = String(i).padStart(32, "0");
    d.run("INSERT INTO quota (scope, kind, cap_count, cap_bytes) VALUES (?, 'placements', 10000, 10240000)", [rid]);
    const owner = "o" + i, iss = "https://iss" + i + ".vmtest", ps = JSON.stringify(policy), blen = (x) => Buffer.byteLength(x, "utf8");
    const size = 32 + blen(owner) + 16 + 16 + blen(iss) + blen(client) + 16 + blen("{}") + blen(ps) + 8 + 3 * 64 + 8;
    d.run("INSERT INTO registrations (rid, owner_ref, owner_kind, state, iss, client_id, preset, bootstrap, policy, policy_version, created, size) VALUES (?, ?, 'license', 'approved', ?, ?, NULL, '{}', ?, 1, 0, ?)",
      [rid, owner, iss, client, ps, size]);
  });
  return d;
}
/** Migration 0007 as D1 applies a file: all of it or nothing. */
function migrate(d) {
  try {
    d.transaction(() => { for (const s of m7) d.run(s); })();
    return "ok";
  } catch (e) {
    return String(e?.message ?? e);
  }
}
const preflight = (d) => d.query(check).all().map((r) => `${r.why.split(":")[0]} ${Number(r.rid)}`);
const hasCols = (d) => d.query("SELECT COUNT(*) AS n FROM pragma_table_info('registrations') WHERE name IN ('aud_origin', 'te_origin')").get().n;

const LONG = "https://lms.vmtest/" + "p".repeat(301 - "https://lms.vmtest/".length);
// [spelling, SQL reads it as the parser does]
const spellings = [
  ["https://lms.vmtest/token", true],
  ["https://LMS.vmtest:443/token", true],
  ["HTTPS://Lms.VmTest/token?x=1", true],
  ["https://lms.vmtest:443", true],
  ["https://lms.vmtest", true],
  [LONG, true],
  ["https://%6cms.vmtest/token", false],
  ["https://lms.vmtest:0443/token", false],
  ["https://LMS.%76mtest:443/token", false],
];
ok(Buffer.byteLength(LONG) === 301, "a 301-byte token endpoint (its origin 18 bytes)");
for (const [url, plain] of spellings) {
  // the write path: accepted, kept as given, the parser's origin
  let kept = null;
  try { kept = canonicalUrl(url, "vm-test"); } catch (e) { kept = "refused " + (e?.code ?? e); }
  const want = new URL(url).origin;
  const o = originsOf({ token_endpoint: url });
  ok(kept === url && o.te_origin === want && o.aud_origin === want, `write ${JSON.stringify(url.slice(0, 40))}: kept as given, origin ${want} (${kept === url ? "kept" : kept}, ${o.te_origin})`);
  // as a token endpoint and as an audience, in a legacy row: 0007 stores the parser's origin, or fails and changes nothing
  for (const policy of [{ token_endpoint: url }, { token_endpoint: "https://te.vmtest/token", token_aud: url }]) {
    const d = registry([["c-1", policy]]);
    const listed = preflight(d);
    const r = migrate(d);
    const row = r === "ok" ? d.query("SELECT aud_origin, te_origin FROM registrations").get() : null;
    const as = policy.token_aud ? "audience" : "token endpoint";
    if (plain) ok(r === "ok" && row.aud_origin === want && (policy.token_aud ? row.te_origin === "https://te.vmtest" : row.te_origin === want) && !listed.some((x) => x.startsWith("not a plain host")),
      `0007, a legacy ${as} ${JSON.stringify(url.slice(0, 40))}: stored as ${want}, as new writes do (${r.slice(0, 60)}, ${JSON.stringify(row)})`);
    else ok(r !== "ok" && /CHECK/.test(r) && hasCols(d) === 0 && JSON.stringify(listed) === JSON.stringify(["not a plain host 0"]),
      `0007, a legacy ${as} ${JSON.stringify(url.slice(0, 40))}: SQL can't read it as the parser does, so 0007 fails and changes nothing, and the pre-deploy query lists it (${r.slice(0, 60)}; ${JSON.stringify(listed)})`);
  }
}
// two legacy rows of one client at one parser origin, in different spellings: never two keys
{
  const d = registry([["c-2", { token_endpoint: "https://LMS.vmtest:443/token" }], ["c-2", { token_endpoint: "https://lms.vmtest/token" }]]);
  const listed = preflight(d);
  const r = migrate(d);
  ok(r !== "ok" && /UNIQUE/.test(r) && hasCols(d) === 0 && listed.includes("shares a client at one audience origin 0") && listed.includes("shares a client at one token endpoint origin 1"),
    `two legacy spellings (case, :443) of one origin, one client: listed, and 0007 fails and changes nothing (${r.slice(0, 60)}; ${JSON.stringify(listed)})`);
}
{
  const d = registry([["c-3", { token_endpoint: "https://%6cms.vmtest/token" }], ["c-3", { token_endpoint: "https://lms.vmtest/token" }]]);
  const listed = preflight(d);
  const r = migrate(d);
  ok(r !== "ok" && hasCols(d) === 0 && listed.includes("not a plain host 0") && new URL("https://%6cms.vmtest/token").origin === "https://lms.vmtest",
    `a %-escaped legacy spelling of a held origin: never stored under another key: listed, and 0007 fails and changes nothing (${r.slice(0, 60)}; ${JSON.stringify(listed)})`);
}
// (its control) distinct origins of one client migrate, each its own key
{
  const d = registry([["c-4", { token_endpoint: "https://a.vmtest/token" }], ["c-4", { token_endpoint: "https://B.vmtest:443/token" }]]);
  const r = migrate(d);
  const rows = d.query("SELECT te_origin FROM registrations ORDER BY rid").all().map((x) => x.te_origin);
  ok(r === "ok" && JSON.stringify(rows) === JSON.stringify(["https://a.vmtest", "https://b.vmtest"]) && preflight(registry([["c-4", { token_endpoint: "https://a.vmtest/token" }], ["c-4", { token_endpoint: "https://B.vmtest:443/token" }]])).length === 0,
    `(its control) one client at two origins: 0007 applies, each its parser origin, and nothing is listed (${r}, ${JSON.stringify(rows)})`);
}
// the write path still refuses the spellings other parsers may read as another host
for (const bad of ["https:\\\\lms.vmtest\\t", "https:lms.vmtest/t", "https:///lms.vmtest/t", "https://own.vmtest\\@lms.vmtest/t", "https://lms.vmtest/t\n", "https://lms.vm\ttest/t", " https://lms.vmtest/t", "https://lms.vmtest/t "]) {
  let r = "kept";
  try { canonicalUrl(bad, "vm-test"); } catch (e) { r = e?.code ?? String(e); }
  ok(r === "bad_policy" || r === "bad_url", `write ${JSON.stringify(bad)}: refused (${r})`);
}
console.log(failures ? `${failures} failed` : "every check passed");
process.exit(failures ? 1 : 0);
