# Integers past int64 in NumPy: objects, computed with by their own operators and methods. The answers in
# test_numpy_large_integers.out are printed by Sage 10.10. Each row prints the value, the dtype and the type of an element,
# or an error's class. What we answer otherwise than Sage is in test_numpy_large_integers.deviations.md.
import warnings
import numpy as np
warnings.simplefilter("ignore")
A, C, E, F, G = 2^63, 2^65, -2^63-1, 2^64, 10^400
one, two, three, five = 1, 2, 3, 5
def kind(x):
    # (an Integer or Python's int: one type in Sagebrush)
    t = type(x).__name__
    return "int" if t == "Integer" else t
def show(name):
    try:
        r = eval(name)
        if isinstance(r, np.ndarray): t = "%r | %s %s | %s" % (r.tolist(), r.dtype, r.shape, kind(r.flat[0]) if r.dtype == object else "-")
        else: t = "%s | %s | %s" % (r, getattr(r, 'dtype', '-'), kind(r))
    except Exception as e:
        t = "TypeError" if isinstance(e, TypeError) else type(e).__name__
    print(name, "->", t)
def rows(title, names):
    print("#", title)
    for n in names: show(n)

rows("arrays", ["np.array(A)", "np.array([A])", "np.array([A, one])", "np.array([[A, one], [two, three]])", "np.array(-A)", "np.array([-A, one])",
  "np.array(E)", "np.array([A, None])", "np.array([A, 'a'])", "np.full(two, A)", "np.where([True, False], A, two)", "np.append([one, two], A)",
  "np.arange(A, A + three)", "np.arange(A - one, A + two)", "np.array([A], dtype=np.uint64)", "np.array([A], dtype=float)", "np.uint64(A)", "np.int64(A)"])
rows("exp, log and sqrt", ["np.%s(%s)" % (f, x) for f in ("exp", "log", "sqrt") for x in ("A", "C", "[A]", "[A, C]", "np.array([A, F])")]
  + ["np.sqrt(G)", "np.log(G)", "np.sqrt(F)", "np.exp(-A)", "np.exp(E)"])
rows("functions of one integer", ["np.%s(%s)" % (f, x) for f in ("negative", "positive", "absolute", "square", "sign", "reciprocal", "conjugate")
  for x in ("A", "E", "G", "[A, two]", "np.array([[E], [C]])")] + ["np.logical_not(A)", "np.floor(A)", "np.ceil(C)", "-np.array([A])", "abs(np.array([E]))"])
rows("operators", ["np.int64(two) * A", "A * np.int64(two)", "np.int64(two) + A", "np.uint64(five) * A", "A - np.int64(two)", "np.array([one, two]) * A",
  "A * np.array([one, two])", "np.array([one, two]) + A", "A - np.array([one, two])", "np.array([one, two]) < A", "np.array([A]) < five", "np.array([A, A]) / three",
  "A / np.array([two])", "np.array([two]) / A", "np.array([A, A]) // three", "np.array([A, A]) % five", "np.array([A, two])^two", "np.array([A, two]) + np.array([one, two])",
  "np.arange(three) * A", "np.array([one], dtype=np.uint64) * A", "np.array([one], dtype=np.uint8) * A", "np.array([one, two]) + [A, one]"])
rows("functions of two", ["np.%s(%s)" % (f, x) for f in ("add", "subtract", "multiply", "divide", "floor_divide", "remainder", "maximum", "minimum", "less", "equal",
  "greater_equal", "bitwise_and", "gcd") for x in ("A, three", "three, A", "A, A", "[A, five], three")] + ["np.power(A, two)", "np.power([A, two], three)", "np.left_shift(A, one)", "np.logical_and(A, one)"])
rows("sums, products, order", ["np.sum([A, A])", "np.array([A, two]).sum()", "np.prod([A, two])", "np.mean([A, A])", "np.array([A, two]).mean()", "np.cumsum([A, one])", "np.cumprod([A, two])",
  "np.dot([A], [A])", "np.dot([one, two], [A, one])", "np.array([[A, one], [two, three]]) @ np.array([one, two])", "np.matmul([[A]], [[two]])", "np.outer([A], [one, two])", "np.inner([A, one], [two, three])",
  "np.diff([A, one])", "np.max([A, one])", "np.min([A, one])", "np.argmax([one, A])", "np.sort([A, one])", "np.unique([A, A])", "np.any([A])", "np.all([A, A - A])", "np.clip([A, one], two - two, five)",
  "np.array([[A, one], [two, three]]).sum(axis=one)", "np.array([[A, one], [two, three]]).max(axis=one - one)", "np.polyval([one, two], A)", "np.isin(A, [A])", "np.array_equal([A], [A])"])
rows("beside lists, truth values and floats", ["np.%s(%s)" % (f, x) for f in ("maximum", "minimum", "add", "less") for x in ("A, [one, two]", "[A, one], [two, C]",
  "np.array([True, False]), A", "A, np.array([1.5, 2.5])", "np.array([A, one]), np.array([1.5, 2.5])")] + ["np.add([one, two], A)", "np.array([True, False]) * A", "np.equal(A, np.array([True, False]))"])

# (from here each row is Sage code of its own, so its literals are Integers)
def exact(title, names):
    print("#", title)
    for n in names: show_sage(n)
def show_sage(name):
    try:
        r = sage_eval(name, globals())
        if isinstance(r, np.ndarray): t = "%r | %s %s" % (r.tolist(), r.dtype, r.shape)
        else: t = "%s | %s" % (r, kind(r))
    except Exception as e:
        t = type(e).__name__
    print(name, "->", t)
def done(f, a, *args):
    f(a, *args)
    return a
def iadd(a, b):
    a += b
    return a
def imatmul(a, b):
    a @= b
    return a
def zeros(*shape):
    return np.zeros(shape, dtype=object)
exact("a large integer beside others: each by its own function", ["np.%s(%s)" % (f, x) for f in ("exp", "log", "sqrt")
  for x in ("[A, 1]", "[A, 0]", "[(A+1)^2, 1]", "[[A, 1], [2, 3]]", "[A, 1.5]", "[A, pi]", "np.array([1, 3], dtype=object)", "[A, None]", "[A, 'a']")]
  + ["np.log([A, 1/2])", "np.sqrt([A, 1/4])", "np.log([1, 4])", "np.sqrt([1/2, 1/4])"])
exact("reductions", ["np.sum([A, -A, 2^62], initial=2^62)", "np.sum([2^62], initial=2^62, dtype=object)", "np.prod([A, 2], initial=1/2)", "np.subtract.reduce([A, 1])",
  "np.sum([[A, 1], [2, 3]], axis=0, initial=A)", "np.sum([A, 1], where=[True, False], initial=0)", "np.sum([A, 1], where=[True, False])", "np.max([A, 1], initial=A + 1)",
  "np.max([1, 2], initial=A, dtype=object)", "np.logical_or.reduce([A, 0])", "np.logical_and.reduce([A, 2])", "np.sum(zeros(0))", "np.prod(zeros(0), where=False)",
  "np.sum([A, 1], out=zeros())", "np.sum([A, 1], out=np.zeros(()))", "np.add.reduce([[A, 1], [2, 3]], axis=None, keepdims=True)"])
exact("mean, average, variance", ["np.mean([A, 1], out=zeros())", "np.mean([A, 1])", "np.mean([[A, 1], [2, 3]], axis=0)", "np.average([A])", "np.average([A, 1])",
  "np.average([A, 1], weights=[1, 3])", "np.average([A, 1], weights=[1, -1])", "np.var([A, 1])", "np.var([A, A + 2], ddof=1)", "np.mean([A, 1/2])"])
exact("accumulate and at", ["np.maximum.accumulate([A, 2])", "np.subtract.accumulate([A, 1])", "np.add.accumulate([[A, 1], [2, 3]], axis=1)", "np.add.accumulate([[A, 1]], axis=None)",
  "done(np.add.at, np.array([2^62], dtype=object), [0], 2^62)", "done(np.add.at, np.array(A), (), 2)", "done(np.negative.at, np.array([A, 1]), [0])"])
exact("where= and casting=", ["np.divide([A, A], [1, 0], where=[True, False], out=zeros(2))", "np.divide([A, A], [1, 0], where=[True, False])", "np.sqrt([A^2, None], where=[True, False])",
  "np.negative([A, 1], where=[False, True])", "np.add([A, 1], np.array([1, 2]), casting='no')", "np.add([A, 1], [1, 2], out=np.zeros(2))"])
exact("dot, @, clip", ["np.dot(np.array(A), np.array(3))", "np.dot([A, 1], [1, 2], out=zeros())", "np.dot([A, 1], [1, 2], out=np.zeros(()))", "imatmul(np.array([[A, 1], [0, 1]]), np.array([[A, 1], [0, 1]]))",
  "np.clip([A, 1], 2, A - 1)", "np.clip([A, 1], None, 5)", "np.clip([A, 1], None, None)"])
exact("beside other arrays", ["np.equal(2^63 + 1, np.array([float(2^63)]))", "np.array([float(2^63)]) < 2^63 + 1", "iadd(np.array([2^63], dtype=np.uint64), 2^63)", "iadd(np.array([A]), 1)",
  "np.gradient([2^63 + 1, 2^63])", "np.linspace(2^63, 2^63 + 2, 3)", "np.linspace(2^63 - 1, 2^63 + 1, 3)", "np.linspace(-2^63 - 1, -2^63 + 1, 3)", "np.linspace(1, 2^63, 2)", "np.float_power(np.array([1], dtype=object), 2)", "np.float_power([A], 2)"])
