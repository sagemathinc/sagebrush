// The one seed (since the hosted service moved into sagebrush): the `dev-site` success record that says what DEV runs
// when sagebrush's deploy takes over from the cloud repository's, the automatic deploy's first baseline.  It is never
// run by a workflow; a person runs it once, with their own gh auth (deployments: write), after the cloud repository's
// deploy is switched off and drained.  It refuses if sagebrush has any dev-site record already: there is one seed.
//   planSeed({ records, cloud, core, onMaster, coreBelow, moved, cloudTail, registry, served, stamp, migrations, note })
//     -> { ok, problems, payload }
//   REPO=o/r GH_CLI=1 MOVE_SCRUB=<rules.json> node web/cloud/deploy/seed.mjs <cloud-sha> <core-sha> <cloud-repo-clone> "<note>" [--write]
//     (MOVE_SCRUB: the moves' scrub rules, which name people and so aren't in the repository)
//     (GH_CLI=1: through the person's own `gh api`, gh-cli.mjs: no token in this process; else GITHUB_TOKEN)
//     (run at the top of a full clone at master's head, whose tools these are; <cloud-sha>'s tree is checked out in a
//     temporary worktree of its own; without --write it only prints the record it would write)
// cloud: the sagebrush commit whose web/cloud is what DEV runs, the drift gate's baseline (the move's last merge);
// core: the core commit DEV runs (the cloud repository's last core.lock), the sync gate's baseline, so the first cycle
// sees every sync change since.  It checks, mechanically:
//   - cloud is on master's first-parent line, and core is an ancestor of it;
//   - <cloud-sha>'s web/cloud/{sync,files,site,fund} (what DEV's site Worker is built from) is the moved cloud tree:
//     check-move, with the move's recorded arguments, against the cloud repository at MOVED (the commit it matches),
//     passes.  (web/cloud/lti, moved earlier and changed since in sagebrush, isn't checked here: the person reviews
//     its difference from the cloud repository's before the supervised first deploy);
//   - the cloud repository changed nothing after MOVED but core.lock and its registry (and its deploy's files-key check,
//     CLOUD_TAIL), and its head's core.lock is core;
//   - DEV serves exactly that release: /api/client-floor's served n is the registry's n for core, and /api/version, if
//     it answers, names that core and n.
// migrations_applied is every migration file at core, by full path and sha256: the person states, by writing the seed,
// that D1 on DEV holds exactly these.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { ghCliFetch } from "./gh-cli.mjs";
import { gitOps } from "../auto-dev/git.mjs";
import { readRecords, writeRecord } from "./records.mjs";
import { siteState } from "./dev-state.mjs";

const SHA = /^[0-9a-f]{40}$/;
// (the cloud repository's commit the hosted service's tree here matches, and the move's recorded arguments:
// web/cloud/moves/.  The move copied e6d5c00c; its later changes to DEV's site config and registry were ported after it,
// so the tree is the cloud repository's main at 41bfded)
export const MOVED = "41bfded31c0b35d2a7f55b1bffe0583e427683da";
export const MOVES = [
  ["--move", "web/sync=web/cloud/sync", "--move", "web/files=web/cloud/files", "--move", "web/site=web/cloud/site", "--move", "web/fund=web/cloud/fund", "--map", "design=web/cloud/design", "--shared", "web/cloud/moves/sync-files-site.shared.json", "--anchor", "web/cloud/moves/sync-files-site.anchors.json", "--allow", "web/cloud/moves/sync-files-site.allow.json"],
];
// (what the cloud repository may have changed after MOVED: its bump's two files, and its own deploy's files-key check,
// ported here (token-check.mjs --files-only): its deploy machinery, none of it in what DEV's site is built from)
export const CLOUD_TAIL = [
  "core.lock",
  "web/sync/releases.json",
  ".github/workflows/auto-dev.yml",
  "scripts/check-auto-dev-workflow.mjs",
  "scripts/test-check-auto-dev-workflow.mjs",
  "scripts/deploy/token-check.mjs",
  "scripts/deploy/test-deploy.mjs",
];

export function planSeed({ records, cloud, core, onMaster, coreBelow, moved, cloudTail, lockAtHead, registry, served, stamp, migrations, note }) {
  const problems = [];
  if (!Array.isArray(records)) problems.push("the dev-site records weren't all read");
  else if (records.length) problems.push(`sagebrush has ${records.length} dev-site record(s) already: there is one seed`);
  if (!SHA.test(cloud ?? "") || !SHA.test(core ?? "")) problems.push("cloud and core must be full commits");
  if (!onMaster) problems.push(`${String(cloud).slice(0, 8)} isn't on master's first-parent line`);
  if (!coreBelow) problems.push(`core ${String(core).slice(0, 8)} isn't an ancestor of ${String(cloud).slice(0, 8)}`);
  for (const m of moved ?? ["(no move checked)"]) if (m !== true) problems.push(`check-move: ${m}`);
  const extra = (cloudTail ?? ["(unread)"]).filter((f) => !CLOUD_TAIL.includes(f));
  if (extra.length) problems.push(`the cloud repository changed more than its bump after ${MOVED.slice(0, 8)}: ${extra.join(", ")}`);
  if (lockAtHead !== `${core}\n`) problems.push(`the cloud repository's core.lock isn't ${String(core).slice(0, 8)}`);
  const entry = (registry ?? []).find((e) => e.core === core);
  if (!entry) problems.push(`core ${String(core).slice(0, 8)} has no entry in the cloud repository's registry`);
  else if (served !== entry.n) problems.push(`DEV serves n${served}, not n${entry.n}`);
  if (stamp && (stamp.core !== core || stamp.n !== entry?.n)) problems.push(`DEV's stamp is core ${String(stamp.core).slice(0, 8)} n${stamp.n}`);
  if (!Array.isArray(migrations) || migrations.some((m) => !m?.name?.includes("/") || !/^[0-9a-f]{64}$/.test(m.sha256 ?? ""))) problems.push("the migrations aren't a list of {full path, sha256}");
  if (String(note ?? "").trim().length < 10) problems.push("the note is under 10 characters");
  if (problems.length) return { ok: false, problems };
  return { ok: true, problems, payload: { seed: true, run_id: "seed", cloud, core, n: entry.n, stamp: !!stamp, migrations_applied: migrations, note: String(note).slice(0, 500) } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const [cloud, core, cloudClone, note] = args.filter((a) => a !== "--write");
  try {
    if (!note || !process.env.REPO || !process.env.MOVE_SCRUB) throw new Error('usage: REPO=o/r GH_CLI=1 MOVE_SCRUB=<rules.json> node web/cloud/deploy/seed.mjs <cloud-sha> <core-sha> <cloud-repo-clone> "<note>" [--write]');
    const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
    const cgit = (...a) => execFileSync("git", ["-C", cloudClone, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
    // (the tools are this checkout's, master's; the tree checked is <cloud-sha>'s, in a temporary worktree of its own:
    //  the seed commit predates these tools)
    const ops = gitOps(".");
    if (!ops.has(cloud)) throw new Error(`${cloud} isn't in this clone: fetch first`);
    const tree = execFileSync("mktemp", ["-d"], { encoding: "utf8" }).trim();
    git("worktree", "add", "--detach", "--quiet", tree, cloud);
    process.on("exit", () => { try { execFileSync("git", ["worktree", "remove", "--force", tree]); } catch {} });
    const checkMove = fileURLToPath(new URL("../check-move.mjs", import.meta.url));
    const onMaster = ops.isFirstParentAncestor(cloud, git("rev-parse", "origin/master").trim());
    const coreBelow = ops.has(core) && ops.isAncestor(core, cloud);
    const moved = MOVES.map((m) => {
      try { execFileSync(process.execPath, [checkMove, cloudClone, MOVED, ...m, "--scrub", process.env.MOVE_SCRUB], { cwd: tree, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); return true; } catch (e) { return String(e.stdout ?? e.message).trim().split("\n").slice(-3).join(" | "); }
    });
    const head = cgit("rev-parse", "origin/main").trim();
    const cloudTail = cgit("diff", "--name-only", MOVED, head).split("\n").filter(Boolean);
    const lockAtHead = cgit("show", `${head}:core.lock`);
    const registry = JSON.parse(cgit("show", `${head}:web/sync/releases.json`));
    const gh = process.env.GH_CLI === "1" ? makeGitHub({ token: null, fetch: ghCliFetch({ records: true }) }) : makeGitHub({ token: process.env.GITHUB_TOKEN });
    const r = await readRecords(gh, process.env.REPO);
    const s = await siteState();
    const plan = planSeed({ records: r.complete ? r.records : null, cloud, core, onMaster, coreBelow, moved, cloudTail, lockAtHead, registry, served: s.served, stamp: s.stamp, migrations: ops.migrations(core), note });
    if (!plan.ok) throw new Error(`refused:\n  ${plan.problems.join("\n  ")}`);
    console.log(JSON.stringify(plan.payload, null, 1));
    if (!write) { console.log("(a dry run: nothing written; the same command with --write writes this record)"); process.exit(0); }
    const id = await writeRecord(gh, process.env.REPO, { ref: cloud, payload: plan.payload, state: "success", description: `seed: DEV runs ${cloud.slice(0, 8)}'s web/cloud on core ${core.slice(0, 8)}, n${plan.payload.n}`, logUrl: "" });
    console.log(`dev-site seed record ${id} written`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
