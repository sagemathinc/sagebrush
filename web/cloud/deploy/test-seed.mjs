// ci: web-sync.11 order=42
// The one seed's decision (seed.mjs planSeed): what sagebrush's first dev-site record may say, and each refusal for its
// own reason.
//   node --test web/cloud/deploy/test-seed.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSeed, MOVED, MOVES, CLOUD_TAIL } from "./seed.mjs";

const S = (c) => c.repeat(40);
const CLOUD = S("a"), CORE = S("b");
const MIG = [{ name: "web/share/migrations/0001_init.sql", sha256: "1".repeat(64) }];
const ok = {
  records: [], cloud: CLOUD, core: CORE, onMaster: true, coreBelow: true, moved: [true], cloudTail: ["core.lock", "web/sync/releases.json"],
  lockAtHead: `${CORE}\n`, registry: [{ n: 62, core: S("c") }, { n: 63, core: CORE }], served: 63, stamp: { core: CORE, n: 63 }, migrations: MIG,
  note: "the move's seed: DEV runs cloud's last tree on core b",
};
const why = (o) => planSeed({ ...ok, ...o }).problems.join(" | ");

test("seed: the move's facts hold: one record, the drift baseline at the sagebrush commit, the sync baseline at DEV's real core, the frozen n", () => {
  const p = planSeed(ok);
  assert.equal(p.ok, true, p.problems.join("; "));
  assert.deepEqual(p.payload, { seed: true, run_id: "seed", cloud: CLOUD, core: CORE, n: 63, stamp: true, migrations_applied: MIG, note: ok.note });
  assert.equal(planSeed({ ...ok, stamp: null }).payload.stamp, false);
});
test("seed: one time only: any dev-site record already there, or records not all read, refuses", () => {
  assert.match(why({ records: [{ id: 1 }] }), /1 dev-site record\(s\) already: there is one seed/);
  assert.match(why({ records: null }), /weren't all read/);
});
test("seed: the commits: not full shas, off master's first-parent line, or a core that isn't below the cloud commit: refused", () => {
  assert.match(why({ cloud: "abc" }), /full commits/);
  assert.match(why({ onMaster: false }), /isn't on master's first-parent line/);
  assert.match(why({ coreBelow: false }), /isn't an ancestor/);
});
test("seed: the tree: a failed check-move, or no move checked, refuses; the cloud repository changed nothing but its bump after the move", () => {
  assert.match(why({ moved: ["web/cloud/site/src/index.ts:3: a difference"] }), /check-move: web\/cloud\/site\/src\/index\.ts:3/);
  assert.match(why({ moved: undefined }), /no move checked/);
  assert.match(why({ cloudTail: ["core.lock", "web/sync/doc.ts"] }), /changed more than its bump after 41bfded3: web\/sync\/doc\.ts/);
  assert.match(why({ cloudTail: undefined }), /changed more than its bump/);
  assert.deepEqual(CLOUD_TAIL, ["core.lock", "web/sync/releases.json", ".github/workflows/auto-dev.yml", "scripts/check-auto-dev-workflow.mjs", "scripts/test-check-auto-dev-workflow.mjs", "scripts/deploy/token-check.mjs", "scripts/deploy/test-deploy.mjs"]);
  // (the deploy's files-key check, ported here, is the cloud repository's deploy machinery: passes; anything of the
  //  site's still refuses)
  assert.equal(planSeed({ ...ok, cloudTail: ["core.lock", "scripts/deploy/token-check.mjs", ".github/workflows/auto-dev.yml"] }).ok, true);
  assert.match(why({ cloudTail: ["scripts/deploy/token-check.mjs", "web/files/src/index.ts"] }), /changed more than its bump after 41bfded3: web\/files\/src\/index\.ts/);
  assert.equal(MOVED, "41bfded31c0b35d2a7f55b1bffe0583e427683da");
  assert.equal(MOVES.length, 1);
  assert.ok(MOVES[0].includes("--allow") && MOVES[0].includes("web/cloud/moves/sync-files-site.allow.json"), "the move's recorded arguments, its listed edits with them");
});
test("seed: DEV must serve exactly the cloud's last release: core.lock, the registry's n, the served n and the stamp", () => {
  assert.match(why({ lockAtHead: `${S("c")}\n` }), /core\.lock isn't bbbbbbbb/);
  assert.match(why({ registry: [{ n: 62, core: S("c") }] }), /has no entry/);
  assert.match(why({ served: 62 }), /DEV serves n62, not n63/);
  assert.match(why({ stamp: { core: S("c"), n: 63 } }), /DEV's stamp is core cccccccc n63/);
  assert.match(why({ stamp: { core: CORE, n: 62 } }), /DEV's stamp/);
});
test("seed: the migrations as {full path, sha256}, and a note of 10 characters or more", () => {
  assert.match(why({ migrations: [{ name: "0001_init.sql", sha256: "1".repeat(64) }] }), /full path, sha256/);
  assert.match(why({ migrations: null }), /full path, sha256/);
  assert.match(why({ note: "short" }), /under 10 characters/);
});
