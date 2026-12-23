import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparse } from "../src/sagepre";

// The documented deviations from Sage (design/sage-deviations.md), pinned with both texts: a change to any of these
// lines is a change to that list.

test("a literal after a comment inside an f-string field is preparsed (Sage 10.10 leaves it, which is invalid Python)", () => {
  const src = "f'''{1.5 # := comment\n + 2r}'''";
  const sage = "f'''{RealNumber('1.5') # := comment\n + 2r}'''"; // Sage 10.10's preparse(src)
  const sagebrush = "f'''{RealNumber('1.5') # := comment\n + 2}'''";
  assert.equal(preparse(src), sagebrush);
  assert.notEqual(preparse(src), sage);
});

test("the parent of an empty sum is Integer Ring (Sage 10.10: Python's int, a type apart from Integer)", () => {
  const file = join(mkdtempSync(join(tmpdir(), "sb-dev-")), "t.sage");
  writeFileSync(file, "print(parent(sum([])), sum([]) == 0, sum([]) in ZZ, parent(sum([])/2))\n");
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "Integer Ring True True Rational Field\n"); // Sage 10.10: <class 'int'> True True Rational Field
});
