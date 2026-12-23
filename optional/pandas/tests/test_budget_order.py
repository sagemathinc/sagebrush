# read_csv's decoded-memory budget: admission comes BEFORE the growth it
# admits (the correctness review's PD626-3, the hardening review's #626 _mangle finding).  A cleanup check
# alone (nothing charged after a refusal) can't show that, since a copy made
# before the first charge leaves no charge behind; so each case here records
# the reads it governs and refuses at zero headroom, where nothing at all may
# be read or copied first.
#   - the index's lazy lookup map: no Column.tolist, no full copy of the labels;
#   - read_csv's RangeIndex detection: no tolist of the index column;
#   - the header's labels (_mangle): not one label read before the output's
#     charge, and every renamed label (empty, repeated) charged before it is
#     made; at the least budget that admits it, the result, and one byte less
#     refused with nothing left charged;
#   - the index cast by a dict dtype (_cast_index): no label read or copied before
#     its charge (a fourth review's finding);
#   - the index's numeric missing-value check (_index_column): no label read and
#     no float or mask array made before its charge (a fifth review's finding),
#     the markers' float array charged with it (a sixth review's finding), and the
#     markers' sorted list too (a seventh review's finding).
# The oracle has no budget, so this test's .out is Sagebrush's.
import numpy as np
import pandas as pd
from pandas._pd_column import Column
from pandas._pd_csv import STR, _Budget, _Builder, _cast_index, _index_column, _mangle, _range_or_index
from _cases import case


def refused(e):
    return isinstance(e, ValueError) and "'pandas.decoded_bytes'" in str(e)


# Column.tolist, recorded
calls = []
_tolist = Column.tolist


def recording_tolist(self):
    calls.append(len(self))
    return _tolist(self)


Column.tolist = recording_tolist


def map_at(labels, limit):
    """Build the lookup map of an index of `labels` under a budget of `limit`
    bytes: (built, tolist calls, budget used after, map present)."""
    s = pd.Series(np.zeros(len(labels)), index=labels)
    b = _Budget(limit)
    s.index._pd_budget = b
    del calls[:]
    try:
        s.loc[labels[0]]
        built = True
    except Exception as e:
        if not refused(e):
            raise
        built = False
    return built, len(calls), b.used, s.index._pd_map is not None


case("map.int.zero", lambda: map_at([0, 0, 1, 1, 2, 2], 0))
case("map.str.zero", lambda: map_at(["a", "a", "b", "b", "c", "c"], 0))
case("map.int.one-label", lambda: map_at([0, 0, 1, 1, 2, 2], 100))
case("map.int.enough", lambda: map_at([0, 0, 1, 1, 2, 2], 100 * 3 + 16 * 3))
case("map.int.one-short", lambda: map_at([0, 0, 1, 1, 2, 2], 100 * 3 + 16 * 3 - 1))
case("map.float.enough", lambda: map_at([0.5, 1.5, 2.5], 300))
case("map.bool.enough", lambda: map_at([True, False], 200))
Column.tolist = _tolist


# read_csv's RangeIndex detection on a column whose storage records tolist()
class Storage(object):
    def __init__(self, values):
        self.a = np.array(values, dtype="int64")
        self.copies = 0

    def __len__(self):
        return len(self.a)

    def __getitem__(self, i):
        return self.a[i]

    def tolist(self):
        self.copies += 1
        return self.a.tolist()


def range_index(values):
    st = Storage(values)
    col = Column("int64", st)
    ix = _range_or_index(col, "i")
    return type(ix).__name__, ix.tolist() if type(ix).__name__ == "RangeIndex" else None, st.copies


case("range.even", lambda: range_index([3, 5, 7, 9]))
case("range.descending", lambda: range_index([9, 6, 3]))
case("range.uneven", lambda: range_index([1, 2, 4]))
case("range.constant", lambda: range_index([2, 2]))


# the header's labels: a sequence that records each label read
class Header(object):
    def __init__(self, labels):
        self.labels = labels
        self.reads = 0

    def __len__(self):
        return len(self.labels)

    def __iter__(self):
        for lab in self.labels:
            self.reads += 1
            yield lab


HDR = ["a", "", "a", "a.1", "", "b", "a", ""]


def mangle_at(limit):
    h = Header(HDR)
    b = _Budget(limit)
    try:
        out = _mangle(h, b)
    except Exception as e:
        if not refused(e):
            raise
        return "refused", h.reads, b.used
    return out, h.reads, b.used


def least():
    lo, hi = 0, 1 << 20
    while lo < hi:
        mid = (lo + hi) // 2
        if mangle_at(mid)[0] == "refused":
            lo = mid + 1
        else:
            hi = mid
    return lo


case("mangle.zero", lambda: mangle_at(0))
case("mangle.unbudgeted", lambda: _mangle(HDR, _Budget(1 << 30)))
L = least()
case("mangle.least", lambda: L)
case("mangle.at-least", lambda: mangle_at(L))
case("mangle.one-short", lambda: mangle_at(L - 1))
case("mangle.unique-zero", lambda: (lambda h, b: (_mangle(h, b), h.reads))(Header(["x", "y"]), _Budget(0)))


# a long collision chain (the hardening review's r2 note): a repeated label whose
# candidates "x.1" ... "x.40" (each 200+ code points) are all taken.  Each
# candidate is charged before it is made, and a taken one's reference is
# dropped before its charge is returned (_mangle), so one candidate at most is
# live at a time.  What Python can observe is the charge side: the least
# budget that admits the chain is what the result keeps plus the names-seen
# and header-reserved entries (100 B each, two per label: every header label is
# reserved, as pandas 3.1 de-duplicates), the same overhead as a chain with no
# collisions; the 40 taken candidates add nothing.  (A str can't be weakly referenced, so the
# reference's own drop is ordered in the code, not observed here.)
LONG = "x" * 200
CHAIN = [LONG + ".%d" % k for k in range(1, 41)] + [LONG, LONG]


def chain_at(limit, labels):
    b = _Budget(limit)
    try:
        out = _mangle(labels, b)
    except Exception as e:
        if not refused(e):
            raise
        return "refused", b.used
    return out[-1][-4:], b.used


def chain_least(labels):
    lo, hi = 0, 1 << 22
    while lo < hi:
        mid = (lo + hi) // 2
        if chain_at(mid, labels)[0] == "refused":
            lo = mid + 1
        else:
            hi = mid
    return lo


short = CHAIN[:1] + CHAIN[-2:]
case("chain.at-least", lambda: chain_at(chain_least(CHAIN), CHAIN))
case("chain.one-short", lambda: chain_at(chain_least(CHAIN) - 1, CHAIN))
# (least - kept: 42 seen entries = 4200 B for the chain, 3 = 300 B without
# its collisions)
case("chain.least-minus-kept", lambda: chain_least(CHAIN) - chain_at(chain_least(CHAIN), CHAIN)[1])
case("short.least-minus-kept", lambda: chain_least(short) - chain_at(chain_least(short), short)[1])


# the index cast by a dict dtype: an index column whose storage records each label read and each copy; at zero
# headroom nothing is read or copied before the refusal
class Labels(Storage):
    def __init__(self, values, dtype="int64"):
        self.a = np.array(values, dtype=dtype) if dtype != "list" else list(values)
        self.copies = 0
        self.reads = 0

    def __getitem__(self, i):
        self.reads += 1
        return self.a[i]


def cast_at(values, kind, d, limit):
    st = Labels(values, "list" if kind in (STR, "object") else kind)
    col = Column(kind, st)
    b = _Budget(limit)
    try:
        out = _cast_index(col, d, b).tolist()
    except Exception as e:
        if not refused(e):
            raise
        out = "refused"
    return out, st.reads, st.copies, b.used


for kind, values, d in (("int64", [9, 1234567890123456], STR), ("int64", [1, 2], "object"), ("float64", [1.5, 2.0], STR),
                        (STR, ["1", "2"], "float64"), (STR, ["1", ""], "bool"), (STR, ["1", "2"], "object")):
    case("cast.zero %s %s" % (kind, d), lambda: cast_at(values, kind, d, 0))
    case("cast.enough %s %s" % (kind, d), lambda: cast_at(values, kind, d, 1 << 20)[:3])


# the index's numeric missing-value check: a boolean, integer or float index column whose storage records each read;
# at zero headroom nothing is read before the refusal, and with room the check's arrays are all returned
class Array(object):
    def __init__(self, values, dtype):
        self.a = np.array(values, dtype=dtype)
        self.reads = 0

    def __len__(self):
        return len(self.a)

    def __array__(self, dtype=None, copy=None):
        self.reads += 1
        return self.a if dtype is None else self.a.astype(dtype)

    def astype(self, dtype):
        self.reads += 1
        return self.a.astype(dtype)

    @property
    def dtype(self):
        return self.a.dtype

    def copy(self):
        self.reads += 1
        return self.a.copy()


def na_check_at(values, kind, na_f, limit):
    st = Array(values, kind)
    col = Column(kind, st)
    b = _Budget(limit)
    try:
        out = _index_column(col, True, frozenset(na_f), b)
        out = (out.dtype, np.asarray(out._pd_values).tolist())
    except Exception as e:
        if not refused(e):
            raise
        out = "refused"
    return out, st.reads, b.used


for kind, values, na_f in (("bool", [True, False], [2.0]), ("bool", [True, False], [0.0]), ("int64", [1, 2], [5.0]),
                           ("float64", [1.5, 2.0], [2.0])):
    case("na-check.zero %s %r" % (kind, na_f), lambda: na_check_at(values, kind, na_f, 0))
    case("na-check.enough %s %r" % (kind, na_f), lambda: na_check_at(values, kind, na_f, 1 << 20)[0::2])


# nothing in proportion to the markers is made: 1,024 numeric markers against a two-label boolean index (the sixth,
# seventh and eighth reviews' findings).  The least budget that admits the check holds the labels as a list of Python
# numbers (64 + 64 bytes), the list of hits (64) and the mask (2), 194 bytes, the same as for one marker; one
# byte less is refused with nothing read or left charged.  (With room, two reads: the check's view of the labels and
# this test's own view of the result.)
MARKERS = [float(k) for k in range(2, 1026)]


def na_least(markers=MARKERS):
    lo, hi = 0, 1 << 20
    while lo < hi:
        mid = (lo + hi) // 2
        if na_check_at([True, False], "bool", markers, mid)[0] == "refused":
            lo = mid + 1
        else:
            hi = mid
    return lo


NL = na_least()
case("na-check.markers least", lambda: NL)
case("na-check.markers least as one marker's", lambda: NL == na_least([2.0]))
case("na-check.markers at-least", lambda: na_check_at([True, False], "bool", MARKERS, NL))
case("na-check.markers one-short", lambda: na_check_at([True, False], "bool", MARKERS, NL - 1))


# a float column's missing-value check (_Builder._masked) makes nothing in proportion to the markers either (an
# eighth review's follow-up): 1,024 markers against a two-value float column, one of them a marker.  The least budget
# holds the values as a list of Python floats (64 + 64 bytes), the list of hits (64) and the mask (2), 194 bytes, the
# same as for one marker; one byte less is refused with the values unchanged and nothing left charged.
def mask_at(na_f, limit):
    arr = np.array([1.5, 2.0])
    b = _Budget(limit)
    try:
        _Builder(b, None, 0, frozenset(na_f))._masked(Column("float64", arr))
        out = "ok"
    except Exception as e:
        if not refused(e):
            raise
        out = "refused"
    return out, arr.tolist(), b.used


def mask_least(na_f):
    lo, hi = 0, 1 << 20
    while lo < hi:
        mid = (lo + hi) // 2
        if mask_at(na_f, mid)[0] == "refused":
            lo = mid + 1
        else:
            hi = mid
    return lo


ML = mask_least(MARKERS)
case("mask.markers least", lambda: ML)
case("mask.markers least as one marker's", lambda: ML == mask_least([2.0]))
case("mask.markers at-least", lambda: mask_at(MARKERS, ML))
case("mask.markers one-short", lambda: mask_at(MARKERS, ML - 1))
