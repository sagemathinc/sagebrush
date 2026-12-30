"""Short vectors, closest vectors and theta series of a positive definite form Q(x) = x^T G x with an integer matrix G,
over the kernels of engine/algo-lattices-enum.  Every comparison is made in integers: nothing is missed, nothing extra.

G is a list of n rows of Python integers of any size, symmetric; ValueError if it isn't positive definite.  Vectors are lists of
integers in G's basis, sorted by value and then by entries.  Of x and -x only the one whose first nonzero entry is
positive is given."""

import numpy as np
import _algos

_FEW = 3  # up to this many variables a search needs no better basis


def _text(numbers):
    return np.frombuffer(" ".join(map(str, numbers)).encode(), dtype=np.uint8)


def _reduced(rows):
    """The columns of an LLL-reduced basis, row by row.  It only makes the search short: the kernel checks that it is
    unimodular, and takes G to it itself."""
    n = len(rows)
    if n <= _FEW and max((abs(x) for r in rows for x in r), default=0) < 1000:
        return [int(i == j) for i in range(n) for j in range(n)]
    from _sage_matrix import Matrix, _sa
    U = Matrix(_sa().ZZ, rows, n).LLL_gram()  # (its ValueError: not positive definite)
    return [int(x) for row in U.rows() for x in row]


def _call(kernel, gram, own=(), numbers=()):
    rows = [[int(x) for x in r] for r in gram]
    n = len(rows)
    if any(len(r) != n for r in rows) or any(rows[i][j] != rows[j][i] for i in range(n) for j in range(i)):
        raise ValueError("the matrix of a form must be square and symmetric")
    if any(rows[i][i] <= 0 for i in range(n)):
        raise ValueError("the form is not positive definite")
    flat = [x for r in rows for x in r] + _reduced(rows) + [int(x) for x in own]
    got = _algos.call("lattices", kernel, [_text(flat)], (n,) + tuple(numbers))
    if isinstance(got, int):
        raise ValueError("the form is not positive definite")
    return got


def _vectors(gram, got):
    n = len(gram)
    if got[0].dtype == np.uint8:
        flat, values = ([int(x) for x in bytes(a).split()] for a in got)
        return [(q, flat[i * n:(i + 1) * n]) for i, q in enumerate(values)]
    vectors, values = got
    return list(zip(values.astype(np.int64).tolist(), vectors.astype(np.int64).tolist()))


def short_vectors(gram, high, low=1):
    """[(Q(x), x)] for low <= Q(x) <= high, x not 0."""
    return _vectors(gram, _call("enum-short", gram, (low, high)))


def shortest_vectors(gram):
    """[(Q(x), x)] for the x, not 0, of least value; [] for n = 0."""
    return _vectors(gram, _call("enum-minimum", gram))


def represent(gram, value):
    """An x with Q(x) = value, or None."""
    got = _vectors(gram, _call("enum-represent", gram, (value,)))
    return got[0][1] if got else None


def closest_vectors(gram, target, denominator=1):
    """(d, xs): the x for which Q(x - target/denominator) is least, all of them; that least value is d/denominator^2."""
    if denominator < 1 or len(target) != len(gram):
        raise ValueError("closest_vectors takes a number for each variable and a positive denominator")
    got = _vectors(gram, _call("enum-closest", gram, [denominator] + list(target)))
    return got[0][0], [x for _, x in got]


def theta(gram, bound):
    """[how many x have Q(x) = k, for k = 0, ..., bound]."""
    if bound < 0:
        return []
    return [int(c) for c in _call("enum-theta", gram, (), (bound,))[0].tolist()]
