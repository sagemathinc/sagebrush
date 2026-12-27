"""Examples of the pages, own choices, odd values, time and memory of `[` (lib/_rill/parts/one_index/), on Rill's own
values.  The expected values are those R 4.5.3 printed, named by program (rill-tests/basis/one-index/BASIS.md)."""
import itertools, math, sys, time
try: import tracemalloc                # the engine has none
except ImportError: tracemalloc = None
import rill_stub as R
from _rill import mem

# what to run: all of it, or 'checks', 'million', or 'odd K N', part K (from 0) of N of the odd calls
PART = sys.argv[1] if len(sys.argv) > 1 else "all"
SHARD, SHARDS = (int(sys.argv[2]), int(sys.argv[3])) if PART == "odd" else (0, 1)
from _rill.parts.one_index.one_index import kept, subset
from rill_stub import MISSING as _, NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl

done = failed = 0


def check(what, got, want):
    global done, failed
    done += 1
    if got != want:
        failed += 1
        print("FAILED", what, "\n  got ", got, "\n  want", want)


def flat(v):
    if v is NULL: return None
    if isinstance(v, RList): return [flat(e) for e in v.data] + ([flat(v.attrs["names"])] if v.attrs else [])
    a = {k: flat(e) for k, e in (v.attrs or {}).items()}
    return (list(v.data), a) if a else list(v.data)


def read(x, *subs, **drop):
    s = R.Session()
    args = [(None, x)] + [(None, i) for i in subs] + [("drop", d) for d in drop.values()]
    try: r = flat(subset(s, None, args))
    except RError as e: r = "E " + e.message
    except NotSupported as e: r = "refused"
    return (r, s.warnings) if s.warnings else r


def arr(data, dim, dimnames=None, cls=None, tags=None, make=int_, **more):
    v = make(data); v.attrs = {"dim": int_(dim)}
    if dimnames: v.attrs["dimnames"] = RList([NULL if d is None else chr_(d) for d in dimnames], {"names": chr_(tags)} if tags else None)
    v.attrs.update(more)
    if cls: v.attrs["class"] = chr_([cls])
    return v


def with_(v, **attrs):
    return RVector(v.type, v.data, {k.rstrip("_"): a for k, a in attrs.items()})


F, T = lgl([False]), lgl([True])
OUT, COUNT = "E subscript out of bounds", "E incorrect number of dimensions"
SIGN = "E only 0's may be mixed with negative subscripts"

# --- examples of the help page Extract
x = int_(range(1, 13))
m = arr(range(1, 7), [2, 3], [["a", "b"], ["A", "B", "C"]])
check("x[10]", read(x, dbl([10.0])), [10])
check("x[-1]", read(x, dbl([-1.0])), list(range(2, 13)))
check("m[1,]", read(m, dbl([1.0]), _), ([1, 3, 5], {"names": ["A", "B", "C"]}))
check("m[1, , drop=FALSE]", read(m, dbl([1.0]), _, drop=F), ([1, 3, 5], {"dim": [1, 3], "dimnames": [["a"], ["A", "B", "C"]]}))
check("m[,c(T,F,T)]", read(m, _, lgl([True, False, True])), ([1, 2, 5, 6], {"dim": [2, 2], "dimnames": [["a", "b"], ["A", "C"]]}))
check("m[cbind()]", read(m, arr([1, 2, 1, 3, 2, 1], [3, 2])), "refused")
check("m[ci]", read(m, arr(["a", "b", "a", "A", "C", "B"], [3, 2], make=chr_)), "refused")
check("m[,-1]", read(m, _, dbl([-1.0])), ([3, 4, 5, 6], {"dim": [2, 2], "dimnames": [["a", "b"], ["B", "C"]]}))
check("(1:5)[3.999]", read(int_(range(1, 6)), dbl([3.999999999])), [3])
nx = with_(dbl([123.0, math.pi]), names=chr_(["Abc", "pi"]))
check("nx[1]", read(nx, dbl([1.0])), ([123.0], {"names": ["Abc"]}))
check("nx['pi']", read(nx, chr_(["pi"])), ([math.pi], {"names": ["pi"]}))
check("li[1]", read(RList([int_([1])]), dbl([1.0])), "refused")
# --- page drop
full = arr(range(1, 13), [1, 3, 1, 1, 2, 1, 2])
check("dim(drop())", read(full, *[_] * 7)[1], {"dim": [3, 2, 2]})
one = lambda *dn: arr([0], [1, 1, 1], dn)
check("one label", read(one(None, ["b"], None), T, T, T), ([0], {"names": ["b"]}))
check("two labels", read(one(["a"], ["b"], None), T, T, T), [0])
# --- R Language Definition 3.4
v = with_(int_([1, 2, 3]), names=chr_(["a", "b", "c"]))
check("x[NA]", read(v, lgl([None])), ([None] * 3, {"names": [None] * 3}))
check("x[c(1,NA)]", read(v, dbl([1.0, None])), ([1, None], {"names": ["a", None]}))
check("m[FALSE,]", read(arr(range(1, 5), [2, 2]), F, _), ([], {"dim": [0, 2]}))

# --- choices, forms 1 to 5
M = arr(range(1, 7), [2, 3], [["a", "b"], ["x", "y", "z"]])
A = arr(range(1, 25), [2, 3, 4])
N = arr(range(1, 9), [2, 2, 2], [["a", "b"], ["c", "d"], ["e", "f"]], tags=["p", "q", "r"])
t = arr([1, 2, 3], [3], [["a", "b", "c"]], "table")
d1 = arr([1, 2, 3, 4], [4])
sm = with_(dbl([1.0, 5.0, 9.0]), names=chr_(["Min.", "Mean", "Max."]), class_=chr_(["summaryDefault", "table"]))
r = with_(int_([2, 1, -1]), match_length=int_([1, 1, -1]))
z = with_(int_([1, 2, 3]), class_=chr_(["zz"]), foo=chr_(["u"]))
mask = arr([False, False, True, True, True, True], [2, 3], make=lgl)
table = lambda data, names, dim=None: (data, {"dim": [len(data)], "dimnames": [names], "class": ["table"]})
no_table = ([1], {"names": ["a"]})
for what, got, want in [
    ("a0", read(M, int_([1, 2, 3])), [1, 2, 3]), ("a1", read(M, chr_(["a"])), [None]),
    ("a2", read(M, mask), [3, 4, 5, 6]), ("a3", read(M, dbl([-1.0])), [2, 3, 4, 5, 6]),
    ("a4", read(M, dbl([0.0])), []), ("a5", read(M, lgl([None])), [None] * 6),
    ("a7", read(M, dbl([7.0])), [None]), ("a8", read(M, _), flat(M)), ("a9", read(M, NULL), []),
    ("a11", read(M, lgl([True, None])), [1, None, 3, None, 5, None]), ("a12", read(M, dbl([1.0, -1.0])), SIGN),
    ("a13", read(M, dbl([-1.0, None])), SIGN), ("a15", read(M, dbl([2.9, -0.5])), [2]),
    ("a16", read(M, dbl([1e10])), [None]), ("a17", read(M, dbl([-1e10])), [1, 2, 3, 4, 5, 6]),
    ("a20", read(M, dbl([-math.inf])), [None]), ("a22", read(M, RVector("complex", [1j])), "E invalid subscript type 'complex'"),
    ("a23", read(M, RList([])), "E invalid subscript type 'list'"), ("a33", read(M, lgl([False] * 7 + [True])), [None]),
    ("a35", read(t, dbl([1.0])), no_table), ("a36", read(t, chr_(["a"])), no_table),
    ("a37", read(t, lgl([False, False, True])), ([3], {"names": ["c"]})), ("a38", read(t, int_([2, 3])), table([2, 3], ["b", "c"])),
    ("a39", read(t, chr_(["a", "zz"])), table([1, None], ["a", None])), ("a40", read(t, dbl([5.0])), ([None], {"names": [None]})),
    ("a41", read(t, dbl([0.0])), ([], {"names": []})), ("a44", read(t, _), flat(t)), ("a48", read(t, T, drop=F), table([1, 2, 3], ["a", "b", "c"])),
    ("b23", read(t, dbl([0.0]), drop=F), ([], {"dim": [0], "dimnames": [None], "class": ["table"]})),
    ("b32", read(t, dbl([1.0]), drop=dbl([0.0])), table([1], ["a"])), ("b37", read(t, dbl([1.0]), drop=RList([F])), no_table),
    ("a56", read(t, T, T), COUNT), ("a69", read(d1, dbl([1.0])), [1]), ("a70", read(d1, int_([2, 3])), ([2, 3], {"dim": [2]})),
    ("a90", read(A, dbl([1.0]), dbl([2.0]), dbl([3.0])), [15]), ("a91", read(A, _, _, dbl([1.0])), (list(range(1, 7)), {"dim": [2, 3]})),
    ("a95", read(A, _, _, dbl([1.0]), drop=F), (list(range(1, 7)), {"dim": [2, 3, 1]})), ("a96", read(A, dbl([3.0]), T, T), OUT),
    ("a97", read(A, T, T), COUNT), ("a98", read(A, T, T, T, T), COUNT), ("a105", read(A, chr_(["a"]), T, T), "E no 'dimnames' attribute for array"),
    ("a106", read(A, lgl([True] * 3), T, T), "E (subscript) logical subscript too long"),
    ("a110", read(A, int_([1, 2, 3])), [1, 2, 3]), ("a127", read(N, chr_(["a"]), chr_(["c"]), chr_(["e"])), [1]),
    ("a128", read(N, _, _, dbl([1.0])), ([1, 2, 3, 4], {"dim": [2, 2], "dimnames": [["a", "b"], ["c", "d"], ["p", "q"]]})),
    ("a130", read(N, chr_(["a"]), chr_(["c"]), _), ([1, 5], {"names": ["e", "f"]})), ("a131", read(N, chr_(["a"]), chr_(["zz"]), T), OUT),
    ("a141", read(N, chr_([None]), T, T), OUT), ("a149", read(r, dbl([1.0])), [2]), ("a150", read(r, _), flat(r)),
    ("a158", read(z, dbl([1.0])), [1]), ("a159", read(z), ([1, 2, 3], {"foo": ["u"]})),
    ("a167", read(int_([1, 2, 3]), T, _), COUNT), ("c8", read(sm, chr_(["Mean"])), ([5.0], {"names": ["Mean"], "class": ["table"]})),
    ("c97", read(A, dbl([-2147483648.0]), dbl([1.0]), dbl([1.0])), ([None], ["NAs introduced by coercion to integer range"])),
    ("c101", read(A, dbl([2147483647.5]), T, T), OUT), ("d91", read(A, dbl([5.0, -1.0]), T, T), OUT),
    ("table 2-way", read(arr([1, 2], [1, 2], None, "table"), T), "refused"), ("date", read(with_(dbl([1.0]), class_=chr_(["Date"])), T), "refused"),
    ("factor", read(with_(int_([1]), levels=chr_(["a"]), class_=chr_(["factor"])), T), "refused"),
    ("no object", read(_), "refused")]:
    check(what, got, want)
check("kept, table", list(kept(t, RVector("integer", [1], {"names": chr_(["a"])}))), ["names"])
check("kept, own attribute", list(kept(r, int_([1]))), [])

# --- time series (row 51): refused where the result stays a series, else a plain value
def tsp(a, b, f): return dbl([float(a), float(b), float(f)])
def series(v, times=(2001, 2003, 1), cls=("mts", "ts", "matrix", "array")):
    v.attrs = {**(v.attrs or {}), "tsp": tsp(*times), "class": chr_(cls)}
    return v
def named(sub, x, **drop):
    s = R.Session()
    try: return flat(subset(s, None, [(None, x)] + sub + [("drop", d) for d in drop.values()]))
    except NotSupported: return "refused"
    except RError as e: return "E " + e.message
S = lambda: series(arr(range(1, 7), [3, 2], [None, ["a", "b"]]))
bare = series(arr(range(1, 7), [3, 2]), cls=("mts", "ts", "matrix"))
flatrow = series(arr([1, 2, 3], [1, 3], [["x"], ["a", "b", "c"]]), (2001, 2001, 1))
uni = series(dbl([5.0, 6.0, 7.0]), cls=("ts",))
cube3 = series(arr(range(12), [3, 2, 2]))
seat = series(arr(range(1, 7), [3, 2], [None, ["a", "b"]]), (1970.0000000000032, 1970.1666666666699, 12))   # finding 1 of round 2
one_ = dbl([1.0])
labelled = ([1, 2, 3, 4, 5, 6], {"dim": [3, 2], "dimnames": [None, ["a", "b"]]})
for n_, x_ in enumerate((S(), bare, flatrow, uni, seat, series(arr([1, 2, 3], [3]), cls=("mine", "ts")), arr(range(6), [3, 2], cls="ts"))):
    for d in ({}, {"drop": F}, {"drop": T}, {"drop": lgl([None])}):
        check("x[] %d" % n_, read(x_, **d), "refused"); check("x[empty] %d" % n_, read(x_, _, **d), "refused")
        if "dim" in x_.attrs and len(x_.attrs["dim"].data) == 2:
            for i in (_, one_, dbl([0.0]), dbl([9.0]), lgl([True]), int_([2, 1]), chr_(["a"]), NULL):
                check("x[, j] %d" % n_, read(x_, _, i, **d), "refused")
for what, got, want in [
    ("f24 count first", read(uni, _, one_), COUNT), ("three for two", read(S(), _, _, one_), COUNT), ("three extents", read(cube3, one_, _, one_), "refused"), ("f2296", read(cube3, _, _, one_), "refused"),
    ("f8", read(uni, one_), [5.0]), ("x[x > 2]", read(uni, lgl([False, True, True])), [6.0, 7.0]), ("uni[-1]", read(uni, dbl([-1.0])), [6.0, 7.0]), ("uni[9]", read(uni, dbl([9.0])), [None]),
    ("f490 x[1:3]", read(S(), int_([1, 2, 3])), [1, 2, 3]), ("f574 x[1, ]", read(S(), one_, _), ([1, 4], {"names": ["a", "b"]})),
    ("f576 x[1:3, ]", read(S(), int_([1, 2, 3]), _), labelled), ("f588 x[TRUE, ]", read(S(), T, _), labelled), ("f578 x[1:3, 1]", read(S(), int_([1, 2, 3]), one_), [1, 2, 3]),
    ("seat x[1:3, 1]", read(seat, int_([1, 2, 3]), one_), [1, 2, 3]), ("out of extent", read(S(), dbl([9.0]), one_), OUT),
    ("g311", named([("i", one_), ("j", one_)], S()), ([1], {"names": ["a"]})), ("g305 now", named([(None, _), ("j", one_)], S()), "refused"), ("g315", named([("j", one_), (None, _)], S()), "refused"),
    ("kept, series", list(kept(uni, dbl([5.0]))), []),
    ]: check(what, got, want)
# --- noquote and I() (rows 47, 48), order of x[] (49), other types (39), formula (40)
q = lambda *c, **a: with_(chr_(["p", "q", "r"]), names=chr_(["a", "b", "c"]), class_=chr_(list(c)), **a)
qm = lambda c: arr(["a", "b", "c", "d"], [2, 2], [["a", "b"], ["c", "d"]], cls=c, make=chr_)
def keys(v): return list(v[1])
box = lambda n: arr(range(n), [n], [["a", "b"][:n]] if n else [None], None, ["k"], u=one_)
for what, got, want in [
    ("g691", read(q("noquote"), one_), (["p"], {"names": ["a"], "class": ["noquote"]})), ("g705", read(with_(chr_(["p", "q"]), class_=chr_(["noquote"])), one_), (["p"], {"class": ["noquote"]})),
    ("g715", read(qm("noquote"), _, one_), (["a", "b"], {"names": ["a", "b"], "class": ["noquote"]})), ("g709", read(q("noquote", u=one_), one_)[1]["u"], [1.0]),
    ("g810", read(q("noquote", "own"), chr_(["b"]))[1]["class"], ["noquote", "own"]), ("quiet22_70", keys(read(with_(int_([1, 2]), class_=chr_(["noquote"]), note=one_), one_)), ["class", "note"]),
    ("g749", read(q("AsIs"), one_), (["p"], {"names": ["a"], "class": ["AsIs"]})), ("g767", read(q("AsIs", u=one_), one_)[1], {"names": ["a"], "class": ["AsIs"]}), ("g766", read(q("AsIs", u=one_))[1]["u"], [1.0]),
    ("I(matrix)", read(q("AsIs", "matrix", "array"), one_)[1]["class"], ["AsIs"]), ("g773", read(qm("AsIs"), _, one_), (["a", "b"], {"names": ["a", "b"], "class": ["AsIs"]})),
    ("two classes", read(q("AsIs", "table"), one_), "refused"), ("g702", named([("x", one_)], q("noquote")), "refused"),
    ("g567", keys(read(box(1))), ["dim", "dimnames", "u"]), ("g568", keys(read(box(1), _, drop=F)), ["dim", "u", "dimnames"]), ("g531", keys(read(box(0))), ["dim", "dimnames", "u"]), ("g532", keys(read(box(0), drop=F)), ["dim", "u", "dimnames"]), ("g607", keys(read(box(2), _, drop=T)), ["dim", "u", "dimnames"]),
    ("g572", keys(read(box(1), drop=lgl([None]))), ["dim", "dimnames", "u"]), ("g676", keys(read(arr([1, 2, 3, 4], [2, 2], [["a", "b"], ["c", "d"]], u=one_), drop=F)), ["dim", "dimnames", "u"]),
    ("formula", read(arr([1, 2, 3, 4], [2, 2], cls="formula"), _, one_), "refused"),
    ("g1212", read(R.Other("language"), one_), "refused"), ("g1248", read(R.Other("special"), one_), "E object of type 'special' is not subsettable"),
    ]: check(what, got, want)

# --- odd values for every argument: a value, RError or NotSupported, never another exception
odd = [_, NULL, lgl([]), lgl([None]), T, int_([]), int_([None, 0, -1]), dbl([math.nan, 1e300]), dbl([-1e300]), dbl([math.inf, None]),
       chr_([]), chr_([None, "", "a"]), RVector("complex", [None, 1j]), RList([]), RList([int_([1])], {"names": chr_(["a"]), "row.names": int_([1]), "class": chr_(["data.frame"])}),
       with_(int_([1, None]), levels=chr_(["a"]), class_=chr_(["factor"])), arr([1, 1], [1, 2]), arr([], [0, 3]), t, A, N, sm,
       R.Other("closure"), R.Other("builtin"), R.Other("environment"), R.Other("symbol"), R.Other("language"), dbl([1.0] * 50), lgl([True] * 50)]
objects = odd + [M, d1, r, z, arr([], [0, 2, 2]), arr([], [0], [None], "table"), S(), bare, flatrow, uni, series(arr([], [0, 2])), arr([1, 2], [2, 1], cls="ts"), q("noquote", u=one_), qm("AsIs"), R.Other("language")]
calls = 0
for bad in (NULL, chr_(["a"]), RList([]), dbl([]), dbl([1.0]), dbl([1.0, None, 1.0]), dbl([1.0, 3.0, 0.0]), dbl([1e308, 1e308, 1e-300]), dbl([math.nan, 1.0, math.inf])):
    v = S(); v.attrs["tsp"] = bad; objects.append(v)
for x in objects[SHARD::SHARDS] if PART in ("all", "odd") else ():
    lists = itertools.chain(((i,) for i in odd), itertools.product(odd, odd), itertools.product(odd[::2], odd[1::2], odd[::3]))
    for subs in itertools.chain([()], lists):
        calls += 1
        try: subset(R.Session(), None, [(None, x)] + [(None, i) for i in subs])
        except (RError, NotSupported): pass
    for d in odd:
        for subs in ((), (T,), (T, _), (T, _, T)):
            calls += 1
            try: subset(R.Session(), None, [("x", x), ("drop", d)] + [("i", i) for i in subs])
            except (RError, NotSupported): pass
try: subset(R.Session(), None, [])
except NotSupported: calls += 1

# --- time and memory
n = 10 ** 6 if PART in ("all", "million") else 1000
big = arr(range(n), [n // 10, 10]); big.data = list(range(n))
cube = arr([], [n // 100, 10, 10], [None, None, [str(k) for k in range(10)]]); cube.data = big.data
named = with_(int_([]), names=chr_(["n%d" % k for k in range(n)])); named.data = big.data
if tracemalloc: tracemalloc.start()
for x, subs in () if tracemalloc is None else ((big, [dbl([5.0])]), (cube, [int_([5]), int_([6]), int_([7])]), (named, [int_([9])]), (named, [chr_(["n999999"])]), (big, [])):
    tracemalloc.reset_peak(); before = tracemalloc.get_traced_memory()[0]
    subset(R.Session(), None, [(None, x)] + [(None, i) for i in subs])
    check("no copy for one value", tracemalloc.get_traced_memory()[1] - before < 20000, True)
if tracemalloc: tracemalloc.stop()


def best(x, i):
    out = []
    for k in range(3):
        a = time.perf_counter(); subset(R.Session(), None, [(None, x), (None, i)]); out.append(time.perf_counter() - a)
    return min(out)


plain = int_([]); plain.data = big.data
kinds = {"numbers": int_(range(1, n + 1)), "doubles": dbl([float(k) for k in range(1, n + 1)]), "mask": lgl([k % 2 == 0 for k in range(n)]), "minus one": dbl([-1.0])}
print("seconds for a million places, plain vector / matrix:",
      {k: "%.2f / %.2f" % (best(plain, i), best(big, i)) for k, i in kinds.items()}, "text: %.2f" % best(named, chr_(named.attrs["names"].data)))
# (a billion values, under an allowance of its own: whether they fit doesn't depend on the machine's memory)
allowance, mem._allowance = mem._allowance, lambda: (10 ** 9 - mem.open_bytes(), None)
try: read(A, *[int_([1] * 1000)] * 3)
except R.TooMuchMemory: got = "refused before it is made"
finally: mem._allowance = allowance
check("too much memory", got, "refused before it is made")
# --- question 11, row 52: a class with its own way of reading is refused, never lost
for name in ("Surv", "shingle"):
    check(name, read(with_(dbl([1.0, 2.0]), class_=chr_([name])), one_), "refused")
    check(name + " matrix", read(arr([1.0, 2.0], [2, 1], cls=name, make=dbl), one_, _), "refused")
print("checks", done, "failed", failed, "; odd calls without an exception", calls)
