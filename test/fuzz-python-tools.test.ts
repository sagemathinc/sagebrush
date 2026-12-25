import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// The Python differential fuzzer's tools (fuzz/python/): the gate's regressions (HELD reads never count, a run cut
// short loses its later reads, files and exit status), the nightly's differences, shrink.py's classes and pin.py's
// re-pin that keeps every pinned seed. test/fuzz_python_tools_cases.py holds the cases, as assertions.
test("the fuzzer's gate, nightly, shrink and pin compare as fuzz/python/compare.py does", () => {
  const r = spawnSync("python3", ["-I", join(__dirname, "../../test/fuzz_python_tools_cases.py")], { encoding: "utf8", timeout: 120_000 });
  assert.equal(r.error, undefined);
  assert.equal(r.stderr, "");
  assert.equal(r.stdout, "ok\n");
  assert.equal(r.status, 0);
});
