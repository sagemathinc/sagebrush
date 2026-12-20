"""Compare both index arrays with SciPy 1.18.1, including its choices on ties."""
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
