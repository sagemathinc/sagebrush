// Sage mode block_matrix checks every matrix block against its block row's
// height and its block column's width (#5114): before, only the first matrix
// in each row and column was read, so a mismatched block was cut short,
// padded, or failed with an unrelated error.  The messages are Sage 10.10's
// (the issue's table): "incompatible submatrix heights" / "... widths".
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(__dirname, "..", "src", "cli.js");
const dir = mkdtempSync(join(tmpdir(), "sb-blockm-"));

function sage(lines: string[]) {
  const f = join(dir, "t" + Math.random().toString(36).slice(2) + ".sage");
  writeFileSync(f, [
    "def T(s):",
    "    try: print(eval(s))",
    "    except Exception as e: print(type(e).__name__, e)",
    ...lines.map((s) => "T(" + JSON.stringify(s) + ")"),
  ].join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--sage", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd().split("\n");
}

test("block_matrix: a block whose width differs from its column's is refused, even with zero rows", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 0, 1)], [matrix(ZZ, 0, 2)]], subdivide=False).dimensions()",
    "block_matrix([[matrix(ZZ, 0, 1)], [matrix(ZZ, 0, 2)]]).dimensions()",
    "block_matrix([[matrix(ZZ, 1, 1)], [matrix(ZZ, 1, 2)]], subdivide=False)",
    "block_matrix([[matrix(QQ, 2, 2), 0], [matrix(QQ, 1, 3), 0]])",
    "block_matrix(2, 2, [matrix(ZZ, 1, 1), matrix(ZZ, 1, 2), matrix(ZZ, 1, 1), matrix(ZZ, 1, 1)])",
  ]), Array(5).fill("ValueError incompatible submatrix widths"));
});

test("block_matrix: a block whose height differs from its row's is refused, even with zero columns", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 1, 1), matrix(ZZ, 2, 1)]], subdivide=False).dimensions()",
    "block_matrix([[matrix(ZZ, 1, 0), matrix(ZZ, 2, 0)]], subdivide=False).dimensions()",
    "block_matrix([[matrix(QQ, 1, 0), matrix(QQ, 2, 0)]]).dimensions()",
    "block_matrix(2, [matrix(ZZ, 1, 1), matrix(ZZ, 1, 1), matrix(ZZ, 1, 1), matrix(ZZ, 2, 1)])",
  ]), Array(4).fill("ValueError incompatible submatrix heights"));
});

test("block_matrix: blocks that agree still build, empty ones and scalars included", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 0, 2), matrix(ZZ, 0, 1)]]).dimensions()",
    "block_matrix([[matrix(ZZ, 0, 2)], [matrix(ZZ, 0, 2)]], subdivide=False).dimensions()",
    "block_matrix([[matrix(ZZ, 2, 0), matrix(ZZ, 2, 1)], [matrix(ZZ, 1, 0), matrix(ZZ, 1, 1)]]).dimensions()",
    "block_matrix([[matrix(QQ, 2, 2, [1, 2, 3, 4]), 0], [0, matrix(QQ, 1, 1, [5])]]).list()",
    "block_matrix([[matrix(QQ, 2, 2, [0, 1, 1, 0]), 1], [1, matrix(QQ, 2, 2, [0, 1, 1, 0])]]).list()",
  ]), [
    "(0, 3)",
    "(0, 2)",
    "(3, 1)",
    "[1, 2, 0, 3, 4, 0, 0, 0, 5]",
    "[0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0]",
  ]);
});

test("block_matrix of no blocks is 0 x 0, with or without subdivide", () => {
  assert.deepEqual(sage([
    "block_matrix([], subdivide=False).dimensions()",
    "block_matrix([]).dimensions()",
  ]), ["(0, 0)", "(0, 0)"]);
});

test("block_matrix without subdivide: columns need not line up, only the block rows' total widths (#10428 review)", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 1, 1, [1]), matrix(ZZ, 1, 2, [2, 3])], [matrix(ZZ, 1, 2, [2, 3]), matrix(ZZ, 1, 1, [1])]], subdivide=False).list()",
    "block_matrix([[matrix(ZZ, 1, 1, [1]), matrix(ZZ, 1, 2, [2, 3])], [matrix(ZZ, 1, 2, [2, 3]), matrix(ZZ, 1, 1, [1])]])",
  ]), [
    "[1, 2, 3, 2, 3, 1]",
    "ValueError incompatible submatrix widths",
  ]);
});

test("block_matrix: a block wrong both ways is a width with subdivide, a height without (#10428 review)", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 1, 1), matrix(ZZ, 1, 1)], [matrix(ZZ, 1, 1), matrix(ZZ, 2, 2)]])",
    "block_matrix([[matrix(ZZ, 1, 1), matrix(ZZ, 1, 1)], [matrix(ZZ, 1, 2), matrix(ZZ, 2, 1)]], subdivide=False)",
  ]), [
    "ValueError incompatible submatrix widths",
    "ValueError incompatible submatrix heights",
  ]);
});

test("block_diagonal_matrix: a zero-height block keeps its width, first or last (#10428 review)", () => {
  assert.deepEqual(sage([
    "block_diagonal_matrix(matrix(ZZ, 1, 2, [1, 2]), matrix(ZZ, 0, 1)).list()",
    "block_diagonal_matrix(matrix(ZZ, 1, 2, [1, 2]), matrix(ZZ, 0, 1)).dimensions()",
    "block_diagonal_matrix(matrix(ZZ, 0, 2), matrix(ZZ, 1, 1, [3])).list()",
  ]), [
    "[1, 2, 0]",
    "(1, 3)",
    "[0, 0, 3]",
  ]);
});

test("block_matrix without subdivide: a scalar in a zero-height block row fills the row (#10428 review, round 2)", () => {
  assert.deepEqual(sage([
    "block_matrix([[matrix(ZZ, 1, 1, [1]), matrix(ZZ, 1, 1, [2]), matrix(ZZ, 1, 1, [3])], [matrix(ZZ, 0, 1), 0]], subdivide=False).list()",
    "block_matrix([[matrix(ZZ, 1, 1, [1]), matrix(ZZ, 1, 1, [2]), matrix(ZZ, 1, 1, [3])], [matrix(ZZ, 0, 1), 0]], subdivide=False).dimensions()",
    "block_matrix([[matrix(ZZ, 1, 2, [1, 2]), matrix(ZZ, 1, 1, [3])], [matrix(ZZ, 0, 1), 0]], subdivide=False).list()",
  ]), [
    "[1, 2, 3]",
    "(1, 3)",
    "[1, 2, 3]",
  ]);
});
