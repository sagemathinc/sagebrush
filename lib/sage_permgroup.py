"""Sage's permutation groups, on Sagebrush's engine (engine/group):

    G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)'])
    G.order(), G.is_transitive(), G.is_primitive(), G.blocks_all()
    MathieuGroup(23).order()            # 10200960

Points are 1..n and elements multiply left to right (g*h applies g first),
as in Sage and GAP.  Orders and membership are exact: the engine's
stabilizer chains are completed by the deterministic Schreier-Sims test.
"""

import operator
import sys as _sys
from weakref import ref as _ref

from _sage_permgroup_engine import call as _call

__all__ = ["PermutationGroup", "PermutationGroupElement", "SymmetricGroup", "AlternatingGroup",
           "CyclicPermutationGroup", "DihedralGroup", "MathieuGroup", "PSL", "PGL", "AGL1",
           "QuaternionGroup", "DiCyclicGroup", "KleinFourGroup", "TransitiveGroup", "TransitiveGroups"]


def _Int(x):
    try:
        from _sage_lang import Integer
        return Integer(x)
    except ImportError:
        return int(x)


def _pt(x):
    """A point as an int: integers only (2.9 is not a point)."""
    try:
        return operator.index(x)
    except TypeError:
        pass
    try:
        i = int(x)
    except (TypeError, ValueError):
        raise TypeError("a point must be an integer, not %r" % (x,))
    if i != x:
        raise ValueError("a point must be an integer, not %r" % (x,))
    return i


def _domain_points(domain):
    """A supplied domain as a set of int points, None when a point is not an
    integer (1.5 is no point of the group; 1.0 is 1, as in Sage)."""
    from fractions import Fraction
    out = set()
    for x in domain:
        if isinstance(x, (str, bytes)):
            # (text is no point, even '1', as in Sage)
            return None
        if callable(getattr(x, "lift", None)) and not isinstance(x, int):
            # (a residue is its lift, as Sage takes GF(5)(1) for 1, and an
            # integral p-adic too; one of negative valuation is no point,
            # Qp(5)(6/5) is not 1)
            padic = _sys.modules.get("_sage_padic")
            if padic is not None and type(x) is padic.pAdicCappedRelativeElement and x != 0 and x.valuation() < 0:
                return None
            try:
                x = int(x.lift())
            except (TypeError, ValueError):
                return None
        try:
            q = Fraction(x) if not isinstance(x, int) else Fraction(int(x))
        except (TypeError, ValueError, OverflowError):
            return None
        if q.denominator != 1:
            return None
        out.add(int(q))
    return out


def _named_degree(n, double=False):
    """n as Integer(n) converts it (2.5 and 3/2 are refused, '3' and 3.0 are
    3), as Sage's named groups take it. A symbolic n is the integer that its
    decimals show, sqrt(e^2)/e*5 too, which == does not decide; else what
    Integer(n) says, or with double int(n), if n is as close to it as a
    double shows."""
    import sage_all
    if hasattr(n, "_op") and n._op()[0] != "rational":
        n = _settled(n)
        if not _decided_sums(n):
            raise TypeError("%s is not an integer" % (n,))
        k = _whole_decimals(n)
        if k is None and double:
            try:
                k = int(n)
            except OverflowError:
                raise TypeError("%s is not an integer" % (n,)) from None
            if not abs(float(n) - k) <= 2.0**-40:
                raise TypeError("%s is not an integer" % (n,))
        return sage_all._index_value(n) if k is None else k
    value = sage_all._index_value(n)
    if n is not None and not isinstance(n, (str, bytes)) and not bool(n == value):
        # (the symbolic 1/2 is 0 to int())
        raise TypeError("%s is not an integer" % (n,))
    return value


# (a decimal has 53 bits; the others jump, so that decimals may show either side)
_NOT_BY_DECIMALS = (".", "sgn(", "sign(", "heaviside(", "unit_step(", "frac(", "arg(", "arctan2(", "kronecker_delta(")


def _whole_decimals(n):
    """The integer that the symbolic n is to 1900 bits, or None."""
    text = str(n)
    if any(t in text for t in _NOT_BY_DECIMALS):
        return None
    try:
        near, far = n.n(200), n.n(2000)
        k = int(near.real().round())
        return k if abs(near - k) * 2**100 < 1 and abs(far - k) * 2**1900 < 1 else None
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


def _settled(n):
    """n with floor(x) and ceil(x) of a whole x replaced by x: rounding
    carries them to either side at any precision."""
    ops = n.operands() if hasattr(n, "_op") else []
    if not ops or "floor(" not in str(n) and "ceil(" not in str(n):
        return n
    from sage_all import SR
    tag, ops = n._op()[0], [_settled(x) for x in ops]
    if tag in ("fun:floor", "fun:ceil"):
        k = _whole_decimals(ops[0])
        return n.operator()(ops[0]) if k is None else SR(k)
    if tag in ("add", "mul"):
        r = ops[0]
        for x in ops[1:]:
            r = r + x if tag == "add" else r * x
        return r
    return n.operator()(*ops)


# --- reading permutations (the same lines stand in permread.py, with its tests)
import re as _re
import sys as _sys
from itertools import islice as _islice
from operator import truediv as _truediv

_BAD_DATA = "invalid data to initialize a permutation"
_BAD_CYCLES = "invalid list of cycles to initialize a permutation"
_BAD_TEXT = "invalid string to initialize a permutation"

# (the usual short texts; everything else goes through the loops below)
_USUAL_TEXT = _re.compile(r"(?:\((?:0|[1-9][0-9]{0,14})(?:,(?:0|[1-9][0-9]{0,14}))*\))+")
# (a list of images in a text: 2,1)
_IMAGES = _re.compile(r"\s*(?:0|[1-9][0-9]*)\s*,(\s*(?:0|[1-9][0-9]*)\s*,)*(\s*(?:0|[1-9][0-9]*))?\s*")
_INTEGER = _re.compile(r"[+-]?(?:0(?:_?0)*|[1-9][0-9]*(?:_[0-9]+)*)")
_RATIO = _re.compile(r"([+-]?[0-9]+(?:_[0-9]+)*)/([0-9]+(?:_[0-9]+)*)")
_DECIMAL = _re.compile(r"[+-]?(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+(?=[eE]))(?:[eE][+-]?[0-9]+)?")
_BLANKS = " \t\r\n\f"
_ESCAPES = {"\\": "\\", "'": "'", '"': '"', "n": "\n", "t": "\t", "r": "\r"}
_HEX = {"x": 2, "u": 4, "U": 8}


def _admit(what, need):
    """Ask the memory guard shared by the whole system before need bytes are taken."""
    if need < 2**22:
        return  # (asking would take longer than making them)
    try:
        from _capacity import heap_figure
        from _memguard import memory_guard
    except ImportError:
        return  # (permread.py alone)
    share = heap_figure() // 4
    if need > share:
        raise memory_guard(what, need, share, "one permutation group")


def _admit_images(n, m=1):
    """Before m permutations of n points are made."""
    if m * n < 2**16:
        return
    # Not more than they take: 8 bytes for each stored image, and 32 for its
    # int, but the ints up to 256 are there already.
    each = 8 if n <= 256 else 40
    what = "A domain of %s points" % _short(n)
    _admit(what if m == 1 else what + " with %d generators" % m, each * m * n)


def _short(k):
    """An integer for a message: a very long one by its size only."""
    return str(k) if -10**40 < k < 10**40 else "(an integer of %d bits)" % k.bit_length()


def _point_text(x):
    """A point for a message."""
    return _short(x) if isinstance(x, int) else repr(x)


def _is_list(x, kind):
    """Whether x is a plain list (or tuple), not a vector, partition or domain that is built on one."""
    if type(x) is kind:
        return True
    if not isinstance(x, kind) or callable(getattr(x, "parent", None)):
        return False
    return callable(getattr(x, "universe", None)) or not type(x).__module__.startswith(("_sage", "sage"))


def _whole(x):
    """The int that x is equal to, or None. A text is never a number."""
    if isinstance(x, int):
        return int(x)
    if x is None or isinstance(x, (str, bytes, tuple, list)):
        return None
    try:
        k = int(x)
        return k if bool(x == k) else None
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        return None


def _text_atom(s, ratio):
    """The point that a run of characters without blanks, commas, brackets and quotes stands for."""
    if _INTEGER.fullmatch(s):
        return int(s)
    if s in ("None", "True", "False"):
        return {"None": None, "True": True, "False": False}[s]
    if _DECIMAL.fullmatch(s):
        return float(s)
    m = _RATIO.fullmatch(s)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        if b:
            return ratio(a, b)
    elif s.isidentifier():
        raise NameError("name '%s' is not defined" % s)
    raise ValueError(_BAD_TEXT)


def _text_quoted(s, i):
    """The quoted text, or the bytes after a b, that begins at s[i], and the place after it."""
    raw, start = s[i] == "b", i
    i += raw
    quote, out, i, n = s[i], [], i + 1, len(s)
    while i < n:
        c = s[i]
        i += 1
        if c == quote:
            t = "".join(out)
            if raw and not (s[start:i].isascii() and all(ord(x) < 256 for x in t)):
                break
            return t.encode("latin-1") if raw else t, i
        if c == "\\":
            c = s[i:i+1]
            i += 1
            if c in _HEX and not (raw and c != "x"):
                digits = s[i:i+_HEX[c]]
                if len(digits) != _HEX[c] or any(d not in "0123456789abcdefABCDEF" for d in digits) or int(digits, 16) > 0x10ffff:
                    break
                i += len(digits)
                c = chr(int(digits, 16))
            elif c in _ESCAPES:
                c = _ESCAPES[c]
            else:
                break
        out.append(c)
    raise ValueError(_BAD_TEXT)


def _number_cycles(s):
    """The cycles written in a text for a group on 1, ..., n: every point is what int() reads."""
    if len(s) <= 200 and _USUAL_TEXT.fullmatch(s):
        return [tuple(map(int, c.split(","))) for c in s[1:-1].split(")(")]
    parts = s.split(")")
    if parts.pop().strip():
        raise ValueError(_BAD_TEXT)
    cycles = []
    for part in parts:
        before, bracket, points = part.partition("(")
        if before.strip() or not bracket:
            raise ValueError(_BAD_TEXT)
        cycles.append(tuple([int(x.strip()) for x in points.split(",")]) if points else ())
    return cycles


def _text_cycles(s, group=False, commas=False, ratio=_truediv):
    """The cycles written in a text, as a list of tuples.

    The text is read, never evaluated. Points are integers, decimals, fractions,
    quoted texts, bytes, None, True, False and tuples of points: what the
    elements of our groups print. ratio(a, b) makes the point a/b: the same
    decimal as 0.2 for 1/5, if nothing else is said (_table_ratio).
    group: whether the text is for a given group. Then all blanks count as such
    and () may stand anywhere, else it is the whole text. commas: whether a
    comma may stand after a cycle.
    """
    if len(s) <= 200 and _USUAL_TEXT.fullmatch(s):
        return [tuple(map(int, c.split(","))) for c in s[1:-1].split(")(")]
    cycles = []
    stack = []        # the open brackets, each a list of the points read so far
    comma = []        # for each open bracket, whether it has a comma
    # what may come next: "point" after a comma, "first" after a bracket, "after" after a point
    state = "between"  # (outside of all cycles)
    wait = False      # (whether the last thing was a comma between cycles: a second one is an error)
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c in _BLANKS or group and c.isspace():
            i += 1
        elif state == "between":
            i += 1
            if c == "(":
                stack.append([])
                comma.append(False)
                state, wait = "first", False
            elif c == "," and commas and cycles and not wait:
                wait = True
            else:
                raise ValueError(_BAD_TEXT)
        elif c == ")" and (state != "point" or len(stack) > 1):
            # (1,) is a tuple but no cycle; (1) is a cycle but no tuple
            i += 1
            t, had = tuple(stack.pop()), comma.pop()
            if stack:
                if len(t) == 1 and not had:
                    raise ValueError(_BAD_TEXT)
                stack[-1].append(t)
                state = "after"
            elif t or s == "()" or group and s[i-2] == "(":
                cycles.append(t)
                state = "between"
            else:
                raise ValueError(_BAD_TEXT)
        elif state == "after":
            i += 1
            if c != ",":
                raise ValueError(_BAD_TEXT)
            comma[-1] = True
            state = "point"
        elif c == "(":
            i += 1
            if len(stack) > _sys.getrecursionlimit():
                # (this loop would go on, but hashing or printing such a tuple couldn't)
                raise RecursionError("brackets inside of each other in a text")
            stack.append([])
            comma.append(False)
            state = "first"
        elif c in "'\"" or c == "b" and s[i+1:i+2] in ("'", '"'):
            t, i = _text_quoted(s, i)
            stack[-1].append(t)
            state = "after"
        else:
            j = i
            while j < n and s[j] not in ",()'\"" and not s[j].isspace():
                j += 1
            if j == i or s[j:j+1] in ("(", "'", '"'):
                raise ValueError(_BAD_TEXT)
            stack[-1].append(_text_atom(s[i:j], ratio))
            i, state = j, "after"
    if state != "between":
        raise ValueError(_BAD_TEXT)
    return cycles


def _table_ratio(table, exact):
    """ratio(a, b) for a text that belongs to the points of a table: the number
    exact(a, b) if it is one of them, alone or in a tuple, so that printed
    elements are read back; else the decimal, as without a table."""
    numbers, todo = set(), list(table)
    while todo:
        x = todo.pop()
        if type(x) is tuple:
            todo.extend(x)
        else:
            numbers.add(x)

    def ratio(a, b):
        x = exact(a, b)
        return x if x in numbers else a / b
    return ratio


def _group_text(s):
    """The permutations in "Group((1,2),(3,4)(5,6))" or "Group([(1,2),(3,4)])",
    each a list of cycles without the points that aren't moved. As in GAP a
    point that stands alone may be moved by a later cycle, not by an earlier one."""
    bad = ValueError("gap_group: expected a text like 'Group((1,2),(3,4)(5,6))', not %.60r" % (s,))
    m = _re.fullmatch(r"\s*Group\s*\((.*)\)\s*", s, _re.S)
    body = m.group(1).strip() if m and s.isascii() and "_" not in s else ""
    if body[:1] == "[" and body[-1:] == "]":
        body = _re.sub(r",\s*$", "", body[1:-1])  # ([(1,2),] is GAP's list of one permutation)
    body = _re.sub(r"\(\s*\)", "()", body)
    out, depth, start = [], 0, 0
    for i, c in enumerate(body + ","):
        if c == "(":
            depth += 1
        elif c == ")":
            depth -= 1
        elif c == "," and depth == 0:
            piece = body[start:i].strip()
            start = i + 1
            cycles = [] if piece == "()" else _number_cycles(piece)
            # (GAP reads "(5)" as the number 5; at the end of a permutation it is a cycle)
            if piece != "()" and (not cycles or len(cycles[0]) < 2 or () in cycles):
                raise bad
            moved = set()
            for c in cycles:
                if min(c) < 1:
                    raise bad
                if len(set(c)) != len(c) or not moved.isdisjoint(c):
                    raise ValueError("gap_group: the cycles must be disjoint")
                if len(c) > 1:
                    moved.update(c)
            out.append([c for c in cycles if len(c) > 1])
    if depth:
        raise bad
    return out


def _is_cycles(g):
    """Whether a nonempty tuple or list holds cycles: its first entry decides."""
    return isinstance(g[0], tuple) and _is_list(g[0], tuple)


def _cycle(c):
    """An entry beside cycles as a tuple of points: whatever has a length and entries 0, 1, ...

    With one entry or none it says nothing, so that these aren't asked for by number.
    """
    if _is_list(c, tuple):
        return c
    try:
        n = len(c)
    except OverflowError:
        n = _sys.maxsize  # (or more)
    _admit("A cycle of %d points" % n, 8 * n)
    return tuple(c) if n < 2 else tuple([c[i] for i in range(n)])


def _split(g, free=False):
    """A tuple or list as (cycles, None) or (None, images); None for everything else.

    free: without a group; there all cycles must be tuples.
    """
    if _is_list(g, tuple):
        if not g:
            return [], None
        if not _is_cycles(g):
            return [g], None
    elif _is_list(g, list):
        if not g:
            return [], None
        if not _is_cycles(g):
            return None, g
    else:
        return None
    for c in g if free else ():
        if not _is_list(c, tuple):
            raise TypeError("a list of cycles holds tuples only, not %r" % (c,))
    return g, None


def _unreadable(g, free=False):
    """The error for an input that is no text, tuple, list or permutation: a
    ValueError if it holds cycles (free: tuples, else anything with entries),
    a TypeError otherwise. Entries can be endless: the first ones decide."""
    try:
        entries = iter(g)
    except TypeError:
        return TypeError("a permutation can't be read from %r" % (g,))
    rows = type(g).__module__.startswith(("_sage", "sage"))  # (a tableau holds its rows as lists)
    for x in _islice(entries, 2**16):
        if not (isinstance(x, tuple) or rows and type(x) is list if free else hasattr(x, "__iter__")):
            return TypeError("a permutation can't be read from %r" % (g,))
    return ValueError(_BAD_DATA)


def _position(x, n, table):
    """The position of the point x, or None when it isn't in the domain."""
    if table is not None:
        p = table.get(x)
        if p is None and not isinstance(x, (int, str)):
            # (the same number in another ring)
            k = _whole(x)
            p = None if k is None else table.get(k)
        return p
    k = int(x) if isinstance(x, int) else _whole(x)
    return k - 1 if k is not None and 1 <= k <= n else None


_integers = {}


def _found(x, n, table):
    """The position of a point that is looked up, not read: any number equal to one of 1, ..., n will
    do, also one without int(), like CC(1) or a constant polynomial."""
    p = _position(x, n, table)
    if p is None and table is None and (isinstance(x, complex) or callable(getattr(x, "parent", None))):
        if len(_integers) < n:
            _admit("The integers up to %d" % n, 128 * n)
            _integers.update((k, k - 1) for k in range(len(_integers) + 1, n + 1))
        p = _integers.get(x)
    return p if p is None or p < n else None


def _outside(x, table, text, first=0):
    """The error for a point that isn't in the domain: a KeyError with the
    point itself, but on 1, ..., n a TypeError for what is no number, an
    OverflowError for a number of more than 32 bits, counted from first, and a
    ValueError for the others."""
    if table is not None:
        # (an integer too long to be printed: by its size)
        return KeyError(_short(x) if type(x) is int and abs(x) > 10**40 else x)
    k = _whole(x)
    if k is None:
        try:
            if x is None or isinstance(x, (str, bytes, tuple, list)):
                raise TypeError
            if not (callable(getattr(x, "variables", None)) and x.variables()):
                int(x)
        except (TypeError, OverflowError):
            return TypeError("%r is not a point of the domain" % (x,))
        except (ValueError, ArithmeticError, NotImplementedError):
            pass
    elif not -2**31 <= k - first < 2**31:
        return OverflowError("%s is not a point of the domain" % _short(k))
    return ValueError(text)


def _twice(x):
    return ValueError("the element %s appears more than once in the input" % _point_text(x))


def _cycle_images(cycles, n, table=None, text=False):
    """The positions of the images of cycles on a domain of n points.

    The cycles are written down one after the other. A point written twice gets
    the later image, and what comes out must be one-to-one. A cycle of length 1
    is passed over, whatever it names.
    text: the cycles were written in a text; there it counts like the others.
    """
    im = list(range(n))
    seen = set()
    twice = None
    for c in cycles:
        if type(c) is not tuple:
            c = _cycle(c)
        if len(c) == 1 and not text:
            continue
        first = last = None
        for x in c:
            if table is None and type(x) is int:
                p = x - 1 if 0 < x <= n else None
            else:
                p = _position(x, n, table)
            if p is None:
                raise _outside(x, table, _BAD_CYCLES, 1)
            if p in seen and twice is None:
                twice = _twice(x)
            seen.add(p)
            if first is None:
                first = p
            else:
                im[last] = p
            last = p
        if last is not None:
            im[last] = first
    if twice is not None and len(set(im)) != n:
        raise twice
    return im


def _list_images(g, n, table=None):
    """The positions of the images g[0], g[1], ... of the first points; the other points are fixed."""
    m = len(g)
    if m > n:
        raise AssertionError("the list has %d images, but the domain has only %d points" % (m, n))
    im = []
    wrong = None
    for x in g:
        p = _position(x, n, table)
        if p is None:
            wrong = _outside(x, table, _BAD_DATA)
            if not isinstance(wrong, ValueError):
                raise wrong
        im.append(p)
    if wrong is not None:
        raise wrong
    used = [False] * m
    for p in im:
        if p >= m or used[p]:
            raise ValueError(_BAD_DATA)
        used[p] = True
    im.extend(range(m, n))
    return im


def _pair_images(pairs, n, table=None, named=False):
    """The positions of the images of a permutation given by its moved points, as pairs (point, image).

    named: the points come from another domain than 1, ..., m.
    """
    im = list(range(n))
    for x, y in pairs:
        p, q = _found(x, n, table), _found(y, n, table)
        if p is None or q is None:
            x = x if p is None else y
            raise KeyError(x) if named else _outside(x, table, _BAD_DATA)
        im[p] = q
    if len(set(im)) != n:
        # (points that differ in the one domain can be one in the other: 1 modulo 5 and 1 modulo 7)
        raise ValueError(_BAD_DATA)
    return im


def _free_number(x, written):
    """The int of a point of a permutation without a group."""
    k = 0 if x is None and not written else _whole(x)
    if k is None:
        raise _free_point(x)
    return k


def _free_point(x):
    return TypeError("without a group the points are 1, 2, 3, ..., not %r: give a group with this point as parent" % (x,))


def _free_images(cycles, least=1, written=False):
    """The images of disjoint cycles without a group: they lie in S_n for the
    greatest point n, which must be an integer. least is the degree when there
    is no point. written: the cycles come from a text, where all points must be
    written as integers.
    """
    n, top = least, 1
    given = [x for c in cycles for x in c]
    if given:
        numbers = [x for x in given if x is not None]
        try:
            top = max([1] + numbers)
        except TypeError:
            raise _free_point(next((x for x in numbers if _whole(x) is None), numbers[-1])) from None
        if not numbers or not isinstance(top, int):
            raise _free_point(top if numbers else None)
        n = int(top)
    _admit_images(n)
    im = list(range(n))
    seen = set()
    for c in cycles:
        if not c:
            continue
        a = c[0] if type(c[0]) is int else _free_number(c[0], written)
        for y in c[1:] + c[:1]:
            b = y if type(y) is int else _free_number(y, written)
            if a < 1 or b < 1:
                raise ValueError("all elements should be strictly positive integers, but I found %s" % _short(a if a < 1 else b))
            if a in seen:
                raise _twice(a)
            if a > n or b > n:
                raise _free_point(a if a > n else b)  # (< between unlike rings is no order)
            seen.add(a)
            im[a - 1] = b - 1
            a = b
    if written and any(type(x) is not int for x in given):
        raise ValueError(_BAD_TEXT)
    return im


def _generator_images(g):
    """A list of images as a generator of a group without a given domain:
    the same list with ints, a rearrangement of 1, ..., m."""
    out = []
    for x in g:
        k = int(x) if isinstance(x, int) else _whole(x)
        if k is None:
            raise ValueError("a list of images of other points than 1, ..., n needs domain= (%r is not an integer)" % (x,))
        if k < 1:
            raise ValueError("the elements must be strictly positive integers")
        out.append(k)
    top = max(out)
    if top > 1 and isinstance(g[out.index(top)], float):
        raise TypeError("the greatest entry of a list of images must be an integer, not %r" % (g[out.index(top)],))
    if top != len(out) or len(set(out)) != top:
        raise ValueError("the permutation has length %d but its maximal element is %s. Some element may be repeated, "
                         "or an element is missing, but there is something wrong with its length." % (len(out), _short(top)))
    return out


def _printed(x, inside=False):
    """The printed form of a point, with the entries of a set in order."""
    if type(x) is tuple:
        return "(" + ", ".join(_printed(y, True) for y in x) + (",)" if len(x) == 1 else ")")
    if callable(getattr(x, "issubset", None)):
        return "{" + ", ".join(sorted(_printed(y, True) for y in x)) + "}"
    return repr(x) if inside else str(x)


def _ordered(points):
    """Points in natural order if they have one, else in the order of their printed forms.

    < can refuse two points, and it can be no order: sets, nan, unknowns,
    classes modulo n. So each point must be less than the next one. None stands
    before numbers.
    """
    others = [x for x in points if x is not None]
    if len(others) < len(points) and all(isinstance(x, (int, float)) or callable(getattr(x, "parent", None)) for x in others):
        return [None] + _ordered(others)
    try:
        out = sorted(points)
        # (two unequal Sets are each less than the other, as in Sage; 0.5 and 1/2 are equal: such numbers go by their
        # printed form, a choice of our own)
        pairs = [*zip(out, out[1:])]
        if all((bool(x < y) or bool(x == y)) and not bool(y < x) for x, y in pairs):
            return sorted(sorted(points, key=_printed)) if any(bool(x == y) for x, y in pairs) else out
    except TypeError:
        pass
    return sorted(points, key=_printed)


def _decimal(x):
    """The decimal next to a number, the same for equal numbers of all rings; also inside of tuples. Other points stay."""
    if isinstance(x, (int, str, bytes)):
        return x
    if type(x) is tuple:
        return tuple([_decimal(y) for y in x])
    if not hasattr(x, "__float__"):
        return x
    try:
        return float(x)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        return x


def _twins(points):
    """{point: the first point equal to it} for different points of a list that
    are one number, like 1/5 and 0.2: a dictionary takes them for two."""
    twins, first = {}, {}
    for x in points:
        if type(x) in (int, str):
            continue
        near = first.setdefault(_decimal(x), [])
        for y in near:
            if bool(x == y):
                twins[x] = y
                break
        else:
            near.append(x)
    return twins


def _collected_domain(points):
    """The domain for the points that the generators name, in the order read.

    Integers only: a range from min(1, least) to max(1, greatest). Otherwise the
    list of the points themselves, each once, in order. As in a set, 1 and 1.0
    are one point, 1/2 and 0.5 are two.
    """
    low = high = 1
    for x in points:
        if not isinstance(x, int):
            break
        if x < low:
            low = int(x)
        elif x > high:
            high = int(x)
    else:
        return range(low, high + 1)
    seen = set()
    first = []
    for x in points:
        if x not in seen:
            seen.add(x)
            first.append(x)
    points = first
    if all(isinstance(x, int) for x in points):
        return range(min(1, int(min(points))), max(1, int(max(points))) + 1)
    return _ordered(points)


def _count(domain):
    """The number of points of domain=, if it can be told without making them, else None."""
    if type(domain) is range:
        # (len() refuses very long ranges)
        return (domain[-1] - domain[0]) // domain.step + 1 if domain else 0
    cardinality = getattr(domain, "cardinality", None)
    if not callable(cardinality):
        return None
    try:
        return _whole(cardinality())
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


class _SetPoints(list):
    """The points of a set whose order in Python isn't known: nothing can be read by their places."""


def _python_order(points):
    """Whether Python lists a set of these points in this order, however it was made without removing any.

    An integer x stands in slot x modulo the size of the table, a power of 2, unless that slot is taken. Up to four
    members have a table of 8 slots (a larger one only after a union of sets with common members). For n > 4 members
    every table is tried that is less than three fifths full, up to the first with more than 4 n slots.

    EXAMPLES::

        sage: from sage_permgroup import _python_order
        sage: [_python_order(L) for L in ([1, 2, 3], [8, 1, 2], [3, 1, 2], [1, 8], [1, 9], [1, 1/2])]
        [True, True, False, False, False, False]
        sage: _python_order(range(1, 13)), _python_order([1, 2, 4, 8, 16]), _python_order([16, 1, 2, 4, 8])
        (True, False, False)
    """
    n, size = len(points), 8
    if n < 2:
        return True
    if not all(isinstance(x, int) and 0 <= x < 2**30 for x in points):
        return False
    while 5 * n >= 3 * (size - 1):
        size *= 2
    while True:
        places = [x % size for x in points]
        if any(a >= b for a, b in zip(places, places[1:])):
            return False
        if n < 5 or size > 4 * n:
            return True
        size *= 2


def _given_domain(domain):
    """The points of domain=, as a list or a range, in the order in which it gives them."""
    finite = getattr(domain, "is_finite", None)
    if callable(finite) and finite() is False:
        _admit("The infinite domain %s" % (domain,), 2**66)
    count = _count(domain)
    if count is not None:
        _admit_images(count)
    if type(domain) is range:
        return domain
    if type(domain) in (set, frozenset) and [*{1, 8}] != [8, 1]:
        # The command line's sets keep the order of insertion: {1, 8} is 8, 1 in Python. Lists of images are read only
        # where the two orders agree, so that [*D] and a list written out mean the same.
        points = [*domain]
        if _python_order(points):
            return points
        if all(isinstance(x, int) for x in points):
            from _sage_combinat import _occupied, _set_slots
            points = _occupied(_set_slots(points))
        return _SetPoints(points)
    out = _SetPoints() if getattr(domain, "_of_set", False) else []
    for x in domain:
        out.append(x)
        if not len(out) & 65535:
            # Not more than they take: 8 bytes in the list and 24 for the
            # smallest kind of point, then the 40 of _admit_images.
            _admit("A domain of %d points and more" % len(out), 72 * len(out))
    return out


def _placed(group):
    """Raise unless the order of the group's domain is known."""
    if group is not None and group._of_set:
        # (no ValueError: `in` would make False of it)
        raise RuntimeError("a list is read in the order of the domain, and the order of this set is not known: "
                           "give the domain as a list, or the permutation in cycles")


def _is_standard(domain):
    """Whether the points are 1, 2, ..., n in this order, and print so (1.0 is kept as it is given)."""
    if type(domain) is range:
        return not domain or domain == range(1, len(domain) + 1)
    return all(x == i if isinstance(x, int) else not isinstance(x, (str, tuple)) and bool(x == i) and str(x) == str(i)
               for i, x in enumerate(domain, 1))


def _domain_table(domain):
    """{point: position}; every point may stand there once only."""
    # (not more than it takes: 32 bytes for an entry, 32 for the int of its position)
    _admit("The positions of %d points" % len(domain), 64 * len(domain) if len(domain) > 256 else 0)
    table = {}
    for i, x in enumerate(domain):
        if table.setdefault(x, i) != i:
            raise ValueError("the point %s is given twice in the domain" % _point_text(x))
    return table


def _sorted_generators(ims):
    """Tuples of positions, each once, by the first position where they differ."""
    return sorted(set(ims)) if len(ims) > 1 else ims


def _even(im):
    """Whether a permutation is even: the number of points minus that of cycles is."""
    seen = [False] * len(im)
    even = True
    for i, j in enumerate(im):
        if i == j or seen[i]:
            continue
        even = not even
        # (by marks, not until i comes again: this ends for any list of positions)
        while not seen[j]:
            seen[j] = True
            j = im[j]
            even = not even
    return even
# --- end of reading permutations


def _ratio(a, b):
    """The rational number a/b as a point."""
    from sage_all import QQ
    return QQ(a) / b


class _Moved(dict):
    """A generator as {point: its image}."""


def _means_one(g):
    """Whether g stands for the identity of a group: None, 0, 1 and everything empty."""
    return not g or isinstance(g, int) and g == 1


# (_parse_cycles, _cycles_of and _images: for the projective groups, which read their input themselves)


def _decided_sums(n):
    """Whether every sum in n (outside functions) is one of numbers that are
    rational, as far as doubles show: Sage takes (sqrt(e^2)/e + 1)*3 for 6,
    but does not find out that (sqrt(2) + 1)*(sqrt(2) - 1) is 1."""
    tag = n._op()[0]
    if tag not in ("add", "mul", "pow"):
        return True

    def rational(t):
        try:
            k = complex(t) * 5040
            return abs(k - complex(round(k.real), round(k.imag))) < 1e-6
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return True
    return all(_decided_sums(t) and (tag != "add" or rational(t)) for t in n.operands())


def _parse_cycles(s, projective=False):
    import re
    s = s.strip()
    if s in ("", "()"):
        return []
    if not (s.startswith("(") and s.endswith(")")):
        raise ValueError("cannot read %r as cycles" % s)
    # Generic groups accept spaces between cycles and reject embedded
    # empty cycles (B1320). Projective actions allow whitespace between
    # cycles and skip (), but still reject empty points and ( ).
    cycles = []
    separator = r"\)\s*\(" if projective else r"\) *\("
    for c in re.split(separator, s[1:-1]):
        if projective and not c:
            continue
        pts = []
        for x in c.split(","):
            x = x.strip()
            if not x:
                raise ValueError("cannot read %r as cycles: an empty point" % s)
            if re.search(r"\s", x):
                raise ValueError("invalid literal for int() with base 10: %r" % x)
            pts.append(int(x))
        cycles.append(tuple(pts))
    return cycles


def _cycles_of(g):
    """cycles (1-based tuples) from a string, tuple of points, list of tuples, or element"""
    if isinstance(g, PermutationGroupElement):
        return g.cycle_tuples()
    if isinstance(g, str):
        return _parse_cycles(g)
    if isinstance(g, tuple):
        return [tuple(_pt(x) for x in g)] if g and not isinstance(g[0], (tuple, list)) else [tuple(_pt(x) for x in c) for c in g]
    if isinstance(g, list):
        if g and all(isinstance(x, (tuple, list)) for x in g):
            return [tuple(_pt(x) for x in c) for c in g]
        return None  # one-line notation: images
    raise TypeError("cannot make a permutation from %r" % (g,))


def _is_combinatorial_permutation(g):
    combinat = _sys.modules.get("_sage_combinat")
    return combinat is not None and isinstance(g, combinat.Permutation)


def _membership_input(g):
    if not g or isinstance(g, int) and g == 1:
        return ()
    return list(g) if _is_combinatorial_permutation(g) else g


def _images(g, n=None, exact_domain=False):
    """0-based images, padded to n when given."""
    if isinstance(g, PermutationGroupElement):
        im = list(g._im)
        if exact_domain and len(im) > n:
            if any(im[i] != i for i in range(n, len(im))):
                raise ValueError("invalid list of cycles to initialize a permutation")
            im = im[:n]
    else:
        cyc = _cycles_of(g)
        if cyc is None:
            if exact_domain and len(g) > n:
                raise AssertionError
            im = [_pt(x) - 1 for x in g]
            if sorted(im) != list(range(len(im))):
                raise ValueError("%r is not a permutation of 1..%d" % (g, len(im)))
        else:
            if exact_domain and not isinstance(g, str):
                # (a cycle (3,) fixes 3 wherever the domain ends, as in Sage)
                cyc = [c for c in cyc if len(c) != 1]
            m = max((max(c) for c in cyc if c), default=0)
            if exact_domain and m > n:
                raise ValueError("invalid list of cycles to initialize a permutation")
            im = list(range(m))
            seen = set()
            for c in cyc:
                for i, x in enumerate(c):
                    if x < 1:
                        raise ValueError("points are 1, 2, 3, ...")
                    if x in seen:
                        raise ValueError("the cycles of %r are not disjoint" % (g,))
                    seen.add(x)
                    im[x - 1] = c[(i + 1) % len(c)] - 1
    if n is not None and len(im) < n:
        im += list(range(len(im), n))
    return im


def _exponent(k):
    """k as an int where Sage takes it for the exponent of a permutation: an
    integer, an element of ZZ/n (its least residue), a Fraction with
    denominator 1, a NumPy integer or a 0-dimensional array of one.  None
    otherwise; __index__ alone does not suffice, as in Sage.

    EXAMPLES::

        sage: from sage_permgroup import _exponent
        sage: [_exponent(k) for k in (3, Mod(-1, 5), GF(5)(2), 3/2, GF(25, 'a')(2), 2.0)]
        [3, 4, 2, None, None, None]
    """
    if isinstance(k, int):
        # (sympy's Integer is an int here, not in Sage)
        return None if type(k).__module__.startswith("sympy") else int(k)
    if callable(getattr(k, "parent", None)):
        from _sage_ff import IntegerMod
        return int(k) if isinstance(k, IntegerMod) else None
    if type(k).__name__ == "Fraction":
        return k.numerator if k.denominator == 1 else None
    kind = getattr(getattr(k, "dtype", None), "kind", None)
    if kind is not None and getattr(k, "ndim", None) == 0:
        if kind in ("i", "u", "b"):
            return int(k)
        if kind == "O":
            return _exponent(k.item())
    return None


class PermutationGroupElement:
    """A permutation of 1..n, printed in cycle notation as Sage does.

    EXAMPLES::

        sage: G = SymmetricGroup(4)
        sage: g = G('(1,2,3)'); h = G('(1,4)')
        sage: g, g*h, h*g, g^-1, g^3
        ((1,2,3), (1,2,3,4), (1,4,2,3), (1,3,2), ())
    """
    __slots__ = ("_im", "_parent")

    def __init__(self, g, parent=None, check=True):
        """The permutation written as g, as an element of parent.

        g is a text of cycles, a tuple (one cycle), a list of tuples (cycles),
        any other list (images, in the order of the domain), a Permutation or
        an element of another permutation group. Without a parent the points
        are 1, 2, 3, ... and the permutation lies in a symmetric group.
        check=False: don't ask whether the permutation lies in parent.

        EXAMPLES::

            sage: p = PermutationGroupElement([1,4,2,3]); p, p.parent()
            ((2,4,3), Symmetric group of order 4! as a permutation group)
            sage: PermutationGroupElement([(3,5),(4,6,9)]), PermutationGroupElement('(2,4)(3,5)')
            ((3,5)(4,6,9), (2,4)(3,5))
            sage: S = SymmetricGroup(['a', 'b', 'c', 'd', 'e'])
            sage: PermutationGroupElement(['e', 'c', 'b', 'a', 'd'], S)
            ('a','e','d')('b','c')
            sage: PermutationGroupElement([(1,2),(2,3)])
            Traceback (most recent call last):
            ...
            ValueError: the element 2 appears more than once in the input
        """
        if parent is None:
            if isinstance(g, PermutationGroupElement):
                self._im, self._parent = g._im, g._parent
                return
            if isinstance(g, str):
                im = _free_images(_text_cycles(g), 0, written=True)
            else:
                form = (None, list(g)) if _is_combinatorial_permutation(g) else _split(g, free=True)
                if form is None:
                    if g or not hasattr(g, "__iter__"):
                        raise _unreadable(g, free=True)
                    form = [], None
                cycles, images = form
                if cycles is None:
                    im = _list_images(images, len(images))
                else:
                    # (Sage's degrees of the identity: 0 for [], 1 for () and [()])
                    im = _free_images(cycles, 0 if _is_list(g, list) and not g else 1)
            self._im = tuple(im)
            self._parent = None  # (the symmetric group; made when somebody asks for it)
            return
        if not isinstance(parent, PermutationGroup):
            raise AttributeError("the parent of a permutation must be a permutation group, not %r" % (parent,))
        self._im = tuple(parent._images(g))
        self._parent = parent
        if check and not parent._contains_images(self._im):
            raise ValueError("permutation %s not in %s" % (g, parent))

    @classmethod
    def _make(cls, im, parent=None):
        e = cls.__new__(cls)
        e._im = tuple(im)
        e._parent = parent
        return e

    def __reduce_ex__(self, protocol):
        # (protocols 0 and 1 cannot save __slots__ by themselves)
        return object.__reduce_ex__(self, max(protocol, 2))

    def parent(self):
        """The group the permutation belongs to.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').parent()
            Symmetric group of order 3! as a permutation group
        """
        if self._parent is None:
            self._parent = SymmetricGroup(len(self._im))
        return self._parent

    def _labels(self):
        return self._parent._labels if self._parent is not None else None

    def _on(self, positions):
        """Reindex the moved points, allowing the fixed points to differ."""
        im = list(range(len(positions)))
        for i, j in enumerate(self._im):
            if i != j:
                pos = positions[self._point(i)]
                im[pos] = positions[self._point(j)]
        return im

    def _common(self, other):
        if not isinstance(other, PermutationGroupElement):
            other = PermutationGroupElement(other)
        if self._labels() != other._labels():
            points = dict.fromkeys(g._point(i) for g in (self, other) for i in range(len(g._im)))
            positions = {x: i for i, x in enumerate(points)}
            return self._on(positions), other._on(positions)
        n = max(len(self._im), len(other._im))
        a = list(self._im) + list(range(len(self._im), n))
        b = list(other._im) + list(range(len(other._im), n))
        return a, b

    def __mul__(self, other):
        if not isinstance(other, PermutationGroupElement):
            if isinstance(other, list) and callable(getattr(other, "parent", None)):
                # (an empty vector would answer with itself)
                raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (self._parent, other.parent()))
            return NotImplemented
        left, right = self._parent, other._parent
        if left is right and left is not None:
            parent = left
        else:
            # A standalone element has the full symmetric group on its points.
            left = SymmetricGroup(len(self._im)) if left is None else left
            right = SymmetricGroup(len(other._im)) if right is None else right
            if left._labels != right._labels:
                if set(left.domain()) != set(right.domain()) and left == right:
                    # The product stays in the left one of two equal groups. As in
                    # Sage, a KeyError if the right factor moves another point.
                    b = left._images(other)
                    return left._elt(b[x] for x in self._im)
                domain = _joined_domain(left, right)
                if len(domain) == left._n and right.is_subgroup(left):
                    parent = left
                elif len(domain) == right._n and left.is_subgroup(right):
                    parent = right
                else:
                    parent = PermutationGroup(list(left.gens()) + list(right.gens()), domain=domain)
                a, b = parent._images(self), parent._images(other)
                return parent._elt(b[x] for x in a)
            parent = self._product_parent(left, right, max(left._n, right._n))
        a, b = self._common(other)
        return parent._elt([b[x] for x in a][:parent._n])

    @staticmethod
    def _product_parent(left, right, n):
        if isinstance(left, SymmetricGroup) and left._n == n:
            return left
        if isinstance(right, SymmetricGroup) and right._n == n and (left._n == n or n > 1):
            return right
        if right.is_subgroup(left):
            return left
        if left.is_subgroup(right):
            return right
        of_set = left._labels is not None or left._of_set or right._of_set
        domain = _joined_domain(left, right) if of_set else range(1, n + 1)
        return PermutationGroup(list(left.gens()) + list(right.gens()), domain=domain)

    def inverse(self):
        """The inverse permutation.

        EXAMPLES::

            sage: SymmetricGroup(5)('(1,2,3)(4,5)').inverse()
            (1,3,2)(4,5)
        """
        r = [0] * len(self._im)
        for x, y in enumerate(self._im):
            r[y] = x
        return PermutationGroupElement._make(r, self._parent)

    __invert__ = inverse

    def __pow__(self, k):
        """self^k for an integer k.

        EXAMPLES::

            sage: g = SymmetricGroup(4)('(1,2,3)'); g^2, g^-1, g^(10^30)
            ((1,3,2), (1,3,2), (1,2,3))
            sage: g^(1/2)
            Traceback (most recent call last):
            ...
            TypeError: unsupported operand parent(s) for ^: 'Symmetric group of order 4! as a permutation group' and 'Rational Field'
        """
        e = _exponent(k)
        if e is None:
            if not callable(getattr(k, "parent", None)):
                return NotImplemented
            from sage_all import parent
            raise TypeError("unsupported operand parent(s) for ^: '%s' and '%s'" % (parent(self), parent(k)))
        k = e
        base = self if k >= 0 else self.inverse()
        r = PermutationGroupElement._make(range(len(self._im)), self._parent)
        k = abs(k)
        while k:
            if k & 1:
                r = r * base
            base = base * base
            k >>= 1
        return r

    def __truediv__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return NotImplemented
        return self * other.inverse()

    def __call__(self, x):
        """The image of a point, or a list, tuple or text with its entries permuted.

        EXAMPLES::

            sage: g = SymmetricGroup(5)('(1,2,3)(4,5)')
            sage: [g(i) for i in range(1, 6)]
            [2, 3, 1, 5, 4]
            sage: g([5, 6, 7, 8, 9]), g('abcde'), g(1.0)
            ([6, 7, 5, 9, 8], 'bcaed', 2)
        """
        labels = self._labels()
        if labels is None and type(x) is int:
            p = x - 1 if 0 < x <= len(self._im) else None
        else:
            try:
                p = _found(x, len(self._im), None if labels is None else self._parent._positions)
            except TypeError:
                p = None  # (not hashable: a list)
        if p is not None:
            return self._point(self._im[p])
        if isinstance(x, int):
            return _Int(x) if type(x) is int else x
        if isinstance(x, str):
            _placed(self._parent)
            return "".join([x[j] for j in self._im]) + str(x[len(self._im):])
        kind = tuple if isinstance(x, tuple) else list
        if _is_list(x, kind) and not callable(getattr(x, "universe", None)):
            _placed(self._parent)
            return kind([x[j] for j in self._im]) + kind(x[len(self._im):])
        raise ValueError("must be in the domain or a list, tuple or string")

    def __eq__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return NotImplemented
        a, b = self._common(other)
        return a == b

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __lt__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return NotImplemented
        a, b = self._common(other)
        return a < b

    def __hash__(self):
        return hash(frozenset((self._point(i), self._point(j))
                              for i, j in enumerate(self._im) if i != j))

    def _point(self, i):
        return _Int(i + 1) if self._parent is None else self._parent._point(i)

    def cycle_tuples(self, singletons=False):
        """The cycles as tuples (singletons=True: also the fixed points).

        EXAMPLES::

            sage: g = SymmetricGroup(5)('(1,2,3)')
            sage: g.cycle_tuples(), g.cycle_tuples(singletons=True)
            ([(1, 2, 3)], [(1, 2, 3), (4,), (5,)])
        """
        n, seen, out = len(self._im), set(), []
        for s in range(n):
            if s in seen:
                continue
            c, x = [], s
            while x not in seen:
                seen.add(x)
                c.append(self._point(x))
                x = self._im[x]
            if len(c) > 1 or singletons:
                out.append(tuple(c))
        return out

    def cycle_string(self):
        """The cycle notation, as a string.

        EXAMPLES::

            sage: SymmetricGroup(5)('(1,2,3)(4,5)').cycle_string()
            '(1,2,3)(4,5)'
        """
        def label(v):
            return repr(v) if isinstance(v, str) else repr(v).replace(", ", ",")
        return "".join("(" + ",".join(label(v) for v in c) + ")" for c in self.cycle_tuples()) or "()"

    def __repr__(self):
        return self.cycle_string()

    __str__ = __repr__

    def _latex_(self):
        return self.cycle_string()

    def cycle_type(self, singletons=True, as_list=False):
        """The partition given by the cycle lengths (as_list=True: a list).

        EXAMPLES::

            sage: g = SymmetricGroup(6)('(1,2,3)(4,5)')
            sage: g.cycle_type(), g.cycle_type(singletons=False), g.cycle_type(as_list=True)
            ([3, 2, 1], [3, 2], [3, 2, 1])
        """
        t = sorted((len(c) for c in self.cycle_tuples(singletons=True)), reverse=True)
        if not singletons:
            t = [l for l in t if l > 1]
        if as_list:
            return [_Int(l) for l in t]
        from _sage_combinat import Partition
        return Partition(t)

    def order(self):
        """The order of the permutation.

        EXAMPLES::

            sage: SymmetricGroup(6)('(1,2,3)(4,5)').order()
            6
        """
        from math import gcd
        r = 1
        for c in self.cycle_tuples():
            r = r * len(c) // gcd(r, len(c))
        return _Int(r)

    def sign(self):
        """The sign: 1 for even, -1 for odd permutations.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: G('(1,2)').sign(), G('(1,2,3)').sign()
            (-1, 1)
        """
        return _Int(-1 if sum(len(c) - 1 for c in self.cycle_tuples()) % 2 else 1)

    def is_one(self):
        """Whether this is the identity.

        EXAMPLES::

            sage: G = SymmetricGroup(3)
            sage: G('(1,2)').is_one(), G.identity().is_one()
            (False, True)
        """
        return all(x == i for i, x in enumerate(self._im))

    def domain(self):
        """The images of 1, 2, ..., n, as a list.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').domain()
            [2, 3, 1, 4]
        """
        return [self._point(x) for x in self._im]

    def tuple(self):
        """The images of 1, 2, ..., n, as a tuple.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').tuple()
            (2, 3, 1, 4)
        """
        return tuple(self._point(x) for x in self._im)

    def dict(self):
        """The permutation as a dictionary {i: g(i)}.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').dict()
            {1: 2, 2: 1, 3: 3}
        """
        return {self._point(i): self._point(x) for i, x in enumerate(self._im)}

    def conjugate(self, h):
        """h^-1 g h.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: G('(1,2)').conjugate(G('(2,3)'))
            (1,3)
        """
        h = PermutationGroupElement(h)
        return h.inverse() * self * h


class _ElementTables:
    """The elements of a finite group as 0, 1, ..., for _isomorphic.

    Elements are products x*g with the generators, made by breadth first
    search; x -> x*g and x -> g^-1*x are lists.  A subclass has times(x, g),
    invert(g) and image(i) (element i as a factor for times).
    """

    def __init__(self, one, gens):
        self.gens = gens
        self.elements = [one]
        self.index = {one: 0}
        self.right = [[] for g in gens]
        self.word = [None]  # (the element before it, the generator)
        for i, x in enumerate(self.elements):
            for k, g in enumerate(gens):
                y = self.times(x, g)
                j = self.index.get(y)
                if j is None:
                    j = self.index[y] = len(self.elements)
                    self.elements.append(y)
                    self.word.append((i, k))
                self.right[k].append(j)
        self._classes()

    def _classes(self):
        """The kind of each element: its order and the size of its conjugacy class."""
        from math import gcd
        size, conjugate = len(self.elements), []
        for k, g in enumerate(self.gens):
            left = [self.index[self.invert(g)]]
            for i in range(1, size):
                j, m = self.word[i]
                left.append(self.right[m][left[j]])
            conjugate.append([self.right[k][i] for i in left])
        self.first, classes, where = [], [], [None] * size
        for i in range(size):
            if where[i] is None:
                where[i], found = len(classes), [i]
                for y in found:
                    for c in conjugate:
                        if where[c[y]] is None:
                            where[c[y]] = len(classes)
                            found.append(c[y])
                self.first.append(i)
                classes.append(len(found))
        # (the powers of an element x give the orders of their classes too)
        orders = [1] + [None] * (len(classes) - 1)
        for k, i in enumerate(self.first):
            if orders[k] is None:
                x, powers = self.image(i), [0]
                y = self.times(self.elements[0], x)
                while y != self.elements[0]:
                    powers.append(self.index[y])
                    y = self.times(y, x)
                for e, j in enumerate(powers):
                    orders[where[j]] = len(powers) // gcd(len(powers), e)
        self.kind = [(orders[k], classes[k]) for k in where]


class _PermutationTables(_ElementTables):
    """An element is known by the images of a base, so only the generators grow with the degree."""

    def __init__(self, G, gens):
        from _sage_permgroup_more import _base_points
        self.base = [b for b in _base_points(G)]
        super().__init__(tuple(self.base), gens)

    def times(self, x, g):
        return tuple([g[v] for v in x])

    def invert(self, g):
        back = [0] * len(g)
        for v, w in enumerate(g):
            back[w] = v
        return tuple([back[b] for b in self.base])

    short = None

    def _short_words(self):
        """Each element as a word in g, g^2, g^4, ...: few factors, also where a generator has a large order."""
        factors = []
        for g, r in zip(self.gens, self.right):
            power, least, j = 1, 1, r[0]
            while j:
                least, j = least + 1, r[j]
            while power < least:
                factors.append((g, r))
                g, r, power = tuple([g[v] for v in g]), [r[j] for j in r], 2 * power
        self.short, todo = {0: None}, [0]
        for i in todo:
            for g, r in factors:
                if r[i] not in self.short:
                    self.short[r[i]] = i, g
                    todo.append(r[i])

    def image(self, i):
        if self.short is None:
            self._short_words()
        word = []
        while i:
            i, g = self.short[i]
            word.append(g)
        x = range(len(self.gens[0]))
        for g in reversed(word):
            x = [g[v] for v in x]
        return x


def _isomorphic(A, B, abelian):
    """Whether two groups of the same order are isomorphic, from their tables.

    An isomorphism is searched for from A's generators: images of the same
    kinds, extended to all of A and checked to be a bijective homomorphism.
    An exhausted search proves that there is none.
    """
    n, gens = len(A.elements), A.gens
    if sorted(A.kind) != sorted(B.kind):
        return False
    # (finite abelian groups with as many elements of each order are isomorphic)
    if abelian or not gens:
        return True
    # Followed by an inner automorphism of B an isomorphism is one still, so for the
    # first generator one image of each conjugacy class is enough: the one with the
    # most images goes first.
    count = {}
    for k in B.kind:
        count[k] = count.get(k, 0) + 1
    at = [r[0] for r in A.right]
    turn = sorted(range(len(gens)), key=lambda k: count[A.kind[at[k]]])
    turn = turn[-1:] + turn[:-1]
    images = {}

    def extends(ims):
        """The order of the group the first generators generate, if ims extend to an
        injective homomorphism of it; else 0."""
        # (most images fail after a few elements: nothing here is as long as the group)
        m, used, todo = {0: 0}, {0}, [0]
        steps = [(A.right[k], images[h]) for k, h in zip(turn, ims)]
        for x in todo:
            z = B.elements[m[x]]
            for r, h in steps:
                y, w = r[x], B.index[B.times(z, h)]
                if y not in m:
                    if w in used:
                        return 0
                    m[y] = w
                    used.add(w)
                    todo.append(y)
                elif m[y] != w:
                    return 0
        return len(todo)

    def left(T, i):
        """x -> i*x, as a list."""
        out = [i]
        for j, k in T.word[1:]:
            out.append(T.right[k][out[j]])
        return out

    def fits(g, h, lefts):
        # (with a -> b already, the products a^e*g keep their kinds)
        for l, r in lefts:
            x, y = l[g], r[h]
            while A.kind[x] == B.kind[y] and x != g:
                x, y = l[x], r[y]
            if x != g or y != h:
                return False
        return True

    def search(ims, lefts):
        k = len(ims)
        g = at[turn[k]]
        for h in range(n) if k else B.first:
            if B.kind[h] != A.kind[g] or not fits(g, h, lefts):
                continue
            if h not in images:
                images[h] = B.image(h)
            # (wrong images are found here, before the next generator's are tried)
            size = extends(ims + [h])
            if size == n or size and search(ims + [h], lefts + [(left(A, g), left(B, h))]):
                return True
            if h not in ims:
                del images[h]
        return False

    return search([], [])


def _partitions(n):
    # Descending lexicographic order on descending partitions.
    if n == 0:
        yield ()
        return
    a = [n]
    while True:
        yield tuple(a)
        rem = 1
        while a and a[-1] == 1:
            a.pop()
            rem += 1
        if not a:
            return
        a[-1] -= 1
        q, r = divmod(rem, a[-1])
        a.extend([a[-1]] * q)
        if r:
            a.append(r)


def _admit_partitions(n, table, degree=None):
    if degree is None:
        degree = n
    # Count partitions first. Stop as soon as even the partial count
    # for parts of size at most m exceeds the session's budget.
    _admit("Partition counts", (n+1)*40)
    counts = [1] + [0]*n
    for m in range(1, n+1):
        for j in range(m, n+1):
            counts[j] += counts[j-m]
        if table:
            _admit("Character table", counts[n]**2*256)
        else:
            _admit("Symmetric group classes", counts[n]*(256+40*degree))


def _symmetric_types(n, degree=None):
    """Cycle types with their multiplicities in S_n."""
    from math import factorial
    _admit_partitions(n, False, degree)
    order = factorial(n)
    for t in _partitions(n):
        size, seen = order, {}
        for k in t:
            seen[k] = seen.get(k, 0) + 1
            size //= k * seen[k]
        yield t, size


def _pair_type(t):
    """Cycle lengths on unordered pairs, including antipodal pairs."""
    from math import gcd
    lengths = []
    for i, k in enumerate(t):
        lengths.extend([k] * ((k - 1) // 2))
        if k % 2 == 0:
            lengths.append(k // 2)
        for j in t[:i]:
            d = gcd(j, k)
            lengths.extend([j*k // d] * d)
    return tuple(sorted(lengths, reverse=True))


class _CycleIndex:
    """The mean of power-sum monomials over the group."""

    def __init__(self, counts):
        self._counts = counts
        self._order = sum(counts.values())

    def __eq__(self, other):
        if not isinstance(other, _CycleIndex):
            return NotImplemented
        return (self._counts.keys() == other._counts.keys()
                and all(c * other._order == other._counts[t] * self._order
                        for t, c in self._counts.items()))

    def __iter__(self):
        from sage_all import QQ, Partition
        for t, count in sorted(self._counts.items()):
            yield Partition(t), QQ(count) / self._order

    def __repr__(self):
        return " + ".join(("" if c == 1 else str(c) + "*") + "p" + str(t) for t, c in self)

    def expand(self, n, alphabet="x"):
        from sage_all import PolynomialRing, QQ
        from _sage_groups import _admit
        from math import comb
        n = operator.index(n)
        if n < 0:
            raise ValueError("the number of variables must be nonnegative")
        degree = sum(next(iter(self._counts)))
        if not n:
            return _Int(degree == 0)
        _admit("cycle_index expansion", comb(degree+n-1, n-1) * (160 + n*32))
        # The alphabet supplies names only, never the coefficient ring.
        if not isinstance(alphabet, str):
            if len(alphabet) != n:
                raise ValueError("incorrect number of variables")
            alphabet = [str(x) for x in alphabet]
        variables = PolynomialRing(QQ, n, alphabet).gens()
        # Cache the power sums. Every cycle of length k is monochromatic.
        lengths = {k for t in self._counts for k in t}
        powers = {k: sum(x**k for x in variables) for k in lengths}
        total = 0
        for t, count in self._counts.items():
            term = count
            for k in t:
                term *= powers[k]
            total += term
        return total * (QQ(1) / self._order)


class _PermutationDomain(list):
    """Keep generic domains list-compatible and distinguish them from image lists."""


def _joined_domain(left, right):
    """The points of the left group, then the others of the right one."""
    points = _PermutationDomain(dict.fromkeys(list(left.domain()) + list(right.domain())))
    if left._of_set or right._of_set:
        points._of_set = True
    return points


class PermutationGroup:
    """The group generated by permutations of 1..n (Sage's PermutationGroup).

    EXAMPLES::

        sage: G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)']); G
        Permutation Group with generators [(1,2,3)(4,5), (1,4)]
        sage: G.order(), G.is_transitive()
        (120, True)
        sage: PermutationGroup([[(1,2),(3,4)], [(1,3)]]).order()
        8
    """

    # (whether gens() are the caller's own: see _bare in _sage_permgroup_more)
    _given = True
    _of_set = False  # (whether the points are a _SetPoints)
    _labels = None  # (the points, when they are not 1..n; pickles made before labels have none)

    def __new__(cls, *args, **keywords):
        return object.__new__(_Generated if cls is PermutationGroup else cls)

    def __init__(self, gens=None, *more, gap_group=None, domain=None, canonicalize=True, category=None, action=None,
                 names=None):
        """The group generated by gens, a list or tuple of permutations.

        Each generator is written as for PermutationGroupElement. domain gives
        the points in their order; without it the integers from 1 (or the least
        point) to the greatest are taken, or else the points that occur, in
        their natural order, or in the order of their printed forms when they
        can't be compared. canonicalize sorts the generators and drops repeated
        ones. gap_group: a text like 'Group((1,2),(3,4)(5,6))', instead of gens;
        its numbers are places in the domain.

        EXAMPLES::

            sage: PermutationGroup([(1,2,3),(3,4),(1,2)])
            Permutation Group with generators [(3,4), (1,2), (1,2,3)]
            sage: PermutationGroup([(1,2,3),(3,4),(1,2)], canonicalize=False)
            Permutation Group with generators [(1,2,3), (3,4), (1,2)]
            sage: PermutationGroup([('b','a')])
            Permutation Group with generators [('a','b')]
            sage: PermutationGroup([['b','c','a']], domain=['a','c','b'])
            Permutation Group with generators [('a','b')]
            sage: PermutationGroup([[1,2],[3,4]])
            Traceback (most recent call last):
            ...
            ValueError: the permutation has length 2 but its maximal element is 4. Some element may be repeated, or an element is missing, but there is something wrong with its length.
            sage: PermutationGroup('(1,2)')
            Traceback (most recent call last):
            ...
            TypeError: gens must be a tuple, list, or GapElement
        """
        if more:
            raise ValueError("please use keywords gap_group=, domain=, canonicalize=, category= in the input")
        if gens is None and gap_group is not None and not isinstance(gap_group, str):
            raise AttributeError("gap_group must be a text like 'Group((1,2),(3,4))'")
        if action is not None:
            if domain is None:
                raise ValueError("you must specify the domain for an action")
            raise TypeError("a group can't be given by action= here: write its generators")
        if gens is None and gap_group is None:
            raise ValueError("you must specify gens or gap_group")
        if gens is not None and not (_is_list(gens, tuple) or _is_list(gens, list)):
            raise TypeError("gens must be a tuple, list, or GapElement")
        if category is not None and "finite enumerated permutation groups" not in str(category):
            if "ategory of" not in str(category):
                raise AssertionError("category must be a category, not %r" % (category,))
            raise ValueError("Subcategory of `Category of finite enumerated permutation groups` required; got `%s`" % (category,))
        self._cache = {}
        if gens is None:
            try:
                forms = _group_text(gap_group)
            except ValueError as e:
                from sage_all import GAPError
                raise GAPError(str(e)) from None
            ims = self._from_places(forms, domain)
            canonicalize = False
        else:
            if domain is None:
                gens, domain = self._forms(gens)
            combinat = _sys.modules.get("_sage_combinat")
            if combinat is not None and isinstance(domain, combinat.Subsets):
                from _sage_enumerated import _admit_list
                _admit_list(int(domain.cardinality()), domain._k or domain._n)
            self._take_domain(domain, len(gens))
            ims = [self._images(g) for g in gens]
        self._gens = [tuple(im) for im in ims]
        # Compare images in domain order, regardless of the input notation.
        # Named groups and subgroups explicitly keep their generator sequence.
        if canonicalize:
            self._gens = _sorted_generators(self._gens)

    def _first_ngens(self, k):
        """The first k generators, for the notation G.<a,b> = PermutationGroup([(1,2), (1,2,3)]).

        The names are for the variables only: names= changes nothing in the group, as in Sage.
        """
        return tuple(self.gens())[:k]

    def _take_domain(self, domain, m):
        """Set the points for a group with m generators."""
        points = _given_domain(domain)
        n = len(points)
        _admit_images(n, m or 1)
        self._n, self._labels, self._of_set = n, None, type(points) is _SetPoints
        if not _is_standard(points):
            self._set_domain(points)

    @staticmethod
    def _forms(gens):
        """Generators without a given domain: each as a list of cycles or as
        a _Moved, and the domain for all of them."""
        forms, points = [], []
        for g in gens:
            if isinstance(g, PermutationGroupElement):
                # (the points moved, not those of the ambient group)
                pairs = _Moved((g._point(i), g._point(j)) for i, j in enumerate(g._im) if i != j)
                forms.append(pairs)
                points.extend(pairs)
                continue
            if isinstance(g, str):
                # (the number 1 alone, or numbers with commas between them, '2,1': a list of images, as in Sage)
                if g.strip() == "1" or _IMAGES.fullmatch(g):
                    form = None, [int(x) for x in g.split(",") if x.strip()]
                else:
                    form = _text_cycles(g, commas=True), None
            else:
                form = (None, list(g)) if _is_combinatorial_permutation(g) else _split(g)
            if form is None:
                if g or not hasattr(g, "__iter__"):
                    raise _unreadable(g)
                form = [], None
            cycles, images = form
            if cycles is not None:
                cycles = [_cycle(c) for c in cycles]
            if cycles is None:
                if images:
                    images = _generator_images(images)
                # (by names: the domain may have another order)
                forms.append(_Moved(enumerate(images, 1)))
                points.extend(range(1, len(images) + 1))
            else:
                forms.append(cycles)
                for c in cycles:
                    points.extend(c)
        return forms, _collected_domain(points)

    def _from_places(self, permutations, domain):
        """Images of cycles of places 1, 2, ... in the domain; cycles wholly outside of it are passed over."""
        if domain is None:
            domain = _collected_domain([x for g in permutations for c in g for x in c])
        self._take_domain(domain, len(permutations))
        if any(permutations):
            _placed(self)
        return [_cycle_images([c for c in g if min(c) <= self._n], self._n) for g in permutations]

    # rewritten from public sources: Holt, Eick and O'Brien, ch. 4, Macdonald, I.7, Sage 10.10 printed answers.
    def _natural_action(self):
        if isinstance(self, SymmetricGroup) or self._n < 2:
            return "symmetric"
        if isinstance(self, AlternatingGroup):
            return "alternating"
        if "natural" not in self._cache:
            order = int(self.order())
            full = 1
            for i in range(2, self._n + 1):
                full *= i
                if full > 2 * order:
                    break
            kind = None
            if order == full:
                kind = "symmetric"
            elif full == 2 * order and all(_even(g) for g in self._gens):
                kind = "alternating"
            self._cache["natural"] = kind
        return self._cache["natural"]

    def _classes(self):
        if "classes" in self._cache:
            return self._cache["classes"]
        if not isinstance(self, (SymmetricGroup, AlternatingGroup)):
            # The same stabilizer chain gives both the classes and the order.
            reply = self._q("classes", "order")
            data = reply["classes"]
            self._cache["order"] = reply["order"]
            _admit_images(self._n, len(data))
            classes = [(self._elt(g), _Int(size)) for g, size in data]
            order = self.order()
        else:
            from math import factorial
            n = self._n
            alt = isinstance(self, AlternatingGroup) and n >= 2
            order = factorial(n) // (2 if alt else 1)
            classes, types = [], {}
            for parts, size in reversed(list(_symmetric_types(n))):
                if alt and (n - len(parts)) % 2:
                    continue
                # A rotation of an even cycle, or the exchange of two
                # equal odd cycles, is an odd centralizing permutation.
                split = alt and all(i % 2 for i in parts) and len(set(parts)) == len(parts)
                types[parts] = (len(classes), split)
                g = _SymmetricClass(self, parts).representative()
                if split:
                    size //= 2
                classes.append((g, _Int(size)))
                if split:
                    im = list(g._im)
                    im[-1], im[-2] = im[-2], im[-1]
                    im = [2*n-3-j if j >= n-2 else j for j in im]
                    classes.append((self._elt(im), _Int(size)))
            self._cache["class_types"] = types
        if sum(size for _, size in classes) != order:
            raise ArithmeticError("Conjugacy class sizes do not sum to the group order")
        self._cache["classes"] = classes
        return classes

    def _class_index(self, g):
        x = self(g)
        classes = self._classes()
        if "class_types" in self._cache:
            cycles = sorted(x.cycle_tuples(singletons=True), key=len, reverse=True)
            info = self._cache["class_types"].get(tuple(map(len, cycles)))
            if info is None:
                raise ValueError("permutation %s not in %s" % (x, self))
            index, split = info
            if split:
                # In a split class, every map matching the consecutive
                # cycles to these cycles has the same sign.
                match = [self._position(i) for cycle in cycles for i in cycle]
                index += int(not _even(match))
            return index
        if "class_reps" not in self._cache:
            self._cache["class_reps"] = {r._im: i for i, (r, _) in enumerate(classes)}
        index = self._cache["class_reps"].get(x._im)
        return index if index is not None else int(self._q("class_index", g=list(x._im)))

    def conjugacy_classes_representatives(self):
        return [g for g, _ in self._classes()]

    def conjugacy_classes(self):
        return [_ConjugacyClass(self, g, size) for g, size in self._classes()]

    def conjugacy_class(self, g):
        if isinstance(self, SymmetricGroup):
            from _sage_combinat import Partitions
            if isinstance(g, (PermutationGroupElement, PermutationGroup)):
                parent = g.parent() if isinstance(g, PermutationGroupElement) else g
                if isinstance(g, PermutationGroupElement) and isinstance(parent, SymmetricGroup) and self == parent:
                    return _SymmetricClass(self, g.cycle_type(), g)
                name = "SymmetricGroupElement" if isinstance(parent, SymmetricGroup) else "PermutationGroupElement"
                raise TypeError("unsupported operand type(s) for +: 'int' and 'sage.groups.perm_gps.permgroup_element.%s'" % name)
            parts = list(g)
            total = sum(parts)
            partitions = Partitions(self._n)
            if total == self._n:
                try:
                    return _SymmetricClass(self, partitions(parts))
                except ValueError:
                    pass
            raise ValueError("%s is not an element of %s" % (g, partitions))
        if _is_combinatorial_permutation(g):
            from sage_all import GAPError
            raise GAPError("a conjugacy orbit requires a permutation group element")
        if not isinstance(g, PermutationGroupElement):
            raise TypeError("the group %s cannot be defined as a GAP group" % self)
        return _ConjugacyClass(self, g, None)

    # rewritten from public sources: Sage 10.10 printed answers.
    def _stabilizer_subgroup(self, generators):
        # Catalogue presentations can use the opposite cycle orientation.
        if isinstance(self, TransitiveGroup):
            generators = [min(g, g.inverse(), key=lambda x: x._im) for g in generators]
        return _Subgroup(self, generators)

    def center(self):
        """The subgroup commuting with every generator."""
        from math import factorial
        if self.is_abelian():
            # Remove redundant generators even when a later generator
            # generates a larger cyclic subgroup containing an earlier one.
            generators = sorted(set(self._gens))
            for i in reversed(range(len(generators))):
                if self._sub(generators[:i] + generators[i+1:])._contains_images(generators[i]):
                    generators.pop(i)
            return self._stabilizer_subgroup([self._elt(g) for g in generators])
        if self._natural_action() or getattr(self, "_simple", False) or self.order() == factorial(self._n):
            return _Subgroup(self, [])
        return self.centralizer(self)

    def _stabilizing(self, other, name):
        if isinstance(other, PermutationGroupElement):
            generators, degree, labels = [other._im], len(other._im), other._labels()
        elif isinstance(other, PermutationGroup):
            generators, degree, labels = other._gens, other._n, other._labels
        else:
            from sage_all import GAPError
            raise GAPError("Error, no method found! Error, no 1st choice method found for `%sOp' on 2 arguments" % name.capitalize())
        n = max(self._n, degree)
        places = None
        if labels is not self._labels:
            # Keep the ambient domain first. Both actions fix every extra point.
            _admit_images(degree)
            table = self._positions if self._labels is not None else None
            twins = _twins(self._labels + labels) if table is not None and labels is not None else {}
            places, n = [], self._n
            for i in range(degree):
                point = i + 1 if labels is None else labels[i]
                j = _found(point if not twins or point in table else twins.get(point, point), self._n, table)
                if j is None:
                    j = n
                    n += 1
                places.append(j)
            if len(set(places)) != degree:
                raise ValueError("distinct points coincide in the common domain")
        _admit_images(n, len(self._gens) + len(generators) + 2)

        def pad(gens, positions=None):
            if positions is None:
                return [list(g) + list(range(len(g), n)) for g in gens] or [list(range(n))]
            out = []
            for g in gens:
                im = list(range(n))
                for i, j in enumerate(g):
                    im[positions[i]] = positions[j]
                out.append(im)
            return out or [list(range(n))]

        result = _call("perm_group", n=n, gens=pad(self._gens), sub=pad(generators, places), what=[name])[name]
        return self._stabilizer_subgroup([self._elt(g[:self._n]) for g in result])

    def centralizer(self, other):
        return self._stabilizing(other, "centralizer")

    def normalizer(self, other):
        return self._stabilizing(other, "normalizer")

    def _character_data(self):
        from _sage_characters import character_data
        if "characters" not in self._cache:
            self._cache["characters"] = character_data(self)
        return self._cache["characters"]

    def character_table(self):
        from sage_all import matrix
        field, rows = self._character_data()
        return matrix(field, [list(row) for row in rows])

    def irreducible_characters(self):
        characters = [self.character(row) for row in self._character_data()[1]]
        for f in characters:
            f._known_irreducible = True
        return characters

    def character(self, values):
        from _sage_characters import ClassFunction
        return ClassFunction(self, values)

    def trivial_character(self):
        return self.character([1] * len(self._classes()))

    def _set_domain(self, dom):
        self._positions = _domain_table(dom)
        self._labels = tuple(dom)
        self._of_set = type(dom) is _SetPoints

    def _images(self, g):
        """The images of g as positions in the domain, a list; whether g lies in the group isn't asked."""
        n, table = self._n, self._positions if self._labels is not None else None
        if isinstance(g, PermutationGroupElement):
            labels = g._labels()
            if labels is self._labels or labels == self._labels:
                im = g._im
                if len(im) == n:
                    return list(im)
                if len(im) < n:
                    return list(im) + list(range(len(im), n))
            return _pair_images([(g._point(i), g._point(j)) for i, j in enumerate(g._im) if i != j], n, table, labels is not None)
        if isinstance(g, str):
            if table is None:
                cycles = _number_cycles(g)
            elif "/" in g:
                cycles = _text_cycles(g, group=True, ratio=_table_ratio(table, _ratio))
            else:
                cycles = _text_cycles(g, group=True)
            return _cycle_images(cycles, n, table, text=True)
        if type(g) is _Moved:
            return _pair_images(g.items(), n, table)
        if not g:
            return list(range(n))
        form = (None, list(g)) if _is_combinatorial_permutation(g) else _split(g)
        if form is None:
            raise ValueError(_BAD_DATA)
        cycles, images = form
        if cycles is None and len(images):
            _placed(self)
        return _list_images(images, n, table) if cycles is None else _cycle_images(cycles, n, table)

    def _position(self, point, text="%r does not belong to the domain"):
        hash(point)  # (a list is a TypeError, as in Sage)
        p = _found(point, self._n, None if self._labels is None else self._positions)
        if p is None:
            raise ValueError(text % (point,))
        return p

    def _point(self, i):
        return _Int(i + 1) if self._labels is None else self._labels[i]

    def _symmetric_pairs(self):
        # Recover the action on vertices by intersecting images of incident
        # edges. Check each generator and the order before using S_n counts.
        from _sage_combinat import Set_object_enumerated
        from math import factorial
        if not self._labels or not all(isinstance(e, Set_object_enumerated) and len(e) == 2 for e in self._labels):
            return None
        edges = [frozenset(e) for e in self._labels]
        vertices = set().union(*edges)
        n = len(vertices)
        if n < 3 or n*(n-1)//2 != len(edges):
            return None
        gens = []
        for g in self._gens:
            stars = {}
            for e, j in zip(edges, g):
                for v in e:
                    stars[v] = stars.get(v, edges[j]) & edges[j]
            if any(len(s) != 1 for s in stars.values()):
                return None
            images = [next(iter(stars[v])) for v in vertices]
            if set(images) != vertices:
                return None
            gens.append(images)
        # (by positions: a list that begins with a tuple would be read as cycles)
        pos = {v: i for i, v in enumerate(vertices)}
        gens = [PermutationGroupElement._make(pos[v] for v in images) for images in gens]
        if PermutationGroup(gens, domain=range(1, n + 1)).order() == factorial(n):
            return n
        return None

    def cycle_index(self):
        """Return the cycle index on the group's domain in the power-sum basis."""
        from _sage_groups import _admit
        if isinstance(self, SymmetricGroup):
            return _CycleIndex(dict(_symmetric_types(self._n)))
        n = self._symmetric_pairs()
        if n is not None:
            counts = {}
            for t, size in _symmetric_types(n, self._n):
                u = _pair_type(t)
                counts[u] = counts.get(u, 0) + size
            return _CycleIndex(counts)
        order = int(self.order())
        _admit("cycle_index enumeration", order * (64 + 8*self._n))
        counts = self.cycle_type_counts(limit=order, samples=0)
        if isinstance(counts, CycleTypeSample):
            raise NotImplementedError("cycle_index requires exact cycle counts")
        return _CycleIndex(counts)

    def group_id(self):
        """Small Groups catalogue identifier for recognized symmetric groups."""
        # Small Groups indices by degree, identified by full order on the domain.
        from math import factorial
        indices = (1, 1, 1, 1, 12, 34, 763)
        if self._n < len(indices) and self.order() == factorial(self._n):
            return [self.order(), _Int(indices[self._n])]
        raise NotImplementedError("group_id for this permutation group")

    # --- the engine
    def _q(self, *what, **args):
        r = _call("perm_group", n=self._n, gens=[list(g) for g in self._gens], what=list(what), **args)
        return r if len(what) > 1 else r[what[0]]

    def _cached(self, key, *what, **args):
        if key not in self._cache:
            self._cache[key] = self._q(*what, **args)
        return self._cache[key]

    def _elt(self, im):
        return PermutationGroupElement._make(im, self)

    def _sub(self, gens):
        H = PermutationGroup([self._elt(g) for g in gens], domain=self.domain(), canonicalize=False)
        H._given = False
        return H

    def _contains_images(self, im):
        if all(x == i for i, x in enumerate(im)):
            return True
        return self._q("contains", g=list(im))

    # --- basics
    def __repr__(self):
        return "Permutation Group with generators [%s]" % ", ".join(str(g) for g in self.gens())

    def _latex_(self):
        return "\\langle " + ", ".join(g._latex_() for g in self.gens()) + " \\rangle"

    def degree(self):
        """The degree n (the group acts on 1..n).

        EXAMPLES::

            sage: PermutationGroup(['(1,2,3)(4,5)']).degree()
            5
        """
        return _Int(self._n)

    def domain(self):
        """The points the group acts on.

        EXAMPLES::

            sage: PermutationGroup(['(1,2,3)']).domain()
            [1, 2, 3]
        """
        points = _PermutationDomain(self._labels if self._labels is not None else (_Int(i) for i in range(1, self._n + 1)))
        if self._of_set:
            points._of_set = True  # (for the groups made on it)
        return points

    def gens(self):
        """The generators.

        EXAMPLES::

            sage: DihedralGroup(4).gens()
            ((1,2,3,4), (1,4)(2,3))
        """
        return tuple(self._elt(g) for g in self._gens) or (self.identity(),)

    def gen(self, i=None):
        """The i-th generator.

        EXAMPLES::

            sage: DihedralGroup(4).gen(1)
            (1,4)(2,3)
        """
        gens = self.gens()
        if i is None:
            if len(gens) != 1:
                raise ValueError("you must specify which generator you want")
            return gens[0]
        return gens[i]

    def ngens(self):
        """The number of generators.

        EXAMPLES::

            sage: DihedralGroup(4).ngens()
            2
        """
        return _Int(len(self.gens()))

    def identity(self):
        """The identity element.

        EXAMPLES::

            sage: SymmetricGroup(3).identity(), SymmetricGroup(3).one()
            ((), ())
        """
        return self._elt(range(self._n))

    one = identity

    def an_element(self):
        """The product of the generators, in their order.

        EXAMPLES::

            sage: PermutationGroup([(1,2,3),(3,4)]).an_element()
            (1,2,3,4)
        """
        result = self.identity()
        for g in self.gens():
            result *= g
        return result

    def __call__(self, x=None, check=True):
        """The permutation written as x, as an element of this group.

        EXAMPLES::

            sage: G = SymmetricGroup(3)
            sage: G('(1,2)'), G([(1,2,3)]), G([2, 3, 1])
            ((1,2), (1,2,3), (1,2,3))
            sage: G(), G(1), G(SymmetricGroup(6)([2, 1]))
            ((), (), (1,2))
            sage: AlternatingGroup(4)((1,2))
            Traceback (most recent call last):
            ...
            ValueError: permutation (1, 2) not in Alternating group of order 4!/2 as a permutation group
            sage: AlternatingGroup(4)((1,2), check=False)
            (1,2)
        """
        if isinstance(x, PermutationGroupElement):
            source = x._parent
            if source is self:
                return x
            if check and source is not None and source._labels is not None and "orbit_base" not in source._cache:
                # Coercing a generator from another labelled group establishes the
                # source's stabilizer chain at its first moved point.
                source._cache["orbit_base"] = (source._first_moved(), True)
        elif _means_one(x):
            return self.identity()
        return PermutationGroupElement(x, self, check=check)

    def order(self):
        """The order (Schreier-Sims).

        EXAMPLES::

            sage: SymmetricGroup(10).order(), MathieuGroup(24).order()
            (3628800, 244823040)
        """
        return _Int(int(self._cached("order", "order")))

    cardinality = order

    def algebra(self, base_ring):
        """The group algebra over base_ring.

        EXAMPLES::

            sage: SymmetricGroup(3).algebra(QQ).dimension()
            6
        """
        from _sage_group_algebra import GroupAlgebra
        return GroupAlgebra(self, base_ring)

    def cayley_graph(self, side="right", simple=False, elements=None, generators=None, connecting_set=None):
        """The Cayley graph: a DiGraph on the elements, with an edge from g to
        g*s for each generator s (side='left': to s*g), labelled by s's label.
        generators (or connecting_set) is a list, its generators their own
        labels, or a dict {label: generator}. Without them, as Sage: a
        symmetric group's transpositions of neighbours in the domain, labelled
        by the first of the two points, and a
        group made from generators its gens(), labelled 0, 1, ...; other
        named groups need generators given. simple=True drops the loops and
        the labels; without it, the identity as a generator is Sage's error
        (a loop). A generator given twice gives one edge, with its last
        label. elements= gives the graph's vertices, and only the edges
        between them. side='twosided' has the edges of both sides, labelled
        (label, side). Graphs of more than 10000 elements are refused.

        EXAMPLES::

            sage: S = SymmetricGroup(4); C = S.cayley_graph(); C.order(), C.size()
            (24, 72)
            sage: sorted((str(v), l) for u, v, l in C.edges(sort=False) if u == S.identity())
            [('(1,2)', 1), ('(2,3)', 2), ('(3,4)', 3)]
            sage: SymmetricGroup(2).cayley_graph().size()
            2
            sage: P = PermutationGroup(['(1,2)', '(1,2,3,4)']); sorted(set(l for _, _, l in P.cayley_graph().edges(sort=False)))
            [0, 1]
            sage: G = SymmetricGroup(3); a, b = G('(1,2)'), G('(1,2,3)')
            sage: [(str(v), str(l)) for u, v, l in G.cayley_graph(generators={a: b}).edges(sort=False) if u == G.identity()]
            [('(1,2,3)', '(1,2)')]
            sage: G.cayley_graph(generators={'swap': a, 'turn': b}).size()
            12
            sage: CyclicPermutationGroup(3).cayley_graph(generators=[()], simple=True).size()
            0
            sage: CyclicPermutationGroup(3).cayley_graph(generators=[()])
            Traceback (most recent call last):
            ...
            ValueError: cannot add edge from () to () in graph without loops
            sage: G.cayley_graph(side='twosided').size(), G.cayley_graph(elements=[G.one(), a]).edges(sort=False)
            (16, [((), (1,2), 1), ((1,2), (), 1)])
        """
        from _sage_graph import DiGraph
        import itertools
        if side not in ("right", "left", "twosided"):
            raise ValueError("side must be 'right', 'left' or 'twosided', not %r" % (side,))
        if generators is not None and connecting_set is not None:
            raise ValueError("give generators or connecting_set, not both")
        given = generators if generators is not None else connecting_set
        if elements is None and self.order() > 10000:
            raise NotImplementedError("the Cayley graph of a group of more than 10000 elements is not supported in Sagebrush")

        def bounded(xs):
            out = list(itertools.islice(iter(xs), 10001))
            if len(out) > 10000:
                raise NotImplementedError("a Cayley graph with more than 10000 generators or elements is not supported in Sagebrush")
            return out
        # (label, generator) pairs: Sage's defaults, a mapping, or a list
        if given is None:
            if isinstance(self, SymmetricGroup):
                d = list(self.domain())
                pairs = [(d[i] if self._labels else i + 1, self([(d[i], d[i + 1])])) for i in range(len(d) - 1)]
            elif type(self) in (_Generated, _Subgroup):
                pairs = [(i, g) for i, g in enumerate(bounded(self.gens()))]
            else:
                raise NotImplementedError("the default generators of %s's Cayley graph are not Sage's in Sagebrush: give generators=" % type(self).__name__)
        elif isinstance(given, dict):
            pairs = [(k, self(v)) for k, v in bounded(given.items())]
        else:
            pairs = [(self(s), self(s)) for s in bounded(given)]
        sides = ("right", "left") if side == "twosided" else (side,)
        if elements is not None:
            elts = list(dict.fromkeys(bounded(elements)))
            if not all(isinstance(g, PermutationGroupElement) for g in elts):
                raise TypeError("elements must be a list of permutations")
        if len(pairs) * len(sides) * (self.order() if elements is None else len(elts)) > 200000:
            raise NotImplementedError("a Cayley graph of more than 200000 edges is not supported in Sagebrush")
        G = DiGraph()
        if elements is None:
            # A graph needs the element set, independently of list ordering.
            elts = [self._elt(g) for g in self._q("elements", limit=int(self.order()))]
        if elements is not None or side == "twosided":
            # (of two edges between the same elements, Sage keeps the later
            # generator's, and the right one of the same generator)
            vertices, edges = set(elts), {}
            for g in elts:
                G.add_vertex(g)
                for label, s in reversed(pairs):
                    for hand in sides:
                        h = g * s if hand == "right" else s * g
                        if h not in vertices or (g, h) in edges or simple and h == g:
                            continue
                        if h == g:
                            raise ValueError("cannot add edge from %s to %s in graph without loops" % (g, h))
                        edges[g, h] = None if simple else (label, hand) if side == "twosided" else label
            for (g, h), label in edges.items():
                if simple:
                    G.add_edge(g, h)
                else:
                    G.add_edge(g, h, label)
            return G
        for g in elts:
            G.add_vertex(g)
        for g in elts:
            for label, s in pairs:
                h = g * s if side == "right" else s * g
                if simple:
                    if h != g:
                        G.add_edge(g, h)
                elif h == g:
                    raise ValueError("cannot add edge from %s to %s in graph without loops" % (g, h))
                else:
                    G.add_edge(g, h, label)
        return G

    def __contains__(self, g):
        """Whether g, written in any way that G(g) reads, is an element.

        EXAMPLES::

            sage: C = PermutationGroup([(1,2,3)])
            sage: '(1,2,3)' in C, [2,3,1] in C, None in C, (1,2) in C, SymmetricGroup(5)((4,5)) in C
            (True, True, True, False, False)
        """
        if isinstance(g, PermutationGroupElement) and g._parent is self:
            # (check=False makes elements outside of the group)
            return self._contains_images(g._im)
        try:
            if not isinstance(g, PermutationGroupElement) and _means_one(g):
                return True
            im = self._images(g)
        except (TypeError, ValueError, KeyError, AssertionError, NameError, AttributeError, ArithmeticError, NotImplementedError):
            return False
        return self._contains_images(im)

    def __reduce_ex__(self, protocol):
        # A subgroup refers to its ambient group, and the named groups'
        # __new__ takes a degree: copies are made from the state alone.
        # The character table is left out: its numbers cannot be pickled with
        # protocols 0 and 1, and a copy computes it again when asked. So are the
        # transversals of the enumeration, for their size.
        r = object.__reduce_ex__(self, protocol)
        if not isinstance(r, tuple) or len(r) < 3:
            return r  # (a subclass with its own __reduce__)
        pair = isinstance(r[2], tuple) and len(r[2]) == 2  # (a subclass with __slots__)
        state = r[2][0] if pair else r[2]
        if isinstance(state, dict) and isinstance(state.get("_cache"), dict) and any(k in state["_cache"] for k in ("characters", "levels", "few")):
            state = dict(state, _cache={k: v for k, v in state["_cache"].items() if k not in ("characters", "determinants", "levels", "few")})
            r = tuple(r[:2]) + ((state, r[2][1]) if pair else state,) + tuple(r[3:])
        if type(self).__module__ == __name__ and getattr(r[0], "__name__", "") == "__newobj__":
            return (_bare, (type(self),)) + tuple(r[2:])
        return r

    def __setstate__(self, state):
        # (pickles made before generated groups had their own class)
        if type(self) is PermutationGroup:
            self.__class__ = _Generated
        # (a subclass with __slots__ has a pair as its state)
        state, slots = state if isinstance(state, tuple) else (state, None)
        self.__dict__.update(state or {})
        for name, value in (slots or {}).items():
            setattr(self, name, value)

    def __eq__(self, other):
        # (the same permutations, whatever the degrees: SymmetricGroup(1) ==
        # AlternatingGroup(2), as in Sage, B71-F11)
        if not isinstance(other, PermutationGroup):
            return False
        if self is other:
            return True
        # A subgroup on the left also compares the ambient actions.
        if hasattr(self, "_ambient") and self._ambient != getattr(other, "_ambient", other):
            return False
        if isinstance(self, SymmetricGroup) and isinstance(other, SymmetricGroup):
            return self._n == other._n and self._labels == other._labels
        # Explicit groups compare their actions on domain positions. Pad
        # fixed points just as for unlabelled groups, without moving labels.
        return self.order() == other.order() and other._subgroup_query(self, "is_subgroup", positions=True)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(int(self.order()))

    def is_isomorphic(self, right):
        """Whether self and right are isomorphic as groups (Sage's, by GAP's
        IsomorphismGroups): different orders, or orders and conjugacy class
        sizes of the elements, prove they aren't; else an isomorphism is
        searched for (_isomorphic).

        EXAMPLES::

            sage: SymmetricGroup(3).is_isomorphic(DihedralGroup(3)), CyclicPermutationGroup(4).is_isomorphic(KleinFourGroup())
            (True, False)
            sage: TransitiveGroup(5, 5).is_isomorphic(SymmetricGroup(5)), AlternatingGroup(4).is_isomorphic(DihedralGroup(6))
            (True, False)
        """
        if not isinstance(right, PermutationGroup):
            raise TypeError("right must be a permutation group")
        if self._gens == right._gens:
            return True
        if self.order() != right.order() or self.is_abelian() != right.is_abelian():
            return False
        abelian = self.is_abelian()
        return _isomorphic(self._tables(), right._tables(), abelian)

    def _tables(self):
        from _sage_permgroup_more import few_gens
        gens = [tuple(g) for g in few_gens(self) if any(x != i for i, x in enumerate(g))]
        _admit("Isomorphism of permutation groups", int(self.order()) * (800 + 80 * len(gens)))
        return _PermutationTables(self, gens)

    def is_subgroup(self, other):
        """Is self a subgroup of other? For anything but a permutation group: are the generators in it?

        EXAMPLES::

            sage: AlternatingGroup(4).is_subgroup(SymmetricGroup(4)), SymmetricGroup(4).is_subgroup(AlternatingGroup(4))
            (True, False)
            sage: G = SymmetricGroup(3); G.is_subgroup(G.list()), G.is_subgroup([G.gen(0)])
            (True, False)
        """
        if not isinstance(other, PermutationGroup):
            return all(g in other for g in self.gens())
        result = self._subgroup_query(other, "is_subgroup")
        if isinstance(other, _Projective) and self._n <= other._n:
            # Testing inclusion sifts the subgroup generators in the
            # ambient group, unless they are already known generators.
            tail = tuple(range(self._n, other._n))
            if any(g + tail not in other._gens and any(i != x for i, x in enumerate(g))
                   for g in self._gens):
                other._mark_sifted()
        return result

    def _subgroup_query(self, other, what, positions=False):
        if not isinstance(other, PermutationGroup):
            raise TypeError("other must be a permutation group")
        if not positions and self._labels != other._labels:
            try:
                sub = [other._images(g) for g in self.gens()]
            except KeyError:
                return False
            if what == "is_subgroup" and isinstance(other, (SymmetricGroup, AlternatingGroup)):
                return all(other._contains_images(g) for g in sub)
            return other._q(what, sub=sub)
        if what == "is_subgroup" and isinstance(other, (SymmetricGroup, AlternatingGroup)):
            # The points moved and the parity decide: no stabilizer chain, which takes a minute for 150 points.
            m = other._n
            return all(all(x == i for i, x in enumerate(g[m:], m)) and other._contains_images(g) for g in self._gens)
        n = max(self._n, other._n)

        def pad(gens):
            return [list(g) + list(range(len(g), n)) for g in gens] or [list(range(n))]

        return _call("perm_group", n=n, gens=pad(other._gens), what=[what], sub=pad(self._gens))[what]

    def is_normal(self, other):
        """Is self a normal subgroup of other?

        EXAMPLES::

            sage: A = AlternatingGroup(4); S = SymmetricGroup(4)
            sage: A.is_normal(S), PermutationGroup(['(1,2)']).is_normal(S)
            (True, False)
        """
        if not self.is_subgroup(other):
            raise TypeError("%s must be a subgroup of %s" % (self, other))
        return self._subgroup_query(other, "is_normal")

    def subgroup(self, gens):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: H = G.subgroup([G('(1,2,3,4)')]); H.order()
            4
        """
        return _Subgroup(self, [self(g) for g in gens])

    def random_element(self):
        """A random element.

        EXAMPLES::

            sage: G = SymmetricGroup(5)
            sage: G.random_element() in G.list()  # random
        """
        import random
        return self._elt(self._q("random", seed=random.getrandbits(62))[0])

    def _abelian_elements(self, gens):
        """Extend the list by inverse powers in each successive prime factor.
        (For actions on more than 100 points: _elements lists the others.)"""
        out = [self.identity()]
        seen = {out[0]._im}
        pivots = {}
        for g in gens:
            if g._im in seen:
                continue
            # Reduce on earlier orbits, e.g. (12)(34) modulo (34).
            for i, reps in pivots.items():
                if g._im[i] in reps:
                    g = g * reps[g._im[i]]
            i = next(i for i, j in enumerate(g._im) if i != j)
            reps = pivots.setdefault(i, {})
            n = int(g.order())
            powers = []
            p = 2
            while n > 1:
                while n % p:
                    p += 1
                powers.append((g.inverse(), p))
                g = g**p
                n //= p
            for step, p in reversed(powers):
                if step._im in seen:
                    continue
                block = len(out)
                for j in range((p-1)*block):
                    x = step * out[j]
                    seen.add(x._im)
                    if x._im[i] != i:
                        reps.setdefault(x._im.index(i), x)
                    out.append(x)
        return out

    def list(self):
        """All the elements.

        EXAMPLES::

            sage: SymmetricGroup(3).list()
            [(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)]
        """
        from _sage_groups import _admit
        order = int(self.order())
        _admit("Permutation group enumeration", order * (256 + 40*self._n))
        if self._ordered():
            return list(self._elements())
        if self.is_abelian():
            return self._abelian_elements(self.gens())
        # (every element, in the engine's order: Sage's order for these isn't modelled)
        return [self._elt(g) for g in self._q("elements", limit=10 ** 6)]

    def __iter__(self):
        return self._elements() if self._ordered() else iter(self.list())

    def _ordered(self):
        """Whether _elements lists the group: always in Sage's order, which is known
        for soluble groups that move at most 100 points, and for the others up to the point 100."""
        gens = [g._im for g in self.gens()]
        if len(gens) == 1 or all(all(x == i for i, x in enumerate(g[100:], 100)) for g in gens):
            return True
        if sum(any(g[i] != i for g in gens) for i in range(self._n)) > 100:
            return False
        try:
            return self.is_solvable()
        except ValueError:
            return False  # (the derived series can need more memory than the engine allows itself)

    def _elements(self):
        """The elements in Sage's order, which depends on the generators and not on
        earlier calls: the powers of a single generator; otherwise the products of the
        transversals of a stabilizer chain, the first level fastest. The chain is
        built by Sims's method for soluble groups, else by Schreier-Sims."""
        gens = [g._im for g in self.gens()]
        one = tuple(range(self._n))
        if len(gens) == 1:
            from _sage_permgroup_more import _mul
            yield self._elt(one)
            g = gens[0]
            while g != one:
                yield self._elt(g)
                g = _mul(g, gens[0])
            return
        if "levels" not in self._cache:
            from _sage_permgroup_more import transversals
            self._cache["levels"] = transversals(self, [g for g in gens if g != one])
        levels = self._cache["levels"]

        def walk(i):
            # (nested generators: nothing is listed ahead)
            if i == len(levels):
                yield one
                return
            for g in walk(i + 1):
                for h in levels[i]:
                    yield tuple([h[x] for x in g])

        for g in walk(0):
            yield self._elt(g)

    # --- orbits and blocks
    def _first_moved(self):
        return next((i for i in range(self._n) if any(g[i] != i for g in self._gens)), None)

    def _label_orbit(self, start, inverse=False):
        # Visit images in generator order. A stabilizer chain records a
        # transversal in the reverse direction from its base.
        return _orbit_positions([(g.inverse() if inverse else g)._im for g in self.gens()], start)

    @staticmethod
    def _cyclic_transversal(orbit):
        # Coercion builds a cyclic group's transversal by prime-index
        # subgroups. Visit each coset before taking the next power.
        n, step, prime = len(orbit), 1, 2
        indices = [0]
        while n > 1:
            while n % prime:
                prime += 1
                if prime * prime > n:
                    prime = n
            indices = [i + k * step for i in indices for k in range(prime)]
            step *= prime
            n //= prime
        return [orbit[i] for i in indices]

    def orbits(self):
        """The orbits on the points.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(5,6)']).orbits()
            ((1, 2), (3, 4), (5, 6))
        """
        gens = [g._im for g in self.gens()]
        if len(gens) == 1 and any(x == i for i, x in enumerate(gens[0])):
            from _sage_permgroup_more import cyclic_orbits
            return tuple(tuple(self._point(x) for x in o) for o in cyclic_orbits(gens[0]))
        seen, result = set(), []
        for i in range(self._n):
            if i not in seen:
                orbit = _orbit_positions(gens, i)
                seen.update(orbit)
                result.append(tuple(self._point(x) for x in orbit))
        return tuple(result)

    def orbit(self, point, action="OnPoints"):
        """The orbit of a point, or with action='OnTuples' or 'OnSets' of a
        tuple or a set of points.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(2,3)']).orbit(1)
            (1, 2, 3, 4)
            sage: SymmetricGroup(4).orbit(3)
            (3, 4, 1, 2)
            sage: S = SymmetricGroup(3); S.orbit((1, 2), action='OnSets')
            ({1, 2}, {2, 3}, {1, 3})
            sage: SymmetricGroup(2).orbit((1, 2), action='OnTuples')
            ((1, 2), (2, 1))
        """
        if action != "OnPoints":
            from _sage_permgroup_more import orbit
            return orbit(self, point, action)
        pos = self._position(point, "%s is not part of the domain")
        if self._labels is None:
            # (Sage's order in a group whose stabilizer chain has not been
            # computed yet; there it can change after a call of order())
            return tuple(self._point(x) for x in self._label_orbit(pos))
        # For labelled actions visit images in generator order, starting with the requested point, or with the base
        # of the group's stabilizer chain once it has one. A previously
        # queried point keeps its traversal order.
        base, coerced = self._cache.setdefault(("orbit", pos), self._cache.get("orbit_base", (None, False)))
        if base is not None:
            orbit = self._label_orbit(base, inverse=True)
            if pos in orbit:
                if coerced and len(self._gens) == 1:
                    orbit = self._cyclic_transversal(orbit)
                return tuple(self._point(x) for x in orbit)
        return tuple(self._point(x) for x in self._label_orbit(pos))

    def is_transitive(self, domain=None):
        """Whether the group is transitive.

        EXAMPLES::

            sage: DihedralGroup(5).is_transitive(), PermutationGroup(['(1,2)']).is_transitive()
            (True, True)
        """
        if domain is not None:
            dom = set(domain)
            return not dom or any(dom == set(o) for o in self.orbits())
        return self._cached("is_transitive", "is_transitive")

    def is_primitive(self, domain=None):
        """Whether the group is primitive (no nontrivial blocks).

        EXAMPLES::

            sage: SymmetricGroup(4).is_primitive(), DihedralGroup(4).is_primitive()
            (True, False)
        """
        if domain is not None:
            dom = set(domain)
            if not dom:
                return True
            orbit = next((o for o in self.orbits() if dom == set(o)), None)
            if orbit is None:
                # (not transitive on the domain)
                return False
            if len(dom) != self._n:
                # The domain is one orbit; relabel its points 1..m.  (Its
                # points are the orbit's integers, not the objects given,
                # which need only equal them: Zp(5)(2) is the point 2.)
                points = sorted(self._position(x) for x in orbit)
                pos = {x: i for i, x in enumerate(points)}
                gens = [PermutationGroupElement._make(pos[g[x]] for x in points) for g in self._gens]
                return PermutationGroup(gens, domain=range(1, len(dom) + 1)).is_primitive()
        return self._cached("is_primitive", "is_primitive")

    def transitivity(self):
        """the largest k for which the group is k-transitive (Sagebrush; GAP's Transitivity)

        EXAMPLES::

            sage: SymmetricGroup(5).transitivity(), AlternatingGroup(5).transitivity(), MathieuGroup(24).transitivity()  # sagebrush only
            (5, 3, 5)
        """
        return _Int(self._cached("transitivity", "transitivity"))

    def blocks_all(self, representatives=True):
        """The block containing the least moved point of each nontrivial block system (or, with
        representatives=False, the systems), for the action on the orbit of that point. The choice of the block is
        that of AllBlocks in GAP's manual (41.11-4); the order of the list is our own.

        EXAMPLES::

            sage: DihedralGroup(6).blocks_all()
            [[1, 4], [1, 3, 5]]
            sage: PermutationGroup([(2,3,4,5)]).blocks_all(representatives=False)
            [[[2, 4], [3, 5]]]
        """
        start = next((i for i in range(self._n) if any(g[i] != i for g in self._gens)), None)
        if start is None:
            return []
        points = sorted(_orbit_positions(self._gens, start))
        group = self
        if len(points) < self._n:
            place = {p: i for i, p in enumerate(points)}
            group = PermutationGroup([PermutationGroupElement._make([place[g[p]] for p in points]) for g in self._gens],
                                     domain=range(1, len(points) + 1), canonicalize=False)
        blocks = group._q("blocks", point=0)
        if representatives:
            return [[self._point(points[x]) for x in b] for b in blocks]
        return [[[self._point(points[x]) for x in c] for c in group._q("block_system", block=b)] for b in blocks]

    def minimal_block(self, points):
        """the smallest block containing the given points (Sagebrush)

        EXAMPLES::

            sage: DihedralGroup(6).minimal_block([1, 4])  # sagebrush only
            [1, 4]
        """
        return [self._point(x) for x in self._q("min_block", block=[self._position(p) for p in points])]

    # --- subgroups
    def stabilizer(self, point, action="OnPoints"):
        """The stabilizer of a point, or with action='OnSets' of a set of points.

        EXAMPLES::

            sage: SymmetricGroup(4).stabilizer(1).order()
            6
            sage: MathieuGroup(24).stabilizer([1, 2, 3], action='OnSets').order()
            120960
        """
        if action != "OnPoints":
            from _sage_permgroup_more import set_stabilizer
            return set_stabilizer(self, point, action)
        pos = self._position(point)
        if isinstance(self, SymmetricGroup) and 0 <= pos < self._n:
            # The symmetric group on the remaining points, in domain order.
            points = [i for i in range(self._n) if i != pos]
            gens = []
            for g in SymmetricGroup(len(points)).gens():
                im = list(range(self._n))
                for i, j in enumerate(g._im):
                    im[points[i]] = points[j]
                gens.append(im)
            return _Subgroup(self, [self._elt(g) for g in gens])
        r = self._q("stabilizer", point=pos)
        if self._labels is not None and self._cache.get("orbit_base", (None, False))[0] != pos:
            self._cache["orbit_base"] = (pos, False)
        H = _Subgroup(self, [self._elt(g) for g in r["gens"]])
        H._cache["order"] = r["order"]
        return H

    def derived_subgroup(self):
        """The commutator subgroup.

        EXAMPLES::

            sage: SymmetricGroup(4).derived_subgroup().order(), SymmetricGroup(4).commutator().order()
            (12, 12)
        """
        r = self._q("derived_subgroup")
        # (without an ambient group, as Sage's commutator(), even if a
        # subclass's _sub attached one)
        H = self._sub(r["gens"])
        if hasattr(H, "_ambient"):
            del H._ambient
        H._cache["order"] = r["order"]
        return H

    commutator = derived_subgroup

    def derived_series(self):
        """The derived series.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(4).derived_series()]
            [24, 12, 4, 1]
        """
        out = []
        for r in self._q("derived_series"):
            H = _Subgroup(self, [self._elt(g) for g in r["gens"]])
            H._cache["order"] = r["order"]
            out.append(H)
        return out

    def is_abelian(self):
        """Whether the group is abelian.

        EXAMPLES::

            sage: CyclicPermutationGroup(6).is_abelian(), SymmetricGroup(3).is_abelian(), KleinFourGroup().is_commutative()
            (True, False, True)
        """
        return self._cached("is_abelian", "is_abelian")

    is_commutative = is_abelian

    def is_solvable(self):
        """Whether the group is solvable.

        EXAMPLES::

            sage: SymmetricGroup(4).is_solvable(), SymmetricGroup(5).is_solvable()
            (True, False)
        """
        if "is_solvable" not in self._cache:
            from _sage_permgroup_more import few_gens
            gens = [list(g) for g in few_gens(self)]
            self._cache["is_solvable"] = _call("perm_group", n=self._n, gens=gens, what=["is_solvable"])["is_solvable"]
        return self._cache["is_solvable"]

    def sylow_subgroup(self, p):
        """A Sylow p-subgroup: one whose order is the largest power of the
        prime p that divides the group's.  All of them are conjugate; which
        one comes, and its generators, are Sagebrush's choice.

        EXAMPLES::

            sage: [SymmetricGroup(9).sylow_subgroup(p).order() for p in (2, 3, 5, 11)]
            [128, 81, 5, 1]
            sage: G = MathieuGroup(24); G.normalizer(G.sylow_subgroup(23)).order()
            253
        """
        from _sage_permgroup_more import sylow
        return sylow(self, p)

    def _series(self, what):
        from _sage_permgroup_more import found
        return found(self, what)

    def composition_series(self):
        """A composition series, from the group down to the trivial group:
        each is normal in the one before, with a simple factor group.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(4).composition_series()]
            [24, 12, 4, 2, 1]
        """
        return self._series("composition_series")

    def lower_central_series(self):
        """The lower central series G, [G, G], [[G, G], G], ... until it stops shrinking.

        EXAMPLES::

            sage: [H.order() for H in DihedralGroup(8).lower_central_series()]
            [16, 4, 2, 1]
            sage: [H.order() for H in SymmetricGroup(4).lower_central_series()]
            [24, 12]
        """
        return self._series("lower_central_series")

    def upper_central_series(self):
        """The upper central series, the largest group first and the trivial group last.

        EXAMPLES::

            sage: [H.order() for H in DihedralGroup(8).upper_central_series()]
            [16, 4, 2, 1]
            sage: [H.order() for H in SymmetricGroup(4).upper_central_series()]
            [1]
        """
        return self._series("upper_central_series")

    def minimal_normal_subgroups(self):
        """The normal subgroups that contain no smaller one but the trivial group.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(4).minimal_normal_subgroups()]
            [4]
            sage: [H.order() for H in CyclicPermutationGroup(12).minimal_normal_subgroups()]
            [2, 3]
        """
        return self._series("minimal_normal")

    def socle(self):
        """The subgroup generated by the minimal normal subgroups.

        EXAMPLES::

            sage: SymmetricGroup(4).socle().order(), DihedralGroup(12).socle().order()
            (4, 6)
        """
        return self.subgroup([g for H in self.minimal_normal_subgroups() for g in H.gens()])

    def solvable_radical(self):
        """The largest solvable normal subgroup.

        EXAMPLES::

            sage: SymmetricGroup(4).solvable_radical().order(), SymmetricGroup(5).solvable_radical().order()
            (24, 1)
        """
        return self._series("solvable_radical")[0]

    def fitting_subgroup(self):
        """The largest nilpotent normal subgroup.

        EXAMPLES::

            sage: SymmetricGroup(4).fitting_subgroup().order(), DihedralGroup(12).fitting_subgroup().order()
            (4, 12)
        """
        from _sage_permgroup_more import fitting
        return fitting(self)

    def frattini_subgroup(self):
        """The intersection of all maximal subgroups.

        EXAMPLES::

            sage: DihedralGroup(8).frattini_subgroup().order(), SymmetricGroup(4).frattini_subgroup().order()
            (4, 1)
        """
        from _sage_permgroup_more import frattini
        return frattini(self)

    def is_nilpotent(self):
        """Whether the group is nilpotent.

        EXAMPLES::

            sage: DihedralGroup(8).is_nilpotent(), DihedralGroup(6).is_nilpotent()
            (True, False)
        """
        return self.lower_central_series()[-1].order() == 1

    def is_supersolvable(self):
        """Whether the group has normal subgroups with cyclic factors from 1
        up to the group: whether its chief factors have prime orders.

        EXAMPLES::

            sage: SymmetricGroup(3).is_supersolvable(), AlternatingGroup(4).is_supersolvable()
            (True, False)
        """
        from sage_all import is_prime
        if not self.is_solvable():
            return False
        orders = [H.order() for H in self._series("chief_series")]
        return all(is_prime(a // b) for a, b in zip(orders, orders[1:]))

    def is_pgroup(self):
        """Whether the order is a power of a prime (1 included).

        EXAMPLES::

            sage: DihedralGroup(8).is_pgroup(), SymmetricGroup(3).is_pgroup()
            (True, False)
        """
        from sage_all import prime_divisors
        return self.order() == 1 or len(prime_divisors(self.order())) == 1

    def is_elementary_abelian(self):
        """Whether the group is abelian and every element but 1 has the same prime order.

        EXAMPLES::

            sage: KleinFourGroup().is_elementary_abelian(), CyclicPermutationGroup(4).is_elementary_abelian()
            (True, False)
        """
        from sage_all import is_prime
        orders = {g.order() for g in self.gens()} - {1}
        return self.is_abelian() and (not orders or len(orders) == 1 and bool(is_prime(orders.pop())))

    def is_perfect(self):
        """Whether the group equals its commutator subgroup.

        EXAMPLES::

            sage: AlternatingGroup(5).is_perfect(), SymmetricGroup(5).is_perfect()
            (True, False)
        """
        return self.derived_subgroup().order() == self.order()

    def is_simple(self):
        """Whether the group is simple.  Every answer is proved, at any degree
        and order; no classification of simple groups is used.

        An abelian group is simple iff its order is prime.  A nonabelian group
        that is not perfect has its derived subgroup as a proper normal
        subgroup other than 1.  A group of degree n and order n!/2 is A_n,
        simple for n >= 5, and the named groups (Mathieu groups M11, M12, M21,
        M22, M23, M24, PSL(2, p) for p >= 5) are known to be simple.

        Any other group G is decided by Cauchy's theorem.  Let N != 1 be a
        normal subgroup and p a prime that divides the order of N.  Then N has
        an element g of order p, and as N is normal it has the whole class of
        g and so the normal closure of g.  So G has a normal subgroup other
        than 1 and G iff the normal closure of some element of prime order is
        not G.  Conjugate elements have the same normal closure, so one
        element of each class of prime order is enough, over all the primes
        that divide the order of G.  The list of classes is complete: their
        sizes have to add up to the order of G.  Powers of prime order of some
        random elements are tried first; they can only prove that G is not
        simple.

        EXAMPLES::

            sage: AlternatingGroup(5).is_simple(), AlternatingGroup(4).is_simple(), MathieuGroup(11).is_simple()
            (True, False, True)
            sage: PermutationGroup(['(1,2,3)', '(3,6,4)']).is_simple()
            True
        """
        order = self.order()
        if order == 1:
            return False
        if self.is_abelian():
            from sage_all import is_prime
            return is_prime(order)
        if self.derived_subgroup().order() != order:
            return False
        known = getattr(self, "_simple", None)
        if known is not None:
            return known
        import math
        n = self._n
        if n >= 5 and 2 * order == math.factorial(n) and self.is_transitive():
            return True
        from sage_all import is_prime, prime_divisors

        def proper(g):
            r = _call("perm_group", n=n, gens=[list(h) for h in self._gens], what=["normal_closure"], sub=[list(g._im)])["normal_closure"]
            return int(r["order"]) != order
        for _ in range(30):
            # (powers of prime order: an element itself lies in a proper normal subgroup far less often)
            g = self.random_element()
            m = int(g.order())
            if any(proper(g ** (m // int(p))) for p in prime_divisors(m)):
                return False
        # (Cauchy's theorem, as above: one element of each class of prime order)
        self._simple = not any(proper(g) for g in self.conjugacy_classes_representatives() if is_prime(g.order()))
        return self._simple

    def cosets(self, S, side="right"):
        """The right or left cosets of a subgroup, as lists of elements.

        EXAMPLES::

            sage: G = SymmetricGroup(3); H = G.subgroup([G('(2,3)')])
            sage: G.cosets(H)
            [[(), (2,3)], [(1,2), (1,2,3)], [(1,3,2), (1,3)]]
            sage: G.cosets(H, side='left')
            [[(), (2,3)], [(1,2), (1,3,2)], [(1,2,3), (1,3)]]
        """
        from _sage_permgroup_more import cosets
        return cosets(self, S, side)

    def __getattr__(self, name):
        # (only for a name found nowhere else)
        if name.startswith("_"):
            raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name), name=name, obj=self)
        from _sage_permgroup_more import missing_name
        raise missing_name(self, name)

    def quotient(self, N):
        """The quotient by a normal subgroup, as a permutation group.

        It acts on the orbits of N where that tells its elements apart, and
        otherwise on the cosets of N, as many points as the quotient has
        elements. The points are Sagebrush's choice: compare quotients by
        is_isomorphic. G/N is the same.

        EXAMPLES::

            sage: G = SymmetricGroup(4); V = G.subgroup([G('(1,2)(3,4)'), G('(1,3)(2,4)')])
            sage: Q = G.quotient(V); Q.order(), Q.is_isomorphic(SymmetricGroup(3))
            (6, True)
        """
        from _sage_permgroup_more import quotient
        return quotient(self, N)

    def abelian_invariants(self):
        """The orders of the cyclic groups of prime power order whose product is G/G', increasing.

        G' is the derived subgroup; the quotient by it is the largest one that is abelian.

        EXAMPLES::

            sage: SymmetricGroup(5).abelian_invariants(), AlternatingGroup(5).abelian_invariants()
            ((2,), ())
            sage: CyclicPermutationGroup(12).abelian_invariants()
            (3, 4)
        """
        from sage_all import Integer
        from _sage_permgroup_more import abelian_invariants
        return tuple(Integer(d) for d in abelian_invariants(self))

    def abelianization(self):
        """The largest abelian quotient G/G', as an AbelianGroup with the orders of abelian_invariants().

        As a permutation group it is G.quotient(G.derived_subgroup()).

        EXAMPLES::

            sage: A = DihedralGroup(4).abelianization(); A.order(), A.gens_orders()
            (4, (2, 2))
        """
        from sage_all import AbelianGroup
        return AbelianGroup(list(self.abelian_invariants()))

    def __truediv__(self, N):
        if not isinstance(N, PermutationGroup):
            return NotImplemented
        return self.quotient(N)

    def subgroups(self):
        """All the subgroups, by order, each conjugacy class together.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(3).subgroups()]
            [1, 2, 2, 2, 3, 6]
            sage: len(AlternatingGroup(5).subgroups())
            59
        """
        from _sage_permgroup_more import subgroups
        return subgroups(self)

    def normal_subgroups(self):
        """The normal subgroups, the largest first.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(4).normal_subgroups()]
            [24, 12, 4, 1]
        """
        from _sage_permgroup_more import normal_subgroups
        return normal_subgroups(self)

    def intersection(self, other):
        """The permutations in both groups.

        EXAMPLES::

            sage: AlternatingGroup(4).intersection(DihedralGroup(4)).order()
            4
            sage: SymmetricGroup(12).intersection(MathieuGroup(12)) == MathieuGroup(12)
            True
        """
        from _sage_permgroup_more import intersection
        return intersection(self, other)

    def cycle_type_counts(self, limit=200000, samples=10000):
        """{cycle type: number of elements}, exact when the order is at most
        limit.  Otherwise a CycleTypeSample: {cycle type: number among
        `samples` uniformly random elements}, with .samples and .exact =
        False (Sagebrush).

        EXAMPLES::

            sage: SymmetricGroup(4).cycle_type_counts()  # sagebrush only
            {(1, 1, 1, 1): 1, (2, 1, 1): 6, (2, 2): 3, (3, 1): 8, (4,): 6}
            sage: c = SymmetricGroup(4).cycle_type_counts(limit=1, samples=7)  # sagebrush only
            sage: c.exact, c.samples, sum(c.values())  # sagebrush only
            (False, 7, 7)
        """
        r = self._q("cycle_type_counts", limit=limit, samples=samples)
        d = {tuple(_Int(x) for x in t): _Int(k) for t, k in r["counts"]}
        if r.get("exact", True):
            return d
        return CycleTypeSample(d, int(samples))


def _orbit_positions(gens, start):
    """The orbit of a 0-based point under image tuples, in order of discovery."""
    orbit, seen = [start], {start}
    for x in orbit:
        for g in gens:
            y = g[x]
            if y not in seen:
                seen.add(y)
                orbit.append(y)
    return orbit


def _bare(cls):
    return object.__new__(cls)


class _Generated(PermutationGroup):
    # Generated groups and named groups must be sibling types: Python
    # otherwise tries the named subclass first even on the right of ==,
    # bypassing a left subgroup's ambient comparison.
    pass


class _Subgroup(PermutationGroup):
    _given = False

    def __init__(self, ambient, gens):
        super().__init__(gens, domain=ambient.domain(), canonicalize=False)
        self._ambient = ambient

    def __repr__(self):
        if not hasattr(self, "_ambient"):  # (an older pickle of a stabilizer in PSL or PGL)
            return super().__repr__()
        return "Subgroup generated by %s of (%s)" % (list(self.gens()), self._ambient)

    def ambient_group(self):
        return self._ambient


_Center = _Subgroup  # (pickles made before centers were a _Subgroup name this class)


class _ClassOrbit:
    def __init__(self, group, rep, size):
        self._group, self._rep, self._size = group, rep, size

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, g):
        group = self._group
        x = group(g)
        if isinstance(self, _SymmetricClass):
            return x.cycle_type() == self._partition
        if self._rep == x:
            return True
        if self._rep.parent() is not group and self._rep not in group:
            return False
        return group._class_index(x) == group._class_index(self._rep)

    def _generate_orbit(self):
        group, rep = self._group, self.representative()
        n = max(group._n, len(rep._im))
        parent = rep.parent()
        if parent._labels != group._labels:
            # Keep the acting group's positions and append any extra points.
            domain = _joined_domain(group, parent)
            n, parent = len(domain), SymmetricGroup(domain)
            first = tuple(parent._images(rep))
        else:
            if parent is not group and not (isinstance(parent, SymmetricGroup) and parent._n == n):
                parent = SymmetricGroup(group.domain() if group._labels is not None or group._of_set else n)
            first = rep._im + tuple(range(len(rep._im), n))
        _admit_images(n, len(group._gens) + 1)
        generators = [g + tuple(range(len(g), n)) for g in group._gens]
        seen, todo = {first}, [first]
        while todo:
            x = todo.pop()
            yield rep if x == first else parent._elt(x)
            for g in generators:
                # x g = g y determines the conjugate y.
                y = [0] * n
                for i, j in enumerate(x):
                    y[g[i]] = g[j]
                y = tuple(y)
                if y not in seen:
                    _admit("Conjugacy class orbit", (len(seen) + 1) * (256 + 40*n))
                    seen.add(y)
                    todo.append(y)

    def list(self):
        _admit("Conjugacy class list", int(self.cardinality()) * (256 + 40*self._group._n))
        return list(self._generate_orbit())

    def __iter__(self):
        return self._generate_orbit()


class _ConjugacyClass(_ClassOrbit):
    def __repr__(self):
        return "Conjugacy class of %s in %s" % (self._rep, self._group)

    def representative(self):
        return self._rep

    an_element = representative

    def cardinality(self):
        if self._size is None:
            group = self._group
            if "classes" in group._cache and self._rep.parent() is group:
                self._size = group._classes()[group._class_index(self._rep)][1]
            else:
                self._size = _Int(group.order() // group.centralizer(self._rep).order())
        return self._size

    def __eq__(self, other):
        if not isinstance(other, _ClassOrbit):
            return False
        if self is other:
            return True
        if (self._rep._parent is self._group and other.representative()._parent is other._group
                and self._group._labels == other._group._labels and self._group == other._group):
            return other.representative() in self
        if self.cardinality() != other.cardinality():
            return False
        members = set(self)
        return all(x in members for x in other)


class CycleTypeSample(dict):
    """Cycle types among random group elements: {cycle type: count in the
    sample}; not numbers of group elements (Sagebrush)."""
    _latex_container = True  # (latex() writes it as a dict, as before; not yet as Sage writes it)

    exact = False

    def __init__(self, counts, samples):
        dict.__init__(self, counts)
        self.samples = samples

    def __repr__(self):
        return "CycleTypeSample(%d random elements: %s)" % (self.samples, dict.__repr__(self))


def _named(name, n, cls, text, gens=None):
    n = int(n)
    if name in ("symmetric", "alternating") and 5 <= n <= 1 << 20:
        # The engine's generators without its stabilizer chain, which takes a minute for 150 points.
        points = list(range(n))
        first, short = (0, 2) if name == "symmetric" else (1 - n % 2, 3)
        r = {"n": n, "gens": [points[1:short] + [0] + points[short:], points[:first] + points[first + 1:] + [first]]}
    else:
        r = _call("perm_group_named", name=name, n=n)
    G = object.__new__(cls)
    # (a generator repeated by the engine kept once, in its first place: AlternatingGroup(3) is generated by
    # (1,2,3) alone, as Sage's, and lists (), (1,2,3), (1,3,2))
    kept, seen = [], set()
    for g in gens or r["gens"]:
        key = tuple(g) if isinstance(g, list) else g
        if key not in seen:
            seen.add(key)
            kept.append(g)
    PermutationGroup.__init__(G, [PermutationGroupElement._make(g) for g in kept], domain=range(1, r["n"] + 1), canonicalize=False)
    G._text = text
    return G


# Intern the standard actions so that a cached algebra retains its group
# and its basis key set across repeated named constructor calls.
# WeakValueDictionary is a plain dict in the JS runtime. Store actual
# weak references and discard the key too (it may own a group).
class _ParentCache:
    def __init__(self):
        self._refs = {}

    def get(self, key):
        ref = self._refs.get(key)
        return ref() if ref is not None else None

    def __setitem__(self, key, value):
        def discard(ref):
            # Collection callbacks can arrive after a replacement.
            if self._refs.get(key) is ref:
                del self._refs[key]
        self._refs[key] = _ref(value, discard)


_standard_groups = _ParentCache()


def _standard(name, n, cls, text, gens=None):
    key = (cls, int(n))
    group = _standard_groups.get(key)
    if group is None:
        group = _named(name, n, cls, text, gens)
        _standard_groups[key] = group
    return group


def _on_points(name, n, cls, text):
    """The symmetric or alternating group of a degree n, or on the points of a list n."""
    labels = None
    if not isinstance(n, (str, bytes, bytearray, memoryview)) and hasattr(n, "__iter__"):
        if isinstance(n, (set, frozenset)):
            raise TypeError("the points of %s %s group need an order: give a list, not a %s"
                            % ("a" if name == "symmetric" else "an", name, type(n).__name__))
        labels = _given_domain(n)
        if type(labels) is range:
            labels = list(labels)
        n = len(labels)
    n = _named_degree(n, double=True)
    of_set, standard = type(labels) is _SetPoints, labels is None or labels == list(range(1, n+1))
    if of_set or not standard:
        # A relabelled group is changed after it is built, so it never
        # shares the cached group on 1..n.
        G = _named(name, n, cls, text % n)
        if not standard:
            G._set_domain(labels)
        G._of_set = of_set
        return G
    return _standard(name, n, cls, text % n)


class _Named(PermutationGroup):
    def __repr__(self):
        return self._text


class SymmetricGroup(_Named):
    """The symmetric group on n points.

    EXAMPLES::

        sage: G = SymmetricGroup(5); G
        Symmetric group of order 5! as a permutation group
        sage: G.order()
        120
    """
    def __new__(cls, n):
        return _on_points("symmetric", n, cls, "Symmetric group of order %d! as a permutation group")

    def __init__(self, n):
        pass

    def _contains_images(self, im):
        return True

    def order(self):
        from math import factorial
        return _Int(factorial(self._n))

    cardinality = order

    def rank(self):
        """The Coxeter rank of this symmetric group."""
        return _Int(max(0, self._n - 1))

    def gens(self):
        # The long cycle followed by the transposition, with duplicates
        # and identities omitted in small degrees.
        if self._n < 2:
            return ()
        cycle = self._elt(list(range(1, self._n)) + [0])
        if self._n == 2:
            return (cycle,)
        return (cycle, self._elt([1, 0] + list(range(2, self._n))))

    def __iter__(self):
        from _sage_combinat import _symmetric_elements
        return _symmetric_elements(self)

    def list(self):
        from _sage_enumerated import _admit_list
        _admit_list(int(self.order()), self._n)
        return list(self)

    def conjugacy_classes(self):
        """Classes in ascending order of cycle type, without enumerating the group."""
        _admit_partitions(self._n, False)
        return [_SymmetricClass(self, list(p)) for p in _partitions(self._n)][::-1]


class _SymmetricClass(_ClassOrbit):
    # No engine index or stored orbit. Keep classes cheap when only a
    # few representatives of a large symmetric group will be requested.
    def __init__(self, group, partition, rep=None):
        super().__init__(group, rep, None)
        self._partition = partition

    def __repr__(self):
        return "Conjugacy class of cycle type %s in %s" % (self._partition, self._group)

    def __eq__(self, other):
        if not isinstance(other, _SymmetricClass):
            return False
        # (the partition includes the fixed points, hence the degree; classes of symmetric groups on different
        # domains of the same size compare equal, as Sage's)
        return self._partition == other._partition

    def representative(self):
        if self._rep is not None:
            return self._rep
        images = []
        for size in self._partition:
            start = len(images)
            images.extend(range(start + 1, start + int(size)))
            images.append(start)
        self._rep = self._group._elt(images)
        return self._rep

    an_element = representative

    def cardinality(self):
        if self._size is not None:
            return self._size
        # Divide n! by rotations within cycles and permutations of
        # cycles of equal length.
        from math import factorial
        count = factorial(self._group._n)
        seen = {}
        for size in self._partition:
            k = int(size)
            seen[k] = seen.get(k, 0) + 1
            count //= k * seen[k]
        self._size = _Int(count)
        return self._size


class AlternatingGroup(_Named):
    """The alternating group on n points, or on the points of a list.

    EXAMPLES::

        sage: AlternatingGroup(5), AlternatingGroup(5).order()
        (Alternating group of order 5!/2 as a permutation group, 60)
        sage: AlternatingGroup([2, 3, 5, 7]).gens()
        ((2,3,5), (3,5,7))
    """
    def __new__(cls, n):
        return _on_points("alternating", n, cls, "Alternating group of order %d!/2 as a permutation group")

    def __init__(self, n):
        pass

    def _contains_images(self, im):
        return _even(im)

    def order(self):
        from math import factorial
        return _Int(max(1, factorial(self._n)//2))

    cardinality = order

    def gens(self):
        n = self._n
        if n < 4:
            return super().gens()[:1]
        # The longest odd initial cycle, then the final three-cycle.
        m = n - 1 + n % 2
        return (self._elt([*range(1, m), 0, *range(m, n)]), self._elt([*range(n-3), n-2, n-1, n-3]))


class CyclicPermutationGroup(_Named):
    """The cyclic group of order n acting on n points.

    EXAMPLES::

        sage: CyclicPermutationGroup(6), CyclicPermutationGroup(6).gens()
        (Cyclic group of order 6 as a permutation group, ((1,2,3,4,5,6),))
    """
    def __new__(cls, n):
        n = _named_degree(n)
        if n < 1:
            raise ValueError("n (=%d) must be >= 1" % n)
        return _standard("cyclic", n, cls, "Cyclic group of order %d as a permutation group" % int(n))

    def __init__(self, n):
        pass

    def an_element(self):
        return self.gen()


class DihedralGroup(_Named):
    """The dihedral group of order 2n acting on the n vertices of a polygon.

    EXAMPLES::

        sage: D = DihedralGroup(5); D
        Dihedral group of order 10 as a permutation group
        sage: D.order(), D.gens()
        (10, ((1,2,3,4,5), (1,5)(2,4)))
    """
    def __new__(cls, n):
        # (n as Sage converts it, Integer(n): 2.5 and 3/2 are Sage's TypeErrors,
        # as CyclicPermutationGroup's)
        n = _named_degree(n)
        if n < 1:
            raise ValueError("n must be positive")
        # (the rotation, and the reflection that reverses 1, ..., n, as Sage documents them)
        gens = [list(range(1, n)) + [0], list(range(n - 1, -1, -1))] if n >= 3 else [[0, 1, 3, 2], [1, 0, 2, 3]] if n == 2 else None
        return _standard("dihedral", n, cls, "Dihedral group of order %d as a permutation group" % (2 * n), gens)

    def __init__(self, n):
        pass

    def __iter__(self):
        """Factor order for Cartesian products: rotations, then reflections."""
        from sage_all import factor
        n = int(self.order()) // 2
        if n <= 2:
            yield self.identity()
            yield from self.gens()
            if n == 2:
                yield self.an_element()
            return
        # In the chain of rotation subgroups of prime index, the smallest
        # subgroup varies fastest. Reverse the mixed-radix digits of the
        # rank to get the clockwise offset, e.g. 0,2,4,1,3,5 for n=6.
        radices = [int(p) for p, e in factor(n) for _ in range(int(e))][::-1]
        for sign in (1, -1):
            for rank in range(n):
                offset = 0
                for p in radices:
                    rank, digit = divmod(rank, p)
                    offset = offset * p + digit
                yield self._elt([(sign * j - offset) % n for j in range(n)])

    def list(self):
        from _sage_enumerated import _admit_list
        _admit_list(int(self.order()), self._n)
        return list(self)

    def an_element(self):
        """The distinguished reflection, also used in Cartesian products."""
        # The actions for one and two sides use disjoint transpositions.
        if self.order() <= 4:
            result = self.identity()
            for g in self.gens():
                result *= g
            return result
        # Rotate once, then reverse the polygon. The last vertex is fixed.
        return self._elt(list(range(self._n - 2, -1, -1)) + [self._n - 1])


# The generators Sage 10.10 prints for the Mathieu groups that the engine
# doesn't name (M9, M10 and M21) or lists other generators of (the others).
_MATHIEU_GENERATORS = {
    9: ("(1,4,9,8)(2,5,3,6)", "(1,6,5,2)(3,7,9,8)"),
    10: ("(1,9,6,7,5)(2,10,3,8,4)", "(1,10,7,8)(2,9,4,6)"),
    21: ("(1,4,5,9,3)(2,8,10,7,6)(12,15,16,20,14)(13,19,21,18,17)",
         "(1,21,5,12,20)(2,16,3,4,17)(6,18,7,19,15)(8,13,9,14,11)"),
    22: ("(1,2,3,4,5,6,7,8,9,10,11)(12,13,14,15,16,17,18,19,20,21,22)",
         "(1,4,5,9,3)(2,8,10,7,6)(12,15,16,20,14)(13,19,21,18,17)",
         "(1,21)(2,10,8,6)(3,13,4,17)(5,19,9,18)(11,22)(12,14,16,20)"),
    23: ("(1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23)",
         "(3,17,10,7,9)(4,13,14,19,5)(8,18,11,12,23)(15,20,22,21,16)"),
    24: ("(1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23)",
         "(3,17,10,7,9)(4,13,14,19,5)(8,18,11,12,23)(15,20,22,21,16)",
         "(1,24)(2,23)(3,12)(4,16)(5,18)(6,10)(7,20)(8,14)(9,21)(11,17)(13,22)(15,19)"),
}


class MathieuGroup(_Named):
    """The Mathieu group M9, M10, M11, M12, M21, M22, M23 or M24.

    EXAMPLES::

        sage: MathieuGroup(11)
        Mathieu group of degree 11 and order 7920 as a permutation group
        sage: [MathieuGroup(n).order() for n in [9, 10, 11, 12, 21, 22, 23, 24]]
        [72, 720, 7920, 95040, 20160, 443520, 10200960, 244823040]
    """
    def __new__(cls, n):
        # (the degree first: '22' is 22, with its generators)
        n = _named_degree(n, double=True)
        if n in _MATHIEU_GENERATORS:
            G = object.__new__(cls)
            PermutationGroup.__init__(G, _MATHIEU_GENERATORS[n], domain=range(1, n + 1), canonicalize=False)
        else:
            G = _named("mathieu", n, cls, "")
        G._text = "Mathieu group of degree %d and order %d as a permutation group" % (n, int(G.order()))
        G._simple = n in (11, 12, 21, 22, 23, 24)
        return G

    def __init__(self, n):
        pass


def _projective_budget(what, need):
    from _capacity import heap_figure
    from _memguard import memory_guard
    limit = heap_figure() // 4
    if need > limit:
        raise memory_guard(what, need, limit, "one permutation group")


def _line_generators(field, q, general):
    """Coordinates [0:1], [1:0], [1:1], [1:z], ... for a primitive z.

    In extensions order the nonzero elements by smallest subfield first,
    then by exponent. Conway generators agree on all the subfields.
    """
    degree = int(field.degree())
    if degree == 1:
        z = int(field.multiplicative_generator())
        values = [0]
        x = 1
        for _ in range(q - 1):
            values.append(x)
            x = x * z % q
        minus_inverse = {x: -pow(x, -1, q) % q for x in values[1:]}
        successor = [(x + 1) % q for x in values]
    else:
        p = int(field.characteristic())
        powers = [field.one()]
        z = field.gen()
        for _ in range(q - 2):
            powers.append(powers[-1] * z)
        exponents = {}
        for d in range(1, degree + 1):
            if degree % d == 0:
                for k in range(0, q - 1, (q - 1) // (p**d - 1)):
                    exponents.setdefault(k, None)
        values = [field.zero()] + [powers[k] for k in exponents]
        minus_inverse = {x: -powers[-i] for i, x in enumerate(powers)}
        successor = [x + 1 for x in values]

    pos = {x: i + 1 for i, x in enumerate(values)}
    # Over F2 and for SL(2,3) the diagonal action is trivial. Use
    # translation and inversion. Otherwise use x/z (x/z^2 for PSL)
    # and -1/(1+x), with a pole at -1.
    if q == 2 or (q == 3 and not general):
        a = [0] + [pos[y] for y in successor]
        denominator = values
    else:
        step = 1 if general else 2
        if degree == 1:
            a = [0, 1] + [2 + (k - step) % (q - 1) for k in range(q - 1)]
        else:
            a = [0, 1] + [pos[powers[k - step]] for k in exponents]
        denominator = successor
    b = [1] + [pos[minus_inverse[y]] if y else 0 for y in denominator]
    return a, b


def _plane_generators(q, general):
    """Act on lines in F_2^3 or F_3^3, normalizing the first nonzero entry."""
    points = [(0, 0, 1)] + [(0, 1, z) for z in range(q)]
    points.extend((1, y, z) for y in range(q) for z in range(q))
    pos = {v: i for i, v in enumerate(points)}

    def label(x, y, z):
        v = (x % q, y % q, z % q)
        scale = pow(next(t for t in v if t), -1, q)
        return pos[tuple(t * scale % q for t in v)]

    if q == 3 and general:
        return ([label(-x, y, z) for x, y, z in points],
                [label(x + y, z, -x) for x, y, z in points])
    return ([label(x, x + y, z) for x, y, z in points],
            [label(y, z, -x) for x, y, z in points])


class _ProjectiveDomain:
    """The ordered set of projective point labels."""

    def __init__(self, n):
        self._points = range(1, n + 1)

    def __reduce__(self):
        # (a range cannot be pickled here)
        return (_ProjectiveDomain, (len(self),))

    def __len__(self):
        return len(self._points)

    def __iter__(self):
        return map(_Int, self._points)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return list(map(_Int, self._points[i]))
        return _Int(self._points[i])

    def index(self, point):
        return _Int(self._points.index(point))

    def __eq__(self, other):
        if isinstance(other, _PermutationDomain):
            return len(self) == len(other) and all(x == y for x, y in zip(self, other))
        return isinstance(other, _ProjectiveDomain) and self._points == other._points

    def __hash__(self):
        return hash(len(self))

    def is_finite(self):
        return True

    def __repr__(self):
        return "{" + ", ".join(map(str, self._points)) + "}"

    def cardinality(self):
        return _Int(len(self))

    def list(self):
        return list(self)


def _projective_orbit(gens, start, parents=None):
    points, seen = [start], {start}
    for x in points:
        for g in gens:
            y = g[x]
            if y not in seen:
                seen.add(y)
                points.append(y)
                if parents is not None:
                    parents[y] = (x, g)
    return tuple(_Int(x + 1) for x in points)


# Sage reuses the named parent, including its orbit discovery order.
# Bound retained parents by the space for their transversals too.
_projective_parents = {}


def _projective(n, q, general):
    from _capacity import heap_figure
    from _sage_ff import FiniteField_ext, IntegerModRing_
    from sage_all import GAPError, _real_kind
    # Look up the supplied arguments before conversion. A real equal to
    # an integer can reuse its parent, but a string or a field cannot.
    key = (n, q, general)
    if key in _projective_parents:
        return _projective_parents[key]

    def degree(x):
        if isinstance(x, str):
            import re
            if not re.fullmatch(r"[+-]?[0-9]+", x.strip()):
                # An integral quotient can specify a field size but
                # is not an integer literal for constructing its field.
                ratio = re.fullmatch(r"([0-9]+)\s*/\s*([0-9]+)", x.strip())
                if ratio:
                    a, b = map(int, ratio.groups())
                    if b and a > b and a % b == 0:
                        raise TypeError("expected a field size literal")
                raise GAPError("expected a decimal integer")
            return int(x, 10)
        try:
            return _named_degree(x)
        except (TypeError, ValueError, OverflowError):
            raise GAPError("expected an integer") from None

    if _real_kind(n) is not None:
        raise GAPError("expected an exact dimension")
    dimension = degree(n)
    field = None
    if isinstance(q, (FiniteField_ext, IntegerModRing_)):
        if general:
            raise GAPError("PGL expects a field size")
        if not q.is_field():
            raise ValueError("expected a finite field")
        field, size = q, int(q.order())
    else:
        if general:
            size = degree(q)
        else:
            try:
                size = _named_degree(q)
            except (TypeError, ValueError, OverflowError):
                raise ValueError("expected a finite field size") from None
            if size != q or size < 0:
                raise ValueError("expected a finite field size")
        if _real_kind(q) is not None:
            raise GAPError("expected an exact field size")
    group = _Projective(dimension, size, general, field)
    if isinstance(n, str):
        group._matrix_degree = n
    cost = 1024 * group._n + 256 * group._n**2
    limit = heap_figure() // 16
    if cost <= limit:
        if sum(g._cache_cost for g in _projective_parents.values()) + cost > limit:
            _projective_parents.clear()
        group._cache_cost = cost
        _projective_parents[key] = group
    return group


class _Projective(_Named):
    def __init__(self, n, size, general, supplied):
        from _sage_ff import GF
        if n != 2 and not (n == 3 and size in (2, 3)):
            raise NotImplementedError("projective actions on lines and the planes over GF(2) and GF(3) only")
        degree = size + 1 if n == 2 else size**2 + size + 1
        _projective_budget("Projective points and generators", 1024 * degree)
        try:
            field = GF(size, 'a')
        except ValueError:
            from sage_all import GAPError
            raise GAPError("expected a prime power") from None
        gens = _line_generators(field, size, general) if n == 2 else _plane_generators(size, general)
        super().__init__([PermutationGroupElement._make(g) for g in gens],
                         domain=range(1, degree + 1), canonicalize=False)
        self._field = field if supplied is None or field.degree() == 1 else supplied
        self._domain = _ProjectiveDomain(self._n)
        self._generators = tuple(super().gens())
        self._matrix_degree = _Int(n)
        self._orbit_bases = {}
        self._traversal = None
        self._dimension = n
        self._general = general
        kind = "general" if general else "special"
        self._text = "The projective %s linear group of degree %d over %s" % (kind, n, self._field)
        self._simple = n == 3 or (size >= 4 and (not general or size % 2 == 0))

    __repr__ = PermutationGroup.__repr__
    __str__ = _Named.__repr__

    def __len__(self):
        return int(self.order())

    def base_ring(self):
        return self._field

    def is_simple(self):
        # In Sage 10.10 this query leaves the small symmetric and
        # alternating actions (through A5 on five points) unsifted.
        if self._n > 5:
            self._mark_sifted()
        return self._simple

    def matrix_degree(self):
        return self._matrix_degree

    def domain(self):
        return self._domain

    def gens(self):
        return self._generators

    def gen(self, i=None):
        if i is None:
            raise ValueError("you must specify which generator you want")
        return self.gens()[i]

    def _contains_images(self, im):
        if tuple(im) in self._gens:
            return True
        if any(i != x for i, x in enumerate(im)):
            self._mark_sifted()
        return super()._contains_images(im)

    def _action_images(self, g):
        if not g or isinstance(g, int) and g == 1:
            return list(range(self._n))
        combinat = _sys.modules.get("_sage_combinat")
        if combinat is not None and isinstance(g, combinat.Permutation):
            g = list(g)
        if isinstance(g, PermutationGroupElement):
            if g._labels() is not None:
                # (a permutation of labelled points acts by its labels, the projective points 1..n: a label
                # outside them is no element, SymmetricGroup(range(4))((0,1)) not in PGL(2,3))
                try:
                    return g._on({i + 1: i for i in range(self._n)})
                except KeyError:
                    raise ValueError("permutation of points outside the projective line") from None
            return _images(g, self._n, exact_domain=True)
        from sage_all import _c_long
        if isinstance(g, str):
            cycles = _parse_cycles(g, projective=True)
        elif isinstance(g, (tuple, list)):
            # Only a leading tuple introduces a sequence of cycles.
            # Otherwise a tuple is one cycle and a list gives images.
            if g and isinstance(g[0], tuple):
                cycles = g
            elif isinstance(g, tuple):
                cycles = [g]
            else:
                if len(g) > self._n:
                    raise AssertionError
                return _images([_c_long(x) for x in g], self._n, exact_domain=True)
        else:
            raise ValueError("invalid projective permutation")
        # Cycle entries assign images in order. Later assignments can
        # replace earlier ones, but the final map must be bijective.
        # Tuple singletons are ignored, string singletons are checked.
        im = list(range(self._n))
        for c in cycles:
            if len(c) < 2 and not isinstance(g, str):
                continue
            c = tuple(_c_long(x) for x in c)
            if any(x < 1 or x > self._n for x in c):
                raise ValueError("point outside the projective domain")
            for i, x in enumerate(c):
                im[x - 1] = c[(i + 1) % len(c)] - 1
        if len(set(im)) != self._n:
            raise ValueError("cycle images must form a permutation")
        return im

    def __contains__(self, g):
        try:
            im = self._action_images(g)
        except (ValueError, TypeError, AssertionError, OverflowError):
            return False
        return self._contains_images(im)

    def __call__(self, g, check=True):
        if isinstance(g, PermutationGroupElement) and g.parent() is self:
            return g
        im = self._action_images(g)
        if check and not self._contains_images(im):
            raise ValueError("permutation outside the projective group")
        return self._elt(im)

    def _mark_sifted(self):
        if self._traversal is None:
            # The small solvable groups use their polycyclic transversal
            # for a membership sift, but not for a fresh point stabilizer.
            self._traversal = (None if self._n <= 4 else 0, None)

    def _change_base(self, point):
        if self._traversal is None:
            self._traversal = (point, None)
            return
        # Conjugate the existing transversal to put point first. If t
        # relabels the original orbit, choose its representative u for
        # the preimage of point. The new relabeling is x -> t[u[x]].
        base, labels = self._traversal
        target = point if labels is None else labels.index(point)
        if target == (base if base is not None else 0):
            return
        # At most one saved relabeling per previously queried point.
        _projective_budget("Projective orbit labels", 32 * self._n * (len(self._orbit_bases) + 1))
        if labels is None:
            labels = range(self._n)
        if base is None:
            u = next(g for g in self._factors()[0] if g[0] == target)
            labels = tuple(labels[i] for i in u)
        else:
            parents = {}
            _projective_orbit([(~g)._im for g in self.gens()], base, parents)
            while target != base:
                target, edge = parents[target]
                labels = tuple(labels[i] for i in edge)
        self._traversal = (base, labels)

    def orbit(self, point, action="OnPoints"):
        if action != "OnPoints":
            return super().orbit(point, action)
        start = _pt(point) - 1
        if not 0 <= start < self._n:
            raise ValueError("point outside the domain")
        # Queries made before the chain was built keep their forward
        # order. Later ones retain the traversal at the time of the query.
        traversal = self._orbit_bases.setdefault(start, self._traversal)
        if traversal is None:
            return _projective_orbit(self._gens, start)
        base, labels = traversal
        if base is None:
            orbit = tuple(_Int(t[0] + 1) for t in self._factors()[0])
        else:
            orbit = _projective_orbit([(~g)._im for g in self.gens()], base)
        if labels is None:
            return orbit
        return tuple(_Int(labels[i - 1] + 1) for i in orbit)

    def random_element(self):
        element = super().random_element()
        self._mark_sifted()
        return element

    def orbits(self):
        return (_projective_orbit(self._gens, 0),)

    def _chain(self):
        if "chain" not in self._cache:
            # Transversals and their inverses, at most three levels on
            # the line (a projectivity fixing three points is trivial).
            _projective_budget("Projective transversals", 256 * self._n**2)
            levels = _projective_chain(self._gens)
            from math import prod
            if prod(len(t) for _, _, t in levels) != self.order():
                raise ArithmeticError("incomplete projective stabilizer chain")
            self._cache["chain"] = levels
        return self._cache["chain"]

    def stabilizer(self, point, action="OnPoints"):
        if action != "OnPoints":
            return super().stabilizer(point, action)
        point = _pt(point)
        if not 1 <= point <= self._n:
            raise ValueError("point outside the domain")
        if point != 1:
            # The engine supplies generators for other base points.
            h = super().stabilizer(point)
            group = _ProjectiveStabilizer(self, h.gens())
            group._cache["order"] = h.order()
            self._change_base(point - 1)
            return group
        _, gens, trans = self._chain()[1]
        self._change_base(0)
        group = _ProjectiveStabilizer(self, [self._elt(g) for g in gens])
        group._orbit = tuple(_Int(i + 1) for i in trans)
        return group

    def _factors(self):
        # The solvable actions use polycyclic order. S3 starts with
        # its rotations. A4 and S4 start with the normal four-group,
        # followed by the 3-cycles fixing 1, then a reflection for S4.
        if self._n <= 4:
            e = self.one()
            a, b = self.gens()
            if self._n == 3:
                factors = [[e, a*b, b*a], [e, a]]
            elif self._general:
                u, v = (b*a)**2, (a*b)**2
                c = v*b
                factors = [[e, u*v, u, v], [e, c, c*c], [e, a]]
            else:
                factors = [[e, ~a*b*a, a*b*~a, b], [e, ~a, a]]
            return [[g._im for g in factor] for factor in factors]
        return [list(t.values()) for _, _, t in self._chain()]

    def list(self):
        return list(iter(self))

    def __iter__(self):
        # Run the guard in iter(G), before list(G) asks for a length
        # hint and allocates its slots. A generator body starts too late.
        # For the estimate divide |GL| by the scalars, then
        # divide by the index of PSL in PGL.
        from math import gcd
        q = int(self._field.order())
        order = (self._n * (q**self._dimension - q))
        if self._dimension == 3:
            order *= q**3 - q**2
        if not self._general:
            order //= gcd(self._dimension, q - 1)
        _projective_budget("Projective group list", order * (256 + 32*self._n))
        return self._elements()

    def _elements(self):
        # Right action: the first transversal varies fastest.
        from itertools import product
        for factors in product(*reversed(self._factors())):
            g = factors[0]
            for h in factors[1:]:
                g = tuple(h[x] for x in g)
            yield self._elt(g)


class _ProjectiveStabilizer(_Subgroup):
    _orbit = None

    def domain(self):
        return _ProjectiveDomain(self._n)

    def gens(self):
        return tuple(super().gens())

    def orbit(self, point, action="OnPoints"):
        if action == "OnPoints" and self._orbit is not None and point in self._orbit:
            return self._orbit
        return super().orbit(point, action)

    def orbits(self):
        if self._orbit is None:
            return tuple(super().orbits())
        return ((_Int(1),), _projective_orbit(self._gens, 1))


def _projective_chain(gens):
    """Ordered Schreier-Sims transversals for the enumeration of projective and other insoluble groups.

    The engine handles membership and order. Its randomized strong
    generators need not give the same transversals as Sage's lists.
    Here the base is increasing, edges follow inverse generators, and
    Schreier generators are sifted in reverse point discovery order.
    """
    levels = []
    one = tuple(range(len(gens[0])))

    def inverse(g):
        r = [0] * len(g)
        for i, x in enumerate(g):
            r[x] = i
        return tuple(r)

    def extend(i, new):
        if not new:
            return
        first = next(j for j in one if any(g[j] != j for g in new))
        if i == len(levels) or first < levels[i][0]:
            # Inserting an earlier base point leaves all old generators
            # in its stabilizer. They still act on newly reached points.
            old = [] if i == len(levels) else list(levels[i][1])
            levels.insert(i, (first, old, {first: one}))
        b, strong, trans = levels[i]
        start = len(strong)
        strong.extend(new)
        edges = [inverse(g) for g in strong]
        # (one at a time: each generator's orbit is complete before the next one's)
        for g in new:
            if g[b] == b:
                extend(i + 1, [g])

        points = list(trans)
        before = len(points)
        for j, p in enumerate(points):
            for g in edges[start if j < before else 0:]:
                if g[p] not in trans:
                    trans[g[p]] = tuple(g[x] for x in trans[p])
                    points.append(g[p])

        # u_p g u_(p^g)^(-1) fixes b. Sift through lower levels and
        # extend only on a nonidentity residue, so each step grows the chain.
        for j in reversed(range(len(points))):
            p = points[j]
            for g in edges[start if j < before else 0:]:
                back = inverse(trans[g[p]])
                r = tuple(back[g[x]] for x in trans[p])
                for c, _, reps in levels[i + 1:]:
                    if r[c] not in reps:
                        break
                    if r[c] != c:
                        back = inverse(reps[r[c]])
                        r = tuple(back[x] for x in r)
                if r != one:
                    extend(i + 1, [r])

    extend(0, gens)
    return levels


def PSL(n, q):
    """PSL(n, q) acting on projective points.

    EXAMPLES::

        sage: PSL(2, 7).order(), PSL(2, 11).is_simple()
        (168, True)
    """
    return _projective(n, q, False)


def PGL(n, q):
    """PGL(n, q) acting on projective points.

    EXAMPLES::

        sage: PGL(2, 5).order()
        120
    """
    return _projective(n, q, True)


def AGL1(p):
    """AGL(1, p) = {x -> ax + b} on the p points of F_p (Sagebrush)

    EXAMPLES::

        sage: from sage_permgroup import AGL1  # sagebrush only
        sage: AGL1(5).order()  # sagebrush only
        20
    """
    p = _named_degree(p)
    return _named("agl1", p, _Named, "The affine group AGL(1, %d) as a permutation group" % int(p))


def DiCyclicGroup(n):
    """The dicyclic group of order 4n, acting on two 2-power cycles
    and one cycle for the odd part of n when nontrivial.
    """
    from _sage_characters import admit
    n = _named_degree(n)
    if n < 2:
        raise ValueError("expected n >= 2")
    admit("Dicyclic group", 4*n*128)
    m = 2 * (n & -n)
    a = [tuple(range(1, m+1)), tuple(range(m+1, 2*m+1))]
    b = [(i+1, m+1+(-i)%m, i+1+m//2, m+1+(m//2-i)%m) for i in range(m//2)]
    start, q = 2*m+1, 2*n//m
    if q > 1:
        a.append(tuple(range(start, start+q)))
        b.extend((start+j, start+q-1-j) for j in range(q//2))
    group = _Named([a, b])
    group._dicyclic = True
    group._text = "Dicyclic group of order %d as a permutation group" % (4*n)
    return group


def QuaternionGroup():
    group = DiCyclicGroup(2)
    group._text = "Quaternion group of order 8 as a permutation group"
    return group


def KleinFourGroup():
    """The Klein four group as a permutation group.

    EXAMPLES::

        sage: KleinFourGroup(), KleinFourGroup().gens()
        (The Klein 4 group of order 4, as a permutation group, ((3,4), (1,2)))
    """
    # (Sage's Klein four group: <(3,4), (1,2)>, which contains (1,2),
    # B102-1)
    G = PermutationGroup(["(3,4)", "(1,2)"])
    G.__class__ = _Named
    G._text = "The Klein 4 group of order 4, as a permutation group"
    return G


class TransitiveGroup(_Named):
    """The transitive group nTk: number k of degree n in the standard
    numbering (degrees up to 13, and 17, 19, 23).  Sagebrush computed these groups itself
    (engine/group); the numbering and the names were matched against GAP's
    transitive groups library.

    A recorded deviation: each group is conjugate in S_n to Sage's
    TransitiveGroup(n, k) (the same group up to relabelling the points),
    but it has its own generators, so membership of a given permutation can
    differ.  The degrees up to 4 are Sage's own groups.  There is one group
    of degree 0.

    EXAMPLES::

        sage: PermutationGroupElement('(1,2,3,4)') in TransitiveGroup(4, 1)
        True
        sage: G = TransitiveGroup(5, 3); G
        Transitive group number 3 of degree 5
        sage: G.order(), G.gens()
        (20, ((1,3,4,5,2), (1,2)(3,5), (1,4,3,2)))
        sage: TransitiveGroup(23, 5).order()
        10200960
    """

    def __new__(cls, n, k):
        n, k = _named_degree(n, double=True), _named_degree(k, double=True)
        if n == 0:
            if k != 1:
                raise ValueError("the only transitive group of degree 0 is number 1")
            r = {"gens": [], "name": "1", "order": "1"}
        else:
            r = _call("transitive_group", n=n, k=k)
        # (Sage's copies of C4 and D4, whose blocks are {1,3} and {2,4})
        gens = {(4, 1): ["(1,2,3,4)"], (4, 3): ["(1,2,3,4)", "(1,3)"]}.get((n, k)) or [
            PermutationGroupElement._make(g) for g in r["gens"]]
        G = object.__new__(cls)
        PermutationGroup.__init__(G, gens, domain=range(1, n + 1), canonicalize=False)
        G._text = "Transitive group number %d of degree %d" % (k, n)
        G._n, G._k, G._name = n, k, r["name"]
        G._order_str = r["order"]
        return G

    def __init__(self, n, k):
        pass

    def transitive_number(self):
        """k, for the group nTk.

        EXAMPLES::

            sage: TransitiveGroup(8, 47).transitive_number()  # sagebrush only
            47
        """
        return _Int(self._k)

    def transitive_label(self):
        """The label nTk.

        EXAMPLES::

            sage: TransitiveGroup(8, 47).transitive_label()  # sagebrush only
            '8T47'
        """
        return "%dT%d" % (self._n, self._k)

    def name(self):
        """The name in the transitive groups library, e.g. 'F(5) = [5]4 = 5:4'.

        EXAMPLES::

            sage: TransitiveGroup(5, 3).name()  # sagebrush only
            'F(5) = 5:4'
        """
        return self._name


class TransitiveGroups:
    """The transitive groups of degree n, up to conjugacy (n <= 13 or n = 17, 19, 23).

    EXAMPLES::

        sage: TransitiveGroups(6)
        Transitive Groups of degree 6
        sage: TransitiveGroups(6).cardinality(), len(TransitiveGroups(8))
        (16, 50)
    """

    def __init__(self, n):
        if n is None:
            raise TypeError("a degree is needed")
        self._n = _named_degree(n, double=True)
        self._count = 1 if self._n == 0 else _call("transitive_group", n=self._n)

    def __repr__(self):
        return "Transitive Groups of degree %d" % self._n

    def cardinality(self):
        """The number of transitive groups of the degree.

        EXAMPLES::

            sage: [TransitiveGroups(n).cardinality() for n in range(1, 12)]
            [1, 1, 2, 5, 5, 16, 7, 50, 34, 45, 8]
        """
        return _Int(self._count)

    def __len__(self):
        return self._count

    def __getitem__(self, k):
        return TransitiveGroup(self._n, k)

    def list(self):
        """The groups, by number.

        EXAMPLES::

            sage: TransitiveGroups(3).list()
            [Transitive group number 1 of degree 3, Transitive group number 2 of degree 3]
        """
        return [*self]

    def __iter__(self):
        return (TransitiveGroup(self._n, k) for k in range(1, self._count + 1))

    def __contains__(self, G):
        return isinstance(G, TransitiveGroup) and G._n == self._n


class _GaloisLog:
    # (not a lambda: the group must be picklable, its subgroups refer to it)
    def __init__(self, lines):
        self._lines = lines

    def __call__(self):
        print("\n".join(self._lines))


def galois_group(f, proof=None):
    """The Galois group of an irreducible polynomial over QQ (degree <= 13, or 17, 19, 23),
    given by its integer coefficients (constant term first), as a
    TransitiveGroup.  G.proven tells whether every step was proven
    (proof=None proves the steps that are cheap to prove, proof=True all of
    them, however long that takes, raising an error when a step cannot be
    proven, proof=False none); G.galois_log() says
    how the group was found.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: from sage_permgroup import galois_group  # sagebrush only
        sage: galois_group(x^4 - 2)  # sagebrush only
        Transitive group number 3 of degree 4
        sage: galois_group(x^5 - x - 1).order()  # sagebrush only
        120
    """
    c = [str(a) for a in f]
    r = _call("galois_group", f=",".join(c), proof=proof)
    G = TransitiveGroup(r["n"], r["k"])
    G.proven = r["proven"]
    G.galois_log = _GaloisLog(r["log"])
    return G
