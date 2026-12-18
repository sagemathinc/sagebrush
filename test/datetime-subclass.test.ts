import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// datetime's own fields and conversions whatever a subclass overrides, as CPython's C _datetime (lib/_pydatetime.py,
// each change marked "Sagebrush: as C _datetime"). test/datetime_subclass_cases.py; its .out is CPython 3.14.10's stdout.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/datetime_subclass_cases.py");
const OUT = join(ROOT, "test/datetime_subclass_cases.out");

test("datetime subclasses keep datetime's own fields and conversions, as CPython 3.14.10", () => {
  assert.equal(execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

test("datetime_subclass_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }), readFileSync(OUT, "utf8"));
});

// (naive fromtimestamp() finds the fold on plain datetimes: a subclass whose __eq__ declines still gets fold 1 at the
// repeated hour, as CPython; TZ given here, so the row is the same on any host)
test("naive fromtimestamp() of a subclass finds the fold without the subclass's own __eq__ (TZ=America/New_York)", () => {
  const src = "from datetime import datetime\nclass D(datetime):\n    def __eq__(self, o):\n        return False\n    __hash__ = datetime.__hash__\nr = D.fromtimestamp(1730615400.25)\nprint(type(r).__name__, r.isoformat(), r.fold)";
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", env: { ...process.env, TZ: "America/New_York" } }).trim();
  assert.equal(out, "D 2024-11-03T01:30:00.250000 1");
});

// (naive fromtimestamp() calls the subclass once: its fold probes are plain datetimes, as CPython's)
test("naive fromtimestamp() constructs the subclass once (TZ=America/New_York)", () => {
  const src = "from datetime import datetime\nclass C(datetime):\n    calls = 0\n    def __new__(cls, *a, **k):\n        C.calls += 1\n        return super().__new__(cls, *a, **k)\nfor ts in (1730615400, 1730615400.25, 1730611800, 0):\n    C.calls = 0\n    r = C.fromtimestamp(ts)\n    print(r.isoformat(), r.fold, C.calls)";
  const out = execFileSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", env: { ...process.env, TZ: "America/New_York" } }).trim();
  assert.equal(out, "2024-11-03T01:30:00 1 1\n2024-11-03T01:30:00.250000 1 1\n2024-11-03T01:30:00 0 1\n1969-12-31T19:00:00 0 1");
});
