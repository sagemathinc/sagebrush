# A ufunc computes in the inner loop NumPy selects from dtype=, from signature= (a tuple with None entries, or a
# type string), and from the inputs when out= has another dtype: the inputs are cast to the loop's input types, the
# operation runs in the loop, and its output is cast into out under the casting rule (default same_kind). The loop
# is shown by the result's dtype and value (a float32 loop's result is a float32 value even in a float64 out). A
# selection that finds no loop is a TypeError (its class only: NumPy's message depends on its dispatch cache), a
# refused cast a UFuncTypeError with NumPy's message (#14613; found by the NumPy differential fuzzer, #14608).
import numpy as np
import warnings


def show(label, f, out=None):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            res = "ok %r %s" % (r, getattr(r, "dtype", type(r).__name__))
        except TypeError as e:
            # (a missing loop's class and message are NumPy's dispatch cache's: a TypeError, no more)
            res = "TypeError (no loop)" if "loop" in str(e) else "%s: %s" % (type(e).__name__, e)
        except Exception as e:
            res = "%s: %s" % (type(e).__name__, e)
    print(label, "->", res, sorted(set(str(x.message) for x in w)))
    if out is not None:
        print("   out:", repr(out), out.dtype)


def filled(shape, dt, v=7):
    o = np.zeros(shape, dt)
    o[...] = v
    return o


i8 = np.array([100, -3], np.int8)
u8 = np.array([1, 2], np.uint8)
i16 = np.array([0, 2], np.int16)
i64 = np.array([3, -4])
f32 = np.array([0.1, 0.5], np.float32)
pos8 = np.array([100, 3], np.int8)
fpos = np.array([1.5, 2.25])
f64 = np.array([1.5, -2.5])
c64 = np.array([3 + 4j, -1j], np.complex64)
c128 = np.array([3 + 4j, -1j])
b = np.array([True, False])

print("== the fuzzer's reproductions")
# (the fuzzer's arccosh of an int16 0 under signature=(None, complex128) needs complex arccosh, which Sagebrush
# doesn't have yet: it is refused explicitly (NotImplementedError); sqrt's complex loop shows the same selection)
show("sqrt int16 signature (None, complex128)", lambda: np.sqrt(np.array([-4, 0], dtype=np.int16), signature=(None, np.complex128)))
show("sqrt int16 signature (None, complex64)", lambda: np.sqrt(np.array([-4, 0], dtype=np.int16), signature=(None, np.complex64)))
show("fmin uint8 False signature (None, None, float64)", lambda: np.fmin(np.array([3], dtype=np.uint8), False, signature=(None, None, np.float64)))
show("fmin uint8 [1, 2] False signature (None, None, float64)", lambda: np.fmin(np.array([1, 2], dtype=np.uint8), False, signature=(None, None, np.float64)))
o = np.zeros(())
r = np.cosh(np.array(1.0), out=o, dtype=np.float32)
# (the float32 loop's result held in the float64 out: a float32 value, not float64's cosh(1.0); its last bit is the
# float32 cosh's, which isn't this program's)
print("cosh 1.0 dtype float32 into a float64 out ->", r is o, o.dtype, bool(o == np.float64(np.float32(o))), bool(o != np.cosh(1.0)))
o = np.zeros(())
show("cosh 0.5 dtype float32 into a float64 out", lambda: np.cosh(np.array(0.5), out=o, dtype=np.float32), o)

print("== dtype= selects the loop by its output: the inputs cast to it, computed in it")
show("add int8 dtype float32", lambda: np.add(i8, i8, dtype=np.float32))
show("add int8 dtype int16", lambda: np.add(i8, i8, dtype=np.int16))
show("multiply int8 dtype float64", lambda: np.multiply(i8, i8, dtype=np.float64))
show("subtract uint8 dtype int64", lambda: np.subtract(u8, np.uint8(5), dtype=np.int64))
show("true_divide int64 dtype float32", lambda: np.true_divide(i64, 3, dtype=np.float32))
show("true_divide int64 dtype complex64", lambda: np.true_divide(i64, 3, dtype=np.complex64))
show("sqrt int8 dtype float32", lambda: np.sqrt(pos8, dtype=np.float32))
show("sqrt float64 dtype float32", lambda: np.sqrt(fpos, dtype=np.float32))
show("sqrt float64 dtype complex128", lambda: np.sqrt(f64, dtype=np.complex128))
show("sqrt float64 dtype complex64", lambda: np.sqrt(f64, dtype=np.complex64))
show("exp float32 dtype float64", lambda: np.exp(f32, dtype=np.float64))
show("sin float32 dtype float64", lambda: np.sin(f32, dtype=np.float64))
show("log int16 dtype complex128", lambda: np.log(i16 + 1, dtype=np.complex128))
show("absolute complex128 dtype float64 (its complex loop)", lambda: np.absolute(c128, dtype=np.float64))
show("absolute complex64 dtype float32", lambda: np.absolute(c64, dtype=np.float32))
show("absolute complex128 dtype float32", lambda: np.absolute(c128, dtype=np.float32))
show("absolute complex128 dtype float32 unsafe (the float32 loop)", lambda: np.absolute(c128, dtype=np.float32, casting="unsafe"))
show("absolute complex64 dtype float64", lambda: np.absolute(c64, dtype=np.float64))
show("negative uint8 dtype int16", lambda: np.negative(u8, dtype=np.int16))
show("square int8 dtype int64", lambda: np.square(i8, dtype=np.int64))
show("power int8 -1 dtype float64", lambda: np.power(i8, -1, dtype=np.float64))
show("maximum int8 float32 dtype float64", lambda: np.maximum(i8, f32, dtype=np.float64))
show("fmax uint8 bool dtype float32", lambda: np.fmax(u8, b, dtype=np.float32))
show("floor_divide int16 dtype float32", lambda: np.floor_divide(i16, 3, dtype=np.float32))
show("remainder int64 dtype float64", lambda: np.remainder(i64, 3, dtype=np.float64))
show("arctan2 int8 dtype float32", lambda: np.arctan2(i8, 3, dtype=np.float32))
show("hypot int8 dtype float32", lambda: np.hypot(i8, 3, dtype=np.float32))
show("left_shift int8 dtype int64", lambda: np.left_shift(i8, 2, dtype=np.int64))
show("bitwise_and bool int8 dtype int16", lambda: np.bitwise_and(b, i8, dtype=np.int16))
show("less int8 float64 dtype bool", lambda: np.less(i8, f64, dtype=np.bool_))
show("isnan float32 dtype bool", lambda: np.isnan(f32, dtype=np.bool_))
show("logical_and float64 dtype bool", lambda: np.logical_and(f64, 0.0, dtype=np.bool_))
show("python scalars dtype float32", lambda: np.add(1, 2, dtype=np.float32))
show("unary python int dtype float32", lambda: np.sqrt(2, dtype=np.float32))
show("python type float as dtype", lambda: np.add(i8, i8, dtype=float))
show("python type complex as dtype", lambda: np.add(i8, i8, dtype=complex))
show("dtype string 'f4'", lambda: np.add(i8, i8, dtype="f4"))
show("dtype string 'float32'", lambda: np.add(i8, i8, dtype="float32"))

print("== signature= as a tuple with None entries, or a type string")
show("add int8 (float32, None, None)", lambda: np.add(i8, i8, signature=(np.float32, None, None)))
show("add int8 (None, float32, None)", lambda: np.add(i8, i8, signature=(None, np.float32, None)))
show("add int8 (None, None, float32)", lambda: np.add(i8, i8, signature=(None, None, np.float32)))
show("add int8 ('f4', 'f4', None)", lambda: np.add(i8, i8, signature=("f4", "f4", None)))
show("add int8 'ff->f'", lambda: np.add(i8, i8, signature="ff->f"))
show("add int8 'dd->d'", lambda: np.add(i8, i8, signature="dd->d"))
show("add int8 'bb->b'", lambda: np.add(i8, i8, signature="bb->b"))
show("add int8 'hh->h'", lambda: np.add(i8, i8, signature="hh->h"))
show("add int8 'ff->d'", lambda: np.add(i8, i8, signature="ff->d"))
show("add int8 (float32, float64, None)", lambda: np.add(i8, i8, signature=(np.float32, np.float64, None)))
show("add int8 (None, None, None)", lambda: np.add(i8, i8, signature=(None, None, None)))
show("add int8 float64 (float32, None, None)", lambda: np.add(i8, f64, signature=(np.float32, None, None)))
show("add float64 int8 (None, int16, None)", lambda: np.add(f64, i8, signature=(None, np.int16, None)))
show("add uint8 int8 (uint8, None, None)", lambda: np.add(u8, i8, signature=(np.uint8, None, None)))
show("add int8 uint8 (uint8, None, None)", lambda: np.add(i8, u8, signature=(np.uint8, None, None)))
show("add bool uint8 (uint8, None, None)", lambda: np.add(b, u8, signature=(np.uint8, None, None)))
show("add int8 python int (None, int16, None)", lambda: np.add(i8, 300, signature=(None, np.int16, None)))
show("add int8 python float (int8, None, None)", lambda: np.add(i8, 1.5, signature=(np.int8, None, None)))
show("multiply float32 python complex (float32, None, None)", lambda: np.multiply(f32, 2j, signature=(np.float32, None, None)))
show("subtract int8 (None, None, float64)", lambda: np.subtract(i8, i8, signature=(None, None, np.float64)))
show("power int8 -1 (None, None, float64)", lambda: np.power(i8, -1, signature=(None, None, np.float64)))
show("power float64 (None, None, complex128)", lambda: np.power(f64, 0.5, signature=(None, None, np.complex128)))
show("sqrt int8 (None, float32)", lambda: np.sqrt(pos8, signature=(None, np.float32)))
show("sqrt float64 (None, complex64)", lambda: np.sqrt(f64, signature=(None, np.complex64)))
show("sqrt float64 'F->F'", lambda: np.sqrt(f64, signature="F->F"))
show("sqrt float64 'f->f' unsafe", lambda: np.sqrt(fpos, signature="f->f", casting="unsafe"))
show("sqrt int8 (int64, None)", lambda: np.sqrt(i8, signature=(np.int64, None)))
show("absolute complex128 (None, float64)", lambda: np.absolute(c128, signature=(None, np.float64)))
show("absolute complex128 'd->d'", lambda: np.absolute(c128, signature="d->d"))
show("absolute complex128 'd->d' unsafe", lambda: np.absolute(c128, signature="d->d", casting="unsafe"))
show("sign complex128 (None, float64)", lambda: np.sign(c128, signature=(None, np.float64)))
show("negative bool (None, int8)", lambda: np.negative(b, signature=(None, np.int8)))
show("positive bool (None, int8)", lambda: np.positive(b, signature=(None, np.int8)))
show("square bool (None, bool)", lambda: np.square(b, signature=(None, np.bool_)))
show("floor int8 (None, float64)", lambda: np.floor(i8, signature=(None, np.float64)))
show("invert bool (None, int8)", lambda: np.invert(b, signature=(None, np.int8)))
show("less int8 float64 (float32, float32, None)", lambda: np.less(i8, f64, signature=(np.float32, np.float32, None)))
show("less int8 float64 (float32, None, None)", lambda: np.less(i8, f64, signature=(np.float32, None, None)))
show("less int8 float64 (None, None, float64)", lambda: np.less(i8, f64, signature=(None, None, np.float64)))
show("less int8 uint64 dtype bool (the exact int64-uint64 loop)", lambda: np.less(i8, np.array([2**63, 5], np.uint64), dtype=np.bool_, casting="no"))
show("less int64 uint64 (None, None, bool)", lambda: np.less(i64, np.array([3, 5], np.uint64), signature=(None, None, np.bool_)))
show("equal int8 int8 'dd->?'", lambda: np.equal(i8, i8, signature="dd->?"))
show("isnan float64 (float32, None)", lambda: np.isnan(f64, signature=(np.float32, None)))
show("isnan float64 (None, float64)", lambda: np.isnan(f64, signature=(None, np.float64)))
show("signbit complex128 (None, bool)", lambda: np.signbit(c128, signature=(None, np.bool_)))
show("logical_and float64 (float64, float64, None)", lambda: np.logical_and(f64, 0.0, signature=(np.float64, np.float64, None)))
show("logical_and int8 (bool, bool, None) casting no", lambda: np.logical_and(i8, i8, signature=(np.bool_, np.bool_, None), casting="no"))
show("logical_or int16 bool (None, int16, None)", lambda: np.logical_or(i16, b, signature=(None, np.int16, None)))
show("logical_or int8 int16 (None, int16, None)", lambda: np.logical_or(i8, i16, signature=(None, np.int16, None)))
show("logical_xor int8 bool (bool, None, None)", lambda: np.logical_xor(i8, b, signature=(np.bool_, None, None)))
show("logical_and float64 (None, None, float64)", lambda: np.logical_and(f64, 0.0, signature=(None, None, np.float64)))
show("bitwise_and int8 (None, None, float64)", lambda: np.bitwise_and(i8, 1, signature=(None, None, np.float64)))
show("left_shift float64 (None, None, int64)", lambda: np.left_shift(f64, 1, signature=(None, None, np.int64)))
show("left_shift float64 (None, None, int64) unsafe", lambda: np.left_shift(f64, 1, signature=(None, None, np.int64), casting="unsafe"))
show("floor_divide int8 (None, None, complex128)", lambda: np.floor_divide(i8, 1, signature=(None, None, np.complex128)))
show("python scalars (None, None, float32)", lambda: np.add(1, 2, signature=(None, None, np.float32)))
show("numpy scalar and python float (None, None, float32)", lambda: np.add(np.int8(1), 2.5, signature=(None, None, np.float32)))
show("unary python int (None, float32)", lambda: np.sqrt(2, signature=(None, np.float32)))
show("unary python int (None, complex128)", lambda: np.sqrt(-2, signature=(None, np.complex128)))
show("python types in a signature", lambda: np.add(i8, i8, signature=(float, None, None)))
show("python int type in a signature", lambda: np.add(i8, i8, signature=(int, None, None)))
show("where= with a signature", lambda: np.add(i8, i8, signature=(None, None, np.float32), where=[True, False], out=filled(2, np.float32)))
show("list operands", lambda: np.add([1, 2], [3, 4], signature=(None, None, np.float32)))

print("== a Python scalar beside an array: weak in the selection; converted as it is where the signature gives its type")
show("less uint8 1.0001 (None, None, bool): the float64 loop", lambda: np.less(u8, 1.0001, signature=(None, None, np.bool_)))
show("equal bool 1.0001 (None, None, bool)", lambda: np.equal(b, 1.0001, signature=(None, None, np.bool_)))
show("equal bool python int (None, None, bool)", lambda: np.equal(b, 1, signature=(None, None, np.bool_)))
show("maximum bool python float (None, None, bool)", lambda: np.maximum(b, 1.5, signature=(None, None, np.bool_)))
show("add uint8 python float dtype float32", lambda: np.add(u8, 1.0001, dtype=np.float32))
show("less int8 2.5 'bb->?'", lambda: np.less(np.array([2, 3, 0], np.int8), 2.5, signature="bb->?"))
show("less int8 2.5 'bb->?' casting no", lambda: np.less(np.array([2, 3, 0], np.int8), 2.5, signature="bb->?", casting="no"))
show("add int8 2.5 'bb->b'", lambda: np.add(np.array([2, 3, 0], np.int8), 2.5, signature="bb->b"))
show("less int8 300 'bb->?'", lambda: np.less(i8, 300, signature="bb->?"))
show("less int8 1j 'bb->?'", lambda: np.less(i8, 1j, signature="bb->?"))
show("add uint8 -1 (None, uint8, None)", lambda: np.add(u8, -1, signature=(None, np.uint8, None)))

print("== loops computed beside the runtime's: complex orderings, float16 comparisons, uint64 comparisons")
cx = np.array([1 + 1j, complex(1, np.nan), complex(np.nan, 0), 2, 1 + 2j, 3 - 1j])
cy = np.array([1 + 2j, 2 + 0j, 1 + 0j, complex(2, np.nan), 1 + 1j, 3 - 1j])
for name in ("less", "less_equal", "greater", "greater_equal", "equal", "not_equal"):
    show("%s complex 'DD->?'" % name, lambda: getattr(np, name)(cx, cy, signature="DD->?"))
show("less float64 'FF->?'", lambda: np.less(f64, -f64, signature="FF->?"))
show("logical_and complex 'DD->?'", lambda: np.logical_and(cx, np.array([0, 1, 0j, 1j, 0, 2]), signature="DD->?"))
show("isinf complex (complex128, None)", lambda: np.isinf(np.array([np.inf, 1, complex(1, np.inf)]), signature=(np.complex128, None)))
show("isnan float64 (complex64, None)", lambda: np.isnan(f64, signature=(np.complex64, None)))
show("less float64 'ee->?' (float16 rounding)", lambda: np.less(np.array([1.0, 2049.0, 70000.0]), np.array([1.0001, 2050.0, 1e9]), signature="ee->?"))
show("equal float64 'ee->?' (float16 rounding)", lambda: np.equal(np.array([1.0, 2049.0, 0.1]), np.array([1.0001, 2048.0, 0.10001]), signature="ee->?"))
show("isinf float64 'e->?' (float16 overflow)", lambda: np.isinf(np.array([65504.0, 65519.0, 65520.0, -1e6]), signature="e->?"))
show("equal int8 int16 'LL->?' unsafe", lambda: np.equal(i8, np.array([100, -3], np.int16), signature="LL->?", casting="unsafe"))
show("less int8 int64 'LL->?' unsafe", lambda: np.less(i8, i64, signature="LL->?", casting="unsafe"))
show("isnan int64 'L->?' unsafe", lambda: np.isnan(i64, signature="L->?", casting="unsafe"))
show("add int8 dtype float16 casting safe", lambda: np.add(i64, i64, dtype="float16", casting="safe"))

print("== casting='no' and 'equiv' without dtype=: the inputs into their loop")
show("add int8 uint8 casting no", lambda: np.add(i8, u8, casting="no"))
show("add int8 int8 casting no", lambda: np.add(i8, i8, casting="no"))
show("square bool casting no", lambda: np.square(b, casting="no"))
show("sqrt float32 casting equiv", lambda: np.sqrt(f32, casting="equiv"))
show("less int64 uint64 casting no", lambda: np.less(i64, np.array([3, 5], np.uint64), casting="no"))
o = filled(2, np.float64); show("add int8 int16 into float64 casting no", lambda: np.add(i8, i16, out=o, casting="no"), o)

print("== bool loops refused for subtract and negative")
show("subtract bool (None, None, bool)", lambda: np.subtract(b, b, signature=(None, None, np.bool_)))
show("subtract bool '??->?'", lambda: np.subtract(b, b, signature="??->?"))
show("negative bool (None, bool)", lambda: np.negative(b, signature=(None, np.bool_)))
show("negative int8 dtype bool", lambda: np.negative(i8, dtype=np.bool_))
show("positive int8 dtype bool", lambda: np.positive(i8, dtype=np.bool_))
show("sign float64 (None, bool)", lambda: np.sign(f64, signature=(None, np.bool_)))
show("subtract bool 'dd->?'", lambda: np.subtract(b, b, signature="dd->?"))

print("== the casting rule on the inputs: UFuncTypeError, no value computed")
show("add float64 dtype int64", lambda: np.add(f64, 1, dtype=np.int64))
show("add float64 dtype int32 unsafe", lambda: np.add(f64, 1, dtype=np.int32, casting="unsafe"))
show("add int8 python float (None, None, int8)", lambda: np.add(i8, 1.5, signature=(None, None, np.int8)))
show("add int8 python int 300 (None, None, int8)", lambda: np.add(i8, 300, signature=(None, None, np.int8)))
show("add int8 python int 300 (None, None, int16)", lambda: np.add(i8, 300, signature=(None, None, np.int16)))
show("add int8 bool (None, None, bool)", lambda: np.add(i8, b, signature=(None, None, np.bool_)))
show("sqrt int8 casting no", lambda: np.sqrt(i8, signature=(None, np.float64), casting="no"))
show("sqrt int8 casting equiv", lambda: np.sqrt(i8, signature=(None, np.float64), casting="equiv"))
show("sqrt int8 casting safe", lambda: np.sqrt(pos8, signature=(None, np.float64), casting="safe"))
show("sqrt float64 casting no", lambda: np.sqrt(fpos, signature=(None, np.float64), casting="no"))
show("sqrt float64 (None, float32) safe", lambda: np.sqrt(f64, signature=(None, np.float32), casting="safe"))
show("add int64 float32 dtype float32 safe", lambda: np.add(i64, f32, dtype=np.float32, casting="safe"))
show("add uint8 dtype int8 same_kind", lambda: np.add(u8, u8, dtype=np.int8))
show("add int8 dtype uint8 same_kind", lambda: np.add(i8, i8, dtype=np.uint8))
show("add int8 dtype uint8 unsafe", lambda: np.add(i8, i8, dtype=np.uint8, casting="unsafe"))
show("multiply complex128 dtype float64", lambda: np.multiply(c128, 2, dtype=np.float64))
show("multiply complex128 dtype float64 unsafe", lambda: np.multiply(c128, 2, dtype=np.float64, casting="unsafe"))

print("== out= of another dtype: computed in the loop, then cast into out under the rule")
o = filled(2, np.float64); show("add int8 into float64 (int8 loop wraps)", lambda: np.add(i8, i8, out=o), o)
o = filled(2, np.float64); show("sin float32 into float64", lambda: np.sin(f32, out=o), o)
o = filled(2, np.float64); show("multiply float32 into float64", lambda: np.multiply(f32, f32, out=o), o)
o = filled(2, np.float64); show("add int8 dtype float32 into float64", lambda: np.add(i8, i8, dtype=np.float32, out=o), o)
o = filled(2, np.float64); show("true_divide int8 dtype float32 into float64", lambda: np.true_divide(i8, 3, dtype=np.float32, out=o), o)
o = filled(2, np.float32); show("sqrt float64 'F->F' into float32", lambda: np.sqrt(f64, signature="F->F", out=o), o)
o = filled(2, np.float32); show("sqrt float64 'F->F' into float32 unsafe", lambda: np.sqrt(f64, signature="F->F", out=o, casting="unsafe"), o)
o = filled(2, np.int16); show("add int8 dtype float32 into int16", lambda: np.add(i8, i8, dtype=np.float32, out=o), o)
o = filled(2, np.int16); show("add int8 dtype float32 into int16 unsafe", lambda: np.add(i8, i8, dtype=np.float32, out=o, casting="unsafe"), o)
o = filled(2, np.int8); show("add int8 (None, None, int16) into int8", lambda: np.add(i8, i8, signature=(None, None, np.int16), out=o), o)
o = filled(2, np.complex64); show("absolute complex128 dtype float64 into complex64", lambda: np.absolute(c128, dtype=np.float64, out=o), o)
o = filled(2, np.float64); show("fmin uint8 False (None, None, float32) into float64", lambda: np.fmin(u8, False, signature=(None, None, np.float32), out=o), o)
o = filled(2, np.float32); show("cosh float64 dtype float32 into float32", lambda: np.cosh(np.array([0.5, 0.125]), dtype=np.float32, out=o), o)
o = filled(2, np.float64); show("exp float64 dtype float32 into float64", lambda: np.exp(np.array([0.5, 0.125]), dtype=np.float32, out=o), o)
o = filled(2, np.int8); show("less (None, None, bool) into int8", lambda: np.less(i8, f64, signature=(None, None, np.bool_), out=o), o)
o = filled(2, np.int8); show("less (None, None, bool) into int8 unsafe", lambda: np.less(i8, f64, signature=(None, None, np.bool_), out=o, casting="unsafe"), o)
o = filled(2, np.int64); show("an input cast error before out's", lambda: np.add(f64, f64, dtype=np.float32, out=o, casting="safe"), o)

print("== malformed signatures")
show("both dtype and signature", lambda: np.add(i8, i8, signature=(None, None, "f4"), dtype="f8"))
show("a tuple of two for a binary ufunc", lambda: np.add(i8, i8, signature=(None, None)))
show("a tuple of four", lambda: np.add(i8, i8, signature=("f4", "f4", "f4", "f4")))
show("a tuple of one", lambda: np.add(i8, i8, signature=("f8",)))
show("a one-character string", lambda: np.add(i8, i8, signature="f"))
show("a string without ->", lambda: np.add(i8, i8, signature="f8"))
show("a string with the wrong counts", lambda: np.add(i8, i8, signature="f->f"))
show("a unary ufunc's string with the wrong counts", lambda: np.sqrt(i8, signature="ff->f"))
show("a list", lambda: np.add(i8, i8, signature=[None, None, "f4"]))
show("a dtype as the signature", lambda: np.add(i8, i8, signature=np.dtype("f4")))
show("a scalar type as the signature", lambda: np.add(i8, i8, signature=np.float32))
show("an unknown type name", lambda: np.add(i8, i8, signature=("f4", "f4", "xyz")))
show("a non-native byte order", lambda: np.add(i8, i8, signature=(None, None, ">f8")))
show("a non-native byte order as dtype", lambda: np.add(i8, i8, dtype=">f8"))
show("a native byte order", lambda: np.add(i8, i8, signature=(None, None, "<f8")))

print("== a comparison's Python int against an integer array, by value under dtype=bool and bool signatures (#14689)")
# (the int's type not given and the other operand's an integer type: compared by value, as without dtype=, even out of
# the loop type's range or past 2**53; its type given, or beside a bool array, it is cast into the loop: OverflowError
# out of range, its class only where NumPy's message is the C conversion's)


def show_class(label, f):
    try:
        r = f()
        res = "ok %r %s" % (r, getattr(r, "dtype", type(r).__name__))
    except Exception as e:
        res = type(e).__name__
    print(label, "->", res)


u8r = np.array([0, 1, 7, 3, 100], np.uint8)
i8r = np.array([0, 1, 7, -2, 100], np.int8)
u64r = np.array([0, 1, 2**53, 5], np.uint64)
i64r = np.array([0, 1, -2**53, 5])
for name in ("equal", "not_equal", "less", "less_equal", "greater", "greater_equal"):
    f = getattr(np, name)
    for x in (-2, -1, 256, 300, -129, 128, 2**64, -2**64, 2**70, -2**70):
        show("%s(%d, uint8, dtype=bool)" % (name, x), lambda: f(x, u8r, dtype=bool))
        show("%s(uint8, %d, dtype=bool)" % (name, x), lambda: f(u8r, x, dtype=bool))
        show("%s(int8, %d, (None, None, bool))" % (name, x), lambda: f(i8r, x, signature=(None, None, np.bool_)))
        show("%s(%d, int8, (None, 'b', '?'))" % (name, x), lambda: f(x, i8r, signature=(None, "b", "?")))
        show("%s(uint8, %d, ('B', None, '?'))" % (name, x), lambda: f(u8r, x, signature=("B", None, "?")))
        show("%s(%d, uint8, (None, 'l', '?'))" % (name, x), lambda: f(x, u8r, signature=(None, "l", "?")))
    for x in (-2, -2**63 - 1, 2**64, 2**53 + 1):
        show("%s(%d, uint64, dtype=bool)" % (name, x), lambda: f(x, u64r, dtype=bool))
        show("%s(int64, %d, dtype=bool)" % (name, x), lambda: f(i64r, x, dtype=bool))
    for x in (2**53 + 1, 2**63 - 1, -2**63):
        show("%s(int8, %d, 'll->?')" % (name, x), lambda: f(i8r, x, signature="ll->?"))
        show("%s(%d, int64, (None, None, bool))" % (name, x), lambda: f(x, i64r, signature=(None, None, np.bool_)))
        show("%s(bool, %d, dtype=bool)" % (name, x), lambda: f(b, x, dtype=bool))
    for x in (2**53 + 1, 2**63, 2**64 - 1):
        show("%s(uint8, %d, 'LL->?')" % (name, x), lambda: f(u8r, x, signature="LL->?"))
        show("%s(int8, %d, 'LL->?') unsafe" % (name, x), lambda: f(i8r, x, signature="LL->?", casting="unsafe"))
    show("%s(-2, uint8 scalar, dtype=bool)" % name, lambda: f(-2, np.uint8(3), dtype=bool))
    show("%s(int8 scalar, 300, (None, None, bool))" % name, lambda: f(np.int8(-1), 300, signature=(None, None, np.bool_)))
    show("%s(list, 2**64, dtype=bool)" % name, lambda: f([1, 2], 2**64, dtype=bool))
    show("%s(uint8, 300, dtype=bool) into int8" % name, lambda: f(u8r, 300, dtype=bool, out=filled(5, np.int8)))
    show("%s(-2, uint8, dtype=bool) casting no" % name, lambda: f(-2, u8r, dtype=bool, casting="no"))
    show("%s(uint8, -2, 'BB->?')" % name, lambda: f(u8r, -2, signature="BB->?"))
    show("%s(-2, uint8, ('B', None, '?'))" % name, lambda: f(-2, u8r, signature=("B", None, "?")))
    show_class("%s(bool, 2**70, dtype=bool)" % name, lambda: f(b, 2**70, dtype=bool))
    show_class("%s(bool, 2**63, (None, None, bool))" % name, lambda: f(b, 2**63, signature=(None, None, np.bool_)))
    show_class("%s(int8, 2**70, 'll->?')" % name, lambda: f(i8r, 2**70, signature="ll->?"))

print("== an integer power's negative exponent: NumPy's ValueError in every integer loop (#14689)")
show("power(3, int8 [100, 0, -2, 7], 'll->l')", lambda: np.power(3, np.array([100, 0, -2, 7], np.int8), signature="ll->l"))
show("power(3, int32 [100, 0, -2, 7], 'll->l')", lambda: np.power(3, np.array([100, 0, -2, 7], np.int32), signature="ll->l"))
show("power(255, int16 [0, 1, 7, -2, 100], (None, 'l', 'l'))", lambda: np.power(255, np.array([0, 1, 7, -2, 100], np.int16), signature=(None, "l", "l")))
show("power(255, int16 [0, 1, 7, -2, 100], (None, None, 'l'))", lambda: np.power(255, np.array([0, 1, 7, -2, 100], np.int16), signature=(None, None, "l")))
show("power(255, int16 [0, 1, 7, -2, 100], ('l', None, 'l'))", lambda: np.power(255, np.array([0, 1, 7, -2, 100], np.int16), signature=("l", None, "l")))
show("power(255, int16 [0, 1, 7, -2, 100], 'll->l' unsafe)", lambda: np.power(255, np.array([0, 1, 7, -2, 100], np.int16), signature="ll->l", casting="unsafe"))
show("power(3, int8 [100, 0, -2, 7], dtype=int64)", lambda: np.power(3, np.array([100, 0, -2, 7], np.int8), dtype=np.int64))
show("power(int8, -2, 'll->l')", lambda: np.power(i8r, -2, signature="ll->l"))
print("== a partial signature whose output is its given input's type: that type throughout (#14689)")
show("power(int64, int8 [1, -2], (None, 'b', 'b'))", lambda: np.power(np.array([2, 3]), np.array([1, -2], np.int8), signature=(None, "b", "b")))
show("power(int64, int8 [1, 2], (None, 'b', 'b'))", lambda: np.power(np.array([2, 3]), np.array([1, 2], np.int8), signature=(None, "b", "b")))
show("power(int8, int64 [1, -2], ('b', None, 'b'))", lambda: np.power(np.array([2, 3], np.int8), np.array([1, -2]), signature=("b", None, "b")))
show("power(uint8, int8 [1, -2], (None, 'b', 'b'))", lambda: np.power(np.array([2, 3], np.uint8), np.array([1, -2], np.int8), signature=(None, "b", "b")))
show("add(int64, int8, (None, 'h', 'h'))", lambda: np.add(np.array([2, 3]), np.array([1, 2], np.int8), signature=(None, "h", "h")))
show("add(float64, int8, (None, 'b', 'b'))", lambda: np.add(f64, np.array([1, 2], np.int8), signature=(None, "b", "b")))
show("add(int8, float32, ('d', None, 'd'))", lambda: np.add(np.array([1, 2], np.int8), f32, signature=("d", None, "d")))
show_class("power(-2**70, uint64, (None, 'l', 'l'))", lambda: np.power(-2**70, np.array([0, 1, 3], np.uint64), signature=(None, "l", "l")))
show_class("power(uint64, -2**70, ('l', None, 'l'))", lambda: np.power(np.array([0, 1, 3], np.uint64), -2**70, signature=("l", None, "l")))

print("== review of #14674: float16 loops round a float64 once, Python scalars too")
show("equal(1 + 2**-11 + 2**-30, [1.], 'ee->?')", lambda: np.equal(1 + 2**-11 + 2**-30, [1.], signature="ee->?"))
show("equal(float64 scalar 1 + 2**-11 + 2**-30, [1.], 'ee->?')", lambda: np.equal(np.float64(1 + 2**-11 + 2**-30), [1.], signature="ee->?"))
show("isinf(65519.99999, 'e->?')", lambda: np.isinf(65519.99999, signature="e->?"))
show("equal(1.00048828125001, 1, 'ee->?')", lambda: np.equal(1.00048828125001, 1, signature="ee->?"))
show("equal(0.5 + 2**-12 + 2**-40, 0.5, 'ee->?')", lambda: np.equal(0.5 + 2**-12 + 2**-40, 0.5, signature="ee->?"))

print("== review of #14674: a one-byte type's byte order")
show("add int8 dtype '>i1'", lambda: np.add(i8, i8, dtype=">i1"))
show("add int8 dtype '>u1'", lambda: np.add(i8, i8, dtype=">u1"))
show("add int8 signature ('>i1', None, None)", lambda: np.add(i8, i8, signature=(">i1", None, None)))
show("add int8 dtype '>?'", lambda: np.add(i8, i8, dtype=">?"))
show("add int8 dtype '>int8'", lambda: np.add(i8, i8, dtype=">int8"))


class Counted:
    """an array-like whose __array__ gives a new value each call"""
    def __init__(self):
        self.calls = 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array([float(self.calls)], dtype=dtype)


print("== review of #14674: an array-like converted once")
for label, f in (("add(src, 1, dtype=float)", lambda s: np.add(s, 1, dtype=float)),
                 ("add(src, 1, casting='no')", lambda s: np.add(s, 1, casting="no")),
                 ("add(src, 1, signature='dd->d')", lambda s: np.add(s, 1, signature="dd->d")),
                 ("less(src, 2, dtype=bool)", lambda s: np.less(s, 2, dtype=bool))):
    src = Counted()
    show(label, lambda: (f(src), src.calls)[0])
    print("   __array__ calls:", src.calls)


def show_raise(label, f, out=None):
    with np.errstate(all="raise"):
        show(label, f, out)


def show_warns(label, f):
    """each warning, as many times as it is given"""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            res = "ok %r %s" % (r, getattr(r, "dtype", type(r).__name__))
        except Exception as e:
            res = "%s: %s" % (type(e).__name__, e)
    print(label, "->", res, [str(x.message) for x in w])


print("== review of #14674: a float16 cast's overflow and underflow, where= lanes")
show_raise("isinf([1e5, 1.], 'e->?', where=[False, True])", lambda: np.isinf([1e5, 1.], signature="e->?", where=[False, True], out=np.zeros(2, bool)))
show_raise("isinf([1e5, 1.], 'e->?', where=[True, True])", lambda: np.isinf([1e5, 1.], signature="e->?", where=[True, True], out=np.zeros(2, bool)))
show_raise("less([1e5, 1.], 2., 'ee->?', where=[False, True])", lambda: np.less([1e5, 1.], 2., signature="ee->?", where=[False, True], out=np.zeros(2, bool)))
show_raise("equal([1e-9, 1.], 0., 'ee->?', where=[False, True])", lambda: np.equal([1e-9, 1.], 0., signature="ee->?", where=[False, True], out=np.zeros(2, bool)))
show_raise("equal([1e-9], 0., 'ee->?')", lambda: np.equal([1e-9], 0., signature="ee->?"))
show_raise("equal([2**-20 + 2**-30], 0., 'ee->?')", lambda: np.equal([2**-20 + 2**-30], 0., signature="ee->?"))
show_raise("equal([2**-14 - 2**-30], 0., 'ee->?')", lambda: np.equal([2**-14 - 2**-30], 0., signature="ee->?"))
show_raise("equal(float32 [1e-9], 0., 'ee->?')", lambda: np.equal(np.array([1e-9], np.float32), 0., signature="ee->?"))
show_raise("isnan([1e-9], 'e->?')", lambda: np.isnan([1e-9], signature="e->?"))

print("== review of #14674: a partial signature's other input beside a Python scalar")
show("add(int8, 1., ('f', None, None))", lambda: np.add(i8, 1., signature=("f", None, None)))
show("add(1., int8, (None, 'f', None))", lambda: np.add(1., i8, signature=(None, "f", None)))
show("less(int8, 1., ('f', None, None))", lambda: np.less(i8, 1., signature=("f", None, None)))
show("less(int8, 1., ('f', None, '?'))", lambda: np.less(i8, 1., signature=("f", None, "?")))

print("== review of #14674: casting='no' and 'equiv' with Python scalars")
show("add(int8, True, 'bb->b', casting='no')", lambda: np.add(i8, True, signature="bb->b", casting="no"))
show("add(int8, True, 'bb->b', casting='equiv')", lambda: np.add(i8, True, signature="bb->b", casting="equiv"))
show("add(int8, 1, 'bb->b', casting='equiv')", lambda: np.add(i8, 1, signature="bb->b", casting="equiv"))
show("add(int8, 1, dtype='b', casting='equiv')", lambda: np.add(i8, 1, dtype="b", casting="equiv"))
show("add(int8, 1.5, 'bb->b', casting='equiv')", lambda: np.add(i8, 1.5, signature="bb->b", casting="equiv"))
show("add(float32, 1., 'ff->f', casting='equiv')", lambda: np.add(f32, 1., signature="ff->f", casting="equiv"))
show("add(float64, 1, 'dd->d', casting='equiv')", lambda: np.add(f64, 1, signature="dd->d", casting="equiv"))
show("less(int8, True, 'bb->?', casting='no')", lambda: np.less(i8, True, signature="bb->?", casting="no"))
show("add(int8, 1.5, casting='no')", lambda: np.add(i8, 1.5, casting="no"))
show("add(int8, 1, casting='equiv')", lambda: np.add(i8, 1, casting="equiv"))
show("add(int8, True, casting='no')", lambda: np.add(i8, True, casting="no"))
show("add(uint8, 1, casting='equiv')", lambda: np.add(u8, 1, casting="equiv"))
show("add(bool, 1, casting='no')", lambda: np.add(b, 1, casting="no"))
show("less(int8, 1.5, casting='no')", lambda: np.less(i8, 1.5, casting="no"))
show("add(float64, 1j, casting='no')", lambda: np.add(f64, 1j, casting="no"))
show("add(1, 2., casting='equiv')", lambda: np.add(1, 2., casting="equiv"))

print("== review of #14674: 'q' and 'Q' loops are not 'l' and 'L' ones")
i64m = np.array([-1, 5])
u64m = np.array([2, 3], np.uint64)
show("less(int64, uint64, 'lL->?')", lambda: np.less(i64m, u64m, signature="lL->?"))
show("less(int64, uint64, 'Ll->?')", lambda: np.less(i64m, u64m, signature="Ll->?"))
show("less(int64, uint64, (int64, uint64, bool))", lambda: np.less(i64m, u64m, signature=(np.int64, np.uint64, np.bool_)))
show("less(int64, int64, 'lL->?') unsafe", lambda: np.less(i64m, i64m, signature="lL->?", casting="unsafe"))
show("less(int64, uint64, ('q', None, None))", lambda: np.less(i64m, u64m, signature=("q", None, None)))
show("less(int64, uint64, (None, 'Q', None))", lambda: np.less(i64m, u64m, signature=(None, "Q", None)))

print("== review of #14674: a scalar cast into a uint64 loop past 2**53")
show("greater(int64 -1, [1], 'LL->?') unsafe", lambda: np.greater(np.int64(-1), [1], signature="LL->?", casting="unsafe"))
show("equal(int8 -1, [1], 'LL->?') unsafe", lambda: np.equal(np.int8(-1), [1], signature="LL->?", casting="unsafe"))
show("logical_and(int64 -1, [1], 'LL->?') unsafe", lambda: np.logical_and(np.int64(-1), [1], signature="LL->?", casting="unsafe"))

print("== review of #14674: a complex ordering's invalid value only where it compares a NaN")
show_raise("less([complex(0, nan)], 1, 'DD->?')", lambda: np.less([complex(0, np.nan)], 1, signature="DD->?"))
show_raise("less([1j], [complex(1, nan)], 'DD->?')", lambda: np.less([1j], [complex(1, np.nan)], signature="DD->?"))
show_raise("less([complex(1, nan)], [2.], 'DD->?')", lambda: np.less(np.array([complex(1, np.nan)]), np.array([2.]), signature="DD->?"))
show_raise("less([1j, complex(nan, 0)], 0, 'DD->?', where=[True, False])",
           lambda: np.less([1j, complex(np.nan, 0)], 0, signature="DD->?", where=[True, False], out=np.zeros(2, bool)))

print("== review of #14674: signature= and dtype= given as None")
show("add(int8, int8, dtype=None, signature='ff->f')", lambda: np.add(i8, i8, dtype=None, signature="ff->f"))
show("add(int8, int8, signature=None)", lambda: np.add(i8, i8, signature=None))
show("add(int8, int8, dtype=float32, signature=None)", lambda: np.add(i8, i8, dtype=np.float32, signature=None))
show("negative(int8, signature=None)", lambda: np.negative(i8, signature=None))

print("== review of #14674: a type string's character that is no type code")
show("add(int8, int8, signature='xx->i')", lambda: np.add(i8, i8, signature="xx->i"))
show("add(1, 2, signature='zz->z')", lambda: np.add(1, 2, signature="zz->z"))
show("add(int8, int8, signature='b1->b')", lambda: np.add(i8, i8, signature="b1->b"))
show("negative(int8, signature='x->b')", lambda: np.negative(i8, signature="x->b"))

print("== review of #14674: a Python int past 2**53 into an integer loop of a unary ufunc, a logical one's bool loop")
show("isfinite(2**53 + 1, dtype=bool)", lambda: np.isfinite(2**53 + 1, dtype=bool))
show("isnan(2**53 + 1, dtype=bool)", lambda: np.isnan(2**53 + 1, dtype=bool))
show("logical_not(2**53 + 1, dtype=bool)", lambda: np.logical_not(2**53 + 1, dtype=bool))
show("isinf(2**64 - 1, dtype=bool)", lambda: np.isinf(2**64 - 1, dtype=bool))
show("logical_and(uint8, 2**63, dtype=bool)", lambda: np.logical_and(np.array([1], np.uint8), 2**63, dtype=bool))
show("logical_and(uint8, -2**63 - 1, dtype=bool)", lambda: np.logical_and(np.array([1], np.uint8), -2**63 - 1, dtype=bool))
show("logical_and(uint8, 2**63 - 1, dtype=bool)", lambda: np.logical_and(np.array([1], np.uint8), 2**63 - 1, dtype=bool))

print("== review of #14674: a Python int out of an explicit integer loop's range, NumPy's message")
show("add(uint8, 2**63, 'll->l')", lambda: np.add(u8, 2**63, signature="ll->l"))
show("add(uint8, 2**64, 'LL->L')", lambda: np.add(u8, 2**64, signature="LL->L"))
show("add(uint8, 2**64, 'hh->h')", lambda: np.add(u8, 2**64, signature="hh->h"))
show("add(uint8, 2**63, (None, 'l', None))", lambda: np.add(u8, 2**63, signature=(None, "l", None)))
show("less(uint8, 2**63, 'll->?')", lambda: np.less(u8, 2**63, signature="ll->?"))
show("add(uint8, 2**63, dtype='l')", lambda: np.add(u8, 2**63, dtype="l"))

print("== review of #14674: a float32 loop's cast overflow and underflow")
show_raise("add([1.], 1e40, 'ff->f')", lambda: np.add(np.array([1.]), 1e40, signature="ff->f"))
show_raise("add([1.], 1e40, dtype=float32)", lambda: np.add(np.array([1.]), 1e40, dtype=np.float32))
show_raise("add([1.], 1e40j, 'FF->F')", lambda: np.add(np.array([1.]), 1e40j, signature="FF->F"))
show_raise("add([1.], float64 1e40, 'ff->f')", lambda: np.add(np.array([1.]), np.float64(1e40), signature="ff->f"))
show_raise("add([1.], [1e40], 'ff->f')", lambda: np.add(np.array([1.]), np.array([1e40]), signature="ff->f"))
show_raise("add([1.], [1e-50], 'ff->f')", lambda: np.add(np.array([1.]), np.array([1e-50]), signature="ff->f"))
show_raise("add([1e40, 1.], 1., 'ff->f', where=[False, True])",
           lambda: np.add(np.array([1e40, 1.]), 1., signature="ff->f", where=[False, True], out=np.zeros(2, np.float32)))
show_warns("add([1.], 1e40, 'ff->f') warns once", lambda: np.add(np.array([1.]), 1e40, signature="ff->f"))
show_warns("add([1e40, 1e40], [1e40, 1.], 'ff->f') warns once per operand", lambda: np.add(np.array([1e40, 1e40]), np.array([1e40, 1.]), signature="ff->f"))
show_warns("equal([1e5], 1e5, 'ee->?') warns once per operand", lambda: np.equal(np.array([1e5]), 1e5, signature="ee->?"))

print("== review of #14674: found by its sweep (true_divide's 'q', a Python int past 2**53 into a float or int64 loop)")
show("true_divide(int8, 1, (None, 'q', None))", lambda: np.true_divide(i8, 1, signature=(None, "q", None)))
show("true_divide(int8, int8, (None, 'q', None)) unsafe", lambda: np.true_divide(i8, i8, signature=(None, "q", None), casting="unsafe"))
show("add(float32, 2**53 + 1, ('f', None, None))", lambda: np.add(f32, 2**53 + 1, signature=("f", None, None)))
show("less(int8, 2**53 + 1, ('f', None, None))", lambda: np.less(i8, 2**53 + 1, signature=("f", None, None)))
show("isnan(2**53 + 1, 'd->?')", lambda: np.isnan(2**53 + 1, signature="d->?"))
show("isinf(2**53 + 1, 'l->?')", lambda: np.isinf(2**53 + 1, signature="l->?"))
show("logical_and(complex128, 2**53 + 1, ('l', None, None))", lambda: np.logical_and(c128, 2**53 + 1, signature=("l", None, None)))

print("== review of #14731: a comparison of a wide integer array with a Python int past 2**53, by its values")
# (an int64 or uint64 array holding integers past 2**53 (each a double's), compared with a Python int near 2**53,
# 2**54, 2**55, 2**63 and 2**64, of either sign, on either side, under dtype=bool and bool signatures)
i64w = np.array([-2**63, -2**55, -2**54, -2**53, 0, 2**53, 2**54, 2**55, 2**62, 2**63 - 1024])
u64w = np.array([0, 2**53, 2**54, 2**55, 2**62, 2**63, 2**64 - 2048], np.uint64)
f64w = np.array([2.0**54, -2.0**54, 2.0**62])
show("less([0, 2**54, 2**55], 2**54, dtype=bool)", lambda: np.less(np.array([0, 2**54, 2**55]), 2**54, dtype=bool))
for name in ("equal", "not_equal", "less", "less_equal", "greater", "greater_equal"):
    f = getattr(np, name)
    for x in (2**53 + 1, 2**54 - 1, 2**54, 2**54 + 1, 2**55, 2**62 + 1, 2**63 - 1024, 2**63 - 1023, 2**63 - 1, 2**63,
              2**64 - 2048, 2**64 - 1, -2**53 - 1, -2**54, -2**54 - 1, -2**63, -2**63 + 1):
        show("%s(int64 wide, %d, dtype=bool)" % (name, x), lambda: f(i64w, x, dtype=bool))
        show("%s(%d, uint64 wide, dtype=bool)" % (name, x), lambda: f(x, u64w, dtype=bool))
        show("%s(%d, int64 wide, (None, None, '?'))" % (name, x), lambda: f(x, i64w, signature=(None, None, "?")))
        show("%s(uint64 wide, %d, (None, None, '?'))" % (name, x), lambda: f(u64w, x, signature=(None, None, "?")))
        show("%s(float64 wide, %d, ('l', None, '?')) unsafe" % (name, x), lambda: f(f64w, x, signature=("l", None, "?"), casting="unsafe"))

print("== review of #14731: a NumPy integer scalar past 2**53 in a loop")
show("equal(int64 2**53 + 1, 2**53 + 1, dtype=bool)", lambda: np.equal(np.int64(2**53 + 1), 2**53 + 1, dtype=bool))
show("less(int64 2**53 + 1, 2**53 + 2, dtype=bool)", lambda: np.less(np.int64(2**53 + 1), 2**53 + 2, dtype=bool))
show("less([1, 2], int64 2**53 + 1, dtype=bool)", lambda: np.less(np.array([1, 2]), np.int64(2**53 + 1), dtype=bool))
show("greater_equal(int64 wide, uint64 2**64 - 1, dtype=bool)", lambda: np.greater_equal(i64w, np.uint64(2**64 - 1), dtype=bool))
show("equal(uint64 2**63 + 1, int64 wide, 'qQ'?)", lambda: np.equal(i64w, np.uint64(2**63 + 1), signature=(None, None, "?")))
show("power(3, int64 -2**53 - 1, 'll->l')", lambda: np.power(3, np.int64(-2**53 - 1), signature="ll->l"))
show("power(3, -2**53 - 1, dtype=int64)", lambda: np.power(3, -2**53 - 1, dtype=np.int64))
show("power([3], -2**53 - 1, dtype=int64)", lambda: np.power(np.array([3]), -2**53 - 1, dtype=np.int64))

print("== review of #14731: a comparison with an int out of the loop's range still casts the other input")
with np.errstate(invalid="raise"):
    show("equal([nan], 300, ('b', None, '?')) unsafe, invalid='raise'",
         lambda: np.equal(np.array([np.nan]), 300, signature=("b", None, "?"), casting="unsafe"))
show("equal([1+1j], 300, ('b', None, '?')) unsafe", lambda: np.equal(np.array([1 + 1j]), 300, signature=("b", None, "?"), casting="unsafe"))
show("less([1.5, -1e30], 2**53 + 1, ('l', None, '?')) unsafe",
     lambda: np.less(np.array([1.5, -1e30]), 2**53 + 1, signature=("l", None, "?"), casting="unsafe"))

print("== review of #14731: a unary call's Python int past uint64's range is an object operand")
for x in (2**70, 2**64, -2**63 - 1):
    for name in ("logical_not", "isnan", "isfinite", "absolute"):
        show("%s(%d, dtype=bool)" % (name, x), lambda: getattr(np, name)(x, dtype=bool))
        show("%s(%d, dtype=bool) unsafe" % (name, x), lambda: getattr(np, name)(x, dtype=bool, casting="unsafe"))
    show("negative(%d, dtype=int64)" % x, lambda: np.negative(x, dtype=np.int64))
    show("isnan(%d, 'd->?')" % x, lambda: np.isnan(x, signature="d->?"))
    show("isnan(%d, 'd->?') unsafe" % x, lambda: np.isnan(x, signature="d->?", casting="unsafe"))

print("== review of #14731: scalars past 2**53 computed in their loop (found by the widened sweep)")
show("power(3, int64 2**53 + 1, 'll->l')", lambda: np.power(3, np.int64(2**53 + 1), signature="ll->l"))
show("power(3, int64 2**53 + 1, (None, 'l', None))", lambda: np.power(3, np.int64(2**53 + 1), signature=(None, "l", None)))
for x in (2**53 + 1, -2**53 - 1, 2**64 - 1):
    for name in ("isnan", "isinf", "isfinite", "logical_not"):
        show("%s(%d, '?->?') unsafe" % (name, x), lambda: getattr(np, name)(x, signature="?->?", casting="unsafe"))
show("negative(2**63, 'l->l')", lambda: np.negative(2**63, signature="l->l"))
show("negative(2**63, 'l->l') unsafe", lambda: np.negative(2**63, signature="l->l", casting="unsafe"))
show("power(3, -2**53 - 1, 'll->l')", lambda: np.power(3, -2**53 - 1, signature="ll->l"))
show("power([3], -2**53 - 1, (None, 'l', None))", lambda: np.power(np.array([3]), -2**53 - 1, signature=(None, "l", None)))
show("add(3, 2**53 + 1, 'll->l')", lambda: np.add(3, 2**53 + 1, signature="ll->l"))
show("logical_and([1, 0], 2**53 + 1, ('l', 'l', '?'))", lambda: np.logical_and(np.array([1, 0]), 2**53 + 1, signature=("l", "l", "?")))
