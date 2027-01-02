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
  assert.equal(lines.length, 19);
  for (const line of lines) assert.match(line, / True$/);
});

// Each mutant undoes one fix. The rows named must change.
const mutants: [string, string][] = [
  ["negate dok_array", "A._Sparse.__neg__ = lambda a: a.tocsr()._scale(-1)"],
  ["complex quotient lil_array", "A._Sparse.__truediv__ = lambda a, b: a.tocsr()._divide(b)"],
  ["adjoint lil_array", "O.MatrixLinearOperator._rmatmat = lambda op, x: op.A.tocsr().conj().T @ x"],
  ["operator product csc_array csr_matrix", "old = A._Sparse._product; A._Sparse._product = lambda a, b: old(type(b)(a), b)"],
  ["dense * a dia_array", "A._Sparse._dia_dense = lambda a, b: a._multiply_dense(b)"],
  ["dense @ a bsr", "A._Blocks.transpose = lambda a: A._unsupported('BSR transpose')"],
  ["rank +", "A._Sparse.__add__ = A._Sparse.__radd__ = lambda a, b: a.toarray() + b"],
  ["operator left matrix", "O.LinearOperator.__rmatmul__ = lambda op, x: (op.T @ x.T).T"],
  ["== 0-d csr_array", "A._Sparse.__eq__ = lambda a, b: a.toarray() == b"],
  ["a / sparse csr_array", "A._Sparse._divide = lambda a, b: a.multiply(np.reciprocal(b.toarray().astype(float)))"],
  ["dense - uint8 csr_array", "A._Sparse.__rsub__ = lambda a, b: (-a) + b"],
  ["dense - int8 csr_array", "A._Sparse.__rsub__ = lambda a, b: (-a) + b"],
  ["casting csr_array", "old = A._Sparse.astype; A._Sparse.astype = lambda a, t, casting='', copy=True: old(a, t, copy=copy)"],
  ["sum out csr_array(1, 2)", "A._Sparse._deliver = lambda a, v, out: out.__setitem__(..., v)"],
  ["mean integer csr_array", "A._Sparse.mean = lambda a, dtype=None: a.astype(float)._scale(1 / 4).astype('int64').sum()"],
  ["empty (0, 3) (0, 3) multiply", "np.multiply = lambda a, b: (_ for _ in ()).throw(IndexError('empty'))"],
  ["repeated + dense", "A._Numeric.has_canonical_format = property(lambda a: True)"],
  ["repeated + sparse", "A._Compressed.has_canonical_format = property(lambda a: True)"],
  ["repeated uint8", "old = A._Sparse.sum; A._Sparse.sum = lambda a, axis=None, dtype=None: old(a, axis=axis).astype('uint8')"],
  ["hidden entries", "A._Sparse.resize = lambda a, shape: setattr(a, '_shape', shape)"],
  ["explicit zeros", "old = A._Sparse._counts; A._Sparse._counts = lambda a, axis, nonzero: old(a, axis, False)"],
  ["times dense dia_array", "old = A._Sparse._dia_dense; A._Sparse._dia_dense = lambda a, b: old(a, b.T)"],
  ["nan maximum csr_array", "A._larger = np.maximum"],
  ["< 0-d csc_array", "np.isnan = lambda v: True"],
  ["0 - a csr_array", "A._Sparse.__neg__ = lambda a: a.copy()"],
  ["round csr_array", "A._Sparse.__round__ = lambda a, n: a._unary(np.around)"],
  ["own conj csr_array", "A._Sparse.conj = lambda a: a"],
  ["operator / 4", "O.LinearOperator.__truediv__ = lambda op, v: op * v"],
  ["operator T", "O._TransposedLinearOperator._matmat = lambda op, x: op.op.rmatmat(x)"],
  ["unsorted slice", "A._new = (lambda g: lambda fmt, *a, **k: g(fmt, *a, **{**k, 'raw': False}))(A._new)"],
  ["dok large", "A._Dictionary.__add__ = lambda a, b: A._unsupported('sum')"],
  ["dok astype int8 128", "A._Sparse.astype = lambda a, t: A._new('dok', False, a.shape, 'int64', a._entries())"],
  ["lil row list", "old = A._Sparse.__getitem__; A._Sparse.__getitem__ = lambda a, k: old(a.tocsr(), k)"],
  ["setdiag [1.5] (0, 2)", "A._Sparse._replace_diagonal = lambda a, *args: None"],
  ["index dtype", "A._width = lambda t: 0"],
  ["dia product", "A._Sparse._dia_triples = A._Sparse._triples"],
  ["numpy csr_array", "np.transpose = lambda a: np.asarray(a).T"],
  ["cancelling mean csr_array", "A._Sparse.mean = lambda a, axis=None, dtype=None: a.astype(float)._scale(1 / 3).sum(axis=axis)"],
  ["complex (1+nanj) < dense", "A._Sparse.__lt__ = lambda a, b: ~(a.toarray() >= b)"],
  ["complex (1+nanj) <= dense", "A._Sparse.__le__ = lambda a, b: ~(a.toarray() > b)"],
  ["setdiag wide lil_array", "old = A._Sparse.__setitem__; A._Sparse.__setitem__ = lambda a, k, v: old(a, k, v.item())"],
  ["setdiag 300 lil_array", "old = A._Sparse.__setitem__; A._Sparse.__setitem__ = lambda a, k, v: old(a, k, v.astype('int8'))"],
  ["int8 sum into float (1,) csr_array", "old = A._Sparse.sum; A._Sparse.sum = lambda a, axis=None, dtype=None, out=None: old(a, axis=axis, out=out)"],
  ["mean into (2,) csr_array axis=1", "old = A._Sparse.mean; A._Sparse.mean = lambda a, axis=None, out=None: (old(a, axis=axis, out=out), out)[1]"],
  ["csr_array complex64 / sparse 1e-50", "old = A._Sparse.__truediv__; A._Sparse.__truediv__ = lambda a, b: old(a.astype('complex128'), b)"],
  ["transpose (3, 0) coo_array", "old = A._Sparse.transpose; A._Sparse.transpose = lambda a, axes=None: old(a)"],
  ["a + m dok_array", "old = A._Sparse.__add__; A._Dictionary.__add__ = lambda a, b: np.asarray(old(a, b))"],
  ["boolean operator", "O.LinearOperator.rdot = lambda op, x: (op.T @ x) > 0"],
  ["scaled operator float32", "O._ScaledLinearOperator._rmatvec = lambda op, x: op.args[0].rmatvec(x) * np.float64(op.args[1])"],
  ["0-d divisor int8", "O._is_scalar = np.isscalar"],
  ["0-d dot int8", "O.LinearOperator.dot = lambda op, x: op @ x"],
];

test("undoing a fix changes its row", async () => {
  const source = readFileSync(rows + ".py", "utf8");
  const [head, body] = source.split("\n# Larger operands")[0].split("\n# Format of a negation");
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
  // (four at a time: each is a process of a few hundred MB, and all 51 at once filled a 16 GB runner, which stalled the
  // test files running beside this one)
  const waiting = [...mutants];
  const check = async ([name, change]: [string, string]) => {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, "-c", code, name, change], { encoding: "utf8" });
    const expected = want.find(line => line.startsWith(name + " "));
    assert.ok(expected, name);
    assert.ok(stdout.startsWith(name + " "), name + ": " + stdout);
    assert.notEqual(stdout.trimEnd(), expected, "survived: " + name);
  };
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let m; (m = waiting.shift()) !== undefined; ) await check(m);
  }));
});

test("np.shape, np.ndim and np.transpose ask foreign objects, and answer scalars and sequences themselves", () => {
  const got = run("-c", `
import numpy as np
class Frame:
    # (NumPy always passes axes)
    shape, ndim = (2, 3), 2
    def transpose(self, *args):
        return args
class Odd:
    transpose = None
print(np.transpose(Frame()), np.transpose(Frame(), (1, 0)), np.shape(Frame()), np.ndim(Frame()), np.transpose(Odd()).shape)
print([(np.shape(x), np.ndim(x)) for x in (3, 2.5, 1j, True, None, "ab", [[1, 2]], (1, 2), range(3), np.float64(1), np.ones((2, 1)))])
print(np.transpose([[1, 2]]).tolist(), np.transpose(np.ones((2, 3)), (1, 0)).shape)
`);
  assert.equal(got, "(None,) ((1, 0),) (2, 3) 2 ()\n"
    + "[((), 0), ((), 0), ((), 0), ((), 0), ((), 0), ((), 0), ((1, 2), 2), ((2,), 1), ((3,), 1), ((), 0), ((2, 1), 2)]\n"
    + "[[1], [2]] (3, 2)\n");
});
