"""GF(2) elimination in Sage mode against the general GF(p) JSON path."""
import random
import sys
import _sage_ffmat as fm
import _sage_ffmat_bin as fb
import sagebrush._engine as engine

F = GF(2)
g = random.Random(56227)
probe = [fb._gf2_head(b"gf2_reduce", 1), fb._mat_head(1, 1), bytes(8),
         (20).to_bytes(4, "little") + b"U641" + (1).to_bytes(8, "little") + bytes(8)]
reply = engine.call_bin(probe)
if reply is None or reply[0][:8] == b"SBW1er\x03\x00":
    print("older engine")
    sys.exit(0)
assert reply[0][:6] == b"SBW1ok"


def outcome(f):
    try:
        x = f()
        if isinstance(x, fm.FFMatrix):
            if fm._ECH_BIN_ENABLED and x.nrows() and x.ncols():
                assert isinstance(x._w, fm._BitRows) and x._rows_ is None
            return x.dimensions(), x.get_subdivisions(), x.is_immutable(), x.list()
        return x
    except (ArithmeticError, ValueError) as e:
        return type(e).__name__, str(e)


def compare(a, ref, r, c, state):
    # Consistent matrix and vector sides, also for deficient systems.
    b = matrix(F, [[row[0], row[-1]] for row in ref._rows])
    d = matrix(F, [ref._rows[0], ref._rows[-1]])
    v = vector(F, [row[0] for row in ref._rows])
    w = vector(F, ref._rows[0])
    ops = [lambda x: x.rank(), lambda x: x.pivots(), lambda x: x.echelon_form(), lambda x: x.rref(),
           lambda x: x.det(), lambda x: x.inverse(), lambda x: x.solve_right(b), lambda x: x.solve_left(d),
           lambda x: x.solve_right(v), lambda x: x.solve_left(w), lambda x: x.right_kernel_matrix(),
           lambda x: x.right_kernel().basis_matrix(), lambda x: x.left_kernel().basis_matrix()]
    for i, op in enumerate(ops):
        got = outcome(lambda: op(a))
        fm._ECH_BIN_ENABLED = False
        try:
            want = outcome(lambda: op(ref))
        finally:
            fm._ECH_BIN_ENABLED = True
        assert got == want, (r, c, state, i)
    # (after a write the rows of elements are out: nothing packed is kept)
    assert (a._bits is not None) == (state == 0)


for low in (2, 64):
    for trial in range(20):
        r = g.randrange(low, low + 16)
        c = r if trial % 2 == 0 else g.randrange(low, low + 16)
        data = [[g.randrange(2) for j in range(c)] for i in range(r)]
        if trial % 4 == 0:
            for i in range(r):
                data[i][:i + 1] = [0] * i + [1]
        elif trial % 4 == 2:
            data[-1] = data[0][:]
        a, ref = matrix(F, data), matrix(F, data)
        for x in (a, ref):
            x.subdivide([1], [1])
        for state in range(3):
            if state:
                for x in (a, ref):
                    if state == 1:
                        x[0, 0] += 1
                    else:
                        x.swap_rows(0, r - 1)
                assert a._bits is None
            compare(a, ref, r, c, state)

a = matrix(F, [[0, 1, 1], [1, 1, 0], [0, 0, 0]])
a.set_immutable()
assert a.pivots() == (0, 1) and a.rank() == 2 and a.det() == 0
assert a.rref().list() == [1, 0, 1, 0, 1, 1, 0, 0, 0]
assert a.right_kernel().basis_matrix().list() == [1, 1, 1]
assert a.left_kernel().basis_matrix().list() == [0, 0, 1]
assert a.is_immutable() and not a.rref().is_immutable()
assert outcome(a.inverse) == ("ZeroDivisionError", "Matrix does not have full rank.")
assert outcome(lambda: a.solve_right(vector(F, [0, 0, 1]))) == ("ValueError", "matrix equation has no solutions")
assert outcome(lambda: a.solve_left(matrix(F, [[1, 0, 0]]))) == ("ValueError", "matrix equation has no solutions")
for r, c in [(0, 0), (0, 65), (65, 0)]:
    z = matrix(F, r, c)
    assert z.rank() == 0 and z.pivots() == () and z.rref().dimensions() == (r, c)
    assert z.right_kernel().dimension() == c and z.left_kernel().dimension() == r
# No columns: only the zero right-hand side has a solution, the empty one.
none = ("ValueError", "matrix equation has no solutions")
for r in (1, 3, 65):
    z = matrix(F, r, 0)
    assert list(z.solve_right(vector(F, [0] * r))) == []
    assert z.solve_right(matrix(F, r, 2)).dimensions() == (0, 2)
    assert list(z.transpose().solve_left(vector(F, [0] * r))) == []
    assert z.transpose().solve_left(matrix(F, 2, r)).dimensions() == (2, 0)
    assert outcome(lambda: z.solve_right(vector(F, [1] + [0] * (r - 1)))) == none
    assert outcome(lambda: z.solve_right(matrix(F, r, 2, [1] + [0] * (2 * r - 1)))) == none
    assert outcome(lambda: z.transpose().solve_left(vector(F, [1] + [0] * (r - 1)))) == none
print("ok 40 shapes, 120 states")
