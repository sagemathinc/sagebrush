# B74, the ufunc machinery: a weak Python int in np.where (NEP 50); sig=/signature=; casting= for the inputs (no,
# equiv, safe); where= converted under the safe rule, out untouched when refused; clip's where=; np.can_cast's table;
# np.errstate's "raise" for the ufuncs' divide by zero, overflow and invalid value; a 0-d result unwrapped; complex
# comparisons; gcd and lcm of non-integers; ufunc.reduceat.
import numpy as np
import warnings

warnings.simplefilter("ignore")


def show(label, f, out=None):
    try:
        r = f()
        res = "ok %r %s" % (r, type(r).__name__)
    except Exception as e:
        res = "%s: %s" % (type(e).__name__, e)
    print(label, "->", res)
    if out is not None:
        print("   out:", repr(out))


print("== np.where: a Python int takes the other operand's integer dtype, whose range it must fit")
for dt in ["int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "float32", "float64", "bool"]:
    for v in [-129, -128, -1, 0, 127, 128, 255, 256, 32768, 65536, 2 ** 31, 2 ** 32, 2 ** 70, 1.5]:
        show("where %s %r" % (dt, v), lambda: np.where([True, False], np.array([1, 0], dtype=dt), v))
show("where scalar", lambda: np.where(True, np.int8(1), 128))
show("where x weak", lambda: np.where([False], 128, np.array([1], dtype="int8")))
show("where two ints", lambda: np.where(True, 1, 2 ** 63))
show("where object", lambda: np.where([True], np.array([1], dtype=object), 2 ** 70))

print("== sig= and signature= fix the loop: the inputs cast to it under the casting rule")
i8 = np.int8(120)
for kw in [dict(sig="hh->h"), dict(signature="hh->h"), dict(signature=("int16", "int16", "int16")),
           dict(signature=(None, None, "int16")), dict(signature=("int16", None, None)), dict(signature=(None, "int16", None)),
           dict(signature=(np.int16, np.int16, np.int16)), dict(signature="ff->f"), dict(signature="dd->d"),
           dict(signature="ll->l"), dict(signature="ii->i"), dict(signature="LL->L"), dict(signature="FF->F"),
           dict(signature="??->?"), dict(signature="hh->d"), dict(signature="hd->d"), dict(signature="hhh"),
           dict(signature="hh"), dict(signature="int16"), dict(signature="d"), dict(signature=("d",)),
           dict(signature=("int16", "int16")), dict(signature="xx->x"), dict(signature=5), dict(signature=None),
           dict(signature=["h", "h", "h"]), dict(signature="hh -> h"), dict(signature=(None, None, None)),
           dict(signature=(None, None, int)), dict(signature=(None, None, float)), dict(signature=(None, None, "bool")),
           dict(signature=("int16", "int8", None)), dict(sig="hh->h", signature="hh->h"),
           dict(dtype="int16", signature="hh->h"), dict(dtype=None, signature="hh->h"),
           dict(signature="bb->b", casting="unsafe"), dict(signature="hh->h", casting="no")]:
    show("add %r" % (kw,), lambda: np.add(i8, i8, **kw))
show("add int16 bb->b", lambda: np.add(np.int16(1), np.int16(2), signature="bb->b"))
show("add float ll->l", lambda: np.add([1.5, 2.5], 1, signature="ll->l"))
show("add float ll->l unsafe", lambda: np.add([1.5, 2.5], 1, signature="ll->l", casting="unsafe"))
show("add weak 300 int16", lambda: np.add(np.int8(1), 300, signature=("int16", None, None)))
show("add weak 2.5 int16", lambda: np.add(np.int8(1), 2.5, signature=("int16", None, None)))
show("add array hh->h", lambda: np.add(np.array([100], dtype="int8"), np.int8(100), signature="hh->h"))
o = np.zeros(1, "int8")
show("add hh->h into int8", lambda: np.add(np.int8(1), np.int8(2), signature="hh->h", out=o), o)
show("less hh->?", lambda: np.less(np.int8(1), np.int8(2), signature="hh->?"))
show("less hh->h", lambda: np.less(np.int8(1), np.int8(2), signature="hh->h"))
show("less out bool", lambda: np.less(1, 2, signature=(None, None, "bool")))
show("logical_and hh->?", lambda: np.logical_and(np.int8(1), np.int8(2), signature="hh->?"))
show("isnan d->?", lambda: np.isnan(np.int8(1), signature="d->?"))
show("sqrt d->d", lambda: np.sqrt(np.int8(4), signature="d->d"))
show("sqrt f->f", lambda: np.sqrt(np.int8(4), signature="f->f"))
show("sqrt dd", lambda: np.sqrt(np.int8(4), signature="dd"))
show("sqrt float32 out", lambda: np.sqrt(4, signature=(None, "float32")))
show("sqrt int16", lambda: np.sqrt(np.int8(4), signature=("int16", None)))
show("negative h->h", lambda: np.negative(np.int8(4), signature="h->h"))
show("true_divide ff->f", lambda: np.true_divide(np.int8(1), np.int8(2), signature="ff->f"))
show("true_divide hh->h", lambda: np.true_divide(np.int8(1), np.int8(2), signature="hh->h"))
show("true_divide int16 input", lambda: np.true_divide(np.int8(1), np.int8(2), signature=("int16", None, None)))
show("left_shift hh->h", lambda: np.left_shift(np.int8(1), np.int8(2), signature="hh->h"))
show("absolute F->f", lambda: np.absolute(np.complex64(1j), signature="F->f"))
show("absolute F->F", lambda: np.absolute(np.complex64(1j), signature="F->F"))
show("absolute complex64 in", lambda: np.absolute(np.complex64(1j), signature=("complex64", None)))
show("absolute int8 float32 out", lambda: np.absolute(np.int8(-1), signature=(None, "float32")))
show("absolute complex128 float32 out", lambda: np.absolute(np.complex128(1j), signature=(None, "float32")))

print("== casting= for the inputs: each must cast to the resolved loop's dtype (a Python int, float or complex is weak)")
vals = ['np.int8(1)', 'np.int16(2)', 'np.uint8(3)', 'np.float32(1)', 'np.float64(2)', 'np.array([1],dtype="int8")',
        'np.array([1.],dtype="float32")', 'np.array([1+0j],dtype="complex64")', '1', '1.5', '1j', 'True', 'np.True_']
for c in ["no", "equiv", "safe", "same_kind", "unsafe"]:
    for a in vals:
        for b in vals:
            show("add(%s, %s, %s)" % (a, b, c), lambda: np.add(eval(a), eval(b), casting=c))
    for f in ['np.negative(np.int8(4)%s)', 'np.negative(1%s)', 'np.sqrt(1%s)', 'np.sqrt(1.5%s)', 'np.sqrt([4]%s)',
              'np.less(np.int8(1), np.int16(2)%s)', 'np.less(1, np.int8(2)%s)', 'np.true_divide(np.int8(1), np.int8(2)%s)',
              'np.true_divide(np.int8(1), np.int16(2)%s)', 'np.logical_and(np.int8(1), np.int8(2)%s)', 'np.add([1],[2]%s)',
              'np.add(np.int8(1), np.int16(2), out=np.zeros(1,"int16")%s)', 'np.add(np.int8(1), np.int8(2), out=np.zeros(1,"int16")%s)',
              'np.add(np.int16(1), np.int16(2), out=np.zeros(1,"int8")%s)', 'np.add(np.float64(1), np.float64(2), out=np.zeros(1,"int64")%s)',
              'np.bitwise_and(np.int8(1), np.uint8(2)%s)', 'np.left_shift(np.int8(1), np.int64(2)%s)', 'np.power(np.int8(2), np.int8(2)%s)',
              'np.absolute(np.complex64(1j)%s)', 'np.isnan(np.float32(1)%s)', 'np.maximum(np.int8(1), np.uint8(2)%s)',
              'np.add(np.int64(1), np.uint64(2)%s)', 'np.floor(np.int8(2)%s)', 'np.add(np.bool_(1),np.bool_(1)%s)',
              'np.add(np.int8(1), 300%s)', 'np.equal(np.int8(1), np.float32(1)%s)', 'np.add(np.float32(1), np.int16(1)%s)',
              'np.add(np.complex64(1), np.int64(1)%s)', 'np.add(1, np.int8(2), signature="bb->b"%s)',
              'np.add(np.array([1]), 1, dtype="int64"%s)', 'np.add(np.array([1.]), 1, dtype="float64"%s)']:
        show(f % (", casting=%r" % c), lambda: eval(f % (", casting=%r" % c)))
show("bogus casting", lambda: np.add(1, 2, casting="bogus"))

print("== out= under same_kind for each pair of dtypes (an unsigned int into a signed one is same_kind)")
ts = ["bool", "int8", "int16", "int64", "uint8", "uint16", "float32", "float64", "complex64", "complex128"]
for c in ["same_kind", "safe", "no"]:
    for a in ts:
        row = ""
        for b in ts:
            try:
                np.add(np.ones(1, a), np.ones(1, a), out=np.zeros(1, b), casting=c)
                row += "1"
            except TypeError:
                row += "0"
        print(c, a, row)

print("== where=: an array must cast to bool under 'safe'; anything else by its truth values; out untouched when refused")
for w in ['np.array([1,0], dtype="int8")', '[1,0]', '(1,0)', '[1.5,0]', '1', '0', '1.0', 'np.array([1.,0.])', 'np.True_',
          'np.int64(1)', 'np.float64(0.)', '[True,False]', '"a"', 'None', '[None, 1]', 'np.array([True])',
          'np.array([True,False,True])', '[[1, 0]]', 'np.array(1)', 'np.array(True)']:
    o = np.array([8, 9])
    show("add where=%s" % w, lambda: np.add([1, 2], 1, where=eval(w), out=o), o)
o = np.array([8, 9])
show("negative where int", lambda: np.negative([1, 2], where=np.array([1, 0]), out=o), o)
show("add where int, no out", lambda: np.add([1, 2], 1, where=np.array([1, 0])))
show("add where too long", lambda: np.add([1, 2], 1, where=[True, False, True]))
show("negative where too long", lambda: np.negative([1, 2], where=[True, False, True]))
show("add where too long 2d", lambda: np.add([1, 2], [[1], [2]], where=[True, False, True]))
show("add where int casting no", lambda: np.add(np.int8(1), np.int16(2), casting="no", where=np.array([1])))
show("add where long casting no", lambda: np.add(np.int8(1), np.int16(2), casting="no", where=[True, False, True]))

print("== clip's where=: a lane it leaves out keeps out's element")
for args in ['[1], 0, 2, where=False', '[1,5], 0, 2, where=[True,False]', '[1,5], 0, 2, where=np.array([1,0])',
             '[1,5], 0, None, where=[False,True]', '[1,5], None, 2, where=[False,True]', '[1.5,5], 0, 2, where=[False,True]',
             '[1,5], 0, 2, where=True', '[1,5], 0, 2, where=None']:
    o = np.array([8, 9])[:len(eval(args.split("]")[0] + "]"))]
    show("clip(%s)" % args, lambda: eval("np.clip(%s, out=o)" % args), o)
show("clip where, no out", lambda: np.clip(np.array([1, 5]), 0, 2, where=True))

print("== np.can_cast, NumPy's table")
cts = ["bool", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "float32", "float64",
       "complex64", "complex128", "object", "U", "U5", "U10", "U21", "U32", "U64"]
for c in ["no", "equiv", "safe", "same_kind", "unsafe"]:
    for a in cts:
        print(c, a, "".join("1" if np.can_cast(a, b, casting=c) else "0" for b in cts))
for args in [(1, "int8"), (1.0, "int8"), (1j, "int8"), (True, "int8"), (np.int8(1), "int16", "no"),
             (np.array([1], dtype="int8"), "int8", "no"), ("int8", "int16", "bogus"), (np.float64(1e300), "int8"),
             (np.dtype("int8"), np.int16), (int, float), (float, int), (bool, int), (complex, float, "same_kind"),
             ("U5", str), (object, "U5", "same_kind")]:
    show("can_cast%r" % (args,), lambda: np.can_cast(*args))

print("== np.errstate's 'raise': FloatingPointError, NumPy's words, out written first")
R = dict(invalid="raise", divide="raise", over="raise")
for s in ['np.sqrt(np.array([-1.]))', 'np.sqrt(-1.)', 'np.log(np.array([0.]))', 'np.log(np.array([-1.]))', 'np.array([1.])/0',
          'np.array([0.])/0', 'np.array([1e308])*10', 'np.float64(1e308)*10', 'np.array([1])//0', 'np.array([1])%0',
          'np.arccos(np.array([2.]))', 'np.array([1e308])+1e308', 'np.exp(np.array([1000.]))', 'np.power(np.array([10.]),400)',
          'np.float64(1.)/0', 'np.int64(1)//0', 'np.array([np.inf])-np.inf', 'np.divide(1.,0.)', 'np.log10(0.)',
          'np.float32(1e38)*np.float32(10)', 'np.array([1.])%0', 'np.array([1.])//0', 'np.array([0.])//0', 'np.array([0.])**-1.',
          'np.array([0.])**-1', 'np.reciprocal(np.array([0.]))', 'np.arctanh(np.array([1.]))', 'np.log1p(np.array([-1.]))',
          'np.log2(np.array([0.]))', 'np.sin(np.array([np.inf]))', 'np.array([np.nan])+1', 'np.array([np.nan])<1',
          'np.sqrt(np.array([-1+0j]))', 'np.array([0.])*np.inf', 'np.float64(0)/0', 'np.float64(1e308)+np.float64(1e308)',
          'np.array([-128],dtype="int8")//-1', 'np.int8(127)+np.int8(1)', 'np.array([127],dtype="int8")+np.int8(1)',
          'np.array([1])/0', 'np.exp(np.array([1000.],dtype="float32"))', 'np.array([1.],dtype="float32")/np.float32(0)',
          'np.cosh(np.array([1000.]))', 'np.square(np.array([1e200]))', 'np.array([1e200])**2', 'np.array([1e200])**3',
          'np.hypot(np.array([1e308]),1e308)', 'np.float32(3e38)*2', 'np.maximum(np.array([np.nan]),1)',
          'np.tan(np.array([np.inf]))', 'np.power(np.array([-1.]),0.5)', 'np.sqrt(np.array([np.nan]))',
          'np.log(np.array([-np.inf]))', 'np.array([1.,2.])+np.array([3.,4.])', 'np.add(np.int8(100), np.int8(100))']:
    with np.errstate(**R):
        show(s, lambda: eval(s))
for m in [dict(divide="raise"), dict(invalid="raise"), dict(over="raise"), dict(all="raise"), dict(all="ignore"),
          dict(all="warn"), dict(over="raise", invalid="raise"), dict(invalid="raise", divide="raise")]:
    for s in ['np.array([0.])/0', 'np.array([1e308])*10', 'np.array([1., 0.])/np.array([0., 0.])',
              'np.array([0., 1.])/np.array([0., 0.])', 'np.array([0., 1e308, 1.])*np.array([np.inf, 10, 0])']:
        with np.errstate(**m):
            show("%r %s" % (m, s), lambda: eval(s))
with np.errstate(all="raise"):
    o = np.zeros(2)
    show("divide into out", lambda: np.divide(np.array([1., 2.]), 0, out=o), o)
    o = np.zeros(2)
    show("divide where", lambda: np.divide(np.array([1., 2.]), np.array([0., 1.]), out=o, where=np.array([False, True])), o)
    o = np.zeros(2)
    show("divide where all", lambda: np.divide(np.array([1., 2.]), np.array([0., 1.]), out=o, where=True), o)
    o = np.zeros(2)
    show("sqrt where", lambda: np.sqrt(np.array([-1., 4.]), out=o, where=[False, True]), o)
    a = np.array([1., 2.])
    try:
        a /= 0
    except FloatingPointError as e:
        print("in place:", e)
    print("   a:", repr(a))
show("after: no raise", lambda: np.array([1.]) / 0)
print(np.geterr())

print("== a ufunc's 0-d result is a scalar unless out= is given")
for s in ['np.add(np.array(1), 1)', 'np.sqrt(np.array(4.))', 'np.add(np.array(1), 1, out=np.array(0))', 'np.less(np.array(1), 2)',
          'np.isnan(np.array(1.))', 'np.add(np.array(1), 1, where=True)', 'np.add(np.array(1), 1, where=np.array(True), out=np.array(5))',
          'np.add(np.array(1), 1, dtype="int8")', 'np.add(np.array([1]), 1)', 'np.negative(np.array(1))', 'np.maximum(np.array(1), 0)',
          'np.add(np.array(1, dtype="float32"), 1)', 'np.float64(1.5)[()]', 'np.float64(1.5).ravel()', 'np.int8(3).reshape(1)',
          'np.float64(1.5)[0]', 'list(np.float64(1.5))', 'np.float64(1.5).foo']:
    show(s, lambda: eval(s))

print("== complex comparisons: NumPy's lexicographic order")
n = np.nan
cv = np.array([0, 1, 1j, 1 + 1j, -1j, complex(n, 0), complex(0, n), complex(1, n), complex(n, n), complex(np.inf, 0)], dtype=complex)
for op in [np.less, np.less_equal, np.greater, np.greater_equal]:
    print(op.__name__, op(cv[:, None], cv[None, :]).astype(int).tolist())
show("less complex64", lambda: np.less(np.complex64(1j), np.complex64(2j)))
show("operator", lambda: np.array([1j]) < 2j)
show("operator float", lambda: np.array([1j], dtype="complex64") > np.array([1.]))

print("== gcd and lcm: integer loops only")
for f in ["gcd", "lcm"]:
    for a, b in [("6.5", "2"), ("6", "2"), ("6.0", "4"), ("np.array([6.])", "2"), ("np.array([6])", "np.float32(2)"),
                 ("True", "2"), ("True", "False"), ("np.array([True])", "np.array([4])"), ("1j", "2"),
                 ("np.array([12],dtype='int8')", "8"), ("np.array([12],dtype='uint8')", "np.array([8],dtype='int8')"),
                 ("[12, 18]", "[8, 12]"), ("np.int16(12)", "np.uint16(8)"), ("12", "-8"), ("np.uint64(12)", "np.int64(8)"),
                 ("np.uint64(12)", "np.uint64(8)"), ("np.array([-12])", "np.array([8, 0])")]:
        show("%s(%s, %s)" % (f, a, b), lambda: getattr(np, f)(eval(a), eval(b)))

print("== ufunc.reduceat")
a = np.arange(8)
for s in ['np.add.reduceat([1], [0])', 'np.add.reduceat(a, [0,4,1,5])', 'np.multiply.reduceat(a+1, [0,3,3,6])',
          'np.maximum.reduceat(a, [5,1])', 'np.minimum.reduceat(a, [7])', 'np.add.reduceat(np.arange(8,dtype="int8"), [0,4])',
          'np.add.reduceat(np.ones(3,dtype=bool), [0,1])', 'np.multiply.reduceat(np.ones(3,dtype="uint8"), [0,1])',
          'np.add.reduceat(np.arange(12).reshape(3,4), [0,2], axis=1)', 'np.add.reduceat(np.arange(12).reshape(3,4), [0,2])',
          'np.add.reduceat(np.arange(12).reshape(3,4), [0,2], axis=-1)', 'np.add.reduceat(a, [8])', 'np.add.reduceat(a, [-1])',
          'np.add.reduceat(a, [])', 'np.add.reduceat(a, [[0,1]])', 'np.add.reduceat(a, 0)', 'np.add.reduceat(a, [0,4], dtype="float32")',
          'np.add.reduceat(a, [0,4], out=np.zeros(2))', 'np.add.reduceat(a, [0,4], out=np.zeros(3))', 'np.add.reduceat(np.arange(5.), [0,2])',
          'np.subtract.reduceat(a, [0,4])', 'np.true_divide.reduceat(a+1., [0,4])', 'np.logical_or.reduceat([0,1,0], [0,2])',
          'np.equal.reduceat([0,1,0], [0,2])', 'np.equal.reduceat([True,False,True], [0,2])', 'np.sqrt.reduceat([1], [0])',
          'np.add.reduceat(5, [0])', 'np.add.reduceat(a, [0], axis=1)', 'np.add.reduceat(np.zeros((0,)), [0])',
          'np.bitwise_or.reduceat(a, [0,3])', 'np.add.reduceat(a, np.array([0,4],dtype="uint8"))', 'np.add.reduceat(a, (0,4))',
          'np.fmax.reduceat([1.,np.nan,3.], [0,1])', 'np.power.reduceat([2,3,2],[0])', 'np.add.reduceat(np.array([1+1j, 2]), [0])',
          'np.logical_and.reduceat(np.array([1,2,0]),[0,1])', 'np.equal.reduce([0,1,0])', 'np.less.reduce([1,2])',
          'np.equal.reduce([True,False,True])']:
    show(s, lambda: eval(s))

print("== review follow-ups")
show("where uint64 2**53", lambda: np.where([False], np.array([1], "uint64"), 2 ** 53))
show("where uint64 -1", lambda: np.where([False], np.array([1], "uint64"), -1))
show("where uint64 2**64", lambda: np.where([False], np.array([1], "uint64"), 2 ** 64))
for s in ['np.absolute(np.complex64(3+4j), signature=(None, np.float32))', 'np.absolute(np.complex64(3+4j), signature=(None, np.float64))',
          'np.absolute(np.complex128(3+4j), signature=(None, np.float32))', 'np.absolute(np.complex128(3+4j), signature=(None, np.float64))',
          'np.absolute(np.complex128(3+4j), signature="d->d")', 'np.absolute(np.complex128(3+4j), signature="D->d")',
          'np.absolute(np.complex128(3+4j), dtype="float64")', 'np.absolute(np.float32(-3), signature=(None, "float32"))',
          'np.absolute(np.int8(-3), signature=(None, np.int16))',
          'np.square(np.array([True]), casting="no")', 'np.square(np.array([True]), casting="equiv")',
          'np.square(np.array([True]), casting="safe")', 'np.floor_divide(True, True, casting="no")',
          'np.remainder(np.array([True]), True, casting="equiv")', 'np.left_shift(True, True, casting="safe")',
          'np.less(np.int8(1), np.int16(2), dtype=bool, casting="no")', 'np.less(np.int8(1), np.int8(2), dtype=bool, casting="no")',
          'np.less(np.int8(1), np.int16(2), dtype=bool, casting="safe")', 'np.equal(np.int8(1), 2.5, dtype=bool, casting="equiv")',
          'np.gcd(np.array([12], "int8"), 128)', 'np.gcd(np.array([12], "int8"), 127)', 'np.lcm(np.int8(120), np.int8(11))',
          'np.lcm(np.array([120], "int8"), np.int8(11))', 'np.lcm(np.uint8(200), np.uint8(3))', 'np.lcm(np.int16(300), 200)',
          'np.add.reduceat(np.array([1e8, 1, -1e8], "float32"), [0], out=np.zeros(1, "float64"))',
          'np.add.reduceat([1, 2, 3], np.array([0.5, 1.5]))', 'np.add.reduceat([1, 2, 3], np.array([0, 1], dtype="uint64"))',
          'np.add.reduceat([1, 2, 3], np.array([True, False]))', 'np.add.reduceat([1, 2, 3], [0.5])',
          'np.add.reduceat(np.array([], "int8"), [], dtype="float32")', 'np.add.reduceat(np.array([], "int8"), [])',
          'np.maximum.reduceat(np.array([], "int8"), [])', 'np.add.reduceat(np.array([1, 2], "int8"), [])',
          'np.add.reduceat(np.array([100, 100], "int8"), [0], out=np.zeros(1, "int16"))',
          'np.add.reduceat(np.array([100, 100], "int8"), [0], out=(np.zeros(1, "int16"),))',
          'np.add(np.array(1), 1).flags.writeable', 'np.int8(1).flags.writeable', 'np.int8(1).T', 'np.float64(1.5).T',
          'np.int8(1).copy()', 'np.int8(1).squeeze()', 'np.int8(1).reshape(())', 'np.int8(1).transpose()', 'np.int8(1).conj()',
          'np.int8(1).view()', 'np.int8(1).nonzero()', 'np.int8(1).ravel()', 'np.int8(1).min()', 'np.float64(1.26).round(1)']:
    show(s, lambda: eval(s))
o = np.array([8, 9])
show("clip where out tuple", lambda: np.clip([1, 5], 0, 2, where=[True, False], out=(o,)), o)
o = np.array([8, 9])
show("clip out tuple of two", lambda: np.clip([1, 5], 0, 2, out=(o, o)), o)
with np.errstate(all="raise"):
    a = np.array([1.])
    show("divide into its operand", lambda: np.divide(a, 0, out=a), a)
    a = np.array([1., 4.])
    show("sqrt into its operand", lambda: np.sqrt(np.negative(a, out=a), out=a), a)
    show("where broadcasts", lambda: np.divide(np.array([1.]), 1, where=[True, True]))
    show("where broadcasts, zero masked", lambda: np.divide(np.array([1.]), np.array([[0.], [1.]]), where=[[False], [True]]).shape)
    for s in ['np.int64(2**62) + np.int64(2**62)', 'np.int64(2**62) * np.int64(4)', 'np.uint64(2**63) + np.uint64(2**63)',
              'np.uint64(1) - np.uint64(2)', 'np.int8(127) + 1', 'np.int8(-128) - np.int8(1)', 'np.int16(200) * np.int16(200)',
              'np.uint8(3) - np.uint8(4)', 'np.int32(2**30) + np.int32(2**30)', 'np.int64(2**52) + np.int64(2**52)',
              'np.int8(100) + np.int16(100)', 'np.int8(1) + True']:
        show(s, lambda: eval(s))

print("== second review follow-ups")
show("where two ints 2**53", lambda: np.where(False, 1, 2 ** 53))
a = np.array([1e20, 1, -1e20, 2, 3, 4, 5, 6], "float32")
for s in ['np.add.reduceat(a, [0])', 'np.add.reduceat(a, [0, 2])', 'np.add.reduceat(a, [1, 0])', 'np.add.reduce(a)',
          'np.divide.reduceat([2, 4], [1])', 'np.divide.reduceat([2., 4., 8.], [0])', 'np.signbit(np.add.reduceat([-0.], [0]))',
          'np.signbit(np.add.reduceat([-0., -0.], [0]))', 'np.floor_divide.reduceat([True, True], [1])',
          'np.multiply.reduceat(np.array([1e30, 1e30, 1e-30], "float32"), [0])', 'np.maximum.reduceat(np.array([1, 5, 2], "int8"), [0, 2])',
          'np.gcd.reduceat(np.array([18, 24, 12], "int16"), [0, 2])', 'np.gcd.reduce(np.array([18, 24, 12], "int16"))',
          'np.lcm.reduce([4, 6, 10])', 'np.gcd.accumulate([12, 18, 4])', 'np.gcd.outer([4, 6], [6, 9])', 'np.gcd(12, 18)',
          'np.gcd(np.array([12, -18], "int8"), np.array([8, 12], "int8"), out=np.zeros(2, "int16"))',
          'np.add(np.array([1]), 2, where=[True], out=(None,))', 'np.add(np.array([1]), 2, out=(None,))',
          'np.clip([1], 0, 2, where=[[True], [True]])', 'np.clip(np.array([1], "int8"), np.int16(0), np.int16(2), casting="no")',
          'np.clip(np.array([1], "int8"), 0, 2, casting="no")', 'np.clip(np.array([1], "int8"), np.int8(0), np.int8(2), casting="no")',
          'np.clip(np.array([1], "int8"), np.int16(0), np.int16(2), casting="safe")', 'np.clip(np.array([1], "int8"), np.int16(0), None, casting="no")',
          'np.signbit(np.int8(-2), signature="b->?")', 'np.signbit(np.float32(-2), signature="f->?")', 'np.isnan(np.int8(-2), signature="b->?")',
          'np.can_cast(">i2", "<i2", casting="no")', 'np.can_cast(">i2", "<i2", casting="equiv")', 'np.can_cast(">f4", "<f4", casting="no")',
          'np.can_cast(">c8", "<c8", casting="no")', 'np.can_cast(">i1", "<i1", casting="no")', 'np.can_cast("<i2", "=i2", casting="no")',
          'np.can_cast(">i2", ">i2", casting="no")']:
    show(s, lambda: eval(s))
for m, s in [(dict(divide="raise"), 'np.divide(np.array([1.], "float32"), 1e-50)'), (dict(over="raise"), 'np.multiply(np.array([1.], "float32"), 1e50)'),
             (dict(over="raise"), 'np.int8(1) + 128'), (dict(over="raise"), '-np.int8(-128)'), (dict(over="raise"), 'abs(np.int8(-128))'),
             (dict(over="raise"), 'np.negative(np.int8(-128))'), (dict(over="raise"), '-np.int8(-127)'), (dict(over="raise"), 'abs(np.int64(-5))'),
             (dict(divide="raise"), 'np.divide(1., 0., out=np.empty(0))'), (dict(divide="raise"), 'np.divide(np.array([1.]), 0., out=np.empty((0, 1)))')]:
    with np.errstate(**m):
        show("%r %s" % (m, s), lambda: eval(s))
for m in [dict(divide="raise"), {}]:
    mm = np.array([True, False])
    with np.errstate(**m):
        show("%r floor_divide into its mask" % (m,), lambda: np.floor_divide([1, 1], 0, out=mm, where=mm, casting="unsafe"), mm)

print("== third review follow-ups")
# (lcm exact in its integer type, wrapping as NumPy's; reduceat's sum each lane's first element plus the pairwise sum of
# the rest in element order, a reversed view's too, and its loop resolved for an empty input; clip's bounds promoted
# before either is applied; gcd's identity and a masked generic reduction; signbit's float loops under 'no'; where's
# representable wide ints)
for s in ['np.lcm(np.int32(2147483647), np.int32(2147483645))', 'np.lcm(np.array([2147483647], "int32"), np.array([2147483645], "int32"))',
          'np.lcm.reduceat(np.array([2147483647, 2147483645], "int32"), [0])', 'np.lcm(np.array([200], "uint8"), np.array([3], "uint8"))',
          'np.lcm(np.array([-128], "int8"), np.array([3], "int8"))', 'np.lcm(np.array([-2**63]), np.array([1]))',
          'np.lcm(np.array([65535], "uint16"), np.array([65534], "uint16"))', 'np.lcm(np.array([-2**31], "int32"), np.array([3], "int32"))',
          'np.add.reduceat(np.array([1e20, 1, -1e20, 2, 3, -4, 5], "float32")[::-1], [0])',
          'np.add.reduceat(np.array([1e20, 1, -1e20, 2, 3, -4, 5])[::-1], [0, 3])',
          'np.add.reduceat(np.array([[1e20, 1, -1e20], [2, 3, -4]], "float32")[:, ::-1], [0], axis=1)',
          'np.signbit(np.add.reduceat(np.array([-0., -0., -0.]), [0]))', 'np.signbit(np.add.reduceat(np.array([-0., -0., 0., -0.]), [0, 1]))',
          'np.divide.reduceat(np.array([], "int8"), [])', 'np.bitwise_or.reduceat(np.array([], "int8"), [], dtype="float32")',
          'np.subtract.reduceat(np.array([], "bool"), [])', 'np.arctan2.reduceat(np.array([], "int16"), [])',
          'np.clip(np.array([0.], "float32"), 16777217, np.float64(2e7), where=[True])', 'np.clip(np.array([0.], "float32"), 16777217, np.float64(2e7))',
          'np.clip([1, 5], 0, 2, out=(None,), where=[True, True])', 'np.clip([1, 5], 0, 2, out=(None,))', 'np.clip(5, np.float32(0), np.float32(2))',
          'np.clip(np.array([1, 2], "uint8"), np.int8(-1), 1)', 'np.clip(np.array([1.5], "float32"), np.int64(0), 1)',
          'np.gcd.reduce(np.array([18, 24, 12], "int16"), where=[False, True, False])', 'np.gcd.reduce(np.array([], "int16"))',
          'np.gcd.reduce(np.zeros((0, 2), "int8"))', 'np.gcd.reduce(np.array([18, 24, 12], "int16"), where=[False, True, True], initial=8)',
          'np.gcd.reduce(np.array([[18, 24], [12, 9]]), axis=0, where=[True, False])', 'np.lcm.reduce(np.array([4, 6]), where=[True, False])',
          'np.bitwise_or.reduce(np.array([1, 2, 4]), where=[True, False, True])', 'np.bitwise_and.reduce(np.array([], "uint8"))',
          'np.logical_or.reduce(np.array([0, 1, 0]), where=[True, False, True])', 'np.hypot.reduce(np.array([3., 4, 12]), where=[True, False, True])',
          'np.subtract.reduce(np.array([1, 2, 4]), where=[True, False, True])', 'np.multiply.reduce(np.zeros((0, 2), "float32"), initial=2)',
          'np.signbit(np.int32(-2), casting="no")', 'np.signbit(np.int8(-2), casting="no")', 'np.signbit(np.array([True]), casting="equiv")',
          'np.signbit(np.array([2], "uint16"), casting="equiv")', 'np.signbit(np.array([2], "int64"), casting="safe")', 'np.signbit(-2., casting="no")',
          'np.where([True], np.array([1]), 2**62)', 'np.where([True], np.array([1], "int64"), -2**63)',
          'np.where([False], np.array([1], "uint64"), 2**63)', 'np.where(True, 1, 2**62)']:
    show(s, lambda: eval(s))
# (np.errstate's "raise": an input's cast raises before out is written, the loop's errors after, a finite result that
# overflows into out's dtype the loop's overflow)
for s in ['np.exp(np.array([1000.]), out=o)', 'np.multiply(np.array([1.], "float32"), 1e50, out=o)', 'np.exp(np.array([100.]), out=o)',
          'np.add(np.array([1e300]), np.array([1.]), dtype=np.float32, out=o)', 'np.divide(np.array([1.]), np.array([0.]), out=o)',
          'np.sqrt(np.array([-1.]), out=o)', 'np.multiply(np.array([1.], "float32"), np.array([1e50]), out=o)',
          'np.exp(np.array([1000.]), out=o, where=[True])', 'np.add(np.array([1.]), 1e50, out=o, dtype="float64")']:
    o = np.array([9.], "float32")
    with np.errstate(all="raise"):
        show(s, lambda: eval(s), o)
with np.errstate(all="raise"):
    show("dtype= cast, no out", lambda: np.add(np.array([1e300]), np.array([1.]), dtype=np.float32))
    for s in ['np.multiply(np.array([1e300]), 1e10, out=o, casting="unsafe")', 'np.multiply(np.array([np.nan]), 1., out=o, casting="unsafe")',
              'np.divide(np.array([1.]), 0., out=o, casting="unsafe")']:
        o = np.array([9], "int32")
        show(s, lambda: eval(s), o)

print("== fourth review: string comparisons under a strict casting rule, masked reductions of a 0-d operand or over a tuple")
print("   of axes, an integer initial= outside the loop's range, reduceat's out= and dtype=, clip's loop, a cast's overflow")
print("   into a comparison's signature, an out sharing the mask's storage")
for c in ["no", "equiv", "safe"]:
    show("equal U %s" % c, lambda: np.equal(np.array(["a"]), np.array(["a"]), casting=c))
    show("less U %s" % c, lambda: np.less(np.array(["a"]), np.array(["abc"]), casting=c))
    show("equal U str %s" % c, lambda: np.equal(np.array(["a"]), "a", casting=c))
show("equal U out", lambda: np.equal(np.array(["a"]), np.array(["b"]), casting="no", out=np.array([True])))
b2 = [[18, 24], [12, 9]]
for s in ['np.logical_and.reduce(np.array(True), where=np.array(True))', 'np.logical_or.reduce(np.array(False), where=np.array(False))',
          'np.bitwise_or.reduce(np.array(5), where=np.array(True))', 'np.gcd.reduce(np.array(6), where=np.array(True))',
          'np.gcd.reduce(np.array(6), axis=None, where=np.array(False))', 'np.logical_and.reduce(np.array(True), axis=(), where=np.array(True))',
          'np.logical_and.reduce(np.array(True), where=np.array(True), keepdims=True)',
          'np.logical_and.reduce(np.array(True), axis=None, where=False, keepdims=True)',
          'np.gcd.reduce(b2, axis=(0, 1), where=[[True, True], [True, True]])',
          'np.gcd.reduce(b2, axis=(0, 1), where=[[True, False], [True, True]], keepdims=True)',
          'np.gcd.reduce(b2, axis=(1, 0), where=[[True, False], [False, True]])', 'np.gcd.reduce(b2, axis=(), where=[[True, False], [False, True]])',
          'np.bitwise_or.reduce(np.ones((2, 0, 3), int), axis=(0, 1))', 'np.bitwise_or.reduce(np.ones((2, 0, 3), int), axis=(0, 2), keepdims=True)',
          'np.gcd.reduce(np.ones((2, 3, 4), int) * 6, axis=(0, 2), where=np.ones((3, 1), bool))', 'np.hypot.reduce(np.ones((2, 0)), axis=(0, 1))',
          'np.gcd.reduce(np.arange(6).reshape(2, 3), axis=(0, 0), where=[True, False, True])',
          'np.gcd.reduce(np.array([6, 18], "int16"), initial=40000, where=[False, True])',
          'np.gcd.reduce(np.array([6, 18], "int16"), initial=-40000, where=[False, True])',
          'np.gcd.reduce(np.array([], "int16"), initial=40000)', 'np.bitwise_and.reduce(np.array([6], "uint8"), initial=-1, where=[True])',
          'np.bitwise_or.reduce(np.array([6], "uint8"), initial=256, where=[True])',
          'np.gcd.reduce(np.array([6, 18], "int16"), initial=np.int64(40000), where=[False, True])',
          'np.gcd.reduce(np.array([6, 18], "int16"), initial=4.5, where=[False, True])',
          'np.gcd.reduce(np.array([6, 18], "int16"), initial=True, where=[False, True])',
          'np.logical_or.reduce(np.array([6, 18], "int16"), initial=40000, where=[False, True])',
          'np.add.reduceat([1.6, 1.6], [0], dtype="int64")', 'np.add.reduceat([1.6, 1.6, 2.5], [0, 2], dtype="int8")',
          'np.multiply.reduceat([1.6, 2.6], [0], dtype="int64")', 'np.add.reduceat(np.array([-1.5, 2]), [0], dtype="uint8")',
          'np.logical_and.reduceat([1.5, 0.5], [0], dtype=bool)',
          'np.clip(np.array([0], "int8"), 128, 200., where=[True])', 'np.clip(np.array([0], "int8"), 128, 200.)',
          'np.clip(np.array([0], "int8"), 128, 200)', 'np.clip(np.array([1], "int8"), np.int16(0), 2.5)', 'np.clip(3, np.int8(1), 2)',
          'np.clip(np.array([1], "int8"), 1j, 2)', 'np.clip(np.float32(1), 0, 2.)', 'np.clip([1, 5], 0, 2.5)',
          'np.clip(np.array([1], "int8"), 0, 2, signature="hhh->h")', 'np.clip(np.array([1], "int8"), 0, 2, dtype="int16")',
          'np.clip(np.array([1.5]), 0, 2, dtype="int16")', 'np.clip(np.array([1], "int8"), 0, 2, signature=(None, None, None, "int16"))',
          'np.clip(np.array([1], "int8"), 0, None, signature="hh->h")', 'np.clip(np.array([1], "int8"), 0, 2.5, dtype="int16")',
          'np.clip(np.array([1], "int8"), 0, 2, dtype="int16", casting="no")', 'np.clip(np.array([1], "int8"), np.array(0), 2, dtype="float32")',
          'np.clip(np.array([1.5]), 0, 2, dtype="int16", casting="unsafe")', 'np.clip(5, 0, 2, dtype="int16")',
          'np.clip(np.array([1], "int8"), 0, 2, signature="hfh->h")', 'np.clip(np.array([1], "int8"), 0, 2, signature=("h", "h", "h", "h"))',
          'np.clip(np.array([1], "int8"), 0, 2, dtype="int16", out=np.zeros(1, "int8"))']:
    show(s, lambda: eval(s))
for s, o in [('np.divide.reduceat([1, 2], [0], out=o)', np.array([9], "int64")), ('np.add.reduceat([1, 2], [0], out=o)', np.array([9, 8])),
             ('np.add.reduceat([1, 2, 3], [0, 2], out=o)', np.array([9, 8, 7])), ('np.add.reduceat([1, 2, 3], [0, 2], out=o)', np.array([9])),
             ('np.add.reduceat(np.ones((2, 2), int), [0], axis=1, out=o)', np.zeros((2, 3), int)),
             ('np.add.reduceat([[1, 2], [3, 4]], [0], axis=0, out=o)', np.zeros((2, 2), int)),
             ('np.add.reduceat([1, 2, 3], [0], out=o[::-1])', np.zeros(2, int)),
             ('np.add.reduceat([1.6, 2.6, 3], [0, 2], out=o, dtype="int64")', np.zeros(2)),
             ('np.equal.reduceat([True, False], [0], out=o)', np.zeros(1, bool)), ('np.logical_and.reduceat([1, 2], [0], out=o)', np.zeros(1, int)),
             ('np.add.reduceat([1.5, 2], [0], out=o)', np.array([9], "int64")), ('np.true_divide.reduceat([1., 2], [0], out=o)', np.array([9], "int64")),
             ('np.arctan2.reduceat([1, 2], [0], out=o)', np.array([9], "int64")), ('np.add.reduceat([1, 2], [0], out=o, dtype="float64")', np.array([9], "int64")),
             ('np.add.reduceat(np.array([1, 2], "int64"), [0], out=o)', np.array([9], "uint8"))]:
    show(s, lambda: eval(s), o)
with np.errstate(over="raise"):
    for s in ['np.isfinite(np.array([1e300]), signature="f->?", out=o)', 'np.isfinite(np.array([1e30]), signature="f->?", out=o)',
              'np.less(np.array([1e300]), 1., signature="ff->?", out=o)', 'np.less(np.array([1e30]), 1., signature="ff->?", out=o)',
              'np.isfinite(np.array([np.inf]), signature="f->?", out=o)', 'np.signbit(np.array([1e300]), signature="f->?", out=o)']:
        o = np.array([True])
        show(s, lambda: eval(s), o)
    show("isfinite cast, no out", lambda: np.isfinite(np.array([1e300]), signature="f->?"))
with np.errstate(divide="raise"):
    for s in ['np.floor_divide([1, 1], 0, out=m[:], where=m, casting="unsafe")', 'np.floor_divide([1, 1], 0, out=m, where=m, casting="unsafe")',
              'np.floor_divide([1, 1], 0, out=m[::-1], where=m, casting="unsafe")']:
        m = np.array([True, False])
        show(s, lambda: eval(s), m)

print("== fifth review: clip's dtype=None and its signature's length, masked reductions of a non-reorderable ufunc over")
print("   several axes, reduceat into an out the input broadcasts to, a masked lane's cast, disjoint views as out and mask")
a8 = np.array([1], "int8")
for kw in [dict(dtype=None), dict(dtype=None, signature="hhh->h"), dict(sig=None), dict(signature=None), dict(signature=5),
           dict(signature="hh->h"), dict(signature="hhh->hh"), dict(signature="hh"), dict(signature="h"), dict(signature=("h", "h", "h")),
           dict(signature=("int16",)), dict(signature=("int16", None, None, None)), dict(signature="hhd->h"),
           dict(sig="hhh->h", signature="hhh->h")]:
    show("clip %r" % (kw,), lambda: np.clip(a8, 0, 2, **kw))
    show("clip lo %r" % (kw,), lambda: np.clip(a8, 0, None, **kw))
show("clip lo hh->h", lambda: np.clip(a8, 0, None, signature="hh->h"))
show("clip lo tuple 3", lambda: np.clip(a8, None, 2, signature=("h", "h", "h")))
show("clip dtype=None float bound", lambda: np.clip(a8, 0, 2.5, dtype=None))
W = np.ones((2, 2), bool)
for n in ["add", "subtract", "multiply", "divide", "floor_divide", "power", "remainder", "maximum", "fmin", "hypot", "arctan2",
          "gcd", "lcm", "bitwise_xor", "logical_and", "left_shift", "copysign", "logaddexp"]:
    for ax in [(0, 1), (1, 0), (), (1,)]:
        show("%s.reduce masked %r" % (n, ax), lambda: getattr(np, n).reduce(np.arange(1, 5).reshape(2, 2), axis=ax, initial=1, where=W))
show("subtract.reduce review", lambda: np.subtract.reduce([[1, 2], [3, 4]], axis=(0, 1), initial=10, where=[[True, True], [True, True]]))
for ashape, idx, ax, oshape in [((2, 1), [0], 0, (1, 2)), ((2, 1), [0], 0, (2, 2)), ((2, 1), [0], 0, (1, 3)), ((2, 1), [0], 0, (3, 2)),
                                ((2, 1), [0, 1], 0, (2, 2)), ((1, 2), [0], 1, (2, 1)), ((1, 2), [0], 1, (2, 2)), ((1, 2), [0], 1, (3, 2)),
                                ((1, 2), [0, 1], 1, (3, 2)), ((3, 1), [0, 2], 0, (2, 2)), ((2, 2), [0], 1, (2, 2))]:
    o = np.full(oshape, 9)
    show("add.reduceat %r %r axis=%d out %r" % (ashape, idx, ax, oshape),
         lambda: np.add.reduceat(np.arange(1, 1 + int(np.prod(ashape))).reshape(ashape), idx, axis=ax, out=o), o)
with np.errstate(over="raise"):
    for w in [[False, True], [True, True], [True, False], True]:
        o = np.array([True, True])
        show("isfinite cast where=%r" % (w,), lambda: np.isfinite(np.array([1e300]), signature="f->?", where=w, out=o), o)
        o = np.array([True, True])
        show("less cast where=%r" % (w,), lambda: np.less(np.array([1e300, 1.]), 2., signature="ff->?", where=w, out=o), o)
with np.errstate(divide="raise"):
    for lab, mk in [("disjoint", lambda m: (m[:2], m[2:])), ("disjoint rev", lambda m: (m[2:], m[:2])),
                    ("interleaved", lambda m: (m[::2], m[1::2])), ("same elements", lambda m: (m[:2], m[:2])),
                    ("partial", lambda m: (m[1:3], m[2:])), ("reversed", lambda m: (m[:2], m[1::-1]))]:
        m = np.array([True, True, True, True])
        o, w = mk(m)
        show("floor_divide out/where %s" % lab, lambda: np.floor_divide([1, 1], [0, 0], out=o, where=w, casting="unsafe"), m)
    for lab, mk in [("rows", lambda m: (m[0], m[1])), ("cols", lambda m: (m[:, 0], m[:, 1])), ("col and row", lambda m: (m[:, 0], m[1])),
                    ("row and T row", lambda m: (m[0], m.T[0]))]:
        m = np.ones((2, 2), bool)
        o, w = mk(m)
        show("floor_divide out/where %s" % lab, lambda: np.floor_divide([1, 1], [0, 0], out=o, where=w, casting="unsafe"), m)

print("== sixth review: clip with no bound and a signature (positive's), a 0-d input's masked cast, reduceat into an empty out")
a16 = np.array([1], "int16")
for kw in [dict(signature="h->h"), dict(sig="h->h"), dict(signature="hh->h"), dict(signature="hhh->h"), dict(signature="d->d"),
           dict(signature="h->d"), dict(signature="f"), dict(signature=("h", "h")), dict(signature=(None, None)), dict(signature="b->b"),
           dict(dtype="float64"), dict(dtype=None), dict(signature="h->h", casting="no"), dict(signature="l->l", casting="no"), dict(signature=5)]:
    show("clip no bound %r" % (kw,), lambda: np.clip(a16, None, None, **kw))
with np.errstate(over="raise"):
    for x in [1e300, np.array(1e300), np.array([1e300, 1.]), np.array([1., 1e300])]:
        for w in [[True, False], [False, True], True, np.array(True)]:
            o = np.array([True, True])
            show("isfinite cast %r where=%r" % (x, w), lambda: np.isfinite(x, signature="f->?", where=w, out=o), o)
            o = np.array([True, True])
            show("less cast %r where=%r" % (x, w), lambda: np.less(x, 2., signature="ff->?", where=w, out=o), o)
            o = np.array([True, True])
            show("less cast y %r where=%r" % (x, w), lambda: np.less(2., x, signature="ff->?", where=w, out=o), o)
for ashape, idx, ax, oshape in [((2, 1), [0], 0, (0, 2)), ((2, 1), [0], 0, (0, 1)), ((2, 1), [0], 0, (1, 0)), ((2, 1), [0], 0, (0, 0)),
                                ((2, 2), [0], 0, (0, 2)), ((2, 1), [0, 1], 0, (2, 0)), ((1, 2), [0], 1, (0, 3)), ((1, 2), [0], 1, (3, 0)),
                                ((2, 0), [0], 0, (3, 0)), ((2, 1), [1], 0, (0, 2))]:
    o = np.full(oshape, 9)
    show("add.reduceat %r %r axis=%d empty out %r" % (ashape, idx, ax, oshape),
         lambda: np.add.reduceat(np.arange(1, 1 + int(np.prod(ashape))).reshape(ashape), idx, axis=ax, out=o), o)
