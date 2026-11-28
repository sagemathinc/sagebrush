// ci: web-sync.8 order=30
// The content database's kept rows can't be replaced (migrations/content/0003_replace_guard.sql).  An INSERT OR
// REPLACE onto an existing assignment_revisions or assignments row deletes the old row without its delete triggers,
// so without the guard the current revision's bundle is swapped and the counters drift.  Run against the content
// migrations on Miniflare's D1: with every migration (refused, nothing changed), and with all but 0003 (the gap
// itself, so the rows above test something real).
//   node web/cloud/lti/test-content-replace.mjs
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");

let failures = 0, count = 0;
function ok(cond, what) {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
}

const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{ name: "content", modules: true, script: "export default { fetch() { return new Response(''); } };", compatibilityDate: "2026-10-01", d1Databases: ["WITH", "WITHOUT"] }],
}));

// (the same statement splitting as test-content.mjs: a trigger runs to its END;)
function splitSql(sql) {
  const out = [];
  let cur = [], inTrigger = false;
  for (const raw of sql.split("\n")) {
    const line = raw.replace(/--.*$/, "").trimEnd();
    if (!line.trim()) continue;
    cur.push(line);
    if (/^\s*CREATE\s+TRIGGER/i.test(line)) inTrigger = true;
    if (inTrigger ? /^\s*END;\s*$/i.test(line) : /;\s*$/.test(line)) {
      out.push(cur.join("\n").replace(/;\s*$/, ""));
      cur = [];
      inTrigger = false;
    }
  }
  return out;
}
const dir = join(here, "migrations", "content");
async function migrate(db, keep) {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql") && keep(f)).sort())
    for (const s of splitSql(readFileSync(join(dir, f), "utf8"))) await db.prepare(s).run();
}

const OW = "owner-replace";
const AID = "a".repeat(32);
const SHA1 = "1".repeat(64), SHA2 = "2".repeat(64);
const t = Date.now();

// an owner, two held bundles, and one assignment at rev 1 holding SHA1
async function setup(db) {
  await db.prepare("INSERT INTO owners (owner_ref, created) VALUES (?, ?)").bind(OW, t).run();
  for (const [sha, token] of [[SHA1, "t".repeat(32)], [SHA2, "u".repeat(32)]]) {
    await db.prepare("INSERT INTO bundles (owner_ref, sha, size, state, token, deadline) VALUES (?, ?, 10, 'reserved', ?, ?)").bind(OW, sha, token, t).run();
    await db.prepare("UPDATE bundles SET state = 'held', held_at = ? WHERE owner_ref = ? AND sha = ?").bind(t, OW, sha).run();
  }
  await db.batch([
    db.prepare("INSERT INTO assignments (aid, owner_ref, title, rev, runtime_policy, max_points, visibility, bundle_sha, updated) VALUES (?, ?, 'T', 1, 'either', 5, 'institution', ?, ?)").bind(AID, OW, SHA1, t),
    db.prepare("INSERT INTO assignment_revisions (aid, rev, owner_ref, bundle_sha, runtime_policy, max_points, created) VALUES (?, 1, ?, ?, 'either', 5, ?)").bind(AID, OW, SHA1, t),
  ]);
}
// everything a replace could change
const state = async (db) => JSON.stringify({
  rev: await db.prepare("SELECT bundle_sha, max_points FROM assignment_revisions WHERE aid = ? AND rev = 1").bind(AID).first(),
  asg: await db.prepare("SELECT rev, revs, title FROM assignments WHERE aid = ?").bind(AID).first(),
  refs: (await db.prepare("SELECT sha, refs FROM bundles WHERE owner_ref = ? ORDER BY sha").bind(OW).all()).results,
  quota: (await db.prepare("SELECT kind, count FROM quota WHERE scope = ? ORDER BY kind").bind(OW).all()).results,
});
const err = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return String(e?.message ?? e);
  }
};
const replaceRev = (db) => db.prepare("INSERT OR REPLACE INTO assignment_revisions (aid, rev, owner_ref, bundle_sha, runtime_policy, max_points, created) VALUES (?, 1, ?, ?, 'either', 9, ?)").bind(AID, OW, SHA2, t).run();
const replaceAsg = (db) => db.prepare("INSERT OR REPLACE INTO assignments (aid, owner_ref, title, rev, runtime_policy, max_points, visibility, bundle_sha, updated) VALUES (?, ?, 'X', 1, 'either', 5, 'institution', ?, ?)").bind(AID, OW, SHA1, t).run();

// ---- with 0003: both replaces refused, nothing changed; a new revision is still written
{
  const db = await mf.getD1Database("WITH", "content");
  await migrate(db, () => true);
  await setup(db);
  const s0 = await state(db);
  const e1 = await err(replaceRev(db));
  ok(e1?.includes("stale_rev") && (await state(db)) === s0, `R1 INSERT OR REPLACE onto the current revision is refused (stale_rev), its bundle, the bundles' refs and the quota counts unchanged (${e1})`);
  const e2 = await err(replaceAsg(db));
  ok(e2?.includes("assignment_kept") && (await state(db)) === s0, `R2 INSERT OR REPLACE onto an assignment is refused (assignment_kept), its rev, revs and counts unchanged (${e2})`);
  const e3 = await err(db.prepare("INSERT INTO assignment_revisions (aid, rev, owner_ref, bundle_sha, runtime_policy, max_points, created) VALUES (?, 1, ?, ?, 'either', 5, ?)").bind(AID, OW, SHA2, t).run());
  ok(e3?.includes("stale_rev") && (await state(db)) === s0, `R3 a plain insert of an existing revision is refused the same way (${e3})`);
  // the writers' own path: the CAS to rev 2 and its revision, in one batch
  await db.batch([
    db.prepare("UPDATE assignments SET rev = 2, bundle_sha = ?, updated = ? WHERE aid = ? AND owner_ref = ? AND rev = 1").bind(SHA2, t, AID, OW),
    db.prepare("INSERT INTO assignment_revisions (aid, rev, owner_ref, bundle_sha, runtime_policy, max_points, created) VALUES (?, 2, ?, ?, 'either', 5, ?)").bind(AID, OW, SHA2, t),
  ]);
  const a = await db.prepare("SELECT rev, revs FROM assignments WHERE aid = ?").bind(AID).first();
  const r2 = await db.prepare("SELECT refs FROM bundles WHERE owner_ref = ? AND sha = ?").bind(OW, SHA2).first();
  ok(a.rev === 2 && a.revs === 2 && r2.refs === 1, `R4 a new revision through the writers' path is still written and counted (${JSON.stringify(a)}, refs ${r2.refs})`);
  // and the bundles' reserve, an INSERT … ON CONFLICT DO NOTHING on an existing row, still answers without an error
  const e5 = await err(db.prepare("INSERT INTO bundles (owner_ref, sha, size, state, token, deadline) VALUES (?, ?, 10, 'reserved', ?, ?) ON CONFLICT (owner_ref, sha) DO NOTHING").bind(OW, SHA1, "v".repeat(32), t).run());
  ok(e5 === null, `R5 a repeat bundle reserve (ON CONFLICT DO NOTHING) still succeeds: bundles aren't guarded (${e5})`);
}

// ---- without 0003 (the control): the same replace goes through, swaps the bundle and the counters drift
{
  const db = await mf.getD1Database("WITHOUT", "content");
  await migrate(db, (f) => !f.startsWith("0003_"));
  await setup(db);
  const s0 = await state(db);
  const e = await err(replaceRev(db));
  const s1 = JSON.parse(await state(db));
  const refs = Object.fromEntries(s1.refs.map((r) => [r.sha, r.refs]));
  ok(e === null && s1.rev.bundle_sha === SHA2 && refs[SHA1] === 1 && refs[SHA2] === 1 && s1.asg.revs === 2, `R6 (control) without 0003 the replace succeeds: the current revision now holds SHA2, SHA1 still counts a ref no revision holds, and revs is 2 for one revision (${e}, ${s0} -> ${JSON.stringify(s1)})`);
}

await mf.dispose();
console.log(`${count - failures}/${count} content replace checks passed`);
process.exit(failures ? 1 : 0);
