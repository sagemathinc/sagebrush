"""Tests of the texts and rules of sqrtm, logm and funm in lib/_matlab_matfun.py."""
import cmath
import math
import os
import re
import sys

import _matlab_matfun as m

CALLS = {
    "sqrtm_not_square": (2, 3),
    "sqrtm_singular": (),
    "sqrtm_inaccurate": (3.21e-5,),
    "logm_not_square": (2, 3),
    "logm_negative_eigenvalue": (),
    "logm_singular": (),
    "logm_too_many_roots": (),
    "funm_not_square": (2, 3),
    "funm_taylor_not_converged": (250,),
    "funm_too_many_roots": (100,),
    "funm_no_derivatives": ("@(x)x.^2", 1),
}

public = {n for n in dir(m) if re.match(r"(sqrtm|logm|funm)_", n)}
assert public == set(CALLS), public ^ set(CALLS)

# MATLAB's identifiers, so that warning('off', id) silences these two; the others are Sagebrush's own.
MATLAB_IDS = {
    "sqrtm_singular": "MATLAB:sqrtm:SingularMatrix",
    "logm_negative_eigenvalue": "MATLAB:logm:nonPosRealEig",
}

seen = set()
for name, args in CALLS.items():
    ident, text = getattr(m, name)(*args)
    fn = name.split("_")[0]
    if name in MATLAB_IDS:
        assert ident == MATLAB_IDS[name], ident
    else:
        assert re.fullmatch(r"Sagebrush:%s:[a-z][A-Za-z]*" % fn, ident), ident
    assert ident not in seen, ident
    seen.add(ident)
    assert text.startswith(fn + " ") and text.endswith("."), text
    assert "\n" not in text and ". " not in text and text.isascii(), text
    assert len(text) < 200, text
    print("%s\n    %s" % (ident, text))

assert "2-by-3" in m.funm_not_square(2, 3)[1]
for value, shown in [(3.21e-5, "3.2e-05"), (0.5, "0.5"), (float("nan"), "NaN"),
                     (float("inf"), "Inf")]:
    assert "residual %s)" % shown in m.sqrtm_inaccurate(value)[1]
assert "after 250 terms" in m.funm_taylor_not_converged(250)[1]
assert "of 100 square" in m.funm_too_many_roots(100)[1]
# A percent sign in the function's name goes through unchanged.
assert "@(x)f('%d',x)" in m.funm_no_derivatives("@(x)f('%d',x)", 1)[1]

# The rules.
D, S = 2.0**-52, 2.0**-23
assert m.singular([1.0, 0.0], 2, D) and m.singular([0.0, 0.0], 2, D)
assert m.singular([1.0, 2 * D], 2, D) and not m.singular([1.0, 2.1 * D], 2, D)
assert m.singular([1.0, 1e-8], 2, S) and not m.singular([1.0, 1e-8], 2, D)
assert not m.singular([1.0, 1e-20], 2, 0) and m.singular([1.0, 0.0], 2, 0)
assert not m.singular([], 0, D) and not m.on_negative_axis([], 0, D)

assert m.on_negative_axis([1, -1], 2, D) and not m.on_negative_axis([1, 2], 2, D)
assert m.on_negative_axis([1, -1 + 1e-16j], 2, D)
assert not m.on_negative_axis([-1 + 1e-10j, -1 - 1e-10j], 2, D)
assert not m.on_negative_axis([1j, -1j], 2, D)
assert not m.on_negative_axis([1, -1e-20], 2, D)   # singular's case
assert m.on_negative_axis([1, -1e-20], 2, 0)
assert not m.on_negative_axis([1, 0.0], 2, 0)
for bad in (float("nan"), float("inf")):
    for rule in (m.singular, m.on_negative_axis):
        try:
            rule([1.0, bad], 2, D)
        except ValueError:
            pass
        else:
            raise AssertionError("accepted %r" % bad)

# Huge and tiny eigenvalues. big's modulus overflows, its parts are finite.
M, t = sys.float_info.max, 2.0**-1074
big = complex(M, M)
assert math.isfinite(abs(cmath.sqrt(big))) and cmath.isfinite(cmath.log(big))
assert m.scaled_moduli([3 + 4j, -2, 0, t]) == [5.0, 2.0, 0.0, t]   # unscaled
r = m.scaled_moduli([big, M, 0, t, complex(t, t)])
assert all(map(math.isfinite, r)) and r[1] == M / 2
assert abs(r[0] / r[1] - math.sqrt(2)) < 1e-15
assert r[2] == 0 and r[3] > 0 and r[4] > 0         # nonzero stays nonzero
for z in (big, -big, big.conjugate(), M, -M, t, -t, complex(t, t)):
    for eps in (D, S, 0):
        assert not m.singular([z], 1, eps), z
        assert not m.singular(m.scaled_moduli([z]), 1, eps), z
        assert m.on_negative_axis([z], 1, eps) == (z in (-M, -t)), z
for eps, zero in ((D, True), (0, False)):
    for tiny in (t, -t, 1.0):
        assert m.singular([big, tiny], 2, eps) == zero
        assert m.singular(m.scaled_moduli([big, tiny]), 2, eps) == zero
        assert m.on_negative_axis([big, tiny], 2, eps) == (tiny < 0 and not zero)
assert m.singular([big, 0], 2, 0)
assert m.on_negative_axis([big, -M], 2, D)
assert m.on_negative_axis([big, complex(-M, M * D)], 2, D)
assert not m.on_negative_axis([big, complex(-M, M * 1e-10)], 2, D)
# All subnormal: 3*eps*2^-1023 is 1.5*t, which rounds to 2*t in double.
assert not m.singular([2.0**-1023, 2 * t, 2 * t], 3, D)
assert m.singular([2.0**-1023, t, t], 3, D)
assert not m.on_negative_axis([2.0**-1023, complex(-1e-310, 2 * t), 1e-310], 3, D)
assert m.on_negative_axis([2.0**-1023, complex(-1e-310, t), 1e-310], 3, D)
# One common power of two changes no answer.
for e in (-900, 900):
    assert m.singular([2.0**e, 2 * D * 2.0**e], 2, D)
    assert not m.singular([2.0**e, 2.1 * D * 2.0**e], 2, D)
    assert m.on_negative_axis([2.0**e, complex(-1, 1e-16) * 2.0**e], 2, D)
for f in (m.scaled_moduli, lambda v: m.singular(v, 1, D),
          lambda v: m.on_negative_axis(v, 1, D)):
    for bad in (math.inf, math.nan, complex(1, math.inf), complex(math.nan, 1)):
        try:
            f([bad])
        except ValueError:
            pass
        else:
            raise AssertionError("accepted %r" % bad)

assert not m.residual_too_large(0.0, 3, D)
assert not m.residual_too_large(80 * D, 2, D) and m.residual_too_large(81 * D, 2, D)
assert m.residual_too_large(1e-3, 1000, S)         # the ceiling applies
assert m.residual_too_large(float("nan"), 2, D)
assert m.residual_too_large(float("inf"), 2, D)

assert (m.max_square_roots(D), m.max_square_roots(S)) == (62, 30)
for eps, small, big in ((D, 2.0**-1074, sys.float_info.max),
                        (S, 2.0**-149, 2.0**128)):
    for z in (small, big, -small, -big, complex(big, big)):
        w = complex(z)
        for _ in range(m.max_square_roots(eps)):
            w = cmath.sqrt(w)
        assert abs(w - 1) <= 2 * eps, (z, w)
print("ok: %d texts, 4 rules" % len(seen))
