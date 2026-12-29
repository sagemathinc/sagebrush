#!/usr/bin/env python3
"""Seeded program generator for the NumPy differential fuzzer.

design/numpy-fuzz.md sections 3 (registry, value builder, catalog forms and
census) and 5 (shrink candidates); the interface is contract C1 to C3. Each
program is a list of 3 to 15 statements over a typed environment; each
statement draws an operation whose arguments fit live values. Program S-i
depends only on (S, i): random.Random("npfuzz-v0:S:i"), never the global RNG
or NumPy's. Standard library only.

The static type model below (dtypes, shapes, memory positions of every view)
is a prediction used to draw arguments that fit, to compute exotic tags and
the variables a statement may write. It is replayed from the AST on every
call, so tags stay right after shrinking. NumPy's own answer is whatever the
oracle observes; the model is never compared against.
"""
import argparse
import glob
import json
import math
import os
import random
import shlex
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)

# ===========================================================================
# WEIGHTS: every draw weight, in one table (design section 3.1 "the weights
# are kept in one table, so the owner can lower one without code changes").
# Percentages are out of 100; other numbers are relative weights.
# ===========================================================================
WEIGHTS = {
    # statements per program, inclusive
    "stmts": [3, 15],
    # areas of design section 3.2 (v0 rows) plus the section 3.1 builders
    "area": {"builders": 16, "constructors": 20, "ufunc.arith": 15, "ufunc.compare": 10,
             "ufunc.bits": 6, "ufunc.float": 18, "operators": 15},
    # per-operation overrides of the default weight 1 within an area
    "op": {"build.C": 3, "build.reversed": 1.5, "build.strided": 1.5, "array": 2, "astype": 2,
           "+=": 0.5, "-=": 0.5, "*=": 0.5, "/=": 0.5, "//=": 0.3, "%=": 0.3, "**=": 0.3,
           "&=": 0.3, "|=": 0.3, "^=": 0.3, "<<=": 0.3, ">>=": 0.3},
    "dtype": {"bool": 6, "int8": 4, "int16": 3, "int32": 4, "int64": 10, "uint8": 4, "uint16": 2,
              "uint32": 2, "uint64": 3, "float16": 3, "float32": 7, "float64": 20,
              "complex64": 3, "complex128": 6, "str": 2, "bytes": 1.5, "object": 2},
    "ndim": {"0": 8, "1": 50, "2": 30, "3": 12},
    # 1-d lengths: 0 to 9; 17 and 33 (SIMD block edges); 127 to 129 and 255 to 257
    # (pairwise-summation boundary)
    "len1": {"small": 86, "simd": 6, "pairwise": 6, "pairwise2": 2},
    "len_small": {"0": 3, "1": 8, "2": 10, "3": 10, "4": 9, "5": 8, "6": 6, "7": 5, "8": 4, "9": 4},
    "axis": {"0": 2, "1": 8, "2": 10, "3": 9, "4": 6, "5": 4},
    "len2_long": 6,          # percent of 2-d shapes that are (2, 129) or (129, 2)
    "exotic_array": 30,      # percent of arrays drawing from the exotic value pools
    "exotic_value": 25,      # percent of elements exotic in those arrays
    "cancellation": 50,      # percent of float arrays of length >= 65 with a cancellation pattern
    "object_list": 15,       # percent of object arrays holding one nested list
    "reuse": 70,             # percent of argument draws that reuse a fitting live value
    "fit": 92,               # percent of ufunc array inputs whose dtype has a loop
    "first_operand": {"array": 88, "pyscalar": 6, "npscalar": 3, "list": 3},
    "operand": {"array": 62, "pyscalar": 25, "npscalar": 9, "list": 4},
    "bshape": {"same": 60, "suffix": 14, "ones": 14, "scalar": 7, "any": 5},
    "kw": {"out": 30, "where": 20, "order": 8, "casting": 10, "dtype": 7, "signature": 3},
    "out": {"fresh": 20, "existing": 24, "view": 16, "input": 26, "wrong_shape": 7, "wrong_dtype": 7},
    "mask": {"list": 55, "lastaxis": 12, "scalar": 10, "array": 23},
    "casting": {"no": 1, "equiv": 1, "safe": 2, "same_kind": 3, "unsafe": 2},
    "order": {"C": 1, "F": 1, "A": 1, "K": 1},
}

# ===========================================================================
# dtypes, the ufunc table and type promotion
# ===========================================================================
NUMERIC = ["bool", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64",
           "float16", "float32", "float64", "complex64", "complex128"]
COLUMNS = NUMERIC + ["U", "S", "object"]
CODES = {"?": "bool", "b": "int8", "h": "int16", "i": "int32", "l": "int64", "B": "uint8",
         "H": "uint16", "I": "uint32", "L": "uint64", "e": "float16", "f": "float32",
         "d": "float64", "F": "complex64", "D": "complex128", "U": "U", "S": "S", "O": "object"}
INT_RANGE = {"int8": (-2**7, 2**7 - 1), "int16": (-2**15, 2**15 - 1), "int32": (-2**31, 2**31 - 1),
             "int64": (-2**63, 2**63 - 1), "uint8": (0, 2**8 - 1), "uint16": (0, 2**16 - 1),
             "uint32": (0, 2**32 - 1), "uint64": (0, 2**64 - 1)}
# max, smallest normal, max minus 1 ulp, the cancellation magnitude
FLOAT_INFO = {
    "float16": ("0x1.ffcp+15", "0x1p-14", "0x1.ff8p+15", 2.0 ** 12),
    "float32": ("0x1.fffffep+127", "0x1p-126", "0x1.fffffcp+127", 2.0 ** 25),
    "float64": ("0x1.fffffffffffffp+1023", "0x1p-1022", "0x1.ffffffffffffep+1023", 2.0 ** 54),
}
SUBNORMALS = {"float16": ["0x1p-24", "0x1.8p-20", "-0x1p-17"],
              "float32": ["0x1p-149", "0x1.8p-140", "-0x1p-130"],
              "float64": ["0x0.0000000000001p-1022", "0x1.8p-1070", "-0x0.8p-1022"]}

# Output dtype per input dtype (COLUMNS order, "." for no loop), for each v0
# ufunc on one-element arrays of a single dtype. Probed from NumPy 2.5.1 as a
# black box (np.<ufunc>(np.array([1], dtype=D), ...)).dtype; mixed dtypes are
# promoted first.
UFUNC_TABLE = {
    "negative": ".bhilBHILefdFD..O", "positive": ".bhilBHILefdFD..O",
    "absolute": "?bhilBHILefdfd..O", "sign": ".bhilBHILefdFD..O",
    "reciprocal": "bbhilBHILefdFD..O", "logical_not": "??????????????..O",
    "isnan": "??????????????...", "isinf": "??????????????...",
    "isfinite": "??????????????...", "signbit": "????????????.....",
    "invert": "?bhilBHIL.......O", "sqrt": "eefddefddefdFD...", "cbrt": "eefddefddefd.....",
    "square": "bbhilBHILefdFD..O", "exp": "eefddefddefdFD...", "exp2": "eefddefddefdFD...",
    "expm1": "eefddefddefdFD...", "log": "eefddefddefdFD...", "log2": "eefddefddefdFD...",
    "log10": "eefddefddefdFD...", "log1p": "eefddefddefdFD...", "sin": "eefddefddefdFD...",
    "cos": "eefddefddefdFD...", "tan": "eefddefddefdFD...", "arcsin": "eefddefddefdFD...",
    "arccos": "eefddefddefdFD...", "arctan": "eefddefddefdFD...", "sinh": "eefddefddefdFD...",
    "cosh": "eefddefddefdFD...", "tanh": "eefddefddefdFD...", "arcsinh": "eefddefddefdFD...",
    "arccosh": "eefddefddefdFD...", "arctanh": "eefddefddefdFD...",
    "deg2rad": "eefddefddefd.....", "rad2deg": "eefddefddefd.....",
    "floor": "?bhilBHILefd....O", "ceil": "?bhilBHILefd....O", "trunc": "?bhilBHILefd....O",
    "rint": "eefddefddefdFD...", "spacing": "eefddefddefd.....",
    "conjugate": "bbhilBHILefdFD..O", "modf": "eefddefddefd.....", "frexp": "eefddefddefd.....",
    "add": "?bhilBHILefdFDUSO", "subtract": ".bhilBHILefdFD..O", "multiply": "?bhilBHILefdFD..O",
    "divide": "dddddddddefdFD..O", "true_divide": "dddddddddefdFD..O",
    "floor_divide": "bbhilBHILefd....O", "remainder": "bbhilBHILefd....O",
    "fmod": "bbhilBHILefd.....", "power": "bbhilBHILefdFD..O", "float_power": "ddddddddddddDD...",
    "equal": "?????????????????", "not_equal": "?????????????????", "less": "?????????????????",
    "less_equal": "?????????????????", "greater": "?????????????????",
    "greater_equal": "?????????????????", "maximum": "?bhilBHILefdFD..O",
    "minimum": "?bhilBHILefdFD..O", "fmax": "?bhilBHILefdFD..O", "fmin": "?bhilBHILefdFD..O",
    "logical_and": "????????????????O", "logical_or": "????????????????O",
    "logical_xor": "????????????????.", "bitwise_and": "?bhilBHIL.......O",
    "bitwise_or": "?bhilBHIL.......O", "bitwise_xor": "?bhilBHIL.......O",
    "left_shift": "bbhilBHIL.......O", "right_shift": "bbhilBHIL.......O",
    "gcd": ".bhilBHIL.......O", "lcm": ".bhilBHIL.......O", "arctan2": "eefddefddefd.....",
    "hypot": "eefddefddefd.....", "copysign": "eefddefddefd.....",
    "nextafter": "eefddefddefd.....", "ldexp": "eefddefddefd.....",
    "logaddexp": "eefddefddefd.....", "logaddexp2": "eefddefddefd.....",
    "heaviside": "eefddefddefd.....", "divmod": "bbhilBHILefd.....",
}
UNARY = {"negative", "positive", "absolute", "sign", "reciprocal", "logical_not", "isnan", "isinf",
         "isfinite", "signbit", "invert", "sqrt", "cbrt", "square", "exp", "exp2", "expm1", "log",
         "log2", "log10", "log1p", "sin", "cos", "tan", "arcsin", "arccos", "arctan", "sinh",
         "cosh", "tanh", "arcsinh", "arccosh", "arctanh", "deg2rad", "rad2deg", "floor", "ceil",
         "trunc", "rint", "spacing", "conjugate", "modf", "frexp"}
TWO_OUT = {"divmod", "modf", "frexp"}

# The v0 rows of design section 3.2 and the section 3.1 layout builders, by
# area: the 104 numpy functions v0 draws (the census checks each is drawn).
V0_FUNCTIONS = {
    "constructors": "array asarray asanyarray zeros ones full empty zeros_like ones_like full_like empty_like "
                    "arange linspace logspace eye identity mgrid ogrid fromiter",
    "ufunc.arith": "add subtract multiply divide true_divide floor_divide remainder fmod divmod "
                   "power float_power negative positive absolute sign reciprocal",
    "ufunc.compare": "equal not_equal less less_equal greater greater_equal maximum minimum fmax "
                     "fmin logical_and logical_or logical_xor logical_not isnan isinf isfinite signbit",
    "ufunc.bits": "bitwise_and bitwise_or bitwise_xor invert left_shift right_shift gcd lcm",
    "ufunc.float": "sqrt cbrt square exp exp2 expm1 log log2 log10 log1p sin cos tan arcsin arccos "
                   "arctan arctan2 hypot sinh cosh tanh arcsinh arccosh arctanh deg2rad rad2deg "
                   "floor ceil trunc rint copysign nextafter spacing ldexp frexp modf logaddexp "
                   "logaddexp2 heaviside conjugate",
    "builders": "asfortranarray broadcast_to moveaxis swapaxes",
}
V0_FUNCTIONS = {k: v.split() for k, v in V0_FUNCTIONS.items()}

# Catalog state on master (design section 3, "State on master"): present in
# Sagebrush but listed in catalog/python/missing.txt, and not in Sagebrush at
# all. Everything else in V0_FUNCTIONS has a catalog entry. (numpy.spacing and
# numpy.nextafter were cataloged after the design's Dec 13 count.)
UNCATALOGED = set("""asanyarray empty_like true_divide remainder float_power negative positive absolute
reciprocal equal not_equal less less_equal greater greater_equal fmin logical_or logical_xor signbit
bitwise_and bitwise_or bitwise_xor invert left_shift right_shift exp2 arcsinh arccosh arctanh
deg2rad rad2deg copysign logaddexp conjugate asfortranarray generic""".split())
ABSENT = set()  # (ldexp, frexp, modf and logaddexp2 until Sagebrush had them)
# Registry entries that can leave storage uninitialized (census rule 5).
UNINIT_SOURCES = {"empty", "empty_like"} | set(UFUNC_TABLE)

OPERATORS = {"+": "add", "-": "subtract", "*": "multiply", "/": "divide", "//": "floor_divide",
             "%": "remainder", "**": "power", "@": "matmul", "&": "bitwise_and",
             "|": "bitwise_or", "^": "bitwise_xor", "<<": "left_shift", ">>": "right_shift",
             "==": "equal", "!=": "not_equal", "<": "less", "<=": "less_equal",
             ">": "greater", ">=": "greater_equal"}
UNARY_OPERATORS = {"-x": "negative", "+x": "positive", "abs": "absolute", "~x": "invert"}
INPLACE = {s + "=": u for s, u in OPERATORS.items()
           if s not in ("==", "!=", "<", "<=", ">", ">=")}
# the ufunc an operator computes (/ is true_divide, which numpy.divide stands for)
OP_UFUNC = dict(OPERATORS, **UNARY_OPERATORS, **INPLACE)
OP_UFUNC["/"] = OP_UFUNC["/="] = "true_divide"

EXOTIC_TAGS = ["neg-stride", "broadcast", "float16", "object", "subnormal", "near-overflow",
               "int-past-2^53", "casting-unsafe", "out-partial-overlap", "exotic-3plus"]


def family(dt):
    if dt and dt[0] in "US" and dt[1:].isdigit():
        return dt[0]
    return dt


def kind(dt):
    f = family(dt)
    if f == "bool":
        return "b"
    if f in ("U", "S"):
        return f
    if f == "object":
        return "O"
    return {"i": "i", "u": "u", "f": "f", "c": "c"}[f[0]]


def isz(dt):
    f = family(dt)
    if f == "bool":
        return 1
    if f in ("U", "S", "object"):
        return 8
    digits = "".join(c for c in f if c.isdigit())
    return int(digits) // 8


def width(dt):
    return int(dt[1:]) if family(dt) in ("U", "S") else 0


def float_part(dt):
    """The float dtype of a float or complex dtype's parts."""
    if kind(dt) == "c":
        return "float32" if dt == "complex64" else "float64"
    return dt


def promote(a, b):
    """NumPy's promotion of two strong dtypes (None: no common dtype)."""
    if a is None or b is None:
        return None
    fa, fb = family(a), family(b)
    if fa == fb:
        return fa + str(max(width(a), width(b))) if fa in ("U", "S") else a
    if "object" in (fa, fb):
        return "object"
    if fa in ("U", "S") or fb in ("U", "S"):
        return None
    ka, kb = kind(a), kind(b)
    if ka == "b":
        return b
    if kb == "b":
        return a
    if ka in "iu" and kb in "iu":
        if ka == kb:
            return a if isz(a) >= isz(b) else b
        s, u = (a, b) if ka == "i" else (b, a)
        if isz(s) > isz(u):
            return s
        return "int%d" % (16 * isz(u)) if isz(u) < 8 else "float64"
    if ka in "iu" or kb in "iu":
        i, o = (a, b) if ka in "iu" else (b, a)
        need = {1: 2, 2: 4}.get(isz(i), 8)
        if kind(o) == "f":
            return "float%d" % (8 * max(isz(o), need))
        return "complex%d" % (16 * max(isz(o) // 2, need, 4))
    if ka == kb:
        return a if isz(a) >= isz(b) else b
    f, c = (a, b) if ka == "f" else (b, a)
    return "complex%d" % (16 * max(isz(c) // 2, isz(f), 4))


def weak(dt, py):
    """NEP 50: a Python scalar of type py combined with dtype dt."""
    if dt is None:
        return None
    k = kind(dt)
    if py in ("str", "bytes"):
        return dt if k == {"str": "U", "bytes": "S"}[py] else ("object" if k == "O" else None)
    if k in "US":
        return None
    if k == "O" or py in ("bool", "none"):
        return dt
    if py == "int":
        return "int64" if k == "b" else dt
    if py == "float":
        return "float64" if k in "biu" else dt
    if k in "biu":
        return "complex128"
    if k == "f":
        return "complex64" if isz(dt) <= 4 else "complex128"
    return dt


PY_DEFAULT = {"bool": "bool", "int": "int64", "float": "float64", "complex": "complex128",
              "none": "object"}


def table_lookup(name, dt):
    if dt is None:
        return None
    col = COLUMNS.index(family(dt))
    code = UFUNC_TABLE[name][col]
    if code == ".":
        return None
    out = CODES[code]
    if out in ("U", "S"):
        return dt
    return out


# ===========================================================================
# shapes and memory positions (the static layout model)
# ===========================================================================
def size(sh):
    n = 1
    for s in sh:
        n *= s
    return n


def unravel(k, sh):
    idx = []
    for s in reversed(sh):
        idx.append(k % s)
        k //= s
    return idx[::-1]


def ravel(idx, sh):
    k = 0
    for i, s in zip(idx, sh):
        k = k * s + i
    return k


def fresh_pos(sh, order="C"):
    n = size(sh)
    if order != "F" or len(sh) < 2:
        return list(range(n))
    out = []
    for k in range(n):
        idx = unravel(k, sh)
        f = 0
        for i, s in zip(reversed(idx), reversed(sh)):
            f = f * s + i
        out.append(f)
    return out


def remap(sh, items, nsh, fn):
    """items (C order over sh) viewed as nsh, where fn maps a new index to an old one."""
    return [items[ravel(fn(unravel(k, nsh)), sh)] for k in range(size(nsh))]


def broadcast(*shapes):
    nd = max([len(s) for s in shapes] + [0])
    out = []
    for a in range(nd):
        dim = 1
        for s in shapes:
            j = a - (nd - len(s))
            if j < 0:
                continue
            if s[j] != 1:
                if dim != 1 and dim != s[j]:
                    return None
                dim = s[j]
        out.append(dim)
    return out


def view_reverse(sh, items, axes):
    return remap(sh, items, sh, lambda i: [sh[a] - 1 - x if a in axes else x for a, x in enumerate(i)])


def strided_shape(sh, sl):
    return [max(0, -(-(n - start) // step)) for n, (start, step) in zip(sh, sl)]


def view_strided(sh, items, sl):
    nsh = strided_shape(sh, sl)
    return nsh, remap(sh, items, nsh, lambda i: [start + step * x for x, (start, step) in zip(i, sl)])


def view_transpose(sh, items, perm):
    nsh = [sh[p] for p in perm]

    def fn(i):
        old = [0] * len(sh)
        for a, p in enumerate(perm):
            old[p] = i[a]
        return old
    return nsh, remap(sh, items, nsh, fn)


def moveaxis_perm(nd, src, dst):
    src, dst = src % nd, dst % nd
    order = [a for a in range(nd) if a != src]
    order.insert(dst, src)
    return order


def view_broadcast(sh, items, nsh):
    off = len(nsh) - len(sh)
    return remap(sh, items, nsh, lambda i: [0 if sh[a] == 1 else i[a + off] for a in range(len(sh))])


def axis_signs(t):
    """(negative stride on an axis of length >= 2, zero stride on one)."""
    sh, pos = t["sh"], t["pos"]
    neg = zero = False
    if size(sh) == 0:
        return False, False
    for a, n in enumerate(sh):
        if n < 2:
            continue
        i1 = [0] * len(sh)
        i1[a] = 1
        d = pos[ravel(i1, sh)] - pos[0]
        neg |= d < 0
        zero |= d == 0
    return neg, zero


def contiguous(t, order):
    sh, pos = t["sh"], t["pos"]
    n = size(sh)
    if n <= 1:
        return True
    if order == "F":
        seq = [pos[ravel(list(reversed(unravel(k, list(reversed(sh))))), sh)] for k in range(n)]
    else:
        seq = pos
    return all(seq[k + 1] - seq[k] == 1 for k in range(n - 1))


# ===========================================================================
# literals: values written bit-exactly into the program
# ===========================================================================
def fhex(x):
    if x != x:
        return "nan"
    if x in (math.inf, -math.inf):
        return "inf" if x > 0 else "-inf"
    return float(x).hex()


def fval(s):
    if s in ("nan", "inf", "-inf"):
        return float(s)
    return float.fromhex(s)


def lit(t, v):
    return {"k": "lit", "t": t, "v": v}


def flit(x):
    return lit("float", fhex(x))


def clit(re_, im):
    return lit("complex", [fhex(re_), fhex(im)])


def litval(e):
    """The Python value of a literal node (None if it is not one)."""
    if not isinstance(e, dict):
        return None
    if e.get("k") == "lit":
        t, v = e["t"], e["v"]
        if t == "float":
            return fval(v)
        if t == "complex":
            return complex(fval(v[0]), fval(v[1]))
        if t == "bytes":
            return bytes.fromhex(v)
        if t == "none":
            return None
        return v
    if e.get("k") == "tuple":
        return tuple(litval(x) for x in e["v"])
    if e.get("k") == "list":
        return [litval(x) for x in e["v"]]
    if e.get("k") == "nps":
        return litval(e["v"])
    return None


def float_tags(x, fdt):
    if x != x or x in (math.inf, -math.inf) or x == 0:
        return set()
    _, tiny, prev, _ = FLOAT_INFO[fdt]
    a = abs(x)
    tags = set()
    if a < fval(tiny):
        tags.add("subnormal")
    if a >= fval(prev):
        tags.add("near-overflow")
    return tags


def lit_tags(e, dt=None):
    """Exotic tags a literal carries when written into dtype dt (Python scalars: None)."""
    if not isinstance(e, dict):
        return set()
    k = e.get("k")
    if k == "nps":
        tags = lit_tags(e["v"], e["t"])
        if e["t"] == "float16":
            tags.add("float16")
        return tags
    if k == "list":
        out = set()
        for x in e["v"]:
            out |= lit_tags(x, dt)
        return out
    if k != "lit":
        return set()
    t, v = e["t"], e["v"]
    fdt = "float64"
    if dt and kind(dt) in "fc":
        fdt = float_part(dt)
    if t == "float":
        return float_tags(fval(v), fdt)
    if t == "complex":
        return float_tags(fval(v[0]), fdt) | float_tags(fval(v[1]), fdt)
    if t == "int" and abs(v) > 2 ** 53:
        return {"int-past-2^53"}
    return set()


# ===========================================================================
# the static type model
# ===========================================================================
UNKNOWN = {"k": "?"}


def nd_type(dt, sh, own, order="C", w=True):
    return {"k": "nd", "dt": dt, "sh": list(sh), "own": own, "pos": fresh_pos(sh, order), "w": w}


def type_tags(t):
    if not isinstance(t, dict):
        return set()
    k = t.get("k")
    tags = set()
    if k == "tup":
        for x in t["items"]:
            tags |= type_tags(x)
        return tags
    if k in ("nd", "np", "list"):
        dt = t.get("dt")
        if dt == "float16":
            tags.add("float16")
        if dt == "object":
            tags.add("object")
    if k == "nd":
        neg, zero = axis_signs(t)
        if neg:
            tags.add("neg-stride")
        if zero:
            tags.add("broadcast")
    return tags


def strong_dt(t):
    """(dtype, weak Python type) of an operand type."""
    k = t.get("k")
    if k in ("nd", "np", "list"):
        return t.get("dt"), None
    if k == "py":
        return None, t["dt"]
    return None, None


def shape_of(t):
    k = t.get("k")
    if k in ("nd", "list"):
        return t["sh"]
    if k in ("np", "py"):
        return []
    return None


def list_type(e):
    """dtype and shape NumPy gives a nested list literal."""
    sh = []
    x = e
    while isinstance(x, dict) and x.get("k") == "list":
        sh.append(len(x["v"]))
        if not x["v"]:
            break
        x = x["v"][0]
    leaves = []

    def walk(y):
        if isinstance(y, dict) and y.get("k") == "list":
            for z in y["v"]:
                walk(z)
        else:
            leaves.append(y)
    walk(e)
    dt = None
    for leaf in leaves:
        if leaf.get("k") == "nps":
            d = leaf["t"]
        else:
            t = leaf["t"]
            v = leaf["v"]
            if t == "str":
                d = "U%d" % max(1, len(v))
            elif t == "bytes":
                d = "S%d" % max(1, len(v) // 2)
            elif t == "int" and not -2 ** 63 <= v < 2 ** 63:
                d = "uint64" if 0 <= v < 2 ** 64 else "object"
            else:
                d = PY_DEFAULT.get(t, "object")
        dt = d if dt is None else promote(dt, d) or "object"
    return {"k": "list", "dt": dt or "float64", "sh": sh}


class Ctx:
    """What one statement reads, writes and tags while it is inferred."""

    def __init__(self, env, sid, static=None):
        self.env = env
        self.sid = sid
        self.reads = []
        self.tags = set()
        self.outs = []
        self.ins = []
        self.undefined = False
        self.anon = 0
        self.masked = []  # (out type, where= mask or None if not fixed by the AST)
        self.fresh_mask = True  # a fresh ufunc result's where= mask (True: no mask)
        self.types = {}  # id(node) -> inferred type, for the element keys of every operand
        self.loop_dt = None  # the outermost ufunc's computation dtype (inputs, dtype=), not out='s
        self.static = static  # node -> (dtype, shape, value nodes) or None

    def own(self):
        self.anon += 1
        return "anon:%d:%d" % (self.sid, self.anon)


def kwmap(e):
    return {k: v for k, v in e.get("kw", [])}


def kwlit(e, name, default=None):
    kws = kwmap(e)
    if name not in kws:
        return default
    v = litval(kws[name])
    return default if v is None and kws[name].get("t") != "none" else v


def dt_of(node):
    if isinstance(node, dict) and node.get("k") == "dt":
        return node["d"]
    if isinstance(node, dict) and node.get("k") == "tuple":
        items = [dt_of(x) for x in node["v"]]
        return items[-1] if items else None
    return None


def infer(e, cx):
    t = _infer(e, cx)
    if cx.types is not None:
        cx.types[id(e)] = t
    return t


def _infer(e, cx):
    k = e["k"]
    if k == "var":
        n = e["n"]
        if n not in cx.reads:
            cx.reads.append(n)
        t = cx.env.get(n, UNKNOWN)
        cx.ins.append(t)
        return t
    if k == "lit":
        cx.tags |= lit_tags(e)
        return {"k": "py", "dt": e["t"]}
    if k == "nps":
        cx.tags |= lit_tags(e)
        t = {"k": "np", "dt": e["t"]}
        cx.ins.append(t)
        return t
    if k == "list":
        cx.tags |= lit_tags(e)
        t = list_type(e)
        cx.ins.append(t)
        return t
    if k == "tuple":
        return {"k": "tup", "items": [infer(x, cx) for x in e["v"]]}
    if k == "dt":
        return {"k": "dtype", "dt": e["d"]}
    if k == "build":
        t = infer_build(e, cx)
        cx.ins.append(t)
        return t
    if k == "call":
        return infer_call(e, cx)
    if k == "meth":
        return infer_meth(e, cx)
    if k == "bin":
        name = OP_UFUNC[e["op"]]
        a, b = infer(e["l"], cx), infer(e["r"], cx)
        if name == "matmul":
            return infer_matmul([a, b], cx)
        return infer_ufunc(name, [a, b], {}, cx)
    if k == "un":
        return infer_ufunc(OP_UFUNC[e["op"]], [infer(e["x"], cx)], {}, cx)
    if k == "grid":
        return UNKNOWN
    if k == "iter":
        for x in e["v"]:
            infer(x, cx)
        return {"k": "iter", "n": len(e["v"])}
    return UNKNOWN


def infer_build(e, cx):
    b = e["b"]
    if b in ("C", "0d", "scalar"):
        dt = e["dt"]
        for v in e["vals"]:
            cx.tags |= lit_tags(v, dt)
        if b == "scalar":
            return {"k": "np", "dt": dt}
        sh = e["sh"] if b == "C" else []
        return nd_type(dt, sh, cx.own())
    src = infer(e["src"], cx)
    if src.get("k") == "np" and b == "broadcast":
        src = nd_type(src["dt"], [], cx.own())
    if src.get("k") != "nd":
        return UNKNOWN
    sh, pos = src["sh"], src["pos"]
    out = dict(src)
    if b == "F":
        if contiguous(src, "F"):
            return src
        return nd_type(src["dt"], sh, cx.own(), "F")
    if b == "reversed":
        if any(a >= len(sh) for a in e["axes"]):
            return UNKNOWN
        out["pos"] = view_reverse(sh, pos, e["axes"])
    elif b == "strided":
        sl = e["sl"]
        if len(sl) > len(sh):
            return UNKNOWN
        sl = sl + [[0, 1]] * (len(sh) - len(sl))
        out["sh"], out["pos"] = view_strided(sh, pos, sl)
    elif b in ("transposed", "moveaxis", "swapaxes"):
        nd = len(sh)
        if b == "transposed":
            perm = list(range(nd))[::-1]
        else:
            a, d = e["a"], e["d"]
            if not (-nd <= a < nd and -nd <= d < nd):
                return UNKNOWN
            if b == "moveaxis":
                perm = moveaxis_perm(nd, a, d)
            else:
                perm = list(range(nd))
                perm[a % nd], perm[d % nd] = perm[d % nd], perm[a % nd]
        out["sh"], out["pos"] = view_transpose(sh, pos, perm)
    elif b == "broadcast":
        nsh = e["sh"]
        if len(nsh) < len(sh) or broadcast(sh, nsh) != list(nsh) or size(nsh) > 4096:
            return {"k": "err"}
        out["sh"], out["pos"] = list(nsh), view_broadcast(sh, pos, nsh)
        out["w"] = False
    return out


def result_order(kws, ins):
    order = kws.get("order")
    if order == "F":
        return "F"
    if order in ("K", "A", None):
        arrays = [t for t in ins if t.get("k") == "nd" and len(t["sh"]) >= 2]
        if arrays and all(contiguous(t, "F") and not contiguous(t, "C") for t in arrays):
            return "F"
    return "C"


def mask_values(node, cx):
    """(shape, flat bools) of a where= mask the AST fixes, or None. No mask is True."""
    if node is None:
        return [], [True]
    k = node.get("k")
    if k == "var":
        st = cx.static(node) if cx.static else None
        if st is None:
            return None
        vals = [litval(x) for x in st[2]]
        if any(v is None or isinstance(v, (str, bytes)) for v in vals):
            return None
        return list(st[1]), [bool(v) for v in vals]
    if k not in ("lit", "nps", "list", "tuple"):
        return None
    value = litval(node)
    shape, x = [], value
    while isinstance(x, (list, tuple)):
        shape.append(len(x))
        if not x:
            break
        x = x[0]
    flat = []

    def walk(y, depth):
        if depth == len(shape):
            flat.append(y)
        elif isinstance(y, (list, tuple)) and len(y) == shape[depth]:
            for z in y:
                walk(z, depth + 1)
        else:
            flat.append(None)
    walk(value, 0)
    if any(v is None or isinstance(v, (str, bytes)) for v in flat):
        return None
    return shape, [bool(v) for v in flat]


def mask_at(mask, sh):
    """The mask broadcast to shape sh as a flat C-order list, or None if unknown."""
    if mask is None:
        return None
    msh, flat = mask
    if broadcast(msh, sh) != list(sh):
        return None
    off = len(sh) - len(msh)
    out = []
    for k in range(size(sh)):
        idx = unravel(k, sh)
        j = 0
        for a, ms in enumerate(msh):
            j = j * ms + (idx[off + a] if ms != 1 else 0)
        out.append(flat[j] if flat else True)
    return out


def infer_ufunc(name, args, kwnodes, cx):
    """kwnodes: {name: node} for out, where, casting, order, dtype, signature."""
    kw = {}
    mask = mask_values(kwnodes.get("where"), cx)
    for key, node in kwnodes.items():
        if key == "out":
            kw["out"] = infer(node, cx)
        elif key == "where":
            kw["where"] = infer(node, cx)
        else:
            kw[key] = litval(node) if key in ("casting", "order") else node
            if key == "casting" and kw[key] == "unsafe":
                cx.tags.add("casting-unsafe")
    if any(t.get("k") in ("?", "err", "undef", "iter", "dtype", "tup") for t in args):
        return {"k": "err"}
    strong = [strong_dt(t)[0] for t in args if strong_dt(t)[0]]
    weaks = [strong_dt(t)[1] for t in args if strong_dt(t)[1]]
    if name == "ldexp":
        first, second = args[0], args[1]
        dt = strong_dt(first)[0] or PY_DEFAULT.get(strong_dt(first)[1])
        e2 = strong_dt(second)[0] or PY_DEFAULT.get(strong_dt(second)[1])
        if e2 is None or kind(e2) not in "biu":
            dt = None
    else:
        if strong:
            dt = strong[0]
            for d in strong[1:]:
                dt = promote(dt, d)
            for w in weaks:
                dt = weak(dt, w)
        else:
            dt = None
            for w in weaks:
                d = PY_DEFAULT.get(w) or ("U1" if w == "str" else "S1" if w == "bytes" else None)
                dt = d if dt is None else promote(dt, d)
    out_dt = table_lookup(name, dt)
    forced = dt_of(kw.get("dtype")) or dt_of(kw.get("signature"))
    cx.loop_dt = forced or dt
    if forced and out_dt is not None:
        out_dt = forced if kind(table_lookup(name, forced) or "object") != "b" else "bool"
    shape = broadcast(*[shape_of(t) for t in args])
    if "out" in kw:
        outs = kw["out"]["items"] if kw["out"].get("k") == "tup" else [kw["out"]]
        for o in outs:
            if o.get("k") == "nd":
                cx.outs.append(o)
                cx.masked.append((o, mask))
                for i in args:
                    if i.get("k") == "nd" and i["own"] == o["own"] and set(i["pos"]) & set(o["pos"]) \
                            and (i["sh"], i["pos"]) != (o["sh"], o["pos"]):
                        cx.tags.add("out-partial-overlap")
        if out_dt is None or shape is None:
            return {"k": "err"}
        if kw["out"].get("k") == "tup":
            return {"k": "tup", "items": outs}
        return kw["out"]
    if out_dt is None or shape is None:
        return {"k": "err"}
    if "where" in kw and not shape and not (mask and all(mask[1])):
        # A false (or unknown) mask leaves the scalar result unwritten; a True one defines it.
        cx.undefined = True
        return {"k": "undef"}
    if "where" in kw:
        cx.fresh_mask = mask
    if not shape:
        one = {"k": "np", "dt": out_dt}
    else:
        one = nd_type(out_dt, shape, cx.own(), result_order(kw, args))
    if name in TWO_OUT:
        two = dict(one)
        if two.get("k") == "nd":
            two = nd_type(out_dt if name != "frexp" else "int32", shape, cx.own(), result_order(kw, args))
        elif name == "frexp":
            two = {"k": "np", "dt": "int32"}
        return {"k": "tup", "items": [one, two]}
    return one


def infer_matmul(args, cx):
    a, b = args
    if any(t.get("k") not in ("nd", "list", "np", "py") for t in (a, b)):
        return {"k": "err"}
    da, db = (strong_dt(a)[0] or PY_DEFAULT.get(strong_dt(a)[1])), \
             (strong_dt(b)[0] or PY_DEFAULT.get(strong_dt(b)[1]))
    dt = promote(da, db)
    sa, sb = shape_of(a), shape_of(b)
    if dt is None or kind(dt) in "US" or not sa or not sb:
        return {"k": "err"}
    xa = sa if len(sa) > 1 else [1] + sa
    xb = sb if len(sb) > 1 else sb + [1]
    if xa[-1] != xb[-2]:
        return {"k": "err"}
    batch = broadcast(xa[:-2], xb[:-2])
    if batch is None:
        return {"k": "err"}
    sh = batch + ([xa[-2]] if len(sa) > 1 else []) + ([xb[-1]] if len(sb) > 1 else [])
    if not sh:
        return {"k": "np", "dt": dt}
    return nd_type(dt, sh, cx.own())


def ctor_dtype(t):
    """Default dtype of an object handed to a constructor."""
    if t.get("k") in ("nd", "np", "list"):
        return t.get("dt")
    if t.get("k") == "py":
        return PY_DEFAULT.get(t["dt"], "object")
    return None


def shape_arg(node):
    v = litval(node)
    if isinstance(v, int) and not isinstance(v, bool):
        return [v] if v >= 0 else None
    if isinstance(v, tuple) and all(isinstance(x, int) and x >= 0 for x in v):
        return list(v)
    return None


def infer_call(e, cx):
    f = e["f"]
    args = [infer(a, cx) for a in e["a"]]
    kws = kwmap(e)
    if f.startswith("np.") and f[3:] in UFUNC_TABLE:
        return infer_ufunc(f[3:], args, kws, cx)
    for key, node in kws.items():
        if key not in ("dtype",):
            infer(node, cx)
    name = f[3:] if f.startswith("np.") else f
    dt = dt_of(kws.get("dtype"))
    order = kwlit(e, "order", "K")
    if name in ("array", "asarray", "asanyarray"):
        src = args[0] if args else UNKNOWN
        copy = kwlit(e, "copy", True if name == "array" else None)
        ndmin = kwlit(e, "ndmin", 0) if name == "array" else 0
        if src.get("k") in ("?", "err", "undef", "iter", "dtype", "tup"):
            return {"k": "err"} if src.get("k") == "err" else UNKNOWN
        base = ctor_dtype(src)
        out_dt = dt or base
        sh = list(shape_of(src) or [])
        sh = [1] * max(0, (ndmin or 0) - len(sh)) + sh
        if src.get("k") == "nd" and copy is not True and out_dt == src["dt"]:
            if order in ("K", "A") or (order == "C" and contiguous(src, "C")) or \
                    (order == "F" and contiguous(src, "F")):
                # ndmin prepends length-1 axes: still a view of the same elements.
                return src if len(sh) == len(src["sh"]) else dict(src, sh=sh)
            if copy is False:
                return {"k": "err"}
        if src.get("k") == "nd" and copy is False and out_dt != src["dt"]:
            return {"k": "err"}
        lay = "F" if order == "F" or (order in ("K", "A") and src.get("k") == "nd" and len(sh) >= 2
                                       and contiguous(src, "F") and not contiguous(src, "C")) else "C"
        return nd_type(out_dt, sh, cx.own(), lay)
    if name in ("zeros", "ones", "empty", "full"):
        sh = shape_arg(e["a"][0]) if e["a"] else None
        if sh is None or size(sh) > 4096:
            return {"k": "err"}
        if name == "full":
            fill = args[1] if len(args) > 1 else kws.get("fill_value") and infer(kws["fill_value"], cx)
            base = ctor_dtype(fill) if isinstance(fill, dict) else None
        else:
            base = "float64"
        return nd_type(dt or base or "float64", sh, cx.own(), "F" if order == "F" else "C")
    if name in ("zeros_like", "ones_like", "empty_like", "full_like"):
        src = args[0] if args else UNKNOWN
        if src.get("k") not in ("nd", "np", "py", "list"):
            return {"k": "err"}
        sh = shape_arg(kws["shape"]) if "shape" in kws else list(shape_of(src) or [])
        if sh is None:
            return {"k": "err"}
        lay = "F" if order == "F" or (order in ("K", "A") and src.get("k") == "nd" and len(sh) >= 2
                                       and contiguous(src, "F") and not contiguous(src, "C")) else "C"
        return nd_type(dt or ctor_dtype(src), sh, cx.own(), lay)
    if name == "arange":
        vals = [litval(a) for a in e["a"]]
        if not vals or any(not isinstance(v, (int, float)) for v in vals):
            return UNKNOWN
        start, stop, step = (0, vals[0], 1) if len(vals) == 1 else (vals + [1])[:3]
        if step == 0:
            return {"k": "err"}
        n = max(0, math.ceil((stop - start) / step))
        base = "float64" if any(isinstance(v, float) for v in vals) else "int64"
        return nd_type(dt or base, [n], cx.own())
    if name in ("linspace", "logspace"):
        num = kwlit(e, "num", litval(e["a"][2]) if len(e["a"]) > 2 else 50)
        if not isinstance(num, int) or num < 0:
            return {"k": "err"}
        is_c = any(isinstance(litval(a), complex) for a in e["a"][:2])
        arr = nd_type(dt or ("complex128" if is_c else "float64"), [num], cx.own())
        if name == "linspace" and kwlit(e, "retstep", False):
            return {"k": "tup", "items": [arr, {"k": "np", "dt": "complex128" if is_c else "float64"}]}
        return arr
    if name in ("eye", "identity"):
        n = litval(e["a"][0]) if e["a"] else None
        m = kwlit(e, "M", n) if name == "eye" else n
        if not isinstance(n, int) or not isinstance(m, int) or n < 0 or m < 0:
            return {"k": "err"}
        return nd_type(dt or "float64", [n, m], cx.own(), "F" if order == "F" else "C")
    if name == "fromiter":
        n = args[0].get("n") if args and args[0].get("k") == "iter" else None
        count = kwlit(e, "count", -1)
        if n is None or dt is None:
            return UNKNOWN
        if isinstance(count, int) and count >= 0:
            if count > n:
                return {"k": "err"}
            n = count
        return nd_type(dt, [n], cx.own())
    if name in ("range", "iter"):
        v = [litval(a) for a in e["a"]]
        n = len(range(*v)) if name == "range" and all(isinstance(x, int) for x in v) else None
        return {"k": "iter", "n": n}
    return UNKNOWN


def infer_meth(e, cx):
    obj = infer(e["o"], cx)
    for a in e["a"]:
        infer(a, cx)
    kws = kwmap(e)
    if e["m"] == "astype":
        if kwlit(e, "casting") == "unsafe":
            cx.tags.add("casting-unsafe")
        dt = dt_of(e["a"][0]) if e["a"] else None
        if obj.get("k") == "np":
            return {"k": "np", "dt": dt or obj["dt"]}
        if obj.get("k") != "nd" or dt is None:
            return UNKNOWN
        copy = kwlit(e, "copy", True)
        if copy is False and dt == obj["dt"]:
            return obj
        order = kws.get("order") and litval(kws["order"])
        lay = "F" if order == "F" or (order in ("K", None) and contiguous(obj, "F") and not contiguous(obj, "C")
                                      and len(obj["sh"]) >= 2) else "C"
        return nd_type(dt, obj["sh"], cx.own(), lay)
    return UNKNOWN


def aliases(env, written):
    """Every live array variable sharing memory with an array in written."""
    out = []
    for name, t in env.items():
        if t.get("k") != "nd":
            continue
        for w in written:
            if t["own"] == w["own"] and set(t["pos"]) & set(w["pos"]):
                out.append(name)
                break
    return out


def _keys(t):
    return ["%s#%d" % (t["own"], p) for p in t["pos"]]


def element_sets(stmt, t, cx):
    """The statement's result elements and the buffer elements it writes.

    elems: {"" or "items[i]": element keys} of the result. wrote: the elements
    the operation certainly computes (where= mask True). touched: every element
    it may write (a mask the AST does not fix counts as all True).
    """
    elems = {}
    if isinstance(t, dict) and t.get("k") == "nd":
        elems[""] = _keys(t)
    elif isinstance(t, dict) and t.get("k") == "tup":
        for i, x in enumerate(t["items"]):
            if isinstance(x, dict) and x.get("k") == "nd":
                elems["items[%d]" % i] = _keys(x)
    wrote, touched = [], []
    if stmt["node"]["s"] == "aug":
        for o in cx.outs:
            wrote += _keys(o)
            touched += _keys(o)
        return elems, wrote, touched
    for o, mask in cx.masked:
        flags = mask_at(mask, o["sh"])
        keys = _keys(o)
        if flags is None:
            touched += keys  # an unknown mask may write any element, and certainly writes none
        else:
            wrote += [k for k, f in zip(keys, flags) if f]
            touched += [k for k, f in zip(keys, flags) if f]
    fresh = "anon:%d:" % stmt["id"]
    for x in ([t] if t.get("k") == "nd" else t.get("items", []) if t.get("k") == "tup" else []):
        if isinstance(x, dict) and x.get("k") == "nd" and x["own"].startswith(fresh) \
                and not any(x is o for o, _ in cx.masked):
            keys = _keys(x)
            if cx.fresh_mask is True:
                wrote += keys
            else:
                flags = mask_at(cx.fresh_mask, x["sh"])
                wrote += [k for k, f in zip(keys, flags or []) if f]
            touched += keys
    return elems, wrote, touched


def analyze_stmt(stmt, env, made, static=None):
    """Infer one statement against env: its type, deps, writes and tags."""
    cx = Ctx(env, stmt["id"], static)
    node = stmt["node"]
    if node["s"] == "assign":
        t = infer(node["e"], cx)
    else:
        target = {"k": "var", "n": node["t"]}
        name = OP_UFUNC[node["op"]]
        tt = infer(target, cx)
        rhs = infer(node["e"], cx)
        cx.outs.append(tt) if tt.get("k") == "nd" else None
        if tt.get("k") == "nd":
            sub = Ctx(env, stmt["id"])
            if name == "matmul":
                infer_matmul([tt, rhs], sub)
            else:
                infer_ufunc(name, [tt, rhs], {"out": target}, sub)
            cx.tags |= sub.tags
        t = None
    tags = set(cx.tags)
    for x in cx.ins:
        tags |= type_tags(x)
    tags |= type_tags(t)
    for o in cx.outs:
        tags |= type_tags(o)
    if len(tags) >= 3:
        tags.add("exotic-3plus")
    deps = sorted({made[n] for n in cx.reads if n in made})
    writes = aliases(env, [o for o in cx.outs if o.get("k") == "nd"])
    elems, wrote, touched = element_sets(stmt, t or {}, cx)
    fresh = "anon:%d:" % stmt["id"]
    views = {}

    def view(x, path):
        y = cx.types.get(id(x))
        if isinstance(y, dict) and y.get("k") == "nd" and not y["own"].startswith(fresh):
            views["/".join(map(str, path))] = [_keys(y), list(y["sh"])]
    _walk(node, view)
    base = None
    if stmt["op"] in ("**", "**="):
        base = env.get(node["t"], UNKNOWN) if node["s"] == "aug" else \
            infer(node["e"]["l"], Ctx(env, stmt["id"], static))
    return {"type": t, "deps": deps, "writes": sorted(writes, key=_vkey), "tags": sorted(tags),
            "reads": sorted(cx.reads, key=_vkey), "undefined": cx.undefined,
            "elems": elems, "wrote": wrote, "touched": touched, "base": base, "loop_dt": cx.loop_dt,
            "views": views}


def _vkey(name):
    return (int(name[1:]) if name[1:].isdigit() else 10 ** 9, name)


def analyze(ast):
    """Replay the AST through the type model: {sid: info}."""
    env, made, infos = {}, {}, {}
    for i, st in enumerate(ast["stmts"]):
        info = analyze_stmt(st, env, made, lambda n, i=i: _static(ast, i, n))
        infos[st["id"]] = info
        if st["target"]:
            env[st["target"]] = info["type"] or UNKNOWN
            made[st["target"]] = st["id"]
    return infos


# ===========================================================================
# the generator
# ===========================================================================
class Gen:
    def __init__(self, seed, index):
        self.rng = random.Random("npfuzz-v0:%d:%d" % (seed, index))
        self.ast = {"version": 1, "id": "%d-%d" % (seed, index), "seed": seed, "index": index,
                    "stmts": [], "final": []}
        self.env = {}
        self.made = {}
        lo, hi = WEIGHTS["stmts"]
        self.limit = self.rng.randint(lo, hi)
        self.near = None  # dtype of the current statement's first array operand

    # random helpers
    def pct(self, p):
        return self.rng.random() * 100 < p

    def pick(self, table):
        keys = list(table)
        return self.rng.choices(keys, weights=[table[k] for k in keys])[0]

    def choice(self, seq):
        return seq[self.rng.randrange(len(seq))]

    def room(self):
        return WEIGHTS["stmts"][1] - len(self.ast["stmts"])

    # statements
    def emit(self, op, node, target=True):
        if "s" not in node:
            node = {"s": "assign", "e": node}
        sid = len(self.ast["stmts"])
        stmt = {"id": sid, "op": op, "target": "v%d" % sid if target else None, "node": node}
        info = analyze_stmt(stmt, self.env, self.made, lambda n: _static(self.ast, sid, n))
        stmt.update(deps=info["deps"], writes=info["writes"], tags=info["tags"])
        self.ast["stmts"].append(stmt)
        if target:
            self.env[stmt["target"]] = info["type"] or UNKNOWN
            self.made[stmt["target"]] = sid
        return stmt["target"]

    def run(self):
        areas = WEIGHTS["area"]
        while len(self.ast["stmts"]) < self.limit:
            area = self.pick(areas)
            entries = [e for e in REGISTRY if e["area"] == area]
            entry = self.rng.choices(entries, weights=[e["weight"] for e in entries])[0]
            self.near = None
            node = entry["draw"](self, entry)
            if node is not None:
                self.emit(entry["name"], node, target=node.get("s") != "aug")
        self.ast["final"] = [v for v, t in self.env.items() if t.get("k") != "undef"]
        return self.ast

    # environment queries
    def values(self, pred):
        return [v for v, t in self.env.items() if pred(t)]

    def arrays(self, pred=lambda t: True):
        return self.values(lambda t: t.get("k") == "nd" and pred(t))

    def want(self, pred, make):
        cands = self.arrays(pred)
        if cands and (self.room() < 2 or self.pct(WEIGHTS["reuse"])):
            return self.choice(cands)
        if self.room() >= 2:
            v = make()
            if v is not None:
                return v
        return self.choice(cands) if cands else None

    # dtypes, shapes, values
    def dtype(self, allow=None):
        table = WEIGHTS["dtype"]
        if allow is not None:
            table = {k: w for k, w in table.items() if k in allow} or table
        return self.pick(table)

    def axis(self):
        return int(self.pick(WEIGHTS["axis"]))

    def len1(self):
        c = self.pick(WEIGHTS["len1"])
        if c == "simd":
            return self.choice([17, 33])
        if c == "pairwise":
            return self.choice([127, 128, 129])
        if c == "pairwise2":
            return self.choice([255, 256, 257])
        return int(self.pick(WEIGHTS["len_small"]))

    def shape(self, ndim=None):
        nd = int(self.pick(WEIGHTS["ndim"])) if ndim is None else ndim
        if nd == 0:
            return []
        if nd == 1:
            return [self.len1()]
        if nd == 2 and self.pct(WEIGHTS["len2_long"]):
            return self.choice([[2, 129], [129, 2]])
        return [self.axis() for _ in range(nd)]

    def compatible(self, sh):
        """A shape that broadcasts against sh (sometimes one that does not)."""
        mode = self.pick(WEIGHTS["bshape"])
        if mode == "same" or sh is None:
            return list(sh or [])
        if mode == "suffix":
            return list(sh[self.rng.randrange(len(sh) + 1):]) if sh else []
        if mode == "ones":
            return [1 if self.pct(50) else n for n in sh]
        if mode == "scalar":
            return []
        return self.shape()

    def int_value(self, dt, exotic):
        lo, hi = INT_RANGE[dt]
        if exotic:
            pool = [lo, hi, lo + 1, hi - 1]
            if dt == "int64":
                pool += [2 ** 53 + 1, -(2 ** 53 + 1), 2 ** 62 + 3, -(2 ** 60 + 7)]
            if dt == "uint64":
                pool += [2 ** 53 + 1, 2 ** 63, 2 ** 63 + 5]
            return self.choice(pool)
        pool = [v for v in (0, 1, -1, 2, 3, -3, 5, 7, 10, -10, 42, 100, -100, 127) if lo <= v <= hi]
        return self.choice(pool)

    def float_value(self, fdt, exotic):
        if exotic:
            mx, tiny, prev, _ = FLOAT_INFO[fdt]
            pool = ["nan", "inf", "-inf", "-0x0.0p+0", "0x0.0p+0", mx, "-" + mx, tiny, "-" + tiny, prev,
                    "-" + prev] + SUBNORMALS[fdt]
            return fval(self.choice(pool))
        return self.choice([0.0, 1.0, -1.0, 0.5, 2.0, -2.5, 0.25, 3.0, 0.1, -0.75, 10.0, 1.5,
                            100.0, 0.3, -4.0, 7.0])

    def value(self, dt, exotic=False):
        k = kind(dt)
        if k == "b":
            return lit("bool", self.pct(50))
        if k in "iu":
            return lit("int", self.int_value(dt, exotic))
        if k == "f":
            return flit(self.float_value(dt, exotic))
        if k == "c":
            p = float_part(dt)
            return clit(self.float_value(p, exotic and self.pct(70)),
                        self.float_value(p, exotic and self.pct(70)))
        if k == "U":
            return lit("str", self.choice(["", "a", "ab", "abc", "xyz", "Hé", "\U0001d538",
                                           "a\U0001d538b", " a ", "NaN", "zz"]))
        if k == "S":
            return lit("bytes", self.choice([b"", b"a", b"ab", b"xyz", b"a\x00", b"\x00", b"\xff",
                                             b"ab\x00\x00", b"q"]).hex())
        return self.object_value(exotic)

    def object_value(self, exotic=False):
        c = self.rng.randrange(10)
        if c == 0:
            return lit("int", self.choice([3, -7, 2 ** 70, 2 ** 53 + 1] if exotic else [0, 1, 3, -7]))
        if c in (1, 2):
            return flit(self.float_value("float64", exotic))
        if c == 3:
            return clit(self.float_value("float64", exotic), self.float_value("float64", False))
        if c == 4:
            return lit("bool", self.pct(50))
        if c == 5:
            return lit("none", None)
        if c == 6:
            return lit("str", self.choice(["a", "xy", ""]))
        if c == 7:
            return {"k": "nps", "t": "float32", "v": flit(self.float_value("float32", exotic))}
        if c == 8:
            return {"k": "nps", "t": "int8", "v": lit("int", self.int_value("int8", exotic))}
        return lit("int", self.int_value("int64", exotic))

    def values_for(self, dt, n):
        fam = family(dt)
        if kind(dt) in "fc" and n >= 65 and self.pct(WEIGHTS["cancellation"]):
            big = FLOAT_INFO[float_part(dt)][3]
            vals = [0.0] * n
            split = 1 << (n - 1).bit_length() - 1
            p, q = self.rng.randrange(split), self.rng.randrange(split, n)
            vals[p], vals[q] = big, -big
            others = [i for i in range(n) if i not in (p, q)]
            vals[self.choice(others)] = self.choice([1.0, 0.5, 3.0])
            if kind(dt) == "c":
                return [clit(v, 0.0) for v in vals]
            return [flit(v) for v in vals]
        exotic = self.pct(WEIGHTS["exotic_array"])
        vals = [self.value(dt, exotic and self.pct(WEIGHTS["exotic_value"])) for _ in range(n)]
        if fam == "object" and n >= 2 and self.pct(WEIGHTS["object_list"]):
            vals[self.rng.randrange(n)] = {"k": "list", "v": [lit("int", 1), lit("int", 2)]}
        return vals

    def text_dtype(self, fam, vals):
        longest = max([len(v["v"]) // (2 if fam == "S" else 1) for v in vals] + [1])
        return "%s%d" % (fam, longest + self.choice([0, 0, 1, 3]))

    def builder(self, dt=None, sh=None):
        """A build.C (or build.0d) node of dtype dt and shape sh."""
        dt = dt or self.dtype()
        sh = self.shape() if sh is None else list(sh)
        n = size(sh) if sh else 1
        if dt in ("str", "bytes"):
            fam = {"str": "U", "bytes": "S"}[dt]
            vals = self.values_for(fam + "1", n)
            dt = self.text_dtype(fam, vals)
        else:
            vals = self.values_for(dt, n)
        if not sh:
            return {"k": "build", "b": "0d", "dt": dt, "vals": vals[:1]}
        return {"k": "build", "b": "C", "dt": dt, "sh": sh, "vals": vals}

    def new_array(self, dt=None, sh=None):
        node = self.builder(dt, sh)
        op = "build.C" if node["b"] == "C" else "build.0d"
        return self.emit(op, node)

    def py_scalar(self, near=None):
        """A Python scalar operand (a NEP 50 weak scalar), usually of near's kind."""
        k = kind(near) if near else "?"
        mix = {"b": {"bool": 60, "int": 40}, "i": {"int": 75, "float": 15, "bool": 5, "complex": 5},
               "u": {"int": 75, "float": 15, "bool": 5, "complex": 5},
               "f": {"float": 75, "int": 20, "complex": 5}, "c": {"complex": 60, "float": 30, "int": 10}}
        t = self.pick(mix.get(k, {"int": 40, "float": 40, "complex": 10, "bool": 10}))
        if t == "bool":
            return lit("bool", self.pct(50))
        if t == "int":
            if self.pct(10):
                return lit("int", self.choice([2 ** 53 + 1, -2 ** 63, 2 ** 64 - 1, 2 ** 70, 300]))
            return lit("int", self.choice([0, 1, -1, 2, 3, 5, -4, 7]))
        if t == "complex":
            return clit(self.float_value("float64", self.pct(15)), self.float_value("float64", self.pct(15)))
        return flit(self.float_value("float64", self.pct(20)))

    def np_scalar(self, near=None):
        dt = near if near in NUMERIC and self.pct(60) else self.dtype(NUMERIC)
        return {"k": "nps", "t": dt, "v": self.value(dt, self.pct(15))}

    def list_operand(self, sh, dt=None):
        sh = [min(n, 4) for n in (sh or [self.axis()])][:2] if sh is not None else [3]
        dt = dt if dt in NUMERIC else self.choice(["int64", "float64", "bool", "complex128"])
        vals = [self.value(dt, self.pct(10)) for _ in range(size(sh))]

        def nest(items, dims):
            if len(dims) <= 1:
                return {"k": "list", "v": items}
            step = size(dims[1:])
            return {"k": "list", "v": [nest(items[i * step:(i + 1) * step], dims[1:]) for i in range(dims[0])]}
        return nest(vals, sh) if sh else vals[0]

    def fits(self, name, dt):
        if name == "matmul":
            return kind(dt) not in "US"
        return table_lookup(name, dt) is not None

    def operand(self, name, ref, first=False):
        """An operand for ufunc or operator name; ref is the first operand's shape."""
        mode = self.pick(WEIGHTS["first_operand" if first else "operand"])
        if mode == "pyscalar":
            return self.py_scalar(self.near)
        if mode == "npscalar":
            return self.np_scalar()
        want_sh = None if first else self.compatible(ref)
        if mode == "list":
            return self.list_operand(want_sh if want_sh is not None else [3])
        fit = self.pct(WEIGHTS["fit"])
        allowed = [d for d in WEIGHTS["dtype"] if
                   self.fits(name, {"str": "U1", "bytes": "S1"}.get(d, d))] if fit else None

        def pred(t):
            if fit and not self.fits(name, t["dt"]):
                return False
            if first or ref is None:
                return True
            return broadcast(ref, t["sh"]) is not None and len(t["sh"]) <= len(ref)

        v = self.want(pred, lambda: self.new_array(self.dtype(allowed or None), want_sh))
        if v is None:
            return self.py_scalar(self.near)
        if first:
            self.near = self.env[v]["dt"]
        return {"k": "var", "n": v}

    def is_view(self, v):
        """Whether variable v is a view of storage another statement created."""
        return not self.env[v]["own"].startswith("anon:%d:" % self.made[v])

    def peek(self, e):
        """Predicted type of an expression, without side effects."""
        return infer(json.loads(json.dumps(e)), Ctx(self.env, -1))


# --- drawers ----------------------------------------------------------------
def draw_build(g, entry):
    b = entry["name"].split(".", 1)[1]
    if b == "C":
        node = g.builder(sh=g.shape(g.choice([1, 1, 2, 2, 3])))
        return node if node["b"] == "C" else None
    if b == "0d":
        return g.builder(sh=[])
    if b == "scalar":
        dt = g.dtype(NUMERIC)
        return {"k": "build", "b": "scalar", "dt": dt, "vals": [g.value(dt, g.pct(20))]}
    need = {"F": 2, "transposed": 1, "moveaxis": 2, "swapaxes": 2, "reversed": 1, "strided": 1,
            "broadcast": 0}[b]
    src = g.want(lambda t: len(t["sh"]) >= need,
                 lambda: g.new_array(sh=g.shape(max(need, g.choice([1, 2, 2, 3])))))
    if src is None:
        return None
    t = g.env[src]
    sh, nd = t["sh"], len(t["sh"])
    node = {"k": "build", "b": b, "src": {"k": "var", "n": src}}
    if nd < need:
        return None
    if b == "reversed":
        axes = [a for a in range(nd) if g.pct(60)] or [g.rng.randrange(nd)]
        node["axes"] = axes
    elif b == "strided":
        sl = [[g.choice([0, 0, 1]), g.choice([1, 2, 2, 3])] for _ in range(nd)]
        if all(s == [0, 1] for s in sl):
            sl[g.rng.randrange(nd)] = [0, 2]
        node["sl"] = sl
    elif b in ("moveaxis", "swapaxes"):
        node["a"] = g.rng.randrange(-nd, nd)
        node["d"] = g.rng.randrange(-nd, nd)
    elif b == "broadcast":
        lead = [g.choice([1, 2, 3]) for _ in range(g.choice([0, 1, 1, 2]))]
        body = [g.choice([2, 3]) if n == 1 and g.pct(70) else n for n in sh]
        target = lead + body
        if g.pct(5):
            target = [n + 1 for n in target] or [2]
        if target == sh:
            target = [2] + sh
        if size(target) > 1024:
            target = [2] + sh
        node["sh"] = target
    return node


def dt_node(g, dt, s=None):
    return {"k": "dt", "d": dt, "s": g.pct(25) if s is None else s}


def draw_dtype_name(g, allow=None):
    d = g.dtype(allow)
    if d == "str":
        return "U%d" % g.choice([1, 2, 4])
    if d == "bytes":
        return "S%d" % g.choice([1, 2, 4])
    return d


def shape_node(g, sh):
    if len(sh) == 1 and g.pct(40):
        return lit("int", sh[0])
    return {"k": "tuple", "v": [lit("int", n) for n in sh]}


def any_value(g):
    vals = g.values(lambda t: t.get("k") in ("nd", "np"))
    if vals and g.pct(WEIGHTS["reuse"]):
        return {"k": "var", "n": g.choice(vals)}
    if g.room() >= 2 and g.pct(70):
        return {"k": "var", "n": g.new_array()}
    return g.py_scalar()


def draw_ctor(g, entry):
    name = entry["name"]
    kw = []
    if name in ("array", "asarray", "asanyarray"):
        c = g.rng.randrange(100)
        if c < 55:
            src = any_value(g)
        elif c < 88:
            sh = g.shape(g.choice([0, 1, 1, 2]))
            src = g.list_operand([min(n, 5) for n in sh][:2] or [], g.choice(["int64", "float64", "bool",
                                                                               "complex128"]))
            if g.pct(10):
                src = {"k": "list", "v": [lit("str", "ab"), lit("str", "c")]}
        else:
            src = g.py_scalar() if g.pct(70) else g.np_scalar()
        if g.pct(30):
            kw.append(["dtype", dt_node(g, draw_dtype_name(g))])
        if g.pct(20):
            kw.append(["order", lit("str", g.pick(WEIGHTS["order"]))])
        if g.pct(25):
            kw.append(["copy", g.choice([lit("bool", True), lit("bool", False), lit("none", None)])])
        if name == "array" and g.pct(15):
            kw.append(["ndmin", lit("int", g.choice([0, 1, 2, 3]))])
        return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": [src], "kw": kw}}
    if name in ("zeros", "ones", "empty", "full"):
        sh = g.shape()
        args = [shape_node(g, sh)]
        if name == "full":
            args.append(g.py_scalar() if g.pct(75) else g.np_scalar())
        if g.pct(60 if name != "full" else 40):
            kw.append(["dtype", dt_node(g, draw_dtype_name(g))])
        if g.pct(20):
            kw.append(["order", lit("str", g.choice(["C", "F"]))])
        return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": args, "kw": kw}}
    if name.endswith("_like"):
        src = any_value(g)
        args = [src]
        if name == "full_like":
            args.append(g.py_scalar() if g.pct(75) else g.np_scalar())
        if g.pct(35):
            kw.append(["dtype", dt_node(g, draw_dtype_name(g))])
        if g.pct(20):
            kw.append(["order", lit("str", g.pick(WEIGHTS["order"]))])
        if g.pct(10):
            kw.append(["shape", shape_node(g, g.shape())])
        return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": args, "kw": kw}}
    if name == "arange":
        c = g.rng.randrange(5)
        if c == 0:
            args = [lit("int", g.choice([0, 1, 5, 9, 17, 129]))]
        elif c == 1:
            a, b = g.choice([-3, 0, 2]), g.choice([-5, 0, 4, 10, 130])
            args = [lit("int", a), lit("int", b)]
        elif c == 2:
            a, b, s = g.choice([(0, 10, 3), (10, 0, -2), (5, 5, 1), (5, 0, 1), (-4, 4, 1), (7, -7, -3)])
            args = [lit("int", a), lit("int", b), lit("int", s)]
        else:
            a, b, s = g.choice([(0.0, 1.0, 0.25), (1.0, 0.0, -0.25), (0.0, 1.0, 0.1), (-1.5, 2.5, 0.5),
                                (0.0, 3.0, 1.0), (2.0, 2.0, 0.5), (0.0, -1.0, 0.1)])
            args = [flit(a), flit(b), flit(s)]
        if g.pct(20):
            kw.append(["dtype", dt_node(g, g.dtype(NUMERIC))])
        return {"s": "assign", "e": {"k": "call", "f": "np.arange", "a": args, "kw": kw}}
    if name in ("linspace", "logspace"):
        if g.pct(8) and name == "linspace":
            args = [clit(0.0, 1.0), clit(2.0, -1.0)]
        else:
            args = [flit(g.choice([0.0, -1.0, 1.0, 2.5, -3.0, 0.1])), flit(g.choice([1.0, 5.0, -2.0, 10.0, 0.0]))]
        if g.pct(70):
            kw.append(["num", lit("int", g.choice([0, 1, 2, 5, 7, 9, 50, 129]))])
        if g.pct(25):
            kw.append(["endpoint", lit("bool", g.pct(50))])
        if name == "linspace" and g.pct(25):
            kw.append(["retstep", lit("bool", True)])
        if name == "logspace" and g.pct(20):
            kw.append(["base", flit(g.choice([2.0, 10.0, 0.5, -2.0]))])
        if g.pct(15):
            kw.append(["dtype", dt_node(g, g.dtype(NUMERIC))])
        return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": args, "kw": kw}}
    if name in ("eye", "identity"):
        args = [lit("int", g.choice([0, 1, 2, 3, 4, 5]))]
        if name == "eye":
            if g.pct(30):
                kw.append(["M", lit("int", g.choice([0, 1, 3, 5]))])
            if g.pct(30):
                kw.append(["k", lit("int", g.choice([-2, -1, 1, 2, 7]))])
            if g.pct(15):
                kw.append(["order", lit("str", g.choice(["C", "F"]))])
        if g.pct(40):
            kw.append(["dtype", dt_node(g, g.dtype(NUMERIC))])
        return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": args, "kw": kw}}
    if name in ("mgrid", "ogrid"):
        pool = [[0, 3, None], [-1, 1, {"k": "lit", "t": "imag", "v": 5}], [0, 4, 2], [1, 0, -1],
                [0, 1, 0.25], [2, 5, None]]
        idx = []
        for _ in range(g.choice([1, 2, 2])):
            a, b, c = g.choice(pool)
            idx.append({"k": "sl", "a": lit("int", a), "b": lit("int", b),
                        "c": c if isinstance(c, dict) else (None if c is None else
                                                             (flit(c) if isinstance(c, float) else lit("int", c)))})
        return {"s": "assign", "e": {"k": "grid", "f": name, "i": idx}}
    if name == "fromiter":
        dt = g.dtype(NUMERIC)
        if g.pct(35):
            it = {"k": "call", "f": "range", "a": [lit("int", g.choice([0, 3, 6, 9]))], "kw": []}
        else:
            src_dt = dt if g.pct(70) else g.dtype(NUMERIC)
            it = {"k": "iter", "v": [g.value(src_dt, g.pct(15)) for _ in range(g.choice([0, 1, 3, 5]))]}
        kw.append(["dtype", dt_node(g, dt)])
        if g.pct(25):
            kw.append(["count", lit("int", g.choice([-1, 0, 2, 3]))])
        return {"s": "assign", "e": {"k": "call", "f": "np.fromiter", "a": [it], "kw": kw}}
    if name == "astype":
        vals = g.values(lambda t: t.get("k") == "nd" or (t.get("k") == "np" and g.pct(15)))
        src = g.choice(vals) if vals and g.pct(WEIGHTS["reuse"]) else (g.new_array() if g.room() >= 2 else None)
        if src is None:
            return None
        if g.pct(35):
            kw.append(["casting", lit("str", g.pick(WEIGHTS["casting"]))])
        if g.pct(25):
            kw.append(["copy", lit("bool", g.pct(50))])
        same = g.env[src].get("dt") if g.pct(15) else None
        dt = same or draw_dtype_name(g)
        return {"s": "assign", "e": {"k": "meth", "o": {"k": "var", "n": src}, "m": "astype",
                                      "a": [dt_node(g, dt)], "kw": kw}}
    raise AssertionError(name)


def draw_mask(g, rsh):
    mode = g.pick(WEIGHTS["mask"])
    if rsh is None:
        rsh = []
    if mode == "scalar" or (not rsh and mode != "array"):
        return lit("bool", g.pct(50))
    if mode == "array":
        v = g.want(lambda t: t["dt"] == "bool" and broadcast(rsh, t["sh"]) == list(rsh),
                   lambda: g.new_array("bool", rsh))
        if v is not None:
            return {"k": "var", "n": v}
    sh = rsh[-1:] if mode == "lastaxis" else rsh
    if size(sh) > 300:
        sh = rsh[-1:]
    vals = [lit("bool", g.pct(50)) for _ in range(size(sh))]

    def nest(items, dims):
        if len(dims) <= 1:
            return {"k": "list", "v": items}
        step = size(dims[1:])
        return {"k": "list", "v": [nest(items[i * step:(i + 1) * step], dims[1:]) for i in range(dims[0])]}
    return nest(vals, sh)


def fresh_out(g, sh, dt):
    return {"k": "call", "f": "np.zeros", "a": [{"k": "tuple", "v": [lit("int", n) for n in sh]}],
            "kw": [["dtype", dt_node(g, dt, False)]]}


def draw_out(g, name, args, r):
    """An out= argument for a call whose predicted result type is r."""
    items = r["items"] if r.get("k") == "tup" else [r]
    res = items[0]
    sh = res.get("sh") if res.get("k") == "nd" else ([] if res.get("k") == "np" else None)
    dt = res.get("dt") if res.get("k") in ("nd", "np") else None
    if sh is None or dt is None:
        sh, dt = [g.axis()], "float64"
    mode = g.pick(WEIGHTS["out"])
    inputs = [a["n"] for a in args if a.get("k") == "var" and g.env[a["n"]].get("k") == "nd"]

    def one(mode):
        if mode == "input":
            cands = [v for v in inputs if g.env[v]["sh"] == sh]
            if cands:
                return {"k": "var", "n": g.choice(cands)}
            mode = "existing"
        loose = g.pct(25)
        if mode == "existing":
            ins = [g.env[v] for v in inputs]
            v = g.want(lambda t: t["sh"] == sh and t["w"] and (t["dt"] == dt or loose) and
                       not any(i["own"] == t["own"] for i in ins),
                       lambda: g.new_array(dt, sh))
            return {"k": "var", "n": v} if v else fresh_out(g, sh, dt)
        if mode == "view":
            # half the time a view of an input (out= then partly overlaps it), else any view
            own = [v for v in inputs if g.env[v]["sh"] == sh and g.env[v]["w"] and sh and size(sh) > 1]
            if own and g.pct(50) and g.room() >= 2:
                src = g.choice(own)
                return {"k": "var", "n": g.emit("build.reversed", {"k": "build", "b": "reversed",
                                                                   "src": {"k": "var", "n": src}, "axes": [0]})}
            cands = [v for v in g.arrays(lambda t: t["sh"] == sh and t["w"] and (t["dt"] == dt or loose))
                     if g.is_view(v)]
            if cands and g.pct(WEIGHTS["reuse"]):
                return {"k": "var", "n": g.choice(cands)}
            if g.room() >= 3 and sh:
                base = g.new_array(dt, sh)
                view = g.emit("build.reversed", {"k": "build", "b": "reversed", "src": {"k": "var", "n": base},
                                                  "axes": [0]})
                return {"k": "var", "n": view}
            return fresh_out(g, sh, dt)
        if mode == "wrong_shape":
            return fresh_out(g, (sh or []) + [g.choice([2, 3])] if g.pct(50) else [g.choice([0, 7])], dt)
        if mode == "wrong_dtype":
            bad = {"f": "int64", "c": "float64", "i": "bool", "u": "bool", "b": "U1"}.get(kind(dt), "float64")
            return fresh_out(g, sh, bad)
        return fresh_out(g, sh, dt)

    if name in TWO_OUT:
        second = items[1] if len(items) > 1 else res
        o1 = one(mode)
        o2 = fresh_out(g, sh, second.get("dt") or dt) if g.pct(60) else one(g.pick(WEIGHTS["out"]))
        return {"k": "tuple", "v": [o1, o2]}
    return one(mode)


COMPARISONS = {"equal", "not_equal", "less", "less_equal", "greater", "greater_equal"}


def oracle_crash(g, name, args):
    """Whether this call hits an upstream NumPy bug, so there is nothing to compare.

    Upstream NumPy bug, avoided by the generator: comparison ufuncs with an
    integer or bool array, an out-of-range Python int and a where= mask other
    than the scalar True.
    """
    if name not in COMPARISONS:
        return False
    ints = [litval(a) for a in args if a.get("k") == "lit" and a["t"] == "int"]
    if not ints:
        return False
    for a in args:
        dt = strong_dt(g.peek(a))[0]
        if dt and kind(dt) in "biu":
            lo, hi = INT_RANGE["int64" if kind(dt) == "b" else dt]
            if any(not lo <= v <= hi for v in ints):
                return True
    return False


def ufunc_kws(g, name, args):
    call = {"k": "call", "f": "np." + name, "a": args, "kw": []}
    r = g.peek(call)
    kw = []
    W = WEIGHTS["kw"]
    if g.pct(W["out"]):
        kw.append(["out", draw_out(g, name, args, r)])
    if g.pct(W["where"]) and not oracle_crash(g, name, args):
        items = r["items"] if r.get("k") == "tup" else [r]
        rsh = items[0].get("sh") if items[0].get("k") == "nd" else []
        kw.append(["where", draw_mask(g, rsh)])
    if g.pct(W["casting"]):
        kw.append(["casting", lit("str", g.pick(WEIGHTS["casting"]))])
    if g.pct(W["order"]):
        kw.append(["order", lit("str", g.pick(WEIGHTS["order"]))])
    if g.pct(W["dtype"]):
        kw.append(["dtype", dt_node(g, g.dtype(NUMERIC))])
    elif g.pct(W["signature"]):
        d = g.dtype(["float64", "float32", "int64", "complex128", "bool"])
        nin = 1 if name in UNARY else 2
        nout = 2 if name in TWO_OUT else 1
        kw.append(["signature", {"k": "tuple", "v": [lit("none", None)] * nin + [dt_node(g, d, False)] * nout}])
    return kw


def draw_ufunc(g, entry):
    name = entry["name"]
    first = g.operand(name, None, first=True)
    args = [first]
    if name not in UNARY:
        ref = shape_of(g.peek(first))
        if name in ("ldexp", "left_shift", "right_shift") and g.pct(60):
            if g.pct(50):
                args.append(lit("int", g.choice([0, 1, 2, 3, 7, 63, 64])))
            else:
                v = g.want(lambda t: kind(t["dt"]) in "iu" and (ref is None or broadcast(ref, t["sh"]) is not None),
                           lambda: g.new_array(g.choice(["int8", "int32", "int64", "uint8"]), g.compatible(ref)))
                args.append({"k": "var", "n": v} if v else lit("int", 2))
        else:
            args.append(g.operand(name, ref))
    kws = ufunc_kws(g, name, args)
    return {"s": "assign", "e": {"k": "call", "f": "np." + name, "a": args, "kw": kws}}


def draw_operator(g, entry):
    sym = entry["name"]
    ufunc = OP_UFUNC[sym]
    if sym in UNARY_OPERATORS:
        x = g.operand(ufunc, None, first=True)
        return {"s": "assign", "e": {"k": "un", "op": sym, "x": x}}
    if sym == "@=":
        loose = g.pct(8)
        v = g.want(lambda t: t["w"] and 1 <= len(t["sh"]) <= 3 and g.fits("matmul", t["dt"]),
                   lambda: g.new_array(g.dtype(["int64", "float64", "float32", "complex128", "int8"]),
                                       g.shape(g.choice([1, 2, 2]))))
        if v is None:
            return None
        t = g.env[v]
        k = t["sh"][-1]
        dt = g.dtype(["int64", "float64", "complex128", "bool"]) if loose else t["dt"]
        b = g.want(lambda u: u["sh"] == [k, k] and u["dt"] == dt, lambda: g.new_array(dt, [k, k]))
        if b is None:
            return None
        return {"s": "aug", "t": v, "op": sym, "e": {"k": "var", "n": b}}
    if sym in INPLACE:
        loose = g.pct(8)
        v = g.want(lambda t: t["w"] and (g.fits(ufunc, t["dt"]) or loose),
                   lambda: g.new_array(g.dtype([d for d in WEIGHTS["dtype"]
                                                if d in NUMERIC and g.fits(ufunc, d)] or None)))
        if v is None:
            return None
        sh = g.env[v]["sh"]
        rhs = g.operand(ufunc, sh)
        return {"s": "aug", "t": v, "op": sym, "e": rhs}
    if sym == "@":
        a = g.want(lambda t: 1 <= len(t["sh"]) <= 3 and g.fits("matmul", t["dt"]),
                   lambda: g.new_array(g.dtype(["int64", "float64", "float32", "complex128", "bool", "int8"]),
                                       g.shape(g.choice([1, 2, 2]))))
        if a is None:
            return None
        sa = g.env[a]["sh"]
        k = sa[-1]
        want_sh = [k] if g.pct(30) else [k, g.axis()]
        if g.pct(5):
            want_sh = [k + 1, 2]
        b = g.want(lambda t: t["sh"] == want_sh and g.fits("matmul", t["dt"]),
                   lambda: g.new_array(g.dtype(["int64", "float64", "float32", "complex128", "bool"]), want_sh))
        if b is None:
            return None
        return {"s": "assign", "e": {"k": "bin", "op": "@", "l": {"k": "var", "n": a}, "r": {"k": "var", "n": b}}}
    if g.pct(12):
        right = g.operand(ufunc, None, first=True)
        left = g.py_scalar()
        return {"s": "assign", "e": {"k": "bin", "op": sym, "l": left, "r": right}}
    left = g.operand(ufunc, None, first=True)
    right = g.operand(ufunc, shape_of(g.peek(left)))
    return {"s": "assign", "e": {"k": "bin", "op": sym, "l": left, "r": right}}


# ===========================================================================
# the registry
# ===========================================================================
def catalog_form(fn):
    full = "numpy." + fn
    if fn in ABSENT:
        return {"absent": full}
    if fn in UNCATALOGED:
        return {"uncataloged": full}
    return full


def _entry(name, area, catalog, draw, tags=(), undefined=None, view=False, tol=None):
    return {"name": name, "area": area, "catalog": catalog, "draw": draw,
            "weight": WEIGHTS["op"].get(name, 1.0), "tags": list(tags), "undefined": undefined,
            "view_returning": view, "tolerance_op": tol}


UFUNC_UNDEFINED = "the elements where the broadcast where= mask is False, when where= is given without out="


def _registry():
    reg = []
    ndarray = {"via": catalog_form("ndarray")}
    builders = [
        ("build.C", "numpy.array", (), False),
        ("build.F", {"uncataloged": "numpy.asfortranarray"}, (), True),
        ("build.reversed", ndarray, ("neg-stride",), True),
        ("build.strided", ndarray, (), True),
        ("build.transposed", {"via": "numpy.transpose"}, (), True),
        ("build.moveaxis", "numpy.moveaxis", (), True),
        ("build.swapaxes", {"via": "numpy.swapaxes"}, (), True),
        ("build.broadcast", "numpy.broadcast_to", ("broadcast",), True),
        ("build.0d", "numpy.array", (), False),
        ("build.scalar", {"uncataloged": "numpy.generic"}, (), False),
    ]
    for name, cat, tags, view in builders:
        reg.append(_entry(name, "builders", cat, draw_build, tags + ("float16", "object"), view=view))
    for fn in V0_FUNCTIONS["constructors"]:
        undefined = None
        if fn in ("empty", "empty_like"):
            undefined = "every element, except with dtype=object (NumPy fills None)"
        reg.append(_entry(fn, "constructors", catalog_form(fn), draw_ctor, ("float16", "object"),
                          undefined, view=fn in ("array", "asarray", "asanyarray"),
                          tol="power" if fn == "logspace" else None))
    reg.append(_entry("astype", "constructors", ndarray, draw_ctor, ("casting-unsafe",), view=True))
    for area in ("ufunc.arith", "ufunc.compare", "ufunc.bits", "ufunc.float"):
        for fn in V0_FUNCTIONS[area]:
            reg.append(_entry(fn, area, catalog_form(fn), draw_ufunc,
                              ("casting-unsafe", "out-partial-overlap", "float16", "object"),
                              UFUNC_UNDEFINED, view=False, tol=fn))
    for sym in list(OPERATORS) + list(UNARY_OPERATORS) + list(INPLACE):
        u = OP_UFUNC[sym]
        target = "numpy.divide" if u == "true_divide" else catalog_form(u)
        reg.append(_entry(sym, "operators", {"via": target}, draw_operator, ("float16", "object"),
                          view=sym in INPLACE, tol=u))
    return reg


REGISTRY = _registry()
BY_NAME = {e["name"]: e for e in REGISTRY}


def registry_json():
    keys = ("name", "area", "catalog", "weight", "tags", "undefined", "view_returning", "tolerance_op")
    return [{k: e[k] for k in keys} for e in REGISTRY]


# ===========================================================================
# module API (contract C2)
# ===========================================================================
def generate(seed, index):
    return Gen(seed, index).run()


def dump_ast(ast):
    return json.dumps(ast, sort_keys=True, separators=(",", ":"))


def load_ast(text):
    return json.loads(text)


def ast_ops(ast):
    """Every registry operation the program calls, including inline value builders."""
    ops = {s["op"] for s in ast["stmts"]}

    def fn(n, _):
        k = n.get("k")
        if k == "build":
            ops.add("build." + n["b"])
        elif k == "call" and n["f"].startswith("np.") and n["f"][3:] in BY_NAME:
            ops.add(n["f"][3:])
        elif k == "meth" and n["m"] in BY_NAME:
            ops.add(n["m"])
        elif k in ("bin", "un") and n["op"] in BY_NAME:
            ops.add(n["op"])
    for st in ast["stmts"]:
        _walk(st["node"], fn)
    return sorted(ops)


def ast_tags(ast):
    tags = set()
    for info in analyze(ast).values():
        tags |= set(info["tags"])
    return sorted(tags)


# Probed from NumPy 2.5.1 as a black box against square, sqrt and reciprocal: the ** and **=
# operators on an array of ndim >= 1 are bit-identical to them for these exponents (complex
# only for the int exponents 2 and -1, and 0.5), so the power tolerance must not cover them.
# np.power(x, e) calls, NumPy scalar bases and complex x**2.0 or x**-1.0 go through pow
# and keep the power tolerance.
EXACT_POWERS = (2, 0.5, -1)


def exact_power(st, base):
    node = st["node"]
    x = node["e"] if node["s"] == "aug" else node["e"].get("r")
    if st["op"] not in ("**", "**=") or not isinstance(x, dict) or x.get("k") != "lit" \
            or x["t"] not in ("int", "float"):
        return False
    if not isinstance(base, dict) or base.get("k") != "nd" or not base.get("sh"):
        return False
    v = litval(x)
    if base.get("dt") in ("float16", "float32", "float64"):
        return v in EXACT_POWERS
    if base.get("dt") in ("complex64", "complex128"):
        return v == 0.5 or (x["t"] == "int" and v in (2, -1))
    return False


def tolerance(st, entry, base=None):
    if exact_power(st, base):
        return None
    return entry.get("tolerance_op")


def operands(node):
    """The variables each positional operand reads: [[names], ...] (aug: target, then value)."""
    def names(x):
        found = []
        _walk(x, lambda n, _: found.append(n["n"]) if n.get("k") == "var" and n["n"] not in found else None)
        return found
    if node["s"] == "aug":
        return [[node["t"]], names(node["e"])]
    e = node["e"]
    k = e.get("k")
    if k == "call":
        return [names(a) for a in e["a"]]
    if k == "meth":
        return [names(e["o"])] + [names(a) for a in e["a"]]
    if k == "bin":
        return [names(e["l"]), names(e["r"])]
    if k == "un":
        return [names(e["x"])]
    return [names(e)]


def stmt_info(ast):
    infos = analyze(ast)
    out = {}
    for st in ast["stmts"]:
        entry = BY_NAME.get(st["op"], {})
        info = infos[st["id"]]
        out[st["id"]] = {"op": st["op"], "target": st["target"], "writes": info["writes"],
                         "tolerance_op": tolerance(st, entry, info["base"]), "elems": info["elems"],
                         "wrote": info["wrote"], "touched": info["touched"],
                         "operands": operands(st["node"]), "loop_dt": info["loop_dt"],
                         "node": st["node"], "views": info["views"],
                         "shape": info["type"]["sh"] if isinstance(info["type"], dict)
                         and info["type"].get("k") == "nd" else None}
    return out


# ===========================================================================
# rendering (contract C4 program protocol)
# ===========================================================================
NP_NAME = {d: d for d in NUMERIC}
NP_NAME["bool"] = "bool_"


def r_float(s):
    if s in ("nan", "inf", "-inf"):
        return "float(%r)" % s
    x = float.fromhex(s)
    if x == 0:
        return "-0.0" if s.startswith("-") else "0.0"
    if abs(x) < 2 ** 20 and (x * 4).is_integer():
        return repr(x)
    return "float.fromhex(%r)" % s


def r_lit(e):
    t, v = e["t"], e["v"]
    if t == "int":
        return str(v)
    if t == "bool":
        return "True" if v else "False"
    if t == "none":
        return "None"
    if t == "float":
        return r_float(v)
    if t == "complex":
        return "complex(%s, %s)" % (r_float(v[0]), r_float(v[1]))
    if t == "str":
        return ascii(v)
    if t == "bytes":
        return repr(bytes.fromhex(v))
    if t == "imag":
        return "%dj" % v
    raise ValueError(t)


def r_dt(d, as_str=False):
    if as_str:
        return repr("<" + d if family(d) == "U" else d)
    if d in NP_NAME:
        return "np." + NP_NAME[d]
    if family(d) == "U":
        return repr("<" + d)
    if family(d) == "S":
        return repr(d)
    return "object"


def r_tuple(items):
    return "(" + ", ".join(items) + ("," if len(items) == 1 else "") + ")"


def r_slice(start, step):
    if step == 1:
        return ":" if start == 0 else "%d:" % start
    return ("%d" % start if start else "") + "::%d" % step


def atom(e):
    s = rx(e)
    if e["k"] in ("bin", "un") or s.startswith("-"):
        return "(" + s + ")"
    return s


def rx(e):
    k = e["k"]
    if k == "var":
        return e["n"]
    if k == "lit":
        return r_lit(e)
    if k == "nps":
        return "np.%s(%s)" % (NP_NAME[e["t"]], rx(e["v"]))
    if k == "list":
        return "[" + ", ".join(rx(x) for x in e["v"]) + "]"
    if k == "tuple":
        return r_tuple([rx(x) for x in e["v"]])
    if k == "dt":
        return r_dt(e["d"], e.get("s"))
    if k == "build":
        return r_build(e)
    if k == "call":
        parts = [rx(a) for a in e["a"]] + ["%s=%s" % (n, rx(v)) for n, v in e["kw"]]
        return "%s(%s)" % (e["f"], ", ".join(parts))
    if k == "meth":
        parts = [rx(a) for a in e["a"]] + ["%s=%s" % (n, rx(v)) for n, v in e["kw"]]
        return "%s.%s(%s)" % (atom(e["o"]), e["m"], ", ".join(parts))
    if k == "bin":
        return "%s %s %s" % (atom(e["l"]), e["op"], atom(e["r"]))
    if k == "un":
        if e["op"] == "abs":
            return "abs(%s)" % rx(e["x"])
        return e["op"][0] + atom(e["x"])
    if k == "grid":
        parts = []
        for s in e["i"]:
            p = "%s:%s" % (rx(s["a"]), rx(s["b"]))
            if s.get("c") is not None:
                p += ":" + rx(s["c"])
            parts.append(p)
        return "np.%s[%s]" % (e["f"], ", ".join(parts))
    if k == "iter":
        return "iter([%s])" % ", ".join(rx(x) for x in e["v"])
    raise ValueError(k)


def r_build(e):
    b = e["b"]
    if b == "C":
        body = "np.array([%s], dtype=%s)" % (", ".join(rx(v) for v in e["vals"]), r_dt(e["dt"]))
        if len(e["sh"]) != 1:
            body += ".reshape(%s)" % r_tuple([str(n) for n in e["sh"]])
        return body
    if b == "0d":
        return "np.array(%s, dtype=%s)" % (rx(e["vals"][0]), r_dt(e["dt"]))
    if b == "scalar":
        return "np.%s(%s)" % (NP_NAME[e["dt"]], rx(e["vals"][0]))
    src = atom(e["src"])
    if b == "F":
        return "np.asfortranarray(%s)" % rx(e["src"])
    if b == "reversed":
        return "%s[%s]" % (src, ", ".join("::-1" if a in e["axes"] else ":"
                                         for a in range(max(e["axes"]) + 1)))
    if b == "strided":
        sl = list(e["sl"])
        while len(sl) > 1 and sl[-1] == [0, 1]:
            sl.pop()
        return "%s[%s]" % (src, ", ".join(r_slice(a, s) for a, s in sl))
    if b == "transposed":
        return "%s.T" % src
    if b == "moveaxis":
        return "np.moveaxis(%s, %d, %d)" % (rx(e["src"]), e["a"], e["d"])
    if b == "swapaxes":
        return "%s.swapaxes(%d, %d)" % (src, e["a"], e["d"])
    if b == "broadcast":
        return "np.broadcast_to(%s, %s)" % (rx(e["src"]), r_tuple([str(n) for n in e["sh"]]))
    raise ValueError(b)


def _observer_source():
    with open(os.path.join(HERE, "observe.py")) as f:
        return f.read()


def render(ast, standalone=False):
    infos = analyze(ast)
    pid = ast["id"]
    out = ["# NumPy differential fuzzer program %s (numpy-fuzz/gen.py; design/numpy-fuzz.md)." % pid]
    if standalone:
        out += ["# Standalone: numpy-fuzz/observe.py is embedded verbatim below, so this file needs",
                "# nothing from the fuzzer. Run it as `python3 THIS.py` or `node dist/src/cli.js THIS.py`.",
                "_NPFUZZ_EMBEDDED = True", _observer_source().rstrip("\n"),
                "# ---- end of the embedded observer ----", "import numpy as np", "_O = Obs(%r)" % pid]
    else:
        out += ["import numpy as np", "import observe as _obs", "_O = _obs.Obs(%r)" % pid]
    for st in ast["stmts"]:
        out += render_stmt(st, infos[st["id"]])
    names = ", ".join(repr(v) for v in ast["final"]) + ("," if len(ast["final"]) == 1 else "")
    out.append("_O.end(globals(), (%s))" % names)
    out.append("_O.emit()")
    return "\n".join(out) + "\n"


def render_stmt(st, info):
    node = st["node"]
    sid = st["id"]
    deps = r_tuple([str(d) for d in st["deps"]])
    reads = info["reads"]
    inputs = "{" + ", ".join("%r: %s" % (v, v) for v in reads) + "}"
    entry = BY_NAME.get(st["op"], {})
    lines = ["# s%d: %s" % (sid, st["op"]), "if _O.go(%d, %s):" % (sid, deps), "    try:"]
    if node["s"] == "aug":
        lines.append("        %s %s %s" % (node["t"], node["op"], rx(node["e"])))
        tail = "_O.done(%s, 1, globals(), %s)" % (inputs, r_tuple([repr(v) for v in st["writes"]]))
    else:
        e = node["e"]
        v = st["target"]
        lines.append("        %s = %s" % (v, rx(e)))
        kws = kwmap(e) if e["k"] == "call" else {}
        if st["op"] in ("empty", "empty_like"):
            lines.append("        %s = _O.define(%s)" % (v, v))
        if e["k"] == "call" and e["f"][3:] in UFUNC_TABLE and "where" in kws and "out" not in kws:
            lines.append("        %s = _O.where(%s, %s)" % (v, v, rx(kws["where"])))
        probe = 1 if entry.get("view_returning") or "out" in kws else 0
        tail = "_O.ok(%s, %s, %d)" % (v, inputs, probe)
    lines += ["    except Exception as _e:", "        _O.fail(_e)", "    else:", "        " + tail]
    return lines


# ===========================================================================
# shrink candidates (design section 5, contract C2)
# ===========================================================================
def _clone(x):
    return json.loads(json.dumps(x))


def _walk(x, fn, path=()):
    """Call fn(node, path) on every dict node, depth first."""
    if isinstance(x, dict):
        fn(x, path)
        for k in sorted(x):
            _walk(x[k], fn, path + (k,))
    elif isinstance(x, list):
        for i, v in enumerate(x):
            _walk(v, fn, path + (i,))


def _get(root, path):
    for p in path:
        root = root[p]
    return root


def _set(root, path, value):
    _get(root, path[:-1])[path[-1]] = value


def _reads(st):
    names = []

    def fn(n, _):
        if n.get("k") == "var" and n["n"] not in names:
            names.append(n["n"])
    _walk(st["node"], fn)
    if st["node"]["s"] == "aug" and st["node"]["t"] not in names:
        names.append(st["node"]["t"])
    return names


def normalize(ast):
    """Drop statements that read a variable no surviving statement binds, then
    recompute deps, writes, tags and final."""
    bound = set()
    kept = []
    for st in ast["stmts"]:
        if all(v in bound for v in _reads(st)):
            kept.append(st)
            if st["target"]:
                bound.add(st["target"])
    ast["stmts"] = kept
    infos = analyze(ast)
    for st in kept:
        info = infos[st["id"]]
        st["deps"], st["writes"], st["tags"] = info["deps"], info["writes"], info["tags"]
    undefined = {st["target"] for st in kept if infos[st["id"]]["undefined"]}
    ast["final"] = [v for v in ast["final"] if v in bound and v not in undefined]
    return ast


def _measure(ast, step):
    if step == 1:
        return len(ast["stmts"])
    if step == 2:
        return len(ast["stmts"]) + len(ast["final"])
    if step == 3:
        return len(_exotic_sites(ast))
    if step == 4:
        total = 0
        for path, n in _shape_sites(ast):
            sh = n["sh"] if n.get("k") == "build" else (shape_arg(n) or [])
            total += size(sh) + len(sh)
        return total
    if step == 5:
        return sum(_lit_cost(n) for _, n in _lit_sites(ast))
    if step == 6:
        return sum(len(n["kw"]) for _, n in _kw_sites(ast))
    raise ValueError(step)


def shrink_candidates(ast, step):
    """Complete, valid ASTs strictly simpler by step's measure, best first."""
    base = _measure(ast, step)
    seen = {dump_ast(ast)}
    gen_fn = {1: _cands_drop, 2: _cands_inline, 3: _cands_ordinary, 4: _cands_shapes,
              5: _cands_values, 6: _cands_keywords}[step]
    for cand in gen_fn(ast):
        cand = normalize(cand)
        if not cand["stmts"]:
            continue
        text = dump_ast(cand)
        if text in seen:
            continue
        seen.add(text)
        if _measure(cand, step) < base:
            yield cand


def _without(ast, ids):
    cand = _clone(ast)
    cand["stmts"] = [s for s in cand["stmts"] if s["id"] not in ids]
    return cand


def _cands_drop(ast):
    ids = [s["id"] for s in ast["stmts"]]
    n = len(ids)
    sizes = []
    c = n - 1
    while c >= 1:
        if c not in sizes:
            sizes.append(c)
        c = c // 2 if c > 1 else 0
    for c in sorted(set(sizes), reverse=True):
        for start in range(0, n, c):
            yield _without(ast, set(ids[start:start + c]))


def _uses(ast, var):
    """(statement index, path) of every read of var."""
    uses = []
    for i, st in enumerate(ast["stmts"]):
        def fn(n, path, i=i):
            if n.get("k") == "var" and n["n"] == var:
                uses.append((i, ("node",) + path))
        _walk(st["node"], fn)
        if st["node"]["s"] == "aug" and st["node"]["t"] == var:
            uses.append((i, None))
    return uses


def _cands_inline(ast):
    for i, st in enumerate(ast["stmts"]):
        e = st["node"].get("e", {})
        if st["node"]["s"] != "assign" or e.get("k") != "build" or e["b"] not in ("C", "0d", "scalar"):
            continue
        uses = _uses(ast, st["target"])
        if len(uses) != 1 or uses[0][1] is None:
            continue
        j, path = uses[0]
        if any(path[k] == "kw" and _get(ast["stmts"][j], path[:k + 2])[0] == "out"
               for k in range(len(path) - 1)):
            continue
        cand = _clone(ast)
        _set(cand["stmts"][j], path, _clone(e))
        cand["stmts"].pop(i)
        cand["final"] = [v for v in cand["final"] if v != st["target"]]
        yield cand
    for v in list(ast["final"]):
        cand = _clone(ast)
        cand["final"] = [x for x in cand["final"] if x != v]
        yield cand


def _ordinary(lit_node, dt=None):
    """An ordinary replacement for an exotic literal, or None if it is ordinary."""
    t = lit_node.get("t")
    if lit_node.get("k") != "lit":
        return None
    fdt = float_part(dt) if dt and kind(dt) in "fc" else "float64"
    if t == "float":
        x = fval(lit_node["v"])
        if x != x or x in (math.inf, -math.inf) or (x == 0 and math.copysign(1, x) < 0) or float_tags(x, fdt) \
                or abs(x) >= fval(FLOAT_INFO[fdt][0]) / 2:
            return flit(2.0)
        return None
    if t == "complex":
        parts = [fval(p) for p in lit_node["v"]]
        if any(_ordinary(flit(p), fdt) for p in parts):
            return clit(1.0, 2.0)
        return None
    if t == "int":
        v = lit_node["v"]
        rng = INT_RANGE.get(dt) if dt in INT_RANGE else None
        if abs(v) > 2 ** 53 or (rng and (v <= rng[0] + 1 or v >= rng[1] - 1) and abs(v) > 1):
            return lit("int", 3)
    return None


ORDINARY_DT = {"float16": "float64", "uint64": "int64", "object": "float64"}


def _to_float_lit(v):
    x = litval(v)
    if isinstance(v, dict) and v.get("k") == "lit" and v["t"] in ("int", "float", "bool"):
        x = float(x)
        return flit(x if abs(x) < 2 ** 53 else 2.0)
    if isinstance(x, complex):
        return flit(x.real)
    return flit(1.0)


def _exotic_sites(ast):
    """(stmt index, path, kind) of every exotic feature step 3 can remove."""
    sites = []
    infos = analyze(ast)
    for i, st in enumerate(ast["stmts"]):
        e = st["node"].get("e", {})
        if e.get("k") == "build" and e["b"] not in ("C", "0d", "scalar") and _static(ast, i, e) is not None:
            sites.append((i, ("node", "e"), "layout"))

        def fn(n, path, i=i):
            k = n.get("k")
            if k == "build" and n["b"] in ("C", "0d", "scalar"):
                if n["dt"] in ORDINARY_DT:
                    sites.append((i, ("node",) + path, "dtype"))
                for j, v in enumerate(n["vals"]):
                    if _ordinary(v, n["dt"]) is not None:
                        sites.append((i, ("node",) + path + ("vals", j), "value"))
            elif k == "dt" and n["d"] in ORDINARY_DT:
                sites.append((i, ("node",) + path, "dtype"))
            elif k == "nps" and n["t"] in ORDINARY_DT:
                sites.append((i, ("node",) + path, "dtype"))
            elif k in ("call", "meth"):
                for j, (name, v) in enumerate(n["kw"]):
                    if name == "casting" and litval(v) == "unsafe":
                        sites.append((i, ("node",) + path + ("kw", j), "casting"))
            elif k == "lit" and "vals" not in path:
                if _ordinary(n) is not None:
                    sites.append((i, ("node",) + path, "value"))
        _walk(st["node"], fn)
        if "out-partial-overlap" in infos[st["id"]]["tags"] and e.get("k") == "call":
            for j, (name, _) in enumerate(e["kw"]):
                if name == "out":
                    sites.append((i, ("node", "e", "kw", j), "overlap"))
    return sites


def _static(ast, i, e):
    """(dtype, shape, values) of a builder expression whose values the AST fixes."""
    if e.get("k") == "var":
        for j, st in enumerate(ast["stmts"][:i]):
            if st["target"] == e["n"] and st["node"]["s"] == "assign":
                # A later write (augmented assignment, out=, a write through an alias)
                # changed the values the builder made.
                if any(e["n"] in later.get("writes", ()) for later in ast["stmts"][j + 1:i]):
                    return None
                return _static(ast, j, st["node"]["e"])
        return None
    if e.get("k") != "build":
        return None
    b = e["b"]
    if b == "C":
        return e["dt"], list(e["sh"]), list(e["vals"])
    if b == "0d":
        return e["dt"], [], list(e["vals"])
    if b == "scalar":
        return None
    src = _static(ast, i, e["src"])
    if src is None:
        return None
    dt, sh, vals = src
    nd = len(sh)
    try:
        if b == "F":
            return dt, sh, vals
        if b == "reversed":
            return dt, sh, view_reverse(sh, vals, e["axes"])
        if b == "strided":
            sl = e["sl"] + [[0, 1]] * (nd - len(e["sl"]))
            nsh, nv = view_strided(sh, vals, sl)
            return dt, nsh, nv
        if b in ("transposed", "moveaxis", "swapaxes"):
            if b == "transposed":
                perm = list(range(nd))[::-1]
            elif b == "moveaxis":
                perm = moveaxis_perm(nd, e["a"], e["d"])
            else:
                perm = list(range(nd))
                perm[e["a"] % nd], perm[e["d"] % nd] = perm[e["d"] % nd], perm[e["a"] % nd]
            nsh, nv = view_transpose(sh, vals, perm)
            return dt, nsh, nv
        if b == "broadcast":
            if broadcast(sh, e["sh"]) != list(e["sh"]):
                return None
            return dt, list(e["sh"]), view_broadcast(sh, vals, e["sh"])
    except (IndexError, ZeroDivisionError):
        return None
    return None


def _fix_site(cand, i, path, what):
    st = cand["stmts"][i]
    if what == "layout":
        dt, sh, vals = _static(cand, i, st["node"]["e"])
        st["node"]["e"] = {"k": "build", "b": "C", "dt": dt, "sh": sh, "vals": vals} if sh else \
            {"k": "build", "b": "0d", "dt": dt, "vals": vals[:1]}
        st["op"] = "build.C" if sh else "build.0d"
        return
    node = _get(st, path)
    if what == "dtype":
        if node.get("k") == "build":
            new = ORDINARY_DT[node["dt"]]
            if node["dt"] == "object":
                node["vals"] = [_to_float_lit(v) for v in node["vals"]]
            elif node["dt"] == "uint64":
                node["vals"] = [lit("int", v["v"] if v["v"] < 2 ** 53 else 3) for v in node["vals"]]
            node["dt"] = new
        elif node.get("k") == "dt":
            node["d"] = ORDINARY_DT[node["d"]]
        elif node.get("k") == "nps":
            node["t"] = ORDINARY_DT[node["t"]]
            if node["t"] == "int64" and node["v"].get("t") == "int" and node["v"]["v"] >= 2 ** 53:
                node["v"] = lit("int", 3)
            elif node["t"] == "float64" and node["v"].get("t") not in ("float",):
                node["v"] = _to_float_lit(node["v"])
        return
    if what == "value":
        parent = _get(st, path[:-2]) if path[-2] == "vals" else None
        dt = parent["dt"] if parent is not None else None
        _set(st, path, _ordinary(node, dt) or node)
        return
    if what == "casting":
        node[1] = lit("str", "same_kind")
        return
    if what == "overlap":
        node[0] = None


def _apply_sites(ast, sites):
    cand = _clone(ast)
    # paths stay valid: no fix changes the structure above another site, except
    # kw removal, which is applied last (marked, then filtered)
    for i, path, what in sorted(sites, key=lambda s: (s[2] == "layout", s[0])):
        if what == "layout":
            continue
        _fix_site(cand, i, path, what)
    for i, path, what in sites:
        if what == "layout":
            _fix_site(cand, i, path, what)

    def drop_marked(n, _):
        if n.get("k") in ("call", "meth"):
            n["kw"] = [kv for kv in n["kw"] if kv[0] is not None]
    for st in cand["stmts"]:
        _walk(st["node"], drop_marked)
    return cand


def _cands_ordinary(ast):
    sites = _exotic_sites(ast)
    if not sites:
        return
    yield _apply_sites(ast, sites)
    by_stmt = {}
    for s in sites:
        by_stmt.setdefault(s[0], []).append(s)
    if len(by_stmt) > 1:
        for i in sorted(by_stmt, key=lambda i: -len(by_stmt[i])):
            yield _apply_sites(ast, by_stmt[i])
    kinds = {}
    for s in sites:
        kinds.setdefault(s[2], []).append(s)
    if len(kinds) > 1:
        for what in ("layout", "dtype", "value", "casting", "overlap"):
            if what in kinds:
                yield _apply_sites(ast, kinds[what])
    for s in sites:
        yield _apply_sites(ast, [s])


def _shape_sites(ast):
    sites = []
    for i, st in enumerate(ast["stmts"]):
        def fn(n, path, i=i):
            if n.get("k") == "build" and n["b"] == "C":
                sites.append(((i, ("node",) + path), n))
            elif n.get("k") == "call" and n["f"] in ("np.zeros", "np.ones", "np.empty", "np.full") and n["a"] \
                    and shape_arg(n["a"][0]) is not None:
                sites.append(((i, ("node",) + path + ("a", 0)), n["a"][0]))
        _walk(st["node"], fn)
    return sites


def _sub_block(sh, vals, nsh, keep_axis=None):
    """Values of the leading block of shape nsh (keep_axis: an axis dropped at index 0)."""
    def fn(idx):
        if keep_axis is None:
            return idx
        return idx[:keep_axis] + [0] + idx[keep_axis:]
    return remap(sh, vals, nsh, fn)


def _shape_options(sh):
    """(new shape, dropped axis or None, to 0-d) options, most reduction first."""
    opts = []
    if sh and size(sh) > 0:
        opts.append(([], "0d"))
    for a in range(len(sh)):
        if len(sh) > 1 and sh[a] >= 1:
            opts.append((sh[:a] + sh[a + 1:], a))
    for a, n in enumerate(sh):
        for m in sorted({1, n // 2, n - 1}):
            if 0 <= m < n and not (m == 0 and n == 1):
                opts.append((sh[:a] + [m] + sh[a + 1:], None))
    opts.sort(key=lambda o: size(o[0]) + len(o[0]))
    return opts


def _cands_shapes(ast):
    out = []
    for (i, path), n in _shape_sites(ast):
        if n.get("k") == "build":
            for nsh, how in _shape_options(n["sh"]):
                cand = _clone(ast)
                node = _get(cand["stmts"][i], path)
                if how == "0d":
                    new = {"k": "build", "b": "0d", "dt": node["dt"], "vals": node["vals"][:1]}
                else:
                    sub = _sub_block(node["sh"], node["vals"], nsh, how if isinstance(how, int) else None)
                    new = dict(node, sh=nsh, vals=sub)
                _set(cand["stmts"][i], path, new)
                if path == ("node", "e") and how == "0d":
                    cand["stmts"][i]["op"] = "build.0d"
                out.append((size(nsh) + len(nsh) - size(n["sh"]) - len(n["sh"]), len(out), cand))
        else:
            sh = shape_arg(n)
            for nsh, how in _shape_options(sh):
                if how == "0d":
                    nsh = []
                cand = _clone(ast)
                _set(cand["stmts"][i], path, {"k": "tuple", "v": [lit("int", m) for m in nsh]})
                out.append((size(nsh) + len(nsh) - size(sh) - len(sh), len(out), cand))
    out.sort(key=lambda x: (x[0], x[1]))
    for _, _, cand in out:
        yield cand


def _lit_sites(ast):
    sites = []
    for i, st in enumerate(ast["stmts"]):
        def fn(n, path, i=i):
            if n.get("k") == "lit" and n["t"] in ("int", "float", "complex", "bool", "str", "bytes"):
                sites.append(((i, ("node",) + path), n))
        _walk(st["node"], fn)
    return sites


def _fcost(x):
    if x != x or x in (math.inf, -math.inf):
        return 200
    for c, v in enumerate((0.0, 1.0, -1.0, 0.5)):
        if x == v and math.copysign(1, x) == math.copysign(1, v):
            return c
    m, e = math.frexp(abs(x))
    bits = 0
    while m != int(m):
        m *= 2
        bits += 1
    return 4 + bits + abs(e).bit_length() + (1 if x < 0 else 0)


def _lit_cost(n):
    t, v = n["t"], n["v"]
    if t == "bool":
        return 1 if v else 0
    if t == "int":
        return {0: 0, 1: 1, -1: 2}.get(v, 3 + abs(v).bit_length() + (v < 0))
    if t == "float":
        return _fcost(fval(v))
    if t == "complex":
        return _fcost(fval(v[0])) + _fcost(fval(v[1]))
    if t in ("str", "bytes"):
        return len(v)
    return 0


def _simpler(n):
    """Simpler literals of the same type, simplest first."""
    t, v = n["t"], n["v"]
    if t == "bool":
        return [lit("bool", False)]
    if t == "int":
        out = [lit("int", x) for x in (0, 1, -1)]
        if abs(v) > 1:
            out.append(lit("int", int(v / 2)))
        return out
    if t == "float":
        x = fval(v)
        out = [flit(c) for c in (0.0, 1.0, -1.0, 0.5)]
        if x == x and abs(x) != math.inf and x != 0:
            out.append(flit(float(round(x))))
            m, e = math.frexp(x)
            out.append(flit(math.ldexp(m, e // 2)))
        return out
    if t == "complex":
        out = [clit(0.0, 0.0), clit(1.0, 0.0)]
        re_, im = fval(v[0]), fval(v[1])
        out.append(clit(re_ if re_ == re_ else 0.0, 0.0))
        return out
    if t == "str":
        return [lit("str", ""), lit("str", v[:len(v) // 2])]
    if t == "bytes":
        return [lit("bytes", ""), lit("bytes", v[:(len(v) // 4) * 2])]
    return []


def _cands_values(ast):
    sites = _lit_sites(ast)
    if not sites:
        return
    out = []
    # whole builders first: every value of one builder to 0, then to 1
    for i, st in enumerate(ast["stmts"]):
        def fn(n, path, i=i):
            if n.get("k") == "build" and n["b"] in ("C", "0d") and len(n["vals"]) > 1:
                for simple in (0, 1):
                    cand = _clone(ast)
                    node = _get(cand["stmts"][i], ("node",) + path)
                    new = []
                    for v in node["vals"]:
                        opts = _simpler(v) if v.get("k") == "lit" else []
                        new.append(opts[min(simple, len(opts) - 1)] if opts and
                                   _lit_cost(opts[min(simple, len(opts) - 1)]) < _lit_cost(v) else v)
                    node["vals"] = new
                    out.append((-1000 + simple, len(out), cand))
        _walk(st["node"], fn)
    for (i, path), n in sites:
        cost = _lit_cost(n)
        for s in _simpler(n):
            c = _lit_cost(s)
            if c < cost:
                out.append((c - cost, len(out), (i, path, s)))
    out.sort(key=lambda x: (x[0], x[1]))
    for _, _, cand in out:
        if isinstance(cand, tuple):  # cloned one at a time: a long array has thousands of these
            i, path, simple = cand
            cand = _clone(ast)
            _set(cand["stmts"][i], path, simple)
        yield cand


def _kw_sites(ast):
    sites = []
    for i, st in enumerate(ast["stmts"]):
        def fn(n, path, i=i):
            if n.get("k") in ("call", "meth") and n["kw"] and n.get("f") != "np.fromiter":
                sites.append(((i, ("node",) + path), n))
        _walk(st["node"], fn)
    return sites


def _cands_keywords(ast):
    sites = _kw_sites(ast)
    for (i, path), n in sites:
        if len(n["kw"]) > 1:
            cand = _clone(ast)
            _get(cand["stmts"][i], path)["kw"] = []
            yield cand
    for (i, path), n in sites:
        order = sorted(range(len(n["kw"])), key=lambda j: ["out", "where", "order", "casting", "dtype",
                                                            "signature"].index(n["kw"][j][0])
                       if n["kw"][j][0] in ("out", "where", "order", "casting", "dtype", "signature") else 9)
        for j in order:
            cand = _clone(ast)
            node = _get(cand["stmts"][i], path)
            node["kw"] = node["kw"][:j] + node["kw"][j + 1:]
            yield cand


# ===========================================================================
# census (design section 3)
# ===========================================================================
def census(sagebrush=None, registry=None):
    registry = REGISTRY if registry is None else registry
    catalog = {}
    for path in sorted(glob.glob(os.path.join(REPO, "catalog", "python", "*.json"))):
        with open(path) as f:
            for e in json.load(f):
                if isinstance(e, dict) and "name" in e:
                    catalog[e["name"]] = e.get("status")
    with open(os.path.join(REPO, "catalog", "python", "missing.txt")) as f:
        missing = {line.strip() for line in f if line.strip() and not line.startswith("#")}
    failures = []
    counts = {"cataloged": 0, "uncataloged": 0, "absent": 0, "via": 0}
    drawn = set()
    absent = set()

    def check(form, where):
        if isinstance(form, dict) and "via" in form:
            counts["via"] += 1
            return check(form["via"], where + " (via)")
        if isinstance(form, str):
            counts["cataloged"] += 1
            if catalog.get(form) not in ("full", "partial"):
                failures.append("%s: %s is not in catalog/python/*.json (full or partial)" % (where, form))
            return form
        if isinstance(form, dict) and "uncataloged" in form:
            counts["uncataloged"] += 1
            name = form["uncataloged"]
            if name in catalog:
                failures.append("%s: %s now has a catalog entry; use the form \"%s\"" % (where, name, name))
            elif name not in missing:
                failures.append("%s: %s is not listed in catalog/python/missing.txt" % (where, name))
            return name
        if isinstance(form, dict) and "absent" in form:
            counts["absent"] += 1
            name = form["absent"]
            if catalog.get(name) in ("full", "partial") or name in missing:
                failures.append("%s: %s is marked absent but Sagebrush now has it" % (where, name))
            absent.add(name)
            return name
        failures.append("%s: malformed catalog form %r" % (where, form))
        return None

    for e in registry:
        name = check(e["catalog"], e["name"])
        if name:
            drawn.add(name)
        if (e["name"] in UNINIT_SOURCES) and not e.get("undefined"):
            failures.append("%s: can leave storage uninitialized but has no undefined field" % e["name"])
    v0 = sorted({"numpy." + n for names in V0_FUNCTIONS.values() for n in names})
    for full in v0:
        if full not in drawn:
            status = catalog.get(full)
            why = "a %s catalog function" % status if status in ("full", "partial") else "a v0 function"
            failures.append("%s: %s in a v0 area that the registry never draws" % (full, why))
    if sagebrush:
        failures += _check_absent(sagebrush, sorted(absent))
    if failures:
        return False, failures
    return True, ["census ok: %d registry entries; %d v0 numpy functions drawn (%d cataloged, %d uncataloged, "
                  "%d absent); %d via forms%s" % (
                      len(registry), len(v0), sum(1 for n in v0 if catalog.get(n) in ("full", "partial")),
                      sum(1 for n in v0 if n in missing), len(absent & set(v0)), counts["via"],
                      "; absent names checked against Sagebrush" if sagebrush else "")]


def _check_absent(cmd, names):
    script = ("import json\nimport numpy as np\nnames = %r\n"
              "print('NPFUZZ-CENSUS ' + json.dumps({n: hasattr(np, n.split('.', 1)[1]) for n in names}))\n" % names)
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "census_probe.py")
        with open(path, "w") as f:
            f.write(script)
        proc = subprocess.run(shlex.split(cmd) + [path], capture_output=True, text=True, timeout=300)
    for line in proc.stdout.splitlines():
        if line.startswith("NPFUZZ-CENSUS "):
            found = json.loads(line[len("NPFUZZ-CENSUS "):])
            return ["%s: marked absent but Sagebrush exports it" % n for n in names if found.get(n)]
    return ["--sagebrush %s: no census output (exit %d): %s" % (cmd, proc.returncode, proc.stderr.strip()[-500:])]


# ===========================================================================
# draw counts (for the census over seeds and the PR report)
# ===========================================================================
def draw_counts(seed, count):
    ops = {e["name"]: 0 for e in REGISTRY}
    kws = {}
    tags = {t: 0 for t in EXOTIC_TAGS}
    for i in range(count):
        ast = generate(seed, i)
        infos = analyze(ast)
        for st in ast["stmts"]:
            ops[st["op"]] = ops.get(st["op"], 0) + 1
            for t in st["tags"]:
                tags[t] = tags.get(t, 0) + 1
            e = st["node"].get("e", {})
            if e.get("k") != "call":
                continue
            names = [k for k, _ in e["kw"]]
            for k in names:
                kws[k] = kws.get(k, 0) + 1
            if "out" in names and e["f"][3:] in UFUNC_TABLE:
                out = kwmap(e)["out"]
                outs = out["v"] if out["k"] == "tuple" else [out]
                reads = {a["n"] for a in e["a"] if a.get("k") == "var"}
                aliased = any(o.get("k") == "var" and (o["n"] in reads or any(
                    _share(infos, ast, o["n"], r) for r in reads)) for o in outs)
                key = "out.aliased" if aliased else "out.not_aliased"
                kws[key] = kws.get(key, 0) + 1
            if "where" in names:
                key = "where.with_out" if "out" in names else "where.without_out"
                kws[key] = kws.get(key, 0) + 1
    return {"programs": count, "ops": ops, "keywords": dict(sorted(kws.items())), "tags": tags}


def _share(infos, ast, a, b):
    env = {}
    for st in ast["stmts"]:
        if st["target"]:
            env[st["target"]] = infos[st["id"]]["type"] or UNKNOWN
    ta, tb = env.get(a, {}), env.get(b, {})
    return ta.get("k") == tb.get("k") == "nd" and ta["own"] == tb["own"] and bool(set(ta["pos"]) & set(tb["pos"]))


# ===========================================================================
# command line (contract C1)
# ===========================================================================
def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--seed", type=int)
    p.add_argument("--count", type=int)
    p.add_argument("--out")
    p.add_argument("--registry", action="store_true")
    p.add_argument("--census", action="store_true")
    p.add_argument("--sagebrush")
    p.add_argument("--render")
    p.add_argument("--standalone", action="store_true")
    p.add_argument("--draw-counts", action="store_true")
    a = p.parse_args(argv)
    if a.registry:
        print(json.dumps(registry_json(), indent=1, sort_keys=True))
        return 0
    if a.census:
        ok, lines = census(a.sagebrush)
        for line in lines:
            print(line)
        return 0 if ok else 1
    if a.render:
        with open(a.render) as f:
            sys.stdout.write(render(load_ast(f.read()), standalone=a.standalone))
        return 0
    if a.draw_counts:
        print(json.dumps(draw_counts(a.seed or 0, a.count or 2000), indent=1, sort_keys=True))
        return 0
    if a.seed is None or a.count is None or not a.out:
        p.error("--seed S --count N --out DIR (or --registry, --census, --render)")
    os.makedirs(a.out, exist_ok=True)
    for i in range(a.count):
        ast = generate(a.seed, i)
        prefix = os.path.join(a.out, ast["id"])
        with open(prefix + ".py", "w") as f:
            f.write(render(ast))
        with open(prefix + ".ast.json", "w") as f:
            f.write(dump_ast(ast))
        with open(prefix + ".ops.json", "w") as f:
            f.write(json.dumps({"id": ast["id"], "ops": ast_ops(ast), "tags": ast_tags(ast)},
                               sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
