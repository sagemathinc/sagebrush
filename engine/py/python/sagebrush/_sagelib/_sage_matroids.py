"""Uniform matroids and matroids represented by a matrix."""


class _Matroid:
    def __init__(self, labels):
        self._indices = {label: i for i, label in enumerate(labels)}
        if len(self._indices) != len(labels):
            raise ValueError("the groundset contains duplicate elements")
        self._groundset = frozenset(labels)

    def groundset(self):
        return self._groundset

    def size(self):
        return len(self._groundset)

    def rank(self, X=None):
        if X is None:
            return self.full_rank()
        return self._subset_rank(self._subset_indices(X))

    def _subset_indices(self, X):
        indices = set()
        for label in X:
            if label not in self._indices:
                raise ValueError("input is not a subset of the groundset")
            indices.add(self._indices[label])
        return sorted(indices)

    def is_independent(self, X):
        indices = self._subset_indices(X)
        return self._subset_rank(indices) == len(indices)


class _UniformMatroid(_Matroid):
    def __init__(self, r, labels):
        super().__init__(labels)
        self._r = min(r, self.size())

    def full_rank(self):
        return self._r

    def _subset_rank(self, indices):
        return min(self._r, len(indices))


class _MatrixMatroid(_Matroid):
    def __init__(self, M, labels):
        from sage_all import QQ, ZZ

        super().__init__(labels)
        F = M.base_ring()
        if F is ZZ:
            M = M.change_ring(QQ)
        elif not F.is_field():
            raise ValueError("the matrix must be defined over a field")
        self._matrix = M.__copy__()

    def full_rank(self):
        return self._matrix.rank()

    def _subset_rank(self, indices):
        from sage_all import matrix

        M = self._matrix
        return matrix(M.base_ring(), M.nrows(), len(indices),
                      [M[i, j] for i in range(M.nrows()) for j in indices]).rank()


def Uniform(r, n, groundset=None):
    """The uniform matroid of rank r on n elements."""
    from _sage_ffmat import _admit_vector
    from _sage_matrix import _bounded_list
    from sage_all import ZZ

    r, n = int(ZZ(r)), int(ZZ(n))
    if r < 0 or n < 0:
        raise ValueError("rank and groundset size must be nonnegative")
    _admit_vector(ZZ, n)
    labels = list(range(n)) if groundset is None else _bounded_list(groundset, n, "groundset labels")
    if len(labels) != n:
        raise ValueError("the groundset does not have the requested size")
    return _UniformMatroid(r, labels)


def Matroid(groundset=None, data=None, **kwds):
    """Construct the matroid whose independent sets are independent columns."""
    from _sage_ffmat import _admit_vector
    from _sage_matrix import _bounded_list
    from sage_all import ZZ

    M = kwds.pop("matrix", data)
    if M is None and hasattr(groundset, "ncols"):
        M, groundset = groundset, None
    if not hasattr(M, "ncols") or kwds:
        raise NotImplementedError("Matroid construction is supported for a matrix representation")
    n = M.ncols()
    _admit_vector(ZZ, n)
    labels = list(range(n)) if groundset is None else _bounded_list(groundset, n, "groundset labels")
    if len(labels) != n:
        raise ValueError("the groundset must have one label per matrix column")
    return _MatrixMatroid(M, labels)


class _Matroids:
    Uniform = staticmethod(Uniform)


matroids = _Matroids()
