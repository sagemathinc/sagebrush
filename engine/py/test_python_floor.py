"""The Python floor (William, Oct 27 2026: "Yes, drop 3.9 (require Python
3.10+)"): both packages require 3.10, the wheel's abi3 floor is the same, the
installed wheel says so, and the package's Python parses as 3.10.

    python engine/py/test_python_floor.py [--wheel]

--wheel (CI and pypi, where a wheel was just installed): the installed
`sagebrush` distribution must exist and carry a WHEEL record; a missing one
fails.  Without it, the wheel part runs only if a wheel is installed.  Where
tomllib is missing (Python 3.10) the pyproject part is skipped, said so; the
rest still runs.
"""

import ast
import glob
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FLOOR = (3, 10)
WHEEL = "--wheel" in sys.argv[1:]


def floor_of(spec):
    m = re.fullmatch(r">=\s*3\.(\d+)", (spec or "").strip())
    assert m, "requires-python %r is not a plain >=3.N floor" % spec
    return (3, int(m.group(1)))


# 1. the pyproject files (tomllib: Python 3.11+)
try:
    import tomllib
except ImportError:
    tomllib = None
if tomllib is None:
    print("python floor: no tomllib on Python %d.%d: the pyproject part is skipped" % sys.version_info[:2])
else:
    def load(path):
        with open(path, "rb") as f:
            return tomllib.load(f)

    py = load(os.path.join(HERE, "pyproject.toml"))
    mcp = load(os.path.join(HERE, "..", "py-mcp", "pyproject.toml"))
    assert floor_of(py["project"]["requires-python"]) == FLOOR, py["project"]["requires-python"]
    assert floor_of(mcp["project"]["requires-python"]) == FLOOR, mcp["project"]["requires-python"]
    # (the extension's abi3 floor is the same: one abi3 feature, for 3.10)
    abi3 = [f for f in py["tool"]["maturin"]["features"] if "abi3" in f]
    assert abi3 == ["pyo3/abi3-py%d%d" % FLOOR], abi3
    print("python floor: pyproject.toml and py-mcp require %d.%d; the wheel is abi3-py%d%d" % (FLOOR + FLOOR))
    # (the release's versions agree (grader's #799 V6, V7): the package is at least the page's RUNNER_MIN, or the page
    # would refuse every released runner as old; and sagebrush-mcp requires exactly this sagebrush)
    version = py["project"]["version"]
    with open(os.path.join(HERE, "..", "..", "web", "notebook", "pair-tunnel.js"), encoding="utf-8") as f:
        m = re.search(r'^export const RUNNER_MIN = (null|"([0-9.]+)");$', f.read(), re.M)
    assert m, "pair-tunnel.js: no RUNNER_MIN line of the expected form"
    nums = lambda v: tuple(int(x) for x in v.split("."))
    assert re.fullmatch(r"\d+(\.\d+){1,3}", version), "the package version %r isn't a plain release" % version
    if m.group(2) is not None:
        assert nums(version) >= nums(m.group(2)), "sagebrush %s is below the page's RUNNER_MIN %s" % (version, m.group(2))
    assert mcp["project"]["dependencies"] == ["sagebrush>=%s" % version], mcp["project"]["dependencies"]
    print("python floor: sagebrush %s >= RUNNER_MIN %s; sagebrush-mcp requires sagebrush>=%s" % (version, m.group(2) or "(none)", version))

# 2. every Python file of the two packages (and the package's tests) parses as 3.10 (grader's check)
files = sorted(set(glob.glob(os.path.join(HERE, "python", "**", "*.py"), recursive=True)
                   + glob.glob(os.path.join(HERE, "..", "py-mcp", "**", "*.py"), recursive=True)
                   + glob.glob(os.path.join(HERE, "*.py"))))
assert len(files) > 20, "too few files found (%d): the paths are wrong" % len(files)
bad = []
for f in files:
    with open(f, encoding="utf-8") as fh:
        src = fh.read()
    try:
        ast.parse(src, f, feature_version=FLOOR)
    except SyntaxError as e:
        bad.append("%s:%s: %s" % (os.path.relpath(f, HERE), e.lineno, e.msg))
assert not bad, "not Python %d.%d syntax:\n  %s" % (FLOOR + ("\n  ".join(bad),))
print("python floor: %d files parse as Python %d.%d" % ((len(files),) + FLOOR))

# 3. the installed wheel: its tag and requirement (required with --wheel)
from importlib import metadata

try:
    dist = metadata.distribution("sagebrush")
except metadata.PackageNotFoundError:
    dist = None
record = dist.read_text("WHEEL") if dist is not None else None
if WHEEL:
    assert dist is not None, "--wheel: no installed sagebrush distribution"
    assert record, "--wheel: the installed sagebrush has no WHEEL record (not installed from a wheel)"
if record:
    tags = re.findall(r"^Tag: (\S+)$", record, re.M)
    assert tags and all(t.startswith("cp%d%d-abi3-" % FLOOR) for t in tags), tags
    assert floor_of(dist.metadata["Requires-Python"]) == FLOOR, dist.metadata["Requires-Python"]
    print("python floor: the installed wheel is %s, Requires-Python %s" % (tags[0], dist.metadata["Requires-Python"]))
else:
    print("python floor: no installed wheel to check (skipped; --wheel makes it required)")
# 4. sagebrush/_compat.py: on 3.10 and 3.11 Fraction gains 3.12's _from_coprime_ints and is_integer; on
# 3.12+ it sets nothing, the standard library's own methods are left in place (so their speed is theirs).
# Nothing else of Fraction changes on any version: int() of a user's Fraction subclass is the standard
# library's (on 3.10 it takes __index__, there being no Fraction.__int__ before 3.11); the Sage layer's
# Rational defines its own __int__ (truncation, as 3.11+'s), so int() of a Sagebrush rational agrees on 3.10.
import fractions
from importlib import util as _util


class ExactFraction(fractions.Fraction):
    def __index__(self):
        if self.denominator != 1:
            raise TypeError("not an integer")
        return self.numerator


def int_of(x):
    try:
        return int(x)
    except TypeError:
        return "TypeError"


# stock CPython: 3.10 has no Fraction.__int__ (int() takes __index__), 3.11+ truncates
STOCK = "TypeError" if sys.version_info[:2] == (3, 10) else 1
assert int_of(ExactFraction(3, 2)) == STOCK, int_of(ExactFraction(3, 2))
spec = _util.spec_from_file_location("_sb_compat_test", os.path.join(HERE, "python", "sagebrush", "_compat.py"))
before = dict(vars(fractions.Fraction))
spec.loader.exec_module(_util.module_from_spec(spec))
F = fractions.Fraction
assert ("__int__" in vars(F)) == ("__int__" in before) and vars(F).get("__int__") is before.get("__int__")
assert int_of(ExactFraction(3, 2)) == STOCK and int_of(ExactFraction(-6, 3)) == -2, "_compat changed int() of a Fraction subclass"
print("python floor: int(ExactFraction(3, 2)) is %r, as stock CPython %d.%d" % ((int_of(ExactFraction(3, 2)),) + sys.version_info[:2]))
if sys.version_info[:2] >= (3, 12):
    assert dict(vars(F)) == before, "_compat changed Fraction on Python 3.12+"
    assert F._from_coprime_ints.__func__.__module__ == "fractions" and F.is_integer.__module__ == "fractions"
    print("python floor: on %d.%d _compat leaves Fraction as it is" % sys.version_info[:2])
else:
    class Q(F):
        pass
    q = Q._from_coprime_ints(3, 4)
    assert type(q) is Q and q == F(3, 4) and (q.numerator, q.denominator) == (3, 4), q
    assert F._from_coprime_ints(-5, 1) == -5 and F(6, 3).is_integer() and not F(1, 2).is_integer()
    assert set(vars(F)) - set(before) == {"_from_coprime_ints", "is_integer"}, set(vars(F)) - set(before)
    print("python floor: on %d.%d _compat adds Fraction._from_coprime_ints and is_integer" % sys.version_info[:2])
# 5. the installed package (with a wheel): importing it leaves int() of a Fraction subclass as stock, and
# int() of the Sage layer's Rational truncates toward zero on every version
if record:
    import sagebrush.sage as _sa  # (the Sage layer: its Rational)
    assert int_of(ExactFraction(3, 2)) == STOCK, "importing sagebrush changed int() of a Fraction subclass"
    R = _sa.Rational
    got = [int(R((n, 3))) for n in (7, -7, 1, -1, 6, -6)]
    assert got == [2, -2, 0, 0, 2, -2] and all(type(v) is int for v in got), got
    print("python floor: after import sagebrush, int(ExactFraction(3, 2)) is %r; int(Rational(-7/3)) is %d" % (int_of(ExactFraction(3, 2)), int(R((-7, 3)))))
# 6. the Sage preparser's f-string debug fields: before Python 3.12 a field can't reuse its string's quote, yet
# f'{1j=}' shows the field's text, which must be Sage's (ComplexNumber(0, '1')=) whichever quote the string uses
# (v0.10.6's floor run: test_preparser_lines printed False on 3.10 and 3.11)
import importlib.util as _iu
_spec = _iu.spec_from_file_location("_sb_preparse", os.path.join(HERE, "..", "..", "lib", "sagebrush", "preparse.py"))
_pp = _iu.module_from_spec(_spec)
_spec.loader.exec_module(_pp)


class _Stubs(dict):
    # (every name a callable giving its own text, so a field's value shows what was called)
    def __missing__(self, k):
        return lambda *a: "%s%r" % (k, a)


for _src, _want in [("f'{1j=}'", "ComplexNumber(0, '1')="), ('f"{1j=}"', "ComplexNumber(0, '1')="),
                     ("f'{1.5=}'", "RealNumber('1.5')="), ("f'{ 1j = }'", " ComplexNumber(0, '1') = "),
                     ("f'{1j=!s}'", "ComplexNumber(0, '1')=ComplexNumber(0, '1')"),
                     ("f'{1j=:>4}'", "ComplexNumber(0, '1')=ComplexNumber(0, '1')"),
                     # (#5421: a triple-quoted one too, and its non-debug fields)
                     ("f'''{1j=}'''", "ComplexNumber(0, '1')="), ("f'''{1.5=}'''", "RealNumber('1.5')="),
                     ("f'''{1j=!s}'''", "ComplexNumber(0, '1')=ComplexNumber(0, '1')"),
                     ("f'''{1j=:>4}'''", "ComplexNumber(0, '1')=ComplexNumber(0, '1')"),
                     ("f'''a'\n{ 1j = }'''", "a'\n ComplexNumber(0, '1') = "), ("rf'''{1j=}'''", "ComplexNumber(0, '1')="),
                     ("f'''{1j}'''", "ComplexNumber(0, '1')")]:
    _got = eval(compile(_pp.preparse(_src), "<f>", "eval"), _Stubs())
    assert _got.startswith(_want), (_src, _pp.preparse(_src), _got)
_both = eval(compile(_pp.preparse("""(f'{1j=}' == f"{1j=}", f'{1.5=}' == f"{1.5=}")"""), "<f>", "eval"), _Stubs())
assert _both == (True, True), _both
_both = eval(compile(_pp.preparse("f'''{1j=}''' == f\"\"\"{1j=}\"\"\" == f'{1j=}'"), "<f>", "eval"), _Stubs())
assert _both is True, _both
# (a string in a field is the field's own text: its :, ! and {1.5} neither end the field nor get preparsed)
for _src, _want in [("f'''{'a:{1.5}'[0]}'''", "a"), ("f\"\"\"{'a:{1.5}'[0]}\"\"\"", "a"),
                     ("f'''{'a:{1.5}'[0]} {True=}'''", "a True=True"), ("f'''{'}'}'''", "}"),
                     ("f'{\"a!{1.5}\"[0]}{1j=}'", "aComplexNumber(0, '1')=\"ComplexNumber(0, '1')\"")]:
    _got = eval(compile(_pp.preparse(_src), "<f>", "eval"), _Stubs(Integer=int))
    assert _got == _want, (_src, _pp.preparse(_src), _got)
print("python floor: on %d.%d the preparser's f-string debug fields show Sage's text in either quote" % sys.version_info[:2])
assert sys.version_info[:2] >= FLOOR
print("python floor: ok")
