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


def test_wide_integer_factorization_refusal():
    code = '''import sagebrush
from sagebrush import nf
# The ledger leaves 4,000 bytes, enough to parse the request and reach rho.
sagebrush._capacity_total = lambda: (42000, 0, False, [])
try:
    nf.factor_integer(65537 * 65539**63)
except MemoryError as e:
    import sagebrush.sage
    import _memguard
    print(type(e) is _memguard.SagebrushMemoryError, e.what, e.need_bytes > 0, e.limit_bytes, e.fixed)
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])
    assert out == "True Wide integer factorization True 4000 False\n", out


def test_inexact_symbolic_polynomial_guard():
    code = '''from sagebrush.sage import RR, SR
import _capacity
from _memguard import SagebrushMemoryError

R = RR['t']
t = SR.var('t')
degree = 1048577
need = 16 * (degree + 1)
for exponent, allowance in ((degree, need - 1), (degree, need), (2**40, need)):
    _capacity.effective_guard_bytes = lambda c: allowance
    try:
        print(R(t**exponent).degree())
    except SagebrushMemoryError as e:
        print(type(e).__name__, e.need_bytes, e.limit_bytes, e.fixed)
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])
    assert out == (
        "SagebrushMemoryError 16777248 16777247 False\n"
        "1048577\n"
        "SagebrushMemoryError 17592186044432 16777248 False\n"
    ), out


def test_exact_polynomial_root_large_index():
    if sys.platform != "linux":
        return  # This address-space probe uses Linux's process size accounting.
    code = '''import os
import resource
from sagebrush.sage import QQ

R = QQ['x']
base, exponent = R(2), QQ(1) / 2**30
with open('/proc/self/statm', encoding='ascii') as statm:
    size = int(statm.read().split()[0]) * os.sysconf('SC_PAGE_SIZE')
soft, hard = resource.getrlimit(resource.RLIMIT_AS)
limit = size + 48 * 1024**2
if soft != resource.RLIM_INFINITY:
    limit = min(limit, soft)
resource.setrlimit(resource.RLIMIT_AS, (limit, hard))
try:
    print(base ** exponent)
except Exception as e:
    print(type(e).__name__, str(e))
'''
    rc, out, err = run(code)
    assert rc == 0, (rc, out, err[-2000:])
    assert out == "ValueError not a perfect 1073741824th power\n", out  # Sage 10.10


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all memguard tests passed")
