import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const file = __dirname + "/../../test/boxed_nan_keys_cases.py";
test("boxed NaNs and float subclasses retain identity hashes and distinct keys", () => {
  const want = readFileSync(file.replace(/\.py$/, ".out"), "utf8");
  assert.equal(execFileSync("python3", [file], { encoding: "utf8" }), want);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", file], { encoding: "utf8" });
  assert.equal(got, want);
});
