"""Tests collected and run as pytest does, for pypi-tests/harness.py: what the
curated packages' suites use of it. Functions named test* and the methods named
test* of classes named Test* (no __init__), a base class's before a class's
own, in the order they are written; @pytest.mark.parametrize, stacked too, each
case with pytest's id; fixtures by name (conftest.py's, a module's, a class's
own; function, class, module and session scope; autouse; params; yield), and
the built-in ones request, tmp_path, tmpdir_factory, monkeypatch, caplog and
subtests; setup_method, setup_class and setup_module with their teardowns;
skip, skipif and usefixtures. An xfail test runs like any other and what it
does is recorded: both interpreters must agree on it, which is stricter than
pytest's. Warnings are caught and not shown, as pytest keeps them for its
summary."""
import importlib
import importlib.util
import inspect
import itertools
import logging
import os
import pathlib
import shutil
import sys
import tempfile
import traceback
import types
import warnings

import pytest

SCOPES = ("session", "module", "class", "function")


class Test:
    def __init__(self, name, function, cls, marks, params):
        self.name, self.function, self.cls, self.marks, self.params = name, function, cls, marks, params


def _marks(o):
    m = getattr(o, "pytestmark", ())
    return list(m) if isinstance(m, (list, tuple)) else [m]


def _id(value, name, i):
    # (pytest's idmaker)
    if isinstance(value, str):
        # (as str.encode("unicode_escape") has it)
        return "".join(c if " " <= c <= "~" and c != "\\" else ascii(c)[1:-1] for c in value)
    if value is None or isinstance(value, (bool, int, float, complex)):
        return str(value)
    if isinstance(getattr(value, "__name__", None), str):
        return value.__name__
    return name + str(i)


def _unique(ids):
    # (repeated ids: numbered from 0, as pytest numbers them)
    out, seen = [], {}
    for x in ids:
        if ids.count(x) == 1:
            out.append(x)
            continue
        n = seen.get(x, 0)
        tail = "_" if x and x[-1].isdigit() else ""
        while x + tail + str(n) in ids:
            n += 1
        seen[x] = n + 1
        out.append(x + tail + str(n))
    return out


def _cases(mark):
    """a parametrize mark's cases: (id, {name: value}, marks)"""
    names, values = mark.args
    ids = mark.kwargs.get("ids")
    one = isinstance(names, str) and "," not in names
    names = [n.strip() for n in names.split(",") if n.strip()] if isinstance(names, str) else list(names)
    rows = []
    for i, v in enumerate(values):
        marks, given = [], None
        if isinstance(v, pytest.Param):
            v, marks, given = v.values, v.marks, v.id
        elif one:
            v = (v,)
        v = tuple(v)
        if len(v) != len(names):
            raise ValueError("parametrize: %d values for %r" % (len(v), names))
        if given is None and ids is not None:
            given = ids(v[0]) if callable(ids) else ids[i]
        rows.append((given if given is not None else "-".join(_id(x, n, i) for x, n in zip(v, names)), dict(zip(names, v)), marks))
    return [(x, row[1], row[2]) for x, row in zip(_unique([r[0] for r in rows]), rows)]


class Request:
    def __init__(self, session, fixture_scope, test, param=None):
        self._session, self._test, self.scope = session, test, fixture_scope
        self.function, self.cls = test.function, test.cls
        self.module = session.module
        if param is not None:
            self.param = param[0]

    def getfixturevalue(self, name):
        return self._session.value(name, self._test)

    def addfinalizer(self, f):
        self._session.finalizers[self.scope].append(f)


class Session:
    def __init__(self, pkg, package):
        self.upstream, self.package = os.path.join(pkg, "upstream"), package
        self.finalizers = {s: [] for s in SCOPES}
        self.cache = {s: {} for s in SCOPES}
        self.module = self.instance = None
        self.current_class = None
        self.fixtures = {}
        self.base = {}
        if package is not None:
            # (upstream/ as the package its tests are written for: its __init__ and modules, imported when named)
            parent, _, leaf = package.rpartition(".")
            m = types.ModuleType(package)
            m.__path__ = [self.upstream]
            m.__package__ = package
            m.__file__ = os.path.join(self.upstream, "__init__.py")
            sys.modules[package] = m
            if parent:
                setattr(importlib.import_module(parent), leaf, m)
            with open(m.__file__, encoding="utf-8") as f:
                exec(compile(f.read(), m.__file__, "exec"), m.__dict__)
        if os.path.exists(os.path.join(self.upstream, "conftest.py")):
            self.base = self.named(vars(self.load("conftest")))

    def load(self, name):
        return importlib.import_module(name if self.package is None else self.package + "." + name)

    def named(self, ns):
        return {(v._fixture["name"] or k): v for k, v in ns.items() if hasattr(v, "_fixture") and isinstance(v, types.FunctionType)}

    def collect(self, name, failure):
        """module `name`'s tests, or why the whole of it isn't run"""
        try:
            with warnings.catch_warnings(record=True):
                self.module = mod = self.load(name)
        except KeyboardInterrupt:
            raise
        except BaseException as e:
            if getattr(type(e), "_pytest_skip", False):
                return [], "skipped"
            if os.environ.get("PYPI_TESTS_TRACEBACK"):
                traceback.print_exc()
            return [], failure(e)
        self.fixtures = dict(self.base, **self.named(vars(mod)))
        tests, above = [], _marks(mod)
        for k, v in list(vars(mod).items()):
            if k.startswith("test") and isinstance(v, types.FunctionType):
                tests += self.expand(name + "." + k, v, None, above)
            elif k.startswith("Test") and isinstance(v, type) and v.__init__ is object.__init__:
                own, inherited = {}, []
                for c in reversed(v.__mro__):
                    own.update(vars(c))
                    if c is not v:
                        inherited += _marks_of(c)
                for f in own:
                    fn = getattr(v, f)
                    if f.startswith("test") and callable(fn):
                        tests += self.expand("%s.%s.%s" % (name, k, f), fn, v, above + inherited + _marks_of(v))
        return tests, None

    def expand(self, name, function, cls, above):
        marks = above + _marks(function)
        rows = [(cs) for cs in (_cases(m) for m in _marks(function) + above if m.name == "parametrize")]
        # (a fixture with params, asked for by the test or by a fixture it asks for: a case each)
        for f in self.closure(self.arguments(function, cls) + self.asked(marks), cls):
            fx = self.find(f, cls)
            if fx is not None and fx._fixture["params"] is not None:
                ids = _unique([_id(p, f, i) for i, p in enumerate(fx._fixture["params"])])
                rows.append([(x, {("param", f): p}, []) for x, p in zip(ids, fx._fixture["params"])])
        if not rows:
            return [Test(name, function, cls, marks, {})]
        out = []
        for combo in itertools.product(*rows):
            params, more = {}, []
            for _, values, ms in combo:
                params.update(values)
                more += ms
            out.append(Test("%s[%s]" % (name, "-".join(c[0] for c in combo)), function, cls, marks + more, params))
        return out

    def arguments(self, function, cls):
        ps = [p for p in inspect.signature(function).parameters.values()
              if p.default is p.empty and p.kind in (p.POSITIONAL_OR_KEYWORD, p.KEYWORD_ONLY)]
        names = [p.name for p in ps]
        return names[1:] if cls is not None and names and not isinstance(inspect.getattr_static(cls, function.__name__, None), staticmethod) else names

    def asked(self, marks):
        return [a for m in marks if m.name == "usefixtures" for a in m.args]

    def find(self, name, cls):
        if cls is not None:
            f = getattr(cls, name, None)
            if hasattr(f, "_fixture"):
                return f
        return self.fixtures.get(name)

    def autouse(self, cls):
        own = list(self.fixtures.items())
        if cls is not None:
            own += [(k, getattr(cls, k)) for k in dir(cls) if hasattr(getattr(cls, k, None), "_fixture")]
        return [k for k, f in own if f._fixture["autouse"]]

    def closure(self, names, cls):
        out, todo = [], self.autouse(cls) + list(names)
        while todo:
            n = todo.pop(0)
            if n in out:
                continue
            out.append(n)
            f = self.find(n, cls)
            if f is not None:
                todo += self.arguments(f, cls if self.fixtures.get(n) is not f else None)
        return out

    # ---- running
    def finish(self, scope):
        """what a scope's fixtures set up, taken down in the reverse order"""
        errors = []
        while self.finalizers[scope]:
            try:
                self.finalizers[scope].pop()()
            except KeyboardInterrupt:
                raise
            except BaseException as e:
                errors.append(e)
        self.cache[scope].clear()
        if errors:
            raise errors[0]

    def value(self, name, test):
        if name in test.params:
            return test.params[name]
        f = self.find(name, test.cls)
        if f is None:
            made = getattr(self, "builtin_" + name, None)
            if made is None:
                raise LookupError("fixture %r not found" % name)
            scope = "session" if name == "tmpdir_factory" else "function"
            if name not in self.cache[scope]:
                self.cache[scope][name] = made(test)
            return self.cache[scope][name]
        scope = f._fixture["scope"]
        param = (test.params[("param", name)],) if ("param", name) in test.params else None
        key = (name, id(f), None if param is None else repr(param))
        if key in self.cache[scope]:
            return self.cache[scope][key]
        in_class = self.fixtures.get(name) is not f
        kw = {a: Request(self, scope, test, param) if a == "request" else self.value(a, test) for a in self.arguments(f, test.cls if in_class else None)}
        args = (self.instance,) if in_class else ()
        r = f(*args, **kw)
        if inspect.isgeneratorfunction(f):
            gen = r
            r = next(gen)
            self.finalizers[scope].append(lambda: next(gen, None))
        self.cache[scope][key] = r
        return r

    def enter(self, test):
        if test.cls is not self.current_class:
            self.end_class()
            self.current_class = test.cls
            if test.cls is not None and hasattr(test.cls, "setup_class"):
                test.cls.setup_class()

    def end_class(self):
        cls, self.current_class = self.current_class, None
        self.finish("class")
        if cls is not None and hasattr(cls, "teardown_class"):
            cls.teardown_class()

    def end_module(self):
        self.end_class()
        self.finish("module")

    def end(self):
        self.finish("session")

    def run(self, test, failure):
        for m in test.marks:
            if m.name == "skip" or (m.name == "skipif" and any(m.args[:1])):
                return "skipped"
        try:
            with warnings.catch_warnings(record=True):
                # (pytest's own filters)
                warnings.filterwarnings("always", category=DeprecationWarning)
                warnings.filterwarnings("always", category=PendingDeprecationWarning)
                self.enter(test)
                self.instance = test.cls() if test.cls is not None else None
                self.failed = []
                try:
                    for n in self.autouse(test.cls) + self.asked(test.marks):
                        self.value(n, test)
                    if test.cls is not None and hasattr(self.instance, "setup_method"):
                        _with_function(self.instance.setup_method, test.function)
                    kw = {a: Request(self, "function", test) if a == "request" else self.value(a, test) for a in self.arguments(test.function, test.cls)}
                    # (an argument with a default a parametrize gives: given too)
                    kw.update({k: v for k, v in test.params.items() if isinstance(k, str)})
                    if test.cls is None or isinstance(inspect.getattr_static(test.cls, test.function.__name__, None), staticmethod):
                        test.function(**kw)
                    else:
                        test.function(self.instance, **kw)
                    if test.cls is not None and hasattr(self.instance, "teardown_method"):
                        _with_function(self.instance.teardown_method, test.function)
                finally:
                    self.finish("function")
                if self.failed:
                    raise self.failed[0]
            return "ok"
        except KeyboardInterrupt:
            raise
        except BaseException as e:
            if getattr(type(e), "_pytest_skip", False):
                return "skipped"
            if os.environ.get("PYPI_TESTS_TRACEBACK"):
                print("---- " + test.name, file=sys.stderr)
                traceback.print_exc()
            return failure(e)

    # ---- pytest's own fixtures
    def builtin_tmp_path(self, test):
        d = tempfile.mkdtemp()
        self.finalizers["function"].append(lambda: shutil.rmtree(d, ignore_errors=True))
        return pathlib.Path(d)

    def builtin_tmpdir_factory(self, test):
        session = self

        class Factory:
            def mktemp(self, name, numbered=True):
                d = tempfile.mkdtemp(prefix=name)
                session.finalizers["session"].append(lambda: shutil.rmtree(d, ignore_errors=True))
                return pathlib.Path(d)

        return Factory()

    def builtin_monkeypatch(self, test):
        mp = pytest.MonkeyPatch()
        self.finalizers["function"].append(mp.undo)
        return mp

    def builtin_caplog(self, test):
        log = _CapLog()
        root = logging.getLogger()
        root.addHandler(log.handler)
        self.finalizers["function"].append(lambda: root.removeHandler(log.handler))
        self.finalizers["function"].append(log.restore)
        return log

    def builtin_subtests(self, test):
        return _SubTests(self.failed)


def _marks_of(cls):
    return list(vars(cls).get("pytestmark", ()))


def _with_function(method, function):
    method(function) if len(inspect.signature(method).parameters) else method()


class _SubTests:
    """pytest-subtests: a failure in one ends it, not the test, which fails at its end"""

    def __init__(self, failed):
        self._failed = failed

    def test(self, msg=None, **kwargs):
        failed = self._failed

        class One:
            def __enter__(self):
                return self

            def __exit__(self, kind, value, tb):
                if kind is None or issubclass(kind, KeyboardInterrupt):
                    return False
                if not getattr(kind, "_pytest_skip", False):
                    failed.append(value)
                return True

        return One()


class _CapLog:
    def __init__(self):
        log = self
        self.records, self._levels = [], []

        class Handler(logging.Handler):
            def emit(self, record):
                record.message = record.getMessage()
                log.records.append(record)

        self.handler = Handler()

    @property
    def text(self):
        return "".join("%-8s %s:%s:%d %s\n" % (r.levelname, r.name, r.filename, r.lineno, r.message) for r in self.records)

    @property
    def messages(self):
        return [r.message for r in self.records]

    def clear(self):
        # (pytest's caplog.clear() empties the same list)
        self.records.clear()

    def set_level(self, level, logger=None):
        lg = logging.getLogger(logger)
        self._levels.append((lg, lg.level))
        lg.setLevel(level)

    def restore(self):
        while self._levels:
            lg, level = self._levels.pop()
            lg.setLevel(level)

    def at_level(self, level, logger=None):
        lg = logging.getLogger(logger)

        class At:
            def __enter__(self):
                self.was = lg.level
                lg.setLevel(level)

            def __exit__(self, *exc):
                lg.setLevel(self.was)

        return At()
