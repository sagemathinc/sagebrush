"""sympy.Matrix in Sagebrush: a matrix of expressions, with jacobian, subs and
conversion to a NumPy array."""

import sympy as _s


class Matrix(object):
    """Matrix([[a, b], [c, d]]) by rows, or Matrix([f, g]) for a column."""

    __slots__ = ("rows", "cols", "_m")

    def __init__(self, data):
        cols = None
        if isinstance(data, Matrix):
            rows, cols = [list(r) for r in data._m], data.cols
        elif hasattr(data, "ndim") and hasattr(data, "tolist"):
            # (a NumPy array as SymPy reads one: 1-D a column, (0, 1) when empty; 2-D its rows, its shape kept)
            if data.ndim not in (1, 2):
                raise NotImplementedError("SymPy supports just 1D and 2D matrices")
            # (its own elements, not tolist()'s Python values: a float32 entry is refused as by sympify, not
            # widened to a float64, and a NumPy bool is no number)
            rows = [[x] for x in data] if data.ndim == 1 else [list(r) for r in data]
            cols = 1 if data.ndim == 1 else data.shape[1]
        elif not _is_sequence(data):
            # (an iterator, a set, a dict or a string is no matrix data in SymPy; a range or any indexable is)
            raise TypeError("\nData type not understood; expecting list of lists or lists of values.")
        else:
            data = list(data)
            if data and all(_is_sequence(r) for r in data):
                rows = [list(r) for r in data]
            elif data and any(_is_sequence(r) for r in data):
                raise ValueError("expecting list of lists")
            else:
                rows = [[x] for x in data]
        if rows and len(set(len(r) for r in rows)) != 1:
            raise ValueError("mismatched dimensions")
        if any(_is_sequence(x) or _object_scalar(x) for r in rows for x in r):
            # (an entry that is itself a sequence, Matrix([np.array([[1], [2]])]), or a 0-d object array: SymPy keeps
            # it whole, a non-Expr entry it deprecates; never flattened or unwrapped into another value)
            raise NotImplementedError("a Matrix entry that is a sequence or an object array (SymPy's deprecated "
                                      "non-Expr entry) is not part of Sagebrush's sympy, which covers %s" % _s._COVERED)
        self._m = [[_s.sympify(x) for x in r] for r in rows]
        self.rows = len(rows)
        self.cols = cols if cols is not None else len(rows[0]) if rows else 0

    @property
    def shape(self):
        return (self.rows, self.cols)

    def __len__(self):
        return self.rows * self.cols

    def __iter__(self):
        for r in self._m:
            for x in r:
                yield x

    def __getitem__(self, k):
        # (as SymPy's: M[i, j] an entry, a slice or a list of indices in either place a Matrix, M[:, 0] a
        # column; M[k] the flat entry, M[a:b] a list of them)
        if isinstance(k, tuple):
            i, j = k
            if isinstance(i, (slice, list)) or isinstance(j, (slice, list)):
                rows, cols = _indices(i, self.rows), _indices(j, self.cols)
                # (index lists can repeat entries: the result's cells are admitted before it is built, up to the
                # source's own size or 65536, whichever is larger)
                if len(rows) * len(cols) > max(self.rows * self.cols, 1 << 16):
                    raise MemoryError("Matrix indexing would build %d x %d entries from a %d x %d matrix"
                                      % (len(rows), len(cols), self.rows, self.cols))
                return _sized([[self._m[r][c] for c in cols] for r in rows], len(rows), len(cols))
            return self._m[_index(i, self.rows)][_index(j, self.cols)]
        if isinstance(k, slice):
            return list(self)[k]
        n = len(self)
        i = _index(k, n, "index out of range")
        return self._m[i // self.cols][i % self.cols]

    def tolist(self):
        return [list(r) for r in self._m]

    def applyfunc(self, f):
        return _sized([[f(x) for x in r] for r in self._m], self.rows, self.cols)

    def subs(self, *args):
        # (each entry, a number too: Matrix([2, X]).subs(2, 5) has 5, as SymPy's)
        return _sized([[x.subs(*args) for x in r] for r in self._m], self.rows, self.cols)

    def jacobian(self, X):
        """The Jacobian of this vector of functions with respect to the
        symbols X (a Matrix or a list): row i holds f_i's derivatives."""
        # (X read as a Matrix first, then each a row or a column, as SymPy checks them: an empty list is a 0x0
        # Matrix, refused; an empty NumPy vector a 0x1 column, a Jacobian with no columns)
        if not isinstance(X, Matrix):
            X = Matrix(X)
        if self.rows != 1 and self.cols != 1:
            raise TypeError("``self`` must be a row or a column matrix")
        if X.rows != 1 and X.cols != 1:
            raise TypeError("X must be a row or a column matrix")
        vs = list(X)
        # (one row per function and one column per variable, either count 0 too: an empty receiver with [X, Y]
        # is 0x2, as SymPy's)
        return _sized([[_s.diff(f, v) for v in vs] for f in self], len(self), len(vs))

    def __eq__(self, other):
        return isinstance(other, Matrix) and self.shape == other.shape and all(a == b for a, b in zip(self, other))

    def __ne__(self, other):
        return not self.__eq__(other)

    __hash__ = None

    def __array__(self, dtype=None, copy=None):
        # (SymPy's matrix2numpy: an array of the matrix's shape, (0, 0) for Matrix([]), each entry assigned, so
        # an integer is converted exactly, not through a float)
        import numpy as np
        if copy is not None and not copy:
            raise TypeError("Cannot implement copy=False when converting Matrix to ndarray")
        a = np.empty(self.shape, dtype=object if dtype is None else dtype)
        entries = a.dtype.kind == "O"
        for i, r in enumerate(self._m):
            for j, x in enumerate(r):
                a[i, j] = x if entries or not isinstance(x, int) else int(x)
        return a

    def _entry(self, x, latex):
        if isinstance(x, _s.Expr):
            return x._latex() if latex else str(x)
        if isinstance(x, float):
            return _s._latex_float(float(x)) if latex else repr(x)
        return str(x)

    def __str__(self):
        if not self.rows or not self.cols:
            return "Matrix(%d, %d, [])" % self.shape
        return "Matrix([%s])" % ", ".join("[%s]" % ", ".join(self._entry(x, False) for x in r) for r in self._m)

    __repr__ = __str__

    def _latex(self):
        body = "\\\\".join(" & ".join(self._entry(x, True) for x in r) for r in self._m)
        return "\\left[\\begin{matrix}%s\\end{matrix}\\right]" % body

    def _repr_latex_(self):
        return "$\\displaystyle %s$" % self._latex()


def _is_sequence(x):
    """Whether x is a sequence as SymPy's Matrix reads one: indexable, not a
    string or a dict (a list, tuple, range, deque, bytes, a 1-D array; a 0-d
    array is an entry)."""
    return (hasattr(x, "__getitem__") and not isinstance(x, (str, dict, Matrix))
            and getattr(x, "ndim", 1) != 0)


def _object_scalar(x):
    """Whether x is a 0-d NumPy array of objects (np.array(X, dtype=object)),
    by its type, NumPy's ndarray: a symbol that only carries such attributes
    is no array.  numpy is never imported for it (a script named numpy.py
    would be)."""
    def numpy_ndarray(t):
        # (read from the class's own dict, past any metaclass, and its module as its own string value, not its
        # display; a class whose metadata can't be read at all is no NumPy array)
        try:
            name = type.__dict__["__name__"].__get__(t)
            if type(name) is not str or not str.__eq__(name, "ndarray"):
                return False
            d = type.__dict__["__dict__"].__get__(t)
            mod = d["__module__"] if "__module__" in d else type.__dict__["__module__"].__get__(t)
        except Exception:
            return False
        return type(mod) is str and str.split(mod, ".")[0] == "numpy"
    try:
        if not any(numpy_ndarray(t) for t in type.__dict__["__mro__"].__get__(type(x))):
            return False
        return getattr(x, "ndim", None) == 0 and getattr(getattr(x, "dtype", None), "kind", None) == "O"
    except Exception:
        return False


def _sized(rows, nrows, ncols):
    """A Matrix of these rows, its shape given (a slice can have no rows)."""
    m = Matrix(rows)
    m.rows, m.cols = nrows, ncols
    return m


def _index(i, n, msg=None):
    """Index i of an axis of length n, a negative one from the end."""
    import operator
    try:
        k = operator.index(i)
    except TypeError:
        raise IndexError("Invalid index a[%r]" % (i,))
    if k < 0:
        k += n
    if not 0 <= k < n:
        raise IndexError(msg or "Index out of range: a[%s]" % (k,))
    return k


def _indices(i, n):
    if isinstance(i, slice):
        return list(range(*i.indices(n)))
    if isinstance(i, list):
        return [_index(k, n) for k in i]
    return [_index(i, n)]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
