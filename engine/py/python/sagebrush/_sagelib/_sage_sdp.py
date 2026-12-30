"""Semidefinite programming, as Sage's SemidefiniteProgram: a linear function
of real variables is maximized or minimized under linear matrix inequalities
A_1*x[1] + ... + A_m*x[m] <= C, which say that C minus the left side is
positive semidefinite.  An interior point method solves the program and its
dual (engine/algo-cones-sdp-ipm, through lib/_packs/cones_sdp_ipm.py).

Written from Sage's reference manual (Numerical Optimization, Semidefinite
Programming) and its printed answers.

EXAMPLES::

    sage: p = SemidefiniteProgram(); x = p.new_variable()
    sage: a1 = matrix([[1, 2], [2, 3]]); a2 = matrix([[1, 1], [1, 1]])
    sage: p.set_objective(x[1] + 5*x[2])
    sage: p.add_constraint(a1*x[1] + a2*x[2] <= matrix([[1, -1], [-1, 1]]))
    sage: p.solve()  # abs tol 1e-6
    16.2
"""

from _sage_milp import _CHAIN, LinearConstraint, LinearFunction

# What two entries across the diagonal may differ by, relative to the matrix's
# largest: the rounding in a product such as Q.T*D*Q.
_ASYMMETRY = 1e-12

# CVXOPT's options, by which Sage sets its solver's parameters.
_PARAMETERS = {"show_progress": False, "maxiters": None, "abstol": 1e-8, "reltol": 1e-8, "feastol": 1e-8, "refinement": 1}


def _sa():
    import sage_all
    return sage_all


class SDPSolverException(RuntimeError):
    """Raised when a semidefinite program has no solution, or none was found.

    EXAMPLES::

        sage: from sage.numerical.sdp import SDPSolverException
        sage: p = SemidefiniteProgram(); x = p.new_variable()
        sage: p.add_constraint(matrix([[1]])*x[0] <= matrix([[1]])); p.set_objective(-x[0])
        sage: try:
        ....:     p.solve()
        ....: except SDPSolverException as e:
        ....:     print(e)
        the objective is unbounded, or the constraints have no solution
    """


# ------------------------------------------------------------------ matrices

class _Sparse:
    """The nonzero entries of a real n x n matrix: their places i*n + j, in
    order, and values."""

    def __init__(self, n, at, v):
        self.n, self.at, self.v = n, at, v

    @staticmethod
    def of(m):
        import numpy as np
        if m.nrows() != m.ncols():
            raise ValueError("the matrices of a semidefinite program must be square, not %d x %d" % (m.nrows(), m.ncols()))
        a = np.array([float(e) for e in m.list()], dtype=float)
        if not np.isfinite(a).all():
            raise ValueError("the matrices of a semidefinite program must have finite entries")
        at = np.flatnonzero(a)
        return _Sparse(m.nrows(), at, a[at])

    @staticmethod
    def identity(n, c):
        import numpy as np
        return _Sparse(n, np.arange(n if c else 0) * (n + 1), np.full(n if c else 0, float(c)))

    def __mul__(self, c):
        # (a factor 0 leaves no entries)
        return _Sparse(self.n, self.at, self.v * c) if c else _Sparse(self.n, self.at[:0], self.v[:0])

    def __add__(self, o):
        import numpy as np
        if not len(o.at):
            return self
        if not len(self.at):
            return o
        at, back = np.unique(np.concatenate([self.at, o.at]), return_inverse=True)
        v = np.bincount(back, weights=np.concatenate([self.v, o.v]), minlength=len(at))
        return _Sparse(self.n, at[v != 0], v[v != 0])

    def transpose(self):
        import numpy as np
        at = self.at % self.n * self.n + self.at // self.n
        order = np.argsort(at)
        return _Sparse(self.n, at[order], self.v[order])

    def symmetric(self):
        """(self + its transpose) / 2, or None if they are not equal up to rounding."""
        t = self.transpose()
        if len(t.at) == len(self.at) and (t.at == self.at).all() and (t.v == self.v).all():
            return self
        gap = self + t * -1.0
        if len(gap.at) and abs(gap.v).max() > _ASYMMETRY * abs(self.v).max():
            return None
        return (self + t) * 0.5

    def dense(self):
        import numpy as np
        a = np.zeros(self.n * self.n)
        a[self.at] = self.v
        return a.reshape(self.n, self.n)

    def show(self):
        if not len(self.at):
            return ("[" + " ".join("0" * self.n) + "]") * self.n
        return repr(_sa().matrix(_sa().RDF, self.n, self.dense().ravel().tolist())).replace("\n", "")


def _is_matrix(m):
    return hasattr(m, "nrows") and hasattr(m, "ncols") and hasattr(m, "list")


# ---------------------------------------------------------- linear functions

class _Linear(LinearFunction):
    """A linear function of the program's variables; times a matrix it is a
    matrix of linear functions."""

    @staticmethod
    def _wrap(f):
        return _Linear(f._c, f._k) if type(f) is LinearFunction else f

    def __add__(self, o):
        if isinstance(o, _LinearMatrix) or _is_matrix(o):
            raise TypeError("a linear function and a matrix have no sum: multiply the function by a matrix")
        return self._wrap(LinearFunction.__add__(self, o))

    __radd__ = __add__

    def __sub__(self, o):
        return self + -o

    def __rsub__(self, o):
        return -self + o

    def __mul__(self, o):
        if _is_matrix(o):
            a = _Sparse.of(o)
            return _LinearMatrix(a.n, {i: a * float(c) for i, c in self._c.items()}, a * float(self._k))
        if isinstance(o, _LinearMatrix):
            raise TypeError("the product of two linear functions is not linear")
        return self._wrap(LinearFunction.__mul__(self, o))

    __rmul__ = __mul__
    # (Matrix.__mul__ leaves the product to the operand that has this)
    _sdp_matrix_product = __mul__

    def _cmp(self, other, op):
        if isinstance(other, _LinearMatrix) or _is_matrix(other):
            _CHAIN[0] = None
            raise TypeError("a linear function cannot be compared to a matrix: multiply it by a matrix")
        return LinearFunction._cmp(self, other, op)


class _LinearMatrix:
    """A square matrix of linear functions: a constant matrix, and one for
    each variable.

    EXAMPLES::

        sage: p = SemidefiniteProgram(); x = p.new_variable(); a = matrix([[1, 2], [2, 3]])
        sage: a*x[0] - 2*a*x[1] + a <= 1
        [1.0 2.0][2.0 3.0] + [1.0 2.0][2.0 3.0]*x_0 + [-2.0 -4.0][-4.0 -6.0]*x_1 <= 1
    """

    def __init__(self, n, c, k):
        self._n, self._c, self._k = n, c, k

    def _of(self, o):
        """o as a matrix of linear functions: a matrix, or a number, which is
        that multiple of the identity; None for anything else."""
        if isinstance(o, _LinearMatrix):
            if o._n != self._n:
                raise ValueError("matrices of different sizes, %d and %d" % (self._n, o._n))
            return o
        if _is_matrix(o):
            return self._of(_LinearMatrix(o.nrows(), {}, _Sparse.of(o)))
        if isinstance(o, LinearFunction):
            raise TypeError("a linear function and a matrix have no sum and no order: multiply the function by a matrix")
        try:
            return _LinearMatrix(self._n, {}, _Sparse.identity(self._n, float(o)))
        except (TypeError, ValueError):
            return None

    def __add__(self, o):
        o = self._of(o)
        if o is None:
            return NotImplemented
        c = dict(self._c)
        for i, a in o._c.items():
            c[i] = c[i] + a if i in c else a
        return _LinearMatrix(self._n, c, self._k + o._k)

    __radd__ = __add__

    def __mul__(self, c):
        if isinstance(c, (LinearFunction, _LinearMatrix)) or _is_matrix(c):
            raise TypeError("a matrix of linear functions can only be multiplied by a number")
        c = float(c)
        return _LinearMatrix(self._n, {i: a * c for i, a in self._c.items()}, self._k * c)

    __rmul__ = __mul__
    _sdp_matrix_product = __mul__

    def __truediv__(self, c):
        return self * (1 / float(c))

    def __neg__(self):
        return self * -1

    def __sub__(self, o):
        o = self._of(o)
        return NotImplemented if o is None else self + -o

    def __rsub__(self, o):
        return -self + o

    def _cmp(self, other, op):
        if not isinstance(other, _LinearMatrix) and self._of(other) is None:
            _CHAIN[0] = None
            raise TypeError("cannot compare a matrix of linear functions to %r" % (other,))
        # (the chain a <= b <= c, as for a linear program's rows)
        r = LinearFunction._cmp(self, other, op)
        r.__class__ = _MatrixConstraint
        return r

    __le__ = LinearFunction.__le__
    __ge__ = LinearFunction.__ge__
    __eq__ = LinearFunction.__eq__
    __ne__ = LinearFunction.__ne__
    __hash__ = LinearFunction.__hash__

    def __repr__(self):
        parts = [self._k.show()] if len(self._k.at) or not self._c else []
        return " + ".join(parts + ["%s*x_%d" % (a.show(), i) for i, a in sorted(self._c.items())])


class _MatrixConstraint(LinearConstraint):
    def __repr__(self):
        return (" %s " % self._op).join(str(t).replace("]\n[", "][") for t in self._terms)


# ----------------------------------------------------------------- variables

class SDPVariable:
    """A family of variables of a semidefinite program, indexed by arbitrary
    keys; each new key makes a new variable.

    EXAMPLES::

        sage: sdp.<a, b> = SemidefiniteProgram(); a
        SDPVariable
        sage: 5 + a[1] + 2*b[3], a[4, 'string', QQ] - 7*b[2]
        (5 + x_0 + 2*x_1, x_2 - 7*x_3)
    """

    def __init__(self, p, name):
        self._p, self._name, self._dict = p, name, {}

    def __getitem__(self, key):
        if key not in self._dict:
            # (Sage prints a tuple with its brackets)
            name = "%s[%s]" % (self._name, "(%s)" % _tuple(key) if isinstance(key, tuple) else key) if self._name else None
            self._dict[key] = self._p._new_var(name)
        return self._dict[key]

    def __repr__(self):
        return "SDPVariable"

    def keys(self):
        """The keys used so far.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); v = p.new_variable(); p.set_objective(v[0] + v[1])
            sage: sorted(v.keys())
            [0, 1]
        """
        return self._dict.keys()

    def values(self):
        """The variables made so far.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); v = p.new_variable(); p.set_objective(v[0] + v[1])
            sage: sorted(v.values(), key=str)
            [x_0, x_1]
        """
        return self._dict.values()

    def items(self):
        """The (key, variable) pairs.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); v = p.new_variable(); v['a']
            x_0
            sage: list(v.items())
            [('a', x_0)]
        """
        return self._dict.items()

    def __len__(self):
        return len(self._dict)

    def __iter__(self):
        return iter(self._dict)

    def __contains__(self, key):
        return key in self._dict


def _tuple(key):
    return ", ".join(repr(k) for k in key) + ("," if len(key) == 1 else "")


# ------------------------------------------------------------------ programs

class SemidefiniteProgram:
    """A semidefinite program (SDP), for semidefinite programming.

    EXAMPLES::

        sage: p = SemidefiniteProgram(maximization=False); x = p.new_variable()
        sage: p.set_objective(2*x['a'] + x['b'])
        sage: p.add_constraint(matrix([[1, 0], [0, 0]])*x['a'] + matrix([[0, 0], [0, 1]])*x['b'] >= matrix([[0, 2], [2, 0]]))
        sage: p.solve()  # abs tol 1e-6
        5.656854249
        sage: p.get_values(x['a'])  # abs tol 1e-6
        1.414213562

    The Lovasz theta number of the 7-gon::

        sage: c = graphs.CycleGraph(7).adjacency_matrix(); c2 = c^2 - 2; c3 = c^3 - 3*c
        sage: p.<y> = SemidefiniteProgram()
        sage: p.add_constraint((1/7)*identity_matrix(7) >= -y[0]*c2 - y[1]*c3)
        sage: p.set_objective(y[0]*(c2^2).trace() + y[1]*(c3^2).trace())
        sage: p.solve() + 1  # abs tol 1e-6
        3.3176672
    """

    def __init__(self, solver=None, maximization=True, names=(), **kwds):
        if solver is not None and str(solver).lower() != "cvxopt":
            raise NotImplementedError("SemidefiniteProgram has one solver, of floating point numbers: leave out solver=%r" % (solver,))
        ring = kwds.pop("base_ring", None)
        if ring is not None and ring is not _sa().RDF:
            raise NotImplementedError("semidefinite programs over %s are not supported: use base_ring=RDF" % (ring,))
        if kwds:
            raise TypeError("SemidefiniteProgram() got an unexpected keyword argument %r" % next(iter(kwds)))
        self._max = bool(maximization)
        self._gens = tuple(names)
        self._family = object()  # (a copy has the same)
        self._name = ""
        self._default_variable = None
        self._names = []
        self._rows = []  # (name, the matrix that must be >= 0, the row with which it is an equation or None)
        self._obj = _Linear({})
        self._parameters = {}
        self._solution = None

    def __copy__(self):
        # (its variables work in both)
        q = object.__new__(type(self))
        q.__dict__.update(self.__dict__)
        q._names, q._rows, q._parameters = list(self._names), list(self._rows), dict(self._parameters)
        return q

    def __repr__(self):
        count = lambda n, what: "%d %s%s" % (n, what, "" if n == 1 else "s")
        return "Semidefinite Program %s( %s, %s, %s )" % ('"%s" ' % self._name if self._name else "", "maximization" if self._max else "minimization",
                                                        count(len(self._names), "variable"), count(len(self._rows), "constraint"))

    def _new_var(self, name):
        self._names.append(name)
        return _Linear({len(self._names) - 1: 1})

    def __getitem__(self, key):
        """Index the program's own family of variables.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); a = matrix([[1, 2.], [2., 3.]])
            sage: p.add_constraint(a*p[0] - a*p[2] <= 2*a*p[4]); p.number_of_variables()
            3
        """
        if self._default_variable is None:
            self._default_variable = self.new_variable()
        return self._default_variable[key]

    def _first_ngens(self, n):
        return tuple(self.new_variable(name) for name in self._gens[:n])

    def new_variable(self, name=""):
        """A new family of variables.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); x = p.new_variable(); x[5], x["b"], x[5]
            (x_0, x_1, x_0)
        """
        return SDPVariable(self, name)

    def gen(self, i):
        """The linear variable x_i.

        EXAMPLES::

            sage: sdp = SemidefiniteProgram(); [sdp.gen(i) for i in range(4)]
            [x_0, x_1, x_2, x_3]
        """
        return _Linear({int(i): 1})

    def linear_function(self, x):
        """The linear function with the coefficients of a dictionary (-1: the
        constant).

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.linear_function({0: 1, -1: 3})
            3 + x_0
        """
        if not isinstance(x, dict):
            return _Linear({}, x)
        return _Linear({int(i): c for i, c in x.items() if i != -1}, x.get(-1, 0))

    def base_ring(self):
        """The ring of the values.

        EXAMPLES::

            sage: SemidefiniteProgram().base_ring()
            Real Double Field
        """
        return _sa().RDF

    def set_problem_name(self, name):
        """Name the program.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.set_problem_name("Test program"); p
            Semidefinite Program "Test program" ( maximization, 0 variables, 0 constraints )
        """
        self._name = str(name)

    def number_of_variables(self):
        """The number of variables.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p[1] + p[2]
            x_0 + x_1
            sage: p.number_of_variables()
            2
        """
        return _sa().Integer(len(self._names))

    def number_of_constraints(self):
        """The number of constraints; A <= B <= C counts as two, and so does
        A == B (A <= B and A >= B).

        EXAMPLES::

            sage: p = SemidefiniteProgram(); a = matrix([[1, 2], [2, 3]])
            sage: p.add_constraint(a*p[0] <= a); p.add_constraint(a*p[0] == a*p[1])
            sage: p.number_of_constraints()
            3
        """
        return _sa().Integer(len(self._rows))

    def sum(self, L):
        """The sum of linear functions, or of matrices of them (faster than
        sum()).

        EXAMPLES::

            sage: p = SemidefiniteProgram(); v = p.new_variable()
            sage: p.sum(v[i] for i in range(3)), p.sum(matrix([[i]])*v[i] for i in range(1, 3))
            (x_0 + x_1 + x_2, [1.0]*x_1 + [2.0]*x_2)
        """
        L = list(L)
        matrices = any(isinstance(f, _LinearMatrix) for f in L)
        c, k = {}, None
        for f in L:
            if not matrices:
                f = LinearFunction._of(f)
            elif not isinstance(f, _LinearMatrix):
                f = next(g for g in L if isinstance(g, _LinearMatrix))._of(f)
            elif k is not None and f._k.n != k.n:
                raise ValueError("matrices of different sizes, %d and %d" % (k.n, f._k.n))
            for i, a in f._c.items():
                c[i] = c[i] + a if i in c else a
            k = f._k if k is None else k + f._k
        return _LinearMatrix(k.n, c, k) if matrices else _Linear(c, 0 if k is None else k)

    def _known(self, f):
        for i in f._c:
            if not 0 <= i < len(self._names):
                raise ValueError("invalid variable index %s" % i)

    def set_objective(self, obj):
        """The function to maximize (or minimize); None: no objective.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.add_constraint(matrix([[2, 0], [0, 1]])*p[0] <= 4)
            sage: p.set_objective(p[0] + 1); p.solve()  # abs tol 1e-6
            3.0
            sage: p.set_objective(None); p.solve()
            0.0
        """
        f = _Linear({}) if obj is None else LinearFunction._of(obj)
        self._known(f)
        self._obj, self._solution = f, None

    def add_constraint(self, linear_function, name=None):
        """Add a constraint: A <= B, A >= B, A <= B <= C or A == B, for
        symmetric matrices of linear functions, where A <= B says that B - A is
        positive semidefinite.  A number stands for that multiple of the
        identity matrix.  Linear functions (no matrices) are compared as 1 x 1
        matrices.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); x = p.new_variable(); a = matrix([[2, 1], [1, 2]])
            sage: p.add_constraint(-1 <= a*x[0] <= 3); p.add_constraint(x[0] - x[1] == 5)
            sage: p.set_objective(x[0]); p.solve()  # abs tol 1e-6
            1.0
            sage: p.get_values(x[1])  # abs tol 1e-6
            -4.0

        The matrices must be symmetric::

            sage: p.add_constraint(matrix([[1, 2], [3, 4]])*x[0] <= 1)
            Traceback (most recent call last):
            ...
            ValueError: the matrix of x_0 in the constraint is not symmetric
        """
        import numpy as np
        _CHAIN[0] = None
        c = linear_function
        if not isinstance(c, LinearConstraint):
            raise ValueError("a constraint must be an inequality or an equation of matrices of linear functions, got %s" % (c,))
        one = _LinearMatrix(1, {}, _Sparse.identity(1, 0))
        shape = next((t for t in c._terms if isinstance(t, _LinearMatrix)), one)

        def term(t):
            if shape is not one:
                return shape._of(t)
            f = LinearFunction._of(t)
            return _LinearMatrix(1, {i: _Sparse.identity(1, a) for i, a in f._c.items()}, _Sparse.identity(1, f._k))

        rows = []
        terms = [term(t) for t in c._terms]
        for a, b in zip(terms, terms[1:]):
            d = b - a
            self._known(d)
            for i, m in [(None, d._k), *d._c.items()]:
                if not np.isfinite(m.v).all():
                    raise ValueError("the matrices of a semidefinite program must have finite entries")
                s = m.symmetric()
                if s is None:
                    raise ValueError("the %s in the constraint is not symmetric" % ("constant matrix" if i is None else "matrix of x_%d" % i))
                if i is None:
                    d._k = s
                else:
                    d._c[i] = s
            at = len(self._rows) + len(rows)
            if c.is_equation():
                rows += [(name, d, at + 1), (name, -d, at)]
            else:
                rows.append((name, d, None))
        self._rows += rows
        self._solution = None

    # -- display
    def show(self):
        """Print the program: objective, constraints and variables.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); x = p.new_variable(name='hihi')
            sage: a1 = matrix([[1, 2], [2, 3]]); a2 = matrix([[2, 3], [3, 4]]); a3 = matrix([[3, 4], [4, 5]])
            sage: p.set_objective(x[0] - x[1]); p.add_constraint(a1*x[0] + a2*x[1] <= a3)
            sage: p.show()
            Maximization:
              hihi[0] - hihi[1]
            Constraints:
              constraint_0: [1.0 2.0][2.0 3.0]hihi[0] + [2.0 3.0][3.0 4.0]hihi[1] <=  [3.0 4.0][4.0 5.0]
            Variables:
               hihi[0],  hihi[1]
        """
        names = [n or "x_%d" % i for i, n in enumerate(self._names)]
        text = ""
        for i, c in sorted(self._obj._c.items()):
            if c:
                c = float(c)
                size = names[i] if abs(c) == 1 else "%r %s" % (abs(c), names[i])
                text += (" - " if c < 0 else " + ") + size if text else ("- " if c < 0 else "") + size
        k = float(self._obj._k)
        if k:
            text += (" - " if k < 0 else " + ") + repr(abs(k)) if text else repr(k)
        lines = ["Maximization:" if self._max else "Minimization:", "  " + text if text else "", "Constraints:"]
        for j, (name, d, _) in enumerate(self._rows):
            left = " + ".join((a * -1.0).show() + names[i] for i, a in sorted(d._c.items()))
            lines.append("  %s: %s <=  %s" % (name or "constraint_%d" % j, left, d._k.show()))
        print("\n".join(lines + ["Variables:", "  " + ", ".join(" " + n for n in names)]))

    # -- solving
    def solver_parameter(self, name, value=None):
        """A parameter of the solver, or with a value: set it.  They have the
        names of CVXOPT's options: show_progress, maxiters (None: no limit),
        abstol, reltol and feastol (the solver works to the smallest of the
        three, 1e-8 unless they are set) and refinement (without effect).

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.solver_parameter("show_progress", True)
            sage: p.solver_parameter("show_progress"), p.solver_parameter("abstol")
            (True, 1e-08)
        """
        if name not in _PARAMETERS:
            raise ValueError("no such solver parameter: %r (there are %s)" % (name, ", ".join(_PARAMETERS)))
        if value is None:
            return self._parameters.get(name, _PARAMETERS[name])
        if name == "maxiters" and not (int(value) == value and value > 0):
            raise ValueError("maxiters must be a positive integer")
        if name.endswith("tol") and not 1e-12 <= value <= 1e-2:
            raise ValueError("%s must be from 1e-12 to 1e-2" % name)
        self._parameters[name] = value

    def solve(self, objective_only=False):
        """Solve the program: the optimal value of the objective.

        If the solver found a solution to its tolerance but could not confirm
        the value (often so where the constraints leave the solutions no
        interior), a RuntimeWarning says it.

        EXAMPLES::

            sage: p = SemidefiniteProgram(maximization=False); x = p.new_variable()
            sage: p.set_objective(x[0]); p.add_constraint(matrix([[2, 1], [1, 2]]) <= x[0]*identity_matrix(2)); p.solve()  # abs tol 1e-6
            3.0

        A program without a solution::

            sage: p.add_constraint(x[0] <= 2); p.solve()
            Traceback (most recent call last):
            ...
            _sage_sdp.SDPSolverException: the constraints have no solution, as far as the solver's tolerance shows
        """
        import warnings
        from _packs import cones_sdp_ipm as side
        sign = 1.0 if self._max else -1.0
        b = [sign * float(self._obj._c.get(i, 0)) for i in range(len(self._names))]
        rows = [(d._k, d._c, twin) for _, d, twin in self._rows]
        tolerance = min(float(self.solver_parameter(t)) for t in ("abstol", "reltol", "feastol"))
        most = self.solver_parameter("maxiters")
        got = side.solve(b, rows, tolerance, None if most is None else int(most))
        if isinstance(got, str):
            raise SDPSolverException(got)
        self._solution = got
        if got.doubt:
            warnings.warn("SemidefiniteProgram: " + got.doubt, RuntimeWarning, stacklevel=2)
        if self.solver_parameter("show_progress"):
            print("%d iterations, largest error %.1e" % (got.iterations, got.error))
            print("Solution found." if got.doubt else "Optimal solution found.")
        return self.get_objective_value()

    def _solved(self):
        if self._solution is None:
            raise SDPSolverException("the program has not been solved")
        return self._solution

    def get_objective_value(self):
        """The optimal value found by the last solve().

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.add_constraint(p[0] <= 2); p.set_objective(p[0]); v = p.solve()
            sage: p.get_objective_value() == v
            True
        """
        y = self._solved().y
        return float(sum((float(c) * y[i] for i, c in self._obj._c.items()), float(self._obj._k)))

    def get_values(self, *lists):
        """The values of variables in the last solution: a number for a
        variable, a dict for an SDPVariable, a list for a list.

        EXAMPLES::

            sage: p = SemidefiniteProgram(); x = p.new_variable()
            sage: p.add_constraint(x[3] <= 2); p.add_constraint(x[5] == x[3]); p.set_objective(x[3]); v = p.solve()
            sage: sorted(p.get_values(x)), p.get_values([x[3], x[5]])  # abs tol 1e-6
            ([3, 5], [2.0, 2.0])
        """
        y = self._solved().y

        def value(o):
            if isinstance(o, SDPVariable):
                if o._p._family is not self._family:
                    raise ValueError("%s is a variable from a different problem" % o)
                return {k: value(v) for k, v in o.items()}
            if isinstance(o, (list, tuple)):
                return [value(v) for v in o]
            if not isinstance(o, _Linear) or list(o._c.values()) != [1] or o._k:
                raise TypeError("Not a SDPVariable: %r" % (o,))
            i = next(iter(o._c))
            if not 0 <= i < len(y):
                raise SDPSolverException("the program has not been solved since %s was added" % (o,))
            return y[i]

        out = [value(o) for o in lists]
        return out[0] if len(out) == 1 else out

    def _matrix(self, blocks, i):
        i = int(i)
        if not 0 <= i < len(self._rows):
            raise IndexError("no constraint %d" % i)
        a = blocks[i]
        return _sa().matrix(_sa().RDF, len(a), a.ravel().tolist())

    def dual_variable(self, i, sparse=False):
        """The matrix of the dual variable of the i-th constraint, after
        solve().

        EXAMPLES::

            sage: p = SemidefiniteProgram(); a, c = matrix([[1, 2], [2, 5]]), matrix([[3, 1], [1, 4]])
            sage: p.add_constraint(a*p[0] <= c); p.set_objective(p[0]); v = p.solve()
            sage: X = p.dual_variable(0); (a*X).trace(), v - (c*X).trace(), (p.slack(0)*X).trace()  # abs tol 1e-6
            (1.0, 0.0, 0.0)
        """
        return self._matrix(self._solved().dual, i)

    def slack(self, i, sparse=False):
        """The slack of the i-th constraint, B - A for A <= B, after solve().

        EXAMPLES::

            sage: p = SemidefiniteProgram(); a = matrix([[1, 0], [0, 2]])
            sage: p.add_constraint(a*p[0] <= 4); p.set_objective(p[0]); v = p.solve()
            sage: p.slack(0)  # abs tol 1e-6
            [2.0 0.0]
            [0.0 0.0]
        """
        return self._matrix(self._solved().slack, i)

    def get_backend(self):
        """The backend (here the program itself).

        EXAMPLES::

            sage: p = SemidefiniteProgram(); p.get_backend() is p  # sagebrush only
            True
        """
        return self
