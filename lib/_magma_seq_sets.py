"""Magma mode operations on sequences and finite sets.

The sequence indices start at one. A missing entry inside a sequence
retains its index, and the final defined entry determines the length.
"""

import _magma as m

AREAS = ["sequences and sets"]
PARAMS = {}
TAKES = {
    "ExtractRep": {str: {1}, bool: {1}},
    "Rotate": {str: {0}},
    "Undefine": {str: {0, 1}, bool: {1}},
    "Partition": {str: {0}},
    "IsNull": {str: {0}},
    "IsComplete": {str: {0}},
    "IsSubsequence": {str: {0, 1}},
    "Subsequences": {str: {0}},
}


def _gap(name, what):
    # A catch in the caller must not mistake a missing form for an
    # error of its program.
    return m._Refusal(what + " is not supported yet", "'%s'" % name)


def _require_sequence(name, s, *rest):
    if not _sequence(s):
        if isinstance(s, (str, m.MList, m.MSeq)):
            raise _gap(name, "This kind of sequence")
        raise m._bad_types(name, (s, *rest))


def _sequence(s):
    return type(s) in (m.MSeq, m.MRange)


def _size(s):
    return s.size() if isinstance(s, m.MRange) else len(s)


def _set(s, *kinds):
    return type(s) is m.MSet and s.kind in kinds


def _dense(name, s):
    if isinstance(s, m.MSeq) and not IsComplete(s):
        raise _gap(name, "A sequence with undefined entries")
    return m._inplace()._elements(name, s)


def Rotate(s, k):
    _require_sequence("Rotate", s, k)
    if not m._int(k):
        raise m._bad_types("Rotate", (s, k))
    n = _size(s)
    if not IsComplete(s):
        raise m._arg_error("Rotate", "Fill undefined positions before rotating", m._Fault)
    cut = -k % n if n else 0
    if not cut:
        return m._own(s)
    items = m._inplace()._elements("Rotate", s)
    return m._inplace()._like(s, items[cut:] + items[:cut])


def Undefine(s, i):
    _require_sequence("Undefine", s, i)
    if not m._int(i):
        raise m._bad_types("Undefine", (s, i))
    if i < 0:
        raise _gap("Undefine", "A negative index")
    if i == 0:
        raise m._arg_error("Undefine", "Sequence indices start at one", m._Fault)
    if i > _size(s):
        return m._own(s)
    if isinstance(s, m.MRange):
        t = m.MSeq(m._kept_elements(s))
        t._inf = m._ZZ
    else:
        t = m._own(s)
    m._remember(t)
    t[i - 1] = m._UNDEF
    return m._trim(t)


def IsComplete(s):
    _require_sequence("IsComplete", s)
    return isinstance(s, m.MRange) or all(x is not m._UNDEF for x in s)


def IsNull(s):
    if isinstance(s, (str, m.MList)):
        raise _gap("IsNull", "This kind of collection")
    if not _sequence(s) and not _set(s, "set", "indexed", "multi"):
        raise m._bad_types("IsNull", (s,))
    if _size(s):
        return False
    provenance = m._provenance(s)
    if provenance is not None:
        return provenance == "null"
    # A retained element can still identify a universe after deletion.
    # A set operation can also lose the information altogether.
    if (m._fixed_universe(s) is not None or getattr(s, "_wit", None) is not None
            or getattr(s, "sample", None) is not None):
        return False
    raise _gap("IsNull", "An unknown universe")


def IsDisjoint(a, b):
    if _set(a, "indexed") and _set(b, "set"):
        raise m._bad_types("IsDisjoint", (a, b))
    if not _set(a, "set", "indexed") or not _set(b, a.kind):
        if isinstance(a, m.MSet) and isinstance(b, m.MSet):
            raise _gap("IsDisjoint", "This pair of set types")
        raise m._bad_types("IsDisjoint", (a, b))
    return not m._meet(a, b)


def ExtractRep(*args):
    refs = m._ref_positions("ExtractRep")
    if not refs and len(args) == 1 and _set(args[0], "set"):
        raise m._bad_types("ExtractRep", args)
    if len(args) != 2 or refs != (0, 1):
        raise _gap("ExtractRep", "A call other than ExtractRep(~S, ~x)")
    s = args[0]
    if s is m._UNASSIGNED:
        raise m._inplace()._uninitialized("ExtractRep", args)
    if not _set(s, "set"):
        if isinstance(s, m.MSet):
            raise _gap("ExtractRep", "Extraction from this kind of set")
        raise m._bad_types("ExtractRep", args)
    if not s:
        if m._provenance(s) != "null":
            raise _gap("ExtractRep", "Extraction from an empty set with a universe")
        raise m._arg_error("ExtractRep", "An empty set has no representative", m._Fault)
    t = m._own(s)
    x = t.ordered()[0]
    m._remember(t)
    t.range = None
    t.remove(x)
    return m.RefK([t, x])


def _indexed_sequence(name, s):
    if not _set(s, "indexed"):
        raise m._bad_types(name, (s,))
    return m.SetToSequence(s)


def IndexedSetToSequence(s):
    return _indexed_sequence("IndexedSetToSequence", s)


def Isetseq(s):
    return _indexed_sequence("Isetseq", s)


def SetToIndexedSet(s):
    if not _set(s, "set", "indexed"):
        raise m._bad_types("SetToIndexedSet", (s,))
    return m._carry(m.MSet(s.ordered(), "indexed", m._declared(s)), s)


def _multiset(s, items):
    return m._carry(m.MSet(items, "multi", m._declared(s)), s)


def SequenceToMultiset(s):
    _require_sequence("SequenceToMultiset", s)
    return _multiset(s, _dense("SequenceToMultiset", s))


def SetToMultiset(s):
    if _set(s, "multi"):
        raise _gap("SetToMultiset", "Multiset input")
    if _sequence(s):
        return _multiset(s, _dense("SetToMultiset", s))
    if not _set(s, "set", "indexed"):
        raise m._bad_types("SetToMultiset", (s,))
    return _multiset(s, s.items)


def MultisetToSet(s):
    if not _set(s, "multi"):
        raise m._bad_types("MultisetToSet", (s,))
    return m._carry(m.MSet(s.items, universe=m._declared(s)), s)


def Seqlist(s):
    _require_sequence("Seqlist", s)
    if not IsComplete(s):
        raise m._arg_error("Seqlist", "A list needs a value at every position", m._Fault)
    return m.MList(m._put(x) for x in m._inplace()._elements("Seqlist", s))


def _change(name, s, R):
    if isinstance(s, m.MSet) and not _set(s, "set"):
        raise _gap(name, "Changing the universe of this kind of set")
    if not (_sequence(s) or _set(s, "set")):
        raise m._bad_types(name, (s, R))
    if R is not m._QQ:
        if not m._num(R):
            raise _gap(name, "This target universe")
        raise m._bad_types(name, (s, R))
    items = s.items if isinstance(s, m.MSet) else _dense(name, s)
    if any(isinstance(x, bool) for x in items):
        return None
    if not all(m._num(x) for x in items):
        raise _gap(name, "Conversion of these elements to rationals")
    make = m._set if isinstance(s, m.MSet) else m._seq
    return make(items, universe=R)


def ChangeUniverse(s, R):
    t = _change("ChangeUniverse", s, R)
    if t is None:
        raise _gap("ChangeUniverse", "A universe to which the entries cannot be converted")
    return t


def CanChangeUniverse(s, R):
    if R is m._ZZ and type(s) is m.MSeq and IsComplete(s) and all(m._num(x) for x in s):
        if any(isinstance(x, m._Fraction) and x.denominator != 1 for x in s):
            return m._multi([False, m._NOVAL])
    t = _change("CanChangeUniverse", s, R)
    return m._multi([False, m._NOVAL] if t is None else [True, t])


def Partition(s, k):
    _require_sequence("Partition", s, k)
    if _sequence(k):
        raise _gap("Partition", "A list of sizes")
    if not m._int(k):
        raise m._bad_types("Partition", (s, k))
    if k <= 0:
        raise _gap("Partition", "A nonpositive block size")
    n = _size(s)
    if not n:
        if k != 1 or m._provenance(s) != "null":
            raise _gap("Partition", "This partition of an empty sequence")
        raise m._arg_error("Partition", "There are no entries to partition", m._Fault)
    if n % k:
        raise m._arg_error("Partition", "The block size must divide the sequence length", m._Fault)
    items = _dense("Partition", s)
    block = m._inplace()._like
    return m.MSeq(block(s, items[i:i + k]) for i in range(0, n, k))


def IsSubsequence(s, t):
    if isinstance(s, str) or isinstance(t, str):
        raise _gap("IsSubsequence", "String matching")
    if not _sequence(s) or not _sequence(t):
        raise m._bad_types("IsSubsequence", (s, t))
    if not IsComplete(s) or not IsComplete(t):
        raise _gap("IsSubsequence", "A sequence with undefined entries")
    n, size = _size(s), _size(t)
    if n > size:
        return False
    if n == size and m._cmpeq(s, t):
        return True
    raise _gap("IsSubsequence", "This comparison")


def Subsequences(s, k):
    if _sequence(s) and m._int(k):
        raise m._bad_types("Subsequences", (s, k))
    if isinstance(s, (str, m.MSeq, m.MRange, m.MSet)) and not _set(s, "set"):
        raise _gap("Subsequences", "This choice of alphabet")
    if not _set(s, "set") or not m._int(k):
        raise m._bad_types("Subsequences", (s, k))
    if k < 0:
        raise _gap("Subsequences", "A negative length")
    if k == 0:
        return m.MSet([m._carry(m.MSeq((), m._declared(s)), s)])
    if not s:
        return m.MSet()
    # Check the number of cells as well as the number of words. Stop
    # multiplying once the result no longer fits in the collection heap.
    cells = k
    if cells > m._COLLECT_MAX:
        raise m._collect_refusal()
    if len(s) == 1:
        words = [s.items * k]
    else:
        for _ in range(k):
            cells *= len(s)
            if cells > m._COLLECT_MAX:
                raise m._collect_refusal()
        words = m._itertools.product(s.items, repeat=k)
    universe = m._declared(s)
    return m.MSet(m._carry(m.MSeq(word, universe), s) for word in words)


HELP = {
    "Rotate": (
        "Shift a sequence cyclically by k positions, right for positive k and left for negative k. Rotate(~S, k) updates S.",
        "> Rotate([15,4,3,8],1);\n[ 8, 15, 4, 3 ]",
        "Moving the final entry to the front shifts each other entry one place right.",
    ),
    "Undefine": (
        "Clear position i in a copy, trimming undefined positions at the end. Undefine(~S, i) updates S.",
        "> s := [11,6,8]; Undefine(s,3); #s;\n[ 11, 6 ]\n3",
        "Removing the final position shortens the copy and leaves the original length unchanged.",
    ),
    "IsComplete": (
        "Test whether every position in a sequence is defined.",
        "> s := [9,5,8]; Undefine(~s,1); IsComplete(s);\nfalse",
        "Position one is missing before the final entry.",
    ),
    "IsNull": (
        "Test a sequence or set for the empty value with no universe.",
        "> IsNull({Integers() | });\nfalse",
        "An empty set declared over the integers has a universe.",
    ),
    "IsDisjoint": (
        "Test whether two sets have an empty intersection.",
        "> IsDisjoint({3,7},{8,9});\ntrue",
        "Neither 3 nor 7 occurs in the second set.",
    ),
    "ExtractRep": (
        "Remove one representative from a nonempty set S and store it in x.",
        "> s := {23}; ExtractRep(~s,~x); x;\n23",
        "A singleton has only one possible representative.",
    ),
    "IndexedSetToSequence": (
        "Read an indexed set in index order.",
        "> IndexedSetToSequence({@ 8,3,5 @});\n[ 8, 3, 5 ]",
        "The entries in positions one through three are 8, 3 and 5.",
    ),
    "Isetseq": (
        "Convert an indexed set to a sequence in index order.",
        "> Isetseq({@ 11,6 @});\n[ 11, 6 ]",
        "The element at index one precedes the element at index two.",
    ),
    "SetToIndexedSet": (
        "Give the members of a set indices in enumeration order.",
        "> SetToIndexedSet({@ 6,3 @});\n{@ 6, 3 @}",
        "An already indexed set keeps its two positions.",
    ),
    "SequenceToMultiset": (
        "Count each occurrence of each entry in a sequence.",
        "> SequenceToMultiset([8,6,8]);\n{* 6, 8^^2 *}",
        "There is one 6 and there are two 8s.",
    ),
    "SetToMultiset": (
        "Make a multiset from a set or a complete sequence.",
        "> SetToMultiset({@ 8,6 @});\n{* 6, 8 *}",
        "Each member of the indexed set occurs once.",
    ),
    "MultisetToSet": (
        "Keep each distinct member of a multiset once.",
        "> MultisetToSet({* 7,6,6 *});\n{ 6, 7 }",
        "The two occurrences of 6 contribute just one member.",
    ),
    "Seqlist": (
        "Copy the elements of a sequence into a list in the same order.",
        "> Seqlist([3,6]);\n[* 3, 6 *]",
        "The two list positions hold the corresponding sequence entries.",
    ),
    "ChangeUniverse": (
        "Convert the entries to the rational field. ChangeUniverse(~S, R) updates S.",
        "> s := ChangeUniverse([8,9],Rationals()); Type(s[1]);\nFldRatElt",
        "Embedding an integer in the rationals changes its parent.",
    ),
    "CanChangeUniverse": (
        "Test conversion to the rational field and return the converted collection on success.",
        "> CanChangeUniverse([6,8],Rationals());\ntrue [ 6, 8 ]",
        "Both integers embed in the rational field with unchanged values.",
    ),
    "Partition": (
        "Split a nonempty sequence into successive blocks of k entries.",
        "> Partition([3,8,11,14,1,5],2)[2];\n[ 11, 14 ]",
        "The second block of size two occupies positions three and four.",
    ),
    "IsSubsequence": (
        "Test whether S is a subsequence of T. Supports equal sequences and a longer first argument.",
        "> IsSubsequence([12,5,9],[12,5]);\nfalse",
        "Three positions cannot be selected from a sequence of length two.",
    ),
    "Subsequences": (
        "Form the set of length-k sequences with entries drawn from S, allowing repetition.",
        "> #Subsequences({6,7,8},2);\n9",
        "Three independent choices for each of two positions give nine words.",
    ),
}
