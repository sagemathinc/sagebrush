"""The memory guards' message in the CPython package (item D, D1): the
same module and class as in the engine (_sagelib/_memguard.py as the
top-level module _memguard), where() is "package", its routes are those
the package can still take, and a fixed limit names none (astra's
PR114-SEM-1).

    python engine/py/test_memguard.py
"""
import subprocess
import sys


def run(code):
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=600)
    return r.returncode, r.stdout, r.stderr


def test_package_message():
    code = '''import sagebrush
from sagebrush.sage import *
import _memguard, _sage_ffmat as FM
print(_memguard.where())
FM._heap_limit = lambda: 4 * 151000
try:
    matrix(QQ, 10**5, 10**5)
except MemoryError as e:
    print(type(e) is _memguard.SagebrushMemoryError, e.fixed, e.need_bytes, e.limit_bytes)
    print(str(e).splitlines()[0])
    print("To run it with more memory:" in str(e))
FM._heap_limit = lambda: FM._HEAP_SHARE * FM._entry_cost(GF(7)) * 1000
try:
    matrix(GF(7), 10, 101)
except MemoryError as e:
    print(type(e) is _memguard.SagebrushMemoryError, e.fixed)
    print("\\n".join(str(e).splitlines()[:1] + str(e).splitlines()[2:]))
for make, need in [(lambda: [0, 1], 302), (lambda: iter([0, 1]), 604)]:
    for cap in (151, need - 1, need):
        FM._heap_limit = lambda: 4 * cap
        try:
            print(vector(GF(7), make()), cap)
        except _memguard.SagebrushMemoryError as e:
            print(type(e).__name__, e.need_bytes, e.limit_bytes, e.fixed)
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])
    assert out == "\n".join([
        "package",
        "True False 320006400000 151000",
        "Not enough memory for this computation.",
        "True",
        "True False",
        "Not enough memory for this computation.",
        "To run it with more memory:",
        "- in a cocalc.ai project, with the same package;",
        "- on a dedicated machine with as much memory as it needs, rented through",
        "  cocalc.ai.",
        "SagebrushMemoryError 302 151 False",
        "SagebrushMemoryError 302 301 False",
        "(0, 1) 302",
        "SagebrushMemoryError 302 151 False",
        "SagebrushMemoryError 604 603 False",
        "(0, 1) 604",
        "",
    ]), out


def test_cyclotomic_inverse_allocates_only_after_admission():
    code = '''import tracemalloc
from sagebrush.sage import DirichletGroup
from _memguard import SagebrushMemoryError
import _sage_ffmat as FM

allowance = 32 << 20
FM._heap_limit = lambda: FM._HEAP_SHARE * allowance
# The unrestricted mathematical inverse is 1. At this allowance the
# dense inversion workspace must be refused before it is allocated.
for modulus in (5000011, 10000019):
    z = DirichletGroup(modulus).gen()(1)
    tracemalloc.start()
    try:
        ~z
    except SagebrushMemoryError as e:
        assert e.limit_bytes == allowance
        assert tracemalloc.get_traced_memory()[1] < allowance
    else:
        raise AssertionError("inversion exceeded the list budget")
    finally:
        tracemalloc.stop()
assert ~DirichletGroup(5).gen()(1) == 1
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])


def test_projective_list_guard():
    # Sage 10.10 gives order 141420240. A list of that many pointers
    # alone exceeds 1 GiB. Detect a premature length hint without ever
    # requesting the allocation, even if the guard regresses.
    code = '''from sagebrush.sage import *
import _capacity, _memguard
G = PGL(2, 521)
print(G.order())
_capacity.heap_figure = lambda: 1 << 30
def premature_hint(self):
    raise AssertionError("length hint before memory guard")
type(G).__len__ = premature_hint
for build in (G.list, lambda: list(G)):
    try:
        build()
    except _memguard.SagebrushMemoryError as e:
        print(type(e).__name__)
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])
    assert out.splitlines() == ["141420240", "SagebrushMemoryError", "SagebrushMemoryError"]


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all memguard tests passed")
