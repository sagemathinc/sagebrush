import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Stateful bounds make conversion order observable, including construction
// failure and obtaining the source iterator after all bounds are converted.
test("islice converts start, stop and step in CPython order", () => {
  const source = __dirname + "/../../test/itertools_islice_order_cases.py";
  const want = execFileSync("python3", [source], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", source], { encoding: "utf8" });
  assert.equal(got, want);
});
