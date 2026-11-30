// The body of an automatic core.lock bump PR (plan-auto-dev-deploy r1 §1 B), from the public repo's history only.
//   makeBody(facts) -> markdown;  factsFromGit(coreRepo, old, new) -> facts
//   node web/cloud/auto-dev/body.mjs <core-repo> <old> <new>      (prints the body)
// The protected paths (protected.mjs): with-core.sh and build-release.sh replace core's web/{site,files,sync,lti} with
// cloud's own, so core changes there don't ship through core.lock; web/share ships from core but is ruled in.  Changes
// under any of them are listed first, and the merge predicate refuses the bump while there are any (the same list,
// facts.protected).  web/cloud/ ships from core.  The sync probe: cloud's deployed sync code
// reaches core only through web/sync-protocol/ (and web/workspace/paths.ts, which protocol.ts imports).
// Commit subjects and paths are someone else's text: subjects go into a fenced block, and in both backticks and
// @ are defused, so they can't format the body or mention anyone.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { OVERLAY_DIRS, PROTECTED } from "./protected.mjs";

export { OVERLAY_DIRS, PROTECTED };
export const SYNC_PATHS = ["web/sync-protocol", "web/workspace/paths.ts"];
export const LOG_MAX = 50;
const SHA = /^[0-9a-f]{40}$/;

export const plain = (s) => String(s).replace(/`/g, "'").replace(/@/g, "@\u200b").replace(/[\u0000-\u001f\u007f]/g, " ");
const code = (p) => `\`${plain(p)}\``;
const list = (xs) => xs.map((x) => `- ${code(x)}`).join("\n");

export function makeBody({ old, new: nu, count, commits, protected: prot, syncPaths, migrations }, release) {
  if (!SHA.test(old ?? "") || !SHA.test(nu ?? "")) throw new Error("old and new must be full commits");
  const out = [];
  out.push(`core.lock: \`${old.slice(0, 8)}\` -> \`${nu.slice(0, 8)}\` (${count} commits). An automatic bump: core.lock and its one release entry${release ? ` (n${release.n})` : ""} in web/cloud/sync/releases.json are the only changes.`);
  out.push("");
  if (prot.length) {
    out.push("## These core changes need a person: this bump doesn't merge by itself");
    out.push("");
    out.push(`They're under the protected paths: ${OVERLAY_DIRS.join(", ")} (cloud's own copies replace core's: each needs a cloud port first) and web/share (ruled in: it reaches DEV only through a person).`);
    out.push("");
    out.push(list(prot));
    out.push("");
  }
  out.push("## Checks");
  out.push("");
  out.push(`- Protected paths changed in core: ${prot.length ? `${prot.length} (above): blocked, auto-blocked:overlay` : "none"}`);
  out.push(`- Sync probe and purge canary: ${syncPaths.length ? `NEEDED: core changed ${syncPaths.map(code).join(", ")}; the DEV deploy stops for the coordinator` : "not needed (web/sync-protocol and web/workspace/paths.ts unchanged)"}`);
  out.push(`- Migrations changed in core: ${migrations.length ? `${migrations.length}, which ship through core.lock (the D1 check below stops the DEV deploy on each): ${migrations.map(code).join(", ")}` : "none"}`);
  out.push("- D1 on DEV: the deploy compares the migration files (names and hashes) with the DEV baseline record, and stops on any new or changed one");
  out.push("");
  out.push(`## Commits${count > commits.length ? ` (the newest ${commits.length} of ${count})` : ""}`);
  out.push("");
  out.push("```");
  for (const c of commits) out.push(`${c.sha.slice(0, 8)} ${plain(c.subject)}`);
  out.push("```");
  return out.join("\n") + "\n";
}

export function factsFromGit(repo, old, nu) {
  for (const s of [old, nu]) if (!SHA.test(s ?? "")) throw new Error(`not a full commit: ${s}`);
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
  // (--no-renames: a rename lists both its paths, G-RB-1)
  const names = (...paths) => git("diff", "--no-renames", "--name-only", "-z", old, nu, "--", ...paths).split("\0").filter(Boolean);
  try { git("merge-base", "--is-ancestor", old, nu); } catch { throw new Error(`${nu.slice(0, 8)} doesn't descend from ${old.slice(0, 8)}`); }
  const count = Number(git("rev-list", "--count", `${old}..${nu}`).trim());
  const commits = git("log", `--max-count=${LOG_MAX}`, "--format=%H%x00%s%x00", `${old}..${nu}`).split("\0\n").filter(Boolean).map((l) => {
    const [sha, subject] = l.replace(/^\n/, "").split("\0");
    return { sha, subject };
  });
  const migrations = names().filter((p) => /(^|\/)migrations\//.test(p));
  return { old, new: nu, count, commits, protected: names(...PROTECTED), syncPaths: names(...SYNC_PATHS), migrations };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [repo, old, nu] = process.argv.slice(2);
  if (!repo || !old || !nu) {
    console.error("usage: node web/cloud/auto-dev/body.mjs <core-repo> <old> <new>");
    process.exit(2);
  }
  try {
    process.stdout.write(makeBody(factsFromGit(repo, old, nu)));
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
