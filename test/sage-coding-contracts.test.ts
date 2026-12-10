import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Coding-theory input contracts in the WebAssembly engine, where they differ
// from CPython's (#3720): a NumPy integer subclasses int there, and ZZ's
// elements are ints.  The answers are Sage 10.10's (black-box runs); the
// CPython side is engine/py/test_audit.py's "#3720" block.
const CLI = __dirname + "/../src/cli.js";

function sage(code: string): { out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, "--sage", "-c", code], { encoding: "utf8", timeout: 120_000 });
  return { out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

const SETUP = [
  "F = GF(5); pts = [F(i) for i in [1, 2, 3, 4]]",
  "E = codes.GeneralizedReedSolomonCode(pts, 2, pts).encoder('EvaluationPolynomial')",
  "D = codes.decoders.LinearCodeSyndromeDecoder; C = LinearCode(matrix(GF(2), [[1, 1, 1]]))",
  "def t(f):",
  "    try:",
  "        r = f(); print(repr(r), type(r).__name__)",
  "    except Exception as e:",
  "        print(type(e).__name__)",
].join("\n");

test("syndrome decoder: a NumPy integer bound is refused, True is returned as given", () => {
  const r = sage(SETUP + "\nimport numpy\nfor w in (numpy.int64(1), numpy.int32(1), numpy.uint64(1), True, -1):\n    t(lambda: D(C, maximum_error_weight=w).decoding_radius())");
  assert.equal(r.out, "ValueError\nValueError\nValueError\nTrue bool\n-1 int", r.err);
});

test("GRS evaluation-polynomial encoder: constants, series and multivariate messages as Sage", () => {
  const r = sage(SETUP + "\nfor m in (3, GF(5)(3), PowerSeriesRing(F, 'x').gen().add_bigoh(3), PolynomialRing(F, 2, 'x,y').gen(0) + 1, PolynomialRing(F, 1, 'x').gen() + 1, PowerSeriesRing(F, 'x').gen()):\n    t(lambda: E.encode(m))");
  assert.equal(r.out, "NotImplementedError\nAttributeError\nValueError\nTypeError\n(2, 1, 2, 0) FFVector\n(1, 4, 4, 1) FFVector", r.err);
});
