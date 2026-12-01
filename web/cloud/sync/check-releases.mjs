// The release registry's check (plan force-reload r7.2 §1, RSEQ; cloud PR A census r3 §5): web/sync/releases.json is
// an append-only list of {n, core}: n = 1, 2, 3, … with no gap, each core a distinct 40-hex core sha.  Between a PR's
// base and head:
//   - core.lock changed: the head's list is the base's plus EXACTLY one entry {n: last + 1, core: the new core.lock};
//     the new core descends from the previous entry's core (a full core clone: `git merge-base --is-ancestor`) and is
//     on core's mainline (an ancestor of its master); the first list (no registry at the base) is exactly
//     [{n: 1, core: the head's core.lock}];
//   - core.lock unchanged: releases.json unchanged, byte for byte.
// In every head, core.lock is the last entry's core.  A committer time is never an ordinal: n is.
// One exception, once: the core repository's history rewritten (every commit's sha changed).  The PR that adds
// web/sync/core-rename.json ({"map": {old core: new core}}, every registered core and nothing else) renames the registry
// entry for entry through it: the same n, each core its new sha, nothing appended, core.lock the renamed last core, each
// new core on the mainline and descending from the one before.  Once committed, that file never changes or goes.
//   node web/sync/check-releases.mjs [--cloud <dir>] [--core <full core clone>]      (exit 0, or 1 with every reason)
import { execFileSync } from "node:child_process";

const SHA = /^[0-9a-f]{40}$/;

/** The list, checked on its own: an array of exactly {n, core}, n = 1.. with no gap, cores distinct.  Returns reasons. */
export function shapeOf(list) {
  const why = [];
  if (!Array.isArray(list)) return ["releases.json isn't a list"];
  const seen = new Set();
  list.forEach((e, i) => {
    if (!e || typeof e !== "object" || Array.isArray(e) || JSON.stringify(Object.keys(e).sort()) !== JSON.stringify(["core", "n"])) return void why.push(`entry ${i}: exactly {n, core}`);
    if (e.n !== i + 1) why.push(`entry ${i}: n is ${JSON.stringify(e.n)}, not ${i + 1} (1, 2, 3, … with no gap)`);
    if (typeof e.core !== "string" || !SHA.test(e.core)) why.push(`entry ${i}: core isn't 40 lowercase hex`);
    else if (seen.has(e.core)) why.push(`entry ${i}: core ${e.core.slice(0, 12)} is registered twice`);
    seen.add(e.core);
  });
  return why;
}

/** A rename file's map, checked on its own: an object of 40-hex old sha to 40-hex new sha, the new ones distinct. */
function renameMapOf(r) {
  const m = r?.map;
  if (!m || typeof m !== "object" || Array.isArray(m)) return { why: ["web/sync/core-rename.json: no {\"map\": {old: new}} object"] };
  const why = [], seen = new Set();
  for (const [o, n] of Object.entries(m)) {
    if (!SHA.test(o) || typeof n !== "string" || !SHA.test(n)) why.push(`web/sync/core-rename.json: ${o.slice(0, 12)} -> ${String(n).slice(0, 12)} isn't 40-hex to 40-hex`);
    else if (seen.has(n)) why.push(`web/sync/core-rename.json: ${n.slice(0, 12)} is the new sha of two cores`);
    seen.add(n);
  }
  return { why, map: m };
}

/** The rename PR: the base's registry, entry for entry, through the map (see the head of this file). */
function checkRename(base, head, git) {
  const { why, map } = renameMapOf(head.rename.parsed);
  if (why.length) return why;
  if (base.list === null || shapeOf(base.list).length) return ["a core rename needs a well-formed registry at the base"];
  const keys = Object.keys(map).sort(), cores = base.list.map((e) => e.core).sort();
  if (JSON.stringify(keys) !== JSON.stringify(cores)) return [`web/sync/core-rename.json must map exactly the ${cores.length} registered cores (it maps ${keys.length})`];
  if (head.list.length !== base.list.length) return [`a core rename appends nothing (${base.list.length} -> ${head.list.length} entries)`];
  base.list.forEach((e, i) => {
    const h = head.list[i];
    if (h.n !== e.n || h.core !== map[e.core]) why.push(`entry ${i}: {n: ${h.n}, core: ${h.core.slice(0, 12)}} isn't the rename of {n: ${e.n}, core: ${e.core.slice(0, 12)}}`);
  });
  if (head.lock !== map[base.lock]) why.push(`core.lock ${head.lock.slice(0, 12)} isn't the rename of the base's ${base.lock.slice(0, 12)}`);
  head.list.forEach((e, i) => {
    if (!git.onMainline(e.core)) why.push(`entry ${i}: the renamed core ${e.core.slice(0, 12)} isn't on core's mainline`);
    if (i && !git.isAncestor(head.list[i - 1].core, e.core)) why.push(`entry ${i}: the renamed core ${e.core.slice(0, 12)} doesn't descend from entry ${i - 1}'s`);
  });
  return why;
}

/**
 * The PR's check.  base/head: {list: parsed releases.json or null (absent), text: its bytes or null, lock: core.lock};
 * git: {isAncestor(a, b), onMainline(sha), shallow()} on a full core clone.  Returns the reasons it fails ([] = ok).
 */
export function checkReleases(base, head, git) {
  const why = [];
  if (git.shallow()) return ["the core clone is shallow: a full clone is needed to check descent"];
  if (head.list === null) return ["web/sync/releases.json is missing at the head"];
  why.push(...shapeOf(head.list));
  if (why.length) return why;
  const last = head.list.at(-1);
  if (!last || last.core !== head.lock) why.push(`core.lock ${head.lock.slice(0, 12)} isn't the last entry's core`);
  // (the one-time core rename: made by the PR that adds its file; after it, the file never changes or goes)
  const br = base.rename ?? null, hr = head.rename ?? null;
  if (br !== null) {
    if (hr === null || hr.text !== br.text) return [...why, "web/sync/core-rename.json changed or went: a core rename is made once"];
  } else if (hr !== null) {
    return [...why, ...checkRename(base, head, git)];
  }
  // (the registry's first commit, whether or not core.lock changes with it: exactly [{n: 1, core: core.lock}], on core's
  // mainline)
  if (base.list === null) {
    if (head.list.length !== 1) why.push(`the first registry is exactly one entry, not ${head.list.length}`);
    if (!git.onMainline(head.lock)) why.push(`core ${head.lock.slice(0, 12)} isn't on core's mainline`);
    return why;
  }
  if (base.lock === head.lock) {
    if (base.text !== head.text) why.push("core.lock is unchanged, so releases.json must be too");
    return why;
  }
  // (core.lock changed: exactly one entry appended, for the new core)
  const prev = base.list ?? [];
  if (base.list !== null) {
    const s = shapeOf(base.list);
    if (s.length) return [...why, `the base's releases.json is malformed: ${s.join("; ")}`];
  }
  if (head.list.length !== prev.length + 1) return [...why, `core.lock changed: exactly one entry is appended (${prev.length} → ${head.list.length})`];
  if (JSON.stringify(head.list.slice(0, prev.length)) !== JSON.stringify(prev)) why.push("the existing entries changed: the registry is append-only");
  if (last.n !== prev.length + 1) why.push(`the new entry's n is ${last.n}, not ${prev.length + 1}`);
  if (!git.onMainline(head.lock)) why.push(`core ${head.lock.slice(0, 12)} isn't on core's mainline`);
  if (prev.length && !git.isAncestor(prev.at(-1).core, head.lock)) why.push(`core ${head.lock.slice(0, 12)} doesn't descend from the previous release's ${prev.at(-1).core.slice(0, 12)}`);
  return why;
}

// ---- the command (CI's step 9, in the core overlay: `check node web/sync/check-releases.mjs`)
// The cloud checkout is $GITHUB_WORKSPACE (or --cloud <dir>): its HEAD against HEAD^1, the base (a PR's merge commit's
// first parent; on main, the commit before; the checkout fetches 2 commits).  Core's history comes from a treeless
// clone of the public core repository made here (or --core <dir>, a full clone), for the ancestry checks.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const cloud = arg("--cloud") ?? process.env.GITHUB_WORKSPACE;
  if (!cloud) { console.error("FAILED: the cloud checkout: --cloud <dir> or $GITHUB_WORKSPACE"); process.exit(2); }
  const g = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const ok = (dir, ...a) => { try { execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" }); return true; } catch { return false; } };
  let base, head;
  try { head = g(cloud, "rev-parse", "HEAD"); base = g(cloud, "rev-parse", "HEAD^1"); } catch { console.error("FAILED: the cloud checkout has no HEAD^1 (the checkout must fetch 2 commits)"); process.exit(1); }
  const show = (sha, path) => { try { return execFileSync("git", ["-C", cloud, "show", `${sha}:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
  const side = (sha) => {
    const text = show(sha, "web/sync/releases.json");
    let list = null;
    if (text !== null) try { list = JSON.parse(text); } catch { list = "malformed"; }
    const rt = show(sha, "web/sync/core-rename.json");
    let parsed = null;
    if (rt !== null) try { parsed = JSON.parse(rt); } catch { parsed = "malformed"; }
    return { text, list, lock: (show(sha, "core.lock") ?? "").trim(), rename: rt === null ? null : { text: rt, parsed } };
  };
  let core = arg("--core");
  if (!core) {
    core = join(mkdtempSync(join(tmpdir(), "releases-core-")), "core");
    execFileSync("git", ["clone", "--quiet", "--filter=tree:0", "--no-checkout", "https://github.com/sagemathinc/sagebrush.git", core], { stdio: "ignore" });
  }
  const git = {
    shallow: () => g(core, "rev-parse", "--is-shallow-repository") !== "false",
    isAncestor: (a, b) => ok(core, "merge-base", "--is-ancestor", a, b),
    onMainline: (sha) => ok(core, "merge-base", "--is-ancestor", sha, "origin/master"),
  };
  const why = checkReleases(side(base), side(head), git);
  if (why.length) {
    console.error(`FAILED: the release registry (${base.slice(0, 12)} → ${head.slice(0, 12)}):\n  ` + why.join("\n  "));
    process.exit(1);
  }
  console.log(`ok: the release registry (web/sync/releases.json) is append-only (or renamed once) and matches core.lock (${base.slice(0, 12)} → ${head.slice(0, 12)})`);
}
