import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// type(name, bases, dict) with keys of a str subclass (an enum's members, keys with their own __eq__ or __hash__), and
// the classmethods of a metaclass, compared with CPython 3.14 (test/type_keys_cases.py)
const TEST = __dirname + "/../../test/";
test("a class made from a dict keeps its keys, and a metaclass's classmethods get the metaclass, as CPython's", () => {
  const name = "type_keys_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 50);
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});
