"""The ufunc loop selection (#14613): each ufunc's loops as NumPy 2.5.1 has them, the resolver that picks one for a
call's dtype= or signature=, and the computation in it. Its own module, imported by ufunc.__call__ only for a call
that needs it (dtype= or signature= given, not None, or casting='no' or 'equiv'), so that numpy's start doesn't load
it: its own lazy group in the browser (web/lib-chunks.mts)."""

import builtins as _builtins
import itertools as _itertools

from numpy import (_LOOP_CMP, _UFuncTypeError, _cast_report, _dtype_class, _dtype_of, _f32_cast_flags, _fp_report, _int_out_of_bounds,
                   _narrows, _scalar_cast, _stands_for_c, absolute, array, asarray, bool_, broadcast_shapes,
                   broadcast_to, copysign, equal, errstate, exp2, float16, float32, float64, floor, full, generic,
                   greater, greater_equal, iinfo, inf, isfinite, isinf, isnan, less, less_equal, log2, logical_and,
                   logical_not, logical_or, logical_xor, maximum, ndarray, not_equal, rint, where)

# ------------------------------------------------------------------ ufunc loop selection
# A ufunc call with dtype= or signature= computes in the inner loop NumPy selects for it: the inputs are cast to the
# loop's input types, the operation runs in the loop, and its output is cast to out= under the casting rule. The
# selection is here, in one place (_resolve_loop): its rules are NumPy 2.5.1's, probed as a black box over every
# ufunc, operand dtype, signature shape and casting rule (#14613).
#
# Each ufunc's loops, in NumPy's order, as type codes: the inputs, then the output. int64 is 'l' and uint64 'L', and
# NumPy's 'q' and 'Q' loops (long long) are loops of their own, of the same dtypes: a comparison's loops of an int64
# and a uint64 are 'qQ' and 'Qq' only ('lL->?' is NumPy's TypeError). A loop of a type Sagebrush has no dtype for
# (float16 'e', longdouble 'g', clongdouble 'G', object 'O') takes part in the selection, as NumPy's does, and is
# refused once selected.
_LOOP_INTS = "bBhHiIlLqQ"
_LOOP_FLOATS = "efdg"
_LOOP_COMPLEX = "FDG"
_LOOPS = {}


def _set_loops(names, nin, codes, out=None, extra=()):
    for n in names.split():
        _LOOPS[n] = [c * nin + (out or c) for c in codes] + list(extra)


_set_loops("add multiply maximum minimum fmax fmin", 2, "?" + _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX + "O")
_set_loops("subtract power", 2, _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX + "O")
_set_loops("float_power", 2, "dgDG")
_set_loops("true_divide", 2, _LOOP_FLOATS + _LOOP_COMPLEX + "O")
_set_loops("floor_divide remainder", 2, _LOOP_INTS + _LOOP_FLOATS + "O")
_set_loops("arctan2 hypot", 2, _LOOP_FLOATS + "O")
_set_loops("copysign logaddexp", 2, _LOOP_FLOATS)
_set_loops("equal not_equal less less_equal greater greater_equal", 2, "?" + _LOOP_INTS, "?",
           ["qQ?", "Qq?"] + ["%s%s?" % (c, c) for c in _LOOP_FLOATS + _LOOP_COMPLEX] + ["OO?", "OOO"])
_set_loops("logical_and logical_or logical_xor", 2, "?" + _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX, "?", ["OOO"])
_set_loops("bitwise_and bitwise_or bitwise_xor", 2, "?" + _LOOP_INTS + "O")
_set_loops("left_shift right_shift", 2, _LOOP_INTS + "O")
_set_loops("negative positive sign square reciprocal", 1, _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX + "O")
_set_loops("absolute", 1, "?" + _LOOP_INTS + _LOOP_FLOATS, None, ["Ff", "Dd", "Gg", "OO"])
_set_loops("sqrt exp exp2 expm1 log log2 log10 log1p sin cos tan arcsin arccos arctan sinh cosh tanh arcsinh arccosh "
           "arctanh rint", 1, _LOOP_FLOATS + _LOOP_COMPLEX + "O")
_set_loops("cbrt deg2rad rad2deg fabs", 1, _LOOP_FLOATS + "O")
_set_loops("floor ceil trunc", 1, "?" + _LOOP_INTS + _LOOP_FLOATS + "O")
_set_loops("isnan isinf isfinite", 1, "?" + _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX, "?")
_set_loops("signbit", 1, _LOOP_FLOATS, "?")
_set_loops("logical_not", 1, "?" + _LOOP_INTS + _LOOP_FLOATS + _LOOP_COMPLEX, "?", ["OO"])
_set_loops("invert", 1, "?" + _LOOP_INTS + "O")
_set_loops("heaviside", 2, "efdg")
_set_loops("gcd lcm", 2, _LOOP_INTS + "O")

_LOOP_NAMES = {"?": "bool", "b": "int8", "B": "uint8", "h": "int16", "H": "uint16", "i": "int32", "I": "uint32",
               "l": "int64", "L": "uint64", "q": "int64", "Q": "uint64", "e": "float16", "f": "float32", "d": "float64", "g": "float128",
               "F": "complex64", "D": "complex128", "G": "complex256", "O": "object"}
_LOOP_KIND = {"?": "b", "b": "i", "h": "i", "i": "i", "l": "i", "q": "i", "B": "u", "H": "u", "I": "u", "L": "u", "Q": "u", "e": "f",
              "f": "f", "d": "f", "g": "f", "F": "c", "D": "c", "G": "c", "O": "O"}
_LOOP_SIZE = {"?": 1, "b": 1, "B": 1, "h": 2, "H": 2, "i": 4, "I": 4, "l": 8, "L": 8, "q": 8, "Q": 8, "e": 2, "f": 4, "d": 8, "g": 16,
              "F": 8, "D": 16, "G": 32, "O": 8}
_LOOP_UNSUPPORTED = "egGO"  # (the types Sagebrush has no dtype or no loops for)
# (a Python scalar of a binary call is weak: "pyb", "pyi", "pyf" or "pyc", by its kind, cast to a loop of its kind or a
# later one; a unary call's is its default dtype)
_WEAK_TO = {"pyb": "?buifcO", "pyi": "uifcO", "pyf": "fcO", "pyc": "cO"}
_WEAK_DEFAULT = {"pyb": "?", "pyi": "l", "pyf": "d", "pyc": "D"}
# (dtype names and codes a signature may give, beside what np.dtype reads)
_LOOP_CODE_OF = {"?": "?", "b": "b", "B": "B", "h": "h", "H": "H", "i": "i", "I": "I", "l": "l", "L": "L", "q": "q",
                 "Q": "Q", "p": "l", "P": "L", "e": "e", "f": "f", "d": "d", "g": "g", "F": "F", "D": "D", "G": "G",
                 "O": "O", "b1": "?", "i1": "b", "u1": "B", "i2": "h", "u2": "H", "i4": "i", "u4": "I", "i8": "l",
                 "u8": "L", "f2": "e", "f4": "f", "f8": "d", "f16": "g", "c8": "F", "c16": "D", "c32": "G",
                 "float16": "e", "half": "e", "longdouble": "g", "float128": "g", "clongdouble": "G",
                 "complex256": "G", "object": "O"}


_LOOP_SAME = {"q": "l", "Q": "L"}  # ('q' and 'Q' are 'l' and 'L' to every cast: casting='no' takes one to the other)


def _loop_safe(a, b):
    """np.can_cast(a, b, 'safe') for type codes, a weak Python scalar's kind code ("pyi" ...) as a"""
    a, b = _LOOP_SAME.get(a, a), _LOOP_SAME.get(b, b)
    if a == b:
        return True
    if a in _WEAK_TO:
        return _LOOP_KIND[b] in _WEAK_TO[a]
    ka, kb = _LOOP_KIND[a], _LOOP_KIND[b]
    if kb == "O" or ka == "b":
        return True
    if ka == "O" or kb == "b":
        return False
    sa, sb = _LOOP_SIZE[a], _LOOP_SIZE[b] // (2 if kb == "c" else 1)
    if ka in "iu" and kb in "fc":
        return sb > sa or sa == 8 and sb >= 8
    if ka == "c":
        return kb == "c" and sb >= _LOOP_SIZE[a] // 2
    if ka == "f":
        return kb in "fc" and sb >= sa
    return ka == kb and sb >= sa or ka == "u" and kb == "i" and sb > sa


def _loop_cast_ok(a, b, casting):
    """np.can_cast(a, b, casting) for type codes"""
    a, b = _LOOP_SAME.get(a, a), _LOOP_SAME.get(b, b)
    if casting == "unsafe" or a == b:
        return True
    if casting in ("no", "equiv"):
        return False
    if _loop_safe(a, b):
        return True
    return (casting == "same_kind" and "O" not in (_LOOP_KIND[a], _LOOP_KIND[b])
            and "buifc".index(_LOOP_KIND[a]) <= "buifc".index(_LOOP_KIND[b]))


def _loop_promote(a, b):
    """the type code both a (a code) and b (a code, or a weak Python scalar's) promote to, as np.result_type"""
    if b in _WEAK_TO:
        if _LOOP_KIND[a] in _WEAK_TO[b]:
            return a
        if b == "pyc" and _LOOP_KIND[a] == "f":
            return {"e": "F", "f": "F", "d": "D", "g": "G"}[a]
        return {"pyi": "l", "pyf": "d", "pyc": "D"}[b]
    for c in "?bBhHiIlLefdgFDGO":
        if _loop_safe(a, c) and _loop_safe(b, c):
            return c
    return None


def _loop_promote_operands(a, b):
    """the type code two operands' codes promote to, either a weak Python scalar's"""
    if a in _WEAK_TO and b in _WEAK_TO:
        return _loop_promote(_WEAK_DEFAULT[a], _WEAK_DEFAULT[b])
    return _loop_promote(b, a) if a in _WEAK_TO else _loop_promote(a, b)


def _loop_code(x):
    """a signature's or dtype='s entry as a loop type code (None stays None), as NumPy reads it: a dtype, a scalar
    type, a Python type or a dtype string; a byte order or a unit is NumPy's TypeError"""
    if x is None:
        return None
    if isinstance(x, type) and not issubclass(x, generic) and x in (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex):
        return {_builtins.bool: "?", _builtins.int: "l", _builtins.float: "d", _builtins.complex: "D"}[x]
    if x is float16:
        return "e"
    if isinstance(x, str):
        s = x[1:] if x[:1] in ("<", "=", "|") else x
        if x[:1] == ">" and x[1:] in ("i1", "u1", "b1", "?", "b", "B"):
            return _LOOP_CODE_OF[x[1:]]  # (a one-byte type has no byte order: '>i1' is int8, as NumPy's)
        if x[:1] == ">" and "[" not in s:
            try:
                _dtype_of(x)  # (a string no dtype reads: np.dtype's own TypeError, "data type '>int8' not understood")
            except NotImplementedError:
                pass
        if x[:1] == ">" or "[" in s:
            raise TypeError("The `dtype` and `signature` arguments to ufuncs only select the general DType and not "
                            "details such as the byte order or time unit. You can avoid this error by using the scalar "
                            "types `np.float64` or the dtype string notation.")
        if s in _LOOP_CODE_OF:
            return _LOOP_CODE_OF[s]
    d = _dtype_of(x)
    if d.char in ("q", "Q"):
        return d.char
    code = {("b", 1): "?", ("i", 1): "b", ("u", 1): "B", ("i", 2): "h", ("u", 2): "H", ("i", 4): "i", ("u", 4): "I",
            ("i", 8): "l", ("u", 8): "L", ("f", 4): "f", ("f", 8): "d", ("c", 8): "F", ("c", 16): "D"}.get((d.kind, d.itemsize))
    if code is None:
        raise NotImplementedError("ufunc loops of %s are not supported yet" % d)
    return code


def _operand_code(x, nin):
    """an operand's type code for the loop selection: an array's or NumPy scalar's dtype, a Python scalar's weak kind
    in a binary call (its default dtype in a unary one); None for an operand of no numeric dtype (object, string)"""
    if isinstance(x, (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex)) and not isinstance(x, generic):
        k = "pyb" if isinstance(x, _builtins.bool) else "pyi" if isinstance(x, _builtins.int) else \
            "pyf" if isinstance(x, _builtins.float) else "pyc"
        if nin == 1 and k == "pyi" and not -2**63 <= x < 2**63:
            # (a unary call's Python int is the array NumPy makes of it: uint64 up to 2**64, else object, #14731)
            return "L" if 0 <= x < 2**64 else "O"
        return k if nin == 2 else _WEAK_DEFAULT[k]
    d = x.dtype if isinstance(x, (ndarray, generic)) else asarray(x).dtype
    return {("b", 1): "?", ("i", 1): "b", ("u", 1): "B", ("i", 2): "h", ("u", 2): "H", ("i", 4): "i", ("u", 4): "I",
            ("i", 8): "l", ("u", 8): "L", ("f", 4): "f", ("f", 8): "d", ("c", 8): "F", ("c", 16): "D"}.get((d.kind, d.itemsize))


def _loop_signature(name, nin, dtype, signature):
    """dtype= or signature= as the loop's type codes, nin + 1 of them, each a code or None; None for neither (or a
    signature of Nones only). NumPy's errors for a malformed signature"""
    if signature is None:
        return None if dtype is None else (None,) * nin + (_loop_code(dtype),)
    if dtype is not None:
        raise TypeError("cannot specify both 'signature' and 'dtype'")
    if isinstance(signature, str):
        ins, arrow, outs = signature.partition("->")
        if not arrow:
            if len(signature) == 1:
                raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
            raise ValueError("a type-string for %s, %d typecode(s) before and 1 after the -> sign" % (name, nin))
        if len(ins) != nin or len(outs) != 1:
            raise ValueError("a type-string for %s, %d typecode(s) before and 1 after the -> sign" % (name, nin))
        if _builtins.any(c not in _LOOP_CODE_OF and c not in "SUVMmac" for c in ins + outs):
            raise ValueError("Invalid data-type for array")  # (a character that is no type code, as NumPy's)
        codes = tuple(_loop_code(c) for c in ins + outs)
    elif isinstance(signature, tuple):
        if len(signature) == 1:
            raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
        if len(signature) != nin + 1:
            raise ValueError("a type-tuple must be specified of length %d for ufunc '%s'" % (nin + 1, name))
        codes = tuple(_loop_code(c) for c in signature)
    else:
        raise TypeError("the signature object to ufunc must be a string or a tuple.")
    return None if _builtins.all(c is None for c in codes) else codes


def _resolve_loop(op, name, nin, codes, sig):
    """The loop NumPy selects for operands of type codes codes under the signature sig (nin + 1 codes or None), as a
    string of type codes, the inputs then the output:

    - only the output given (dtype=): the loop of that output whose inputs are of the type the operands promote to
      (a Python scalar weak, as np.result_type takes it); else the first loop of that output to which every input
      casts safely; else the loop of that type throughout; a binary logical ufunc's bool output its bool loop;
    - every input given: the first loop that matches;
    - one input of two given: the other's from the given type and its operand's, as np.result_type promotes them (a
      logical ufunc's bool its bool loop), but an operand of a NumPy dtype the first loop with the given type to which
      it casts safely (a comparison's 'q' and a uint64 its 'qQ' loop); a Python scalar there is weak only beside an
      operand of a NumPy dtype of its kind or a later one (a float beside a float32 array, not beside an int8 one), else
      its default dtype, but a comparison's Python int beside an integer type always, compared by value (NumPy 2.5.1's,
      in a fresh process: its dispatch cache, warm, admits more);

    then NumPy's TypeError where there is none"""
    fin, fout = sig[:nin], sig[nin]
    loops = _LOOPS[op]
    logical = op in ("logical_and", "logical_or", "logical_xor")
    if op in ("subtract", "negative") and fout == "?" and _builtins.all(f in (None, "?") for f in fin):
        raise TypeError("The numpy boolean negative, the `-` operator, is not supported, use the `~` operator or the "
                        "logical_not function instead." if op == "negative" else
                        "numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` "
                        "operator, or the logical_xor function instead.")
    want = None
    if _builtins.all(f is None for f in fin):
        if logical and fout == "?":
            want = "???"
        else:
            p = codes[0] if nin == 1 else _loop_promote_operands(codes[0], codes[1])
            p = None if p is None else _WEAK_DEFAULT.get(p, p) * nin
            if op in _LOOP_CMP and "L" in codes and _builtins.any(_LOOP_KIND.get(c) == "i" for c in codes):
                p = "".join("Q" if c == "L" else "q" for c in codes)  # (a signed int and a uint64: their exact loop)
            want = next((t for t in loops if p is not None and t[nin] == fout and t[:nin] == p), None) or \
                next((t for t in loops if t[nin] == fout and _builtins.all(_loop_safe(c, t[i]) for i, c in enumerate(codes))),
                     fout * (nin + 1))
    elif _builtins.all(f is not None for f in fin):
        want = sig
    else:
        j = fin.index(None)  # (the input not given)
        given = fin[1 - j]
        # (an output given that is the given input's type: that type throughout, the other input cast to it, as
        # NumPy's: power(int64, int8, signature=(None, 'b', 'b')) computes in int8, #14689)
        c, o = codes[j], codes[1 - j]
        if c in _WEAK_TO and not (op in _LOOP_CMP and c == "pyi" and _LOOP_KIND[given] in "iu") and (
                c == "pyb" or o in _WEAK_TO or {"b": 0, "u": 1, "i": 1, "f": 2, "c": 3}.get(_LOOP_KIND[o], 3)
                < {"pyi": 1, "pyf": 2, "pyc": 2}[c]):
            c = _WEAK_DEFAULT[c]  # (a Python scalar not weak here: its default dtype)
        p = given if given == fout else "?" if logical and given == "?" else _loop_promote(given, c) if c in _WEAK_TO \
            else next((t[j] for t in loops if t[1 - j] == given and fout in (None, t[nin]) and _loop_safe(c, t[j])), None)
        want = (p, given, fout) if j == 0 else (given, p, fout)
    loop = None if want is None or _builtins.any(w is None for w in want[:nin]) else \
        next((t for t in loops if _builtins.all(w is None or t[i] == w for i, w in enumerate(want))), None)
    if loop is None:
        if op in ("positive", "sign") and fout == "?":
            # (their bool output: NumPy's UFuncTypeError, naming the input's DType)
            c = fin[0] or _WEAK_DEFAULT.get(codes[0], codes[0])
            raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types <class "
                                  "'numpy.dtypes.%sDType'> -> <class 'numpy.dtypes.BoolDType'>"
                                  % (name, {"?": "Bool", "e": "Float16", "g": "LongDouble", "G": "CLongDouble",
                                            "O": "Object"}.get(c) or _LOOP_NAMES[c].capitalize().replace("Ui", "UI")))
        raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % name)
    return loop


def _loop_checks(op, name, nin, codes, sig, loop, casting, out):
    """NumPy's casting checks of a loop, by type codes, before anything is computed: each input into the loop (a
    Python scalar where the signature gives its type converted as it is; one of a kind the loop takes is the loop's),
    then the loop's output into out; for a loop of a type Sagebrush has no dtype for"""
    for i, c in enumerate(codes):
        if c in _WEAK_TO and (sig[i] is not None or _LOOP_KIND[loop[i]] in _WEAK_TO[c]):
            continue
        src = _WEAK_DEFAULT.get(c, c)
        if not (op in ("logical_and", "logical_or", "logical_xor") and loop[i] == "?") and not _loop_cast_ok(src, loop[i], casting):
            raise _UFuncTypeError("Cannot cast ufunc '%s' input %sfrom dtype('%s') to dtype('%s') with casting rule '%s'"
                                  % (name, "" if nin == 1 else "%d " % i, _LOOP_NAMES[src], _LOOP_NAMES[loop[i]], casting))
    o = out[0] if isinstance(out, tuple) else out
    oc = _operand_code(o, 1) if isinstance(o, ndarray) else None
    if oc is not None and not _loop_cast_ok(loop[nin], oc, casting):
        raise _UFuncTypeError("Cannot cast ufunc '%s' output from dtype('%s') to dtype('%s') with casting rule '%s'"
                              % (name, _LOOP_NAMES[loop[nin]], _LOOP_NAMES[oc], casting))


def _default_loop(op, name, args, uniform=False):
    """The loop NumPy selects for a binary call of only its operands (no dtype=, signature= or out=), as type codes,
    the inputs then the output; None where an operand has no numeric dtype (object, string). A Python scalar is weak
    (NEP 50): beside an operand of its kind or a higher one it takes that operand's type (an int an int8 array's
    int8), beside a lower one (an int beside a bool array, a float beside an int array) its default dtype, int64,
    float64 or complex128, as two Python scalars do. The loop is the first to which every operand casts safely; or,
    uniform (gcd's and lcm's), the loop of the type the operands promote to, as np.result_type promotes them, so
    two bools have none. NumPy's TypeError (uniform: its UFuncTypeError naming the operands' DTypes) where there is
    no loop (#14616, #14617)"""
    codes = [_operand_code(x, 2) for x in args]
    if None in codes:
        return None
    if uniform:
        p = _loop_promote_operands(codes[0], codes[1])
        loop = next((t for t in _LOOPS[op] if p is not None and t == p * 3), None)
        if loop is None:
            names = ["<class 'numpy.dtypes.%s'>" % {"pyb": "BoolDType", "pyi": "_PyLongDType", "pyf": "_PyFloatDType",
                                                    "pyc": "_PyComplexDType"}[c] if c in _WEAK_TO else
                     _dtype_class(_LOOP_NAMES[c]) for c in codes]
            raise _UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%s) -> None"
                                  % (name, ", ".join(names)))
        return loop
    strong = [c for c in codes if c not in _WEAK_TO]
    codes = [c if c not in _WEAK_TO or _builtins.any(_LOOP_KIND[s] in _WEAK_TO[c] for s in strong) else _WEAK_DEFAULT[c]
             for c in codes]
    loop = next((t for t in _LOOPS[op] if _builtins.all(_loop_safe(c, t[i]) for i, c in enumerate(codes))), None)
    if loop is None:
        raise TypeError("ufunc '%s' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''" % name)
    return loop


def _round_half(a):
    """a's values rounded to float16's, ties to even (an overflow inf, a subnormal kept), held in float32, which holds
    each exactly: a float16 loop's inputs where its output isn't float16 (a's float64 values rounded once, #14674);
    whether a finite value overflowed, and whether one underflowed (nonzero below float16's smallest normal, 2**-14,
    and not held exactly), as NumPy's cast reports them"""
    a = asarray(a, dtype=float64)
    with errstate(all="ignore"):
        m = absolute(a)
        e = floor(log2(m))
        e = where(exp2(e) > m, e - 1, e)  # (log2 rounded up to a power of two just above m)
        ulp = exp2(maximum(where(isfinite(e), e, 0.0), -14.0) - 10.0)
        r = rint(a / ulp) * ulp
        big = logical_and(isfinite(a), absolute(r) > 65504.0)
        tiny = logical_and(logical_and(m < 2.0 ** -14, m > 0), r != a)
        r = where(isfinite(a), where(big, copysign(inf, a), r), a)
    return asarray(r).astype(float32), _builtins.bool(asarray(big).any()), _builtins.bool(asarray(tiny).any())


def _complex_bool_loop(op, x, y=None):
    """a comparison's, logical ufunc's or isnan's ... complex loop, which the runtime doesn't have: an ordering
    lexicographic, real parts then imaginary ones, false where either operand has a NaN part (NumPy's invalid value,
    the second result, lane by lane, or None); a logical one of the operands' truth; isinf of either part, isnan of
    either, isfinite of both. An ordering is NumPy's: (xr < yr and neither imaginary part a NaN) or (xr == yr and
    xi < yi), each comparison an ordered one, so its invalid value is where it compares a NaN with <: a NaN real part,
    or equal real parts and a NaN imaginary one (1j < complex(1, nan) compares no NaN, #14674)"""
    if y is None:
        if op == "logical_not":
            return equal(x, 0), None
        f = {"isnan": isnan, "isinf": isinf, "isfinite": isfinite}[op]
        return (logical_and if op == "isfinite" else logical_or)(f(x.real), f(x.imag)), None
    if op in ("logical_and", "logical_or", "logical_xor"):
        f = {"logical_and": logical_and, "logical_or": logical_or, "logical_xor": logical_xor}[op]
        return f(not_equal(x, 0), not_equal(y, 0)), None
    if op in ("equal", "not_equal"):
        r = logical_and(equal(x.real, y.real), equal(x.imag, y.imag))
        return (r if op == "equal" else logical_not(r)), None
    xr, xi, yr, yi = x.real, x.imag, y.real, y.imag
    strict = {"less": less, "less_equal": less, "greater": greater, "greater_equal": greater}[op]
    last = {"less": less, "less_equal": less_equal, "greater": greater, "greater_equal": greater_equal}[op]
    nan_im = logical_or(isnan(xi), isnan(yi))
    first = logical_and(strict(xr, yr), logical_not(nan_im))
    eq = equal(xr, yr)
    bad = logical_or(logical_or(isnan(xr), isnan(yr)), logical_and(logical_and(logical_not(first), eq), nan_im))
    return logical_or(first, logical_and(eq, last(xi, yi))), bad


def _exact_bool_loop(op, pairs):
    """a comparison's, logical ufunc's or isnan's ... int64 or uint64 loop element by element in Python ints, each input
    cast into the loop's dtype as a C cast casts it: values past 2**53, which the runtime's arrays don't hold"""
    shape = broadcast_shapes(*[asarray(x).shape for x, _ in pairs])
    # (a zero-dimensional object array is a Python int past 2**53 (_cast_in): its value in every element)
    views = [x if x.ndim == 0 and x.dtype.kind == "O" else broadcast_to(x, shape) for x in (asarray(x) for x, _ in pairs)]
    vals = []
    for idx in _itertools.product(*[range(n) for n in shape]):
        a, b = ([_builtins.int(_scalar_cast(v[()] if v.ndim == 0 and v.dtype.kind == "O" else v[idx].item(), t))
                 for v, (_, t) in zip(views, pairs)] + [0])[:2]
        vals.append({"isnan": False, "isinf": False, "isfinite": True, "logical_not": a == 0}[op] if len(pairs) == 1 else
                    _LOOP_CMP[op](a, b) if op in _LOOP_CMP else
                    {"logical_and": _builtins.bool(a) and _builtins.bool(b), "logical_or": _builtins.bool(a) or _builtins.bool(b),
                     "logical_xor": _builtins.bool(a) != _builtins.bool(b)}[op])
    return array(vals, dtype=bool_).reshape(shape)



def select_loop(self, args, out, dtype, signature, casting):
    """The loop NumPy selects for a ufunc call from dtype= or signature=, before anything is computed: its input
    dtypes, then its output's (#14613); operands of no numeric dtype (object, string) keep dtype='s former path, in
    which the loop is dtype throughout. (args, sig, loop, loop_how): the operands (an array-like one converted once),
    the signature's type codes or None, the loop's dtypes or None, and how admit_loop admits the inputs"""
    sig = _loop_signature(self.__name__, self.nin, dtype, signature)
    loop = loop_how = None
    if sig is not None or casting in ("no", "equiv"):
        # (an array-like operand (one with __array__ ...) converted once, here: the loop is selected from the array
        # and computed on it, NumPy's one conversion, #14674)
        args = tuple(x if isinstance(x, (ndarray, generic, _builtins.bool, _builtins.int, _builtins.float, _builtins.complex,
                                          list, tuple, str, bytes)) or x is None else asarray(x) for x in args)
    if sig is not None:
        codes = [_operand_code(x, self.nin) for x in args]
        if None in codes or self._op not in _LOOPS:
            if signature is not None:
                raise NotImplementedError("ufunc '%s': signature= with an object or string operand is not supported yet"
                                          % self.__name__)
        else:
            if (self._op == "true_divide" and _builtins.any(f in ("q", "Q") for f in sig[:-1])
                    and _builtins.all(c in ("?", "b", "B", "h", "H", "i", "I", "l", "pyi", "pyb")
                                      for c, f in zip(codes, sig[:-1]) if f not in ("q", "Q"))
                    and not _builtins.any(c == "pyc" or (c in ("?", "pyb") or _LOOP_KIND.get(c) == "c") and "pyi" in codes
                                          for c, f in zip(codes, sig[:-1]) if f in ("q", "Q"))
                    and casting not in ("no", "equiv")):
                # (true_divide has no integer loop: a 'q' or 'Q' input type in the signature, the other inputs of
                # integer types (a uint64 aside), its own operand no Python complex (nor a bool or complex one
                # beside a Python int), is no constraint,
                # NumPy's ('l' is its TypeError), but under casting='no' or 'equiv'; integer operands alone divide
                # in float64)
                sig = tuple(None if f in ("q", "Q") else f for f in sig[:-1]) + sig[-1:]
                if _builtins.all(f is None for f in sig):
                    p = _loop_promote_operands(codes[0], codes[1])
                    p = _WEAK_DEFAULT.get(p, p)
                    sig = (None, None, "d" if p is None or _LOOP_KIND[p] in "biu" else p)
            lcodes = _resolve_loop(self._op, self.__name__, self.nin, codes, sig)
            # (a float16 loop of a bool output (a comparison's, isnan's ...) computed in float32 from its inputs
            # rounded to float16; any other loop of a type Sagebrush has no dtype for refused explicitly, after
            # NumPy's casting checks)
            half = "e" in lcodes and lcodes[-1] == "?"
            if _builtins.any(c in _LOOP_UNSUPPORTED for c in lcodes):
                _loop_checks(self._op, self.__name__, self.nin, codes, sig, lcodes, casting, out)
                if not half or _builtins.any(c in "gGO" for c in lcodes):
                    raise NotImplementedError("ufunc '%s': its %s->%s loop (%s) is not supported yet" % (
                        self.__name__, lcodes[:-1], lcodes[-1],
                        ", ".join(_LOOP_NAMES[c] for c in _builtins.sorted(set(lcodes) & set(_LOOP_UNSUPPORTED)))))
            # (a float16 input admitted as float64, then rounded once to float16, _round_half)
            loop = [_dtype_of(c if c in "qQ" else _LOOP_NAMES["d" if c == "e" else c]) for c in lcodes]
            loop_how = (sig[:self.nin], "unsafe" if half else casting, half and lcodes)
    elif casting in ("no", "equiv"):
        # (no dtype= or signature=: the inputs still cast to the loop their dtypes select, under the rule, as
        # NumPy's: casting='no' refuses an int8 operand of a bool and an int8's loop of int16)
        default_loop_check(self, args, casting)
    return args, sig, loop, loop_how


def admit_loop(self, args, loop, how, where=True):
    """The inputs admitted to the selected loop (_admit), how being (the signature's input types, the casting
    rule, the float16 loop's codes or False): a Python scalar whose type the signature gives converted as it is; a
    float16 loop's inputs rounded to float16, in float32. A cast that narrows a float (into float16, or an array's
    into float32) reports its overflow and underflow as NumPy's does (#14674): as 'cast', but an array's under
    where= (NumPy's buffered cast) in the ufunc's name, and not at all for isnan, isinf, isfinite and signbit,
    whose loops report nothing; a binary call's Python float only its overflow"""
    fixed, casting, half = how
    if self._op in _LOOP_CMP:
        # (a comparison's Python int whose type the signature doesn't give, beside an operand of an integer type
        # (its dtype's, or the signature's), is compared by value, as NumPy's, even out of the integer loop's
        # range; its type given, or beside a bool, it is cast into the loop, NumPy's OverflowError out of range.
        # Out of the loop's range, or past 2**53 (where the runtime's arrays hold only some values), it is kept as
        # a Python int and compute_loop compares by value, #14689, #14731)
        for i, x in enumerate(args):
            other = args[1 - i]
            if (not isinstance(x, _builtins.int) or isinstance(x, (_builtins.bool, generic)) or loop[i].kind not in "iu"
                    or isinstance(other, (_builtins.bool, _builtins.int, _builtins.float, _builtins.complex))
                    and not isinstance(other, generic) and fixed[1 - i] is None):
                continue
            if not iinfo(loop[i]).min <= x <= iinfo(loop[i]).max:
                if fixed[i] is not None or _LOOP_KIND.get(fixed[1 - i] or _operand_code(other, 2)) not in ("i", "u"):
                    continue  # (NumPy's OverflowError, _cast_in's)
            elif -2**53 <= x <= 2**53:
                continue
            y = self._cast_in(other, 1 - i, loop[1 - i], casting, fixed[1 - i] is not None)
            return [(x, None), y] if i == 0 else [y, (x, None)]
    x = args[0]
    if (self.nin == 1 and self._op in ("isnan", "isinf", "isfinite", "logical_not") and loop[0].kind in "iu"
            and isinstance(x, _builtins.int) and not isinstance(x, (_builtins.bool, generic)) and not -2**53 <= x <= 2**53):
        # (a Python int past 2**53, which the runtime's arrays don't hold, into an integer loop: NumPy's
        # OverflowError past uint64, else the answer from its value, compute_loop)
        if not -2**63 <= x < 2**64:
            # (an object operand, NumPy's: its cast into an integer loop refused under the casting rule, else the
            # C conversion's OverflowError, #14731)
            if casting != "unsafe":
                raise _UFuncTypeError("Cannot cast ufunc '%s' input from dtype('O') to %r with casting rule '%s'"
                                      % (self.__name__, loop[0], casting))
            raise OverflowError("Python int too large to convert to C long")
        return [(x, None)]
    pairs = self._admit(args, loop[:-1], casting, [f is not None for f in fixed])
    for i, ((x, t), a) in enumerate(zip(pairs, args)):
        arr = isinstance(x, ndarray) and x.ndim and not isinstance(a, generic)  # (an array (a list too), not yet cast)
        if half and half[i] == "e":
            x, over, under = _round_half(x)
            pairs[i] = (x, t)
        elif arr and _narrows(x.dtype, t):
            over, under = _f32_cast_flags(x, t)
        else:
            continue
        if self.nin == 2 and isinstance(a, (_builtins.int, _builtins.float, _builtins.complex)) and not isinstance(a, generic):
            under = False
        name = "cast" if not arr or where is True else None if self._op in ("isnan", "isinf", "isfinite", "signbit") \
            else self.__name__
        if name is not None:
            _cast_report(name, over=over, under=under)  # (each operand's cast its own report, as NumPy's)
    return pairs

def compute_loop(self, pairs, where=True):
    """The ufunc of the admitted (array, dtype) pairs in their loop (_apply_cast); a comparison's or logical
    ufunc's complex loop, or its int64 or uint64 loop past 2**53, which the runtime doesn't have, computed here; any
    other complex loop the runtime doesn't have (arccosh's, tan's ...) refused explicitly. A complex ordering's
    invalid value is reported for the lanes where= computes only"""
    op = self._op
    boolean = (op in _LOOP_CMP or op in ("logical_and", "logical_or", "logical_xor") if self.nin == 2
               else op in ("isnan", "isinf", "isfinite", "logical_not"))
    if self.nin == 1 and pairs[0][1] is None:
        # (a Python int past 2**53 (admit_loop): an integer is finite, not a NaN, and logical_not its being 0)
        x = pairs[0][0]
        return bool_({"isnan": False, "isinf": False, "isfinite": True, "logical_not": x == 0}[op])
    # (a comparison's operand past 2**53 in an integer loop, which the runtime's arrays don't hold: a Python int
    # (admit_loop), or a NumPy scalar's value held as an object (_cast_in), as a Python int)
    ints = [x if t is None else _builtins.int(_scalar_cast(x[()], t))
            if op in _LOOP_CMP and t.kind in "iu" and isinstance(x, ndarray) and x.ndim == 0 and x.dtype.kind == "O"
            else None for x, t in pairs] if self.nin == 2 else [None]
    if None not in ints:
        return bool_(_LOOP_CMP[op](ints[0], ints[1]))
    if _builtins.any(v is not None for v in ints):
        # (a comparison of an operand with such an int: the other cast into the loop first, its cast's errors and
        # warnings NumPy's (a NaN into an int8 loop its invalid value, #14731); then compared with the int by
        # value, which the runtime does exactly (NumPy's answer, element by element, #14731), but an int out of
        # the loop's range is above every value the other holds in it, or below every one; where the other's cast
        # goes past 2**53 too (an int8 -2 into uint64), element by element in Python ints, as _exact_bool_loop)
        i = 0 if ints[0] is not None else 1
        x, (y, t) = ints[i], pairs[1 - i]
        y = asarray(y)
        if y.dtype != t:
            try:
                y = y.astype(t)
            except NotImplementedError:
                vals = [_builtins.int(_scalar_cast(v, t)) for v in y.ravel().tolist()]
                return array([_LOOP_CMP[op](x, v) if i == 0 else _LOOP_CMP[op](v, x) for v in vals],
                             dtype=bool_).reshape(y.shape)
        if not iinfo(t).min <= x <= iinfo(t).max:
            s = 1 if x > 0 else -1
            return full(y.shape, _LOOP_CMP[op](s, 0) if i == 0 else _LOOP_CMP[op](0, s), dtype=bool_)
        return self._apply([x, y] if i == 0 else [y, x])
    try:
        return self._apply_cast(pairs)
    except TypeError as e:
        if "not supported for complex input" not in str(e):
            raise
        if boolean:
            r, bad = _complex_bool_loop(op, *[asarray(x).astype(t) for x, t in pairs])
            if bad is not None:
                _fp_report(self.__name__, invalid=_builtins.bool(asarray(logical_and(bad, where)).any()))
            return r
        raise NotImplementedError("ufunc '%s': its %s loop is not supported yet" % (self.__name__, pairs[0][1])) from None
    except NotImplementedError as e:
        if op == "power" and pairs[1][1].kind == "i" and "beyond 2**53" in str(e):
            # (an integer power's negative exponent is NumPy's ValueError, whatever the other elements' powers:
            # before the refusal of a wide int64 power, #14689)
            e1, t1 = asarray(pairs[1][0]), pairs[1][1]
            try:
                neg = _builtins.bool((e1.astype(t1) < 0).any())
            except NotImplementedError:
                # (an exponent past 2**53 (a Python int or NumPy scalar held as an object, _cast_in), by value)
                neg = _builtins.any(_builtins.int(_scalar_cast(v, t1)) < 0 for v in e1.ravel().tolist())
            if neg:
                raise ValueError("Integers to negative integer powers are not allowed.") from None
        if not boolean and "beyond 2**53" in str(e) and _builtins.all(asarray(x).ndim == 0 for x, _ in pairs):
            # (scalar operands past 2**53 (_cast_in): computed as NumPy scalars of the loop's types, which hold
            # them, a C integer's wrapping, #14731)
            return self._apply([_scalar_cast(x[()], t) for x, t in pairs])
        if not (boolean and "beyond 2**53" in str(e)):
            raise
        return _exact_bool_loop(op, pairs)

def default_loop_check(self, args, casting):
    """casting='no' or 'equiv' without dtype= or signature=: each input refused, before computing, where its dtype
    isn't its loop's, the loop its operands' dtypes select, a Python scalar's by NumPy's promotion (weak), and a
    Python int, float or complex under 'equiv' unless the loop is of its default dtype (a comparison's Python int
    beside an integer type compared by value, NumPy's: never), as NumPy's (#14674)"""
    op = self._op
    codes = ["?" if c == "pyb" else c for c in (_operand_code(x, self.nin) for x in args)]
    if (None in codes or op not in _LOOPS
            or op in ("logical_and", "logical_or", "logical_xor")
            or op in ("positive", "sign", "negative", "subtract") and _builtins.all(c == "?" for c in codes)):
        return  # (a logical ufunc takes any input; a bool loop that isn't there is its own refusal, later)
    if _builtins.any(c in _WEAK_TO for c in codes):
        p = _loop_promote_operands(codes[0], codes[1])
        if p is None:
            return
        for c, x in zip(codes, args):
            if c == "pyi" and _LOOP_KIND[p] in "iu" and not (op in _LOOP_CMP and _builtins.any(_LOOP_KIND.get(o) in ("i", "u") for o in codes)):
                info = iinfo(_dtype_of(_LOOP_NAMES[p]))
                if not info.min <= x <= info.max:
                    raise _int_out_of_bounds(x, _dtype_of(_LOOP_NAMES[p]))  # (its conversion first, as NumPy's)
        for c in codes:
            if (c in _WEAK_TO and casting == "equiv" and _LOOP_SAME.get(p, p) != _WEAK_DEFAULT[c]
                    and not (op in _LOOP_CMP and c == "pyi" and _LOOP_KIND[p] in "iu")):
                raise TypeError("cannot cast Python %s to %s under the casting rule 'equiv'"
                                % ({"pyi": "int", "pyf": "float", "pyc": "complex"}[c], _LOOP_NAMES[p]))
        codes = [p if c in _WEAK_TO else c for c in codes]
    L = next((t for t in _LOOPS[op] if _builtins.all(_loop_safe(c, t[i]) for i, c in enumerate(codes))), None)
    if L is None or "O" in L:
        return  # (no loop for them: the runtime's own refusal)
    for i, c in enumerate(codes):
        if _LOOP_SAME.get(c, c) != _LOOP_SAME.get(L[i], L[i]):
            raise _UFuncTypeError("Cannot cast ufunc '%s' input %sfrom dtype('%s') to dtype('%s') with casting rule '%s'"
                                  % (self.__name__, "" if self.nin == 1 else "%d " % i, _LOOP_NAMES[c], _LOOP_NAMES[L[i]], casting))


# (C code in NumPy, as the ufunc's methods they were are: no frame a warning is attributed to, and this module's helpers,
# called from them, inside them as numpy's own helpers are, sys._sagebrush_warning_frame)
for _f in (_set_loops, _loop_safe, _loop_cast_ok, _loop_promote, _loop_promote_operands, _loop_code, _operand_code,
           _loop_signature, _resolve_loop, _loop_checks, _round_half, _complex_bool_loop, _exact_bool_loop, select_loop,
           admit_loop, compute_loop, default_loop_check):
    _stands_for_c(_f, True)
del _f
