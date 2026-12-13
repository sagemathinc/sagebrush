import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// sys.version, version_info and hexversion name the CPython release Sagebrush matches (3.14.10), as CPython reports
// them, and platform.python_version() follows; which implementation it is stays in sys.implementation.
const CLI = __dirname + "/../src/cli.js";
const SRC = `
import sys, platform
print(sys.version.split()[0], tuple(sys.version_info[:3]), sys.version_info.releaselevel, hex(sys.hexversion), platform.python_version(), sys.version_info >= (3, 14, 10))
print(sys.hexversion == (3 << 24 | 14 << 16 | 10 << 8 | 0xf0), sys.implementation.version == sys.version_info, sys.implementation.hexversion == sys.hexversion)
print(repr(sys.version), platform.python_build(), repr(platform.python_compiler()))
`;
// (the first line as CPython 3.14.10 prints it)
const CPYTHON = "3.14.10 (3, 14, 10) final 0x30e0af0 3.14.10 True";

test("sys.version, version_info and hexversion are CPython 3.14.10's", () => {
  const out = execFileSync(process.execPath, [CLI, "-c", SRC], { encoding: "utf8" }).trim().split("\n");
  // (the whole banner: CPython's "<version> (<build>) [<compiler>]", which platform's parser accepts; build "main", no
  // date, Sagebrush in the compiler's place)
  assert.deepEqual(out, [CPYTHON, "True True True", "'3.14.10 (main) [Sagebrush]' ('main', '') 'Sagebrush'"]);
});

test("the expected line is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", "-c", SRC], { encoding: "utf8" }).trim().split("\n")[0], CPYTHON);
});
