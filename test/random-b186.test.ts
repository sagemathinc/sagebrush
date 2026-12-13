import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/random_b186_cases.py");
const oracleRows = readFileSync(join(ROOT, "test/random_b186_cases.out"), "utf8").trimEnd().split("\n");

const refusals = new Map([
  ["04-permutation-byte-order", `('NotImplementedError', "non-native byte order dtype '>i4' is not supported yet")`],
  ["05-permutation-exact-shape", `('NotImplementedError', "the dimension 9007199254740993 is past 2**53 and not a double's integer: exact 64-bit dimensions are not supported yet (the int64 storage project, #2637)")`],
  ["07-multivariate-basis", `('NotImplementedError', "multivariate_normal: method='svd' requires a diagonal covariance")`],
]);

let got: string[] | undefined;
for (const row of oracleRows) {
  const name = row.slice(0, row.indexOf(" "));
  test(`B186 ${name}`, () => {
    const want = refusals.has(name) ? `${name} ${refusals.get(name)}` : row;
    got ??= execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).trimEnd().split("\n");
    assert.equal(got.find((line) => line.startsWith(name + " ")), want, name);
  });
}
