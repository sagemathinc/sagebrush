import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scripts/release-versions.mjs, which every release workflow runs on its tag:
// on a tree whose versions all match it passes, and each package that
// disagrees on its own makes it fail.
const script = join(__dirname, "..", "..", "scripts", "release-versions.mjs");

interface Tree {
  npm: string;
  web: string;
  py: string;
  mcp: string;
  mcpDep: string;
  boardPeer: string;
}
const good: Tree = { npm: "1.2.3", web: "1.2.3", py: "1.2.3", mcp: "1.2.3", mcpDep: "sagebrush>=1.2.3", boardPeer: "^1.2.0" };

function tree(t: Tree): string {
  const root = mkdtempSync(join(tmpdir(), "release-versions-"));
  const put = (p: string, text: string) => {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  put("packages/sagebrush/package.json", JSON.stringify({ name: "sagebrush", version: t.npm }));
  put("cdn/package.json", JSON.stringify({ name: "sagebrush-web", version: t.web }));
  put("packages/sagebrush-board/package.json", JSON.stringify({ name: "@sagemathinc/sagebrush-board", version: "0.4.1", peerDependencies: { sagebrush: t.boardPeer } }));
  // (as the real files write them: build-system first, then [project] with its version and dependencies; and
  // decoys a later edit could add: another table's `version` before [project], and a dependency whose name
  // starts with "sagebrush" listed before the real one. The check must read [project]'s and the real one's)
  put("engine/py/pyproject.toml", `[build-system]\nrequires = ["maturin>=1.5"]\n\n[tool.decoy]\nversion = "9.9.9"\n\n[project]\nname = "sagebrush"\nversion = "${t.py}"\ndependencies = []\n\n[tool.maturin]\nversion = "9.9.9"\n`);
  put("engine/py-mcp/pyproject.toml", `[build-system]\nrequires = ["hatchling"]\n\n[tool.decoy]\nversion = "9.9.9"\n\n[project]\nname = "sagebrush-mcp"\nversion = "${t.mcp}"\ndependencies = ["sagebrush-extras>=9.9.9", "${t.mcpDep}"]\n\n[project.scripts]\nsagebrush-mcp = "sagebrush_mcp:main"\n`);
  return root;
}

function run(root: string, tag: string) {
  return spawnSync(process.execPath, [script, tag], { encoding: "utf8", env: { ...process.env, RELEASE_ROOT: root } });
}

test("every version at the tag's: passes", () => {
  const r = run(tree(good), "v1.2.3");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /everything v1\.2\.3 publishes is at 1\.2\.3/);
});

test("each package that disagrees fails on its own", () => {
  const cases: [keyof Tree, string, RegExp][] = [
    ["npm", "1.2.2", /FAIL npm sagebrush \(packages\/sagebrush\): 1\.2\.2, want 1\.2\.3/],
    ["web", "1.2.4", /FAIL npm sagebrush-web \(cdn\): 1\.2\.4, want 1\.2\.3/],
    ["py", "1.2.2", /FAIL PyPI sagebrush \(engine\/py\): 1\.2\.2, want 1\.2\.3/],
    ["mcp", "1.3.0", /FAIL PyPI sagebrush-mcp \(engine\/py-mcp\): 1\.3\.0, want 1\.2\.3/],
    ["mcpDep", "sagebrush>=1.2.2", /FAIL sagebrush-mcp's dependency on sagebrush: sagebrush>=1\.2\.2, want sagebrush>=1\.2\.3/],
    ["boardPeer", "^1.1.0", /FAIL the board package's sagebrush peer: \^1\.1\.0, want \^1\.2\.0/],
  ];
  for (const [key, value, line] of cases) {
    const r = run(tree({ ...good, [key]: value }), "v1.2.3");
    assert.equal(r.status, 1, `${key}: ${r.stdout}`);
    assert.match(r.stdout, line, key);
    assert.equal((r.stdout.match(/^FAIL/gm) || []).length, 1, `${key}: only its own row fails`);
  }
});

test("sagebrush-mcp with no dependency on sagebrush fails", () => {
  const r = run(tree({ ...good, mcpDep: "mcp>=1.0" }), "v1.2.3");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAIL sagebrush-mcp's dependency on sagebrush: \(none\)/);
});

test("a tag that isn't vMAJOR.MINOR.PATCH is refused", () => {
  for (const tag of ["", "1.2.3", "v1.2", "py-v1.2.3", "v1.2.3-rc1"]) {
    const r = run(tree(good), tag);
    assert.equal(r.status, 2, JSON.stringify(tag));
    assert.match(r.stderr, /the tag must be vMAJOR\.MINOR\.PATCH/);
  }
});

// release.yml's job "release": its steps in order, each with its whole text and its condition
const top = join(__dirname, "..", "..");
function releaseSteps(): { text: string; if: string | null }[] {
  const wf = readFileSync(join(top, ".github", "workflows", "release.yml"), "utf8");
  const job = wf.slice(wf.indexOf("\n  release:\n"));
  assert.ok(job.startsWith("\n  release:\n"), "release.yml has the job release");
  const lines = job.slice(job.indexOf("\n    steps:\n") + 12).split("\n").filter((l) => !/^\s*#/.test(l));
  const steps: string[][] = [];
  for (const l of lines) {
    if (l.startsWith("      - ")) steps.push([l]);
    else if (l.trim()) steps.at(-1)!.push(l);
  }
  return steps.map((s) => ({ text: s.join("\n"), if: s.map((l) => /^ {8}if: (.*)$/.exec(l)).find(Boolean)?.[1] ?? null }));
}
// (a condition as GitHub reads it: strings are compared without case; a form that isn't here is an error)
const runs = (cond: string | null, ref: string, native = false) =>
  cond === null ||
  cond.split(" && ").every((term) => {
    const m = /^(?:startsWith\(github\.ref, '([^']*)'\)|github\.ref (==|!=) '([^']*)'|vars\.SB_PUBLISH_NATIVE == '(true)')$/.exec(term);
    assert.ok(m, `a condition this test can read: ${term}`);
    const at = ref.toLowerCase();
    if (m[1] !== undefined) return at.startsWith(m[1].toLowerCase());
    if (m[4] !== undefined) return native; // (the repository's variable SB_PUBLISH_NATIVE)
    return (at === m[3].toLowerCase()) === (m[2] === "==");
  });
const PROGRAMS = /setup-deno|--deno|\baws s3\b|sagebrush-releases|gh release|install\.sh|remote\.sh|\brelease\//;
const only = "v0.10.13";
const now = JSON.parse(readFileSync(join(top, "packages", "sagebrush", "package.json"), "utf8")).version;

test(`the tag ${only} publishes the npm packages and no executables; every other tag publishes both`, () => {
  const steps = releaseSteps(), of = (ref: string, native = false) => steps.filter((s) => runs(s.if, ref, native));
  const all = steps.filter((s) => PROGRAMS.test(s.text));
  assert.equal(all.length, 4, "Deno, the executables, the upload and the GitHub release");
  const at = (list: typeof steps, what: string) => list.findIndex((s) => s.text.includes(what));
  if (!["0.10.12", "0.10.13"].includes(now)) {
    assert.ok(!steps.some((s) => s.text.includes(only)), `release.yml's exception for ${only} is gone at ${now}`);
    return;
  }
  const mine = of(`refs/tags/${only}`);
  assert.deepEqual(mine.filter((s) => PROGRAMS.test(s.text)).map((s) => s.text.split("\n")[0]), []);
  const order = ["workflows/ci.yml/runs", "release-versions.mjs", "node scripts/build-cli.mjs", "npm publish --provenance"].map((w) => at(mine, w));
  assert.ok(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1])), `the checks, the bundle, then npm: ${order}`);
  assert.match(mine[order[2]].text, /node scripts\/build-cli\.mjs\n +bun web\/build\.ts\n +node scripts\/build-cli\.mjs\n +node web\/test-cli-assets\.mjs build\/cli\/pyjs\.cjs$/, "the command and its page are built and looked at before npm");
  const skipped = steps.filter((s) => !mine.includes(s) && !PROGRAMS.test(s.text));
  assert.ok(skipped.length === 3 && skipped.every((s) => s.if!.endsWith("vars.SB_PUBLISH_NATIVE == 'true'")), "beside those four only the steps about native packages are left out");
  // (with the variable set the first step ends this tag's run, and no other's)
  const first = of(`refs/tags/${only}`, true)[0].text;
  assert.match(first, /SB_PUBLISH_NATIVE is true: nothing is published"\n +exit 1$/);
  assert.ok(!of("refs/tags/v0.10.14", true).some((s) => s.text === first) && of("refs/tags/v0.10.14", true).some((s) => s.text.includes("native-packages.mjs")));
  for (const tag of ["v0.10.12", "v0.10.14", "v0.10.130", "v0.10.1", "v0.10.13.1", "v1.10.13"])
    assert.equal(of(`refs/tags/${tag}`).filter((s) => PROGRAMS.test(s.text)).length, 4, `${tag} has them all`);
  // (a run by hand builds and uploads to dev/, and publishes nothing)
  const hand = of("refs/heads/master");
  assert.equal(hand.filter((s) => PROGRAMS.test(s.text)).length, 3);
  assert.equal(at(hand, "npm publish"), -1);
});
