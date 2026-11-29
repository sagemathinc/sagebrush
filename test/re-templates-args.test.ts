import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// re's replacement templates and integer arguments as CPython's: templates parsed before the scan, octal
// escapes, IGNORECASE classes with a trailing hyphen, __index__ arguments (test/re_templates_args_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("re templates, case-folded classes and integer arguments are CPython's", () => {
  const name = "re_templates_args_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
