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
"""


def names_in(text):
    """the names a file's bi and bs lines define (scripts/build-id.mjs matlabNames is the same rule)"""
    out = []
    for line in text.split("\n"):
        if line.startswith(("@bi(", "@bs(")):
            for part in line[4:].split(","):
                part = part.strip().rstrip(") ")
                if not part.startswith('"'):
                    break
                out.append(part.strip('"'))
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


def _register(names, f, arity, sparse):
    import sys
    import _matlab as m
    f._takes_sparse = sparse
    for n in names:
        m._B[n] = m.Builtin(f, n, arity)
    sp = sys.modules.get("_matlab_sparse")
    if sp is not None:
        sp.late(names)


def bi(*names, sparse=False):
    """a built-in taking (nargout, *args)"""
    def deco(f):
        import _matlab as m
        _register(names, f, m._arity(f, 1), sparse)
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
        _register(names, g, m._arity(f, 0), sparse)
        return f
    return deco
