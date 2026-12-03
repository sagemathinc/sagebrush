// ci: checks.5 order=11
// scripts/core-api-next-level.mjs: the level a pull request takes at enqueue (one more than master's and every queued
// pull request's), the branch check, the queue's duplicate levels, and the command line on fixtures (no network).
//   node scripts/test-core-api-next-level.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { branchProblem, duplicates, levelOf, nextLevel, outOfOrder } from "./core-api-next-level.mjs";

let passed = 0, failures = 0;
const check = (name, ok, detail = "") => { if (ok) passed++; else { failures++; console.error(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };

// the level from a surface's first bytes; anything else refuses
check("levelOf reads the level", levelOf('{"format":"sagebrush-core-api","api":1,"level":103,"prefixes":[]}') === 103);
for (const bad of ['{"format":"other","api":1,"level":3}', '{"level":103}', "", "not json", '{"format":"sagebrush-core-api","api":1,"level":"103",']) {
  let threw = false;
  try { levelOf(bad); } catch { threw = true; }
  check(`levelOf refuses ${JSON.stringify(bad).slice(0, 40)}`, threw);
}

// the next level: above master's and every queued one's
check("nothing queued: master + 1", nextLevel(103, []) === 104);
check("queued at master's level (no API change): master + 1", nextLevel(103, [{ number: 1, level: 103 }]) === 104);
check("a queued 127 and 129: 130", nextLevel(103, [{ number: 1, level: 127 }, { number: 2, level: 129 }, { number: 3, level: 103 }]) === 130);

// the branch check: no change is fine; below master, or at or under a queued level above master's, is not
check("no API change: fine", branchProblem(103, 103, [{ number: 1, level: 120 }], 9) === null);
check("above everything: fine", branchProblem(130, 103, [{ number: 1, level: 129 }], 9) === null);
check("below master: refused", /below master's 103/.test(branchProblem(102, 103, [], 9) ?? ""));
check("equal to a queued level: refused, naming it", /collides with queued #1 \(120\)/.test(branchProblem(120, 103, [{ number: 1, level: 120 }], 9) ?? ""));
check("under a queued level: refused", /collides with queued #1 \(121\)/.test(branchProblem(110, 103, [{ number: 1, level: 121 }], 9) ?? ""));
check("its own queue entry doesn't count", branchProblem(120, 103, [{ number: 9, level: 120 }], 9) === null);
check("a queued PR at master's level doesn't count", branchProblem(104, 103, [{ number: 1, level: 103 }], 9) === null);

// the queue's duplicates: the same level above master's, by two or more
const d = duplicates(103, [{ number: 1, level: 106 }, { number: 2, level: 106 }, { number: 3, level: 103 }, { number: 4, level: 103 }, { number: 5, level: 129 }]);
check("duplicates: 106 by #1 and #2; master's level never", JSON.stringify(d) === JSON.stringify([{ level: 106, numbers: [1, 2] }]), JSON.stringify(d));
check("no duplicates: empty", duplicates(103, [{ number: 1, level: 104 }, { number: 2, level: 105 }]).length === 0);
// (the same level with byte-identical surfaces, a stacked pull request with no surface change of its own, is one claim)
check("same level, same surface blob: not a duplicate", duplicates(103, [{ number: 3302, level: 129, blob: "fd70" }, { number: 3330, level: 129, blob: "fd70" }]).length === 0);
check("same level, different blobs: a duplicate", duplicates(103, [{ number: 1, level: 129, blob: "aa" }, { number: 2, level: 129, blob: "bb" }]).length === 1);
check("same level, one identical pair plus a third different: a duplicate listing all three", JSON.stringify(duplicates(103, [{ number: 1, level: 129, blob: "aa" }, { number: 2, level: 129, blob: "aa" }, { number: 3, level: 129, blob: "cc" }])) === JSON.stringify([{ level: 129, numbers: [1, 2, 3] }]));

// out of order: a level above master's below one queued ahead of it (the live case: #3098 at 104 behind 127 and 129)
const live = [{ number: 3303, level: 127 }, { number: 3302, level: 129, blob: "fd70" }, { number: 3098, level: 104 }, { number: 3330, level: 129, blob: "fd70" }, { number: 7, level: 103 }];
check("out of order: 104 behind 127 and 129, naming both", JSON.stringify(outOfOrder(103, live)) === JSON.stringify([{ number: 3098, level: 104, ahead: [{ number: 3303, level: 127 }, { number: 3302, level: 129 }] }]), JSON.stringify(outOfOrder(103, live)));
check("out of order: rising levels, an equal one and master's level behind are fine", outOfOrder(103, [{ number: 1, level: 104 }, { number: 2, level: 103 }, { number: 3, level: 106 }, { number: 4, level: 106 }, { number: 5, level: 103 }]).length === 0);
check("out of order: none queued", outOfOrder(103, []).length === 0);

// the command line on fixtures
const dir = mkdtempSync(join(tmpdir(), "sb-core-next-"));
const script = join(dirname(fileURLToPath(import.meta.url)), "core-api-next-level.mjs");
const run = (fixture, ...args) => {
  writeFileSync(join(dir, "f.json"), JSON.stringify(fixture));
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, CORE_API_NEXT_FIXTURE: join(dir, "f.json") } });
};
try {
  const fx = { master: 103, branch: 106, self: 9, queued: [{ number: 1, level: 106 }, { number: 2, level: 106 }, { number: 9, level: 106 }, { number: 3, level: 103 }] };
  const p = run(fx);
  check("CLI: prints the next level, its own entry left out", p.status === 0 && p.stdout.trim() === "107", p.stdout + p.stderr);
  const c = run(fx, "--check");
  check("CLI: --check fails on a collision", c.status === 1 && c.stderr.includes("collides with queued #1 (106), #2 (106)"), c.stderr);
  const ok = run({ ...fx, branch: 103 }, "--check");
  check("CLI: --check passes with no API change", ok.status === 0 && ok.stdout.includes("no Core API change"), ok.stdout + ok.stderr);
  const dd = run(fx, "--dupes");
  check("CLI: --dupes lists 106 and exits 1", dd.status === 1 && dd.stdout.includes("level 106: #1 #2 #9"), dd.stdout);
  const nd = run({ ...fx, queued: [{ number: 1, level: 104 }] }, "--dupes");
  check("CLI: --dupes with none exits 0", nd.status === 0 && nd.stdout.includes("no two queued pull requests"), nd.stdout);
  const oo = run({ ...fx, queued: live }, "--dupes");
  check("CLI: --dupes flags a level queued behind a higher one and exits 1", oo.status === 1 && oo.stdout.includes("#3098 at level 104 is queued behind #3303 (127), #3302 (129)") && !oo.stdout.includes("level 129:"), oo.stdout);
  const ap = run(fx, "--apply");
  check("CLI: --apply would renumber to the next level", ap.status === 0 && ap.stdout.includes("would renumber to 107"), ap.stdout + ap.stderr);
  const ap0 = run({ ...fx, branch: 103 }, "--apply");
  check("CLI: --apply with no API change renumbers nothing", ap0.status === 0 && ap0.stdout.includes("nothing to renumber"), ap0.stdout);
  for (const bad of [["--aply"], ["--check", "x"], ["--level", "5"]]) check(`CLI: ${bad.join(" ")} is a usage error`, run(fx, ...bad).status === 2);
  // (an unreadable fixture stands for an unreadable queue: --check skips, saying so; the other modes fail)
  const broken = (args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, CORE_API_NEXT_FIXTURE: join(dir, "missing.json") } });
  const sk = broken(["--check"]);
  check("CLI: --check with the queue unreadable skips, saying so", sk.status === 0 && sk.stdout.includes("not checked"), sk.stdout + sk.stderr);
  for (const m of [[], ["--dupes"], ["--apply"]]) { const r = broken(m); check(`CLI: ${m.join(" ") || "print"} with the levels unreadable fails with 3, not --dupes' 1`, r.status === 3 && r.stderr.includes("can't be read"), `${r.status} ${r.stderr}`); }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`test-core-api-next-level: ${passed} passed, ${failures} failed`);
if (failures) process.exit(1);
