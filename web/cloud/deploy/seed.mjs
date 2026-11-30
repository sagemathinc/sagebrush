// A person's seed: the `dev-site` success record that says what DEV runs now, the automatic deploy's first baseline
// (dev-auto-deploy r3 §7 step 2), or a fresh one after a person brought D1 to an intended state by hand (r3 §5).  It
// is never run by the workflow; it is written with the person's own gh auth (deployments: write) and their note.
//   planSeed({ cloud, core, lockAtCloud, onMain, served, stamp, migrations, note }) -> { ok, problems, payload }
//   REPO=o/r GH_CLI=1 node web/cloud/deploy/seed.mjs <cloud-sha> <core-clone> "<note>" [--write]
//     (GH_CLI=1: through the person's own `gh api`, gh-cli.mjs: no token in this process; else GITHUB_TOKEN)
//     (run at the top of a fetched clone of this repository; without --write it only prints the record it would write)
// It refuses unless the cloud commit is on main, its core.lock is the core commit, and DEV serves exactly that release:
// /api/client-floor's served n is the cloud commit's registry entry for that core, and /api/version, if it answers,
// names that core and n.  migrations_applied is every migration file at that core commit, by full path and sha256:
// the person states, by writing the seed, that D1 on DEV holds exactly these.  The Worker's version isn't read (that
// needs the DEV token): the first deploy after the seed compares the served n and the stamp, and records the version.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { ghCliFetch } from "./gh-cli.mjs";
import { gitOps } from "../auto-dev/bump-plan.mjs";
import { writeRecord } from "./records.mjs";
import { siteState } from "./dev-state.mjs";

const SHA = /^[0-9a-f]{40}$/;

export function planSeed({ cloud, core, lockAtCloud, onMain, registry, served, stamp, migrations, note }) {
  const problems = [];
  if (!SHA.test(cloud ?? "") || !SHA.test(core ?? "")) problems.push("cloud and core must be full commits");
  if (!onMain) problems.push(`cloud ${String(cloud).slice(0, 8)} isn't on main`);
  if (lockAtCloud !== `${core}\n`) problems.push(`core.lock at ${String(cloud).slice(0, 8)} isn't ${String(core).slice(0, 8)}`);
  const entry = (registry ?? []).find((e) => e.core === core);
  if (!entry) problems.push(`core ${String(core).slice(0, 8)} has no entry in the cloud commit's web/cloud/sync/releases.json`);
  else if (served !== entry.n) problems.push(`DEV serves n${served}, not n${entry.n}`);
  if (stamp && (stamp.core !== core || stamp.n !== entry?.n)) problems.push(`DEV's stamp is core ${stamp.core.slice(0, 8)} n${stamp.n}`);
  if (!Array.isArray(migrations) || migrations.some((m) => !m?.name?.includes("/") || !/^[0-9a-f]{64}$/.test(m.sha256 ?? ""))) problems.push("the migrations aren't a list of {full path, sha256}");
  if (String(note ?? "").trim().length < 10) problems.push("the note is under 10 characters");
  if (problems.length) return { ok: false, problems };
  return { ok: true, problems, payload: { seed: true, run_id: "seed", cloud, core, n: entry.n, stamp: !!stamp, migrations_applied: migrations, note: String(note).slice(0, 500) } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const [cloud, coreDir, note] = args.filter((a) => a !== "--write");
  try {
    if (!note || !process.env.REPO) throw new Error('usage: REPO=o/r GH_CLI=1 node web/cloud/deploy/seed.mjs <cloud-sha> <core-clone> "<note>" [--write]');
    const git = (...a) => execFileSync("git", a, { encoding: "utf8" });
    const lockAtCloud = git("show", `${cloud}:core.lock`);
    const core = lockAtCloud.trim();
    let onMain = true;
    try { git("merge-base", "--is-ancestor", cloud, "origin/main"); } catch { onMain = false; }
    const registry = JSON.parse(git("show", `${cloud}:web/cloud/sync/releases.json`));
    const s = await siteState();
    const plan = planSeed({ cloud, core, lockAtCloud, onMain, registry, served: s.served, stamp: s.stamp, migrations: gitOps(coreDir).migrations(core), note });
    if (!plan.ok) throw new Error(`refused:\n  ${plan.problems.join("\n  ")}`);
    console.log(JSON.stringify(plan.payload, null, 1));
    if (!write) { console.log("(a dry run: nothing written; the same command with --write writes this record)"); process.exit(0); }
    const gh = process.env.GH_CLI === "1" ? makeGitHub({ token: null, fetch: ghCliFetch({ records: true }) }) : makeGitHub({ token: process.env.GITHUB_TOKEN });
    const id = await writeRecord(gh, process.env.REPO, { ref: cloud, payload: plan.payload, state: "success", description: `seed: DEV runs cloud ${cloud.slice(0, 8)} on core ${core.slice(0, 8)}`, logUrl: "" });
    console.log(`dev-site seed record ${id} written`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
