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

test("a polynomial over GF(p) times a matrix or a vector over QQ[x, y] is refused (Sage 10.10 reduces the rationals mod p)", () => {
  // [the row, Sage 10.10's answer]
  const rows: [string, string][] = [
    ["u*M", "[-2*x^2      x]"],
    ["M*u", "[-2*x^2      x]"],
    ["(1/u)*M", "[ -2 1/x]"],
    ["u*v", "(-2*x^2, x)"],
    ["v*u", "(-2*x^2, x)"],
    // Sage refuses these two itself
    ["matrix([[u, 1]]) + M", "TypeError"],
    ["matrix([[u]])*M", "TypeError"],
  ];
  const file = join(mkdtempSync(join(tmpdir(), "sb-dev-")), "t.sage");
  writeFileSync(file, `u = GF(5)['x,y'].gen(0); p = QQ['x,y'].gen(0); M = matrix([[p/2, 1]]); v = vector([p/2, 1])
for s in ${JSON.stringify(rows.map((r) => r[0]))}:
    try: print(eval(s))
    except Exception as e: print(type(e).__name__)
`);
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split("\n"), rows.map(() => "TypeError"));
});
