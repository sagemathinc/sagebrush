"""The little of pytest that the curated packages' tests use
(pypi-tests/harness.py): `pytest.raises(E)` (as a context manager, or called
with a function and its arguments; `match`), `pytest.warns`, `pytest.approx`,
`pytest.skip`, `pytest.importorskip`, `@mark.skip`, `@mark.skipif`,
`@mark.parametrize`, `pytest.param`, `@pytest.fixture`, and `@mark.xfail` and
`@mark.slow`, which leave the test to run and record what it does (both
interpreters must then agree on it, which is stricter than pytest's own
xfail). Anything else is an AttributeError, so a test that needs more fails
loudly instead of passing. (fixtures, parametrize, skipif and usefixtures are
_collect.py's to carry out: a package whose SOURCE.json has "pytest".)"""
import importlib
import math
import os
import re
import sys
import warnings


class _Raises:
    def __init__(self, expected, match=None):
        self.expected = expected
        self.match_pattern = match
        self.value = None

    @property
    def type(self):
        return type(self.value)

    def match(self, pattern):
        if not re.search(pattern, str(self.value)):
            raise AssertionError("Regex pattern did not match: %r not in %r" % (pattern, str(self.value)))
        return True

    def __enter__(self):
        return self

    def __exit__(self, kind, value, tb):
        if kind is None:
            raise AssertionError("DID NOT RAISE %r" % (self.expected,))
        if not issubclass(kind, self.expected):
            return False
        self.value = value
        if self.match_pattern is not None:
            self.match(self.match_pattern)
        return True


def raises(expected, *args, **kwargs):
    if not args:
        match = kwargs.pop("match", None)
        if kwargs:
            raise NotImplementedError("pytest.raises: keyword arguments without a function")
        return _Raises(expected, match)
    # (the call form: pytest.raises(E, function, *arguments, **keywords))
    func, args = args[0], args[1:]
    r = _Raises(expected)
    with r:
        func(*args, **kwargs)
    return r


class _Warns(warnings.catch_warnings):
    def __init__(self, expected, match):
        super().__init__(record=True)
        self._expected, self._match = expected, match

    def __enter__(self):
        self._list = super().__enter__()
        warnings.simplefilter("always")
        return self._list

    def __exit__(self, kind, value, tb):
        super().__exit__(kind, value, tb)
        if kind is not None:
            return False
        for w in self._list:
            if issubclass(w.category, self._expected) and (self._match is None or re.search(self._match, str(w.message))):
                return False
        raise AssertionError("DID NOT WARN. No warnings of type %r were emitted." % (self._expected,))


def warns(expected=Warning, *, match=None):
    return _Warns(expected, match)


class approx:
    """a number, or a sequence of them: within rel (1e-6) of it or abs (1e-12)"""

    __array_ufunc__ = None
    __array_priority__ = 100

    def __init__(self, expected, rel=None, abs=None):
        if not isinstance(expected, (int, float, complex, list, tuple)) and not hasattr(expected, "__float__"):
            raise NotImplementedError("pytest.approx of %s" % type(expected).__name__)
        self.expected, self.rel, self.abs = expected, rel, abs

    def _close(self, a, e):
        if a == e:
            return True
        if math.isnan(abs(e)) or math.isinf(abs(e)):
            return False
        if self.rel is None and self.abs is not None:
            return abs(a - e) <= self.abs
        return abs(a - e) <= max((1e-6 if self.rel is None else self.rel) * abs(e), 1e-12 if self.abs is None else self.abs)

    def __eq__(self, actual):
        if isinstance(self.expected, (list, tuple)):
            return len(actual) == len(self.expected) and all(self._close(a, e) for a, e in zip(actual, self.expected))
        return self._close(actual, self.expected)

    __hash__ = None

    def __repr__(self):
        return "%r approx" % (self.expected,)


class Skipped(Exception):
    _pytest_skip = True


def skip(reason="skipped", allow_module_level=False):
    raise Skipped(reason)


def fail(reason=""):
    raise AssertionError(reason)


def importorskip(name, minversion=None, reason=None):
    if minversion is not None:
        raise NotImplementedError("pytest.importorskip with minversion")
    try:
        importlib.import_module(name)
    except ImportError as e:
        raise Skipped(reason or str(e)) from None
    return sys.modules[name]


class Param:
    def __init__(self, values, marks, id):
        self.values, self.marks, self.id = values, marks, id


def param(*values, marks=(), id=None):
    # (an xfail case runs, as an xfail test does: no mark of it is kept)
    marks = marks if isinstance(marks, (list, tuple)) else [marks]
    return Param(values, [m for m in marks if isinstance(m, _MarkUse)], id)


def fixture(function=None, *, scope="function", params=None, autouse=False, ids=None, name=None):
    if ids is not None:
        raise NotImplementedError("pytest.fixture with ids")

    def decorate(fn):
        fn._fixture = {"scope": scope, "params": None if params is None else list(params), "autouse": autouse, "name": name}
        return fn

    return decorate(function) if function is not None else decorate


class MonkeyPatch:
    _GONE = object()

    def __init__(self):
        self._undo = []

    def setattr(self, target, name, value=_GONE, raising=True):
        if value is self._GONE:
            where, _, attr = target.rpartition(".")
            target, name, value = importlib.import_module(where), attr, name
        was = getattr(target, name, self._GONE)
        if raising and was is self._GONE:
            raise AttributeError("%r has no attribute %r" % (target, name))
        if isinstance(target, type):
            was = target.__dict__.get(name, self._GONE)
        self._undo.append(lambda: delattr(target, name) if was is self._GONE else setattr(target, name, was))
        setattr(target, name, value)

    def setitem(self, d, name, value):
        was = d.get(name, self._GONE)
        self._undo.append(lambda: d.pop(name, None) if was is self._GONE else d.__setitem__(name, was))
        d[name] = value

    def setenv(self, name, value):
        self.setitem(os.environ, name, value)

    def undo(self):
        while self._undo:
            self._undo.pop()()


class _MarkUse:
    """a mark, with its arguments: a decorator that adds it to what it is given"""

    def __init__(self, name, args, kwargs):
        self.name, self.args, self.kwargs = name, args, kwargs

    def __call__(self, *args, **kwargs):
        # (@mark.x of a function or class alone; else more arguments for the mark, as helpers build them)
        if len(args) == 1 and not kwargs and (callable(args[0])):
            o = args[0]
            own = o.__dict__.get("pytestmark", []) if isinstance(o, type) else getattr(o, "pytestmark", [])
            o.pytestmark = [*own, self]
            if self.name == "skip":
                o._pytest_skip = self.kwargs.get("reason") or "skipped"
            return o
        return _MarkUse(self.name, self.args + args, dict(self.kwargs, **kwargs))


class _Mark:
    def skip(self, function=None, *, reason=None):
        # (skip("why"): the reason alone)
        if isinstance(function, str):
            reason, function = function, None
        use = _MarkUse("skip", (), {"reason": reason})
        return use(function) if function is not None else use

    def skipif(self, condition, *, reason=None):
        return _MarkUse("skipif", (condition,), {"reason": reason})

    def parametrize(self, names, values, *, ids=None):
        return _MarkUse("parametrize", (names, list(values)), {"ids": ids})

    def usefixtures(self, *names):
        return _MarkUse("usefixtures", names, {})

    def filterwarnings(self, *filters):
        # (which warnings pytest shows or raises: the harness keeps them all)
        return lambda fn: fn

    def mpl_image_compare(self, **options):
        # (pytest-mpl's: without it, the test runs and its figure is not compared)
        return lambda fn: fn

    def xfail(self, function=None, *args, **kwargs):
        # (the test runs, and what it does is recorded)
        if function is not None and callable(function) and not args and not kwargs:
            return function
        return lambda fn: fn

    @property
    def slow(self):
        # (a project's own marker: pytest runs such a test like any other)
        return lambda fn: fn


mark = _Mark()
