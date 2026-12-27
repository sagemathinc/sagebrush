"""MATLAB functions, a file for each area: lib/_matlab_fn/<subject>_<area>.py (design/matlab.md, "Adding functions").

A file defines its functions with the two decorators here, one line each, at the start of the line:

    from _matlab_fn import bi, bs

    @bs("realpow")                  the arguments only, one result
    def realpow_(x, y): ...

    @bi("rat", "rats", sparse=True)     nargout first; a list for several outputs
    def rat_(nargout, x, *args): ...

Nothing else names them: TABLE, the functions of each file, is read from those lines, by a build into
_matlab_fn/_table.py (scripts/build-id.mjs; never committed), and in a source tree from the files, here.  MATLAB's
start registers a stub for each name (lib/_matlab.py), whose first call imports the file.

A sparse argument reaches a function as the full matrix it stands for; sparse=True hands it over as it is.

A file may also define a class of values, a subclass of _matlab.ValueObj, whose hooks say how it is indexed, joined,
compared and shown; and, with @overload, the class's own version of built-ins that exist without it.
"""


def names_in(text):
    """the names a file's bi and bs lines define (scripts/build-id.mjs matlabNames is the same rule)"""
    import re
    out = []
    for line in text.split("\n"):
        m = re.match(r'@b[is]\(((?:\s*"[^"]*"\s*,?)*)', line)
        if m:
            out += re.findall(r'"([^"]*)"', m.group(1))
    return out


def _scan():
    import os
    here = os.path.dirname(os.path.abspath(__file__))
    out = {}
    for f in sorted(os.listdir(here)):
        if f.endswith(".py") and not f.startswith("_"):
            with open(os.path.join(here, f), encoding="utf-8") as fh:
                out[f[:-3]] = tuple(names_in(fh.read()))
    return out


try:
    from _matlab_fn._table import TABLE
except ImportError:
    TABLE = _scan()


NAMES = []  # the names a call's arguments were written with, while the call that asks for them runs


def named(args, f, nargout, names):
    """f(args) of a function that names its result after its arguments (table: src/matlab.ts).  names: the variable each
    was written as, "" for an expression; the function takes them out of NAMES"""
    import _matlab as m
    if type(f) is m.Builtin:
        NAMES[:] = [names]
    try:
        return m.paren(f, args, nargout)
    finally:
        del NAMES[:]


def _register(names, f, arity, sparse):
    import sys
    import _matlab as m
    f._takes_sparse = sparse
    for n in names:
        m._B[n] = m.Builtin(f, n, arity)
    sp = sys.modules.get("_matlab_sparse")
    if sp is not None:
        sp.late(names)


def _graphics(names, module, f):
    """f itself; a graphics file's function called through _matlab_plot.run, as every graphics function is"""
    if not (module or "").startswith("_matlab_fn.graphics_"):
        return f
    import _matlab_plot as p

    def g(nargout, *args):
        return p.run(f, names[0], nargout, args)
    g.__doc__ = f.__doc__
    return g


def bi(*names, sparse=False):
    """a built-in taking (nargout, *args)"""
    def deco(f):
        import _matlab as m
        _register(names, _graphics(names, f.__module__, f), m._arity(f, 1), sparse)
        return f
    return deco


def bs(*names, sparse=False):
    """a built-in of the arguments only, with one result (None: none)"""
    def deco(f):
        import _matlab as m

        def g(nargout, *args):
            r = f(*args)
            return m.NOVAL if r is None else r
        g.__doc__ = f.__doc__
        _register(names, _graphics(names, f.__module__, g), m._arity(f, 0), sparse)
        return f
    return deco


_OVER = {}  # built-in -> [(class, function)]
_COUNTS = {}  # built-in -> (the Builtin that has the versions, how many arguments it took before)


def overload(cls, *names):
    """cls's own version, f(nargout, *args), of built-ins that exist: called when an argument is a cls.  Nothing changes
    before the class's file is loaded, and then only these built-ins look at their arguments' types"""
    def deco(f):
        for n in names:
            _OVER.setdefault(n, []).append((cls, f))
        overloads()
        return f
    return deco


def loaded(name):
    """the built-in itself, its file loaded: for a file that puts something before it"""
    import _matlab as m
    module = getattr(m._B[name].f, "_lazy_module", None)
    if module is not None:
        __import__(module)
        overloads()
    return m._B[name]


def overloads():
    """puts the versions in _OVER before their built-ins: again after a file has registered its own over a stub"""
    if not _OVER:
        return
    import _matlab as m
    for n, versions in _OVER.items():
        b = m._B.get(n)
        if b is None:
            raise NameError("overload: MATLAB mode has no built-in %s: define it with bi or bs" % n)
        if getattr(b.f, "_versions", None) is not versions:
            _put_before(m, b, versions)


def _put_before(m, b, versions):
    # (its own count of arguments: the sparse matrices' file can put a function of its own into b after the versions)
    seen, counts = _COUNTS.get(b.name, (None, None))
    if seen is not b:
        counts = (b.lo, b.hi)
        _COUNTS[b.name] = (b, counts)
    old = m.Builtin(b.f, b.name, counts)

    def g(nargout, *args):
        for a in args:
            t = type(a)
            for cls, f in versions:
                if t is cls:
                    return f(nargout, *args)
        return old.call(nargout, args)
    g.__doc__ = b.f.__doc__
    g._versions, g._before = versions, b.f
    # (what the sparse matrices' file asks a built-in, and the stub's module)
    for k in ("_lazy_family", "_lazy_module", "_takes_sparse", "_expanding"):
        if hasattr(b.f, k):
            setattr(g, k, getattr(b.f, k))
    b.f, b.lo, b.hi = g, 0, None
