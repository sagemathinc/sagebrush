"""factor(), ordered(), as.factor() and as.ordered(), loaded at the first call.

A factor is a map from the elements of x to positions in a list of distinct level texts.  Here it is made in four steps:

1. each vector (x, levels, exclude) is read as a _Side: its items, and for each distinct item, when needed, a text;
2. the levels are the entries of `levels`, or x's distinct items in increasing order, without the excluded ones;
3. the labels, or else the entries' texts, are numbered in the order they first appear: these numbers are the codes;
4. a table from item to code, over x's distinct items only, gives every element its code.

NA is None throughout, as an item, as a text and as a level.  What is matched with what, and each message, is R 4.5.3's
as its help page (?factor) or its recorded answers have it (an error shows factor()'s call where it is recorded with
it, for the number of labels, and none elsewhere); the names in parentheses are cases of rill-tests/fac/test_902.R and
test_904.R.
"""
from . import collate, mem
from .eval import PLAIN, NotSupported, RError, _condition, plain_error
from .factors import _arg, _class, is_factor, make
from .frames import is_df
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym, cplx_na

# (what factor() takes as a vector: an expression vector is one too, fr2-expression-arguments)
_VECTORS = (RVector, RList, RExpr)

# (classes on numbers or strings whose texts are those of the bare elements: A5-difftime, A5-other-classes, C5-table)
_BARE_TEXT = (["AsIs"], ["noquote"], ["difftime"], ["table"])
# (the elements whose distinct ones are counted under one reservation: _needs)
_PIECE = 4096


class _Itself:
    """The map from each item to itself: strings' texts, and whole numbers compared by value, need no table."""
    __slots__ = ()

    def __getitem__(self, e):
        return e


_ITSELF = _Itself()


class _Side:
    """A vector as factor() compares it: its items (hashable, one an element); distinct, a table of the distinct ones in
    the order they appear; text, the map from an item to its text (texts makes those of a list of items; None: an item
    is its own text); and by_value: whether it equals another such vector by value, TRUE with 1 (B-equal-text), or by
    text."""
    __slots__ = ("items", "distinct", "by_value", "_texts", "_text")

    def __init__(self, items, distinct, texts=None, by_value=False):
        self.items, self.distinct, self._texts, self.by_value = items, distinct, texts, by_value
        self._text = _ITSELF if texts is None else None

    @property
    def text(self):
        if self._text is None:
            self._text = dict(zip(self.distinct, self._texts(list(self.distinct))))
        return self._text

    def levels(self, items):
        """This side with only these of its distinct items."""
        out = _Side(items, self.distinct, self._texts, self.by_value)
        out._text = self.text
        return out

    def keys(self, by_value):
        """The map from an item to what it is compared by.  NaN, which equals nothing in Python, is "NaN": it matches
        NaN and the text "NaN" only (B-grid-types)."""
        if not by_value:
            return self.text
        if all(e == e for e in self.distinct):
            return _ITSELF
        if any(isinstance(e, complex) and e != e and not cplx_na(e) for e in self.distinct):
            raise NotSupported("factor() matching complex numbers with a NaN part")
        return {e: e if e == e else None if isinstance(e, complex) else "NaN" for e in self.distinct}


def _compared(a, b):
    """The two sides' keys: values if both have them, else texts (B-equal-text, D-grid-given-levels)."""
    by_value = a.by_value and b.by_value
    return a.keys(by_value), b.keys(by_value)


def _plain_texts(rtype, items):
    from .base import coerce_elt
    return list(items) if rtype == "character" else [coerce_elt(e, rtype, "character") for e in items]


def _side(v):
    """A vector, a list or NULL as a _Side."""
    if v is NULL:
        return _Side([], {})
    if isinstance(v, (RList, RExpr)):
        if v.attrs and "class" in v.attrs and not is_df(v):
            raise NotSupported("factor() of a list with a class")
        from .listops import strings_of  # (as.character() of a list: A7-list-more, B-list, R2-list-nan-text)
        items = strings_of(v)
        return _Side(items, dict.fromkeys(items))
    # (R's data is a list, or packed; the items stay the same objects from here on, so that a NaN is found again)
    items = v.data if type(v.data) is list else list(v.data)
    distinct = dict.fromkeys(items)
    cls = list(_class(v))
    if is_factor(v):
        lev = v.attrs.get("levels")
        # (also without any element: C5-malformed-empty)
        if not isinstance(lev, RVector) or lev.type != "character" or v.type != "integer" or any(
                c is not None and not 1 <= c <= len(lev.data) for c in distinct):
            raise plain_error("malformed factor")
        return _Side(items, distinct, lambda codes: [None if c is None else lev.data[c - 1] for c in codes])
    if cls == ["Date"]:
        from . import dates
        return _Side(items, distinct, lambda days: dates.text_of(RVector(v.type, days, {"class": v.attrs["class"]})))
    if cls and cls not in _BARE_TEXT:
        raise NotSupported("factor() of a value of class \"%s\"" % cls[0])
    # (anything with a class is compared by text: factor(100000L, levels = I(1e5)) is NA, C5-class-by-text)
    return _Side(items, distinct, None if v.type == "character" else lambda es: _plain_texts(v.type, es),
                 not cls and v.type != "character")


# ---------------------------------------------------------------- what is reserved

def _table_bytes(d):
    """The bytes of a dict of d entries: a power of two of slots, at most two thirds of them used, each at most a 4-byte
    index, and 24 bytes for each of the two thirds (CPython's dict; measured at the sizes where it grows)."""
    slots = 8
    while 2 * slots < 3 * d:
        slots *= 2
    return 20 * slots if d else 0


def _count(v):
    """The elements v has as a vector: a call's are its function and its arguments (fr2-call-values)."""
    return len(v) if isinstance(v, _VECTORS) else 1 + len(v.args) if isinstance(v, Lang) else 1


def _distinct_bound(v, n):
    """At least as many as v has distinct items.  They are counted, so that many equal elements aren't taken for as many
    levels, but not where each may be a long text (options(scipen =)): the count is held before the texts are known to
    fit.  It is made a piece at a time, each time with room for a table a piece longer, beside x's n codes."""
    if not isinstance(v, RVector) or mem.long_text_possible(v):
        return _count(v)
    held = 0 if type(v.data) is list else mem.ELEMENT_BYTES[v.type]
    seen = {}
    for i in range(0, len(v.data), _PIECE):
        d = len(seen) + _PIECE
        with mem.reserve(n, "integer", extra_bytes=3 * _table_bytes(d) // 2 + held * d + 16 * _PIECE):
            seen.update(dict.fromkeys(v.data[i:i + _PIECE]))
    return len(seen)


def _reservation(n, x, levels, labels, exclude):
    """factor()'s whole peak, before any of it is built: the codes, and the tables, texts and lists of its steps."""
    d = {id(v): _distinct_bound(v, n) for v in (x, levels, labels, exclude) if v is not MISSING}
    tables, held = [], 0
    # (x and exclude need no texts where they are compared with the levels by value)
    own = levels is MISSING
    whole = ("logical", "integer")
    by_value = _valued(x, whole) if own else _valued(levels)
    if exclude is not MISSING:
        # (what is excluded, as it is compared)
        tables.append(d[id(exclude)])
    for v, role in ((x, "x"), (levels, "levels"), (labels, "labels"), (exclude, "exclude")):
        m = d.get(id(v), 0)
        if by_value and _valued(v, whole) and (role == "exclude" or role == "x" and not own):
            held += (0 if type(v.data) is list else len(v.data) * mem.ELEMENT_BYTES[v.type]) + 32 * m
            tables.append(m)
            continue
        if isinstance(v, RVector):
            # (the items if v is packed; a table of them, of their texts, and with NaN of what they are compared by)
            held += 0 if type(v.data) is list else len(v.data) * mem.ELEMENT_BYTES[v.type]
            plain = not _class(v)
            tables += [m] * (1 if v.type == "character" else 3 if plain and v.type in ("double", "complex") else 2)
            if v.type != "character" and not is_factor(v):
                # (each text, and for a Date the steps to it: a number's text, whether it can be written, its parts)
                held += m * (mem.ELEMENT_BYTES["character"] * (1 if plain else 3) + 16) + mem.text_extra(v)
            else:
                held += 32 * m
        elif isinstance(v, (RList, RExpr, Lang)):
            from .listops import text_room
            tables.append(m)
            held += m * mem.ELEMENT_BYTES["character"] + sum(text_room(v))
    # (the levels, repeated ones too: lists of them, of their labels, and the tables of codes, places and own levels)
    k = d[id(x)] if own else _count(levels)
    # (a label for each level, or one that is numbered)
    several = labels is not MISSING and _count(labels) > 1
    texts = d[id(labels)] if several else k
    k = max(k, _count(labels))
    tables += [texts, d[id(x if own else levels)], d[id(x)]] + ([k] if own else [])
    held += 64 * k + mem.ELEMENT_BYTES["integer"] * texts
    if labels is not MISSING and k > 1 and _count(labels) == 1:
        # (one label written once for each level, each with a quarter's room to spare while it is written)
        one = _label_bytes(labels)
        held += k * (mem.ELEMENT_BYTES["character"] + one) + one // 4
    sizes = [_table_bytes(m) for m in tables]
    # (a table that grows is held beside the one twice as large that takes its place)
    return mem.reserve(n, "integer", extra_bytes=held + sum(sizes) + max(sizes) // 2)


def _valued(v, types=("logical", "integer", "double", "complex")):
    """Whether v is compared by value with another such vector (_side; as x, logicals and integers only: factor())."""
    return isinstance(v, RVector) and v.type in types and not _class(v)


def _label_bytes(v):
    """The bytes that the text of the single label v may take."""
    if is_factor(v):
        v = v.attrs.get("levels")
        texts = v.data if isinstance(v, RVector) and v.type == "character" else []
    elif isinstance(v, RVector) and v.type == "character":
        texts = v.data
    elif isinstance(v, Sym):
        texts = [v.name]
    elif isinstance(v, (RExpr, Lang, RList)):
        # (its one text itself, which text_room() counts only when it is made anew: list("part") holds it)
        from .listops import strings_of, text_room
        with mem.hold(sum(text_room(v))):
            texts = strings_of(v)
    else:
        return mem.ELEMENT_BYTES["character"] + mem.text_extra(v) if isinstance(v, RVector) else 0
    return max((len(t) if t.isascii() else 4 * len(t) for t in texts if t is not None), default=0)


# ---------------------------------------------------------------- the distinct values of x

def _limit(sess, nmax):
    """The most distinct values nmax lets x have, or None.  Its first element counts, cut to an integer (F-odd-values,
    C5-nmax-first); m allows m + 1 of them (F-limit-both-sides), 1 any number (F-kinds-unsorted)."""
    if not isinstance(nmax, RVector) or not nmax.data:
        return None
    if nmax.type == "complex":
        raise NotSupported("factor(nmax =) with a complex number")
    from .access import _to
    m = _to(RVector(nmax.type, [nmax.data[0]]), "integer", PLAIN, sess)[0]
    if m is None:
        return None
    if m < 1:
        raise plain_error("'nmax' must be positive")
    return m + 1 if m > 1 else None


def _too_many(x, most):
    """Whether the list x has more than most distinct elements (r4-nmax-list)."""
    found, count, looks = {}, 0, 0
    for e in x.data:
        first = e.data[0] if isinstance(e, RVector) and e.data else None
        alike = found.setdefault((type(e), getattr(e, "type", None), None if first != first else first), [])
        looks += len(alike)
        if looks > 100000:
            raise NotSupported("factor(nmax =) of a list of so many alike elements")
        if not any(_same(e, g) for g in alike):
            alike.append(e)
            count += 1
            if count > most:
                return True
    return False


def _check_count(x, side, most):
    """Stop where x has more distinct values than R's table takes."""
    count = len(side.distinct) - max(0, sum(e != e for e in side.distinct) - 1)
    if count <= most:
        return
    # (R makes an exception for numbers it knows to be sorted, 1:n or sort(v), but not for c(1L, 2L, 3L, 4L), which a
    # vector here doesn't show; with attributes only from 64 elements on: F-known-sorted, F-known-sorted-long)
    if x.type in ("integer", "double") and (not x.attrs or len(side.items) >= 64):
        up = down = True
        last = None
        for e in side.items:
            if e is not None and e == e:
                if last is not None:
                    up, down = up and last <= e, down and last >= e
                last = e
        if up or down:
            raise NotSupported("factor() of sorted numbers with more distinct values than nmax = or the levels allow")
    raise plain_error("hash table is full")


def _increasing(side, x):
    """x's distinct items in increasing order, NA and NaN after them in the order they appear (A4-nonfinite); of those
    with one text, 0.3 and 0.1 + 0.2 or a factor's NA code and its level NA, the first (A4-sum, nalev-refactor)."""
    there, last = [], []
    for e in side.distinct:
        (last if e is None or e != e or x.type == "complex" and cplx_na(e) else there).append(e)
    if x.type == "character":
        # (strings that collate alike keep the order they appear in: C5-collate-alike)
        with collate.Sorting(lambda extra: mem.reserve(len(there), "list", extra_bytes=extra), there) as key:
            there.sort(key=key)
    elif x.type == "complex":
        there.sort(key=lambda z: (z.real, z.imag))  # (A3-complex)
    else:
        there.sort()  # (a factor's codes: its old levels' order, A6-factor-unused)
    first = {}
    for e in there + last:
        first.setdefault(side.text[e], e)
    return list(first.values())


def _own_levels(sess, x, nmax):
    """(x's _Side, its distinct items as they become levels).  The errors are in R's order (F-before-ordered,
    G-order-of-errors): x is no vector, nmax, too many values, values that can't be sorted."""
    if isinstance(x, REnv):
        raise plain_error("invalid type/length (environment/0) in vector allocation")
    if x is not NULL and not isinstance(x, _VECTORS):
        raise plain_error("unique() applies only to vectors")
    if is_df(x):
        col = x.data[0] if len(x.data) == 1 else NULL
        if col is not NULL and not is_factor(col) and len(col):
            # (one column is limited as a vector is, more aren't: r4-nmax-frame)
            most = _limit(sess, nmax)
            if most is not None and not isinstance(col, RVector):
                raise NotSupported("factor(nmax =) of a data frame of this kind of column")
            if most is not None:
                _check_count(col, _side(col), most)
        raise plain_error("cannot xtfrm data frames")
    if x is NULL or not x.data and not is_factor(x):
        # (no value of nmax matters: F-odd-values-empty)
        return _Side([], {}), []
    if is_factor(x):
        # (nmax isn't read: F-x-factor.  L levels let the codes have L + 2 values: A6-codes-outside-many)
        lev = x.attrs.get("levels")
        size = len(lev.data) if isinstance(lev, (RVector, RList)) else 0
        if size:
            codes = x.data if type(x.data) is list else list(x.data)
            _check_count(x, _Side(codes, dict.fromkeys(codes)), size + 2)
            del codes
        side = _side(x)
        return side, _increasing(side, x)
    most = _limit(sess, nmax)
    dim = x.attrs.get("dim") if x.attrs else None
    matrix = dim is not None and len(dim.data) > 1 and "class" not in x.attrs
    if matrix:
        # (nmax must be positive, but limits nothing in a matrix or an array: r4-nmax-dims)
        most = None
    if isinstance(x, (RList, RExpr)):
        if x.attrs and "class" in x.attrs:
            raise NotSupported("factor() of a list with a class")
        if len(x.data) > 1:
            if most is not None and len(x.data) > most and _too_many(x, most):
                raise plain_error("hash table is full")
            if matrix and all(_same(x.data[0], e) for e in x.data[1:]):
                raise NotSupported("factor() of a matrix of equal lists")
            if not all(_same(x.data[0], e) for e in x.data[1:]):
                # (the message ends with a line break of its own: A7-list, fr2-expression-values)
                raise plain_error("unimplemented type '%s' in 'orderVector1'\n" % x.type)
        side = _side(x)
        return side, side.items[:1]
    side = _side(x)
    if most is not None and x.type == "complex":
        # (how many a set of NA and NaN counts for isn't settled: 0i NaN 1 NaN+1i are too many for nmax = 2, 0i NA 1
        # NA_complex_ aren't.  Answered where it doesn't matter: R2-complex-na, fr2-nmax-complex)
        odd = sum(e is None or e != e for e in side.distinct)
        if odd and len(side.distinct) - odd + 1 <= most < len(side.distinct):
            raise NotSupported("factor(nmax =) of complex numbers with NA or NaN among them")
        if odd and len(side.distinct) > most:
            raise plain_error("hash table is full")
        most = max(most, len(side.distinct)) if odd else most
    if most is not None:
        _check_count(x, side, most)
    return side, _increasing(side, x)


def _same(a, b):
    """Whether two elements of a list are the same value: of one type (list(1, 1L) has two: C5-list-equal), with equal
    elements and equal attributes (F-list-same).  Lists are compared by listops._key, which walks them by a stack of its
    own: they may be nested thousands deep (fr2-nested-deep)."""
    if a is b:
        return True
    if type(a) is not type(b):
        return False
    if isinstance(a, RVector):
        if a.type != b.type or len(a.data) != len(b.data):
            return False
        if not a.attrs and not b.attrs and a.type != "complex":
            return all(e == g or e != e and g != g for e, g in zip(a.data, b.data))
    from .listops import _PARTS, _key, _nodes, _room
    # (the two keys: a tuple for each value and one of its elements, and the walk's iterators, less than its text)
    with mem.reserve(0, "list", extra_bytes=2 * _room(RList([a, b]))):
        budget = _PARTS + 10 * len(getattr(a, "data", ()))      # (_room's: a longer value is refused by it)
        if _key(a, [budget]) != _key(b, [budget]):
            return False
        orders = ([list(getattr(v, "attrs", None) or ()) for v in _nodes(w, [budget])] for w in (a, b))
        if next(orders) != next(orders):
            raise NotSupported("factor() of a list whose elements have the same attributes in another order")
        return True


# ---------------------------------------------------------------- factor()

def _texts_of(v):
    """as.character(v) of the labels, or of an x that isn't a vector, as a list."""
    if v is NULL or isinstance(v, _VECTORS):
        side = _side(v)
        return [side.text[e] for e in side.items]
    if isinstance(v, Sym):
        return [v.name]
    if isinstance(v, RClosure):
        raise plain_error("cannot coerce type 'closure' to vector of type 'character'")
    if isinstance(v, Lang):
        # (its function's name bare, its arguments' as written: fr2-call-labels)
        from .listops import strings_of
        return strings_of(v)
    kind = "function" if isinstance(v, RBuiltin) else "environment"
    raise NotSupported("factor() with a %s as text" % kind)


def _entries(v):
    """levels = or exclude = as a _Side."""
    if v is not NULL and not isinstance(v, _VECTORS):
        raise plain_error("'match' requires vector arguments")
    return _side(v)


def flag(v):
    """v as if() takes a condition (E-values, E-bad; its errors: S2-bad)."""
    try:
        return _condition(v, PLAIN)
    except RError as err:
        raise plain_error(err.message)


def _numbered(texts):
    """The distinct texts, each with its code: 1, 2, ... in the order they first appear."""
    code = {}
    for t in texts:
        code.setdefault(t, len(code) + 1)
    return code


# the functions factor() asks a method for of a value with a class of its own, with the levels given or not
# (F-own-methods), and those it asks of any value
_ASKED = {False: ("names", "as.character", "as.vector", "unique", "levels", "length", "xtfrm", "as.integer", "as.double",
                  "is.numeric"),
          True: ("names", "as.character", "as.vector", "length", "mtfrm")}


def _refuse_methods(sess, x, given):
    """Refuse a method of the program's own that R would call on x: R's functions see those bound in the global
    environment."""
    if x is NULL or sess is None:
        # (without a session one of Rill's own functions makes its factor)
        return
    from .s3 import dispatch_class, find_method
    marked = "class" in (getattr(x, "attrs", None) or ())
    for generic in _ASKED[given] if marked else () if given else ("unique",):
        for c in (*dispatch_class(x), "default"):
            if find_method(sess, "%s.%s" % (generic, c), None, False) is not None:
                raise NotSupported("factor() with the program's own %s.%s()" % (generic, c))


def factor(sess, call, args, force_ordered=False):
    x, levels, labels, exclude, ordered, nmax = (
        _arg(args, name) for name in ("x", "levels", "labels", "exclude", "ordered", "nmax"))
    if x is MISSING:
        x = RVector("character", [])
    _refuse_methods(sess, x, levels is not MISSING)
    n = _count(x)
    with _reservation(n, x, levels, labels, exclude):
        if levels is MISSING:
            side, items = _own_levels(sess, x, nmax)
            entries = side.levels(items)
        elif x is NULL or isinstance(x, _VECTORS):
            side, entries = _side(x), None
        else:
            if isinstance(x, REnv):
                raise plain_error("cannot coerce type 'environment' to vector of type 'character'")
            items = _texts_of(x)
            side, entries = _Side(items, dict.fromkeys(items)), None
        if side.by_value and x.type in ("double", "complex"):
            # (only logicals and integers are compared by value as x, also as their own levels:
            # B-integer-against-double, D-grid-default-levels)
            side.by_value = False
            if entries is not None:
                entries.by_value = False
        if entries is None:
            entries = _entries(levels)

        # the levels without the excluded ones (NA alone by default, ?factor), as items of entries
        if exclude is MISSING:
            kept = [e for e in entries.items if entries.text[e] is not None]
        else:
            excluded = _entries(exclude)
            key, out = _compared(entries, excluded)
            out = dict.fromkeys(out[e] for e in excluded.distinct)
            kept = [e for e in entries.items if key[e] not in out]

        dim = levels.attrs.get("dim") if isinstance(levels, RVector) and _class(levels) == ["table"] else None
        if dim is not None and levels.type != "character" and (len(dim.data) > 1 or len(kept) == 1):
            # (chosen from a table, elements are a table only where several are left of one with one extent: others are
            # bare numbers, compared by value, TRUE with 1: r4-table-levels, r4-table-levels-dims)
            entries.by_value = True

        # their labels
        if labels is MISSING:
            names = [entries.text[e] for e in kept]
        else:
            names, m = _texts_of(labels), len(kept)
            # (as many labels as levels first, so that one for one isn't numbered: C-one, C-as-many)
            if len(names) != m:
                if len(names) != 1:
                    raise RError("invalid 'labels'; length %d should be 1 or %d" % (len(names), m), call)
                # (without a level the label itself is one, NA as "NA": C-one, fac-levels-null)
                one = "NA" if names[0] is None else names[0]
                names = ["%s%d" % (one, j + 1) for j in range(m)] if m else [one]
        code = _numbered(names)
        if labels is MISSING and len(code) < len(names):
            # (the first place whose code isn't new, counted without the excluded ones: B-duplicated-after-exclude)
            again = next(j for j, t in enumerate(names) if code[t] <= j)
            raise plain_error("factor level [%d] is duplicated" % (again + 1))
        is_ordered = force_ordered or (("ordered" in _class(x)) if ordered is MISSING else flag(ordered))

        # each distinct item's code: that of the first level equal to it (C-duplicated-levels)
        key, level_key = _compared(side, entries)
        place = {}
        for e, t in zip(kept, names):
            place.setdefault(level_key[e], code[t])
        table = {e: place.get(key[e]) for e in side.distinct}
        codes = [table[e] for e in side.items]
        return make(codes, list(code), is_ordered, _names_of(x))


def _names_of(x):
    """names(x), a call's too: its arguments' tags (fr2-call-values)."""
    if isinstance(x, RExpr):
        return (x.attrs or {}).get("names")
    if isinstance(x, Lang):
        tags = [""] + [name or "" for name, _ in x.args]
        return RVector("character", tags) if any(tags) else None
    from .access import names_or_1d
    return names_or_1d(x)


def ordered(sess, call, args):
    return factor(sess, call, args, force_ordered=True)


def as_factor(sess, call, args):
    """as.factor(x): a factor as it is, with the levels no element has (af-as-factor-groups: split() deals by
    as.factor(f), ?split, and has a group for each); anything else as factor(x) makes it, "an abbreviated (sometimes
    faster) form of factor" (?factor)."""
    x = _arg(args, "x")
    if x is MISSING:
        raise plain_error('argument "x" is missing, with no default')
    if is_factor(x):
        if x.type != "integer" or not set(x.attrs) <= {"names", "levels", "class"} or list(_class(x)) not in (
                ["factor"], ["ordered", "factor"]):
            raise NotSupported("as.factor() of a factor with other attributes, or whose codes aren't integers")
        return x
    if x is not NULL and not isinstance(x, RVector):
        raise NotSupported("as.factor() of a value that is no atomic vector")
    if isinstance(x, RVector) and x.type == "integer" and _names_of(x) is not None:
        # (the page has one value for the two functions; where the names stand among its attributes isn't recorded)
        raise NotSupported("as.factor() of integers with names (factor() takes them)")
    return factor(sess, call, [("x", x)])


def as_ordered(sess, call, args):
    """as.ordered(x): "x if this is ordered, and ordered(x) otherwise" (?factor)."""
    x = _arg(args, "x")
    if x is MISSING:
        raise plain_error('argument "x" is missing, with no default')
    return x if is_factor(x) and "ordered" in _class(x) else ordered(sess, call, args)


ENTRIES = {"factor": factor, "ordered": ordered, "as.factor": as_factor, "as.ordered": as_ordered}
