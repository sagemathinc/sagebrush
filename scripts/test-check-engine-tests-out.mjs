// ci: checks.6 order=32
// scripts/check-engine-tests-out.mjs: this repository's engine has no finding; on a scratch engine, each way a build
// could reach a crate's tests/ is one finding (a build.rs naming tests, a Cargo.toml path or build into tests/ outside
// [[test]]/[[bench]], an include*! or #[path] into tests/, a string naming a tests/ path), and the allowed neighbours
// (a [[test]] path, an include of a src/ file or table data, a #[path] to a src/ file, "tests" as a word) are not.
//   node scripts/test-check-engine-tests-out.mjs
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engineTestsOut } from "./check-engine-tests-out.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const dir = mkdtempSync(join(tmpdir(), "engine-tests-out-"));
try {
  const real = engineTestsOut();
  ok(real.length === 0, `this repository's engine: no finding (${JSON.stringify(real)})`);

  // a scratch engine: one crate with tests/, files written per case
  const base = {
    "engine/c/Cargo.toml": '[package]\nname = "c"\n\n[dependencies]\nd = { path = "../d" }\n\n[[test]]\nname = "t"\npath = "tests/t.rs"\n\n[[bench]]\nname = "b"\npath = "tests/b.rs"\n',
    "engine/c/src/lib.rs": 'mod m;\nmod x;\n#[path = "tests/helper.rs"]\nmod th;\n#[path = "other.rs"]\nmod o;\nconst S: &str = include_str!("data/table.txt");\nconst W: &str = "the tests pass";\n',
    "engine/c/src/m.rs": 'const T: &str = include_str!("../../group/tables/x.txt");\n',
    "engine/c/tests/t.rs": '#[test] fn t() { let _ = include_str!("../tests/fixture.txt"); }\n',
    "engine/c/tests/fixture.txt": "x\n",
    "engine/c/src/x.rs": '#[path = "tests/helper.rs"]\nmod helper;\n',
    "engine/c/src/x/tests/helper.rs": "pub fn h() {}\n",
    "engine/c/src/tests/helper.rs": "pub fn h() {}\n",
    "engine/c/examples/e.rs": 'fn main() { let _ = std::fs::read_to_string("tests/data/x.txt"); }\n',
    "engine/c/build.rs": 'fn main() { println!("cargo:rerun-if-changed=src"); }\n',
  };
  const scratch = (extra, i) => {
    const root = join(dir, `case-${i}`);
    for (const [p, s] of Object.entries({ ...base, ...extra })) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), s);
    }
    return engineTestsOut(root);
  };
  ok(scratch({}, 0).length === 0, "the allowed neighbours: a [[test]] and a [[bench]] path, a dependency path, a #[path] to src/, includes of src/ data and of another crate's tables, \"tests\" as a word, an integration test's or an example's own reads of tests/, and a #[path] to src/tests/ (kept: only a crate's own tests/ is excluded): no finding");
  const cases = [
    ["a build.rs naming tests", { "engine/c/build.rs": 'fn main() { println!("cargo:rerun-if-changed=tests"); }\n' }, /build\.rs:1: a build script names tests/],
    ["a [lib] path into tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace("[dependencies]", '[lib]\npath = "tests/lib.rs"\n\n[dependencies]') }, /path = "tests\/lib\.rs" points into tests\/ \(in \[lib\]\)/],
    ["a dependency's path into tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace('path = "../d"', 'path = "tests/d"') }, /path = "tests\/d" points into tests\/ \(in \[dependencies\]\)/],
    ["build = a script under tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace('name = "c"\n', 'name = "c"\nbuild = "tests/build.rs"\n') }, /build = "tests\/build\.rs" points into tests\//],
    ["an [[example]] path into tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"] + '\n[[example]]\nname = "e"\npath = "tests/e.rs"\n' }, /\(in \[example\]\)/],
    ["include_str! into the crate's tests/", { "engine/c/src/m.rs": 'const T: &str = include_str!("../tests/fixture.txt");\n' }, /src\/m\.rs:1: include_str!\( "\.\.\/tests\/fixture\.txt" reaches a tests\/ directory/],
    ["include! of another crate's tests/", { "engine/c/src/m.rs": 'include!("../../d/tests/gen.rs");\n' }, /include!\( "\.\.\/\.\.\/d\/tests\/gen\.rs"/],
    ["include_bytes! of the tests/ directory itself", { "engine/c/src/m.rs": 'const B: &[u8] = include_bytes!("../tests");\n' }, /include_bytes!\(/],
    ["a #[path] into tests/", { "engine/c/src/lib.rs": base["engine/c/src/lib.rs"].replace('#[path = "other.rs"]', '#[path = "../tests/t.rs"]') }, /#\[path= "\.\.\/tests\/t\.rs" reaches/],
    ["a [lib] path into tests/, in a TOML literal (single-quoted) string", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace("[dependencies]", "[lib]\npath = '../c/tests/lib.rs'\n\n[dependencies]") }, /path = "\.\.\/c\/tests\/lib\.rs" points into tests\/ \(in \[lib\]\)/],
    ["a crate-root lib.rs (outside src/) including from tests/", { "engine/c/lib.rs": 'include!("tests/gen.rs");\n' }, /engine\/c\/lib\.rs:1: include!\( "tests\/gen\.rs" reaches/],
    ["a nested crate's src/ reaching up into tests/", { "engine/c/inner/src/lib.rs": 'const D: &str = include_str!("../../tests/d.txt");\n' }, /engine\/c\/inner\/src\/lib\.rs:1: include_str!\(/],
    ["G1: a custom build = script (not build.rs) naming tests", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace('name = "c"\n', 'name = "c"\nbuild = "build/main.rs"\n'), "engine/c/build/main.rs": 'fn main() { let _ = std::path::Path::new("tests"); }\n' }, /engine\/c\/build\/main\.rs:1: a build script names tests/],
    ["G3: a [lib] path outside src/ whose file includes ../tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace("[dependencies]", '[lib]\npath = "lib/mod.rs"\n\n[dependencies]'), "engine/c/lib/mod.rs": 'include!("../tests/gen.rs");\n' }, /engine\/c\/lib\/mod\.rs:1: include!\( "\.\.\/tests\/gen\.rs" reaches/],
    ["G4: a workspace members entry under tests/ (over several lines)", { "engine/Cargo.toml": '[workspace]\nmembers = [\n  "c",\n  "c4/tests/inner",\n]\n' }, /engine\/Cargo\.toml:2: members entry "c4\/tests\/inner" lies under a tests\/ directory/],
    ["G4: a default-members entry under tests/, single-quoted", { "engine/Cargo.toml": "[workspace]\nmembers = ['c']\ndefault-members = ['c/tests/x']\n" }, /default-members entry "c\/tests\/x"/],
    ["T3: a #[path] in a non-root module, reaching tests/ only from its module directory", { "engine/c/src/m.rs": '#[path = "../../tests/t.rs"]\nmod t;\n' }, /engine\/c\/src\/m\.rs:1: #\[path= "\.\.\/\.\.\/tests\/t\.rs" reaches/],
    ["N1: a [lib] path under examples/ whose file includes tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"].replace("[dependencies]", '[lib]\npath = "examples/lib.rs"\n\n[dependencies]'), "engine/c/examples/lib.rs": 'include!("../tests/gen.rs");\n' }, /engine\/c\/examples\/lib\.rs:1: include!\(/],
    ["N2: a [[bin]] path under benches/ whose file includes tests/", { "engine/c/Cargo.toml": base["engine/c/Cargo.toml"] + '\n[[bin]]\nname = "b"\npath = "benches/main.rs"\n', "engine/c/benches/main.rs": 'include!("../tests/gen.rs");\n' }, /engine\/c\/benches\/main\.rs:1: include!\(/],
    ["N3: a #[path] from src/ to a file under examples/ that includes tests/", { "engine/c/src/m.rs": '#[path = "../examples/shared.rs"]\nmod shared;\n', "engine/c/examples/shared.rs": 'const X: &str = include_str!("../tests/fixture.txt");\n' }, /engine\/c\/examples\/shared\.rs:1: include_str!\(/],
    ["N4: a ] in a comment inside members doesn't end it", { "engine/Cargo.toml": '[workspace]\nmembers = [\n  "c",  # the core ] crate\n  "c4/tests/inner",\n]\n' }, /members entry "c4\/tests\/inner"/],
    ["a string naming a tests/ path", { "engine/c/src/m.rs": 'const P: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data.bin");\n' }, /the string "\/tests\/data\.bin" names a tests\/ path/],
  ];
  cases.forEach(([what, extra, want], i) => {
    const f = scratch(extra, i + 1);
    ok(f.length >= 1 && f.some((x) => want.test(x)), `${what}: a finding (${JSON.stringify(f)})`);
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
