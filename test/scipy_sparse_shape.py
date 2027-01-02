"""Setting the shape of a sparse matrix reshapes it in place. Each row checks one format against NumPy's reshape of the
dense array, and prints True, or what is wrong.
"""
import copy
import pickle
import warnings
import numpy as np
import scipy.sparse as sp

warnings.simplefilter("ignore")
dense = np.array([[1, 0, 2, 0], [0, 3, 0, 4], [5, 0, 0, 0]])


def wrong(a, want):
    """What a, a sparse matrix, answers differently from the array want."""
    m, n = want.shape
    x = np.arange(1, n + 1)
    rows, columns = a.nonzero()
    checks = {
        "shape": a.shape == want.shape,
        "toarray": np.array_equal(a.toarray(), want),
        "entry": all(a.tocsr()[i, j] == want[i, j] for i in range(m) for j in range(n)),
        "nonzero": sorted(zip(rows.tolist(), columns.tolist())) == [tuple(p) for p in np.argwhere(want).tolist()],
        "sum": np.asarray(a.sum(axis=0)).tolist() == [want.sum(axis=0).tolist()]
               and np.asarray(a.sum(axis=1)).ravel().tolist() == want.sum(axis=1).tolist(),
        "product": (a @ x).tolist() == (want @ x).tolist(),
        "transpose": np.array_equal(a.T.toarray(), want.T),
        "copy": np.array_equal(a.copy().toarray(), want),
        "sum of two": np.array_equal((a + a).toarray(), 2 * want),
        "argmax": a.tocsr().argmax() == want.argmax(),
        "diagonal": a.diagonal().tolist() == want.diagonal().tolist(),
    }
    return [k for k, ok in checks.items() if not ok]


def stored(f, want):
    """How many entries a matrix of format f has stored. (a DIA matrix stores its diagonals whole, zeros too)"""
    if f != "dia":
        return np.count_nonzero(want)
    diagonals = [want.diagonal(k) for k in range(1 - want.shape[0], want.shape[1])]
    return sum(d.size for d in diagonals if d.any())


def error(a, shape):
    try:
        a.shape = shape
    except Exception as e:
        return type(e).__name__
    return "no error"


for f in ("csr", "csc", "coo", "dia", "lil", "dok"):
    make = getattr(sp, f + "_matrix")
    bad = []
    for shape in ((4, 3), (6, 2), (2, 6), (12, 1), (1, 12), (3, 4), (-1, 2)):
        a = same = make(dense)
        a.shape = shape
        if a is not same or a.format != f or type(a) is not make or a.dtype != dense.dtype \
                or a.nnz != stored(f, dense.reshape(shape)):
            bad.append((shape, "object"))
        bad += [(shape, k) for k in wrong(a, dense.reshape(shape))]
        # and back
        a.shape = 3, 4
        bad += [("back", k) for k in wrong(a, dense)]
        if f in ("csr", "csc", "lil", "dok"):
            a.shape = 6, 2
            a[5, 1] = 9
            want = dense.reshape(6, 2).copy()
            want[5, 1] = 9
            bad += [("set", k) for k in wrong(a, want)]
    # a size that doesn't fit is refused, and nothing changes
    a = make(dense)
    for shape in ((5, 5), (4, 4), (3, 3), (0, 0)):
        if error(a, shape) != "ValueError":
            bad.append((shape, error(a, shape)))
    bad += [("refused", k) for k in wrong(a, dense)]
    for b in (copy.copy(a), copy.deepcopy(a), pickle.loads(pickle.dumps(a))):
        bad += [("copied", k) for k in wrong(b, dense)]
        b.shape = 6, 2
        bad += [("copy set", k) for k in wrong(b, dense.reshape(6, 2)) + wrong(a, dense)]
    print(f + "_matrix", bad or True)
    b = getattr(sp, f + "_array")(dense)
    print(f + "_array", (error(b, (4, 3)), b.shape, np.array_equal(b.toarray(), dense))
          == ("AttributeError", (3, 4), True))
# coo_array alone takes axes in any order, and makes the transpose with its own shape
b = sp.coo_array(dense)
print("coo_array axes", all(np.array_equal(b.transpose(axes=k, copy=c).toarray(), dense.transpose(k))
                            and b.transpose(axes=k, copy=c).shape == dense.transpose(k).shape
                            for k in ((1, 0), (0, 1)) for c in (False, True)) and np.array_equal(b.toarray(), dense))
# the state of a pickle made before the shape was a property
a, state = object.__new__(sp.csr_matrix), dict(sp.csr_matrix(dense).__dict__)
if "_shape" in state:
    state["shape"] = state.pop("_shape")
a.__setstate__(state)
print("older pickle", wrong(a, dense) or True)
