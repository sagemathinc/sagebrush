import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const CLI = join(__dirname, "..", "src", "cli.js");
const CASES = join(TEST, "unicode_classification_cases.py");
const recording = (group: string) => readFileSync(join(TEST, `unicode_classification_${group}.out`), "utf8");

function run(group: string, options: string[] = []): string {
  return execFileSync(process.execPath, [...options, CLI, CASES, group], {
    encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"],
  });
}

for (const [group, title] of [
  ["identifier", "identifier start and continuation use CPython's XID sets"],
  ["numeric", "numeric membership includes numeric ideographs"],
  ["version", "classification and decimal conversion use Unicode 16"],
  ["data", "unicodedata properties and all four normalization forms match CPython"],
  ["args", "unicodedata's argument errors are CPython's"],
  ["long-normalize", "normalizes millions of characters in a 128 MiB heap; an unchanged string costs nothing"],
  ["many-code-points", "normalizes 300,000 distinct code points in an 80 MiB heap (no memory kept per code point)"],
  ["long-identifier", "classifies a long identifier without regexp recursion"],
  ["long-numeric", "classifies astral digits in a 128 MiB heap"],
]) {
  test(title, () => {
    const options = group === "many-code-points" ? ["--max-old-space-size=80"]
      : group === "long-numeric" || group === "long-normalize" ? ["--max-old-space-size=128"] : [];
    assert.equal(run(group, options), recording(group));
  });
}

test("adjacent surrogates are refused before they can become a numeric supplementary character", () => {
  const want = recording("surrogate").split("\n");
  for (const i of [1, 3, 5]) want[i] = "NotImplementedError";
  assert.equal(run("surrogate"), want.join("\n"));
});
