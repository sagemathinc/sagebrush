"""The measured peak of a joined function against what it reserved, on the host's Python (python3 -I memory.py)."""
import array
import gc
import operator
import sys
import tracemalloc
import types
from pathlib import Path

# (after the host's own library: some modules of lib/ run on the engine only)
import decimal, fractions, random  # noqa: E401, F401
sys.path.append(str(Path(__file__).resolve().parents[2] / "lib"))
import _memguard  # noqa: E402, F401
from _rill import adapt, base, mem, values as V  # noqa: E402
from _rill.packed import from_list  # noqa: E402
from _rill.values import Lang, sym  # noqa: E402



class _Array:
    """What the parts ask of the engine's arrays, rows of doubles: the host's Python doesn't have them."""

    def __init__(self, flat, shape):
        self.flat, self.shape = flat, shape

    def reshape(self, *shape):
        return _Array(self.flat, shape[0] if isinstance(shape[0], tuple) else shape)

    def tolist(self):
        if len(self.shape) == 1:
            return list(self.flat)
        n = self.shape[1]
        return [list(self.flat[i * n:(i + 1) * n]) for i in range(self.shape[0])]


def _matmul(a, b):
    n, k = a.shape[0], b.shape[1]
    columns = [b.flat[j::k] for j in range(k)]
    rows = [a.flat[i * a.shape[1]:(i + 1) * a.shape[1]] for i in range(n)]
    return _Array(array.array("d", [sum(map(operator.mul, r, c)) for r in rows for c in columns]), (n, k))


def _lu_factors(a):
    """PA = LU by rows, the largest of a column first: (L below U, the rows' order)."""
    n, flat = a.shape[0], array.array("d", a.flat)
    order = list(range(n))
    for k in range(n):
        p = max(range(k, n), key=lambda i: abs(flat[i * n + k]))
        if p != k:
            flat[k * n:k * n + n], flat[p * n:p * n + n] = flat[p * n:p * n + n], flat[k * n:k * n + n]
            order[k], order[p] = order[p], order[k]
        for i in range(k + 1, n):
            f = flat[i * n + k] = flat[i * n + k] / flat[k * n + k]
            for j in range(k + 1, n):
                flat[i * n + j] -= f * flat[k * n + j]
    return _Array(flat, (n, n)), _Array(order, (n,))


sys.modules["_numpy"] = types.SimpleNamespace(
    frombuffer=lambda data, kind: _Array(array.array("d", data), (len(data) // 8,)), matmul=_matmul)
sys.modules["_nplinalg"] = types.SimpleNamespace(lu_factors=_lu_factors)

SMALL = 60000       # a call's own frames and small objects, whatever its size
_peak, _enter = [0], mem.Reservation.__enter__
worst = [0.0, ""]
seen = [0]          # the measured peak of the last call


def _spy(self):
    r = _enter(self)
    _peak[0] = max(_peak[0], mem.open_bytes())
    return r


mem.Reservation.__enter__ = _spy


class Session:
    frame, options, builtins, part_view = None, {"scipen": 0}, base.BUILTINS, None

    def warn(self, *_):
        pass


# (the helpers of adapt.py that take the running call's session)
adapt._RUNNING.append((adapt.view(Session()), Lang(sym("f"), [])))


def measure(label, function, args):
    """Runs function(args) twice, the second time measured: its peak must stay within the reservation, which is
    returned."""
    call = Lang(sym("f"), [])
    for again in (False, True):
        if again:
            gc.collect()
            _peak[0] = 0
            tracemalloc.start()
        function(Session(), call, args)
    got = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    if "-v" in sys.argv:
        print("%-44s measured %11d reserved %11d" % (label, got, _peak[0]))
    else:
        assert got <= _peak[0] + SMALL, (label, got, _peak[0])
    assert mem.open_bytes() == 0, label
    seen[0] = got
    worst[:] = max(worst, [got / (_peak[0] + SMALL), label])
    return _peak[0]


def doubles(make, n, **attrs):
    return V.RVector("double", [make() for _ in range(n)], attrs or None)


class Late(adapt.Promise):
    """An argument that the function reads itself; its value is there already."""
    __slots__ = ("known",)

    def __init__(self, known):
        self.inner, self.sess, self.known = None, None, known

    def value(self):
        return self.known


def packed(v):
    """v as Rill keeps a long vector that it made itself."""
    return V.RVector(v.type, from_list(v.type, v.data), v.attrs)


def done():
    print("within the reservation; the nearest %.2f, %s" % tuple(worst))
