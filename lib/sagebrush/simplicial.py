"""Finite simplicial complexes given by their facets: faces, boundary matrices, homology, products and collapses.

    from sagebrush import simplicial
    plane = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 1],
             [1, 2, 4], [2, 3, 5], [3, 4, 1], [4, 5, 2], [5, 1, 3]]
    simplicial.homology(plane)          # [(1, []), (0, [2]), (0, [])]
    simplicial.homology(plane, p=2)     # [(1, []), (1, []), (1, [])]

A complex is a list of simplices, each a list of vertices; what lies in another one is left out, and every subset of a simplex is a
face.  A vertex may be anything that has a hash.  The vertices are put in order (sorted, or if they can't be compared by their type's
name and how they are written), and that order gives every simplex its orientation.  No simplex may have a vertex twice.  The empty
list is the complex without any face; [[]] has only the empty face.

A group is given as (rank, torsion): Z^rank + Z/t1 + Z/t2 + ... where each t divides the next.  Every answer is exact: the torsion is
found by elimination modulo primes and modulo a multiple of its order (Dumas, Heckenbach, Saunders and Welker 2003), not by a guess.
"""

__all__ = ["facets", "faces", "f_vector", "euler_characteristic", "boundary_matrix", "homology", "product", "collapse"]

_LARGE = "the simplicial complex has more faces than 32-bit numbers can count"


def _in_order(vertices):
    vertices = list(vertices)
    try:
        ordered = sorted(vertices)
        # (sets compare by inclusion, and nan with nothing: then sorted() depends on the order given)
        if all(a < b for a, b in zip(ordered, ordered[1:])):
            return ordered
    except (TypeError, ValueError, NotImplementedError):
        pass
    return sorted(vertices, key=lambda v: (type(v).__name__, repr(v)))


class _Numbered:
    """A complex with its vertices as 0, 1, 2, ... in their order: `labels` are the vertices, `arrays` the simplices for a kernel."""

    def __init__(self, simplices, labels=None):
        import numpy as np
        simplices = [tuple(s) for s in simplices]
        self.labels = _in_order({v for s in simplices for v in s}) if labels is None else list(labels)
        number = {v: i for i, v in enumerate(self.labels)}
        ends, row = [], []
        for s in simplices:
            row.extend(number[v] for v in s)
            ends.append(len(row))
            if len({number[v] for v in s}) != len(s):
                raise ValueError("the simplex %s has a vertex twice" % (s,))
        if len(row) >= 2 ** 32:
            raise OverflowError(_LARGE)
        self.arrays = [np.array(ends, dtype=np.uint32), np.array(row, dtype=np.uint32)]

    def call(self, kernel, numbers=(), more=()):
        import _algos  # (which a page fetches: an ImportError without a connection)
        got = _algos.call("simplicial", kernel, self.arrays + list(more), [float(x) for x in numbers])
        if type(got) is int:
            if got == -10:
                raise OverflowError(_LARGE)
            raise ValueError("p must be a prime number below 2^64" if got == -12 else "a simplex has a vertex twice")
        return got

    def simplices(self, ends, row):
        row, out, start = [self.labels[i] for i in row.tolist()], [], 0
        for end in ends.tolist():
            out.append(tuple(row[start:end]))
            start = end
        return out


def _dimension(d):
    import operator
    # (every complex here has a dimension below 2^31, so all beyond are alike)
    return max(-2, min(operator.index(d), 2 ** 31 - 1))


def facets(simplices):
    """The simplices that lie in no other one, as tuples with their vertices in order."""
    k = _Numbered(simplices)
    return k.simplices(*k.call("facets"))


def faces(simplices, d):
    """All faces of dimension d (d + 1 vertices); the empty one is the only one of dimension -1."""
    k = _Numbered(simplices)
    return k.simplices(*k.call("faces", [_dimension(d)]))


def f_vector(simplices):
    """The numbers of faces of dimension -1, 0, 1, ..."""
    counts, = _Numbered(simplices).call("counts")
    return [int(n) for n in counts.tolist()]


def euler_characteristic(simplices):
    """The number of vertices minus the number of edges plus the number of triangles, and so on."""
    return sum((-1) ** i * n for i, n in enumerate(f_vector(simplices)[1:]))


def boundary_matrix(simplices, d, reduced=False):
    """(rows, columns, entries): the matrix of the boundary map on the faces of dimension d.  Its columns belong to faces(d),
    its rows to faces(d - 1), and entries is a dict {(row, column): 1 or -1}.  A vertex has boundary 0 or, if reduced, the empty face."""
    k = _Numbered(simplices)
    size, ends, rows, values = k.call("boundary", [_dimension(d), bool(reduced)])
    rows, values, entries, start = rows.tolist(), values.tolist(), {}, 0
    for column, end in enumerate(ends.tolist()):
        for t in range(start, end):
            entries[rows[t], column] = int(values[t])
        start = end
    return int(size[0]), int(size[1]), entries


def homology(simplices, p=0, reduced=False):
    """The homology groups with coefficients in Z, or in Z/p for a prime p: a list of (rank, torsion), from degree 0 on or, if
    reduced, from degree -1 on."""
    import operator
    p = operator.index(p)
    if p < 0 or p == 1 or p >= 2 ** 64:
        raise ValueError("p must be 0, for the integers, or a prime number below 2^64")
    ranks, counts, ends, digits = _Numbered(simplices).call("homology", [p & 0xffffffff, p >> 32, bool(reduced)])
    ends, digits, numbers, start = ends.tolist(), digits.tolist(), [], 0
    for end in ends:
        numbers.append(sum(d << 32 * i for i, d in enumerate(digits[start:end])))
        start = end
    out, start = [], 0
    for rank, n in zip(ranks.tolist(), counts.tolist()):
        out.append((int(rank), numbers[start:start + int(n)]))
        start += int(n)
    return out


def product(first, second):
    """The facets of a triangulation of the product of two complexes.  Its vertices are the pairs (v, w)."""
    import numpy as np
    k, l = _Numbered(first), _Numbered(second)
    ends, row, pairs = k.call("product", more=l.arrays)
    names = [(k.labels[a], l.labels[b]) for a, b in pairs.reshape(-1, 2).tolist()]
    k.labels = names
    return k.simplices(ends, np.asarray(row))


def collapse(simplices):
    """(facets, pairs): what is left when free faces are taken away until there is none, and the pairs (free face, the one face it
    lay in) in the order in which they went.  A free face is one that lies in exactly one larger face."""
    k = _Numbered(simplices)
    got = k.call("collapse")
    return k.simplices(*got[:2]), list(zip(k.simplices(*got[2:4]), k.simplices(*got[4:6])))
