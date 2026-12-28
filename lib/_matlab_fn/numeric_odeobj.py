"""MATLAB's object interface to ordinary differential equations: ode, its solve and solutionFcn, odeEvent,
odeSensitivity, odeMassMatrix, odeJacobian and consistentInitialConditions, a layer over the solvers of
lib/_matlab_ode.py and lib/_matlab_ode_stiff.py.  What the objects hold and mean is from their public documentation
pages; the steps, and what the pages leave open, are Sagebrush's (catalog/matlab/odeobj.json, "differs").

How a problem is solved here:

- ode45, ode23, ode15s and ode23s are those solvers.  cvodesnonstiff and cvodesstiff, whose formulas Sagebrush lacks,
  are solved to the same tolerances with ode45's and ode15s's.  Any other solver is refused by name.
- A complex problem is solved as the real one of twice the size, real parts first.
- Sensitivities S = dy/dp are solved with y: S' = (df/dy) S + df/dp (the forward sensitivity equations, as in the
  published papers on CVODES, e.g. Serban and Hindmarsh 2005), the derivatives given or by central differences.
- A nonsingular mass matrix is divided out, but for ode15s and ode23s with a constant one, which take it as it is.
- An event's callback, and a waypoint, end one integration and start the next.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _err, _istext, _text, Sparse, ValueObj
import _matlab_ode as _ode
import _matlab_rk as _rk
from _matlab_fn import bi

_EPS = 2.220446049250313e-16
_CBRT_EPS = _EPS ** (1.0 / 3.0)


def _empty():
    return np.zeros((0, 0))


def _is_empty(v):
    return (_m._isnumlike(v) or type(v) is Sparse) and type(v) is not _m.Char and _m._numel(v) == 0


def _numeric(v):
    return (_m._isnumlike(v) or type(v) is Sparse) and type(v) is not _m.Char


def _matrix(v):
    """a 2-D numeric value as a numpy matrix in MATLAB's orientation, float64 or complex128"""
    if type(v) is Sparse:
        v = _m._B["full"].call(1, [v])
    return np.array(_m._mat(v))


def _vector(v):
    return _matrix(v).T.reshape(-1)


def _is_vector(v):
    d = _m._dims(v)
    return len(d) == 2 and min(d) == 1


def _real(v):
    return _numeric(v) and not np.iscomplexobj(_matrix(v))


# ------------------------------------------------------------------ the objects


def _head(text):
    """a display's class line; in the documentation's layout on a line of its own under the name, as its pages show it"""
    return ["", text] if _m._doc_layout() else [text]


class _Enum(ValueObj):
    """members of one of the interface's enumerations: a holds their places in names"""
    __slots__ = ("mclass", "names", "a", "shape")

    def __init__(self, mclass, names, a, shape=(1, 1)):
        self.mclass, self.names, self.a, self.shape = mclass, names, np.array(a, dtype=float).reshape(-1), tuple(shape)

    def _like(self, items, shape):
        return _Enum(self.mclass, self.names, items, shape)

    def copy(self):
        return self._like(self.a, self.shape)

    @property
    def fill(self):
        raise _err("An array of %s values can't grow with gaps in Sagebrush." % self.mclass)

    def convert(self, v):
        if type(v) is _Enum and v.mclass == self.mclass:
            return v
        return _enum(self.mclass, self.names, v, self.mclass)

    def equal(self, other, nan_equal):
        """isequal: the same members of one enumeration, or text that is their names, size by size"""
        if type(other) is _Enum:
            return other.mclass == self.mclass and other.shape == self.shape and bool(np.all(other.a == self.a))
        if _istext(other):
            return len(self.a) == 1 and self.texts()[0] == _text(other)
        if type(other) is _m.StrArr or type(other) is _m.Cell and all(_istext(x) for x in other.a):
            names = [x if type(x) is str or x is None else _text(x) for x in other.a]
            return tuple(other.shape) == self.shape and self.texts() == names
        return False

    def texts(self, fmt=None):
        if fmt is not None:
            raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
        return [self.names[int(k)] for k in self.a]

    def missing(self):
        return np.zeros(len(self.a), dtype=bool)

    def elem_text(self):
        return self.texts()[0]

    def blocks(self):
        short = self.mclass.split(".")[-1]
        t = self.texts()
        if len(t) == 1:
            return _head("  %s enumeration" % short), ["    " + t[0]], True
        head = "  %s %s enumeration array" % (_m._dimstr(self.shape), short)
        if len(self.shape) > 2 or not t:
            return _head(head), [], True
        w = max(len(x) for x in t) + 4
        r = self.shape[0]
        return _head(head), ["\n".join("".join(("    " + x).ljust(w) for x in t[i::r]).rstrip() for i in range(r))], True

    def getprop(self, name):
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass),
                   "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        self.getprop(name)

    def operator(self, name, a, b):
        """== and ~= with members, or with text that names them"""
        if name not in ("eq", "ne"):
            raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, self.mclass))
        a, b = self.convert(a), self.convert(b)
        x, y = (_m._box(np.array(v.a).reshape(_m._stored(v.shape))) for v in (a, b))
        return _m._B[name].call(1, [x, y])


def _enum(mclass, names, v, what):
    """v, text or members, as members of an enumeration (what: the property, for the error)"""
    if type(v) is _Enum and v.mclass == mclass:
        return v
    if _istext(v):
        items, shape = [_text(v)], (1, 1)
    elif type(v) is _m.StrArr or type(v) is _m.Cell and all(_istext(x) for x in v.a):
        items, shape = [x if type(x) is str or x is None else _text(x) for x in v.a], v.shape
    else:
        raise _err("%s must be text, one of: %s." % (what, ", ".join(names)))
    low = [n.lower() for n in names]
    for x in items:
        if x is None or x.lower() not in low:
            raise _err("%s must be one of: %s." % (what, ", ".join(names)))
    return _Enum(mclass, names, [low.index(x.lower()) for x in items], shape)


_ONOFF = ("off", "on")


def _onoff(v, what):
    if type(v) is bool or type(v) is float and v in (0.0, 1.0):
        v = _m.Char(_ONOFF[int(v)])
    return _scalar_enum(_enum("matlab.lang.OnOffSwitchState", _ONOFF, v, what), what)


def _scalar_enum(e, what):
    if len(e.a) != 1:
        raise _err("%s must be one value." % what)
    return e


class _One:
    """a property object as the one element of its array"""

    def __init__(self, obj):
        self.obj = obj

    def __len__(self):
        return 1

    def __getitem__(self, k):
        return self

    def __eq__(self, other):
        return type(other) is _One and self.obj.equal(other.obj, False)

    __hash__ = None

    def __array__(self, *args, **kw):
        return np.array([0.0])


class _Props(ValueObj):
    """an object with named properties and value semantics.  A subclass gives mclass, title (its display's), names (in
    order), and check(name, v), a property's value as it is kept, or an error"""
    __slots__ = ("p",)
    shape = (1, 1)
    names = ()
    mclass = title = ""

    def __init__(self, p=None):
        self.p = self.defaults() if p is None else p

    def defaults(self):
        return {n: _empty() for n in self.names}

    @property
    def a(self):
        return _One(self)

    def equal(self, other, nan_equal):
        """isequal: an object of the same class with the same properties, all of them equal"""
        return isinstance(other, _Props) and self.mclass == other.mclass and self.p.keys() == other.p.keys() and \
            all(_m._isequal2(v, other.p[k], nan_equal) for k, v in self.p.items())

    def copy(self):
        r = type(self).__new__(type(self))
        r.p = {k: _m.cp(v) for k, v in self.p.items()}
        return r

    def _like(self, items, shape):
        if tuple(shape) != (1, 1):
            raise _err("Arrays of %s objects are not supported in Sagebrush." % self.title)
        return self.copy()

    @property
    def fill(self):
        raise _err("Arrays of %s objects are not supported in Sagebrush." % self.title)

    def convert(self, v):
        raise _err("Arrays of %s objects are not supported in Sagebrush." % self.title)

    def operator(self, name, a, b):
        raise _err("Operator '%s' is not supported for operands of type '%s'." % (name, self.mclass))

    def elem_text(self):
        return "1×1 %s" % self.title

    def getprop(self, name):
        if name not in self.p:
            raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass),
                       "MATLAB:noSuchMethodOrField")
        return self.p[name]

    def setprop(self, name, v):
        if name not in self.p:
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self.mclass), "MATLAB:noPublicFieldForClass")
        r = self.copy()
        r.p[name] = _m.cp(self.check(name, v))
        return r

    def check(self, name, v):
        raise _err("Unable to set the '%s' property of class '%s' because it is read-only." % (name, self.mclass),
                   "MATLAB:class:SetProhibited")

    def shown(self):
        return list(self.p)

    def blocks(self):
        return _head("  %s with properties:" % self.title), [_lines(self.p, self.shown())], True


def _lines(p, names, width=0):
    width = max([width] + [len(n) for n in names])
    return "\n".join("    %s: %s" % (n.rjust(width), _shown(p[n])) for n in names)


def _shown(v):
    """a property's value on its line of an object's display"""
    if isinstance(v, _Props):
        return "[%s]" % v.elem_text()
    if type(v) is np.ndarray and v.dtype.kind == "c" and v.ndim == 2 and v.shape[1] == 1:
        # (a complex row: its elements, as many as fit)
        items = [_m._short_scalar(complex(x), v.dtype.itemsize == 8) for x in v.reshape(-1)]
        if _m._doc_layout():
            return "[%s]" % " ".join(items)
        k = used = 0
        while k < len(items) and (k == 0 or used + len(items[k]) + 2 <= _m._WIDTH - 12):
            used += len(items[k]) + 1
            k += 1
        return "[%s%s]" % (" ".join(items[:k]), " … " if k < len(items) else "")
    return _m._brief(v, False)


def _build(obj, args, who):
    """obj with the properties args names, in order"""
    if len(args) % 2:
        raise _err("%s: name-value arguments must come in pairs." % who)
    for i in range(0, len(args), 2):
        if not _istext(args[i]):
            raise _err("%s: a property's name must be text." % who)
        obj = obj.setprop(_text(args[i]), args[i + 1])
    return obj


def _function(v, what):
    if _is_empty(v):
        return _empty()
    if not _m._iscallable(v):
        raise _err("%s must be a function handle." % what)
    return v


def _indices(v, what):
    if _is_empty(v):
        return _empty()
    if not _real(v) or not _is_vector(v) or not np.all((_vector(v) >= 1) & (_vector(v) == np.floor(_vector(v)))):
        raise _err("%s must be a vector of positive integers." % what)
    return v


def _numeric_or_function(v, what, cell=False):
    if _is_empty(v):
        return _empty()
    if _m._iscallable(v) or _numeric(v) and len(_m._dims(v)) == 2 or cell and type(v) is _m.Cell and len(v.a) == 2:
        return v
    raise _err("%s must be a matrix%s or a function handle." % (what, ", a cell array of two" if cell else ""))


_DIRECTIONS = ("both", "ascending", "descending")
_RESPONSES = ("proceed", "stop", "callback")


class _Event(_Props):
    __slots__ = ()
    mclass = title = "odeEvent"
    names = ("EventFcn", "Direction", "Response", "CallbackFcn")

    def defaults(self):
        return {"EventFcn": _empty(), "Direction": self.check("Direction", _m.Char("both")),
                "Response": self.check("Response", _m.Char("proceed")), "CallbackFcn": _empty()}

    def check(self, name, v):
        if name in ("EventFcn", "CallbackFcn"):
            return _function(v, name)
        r = _enum(*(("matlab.ode.EventDirection", _DIRECTIONS) if name == "Direction" else ("matlab.ode.EventResponse", _RESPONSES)),
                  v, name)
        if not _is_vector(r):
            raise _err("%s must be one value or a vector of them." % name)
        return r

    def shown(self):
        return [n for n in self.names if n != "CallbackFcn" or not _is_empty(self.p[n]) or "callback" in self.p["Response"].texts()]


class _Jacobian(_Props):
    __slots__ = ()
    mclass = title = "odeJacobian"
    names = ("Jacobian", "SparsityPattern")

    def check(self, name, v):
        if name == "SparsityPattern" and _m._iscallable(v):
            raise _err("SparsityPattern must be a matrix.")
        return _numeric_or_function(v, name, True)


class _Mass(_Props):
    __slots__ = ()
    mclass = title = "odeMassMatrix"
    names = ("MassMatrix", "Singular", "StateDependence", "SparsityPattern")

    def defaults(self):
        return {"MassMatrix": _empty(), "Singular": self.check("Singular", _m.Char("maybe")),
                "StateDependence": self.check("StateDependence", _m.Char("weak")), "SparsityPattern": _empty()}

    def check(self, name, v):
        if name == "Singular":
            return _scalar_enum(_enum("matlab.ode.MassSingular", ("maybe", "yes", "no"), v, name), name)
        if name == "StateDependence":
            return _scalar_enum(_enum("matlab.ode.StateDependence", ("weak", "none", "strong"), v, name), name)
        if name == "SparsityPattern" and _m._iscallable(v):
            raise _err("SparsityPattern must be a matrix.")
        return _numeric_or_function(v, name)


class _Sensitivity(_Props):
    __slots__ = ()
    mclass = title = "odeSensitivity"
    names = ("ParameterIndices", "InitialValue", "InitialSlope", "Jacobian")

    def check(self, name, v):
        if name == "ParameterIndices":
            return _indices(v, name)
        if name == "Jacobian":
            return _jacobian(v)
        if not _numeric(v) or len(_m._dims(v)) != 2:
            raise _err("%s must be a numeric matrix." % name)
        return v


def _jacobian(v):
    if type(v) is _Jacobian or _is_empty(v):
        return v
    return _Jacobian().setprop("Jacobian", v)


# (the options of each solver, as the ode page's table gives them)
_BASE = ("InitialStep", "MaxStep", "MinStep", "NormControl", "OutputFcn", "OutputSelection")
_CV = ("InitialStep", "MaxStep", "MinStep", "MaxOrder")
_SOLVERS = {
    "ode45": _BASE, "ode23": _BASE, "ode78": _BASE, "ode89": _BASE, "ode113": _BASE,
    "ode15s": _BASE + ("Vectorization", "MaxOrder", "BDF"), "ode23s": _BASE + ("Vectorization",),
    "ode23t": _BASE + ("Vectorization",), "ode23tb": _BASE + ("Vectorization",),
    "ode15i": _BASE + ("Vectorization", "MaxOrder", "ComputeConsistentInitialConditions"),
    "cvodesnonstiff": _CV, "cvodesstiff": _CV, "idas": _CV + ("ComputeConsistentInitialConditions",)}
_AUTOMATIC = ("auto", "stiff", "nonstiff")
_IMPLICIT = ("ode15s", "ode23s", "ode23t", "ode23tb", "ode15i", "cvodesstiff", "idas")
_SENSITIVE = ("cvodesnonstiff", "cvodesstiff", "idas")
# (which of Sagebrush's solvers solves each)
_KERNEL = {"ode45": "ode45", "ode23": "ode23", "ode15s": "ode15s", "ode23s": "ode23s", "cvodesnonstiff": "ode45",
           "cvodesstiff": "ode15s"}
_TITLES = {"cvodesnonstiff": "CVODESNonstiff", "cvodesstiff": "CVODESStiff"}


class _Options(_Props):
    __slots__ = ("solver",)

    def __init__(self, solver):
        self.solver = solver
        self.p = {}
        for n in _SOLVERS[solver]:
            self.p[n] = _onoff(_m.Char("off"), n) if n in ("NormControl", "Vectorization", "BDF") else \
                (12.0 if solver == "cvodesnonstiff" else 5.0) if n == "MaxOrder" else _empty()

    @property
    def title(self):
        return _TITLES.get(self.solver, self.solver.upper())

    @property
    def mclass(self):
        return "matlab.ode.options." + self.title

    def copy(self):
        r = _Options(self.solver)
        r.p = {k: _m.cp(v) for k, v in self.p.items()}
        return r

    def check(self, name, v):
        if name in ("NormControl", "Vectorization", "BDF"):
            return _onoff(v, name)
        if _is_empty(v):
            return _empty()
        if name == "OutputFcn":
            return _function(v, name)
        if name == "OutputSelection":
            return _indices(v, name)
        if name == "ComputeConsistentInitialConditions":
            raise _err("%s: ComputeConsistentInitialConditions is not supported in Sagebrush." % self.solver)
        x = float(_vector(v)[0]) if _real(v) and _m._numel(v) == 1 else _math.nan
        if name == "MaxOrder":
            hi = 12 if self.solver == "cvodesnonstiff" else 5
            if not (1 <= x <= hi and x == _math.floor(x)):
                raise _err("MaxOrder must be an integer from 1 to %d." % hi)
        elif not x > 0:
            raise _err("%s must be a positive scalar." % name)
        return v


_SOLVER_ID = "matlab.ode.SolverID"
_ALL = _AUTOMATIC + tuple(_SOLVERS)


class _Ode(_Props):
    __slots__ = ("options",)
    mclass = title = "ode"
    problem = ("ODEFcn", "Parameters", "InitialTime", "InitialValue", "InitialSlope", "Jacobian", "MassMatrix", "EventDefinition",
               "NonNegativeVariables", "Waypoints", "Sensitivity", "EquationType")
    solving = ("AbsoluteTolerance", "RelativeTolerance", "JacobianMethod", "SeparateComplexParts", "Solver")
    names = problem + solving

    def __init__(self):
        self.p = {n: _empty() for n in self.names}
        self.options = None     # the SolverOptions set (None: the defaults)
        self.p["InitialTime"] = 0.0
        self.p["AbsoluteTolerance"], self.p["RelativeTolerance"] = 1e-6, 1e-3
        for n, v in (("EquationType", "standard"), ("JacobianMethod", "numerical"), ("SeparateComplexParts", "off"), ("Solver", "auto")):
            self.p[n] = self.check(n, _m.Char(v))

    def copy(self):
        r = _Ode.__new__(_Ode)
        r.p = {k: _m.cp(v) for k, v in self.p.items()}
        r.options = self.options.copy() if self.options is not None else None
        return r

    def equal(self, other, nan_equal):
        return _Props.equal(self, other, nan_equal) and \
            self.getprop("SolverOptions").equal(other.getprop("SolverOptions"), nan_equal)

    def text(self, name):
        return self.p[name].texts()[0]

    def getprop(self, name):
        if name == "SelectedSolver":
            return _enum(_SOLVER_ID, _ALL, _m.Char(self.selected()), name)
        if name == "SolverOptions":
            return self.options.copy() if self.options is not None else _Options(self.selected())
        if name == "DelayDefinition":
            return _empty()
        if name in ("solve", "solutionFcn", "consistentInitialConditions"):
            return _m.Builtin(lambda nargout, *a: _m._B[name].call(nargout, [self] + list(a)), name, (0, None))
        return _Props.getprop(self, name)

    def setprop(self, name, v):
        if name == "SelectedSolver":
            return _Props.check(self, name, v)
        if name == "DelayDefinition":
            raise _err("ode: delay differential equations are not supported in Sagebrush.")
        if name == "SolverOptions":
            if self.text("Solver") in _AUTOMATIC:
                raise _err("ode: SolverOptions is read-only while Solver is \"%s\": set Solver to a solver's name first."
                           % self.text("Solver"), "MATLAB:class:SetProhibited")
            if type(v) is not _Options or v.solver != self.selected():
                raise _err("ode: SolverOptions must be options of the solver %s." % self.selected())
            r = self.copy()
            r.options = v.copy()
            return r
        r = _Props.setprop(self, name, v)
        if name == "Solver" and r.text("Solver") != self.text("Solver"):
            r.options = None
            if r.text("Solver") == "ode15i":
                r.p["EquationType"] = r.check("EquationType", _m.Char("fullyimplicit"))
            elif self.text("Solver") == "ode15i":
                r.p["EquationType"] = r.check("EquationType", _m.Char("standard"))
        return r

    def check(self, name, v):
        what = "ode: " + name
        if name == "ODEFcn":
            return _function(v, what)
        if name == "Parameters":
            return v
        if name == "InitialTime":
            if not _real(v) or _m._numel(v) != 1 or not _math.isfinite(float(_vector(v)[0])):
                raise _err("%s must be a finite real scalar." % what)
            return v
        if name in ("InitialValue", "InitialSlope"):
            if _is_empty(v):
                return _empty()
            if not _numeric(v) or _m.class_(v) not in ("double", "single") or not _is_vector(v):
                raise _err("%s must be a vector of class double or single." % what)
            return v
        if name == "EquationType":
            if _istext(v) and _text(v).lower() == "delay":
                raise _err("ode: delay differential equations are not supported in Sagebrush.")
            return _scalar_enum(_enum("matlab.ode.EquationType", ("standard", "fullyimplicit"), v, what), what)
        if name == "Jacobian":
            return _jacobian(v)
        if name == "MassMatrix":
            return v if type(v) is _Mass or _is_empty(v) else _Mass().setprop("MassMatrix", v)
        if name in ("EventDefinition", "Sensitivity"):
            cls = _Event if name == "EventDefinition" else _Sensitivity
            if type(v) is not cls and not _is_empty(v):
                raise _err("%s must be an %s object." % (what, cls.mclass))
            return v
        if name == "NonNegativeVariables":
            return _indices(v, what)
        if name == "Waypoints":
            if not _is_empty(v) and not (_real(v) and _is_vector(v) and np.all(np.isfinite(_vector(v)))):
                raise _err("%s must be a vector of finite real times." % what)
            return v
        if name in ("AbsoluteTolerance", "RelativeTolerance"):
            one = name == "RelativeTolerance"
            if not _real(v) or _m._numel(v) == 0 or not _is_vector(v) or one and _m._numel(v) != 1 or \
                    not np.all((_vector(v) > 0) & np.isfinite(_vector(v))):
                raise _err("%s must be a positive scalar%s." % (what, "" if one else " or a vector of positive numbers"))
            return v
        if name == "SeparateComplexParts":
            return _onoff(v, what)
        if name == "JacobianMethod":
            return _scalar_enum(_enum("matlab.ode.JacobianMethod", ("numerical", "autodiff"), v, what), what)
        if _istext(v) and _text(v).lower() in ("dde23", "ddesd", "ddensd"):
            raise _err("ode: delay differential equations are not supported in Sagebrush.")
        return _scalar_enum(_enum(_SOLVER_ID, _ALL, v, what), what)

    def selected(self):
        """the solver in use.  The pages show the automatic choice for some problems and leave the rest of its rule open:
        ode45 without a reason for another, a stiff solver with a Jacobian or a singular mass matrix, and for
        sensitivities one of the three solvers that have them"""
        s = self.text("Solver")
        if s not in _AUTOMATIC:
            return s
        sens = not _is_empty(self.p["Sensitivity"])
        if self.text("EquationType") == "fullyimplicit":
            return "idas" if sens else "ode15i"
        mass = self.p["MassMatrix"]
        if sens and not _is_empty(mass):
            return "idas"
        stiff = s == "stiff" or s == "auto" and (not _is_empty(self.p["Jacobian"]) or not _is_empty(mass) and _singular(mass))
        if sens:
            return "cvodesstiff" if stiff else "cvodesnonstiff"
        return "ode15s" if stiff else "ode45"

    def blocks(self):
        sel = self.selected()
        p = dict(self.p, SelectedSolver=self.getprop("SelectedSolver"))
        implicit = sel in _IMPLICIT
        top = [n for n in self.problem if n == "ODEFcn" or n == "InitialValue" or n == "Jacobian" and implicit or not _is_empty(p[n])]
        low = ["AbsoluteTolerance", "RelativeTolerance"]
        if implicit:
            low.append("JacobianMethod")
        if self.text("SeparateComplexParts") == "on":
            low.append("SeparateComplexParts")
        low.append("Solver")
        if self.text("Solver") in _AUTOMATIC:
            low.append("SelectedSolver")
        w = max(len(n) for n in top + low)
        gap = "\n" if _m._doc_layout() or _m._format["spacing"] != "loose" else "\n\n"
        return _head("  ode with properties:"), ["   Problem definition\n" + _lines(p, top, w) + gap + "   Solver properties\n"
                                            + _lines(p, low, w) + gap + "  Show all properties"], True


_REASONS = ("complete", "outputfcn", "event", "minstepfailure")


class _Results(_Props):
    """what solve returns.  moved: a callback changed the solution at an event, and the pages don't say which of the two
    values EventSolution (EventSensitivity) then has"""
    __slots__ = ("moved",)
    mclass = "matlab.ode.ODEResults"
    title = "ODEResults"

    def __init__(self, p, moved=False):
        self.p, self.moved = p, moved

    def copy(self):
        return _Results({k: _m.cp(v) for k, v in self.p.items()}, self.moved)

    def getprop(self, name):
        if name == "EventSolution" and self.moved:
            raise _err("EventSolution: the event's callback changed the solution, and whether MATLAB logs it before or after the "
                       "change is not documented, so Sagebrush doesn't choose. Time and Solution hold both, one after the other.")
        return _Props.getprop(self, name)

    def blocks(self):
        if not self.moved:
            return _Props.blocks(self)
        size = "[%s %s]" % (_m._dimstr(_m._dims(self.p["EventSolution"])), _m.class_(self.p["EventSolution"]))
        rows = [(n, size if n == "EventSolution" else _shown(self.p[n])) for n in self.p]
        w = max(len(n) for n in self.p)
        return _head("  ODEResults with properties:"), ["\n".join("    %s: %s" % (n.rjust(w), t) for n, t in rows)], True


# ------------------------------------------------------------------ the problem, for the solvers


def _rank(M):
    """the rank, a complex matrix's as half that of its real form, whose singular values are M's, each twice"""
    cplx = np.iscomplexobj(M)
    s = np.linalg.svd(_pairs(M) if cplx else M)[1]
    r = int(np.sum(s > max(M.shape) * _EPS * s[0])) if s.size and s[0] > 0 else 0
    return r // 2 if cplx else r


def _divide(M, b):
    """M \\ b for a nonsingular M and a vector or matrix b, complex ones in their real and imaginary parts"""
    if not np.iscomplexobj(M) and not np.iscomplexobj(b):
        return np.linalg.solve(M, b)
    n = M.shape[0]
    x = np.linalg.solve(_pairs(M), np.concatenate([b.real, b.imag]))
    return x[:n] + 1j * x[n:]


def _singular(mass):
    """whether a mass matrix is known to be singular: said to be, or a constant one that is"""
    M, said = mass.p["MassMatrix"], mass.p["Singular"].texts()[0]
    if said != "maybe":
        return said == "yes"
    if _is_empty(M) or _m._iscallable(M):
        return False
    M = _matrix(M)
    return M.shape[0] == M.shape[1] and bool(np.all(np.isfinite(M))) and _rank(M) < M.shape[0]


def _count(f, output=False):
    """how many inputs (outputs) a function has, None where that isn't known, negative with varargin"""
    try:
        return int(_m._B["nargout" if output else "nargin"].call(1, [f]))
    except _m.MatlabError:
        return None


class _Caller:
    """a user's function of k arguments and, where there are any and it takes them, the parameters"""

    def __init__(self, f, k, params):
        self.f, self.k = f, k
        n = _count(f)
        self.with_p = not _is_empty(params) and not (n is not None and 0 <= n <= k)

    def __call__(self, args, p, nargout=1):
        return _m._call(self.f, args + [_m.cp(p)] if self.with_p else args, nargout)


def _column(y):
    return _m._unmat(np.array(y).reshape((-1, 1)))


class _Differences:
    """df/dx for the values x of one argument of an ODE function, by central differences.  A step in proportion to x[k]
    is usual, but its change of f can be lost in f's rounding: 1 + p with p = 1e-12.  So where a difference is no more
    than that rounding, and the rounding matters to the solution (small: the errors of f over all the time that don't),
    search looks for a step that shows the derivative.  What it finds is kept, but only as a first guess for the next
    time: f changes with t and y (exp(-p*t) doesn't depend on p at t = 0), so a longer step is used only where a part of
    it gives the same derivative there (derived here)"""

    def __init__(self, prob, what, small):
        self.prob, self.what, self.small, self.kept = prob, what, small, {}

    def pair(self, value, x, k, h):
        """(the difference quotients of f's components, the size of their rounding errors)"""
        a, b = x.copy(), x.copy()
        a[k] += h
        b[k] -= h
        u, v = value(a), value(b)
        w = a[k] - b[k]
        return (u - v) / w, 4 * self.prob.feps * np.maximum(np.abs(u), np.abs(v)) / w

    def column(self, k, x, h0, value, near, size=0.0):
        """df/dx[k], with steps h0 or longer.  near(): at a point near this one, where no component is 0, value and x,
        the size of numbers that f may add and take away; size: of what the derivative
        changes over the time, whose relative tolerance tells what matters too"""
        h0 = max(h0, 1e-307)
        D, noise = self.pair(value, x, k, h0)
        value1, x1, scale = near()
        small = np.maximum(self.small, 0.1 * self.prob.rtol * size) / self.prob.span + np.zeros(self.prob.n)
        hidden = np.maximum(noise, 2 * self.prob.feps * scale / h0)
        doubt = (hidden > min(1e-3, 0.1 * self.prob.rtol) * np.abs(D)) & (hidden > small)
        if not np.any(doubt):
            return D
        # (the steps found; the calls until a component that they don't change is looked at again)
        kept = self.kept.get(k)
        if kept is not None and kept[1] > 0:
            kept[1] -= 1
            E = self.checked(k, x, value, D, hidden, doubt, kept[0], h0, small)
            if E is not None:
                return E
        # (at a point near this one a component may show what it hides where it is 0)
        try:
            found = self.search(k, x1, h0, value1, small, scale)
        except _m.MatlabError:
            found = None
        if found is not None:
            E = self.checked(k, x, value, D, hidden, doubt, found[0], h0, small)
            if E is not None:
                self.kept[k] = [found[0], 10 * found[1]]
                return E
        found = self.search(k, x, h0, value, small, scale)
        if found is None:
            return D
        self.kept[k] = [found[0], 10 * found[1]]
        return np.where(doubt, found[2], D)

    def checked(self, k, x, value, D, hidden, doubt, steps, h0, small):
        """the derivative with the steps for the components in doubt, D for the others; None where a step doesn't show it"""
        E = D.copy()
        for h in np.unique(steps[doubt]):
            at = doubt & (steps == h)
            try:
                d, e = (D, hidden) if h <= h0 else self.pair(value, x, k, h)
                part = self.pair(value, x, k, 0.381966 * h)[0]
            except _m.MatlabError:
                # (f isn't defined that far from here)
                return None
            d, e, part = d[at], e[at], part[at]
            if not np.all(np.isfinite(d) & np.isfinite(part)):
                return None
            none = (d == 0) & (part == 0) & (D[at] == 0)
            same = e + np.abs(d - part) <= np.maximum(1e-4 * np.abs(d), small[at])
            if not np.all(none | same & (np.abs(d - D[at]) <= 2 * hidden[at] + 1e-3 * np.abs(d))):
                return None
            E[at] = d
        return E

    def search(self, k, x, h0, value, small, scale):
        """(a step for each component, one for all where that is as good, the calls it took, the derivative with the best
        step for each), None where f has no values.
        It tries steps from h0 on, each 512 times the last.  A step shows the derivative when a part of it (no simple
        one, for differences of a few roundings) gives the same up to 1e-4; longer ones are better as long as they agree
        with it.  A component that no step changes doesn't depend on x[k]"""
        n, eps = self.prob.n, self.prob.feps
        best, step, err = np.zeros(n), np.zeros(n), np.full(n, np.inf)
        shown, seen, live = np.zeros(n, dtype=bool), np.zeros(n, dtype=bool), np.ones(n, dtype=bool)
        tried = []
        enough = 512 * _CBRT_EPS * max(1.0, abs(x[k]))
        h, calls, widest = h0, 0, 0.0
        while h < 1e290:
            try:
                d, e = self.pair(value, x, k, h)
                calls += 2
                part = d
                if np.any(d[live] != 0):
                    part = self.pair(value, x, k, 0.381966 * h)[0]
                    calls += 2
            except _m.MatlabError:
                # (no steps of this length to both sides: a long one to one side shows whether a component changes at all)
                try:
                    a = x.copy()
                    a[k] += 1e-3 * max(1.0, abs(x[k]))
                    seen |= live & (value(a) != value(x))
                except _m.MatlabError:
                    pass
                break
            live &= np.isfinite(d) & np.isfinite(part) & np.isfinite(e)
            if not np.any(live):
                break
            widest = h
            hidden = np.maximum(e, 2 * eps * scale / h)
            off = e + np.abs(d - part)
            tried.append((h, d, off))
            still = live & ~seen & (d == 0)
            step[still], err[still] = h, hidden[still]
            seen |= live & (d != 0)
            live &= ~shown | (np.abs(d - best) <= 3 * err)
            good = live & (d != 0) & (off <= 1e-4 * np.abs(d))
            take = live & (d != 0) & (good & ~shown | (off < err))
            best[take], step[take], err[take] = d[take], h, off[take]
            shown |= good
            more = live & np.where(shown, err > 1e-9 * np.abs(best), (h < enough) | (hidden > small))
            if not np.any(more):
                break
            h *= 512
        if not calls or not widest:
            return None
        lost = ~shown & seen & (err > 0.05 * np.abs(best)) & (err > 10 * small) & \
            (err > self.prob.rtol * np.max(np.abs(best)))
        if np.any(lost):
            raise _Lost("%s: the derivative of ODEFcn with respect to %s %d is lost in its rounding errors: give the "
                        "function's derivative, the Jacobian of %s." % (self.prob.who, self.what[0], k + 1, self.what[1]))
        still = ~seen
        if np.any(still):
            # (at the step of the others, for no more calls than theirs, unless h0 would show nothing)
            others = step[shown]
            step[still] = max(float(np.max(others)) if others.size else 0.0, widest if 2 * eps * scale / h0 > 1e-3 else 0.0)
        far = float(np.max(step[still])) if np.any(still) else 0.0
        for h, d, off in reversed(tried):
            fits = off + np.abs(d - best) <= np.maximum(4 * err, 1e-3 * self.prob.rtol * np.abs(best))
            if h >= far and np.all(fits | still):
                step[:] = h
                break
        return step, calls, best


class _Lost(_m.MatlabError):
    """a derivative that differences can't give"""


class _Problem:
    """an ode object read for solving: its state z is y, y's real and then imaginary parts, or y and then the
    sensitivities column by column"""

    def __init__(self, F, who):
        self.F, self.who = F, who
        p = F.p
        self.solver = F.selected()
        for need in ("ODEFcn", "InitialValue"):
            if _is_empty(p[need]):
                raise _err("%s: the ode object's %s is not set." % (who, need))
        if self.solver not in _KERNEL:
            raise _err("%s: the solver %s is not in Sagebrush. ode45, ode23, ode15s, ode23s, cvodesnonstiff and cvodesstiff are."
                       % (who, self.solver))
        if F.text("EquationType") != "standard":
            raise _err("%s: fully implicit problems are not supported in Sagebrush." % who)
        if not _is_empty(p["NonNegativeVariables"]):
            raise _err("%s: NonNegativeVariables is not supported in Sagebrush." % who)
        self.kernel = _KERNEL[self.solver]
        self.implicit = self.solver in _IMPLICIT
        self.single = any(_m.class_(p[k]) == "single" for k in
                          ("InitialTime", "InitialValue", "Parameters", "AbsoluteTolerance", "RelativeTolerance"))
        self.t0 = float(_vector(p["InitialTime"])[0])
        y0 = _vector(p["InitialValue"])
        if not np.all(np.isfinite(y0)):
            raise _err("%s: InitialValue must be finite." % who)
        self.n = n = y0.size
        self.params = p["Parameters"]
        self.rtol = float(_vector(p["RelativeTolerance"])[0])
        atol = _vector(p["AbsoluteTolerance"])
        if atol.size not in (1, n):
            raise _err("%s: AbsoluteTolerance must be a scalar or have one value per solution component." % who)
        self.atol = np.array([float(x) for x in atol]) if atol.size == n else np.full(n, float(atol[0]))
        self.f = _Caller(p["ODEFcn"], 2, self.params)
        self.nsens = 0
        self.feps = _EPS    # (the relative rounding of ODEFcn's values)
        self.span = 1.0     # (the longest way from InitialTime, _Solution's to set)
        self.by_y = _Differences(self, ("solution component", "the ode object"), 0.1 * self.rtol)
        self.by_p = _Differences(self, ("parameter", "odeSensitivity"), 0.1 * self.atol)
        self.jac = self.mass = self.M = None
        if self.implicit and not _is_empty(p["Jacobian"]) and not _is_empty(p["Jacobian"].p["Jacobian"]):
            J = p["Jacobian"].p["Jacobian"]
            if type(J) is _m.Cell:
                raise _err("%s: a cell array of Jacobians is for fully implicit problems." % who)
            self.jac = (_Caller(J, 2, self.params), None) if _m._iscallable(J) else (None, self.square(J, "the Jacobian"))
        elif self.implicit and F.text("JacobianMethod") == "autodiff":
            raise _err("%s: JacobianMethod \"autodiff\" is not supported in Sagebrush." % who)
        self.cplx = np.iscomplexobj(y0)
        if not _is_empty(p["MassMatrix"]) and not _is_empty(p["MassMatrix"].p["MassMatrix"]):
            self.read_mass(p["MassMatrix"])
        f0 = self.user(self.t0, y0, self.params)
        const = [self.jac[1] if self.jac else None, self.M]
        self.cplx = self.cplx or np.iscomplexobj(f0) or any(np.iscomplexobj(x) for x in const if x is not None)
        if self.M is not None and _rank(self.M) < n:
            self.check_consistent(y0, f0)
        self.z0 = np.concatenate([y0.real, y0.imag]) if self.cplx else y0.astype(float)
        self.ztol = np.concatenate([self.atol, self.atol]) if self.cplx else self.atol
        if not _is_empty(p["Sensitivity"]):
            self.read_sensitivity(p["Sensitivity"])
        self.read_events(p["EventDefinition"])

    def square(self, v, what):
        A = _matrix(v)
        if A.shape != (self.n, self.n):
            raise _err("%s: %s must be %d-by-%d." % (self.who, what, self.n, self.n))
        return A

    def read_mass(self, mass):
        M = mass.p["MassMatrix"]
        fixed = self.kernel in ("ode15s", "ode23s")
        if self.solver in _SENSITIVE:
            raise _err("%s: %s with a mass matrix is not supported in Sagebrush." % (self.who, self.solver))
        if not _m._iscallable(M):
            M = self.square(M, "the mass matrix")
            if fixed:
                self.M = M
            else:
                self.mass = lambda t, y, p: M
            return
        if self.solver == "ode23s":
            raise _err("%s: ode23s needs a constant mass matrix." % self.who)
        if mass.p["Singular"].texts()[0] == "yes":
            raise _err("%s: a singular mass matrix that is a function is not supported in Sagebrush: only a constant one is." % self.who)
        alone = mass.p["StateDependence"].texts()[0] == "none"
        call = _Caller(M, 1 if alone else 2, self.params)
        self.mass = lambda t, y, p: self.square(call([float(t)] if alone else [float(t), _column(y)], p), "the mass matrix")
        if not alone:
            # (M(t, y) \ f has another derivative than M \ J: by differences)
            self.jac = None

    def divide(self, t, y, p, b):
        """M \\ b with the mass matrix at (t, y)"""
        M = self.mass(t, y, p)
        if not np.all(np.isfinite(M)) or _rank(M) < self.n:
            raise _err("%s: the mass matrix is singular at t = %g; Sagebrush solves such a problem only for a constant mass matrix, "
                       "with ode15s or ode23s." % (self.who, t))
        return _divide(M, b)

    def check_consistent(self, y0, f0):
        """refuses initial values that don't satisfy the algebraic equations, the rows of f where M gives nothing"""
        k = _rank(self.M)
        if np.iscomplexobj(self.M):
            r = np.linalg.svd(_pairs(self.M))[0][:, 2 * k:].T @ np.concatenate([f0.real, f0.imag])
        else:
            r = np.linalg.svd(self.M)[0][:, k:].T @ f0
        if np.max(np.abs(r)) > float(np.max(self.atol)) + self.rtol * float(np.max(np.abs(y0))):
            raise _err("%s: InitialValue doesn't satisfy the algebraic equations of this problem with a singular mass matrix. MATLAB "
                       "adjusts such values by a rule it doesn't document; in Sagebrush give consistent ones." % self.who)

    def user(self, t, y, p):
        """the ODE function's value, M divided out"""
        v = self.f([float(t), _column(y)], p)
        if not _numeric(v):
            raise _err("%s: ODEFcn must return a numeric vector." % self.who)
        if _m._dims(v) != (self.n, 1):
            raise _err("%s: ODEFcn must return a column vector of length %d, the length of InitialValue, not a value of size %s."
                       % (self.who, self.n, _m._dimstr(_m._dims(v))))
        self.feps = 2.0 ** -23 if _m.class_(v) == "single" else _EPS
        v = _vector(v)
        return self.divide(t, y, p, v) if self.mass is not None else v

    def y(self, z):
        """the solution in a state, or in the columns of several"""
        return z[:self.n] + 1j * z[self.n:] if self.cplx else z[:self.n]

    def state(self, y, z):
        """the state z with the solution y"""
        return np.concatenate([y.real, y.imag]) if self.cplx else np.concatenate([y.real, z[self.n:]])

    def rhs(self, t, z, p):
        y = self.y(z)
        v = self.user(t, y, p)
        if self.cplx:
            return np.concatenate([v.real, v.imag])
        if np.iscomplexobj(v):
            if np.any(v.imag != 0):
                raise _err("%s: ODEFcn, or the mass matrix, became complex at t = %g: give a complex InitialValue, such as complex(y0), to solve in "
                           "complex numbers." % (self.who, t))
            v = v.real
        if not self.nsens:
            return v
        S = z[self.n:].reshape((self.nsens, self.n)).T
        dS = self.dfdy(t, y, p) @ S + self.dfdp(t, y, p, S)
        return np.concatenate([v, dS.T.reshape(-1)])

    def real_value(self, t, y, p):
        v = self.user(t, y, p)
        if np.iscomplexobj(v):
            raise _err("%s: sensitivities of a complex problem are not supported in Sagebrush." % self.who)
        return v

    def dfdy(self, t, y, p):
        if self.jac is not None:
            return self.jacobian(t, y, p)
        J = np.zeros((self.n, self.n))
        value = lambda x: self.real_value(t, x, p)  # noqa: E731
        near = lambda: (value, self.near(y), self.size(y))  # noqa: E731
        for j in range(self.n):
            J[:, j] = self.by_y.column(j, y, _CBRT_EPS * max(abs(y[j]), self.atol[j] / self.rtol), value, near)
        return J

    def size(self, y):
        return max(1.0, float(np.max(np.abs(y))))

    def near(self, y):
        """a point near y, where no component is 0 and none has a simple ratio to another"""
        return y + 1e-3 * np.maximum(np.abs(y), self.atol / self.rtol) * (1 + np.sqrt(np.arange(1.0, self.n + 1)) % 1)

    def jacobian(self, t, y, p):
        call, J = self.jac
        if call is not None:
            J = self.square(call([float(t), _column(y)], p), "the Jacobian")
        if self.mass is not None:
            J = self.divide(t, y, p, J)
        return J

    def read_sensitivity(self, S):
        if self.solver not in _SENSITIVE:
            raise _err("%s: %s has no sensitivity analysis: cvodesnonstiff and cvodesstiff have." % (self.who, self.solver))
        if self.cplx:
            raise _err("%s: sensitivities of a complex problem are not supported in Sagebrush." % self.who)
        if not _numeric(self.params) or _m._numel(self.params) == 0 or _m.class_(self.params) not in ("double", "single") or \
                not _real(self.params):
            raise _err("%s: sensitivity analysis needs numeric Parameters, real ones in Sagebrush." % self.who)
        size = _m._numel(self.params)
        ix = S.p["ParameterIndices"]
        self.which = np.arange(size) if _is_empty(ix) else _vector(ix).astype(int) - 1
        if np.any(self.which >= size):
            raise _err("%s: ParameterIndices must not exceed the number of Parameters, %d." % (self.who, size))
        m = self.which.size
        S0 = S.p["InitialValue"]
        S0 = np.zeros((self.n, m)) if _is_empty(S0) else _matrix(S0)
        if S0.shape != (self.n, m) or np.iscomplexobj(S0) or not np.all(np.isfinite(S0)):
            raise _err("%s: the sensitivities' InitialValue must be a real %d-by-%d matrix." % (self.who, self.n, m))
        J = S.p["Jacobian"]
        J = _empty() if _is_empty(J) else J.p["Jacobian"]
        if type(J) is _m.Cell:
            raise _err("%s: the sensitivities' Jacobian must be a matrix or a function handle." % self.who)
        self.jp = None if _is_empty(J) else (_Caller(J, 2, self.params), None) if _m._iscallable(J) else (None, J)
        self.nsens = m
        self.z0 = np.concatenate([self.z0, S0.T.reshape(-1)])
        self.ztol = np.tile(self.atol, m + 1)

    def dfdp(self, t, y, p, S):
        m = self.nsens
        if self.jp is not None:
            call, J = self.jp
            J = _matrix(call([float(t), _column(y)], p) if call is not None else J)
            if J.shape != (self.n, m) or np.iscomplexobj(J):
                raise _err("%s: the sensitivities' Jacobian must be a real %d-by-%d matrix." % (self.who, self.n, m))
            return J
        J = np.zeros((self.n, m))
        P = np.array(_m._farr(p), dtype=float)
        flat = P.reshape(-1)
        at = lambda y: lambda x: self.real_value(t, y, _m._box(x.reshape(P.shape)))  # noqa: E731
        near = lambda: (at(self.near(y)), flat, self.size(y))  # noqa: E731
        value = at(y)
        for j, k in enumerate(self.which):
            # (a parameter 0 says nothing of its scale: a step so short that a longer one is looked for)
            J[:, j] = self.by_p.column(int(k), flat, _CBRT_EPS * (abs(flat[k]) or 2.0 ** -36), value, near, np.abs(S[:, j]))
        return J

    def zjac(self, t, z, p):
        """the Jacobian of rhs for the implicit solvers (for sensitivities without d2f, which only slows Newton's
        iteration)"""
        y = self.y(z)
        J = self.dfdy(t, y, p) if self.nsens else self.jacobian(t, y, p)
        if self.cplx:
            return _pairs(J)
        if np.iscomplexobj(J):
            raise _err("%s: the Jacobian is complex and the problem is not." % self.who)
        if not self.nsens:
            return J
        n = self.n
        out = np.zeros((n * (self.nsens + 1), n * (self.nsens + 1)))
        for i in range(self.nsens + 1):
            out[i * n:(i + 1) * n, i * n:(i + 1) * n] = J
        return out

    # -------------------------------------------------------------- events

    def read_events(self, E):
        self.ev = None
        if _is_empty(E) or _is_empty(E.p["EventFcn"]):
            return
        self.ev = _Caller(E.p["EventFcn"], 2, self.params)
        self.directions = E.p["Direction"].a
        self.responses = E.p["Response"].a
        self.callback = E.p["CallbackFcn"]
        if np.any(self.responses == 2):
            if _is_empty(self.callback):
                raise _err("%s: the Response \"callback\" needs a CallbackFcn." % self.who)
            if self.nsens:
                raise _err("%s: an event's callback with sensitivity analysis is not supported in Sagebrush." % self.who)

    def event_values(self, t, z, p):
        v = self.ev([float(t), _column(self.y(z))], p)
        if not _real(v) and type(v) is not bool or _m._numel(v) and not _is_vector(v):
            raise _err("%s: EventFcn must return a real scalar or vector." % self.who)
        v = _vector(v).astype(float)
        for a, what in ((self.directions, "Direction"), (self.responses, "Response")):
            if a.size not in (1, v.size):
                raise _err("%s: %s must be one value or one for each of EventFcn's %d outputs." % (self.who, what, v.size))
        return v

    def respond(self, t, z, which, p):
        """the callback at an event: (stop, the state after it, the parameters)"""
        y = self.y(z)
        ie = _m._unmat(np.array([[float(k) for k in which]]))
        args = [float(t), _column(y), ie, _m.cp(p)]
        k = _count(self.callback)
        if k is not None and 0 <= k < 4:
            args = args[:k]
        out = _count(self.callback, True)
        out = 3 if out is not None and out < 0 else 1 if out is None else min(max(out, 1), 3)
        r = _m._call(self.callback, args, out)
        r = list(r) if out > 1 else [r]
        if _m.class_(r[0]) != "logical" or _m._numel(r[0]) != 1:
            raise _err("%s: CallbackFcn's first output, stop, must be a logical scalar." % self.who)
        if len(r) > 1 and r[1] is not _m.NOVAL:
            if not _numeric(r[1]) or _m._numel(r[1]) != self.n:
                raise _err("%s: CallbackFcn's second output must be a solution vector of length %d." % (self.who, self.n))
            new = _vector(r[1])
            if np.iscomplexobj(new) and not self.cplx:
                raise _err("%s: CallbackFcn returned a complex solution for a real problem." % self.who)
            y = new
        if len(r) > 2 and r[2] is not _m.NOVAL:
            p = r[2]
        return bool(_m._logical_val(r[0])), self.state(y, z), p


def _pairs(A):
    """a complex matrix as the real one it is on (real parts, imaginary parts)"""
    return np.vstack([np.hstack([A.real, -A.imag]), np.hstack([A.imag, A.real])])


# ------------------------------------------------------------------ the integration


class _Step:
    """a solver's step: its start t0 and width h, the states y0 and y1 at its ends, and the solution inside.  ode45's and
    ode23's steps are lib/_matlab_rk.py's, the stiff solvers' are lib/_matlab_ode_stiff.py's tuples"""
    __slots__ = ("kernel", "step", "t0", "h", "y0", "y1")

    def __init__(self, kernel, step):
        self.kernel, self.step = kernel, step
        if isinstance(step, _rk.Step):
            self.t0, self.h = step.t0, step.t1 - step.t0
            self.y0, self.y1 = np.array(step.y0), np.array(step.y1)
        else:
            self.t0, self.h, self.y0, self.y1 = step[:4]

    def at(self, ts):
        """(states, slopes) at the times ts, one column each"""
        if isinstance(self.step, _rk.Step):
            return np.stack([self.step(t) for t in ts], 1), np.stack([self.step.slope(t) for t in ts], 1)
        import _matlab_ode_stiff
        return _matlab_ode_stiff.interp(self.kernel, self.step, (np.asarray(ts, dtype=float) - self.t0) / self.h)


class _Path:
    """the solution from the problem's start in one direction: pieces, each (a solver's step, where it ends, whether it
    is cut short, whether the solution jumps at its start), the events, and why it ended"""

    def __init__(self, prob, direction, options, maxstep):
        self.prob, self.d, self.options, self.maxstep = prob, direction, options, float(maxstep)
        self.pieces, self.events, self.moved, self.reason = [], [], False, "complete"
        self.t, self.z, self.p = prob.t0, prob.z0, prob.params
        self.jump = False   # a callback changed the solution at t, the end of the last piece
        self.fired = {}     # the events there, each with its value before the callback
        self.last = {}      # the last time of each event with a callback, and how often it came at once after another

    def run(self, end):
        """on to the time end, or to what stops it"""
        way = self.prob.F.p["Waypoints"]
        way = sorted((float(w) for w in _vector(way)), key=lambda w: w * self.d) if not _is_empty(way) else []
        for target in [w for w in way if self.d * self.t < self.d * w < self.d * end] + [end]:
            while self.reason == "complete" and self.d * (target - self.t) > 0:
                self.segment(target)

    def segment(self, target):
        prob, p, start, z0 = self.prob, self.p, self.t, self.z
        flat = lambda z: np.array(_m._farr(z), dtype=float).reshape(-1)  # noqa: E731
        call = lambda f, lo=2: _m.Builtin(f, prob.who, (lo, lo))  # noqa: E731
        opts = dict(self.options)
        opts["MaxStep"] = self.maxstep
        if "InitialStep" in opts:
            opts["InitialStep"] = min(opts["InitialStep"], self.maxstep)
        if prob.M is not None:
            opts["Mass"] = _m._unmat(_pairs(prob.M) if prob.cplx else prob.M)
        if prob.implicit and (prob.jac is not None or prob.nsens):
            opts["Jacobian"] = call(lambda nargout, t, z: _m._unmat(prob.zjac(t, flat(z), p)))
        if prob.ev is not None:
            first = prob.event_values(start, z0, p)
            # (events at their zero here, or just moved off it: the first step's crossings of these are early_events')
            own = [j for j in range(first.size) if first[j] == 0 or j in self.fired]

            def events(nargout, t, z):
                v = prob.event_values(t, flat(z), p)
                if own and t == start and np.array_equal(flat(z), z0):
                    v[own] = 0.0
                full = lambda a: a if a.size == v.size else np.full(v.size, a[0])  # noqa: E731
                sign = np.array([0.0, 1.0, -1.0])[full(prob.directions).astype(int)]
                return [_column(x) if v.size else _empty() for x in (v, (full(prob.responses) > 0).astype(float), sign)]
            opts["Events"] = call(events)
        solver = _ode
        if prob.kernel in ("ode15s", "ode23s"):
            import _matlab_ode_stiff as solver
        sol = solver._solve(prob.kernel, 1, [call(lambda nargout, t, z: _column(prob.rhs(t, flat(z), p))),
                                             _m._unmat(np.array([[start, target]])), _column(z0), _m._struct1(opts)]).a[0]
        data = sol["idata"].a[0]["_steps"]
        steps, end = [_Step(prob.kernel, st) for st in data.steps], data.end
        if not steps:
            # (not even one step: the solution ends where it was)
            self.reason = "minstepfailure"
            return
        te = None
        if prob.ev is not None:
            slack = 16 * _EPS * max(abs(target - start), abs(start))
            xe, ie, ye = _vector(sol["xe"]), _vector(sol["ie"]).astype(int), _matrix(sol["ye"])
            early = self.early_events(steps[0], own, first, slack) if own else []
            if early:
                xe = np.concatenate([xe, [x for x, _, _ in early]])
                ie = np.concatenate([ie, [j + 1 for _, j, _ in early]]).astype(int)
                ye = np.hstack([ye.reshape((z0.size, -1))] + [z[:, None] for _, _, z in early])
                order = np.argsort(self.d * xe, kind="stable")
                xe, ie, ye = xe[order], ie[order], ye[:, order]
            respond = [int(prob.responses[k - 1 if prob.responses.size > 1 else 0]) for k in ie]
            # (the solvers don't stop at an event of their first step: the first one with a response ends it here)
            te = next((x for x, r in zip(xe, respond) if r), None)
            at = []
            for j, x in enumerate(xe):
                if te is None or self.d * (x - te) <= (slack if respond[j] else 0.0):
                    self.events.append((float(x), ye[:, j].copy(), int(ie[j])))
                    if te is not None and respond[j]:
                        at.append((int(ie[j]), respond[j]))
            if te is not None:
                te = end = float(te)
        for i, st in enumerate(steps):
            if i and self.d * (st.t0 - end) >= 0:
                break
            stop = steps[i + 1].t0 if i + 1 < len(steps) else end
            cut = te is not None and self.d * (stop - end) >= 0
            self.pieces.append((st, end if cut else stop, cut, self.jump))
            self.jump = False
        self.t, self.fired = end, {}
        self.z = self.piece(-1, [end])[0][:, 0]
        if te is None:
            if end != target:
                self.reason = "minstepfailure"
            return
        halt = any(r == 1 for _, r in at)
        calls = [k for k, r in at if r == 2]
        before = prob.event_values(end, self.z, p)
        if calls:
            self.check_rate(calls)
            stop, z, self.p = prob.respond(end, self.z, calls, p)
            halt = halt or stop
            if not np.array_equal(z, self.z):
                self.moved = self.jump = True
                self.z = z
        self.fired = {k - 1: before[k - 1] for k, _ in at}
        if halt:
            self.reason = "event"

    def early_events(self, st, own, first, slack):
        """the crossings of the events own in the first step st after a start where they were at their zero, or were moved
        off it by a callback, as (time, event, state).  The sign that an event at its zero leaves with is that of a point
        soon after; the points are at the fractions 4^-12, ..., 1/4, 1 of the step"""
        prob, p, start = self.prob, self.p, self.t
        stop = start + st.h
        state = lambda t: st.y1 if t == stop else st.at([t])[0][:, 0]  # noqa: E731
        times = [start + st.h * 4.0 ** -j for j in range(12, -1, -1)]
        values = [prob.event_values(t, state(t), p) for t in times]
        # (how far rounding of the solution moves the values: a callback's change of no more leaves an event at its zero)
        r = 4 * _EPS * np.cos(np.arange(1.0, self.z.size + 1))
        rounding = np.maximum(*(np.abs(prob.event_values(start, self.z * (1 + q), p) - first) for q in (r, -r)))
        out = []
        for j in own:
            if j in self.fired and (first[j] == self.fired[j] or abs(first[j]) <= 4 * rounding[j]):
                a = 0.0
            else:
                a = first[j]
            sign = prob.directions[j if prob.directions.size > 1 else 0]
            ta = start
            for t, v in zip(times, values):
                b = v[j]
                if (a < 0 <= b or a > 0 >= b) and (sign == 0 or (sign == 1) == (b > a)):
                    te = float(_ode._called(prob.who, _rk._find_event, lambda x, y: [prob.event_values(x, y, p)], state, j,
                                            ta, a, t, b, float(max(np.spacing(abs(ta)), np.spacing(abs(t))))))
                    if j not in self.fired or abs(te - start) > slack:
                        out.append((te, j, np.array(state(te))))
                ta, a = t, b
        return out

    def check_rate(self, calls):
        """refuses events whose callback comes at once after itself, again and again, as a ball's that comes to rest:
        what follows them isn't the solution"""
        for k in calls:
            t, count = self.last.get(k, (None, 0))
            near = t is not None and abs(self.t - t) <= 1e-10 * max(abs(self.t), abs(self.t - self.prob.t0))
            count = count + 1 if near else 0
            if count == 2:
                raise _err("%s: event %d comes again and again at t = %.15g, so the solution can't go on from there: let its "
                           "CallbackFcn return stop = true when its changes become small." % (self.prob.who, k, self.t))
            self.last[k] = (self.t, count)

    def piece(self, i, ts):
        """(states, slopes) at the times ts of a piece, one column each"""
        st, end, cut, _ = self.pieces[i]
        ts = np.asarray(ts, dtype=float)
        z, dz = st.at(ts)
        z = np.array(z)
        for j, t in enumerate(ts):
            if t == st.t0:
                z[:, j] = st.y0
            elif t == end and not cut:
                z[:, j] = st.y1
        return z, dz

    def at(self, ts):
        """(states, slopes, the piece of each time) at times of the path, after the jump where there is one"""
        ts = np.asarray(ts, dtype=float)
        ends = self.d * np.array([q[1] for q in self.pieces])
        where = np.minimum(np.searchsorted(ends, self.d * ts, side="right"), len(self.pieces) - 1)
        Z, D = np.zeros((self.prob.z0.size, ts.size)), np.zeros((self.prob.z0.size, ts.size))
        for i in np.unique(where):
            k = np.nonzero(where == i)[0]
            Z[:, k], D[:, k] = self.piece(int(i), ts[k])
        if self.jump:
            k = np.nonzero(ts == self.t)[0]
            if k.size:
                Z[:, k], D[:, k] = self.z[:, None], self.prob.rhs(self.t, self.z, self.p)[:, None]
        return Z, D, where

    def points(self, refine):
        """(times, states, chunk lengths) of the solver's steps after the start, each step in refine parts"""
        T, Z, sizes = [], [], []
        for i, (st, end, cut, jump) in enumerate(self.pieces):
            ts = [st.t0 + st.h * j / refine for j in range(1, refine)]
            ts = ([st.t0] if jump else []) + [t for t in ts if self.d * (end - t) > 0] + [end]
            T.extend(ts)
            Z.append(self.piece(i, ts)[0])
            sizes.append(len(ts))
        if self.jump:
            # (changed at the very end)
            T.append(self.t)
            Z.append(self.z[:, None])
            sizes.append(1)
        return np.array(T), np.hstack(Z) if Z else np.zeros((self.prob.z0.size, 0)), sizes


def _solver_options(F, prob):
    """the object's options as odeset's for the solver used, the function and MaxStep apart"""
    o = F.getprop("SolverOptions").p
    out = {"RelTol": prob.rtol, "AbsTol": _column(prob.ztol)}
    if not _is_empty(o.get("OutputSelection", _empty())):
        raise _err("%s: OutputSelection is not supported in Sagebrush." % prob.who)
    for n in ("InitialStep", "MinStep"):
        if not _is_empty(o[n]):
            out[n] = float(_vector(o[n])[0])
    if "NormControl" in o and o["NormControl"].texts()[0] == "on":
        out["NormControl"] = _m.Char("on")
    if prob.kernel in ("ode15s", "ode23s"):
        for n in ("MinStep", "NormControl"):
            if n in out:
                raise _err("%s: %s is not supported with %s in Sagebrush." % (prob.who, n, prob.solver))
    if "MaxOrder" in o:
        k = 5.0 if _is_empty(o["MaxOrder"]) else float(_vector(o["MaxOrder"])[0])
        if prob.solver == "cvodesnonstiff":
            if k != 12 and not _is_empty(o["MaxOrder"]):
                raise _err("%s: MaxOrder is not supported with cvodesnonstiff in Sagebrush." % prob.who)
        else:
            out["MaxOrder"] = k
    if "BDF" in o and o["BDF"].texts()[0] == "on":
        out["BDF"] = _m.Char("on")
    out["MaxStep"] = float(_vector(o["MaxStep"])[0]) if not _is_empty(o["MaxStep"]) else None
    return out


class _Solution:
    """a problem solved over [lo, hi] and from its start to there: a path back, a path on, or both"""

    def __init__(self, F, who, lo, hi, span):
        self.prob = prob = _Problem(F, who)
        prob.span = max(hi - prob.t0, prob.t0 - lo) or 1.0
        o = _solver_options(F, prob)
        maxstep = o.pop("MaxStep") or 0.1 * span
        self.lo, self.hi = lo, hi
        self.back = _Path(prob, -1.0, o, maxstep) if lo < prob.t0 else None
        self.on = _Path(prob, 1.0, o, maxstep) if hi > prob.t0 else None
        if prob.ev is not None:
            if self.back is not None and self.on is not None:
                raise _err("%s: events with times on both sides of InitialTime are not supported in Sagebrush." % who)
            if self.back is not None and np.any(prob.directions != 0):
                raise _err("%s: events with a Direction, integrating back in time, are not supported in Sagebrush: MATLAB's pages "
                           "give its meaning forward only." % who)
        if self.back is not None:
            self.back.run(lo)
        if self.on is not None:
            self.on.run(hi)

    def paths(self):
        return [q for q in (self.back, self.on) if q is not None]

    def reason(self):
        return next((q.reason for q in self.paths() if q.reason != "complete"), "complete")

    def at(self, ts):
        """(states, slopes) at times ts, NaN where the solution doesn't reach"""
        ts = np.asarray(ts, dtype=float)
        N = self.prob.z0.size
        Z, D = np.full((N, ts.size), np.nan), np.full((N, ts.size), np.nan)
        t0 = self.prob.t0
        for q, side in ((self.back, ts < t0), (self.on, ts > t0)):
            if q is not None:
                k = np.nonzero(side & (q.d * ts <= q.d * q.t))[0]
                if k.size:
                    Z[:, k], D[:, k] = q.at(ts[k])[:2]
        k = np.nonzero(ts == t0)[0]
        if k.size:
            Z[:, k] = self.prob.z0[:, None]
            q = next((q for q in (self.on, self.back) if q is not None and q.pieces), None)
            D[:, k] = q.at([t0])[1] if q is not None else self.prob.rhs(t0, self.prob.z0, self.prob.params)[:, None]
        return Z, D

    def steps(self, refine):
        """(times, states) of the steps in [lo, hi], in increasing order of time, both ends included"""
        t0, N = self.prob.t0, self.prob.z0.size
        T, Z = [np.array([t0])], [self.prob.z0[:, None]]
        if self.back is not None:
            t, z, _ = self.back.points(refine)
            T.insert(0, t[::-1])
            Z.insert(0, z[:, ::-1])
        if self.on is not None:
            t, z, _ = self.on.points(refine)
            T.append(t)
            Z.append(z)
        T, Z = np.concatenate(T), np.hstack(Z)
        for edge, first in ((self.lo, True), (self.hi, False)):
            # (an end of the interval that isn't one of a path: interpolated there)
            inside = t0 < edge if first else edge < t0
            if inside:
                q = self.on if first else self.back
                keep = T > edge if first else T < edge
                T, Z = T[keep], Z[:, keep]
                if q is not None and q.d * edge <= q.d * q.t:
                    z = q.at([edge])[0]
                    T = np.concatenate([[edge], T] if first else [T, [edge]])
                    Z = np.hstack([z, Z] if first else [Z, z])
        return T, Z if Z.size else np.zeros((N, 0))


def _num(prob, a):
    """a numpy array, in MATLAB's orientation, as the results hold it"""
    a = np.asarray(a)
    if a.ndim == 3:
        r = _m._box(_m._contig(np.transpose(a, (2, 1, 0))))
    else:
        r = _m._unmat(a)
    return _m._B["single"].call(1, [r]) if prob.single else r


def _results(sol, T, Z, reason, until=None):
    """the ODEResults of times T and states Z (until: the time an output function stopped at)"""
    prob = sol.prob
    n, m = prob.n, prob.nsens
    p = {"Time": _num(prob, T.reshape((1, -1))), "Solution": _num(prob, prob.y(Z)),
         "StopReason": _enum("matlab.ode.StopReason", _REASONS, _m.Char(reason), "StopReason")}
    pages = lambda W: np.transpose(W[n:, :].reshape((m, n, W.shape[1])), (1, 0, 2))  # noqa: E731
    moved = False
    if prob.ev is not None:
        path = sol.on or sol.back
        ev = [e for e in path.events if until is None or path.d * e[0] <= path.d * until] if path else []
        lo, hi = sol.lo, sol.hi
        ev = [e for e in ev if lo <= e[0] <= hi]
        W = np.array([e[1] for e in ev]).T if ev else np.zeros((prob.z0.size, 0))
        p["EventTime"] = _num(prob, np.array([e[0] for e in ev]).reshape((1, -1)))
        p["EventSolution"] = _num(prob, prob.y(W))
        p["EventIndex"] = _m._unmat(np.array([float(e[2]) for e in ev]).reshape((1, -1)))
        moved = bool(path is not None and path.moved and ev)
    if m:
        p["Sensitivity"] = _num(prob, pages(Z))
        if prob.ev is not None:
            p["EventSensitivity"] = _num(prob, pages(W))
    return _Results(p, moved)


def _object(F, who):
    if type(F) is not _Ode:
        raise _err("%s: the first input must be an ode object." % who)
    return F


def _time(v, who, what):
    if not _real(v) or _m._numel(v) != 1 or not _math.isfinite(float(_vector(v)[0])):
        raise _err("%s: %s must be a finite real scalar." % (who, what))
    return float(_vector(v)[0])


def _named(args, names, who):
    if len(args) % 2:
        raise _err("%s: name-value arguments must come in pairs." % who)
    out = {}
    for i in range(0, len(args), 2):
        n = _text(args[i]).lower() if _istext(args[i]) else ""
        full = next((x for x in names if x.lower() == n), None)
        if full is None:
            raise _err("%s: the name-value arguments are %s." % (who, " and ".join(names)))
        out[full] = args[i + 1]
    return out


def _call_output(fcn, sol, T, Z, chunks):
    """an OutputFcn over the output (its points a step at a time): how many of the points it let through"""
    prob = sol.prob
    y = prob.y(Z)
    _m._call(fcn, [_column([T[0], T[-1]]), _column(y[:, 0]), _m.Char("init")], 0)
    k = 1
    for size in chunks:
        if not size:
            continue
        st = _m._call(fcn, [_m._unmat(T[k:k + size].reshape((1, -1))), _m._unmat(y[:, k:k + size]), _empty()])
        k += size
        if _m._isnumlike(st) and _m._numel(st) and _m._logical_val(st):
            break
    _m._call(fcn, [_empty(), _empty(), _m.Char("done")], 0)
    return k


@bi("solve", sparse=True)
def solve_(nargout, F, *args):
    """S = solve(F, t), S = solve(F, t0, tf) and S = solve(F, t0, tf, Refine=N): the solution of an ode object's problem
    at the times t, or at the solver's steps from t0 to tf, each in N parts (4 for ode45, else 1), as an ODEResults
    object"""
    if type(F) is not _Ode:
        raise _err("solve: only the solve of an ode object is in MATLAB mode; for equations, Sage mode has solve, and here there "
                   "are roots, fzero and mldivide.")
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    out = F.getprop("SolverOptions").p.get("OutputFcn", _empty())
    if len(args) == 1 or _istext(args[1]):
        if len(args) > 1:
            raise _err("solve: Refine is for solve(F, t0, tf).")
        t = args[0]
        if not _real(t) or _m._numel(t) == 0 or not _is_vector(t) or not np.all(np.isfinite(_vector(t))):
            raise _err("solve: t must be a vector of finite real times.")
        t = _vector(t).astype(float)
        d = np.diff(t)
        if not (np.all(d > 0) or np.all(d < 0)):
            raise _err("solve: the times t must be strictly increasing or strictly decreasing.")
        t0 = float(_vector(F.p["InitialTime"])[0])
        span = abs(t[-1] - t[0]) or abs(t[0] - t0) or 1.0
        sol = _Solution(F, "solve", float(np.min(t)), float(np.max(t)), span)
        Z = sol.at(t)[0]
        reach = np.ones(t.size, dtype=bool)
        for q in sol.paths():
            reach &= q.d * t <= q.d * q.t
        T, Z = t[reach], Z[:, reach]
        chunks = np.unique(sol.paths()[0].at(T[1:])[2], return_counts=True)[1].tolist() if len(sol.paths()) == 1 and T.size > 1 else []
    else:
        a, b = _time(args[0], "solve", "t0"), _time(args[1], "solve", "tf")
        if a == b:
            raise _err("solve: t0 and tf must differ.")
        named = _named(args[2:], ("Refine",), "solve")
        refine = 4 if F.selected() == "ode45" else 1
        if "Refine" in named:
            N = named["Refine"]
            x = float(_vector(N)[0]) if _real(N) and _m._numel(N) == 1 else 0.0
            if not (x >= 1 and x == _math.floor(x)) or not _math.isfinite(x):
                raise _err("solve: Refine must be a positive integer.")
            refine = int(x)
        sol = _Solution(F, "solve", min(a, b), max(a, b), abs(a - b))
        T, Z = sol.steps(refine)
        chunks = sol.paths()[0].points(refine)[2] if len(sol.paths()) == 1 else []
        if a > b:
            T, Z = T[::-1], Z[:, ::-1]
    reason, until = sol.reason(), None
    if not _is_empty(out):
        if not T.size or T[0] != sol.prob.t0 or len(sol.paths()) != 1:
            raise _err("solve: an OutputFcn is supported in Sagebrush only when the times begin at InitialTime.")
        k = _call_output(out, sol, T, Z, chunks)
        if k < T.size:
            T, Z, reason = T[:k], Z[:, :k], "outputfcn"
            until = float(T[-1])
    return _results(sol, T, Z, reason, until)


@bi("solutionFcn", sparse=True)
def solution_fcn(nargout, F, *args):
    """fh = solutionFcn(F, tmin, tmax) with OutputVariables and Extension, and [fh, S]: a function that interpolates the
    solution of an ode object's problem, y = fh(t) or [y, dydt] = fh(t), NaN outside the interval unless Extension is
    "on", which solves on to there"""
    who = "solutionFcn"
    _object(F, who)
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    lo, hi = _time(args[0], who, "tmin"), _time(args[1], who, "tmax")
    if not lo < hi:
        raise _err("solutionFcn: tmin must be less than tmax.")
    named = _named(args[2:], ("OutputVariables", "Extension"), who)
    extend = "Extension" in named and _onoff(named["Extension"], "solutionFcn: Extension").texts()[0] == "on"
    pick = _indices(named.get("OutputVariables", _empty()), "solutionFcn: OutputVariables")
    if not lo <= float(_vector(F.p["InitialTime"])[0]) <= hi:
        raise _err("solutionFcn: InitialTime must lie in [tmin, tmax].")
    if extend and not _is_empty(F.p["EventDefinition"]):
        raise _err("solutionFcn: Extension with an EventDefinition is not supported in Sagebrush.")
    sol = _Solution(F, who, lo, hi, hi - lo)
    prob = sol.prob
    pick = np.arange(prob.n) if _is_empty(pick) else _vector(pick).astype(int) - 1
    if np.any(pick >= prob.n):
        raise _err("solutionFcn: OutputVariables must not exceed the number of solution components, %d." % prob.n)
    S = None
    if nargout > 1:
        S = _results(sol, *sol.steps(4 if prob.solver == "ode45" else 1), sol.reason())

    def interpolate(nout, t):
        """the interpolated solution at the times t, and its slope"""
        if not _real(t) or _m._numel(t) and not _is_vector(t):
            raise _err("The times must be a real vector.")
        ts = _vector(t).astype(float)
        if extend:
            far = ts[np.isfinite(ts)]
            for q, side in ((sol.back, far[far < lo]), (sol.on, far[far > hi])):
                if side.size and q is None:
                    # (InitialTime is that end of the interval: a path from there)
                    q = _Path(prob, -1.0 if side[0] < lo else 1.0, (sol.on or sol.back).options, (sol.on or sol.back).maxstep)
                    if side[0] < lo:
                        sol.back = q
                    else:
                        sol.on = q
                if side.size:
                    q.run(float(np.max(side) if q.d > 0 else np.min(side)))
        Z, D = sol.at(ts)
        out = [_num(prob, prob.y(Z)[pick, :]), _num(prob, prob.y(D)[pick, :])]
        return out[0] if nout <= 1 else out
    fh = _m.Builtin(interpolate, "ode.solutionFcn/interpolate", (1, 1))
    return fh if nargout <= 1 else [fh, S]


@bi("ode", sparse=True)
def ode_(nargout, *args):
    """F = ode and F = ode(Name=Value, ...): a problem of ordinary differential equations, y' = f(t, y), M y' = f(t, y),
    with its initial values, parameters, events, tolerances and solver, for solve and solutionFcn"""
    return _build(_Ode(), args, "ode")


@bi("odeEvent", sparse=True)
def ode_event(nargout, *args):
    """E = odeEvent(Name=Value, ...): an event of an ode object: where EventFcn's outputs cross zero in a Direction, and the
    Response, "proceed", "stop" or "callback" (CallbackFcn)"""
    return _build(_Event(), args, "odeEvent")


@bi("odeMassMatrix", sparse=True)
def ode_mass_matrix(nargout, *args):
    """M = odeMassMatrix(Name=Value, ...): the mass matrix of an ode object: MassMatrix, a matrix or a function, Singular,
    StateDependence and SparsityPattern"""
    return _build(_Mass(), args, "odeMassMatrix")


@bi("odeJacobian", sparse=True)
def ode_jacobian(nargout, *args):
    """J = odeJacobian(Name=Value, ...): the Jacobian of an ode object: Jacobian, a matrix or a function, and
    SparsityPattern"""
    return _build(_Jacobian(), args, "odeJacobian")


@bi("odeSensitivity", sparse=True)
def ode_sensitivity(nargout, *args):
    """S = odeSensitivity(Name=Value, ...): sensitivity analysis for an ode object: ParameterIndices, the parameters
    (all by default), InitialValue, InitialSlope and Jacobian, df/dp"""
    return _build(_Sensitivity(), args, "odeSensitivity")


@bi("consistentInitialConditions", sparse=True)
def consistent_(nargout, F, *args):
    """[F, r] = consistentInitialConditions(F, FixedValueVariables=v, FixedSlopeVariables=s): the ode object of a fully
    implicit problem f(t, y, y') = 0 with InitialValue and InitialSlope changed, but for the fixed components, so that
    they satisfy it, and the norm of what is left at the values as they are stored"""
    who = "consistentInitialConditions"
    _object(F, who)
    if F.text("EquationType") != "fullyimplicit":
        raise _err("%s: only a fully implicit problem (EquationType \"fullyimplicit\") is supported in Sagebrush." % who)
    if _is_empty(F.p["ODEFcn"]) or _is_empty(F.p["InitialValue"]):
        raise _err("%s: ODEFcn and InitialValue must be set." % who)
    named = _named(args, ("FixedValueVariables", "FixedSlopeVariables"), who)
    y = _vector(F.p["InitialValue"])
    n = y.size
    s = np.zeros(n) if _is_empty(F.p["InitialSlope"]) else _vector(F.p["InitialSlope"])
    if np.iscomplexobj(y) or np.iscomplexobj(s):
        raise _err("%s: complex values are not supported in Sagebrush." % who)
    if s.size != n:
        raise _err("%s: InitialSlope must have as many components as InitialValue." % who)
    free = []
    for name in ("FixedValueVariables", "FixedSlopeVariables"):
        v = named.get(name, _empty())
        m = np.zeros(n) if _is_empty(v) else _vector(v) if _real(v) or _m.class_(v) == "logical" else None
        if m is None or m.size != n or not np.all((m == 0) | (m == 1)):
            raise _err("%s: %s must be a vector of %d ones and zeros." % (who, name, n))
        free.append(np.nonzero(m == 0)[0])
    if free[0].size + free[1].size < n:
        raise _err("%s: no more than %d components can be fixed." % (who, n))
    call = _Caller(F.p["ODEFcn"], 3, F.p["Parameters"])
    t = float(_vector(F.p["InitialTime"])[0])

    def residual(y, s):
        v = call([t, _column(y), _column(s)], F.p["Parameters"])
        if not _real(v) or _m._numel(v) != n:
            raise _err("%s: ODEFcn must return a real vector of length %d." % (who, n))
        return _vector(v).astype(float)

    def slopes(f, x, ks):
        J = np.zeros((n, ks.size))
        for j, k in enumerate(ks):
            a, b = x.copy(), x.copy()
            h = _CBRT_EPS * max(abs(x[k]), 1.0)
            a[k] += h
            b[k] -= h
            J[:, j] = (f(a) - f(b)) / (a[k] - b[k])
        return J

    # (Newton's method.  Where more than one point satisfies the equations, the slopes are changed first, and the values
    # only by what the slopes can't do, both by the least change: Sagebrush's choice)
    y, s = y.astype(float), s.astype(float)
    r = residual(y, s)
    size = _rk._norm2(r)
    exact = False   # (as near to a solution as double precision comes: the step to it is rounding)
    while size > 0 and _math.isfinite(size):
        A = slopes(lambda x: residual(y, x), s, free[1])
        B = slopes(lambda x: residual(x, s), y, free[0])
        if not (np.all(np.isfinite(A)) and np.all(np.isfinite(B))):
            break
        dy = np.zeros(free[0].size)
        U = np.eye(n)
        cut = 1e-8 * max(float(np.max(np.abs(A))) if A.size else 0.0, float(np.max(np.abs(B))) if B.size else 0.0)
        if A.size:
            u, sv, _ = np.linalg.svd(A)
            U = u[:, int(np.sum(sv > cut)):]
        if U.shape[1] and B.size:
            dy = np.linalg.lstsq(U.T @ B, -(U.T @ r), rcond=1e-8)[0]
        ds = np.linalg.lstsq(A, -(r + B @ dy), rcond=1e-8)[0] if A.size else np.zeros(0)
        exact = _rk._norm2(np.concatenate([dy, ds])) <= 1e-13 * _rk._norm2(np.concatenate([y, s])) and \
            _rk._norm2(r + B @ dy + A @ ds) <= 1e-3 * size
        step, better = 1.0, False
        while step > 1e-10:
            y1, s1 = y.copy(), s.copy()
            y1[free[0]] += step * dy
            s1[free[1]] += step * ds
            r1 = residual(y1, s1)
            size1 = _rk._norm2(r1)
            if size1 < size:
                better = True
                break
            step /= 2
        if not better:
            break
        y, s, r, size = y1, s1, r1, size1
    # (how small the residual must be: the tolerances, on the values that the equations hold)
    atol = float(np.min(_vector(F.p["AbsoluteTolerance"])))
    if not exact and not size <= max(atol, 1e-3 * atol * float(max(np.max(np.abs(y)), np.max(np.abs(s))))):
        raise _err("%s: no consistent values were found near InitialValue and InitialSlope (the residual's norm is %g). Try other "
                   "guesses, or fix fewer components." % (who, size))
    G = F.copy()
    for name, v in (("InitialValue", y), ("InitialSlope", s)):
        old = F.p[name]
        G.p[name] = _m._B["single"].call(1, [_column(v)]) if _m.class_(old) == "single" else _column(v)
    if nargout <= 1:
        return G
    # (of the values as G holds them: a single one is rounded, and the function can compute in single with it)
    v = call([_m.cp(F.p["InitialTime"]), _m.cp(G.p["InitialValue"]), _m.cp(G.p["InitialSlope"])], F.p["Parameters"])
    if not _real(v) or _m._numel(v) != n:
        raise _err("%s: ODEFcn must return a real vector of length %d." % (who, n))
    return [G, _rk._norm2(_vector(v).astype(float))]
