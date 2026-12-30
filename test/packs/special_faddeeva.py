# scipy.special's wofz, dawsn, voigt_profile, erf, erfc, erfcx, erfi and fresnel over the kernel of engine/algo-special-faddeeva.
# special_faddeeva.expected: the first part is SciPy 1.18.1's own output; the rest are exact values (mpmath 1.3.0, 400 and 900
# digits, rounded to doubles), where SciPy is wrong, and the kernel's memory.
import math, sys, warnings
import numpy as np
from scipy import special as s

warnings.simplefilter("ignore")


def word(x):
    x = float(x)
    return "nan" if x != x else "%.9e" % x if x and math.isfinite(x) else str(x)


def show(tag, f):
    try:
        v = f()
    except (TypeError, ValueError) as e:
        print(tag, type(e).__name__, str(e).rstrip())
        return
    for v in v if type(v) is tuple else (v,):
        a = np.asarray(v)
        print(tag, type(v).__name__, a.dtype, a.shape, *("(%s, %s)" % (word(x.real), word(x.imag)) if a.dtype.kind == "c" else word(x) for x in a.ravel()))


grid = np.array([complex(x, y) for x in (-3.3, -1.0, 0.0, 0.4, 2.7) for y in (-1.6, 0.0, 0.3, 5.0)])
line = np.array([-np.inf, -30.0, -2.5, -0.0, 0.0, 1e-9, 0.7, 1.5, 9.0, 1e5, np.inf, np.nan])
for name in ("wofz", "dawsn", "erf", "erfc", "erfcx", "erfi"):
    f = getattr(s, name)
    show(name, lambda: f(grid))
    show(name, lambda: f(line))
    show(name + " complex64", lambda: f(np.array([0.5 + 1j, 3 - 1j], "c8")))
    show(name + " long", lambda: f(np.linspace(-3, 3, 600))[::150])
    for x in (1, True, 2.5, 1j, np.float32(0.5), np.int8(2), [1, 2], [], np.zeros((0, 3)), [[0.5]], "a", None, np.array(["1"]), np.arange(6.0).reshape(2, 3).T, np.arange(9.0)[::-4]):
        show(name, lambda: f(x))
show("no argument", lambda: s.wofz())
show("fresnel", lambda: s.fresnel([0.0, -0.3, 1.0, 40.0, -50.5, np.inf, np.nan]))
show("fresnel", lambda: s.fresnel(np.float32(35)))
v = s.voigt_profile
show("voigt", lambda: v(np.arange(3.0), [[0.0], [0.5], [2.0]], 0.7))
show("voigt normal", lambda: v([-1, 0, 4], 1.5, 0))
for a in ((1, 1, 1), (0, 0, 0), (3, 0, 0), (np.inf, 1, 1), (np.nan, 1, 1), (1, np.nan, 1), (np.float32(1),) * 3, ([], 1, 1), (np.zeros(3), np.ones(2), 1), (1j, 1, 1), (1, 2)):
    show("voigt", lambda: v(*a))

if not hasattr(np, "_ufunc_result"):  # (SciPy itself)
    sys.exit()

EXACT = [
    ('erf', (-3.651120980546356-4.187545914981172j), (5.815640037048328-0.0006626710187737062j)),
    ('erfc', (-3.651120980546356-4.187545914981172j), (-4.815640037048328+0.0006626710187737062j)),
    ('erf', (623663.1034600021-623663.1034593685j), (1.0000002893948146+2.1699504973148113e-08j)),
    ('erfcx', (-224220.72217765028+224220.72217589288j), (-4.398348863426514+0.02136965772323779j)),
    ('dawsn', (-224220.72217765028+224220.72217589288j), (0.001956867136884645-0.4029733595705064j)),
    ('wofz', (-889832.882943695-889832.8829441682j), (0.7998146537504474-4.573472950839204j)),
    ('wofz', (1.9914668428388866-1.3548101281120317j), (2.8740650544953275e-14+5.649867162349726e-12j)),
    ('erfi', (4.512457228890533-5.142922827366943j), (-4.4713921542541276e-08-1.0001869860018j)),
    ('erfi', (185.5+185.4j), (22992884346003.055+15239206730604.326j)),
    ('erfc', (1e-09+3j), (0.9999908566489069-1629.9946226015657j)),
    ('erfcx', (30+1e-30j), (0.01879588886141675-6.258354105074841e-34j)),
    ('wofz', (1e-20+2j), (0.25539567631050575+1.067964618534896e-21j)),
    ('dawsn', (0.001+1e-15j), (0.0009999993333336+9.999980000013334e-16j)),
    ('erfc', (5+1e-13j), (1.537459794428035e-12-1.5670866531017335e-24j)),
]
off = [(f, z) for f, z, w in EXACT if complex(getattr(s, f)(z)) != w]
print("exact:", len(EXACT) - len(off), "of", len(EXACT), off)
print("beyond the doubles:", s.erf(1e-300 + 30j).real, s.erfc(1 + 30j), s.erf(1e200 + 1e200j).real, s.erf(np.inf + 2j), s.erfcx(-1e200 + 1e200j).real != 0)
print("fresnel:", [tuple(map(float, s.fresnel(x))) for x in (12345.678, 148696123.83750513, 1e200)])
print("voigt:", [float(v(*a)) for a in ((8.0, 1.0, 1e-20), (30.0, 1.0, 1e-12), (1e3, 0.1, 1e-5), (1, -1, 1), (1, 1, -1))])

import _algos, _skltree
# (a call for which there is room must not be refused later.  _algos.room asks what the call itself asks at its start, so it finds the
# least bound; the lengths rise, so that a call finds the memory of a shorter one with the engine's constants somewhere in it.
# They are longer than the blocks lib/_packs sends, where the module's spare pages would hide a fault)
r, late = np.random.default_rng(3), 0
for sequence in range(4):
    _skltree._test_bound(1 << 16)  # (refused, and the memory of the calls before given back)
    try:
        _algos.room("special", "faddeeva", (150000,), (6,))
    except MemoryError:
        pass
    for n in np.sort(r.integers(1, 150000, 4)).tolist():
        op = int(r.integers(0, 8))
        x = [np.zeros(n) for _ in range(1 if op == 6 else 3 if op == 7 else 2)]
        for a in x:
            a[:6] = np.abs(r.uniform(-1, 1, 6) * 2.0 ** r.integers(-900, 1000, 6))[:n]
        if len(x) == 2:
            x[1][:6] = x[0][:6]  # (the diagonal: many digits)
        if op == 7:
            x[2] += 1
        low, high = 1 << 18, 1 << 28
        while high - low > 1 << 14:
            _skltree._test_bound((low + high) // 2)
            try:
                _algos.room("special", "faddeeva", (n,) * len(x), (op,))
                high = (low + high) // 2
            except MemoryError:
                low = (low + high) // 2
        _skltree._test_bound(high)
        try:
            _algos.call("special", "faddeeva", tuple(x), (op,))
        except MemoryError:
            late += 1
_skltree._test_bound(None)
print("refused after the start:", late)
x = np.linspace(-3, 3, 70001)
print("in blocks:", np.array_equal(s.dawsn(x)[[0, 32767, 32768, 65535, 65536, 70000]], [s.dawsn(t) for t in x[[0, 32767, 32768, 65535, 65536, 70000]]]),
      np.array_equal(s.wofz(x[::-1])[[0, 32768, 70000]], [s.wofz(t) for t in x[::-1][[0, 32768, 70000]]]))
