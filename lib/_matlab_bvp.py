"""MATLAB's bvp4c for boundary value problems, for lib/_matlab.py, with bvpinit and bvpxtend for its initial guess, bvpset
and bvpget for its options; deval (lib/_matlab_ode.py) evaluates its solutions through `values`.

The behavior is that of the documentation pages, which show no error, no warning and no identifier: those texts are
Sagebrush's own, without an identifier.  The report of 'Stats' is the bvp4c page's.  bvp4c itself is the kernel of engine/algo-boundary-bvp-collocation
(lib/_packs/boundary_bvp_collocation.py), whose SPEC.md says what is known of MATLAB's error control and what is our own:
the meshes, the counts and the digits below the tolerance differ from MATLAB's.  Only bvp4c loads the kernel.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _err, _istext, _text

# (in the order of the bvpset page)
_FIELDS = ["RelTol", "AbsTol", "Vectorized", "FJacobian", "BCJacobian", "SingularTerm", "Nmax", "Stats"]
_BY_LOWER = {f.lower(): f for f in _FIELDS}


def _empty():
    return np.zeros((0, 0))


def _is_empty(v):
    return _m._isnumlike(v) and type(v) is not _m.Char and _m._numel(v) == 0


def _is_real(v):
    return _m._isnumlike(v) and type(v) is not _m.Char and not np.iscomplexobj(_m._arr(v))


def _vector(v):
    return np.array(_m._arr(v), dtype=float).reshape(-1)


def _row(v):
    return _m._unmat(np.asarray(v, dtype=float).reshape(1, -1))


def _column(v):
    return _m._unmat(np.asarray(v, dtype=float).reshape(-1, 1))


# ------------------------------------------------------------------ bvpset, bvpget

def _field(who, name):
    if not _istext(name) or _text(name).lower() not in _BY_LOWER:
        raise _err("%s: unrecognized property name%s." % (who, " '%s'" % _text(name) if _istext(name) else ""))
    return _BY_LOWER[_text(name).lower()]


def _check(name, v, who="bvpset"):
    """a value as the bvpset page allows it, text as a character vector"""
    if _is_empty(v):
        return v
    if _istext(v):
        v = _m.Char(_text(v))
    if name == "RelTol":
        if not _is_real(v) or _m._numel(v) != 1 or not 0 < _m._scalar(v) < _math.inf:
            raise _err("%s: RelTol must be a positive scalar." % who)
    elif name == "AbsTol":
        a = _vector(v) if _is_real(v) else np.zeros(1)
        if not np.all(a > 0):
            raise _err("%s: AbsTol must be a positive scalar or vector." % who)
    elif name == "Nmax":
        if not _is_real(v) or _m._numel(v) != 1 or not _m._scalar(v) >= 1 or _m._scalar(v) != _math.floor(_m._scalar(v)):
            raise _err("%s: Nmax must be a positive integer." % who)
    elif name in ("Vectorized", "Stats"):
        if not _istext(v) or _text(v).lower() not in ("on", "off"):
            raise _err('%s: %s must be "on" or "off".' % (who, name))
    elif name == "SingularTerm":
        if not _is_real(v) or not np.all(np.abs(_vector(v)) < 1e100):
            raise _err("%s: SingularTerm must be a real matrix." % who)
    elif not (_m._iscallable(v) or _istext(v) or _is_real(v) or type(v) is _m.Cell):
        raise _err("%s: %s must be a function handle, a matrix or a cell array of matrices." % (who, name))
    return v


@_bi("bvpset")
def bvpset_(nargout, *args):
    """bvpset as its documentation page describes it: bvpset(Name, Value, ...), bvpset(oldopts, Name, Value, ...) and
    bvpset(oldopts, newopts) (newopts' values other than [] overwrite), a structure of the options RelTol, AbsTol,
    Vectorized, FJacobian, BCJacobian, SingularTerm, Nmax and Stats, names in any case.  With neither arguments nor an
    output it lists them (in Sagebrush's own format)"""
    args = list(args)
    if not args and nargout == 0:
        for f, what in zip(_FIELDS, ("[ positive scalar {1e-3} ]", "[ positive scalar or vector {1e-6} ]", "[ on | {off} ]",
                                     "[ function_handle | matrix | cell array ]", "[ function_handle | cell array ]", "[ matrix ]",
                                     "[ positive integer {floor(1000/n)} ]", "[ on | {off} ]")):
            _m._write("%17s: %s\n" % (f, what))
        return _m.NOVAL
    opts = {f: _empty() for f in _FIELDS}
    if args and (type(args[0]) is _m.Struct or _is_empty(args[0])):
        old = args.pop(0)
        for k, v in (old.a[0] if type(old) is _m.Struct else {}).items():
            f = _field("bvpset", _m.Char(k))
            opts[f] = _check(f, v)
        if args and type(args[0]) is _m.Struct:
            new = args.pop(0)
            if args:
                raise _err("bvpset: bvpset(oldopts, newopts) takes two options structures.")
            for k, v in new.a[0].items():
                if not _is_empty(v):
                    f = _field("bvpset", _m.Char(k))
                    opts[f] = _check(f, v)
            return _m._struct1(opts)
    if len(args) % 2:
        raise _err("bvpset: name-value arguments must come in pairs.")
    for i in range(0, len(args), 2):
        f = _field("bvpset", args[i])
        opts[f] = _check(f, args[i + 1])
    return _m._struct1(opts)


@_bi("bvpget")
def bvpget_(nargout, options, name, *default):
    """bvpget as its documentation page describes it: the named option's value (the name in any case), or the default
    when it isn't set; options may be []"""
    if len(default) > 1:
        raise _err("Too many input arguments.")
    if not _is_empty(options) and (type(options) is not _m.Struct or _m._numel(options) != 1):
        raise _err("bvpget: the first input must be an options structure.")
    f = _field("bvpget", name)
    v = _option(None if _is_empty(options) else options, f)
    if v is None:
        return default[0] if default else _empty()
    return v


def _option(opts, name):
    v = None if opts is None else next((v for k, v in opts.a[0].items() if k.lower() == name.lower()), None)
    return None if v is None or _is_empty(v) else v


# ------------------------------------------------------------------ bvpinit, bvpxtend

def _regions(who, x):
    """the first node of each region, and the number of nodes"""
    if x.size < 2 or not np.all(np.isfinite(x)):
        raise _err("%s: the mesh must have at least two finite points." % who)
    d = np.diff(x) if x[-1] > x[0] else -np.diff(x)
    cuts = np.flatnonzero(d == 0) + 1
    if np.any(d < 0) or x[0] == x[-1]:
        raise _err("%s: the entries of the mesh must increase or decrease." % who)
    if cuts.size and (cuts[0] == 1 or cuts[-1] == x.size - 1 or np.any(np.diff(cuts) == 1)):
        raise _err("%s: only a point inside the interval may be repeated in the mesh, and only once." % who)
    return [0, *cuts.tolist(), x.size]


def _nodes(who, sol, slopes=False):
    """a structure's x, its y (one row a node) and, of a solution, its slopes"""
    if type(sol) is not _m.Struct or _m._numel(sol) != 1:
        raise _err("%s: %s." % (who, "the guess must be a structure made by bvpinit" if who == "bvp4c" else "the solution must be a structure"))
    d, got = sol.a[0], []
    for f in ("x", "y", "yp") if slopes else ("x", "y"):
        v = d.get(f)
        if v is None or not _is_real(v):
            raise _err("%s: the structure needs a real field '%s'." % (who, f))
        got.append(np.array(_m._arr(v), dtype=float))
    x, *rest = got
    x = x.reshape(-1)
    if any(a.ndim != 2 or a.shape[0] != x.size or a.shape[1] == 0 for a in rest):
        raise _err("%s: the structure's y must have a column for each point of x." % who)
    return (x, *rest)


def _parameters(v, who):
    if not _is_real(v) or not np.all(np.isfinite(_vector(v))):
        raise _err("%s: the parameters must be a real vector." % who)
    return _vector(v)


def _guess(x, y, p):
    d = {"x": _row(x), "y": _m._unmat(y.T)}
    if p is not None and p.size:
        d["parameters"] = _column(p)
    return _m._struct1(d)


def _ends(x, y, yp, t, how="solution"):
    """the solution continued to a point t beyond an end"""
    i = 0 if abs(t - x[0]) < abs(t - x[-1]) else x.size - 1
    if how == "constant":
        return y[i]
    if how == "linear":
        return y[i] + (t - x[i]) * yp[i]
    j = min(i, x.size - 2)
    return _hermite(x[j], x[j + 1], y[j], y[j + 1], yp[j], yp[j + 1], t)[0]


def _outside(x, t):
    return (t - x[0]) * (x[-1] - x[0]) < 0 or (t - x[-1]) * (x[-1] - x[0]) > 0


@_bi("bvpinit")
def bvpinit_(nargout, *args):
    """bvpinit as its documentation page describes it: bvpinit(x, yinit), a guess for bvp4c on the mesh x (a point inside
    given twice is an interface between regions), yinit the values for all points or a function of x (of x and the region
    with several regions); bvpinit(sol, [anew bnew]), a solution continued to a larger interval by the cubic at its ends;
    a last argument are the unknown parameters' guesses"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if len(args) > 3:
        raise _err("Too many input arguments.")
    p = _parameters(args[2], "bvpinit") if len(args) == 3 else None
    if type(args[0]) is _m.Struct:
        x, y, yp = _nodes("bvpinit", args[0], True)
        new = _vector(args[1]) if _is_real(args[1]) else np.zeros(0)
        if new.size != 2 or not np.all(np.isfinite(new)):
            raise _err("bvpinit: the new interval must be [anew bnew].")
        way = x[-1] - x[0]
        if (new[0] - x[0]) * way > 0 or (new[1] - x[-1]) * way < 0:
            raise _err("bvpinit: the new interval must contain the solution's.")
        X, Y = [x], [y]
        if new[0] != x[0]:
            X.insert(0, new[:1])
            Y.insert(0, _ends(x, y, yp, new[0])[None])
        if new[1] != x[-1]:
            X.append(new[1:])
            Y.append(_ends(x, y, yp, new[1])[None])
        if p is None and args[0].a[0].get("parameters") is not None:
            p = _parameters(args[0].a[0]["parameters"], "bvpinit")
        return _guess(np.concatenate(X), np.concatenate(Y), p)
    if not _is_real(args[0]):
        raise _err("bvpinit: the mesh must be a real vector.")
    x, yinit = _vector(args[0]), args[1]
    cuts = _regions("bvpinit", x)
    if _m._iscallable(yinit) or _istext(yinit):
        f, rows = _m._fn_arg(yinit), []
        for r in range(len(cuts) - 1):
            for t in x[cuts[r]:cuts[r + 1]].tolist():
                v = _m._call(f, [t, float(r + 1)] if len(cuts) > 2 else [t])
                if not _is_real(v) or rows and _m._numel(v) != rows[0].size:
                    raise _err("bvpinit: the guess must be a real vector, of one length at every point.")
                rows.append(_vector(v))
        y = np.array(rows)
    elif _is_real(yinit):
        y = np.tile(_vector(yinit), (x.size, 1))
    else:
        raise _err("bvpinit: the guess must be a real vector or a function.")
    if y.size == 0:
        raise _err("bvpinit: the guess must not be empty.")
    return _guess(x, y, p)


@_bi("bvpxtend")
def bvpxtend_(nargout, *args):
    """bvpxtend as its documentation page describes it: bvpxtend(sol, xnew, ynew) adds the point xnew, beyond an end of a
    solution, with the values ynew, or those of 'constant' (the default), 'linear' or 'solution' extrapolation; a last
    argument are new guesses of the unknown parameters; [] for xnew and ynew keeps the interval"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    x, y, yp = _nodes("bvpxtend", args[0], True)
    p = args[0].a[0].get("parameters")
    p = _parameters(args[3], "bvpxtend") if len(args) == 4 else None if p is None else _parameters(p, "bvpxtend")
    if not _is_empty(args[1]):
        t = _m._scalar(args[1]) if _is_real(args[1]) and _m._numel(args[1]) == 1 else _math.nan
        if not _math.isfinite(t) or not _outside(x, t):
            raise _err("bvpxtend: xnew must be a point outside the solution's interval.")
        ynew = args[2] if len(args) > 2 else _m.Char("constant")
        if _istext(ynew):
            how = _text(ynew).lower()
            if how not in ("constant", "linear", "solution"):
                raise _err("bvpxtend: the extrapolation must be 'constant', 'linear' or 'solution'.")
            v = _ends(x, y, yp, t, how)
        else:
            v = _vector(ynew) if _is_real(ynew) else np.zeros(0)
            if v.size != y.shape[1]:
                raise _err("bvpxtend: ynew must have a value for each component of the solution.")
        if abs(t - x[0]) < abs(t - x[-1]):
            x, y = np.concatenate(([t], x)), np.concatenate((v[None], y))
        else:
            x, y = np.concatenate((x, [t])), np.concatenate((y, v[None]))
    return _guess(x, y, p)


# ------------------------------------------------------------------ deval for bvp4c's solutions

def _hermite(x0, x1, y0, y1, d0, d1, t):
    """the cubic with values y0, y1 and slopes d0, d1 at x0, x1: its value and slope at t"""
    h = x1 - x0
    s, e = (t - x0) / h, (y1 - y0) / h
    c2, c3 = 3 * e - 2 * d0 - d1, d0 + d1 - 2 * e
    return y0 + (t - x0) * (d0 + s * (c2 + s * c3)), d0 + s * (2 * c2 + 3 * s * c3)


def values(sol, t):
    """the solution and its slope at the points t, one column each; the mean of both limits at an interface"""
    x, y, yp = _nodes("deval", sol, True)
    lo, hi, up = min(x[0], x[-1]), max(x[0], x[-1]), x[-1] > x[0]
    slack = 4 * np.spacing(max(abs(lo), abs(hi)))
    if not np.all((t >= lo - slack) & (t <= hi + slack)):
        raise _err("deval: the points must lie in the interval of integration, [sol.x(1) sol.x(end)].")
    _regions("deval", x)
    way = x if up else -x
    out = []
    for side in ("left", "right"):
        i = np.searchsorted(way, t if up else -t, side)
        # (the interval that ends or begins there, of those with a length)
        i = np.clip(i, 1, x.size - 1)
        i = np.where(x[i] == x[i - 1], i + (1 if side == "right" else -1), i)
        v, d = _hermite(x[i - 1][:, None], x[i][:, None], y[i - 1], y[i], yp[i - 1], yp[i], t[:, None])
        # (the nodes' own values there)
        for j in (i - 1, i):
            at = x[j] == t
            v[at], d[at] = y[j][at], yp[j][at]
        out.append((v, d))
    (a, b), (c, d) = out
    return np.where(a == c, a, a / 2 + c / 2).T, np.where(b == d, b, b / 2 + d / 2).T


# ------------------------------------------------------------------ bvp4c

def _matrix(what, v, rows, columns):
    """a function's matrix as the kernel takes it, by columns"""
    if not _m._isnumlike(v) or type(v) is _m.Char or np.iscomplexobj(_m._arr(v)):
        raise _err("bvp4c: %s must be real." % what)
    if _m._dims(v) != (rows, columns) and not (columns == 1 and _m._dims(v) == (1, rows)):
        raise _err("bvp4c: %s must be %d-by-%d, not %s." % (what, rows, columns, "-by-".join(map(str, _m._dims(v)))))
    return np.array(_m._arr(v), dtype=float).reshape(-1)


def _derivatives(option, what, shapes):
    """a call that gives the matrices of an analytical Jacobian, from a function or from constants"""
    if _m._iscallable(option) or _istext(option):
        f = _m._fn_arg(option)

        def call(args):
            got = _m._call(f, args, len(shapes))
            return list(got) if type(got) in (list, tuple) else [got]
    else:
        fixed = list(option.a) if type(option) is _m.Cell else [option]

        def call(args):
            return fixed

    def g(args):
        got = call(args)
        if len(got) < len(shapes):
            raise _err("bvp4c: %s must give %d matrices." % (what, len(shapes)))
        return [_matrix("%s's output %d" % (what, i + 1), v, *s) for i, (v, s) in enumerate(zip(got, shapes))]
    return g


@_bi("bvp4c")
def bvp4c_(nargout, *args):
    """bvp4c as its documentation page describes it: sol = bvp4c(odefun, bcfun, solinit, options) solves y' = odefun(x, y),
    bcfun(y(a), y(b)) = 0 from the guess solinit (bvpinit) by the three-stage Lobatto IIIa formula, with unknown parameters
    (odefun(x, y, p), bcfun(ya, yb, p)), several regions (odefun(x, y, region, p), bcfun(yleft, yright, p)) and a singular
    term S*y/x.  sol has the fields solver, x, y, yp, parameters and stats; deval evaluates it.  The options are bvpset's.
    A solution that isn't within the tolerances comes with a warning; one that solves nothing is an error.  A solution
    within them doesn't prove that the problem has one: distrust it if it is very large, or changes much with a smaller
    RelTol.  The meshes and counts are Sagebrush's own"""
    if len(args) < 3:
        raise _err("Not enough input arguments.")
    if len(args) > 4:
        raise _err("Too many input arguments.")
    ode, bc, solinit = _m._fn_arg(args[0]), _m._fn_arg(args[1]), args[2]
    opts = args[3] if len(args) == 4 and not _is_empty(args[3]) else None
    if opts is not None:
        if type(opts) is not _m.Struct or _m._numel(opts) != 1:
            raise _err("bvp4c: options must be a structure made by bvpset.")
        for k, v in opts.a[0].items():
            _check(_field("bvp4c", _m.Char(k)), v, "bvp4c")
    x, y = _nodes("bvp4c", solinit)
    cuts = _regions("bvp4c", x)
    p = solinit.a[0].get("parameters")
    p = np.zeros(0) if p is None else _parameters(p, "bvp4c")
    if not np.all(np.isfinite(y)):
        raise _err("bvp4c: the guess must be finite.")
    n, k, K = y.shape[1], p.size, len(cuts) - 1
    rtol = _option(opts, "RelTol")
    rtol = 1e-3 if rtol is None else _m._scalar(rtol)
    atol = _option(opts, "AbsTol")
    # (Inf, no tolerance at all, as a number larger than any error, which the kernel takes)
    atol = np.array([1e-6]) if atol is None else np.minimum(_vector(atol), 1e200)
    if atol.size not in (1, n):
        raise _err("bvp4c: AbsTol must be a scalar or have one value per solution component.")
    most = _option(opts, "Nmax")
    most = 1000 // n if most is None else _m._scalar(most)
    on = {f: _option(opts, f) is not None and _text(_option(opts, f)).lower() == "on" for f in ("Vectorized", "Stats")}
    S = _option(opts, "SingularTerm")
    if S is not None:
        S = _matrix("SingularTerm", S, n, n)
        if x[0] != 0 or x[-1] < 0:
            raise _err("bvp4c: a problem with a SingularTerm must be posed on [0, b] with b > 0.")
    counts = [0, 0]
    last = [_column(p)] if k else []
    params = (lambda a: [_column(a[1:1 + k])]) if k else (lambda a: last)

    def points(a):
        """the points' x and values, a row each, and the arguments after them"""
        q = (a.size - 1 - k) // (n + 1)
        return a[1 + k:1 + k + q], a[1 + k + q:].reshape(q, n), ([float(a[0]) + 1.0] if K > 1 else []) + params(a)

    def rhs(a):
        x, y, more = points(a)
        if on["Vectorized"]:
            counts[0] += 1
            return _matrix("the output of the ODE function", _m._call(ode, [_row(x), _m._unmat(y.T)] + more), n, x.size)
        out = np.empty((x.size, n))
        for i, t in enumerate(x.tolist()):
            counts[0] += 1
            out[i] = _matrix("the output of the ODE function", _m._call(ode, [t, _column(y[i])] + more), n, 1)
        return out

    def ends(a):
        at = lambda b: _m._unmat(b.reshape(K, n).T)
        return [at(a[k:k + n * K]), at(a[k + n * K:])] + ([_column(a[:k])] if k else [])

    def boundary(a):
        counts[1] += 1
        return _matrix("the output of the boundary condition function", _m._call(bc, ends(a)), n * K + k, 1)

    jac, bcjac = _option(opts, "FJacobian"), _option(opts, "BCJacobian")
    rhs_jac = boundary_jac = None
    if jac is not None:
        by = _derivatives(jac, "FJacobian", [(n, n)] + ([(n, k)] if k else []))

        def rhs_jac(a):
            x, y, more = points(a)
            each = [by([t, _column(v)] + more) for t, v in zip(x.tolist(), y)]
            return np.concatenate([d[i] for i in range(len(each[0])) for d in each])
    if bcjac is not None:
        e = n * K + k
        by_ends = _derivatives(bcjac, "BCJacobian", [(e, n * K), (e, n * K)] + ([(e, k)] if k else []))

        def boundary_jac(a):
            return np.concatenate(by_ends(ends(a)))

    from _packs import boundary_bvp_collocation as solver
    r = solver.run(x, y, p, (rhs, boundary, rhs_jac, boundary_jac), regions=K, rtol=rtol, atol=atol,
                   bc_tol=max(rtol, 100 * np.finfo(float).eps), max_nodes=most, one_plus=False, mean=False, remove=True, S=S)
    if r is None or r.status == solver.NOT_FINITE:
        raise _err("bvp4c: the ODE function, the boundary conditions or their derivatives are not finite where the "
                   "collocation equations need them.")
    if r.status == solver.SINGULAR:
        raise _err("bvp4c: no solution was found: the linear system for the next approximation has no single solution. The "
                   "boundary conditions may not determine the solution, or another guess may help.")
    if r.status == solver.BOUNDARY:
        raise _err("bvp4c: no solution was found: the boundary conditions are still off by %.3g." % r.max_bc)
    if r.status == solver.MESH:
        _m.warning_("bvp4c: the tolerances cannot be met with the %d mesh points that Nmax allows: the largest residual is %g, "
                    "and RelTol %g. The result has the last mesh, of %d points, with %s."
                    % (most, np.max(r.res), rtol, r.x.size,
                       "the solution found on it" if r.converged else "values that don't solve the collocation equations"))
    if on["Stats"]:
        _m._write("The solution was obtained on a mesh of %d points.\nThe maximum residual is %10.3e. \n"
                  "There were %d calls to the ODE function. \nThere were %d calls to the BC function. \n"
                  % (r.x.size, np.max(r.res), *counts))
    d = {"solver": _m.Char("bvp4c"), "x": _row(r.x), "y": _m._unmat(r.y.T), "yp": _m._unmat(r.yp.T)}
    if k:
        d["parameters"] = _column(r.p)
    # (the page says what stats holds, not what its fields are called: the names are Sagebrush's)
    d["stats"] = _m._struct1({"meshpoints": float(r.x.size), "maxresidual": float(np.max(r.res)), "odecalls": float(counts[0]),
                              "bccalls": float(counts[1])})
    return _m._struct1(d)


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
