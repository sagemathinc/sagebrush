# Series.value_counts as pandas 3.1 decides its buckets, flags and names (audit B2103): an object column's values
# matched as pandas' hash table of Python objects matches them (the first value seen on the left of ==, a comparison
# that raises counting as unequal, so Decimal(1) then np.int32(1) are two values and the reverse order one); each flag
# tested as often and in the order pandas' value_counts_internal tests it; the index named after the Series' public
# name, a name taken from an Index or Series given as data, and an unhashable name refused.
from collections import namedtuple
from decimal import Decimal
from fractions import Fraction
import numpy as np
import pandas as pd
from _cases import case


def counts(r):
    return (r.name, str(r.dtype), r.index.name, [(type(k).__name__, str(k)) for k in r.index.tolist()], r.tolist())


ints = [np.int8(1), np.uint8(1), np.int32(1), np.int64(1)]
others = [1, 1.0, True, np.float64(1), np.float32(1), np.bool_(True), Fraction(1)]
for v in ints + others:
    t = type(v).__name__
    for normalize in (False, True):
        for sort in (False, True):
            tag = "%s%s" % ("-normalize" if normalize else "", "-sort" if sort else "")
            case("decimal-then-%s%s" % (t, tag),
                 lambda: counts(pd.Series([Decimal("1"), v], dtype=object).value_counts(normalize=normalize, sort=sort)))
            case("%s-then-decimal%s" % (t, tag),
                 lambda: counts(pd.Series([v, Decimal("1")], dtype=object).value_counts(normalize=normalize, sort=sort)))
case("decimal-int32-repr", lambda: pd.Series([Decimal("1"), np.int32(1)], dtype=object).value_counts(normalize=True, sort=False))
case("decimal-int8-int8", lambda: counts(pd.Series([Decimal("2"), np.int8(2), np.int8(2), Decimal("2.0")], dtype=object).value_counts()))
case("int8-decimal-decimal", lambda: counts(pd.Series([np.int8(2), Decimal("2"), Decimal("2.0"), np.int8(2)], dtype=object).value_counts()))
case("decimal-uint8-dropna-false",
     lambda: counts(pd.Series([Decimal("1"), None, np.uint8(1), None], dtype=object).value_counts(dropna=False, sort=False)))
case("decimal-half-float", lambda: counts(pd.Series([Decimal("1.5"), np.float64(1.5), 1.5], dtype=object).value_counts()))
case("int-then-decimal-int8", lambda: counts(pd.Series([1, Decimal("1"), np.int8(1)], dtype=object).value_counts(sort=False)))


class Raising(object):
    """Equal hashes, an == that raises: pandas counts them apart."""

    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        return 7

    def __eq__(self, other):
        if self is other:
            return True
        raise TypeError("no comparison")

    def __repr__(self):
        return "Raising(%s)" % self.tag


class Left(object):
    """Equal hashes, an == decided by the left operand alone."""

    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        return 7

    def __eq__(self, other):
        return self.tag == "x"

    def __repr__(self):
        return "Left(%s)" % self.tag


ra, rb = Raising("a"), Raising("b")
case("raising-eq", lambda: counts(pd.Series([ra, rb, ra], dtype=object).value_counts(sort=False)))
case("raising-eq-normalize", lambda: counts(pd.Series([ra, rb, rb], dtype=object).value_counts(normalize=True)))
case("left-eq-x-first", lambda: counts(pd.Series([Left("x"), Left("y")], dtype=object).value_counts(sort=False)))
case("left-eq-y-first", lambda: counts(pd.Series([Left("y"), Left("x")], dtype=object).value_counts(sort=False)))


class Flag(object):
    """A flag whose truth is `first` the first time it is tested and the opposite after."""

    def __init__(self, first):
        self.first = first
        self.calls = 0

    def __bool__(self):
        self.calls += 1
        return self.first if self.calls == 1 else not self.first


x = pd.Series([3, 1, 1, np.nan, 2, 2, 2, np.nan])
for kw in ("normalize", "sort", "dropna"):
    for first in (True, False):
        def run(kw=kw, first=first):
            f = Flag(first)
            r = x.value_counts(**{kw: f})
            return counts(r), f.calls
        case("flag-%s-%s" % (kw, first), run)
case("flag-normalize-witness", lambda: counts(pd.Series([1, 1]).value_counts(normalize=Flag(True))))
case("flag-normalize-int8", lambda: counts(pd.Series([1, 1, 2]).astype("int8").value_counts(normalize=Flag(True))))
case("flag-normalize-uint8", lambda: counts(pd.Series([1, 1, 2]).astype("uint8").value_counts(normalize=Flag(False))))
case("flag-normalize-float", lambda: counts(pd.Series([0.5, 0.5, 2.0]).value_counts(normalize=Flag(True))))
case("ascending-flag", lambda: counts(x.value_counts(ascending=Flag(True))))
case("ascending-str", lambda: counts(x.value_counts(ascending="x")))
case("ascending-str-no-sort", lambda: counts(x.value_counts(ascending="x", sort=False)))
case("ascending-list", lambda: counts(x.value_counts(ascending=[True])))
case("ascending-list-two", lambda: counts(x.value_counts(ascending=[True, False])))
case("ascending-np-bool", lambda: counts(x.value_counts(ascending=np.bool_(True))))
case("ascending-one", lambda: counts(x.value_counts(ascending=1)))
case("ascending-none", lambda: counts(x.value_counts(ascending=None)))
case("normalize-str", lambda: counts(x.value_counts(normalize="x")))
case("normalize-zero", lambda: counts(x.value_counts(normalize=0)))
case("normalize-list", lambda: counts(x.value_counts(normalize=[1])))
case("dropna-str", lambda: counts(x.value_counts(dropna="")))


class Visible(pd.Series):
    """A Series whose public name differs from the one it was built with."""

    @property
    def name(self):
        return "visible"

    @name.setter
    def name(self, value):
        pass


case("subclass-name", lambda: counts(Visible([1], name="stored").value_counts()))
case("subclass-name-reset-index", lambda: Visible([1, 2, 2], name="stored").value_counts().reset_index().columns.tolist())
case("subclass-name-normalize", lambda: counts(Visible([1, 2, 2]).value_counts(normalize=True)))
case("unhashable-name-list", lambda: pd.Series([1], name=[]))
case("unhashable-name-dict", lambda: pd.Series([1], name={}))
case("unhashable-name-index-data", lambda: pd.Series(pd.Index([1]), name=[1]))
case("unhashable-name-set", lambda: pd.Series([1]).__setattr__("name", []))
case("hashable-name-tuple", lambda: counts(pd.Series([1], name=(1, 2)).value_counts()))
case("index-data-name", lambda: counts(pd.Series(pd.Index([1, 1, 2], name="sample")).value_counts()))
case("index-data-name-given", lambda: counts(pd.Series(pd.Index([1], name="sample"), name="x").value_counts()))
case("index-data-name.series", lambda: pd.Series(pd.Index([1.5, 2.5], name="sample")))
case("series-data-name", lambda: counts(pd.Series(pd.Series([1], name="q")).value_counts()))
case("series-data-subclass-name", lambda: pd.Series(Visible([1], name="stored")).name)


# Decimal subclasses: only Decimal's own __eq__ raises against a NumPy integer; an override is called as it is, and
# with the NumPy integer first, NumPy's == hands the Decimal a Python int (reflected, so the override decides there too).
class DecTrue(Decimal):
    def __eq__(self, other):
        return True

    __hash__ = Decimal.__hash__


class DecFalse(Decimal):
    def __eq__(self, other):
        return False

    __hash__ = Decimal.__hash__


class DecNotImplemented(Decimal):
    def __eq__(self, other):
        return NotImplemented

    __hash__ = Decimal.__hash__


class DecPlain(Decimal):
    pass


for cls in (DecTrue, DecFalse, DecNotImplemented, DecPlain):
    for v in ints:
        t = type(v).__name__
        for normalize in (False, True):
            tag = "-normalize" if normalize else ""
            case("%s-then-%s%s" % (cls.__name__, t, tag),
                 lambda: counts(pd.Series([cls("1"), v], dtype=object).value_counts(normalize=normalize, sort=False)))
            case("%s-then-%s%s" % (t, cls.__name__, tag),
                 lambda: counts(pd.Series([v, cls("1")], dtype=object).value_counts(normalize=normalize, sort=False)))
case("DecTrue-then-int32-then-Decimal",
     lambda: counts(pd.Series([DecTrue("1"), np.int32(1), Decimal("1")], dtype=object).value_counts(sort=False)))
case("Decimal-then-int32-then-DecTrue",
     lambda: counts(pd.Series([Decimal("1"), np.int32(1), DecTrue("1")], dtype=object).value_counts(sort=False)))


# A custom descriptor standing for __eq__ is invoked by the comparison only (on the instance), never looked up on
# the class first; staticmethod and classmethod __eq__ are overrides too; a subclass of a subclass, or one setting
# __eq__ = Decimal.__eq__, still compares as Decimal does.
def described(result):
    calls = []

    class Eq(object):
        def __get__(self, obj, cls=None):
            calls.append(obj is None)
            return lambda other: result

    class DecDescribed(Decimal):
        __eq__ = Eq()
        __hash__ = Decimal.__hash__

    return DecDescribed, calls


for first in (True, False):
    def run_true(first=first):
        cls, calls = described(True)
        vals = [cls("1"), np.int32(1)] if first else [np.int32(1), cls("1")]
        return pd.Series(vals, dtype=object).value_counts(sort=False).tolist(), calls
    case("descriptor-true-%s" % ("decimal-first" if first else "int32-first"), run_true)

    def run_notimpl(first=first):
        cls, calls = described(NotImplemented)
        vals = [cls("1"), np.int32(1)] if first else [np.int32(1), cls("1")]
        return pd.Series(vals, dtype=object).value_counts(sort=False).tolist(), True in calls
    case("descriptor-notimplemented-%s" % ("decimal-first" if first else "int32-first"), run_notimpl)


class DecStatic(Decimal):
    @staticmethod
    def __eq__(a, b=None):
        return True

    __hash__ = Decimal.__hash__


class DecClass(Decimal):
    @classmethod
    def __eq__(cls, other):
        return True

    __hash__ = Decimal.__hash__


class DecStaticNotImplemented(Decimal):
    @staticmethod
    def __eq__(a, b=None):
        return NotImplemented

    __hash__ = Decimal.__hash__


class DecLeaf(DecPlain):
    pass


class DecSetBack(Decimal):
    __eq__ = Decimal.__eq__
    __hash__ = Decimal.__hash__


for cls in (DecStatic, DecClass, DecStaticNotImplemented, DecLeaf, DecSetBack):
    for v in (np.int8(1), np.uint8(1), np.int32(1), np.int64(1)):
        t = type(v).__name__
        case("%s-then-%s" % (cls.__name__, t), lambda: counts(pd.Series([cls("1"), v], dtype=object).value_counts(sort=False)))
        case("%s-then-%s" % (t, cls.__name__), lambda: counts(pd.Series([v, cls("1")], dtype=object).value_counts(sort=False)))


# ascending as pandas 3.1 takes it for a Series (value_counts, sort_values): a list-like (an array, an Index, a
# Series, a range) of length 1, then its item [0]; a bool, NumPy's bool, any Python int or bytes, but not a NumPy
# integer, a float or a str; not looked at with sort=False. A DataFrame's ascending: a sequence item by item.
y = pd.Series([3, 1, 1])
flags = [
    ("np-array-true", lambda: np.array([True])), ("np-array-false", lambda: np.array([False])),
    ("np-array-0d", lambda: np.array(True)), ("np-array-two", lambda: np.array([True, False])),
    ("np-array-int", lambda: np.array([1])), ("np-array-empty", lambda: np.array([], dtype=bool)),
    ("np-array-str", lambda: np.array(["x"])), ("np-array-float", lambda: np.array([1.5])),
    ("np-array-object", lambda: np.array([True], dtype=object)), ("np-array-2d", lambda: np.array([[True]])),
    ("np-int64", lambda: np.int64(1)), ("np-uint8", lambda: np.uint8(1)), ("np-float64", lambda: np.float64(1)),
    ("np-str", lambda: np.str_("x")), ("np-false", lambda: np.False_),
    ("list-false-x", lambda: [False, "x"]), ("list-x-false", lambda: ["x", False]), ("list-x", lambda: ["x"]),
    ("list-two", lambda: [True, True]), ("list-empty", lambda: []), ("list-int64", lambda: [np.int64(1)]),
    ("list-float", lambda: [1.0]), ("list-two-int", lambda: [2]), ("list-none", lambda: [None]),
    ("list-np-bool", lambda: [np.True_]), ("tuple-false", lambda: (False,)), ("range-one", lambda: range(1)),
    ("int-two", lambda: 2), ("int-minus-one", lambda: -1), ("int-zero", lambda: 0), ("float", lambda: 1.0),
    ("bytes", lambda: b"x"), ("bytes-empty", lambda: b""), ("list-bytes-empty", lambda: [b""]),
    ("series-true", lambda: pd.Series([True])), ("series-false", lambda: pd.Series([False])),
    ("index-true", lambda: pd.Index([True])), ("none", lambda: None), ("str", lambda: "x"),
    ("set", lambda: {True}), ("dict", lambda: {True: 1}),
]
for tag, make in flags:
    case("ascending-%s" % tag, lambda: counts(y.value_counts(ascending=make())))
    case("ascending-%s-no-sort" % tag, lambda: counts(y.value_counts(ascending=make(), sort=False)))
    case("ascending-%s-empty" % tag, lambda: counts(pd.Series([], dtype="int64").value_counts(ascending=make())))
    case("ascending-%s-sort-values" % tag, lambda: y.sort_values(ascending=make()).index.tolist())
for tag, make in (("int-two", lambda: 2), ("int-minus-one", lambda: -1), ("np-int64", lambda: np.int64(1)),
                  ("range-one", lambda: range(1)), ("np-array-true", lambda: np.array([True])),
                  ("list-false-x", lambda: [False, "x"]), ("np-bool", lambda: np.True_), ("str", lambda: "x")):
    case("frame-ascending-%s" % tag,
         lambda: pd.DataFrame({"a": [3, 1, 1], "b": [1, 2, 3]}).sort_values("a", ascending=make()).index.tolist())
case("frame-ascending-two-keys",
     lambda: pd.DataFrame({"a": [3, 1, 1], "b": [1, 2, 3]}).sort_values(["a", "b"], ascending=[True, False]).index.tolist())
case("frame-ascending-two-keys-range",
     lambda: pd.DataFrame({"a": [3, 1, 1], "b": [1, 2, 3]}).sort_values(["a", "b"], ascending=range(2)).index.tolist())


# The order, and number, of the flags' truth tests by dtype: normalize, dropna (twice for str and datetime64: str
# drops when either test is true, datetime64 by the second), sort (once for str, else twice, the second deciding),
# normalize again.
log = []


class Recorder(object):
    def __init__(self, name, truths):
        self.name, self.truths = name, list(truths)

    def __bool__(self):
        v = self.truths.pop(0) if self.truths else False
        log.append("%s=%s" % (self.name, v))
        return v


data = [
    ("str", lambda: pd.Series(["b", "a", None, "a"])),
    ("str-empty", lambda: pd.Series([], dtype="str")),
    ("str-all-missing", lambda: pd.Series([None, None], dtype="str")),
    ("datetime", lambda: pd.Series([pd.Timestamp("2020-01-02"), pd.NaT, pd.Timestamp("2020-01-01"), pd.Timestamp("2020-01-01")])),
    ("datetime-empty", lambda: pd.Series([], dtype="datetime64[us]")),
    ("int", lambda: pd.Series([3, 1, 1])),
    ("int8", lambda: pd.Series([3, 1, 1]).astype("int8")),
    ("float", lambda: pd.Series([3.0, np.nan, 1.0, 1.0])),
    ("object", lambda: pd.Series([3, None, 1, 1], dtype=object)),
    ("bool", lambda: pd.Series([True, False, False])),
]
for tag, make in data:
    for truths in (("TT", "TT", "TT"), ("FF", "FF", "FF"), ("TF", "TF", "TF"), ("FT", "FT", "FT"),
                   ("TF", "FT", "TF"), ("FT", "TF", "FT")):
        def run(make=make, truths=truths):
            del log[:]
            b = lambda t: [c == "T" for c in t]
            r = make().value_counts(normalize=Recorder("n", b(truths[0])), sort=Recorder("s", b(truths[1])),
                                    dropna=Recorder("d", b(truths[2])))
            return counts(r), " ".join(log)
        case("tests-%s-%s" % (tag, "-".join(truths)), run)


# Tuples matched item by item as pandas' hash table matches them (NaN meets NaN of the same type; Decimal(1) and
# np.int32(1) apart when the Decimal is on the left; namedtuples and other subclasses too, their items read by
# position, never through an __iter__ of their own). Unhashable values (lists, dicts) are refused: test_unsupported.py.
P = namedtuple("P", "a")
nan = float("nan")


class FirstOnly(tuple):
    def __iter__(self):
        return iter(self[:1])


class Sub(tuple):
    pass


class Odd(tuple):
    def __len__(self):
        return 1

    def __getitem__(self, i):
        return 0

tuples = [
    ("decimal-int32", lambda: [(Decimal(1),), (np.int32(1),)]),
    ("int32-decimal", lambda: [(np.int32(1),), (Decimal(1),)]),
    ("int-int32", lambda: [(1,), (np.int32(1),)]),
    ("decimal-int32-pair", lambda: [(Decimal(1), 2), (np.int32(1), 2)]),
    ("decimal-int32-nested", lambda: [((Decimal(1),),), ((np.int32(1),),)]),
    ("frozenset-decimal-int32", lambda: [frozenset([Decimal(1)]), frozenset([np.int32(1)])]),
    ("decimal-int", lambda: [(Decimal(1),), (1,)]),
    ("float-int32", lambda: [(1.0,), (np.int32(1),)]),
    ("nan-nan", lambda: [(nan,), (float("nan"),)]),
    ("nan-np-nan", lambda: [(nan,), (np.float64("nan"),)]),
    ("nested-nan", lambda: [((nan,),), ((float("nan"),),)]),
    ("complex-nan", lambda: [(complex(nan, 1),), (complex(nan, 1),)]),
    ("complex-nan-alone", lambda: [complex(nan, 1), complex(nan, 1)]),
    ("crossed", lambda: [(Decimal(1), np.int32(1)), (np.int32(1), Decimal(1))]),
    ("namedtuple-decimal-int32", lambda: [P(Decimal(1)), P(np.int32(1))]),
    ("lengths", lambda: [(1, 2), (1, 2, 3)]),
    ("decimal-int32-nan", lambda: [(Decimal(1), nan), (np.int32(1), nan)]),
    ("int32-decimal-nan", lambda: [(np.int32(1), nan), (Decimal(1), float("nan"))]),
    ("int32-decimal-decimal", lambda: [(np.int32(1),), (Decimal(1),), (Decimal(1),)]),
    ("decimal-and-tuple", lambda: [Decimal(1), (Decimal(1),)]),
    ("nan-int-float", lambda: [(nan, 1), (nan, 1.0)]),
    ("subclass-iter-differs", lambda: [FirstOnly((1, 2)), FirstOnly((1, 3))]),
    ("subclass-iter-same", lambda: [FirstOnly((1, 2)), FirstOnly((1, 2))]),
    ("subclass-iter-decimal-int32", lambda: [FirstOnly((1, Decimal(1))), FirstOnly((1, np.int32(1)))]),
    ("subclass-decimal-int32", lambda: [Sub((Decimal(1),)), Sub((np.int32(1),))]),
    ("subclass-int32-decimal", lambda: [Sub((np.int32(1),)), Sub((Decimal(1),))]),
    ("subclass-same", lambda: [Sub((1, 2)), Sub((1, 2))]),
    ("subclass-nan", lambda: [Sub((nan,)), Sub((float("nan"),))]),
    ("subclass-len-getitem", lambda: [Odd((1, 2)), Odd((1, 3))]),
    ("namedtuple-nan", lambda: [P(nan), P(float("nan"))]),
]
for tag, make in tuples:
    case("tuples-%s" % tag, lambda: counts(pd.Series(make(), dtype=object).value_counts(sort=False, dropna=False)))


# Whatever a comparison raises, SystemExit too, or the truth test of its result, or a hash, pandas' hash table takes
# the two values as unequal. KeyboardInterrupt is the ruled exception: Sagebrush lets it propagate (a user's Stop), so
# its cases are in test_value_counts_divergences.py, pinned (known.json's value_divergences).
class Raises(object):
    def __init__(self, tag, exc):
        self.tag, self.exc = tag, exc

    def __hash__(self):
        return 7

    def __eq__(self, other):
        raise self.exc

    def __repr__(self):
        return "Raises(%s)" % self.tag


class BadTruth(object):
    def __bool__(self):
        raise SystemExit


class TruthRaises(object):
    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        return 7

    def __eq__(self, other):
        return BadTruth()

    def __repr__(self):
        return "TruthRaises(%s)" % self.tag


class HashRaises(object):
    def __init__(self, tag, exc):
        self.tag, self.exc = tag, exc

    def __hash__(self):
        raise self.exc

    def __eq__(self, other):
        return isinstance(other, HashRaises) and other.tag == self.tag

    def __repr__(self):
        return "HashRaises(%s)" % self.tag


for exc in (SystemExit, GeneratorExit, ValueError, RecursionError):
    case("raises-%s" % exc.__name__,
         lambda: counts(pd.Series([Raises("a", exc), Raises("b", exc)], dtype=object).value_counts()))
    case("hash-raises-%s" % exc.__name__,
         lambda: counts(pd.Series([HashRaises("a", exc), HashRaises("b", exc), HashRaises("a", exc)], dtype=object).value_counts(sort=False)))
same = Raises("same", KeyboardInterrupt)
case("raises-same-object", lambda: counts(pd.Series([same, same], dtype=object).value_counts()))
case("truth-raises", lambda: counts(pd.Series([TruthRaises("a"), TruthRaises("b")], dtype=object).value_counts()))


# The hash is the value's own (hash(k)), as pandas takes it: a __hash__ that is an instance-only descriptor works.
class InstanceHash(object):
    def __get__(self, obj, owner):
        if obj is None:
            raise AttributeError("instance only")
        return lambda: 7


class K(object):
    __hash__ = InstanceHash()


k1, k2 = K(), K()
case("hash-instance-descriptor", lambda: (hash(k1), pd.Series([k1, k1], dtype=object).value_counts(sort=False).tolist()))
case("hash-instance-descriptor-two", lambda: pd.Series([k1, k2, k1], dtype=object).value_counts(sort=False).tolist())
case("hash-instance-descriptor-in-tuple", lambda: pd.Series([(k1,), (k1,)], dtype=object).value_counts(sort=False).tolist())
