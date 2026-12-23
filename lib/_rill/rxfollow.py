"""Rill's own matcher, for what Sagebrush's backtracking re can't tell about a regular expression (regex.py). Written
from the published method (Thompson's automaton and the subset construction, each state built when a text first needs
it).

One search reads a text twice at most, however the pattern is built: once from its end, to mark every place where a
match can start, and then from a place marked, to find where the match that starts there ends.  In the default
dialect that is where the longest one ends.  In perl's it is where the first one ends, in the order a backtracking
engine tries: the ways are kept in that order, and those after one that has matched are dropped.

The marks serve all searches of a text, but each match is read for itself, and as far as it might still get longer:
gsub("a|a.*b", "", x) reads 500,500 characters of 1,000 "a". MAX_READ is the limit on that.

It says where a match is, not what its groups hold.  sure() says whether R's default dialect takes that match: R
4.5.3 sometimes passes over the first place a match can start, for one that starts inside that match, or right after
it, and ends later (sub("(b|c|cc)(b|c|cc)", "-", "bccc") is "b-"). In 15,000 random patterns over all short texts it
did so only for patterns that can match one text in two ways (rxsame.py, two_ways), and never for one whose matches
all have the same length.
"""

from .eval import NotSupported
from .regex import _CLASS, _Costly, _walk

# Rill's own limits, measured as regex.py's are
MAX_PLACES = 3000       # positions of the automaton
MAX_WORK = 2000000      # steps to build the states of one call's patterns, each its share: under 1 s
MAX_READ = 2 * 10 ** 7  # characters one call reads, going back over the text included: 2.4 s at 8 million a second
EACH = 15               # what one search costs, in characters: its call and set-up, about 1.5 microseconds
HELD_BYTES = 5 << 23    # what those states can hold, reserved by the caller: up to 5 MB measured for each of three

# (what stands beside a place in the text: its edge, a word character, another one, perl's "\n" that ends the text)
_EDGE, _WORD, _OTHER, _LAST = range(4)


def _has(ivs, c):
    return any(lo <= c <= hi for lo, hi in ivs)


class _Automaton:
    """The tree as an automaton of numbered nodes, for the states below."""

    def __init__(self, tree, most=MAX_PLACES):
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


def _backwards(t):
    """The tree that matches the same texts read from their end."""
    kind = t[0]
    if kind == "cat":
        return kind, [_backwards(n) for n in reversed(t[1])]
    if kind == "alt":
        return kind, [_backwards(n) for n in t[1]]
    if kind in ("rep", "group"):
        return (kind, _backwards(t[1])) + t[2:]
    return t


class _Row(dict):
    """One state: for each character read in it, (whether a match is there, the next state or None)."""

    __slots__ = ("kernel", "beside")


class _States:
    """The states of one direction.  back: from the end of the text, a match beginning anywhere; first: only the ways
    that come before one that has matched; more: a match may also begin at every place read, going forwards."""

    def __init__(self, tree, perl, back, first, work, what, more=False):
        a = _Automaton(_backwards(tree) if back else tree)
        self.nodes, self.start, self.perl, self.back, self.first = a.nodes, a.start, perl, back, first
        self.more = back or more
        self.ats = any(n[0] == "at" for n in a.nodes)
        self.rows, self.left, self.what = {}, work, what

    def row(self, kernel, beside):
        key = kernel, beside
        got = self.rows.get(key)
        if got is None:
            self.left -= 25 + len(kernel) // 2
            got = self.rows[key] = _Row()
            got.kernel, got.beside = key
        return got

    def begin(self, beside):
        return self.row((self.start,), beside if self.ats else _OTHER)

    def kind(self, c):
        return _WORD if self.ats and _has(_CLASS["word"], ord(c)) else _OTHER

    def holds(self, at, left, right):
        if at == "start":
            return left == _EDGE
        if at == "end":
            return right in (_EDGE, _LAST)
        w1, w2 = left == _WORD, right == _WORD
        if at == "opens":
            return w2 and not w1
        if at == "closes":
            return w1 and not w2
        # (the default dialect: \\b always holds at both ends of the text, \\B never)
        edge = not self.perl and _EDGE in (left, right)
        return edge or w1 != w2 if at == "word" else not edge and w1 == w2

    def step(self, row, c, beside):
        """What row does at character c, "" for the edge of the text; beside: c's kind."""
        sides = (beside, row.beside) if self.back else (row.beside, beside)
        nodes, out, done, matched = self.nodes, [], set(), False
        stack = list(reversed(row.kernel))
        while stack:
            k = stack.pop()
            if k in done:
                continue
            done.add(k)
            n = nodes[k]
            if n[0] == "set":
                if c and _has(n[1], ord(c)):
                    out.append(n[2])
            elif n[0] == "split":
                stack.extend(reversed(n[1]))
            elif n[0] == "at":
                if self.holds(n[1], *sides):
                    stack.append(n[2])
            else:
                matched = True
                if self.first:
                    break
        self.left -= len(done) + 8
        if self.left < 0:
            raise NotSupported("%s with a regular expression that has this many ways to match" % self.what)
        if self.more and c:
            out.append(self.start)
        kernel = tuple(dict.fromkeys(out)) if self.first else tuple(sorted(set(out)))
        got = row[c] = matched, self.row(kernel, beside if self.ats else _OTHER) if kernel else None
        return got


class Span:
    """Where a match is, as re's match objects say it."""

    __slots__ = ("s", "b", "e")

    def __init__(self, s, b, e):
        self.s, self.b, self.e = s, b, e

    def start(self):
        return self.b

    def end(self):
        return self.e

    def span(self, _):
        return self.b, self.e  # (group 0: a pattern whose groups are asked for doesn't come here)

    def group(self, _):
        return self.s[self.b:self.e]


class Follower:
    """The pattern of tree, searched as a compiled pattern of re is."""

    def __init__(self, tree, perl, share, what):
        if any(n[0] == "look" for n in _walk(tree)):
            # (what one asks for can be further away than the characters beside a place; _follows sends none here)
            raise NotSupported("%s with a lookaround in a regular expression that has this many ways to match" % what)
        self.perl, self.what, work = perl, what, MAX_WORK // (3 * share)
        self.ends, self.begins = _States(tree, perl, False, perl, work, what), _States(tree, perl, True, False, work, what)
        self.more = None if perl else _States(tree, perl, False, False, work, what, True)
        self.text, self.marks, self.left = None, None, MAX_READ // share
        self.guarded = False  # (whether sure() is asked about each match)

    def count(self, n):
        self.left -= n
        if self.left < 0:
            self.over()

    def over(self):
        raise NotSupported("%s with a regular expression that reads this much text over again" % self.what)

    def mark(self, s):
        """Every place where a match can start."""
        self.count(len(s))
        self.text = self.marks = None
        t, j = self.begins, len(s)
        marks, row, last = bytearray(j + 1), t.begin(_EDGE), self.perl
        for c in reversed(s):
            got = row.get(c)
            if got is None:
                got = t.step(row, c, t.kind(c))
                if last and c == "\n" and t.ats:
                    # ("$" holds before it too)
                    got = row[c] = got[0], t.row(got[1].kernel, _LAST)
            last = False
            if got[0]:
                marks[j] = 1
            row = got[1]
            j -= 1
        got = row.get("") or t.step(row, "", _EDGE)
        marks[0] = got[0]
        self.text, self.marks = s, marks

    def end(self, s, b):
        """Where the match that starts at b ends."""
        t, n, best, j = self.ends, len(s), b, b
        row = t.begin(t.kind(s[b - 1]) if b else _EDGE)
        # (perl's "$" sees the "\n" that ends the text: that character is stepped over on its own)
        stop, far = n - 1 if self.perl and t.ats and s.endswith("\n") else n, b + self.left
        # (it reads no further than what is left of MAX_READ)
        while j < (stop if stop < far else far):
            got = row.get(s[j])
            if got is None:
                got = t.step(row, s[j], t.kind(s[j]))
            if got[0]:
                best = j
            row = got[1]
            if row is None:
                break
            j += 1
        if row is not None and j < stop:
            self.over()
        if row is not None and j < n:
            last = row.get("\n$")
            if last is None:
                kept = row.pop("\n", None)
                last = row["\n$"] = t.step(row, "\n", _LAST)
                del row["\n"]
                if kept:
                    row["\n"] = kept
            matched, after = last
            if matched:
                best = j
            row, j = after, n
        if row is not None and (row.get("") or t.step(row, "", _EDGE))[0]:
            best = n
        self.count(j - b + EACH)
        return best

    def sure(self, s, b, e):
        """Refuse the match from b to e where another starts in it, or at its end, and ends later."""
        if s is not self.text:
            self.mark(s)
        if self.marks.find(1, b + 1, e + 1) < 0:
            return
        t, n, j, far = self.more, len(s), b + 1, b + self.left
        if e > far:
            self.over()
        row = t.begin(t.kind(s[b]))
        while j < e:
            row = (row.get(s[j]) or t.step(row, s[j], t.kind(s[j])))[1]
            j += 1
        t = self.ends
        row = t.row(row.kernel, row.beside)
        while row is not None and j <= n:
            if j > far:
                self.over()
            c = s[j] if j < n else ""
            matched, row = row.get(c) or t.step(row, c, t.kind(c) if c else _EDGE)
            if matched and j > e:
                raise NotSupported("%s with a pattern that matches in two ways, on text where R may not take the first match" % self.what)
            j += 1
        self.count(j - b + EACH)

    def search(self, s, at=0):
        """The first match that starts at `at` or later.  s is always the whole text, so ^ holds at its start only, and
        what stands before `at` is seen.  Where R searches the rest of a text as a text of its own and that makes a
        difference, the pattern doesn't come here (regex.py, _follows)."""
        if s is not self.text:
            self.mark(s)
        b = self.marks.find(1, at)
        if b < 0:
            return None
        e = self.end(s, b)
        if self.guarded:
            self.sure(s, b, e)
        return Span(s, b, e)
