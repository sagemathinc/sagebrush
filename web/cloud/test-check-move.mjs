// ci: web-sync.1 order=23
// Tests for web/cloud/check-move.mjs, the contents-equal check of a move from the cloud repository (plan r1 §1), on
// two throwaway git repositories: a "cloud" one with web/x/ at a commit, and a "core" one with web/cloud/x/.
//   node web/cloud/test-check-move.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "check-move.mjs");
const root = mkdtempSync(join(tmpdir(), "sb-check-move-"));
let failed = 0;
const ok = (c, m) => { console.log(`${c ? "ok" : "FAIL"} - ${m}`); if (!c) failed++; };
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });
// (sub: "cloud" or "core", under root)
const put = (sub, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(root, sub, p)), { recursive: true }); writeFileSync(join(root, sub, p), t); } };

const OLD = {
  "web/x/a.ts": 'import { b } from "./b.ts";\nexport const a = b + 1;\n',
  "web/x/b.ts": "export const b = 1;\n",
  "web/x/test-x.mjs": '// Tests for web/x/ (node web/x/test-x.mjs)\nconst mf = {};\nconst site = join(here, "../site");\nawait mf.dispatchRequest("https://h/");\n',
};
// (any Miniflare dispatch method stands for the real one, which the dispatch census keeps out of this file)
const NEW = {
  "web/cloud/x/a.ts": OLD["web/x/a.ts"],
  "web/cloud/x/b.ts": OLD["web/x/b.ts"],
  "web/cloud/x/test-x.mjs": '// ci: web-sync.1 order=1\n// Tests for web/cloud/x/ (node web/cloud/x/test-x.mjs)\nimport { dispatch } from "../../miniflare-dispatch.mjs";\nconst mf = {};\nconst site = join(here, "../../site");\nawait dispatch(mf, "https://h/");\n',
};
const cloud = join(root, "cloud"), core = join(root, "core");
mkdirSync(join(root, "cloud")); mkdirSync(join(root, "core"));
git(cloud, "init", "-q"); put("cloud", OLD); git(cloud, "add", "-A"); git(cloud, "commit", "-qm", "c");
const sha = git(cloud, "rev-parse", "HEAD").trim();
git(core, "init", "-q");
const run = (files, extra = []) => {
  rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", files);
  return spawnSync(process.execPath, [script, cloud, sha, "web/x", "web/cloud/x", ...extra], { cwd: core, encoding: "utf8" });
};

try {
  let r = run(NEW);
  ok(r.status === 0 && /ok: web\/cloud\/x is web\/x at /.test(r.stdout), `the move's own edits only: equal (${r.stdout.trim()})`);

  r = run({ ...NEW, "web/cloud/x/b.ts": "export const b = 2;\n" });
  ok(r.status === 1 && /b\.ts:1:/.test(r.stdout), "a changed value: a difference");

  r = run({ ...NEW, "web/cloud/x/b.ts": "export const b = 1;\n// added\n" });
  ok(r.status === 1 && /b\.ts: 2 lines/.test(r.stdout), "an added line: a difference");

  r = run({ ...NEW, "web/cloud/x/c.ts": "x\n" });
  ok(r.status === 1 && /c\.ts: not in web\/x/.test(r.stdout), "a file only here: a difference");

  const { ["web/cloud/x/b.ts"]: _, ...noB } = NEW;
  r = run(noB);
  ok(r.status === 1 && /web\/x\/b\.ts: not in web\/cloud\/x/.test(r.stdout), "a file left behind: a difference");

  r = run({ ...NEW, "web/cloud/x/a.ts": 'import { b } from "./b.ts";\nexport const a = b + 2;\n' }, ["--emit-allow"]);
  const emitted = JSON.parse(r.stdout);
  ok(r.status === 1 && emitted.length === 1 && emitted[0].to === "export const a = b + 2;", "--emit-allow lists the one unexplained line");
  writeFileSync(join(root, "allow.json"), JSON.stringify(emitted));
  r = run({ ...NEW, "web/cloud/x/a.ts": 'import { b } from "./b.ts";\nexport const a = b + 2;\n' }, ["--allow", join(root, "allow.json")]);
  ok(r.status === 0 && /1 listed edits/.test(r.stdout), "a listed edit: equal");
  r = run(NEW, ["--allow", join(root, "allow.json")]);
  ok(r.status === 1 && /allow entry 0 .* matched no line/.test(r.stdout), "a listed edit no line has: a difference");

  r = run({ ...NEW, "web/cloud/x/test-x.mjs": NEW["web/cloud/x/test-x.mjs"].replace('import { dispatch } from "../../miniflare-dispatch.mjs";\n', 'import { dispatch } from "../../miniflare-dispatch.mjs";\nimport "./evil.mjs";\n') });
  ok(r.status === 1, "an added import: a difference (only the dispatch import is dropped)");

  r = run({ ...NEW, "web/cloud/x/test-x.mjs": "// ci: web-sync.1 order=1\n" + NEW["web/cloud/x/test-x.mjs"].replace("const mf = {};\n", "const mf = {};\n// ci: web-sync.2 order=1\n") });
  ok(r.status === 1, "a second ci header and one moved in among the lines: a difference");

  // (--scrub: the cloud side rewritten by the rules first, except the kept files; a malformed rules file is usage)
  writeFileSync(join(root, "scrub.json"), JSON.stringify({ rules: [["\\bb = 1\\b", "b = 9"]], keep: [] }));
  const scrubbedNew = { ...NEW, "web/cloud/x/b.ts": "export const b = 9;\n" };
  r = run(scrubbedNew, ["--scrub", join(root, "scrub.json")]);
  ok(r.status === 0 && /1 scrub rules; 0 listed edits/.test(r.stdout), `a scrubbed line, the rule given: equal (${r.stdout.trim().split("\n").pop()})`);
  r = run(scrubbedNew);
  ok(r.status === 1, "the same line without the rules: a difference");
  writeFileSync(join(root, "scrub-keep.json"), JSON.stringify({ rules: [["\\bb = 1\\b", "b = 9"]], keep: ["web/cloud/x/b.ts"] }));
  r = run(scrubbedNew, ["--scrub", join(root, "scrub-keep.json")]);
  ok(r.status === 1, "a kept file isn't scrubbed: a difference");
  r = run(NEW, ["--scrub", join(root, "scrub.json")]);
  ok(r.status === 1, "a rule the new tree doesn't follow: a difference");
  writeFileSync(join(root, "scrub-bad.json"), JSON.stringify({ rules: [["x"]] }));
  r = run(NEW, ["--scrub", join(root, "scrub-bad.json")]);
  ok(r.status === 2, "a malformed rules file: usage (exit 2)");

  // (a receiver with a dot: R.mf.dispatch<Name>( becomes dispatch(R.mf, ; the receiver split wrongly is a difference)
  const OLD2 = { ...OLD, "web/x/c.mjs": "await R.mf.dispatchRequest(u);\n" };
  rmSync(join(root, "cloud", "web"), { recursive: true, force: true }); put("cloud", OLD2); git(join(root, "cloud"), "add", "-A"); git(join(root, "cloud"), "commit", "-qm", "c2");
  const sha2 = git(join(root, "cloud"), "rev-parse", "HEAD").trim();
  const run2 = (c) => { rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", { ...NEW, "web/cloud/x/c.mjs": c }); return spawnSync(process.execPath, [script, cloud, sha2, "web/x", "web/cloud/x"], { cwd: core, encoding: "utf8" }); };
  r = run2('import { dispatch } from "../../miniflare-dispatch.mjs";\nawait dispatch(R.mf, u);\n');
  ok(r.status === 0, `a dotted receiver, rewritten whole: equal (${r.stdout.trim().split("\n").pop()})`);
  r = run2('import { dispatch } from "../../miniflare-dispatch.mjs";\nawait R.dispatch(mf, u);\n');
  ok(r.status === 1, "a dotted receiver split wrongly (R.dispatch(mf, ): a difference");

  // (relative paths must resolve where the move puts their targets: one into a directory an earlier move took (--map),
  // one anchored at core's copy (--anchor); several --allow files)
  const OLD3 = { ...OLD, "web/x/c.ts": 'import { d } from "../y/d.ts";\nexport const c = d;\n', "web/x/e.mjs": 'const p = join(here, "../y/pkg.json");\n', "web/x/g.ts": 'import { z } from "../z.ts";\nexport const g = z;\n' };
  rmSync(join(root, "cloud", "web"), { recursive: true, force: true }); put("cloud", OLD3); git(cloud, "add", "-A"); git(cloud, "commit", "-qm", "c3");
  const sha3 = git(cloud, "rev-parse", "HEAD").trim();
  writeFileSync(join(root, "anchors.json"), JSON.stringify(["web/y/pkg.json"]));
  const goodG = 'import { z } from "../../z.ts";\nexport const g = z;\n';
  const run3 = (files, extra = []) => { rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", { ...NEW, "web/cloud/x/g.ts": goodG, ...files }); return spawnSync(process.execPath, [script, cloud, sha3, "--move", "web/x=web/cloud/x", "--map", "web/y=web/cloud/y", "--anchor", join(root, "anchors.json"), ...extra], { cwd: core, encoding: "utf8" }); };
  const goodC = 'import { d } from "../y/d.ts";\nexport const c = d;\n', goodE = 'const p = join(here, "../../y/pkg.json");\n';
  r = run3({ "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE });
  ok(r.status === 0, `relative paths resolving where the move puts them (a mapped directory, an anchor): equal (${r.stdout.trim().split("\n").pop()})`);
  r = run3({ "web/cloud/x/c.ts": 'import { d } from "../../y/d.ts";\nexport const c = d;\n', "web/cloud/x/e.mjs": goodE });
  ok(r.status === 1 && /resolves to web\/y\/d\.ts, the move puts .* at web\/cloud\/y\/d\.ts/.test(r.stdout), "a path into the mapped directory's old place: a difference, named");
  r = run3({ "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": 'const p = join(here, "../y/pkg.json");\n' });
  ok(r.status === 1 && /resolves to web\/cloud\/y\/pkg\.json/.test(r.stdout), "an anchored path rewritten to the moved copy: a difference");
  rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", { ...NEW, "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE, "web/cloud/x/g.ts": goodG });
  r = spawnSync(process.execPath, [script, cloud, sha3, "--move", "web/x=web/cloud/x", "--map", "web/y=web/cloud/y"], { cwd: core, encoding: "utf8" });
  ok(r.status === 1, "without the anchor, the anchored path: a difference");
  // (two allow files, each entry used once: their union)
  writeFileSync(join(root, "a1.json"), JSON.stringify([{ file: "web/cloud/x/c.ts", from: "export const c = d;", to: "export const c = d + 1;" }]));
  writeFileSync(join(root, "a2.json"), JSON.stringify([{ file: "web/cloud/x/e.mjs", from: 'const p = join(here, "../y/pkg.json");', to: 'const p = join(here, "../../y/pkg.json"); // here' }]));
  r = run3({ "web/cloud/x/c.ts": 'import { d } from "../y/d.ts";\nexport const c = d + 1;\n', "web/cloud/x/e.mjs": 'const p = join(here, "../../y/pkg.json"); // here\n' }, ["--allow", join(root, "a1.json"), "--allow", join(root, "a2.json")]);
  ok(r.status === 0 && /2 listed edits/.test(r.stdout), "two allow files: their union");
  // (a file the move edited elsewhere: a line it kept byte for byte must still resolve, here a path out of the moved directory
  //  that now needs one more ../)
  writeFileSync(join(root, "a3.json"), JSON.stringify([{ file: "web/cloud/x/g.ts", from: "export const g = z;", to: "export const g = z + 1;" }]));
  r = run3({ "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE, "web/cloud/x/g.ts": 'import { z } from "../z.ts";\nexport const g = z + 1;\n' }, ["--allow", join(root, "a3.json")]);
  ok(r.status === 1 && /g\.ts:1: .*resolves to web\/cloud\/z\.ts/.test(r.stdout), `an edited file's line kept as it was, now resolving elsewhere: a difference, named (${r.stdout.trim().split("\n").slice(-2).join(" | ")})`);

  // (a shared file under a mapped directory, not only under a moved one)
  writeFileSync(join(root, "shared-y.json"), JSON.stringify(["web/y/d.ts"]));
  r = run3({ "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE }, ["--shared", join(root, "shared-y.json")]);
  ok(r.status !== 2, `a shared file under a mapped directory: accepted (exit ${r.status})`);

  // (text paths map only as paths: a bare top-level directory name is a word, and a path only core has names core's file)
  put("cloud", { "notes/n.md": "Status: notes, for review.\nSee notes/n.md and notes/core.md.\n" }); git(cloud, "add", "-A"); git(cloud, "commit", "-qm", "c4");
  const sha4 = git(cloud, "rev-parse", "HEAD").trim();
  const run4 = (text) => { rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", { ...NEW, "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE, "web/cloud/x/g.ts": goodG, "notes/core.md": "core's\n", "web/cloud/notes/n.md": text }); return spawnSync(process.execPath, [script, cloud, sha4, "--move", "web/x=web/cloud/x", "--move", "notes=web/cloud/notes", "--map", "web/y=web/cloud/y", "--anchor", join(root, "anchors.json")], { cwd: core, encoding: "utf8" }); };
  r = run4("Status: notes, for review.\nSee web/cloud/notes/n.md and notes/core.md.\n");
  ok(r.status === 0, `a moved note's path mapped, the bare word and core's note kept: equal (${r.stdout.trim()})`);
  r = run4("Status: web/cloud/notes, for review.\nSee web/cloud/notes/n.md and notes/core.md.\n");
  ok(r.status === 1 && /n\.md:1:/.test(r.stdout), "the bare word mapped as a path: a difference");
  r = run4("Status: notes, for review.\nSee web/cloud/notes/n.md and web/cloud/notes/core.md.\n");
  ok(r.status === 1 && /n\.md:2:/.test(r.stdout), "a path only core has, mapped to the moved directory: a difference");

  // (a bare ".." is a path part or a word, never rewritten: p === ".." becoming "../.." would drop a traversal guard;
  // a whole-file rewrite is listed by its reviewed text's sha256)
  put("cloud", { "web/x/g.ts": 'import { z } from "../z.ts";\nexport const g = z;\n', "web/x/dots.ts": 'export const bad = (p) => p === "." || p === "..";\n', "web/x/h.sh": "echo one\n" }); git(cloud, "add", "-A"); git(cloud, "commit", "-qm", "c5");
  const sha5 = git(cloud, "rev-parse", "HEAD").trim();
  const run5 = (files, extra = []) => { rmSync(join(root, "core", "web"), { recursive: true, force: true }); put("core", { ...NEW, "web/cloud/x/c.ts": goodC, "web/cloud/x/e.mjs": goodE, "web/cloud/x/g.ts": goodG, "web/cloud/x/h.sh": "echo one\n", "web/cloud/notes/n.md": "x\n", ...files }); rmSync(join(root, "core", "web", "cloud", "notes"), { recursive: true, force: true }); return spawnSync(process.execPath, [script, cloud, sha5, "--move", "web/x=web/cloud/x", "--map", "web/y=web/cloud/y", "--anchor", join(root, "anchors.json"), ...extra], { cwd: core, encoding: "utf8" }); };
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "..";\n' });
  ok(r.status === 0, `a bare ".." kept: equal (${r.stdout.trim().split("\n").pop()})`);
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "../..";\n' });
  ok(r.status === 1 && /dots\.ts:1: a dot-only "\.\." became "\.\.\/\.\."/.test(r.stdout), "a bare \"..\" rewritten to \"../..\": a difference, named");
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "./x" || p === "..";\n' });
  ok(r.status === 1 && /dots\.ts:1: a dot-only "\." became "\.\/x"/.test(r.stdout), "a bare \".\" rewritten, and a dot-only literal only on the old side: a difference");
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "../../..";\n' });
  ok(r.status === 1 && /a dot-only "\.\." became "\.\.\/\.\.\/\.\."/.test(r.stdout), "a multi-segment dot-only rewrite: a difference");
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "..";\n', "web/cloud/x/g.ts": 'import { z } from "..";\nexport const g = z;\n' });
  ok(r.status === 1 && /g\.ts:1: a dot-only "\.\.\/z\.ts" became "\.\."/.test(r.stdout), "a dot-only literal only on the new side: a difference");
  writeFileSync(join(root, "a5.json"), JSON.stringify([{ file: "web/cloud/x/dots.ts", from: 'export const bad = (p) => p === "." || p === "..";', to: 'export const bad = (p) => p === "." || p === "../..";' }]));
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "../..";\n' }, ["--allow", join(root, "a5.json")]);
  ok(r.status === 0, "the same pair listed: equal");
  const H2 = "echo one\necho two\n";
  writeFileSync(join(root, "a6.json"), JSON.stringify([{ file: "web/cloud/x/h.sh", rewritten: createHash("sha256").update(H2).digest("hex") }]));
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "..";\n', "web/cloud/x/h.sh": H2 }, ["--allow", join(root, "a6.json")]);
  ok(r.status === 0 && /1 rewritten files/.test(r.stdout), `a whole-file rewrite listed by its sha256: equal (${r.stdout.trim().split("\n").pop()})`);
  r = run5({ "web/cloud/x/dots.ts": 'export const bad = (p) => p === "." || p === "..";\n', "web/cloud/x/h.sh": H2 + "echo three\n" }, ["--allow", join(root, "a6.json")]);
  ok(r.status === 1 && /h\.sh: listed as rewritten, but its text isn't the reviewed one/.test(r.stdout), "a rewritten file whose text changed since: a difference");

  r = spawnSync(process.execPath, [script, cloud, sha, "web/x"], { cwd: core, encoding: "utf8" });
  ok(r.status === 2, "usage: exit 2");
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(failed ? `FAILED: ${failed}` : "all check-move tests passed");
process.exit(failed ? 1 : 0);
