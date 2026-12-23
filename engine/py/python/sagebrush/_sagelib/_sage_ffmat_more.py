"""The matrix and vector methods over finite fields that load on first use
(lib/_sage_ffmat.py resolves their names here: FFMatrix.__getattr__), so
that a session that never calls them does not hold them: row and column
operations, predicates, builders, subdivisions, inspection, the adjugate,
permanent and Pfaffian, the minimal polynomial, eigenvalues and
eigenvectors, LU, and the Jordan and rational forms; the vector helpers.
Their values, errors and printing are the same whenever this loads."""
import itertools
import sys as _sys
from fractions import Fraction as _F

import _sage_ff as _ff
from _sage_ffmat import (_nf, _nf_ring, _has_variables, _joined, _loose, _meet_ring, _one_line, _prime_poly, _qq_mpoly, FFMatrix, FFVector, FFSubspace, _Basis, _admit_size, _complex_kind, _echelon, _field_elements, _in_ring,
                         _mod_ring, _never_meets, _num_kind, _pushout, _real_numeric_kind, _real_part_field, _rhs_entries,
                         _ring_class, _scalar_parent, _vector_pushout, identity_matrix, _sa, _vec_base)


def _symbolic(M):
    """M over SR: the eigenvalues of a matrix over QQ[x, y] are there, not in the ring's fractions."""
    from _sage_matrix import Matrix
    return Matrix(_sa().SR, M._rows, M._ncols)


def _check_mutable(M):
    """Sage's refusal of an in-place change to an immutable matrix (the in-place operations changed
    one, a code's cached generator matrix among them, and so its encodings)."""
    if getattr(M, "_immutable", False):
        raise ValueError("matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M).")


class _Sequence(list):
    """A list printed one item per line, as Sage's sequences of vectors or
    of (eigenvalue, eigenspace) pairs: also inside a tuple's repr."""

    _display_as_list = True  # (but displayed as a list: sage_all._pretty_sequences)

    def __repr__(self):
        return "[\n" + ",\n".join(repr(v) for v in self) + "\n]"

    __str__ = __repr__


class _UserSubspace(FFSubspace):
    """A subspace with the basis it was given (Sage's "User basis matrix")."""

    def __init__(self, base, n, basis):
        self._base, self._n = base, n
        self._basis = [[base(x) for x in v] for v in basis]

    def _echelon_rows(self):
        return [r for r in _echelon(self._basis, self._base, self._n)[0] if any(r)] if self._basis else []

    def __repr__(self):
        s = "Vector space of degree %d and dimension %d over %r\nUser basis matrix:\n" % (self._n, len(self._basis), self._base)
        if not self._basis:
            return s + "[]"
        return s + repr(FFMatrix(self._base, self._basis, self._n))


class FFMatrixMethods:
    """FFMatrix's methods loaded on first use (copied onto FFMatrix by
    _sage_ffmat._load_more; not instantiated)."""

    def augment(self, other, subdivide=False):
        """[self | other].

        EXAMPLES::

            sage: matrix(GF(2), [[1, 0]]).augment(matrix(GF(2), [[1]]))
            [1 0 1]
        """
        if _vec_base(other) is not None:
            other = _one_line(other, True)
        m = _joined(self, other, "augment")
        if subdivide:
            m._subdiv = ([], [self._ncols])
        return m

    def stack(self, other, subdivide=False):
        """self on top of other.

        EXAMPLES::

            sage: matrix(GF(2), [[1, 0]]).stack(matrix(GF(2), [[0, 1]]))
            [1 0]
            [0 1]
        """
        S = _vec_base(other)
        if S is not None:
            if len(other) != self._ncols:
                raise TypeError("number of columns must be the same, not %d and %d" % (self._ncols, len(other)))
            other = _one_line(other, False)
            if not (_loose(other) or _has_variables(S) or _has_variables(self._base)) and _meet_ring(self._base, S) is None:
                raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self._base, S))
        m = _joined(self, other, "stack")
        if subdivide:
            m._subdiv = ([self.nrows()], [])
        return m

    def apply_map(self, phi, R=None):
        """The matrix of phi(x) for each entry x, over R or the ring where the values meet.

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).apply_map(lambda x: x^2)
            [1 4]
            [2 2]
            sage: matrix([[AA(2).sqrt()]]).apply_map(lambda x: x + 1)
            [2.414213562373095?]
        """
        rows = [[phi(x) if R is None else R(phi(x)) for x in r] for r in self._rows]
        if not rows or not self._ncols:
            m = _sa().zero_matrix(self._base if R is None else R, len(rows), self._ncols)
        else:
            m = _sa().matrix(rows) if R is None else _sa().matrix(R, rows)
        if self._subdiv is not None:
            m._subdiv = tuple(map(list, self._subdiv))
        return m

    def _row_index(self, i):
        i = int(i)
        if not 0 <= i < len(self._rows):
            raise IndexError("matrix row index out of range")
        return i

    def _col_index(self, j):
        j = int(j)
        if not 0 <= j < self._ncols:
            raise IndexError("matrix column index out of range")
        return j

    def dense_matrix(self):
        """The matrix itself (matrices are dense).

        EXAMPLES::

            sage: matrix([[AA(2).sqrt()]]).dense_matrix()
            [1.414213562373095?]
        """
        return self

    def dict(self):
        """The nonzero entries, by (row, column).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 0], [0, 4]]).dict()
            {(0, 0): 1, (1, 1): 4}
        """
        return {(i, j): x for i, r in enumerate(self._rows) for j, x in enumerate(r) if x}

    def is_mutable(self):
        """Whether the matrix can be changed.

        EXAMPLES::

            sage: matrix(GF(7), [[1]]).is_mutable()
            True
        """
        return not self.is_immutable()

    def add_multiple_of_row(self, i, j, s, start_col=0):
        """Row i += s * row j, from column start_col on (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.add_multiple_of_row(0, 1, 3); A
            [10 14]
            [ 3  4]
        """
        _check_mutable(self)
        i, j, s = self._row_index(i), self._row_index(j), self._base(s)
        ri, rj = self._rows[i], self._rows[j]
        for k in range(int(start_col), self._ncols):
            ri[k] = ri[k] + s * rj[k]

    def add_multiple_of_column(self, i, j, s, start_row=0):
        """Column i += s * column j, from row start_row on (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.add_multiple_of_column(1, 0, -1); A
            [1 1]
            [3 1]
        """
        _check_mutable(self)
        i, j, s = self._col_index(i), self._col_index(j), self._base(s)
        for r in self._rows[int(start_row):]:
            r[i] = r[i] + s * r[j]

    def rescale_row(self, i, s, start_col=0):
        """Row i *= s, from column start_col on (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.rescale_row(1, 5); A
            [ 1  2]
            [15 20]
        """
        _check_mutable(self)
        i, s = self._row_index(i), self._base(s)
        r = self._rows[i]
        for k in range(int(start_col), self._ncols):
            r[k] = r[k] * s

    def rescale_col(self, i, s, start_row=0):
        """Column i *= s, from row start_row on (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.rescale_col(0, 2); A
            [2 2]
            [6 4]

        An immutable matrix is refused, as Sage's::

            sage: A.set_immutable()
            sage: try:
            ....:     A.rescale_col(0, 0)
            ....: except ValueError as e:
            ....:     print(e)
            matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M).
        """
        _check_mutable(self)
        i, s = self._col_index(i), self._base(s)
        for r in self._rows[int(start_row):]:
            r[i] = r[i] * s

    def swap_rows(self, r1, r2):
        """Swap rows r1 and r2 (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.swap_rows(0, 1); A
            [3 4]
            [1 2]
        """
        _check_mutable(self)
        r1, r2 = self._row_index(r1), self._row_index(r2)
        self._rows[r1], self._rows[r2] = self._rows[r2], self._rows[r1]

    def swap_columns(self, c1, c2):
        """Swap columns c1 and c2 (in place).

        EXAMPLES::

            sage: A = matrix(GF(101), [[1, 2], [3, 4]]); A.swap_columns(0, 1); A
            [2 1]
            [4 3]
        """
        _check_mutable(self)
        c1, c2 = self._col_index(c1), self._col_index(c2)
        for r in self._rows:
            r[c1], r[c2] = r[c2], r[c1]

    def _with(self, op, *args):
        m = self.__copy__()
        getattr(m, op)(*args)
        return m

    def with_added_multiple_of_row(self, i, j, s, start_col=0):
        """A copy with row i += s * row j.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_added_multiple_of_row(0, 1, 7)
            [22 30]
            [ 3  4]
        """
        return self._with("add_multiple_of_row", i, j, s, start_col)

    def with_added_multiple_of_column(self, i, j, s, start_row=0):
        """A copy with column i += s * column j.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_added_multiple_of_column(1, 0, 100)
            [1 1]
            [3 1]
        """
        return self._with("add_multiple_of_column", i, j, s, start_row)

    def with_rescaled_row(self, i, s, start_col=0):
        """A copy with row i *= s.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_rescaled_row(1, 0)
            [1 2]
            [0 0]
        """
        return self._with("rescale_row", i, s, start_col)

    def with_rescaled_col(self, i, s, start_row=0):
        """A copy with column i *= s.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_rescaled_col(1, 3)
            [ 1  6]
            [ 3 12]
        """
        return self._with("rescale_col", i, s, start_row)

    def with_swapped_rows(self, r1, r2):
        """A copy with rows r1 and r2 swapped.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_swapped_rows(0, 1)
            [3 4]
            [1 2]
        """
        return self._with("swap_rows", r1, r2)

    def with_swapped_columns(self, c1, c2):
        """A copy with columns c1 and c2 swapped.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).with_swapped_columns(0, 1)
            [2 1]
            [4 3]
        """
        return self._with("swap_columns", c1, c2)

    def is_symmetric(self, *args, **kwds):
        """Whether square and equal to its transpose.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 1]]).is_symmetric(), matrix(GF(101), [[1, 2], [3, 1]]).is_symmetric()
            (True, False)
        """
        if getattr(self._base, "_numeric", False):
            return self.__getattr__("is_symmetric")(*args, **kwds)
        n = len(self._rows)
        return n == self._ncols and all(self._rows[i][j] == self._rows[j][i] for i in range(n) for j in range(i))

    def is_diagonal(self):
        """Whether square with every entry off the diagonal 0.

        EXAMPLES::

            sage: matrix.diagonal(GF(101), [2, 3]).is_diagonal(), matrix(GF(101), [[1, 1], [0, 1]]).is_diagonal()
            (True, False)
        """
        n = len(self._rows)
        return n == self._ncols and all(not x for i, r in enumerate(self._rows) for j, x in enumerate(r) if i != j)

    def is_scalar(self, a=None):
        """Whether a scalar matrix (c times the identity; with a given, a
        times the identity).

        EXAMPLES::

            sage: M = matrix(GF(101), 2, 2, 3); M.is_scalar(), M.is_scalar(3), M.is_scalar(4)
            (True, True, False)
        """
        if not self.is_diagonal():
            return False
        n = len(self._rows)
        c = self._base(a) if a is not None else (self._rows[0][0] if n else self._base.zero())
        return all(self._rows[i][i] == c for i in range(n))

    def is_one(self):
        """Whether the identity matrix.

        EXAMPLES::

            sage: matrix.identity(GF(101), 2).is_one(), matrix(GF(101), 2, 2, 2).is_one()
            (True, False)
        """
        return self.is_scalar(1)

    def is_nilpotent(self):
        """Whether some power is 0 (square only): the characteristic
        polynomial is x^n.

        EXAMPLES::

            sage: matrix(GF(101), [[0, 1], [0, 0]]).is_nilpotent(), matrix(GF(101), [[1, 1], [0, 0]]).is_nilpotent()
            (True, False)
        """
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        return all(not c for c in self.charpoly().list()[:-1])

    def is_idempotent(self):
        """Whether self^2 == self.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 0], [0, 0]]).is_idempotent()
            True
        """
        return self.is_square() and self * self == self

    def is_singular(self):
        """Whether square and not invertible.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 4]]).is_singular()
            True
        """
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        if _prime_poly(self._base) or _qq_mpoly(self._base):
            return not self.det()  # (over the fraction field: x is no unit, and [[x]] not singular)
        return not self.is_invertible()

    def is_triangular(self, side="lower"):
        """Whether square and lower triangular (side='upper': upper).

        EXAMPLES::

            sage: B = matrix(GF(101), [[2, 1], [0, 2]]); B.is_triangular(), B.is_triangular('upper')
            (False, True)
        """
        n = len(self._rows)
        if n != self._ncols:
            return False
        if side == "upper":
            return all(not self._rows[i][j] for i in range(n) for j in range(i))
        return all(not self._rows[i][j] for i in range(n) for j in range(i + 1, n))

    def _checked_indices(self, idx, n):
        idx = [int(i) for i in idx]
        if any(not 0 <= i < n for i in idx):
            raise IndexError("%s contains invalid indices" % (idx,))
        return idx

    def delete_rows(self, dsr, check=True):
        """The matrix without the rows in dsr.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4], [5, 6]]).delete_rows([1])
            [1 2]
            [5 6]
        """
        d = set(self._checked_indices(dsr, len(self._rows)))
        return FFMatrix(self._base, [r for i, r in enumerate(self._rows) if i not in d], self._ncols)

    def delete_columns(self, dcols, check=True):
        """The matrix without the columns in dcols.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2, 3], [4, 5, 6]]).delete_columns([0, 2])
            [2]
            [5]
        """
        d = set(self._checked_indices(dcols, self._ncols))
        keep = [j for j in range(self._ncols) if j not in d]
        return FFMatrix(self._base, [[r[j] for j in keep] for r in self._rows], len(keep))

    def matrix_from_rows(self, rows):
        """The matrix of the given rows, in that order (repeats allowed).

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).matrix_from_rows([1, 1, 0])
            [3 4]
            [3 4]
            [1 2]
        """
        idx = self._checked_indices(rows, len(self._rows))
        return FFMatrix(self._base, [self._rows[i] for i in idx], self._ncols)

    def matrix_from_columns(self, columns):
        """The matrix of the given columns, in that order (repeats allowed).

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).matrix_from_columns([1])
            [2]
            [4]
        """
        idx = self._checked_indices(columns, self._ncols)
        return FFMatrix(self._base, [[r[j] for j in idx] for r in self._rows], len(idx))

    def matrix_from_rows_and_columns(self, rows, columns):
        """The submatrix of the given rows and columns, in those orders.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2, 3], [4, 5, 6]]).matrix_from_rows_and_columns([1], [2, 0])
            [6 4]
        """
        from _sage_matrix import _bounded_list
        from _sage_ffmat import _admit_size
        ri = self._checked_indices(_bounded_list(rows), self.nrows())
        ci = self._checked_indices(_bounded_list(columns), self._ncols)
        _admit_size(self._base, len(ri), len(ci))
        return FFMatrix(self._base, [[self._rows[i][j] for j in ci] for i in ri], len(ci))

    def antitranspose(self):
        """The transpose about the anti-diagonal.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2, 3], [4, 5, 6]]).antitranspose()
            [6 3]
            [5 2]
            [4 1]
        """
        m, n = len(self._rows), self._ncols
        M = FFMatrix(self._base, [[self._rows[m - 1 - j][n - 1 - i] for j in range(m)] for i in range(n)], m)
        sd = getattr(self, "_subdiv", None)
        if sd is not None:
            # (the lines mirrored too, as Sage's)
            M._subdiv = (sorted(n - c for c in sd[1]), sorted(m - r for r in sd[0]))
        return M

    def elementwise_product(self, right):
        """The entry-by-entry (Hadamard) product, of matrices of one shape.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).elementwise_product(matrix(GF(101), [[5, 6], [7, 8]]))
            [ 5 12]
            [21 32]
        """
        if not getattr(right, "_is_ffmatrix", False) or right._base is not self._base or right.dimensions() != self.dimensions():
            rp = right.parent() if hasattr(right, "parent") else type(right).__name__
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self.parent(), rp))
        return FFMatrix(self._base, [[a * b for a, b in zip(r, s)] for r, s in zip(self._rows, right._rows)], self._ncols)

    def block_sum(self, other):
        """The block diagonal matrix with self, then other.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 1]]).block_sum(matrix(GF(101), [[7]]))
            [1 2 0]
            [2 1 0]
            [0 0 7]
        """
        if not getattr(other, "_is_ffmatrix", False) or other._base is not self._base:
            raise TypeError("other must be a matrix over %r" % self._base)
        z = self._base.zero()
        n1, n2 = self._ncols, other._ncols
        rows = [list(r) + [z] * n2 for r in self._rows] + [[z] * n1 + list(r) for r in other._rows]
        return FFMatrix(self._base, rows, n1 + n2)

    def tensor_product(self, A, subdivide=True):
        """The Kronecker product: the blocks self[i, j] * A, subdivided
        between blocks unless subdivide=False.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 1]]).tensor_product(matrix(GF(101), [[1, 1]]))
            [1 1|2 2]
            [---+---]
            [2 2|1 1]
        """
        if not getattr(A, "_is_ffmatrix", False) or A._base is not self._base:
            raise TypeError("A must be a matrix over %r" % self._base)
        m, n, p, q = len(self._rows), self._ncols, len(A._rows), A._ncols
        rows = [[self._rows[i][j] * A._rows[k][l] for j in range(n) for l in range(q)]
                for i in range(m) for k in range(p)]
        M = FFMatrix(self._base, rows, n * q)
        if subdivide:
            M.subdivide([p * i for i in range(1, m)], [q * j for j in range(1, n)])
        return M

    def nonpivots(self):
        """The columns that are not pivots.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2, 3], [2, 4, 6]]).nonpivots()
            (1, 2)
        """
        piv = set(self.pivots())
        return tuple(j for j in range(self._ncols) if j not in piv)

    def pivot_rows(self):
        """The first rows that span the row space (the transpose's pivots).

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2, 3], [2, 4, 6], [0, 1, 1]]).pivot_rows()
            (0, 2)
        """
        return self.transpose().pivots()

    def nonzero_positions(self, copy=True, column_order=False):
        """The (i, j) of the nonzero entries, by rows (or by columns).

        EXAMPLES::

            sage: matrix(GF(101), [[0, 1], [2, 0]]).nonzero_positions(), matrix(GF(101), [[0, 1], [2, 0]]).nonzero_positions(column_order=True)
            ([(0, 1), (1, 0)], [(1, 0), (0, 1)])
        """
        pos = [(i, j) for i, r in enumerate(self._rows) for j, x in enumerate(r) if x]
        if column_order:
            pos.sort(key=lambda t: (t[1], t[0]))
        return pos

    def nonzero_positions_in_row(self, i):
        """The columns of the nonzero entries of row i.

        EXAMPLES::

            sage: matrix(GF(101), [[0, 1, 2]]).nonzero_positions_in_row(0)
            [1, 2]
        """
        return [j for j, x in enumerate(self._rows[self._row_index(i)]) if x]

    def nonzero_positions_in_column(self, i):
        """The rows of the nonzero entries of column i.

        EXAMPLES::

            sage: matrix(GF(101), [[0, 1], [0, 2]]).nonzero_positions_in_column(1)
            [0, 1]
        """
        j = self._col_index(i)
        return [k for k, r in enumerate(self._rows) if r[j]]

    def density(self):
        """The fraction of entries that are nonzero (0 for an empty matrix).

        EXAMPLES::

            sage: matrix(GF(101), [[0, 1, 0], [0, 0, 1], [0, 0, 0]]).density()
            2/9
        """
        total = len(self._rows) * self._ncols
        if not total:
            return _sa().Integer(0)
        return _sa()._QQ(sum(1 for r in self._rows for x in r if x), total)

    def left_kernel_matrix(self, basis="echelon"):
        """A matrix whose rows are an (echelon) basis of the left kernel.

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 4]]).left_kernel_matrix()
            [ 1 50]
        """
        return self.transpose().right_kernel_matrix(basis)

    def subs(self, *args, **kwds):
        """The matrix with subs of each entry.

        EXAMPLES::

            sage: R.<x,y> = QQ[]; A = matrix([[1, x], [y, 1]]); A.subs(x=2), A.subs(x=2).base_ring() is R, A.subs(x=1/y)[0, 1]
            (
            [1 2]
            [y 1], True, 1/y
            )
            sage: K.<a> = QuadraticField(2); matrix([[a, 1]]).subs(x=2)
            [a 1]
        """
        from _sage_ffmat_poly import _after_subs, _substituted
        rows = [_substituted(r, args, kwds) for r in self._rows]
        every = [e for r in rows for e in r]
        if not every:
            return self
        if not _has_variables(self._base):
            return FFMatrix(self._base, rows, self._ncols)
        P = _after_subs(self._base, every)
        return _sa().matrix(rows) if P is None else _sa().matrix(P, rows)

    substitute = subs

    def adjugate(self):
        """The adjugate (classical adjoint): adj(A) A = A adj(A) = det(A) I.
        By Cayley-Hamilton: with charpoly x^n + c_{n-1} x^{n-1} + ... + c_0,
        adj(A) = (-1)^(n-1) (A^(n-1) + c_{n-1} A^(n-2) + ... + c_1 I).

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [3, 4]]).adjugate()
            [ 4 99]
            [98  1]
        """
        n = len(self._rows)
        if n != self._ncols:
            raise ValueError("must be a square matrix")
        if n == 0:
            return FFMatrix(self._base, [], 0)
        if _prime_poly(self._base) or _qq_mpoly(self._base):
            from _sage_ffmat_poly import _poly_charpoly
            c = _poly_charpoly(self)[::-1]
        else:
            c = self.charpoly().list()
        one, zero = self._base.one(), self._base.zero()
        # Horner: P = A^(n-1) + c_{n-1} A^(n-2) + ... + c_1 I
        I = FFMatrix(self._base, [[one if i == j else zero for j in range(n)] for i in range(n)], n)
        P = I
        for k in range(n - 1, 0, -1):
            P = P * self + self._base(c[k]) * I
        return self._base(-1 if n % 2 == 0 else 1) * P

    def permanent(self):
        """The permanent: the sum over injections sigma of the rows into the
        columns of prod_i self[i, sigma(i)] (m <= n). By Ryser's formula,
        sum over column sets S with |S| <= m of
        (-1)^(m - |S|) binomial(n - |S|, n - m) prod_i sum_{j in S} self[i, j]
        (exponential time, as Sage's, in memory linear in n).

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 1]]).permanent()
            5
        """
        m, n = len(self._rows), self._ncols
        if m > n:
            raise ValueError("must have m <= n, but m (=%d) and n (=%d)" % (m, n))
        from math import comb
        zero = self._base.zero()
        total = zero
        for k in range(m + 1):
            c = self._base(comb(n - k, n - m) * (-1) ** (m - k))
            if not c:
                continue
            for S in itertools.combinations(range(n), k):
                prod = self._base.one()
                for r in self._rows:
                    prod = prod * sum((r[j] for j in S), zero)
                    if not prod:
                        break
                total = total + c * prod
        return total

    def pfaffian(self):
        """The Pfaffian of an alternating matrix (0 for odd size, 1 for the
        empty one), by congruence elimination of 2 x 2 blocks.

        EXAMPLES::

            sage: matrix(GF(101), [[0, 3], [-3, 0]]).pfaffian()
            3
        """
        n = len(self._rows)
        A = [list(r) for r in self._rows]
        if n != self._ncols or any(A[i][i] for i in range(n)) or any(A[i][j] != -A[j][i] for i in range(n) for j in range(i)):
            raise ValueError("self must be alternating, which includes the diagonal entries being 0")
        if n % 2:
            return self._base.zero()

        def swap(a, b):
            A[a], A[b] = A[b], A[a]
            for r in A:
                r[a], r[b] = r[b], r[a]

        def add(i, j, t):
            # row i += t row j, then column i += t column j (a congruence)
            A[i] = [x + t * y for x, y in zip(A[i], A[j])]
            for r in A:
                r[i] = r[i] + t * r[j]

        pf = self._base.one()
        for k in range(0, n, 2):
            j = next((j for j in range(k + 1, n) if A[k][j]), None)
            if j is None:
                return self._base.zero()
            if j != k + 1:
                swap(j, k + 1)
                pf = -pf
            piv = A[k][k + 1]
            pf = pf * piv
            for i in range(k + 2, n):
                if A[k][i]:
                    add(i, k + 1, -A[k][i] / piv)
                if A[k + 1][i]:
                    add(i, k, A[k + 1][i] / piv)
        return pf

    def subdivide(self, row_lines=None, col_lines=None):
        """Divide the matrix into blocks (printed with | and -+- lines).

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2], [3, 4]]); A.subdivide([1], [1]); A
            [1|2]
            [-+-]
            [3|4]
            sage: A.subdivisions()
            ([1], [1])
        """
        _check_mutable(self)
        def norm(x, n):
            if x is None:
                return []
            xs = [x] if isinstance(x, int) else list(x)
            if len(xs) > n + 1:
                raise ValueError("at most one line per boundary")
            return sorted(int(t) for t in xs)
        r, c = norm(row_lines, self.nrows()), norm(col_lines, self._ncols)
        self._subdiv = (r, c) if r or c else None

    def subdivisions(self):
        """(row lines, column lines) of the subdivision.

        EXAMPLES::

            sage: matrix(GF(7), 2, 2).subdivisions()
            ([], [])
        """
        return tuple(list(x) for x in (getattr(self, "_subdiv", None) or ([], [])))

    def minimal_polynomial(self, var="x"):
        """The minimal polynomial (minpoly).

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1, 0], [0, 2, 0], [0, 0, 3]]).minimal_polynomial()
            x^3 + 94*x^2 + 16*x + 89
        """
        if not self.is_square():
            raise ValueError("minimal polynomial not defined for non-square matrices")
        return self.minpoly(var)

    def _numeric_route(self, name, args, kwds):
        # (RDF, CDF, ...: the numpy route of __getattr__)
        return self.__getattr__(name)(*args, **kwds)

    def _split_eigenvalues(self, what, extend=True):
        # [(eigenvalue, algebraic multiplicity)] in Sage's order (that of the
        # charpoly's factorization), when the charpoly splits over the field;
        # the ones in the field for extend=False
        if not self.is_square():
            raise TypeError("self must be square")
        out = []
        if hasattr(self._base, "_split_eigenvalues"):
            return self._base._split_eigenvalues(self.charpoly())
        for g, e in self.charpoly().factor():
            if g.degree() != 1:
                if not extend:
                    continue
                raise NotImplementedError(what)
            out.append((-g[0] / g[1], int(e)))
        return out

    def eigenvalues(self, extend=True, *args, **kwds):
        """The eigenvalues, with multiplicity, in the order of the
        characteristic polynomial's factorization. Where it does not split
        over the field, Sage's eigenvalues live in extension fields, not
        modelled here: NotImplementedError.

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1, 0], [0, 2, 0], [0, 0, 3]]).eigenvalues()
            [3, 2, 2]
            sage: matrix(GF(101), [[0, 1], [3, 0]]).eigenvalues()  # sagebrush only (Sage: [31*z2 + 39, 70*z2 + 62], in GF(101^2))
            Traceback (most recent call last):
            ...
            NotImplementedError: eigenvalues of a matrix whose characteristic polynomial does not split over Finite Field of size 101 are not supported yet (Sage gives them in extension fields)
        """
        if getattr(self._base, "_numeric", False):
            return self._numeric_route("eigenvalues", args, kwds)
        if _qq_mpoly(self._base):
            return _symbolic(self).eigenvalues(**kwds)
        ev = self._splitting()[1] if extend else None
        if ev is not None:
            return [lam for lam, e in ev for _ in range(e)]
        ev = self._split_eigenvalues("eigenvalues of a matrix whose characteristic polynomial does not split over %r are not supported yet (Sage gives them in extension fields)" % self._base, extend)
        return [lam for lam, e in ev for _ in range(e)]

    def _splitting(self):
        """This matrix and None, or, over a number field with an embedding that lacks an eigenvalue, the matrix
        over QQbar, where Sage's eigenvalues are, with [(eigenvalue, multiplicity)]."""
        nf = _sys.modules.get("_sage_nf")
        if nf is None or not nf._nf_embedded(self._base) or not self.is_square():
            return self, None
        from _sage_ffmat import _nf
        return _nf()._over_qqbar(self)

    def derivative(self, *args):
        """The derivative of each entry, a number: the matrix itself for
        order 0, else 0.  args are symbolic variables, each with a number of
        times after it if that isn't 1.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); M = matrix([[a, 1]]); M.derivative(x), M.derivative(x, 0), M.derivative(x, 2)
            ([0 0], [a 1], [0 0])
            sage: M.derivative(x, -1)
            Traceback (most recent call last):
            ...
            ValueError: derivative counts must be nonnegative
        """
        nf = _sys.modules.get("_sage_nf")
        if not (self._base is _sa().AA or self._base is _sa().QQbar or nf is not None and nf._nf_embedded(self._base)):
            raise TypeError("no derivative of the elements of %r" % (self._base,))
        order, last = 0 if args else 1, False
        for v in args:
            if isinstance(v, int):
                if v < 0:
                    raise ValueError("derivative counts must be nonnegative")
                order += v - last
                last = False
            elif v is None or (v.is_symbol() if type(v).__name__ == "Expression" else
                               getattr(v, "_sb_ring_element", False) and v in v.parent().gens()):
                order, last = order + 1, True
            else:
                raise TypeError("argument symb must be a symbol")
        if not order:
            return FFMatrix(self._base, [list(r) for r in self._rows], self._ncols)
        return FFMatrix(self._base, [[0] * self._ncols for _ in self._rows], self._ncols)

    diff = derivative

    def n(self, prec=None, digits=None, algorithm=None):
        """The matrix of the numerical values of the entries.

        EXAMPLES::

            sage: K.<a> = QuadraticField(2); matrix([[a, 1]]).n(digits=5)
            [1.4142 1.0000]
        """
        if getattr(self._base, "_numeric", False):
            return self._numeric_route("n", (), {k: v for k, v in (("prec", prec), ("digits", digits), ("algorithm", algorithm)) if v is not None})
        n = _sa().n
        if not self._rows or not self._ncols:
            return FFMatrix(n(self._base(0), prec=prec, digits=digits).parent(), [[] for _ in self._rows], self._ncols)
        return _sa().matrix([[n(e, prec=prec, digits=digits) for e in r] for r in self._rows])

    numerical_approx = n

    def _square_for(self, side):
        # (Sage's message names the matrix it works on: the transpose for
        # the right eigenvectors)
        if not self.is_square():
            r, c = (self.ncols(), self.nrows()) if side == "right" else (self.nrows(), self.ncols())
            raise TypeError("matrix must be square, not %d x %d" % (r, c))

    def _eigen_data(self, side, what, extend=True):
        """(R, [(eigenvalue, multiplicity, basis of its eigenspace, over R)]): R is this field, or QQbar for a
        number field with an embedding that lacks an eigenvalue."""
        self._square_for(side)
        A = self if side == "right" else self.transpose()
        nf = _sys.modules.get("_sage_nf")
        if extend and nf is not None and nf._nf_embedded(self._base):
            data = _nf()._eigen_kernels(A)
            if data is not None:
                return _sa().QQbar, data
        one = identity_matrix(self._base, self.nrows())
        return self._base, [(lam, e, (A - lam * one)._kernel_basis()) for lam, e in self._split_eigenvalues(what, extend)]

    def _eigenvectors(self, side, extend=True):
        from _sage_ffmat import _frozen
        R, data = self._eigen_data(side, "eigenvectors are not implemented for matrices with eigenvalues that are not in the fraction field of the base ring or in QQbar", extend)
        return [(lam, _Sequence(_frozen(FFVector(R, r)) for r in basis), _sa().Integer(e)) for lam, e, basis in data]

    def eigenvectors_right(self, *args, **kwds):
        """[(eigenvalue, basis of the right eigenspace, multiplicity)].

        EXAMPLES::

            sage: matrix(GF(101), [[1, 2], [2, 1]]).eigenvectors_right()
            [(100, [(1, 100)], 1), (3, [(1, 1)], 1)]
            sage: print(matrix(GF(101), [[1, 2], [2, 1]]).eigenvectors_right())
            [(100, [
            (1, 100)
            ], 1), (3, [
            (1, 1)
            ], 1)]

        Over a number field with an embedding, in QQbar (``J`` has two
        blocks that aren't diagonalizable)::

            sage: K.<a> = QuadraticField(2); A = matrix(K, 4, 4, [a,1,0,1, 1,2,a,0, 0,1,1,3, 1,0,2,a])
            sage: J = matrix(K, 4, 4, [0,1,1,0, a,0,0,1, 0,0,0,1, 0,0,a,0])
            sage: for B in (A, J):
            ....:     ev = B.eigenvectors_right()
            ....:     print([(e, len(vs)) for l, vs, e in ev], all((B.n()*v.n() - l.n()*v.n()).norm() < 1e-9 for l, vs, e in ev for v in vs))
            [(1, 1), (1, 1), (1, 1), (1, 1)] True
            [(2, 1), (2, 1)] True
        """
        if getattr(self._base, "_numeric", False):
            return self._numeric_route("eigenvectors_right", args, kwds)
        if _qq_mpoly(self._base):
            return _symbolic(self).eigenvectors_right(*args, **kwds)
        return self._eigenvectors("right", kwds.get("extend", True))

    def eigenvectors_left(self, *args, **kwds):
        """[(eigenvalue, basis of the left eigenspace, multiplicity)].

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1], [0, 2]]).eigenvectors_left()
            [(2, [(0, 1)], 2)]
        """
        if getattr(self._base, "_numeric", False):
            return self._numeric_route("eigenvectors_left", args, kwds)
        if _qq_mpoly(self._base):
            return _symbolic(self).eigenvectors_left(*args, **kwds)
        return self._eigenvectors("left", kwds.get("extend", True))

    def _eigenspaces(self, side, multiplicity=False, format="all"):
        if format not in ("all", "galois", None):
            raise ValueError("format keyword must be None, 'all' or 'galois', not %s" % format)
        if _qq_mpoly(self._base):
            M = _symbolic(self)
            return (M.eigenspaces_right if side == "right" else M.eigenspaces_left)(algebraic_multiplicity=multiplicity)
        nf = _sys.modules.get("_sage_nf")
        if format == "galois" and nf is not None and nf._nf_embedded(self._base):
            self._square_for(side)
            if any(f.degree() > 1 for f, _ in self.charpoly().factor()):
                raise NotImplementedError("eigenspaces over the field of a root of each factor of the characteristic polynomial (format='galois') are not available over number fields yet; format='all' gives them over QQbar")
        R, data = self._eigen_data(side, "eigenspaces of a matrix whose characteristic polynomial does not split over %r are not supported yet (Sage gives them over extension fields)" % self._base)
        n = self.nrows()
        return _Sequence((lam, _UserSubspace(R, n, basis)) + ((_sa().Integer(e),) if multiplicity else ()) for lam, e, basis in data)

    def eigenspaces_right(self, format="all", var="a", algebraic_multiplicity=False):
        """[(eigenvalue, right eigenspace)], each space with its echelon basis
        as the user basis (Sage's printing).

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1], [0, 3]]).eigenspaces_right()
            [(3,
              Vector space of degree 2 and dimension 1 over Finite Field of size 101
              User basis matrix:
              [1 1]),
             (2,
              Vector space of degree 2 and dimension 1 over Finite Field of size 101
              User basis matrix:
              [1 0])]
        """
        return self._eigenspaces("right", algebraic_multiplicity, format)

    def eigenspaces_left(self, format="all", var="a", algebraic_multiplicity=False):
        """[(eigenvalue, left eigenspace)].

        EXAMPLES::

            sage: print(matrix(GF(101), [[2, 1], [0, 3]]).eigenspaces_left())
            [
            (3, Vector space of degree 2 and dimension 1 over Finite Field of size 101
            User basis matrix:
            [0 1]),
            (2, Vector space of degree 2 and dimension 1 over Finite Field of size 101
            User basis matrix:
            [  1 100])
            ]
        """
        return self._eigenspaces("left", algebraic_multiplicity, format)

    def LU(self, *args, **kwds):
        """(P, L, U) with self = P L U: L unit lower triangular, U in echelon
        form. Over a finite field Sage pivots on the first nonzero entry of
        each column (pivot='nonzero'); format='compact' gives (perm, M), L
        below M's diagonal and U on and above it.

        EXAMPLES::

            sage: P, L, U = matrix(GF(101), [[0, 1], [2, 3]]).LU(); P, L, U
            (
            [0 1]  [1 0]  [2 3]
            [1 0], [0 1], [0 1]
            )
        """
        if getattr(self._base, "_numeric", False):
            import sys
            _sage_rdf = sys.modules.get("_sage_rdf")
            if _sage_rdf is not None and (self._base is _sage_rdf.RDF or self._base is _sage_rdf.CDF):
                # (LAPACK's partial pivoting, as Sage's RDF and CDF LU, which
                # takes no arguments, not even pivot=None or format='plu': the
                # first nonzero pivot of the field's elimination lost an
                # entry of [[1e-20, 1], [1, 1]] in P L U)
                if args:
                    raise TypeError("LU() takes exactly 0 positional arguments (%d given)" % len(args))
                if kwds:
                    raise TypeError("LU() got an unexpected keyword argument '%s'" % next(iter(kwds)))
                return _sage_rdf._LU(self)

        def LU(pivot=None, format="plu"):
            return pivot, format
        pivot, format = LU(*args, **kwds)
        if getattr(self._base, "_numeric", False):
            raise TypeError("base ring of the matrix must be exact, not %s" % (self._base,))
        if pivot == "partial":
            raise TypeError("cannot take absolute value of matrix entries, try 'pivot=nonzero'")
        if pivot not in (None, "nonzero"):
            raise ValueError("pivot strategy must be None, 'partial' or 'nonzero', not %s" % (pivot,))
        if format not in ("plu", "compact"):
            raise ValueError("format must be 'plu' or 'compact', not %s" % (format,))
        m, n = len(self._rows), self._ncols
        M = [list(r) for r in self._rows]
        perm = list(range(m))
        zero, one = self._base.zero(), self._base.one()
        # (step c pivots in column c on the first nonzero entry in rows c
        # and below, as Sage's; a column without one is passed over)
        for c in range(min(m, n)):
            i = next((i for i in range(c, m) if M[i][c]), None)
            if i is None:
                continue
            if i != c:
                M[c], M[i] = M[i], M[c]
                perm[c], perm[i] = perm[i], perm[c]
            inv = one / M[c][c]
            for i in range(c + 1, m):
                if M[i][c]:
                    t = M[i][c] * inv
                    Mi, Mc = M[i], M[c]
                    for j in range(c + 1, n):
                        Mi[j] = Mi[j] - t * Mc[j]
                    Mi[c] = t  # (L's entry, below U's diagonal)
        if format == "compact":
            return tuple(perm), FFMatrix(self._base, M, n)
        P = [[zero] * m for _ in range(m)]
        for i, k in enumerate(perm):
            P[k][i] = one
        L = [[(one if i == j else (M[i][j] if j < i and j < n else zero)) for j in range(m)] for i in range(m)]
        U = [[(M[i][j] if j >= i else zero) for j in range(n)] for i in range(m)]
        return FFMatrix(self._base, P, m), FFMatrix(self._base, L, m), FFMatrix(self._base, U, n)

    def fcp(self, var="x"):
        """The factored characteristic polynomial.

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1, 0], [0, 2, 0], [0, 0, 3]]).fcp()
            (x + 98) * (x + 99)^2
        """
        if not self.is_square():
            raise TypeError("self must be square")
        return self.charpoly(var).factor()

    def _jordan_chains(self, lam):
        # Sage's Jordan chains for the eigenvalue lam: tops v taken from the
        # echelon bases of ker M^s, M = self - lam, from the longest chains
        # down, each independent of ker M^(s-1) and of the longer chains'
        # images at that level; [(length, top)], longest first
        n = self.nrows()
        M = self - lam * identity_matrix(self._base, n)
        ks = [None]
        P = M
        while True:
            K = P._kernel_basis()
            ks.append(K)
            if len(ks) > 2 and len(K) == len(ks[-2]):
                break
            P = P * M
        top = len(ks) - 2 if len(ks) > 2 else 1
        chains = []

        def image(t, v, s):
            w = FFVector(self._base, v)
            for _ in range(t - s):
                w = M * w
            return list(w)

        for s in range(top, 0, -1):
            have = (list(ks[s - 1]) if s > 1 else []) + [image(t, v, s) for t, v in chains if t > s]
            rank = FFMatrix(self._base, have, n).rank() if have else 0
            for v in ks[s]:
                if FFMatrix(self._base, have + [list(v)], n).rank() > rank:
                    chains.append((s, list(v)))
                    have.append(list(v))
                    rank += 1
        chains.sort(key=lambda t: -t[0])
        return M, chains

    def jordan_form(self, base_ring=None, sparse=False, subdivide=True, transformation=False, eigenvalues=None, check_input=True):
        """The Jordan normal form: blocks by eigenvalue (in the eigenvalues'
        order), the larger first, subdivided between blocks; with
        transformation=True, (J, P) with P^-1 self P = J, P's columns the
        Jordan chains as Sage builds them.

        EXAMPLES::

            sage: matrix(GF(101), [[2, 1, 0], [0, 2, 0], [0, 0, 3]]).jordan_form()
            [3|0 0]
            [-+---]
            [0|2 1]
            [0|0 2]
        """
        if base_ring is not None and base_ring is not self._base:
            return self.change_ring(base_ring).jordan_form(None, sparse, subdivide, transformation, eigenvalues, check_input)
        if not self.is_square():
            raise ValueError("Jordan normal form not implemented for non-square matrices.")
        n = self.nrows()
        from _sage_ffmat import _admit_size, _nf_base
        if _nf_base(self._base):
            # The Jordan chains retain bases of up to n successive
            # kernels, as well as the power, change of basis and result.
            _admit_size(self._base, n, n, n + 4)
        try:
            ev = self._split_eigenvalues("")
        except NotImplementedError:
            if hasattr(self._base, "_split_eigenvalues"):
                raise
            raise RuntimeError("Some eigenvalue does not exist in %r." % self._base)
        zero, one = self._base.zero(), self._base.one()
        J = [[zero] * n for _ in range(n)]
        cols, cuts, k = [], [], 0
        for lam, _ in ev:
            M, chains = self._jordan_chains(lam)
            for t, v in chains:
                for i in range(t):
                    J[k + i][k + i] = lam
                    if i:
                        J[k + i - 1][k + i] = one
                if transformation:
                    w = [FFVector(self._base, v)]
                    for _ in range(t - 1):
                        w.append(M * w[-1])
                    cols.extend(list(x) for x in reversed(w))
                k += t
                cuts.append(k)
        Jm = FFMatrix(self._base, J, n)
        if subdivide and len(cuts) > 1:
            Jm.subdivide(cuts[:-1], cuts[:-1])
        if transformation:
            return Jm, FFMatrix(self._base, cols, n).transpose()
        return Jm

    def _invariant_factors(self):
        # the invariant factors of x I - self (its Smith form over F[x]),
        # without the units, each dividing the next
        n = self.nrows()
        R = _ff.PolynomialRing_ff(self._base, "x")
        x = R.gen()
        M = [[(x if i == j else R(0)) - R(self._rows[i][j]) for j in range(n)] for i in range(n)]
        from _sage_matrix_more import polynomial_divisors
        return [d.monic() for d in polynomial_divisors(M, R, n) if d.degree() > 0]

    def rational_form(self, format="right", subdivide=True):
        """The rational canonical (Frobenius) form: a companion block for
        each invariant factor, the smallest first, subdivided between
        blocks; format 'right' (Sage's default), 'bottom', 'left' or 'top'
        places the coefficients, 'invariants' gives the invariant factors'
        coefficient lists.

        EXAMPLES::

            sage: matrix(GF(101), [[5, 0, 0], [0, 5, 1], [0, 0, 5]]).rational_form()
            [ 5| 0  0]
            [--+-----]
            [ 0| 0 76]
            [ 0| 1 10]
        """
        if format not in ("right", "bottom", "left", "top", "invariants"):
            raise ValueError("'format' keyword must be 'right', 'bottom', 'left', 'top' or 'invariants', not %s" % (format,))
        if not self.is_square():
            raise TypeError("matrix must be square, not %s x %s" % (self.nrows(), self.ncols()))
        inv = self._invariant_factors() if self.nrows() else []
        if format == "invariants":
            return [list(d.list()) for d in inv]
        n = self.nrows()
        zero, one = self._base.zero(), self._base.one()
        F = [[zero] * n for _ in range(n)]
        k, cuts = 0, []
        for d in inv:
            c = [-a for a in d.list()[:-1]]  # -c_0, ..., -c_{m-1}
            m = len(c)
            for i in range(m):
                for j in range(m):
                    if format == "right":
                        v = c[i] if j == m - 1 else (one if i == j + 1 else zero)
                    elif format == "bottom":
                        v = c[j] if i == m - 1 else (one if j == i + 1 else zero)
                    elif format == "left":
                        v = c[m - 1 - i] if j == 0 else (one if j == i + 1 else zero)
                    else:
                        v = c[m - 1 - j] if i == 0 else (one if i == j + 1 else zero)
                    F[k + i][k + j] = v
            k += m
            cuts.append(k)
        Fm = FFMatrix(self._base, F, n)
        if subdivide and len(cuts) > 1:
            Fm.subdivide(cuts[:-1], cuts[:-1])
        return Fm

    get_subdivisions = subdivisions
    right_eigenvectors = eigenvectors_right
    left_eigenvectors = eigenvectors_left

    def _uncoerced(self, o, op, left):
        """For self op o (o op self when left) that nothing above took:
        Sage's TypeError when o is a scalar of QQ, or this ring is finite
        (GF(q) or Z/n) and o's parent never meets it (_never_meets): the
        two parents named, or, for a symbolic o times the matrix, Sage's
        symbolic ring's own refusal.  NotImplemented for anything else
        (Python's own refusal, or o's own operator): Z/m with a common
        factor met this ring in _pushout over GF(p) and Z/n."""
        P = _scalar_parent(o)
        if P is None:
            return NotImplemented
        if _nf_ring(self._base):
            r = _nf()._scalar_op(self, o, op, left, P)
            if r is not None:
                return r
        if P is not _sa().QQ:
            # (a Python float or complex keeps Python's refusal: Sage's names
            # their types, and its own matrix class, not parents)
            if not callable(getattr(o, "parent", None)):
                return NotImplemented
            if not isinstance(self._base, (_ff.IntegerModRing_, _ff.FiniteField_ext)) or not _never_meets(P, self._base):
                return NotImplemented
            if P is _sa().SR and op == "*":
                raise TypeError("positive characteristic not allowed in symbolic computations")
        pair = (P, self.parent()) if left else (self.parent(), P)
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % ((op,) + pair))

    def _eigen_roots(self, base_field):
        # (as _sage_matrix.Matrix._eigen_roots; the roots ordered as Sage's
        # factorization orders x - r: multiplicity, then the constant term)
        if not self.is_square():
            raise TypeError("not a square matrix")
        A = self.change_ring(base_field) if base_field is not None else self
        R = A.base_ring()
        if not (hasattr(R, "is_field") and R.is_field()):
            raise ValueError("matrix entries must be from a field")
        if hasattr(R, "is_exact") and not R.is_exact():
            raise ValueError("base field must be exact, but {} is not".format(R))
        import _sage_ff
        ff = isinstance(R, _sage_ff.IntegerModRing_)
        evals = sorted(A.charpoly().roots(), key=lambda t: (t[1], int((-t[0])._v) if ff else -t[0]))
        return A, evals

    def is_diagonalizable(self, base_field=None):
        """Whether self is diagonalizable over its base field (Sage's algorithm).

        EXAMPLES::

            sage: matrix(GF(5), [[1, 2], [3, 4]]).is_diagonalizable()
            False
            sage: matrix(RR, [[1, 2], [3, 4]]).is_diagonalizable()
            Traceback (most recent call last):
            ...
            ValueError: base field must be exact, but Real Field with 53 bits of precision is not
        """
        A, evals = self._eigen_roots(base_field)
        if sum(m for _, m in evals) < self.nrows():
            return False
        n = A.nrows()
        for e, am in evals:
            if am != (A - e * _sa().identity_matrix(A.base_ring(), n)).right_kernel().dimension():
                return False
        return True

    def diagonalization(self, base_field=None):
        """(D, P) with P^-1 self P = D (Sage's algorithm); a ValueError if not diagonalizable.

        EXAMPLES::

            sage: D, P = matrix(GF(5), [[2, 1], [1, 2]]).diagonalization(); D
            [3 0]
            [0 1]
            sage: P
            [1 1]
            [1 4]
        """
        A, evals = self._eigen_roots(base_field)
        if sum(m for _, m in evals) < self.nrows():
            raise ValueError("not diagonalizable over {}".format(A.base_ring()))
        n = A.nrows()
        dia, bas = [], []
        for e, am in evals:
            b = (A - e * _sa().identity_matrix(A.base_ring(), n)).right_kernel().basis()
            if len(b) != am:
                raise ValueError("not diagonalizable")
            dia += [e] * am
            bas += list(b)
        return _sa().diagonal_matrix(A.base_ring(), dia), _sa().matrix(A.base_ring(), [list(v) for v in bas]).transpose()

    def _pivot_kernel(self):
        """The basis of {x : self x = 0} that is the identity in the
        non-pivot columns, as rows."""
        m, piv, d = _echelon(self._rows, self._base, self._ncols)
        at = {p: i for i, p in enumerate(piv)}
        _admit_size(self._base, self._ncols - len(piv), self._ncols)
        one, zero = self._base.one(), self._base.zero()
        return [[-m[at[j]][f] if j in at else one if j == f else zero for j in range(self._ncols)]
                for f in range(self._ncols) if f not in at]

    def _solve_right_complex(self, b, P, check=True):
        """self x = b for a real self and b over the complex field P: x's
        real and imaginary parts solved apart over P's real field."""
        Rr = _real_part_field(P)
        A = self if self._base is Rr else self.change_ring(Rr)
        if isinstance(b, FFMatrix):
            re = A.solve_right(FFMatrix(Rr, [[Rr(x.real()) for x in r] for r in b._rows], b.ncols()), check)
            im = A.solve_right(FFMatrix(Rr, [[Rr(x.imag()) for x in r] for r in b._rows], b.ncols()), check)
            return FFMatrix(P, [[P(u, v) for u, v in zip(r, s)] for r, s in zip(re._rows, im._rows)], re.ncols())
        re = A.solve_right(FFVector(Rr, [Rr(x.real()) for x in b]), check)
        im = A.solve_right(FFVector(Rr, [Rr(x.imag()) for x in b]), check)
        return FFVector(P, [P(u, v) for u, v in zip(re, im)])

    def solve_left(self, b, check=True, *, extend=True):
        """x with x self = b (check and extend as solve_right's).

        EXAMPLES::

            sage: A = matrix(GF(7), [[1, 2], [3, 4]]); A.solve_left(vector(GF(7), [1, 0])) * A
            (1, 0)
        """
        from _sage_matrix import Matrix
        if isinstance(b, (FFMatrix, Matrix)):
            # (its columns checked first: a 0 x 1 one is RDF's [[1]]'s 0 x 1
            # solution, where it was read as a vector of the wrong degree)
            if b.ncols() != self.ncols():
                raise ValueError("number of columns of self must equal number of columns of right-hand side")
            return self.transpose().solve_right(b.transpose(), check, extend=extend).transpose()
        if _vec_base(b) is None:
            b = _rhs_entries(b, self.ncols(), "columns")
        elif len(b) != self.ncols():
            raise ValueError("number of columns of self must equal degree of right-hand side")
        # (a vector keeps its ring, for solve_right's common one)
        return self.transpose().solve_right(b, check, extend=extend)

    def minpoly(self, var="x"):
        """The minimal polynomial (the least degree monic poly killing self).

        EXAMPLES::

            sage: matrix(GF(7), [[2, 0], [0, 2]]).minpoly()
            x + 5
        """
        n = self.nrows()
        R = _ff.PolynomialRing_ff(self._base, var)
        powers = [identity_matrix(self._base, n)]
        for d in range(1, n + 1):
            powers.append(powers[-1] * self)
            vecs = [P.list() for P in powers]
            k = FFMatrix(self._base, vecs).left_kernel()
            if k.dimension() > 0:
                c = k._basis[-1]
                f = R(list(c))
                return f.monic()
        return self.charpoly(var)

    def multiplicative_order(self):
        """The order of an invertible matrix (by the orders of the factors of
        its minimal polynomial).

        EXAMPLES::

            sage: matrix(GF(7), [[1, 2], [3, 4]]).multiplicative_order()
            48
        """
        if not self.is_invertible():
            raise ArithmeticError("self must be invertible")
        n = self.nrows()
        q = int(self._base.order())
        # the order divides  lcm over factors f^e of the minpoly of
        # (q^deg f - 1) p^ceil(log_p e); test the divisors of that bound
        f = self.minpoly()
        p = int(self._base.characteristic())
        bound = 1
        from math import gcd
        for g, e in f.factor():
            t = q ** g.degree() - 1
            pe = 1
            while pe < e:
                pe *= p
            v = t * pe
            bound = bound * v // gcd(bound, v)
        o = bound
        one = identity_matrix(self._base, n)
        for r, e in _ff._factor_int(bound):
            for _ in range(e):
                if self ** (o // r) == one:
                    o //= r
                else:
                    break
        return _sa().Integer(o)

    def _rdivide(self, o):
        # a number over a square matrix: X with X*M = c times the identity,
        # c times the inverse, as Sage solves it (2/M over GF(7))
        c = self._scalar(o)
        if c is None:
            # (a complex number over a real numerical matrix: in the complex
            # field, CDF(1, 2)/matrix(RDF, ...) over CDF as Sage)
            # (a Python complex is refused, as Sage: complex(1, 2)/M fails there)
            F = _pushout(self._base, o)
            if F is None or _complex_kind(o) is None or type(o) is complex:
                return NotImplemented
            c = F(o)
        n = len(self._rows)
        k = _complex_kind(c)
        if c == 0 and k is not None and not k[0] and n == self._ncols:
            # (an MPFR complex 0, CC(0), over a real matrix: Sage solves in CC,
            # where 0 solves X*M = 0 even for a singular M; CDF(0) over RDF is
            # numpy's solve, and its LinAlgError, as Sage)
            _admit_size(c.parent(), n, n)
            return FFMatrix(c.parent(), [[c.parent().zero()] * n for _ in range(n)], n)
        if type(self._base).__name__ == "RealDoubleField_":
            if n != self._ncols:
                raise TypeError("unsupported operand parent(s) for /: '%s' and '%s'" % (_sa().parent(o), self.parent()))
            import _sage_rdf
            return _sage_rdf._scalar_over(c, self)
        if c == 0 and isinstance(o, (int, _F)) and not isinstance(o, bool):
            # (an exact 0: X = 0 solves X*M = 0, any shape, as Sage; n x n,
            # its size checked first: a tall matrix's is larger than itself)
            _admit_size(self._base, n, n)
            return FFMatrix(self._base, [[c] * n for _ in range(n)], n)
        if n != self._ncols:
            raise TypeError("unsupported operand parent(s) for /: '%s' and '%s'" % (_sa().parent(o), self.parent()))
        if c == 0:
            # (0 = X*M has the solution 0, in c's field: zeros, not c times
            # the inverse's signed zeros; the size of M itself)
            _admit_size(c.parent(), n, n)
            return FFMatrix(c.parent(), [[c.parent().zero()] * n for _ in range(n)], n)
        from numpy.linalg import LinAlgError
        try:
            inv = self.inverse()
        except (ZeroDivisionError, LinAlgError):
            raise ValueError("matrix equation has no solutions") from None
        return inv * c


class FFVectorMethods:
    """FFVector's methods loaded on first use (copied onto FFVector)."""

    def numerical_approx(self, prec=None, digits=None, algorithm=None):
        """The vector of the entries' numerical approximations (also n, N).

        EXAMPLES::

            sage: vector([AA(2).sqrt(), 1]).n(20)
            (1.4142, 1.0000)
        """
        return _sa().vector([_sa().numerical_approx(x, prec=prec, digits=digits) for x in self._e])

    n = N = numerical_approx

    def dict(self):
        """The nonzero entries, by position.

        EXAMPLES::

            sage: vector(GF(7), [1, 0, 3]).dict()
            {0: 1, 2: 3}
        """
        return {i: x for i, x in enumerate(self._e) if x}

    def subs(self, *args, **kwds):
        """The vector with subs of each entry.

        EXAMPLES::

            sage: vector([AA(2).sqrt(), 1]).subs(x=1)
            (1.414213562373095?, 1)
            sage: x, y = QQ['x,y'].gens(); vector([x, y]).subs({x: 2}), vector([1/x, y]).subs(x=2, y=x)
            ((2, y), (1/2, x))
        """
        if not _has_variables(self._base) or not len(self._e):
            return FFVector(self._base, self._e)
        from _sage_ffmat_poly import _after_subs, _substituted
        e = _substituted(self._e, args, kwds)
        P = _after_subs(self._base, e)
        return _sa().vector(e) if P is None else _sa().vector(P, e)

    def inner_product(self, other):
        """sum self[i] * other[i] (no conjugation over a finite field).

        EXAMPLES::

            sage: vector(GF(101), [1, 0, 3]).inner_product(vector(GF(101), [2, 5, 0]))
            2
        """
        return self.dot_product(other)

    def pairwise_product(self, other):
        """The vector of products self[i] * other[i].

        EXAMPLES::

            sage: vector(GF(101), [1, 0, 3]).pairwise_product(vector(GF(101), [2, 5, 7]))
            (2, 0, 21)
        """
        o = _vec_base(other)
        if o is not self._base or len(other) != len(self):
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self.parent(), other.parent()))
        return FFVector(self._base, [a * b for a, b in zip(self._e, other)])

    def outer_product(self, other):
        """The matrix with entries self[i] * other[j].

        EXAMPLES::

            sage: vector(GF(101), [1, 3]).outer_product(vector(GF(101), [2, 5]))
            [ 2  5]
            [ 6 15]
        """
        o = [self._base(x) for x in other]
        return FFMatrix(self._base, [[a * b for b in o] for a in self._e], len(o))

    def monic(self):
        """self divided by its first nonzero entry (the zero vector as it is).

        EXAMPLES::

            sage: vector(GF(101), [0, 2, 5]).monic()
            (0, 1, 53)
        """
        for a in self._e:
            if a:
                inv = 1 / a
                return FFVector(self._base, [x * inv for x in self._e])
        return FFVector(self._base, self._e)

    def normalized(self, p=2):
        """self divided by its p-norm; over a finite field there is no
        absolute value, so Sage's ArithmeticError.

        EXAMPLES::

            sage: vector(GF(101), [1, 2]).normalized()
            Traceback (most recent call last):
            ...
            ArithmeticError: absolute value not defined on integers modulo n.
        """
        if getattr(self._base, "_numeric", False):
            return self / self.norm(p)
        raise ArithmeticError("absolute value not defined on integers modulo n.")

    def lift(self):
        """The vector over ZZ of the representatives in [0, p).

        EXAMPLES::

            sage: vector(GF(101), [1, 100]).lift()
            (1, 100)
            sage: _.parent()
            Ambient free module of rank 2 over the principal ideal domain Integer Ring
        """
        return _sa().vector(_sa().ZZ, [int(x) for x in self._e])

    def lift_centered(self):
        """The vector over ZZ of the representatives in (-p/2, p/2].

        EXAMPLES::

            sage: vector(GF(101), [100, 51, 50, 0]).lift_centered()
            (-1, -50, 50, 0)
        """
        if not isinstance(self._base, _ff.IntegerModRing_):
            raise NotImplementedError("lift_centered of a vector over %r is not supported yet" % self._base)
        n = self._base._n
        return _sa().vector(_sa().ZZ, [int(x) - n if 2 * int(x) > n else int(x) for x in self._e])

    def concatenate(self, other):
        """self followed by other's entries, over the same field.

        EXAMPLES::

            sage: vector(GF(101), [1, 0]).concatenate(vector(GF(101), [3]))
            (1, 0, 3)
        """
        if _vec_base(other) is not self._base:
            raise TypeError("unable to find a common ring for all elements")
        return FFVector(self._base, self._e + list(other))


def _matrix_divide(A, B):
    """A / B for a matrix B (A a matrix or a vector): X with X*B = A, as
    Sage's B.solve_left(A), over the ring where A and B meet (Sage's
    TypeError where there is none).

    EXAMPLES::

        sage: matrix(QQ, [[1, 2], [3, 4]]) / matrix(QQ, [[2, 1], [1, 1]])
        [-1  3]
        [-1  5]
        sage: vector(QQ, [1, 2]) / matrix(QQ, [[2, 1], [1, 1]])
        (-1, 3)
    """
    RA, RB = A.base_ring(), B.base_ring()
    # (B's ring first: of RDF and RR, or CDF and CC, B's, as Sage's
    # B.solve_left(A): matrix(RR, ...)/matrix(RDF, ...) is over RDF)
    R = RA if RA is RB else _vector_pushout(RB, RA)
    if R is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (RB, RA))
    from _sage_matrix import Matrix
    is_mat = isinstance(A, (Matrix, FFMatrix))
    kr, kb = _num_kind(R), _num_kind(RB)
    if kr is not None and kr[0] and kb is not None and not kb[0]:
        # (a complex numerator over a real numerical matrix: its real and
        # imaginary parts solved apart over B's field, as a complex solve of
        # a real matrix does; numpy here has no complex solve)
        def part(f):
            if is_mat:
                return FFMatrix(RB, [[RB(f(R(x))) for x in r] for r in A.rows()], A.ncols())
            return _sa().vector(RB, [RB(f(R(x))) for x in A])
        Xr, Xi = B.solve_left(part(lambda z: z.real())), B.solve_left(part(lambda z: z.imag()))
        if is_mat:
            return FFMatrix(R, [[R(a, b) for a, b in zip(r, s)] for r, s in zip(Xr.rows(), Xi.rows())], Xr.ncols())
        return _sa().vector(R, [R(a, b) for a, b in zip(Xr, Xi)])
    if RB is not R:
        B = B.change_ring(R)
    if RA is not R:
        A = A.change_ring(R) if is_mat else _sa().vector(R, list(A))
    return B.solve_left(A)


def _integral_index(x):
    """A float as an index: an integral one (the rest was cut to an integer)."""
    if x != x or x in (float("inf"), float("-inf")) or x != int(x):
        raise TypeError("cannot convert non-integral float to integer")
    return int(x)


# ---- solving, for FFMatrix.solve_right: one common ring for both sides

def _solve_ring(R, S):
    """The ring in which a system with a matrix over R and a right-hand side
    over S is solved: their common parent, or Sage's TypeError when they have
    none (the right-hand side was converted into R, so GF(3)'s 2 became
    GF(5)'s).  NotImplementedError where sagebrush doesn't know it."""
    if R is S or R == S:
        return R
    a, b = _ring_class(R), _ring_class(S)
    if "mod" in (a, b) and "SR" in (a, b):
        raise TypeError("positive characteristic not allowed in symbolic computations")
    ka, kb = _real_numeric_kind(R), _real_numeric_kind(S)
    if ka and kb and None in (a, b):
        # (a rounding other than to nearest: the lower precision, the left
        # one on a tie, rounding as it does)
        return S if kb < ka else R
    try:
        P = _vector_pushout(R, S)
    except NotImplementedError:
        for X, Y in ((R, S), (S, R)):
            if _coerces(Y, X):
                return X
        raise NotImplementedError("solving a system over %r and %r is not available in sagebrush yet" % (R, S)) from None
    if P is None:
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (R, S))
    return P


def _coerces(R, S):
    """Whether R is known to coerce into S (ZZ and, in characteristic 0, QQ
    into every ring; else as S says)."""
    a = _ring_class(R)
    if a == "ZZ" or a == "QQ" and hasattr(S, "characteristic") and not S.characteristic():
        return True
    f = getattr(S, "has_coerce_map_from", None)
    try:
        return bool(f(R)) if f is not None else False
    except (TypeError, ValueError, NotImplementedError, AttributeError):
        return False


def _over(P, b):
    """The matrix or vector b with its entries in P, a ring with elements of
    its own where b's ring coerces into it."""
    R = b.base_ring()
    if R is P:
        return b
    try:
        if hasattr(b, "nrows"):
            _admit_size(P, b.nrows(), b.ncols())
            return FFMatrix(P, [_in_ring(P, r, R) for r in b._rows], b.ncols())
        return FFVector(P, _in_ring(P, b, R))
    except TypeError:
        raise NotImplementedError("solving a system over %r and %r is not available in sagebrush yet" % (R, P)) from None


def _solve_over(A, b, P, check):
    """A x = b solved over P, the ring where A (over any ring) and b meet."""
    if P is _sa().SR:
        import _sage_matrix
        import _sage_matrix_sr
        from _sage_ffmat import _symbolic
        a = _sage_matrix.Matrix(P, [[_symbolic(x) for x in r] for r in A._rows], A.ncols())
        if hasattr(b, "nrows"):
            c = _sage_matrix.Matrix(P, [[_symbolic(x) for x in r] for r in b._rows], b.ncols())
        else:
            c = _sage_matrix.Vector([_symbolic(x) for x in b])
            c._ring = P
        return _sage_matrix_sr.solve_right(a, c, check)
    k = _num_kind(P)
    if k is not None and k[0]:
        # (a real or exact matrix against a complex right-hand side: its real
        # and imaginary parts solved apart over the real field of the
        # pushout, where CDF's own solve is not here)
        r, ka = A._base, _num_kind(A._base)
        if ka is not None and not ka[0] or r is _sa().ZZ or r is _sa().QQ:
            return _over(_real_part_field(P), A)._solve_right_complex(_over(P, b), P, check)
    return _over(P, A).solve_right(_over(P, b), check)


_NO_SOLUTION = "matrix equation has no solutions"


def _solve_unchecked(A, b):
    """A.solve_right(b, check=False): a solution when there is one, else that
    of A's first independent rows."""
    try:
        return A.solve_right(b)
    except ValueError as e:
        R = A._base
        k = _num_kind(R)
        double = k is not None and k[1]
        # (numpy's LinAlgError for a singular square matrix: Sage's too over RDF)
        singular = type(e).__name__ == "LinAlgError" and not double
        if str(e) != _NO_SOLUTION and not singular or _mod_ring(R) and _is_composite(R):
            raise
        if double:
            raise NotImplementedError("solve_right(check=False) of a system over %r without a solution (least squares) is not available in sagebrush yet" % (R,)) from None
    keep = A.transpose().pivots()
    a = FFMatrix(R, [A._rows[i] for i in keep], A.ncols())
    if isinstance(b, FFMatrix):
        return a._solve_field(FFMatrix(R, [b._rows[i] for i in keep], b.ncols()))
    b = list(b)
    return a._solve_field(FFVector(R, [b[i] for i in keep]))


def _is_composite(R):
    return hasattr(R, "is_field") and not R.is_field()


def _solve_modular(A, b):
    """A x = b over Z/N, N not prime: by elimination while the pivots are
    units, else as the integral system A x + N y = b (one solution of
    several, then: Sage's can be another)."""
    try:
        return A._solve_field(b)
    except ZeroDivisionError:
        pass
    from _sage_matrix import Matrix, _shape
    from _sage_matrix_more import solve_integral
    R, m, n = A._base, A.nrows(), A.ncols()
    N, ZZ = int(R.order()), _sa().ZZ
    _shape(n + m, 2 * m + n)
    M = Matrix(ZZ, [[int(x) for x in r] + [N if i == j else 0 for j in range(m)] for i, r in enumerate(A._rows)], n + m)
    mat = isinstance(b, FFMatrix)
    xs = [x[:n] for x in solve_integral(M, [[int(x) for x in c] for c in (b.columns() if mat else [b])])]
    if mat:
        return FFMatrix(R, [[x[i] for x in xs] for i in range(n)], len(xs))
    return FFVector(R, xs[0])


class FFVectorSpaceMethods:
    """FFVectorSpace's and FFSubspace's methods loaded on first use (copied
    onto FFVectorSpace by _sage_ffmat._load_more; not instantiated)."""

    def _item(self, n):
        """self[n]: see __getitem__."""
        card = int(self.cardinality())
        if isinstance(n, slice):
            # only the elements asked for (a range is lazy): K[0:2] of a large
            # space doesn't enumerate the whole space
            self._listed = True
            return [self[i] for i in range(card)[n]]
        n = int(_sa().ZZ(n)) if not isinstance(n, float) else _integral_index(n)
        if n < 0:
            n += card
            if n < 0:
                raise IndexError("index out of range")
        if n >= card:
            # (Sage's two messages: of the space, or of its list once it has one)
            raise ValueError("the %s must be in the range from 0 to %d" % ("value" if self._listed else "rank", card - 1))
        q = int(self._base.order())
        cs = []
        while n:
            cs.append(n % q)
            n //= q
        if isinstance(self._base, _ff.IntegerModRing_):
            cs = [self._base(c) for c in cs]   # (listed as 0, 1, ..., without making the list)
        elif cs:
            els = _field_elements(self._base)
            cs = [els[c] for c in cs]
        return self._combination(cs)

    def intersection(self, other):
        """The intersection with another subspace of the same ambient space.

        EXAMPLES::

            sage: V = VectorSpace(GF(5), 3); U = V.subspace([[1, 0, 0], [0, 1, 0]]); W = V.subspace([[1, 1, 1], [0, 0, 1]])
            sage: U.intersection(W)
            Vector space of degree 3 and dimension 1 over Finite Field of size 5
            Basis matrix:
            [1 1 0]
        """
        if not hasattr(other, "_same_ambient") or not self._same_ambient(other):
            raise ArithmeticError("self and other must have the same ambient space.")
        if other.dimension() == self._n:
            return self
        if self.dimension() == self._n:
            return other
        # (x U = y W exactly when (x, -y) is in the left kernel of U on top of
        # W; the vectors x U are the intersection)
        A, B = self._basis_rows(), other._basis_rows()
        if not A or not B:
            return FFSubspace(self._base, self._n, [])
        ker = FFMatrix(self._base, A + B, self._n).left_kernel_matrix()
        k = len(A)
        X = FFMatrix(self._base, [r[:k] for r in ker._rows], k) * FFMatrix(self._base, A, self._n)
        return FFSubspace(self._base, self._n, X._rows)

    def is_subspace(self, other):
        """Whether self is contained in other.

        EXAMPLES::

            sage: V = VectorSpace(GF(5), 2); U = V.subspace([[1, 2]]); U.is_subspace(V), V.is_subspace(U)
            (True, False)
        """
        if not hasattr(other, "_same_ambient") or not self._same_ambient(other):
            return False
        if other.dimension() == self._n:
            return True
        if self.dimension() > other.dimension():
            return False
        B = other._basis_rows()
        return len(_echelon(B + self._basis_rows(), self._base, self._n, want_rows=False)[1]) == len(B) if B else True

    is_submodule = is_subspace

    def subspace_with_basis(self, basis):
        """The subspace with the given (independent) vectors as its basis.

        EXAMPLES::

            sage: S = VectorSpace(GF(5), 2).subspace_with_basis([[2, 2]]); S
            Vector space of degree 2 and dimension 1 over Finite Field of size 5
            User basis matrix:
            [2 2]
            sage: S.echelonized_basis_matrix(), S == VectorSpace(GF(5), 2).subspace([[1, 1]]), S.coordinates([1, 1])
            ([1 1], True, [3])
        """
        S = self._user_space(basis)
        if not S.is_subspace(self):
            raise ArithmeticError("The given basis does not generate a submodule of self.")
        return S

    def span_of_basis(self, basis):
        """The subspace of the ambient space with the given (independent) vectors as its basis."""
        return self._user_space(basis)

    def _user_space(self, basis):
        S = _UserSubspace(self._base, self._n, self._generators(basis))
        if len(S._echelon_rows()) != len(S._basis):
            raise ValueError("the given basis vectors must be linearly independent")
        return S

    def echelonized_basis_matrix(self):
        """The echelonized basis as the rows of a matrix."""
        M = FFMatrix(self._base, self._echelon_rows(), self._n)
        M.set_immutable()
        return M

    def echelonized_basis(self):
        """The echelonized basis."""
        out = [FFVector(self._base, r) for r in self._echelon_rows()]
        for v in out:
            v._space = self
            v.set_immutable()
        return _Basis(out)

    def coordinates(self, v, check=True):
        """The coefficients of v in the basis.  With check=False v isn't
        required to be in the space: the coefficients are those that agree
        with v in the pivot columns.

        EXAMPLES::

            sage: U = VectorSpace(GF(5), 2).subspace([[1, 2]]); U.coordinates([3, 1]), U.coordinate_vector([3, 1])
            ([3], (3))
            sage: U.coordinates([0, 1])
            Traceback (most recent call last):
            ...
            ArithmeticError: vector is not in free module
            sage: U.coordinates([1, 0], check=False)
            [1]
        """
        e = self.ambient_vector_space()(v)
        B = FFMatrix(self._base, self._basis_rows(), self._n)
        try:
            return list(B.solve_left(e, check))
        except ValueError:
            raise ArithmeticError("vector is not in free module") from None

    def coordinate_vector(self, v, check=True):
        """The coefficients of v in the basis, as a vector."""
        return FFVector(self._base, self.coordinates(v, check))

    def linear_combination_of_basis(self, v):
        """The combination of the basis vectors with coefficients v (of a
        subspace's first ones, when v is shorter than the basis).

        EXAMPLES::

            sage: VectorSpace(GF(5), 2).subspace([[1, 2]]).linear_combination_of_basis([3])
            (3, 1)
        """
        cs = [self._base(c) for c in v]
        if not isinstance(self, FFSubspace) and len(cs) != self._n:
            raise TypeError("x must be a list of the right length")
        if len(cs) > self.dimension():
            raise ValueError("length of v must be at most the number of rows of self")
        return self._combination(cs)

    def gen(self, i=0):
        """The i-th basis vector.

        EXAMPLES::

            sage: VectorSpace(GF(5), 2).subspace([[1, 2]]).gen(0)
            (1, 2)
        """
        g = self.gens()
        if not 0 <= i < len(g):
            raise ValueError("Generator %s not defined." % (i,))
        return g[i]

    def ngens(self):
        """The number of basis vectors."""
        return self.dimension()

    def rank(self):
        """The dimension."""
        return self.dimension()

    def list(self):
        """The elements, in iteration order."""
        self._listed = True
        return [v for v in self]

    def an_element(self):
        """The first basis vector (the zero vector if there is none)."""
        g = self.gens()
        return g[0] if g else self.zero()

    def is_full(self):
        """Whether the subspace is the whole ambient space."""
        return self.dimension() == self._n

    def is_ambient(self):
        """Whether this is the ambient space F^n itself, not a subspace."""
        return not isinstance(self, FFSubspace)

    def is_finite(self):
        """Whether the space has finitely many elements."""
        return self.dimension() == 0 or bool(self._base.characteristic())
