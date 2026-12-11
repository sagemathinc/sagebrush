# Series.value_counts as pandas 3.1 decides its buckets, flags and names (audit B2103): an object column's values
# matched as pandas' hash table of Python objects matches them (the first value seen on the left of ==, a comparison
# that raises counting as unequal, so Decimal(1) then np.int32(1) are two values and the reverse order one); each flag
# tested as often and in the order pandas' value_counts_internal tests it; the index named after the Series' public
# name, a name taken from an Index or Series given as data, and an unhashable name refused.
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
