import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { X86_64, assertGolden } from "./x86-golden";

const CLI = join(__dirname, "../src/cli.js");
const CASES = join(__dirname, "../../test/numeric_protocol_cases.py");
const OUT = join(__dirname, "../../test/numeric_protocol_cases.out");

// Complex powers whose last digits follow the base's length: Sagebrush's length and CPython's differ in the last bit
// there, so the powers differ from the recording by one or two last places (some parts nearer to the right value, some
// farther: the later steps of CPython's formula err by more than the length does). Each row has the bits Sagebrush
// gives and the right value (mpmath).
const LENGTH: Record<string, { ours: string; right: [number, number] }> = {
  "(0.3+0.5j) ** 1.5": { ours: "0x1.7015f3ab2fb77p-7 0x1.c7cbe0f8574cep-2", right: [0.01123308561215963297307773, 0.4451136733603789242588676] },
  "(0.3-0.5j) ** (1+0.5j)": { ours: "0x1.0b49f06f8589bp-2 -0x1.e18c85370c8fep-1", right: [0.2610242431704903557863052, -0.940525210351807763912627] },
  "(-0.881431095269555-2.298491782277441j) ** -4.879604291860375": { ours: "-0x1.93d8c59ee6c0ap-7 -0x1.5c1f8cc7c6017p-12", right: [-0.01232442521523149451143994, -0.0003319961947325566895888789] },
};
const parseHex = (h: string): number => {
  const m = /^(-?)0x1\.([0-9a-f]{13})p([+-]\d+)$/.exec(h)!;
  return (m[1] ? -1 : 1) * (1 + parseInt(m[2], 16) / 2 ** 52) * 2 ** +m[3];
};

test("numeric protocols match the CPython 3.14.10 recording", async (t) => {
  const want = readFileSync(OUT, "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let item = 1; item <= 9; item++) {
    await t.test(`B109 #${item}`, () => {
      for (let i = 0; i < want.length; i++) {
        if (!want[i].startsWith(`${item} | `)) continue;
        const [, name, result] = want[i].split(" | "), row = LENGTH[name];
        if (row === undefined) {
          assert.equal(got[i], want[i], name);
          continue;
        }
        const digits = got[i].split(" | ")[2].split(" ").slice(1);
        assert.equal(digits.join(" "), row.ours, `${name}: CPython ${result}`);
        const [re, im] = digits.map(parseHex);
        assert.ok(Math.hypot(re - row.right[0], im - row.right[1]) <= 5 * 2 ** -52 * Math.hypot(...row.right), `${name}: ${got[i]}`);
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
