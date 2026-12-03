#!/usr/bin/env node
// The Core API level a pull request takes when it is enqueued (the rule from Dec 3 2026: a level is taken at enqueue
// time, never earlier): one more than the highest level on master or in the merge queue.  Two pull requests that
// pick their levels by hand collide (two at 104: whichever lands second fails its merge group), so the level is
// computed right before enqueueing, from what is actually there.
//
//   node scripts/core-api-next-level.mjs            print the next level (master's and every queued pull request's)
//   node scripts/core-api-next-level.mjs --apply    renumber this branch to it: master's core-api-surface.json, then
//                                                   core-api-surface.mjs --update --level N (records the branch's
//                                                   additions at N and sets CORE_API_LEVEL), so one command does it
//   node scripts/core-api-next-level.mjs --check    exit 1 when this branch changes the Core API but its level isn't
//                                                   above master's and every queued pull request's (precheck)
//   node scripts/core-api-next-level.mjs --dupes    list queued pull requests that claim the same level above
//                                                   master's with different surfaces, and those whose level isn't above
//                                                   every level queued ahead of them (the queue watchdog; exit 1 when
//                                                   there are any, 3 when the levels can't be read)
//
// Levels come from the first bytes of each core-api-surface.json ({"format":..., "api":1, "level":N, ...}): master's
// and a queued pull request's from GitHub (gh), master's at master and each one's at its head.  CORE_API_NEXT_FIXTURE, a JSON file
// {master, branch, queued: [{number, level}]}, replaces both reads (the tests).
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// (the level field of a surface's text, read from its head: the file is about 1.6 MB, the level in its first bytes)
export function levelOf(text) {
  const m = /^\{"format":"sagebrush-core-api","api":\d+,"level":(\d+),/.exec(String(text).slice(0, 200));
  if (!m) throw new Error("not a core-api-surface.json head (no level in its first bytes)");
  return Number(m[1]);
}

// The next level: one more than the highest of master's and the queued pull requests' (a queued pull request at
// master's level changes no API and takes nothing)
export function nextLevel(master, queued) {
  return Math.max(master, ...queued.map((q) => q.level)) + 1;
}

// A branch's level is fine when it changes no API (master's level) or is above master's and every queued pull
// request's other than its own
export function branchProblem(branch, master, queued, self) {
  if (branch === master) return null;
  if (branch < master) return `this branch's Core API level ${branch} is below master's ${master}: renumber with node scripts/core-api-next-level.mjs --apply`;
  const others = queued.filter((q) => q.number !== self && q.level >= branch && q.level > master);
  if (others.length) return `this branch's Core API level ${branch} collides with queued ${others.map((q) => `#${q.number} (${q.level})`).join(", ")}: renumber right before enqueueing with node scripts/core-api-next-level.mjs --apply`;
  return null;
}

// Queued pull requests claiming the same level above master's with different surfaces: each such level and its pull
// requests.  The same level with a byte-identical surface (q.blob, the file's git blob sha) is one claim, not a
// collision: a pull request stacked on another with no surface change of its own passes once the other lands.
export function duplicates(master, queued) {
  const by = new Map();
  for (const q of queued) if (q.level > master) by.set(q.level, [...(by.get(q.level) ?? []), q]);
  return [...by].filter(([, qs]) => new Set(qs.map((q) => q.blob ?? `#${q.number}`)).size > 1).map(([level, qs]) => ({ level, numbers: qs.map((q) => q.number) }));
}

// Queued pull requests (in queue order) whose level above master's is below a level queued ahead of them: once the
// higher one lands, theirs is below master's and their group fails, taking every group behind it.  (An equal level
// is duplicates' case.)
export function outOfOrder(master, queued) {
  const out = [];
  queued.forEach((q, i) => {
    if (q.level <= master) return;
    const ahead = queued.slice(0, i).filter((a) => a.level > q.level);
    if (ahead.length) out.push({ number: q.number, level: q.level, ahead: ahead.map((a) => ({ number: a.number, level: a.level })) });
  });
  return out;
}

function sh(cmd, args) {
  return execFileSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

// master's level, this branch's, and every queued pull request's {number, level, head}
function readLevels() {
  if (process.env.CORE_API_NEXT_FIXTURE) return JSON.parse(readFileSync(process.env.CORE_API_NEXT_FIXTURE, "utf8"));
  // (master's from GitHub, as the queued ones: no git remote or credential needed)
  const master = levelOf(sh("gh", ["api", "repos/sagemathinc/sagebrush/contents/core-api-surface.json?ref=master", "-H", "Accept: application/vnd.github.raw"]).slice(0, 200));
  const branch = levelOf(readFileSync(join(root, "core-api-surface.json"), "utf8").slice(0, 200));
  const q = JSON.parse(sh("gh", ["api", "graphql", "-f", "query={repository(owner:\"sagemathinc\",name:\"sagebrush\"){mergeQueue(branch:\"master\"){entries(first:100){nodes{position pullRequest{number headRefOid}}}}}}"]));
  const queued = [];
  // (in queue order: --dupes compares each with the ones ahead of it)
  for (const n of [...q.data.repository.mergeQueue.entries.nodes].sort((a, b) => a.position - b.position)) {
    const { number, headRefOid } = n.pullRequest;
    // (a file the head lacks, or one unreadable, counts as master's level: it claims nothing)
    let level = master, blob = null;
    try {
      level = levelOf(sh("gh", ["api", `repos/sagemathinc/sagebrush/contents/core-api-surface.json?ref=${headRefOid}`, "-H", "Accept: application/vnd.github.raw"]).slice(0, 200));
      // (the file's git blob sha: equal shas, equal bytes)
      if (level > master) blob = sh("gh", ["api", `repos/sagemathinc/sagebrush/contents/core-api-surface.json?ref=${headRefOid}`, "-q", ".sha"]).trim();
    } catch {}
    queued.push({ number, level, head: headRefOid, blob });
  }
  let self = null;
  try {
    self = JSON.parse(sh("gh", ["pr", "view", "--json", "number"])).number;
  } catch {}
  // (levels the queue owner has reserved for a pull request between its re-level and its enqueue, so that its CI run
  // can't lose the level to a later enqueue: CORE_API_RESERVATIONS, a JSON file {"<level>": {"pr": N}}; one that is
  // queued already or this branch's own counts once)
  const file = process.env.CORE_API_RESERVATIONS ?? "/scratch/sagebrush-coord-share/core-api-reservations.json";
  try {
    for (const [lv, r] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
      const level = Number(lv);
      // (a reservation lapses at its expires time, 6 h after it is granted: the coordinator's rule, Dec 3 2026)
      if (r?.expires && Date.parse(r.expires) < Date.now()) continue;
      if (Number.isSafeInteger(level) && level > master && !queued.some((q) => q.number === r?.pr)) queued.push({ number: r?.pr ?? 0, level, reserved: true });
    }
  } catch {}
  return { master, branch, queued, self };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const mode = args[0] ?? "--print";
  if (args.length > 1 || !["--print", "--apply", "--check", "--dupes"].includes(mode)) {
    console.error("usage: core-api-next-level.mjs [--apply | --check | --dupes]");
    process.exit(2);
  }
  let levels;
  try {
    levels = readLevels();
  } catch (e) {
    // (--check is precheck's, advisory and often offline: an unreadable queue skips it, saying so; the other modes fail)
    const why = String(e?.stderr || e?.message || e).trim().split("\n")[0].slice(0, 200);
    if (mode === "--check") {
      console.log(`Core API level vs the queue: not checked (${why})`);
      process.exit(0);
    }
    // (3, not 1: --dupes uses 1 for "duplicates found", so a reader can tell a failure from a finding)
    console.error(`core-api-next-level: the levels can't be read (${why})`);
    process.exit(3);
  }
  const { master, branch, queued, self } = levels;
  const next = nextLevel(master, queued.filter((q) => q.number !== self));
  if (mode === "--print") console.log(next);
  else if (mode === "--dupes") {
    const d = duplicates(master, queued), o = outOfOrder(master, queued);
    for (const { level, numbers } of d) console.log(`level ${level}: ${numbers.map((n) => `#${n}`).join(" ")}`);
    for (const { number, level, ahead } of o) console.log(`#${number} at level ${level} is queued behind ${ahead.map((a) => `#${a.number} (${a.level})`).join(", ")}: dequeue it and renumber at re-enqueue`);
    if (!d.length && !o.length) console.log(`no two queued pull requests claim the same level, and every level is above the ones queued ahead of it (master at ${master})`);
    process.exit(d.length || o.length ? 1 : 0);
  } else if (mode === "--check") {
    const p = branchProblem(branch, master, queued, self);
    if (p) {
      console.error(p);
      process.exit(1);
    }
    console.log(branch === master ? `no Core API change (level ${master})` : `Core API level ${branch}: above master's ${master} and the queue's`);
  } else {
    // --apply: from master's surface, the branch's additions recorded at the next level (and CORE_API_LEVEL set)
    if (branch === master) {
      console.log(`no Core API change (level ${master}): nothing to renumber`);
      process.exit(0);
    }
    if (process.env.CORE_API_NEXT_FIXTURE) {
      console.log(`would renumber to ${next}`);
      process.exit(0);
    }
    sh("git", ["fetch", "-q", "origin", "master"]);
    sh("git", ["checkout", "origin/master", "--", "core-api-surface.json"]);
    const r = spawnSync(process.execPath, [join(root, "scripts", "core-api-surface.mjs"), "--update", "--level", String(next)], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
    console.log(`renumbered to Core API level ${next}: post "Core API level ${next}" in the pull request body, then enqueue`);
  }
}
