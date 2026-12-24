// Read-only git on a full clone of sagebrush, for the cycle's decision and the deploy's checks (since the hosted
// service moved into sagebrush, one repository: what was cloud and core is one commit).
//   gitOps(dir) -> { has(rev), isAncestor(a, b), isFirstParentAncestor(a, b), firstParents(rev, max), subjectsSince(a, b), show(rev, path),
//                    revParse(spec), ruleBlob(), coreSource(rev, pinsText), diffNames(a, b, paths), migrations(rev) }
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SHA = /^[0-9a-f]{40}$/;
const CORE_SOURCE = join(dirname(fileURLToPath(import.meta.url)), "core-source.mjs");
// (the D1 migrations the DEV deploy tracks: the share database's, MIT then MS-RSL, one numbering, merged by name,
// web/cloud/share/migrations.mjs; and the fleet database's (sagebrush-fleet-dev, its own numbering), so a new fleet
// migration stops DEV for a person as a share one does)
export const SHARE_MIGRATION_DIRS = ["web/share/migrations", "web/cloud/share/migrations"];
export const MIGRATION_DIRS = [...SHARE_MIGRATION_DIRS, "web/cloud/fleet/migrations"];
// (the sync protocol's files: a change there runs the DEV size probe and purge canary after the deploy, gates.mjs)
export const SYNC_PATHS = ["web/sync-protocol", "web/workspace/paths.ts"];

// (opts, for tests only: coreScript, the child's script; coreTimeoutMs, its time limit)
export function gitOps(dirIn, { coreScript = CORE_SOURCE, coreTimeoutMs = 60_000 } = {}) {
  // (the checkout's root as an absolute path: the only place the child's code is imported from (SEC, #16034))
  const dir = resolve(dirIn);
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
  const ok = (...a) => { try { git(...a); return true; } catch { return false; } };
  return {
    has: (rev) => SHA.test(rev ?? "") && ok("cat-file", "-e", `${rev}^{commit}`),
    isAncestor: (a, b) => ok("merge-base", "--is-ancestor", a, b),
    // (a on b's first-parent line: master's own history, not a side branch merged into it)
    isFirstParentAncestor: (a, b) => SHA.test(a ?? "") && SHA.test(b ?? "") && git("rev-list", "--first-parent", b).split("\n").includes(a),
    // (rev and the commits before it on its first-parent line, newest first, at most max of them)
    firstParents: (rev, max) => (SHA.test(rev ?? "") && Number.isSafeInteger(max) && max > 0 ? git("rev-list", "--first-parent", `--max-count=${max}`, rev).split("\n").filter((c) => SHA.test(c)) : []),
    // (the commits of b's first-parent line that a doesn't have, newest first, as "<short id> <subject>")
    subjectsSince: (a, b) => (SHA.test(a ?? "") && SHA.test(b ?? "") ? git("log", "--first-parent", "--format=%h %s", `${a}..${b}`).split("\n").filter(Boolean) : []),
    show: (rev, path) => git("show", `${rev}:${path}`),
    // (an object id, or "-" when absent: as core's sourceIds reads them)
    revParse: (spec) => { try { return git("rev-parse", "--verify", "--quiet", spec).trim(); } catch { return "-"; } },
    // (this checkout's own scripts/wasm-modules.mjs, as a blob id: the file core-source.mjs would import, or null)
    ruleBlob: () => { try { return git("hash-object", "--", join(dir, "scripts", "wasm-modules.mjs")).trim(); } catch { return null; } },
    // (core's own sourceOf for rev, computed by THIS checkout's scripts/wasm-modules.mjs (core-source.mjs imports it by
    //  its absolute path under `dir`; nothing from rev's tree is ever loaded).  A child process, no shell, rev checked
    //  first; its environment only PATH and HOME a temporary folder (hygiene, not a boundary: the boundary is that only
    //  master's reviewed code runs, SEC #16034); killed (SIGKILL) at the time limit; output bounded.  Exactly 64 hex
    //  digits and a newline, or null: any other output, a non-zero exit or a signal.)
    //  The commit's wasm/pins.json text goes on its stdin (data): core's own pinsState for it, against the commit's
    //  source, so core's every rule holds here too (#16163: pins omitting a module are pending): { state, source,
    //  unpinned }, else null.)
    coreSource: (rev, pinsText) => {
      // (the pins text is bounded where it is read, show's buffer, as the base planner reads it: no other cutoff)
      if (!SHA.test(rev ?? "") || typeof pinsText !== "string") return null;
      try {
        const out = execFileSync(process.execPath, [coreScript, dir, rev], { encoding: "utf8", shell: false, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: tmpdir() }, timeout: coreTimeoutMs, killSignal: "SIGKILL", maxBuffer: 4096, input: pinsText, stdio: ["pipe", "pipe", "ignore"] });
        // (omitted modules only after "pending": a "current" with any suffix contradicts itself, so it's no answer)
        const c = /^current ([0-9a-f]{64})\n$/.exec(out);
        if (c) return { state: "current", source: c[1], unpinned: [] };
        const p = /^pending ([0-9a-f]{64})(?: ([A-Za-z0-9._-]{1,128}(?:,[A-Za-z0-9._-]{1,128}){0,31}))?\n$/.exec(out);
        return p ? { state: "pending", source: p[1], unpinned: p[2] ? p[2].split(",") : [] } : null;
      } catch {
        return null;
      }
    },
    // (--no-renames: a rename lists both its paths, so a file moved out of a gated path is still seen)
    diffNames: (a, b, paths) => git("diff", "--no-renames", "--name-only", "-z", a, b, "--", ...paths).split("\0").filter(Boolean),
    // (the tracked migrations at a commit, each by its full, directory-qualified path: the share database's, a name in
    // both of its directories refused; and the fleet database's, its own numbering)
    migrations: (rev) => {
      const out = [];
      for (const d of MIGRATION_DIRS) for (const l of git("ls-tree", "-r", "-z", rev, "--", d).split("\0").filter(Boolean)) {
        const [meta, path] = l.split("\t");
        const blob = meta.split(" ")[2];
        const bytes = execFileSync("git", ["-C", dir, "cat-file", "blob", blob]);
        out.push({ name: path, sha256: createHash("sha256").update(bytes).digest("hex") });
      }
      const base = (n) => n.slice(n.lastIndexOf("/") + 1);
      const share = out.filter((m) => SHARE_MIGRATION_DIRS.some((d) => m.name.startsWith(d + "/")));
      const dup = share.map((m) => base(m.name)).find((n, i, a) => a.indexOf(n) !== i);
      if (dup) throw new Error(`migration ${dup} is in both ${SHARE_MIGRATION_DIRS.join(" and ")} at ${rev.slice(0, 8)}`);
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}
