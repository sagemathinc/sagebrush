# The ruled difference of value_counts from pandas (known.json's value_divergences), pinned: this .out is Sagebrush's
# (sagebrush-only.txt). pandas' hash table clears any error a comparison, its truth test or a hash raises, and
# counts the two values apart; Sagebrush does too, except for KeyboardInterrupt: a user's Stop (Ctrl-C) can surface
# as one inside that == or hash, and dropping it silently would lose the interrupt. So it propagates here, where
# pandas gives counts [1, 1] (raising ==, raising truth test) and [2, 1] (raising hash, then == by tag). The same
# holds for MemoryError, the refusal of Sagebrush's memory guards, which must not be hidden either.
import pandas as pd


def case(cid, fn):
    # (KeyboardInterrupt and MemoryError propagating is what's pinned)
    print("== " + cid)
    try:
        r = fn()
    except (KeyboardInterrupt, MemoryError) as e:
        print("!! %s propagated" % type(e).__name__)
        return
    print(repr((r.index.tolist(), r.tolist())))


class Raises(object):
    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        return 7

    def __eq__(self, other):
        raise KeyboardInterrupt

    def __repr__(self):
        return "Raises(%s)" % self.tag


class BadTruth(object):
    def __bool__(self):
        raise KeyboardInterrupt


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
    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        raise KeyboardInterrupt

    def __eq__(self, other):
        return isinstance(other, HashRaises) and other.tag == self.tag

    def __repr__(self):
        return "HashRaises(%s)" % self.tag


case("value-counts.keyboard-interrupt", lambda: pd.Series([Raises("a"), Raises("b")], dtype=object).value_counts())
case("keyboard-interrupt.truth", lambda: pd.Series([TruthRaises("a"), TruthRaises("b")], dtype=object).value_counts())
case("keyboard-interrupt.hash", lambda: pd.Series([HashRaises("a"), HashRaises("b")], dtype=object).value_counts())
same = Raises("same")
# (the same object twice: no comparison, so nothing raised, in pandas and here)
case("keyboard-interrupt.same-object", lambda: pd.Series([same, same], dtype=object).value_counts())


class MemoryRaises(object):
    def __init__(self, tag):
        self.tag = tag

    def __hash__(self):
        return 7

    def __eq__(self, other):
        raise MemoryError("a memory guard's refusal")

    def __repr__(self):
        return "MemoryRaises(%s)" % self.tag


class MemoryHash(object):
    def __hash__(self):
        raise MemoryError("a memory guard's refusal")


case("value-counts.memory-error", lambda: pd.Series([MemoryRaises("a"), MemoryRaises("b")], dtype=object).value_counts())
case("memory-error.hash", lambda: pd.Series([MemoryHash(), MemoryHash()], dtype=object).value_counts())
