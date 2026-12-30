// What scripts/packs.mjs writes of the packs into the shared files is up to date, and what a pack's own files must have;
// the packs whose tests a change leaves out; and each program of test/packs/ prints the output pinned beside it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(__dirname, "../.."), cli = join(__dirname, "../src/cli.js"), PROGRAMS = join(root, "test/packs");
const tool = (): Promise<any> => import(join(root, "scripts/packs.mjs"));

test("node scripts/packs.mjs sync --check", async () => {
  const { problems, shared } = await tool();
  assert.deepEqual(problems(), []);
  for (const [file, text] of Object.entries(shared())) assert.ok(readFileSync(join(root, file), "utf8") === text, `${file} is out of date: node scripts/packs.mjs sync`);
});

test("a change leaves out the tests of the packs it doesn't touch", async () => {
  const { packs, untouched } = await tool(), all = packs().length, left = (...files: string[]) => untouched(files).filter((a: string) => a !== "--exclude");
  assert.equal(left("README.md").length, all);
  assert.ok(!left("engine/algo-kmeans/src/fit.rs").includes("kmeans") && !left("engine/algo-kmeans/src/fit.rs").includes("kmeans-check"));
  assert.ok(!left("engine/algo-kmeans-check/src/lib.rs").includes("kmeans"));
  assert.equal(left("engine/algo-kmeans/src/fit.rs").length, all - 2);
  assert.deepEqual(left("engine/algo-host/src/lib.rs"), []);
});

test("a pack's manifest and its kernels, however they are written, in a checkout whose path has a space", async () => {
  const at = mkdtempSync(join(tmpdir(), "packs fixture ")), pack = "engine/algo-text-difflib", areas = join(at, "engine/algos-text/src/difflib.rs");
  try {
    for (const f of ["scripts/packs.mjs", "scripts/packs-areas.mjs", "scripts/packs-notices.mjs", "NOTICE.md", "test/unsafe-allow-inventory.json"]) cpSync(join(root, f), join(at, f));
    for (const d of readdirSync(join(root, "engine"))) for (const f of /^algos?-/.test(d) ? [""] : ["Cargo.toml"]) if (existsSync(join(root, "engine", d, f || "."))) cpSync(join(root, "engine", d, f), join(at, "engine", d, f), { recursive: true });
    cpSync(join(root, "engine/Cargo.toml"), join(at, "engine/Cargo.toml"));
    const script = join(at, "scripts/packs.mjs"), { problems, shared, untouched } = await import(script);
    const run = (...args: string[]) => {
      try {
        return execFileSync(process.execPath, [script, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) && "ok";
      } catch (e: any) {
        return String(e.stderr);
      }
    };
    const own = readFileSync(join(at, pack, "Cargo.toml"), "utf8"), kernel = readFileSync(areas, "utf8");
    assert.deepEqual(problems(at), []);
    // an optional dependency that a default feature brings in: its change runs the pack and its check
    const left = () => untouched(["engine/interrupt/src/lib.rs"], at).filter((a: string) => /text-difflib/.test(a));
    assert.equal(left().length, 2);
    writeFileSync(join(at, pack, "Cargo.toml"), own + '\n[dependencies]\nsagebrush-interrupt = { path = "../interrupt", optional = true }\n\n[features]\ndefault = ["dep:sagebrush-interrupt"]\n');
    assert.deepEqual(left(), []);
    // the same where the names are in single quotes
    writeFileSync(join(at, pack, "Cargo.toml"), own + "\n[dependencies]\nsagebrush-interrupt = { path = \"../interrupt\", optional = true }\n\n[features]\ndefault = ['dep:sagebrush-interrupt']\n");
    assert.deepEqual(left(), []);
    // engine/nd is allowed, and with a feature that brings the ledger in it isn't: one that the pack's own features turn on,
    // or a pack's that is built on it; under a header with a comment too
    const nd = (features: string, more = "", head = "[dependencies]") => {
      writeFileSync(join(at, pack, "Cargo.toml"), own + `\n${head}\nsagebrush-nd = { path = "../nd", features = [${features}] }\n${more}`);
      return problems(at);
    };
    const ledger = /algo-text-difflib\/Cargo\.toml: sagebrush-nd = .*has no ledger/;
    assert.deepEqual(nd('"library"'), []);
    assert.match(nd('"library"', '\n[features]\ndefault = ["sagebrush-nd/parallel"]\n').join("\n"), ledger);
    assert.match(nd('"library"', "\n[features]\ndefault = ['more']\nmore = ['sagebrush-nd/parallel']\n", "[dependencies] # more").join("\n"), ledger);
    // (a feature that nothing turns on brings nothing in)
    assert.deepEqual(nd('"library"', '\n[features]\nmore = ["sagebrush-nd/parallel"]\n'), []);
    assert.match(run("sync", "--check"), /^$|ok/);
    const user = "engine/algo-kmeans", theirs = readFileSync(join(at, user, "Cargo.toml"), "utf8");
    writeFileSync(join(at, user, "Cargo.toml"), theirs.replace(/^\[dependencies\]\n|$(?![\s\S])/m, (m) => (m || "\n[dependencies]\n") + 'sagebrush-algos-text-difflib = { path = "../algo-text-difflib", features = ["more"] }\n'));
    assert.match(problems(at).join("\n"), /algo-kmeans\/Cargo\.toml: sagebrush-algos-text-difflib = .*has no ledger/);
    writeFileSync(join(at, user, "Cargo.toml"), theirs);
    // a dependency in a table of its own, and a license by its file: said, not passed over
    for (const [more, want] of [['\n[dependencies.sagebrush-ledger]\npath = "../ledger"\n', /dependencies\.sagebrush-ledger/], ["", /license/]] as const) {
      writeFileSync(join(at, pack, "Cargo.toml"), (more ? own : own.replace(/^license = .*$/m, 'license-file = "COPYING"')) + more);
      assert.match(run("sync", "--check"), want);
    }
    writeFileSync(join(at, pack, "Cargo.toml"), own);
    // a kernel's declaration over two lines is in the table; one that isn't found is said
    writeFileSync(areas, kernel.replace("Kernel = Kernel {", "Kernel =\n    Kernel {"));
    assert.match(shared(at)["engine/algos-text/src/lib.rs"], /difflib::BLOCKS/);
    writeFileSync(areas, "// nothing\n");
    assert.ok(problems(at).some((p: string) => p.includes("algos-text/src/difflib.rs")));
    writeFileSync(areas, kernel);
    // the command runs here: it sees an old table, and refuses a pack with a license-file
    appendFileSync(join(at, "engine/algos-text/src/lib.rs"), "// old\n");
    assert.match(run("sync", "--check"), /algos-text\/src\/lib\.rs is out of date/);
    mkdirSync(join(at, "new/src"), { recursive: true });
    writeFileSync(join(at, "new/src/lib.rs"), "");
    writeFileSync(join(at, "new/Cargo.toml"), '[package]\nname = "new"\nversion = "0.1.0"\nlicense-file = "COPYING"\n');
    assert.match(run("add", join(at, "new"), "text", "new"), /license-file/);
    assert.ok(!existsSync(join(at, "engine/algo-text-new")));
    // a pack that is refused later leaves nothing behind either, nor does its check crate; put right, it comes in
    const table = '\n[dependencies.sagebrush-interrupt]\npath = "../interrupt"\n', good = '[package]\nname = "new"\nversion = "0.1.0"\nlicense = "MIT OR Apache-2.0"\n';
    mkdirSync(join(at, "new/check/src"), { recursive: true });
    writeFileSync(join(at, "new/check/src/lib.rs"), "");
    for (const [first, second] of [[good + table, good], [good, good + table]]) {
      writeFileSync(join(at, "new/Cargo.toml"), first);
      writeFileSync(join(at, "new/check/Cargo.toml"), second);
      assert.match(run("add", join(at, "new"), "text", "new"), /each dependency on one line/);
      assert.ok(!existsSync(join(at, "engine/algo-text-new")) && !existsSync(join(at, "engine/algo-text-new-check")));
    }
    writeFileSync(join(at, "new/check/Cargo.toml"), good);
    // (nor does one whose library is not in src, which is all that is copied; its Cargo.toml is as good as any)
    mkdirSync(join(at, "layout"));
    writeFileSync(join(at, "layout/lib.rs"), "");
    for (const f of ["SPEC.md", "PROVENANCE.md"]) writeFileSync(join(at, "layout", f), "");
    writeFileSync(join(at, "layout/Cargo.toml"), good + '\n[lib]\npath = "lib.rs"\n');
    for (let k = 0; k < 2; k++) {
      assert.match(run("add", join(at, "layout"), "text", "layout"), /its library is not src\/lib\.rs/);
      assert.ok(!existsSync(join(at, "engine/algo-text-layout")));
    }
    assert.equal(run("add", join(at, "new"), "text", "new"), "ok");
    assert.ok(existsSync(join(at, "engine/algo-text-new-check/Cargo.toml")));
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
});

test("difflib asks its kernel where that saves time: sooner once NumPy is loaded", () => {
  const got = execFileSync(process.execPath, [cli, "-c", `
import sys, _algos
from difflib import SequenceMatcher
call, answered = _algos.call, []
def counted(area, name, *args):
    got = call(area, name, *args)
    answered.append((area, name))
    return got
_algos.call = counted
def asked(n, kind=str):
    # (whether the kernel itself gave the answer)
    a, b = "abcdefghij" * n, "bcdefghija" * n
    if kind is bytes: a, b = a.encode(), b.encode()
    answered.clear()
    SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    return answered == [("text", "difflib")]
print(asked(500, bytes), asked(100), "numpy" in sys.modules, asked(500), "numpy" in sys.modules)
print(asked(100), asked(150))
`], { encoding: "utf8" });
  assert.equal(got, "False False False True True\nFalse True\n");
});

for (const file of existsSync(PROGRAMS) ? readdirSync(PROGRAMS).filter((f) => f.endsWith(".py")).sort() : [])
  test(`test/packs/${file} prints its pinned output`, () => {
    const got = execFileSync(process.execPath, [cli, join(PROGRAMS, file)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.equal(got, readFileSync(join(PROGRAMS, file.replace(/\.py$/, ".expected")), "utf8"));
  });
