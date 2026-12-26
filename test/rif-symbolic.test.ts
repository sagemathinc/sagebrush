import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// RealIntervalField of a symbolic value at the field's own precision: an
// expression of rationals, pi and e with + - * /, integer powers and square
// roots is evaluated in the field's interval arithmetic, so sqrt(2) at 1024
// bits is 2^-1020 wide, not the 4e-14 of the engine's f64 enclosure
// (CORR-AA4-1); anything else keeps that coarse certified enclosure.
const TEST = __dirname + "/../../test/";
test("RealIntervalField(prec)(sqrt(2)) and friends are as tight as prec, and contain their value", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "rif_symbolic_cases.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trim().split("\n"), [
    "53 True True True True",
    "128 True True True True",
    "1024 True True True True",
    "True",
    "True",
    "TypeError",
    "True",
    "200 True",
    "2000 True",
    "40 True True",
    "140 True True",
    "2000 True True",
    "1 True",
    "-0.437256234353445 True 0",
    "0.624673903256678 pi 4.24934780651336",
    "300 True",
    "1100 the real and imaginary parts of a constant nested this deeply are not available in sagebrush yet",
    ...Array(5).fill("an interval beside a symbolic expression with variables is not available in sagebrush yet"),
    "True False True",
  ]);
});
