"""Probe NumPy as a black box for the sign of the NaNs each v0 operation returns.

Run only in the oracle interpreter, with the oracle environment (README, "Run by hand"):

    $PY numpy-fuzz/nan_sign_probe.py            # the derived table and the evidence, as JSON
    $PY numpy-fuzz/nan_sign_probe.py --check    # exit 1 unless noise.json's table holds

Every operation runs on every floating dtype it accepts, as a scalar, a 0-d array, and
contiguous, strided and long (vector-loop) arrays. Two facts are recorded per op and dtype:

fresh   NaNs returned although no input is a NaN (an invalid operation such as log(-1)).
carry   with one quiet NaN input (either sign, several payloads, real or imaginary part), how
        the sign of the output NaN relates to it: "keep" (the NaN's sign), "flip" (its
        opposite), "clear" (always +), "x2" (the sign of the second operand) or "varies".

An op is consistent on a dtype family (real or complex) when it never returns a fresh NaN and
each operand component has one carry other than "varies" on every probe. --check requires every
ufunc in the "defined" table of noise.json's nan-sign-unspecified rule to be consistent on the
families it covers, and every copy (astype, array, asarray, full, full_like, fromiter, views,
where=, out=, assignment) to keep the sign.
"""
import json
import math
import sys
import warnings
from pathlib import Path

import numpy as np

FLOATS = ["float16", "float32", "float64", "complex64", "complex128"]
UNARY = """negative positive absolute sign reciprocal sqrt cbrt square exp exp2 expm1 log log2
    log10 log1p sin cos tan arcsin arccos arctan sinh cosh tanh arcsinh arccosh arctanh deg2rad
    rad2deg floor ceil trunc rint spacing conjugate modf frexp""".split()
BINARY = """add subtract multiply divide true_divide floor_divide remainder fmod power float_power
    maximum minimum fmax fmin arctan2 hypot copysign nextafter ldexp logaddexp logaddexp2
    heaviside divmod""".split()
SPECIAL = [-math.inf, -3., -2., -1., -.5, -0., 0., .5, 1., 2., 3., math.inf]
# Quiet NaNs only: a program can't write a signaling NaN, and fmax(sNaN, 1.) returns a NaN.
PAYLOADS = {"float16": [0x7e00, 0x7e01, 0x7f55], "float32": [0x7fc00000, 0x7fc00123, 0x7fe00001],
            "float64": [0x7ff8000000000000, 0x7ff8000000000123, 0x7ffc000000000001]}
ALIASES = {"-x": "negative", "+x": "positive", "abs": "absolute"}
SIZES = [1, 3, 17, 1001]
PART = {"complex64": "float32", "complex128": "float64"}


def nans(dt):
    """NaNs of dt's real type with several payloads and both signs: (value, sign)."""
    base = PART.get(dt, dt)
    width = np.dtype(base).itemsize * 8
    out = []
    for bits in PAYLOADS[base]:
        for neg in (0, 1):
            raw = np.array([bits | (neg << (width - 1))], dtype="uint%d" % width).view(base)[0]
            out.append((raw, -1 if neg else 1))
    return out


def sgn(v):
    return -1 if np.signbit(v) else 1


def parts(x):
    """The real components of x's first element: [re] or [re, im]."""
    v = np.asarray(x).ravel()[0]
    return [v.real, v.imag] if np.iscomplexobj(v) else [v]


def nan_signs(x):
    a = np.asarray(x)
    if a.dtype.kind == "c":
        a = np.concatenate([a.real.ravel(), a.imag.ravel()])
    if a.dtype.kind != "f":
        return []
    a = a.ravel()
    return [sgn(v) for v in a[np.isnan(a)]]


def layouts(values, dt):
    """The same values as a scalar (first value only), 0-d, contiguous, strided and long arrays."""
    arr = np.array(values, dtype=dt)
    yield "scalar", arr[0]
    yield "0d", np.array(values[0], dtype=dt)
    for n in SIZES:
        long = np.tile(arr, -(-n // len(values)))[:max(n, len(values))]
        yield "c%d" % n, long
        yield "s%d" % n, np.repeat(long, 2)[::2]


def call(name, *args):
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore")
        r = getattr(np, name)(*args)
    return r if isinstance(r, tuple) else (r,)


def accepts(name, dt):
    try:
        x = np.ones(2, dtype=dt)
        call(name, x) if name in UNARY else call(name, x, x)
        return True
    except (TypeError, ValueError):
        return False


def relation(pairs):
    """pairs of (nan sign, other operand's sign, output sign) -> carry."""
    for carry, f in [("keep", lambda s, o: s), ("flip", lambda s, o: -s),
                     ("clear", lambda s, o: 1), ("x2", lambda s, o: o)]:
        if pairs and all(out == f(s, o) for s, o, out in pairs):
            return carry
    return "varies" if pairs else "none"


def placed(nan, dt, c, other=1.):
    """A value of dt whose component c is nan."""
    if dt in PART:
        return complex(nan, 1.) if c == 0 else complex(1., nan)
    return nan


def fresh(name, dt):
    found = set()
    reals = [complex(a, b) for a in SPECIAL for b in SPECIAL] if dt in PART else SPECIAL
    if name in BINARY:
        pairs = [(a, b) for a in reals for b in reals]
        xs, ys = dict(layouts([p[0] for p in pairs], dt)), dict(layouts([p[1] for p in pairs], dt))
        for where in xs:
            for out in call(name, xs[where], ys[where]):
                found |= {("+" if s > 0 else "-") + where for s in nan_signs(out)}
        return found
    for where, x in layouts(reals, dt):
        for out in call(name, x):
            found |= {("+" if s > 0 else "-") + where for s in nan_signs(out)}
    return found


def carry(name, dt):
    """{component: carry} for each component a NaN can be placed in (and, for binary ops,
    each operand: "x1.re", "x2.im", ...)."""
    comps = [0, 1] if dt in PART else [0]
    result = {}
    for c in comps:
        for side in ([0] if name in UNARY else [0, 1]):
            pairs = []
            for nan, s in nans(dt):
                for other in (SPECIAL if name in BINARY else [1.]):
                    v = placed(nan, dt, c)
                    if name in UNARY:
                        args = [dict(layouts([v, 1.], dt))]
                        o = 1
                    else:
                        w = complex(other, 0.) if dt in PART else other
                        pair = [v, w] if side == 0 else [w, v]
                        args = [dict(layouts([pair[0], 1.], dt)), dict(layouts([pair[1], 1.], dt))]
                        o = sgn(other) if side == 0 else s
                    for where in args[0]:
                        for out in call(name, *[a[where] for a in args]):
                            got = parts(out)
                            k = c if len(got) > 1 else 0
                            if k < len(got) and np.isnan(got[k]):
                                pairs.append((s, o, sgn(got[k])))
            key = ("x%d." % (side + 1) if name in BINARY else "") + ("re", "im")[c]
            result[key] = relation(pairs)
    return result


def two_nans(name, dt):
    """maximum(nan, -nan) and friends: which operand's sign comes back."""
    got = set()
    (p, _), (m, _) = nans(dt)[:2]
    for a, b in [(p, m), (m, p)]:
        xs, ys = dict(layouts([a, 1.], dt)), dict(layouts([b, 1.], dt))
        for where in xs:
            for out in call(name, xs[where], ys[where]):
                got |= {"first" if g == sgn(a) else "second" for g in nan_signs(np.asarray(out).ravel()[:1])}
    return sorted(got)


def copies():
    """astype, array, asarray, full, full_like, fromiter, views, where= and out= between the
    floating dtypes: does each keep the NaN's sign?"""
    rel = {}
    for src in FLOATS:
        for dst in FLOATS:
            if dst not in PART and src in PART:
                comps = [0]  # a complex-to-real cast keeps the real part
            else:
                comps = [0, 1] if src in PART else [0]
            pairs = []
            for c in comps:
                for nan, s in nans(src):
                    v = placed(nan, src, c)
                    for where, x in layouts([v, 1.], src):
                        a = np.asarray(x)
                        with warnings.catch_warnings():
                            warnings.simplefilter("ignore")
                            outs = [a.astype(dst), np.array(x, dtype=dst), np.asarray(x, dtype=dst),
                                    np.fromiter(a.ravel(), dtype=dst), a.ravel()[::-1][::-1].astype(dst),
                                    np.full_like(a, v, dtype=dst), np.full(3, v, dtype=dst)]
                        for out in outs:
                            got = parts(out)
                            k = c if len(got) > 1 else 0
                            if np.isnan(got[k]):
                                pairs.append((s, 1, sgn(got[k])))
            rel["%s->%s" % (src, dst)] = relation(pairs)
    pairs = []
    for dt in FLOATS:
        for nan, s in nans(dt):
            for n in SIZES:
                o = np.full(n, nan, dtype=dt)
                with np.errstate(all="ignore"):
                    np.log(np.full(n, -1., dtype=dt), out=o, where=np.zeros(n, bool))
                    np.add(o, 1, out=o, where=False)
                o2 = np.zeros(n, dtype=dt)
                o2[::2] = o[::2]
                o2[1::2] = nan
                o3 = np.copy(o2[::-1])
                pairs += [(s, 1, g) for arr in (o, o2, o3) for g in nan_signs(arr)]
    rel["where/out/assign/copy"] = relation(pairs)
    return rel


def computed():
    """linspace, logspace and arange compute their values from the endpoints."""
    out = {}
    for name in ("linspace", "logspace"):
        pairs = []
        for dt in ("float32", "float64", "complex128"):
            for nan, s in nans("float64"):
                for args in [(nan, 1., 5), (0., nan, 5)]:
                    with warnings.catch_warnings(), np.errstate(all="ignore"):
                        warnings.simplefilter("ignore")
                        r = getattr(np, name)(*args, dtype=dt)
                    pairs += [(s, 1, g) for g in nan_signs(r)]
        out[name] = relation(pairs)
    return out


def consistent(rows):
    """True when no row returns a fresh NaN, each operand component has one carry, and two NaN
    operands of opposite signs always give the same operand's sign."""
    carries = {}
    for r in rows:
        if r["fresh"] or len(r.get("two_nans", [])) > 1:
            return False
        for k, v in r["carry"].items():
            carries.setdefault(k, set()).add(v)
    return bool(rows) and all(len(v) == 1 and v <= {"keep", "flip", "clear", "x2", "none"}
                              for v in carries.values())


def main():
    evidence, verdict = {}, {}
    for name in UNARY + BINARY:
        row = {}
        for dt in FLOATS:
            if not accepts(name, dt):
                continue
            f = fresh(name, dt)
            row[dt] = {"fresh": len(f), "fresh_examples": sorted(f)[:4], "carry": carry(name, dt)}
            if name in BINARY:
                row[dt]["two_nans"] = two_nans(name, dt)
        evidence[name] = row
        real = [r for dt, r in row.items() if dt not in PART]
        cplx = [r for dt, r in row.items() if dt in PART]
        verdict[name] = {"real": consistent(real), "complex": consistent(cplx) if cplx else None}
    evidence["copies"] = copies()
    evidence["computed"] = computed()
    kept = all(v == "keep" for v in evidence["copies"].values())
    result = {"numpy": np.__version__, "consistent": verdict, "copies_keep": kept, "evidence": evidence}
    if "--check" in sys.argv:
        # Every ufunc the rule lists must behave consistently on every dtype it covers. The
        # converse is not required: arithmetic that happens to carry a NaN through stays
        # unspecified (README.md, NaN signs).
        rule = json.loads((Path(__file__).resolve().parent / "noise.json").read_text())["nan-sign-unspecified"]
        bad = []
        for op, how in rule["defined"].items():
            name = ALIASES.get(op, op)
            if name not in verdict:
                continue
            v = verdict[name]
            if not v["real"] or (not how.get("real_only") and v["complex"] is False):
                bad.append(op)
        ok = kept and not bad
        print(json.dumps({"ok": ok, "inconsistent_listed": bad, "copies_keep": kept,
                          "consistent_unlisted": sorted(n for n, v in verdict.items() if v["real"]
                                                        and n not in rule["defined"])}))
        raise SystemExit(0 if ok else 1)
    print(json.dumps(result, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
