"""Run a curated PyPI package's own tests (pypi-tests/<name>/upstream/,
copied unchanged from its source) and print one line per test, the same
under CPython and under Sagebrush:

    module.function: ok
    module.function: skipped
    module.function: excluded
    module.function: FAIL ExceptionType: first line of its message

Every function whose name starts with "test" in each test_*.py module is
called with no arguments (its defaults), in name order. pytest itself is not
needed: pypi-tests/shim has the little of it the tests use.

A package whose SOURCE.json has "pytest" is collected as pytest collects it
(pypi-tests/shim/_collect.py): functions and Test* classes in the order they
are written, each case of a parametrize a test of its own
(module.Class.function[id]), with fixtures (conftest.py's, a module's, a
class's), subtests and marks. Its "package", if any, is the package its tests
are part of (their "from ..compat import x"): upstream/ is imported under that
name. shim-missing/ has stand-ins for the parts of the standard library
Sagebrush lacks and the tests import, found only where the real one isn't.

    python3 pypi-tests/harness.py pypi-tests/<name>
"""
import os
import json
import sys
import traceback

here = os.path.dirname(os.path.abspath(__file__))
pkg = os.path.abspath(sys.argv[1])
sys.path.insert(0, os.path.join(here, "shim"))
sys.path.insert(0, pkg)
sys.path.insert(0, os.path.join(pkg, "upstream"))
sys.path.append(os.path.join(here, "shim-missing"))
source_path = os.path.join(pkg, "SOURCE.json")
source = json.load(open(source_path)) if os.path.exists(source_path) else {}
options = source.get("pytest")

# A release may exclude an upstream test only by naming it and explaining why.
# The same manifest is applied under CPython and Sagebrush, so an exclusion
# cannot turn a Sagebrush failure into a claimed parity result.
excluded_path = os.path.join(pkg, "excluded.json")
excluded = {}
if os.path.exists(excluded_path):
    raw = json.load(open(excluded_path))
    if not isinstance(raw, dict) or sorted(raw) != ["tests"] or not isinstance(raw["tests"], list):
        raise ValueError('excluded.json must be {"tests": [{"test": ..., "reason": ...}, ...]}')
    for row in raw["tests"]:
        if not isinstance(row, dict) or sorted(row) != ["reason", "test"]:
            raise ValueError("each excluded test must have exactly test and reason")
        name, reason = row["test"], row["reason"]
        parts = name.split(".") if isinstance(name, str) else []
        # (one collected as pytest does: its class and its case's id too, or a whole module)
        if options is not None:
            named = parts != [] and parts[0].startswith("test")
        else:
            named = len(parts) == 2 and all(p.startswith("test") and p.replace("_", "").isalnum() for p in parts)
        if not named:
            raise ValueError("an excluded test must be named module.function")
        if not isinstance(reason, str) or len(reason.strip()) < 10:
            raise ValueError("an excluded test needs a plain-language reason")
        if name in excluded:
            raise ValueError("excluded.json lists %s twice" % name)
        excluded[name] = reason
seen_excluded = set()
record_prefix = os.environ.get("PYPI_TEST_RECORD_PREFIX")


def emit(name, status):
    if record_prefix:
        print(record_prefix + json.dumps([name, status], separators=(",", ":")))
    else:
        print("%s: %s" % (name, status))

modules = sorted(f[:-3] for f in os.listdir(os.path.join(pkg, "upstream")) if f.startswith("test_") and f.endswith(".py"))
module_prefix = "upstream." if os.path.exists(os.path.join(pkg, "upstream", "__init__.py")) else ""


def failure(e):
    # (an empty message leaves no trailing space: the records are committed text)
    return ("FAIL %s: %s" % (type(e).__name__, str(e).split("\n")[0][:200])).rstrip()


if options is not None:
    try:
        import unittest.mock  # noqa: F401
    except ImportError:
        import _mock
        sys.modules["unittest.mock"] = _mock
    import _collect
    only = os.environ.get("PYPI_TESTS_ONLY")
    session = _collect.Session(pkg, options.get("package"))
    for name in modules:
        if only and name != only.split(".")[0]:
            continue
        if name in excluded:
            # (a whole module: not imported)
            seen_excluded.add(name)
            if record_prefix:
                print(record_prefix + json.dumps({"module": name, "tests": [name]}, separators=(",", ":")))
            emit(name, "excluded")
            continue
        # (a module that skips itself, importorskip, or can't be imported, is one record of its own name)
        tests, whole = session.collect(name, failure)
        if only:
            tests = [t for t in tests if t.name.startswith(only)]
        names = [name] if whole is not None else [t.name for t in tests]
        if record_prefix:
            print(record_prefix + json.dumps({"module": name, "tests": names}, separators=(",", ":")))
        if whole is not None:
            emit(name, whole)
            continue
        for test in tests:
            if test.name in excluded:
                seen_excluded.add(test.name)
                emit(test.name, "excluded")
                continue
            emit(test.name, session.run(test, failure))
        session.end_module()
        sys.stdout.flush()
    session.end()
    modules = []

for name in modules:
    try:
        mod = __import__(module_prefix + name, fromlist=["*"])
    except BaseException as e:
        if isinstance(e, KeyboardInterrupt):
            raise
        print("%s: FAIL import %s: %s" % (name, type(e).__name__, str(e).split("\n")[0][:200]))
        continue
    functions = sorted(k for k in vars(mod) if k.startswith("test") and callable(vars(mod)[k]))
    if record_prefix:
        print(record_prefix + json.dumps({"module": name, "tests": [name + "." + fn for fn in functions]}, separators=(",", ":")))
    for fn in functions:
        full = name + "." + fn
        if full in excluded:
            seen_excluded.add(full)
            emit(full, "excluded")
            continue
        if getattr(vars(mod)[fn], "_pytest_skip", None) is not None:
            emit(full, "skipped")
            continue
        try:
            result = vars(mod)[fn]()
            # This tiny harness does not run an event loop.  A discovered
            # async test is therefore a real runtime discovery, but skipped
            # rather than incorrectly reported ok without executing its body.
            if hasattr(result, "__await__"):
                if hasattr(result, "close"):
                    result.close()
                emit(full, "skipped")
            else:
                emit(full, "ok")
        except BaseException as e:
            if isinstance(e, KeyboardInterrupt):
                raise
            if getattr(type(e), "_pytest_skip", False):
                emit(full, "skipped")
                continue
            emit(full, failure(e))
            if os.environ.get("PYPI_TESTS_TRACEBACK"):
                traceback.print_exc()
    sys.stdout.flush()

missing = sorted(set(excluded) - seen_excluded) if not os.environ.get("PYPI_TESTS_ONLY") else []
if missing:
    raise ValueError("excluded.json names tests that were not run: %s" % ", ".join(missing))
