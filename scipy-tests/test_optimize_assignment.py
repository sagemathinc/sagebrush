"""Compare both index arrays with SciPy 1.18.1, including its choices on ties."""
import warnings
from array import array
from collections import deque
import numpy as np
from scipy.optimize import linear_sum_assignment as assign


def show(name, *args, **kwargs):
    try:
        result = assign(*args, **kwargs)
        print(name, type(result).__name__, [(a.dtype.name, a.shape, a.tolist()) for a in result])
    except Exception as e:
        print(name, type(e).__name__, str(e))


# The docstring example, including indexing the costs with the result.
cost = np.array([[4, 1, 3], [2, 0, 5], [3, 2, 2]])
row_ind, col_ind = assign(cost)
print("example", col_ind, cost[row_ind, col_ind].sum())

wide = np.array([[5, 1, 7, 4], [2, 3, 0, 8]], dtype=np.float32)
show("wide", wide)
show("wide max", cost_matrix=wide, maximize=True)
show("tall", wide.T)
show("tall max", wide.T, True)
show("tall reordered", [[1, 8], [2, 1], [7, 4]], maximize=True)
show("strided", wide[:, ::-1])
show("unsigned max", np.array([[0, 3], [1, 2]], dtype=np.uint8), maximize=True)
show("negative", [[-1, -4], [-8, 0], [-3, -9]])
show("bool", np.array([[True, False], [False, True]]))
show("truthy", [[1, 3]], "False")
show("float64 rounding", [[2**53 + 1, 2**53]])
print("unchanged", wide.tolist())

# All equal, a free column tied with an occupied one, and ties after
# several relaxations and removals from the remaining columns.
show("constant", np.ones((4, 4)))
show("free", [[0, 1, 1], [0, 1, 1]])
show("swap removal", [[1, 1, 0], [1, 1, 0]])
show("dual update", [[0, 1, 1], [0, 1, 1], [0, 0, 1]])
show("rounding order", [[-0.4, 0.4, 0.5], [0.4, -0.3, -0.5], [-0.4, -0.3, -0.5]])
ties = np.array([[1, 0, 0, 1], [0, 1, 0, 1], [0, 0, 1, 1], [0, 0, 1, 1]])
show("ties", ties)
show("ties max", ties, maximize=True)
show("ties tall", ties[:, :3])
show("ties wide", ties[:3])

for shape in [(0, 0), (0, 4), (3, 0)]:
    show("empty", np.empty(shape), True)
show("empty rows", [[], []])
show("scalar", np.array(2.0))
show("vector", [1, 2])
show("empty list", [])
show("rank three", np.zeros((1, 2, 3)))
show("ragged depth two", [[[1], [1, 2]]])
show("ragged", [[1, 2], [0]])
show("complex", np.array([[1 + 0j]]))
show("complex64", np.empty((0, 2), dtype=np.complex64))
show("complex list", [[1j, "1"]])
show("object", np.array([[1]], dtype=object))
show("string array", np.array([["1"]]))
show("numeric strings", [["3", b"2"]])
show("bad string", [["x"]])
show("too large", [[10**400]])
show("missing value", [[None]])


# A provider is asked for doubles once. Its result has to cast safely at
# the top level, but inside a sequence NumPy casts each row to double.
class Provider:
    def __init__(self, a):
        self.a = a

    def __array__(self, dtype=None, copy=None):
        return self.a


class Row:
    def __array__(self, dtype=None, copy=None):
        return np.array([2, 1], dtype=dtype)


class Table:
    def __array__(self, dtype=None, copy=None):
        print("table dtype", dtype)
        return np.array([["3", "1"]], dtype=dtype)


show("provider complex", Provider(np.array([[1j, 2+0j]])))
show("provider object", Provider(np.array([[3, "x"]], dtype=object)))
show("provider string", Provider(np.array([["3", "1"]])))
show("provider scalar", Provider(np.array(1j)))
for dtype in (bool, np.int8, np.uint64, np.float32):
    show("provider " + np.dtype(dtype).name, Provider(np.array([[3, 1], [1, 3]], dtype=dtype)))
show("table", Table())
show("provider non-array", Provider([1, 2]))
show("row", [Row()])
show("two rows", [Row(), Row()])
show("mixed row", [[1, 2], Row()])
show("mixed strings", [["2", b"1"], Row()])
show("object row", [Provider(np.array([3, 1], dtype=object))])
show("string row", [Provider(np.array(["3", "1"]))])
show("nested provider", [[Row()]])
show("scalar provider cell", [[Provider(np.array(2))]])
show("ragged arrays", [np.array([3, 4]), np.array([1])])
show("ragged before conversion", [["x", [1]]])
show("ragged provider", [Row(), ["x"]])
show("buffers", [bytearray(b"21"), memoryview(b"12")])
show("sequence rows", [deque([2, 1]), array("d", [1, 2])])
show("character buffer", memoryview(b"21").cast("c"))
show("character row", [memoryview(b"21").cast("c")])
show("bad character row", [memoryview(b"x1").cast("c")])
show("numpy scalar", np.float32(1))

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    show("complex row", [np.array([2+1j, 1])])
    show("empty complex row", [Provider(np.array([], dtype=complex))])
    show("complex scalar cell", [[np.complex128(2+1j), 1]])
    print("row warnings", [w.category.__name__ for w in caught])

# The indices are checked against SciPy. Under CPython also trace the
# local solver against its admission, as in test_optimize_memory.
large = [range(2**1000, 2**1000 + 32)] * 32
show("large integer rows", large)
try:
    import tracemalloc
    import importlib.util
    import os
except ImportError:
    pass
else:
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib", "scipy", "optimize.py")
    spec = importlib.util.spec_from_file_location("sb_optimize", path)
    opt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(opt)
    charged = []
    opt._admit = lambda nbytes, what: charged.append(nbytes)
    tracemalloc.start()
    opt.linear_sum_assignment(large)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert peak <= max(charged), (peak, max(charged))

for maximize in (False, True):
    block = -np.inf if maximize else np.inf
    show("forbidden", [[block, 2, 3], [1, block, 0]], maximize)
    show("unused row", [[block, block], [0, 1], [1, 0]], maximize)
    show("infeasible", [[block, 0], [block, 1]], maximize)
    show("conflict", [[0, block, block], [1, block, block], [block, 2, 1]], maximize)
    show("wrong sign", [[-block, 1]], maximize)
    show("NaN before infeasible", [[block, block], [np.nan, 1]], maximize)

show("missing")
show("duplicate", cost, cost_matrix=cost)
show("extra", cost, False, True)
show("unknown", cost, method="min")
show("typo", cost, maximise=True)
show("ambiguous", cost, np.array([1, 2]))
show("empty flag", cost, np.array([]))
