import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

const cli = __dirname + "/../src/cli.js";
const dir = __dirname + "/../../test/";
const rows = dir + "scipy_sparse_backlog";
const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const want = readFileSync(rows + ".out", "utf8").trimEnd().split("\n");

test("sparse operators: class, format, dtype, shape, stored entries and errors of SciPy 1.18.1", () => {
  const got = run(rows + ".py").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  want.forEach((line, i) => assert.equal(got[i], line));
});

test("right answers SciPy 1.18.1 loses are kept, each checked independently", () => {
  const lines = run(dir + "scipy_sparse_right.py").trimEnd().split("\n");
  assert.equal(lines.length, 18);
  for (const line of lines) assert.match(line, / True$/);
});

// Each mutant undoes one fix. The rows named must change.
const mutants: [string, string][] = [
  ["negate dok_array", "A._Sparse.__neg__ = lambda a: a.tocsr()._scale(-1)"],
  ["complex quotient lil_array", "A._Sparse.__truediv__ = lambda a, b: a.tocsr()._divide(b)"],
  ["adjoint lil_array", "O.MatrixLinearOperator._rmatmat = lambda op, x: op.A.tocsr().conj().T @ x"],
  ["operator product csc_array csr_matrix", "f = A._Sparse._product; A._Sparse._product = lambda a, b: f(type(b)(a), b)"],
  ["dense * a dia_array", "A._Sparse._dia_dense = lambda a, b: a._multiply_dense(b)"],
  ["dense @ a bsr", "A._Blocks.transpose = lambda a: A._unsupported('BSR transpose')"],
  ["rank +", "A._Sparse.__add__ = A._Sparse.__radd__ = lambda a, b: a.toarray() + b"],
  ["operator left matrix", "O.LinearOperator.__rmatmul__ = lambda op, x: (op.T @ x.T).T"],
  ["== 0-d csr_array", "A._Sparse.__eq__ = lambda a, b: a.toarray() == b"],
  ["a / sparse csr_array", "A._Sparse._binopt = lambda a, b, op: a.copy()"],
  ["dense - uint8 csr_array", "A._Sparse.__rsub__ = lambda a, b: (-a) + b"],
  ["dense - int8 csr_array", "A._Sparse.__rsub__ = lambda a, b: (-a) + b"],
  ["casting csr_array", "f = A._Sparse.astype; A._Sparse.astype = lambda a, t, casting='', copy=True: f(a, t, copy=copy)"],
  ["sum out csr_array(1, 2)", "A._Sparse._deliver = lambda a, v, out: out.__setitem__(..., v)"],
  ["mean integer csr_array", "A._Sparse.mean = lambda a, dtype=None: a.astype(float)._scale(1 / 4).astype('int64').sum()"],
  ["unsorted sum csr_array", "f = A._group; A._group = lambda a, b, n, v: f(a, b, n, 0)"],
  ["dia product", "A._Sparse._dia_triples = A._Sparse._triples"],
  ["numpy csr_array", "np.transpose = lambda a: np.asarray(a).T"],
];

test("undoing a fix changes its row", async () => {
  const source = readFileSync(rows + ".py", "utf8");
  const [head, body] = source.split("\n# Format of a negation");
  const select = `
import scipy.sparse._arrays as A, scipy.sparse.linalg._operator as O
chosen, change = sys.argv[1:]
exec(change)
original = row


def row(name, run):
    if name == chosen:
        original(name, run)
`;
  const code = head + select + "\n# Format of a negation" + body;
  await Promise.all(mutants.map(async ([name, change]) => {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, "-c", code, name, change], { encoding: "utf8" });
    const expected = want.find(line => line.startsWith(name + " "));
    assert.ok(expected, name);
    assert.ok(stdout.startsWith(name + " "), name + ": " + stdout);
    assert.notEqual(stdout.trimEnd(), expected, "survived: " + name);
  }));
});
