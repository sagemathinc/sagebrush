// ci: web-sync.10 order=90
// The release registry's check (T13; plan force-reload r7.2 §1; cloud PR A census r3 §8): web/sync/check-releases.mjs
// against a throwaway core repository made here, with commits whose committer times are EQUAL, and go BACKWARDS, a
// side branch off the mainline, and a shallow clone.  n is the ordinal, never a time.
//   node web/sync/test-check-releases.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReleases } from "./check-releases.mjs";

const J = JSON.stringify;
const results = [];
const check = (ok, what) => results.push([!!ok, what]);
const dir = mkdtempSync(join(tmpdir(), "releases-test-"));
const core = join(dir, "core");
const git = (cwd, args, env = {}) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: { ...process.env, ...env } }).trim();
try {
  execFileSync("git", ["init", "--quiet", "-b", "master", core]);
  git(core, ["config", "user.name", "t"]); git(core, ["config", "user.email", "t@t"]);
  const commit = (msg, date) => { writeFileSync(join(core, "f"), msg); git(core, ["add", "f"]); git(core, ["commit", "--quiet", "-m", msg], { GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date }); return git(core, ["rev-parse", "HEAD"]); };
  const c0 = commit("zero", "2026-10-31T00:00:00Z");      // (an ancestor of every release here, never registered)
  const c1 = commit("one", "2026-11-01T00:00:00Z");
  const c2 = commit("two", "2026-11-01T00:00:00Z");          // (the same committer time as c1)
  const c3 = commit("three", "2026-10-01T00:00:00Z");        // (EARLIER than c2, a later commit)
  git(core, ["checkout", "--quiet", "-b", "side", c2]);
  const s1 = commit("side", "2026-11-02T00:00:00Z");         // (off the mainline)
  git(core, ["checkout", "--quiet", "master"]);
  // (the check's git, on this repository: the mainline is master, as a clone's origin/master)
  const g = (repo) => ({
    shallow: () => git(repo, ["rev-parse", "--is-shallow-repository"]) !== "false",
    isAncestor: (a, b) => { try { git(repo, ["merge-base", "--is-ancestor", a, b]); return true; } catch { return false; } },
    onMainline: (sha) => { try { git(repo, ["merge-base", "--is-ancestor", sha, "master"]); return true; } catch { return false; } },
  });
  const side = (list, lock) => ({ list, text: list === null ? null : J(list), lock });
  const run = (base, head, repo = core) => checkReleases(base, head, g(repo));
  const L1 = [{ n: 1, core: c1 }], L2 = [...L1, { n: 2, core: c2 }], L3 = [...L2, { n: 3, core: c3 }];

  check(run(side(null, "0".repeat(40)), side(L1, c1)).length === 0, "the first registry: exactly [{n: 1, core: core.lock}]");
  check(run(side(null, c1), side(L1, c1)).length === 0, "the first registry, core.lock unchanged by the same PR: exactly [{n: 1, core: core.lock}]");
  check(run(side(null, c1), side(L2, c2)).length > 0 && run(side(null, s1), side([{ n: 1, core: s1 }], s1)).length > 0, "refused: a first registry of two entries, or of a core off the mainline");
  check(run(side(L1, c1), side(L2, c2)).length === 0, "EQUAL committer times (c1, c2): appended as n 2, by descent, not time");
  check(run(side(L2, c2), side(L3, c3)).length === 0, "a later commit with an EARLIER committer time (c3): appended as n 3, by descent, not time");
  const cases = [
    ["n + 2 (a gap)", side(L1, c1), side([...L1, { n: 3, core: c2 }], c2)],
    ["a re-registered sha", side(L1, c1), side([...L1, { n: 2, core: c1 }], c1)],
    ["off the mainline (a side-branch core)", side(L2, c2), side([...L2, { n: 3, core: s1 }], s1)],
    ["core.lock changed, no entry appended", side(L1, c1), side(L1, c2)],
    ["two entries appended at once", side(L1, c1), side(L3, c3)],
    ["an existing entry changed", side(L2, c2), side([{ n: 1, core: s1 }, { n: 2, core: c2 }, { n: 3, core: c3 }], c3)],
    ["core.lock unchanged, the registry changed", side(L2, c2), side([...L2], c2), true],
    ["core.lock isn't the last entry", side(L1, c1), side(L2, c1)],
    ["the first registry with n 2", side(null, "0".repeat(40)), side([{ n: 2, core: c1 }], c1)],
    ["a core going backwards (on the mainline, but an ancestor of the previous release's)", side(L2, c2), side([...L2, { n: 3, core: c0 }], c0)],
  ];
  for (const [what, base, head, textOnly] of cases) {
    if (textOnly) head.text = J(head.list, null, 1);   // (the same entries, other bytes: unchanged means byte for byte)
    const why = run(base, head);
    check(why.length > 0, `refused: ${what}: ${J(why).slice(0, 200)}`);
  }
  // (the one-time core rename: the core repository's history rewritten, every sha changed.  A second throwaway
  // repository stands in for the rewritten core: n1..n3 on its mainline map c1..c3; t1 is off it)
  const core2 = join(dir, "core2");
  execFileSync("git", ["init", "--quiet", "-b", "master", core2]);
  git(core2, ["config", "user.name", "t"]); git(core2, ["config", "user.email", "t@t"]);
  const commit2 = (msg) => { writeFileSync(join(core2, "f"), msg); git(core2, ["add", "f"]); git(core2, ["commit", "--quiet", "-m", msg]); return git(core2, ["rev-parse", "HEAD"]); };
  const n1 = commit2("one'"), n2 = commit2("two'"), n3 = commit2("three'");
  git(core2, ["checkout", "--quiet", "-b", "side", n2]);
  const t1 = commit2("side'");
  git(core2, ["checkout", "--quiet", "master"]);
  const n4 = commit2("four'");
  const renamed = (map, list = L3) => list.map((e) => ({ n: e.n, core: map[e.core] ?? e.core }));
  const MAP = { [c1]: n1, [c2]: n2, [c3]: n3 };
  const withRename = (sd, map) => ({ ...sd, rename: { text: J({ map }), parsed: { map } } });
  const R3 = renamed(MAP);
  check(run(side(L3, c3), withRename(side(R3, n3), MAP), core2).length === 0, "the core rename: every entry renamed through the map, the same n, core.lock the renamed last core");
  // (each refused with its own reason, so a check that stops looking can't hide behind another's)
  const renameCases = [
    ["a rename that also appends", side(L3, c3), withRename(side([...R3, { n: 4, core: n4 }], n4), MAP), /appends nothing/],
    ["a rename that misses a registered core", side(L3, c3), withRename(side(R3, n3), { [c2]: n2, [c3]: n3 }), /map exactly the 3 registered cores/],
    ["a rename that maps a core not registered", side(L3, c3), withRename(side(R3, n3), { ...MAP, [c0]: n4 }), /map exactly the 3 registered cores/],
    ["an entry not renamed (left at its old sha)", side(L3, c3), withRename(side([R3[0], { n: 2, core: c2 }, R3[2]], n3), MAP), /entry 1: .* isn't the rename of/],
    ["an entry renamed to another core than the map's", side(L3, c3), withRename(side([R3[0], { n: 2, core: n4 }, R3[2]], n3), MAP), /entry 1: .* isn't the rename of/],
    ["core.lock not the renamed last core", side(L3, c3), withRename(side(R3, n2), MAP), /isn't the rename of the base's/],
    ["a renamed core off the mainline (in the middle)", side(L3, c3), withRename(side([R3[0], { n: 2, core: t1 }, R3[2]], n3), { ...MAP, [c2]: t1 }), /entry 1: the renamed core .* isn't on core's mainline/],
    // (the LAST entry off the mainline, descending from the one before: only the mainline rule refuses it)
    ["the last renamed core off the mainline", side(L3, c3), withRename(side([R3[0], R3[1], { n: 3, core: t1 }], t1), { ...MAP, [c3]: t1 }), /entry 2: the renamed core .* isn't on core's mainline/],
    // (all on the mainline, but out of order: only the descent rule refuses it)
    ["renamed cores out of order (all on the mainline)", side(L3, c3), withRename(side([R3[0], { n: 2, core: n3 }, { n: 3, core: n2 }], n2), { [c1]: n1, [c2]: n3, [c3]: n2 }), /entry 2: the renamed core .* doesn't descend/],
    ["two cores renamed to one sha", side(L3, c3), withRename(side(R3, n3), { [c1]: n1, [c2]: n1, [c3]: n3 }), /the new sha of two cores/],
    ["the rename file changed after its PR", withRename(side(R3, n3), MAP), withRename(side(R3, n3), { ...MAP, [c3]: n4 }), /a core rename is made once/],
    ["the rename file removed after its PR", withRename(side(R3, n3), MAP), side(R3, n3), /a core rename is made once/],
  ];
  for (const [what, base, head, reason] of renameCases) {
    const why = run(base, head, core2);
    check(why.some((w) => reason.test(w)), `refused: ${what}, for its reason ${reason}: ${J(why).slice(0, 200)}`);
  }
  check(run(withRename(side(R3, n3), MAP), withRename(side([...R3, { n: 4, core: n4 }], n4), MAP), core2).length === 0, "after the rename: the next release appends as before (n 4, descending from the renamed n 3)");
  // (the command itself, as CI runs it: a throwaway cloud repository whose HEAD^1 -> HEAD is the rename, then a later
  // edit of the frozen file; the core is a clone of the rewritten one, whose mainline is origin/master)
  {
    const core2c = join(dir, "core2-clone");
    execFileSync("git", ["clone", "--quiet", `file://${core2}`, core2c]);
    const cloud = join(dir, "cloud");
    execFileSync("git", ["init", "--quiet", "-b", "main", cloud]);
    git(cloud, ["config", "user.name", "t"]); git(cloud, ["config", "user.email", "t@t"]);
    execFileSync("mkdir", ["-p", join(cloud, "web", "sync")]);
    const put = (list, lock, map, msg) => {
      writeFileSync(join(cloud, "web", "sync", "releases.json"), J(list) + "\n");
      writeFileSync(join(cloud, "core.lock"), lock + "\n");
      if (map) writeFileSync(join(cloud, "web", "sync", "core-rename.json"), J({ map }) + "\n");
      git(cloud, ["add", "-A"]); git(cloud, ["commit", "--quiet", "-m", msg]);
    };
    const cli = (args) => { try { execFileSync(process.execPath, [new URL("./check-releases.mjs", import.meta.url).pathname, ...args], { stdio: "ignore" }); return 0; } catch (e) { return e.status ?? 1; } };
    put(L3, c3, null, "the registry before the rewrite");
    put(R3, n3, MAP, "the core rename");
    check(cli(["--cloud", cloud, "--core", core2c]) === 0, "the command: the rename commit passes (it reads web/sync/core-rename.json from both sides)");
    put(R3, n3, { ...MAP, [c3]: n4 }, "an edit of the frozen rename file");
    check(cli(["--cloud", cloud, "--core", core2c]) === 1, "the command: a later edit of the rename file fails");
  }
  // (a shallow clone can't tell descent: refused outright)
  const shallow = join(dir, "shallow");
  execFileSync("git", ["clone", "--quiet", "--depth", "1", `file://${core}`, shallow]);
  check(run(side(L1, c1), side(L2, c2), shallow).some((w) => /shallow/.test(w)), "refused: a shallow core clone");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
for (const [ok, what] of results) console.log(`  ${ok ? "ok" : "FAIL"} ${what}`);
const failed = results.filter(([ok]) => !ok);
console.log(failed.length ? `FAIL: ${failed.length} of ${results.length}` : `${results.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
