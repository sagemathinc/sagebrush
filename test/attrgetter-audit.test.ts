import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const cases = __dirname + "/../../test/attrgetter_audit_cases";

// B1030's attribute-lookup reproductions and controls, recorded with CPython 3.14.6 and replayed on 3.14.10.
test("B1030 attrgetter paths, __weakref__, AttributeError's name and obj, attrgetter not subclassable, super and GenericAlias attributes by a str subclass name, found by its hash and equality whatever the key's spelling", () => {
  const want = readFileSync(cases + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", cases + ".py"], { encoding: "utf8", timeout: 30_000 }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i]);
});
