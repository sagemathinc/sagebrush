import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// test/csv_operator_cases.py, compared with CPython line for line.
const TEST = __dirname + "/../../test/";
test("csv's writer and operator's functions are CPython 3.14's: rows, numbers, attrgetter, iconcat, += on lists and bytearrays", () => {
  const name = "csv_operator_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

test("_operator imported before operator: its functions and getter classes, as CPython's", () => {
  for (const name of ["operator_import_order_cases.py", "operator_star_import_cases.py"]) {
    const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
    const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
    assert.equal(got, want, name);
  }
});
