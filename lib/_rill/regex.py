"""R's regular expressions, both dialects (the default one and perl = TRUE), as R 4.5.3 reads them (black box:
rill-tests/str/test_802.R, test_803.R). A first-use module, for textfns.py.

A pattern is parsed here into a tree, never passed through: what the parser doesn't know is refused (NotSupported),
what R calls invalid is R's own warning and error. The tree is then written as a pattern for Sagebrush's re, whose
engine backtracks, takes the first way that matches, and can't be interrupted. So a pattern runs there only if

- its work is bounded for the texts at hand (_Cost, BUDGET), and
- in the default dialect, which takes the longest match, the first way is always as long as the longest: decided
  on the pattern's automaton (_always_longest), not guessed.

Where one of the two fails, Rill's own matcher runs (rxfollow.py) if only the place of the match is asked for, not what
its groups hold (_follows).  Everything else is refused.
"""

from .eval import NotSupported, RError

TOP = 0x10FFFF
# Rill's own limits, not R's: a pattern past one is refused. The times are measured (CPython 3.14, one core of the
# development host): within them, building a pattern took at most 0.45 s over 19,000 random ones.
BUDGET = 2 * 10 ** 8    # steps of the backtracking engine, at worst, for one call: 6 s at its 32 million a second
MAX_TURNS = 300000      # turns of a repeat over more than one character, which the engine keeps on its stack
# What it keeps for a turn, and again for each choice in it, with each group whose text is kept, and for a choice of
# more than one character: at most 78, 20 and 190 bytes measured, over 27 patterns, 0 to 60 groups and 16 text sizes
TURN_BYTES, GROUP_BYTES, REPEAT_BYTES = 80, 21, 200
MAX_NODES = 400         # positions of the automaton, enough for {m,n} with n up to 255 and some more beside it
MAX_PLACES = 3000       # the same, for Rill's own matcher
MAX_PAIRS = 100000      # pairs of places looked at to decide whether a pattern has two ways to match
MAX_STATES = 1500       # states looked at to decide the longest match
MAX_STEPS = 600000      # steps of that decision, shared by the patterns of one call
MAX_ALPHABET = 256      # different characters that aren't ASCII, in the texts of a pattern with classes
# PCRE2's own limits, where R 4.5.3 (PCRE2 10.47) calls a pattern an error: 65,535 units for a compiled pattern
# (pcre2limits(3)) and 65,535 characters for a lookbehind (measured: 65,535 are taken, 65,536 aren't).  _compiled() is
# never under what 22 kinds of pattern took, by the most copies of each that R takes; the rest is for what goes round it
COMPILED_MAX, BEHIND_MAX = 65000, 65535
REPEAT_MAX = 255        # R's own, in the default dialect's {m,n}: rill-tests/str/test_802.R#repeat-limit

_CLASS = {"alpha": ((65, 90), (97, 122)), "digit": ((48, 57),), "alnum": ((48, 57), (65, 90), (97, 122)),
          "upper": ((65, 90),), "lower": ((97, 122),), "space": ((9, 13), (32, 32)), "blank": ((9, 9), (32, 32)),
          "punct": ((33, 47), (58, 64), (91, 96), (123, 126)), "cntrl": ((0, 31), (127, 127)),
          "print": ((32, 126),), "graph": ((33, 126),), "xdigit": ((48, 57), (65, 70), (97, 102)),
          "word": ((48, 57), (65, 90), (95, 95), (97, 122))}
_ESCAPES = {"d": ("digit", False), "D": ("digit", True), "w": ("word", False), "W": ("word", True),
            "s": ("space", False), "S": ("space", True)}
_CONTROL = {"n": 10, "t": 9, "r": 13, "f": 12, "a": 7, "e": 27}

# (blocks where R's classes and Python's str methods agree on every character, checked against R 4.5.3: Latin-1 and
# Latin Extended-A letters, Greek and Cyrillic letters, kana and the common CJK ideographs)
_WORDS = frozenset(("word", "inside", "opens", "closes"))
_LETTERS = ((0xC0, 0xD6), (0xD8, 0xF6), (0xF8, 0x17F), (0x391, 0x3A1), (0x3A3, 0x3CE), (0x400, 0x481),
            (0x3041, 0x3096), (0x30A1, 0x30FA), (0x4E00, 0x9FA5))


# ---------------------------------------------------------------- sets of characters: sorted, disjoint intervals

def _union(ivs):
    out = []
    for lo, hi in sorted(ivs):
        if out and lo <= out[-1][1] + 1:
            if hi > out[-1][1]:
                out[-1] = (out[-1][0], hi)
        else:
            out.append((lo, hi))
    return tuple(out)


def _negate(ivs):
    out, at = [], 0
    for lo, hi in ivs:
        if lo > at:
            out.append((at, lo - 1))
        at = hi + 1
    if at <= TOP:
        out.append((at, TOP))
    return tuple(out)


def _meets(a, b):
    i = j = 0
    while i < len(a) and j < len(b):
        if a[i][1] < b[j][0]:
            i += 1
        elif b[j][1] < a[i][0]:
            j += 1
        else:
            return True
    return False


def _has(ivs, c):
    return any(lo <= c <= hi for lo, hi in ivs)


def _others(ivs):
    """The other case of the ASCII letters of ivs, a range for each range."""
    more = []
    for lo, hi in ivs:
        for a, b, d in ((65, 90, 32), (97, 122, -32)):
            x, y = max(lo, a), min(hi, b)
            if x <= y:
                more.append((x + d, y + d))
    return tuple(more)


def _fold(ivs):
    """ivs with the other case of its ASCII letters."""
    return _union(tuple(ivs) + _others(ivs))


def _source(ivs):
    """ivs as a bracket expression of Python's re."""
    if len(ivs) == 1 and ivs[0][0] == ivs[0][1]:
        return _char(ivs[0][0])
    if ivs == ((0, TOP),):
        return "[\\s\\S]"
    if not ivs:
        return "(?!)"
    inverse = _negate(ivs)
    neg = len(inverse) < len(ivs) or ivs[-1][1] == TOP and inverse
    return "[%s%s]" % ("^" if neg else "", "".join(
        _char(lo) if lo == hi else _char(lo) + ("" if hi == lo + 1 else "-") + _char(hi)
        for lo, hi in (inverse if neg else ivs)))


def _char(c):
    s = chr(c)
    if s.isalnum() and c < 128:
        return s
    return "\\x%02x" % c if c < 256 else "\\u%04x" % c if c < 0x10000 else "\\U%08x" % c


# ---------------------------------------------------------------- the parser

class _Invalid(Exception):
    """R calls the pattern invalid: its reason (default dialect), or its message and the rest of the pattern."""


class _Parser:
    """Pattern text to a tree of tuples: ("set", intervals), ("cat", nodes), ("alt", nodes),
    ("rep", node, least, most or None, lazy, written with {}), ("group", node, number or None), ("at", kind),
    ("look", ahead, negated, node)."""

    def __init__(self, p, perl, fold, extra, what):
        self.p, self.perl, self.fold, self.extra, self.what = p, perl, fold, extra, what
        self.i = self.groups = self.depth = self.refers = 0
        self.classes = self.guarded = self.followed = False

    def refuse(self, why):
        raise NotSupported("%s with %s in a regular expression" % (self.what, why))

    def bad(self, reason, message=None, rest=""):
        if self.perl:
            if message is None:
                self.refuse("this syntax")
            raise _Invalid(message, rest)
        raise _Invalid(reason)

    def parse(self):
        p = self.p
        if p.startswith("(?i)"):
            self.fold, self.i = True, 4
        node = self.alternation()
        if self.i < len(p):
            # (perl's only: an unmatched ")" is itself in the default dialect)
            self.bad(None, "unmatched closing parenthesis", p[self.i + 1:])
        if self.refers:
            # (known only now: the group may come later, and any other error in the pattern is reported before this one)
            if self.refers > self.groups:
                self.bad("Invalid back reference")
            self.refuse("a back reference")
        return node

    def alternation(self):
        self.depth += 1
        if self.depth > 50:
            self.refuse("groups nested this deep")
        branches = [self.branch()]
        while self.p[self.i:self.i + 1] == "|":
            self.i += 1
            branches.append(self.branch())
        self.depth -= 1
        return branches[0] if len(branches) == 1 else ("alt", branches)

    def branch(self):
        p, nodes = self.p, []
        while self.i < len(p):
            c = p[self.i]
            if c == "|" or c == ")" and (self.depth > 1 or self.perl):
                break
            nodes.append(self.repeats(self.atom(first=not nodes)))
        return nodes[0] if len(nodes) == 1 else ("cat", nodes)

    def one(self, c):
        ivs = ((c, c),)
        return ("set", _fold(ivs) if self.fold else ivs)

    def cls(self, name, negated=False):
        ivs = _CLASS[name]
        if not self.perl:
            self.classes = True
            if name not in ("digit", "xdigit"):
                ivs = _union(ivs + tuple((c, c) for c in self.extra if _member(c, name, self)))
        if self.fold and name in ("upper", "lower"):
            ivs = _fold(ivs)
        return _negate(ivs) if negated else ivs

    def atom(self, first):
        p, c = self.p, self.p[self.i]
        self.i += 1
        if c in "*+?":
            # (one with nothing before it: skipped in the default dialect, "*a" is "a"; an error in perl's)
            if self.perl:
                self.bad(None, "quantifier does not follow a repeatable item", p[self.i:])
            if not first:
                self.refuse("this repeat")
            if p[self.i:self.i + 1] in ("*", "+", "?", "{"):
                self.refuse("this repeat")
            return ("cat", [])
        if c == ".":
            return ("set", _negate(((10, 10),)) if self.perl else ((0, TOP),))
        if c == "^":
            return ("at", "start")
        if c == "$":
            return ("at", "end")
        if c == "[":
            return ("set", self.bracket())
        if c == "(":
            return self.group()
        if c == "\\":
            return self.escape()
        if c == "{":
            if not self.perl:
                self.refuse("a \"{\" that repeats nothing")
            self.i -= 1
            if self.bounds() is not None:
                self.bad(None, "quantifier does not follow a repeatable item", p[self.i:])
            self.i += 1
        return self.one(ord(c))

    def group(self):
        p, number, look = self.p, None, None
        if p.startswith("*", self.i) and self.perl:
            self.refuse("(*")
        if p.startswith("?", self.i):
            rest = p[self.i + 1:self.i + 4]
            if rest.startswith(":"):
                self.i += 2
            elif self.perl and rest[:1] in ("=", "!"):
                look, self.i = (True, rest[0] == "!"), self.i + 2
            elif self.perl and rest[:2] in ("<=", "<!"):
                look, self.i = (False, rest[1] == "!"), self.i + 3
            elif not self.perl and rest[:1] in ("=", "!", "<", "P", ">"):
                self.bad("Invalid regexp")
            else:
                self.refuse("(?%s" % rest[:1])
        else:
            self.groups += 1
            number = self.groups
        node = self.alternation()
        if not p.startswith(")", self.i):
            self.bad("Missing ')'", "missing closing parenthesis")
        self.i += 1
        if look:
            if _width(node) is None or _numbered(node):
                self.refuse("a lookaround of this kind")
            if not look[0] and _width(node) > BEHIND_MAX:
                self.refuse("a lookbehind this long")
            return ("look", look[0], look[1], node)
        return ("group", node, number)

    def escape(self):
        p = self.p
        if self.i >= len(p):
            self.bad("Trailing backslash", "\\ at end of pattern")
        c = p[self.i]
        self.i += 1
        if c in _ESCAPES:
            return ("set", self.cls(*_ESCAPES[c]))
        if c == "b" or c == "B":
            return ("at", "word" if c == "b" else "inside")
        if c in "<>" and not self.perl:
            return ("at", "opens" if c == "<" else "closes")
        if c in _CONTROL:
            return self.one(_CONTROL[c])
        if c.isalnum():
            if not self.perl and "1" <= c <= "9":
                self.refers = max(self.refers, int(c))
                return ("cat", [])
            self.refuse("\\" + c)
        return self.one(ord(c))

    def repeats(self, node):
        p, seen = self.p, None
        while self.i < len(p) and (p[self.i] in "*+?" or p[self.i] == "{"):
            c, lazy = p[self.i], False
            if c == "{":
                got = self.bounds()
                if got is None:
                    return node  # (perl's literal "{")
                lo, hi = got
            else:
                self.i += 1
                lo, hi = {"*": (0, None), "+": (1, None), "?": (0, 1)}[c]
            if seen:
                if not self.perl and (seen != "*+" or c not in "*+"):
                    self.refuse("a repeat of a repeat")  # ("a+{2}" and "a+??" are valid in R 4.5.3)
                self.bad("Invalid use of repetition operators", "quantifier does not follow a repeatable item",
                         p[self.i:])
            if node[0] in ("at", "look"):
                self.refuse("a repeated assertion")
            if hi == 0:
                self.refuse("{0}")
            if p.startswith("?", self.i):
                lazy, self.i = True, self.i + 1
            elif self.perl and p.startswith("+", self.i):
                self.refuse("a possessive repeat")
            node, seen = ("rep", node, lo, hi, lazy, c == "{"), "*+" if c in "*+" and not lazy else "?"
        return node

    def bounds(self):
        """{m}, {m,} or {m,n} at i, as (m, n or None), and in perl's {,n} too; None for perl's literal "{"."""
        p, j = self.p, self.i + 1
        if self.perl:
            # (pcre2pattern(3): spaces and tabs may stand after the "{", before the "}" and around the comma, and what
            # isn't written so is itself)
            k = p.find("}", j)
            lo, comma, hi = (s.strip(" \t") for s in p[j:max(k, j)].partition(","))
            digits = lambda s: not s or s.isascii() and s.isdigit()
            if k < 0 or not lo and not hi or not digits(lo) or not digits(hi):
                return None
            if max(len(lo), len(hi)) > 5:
                self.refuse("a repeat of more than %d" % REPEAT_MAX)
            lo, hi = int(lo or 0), int(hi) if hi else None if comma else int(lo)
            if max(lo, hi or 0) > REPEAT_MAX:
                self.refuse("a repeat of more than %d" % REPEAT_MAX)
            if hi is not None and hi < lo:
                self.bad(None, "numbers out of order in {} quantifier", p[k:])
            self.i = k + 1
            return lo, hi
        k = p.find("}", j)
        body = p[j:k] if k >= 0 else p[j:]
        lo, comma, hi = body.partition(",")
        number = lambda s: s.isascii() and s.isdigit() and len(s) < 6
        if k < 0 or not number(lo) or hi and not number(hi):
            if k < 0 and all(c.isascii() and c.isdigit() or c == "," for c in body) and body.count(",") <= 1 and number(lo):
                self.bad("Missing '}'")
            self.refuse("this {}")
        lo, hi = int(lo), int(hi) if hi else None if comma else int(lo)
        if hi is not None and hi < lo:
            self.bad("Invalid contents of {}")
        if max(lo, hi or 0) > REPEAT_MAX:
            self.bad("Invalid contents of {}")
        self.i = k + 1
        return lo, hi

    def bracket(self):
        p, i, ivs = self.p, self.i, []
        unclosed = lambda: self.bad("Missing ']'", "missing terminating ] for character class")
        negated = p.startswith("^", i)
        i += negated
        start = i
        if self.perl and p[i:i + 1] in (":", ".", "=") and p.find(p[i] + "]", i + 1) >= 0:
            self.refuse("a class outside a bracket")
        while True:
            if i >= len(p):
                unclosed()
            c = p[i]
            if c == "]" and i > start:
                break
            if c == "[" and p[i + 1:i + 2] in (":", ".", "="):
                k = p.find(p[i + 1] + "]", i + 2)
                if k < 0:
                    self.refuse("this bracket expression")
                name = p[i + 2:k]
                if p[i + 1] != ":":
                    self.refuse("a collating element")
                if name == "word" or name not in _CLASS:
                    if self.perl:
                        self.refuse("[:%s:]" % name[:12])
                    self.bad("Unknown character class name")
                ivs.extend(self.cls(name))
                i = k + 2
                if self.dangling(i):
                    self.bad("Invalid character range")
                continue
            lo, i, whole = self.member(p, i)
            if whole is not None:
                ivs.extend(whole)
                if p.startswith("-", i) and not p.startswith("-]", i):
                    self.refuse("this range")
                continue
            hi = lo
            if p.startswith("-", i) and i + 1 >= len(p):
                self.refuse("this range")
            if p.startswith("-", i) and i + 1 < len(p) and p[i + 1] != "]":
                if p[i + 1] == "[" and p[i + 2:i + 3] in (":", ".", "="):
                    self.refuse("this range")
                hi, i, whole = self.member(p, i + 1)
                if whole is not None:
                    self.refuse("this range")
                if hi < lo:
                    if self.perl:
                        self.refuse("this range")
                    self.bad("Invalid character range")
                if self.dangling(i):
                    if self.perl:
                        self.refuse("this range")
                    self.bad("Invalid character range")
            ivs.append((lo, hi))
        self.i = i + 1
        if self.fold:
            # (each letter range's other case is a member of its own beside it)
            ivs = [iv for one in ivs for iv in (one,) + _others((one,))]
        if negated and not self.perl:
            # (R 4.5.3: "[^aa-c]" finds "b" and "[^a-cb-d]" finds "d"; one inside another, as in "[^a-cb]", is well.
            # Ignoring case, "[^B-b]" finds "C": its members are B-b, b-z and A-B)
            before = None
            for lo, hi in sorted(set(ivs)):
                if before and lo <= before[1] and (lo == before[0] or hi > before[1]):
                    self.refuse("a negated bracket whose members overlap")
                if not before or hi > before[1]:
                    before = lo, hi
        ivs = _union(ivs)
        return _negate(ivs) if negated else ivs

    def dangling(self, i):
        """Whether the range or class that ends at i is followed by a "-" that can't start a member of its own (the
        default dialect reads "[a-c--z]" as a-c and the range from "-" to "z")."""
        p = self.p
        if not p.startswith("-", i) or p.startswith("-]", i):
            return False
        return self.perl or not p.startswith("--", i) or p[i + 2:i + 3] in ("", "]")

    def member(self, p, i):
        """One character of a bracket expression: (its code, the next place, None), or a class: (None, next, set)."""
        c = p[i]
        if c != "\\":
            return ord(c), i + 1, None
        if not self.perl:
            return 92, i + 1, None  # (a backslash is itself here: "[\\d]" is "\\" or "d")
        if i + 1 >= len(p):
            self.bad(None, "\\ at end of pattern")
        c = p[i + 1]
        if c in _ESCAPES:
            return None, i + 2, self.cls(*_ESCAPES[c])
        if c in _CONTROL:
            return _CONTROL[c], i + 2, None
        if c.isalnum():
            self.refuse("[\\" + c)
        return ord(c), i + 2, None


def _member(c, name, parser):
    """Whether character c, not ASCII, is in class `name` of the default dialect: known for ordinary letters."""
    if c not in (0xAA, 0xB5) and any(lo <= c <= hi for lo, hi in _LETTERS):
        s = chr(c)
        return (name in ("alpha", "alnum", "word", "print", "graph") or name == "upper" and s.isupper()
                or name == "lower" and s.islower())
    if 0x2010 <= c <= 0x2027 or c in (0xA1, 0xA7, 0xAB, 0xB6, 0xB7, 0xBB, 0xBF, 0x20AC):
        return name in ("punct", "print", "graph")
    parser.refuse("a character class, on text with U+%04X," % c)


def _width(node):
    """How many characters node matches, None if that varies."""
    kind = node[0]
    if kind == "set":
        return 1
    if kind in ("at", "look"):
        return 0
    if kind == "group":
        return _width(node[1])
    if kind == "rep":
        w = _width(node[1])
        return None if w is None or node[2] != node[3] else w * node[2]
    widths = [_width(n) for n in node[1]]
    if None in widths:
        return None
    if kind == "cat":
        return sum(widths)
    return widths[0] if len(set(widths)) == 1 else None


def _long(node):
    """What counts for the default dialect's limit, at most: the parts of node in a row, a branch as 1.6 of them (R
    4.5.3 takes 1,462 characters in a row in sub() and 929 branches), with those of its longest part."""
    kind = node[0]
    if kind in ("set", "at"):
        return 1
    if kind in ("cat", "alt"):
        return len(node[1]) * (1.6 if kind == "alt" else 1) + max(map(_long, node[1]), default=0)
    return 1 + _long(node[3 if kind == "look" else 1])


def _compiled(node):
    """The units PCRE2 compiles node to, at most: it writes out each copy of a group that is repeated."""
    kind = node[0]
    if kind == "set":
        ivs = node[1]
        if len(ivs) == 1 and ivs[0][0] == ivs[0][1]:
            return 5  # (one character, in UTF-8)
        return 40 + 9 * sum(hi > 127 for _, hi in ivs)  # (a map of 256 bits, and the ranges beyond it)
    if kind == "at":
        return 1
    if kind == "look":
        return 12 + _compiled(node[3])
    if kind == "group":
        return 8 + _compiled(node[1])
    if kind == "rep":
        one, lo, hi = _compiled(node[1]), node[2], node[3]
        if node[1][0] == "set":
            return 2 * one + 8
        return max(lo, 1) * one + 8 if hi is None else lo * one + (hi - lo) * (one + 8) + 8
    return sum(_compiled(n) + 3 * (kind == "alt") for n in node[1])


def _walk(node):
    yield node
    if node[0] in ("cat", "alt"):
        for n in node[1]:
            yield from _walk(n)
    elif node[0] in ("rep", "group"):
        yield from _walk(node[1])
    elif node[0] == "look":
        yield from _walk(node[3])


def _longer_first(node):
    """node with the branches of each alternation in order of falling length, where every length is fixed."""
    kind = node[0]
    if kind == "cat":
        return kind, [_longer_first(n) for n in node[1]]
    if kind in ("rep", "group"):
        return (kind, _longer_first(node[1])) + node[2:]
    if kind == "alt" and None not in map(_width, node[1]) and not any(map(_numbered, node[1])):
        return kind, sorted(map(_longer_first, node[1]), key=_width, reverse=True)
    return node


def _empty(node):
    """Whether node can match nothing (an assertion does)."""
    kind = node[0]
    if kind in ("at", "look"):
        return True
    if kind == "group":
        return _empty(node[1])
    if kind == "rep":
        return node[2] == 0 or _empty(node[1])
    return kind != "set" and (any if kind == "alt" else all)(map(_empty, node[1]))


def _odd_empty(tree):
    """Whether the default dialect repeats an assertion, or chooses between ways to match nothing that hang on one:
    there R's answers are its engine's own (R 4.5.3: "\\>|[^ ]|$" isn't found in ""), so the pattern is refused."""
    for n in _walk(tree):
        if n[0] == "alt":
            nothing = [b for b in n[1] if _empty(b)]
            ats = [m[1] for b in nothing for m in _walk(b) if m[0] == "at"]
            if ats and (len(nothing) > 1 or not _WORDS.isdisjoint(ats)):
                return True
        elif n[0] == "rep" and any(m[0] == "at" for m in _walk(n[1])):
            return True  # ("\\<(\\B-*)??\\w" isn't found in "c a")
    return False


def _deep_braces(node, inside=0):
    """Whether the default dialect has {} inside two more repeats: R 4.5.3 finds only "xy" of "xyz" for
    "((x{2}y)?z)+"."""
    kind = node[0]
    if kind in ("cat", "alt"):
        return any(_deep_braces(n, inside) for n in node[1])
    if kind == "group":
        return _deep_braces(node[1], inside)
    return kind == "rep" and (node[5] and inside > 1 or _deep_braces(node[1], inside + 1))


def _plain_lazy(tree, lazy):
    """Whether the default dialect surely takes as little as it can in `lazy`, the one part of tree that varies: a
    character under *? or +?, in no group, with no group to capture after it. (R 4.5.3 often finds a longer match
    otherwise: "(.*?)." takes two characters where "." is there twice.)"""
    if lazy[2] > 1 or lazy[3] is not None or lazy[1][0] != "set":
        return False
    parts = tree[1] if tree[0] == "cat" else [tree]
    at = [i for i, n in enumerate(parts) if n is lazy]
    return bool(at) and not any(_numbered(n) for n in parts[at[0]:])


def _skipped(tree):
    """Whether a repeat holds a group that some of its turns can leave out, whose text Sagebrush's re can't keep from
    an earlier turn."""
    return any(n[0] == "rep" and n[3] != 1 and any(
        m[0] == "alt" and any(map(_numbered, m[1])) or m[0] == "rep" and m[2] == 0 and _numbered(m[1])
        for m in _walk(n[1])) for n in _walk(tree))


def _uncaptured(node):
    """node with its groups only grouping: nothing asks what they hold."""
    kind = node[0]
    if kind in ("cat", "alt"):
        return kind, [_uncaptured(n) for n in node[1]]
    if kind == "group":
        return kind, _uncaptured(node[1]), None
    return (kind, _uncaptured(node[1])) + node[2:] if kind == "rep" else node


def _numbered(node):
    return any(n[0] == "group" and n[2] for n in _walk(node))


# ---------------------------------------------------------------- the bound on the work

class _Costly(Exception):
    pass


class _Cost:
    """The steps a backtracking engine can take from one place in a text, at worst.  Each part of the tree has its
    ways (how many ends it can offer what follows) and its work (the steps to go through them all); a sequence does
    all the work of its rest once for each way of its beginning.  A repeat whose next character can't also be what
    follows it has one way out: the shorter ones fail at once."""

    def __init__(self, tree):
        self.tree, self.ways, self.turns, self.stack = tree, False, 0, 0
        self.times = 1  # (how often the repeats around a part can come to it, None without end)
        self.looks = any(n[0] == "look" for n in _walk(tree))
        self.size = sum(1 for _ in _walk(tree))
        self.frame = TURN_BYTES + GROUP_BYTES * sum(n[0] == "group" and n[2] is not None for n in _walk(tree))
        self.run = self.all = lambda ivs: 1000
        self.tried = {}  # (tries() of each node, for this run and all: lookarounds in lookarounds ask for it at each level)
        self.visit(tree, (), True)  # (refuses what no text makes cheap)

    def first(self, node):
        """(the characters node can start with, whether it can match nothing); assertions count as nothing."""
        kind = node[0]
        if kind == "set":
            return node[1], False
        if kind in ("at", "look"):
            return (), True
        if kind == "group":
            return self.first(node[1])
        if kind == "rep":
            f, empty = self.first(node[1])
            return f, empty or node[2] == 0
        if kind == "alt":
            fs = [self.first(n) for n in node[1]]
            return _union(sum((f for f, _ in fs), ())), any(e for _, e in fs)
        out = ()
        for n in node[1]:
            f, empty = self.first(n)
            out = _union(out + f)
            if not empty:
                return out, False
        return out, True

    def tries(self, node):
        """The steps to go through node, or fail at it, where the next character can't be one it starts with."""
        if id(node) not in self.tried:
            self.tried[id(node)] = self._tries(node)
        return self.tried[id(node)]

    def _tries(self, node):
        kind = node[0]
        if kind == "set":
            return 0  # (counted with the repeat before it)
        if kind in ("at", "look"):
            return self.visit(node, (), False)[1]
        if kind == "group":
            return self.tries(node[1])
        if kind == "rep":
            return 1 + self.tries(node[1])
        if kind == "alt":
            return sum(1 + self.tries(n) for n in node[1])
        steps = 0
        for n in node[1]:
            steps += self.tries(n)
            if not self.first(n)[1]:
                break
        return steps

    def visit(self, node, after, final):
        """(ways, work) of node; after: what can follow it; final: nothing that could fail follows it."""
        kind = node[0]
        if kind == "set":
            return 1, 1
        if kind == "at":
            return 1, 8 if node[1] in _WORDS else 1  # (a word boundary is written as several lookarounds)
        if kind == "look":
            return 1, 3 + self.visit(node[3], (), False)[1]
        if kind == "group":
            return self.visit(node[1], after, final)
        if kind == "cat":
            ways, work, tests = 1, 0, 0  # (tests: to fail at what comes next, again at each end a repeat offers)
            for n in reversed(node[1]):
                w, k = self.visit(n, after, final)
                if n[0] not in ("at", "set"):
                    k *= 1 + tests
                ways, work = w * ways, k + w * work
                f, empty = self.first(n)
                tests = (tests if empty else 0) + self.tries(n)
                after = _union(f + after) if empty else f
                final = final and n[0] == "rep" and n[2] == 0
            return ways, work
        if kind == "alt":
            seen, apart, got = (), True, []
            for n in node[1]:
                f, empty = self.first(n)
                f = _union(f + after) if empty else f
                apart &= not _meets(seen, f) and not (empty and n is not node[1][-1] and (final or not f))
                seen = _union(seen + f)
                got.append(self.visit(n, after, final))
            if apart:
                return max(w for w, _ in got), len(got) + max(k for _, k in got)
            self.ways = True
            return sum(w for w, _ in got), sum(1 + k for _, k in got)
        _, body, lo, hi, lazy, _ = node
        f, empty = self.first(body)
        single = not self.looks and not _meets(f, after)
        plain = body
        while plain[0] == "group":
            plain = plain[1]
        if plain[0] == "set":
            if not _simple(body):
                # (its group is kept, so each turn is)
                self.stack += self.kept(self.run(plain[1]) + 1, hi, self.all(plain[1]) + 1) * self.frame
            if lo == hi:
                return 1, lo
            if single and final and not lazy:
                return 1, lo + 1  # (it takes all it can, and the search is over)
            most = self.run(plain[1])
            most = max(lo, most if hi is None else min(hi, most)) + 1
            if single:
                return 1, most * (1 + self.size // 8)
            self.ways = True
            return most - lo + 1, 2 * most
        if hi == 1:
            w, k = self.visit(body, after, final)
            if lo == 1:
                return w, k
            if single and not empty:
                return w, k + 1
            self.ways = True
            return w + 1, k + 1
        if empty:
            raise _Costly()  # (a turn that takes nothing)
        times, self.times = self.times, None if hi is None or self.times is None else self.times * hi
        w, k = self.visit(body, _union(after + f), False)
        self.times = times
        sets = _union(sum((n[1] for n in _walk(body) if n[0] == "set"), ()))
        run = self.run(sets) + 1
        turns = run // _least(body) + 1
        # (each turn takes one of each character it can't do without: the first and the last of them are counted)
        needed = _needed(body)
        needed = min((self.all(ivs) + 1 for ivs in needed[:1] + needed[-1:]), default=turns)
        turns = min(turns, needed)
        kept = self.kept(turns, hi, min(self.all(sets) // _least(body) + 1, needed))
        self.stack += kept * (self.frame + _choices(body, self.frame))
        if hi is None:
            self.turns = max(self.turns, turns)
        else:
            turns = min(turns, hi)
        if w == 1 and single and final and not lazy:
            # (sure to match after its first turns: what it takes is gone through once, however many searches there
            # are, and only the turn that fails is wasted)
            return 1, (lo + 1) * k + 2 * self.size
        if w == 1:
            # (one way through each turn, so no place in the text is come to twice by the same part)
            work = turns * k if self.looks else min(turns * k, 2 * run * self.size)
            if single or lo == hi:
                return 1, work + 1
            self.ways = True
            return max(1, turns - lo + 1), work + 1
        self.ways = True
        if hi is None or w ** min(hi, 64) > 10 ** 12:
            raise _Costly()
        return (hi - lo + 1) * w ** hi, k * hi * w ** hi

    def kept(self, turns, hi, most):
        """The turns of a repeat on the stack at once: turns or hi each time it is come to, most in the whole text."""
        turns = turns if hi is None else min(turns, hi)
        return most if self.times is None else min(most, turns * self.times)

    def bound(self, texts, anchored):
        """The steps to search these texts once, at worst; anchored: from their start only."""
        import re
        sizes = {}  # (for texts of about one size: how many there are, their characters, the longest's)
        for s in texts:
            if s is not None:
                n = len(s)
                k, chars, most = sizes.get(n.bit_length(), (0, 0, 0))
                sizes[n.bit_length()] = k + 1, chars + n, n if n > most else most
        self.turns = total = stack = 0
        runs = {}
        for size, (count, chars, n) in sizes.items():
            starts = count if anchored else chars + count
            self.run = self.all = lambda ivs: n
            self.tried.clear()
            turns, self.stack = self.turns, 0
            work = starts * self.visit(self.tree, (), True)[1]
            if work > BUDGET // 8 or self.turns > MAX_TURNS or self.stack > 2 ** 25:
                # (the longest run of each repeat's own characters and how many there are, not the whole text)
                def runs_of(ivs):
                    if ivs == ((0, TOP),):
                        return n, n
                    if ivs not in runs:
                        # (for the texts of every size at once)
                        rx, found = re.compile(_source(ivs) + "+"), {}
                        for s in texts:
                            if s:
                                count = longest = 0
                                for m in rx.finditer(s):
                                    k = m.end() - m.start()
                                    count += k
                                    if k > longest:
                                        longest = k
                                a, b = found.get(len(s).bit_length(), (0, 0))
                                found[len(s).bit_length()] = max(a, longest), max(b, count)
                        runs[ivs] = found
                    return runs[ivs].get(size, (0, 0))
                self.run, self.all = lambda ivs: runs_of(ivs)[0], lambda ivs: runs_of(ivs)[1]
                self.tried.clear()
                self.turns, self.stack = turns, 0
                work = starts * self.visit(self.tree, (), True)[1]
            total += work
            stack = max(stack, self.stack)
        self.stack = stack
        return total


def _simple(node):
    """Whether node is one character, in no group whose text is kept: the engine repeats that without a turn."""
    while node[0] == "group" and node[2] is None:
        node = node[1]
    return node[0] == "set"


def _choices(node, frame):
    """The bytes kept for the choices one way through node leaves to come back to: its alternatives and repeats."""
    kind = node[0]
    if kind == "at":
        return frame if node[1] in _WORDS else 0  # (written as an alternative)
    if kind == "rep":
        if _simple(node[1]):
            return frame
        return frame + REPEAT_BYTES + _choices(node[1], frame)
    if kind == "group":
        return _choices(node[1], frame)
    if kind == "alt":
        return frame + max(_choices(n, frame) for n in node[1])
    return sum(_choices(n, frame) for n in node[1]) if kind == "cat" else 0


def _needed(node):
    """The sets of characters every way through node takes one of."""
    kind = node[0]
    if kind == "set":
        return [node[1]]
    if kind == "cat":
        return [ivs for n in node[1] for ivs in _needed(n)]
    if kind == "group" or kind == "rep" and node[2]:
        return _needed(node[1])
    return []


def _least(node):
    """The fewest characters node can match, at least 1 where it can't match nothing."""
    kind = node[0]
    if kind == "set":
        return 1
    if kind in ("at", "look"):
        return 0
    if kind == "group":
        return _least(node[1])
    if kind == "rep":
        return node[2] * _least(node[1])
    return (min if kind == "alt" else sum)([_least(n) for n in node[1]] or [0])


# ---------------------------------------------------------------- first match against longest match

class _Automaton:
    """The tree as an automaton of numbered nodes, for _always_longest."""

    def __init__(self, tree, most=MAX_NODES):
        self.most = most
        self.nodes = []  # ("set", intervals, next) | ("split", nexts in order) | ("at", kind, next) | ("match",)
        self.start = self.build(tree, self.add(("match",)))

    def add(self, node):
        if len(self.nodes) >= self.most:
            raise _Costly()
        self.nodes.append(node)
        return len(self.nodes) - 1

    def build(self, t, then):
        kind = t[0]
        if kind == "set":
            return self.add(("set", t[1], then))
        if kind == "at":
            return self.add(("at", t[1], then))
        if kind == "group":
            return self.build(t[1], then)
        if kind == "cat":
            for n in reversed(t[1]):
                then = self.build(n, then)
            return then
        if kind == "alt":
            return self.add(("split", [self.build(n, then) for n in t[1]]))
        _, body, lo, hi, lazy, _ = t
        if hi is None:
            loop = self.add(("split", None))
            inner = self.build(body, loop)
            self.nodes[loop] = ("split", [then, inner] if lazy else [inner, then])
            then = loop
        else:
            out = then
            for _ in range(hi - lo):
                inner = self.build(body, then)
                then = self.add(("split", [out, inner] if lazy else [inner, out]))
        for _ in range(lo):
            then = self.build(body, then)
        return then


def _always_longest(tree, share=1):
    """Whether the first match, in the order a backtracking engine tries, always ends where the longest one does.

    Both are followed at once, over every text: the threads in order of priority, cut after one that has matched
    (what the first match can still be), and all of them (what the longest can be).  They part exactly where the
    full set has matched and the ordered one hasn't.  share: how many patterns the call has, for MAX_STEPS."""
    a = _Automaton(tree)
    left = MAX_STEPS // share
    words = any(n[0] == "at" and n[1] in _WORDS for n in a.nodes)
    cuts = {0, TOP + 1}
    for ivs in [n[1] for n in a.nodes if n[0] == "set"] + ([_CLASS["word"]] if words else []):
        for lo, hi in ivs:
            cuts.update((lo, hi + 1))
    # (one character for each way the sets divide them all)
    letters, seen = [], set()
    sets = list({n[1] for n in a.nodes if n[0] == "set"})
    for c in sorted(cuts)[:-1]:
        key = tuple(_has(ivs, c) for ivs in sets) + ((_has(_CLASS["word"], c),) if words else ())
        if key not in seen:
            seen.add(key)
            letters.append(c)
    if len(letters) > 64:
        return False
    # (the letters each set holds)
    held = {ivs: frozenset(c for c in letters if _has(ivs, c)) for ivs in sets}
    nexts = {k: (held[n[1]], n[2]) for k, n in enumerate(a.nodes) if n[0] == "set"}
    word = frozenset(c for c in [65, 32] + letters if _has(_CLASS["word"], c))

    def holds(kind, prev, nxt):
        # (prev: None at the start of the text, "" at a restart, where ^ doesn't hold)
        if kind == "start":
            return prev is None
        if kind == "end":
            return nxt is None
        edge = prev is None or prev == "" or nxt is None
        w1, w2 = prev in word, nxt in word
        return {"word": edge or w1 != w2, "inside": not edge and w1 == w2, "opens": w2 and not w1,
                "closes": w1 and not w2}[kind]

    def close(kernel, prev, nxt, cut):
        """The set nodes reached from kernel, in order, and whether a match is; cut: nothing after the match."""
        nonlocal left
        out, done, matched = [], set(), False
        stack = list(reversed(kernel))
        while stack:
            k = stack.pop()
            if k in done:
                continue
            done.add(k)
            n = a.nodes[k]
            if n[0] == "set":
                out.append(k)
            elif n[0] == "split":
                stack.extend(reversed(n[1]))
            elif n[0] == "at":
                if holds(n[1], prev, nxt):
                    stack.append(n[2])
            else:
                matched = True
                if cut:
                    break
        left -= len(done) + 5
        return out, matched

    # (a search starts at the start of the text, after a match, or after any character)
    todo = [((a.start,), (a.start,), prev) for prev in (None, "") + ((65, 32) if words else (0,))]
    known = set(todo)
    while todo:
        first, every, prev = todo.pop()
        for c in letters + [None]:
            r, r_match = close(first, prev, c, True)
            f, f_match = close(every, prev, c, False)
            if f_match and not r_match:
                return False
            if c is None:
                continue
            if left < 0:
                return False
            step = lambda ks: tuple(dict.fromkeys(nexts[k][1] for k in ks if c in nexts[k][0]))
            nf = tuple(sorted(step(f)))
            if not nf:
                continue
            state = (step(r), nf, (65 if c in word else 32) if words else 0)
            if state not in known:
                if len(known) >= MAX_STATES:
                    return False
                known.add(state)
                todo.append(state)
    return True


def _two_ways(tree, share=1):
    """Whether some text can lead to one place in the pattern by two ways ("a*(ab|b)": "ab" by a*, or by ab); True
    where that takes too long to say.  R's default dialect doesn't always take the first match of such a pattern
    (rxfollow.py)."""
    a = _Automaton(tree, MAX_PLACES)
    nodes, reached = a.nodes, {}

    def reach(k):
        """(the set nodes and the match reached from k, all nodes on the way), None if one is come to twice."""
        if k not in reached:
            out, seen, stack = [], set(), [k]
            while stack:
                j = stack.pop()
                if j in seen:
                    reached[k] = None
                    return None
                seen.add(j)
                n = nodes[j]
                if n[0] == "split":
                    stack.extend(n[1])
                elif n[0] == "at":
                    stack.append(n[2])
                else:
                    out.append(j)
            reached[k] = out, seen
        return reached[k]

    known, todo, left = set(), [], MAX_PAIRS // share

    def pair(x, y):
        for u in x:
            for v in y:
                e = (u, v) if u < v else (v, u)
                if u != v and e not in known:
                    known.add(e)
                    todo.append(e)
    for k in [a.start] + [n[2] for n in nodes if n[0] == "set"]:
        got = reach(k)
        if got is None or len(known) > left or len(got[0]) ** 2 > 4 * left:
            return True
        pair(got[0], got[0])
    while todo:
        p, q = nodes[todo[-1][0]], nodes[todo.pop()[1]]
        left -= 1
        if left < 0 or len(known) > MAX_PAIRS:
            return True
        if p[0] == q[0] == "set" and _meets(p[1], q[1]):
            x, y = reach(p[2]), reach(q[2])
            if x is None or y is None or not x[1].isdisjoint(y[1]):
                return True
            pair(x[0], y[0])
    return False


# ---------------------------------------------------------------- the pattern for Sagebrush's re

def _emit(node, perl, begin):
    """node for Python's re; begin: whether ^ holds at the start of the text searched."""
    kind = node[0]
    if kind == "set":
        return _source(node[1])
    if kind == "cat":
        return "".join(_emit(n, perl, begin) if n[0] != "alt" else "(?:%s)" % _emit(n, perl, begin) for n in node[1])
    if kind == "alt":
        return "|".join(_emit(n, perl, begin) for n in node[1])
    if kind == "group":
        return ("(%s)" if node[2] else "(?:%s)") % _emit(node[1], perl, begin)
    if kind == "rep":
        _, body, lo, hi, lazy, _ = node
        s = _emit(body, perl, begin)
        if body[0] not in ("set", "group"):
            s = "(?:%s)" % s
        q = {(0, None): "*", (1, None): "+", (0, 1): "?"}.get((lo, hi))
        return s + (q or ("{%d}" % lo if lo == hi else "{%d,%s}" % (lo, "" if hi is None else hi))) + "?" * lazy
    if kind == "look":
        return "(?%s%s%s)" % ("" if node[1] else "<", "!" if node[2] else "=", _emit(node[3], perl, begin))
    at = node[1]
    if at == "start":
        return "\\A" if begin else "(?!)"
    if at == "end":
        return "(?=\\n?\\Z)" if perl else "\\Z"
    w = "[0-9A-Za-z_]"
    if at == "opens":
        return "(?<!%s)(?=%s)" % (w, w)
    if at == "closes":
        return "(?<=%s)(?!%s)" % (w, w)
    if perl:
        edge = "(?:(?<!%s)(?=%s)|(?<=%s)(?!%s))" % (w, w, w, w)
        return edge if at == "word" else "(?:(?<!%s)(?!%s)|(?<=%s)(?=%s))" % (w, w, w, w)
    # (the default dialect: \b always holds at both ends of the text, \B never)
    if at == "word":
        return "(?:\\A|\\Z|(?<!%s)(?=%s)|(?<=%s)(?!%s))" % (w, w, w, w)
    return "(?:(?<=%s)(?=%s)|(?<=[^0-9A-Za-z_])(?=[^0-9A-Za-z_]))" % (w, w)


class Regex:
    """A pattern ready to run on the texts it was made for."""

    keeps = False  # (whether it keeps memory of its own from one text to the next)

    def __init__(self, tree, groups, perl, wide):
        import re
        self.groups, self.perl, self.wide = groups, perl, wide
        ats = {n[1] for n in _walk(tree) if n[0] == "at"}
        self.first = re.compile(_emit(tree, perl, True))
        # (R's default dialect goes on after a match with the rest of the text alone: ^ doesn't hold there, and the
        # character before is forgotten)
        self.cut = not perl and bool(ats & _WORDS)
        # (whether a search of the rest of the text differs from one of the text from there on)
        self.fresh = self.cut or bool(ats & _WORDS) or "start" in ats or any(n[0] == "look" for n in _walk(tree))
        self.rest = re.compile(_emit(tree, perl, False)) if "start" in ats or self.cut else self.first

    def guard(self, follower):
        """Have follower look at each match before it is used."""
        same = self.rest is self.first
        self.first = _Guarded(self.first, follower)
        self.rest = self.first if same else _Guarded(self.rest, follower)

    def search(self, s):
        return self.first.search(s)

    def matches(self, s, every):
        """sub()'s match or gsub()'s matches in s, as (start, end, match)."""
        m, base, n = self.first.search(s), 0, len(s)
        while m is not None:
            b, e = base + m.start(), base + m.end()
            yield b, e, m
            if not every or e == n and (b < e or not n) or b == n:
                return
            # (after an empty match one character is passed over)
            at = e if b < e else e + 1
            if at > n:
                return
            m, base = self.again(s, at)
            # (no empty match right after one that wasn't)
            if m is not None and b < e and m.start() == m.end() and base + m.start() == at:
                if at == n:
                    return
                m, base = self.again(s, at + 1)

    def all(self, s):
        """gregexpr()'s matches in s, as (start, end, match): unlike gsub()'s, one that is empty may follow one that
        isn't, and none is looked for at the end of s."""
        if not s:
            # (the default dialect finds nothing in "", R 4.5.3)
            m = self.first.search(s) if self.perl else None
            if m is not None:
                yield 0, 0, m
            return
        m, base, n = self.first.search(s), 0, len(s)
        while m is not None:
            b, e = base + m.start(), base + m.end()
            yield b, e, m
            at = e if b < e else e + 1
            if at >= n:
                return
            m, base = self.again(s, at)

    def pieces(self, s):
        """strsplit()'s pieces of s, as (start, end): each search is of the rest of the text, as a text of its own."""
        at, n = 0, len(s)
        while at < n:
            if self.fresh and at:
                m, base = self.first.search(s[at:]), at
            else:
                m, base = self.first.search(s, at), 0
            if m is None:
                yield at, n
                return
            b, e = base + m.start(), base + m.end()
            if e == at:
                if self.wide and s.isascii():
                    # (R 4.5.3: strsplit(c("\u00e9", "ab"), "^")[[2]] is "" "", not "a" "b")
                    raise NotSupported("strsplit() at an empty match, where some of the text isn't ASCII")
                yield at, at + 1  # (an empty match here cuts one character)
                at += 1
            else:
                yield at, b
                at = e

    def again(self, s, at):
        if self.cut:
            return self.rest.search(s[at:]), at
        return (self.first if self.perl else self.rest).search(s, at), 0


class _Guarded:
    """A compiled pattern whose matches are refused where R might take another."""

    def __init__(self, rx, follower):
        self.rx, self.follower = rx, follower

    def search(self, s, at=0):
        m = self.rx.search(s, at)
        if m is not None:
            self.follower.sure(s, m.start(), m.end())
        return m


class Followed(Regex):
    """The same for Rill's own matcher."""

    keeps = True

    def __init__(self, perl, wide, follower, stack):
        self.groups, self.perl, self.wide, self.stack = 0, perl, wide, stack
        self.cut = self.fresh = False
        self.first = self.rest = follower


def _follower(tree, perl, texts, share, what):
    """Rill's own matcher for tree, and what it keeps, in bytes."""
    from .rxfollow import HELD_BYTES, Follower
    return (Follower(_uncaptured(tree), perl, share, what),
            HELD_BYTES // share + max((len(s) for s in texts if s), default=0) + 100)


def _follows(tree, fn, perl):
    """Whether Rill's own matcher can run the pattern of tree, whose groups nothing asks about."""
    ats = {n[1] for n in _walk(tree) if n[0] == "at"}
    if fn == "strsplit" and ats or fn in ("gsub", "gregexpr") and not perl and ats & _WORDS:
        return False  # (each search is of the rest of the text as a text of its own)
    for n in _walk(tree):
        if n[0] == "look" or n[0] == "rep" and (n[4] and not perl or n[3] != 1 and perl and _empty(n[1])):
            return False  # (a turn that takes nothing ends perl's repeat, which the automaton doesn't show)
    try:
        _Automaton(tree, MAX_PLACES)
    except _Costly:
        return False
    return True


def _ambiguous(tree):
    """Whether what a group holds could depend on the order ways are tried in, beyond each repeat taking all it can."""
    c = _Cost(tree)
    if not c.ways:
        return False
    for n in _walk(tree):
        if n[0] == "alt" or n[0] == "rep" and n[1][0] != "set":
            return True
    return False


_ready = {}


def prepare(p, fn, perl=False, fold=False, groups=False, extra=(), share=1):
    """Pattern p's (tree, parser), refused where no text could make it run; extra: the characters of the texts that
    aren't ASCII, for the default dialect's classes; share: how many patterns the call has."""
    key = (p, fn, perl, fold, groups, extra, share)
    got = _ready.get(key)
    if got is not None:
        return got
    what = fn + "()"
    if "\0" in p or len(p) > 2000:
        raise NotSupported("%s with this pattern" % what)
    parser = _Parser(p, perl, fold, extra, what)
    tree = parser.parse()
    from .textfns import LONGEST
    if _compiled(tree) > COMPILED_MAX if perl else _long(tree) > LONGEST:
        raise NotSupported("%s with a regular expression this large" % what)
    hard = "%s with a regular expression that could take too long, or match in more than one way" % what
    whole, follows = _uncaptured(tree), False
    placed = not perl and fn not in ("grepl", "grep")  # (those ask only whether there is a match, not which)
    try:
        if not perl and _odd_empty(tree):
            raise NotSupported("%s with this choice between assertions" % what)
        if not perl and _deep_braces(tree):
            raise NotSupported("%s with {} inside repeats of repeats" % what)
        follows = not (groups and parser.groups) and _follows(whole, fn, perl)
        if placed:
            varies = [n for n in _walk(tree) if n[0] == "alt" or n[0] == "rep" and (n[2] != n[3] or n[4])]
            if any(n[0] == "rep" and n[4] for n in varies):
                if len(varies) > 1 or not _plain_lazy(tree, varies[0]):
                    raise NotSupported(hard)
            elif varies and not _always_longest(tree, share):
                # (the longer branch first, where their lengths are fixed: Mr|Mrs as Mrs|Mr)
                tree = _longer_first(tree if groups else _uncaptured(tree))
                if not _always_longest(tree, share):
                    raise _Costly()
            if groups and parser.groups and _ambiguous(tree):
                raise NotSupported(hard)
        if fn == "regexec" and any(n[0] == "group" and n[2] and _width(n[1]) == 0 for n in _walk(tree)) and any(
                n[0] == "alt" or n[0] == "rep" and n[2] == 0 for n in _walk(tree)):
            # (R 4.5.3 puts one that took no part at the end of the match: regexec("c|b($)", "c") has it at 2)
            raise NotSupported("%s with a group that can only match nothing" % what)
        if groups and _skipped(tree):
            raise NotSupported("%s with a group that a repeat around it can pass over" % what)
        _Cost(tree)
    except _Costly:
        if not follows:
            raise NotSupported(hard) from None
        tree, parser.followed = whole, True
    try:
        if placed and _width(tree) is None and _two_ways(tree, share):
            if any(n[0] == "rep" and n[4] for n in _walk(tree)):
                raise NotSupported(hard)
            parser.guarded = True
    except _Costly:
        raise NotSupported(hard) from None
    if not groups:
        tree = _uncaptured(tree)
    if len(_ready) >= 64:
        _ready.clear()
    _ready[key] = tree, parser
    return tree, parser


def check(p, fn, perl, fold, groups, share=1, wide=False):
    """Refuse p before the call's arguments run, if no text could make it run."""
    try:
        tree, parser = prepare(p, fn, perl, fold, groups, (), share)
    except _Invalid:
        return  # (R's own error, when the call runs)
    if wide or not p.isascii():
        _beyond_ascii(tree, parser, fn, not p.isascii())


def _beyond_ascii(tree, parser, fn, here):
    """Refuse what R does in a way of its own where something in the call isn't ASCII; here: the pattern or one of its
    texts, not only what replaces a match or a level no element has (there R 4.5.3 differs only by the last one:
    6,000 random patterns)."""
    what = fn + "()"
    if here or fn == "strsplit":
        if parser.fold:
            raise NotSupported("%s with case ignored, in text that isn't ASCII" % what)
        if not parser.perl and any(n[0] == "at" and n[1] in _WORDS for n in _walk(tree)):
            raise NotSupported("%s with a word boundary in text that isn't ASCII" % what)
    # (R 4.5.3 finds "\\W{2}" in "bb" when another text isn't ASCII)
    if parser.classes and any(n[0] == "rep" and (n[2] > 1 or n[3] not in (None, 1)) for n in _walk(tree)):
        raise NotSupported("%s with a character class repeated by {}, in text that isn't ASCII" % what)


def build(sess, call, p, texts, fn, perl=False, fold=False, groups=False, wide=False, share=1):
    """Pattern p for texts (a list, None for NA), or R's warning and error, or a refusal.  groups: whether what the
    pattern's groups match is asked for; wide: whether something else in the call isn't ASCII;
    share: how many patterns the call has."""
    what = fn + "()"
    here = not p.isascii() or any(s is not None and not s.isascii() for s in texts)
    ascii_only = not wide and not here
    try:
        tree, parser = prepare(p, fn, perl, fold, groups, (), share)
        if not ascii_only:
            _beyond_ascii(tree, parser, fn, here)
            if parser.classes:
                odd = set()
                for s in texts:
                    if s is not None and not s.isascii():
                        odd.update(c for c in s if c > "\x7f")
                        if len(odd) > MAX_ALPHABET:
                            raise NotSupported("%s with a character class, on text in this many characters" % what)
                tree, parser = prepare(p, fn, perl, fold, groups, tuple(sorted(map(ord, odd))), share)
    except _Invalid as err:
        shown = "invalid regular expression '%s'" % p
        if perl:
            sess.warn("PCRE pattern compilation error\n\t'%s'\n\tat '%s'" % err.args, call)
            raise RError(shown, call) from None
        if fn == "regexec":
            raise RError("regcomp error: '%s'" % err.args, call) from None
        if not ascii_only and fn in ("grepl", "grep", "regexpr", "gregexpr"):
            raise RError("invalid regular expression, reason '%s'" % err.args, call) from None
        sess.warn("TRE pattern compilation error '%s'" % err.args, call)
        raise RError("%s, reason '%s'" % (shown, err.args[0]), call) from None
    # (strsplit searches the rest after each piece as a text of its own, where ^ holds again)
    anchored = fn != "strsplit" and (
        tree == ("at", "start") or tree[0] == "cat" and tree[1][:1] == [("at", "start")])
    # (these count their matches before they build the result)
    passes = 2 if fn in ("sub", "gsub", "strsplit", "gregexpr") else 1
    wide = not perl and not ascii_only

    def followed():
        follower, stack = _follower(tree, perl, texts, share, what)
        rx = Followed(perl, wide, follower, stack)
        if parser.guarded:
            rx.guard(follower)
        return rx
    if parser.followed:
        return followed()
    rx = Regex(tree, parser.groups if groups else 0, perl, wide)
    cost = _Cost(tree)
    try:
        if passes * cost.bound(texts, anchored) > BUDGET or cost.turns > MAX_TURNS:
            raise _Costly()
    except _Costly:
        if not (groups and parser.groups) and _follows(_uncaptured(tree), fn, perl):
            return followed()
        raise NotSupported("%s with this regular expression on text this long" % what) from None
    # (where each search is of a copy of the rest: strsplit's of a pattern that sees where the text starts, and
    # every search but the first in the default dialect with a word boundary)
    copies = rx.fresh if fn == "strsplit" else rx.cut and fn in ("gsub", "gregexpr")
    if copies and sum(len(s) ** 2 for s in texts if s) > 4 * 10 ** 9:
        raise NotSupported("%s with this regular expression on text this long" % what)
    rx.stack = cost.stack
    if rx.fresh or rx.cut:
        # (the copy searched last and the one made next, up to 4 bytes a character)
        rx.stack += 8 * max((len(s) for s in texts if s), default=0)
    if parser.guarded:
        follower, stack = _follower(tree, perl, texts, share, what)
        rx.guard(follower)
        rx.keeps, rx.stack = True, rx.stack + stack
    return rx
