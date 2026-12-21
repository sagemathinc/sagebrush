import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { X86_64, assertGolden } from "./x86-golden";

const CLI = join(__dirname, "../src/cli.js");
const CASES = join(__dirname, "../../test/numeric_protocol_cases.py");
const OUT = join(__dirname, "../../test/numeric_protocol_cases.out");

test("numeric protocols match the CPython 3.14.10 recording", async (t) => {
  const want = readFileSync(OUT, "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let item = 1; item <= 9; item++) {
    await t.test(`B109 #${item}`, () => {
      for (let i = 0; i < want.length; i++) {
        if (want[i].startsWith(`${item} | `)) assert.equal(got[i], want[i], want[i].split(" | ")[1]);
      }
    });
  }
});

test("numeric_protocol_cases.out is what CPython 3.14.10 prints", (t) => {
  const version = execFileSync("python3", ["-I", "-c", "import platform; print(platform.python_implementation(), platform.python_version())"], { encoding: "utf8" }).trim();
  if (version !== "CPython 3.14.10") return t.skip(`python3 is ${version}`);
  // (the recording is x86-64 CPython's; another architecture's CPython may differ in a last bit: x86-golden.ts)
  let got = execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), want = readFileSync(OUT, "utf8");
  if (!X86_64) {
    // (off x86-64, a complex power with a non-integer real exponent is left out: log, atan2 and exp amplify the
    //  other glibc's last bit, 6 ulps on aarch64, so no honest ulp bound fits; the numeric review, Dec 4 2026. The same
    //  number of lines must go from each side, so the filter can't hide a missing line)
    const [g, gn] = withoutComplexPow(got), [w, wn] = withoutComplexPow(want);
    assert.equal(gn, wn, "the complex-pow lines left out of each side");
    assert.ok(wn > 0, "the filter still finds the recording's complex-pow lines");
    got = g;
    want = w;
  }
  assertGolden(got, want);
});

const COMPLEX_POW = /\*\* (-?[0-9.]+(?:e[-+]?\d+)?)\s*\|\s*complex/;
/** The text without its lines of a complex result of ** a non-integer real exponent, and how many went. */
function withoutComplexPow(text: string): [string, number] {
  const lines = text.split("\n");
  const keep = lines.filter((line) => {
    const m = COMPLEX_POW.exec(line);
    return !(m && !/^-?\d+$/.test(m[1]));
  });
  return [keep.join("\n"), lines.length - keep.length];
}
