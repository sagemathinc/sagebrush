"""MATLAB's patterns (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call): the class pattern, the
functions that make one, and the text functions given one.

A pattern is an array of trees of Node, which never change.  A tree becomes one regular expression of Python's re
(_Compiler), for the characters of the text it is applied to: the letters and digits are Unicode's (categories L and Nd),
so the classes list those of the text that are outside ASCII.  Where MathWorks' pages leave open which match is taken,
the function refuses (_spans): when the order of the alternatives of | changes the matches, and when an empty match
follows another match directly before the end of the text."""

import itertools as _itertools
import math as _math
import re as _re
import unicodedata as _ud

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, _err
from _matlab_fn import bi, bs, overload


class _More:
    """lib/_matlab_more.py, loaded at the first use of one of its functions, so that this file's import replaces no stub"""

    def __getattr__(self, name):
        import _matlab_more
        return getattr(_matlab_more, name)


_t = _More()
_INF = float("inf")
# (Unicode's property White_Space: whitespaceBoundary's page lists some of them)
_SPACE = "\t\n\v\f\r \x85\xa0\u1680" + "".join(map(chr, range(0x2000, 0x200b))) + "\u2028\u2029\u202f\u205f\u3000"


class Node:
    """a part of a pattern: its kind, what it holds, and its parts"""
    __slots__ = ("kind", "v", "kids")

    def __init__(self, kind, v=None, kids=()):
        self.kind, self.v, self.kids = kind, v, tuple(kids)


def _quoted(s):
    return '"%s"' % _m._newlines_shown(s).replace('"', '""')


def _shown(n):
    """a part as the display writes it"""
    k, v = n.kind, n.v
    if k == "lit":
        return _quoted(v)
    if k == "cat":
        return " + ".join("(%s)" % _shown(x) if x.kind == "or" else _shown(x) for x in n.kids)
    if k == "or":
        return " | ".join(_shown(x) for x in n.kids)
    if k in ("mask", "named"):
        return v[0]
    if k in ("run", "bound", "look"):
        name, args, neg = v[0], [_shown(x) for x in n.kids] + v[1], k != "run" and v[2]
        return ("~" if neg else "") + name + ("(%s)" % ",".join(args) if args else "")
    # (the rest: the function's name, the parts, the other arguments as written)
    return "%s(%s)" % (v[0], ",".join([_shown(x) for x in n.kids] + v[1]))


def _has(n, kinds):
    return n.kind in kinds or any(_has(x, kinds) for x in _parts(n))


def _parts(n):
    """the trees in n: its own, and what wildcardPattern's Except names"""
    return list(n.kids) + ([n.v[5]] if n.kind == "run" and len(n.v) > 5 else [])


# ------------------------------------------------------------------ a pattern as a regular expression


def _refused(what):
    return _err("%s is not supported in Sagebrush." % what)


def _set_of(chars):
    return "[" + "".join(_re.escape(c) for c in chars) + "]"


def _times(lo, hi):
    if hi == _INF:
        return "*" if lo == 0 else "+" if lo == 1 else "{%d,}" % lo
    return "{%d}" % lo if lo == hi else "{%d,%d}" % (lo, hi)


class _Compiler:
    """the regular expression of a tree, for text whose characters outside ASCII are others; order: for some of the |, by
    the id of their node, the order of the alternatives"""

    def __init__(self, others, order=None):
        self.order, self.groups = order or {}, 0
        letters = "".join(c for c in others if _ud.category(c)[0] == "L")
        digits = "".join(c for c in others if _ud.category(c) == "Nd")
        e = _re.escape
        self.sets = {"letters": "[a-zA-Z%s]" % e(letters), "digits": "[0-9%s]" % e(digits),
                     "alphanumerics": "[a-zA-Z0-9%s]" % e(letters + digits), "whitespace": _set_of(_SPACE), "any": r"[\s\S]"}

    def group(self):
        self.groups += 1
        return "_g%d" % self.groups

    def of(self, n):
        k, v = n.kind, n.v
        if k == "lit":
            return _re.escape(v)
        if k == "cat":
            return "".join(self.of(x) for x in n.kids)
        if k == "or":
            # (no alternative at all, an empty array of patterns, matches nothing)
            return "(?:%s)" % "|".join(self.of(n.kids[j]) for j in self.order.get(id(n), range(len(n.kids)))) if n.kids else "(?!)"
        if k == "run":
            return self.unit(v) + _times(v[3], v[4]) + ("?" if v[2] == "any" else "")
        if k == "list":
            return _set_of(v[2]) if len(v) == 3 else "[%s-%s]" % (_re.escape(v[2]), _re.escape(v[3]))
        if k == "rep":
            return "(?:%s)%s%s" % (self.of(n.kids[0]), _times(v[2], v[3]), "" if v[4] else "?")
        if k == "case":
            return "(?%s:%s)" % ("i" if v[2] else "-i", self.of(n.kids[0]))
        if k in ("mask", "named"):
            return "(?:%s)" % self.of(n.kids[0])
        if k == "bound":
            return self.bound(v[3], v[4], v[2])
        if k == "look":
            return self.behind(n.kids[0], v[2]) if v[3] else "(?%s%s)" % ("!" if v[2] else "=", self.of(n.kids[0]))
        if k == "poss":
            return self.possessive(n.kids[0])
        return self.expression(v)

    def unit(self, v):
        """one character of a run: wildcardPattern's Except (v[5]) is one that must not match there"""
        return "(?:(?!%s)%s)" % (self.of(v[5]), self.sets[v[2]]) if len(v) > 5 else self.sets[v[2]]

    def bound(self, what, side, neg):
        if what in ("text", "line"):
            start = r"\A" if what == "text" else r"(?:\A|(?<=\n))"
            end = r"\Z" if what == "text" else r"(?:\Z|(?=\n))"
            r = start if side == "start" else end if side == "end" else "(?:%s|%s)" % (start, end)
            return "(?!%s)" % r if neg else r
        x = self.sets[what]
        before, after, not_before, not_after = "(?<=%s)" % x, "(?=%s)" % x, "(?<!%s)" % x, "(?!%s)" % x
        start, end = not_before + after, before + not_after
        if not neg:
            return start if side == "start" else end if side == "end" else "(?:%s|%s)" % (start, end)
        if side == "start":
            return "(?:%s|%s)" % (before, not_after)
        if side == "end":
            return "(?:%s|%s)" % (not_before, after)
        return "(?:%s%s|%s%s)" % (before, after, not_before, not_after)

    def possessive(self, n):
        while n.kind in ("mask", "named"):
            n = n.kids[0]
        if n.kind in ("lit", "list", "bound", "look", "poss") or n.kind == "run" and n.v[3] == n.v[4]:
            # (it matches in one way only)
            return self.of(n)
        if n.kind == "run" and n.v[4] == _INF and n.v[2] != "any":
            # (all the characters there are: none of them follows)
            return self.of(n) + "(?!%s)" % self.sets[n.v[2]]
        # (a lookahead is never entered again: what it matched, matched as text)
        g = self.group()
        return "(?=(?P<%s>%s))(?P=%s)" % (g, self.of(n), g)

    def behind(self, n, neg):
        parts = list(dict.fromkeys(self.tails(n, True)))
        if "" in parts:
            return "(?!)" if neg else ""
        if neg:
            return "".join("(?<!%s)" % p for p in parts)
        return "(?:%s)" % "|".join("(?<=%s)" % p for p in parts)

    def tails(self, n, first):
        """expressions of one length each, one of which matches before a position where, and only where, n does.  first:
        nothing of the pattern is before n, so that n's repetitions but the fewest it needs can be left out"""
        k, v = n.kind, n.v
        if k in ("mask", "named"):
            return self.tails(n.kids[0], first)
        if k == "or":
            return [p for x in n.kids for p in self.tails(x, first)]
        if k == "case":
            return [p and "(?%s:%s)" % ("i" if v[2] else "-i", p) for p in self.tails(n.kids[0], first)]
        if k == "cat":
            out = [""]
            for x in n.kids:
                out = self.product(out, self.tails(x, first and out == [""]))
            return out
        if k in ("run", "rep"):
            lo, hi = (v[3], v[4]) if k == "run" else (v[2], v[3])
            if first:
                hi = lo
            if hi == _INF or hi - lo > 100:
                raise _refused("lookBehindBoundary of a pattern with a repetition of any length after its beginning")
            if k == "run":
                return [self.unit(v) + "{%d}" % j if j else "" for j in range(lo, hi + 1)]
            if lo > 100:
                raise _refused("lookBehindBoundary of a pattern repeated more than 100 times")
            out, power = [], [""]
            for j in range(hi + 1):
                if j >= lo:
                    out += power
                if j < hi:
                    power = self.product(power, self.tails(n.kids[0], first and j == 0))
            return out
        if k == "poss" and n.kids[0].kind not in ("lit", "list"):
            raise _refused("lookBehindBoundary of a possessivePattern")
        return [self.of(n)]

    def product(self, a, b):
        if len(a) * len(b) > 1000:
            raise _refused("lookBehindBoundary of a pattern that matches text of so many different lengths")
        return [x + y for x in a for y in b]

    def expression(self, v):
        """regexpPattern's: MATLAB's regular expression, its groups without a number, or with names of their own where the
        expression refers to them"""
        _, _, text, opts = v
        flags = "s" if not opts.get("DotExceptNewline") else ""
        line = opts.get("Anchors") == "line"
        if opts.get("IgnoreCase"):
            flags += "i"
        if line:
            flags += "m"
        # (tokens are the outermost groups', for \\1 as in regexp)
        p = _m._regex(_m._outer_tokens(text))
        lead = _re.match(r"\(\?([a-zA-Z]+)\)", p)
        if lead:
            if set(lead.group(1)) - set("ism"):
                raise _refused("regexpPattern with (?%s)" % lead.group(1))
            line = line or "m" in lead.group(1)
            flags = "".join(sorted(set(flags + lead.group(1))))
            p = p[lead.end():]
        toks = list(_PARTS.finditer(p))
        refs = any(_re.match(r"\\[1-9]|\(\?P=", m.group()) for m in toks)
        names, count, out = {}, 0, []
        for m in toks:
            s = m.group()
            if s.startswith("(?#"):
                continue
            if s == "(" or s.startswith("(?P<"):
                count += 1
                names[str(count)] = g = self.group() if refs else None
                if s != "(":
                    names[s[4:-1]] = g
                s = "(?P<%s>" % g if refs else "(?:"
            elif s[0] == "\\" and s[1] in "123456789" or s.startswith("(?P="):
                g = names.get(s[1:] if s[0] == "\\" else s[4:-1])
                if g is None:
                    raise _refused("regexpPattern with a reference to a token that is not before it")
                s = "(?P=%s)" % g
            elif s.startswith("(?") and (s[2:3] not in ":=!<>" and not _re.match(r"\(\?[ism]*(-[ism]+)?:", s)):
                raise _refused("regexpPattern with %s" % s)
            elif s == "$" and not line:
                # (the end of the text, not also the place before a last newline, as in Python)
                s = r"\Z"
            out.append(s)
        return "(?%s:%s)" % (flags, "".join(out)) if flags else "(?:%s)" % "".join(out)


# (the parts of an expression that expression() looks at; any other character is one of its own)
_PARTS = _re.compile(r"\\[1-9][0-9]*|\\[\s\S]|\[\^?\]?(?:\\[\s\S]|[^\]\\])*\]|\(\?#[^)]*\)|\(\?P[<=][^>)]*[>)]|\(\?<?[=!]|\(\?[a-zA-Z-]*[:)]|\(\?[\s\S]?|[\s\S]")


def _without_space(p):
    """an expression without what FreeSpacing=true ignores: white space, and comments from # to the end of the line"""
    out, comment = [], False
    for m in _PARTS.finditer(p):
        s = m.group()
        if comment:
            comment = "\n" not in s
        elif s == "#":
            comment = True
        elif not s.isspace():
            out.append(s)
    return "".join(out)


def _others(texts):
    """the characters outside ASCII in the texts, sorted"""
    return "".join(sorted({c for t in texts if t is not None and not t.isascii() for c in t if c > "\x7f"}))


def _regex(expr):
    try:
        return _re.compile(expr)
    except NotImplementedError as e:
        raise _err("This pattern is not supported in Sagebrush: %s" % e)
    except (_re.error, OverflowError) as e:
        raise _err("This pattern is not supported in Sagebrush: its regular expression is not valid (%s)." % e)


def _lead(n):
    """the text that every match of a tree begins with, whatever the case; None where it isn't known"""
    while n.kind in ("mask", "named", "case", "cat"):
        n = n.kids[0]
    return n.v.casefold() if n.kind == "lit" else None


def _rivals(kids):
    """the alternatives of a | whose order can matter, as lists of their numbers: those of different lists never match at
    one place.  None: where each is one character"""
    if all(x.kind == "list" or x.kind == "lit" and len(x.v) == 1 or x.kind == "run" and x.v[3] == x.v[4] == 1 for x in kids):
        return []
    leads = [_lead(x) for x in kids]
    if None in leads:
        return [list(range(len(kids)))]
    out, root = [], None
    for j in sorted(range(len(kids)), key=lambda j: leads[j]):
        if root is not None and leads[j].startswith(root):
            out[-1].append(j)
        else:
            root = leads[j]
            out.append([j])
    return [g for g in out if len(g) > 1]


_MOST_ORDERS = 256


def _orders(nodes, fixed):
    """every choice of an order for the | in the trees that could give another match than theirs, as _Compiler takes them.
    A | that is tried once matches by the first alternative that fits: each of the rivals comes first in one of the orders.
    One that is tried again in the same match, in a repetition, gets every order.  fixed: a node whose order is given"""
    seen = {}

    def walk(n, again, tells):
        # (tells: the order can show here.  Not in a lookahead or an Except, which take no text, but in a possessivePattern
        # of theirs)
        if n.kind == "bound":
            return
        tells = tells and n.kind not in ("look", "run") or n.kind == "poss"
        if n.kind == "or" and n is not fixed and tells:
            seen[id(n)] = (n, again or id(n) in seen)
        for x in _parts(n):
            walk(x, again or n.kind == "rep" and n.v[3] > 1, tells)
    for n in nodes:
        walk(n, False, True)
    out = [{}]
    for n, again in seen.values():
        groups = _rivals(n.kids)
        if not groups:
            continue
        ways = []
        if again:
            size = _m._prod([_math.factorial(len(g)) for g in groups])
            if size <= _MOST_ORDERS:
                for perms in _itertools.product(*(_itertools.permutations(g) for g in groups)):
                    o = list(range(len(n.kids)))
                    for g, q in zip(groups, perms):
                        for at, j in zip(sorted(g), q):
                            o[at] = j
                    ways.append(o)
        else:
            size = max(map(len, groups))
            for k in range(size):
                first = [g[k] for g in map(sorted, groups) if k < len(g)]
                ways.append(first + [j for j in range(len(n.kids)) if j not in first])
        if size * len(out) > _MOST_ORDERS:
            raise _err("This pattern has so many alternatives that can match at one place that Sagebrush can't check whether their order "
                       "matters, which MATLAB's documentation leaves open: not supported in Sagebrush.")
        out = [{**o, id(n): w} for o in out for w in ways]
    return out


def _open_order(at):
    return _err("Two alternatives of the pattern match different text%s, and MATLAB's documentation does not say "
                "which of them | takes: not supported in Sagebrush." % ("" if at is None else " at character %d" % (at + 1)))


class _Finder:
    """one pattern, or several of which the first that matches counts, made ready for the texts of a call.  ordered: the
    function's page says that the first listed wins"""

    def __init__(self, nodes, texts, fold=False, ordered=False):
        self.nodes, self.others = nodes, _others(texts)
        self.fold, self.tree = fold, nodes[0] if len(nodes) == 1 else Node("or", None, nodes)
        self.fixed = self.tree if ordered and len(nodes) != 1 else None
        self.rx = self.make()
        self.flips = None

    def wrap(self, e):
        return "(?i:%s)" % e if self.fold else e

    def make(self, form="%s", order=None):
        return _regex(form % self.wrap(_Compiler(self.others, order).of(self.tree)))

    def all_orders(self, form="%s"):
        orders = _orders([self.tree], self.fixed)
        return [self.make(form, o) for o in orders] if len(orders) > 1 else []

    def tests(self, form):
        """regular expressions that say whether the pattern matches: they agree whatever the order of its alternatives, or
        the function refuses.  (Only the order in a possessivePattern can matter)"""
        return (_has(self.tree, ("poss",)) and self.all_orders(form)) or [self.make(form)]

    def find(self, t, i=0):
        """the [start, end) of the first match in t from i on, or None"""
        m = self.rx.search(t, i)
        if m is None and not _has(self.tree, ("poss",)):
            return None
        if self.flips is None:
            self.flips = self.all_orders()
        for r in self.flips:
            f = r.search(t, i)
            if (m and m.span()) != (f and f.span()):
                raise _open_order(min(x.start() for x in (m, f) if x))
        return m.span() if m else None

    def spans(self, t):
        """every match, from the left, none overlapping another"""
        out, i, last = [], 0, -1
        while i <= len(t):
            s = self.find(t, i)
            if s is None:
                break
            if s[0] == s[1] == last:
                if last == len(t):
                    # (at the end of the text it is none, as regexpPattern's page shows)
                    break
                raise _err("The pattern matches empty text directly after another match, at character %d, and MATLAB's documentation does "
                           "not say whether that is a match: not supported in Sagebrush." % (s[0] + 1))
            out.append(s)
            i, last = (s[1], s[1]) if s[1] > s[0] else (s[1] + 1, -1)
        return out


# ------------------------------------------------------------------ the class


class Pattern(_m.ValueObj):
    """a pattern array: a, its trees"""
    __slots__ = ("a", "shape")
    mclass = "pattern"

    def __init__(self, nodes, shape=(1, 1)):
        self.a = np.empty(len(nodes), dtype=object)
        for k, n in enumerate(nodes):
            self.a[k] = n
        self.shape = _m._canon_dims(shape)

    def _like(self, items, shape):
        return Pattern(list(items), shape)

    def copy(self):
        return Pattern(list(self.a), self.shape)

    @property
    def fill(self):
        # (an element that a growth leaves without a value: refused where it is used, _nodes and blocks)
        return Node("unset")

    def convert(self, v):
        nodes, dims = _nodes(v, "pattern")
        return Pattern(nodes, dims)

    def brief(self, in_cell):
        s = "%s pattern" % _m._dimstr(self.shape)
        return s if in_cell else "[%s]" % s

    def equal(self, other, nan_equal):
        raise _refused("Comparing patterns")

    def operator(self, name, a, b):
        if name == "not":
            return not_(a)
        if name in ("plus", "or"):
            return _joined(name, a, b)
        raise _err("Operator '%s' is not supported for operands of type 'pattern'." % {"uminus": "-", "colon": ":"}.get(name, _m._OPSYM.get(name, name)))

    def one(self):
        if len(self.a) != 1:
            raise _err("Dot indexing is not supported for an array of patterns: index one of them first.")
        return self.a[0]

    def blocks(self):
        if len(self.a) != 1:
            raise _refused("Displaying an array of patterns")
        n = _nodes(self, "pattern")[0][0]
        top = n.kind == "named"
        body = ["  Matching%s:" % (" " + n.v[0] if top else ""), "    " + _shown(n.kids[0] if top else n)]
        rows = []
        _names([n], 0, rows)
        if rows:
            w = max(len(r[0]) for r in rows)
            body += ["  Using named patterns:", "\n".join("    %s: %s" % (r[0].ljust(w), r[1]) for r in rows)]
        if _has(n, ("mask",)):
            body.append("  Show all details")
        elif _described(n):
            body.append("  Show more details")
        return ["  pattern"], body, True

    def getprop(self, name):
        n = self.one()
        if n.kind == "named" and n.v[0] == name:
            return self.copy()
        for x in _inside(n.kids if n.kind == "named" else [n]):
            if x.v[0] == name:
                return Pattern([x])
        raise _err("Unrecognized method, property, or field '%s' for class 'pattern'." % name, "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        n = self.one()
        self.getprop(name)
        nodes, _ = _nodes(v, "pattern")
        if len(nodes) != 1:
            raise _err("A named pattern can only be given one pattern.")
        new = nodes[0]
        if new.kind == "named" and new.v[0] == name:
            new = new.kids[0]
        if n.kind == "named" and n.v[0] != name:
            return Pattern([Node("named", n.v, [_changed(n.kids[0], name, new)])])
        return Pattern([_changed(n, name, new)])


def _inside(nodes):
    """the named patterns in the trees that are not in another named one, nor masked"""
    out = []
    for n in nodes:
        if n.kind == "named":
            out.append(n)
        elif n.kind != "mask":
            out += _inside(n.kids)
    return out


def _changed(n, name, new):
    if n.kind == "named":
        return Node("named", n.v, [new]) if n.v[0] == name else n
    if n.kind == "mask" or not n.kids:
        return n
    return Node(n.kind, n.v, [_changed(x, name, new) for x in n.kids])


def _described(n):
    return n.kind == "named" and n.v[1] is not None or any(_described(x) for x in n.kids)


def _names(nodes, depth, rows):
    """the display's list of named patterns, (name, expression or description), those in another one under it"""
    seen = set()
    for n in _inside(nodes):
        row = ("  " * depth + n.v[0], n.v[1] if n.v[1] is not None else _shown(n.kids[0]))
        if row in seen:
            continue
        seen.add(row)
        rows.append(row)
        if n.v[1] is None:
            _names(n.kids, depth + 1, rows)


def _nodes(v, name, what="the pattern"):
    """the trees of a pattern, or of text, and their size"""
    if type(v) is Pattern:
        if any(n.kind == "unset" for n in v.a):
            raise _refused("An element of a pattern array that was given no value")
        return list(v.a), v.shape
    texts, dims, _ = _t._texts(v, name, what)
    return [Node("lit", s) for s in texts], dims


def _joined(name, a, b):
    """a + b or a | b, element by element"""
    for x in (a, b):
        if type(x) not in (Pattern, Str, StrArr, Char, Cell):
            raise _err("Operator '%s' is not supported for operands of type 'pattern' and '%s'." % ("+" if name == "plus" else "|", _m.class_(x)))
    A, da = _nodes(a, "pattern")
    B, db = _nodes(b, "pattern")
    kind = "cat" if name == "plus" else "or"
    pairs, dims = _m._str_pairs(A, tuple(da), B, tuple(db))
    return Pattern([Node(kind, None, [y for x in p for y in (x.kids if x.kind == kind else (x,))]) for p in pairs], dims)


def or_(a, b):
    """a | b, one of them a pattern or a string (lib/_matlab.py or_)"""
    if not {type(a), type(b)} & {Pattern, Str, StrArr}:
        # (neither: the error of | for a value that isn't logical)
        _m._logical_arr(a, "or"), _m._logical_arr(b, "or")
    return _joined("or", a, b)


def not_(p):
    """~p of a boundary (lib/_matlab.py not_)"""
    out = []
    for n in _nodes(p, "~")[0]:
        if n.kind not in ("bound", "look"):
            raise _err("The operator ~ negates boundary patterns only, such as digitBoundary and lookAheadBoundary.")
        out.append(Node(n.kind, n.v[:2] + (not n.v[2],) + n.v[3:], n.kids))
    return Pattern(out, p.shape)


# (reshape, permute and the like move its elements)
_m._DATE_CLASSES.append("pattern")


@overload(Pattern, "upper", "lower")
def cased_(nargout, *args):
    raise _refused("upper or lower of a pattern")


# ------------------------------------------------------------------ the functions that make patterns


def _count_arg(v, name, most=False):
    """a nonnegative integer, or for the most Inf"""
    if _m._istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or _m._arr(v).dtype.kind in "bc":
        raise _err("%s: the numbers of matches must be nonnegative integer scalars." % name)
    x = _m._scalar(v)
    if most and x == _INF:
        return x
    if not (x >= 0 and x == x // 1 and x < _INF):
        raise _err("%s: the numbers of matches must be nonnegative integers%s." % (name, ", the largest Inf or an integer" if most else ""))
    return int(x)


def _range_args(args, name, default):
    """(fewest, most, the arguments as the display writes them) of name(...), name(N) or name(min, max)"""
    if not args:
        return default + ([],)
    lo = _count_arg(args[0], name)
    hi = _count_arg(args[1], name, True) if len(args) > 1 else lo
    if lo > hi:
        raise _err("%s: the smallest number must not be larger than the largest." % name)
    return lo, hi, ["Inf" if x == _INF else "%d" % x for x in ((lo, hi) if len(args) > 1 else (lo,))]


def _run(name, what, args, default=(1, _INF)):
    lo, hi, shown = _range_args(args, name, default)
    return Pattern([Node("run", (name, shown, what, lo, hi))])


@bs("digitsPattern")
def digitsPattern_(n=None, most=None):
    """digitsPattern, digitsPattern(N), digitsPattern(min, max): one or more digits, N, or min to max, as many as there are"""
    return _run("digitsPattern", "digits", [x for x in (n, most) if x is not None])


@bs("lettersPattern")
def lettersPattern_(n=None, most=None):
    """lettersPattern, lettersPattern(N), lettersPattern(min, max): letters, as digitsPattern's digits"""
    return _run("lettersPattern", "letters", [x for x in (n, most) if x is not None])


@bs("alphanumericsPattern")
def alphanumericsPattern_(n=None, most=None):
    """alphanumericsPattern, alphanumericsPattern(N), alphanumericsPattern(min, max): letters and digits"""
    return _run("alphanumericsPattern", "alphanumerics", [x for x in (n, most) if x is not None])


@bs("whitespacePattern")
def whitespacePattern_(n=None, most=None):
    """whitespacePattern, whitespacePattern(N), whitespacePattern(min, max): white space"""
    return _run("whitespacePattern", "whitespace", [x for x in (n, most) if x is not None])


@bs("wildcardPattern")
def wildcardPattern_(*args):
    """wildcardPattern, wildcardPattern(N), wildcardPattern(min, max): any characters, as few as possible, also none;
    with Except=pat, none that pat, a pattern of one character, matches"""
    name = "wildcardPattern"
    if not (len(args) >= 2 and _m._istext(args[-2]) and (_m._text(args[-2]) or "").lower() == "except"):
        if len(args) > 2:
            raise _err("Too many input arguments.")
        return _run(name, "any", args, (0, _INF))
    nodes, _ = _nodes(args[-1], name)
    if len(args) > 4:
        raise _err("Too many input arguments.")
    if len(nodes) != 1 or not _one_character(nodes[0]):
        raise _refused("wildcardPattern with an Except that isn't a pattern of single characters")
    n = _run(name, "any", args[:-2], (0, _INF)).a[0]
    return Pattern([Node("run", (name, n.v[1] + ["Except=" + _shown(nodes[0])]) + n.v[2:] + (nodes[0],))])


def _one_character(n):
    """whether what a pattern matches is a set of characters, one at a time, or a run of any length of them"""
    if n.kind in ("or", "mask", "named", "case"):
        return all(_one_character(x) for x in n.kids)
    return n.kind == "list" or n.kind == "lit" and len(n.v) == 1 or n.kind == "run" and n.v[2] != "any" and n.v[3] == 1


def _word(v, name, what):
    s = _m._text(v) if _m._istext(v) else None
    if s is None:
        raise _err("%s: %s must be a string scalar or a character vector." % (name, what))
    return s


@bs("characterListPattern")
def characterListPattern_(chars, last=None):
    """characterListPattern(chars): one of the characters; characterListPattern(first, last): one from first to last"""
    name = "characterListPattern"
    a = _word(chars, name, "the characters")
    if last is None:
        if a == "":
            raise _refused("characterListPattern of empty text")
        return Pattern([Node("list", (name, [_quoted(a)], a))])
    b = _word(last, name, "the last character")
    if len(a) != 1 or len(b) != 1:
        raise _err("characterListPattern: the first and the last must be one character each.")
    if a > b:
        raise _err("characterListPattern: the first character must not come after the last.")
    return Pattern([Node("list", (name, [_quoted(a), _quoted(b)], a, b))])


def _boundary(name, what, side):
    s = "either" if side is None else _word(side, name, "the type").lower()
    if s not in ("start", "end", "either"):
        raise _err("%s: the type must be 'start', 'end' or 'either'." % name)
    return Pattern([Node("bound", (name, [] if side is None else [_quoted(s)], False, what, s))])


@bs("digitBoundary")
def digitBoundary_(type_=None):
    """digitBoundary, digitBoundary(type): the 'start', the 'end' or 'either' of a run of digits"""
    return _boundary("digitBoundary", "digits", type_)


@bs("letterBoundary")
def letterBoundary_(type_=None):
    """letterBoundary, letterBoundary(type): the 'start', the 'end' or 'either' of a run of letters"""
    return _boundary("letterBoundary", "letters", type_)


@bs("alphanumericBoundary")
def alphanumericBoundary_(type_=None):
    """alphanumericBoundary, alphanumericBoundary(type): the 'start', the 'end' or 'either' of a run of letters and digits"""
    return _boundary("alphanumericBoundary", "alphanumerics", type_)


@bs("whitespaceBoundary")
def whitespaceBoundary_(type_=None):
    """whitespaceBoundary, whitespaceBoundary(type): the 'start', the 'end' or 'either' of a run of white space"""
    return _boundary("whitespaceBoundary", "whitespace", type_)


@bs("lineBoundary")
def lineBoundary_(type_=None):
    """lineBoundary, lineBoundary(type): the 'start', the 'end' or 'either' of a line"""
    return _boundary("lineBoundary", "line", type_)


@bs("textBoundary")
def textBoundary_(type_=None):
    """textBoundary, textBoundary(type): the 'start', the 'end' or 'either' of the text"""
    return _boundary("textBoundary", "text", type_)


def _each(name, pat, make):
    nodes, dims = _nodes(pat, name)
    return Pattern([make(n) for n in nodes], dims)


@bs("lookAheadBoundary")
def lookAheadBoundary_(pat):
    """lookAheadBoundary(pat): the place where pat begins"""
    return _each("lookAheadBoundary", pat, lambda n: Node("look", ("lookAheadBoundary", [], False, False), [n]))


@bs("lookBehindBoundary")
def lookBehindBoundary_(pat):
    """lookBehindBoundary(pat): the place where pat ends"""
    return _each("lookBehindBoundary", pat, lambda n: Node("look", ("lookBehindBoundary", [], False, True), [n]))


def _repeated(name, greedy, pat, args):
    lo, hi, shown = _range_args(args, name, (0, _INF))
    if len(args) == 1:
        hi = _INF
    return _each(name, pat, lambda n: Node("rep", (name, shown, lo, hi, greedy), [n]))


@bs("asManyOfPattern")
def asManyOfPattern_(pat, least=None, most=None):
    """asManyOfPattern(pat), asManyOfPattern(pat, min), asManyOfPattern(pat, min, max): pat repeated as often as possible"""
    return _repeated("asManyOfPattern", True, pat, [x for x in (least, most) if x is not None])


@bs("asFewOfPattern")
def asFewOfPattern_(pat, least=None, most=None):
    """asFewOfPattern(pat), asFewOfPattern(pat, min), asFewOfPattern(pat, min, max): pat repeated as seldom as possible"""
    return _repeated("asFewOfPattern", False, pat, [x for x in (least, most) if x is not None])


@bs("optionalPattern")
def optionalPattern_(pat):
    """optionalPattern(pat): pat where it matches, else nothing"""
    return _each("optionalPattern", pat, lambda n: Node("rep", ("optionalPattern", [], 0, 1, True), [n]))


@bs("possessivePattern")
def possessivePattern_(pat):
    """possessivePattern(pat): pat, which gives back nothing of what it matched"""
    return _each("possessivePattern", pat, lambda n: Node("poss", ("possessivePattern", []), [n]))


@bs("caseInsensitivePattern")
def caseInsensitivePattern_(pat):
    """caseInsensitivePattern(pat): pat in upper or lower case, but for a caseSensitivePattern in it"""
    return _each("caseInsensitivePattern", pat, lambda n: Node("case", ("caseInsensitivePattern", [], True), [n]))


@bs("caseSensitivePattern")
def caseSensitivePattern_(pat):
    """caseSensitivePattern(pat): pat in its own case, but for a caseInsensitivePattern in it"""
    return _each("caseSensitivePattern", pat, lambda n: Node("case", ("caseSensitivePattern", [], False), [n]))


@bs("regexpPattern")
def regexpPattern_(expression, *opts):
    """regexpPattern(expression, IgnoreCase=, DotExceptNewline=, FreeSpacing=, Anchors=): what a regular expression matches"""
    texts, dims, _ = _t._texts(expression, "regexpPattern", "the expression")
    if len(opts) % 2:
        raise _err("regexpPattern: the options must come in name-value pairs.")
    known = {n.lower(): n for n in ("DotExceptNewline", "FreeSpacing", "IgnoreCase", "Anchors")}
    o = {}
    for k in range(0, len(opts), 2):
        n = known.get(_word(opts[k], "regexpPattern", "an option's name").lower())
        if n is None:
            raise _err("regexpPattern: '%s' is not an option; they are %s." % (_m._text(opts[k]), ", ".join(sorted(known.values()))))
        if n == "Anchors":
            o[n] = _word(opts[k + 1], "regexpPattern", "Anchors").lower()
            if o[n] not in ("text", "line"):
                raise _err("regexpPattern: Anchors must be \"text\" or \"line\".")
        else:
            o[n] = _m._flag_arg(opts[k + 1], n)
    shown = ["%s=%s" % (n, _quoted(x) if type(x) is str else "true" if x else "false") for n, x in o.items()]
    out = [Node("regexp", ("regexpPattern", [_quoted(s)] + shown, _without_space(s) if o.get("FreeSpacing") else s, o)) for s in texts]
    for n in out:
        _regex(_Compiler("").of(n))
    return Pattern(out, dims)


def _per_element(v, n, name, what):
    texts, _, _ = _t._texts(v, name, what)
    if len(texts) not in (1, n):
        raise _err("%s: %s must be one, or as many as the patterns." % (name, what))
    return texts * n if len(texts) == 1 else texts


def _no_name(name):
    return _err("%s: the pattern is not a variable, whose name it would get; give the name as the second input." % name)


@bs("maskedPattern")
def maskedPattern_(pat, mask=None):
    """maskedPattern(pat), maskedPattern(pat, mask): pat, displayed as its variable's name or as mask"""
    if mask is None:
        raise _no_name("maskedPattern")
    nodes, dims = _nodes(pat, "maskedPattern")
    masks = _per_element(mask, len(nodes), "maskedPattern", "mask")
    return Pattern([Node("mask", (m,), [n]) for n, m in zip(nodes, masks)], dims)


@bs("namedPattern")
def namedPattern_(pat, name=None, description=None):
    """namedPattern(pat), namedPattern(pat, name), namedPattern(pat, name, description): pat, displayed as its variable's
    name or as name, and listed under it; p.name is that part of a pattern p"""
    if name is None:
        raise _no_name("namedPattern")
    nodes, dims = _nodes(pat, "namedPattern")
    names = _per_element(name, len(nodes), "namedPattern", "name")
    for s in names:
        if not _re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", s):
            raise _err("namedPattern: '%s' is not a valid name." % s)
    about = [None] * len(nodes) if description is None else _per_element(description, len(nodes), "namedPattern", "description")
    return Pattern([Node("named", (s, d), [n]) for n, s, d in zip(nodes, names, about)], dims)


@bs("pattern")
def pattern_(txt):
    """pattern(txt): a pattern that matches the text"""
    nodes, dims = _nodes(txt, "pattern")
    return Pattern(nodes, dims)


# ------------------------------------------------------------------ the text functions, given a pattern


def _fold(name, opts):
    if not opts:
        return False
    if len(opts) != 2 or not _m._istext(opts[0]) or (_m._text(opts[0]) or "").lower() != "ignorecase":
        raise _err("%s: the only option is 'IgnoreCase', with a value, true or false." % name)
    return _m._flag_arg(opts[1], "IgnoreCase")


def _inputs(name, args, least, most):
    if not least <= len(args) <= most:
        raise _err("Not enough input arguments." if len(args) < least else "Too many input arguments.")
    return _t._texts(args[0], name, gone=True)


def _predicate(name, form):
    def f(nargout, *args):
        texts, dims, _ = _inputs(name, args, 2, 4)
        fold = _fold(name, args[2:])
        nodes, _ = _nodes(args[1], name)
        rx = [_Finder([n], texts, fold).tests(form) for n in nodes]

        def matches(t, rs):
            found = {r.search(t) is not None for r in rs}
            if len(found) > 1:
                raise _open_order(None)
            return True in found
        # (a missing string holds no text)
        out = [t is not None and any([matches(t, rs) for rs in rx]) for t in texts]
        return _m._box(np.array(out, dtype=bool).reshape(_m._stored(dims)))
    f.__doc__ = "%s(str, pat), with 'IgnoreCase': for each element of str, whether a pattern of pat matches" % name
    overload(Pattern, name)(f)


_predicate("contains", "(?:%s)")
_predicate("startsWith", r"\A(?:%s)")
_predicate("endsWith", r"(?:%s)\Z")
_predicate("matches", r"\A(?:%s)\Z")


@overload(Pattern, "count")
def count_(nargout, *args):
    """count(str, pat), with 'IgnoreCase': the number of matches, of several patterns those of all"""
    texts, dims, _ = _inputs("count", args, 2, 4)
    if None in texts:
        raise _err("count: str must not contain missing strings.")
    f = _Finder(_nodes(args[1], "count")[0], texts, _fold("count", args[2:]), ordered=True)
    return _m._box(np.array([float(len(f.spans(t))) for t in texts]).reshape(_m._stored(dims)))


def _along(parts, dims, isstr, name):
    """a list of texts for each element of an array of size dims, along its first trailing dimension of size 1"""
    n = len(parts[0]) if parts else 1
    if any(len(p) != n for p in parts):
        raise _err("%s: every element of str must have the same number of matches; extract from them one at a time." % name)
    dims = list(dims)
    big = [k for k, d in enumerate(dims) if d != 1]
    dim = big[-1] + 1 if big else 0
    dims += [1] * (dim + 1 - len(dims))
    dims[dim] = n
    out = [p[k] for k in range(n) for p in parts]
    return _t._as(out, dims, isstr) if out or not isstr else StrArr([], dims)


@bs("extract")
def extract_(text, pat):
    """extract(str, pat): the parts of each element of str that a pattern matches; extract(str, pos): the character at pos"""
    texts, dims, isstr = _t._texts(text, "extract", gone=True)
    if _m._isnumlike(pat) and type(pat) is not Char:
        at, out = _t._for_each(pat, dims, "extract", "the pattern or position"), []
        for k, (t, p) in enumerate(zip(texts, at)):
            if t is not None and not 1 <= p <= len(t):
                raise _t._past("extract", k)
            out.append(None if t is None else t[p - 1])
        return _t._as(out, dims, isstr) if out or not isstr else StrArr([], dims)
    nodes, _ = _nodes(pat, "extract")
    if any(n.kind == "lit" and n.v == "" for n in nodes):
        raise _err("extract: the pattern must not be empty text.")
    if not nodes:
        raise _refused("extract with an empty array of patterns")
    f = _Finder(nodes, texts)
    return _along([[None] if t is None else [t[i:j] for i, j in f.spans(t)] for t in texts], dims, isstr, "extract")


@overload(Pattern, "replace")
def replace_(nargout, *args):
    """replace(str, old, new): every match of old replaced by new, of several patterns each by its own"""
    texts, dims, _ = _inputs("replace", args, 3, 3)
    nodes, odims = _nodes(args[1], "replace", "old")
    news, ndims, _ = _t._texts(args[2], "replace", "new")
    if len(news) != 1 and tuple(ndims) != tuple(odims):
        raise _err("replace: new must be one piece of text or the same size as old.")
    if not nodes:
        raise _refused("replace with an empty array of patterns")
    f = _Finder(nodes, texts)
    # (which of several matched: the first whose own match is the one found)
    each = [_Finder([n], texts).rx for n in nodes] if len(news) > 1 else []

    def new(t, i, j):
        if not each:
            return news[0]
        hits = [w for r, w in zip(each, news) for m in [r.match(t, i)] if m and m.end() == j]
        if len(set(hits)) != 1:
            raise _err("replace: several of the patterns match at character %d; Sagebrush does not choose between them." % (i + 1))
        return hits[0]
    return _t._like_input(args[0], [_edited(t, f, new) for t in texts], dims)


def _edited(t, f, new):
    """t with each match of f, its [i, j), replaced by new(t, i, j)"""
    if t is None:
        return None
    out, at = [], 0
    for i, j in f.spans(t):
        out += [t[at:i], new(t, i, j)]
        at = j
    return "".join(out) + t[at:]


@overload(Pattern, "erase")
def erase_(nargout, *args):
    """erase(str, match): str without the matches"""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    return replace_(1, args[0], args[1], Char(""))


@overload(Pattern, "split")
def split_(nargout, *args):
    """split(str, delimiter), split(str, delimiter, dim): str divided at the matches, of several patterns the first listed
    that matches at a place"""
    if len(args) < 2 or type(args[1]) is not Pattern:
        raise _err("split: str must be text, not a pattern.")
    if not len(args[1].a):
        raise _err("split: delimiter must not be empty.")
    f = _Finder(_nodes(args[1], "split")[0], _t._texts(args[0], "split")[0], ordered=True)

    def cut(t):
        spans = f.spans(t)
        ends = [0] + [j for _, j in spans]
        return [t[a:b] for a, b in zip(ends, [i for i, _ in spans] + [len(t)])], [t[i:j] for i, j in spans]
    return _t.split_(nargout, *args, cut=cut)


def finders(p, dims, name, texts):
    """for each text of an array of size dims, what finds its pattern: one for all, or an array of that size"""
    if len(p.a) != 1 and tuple(p.shape) != tuple(dims):
        raise _err("%s: the pattern must be one, or an array of the same size as str." % name)
    out = [_Finder([n], texts) for n in _nodes(p, name)[0]]
    return out * _m._prod(dims) if len(out) == 1 else out


def _part(name, after):
    def f(nargout, *args):
        texts, dims, isstr = _inputs(name, args, 2, 2)
        out = []
        for t, p in zip(texts, finders(args[1], dims, name, texts) if type(args[1]) is Pattern else _nodes(args[1], name)[0]):
            s = None if t is None else p.find(t)
            out.append((None if isstr or t is None else "") if s is None else t[s[1]:] if after else t[:s[0]])
        return _t._like_input(args[0], out, dims)
    f.__doc__ = "%s(str, pat): the text %s the first match" % (name, "after" if after else "before")
    overload(Pattern, name)(f)


_part("extractAfter", True)
_part("extractBefore", False)


def _insertion(name, after):
    def f(nargout, *args):
        texts, dims, _ = _inputs(name, args, 3, 3)
        if type(args[1]) is not Pattern or _m._isnumlike(args[2]) and type(args[2]) is not Char:
            raise _err("%s: the new text must be text." % name)
        new = _t._for_each(args[2], dims, name, "the new text")
        out = [_edited(t, p, (lambda t, i, j: t[i:j] + w) if after else (lambda t, i, j: w + t[i:j]))
               for t, p, w in zip(texts, finders(args[1], dims, name, texts), new)]
        return _t._like_input(args[0], out, dims)
    f.__doc__ = "%s(str, pat, newText): str with newText %s every match" % (name, "after" if after else "before")
    overload(Pattern, name)(f)


_insertion("insertAfter", True)
_insertion("insertBefore", False)


@overload(Pattern, "strfind")
def strfind_(nargout, *args):
    """strfind(str, pat): the positions where a match can begin, also inside another; a cell array for several texts"""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "strfind: only its form with two inputs is supported in Sagebrush.")
    texts, dims, _ = _t._texts(args[0], "strfind", gone=True)
    nodes, _ = _nodes(args[1], "strfind")
    if len(nodes) != 1:
        raise _refused("strfind with an array of patterns")
    f = _Finder(nodes, texts)
    starts = f.tests("(?=%s)")

    def one(t):
        at, *rest = [[m.start() for m in r.finditer(t)] if t is not None else [] for r in starts]
        if any(x != at for x in rest):
            raise _open_order(None)
        if any(f.rx.match(t, i).end() == i for i in at):
            raise _refused("strfind with a pattern that matches empty text")
        return _m._box(np.array([i + 1.0 for i in at]).reshape((len(at), 1))) if at else np.zeros((0, 0))
    out = [one(t) for t in texts]
    return Cell(out, dims) if type(args[0]) in (Cell, StrArr) else out[0]
