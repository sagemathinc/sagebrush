"""Rill's own matcher, for the regular expressions Sagebrush's backtracking re can't be trusted with (regex.py): those
that could take too long there, or whose longest match it might not find first.  Written from the published method
(Thompson's automaton and the subset construction, each state built when a text first needs it).

A text is read twice at most, however the pattern is built: once from its end, to mark every place where a match can
start, and then from a place marked, to find where the match that starts there ends.  In the default dialect that is
where the longest one ends.  In perl's it is where the first one ends, in the order a backtracking engine tries: the
ways are kept in that order, and those after one that has matched are dropped.

It says where a match is, not what its groups hold.
"""

from .eval import NotSupported
from .regex import MAX_PLACES, _Automaton, _CLASS, _has

MAX_WORK = 2000000      # steps to build the states of one call's patterns, each its share
MAX_READ = 2 * 10 ** 7  # characters one call reads, going back over the text included
HELD_BYTES = 5 << 23    # what those states can hold, reserved by the caller

# (what stands beside a place in the text: its edge, a word character, another one, perl's "\n" that ends the text)
_EDGE, _WORD, _OTHER, _LAST = range(4)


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
    that come before one that has matched."""

    def __init__(self, tree, perl, back, first, work, what):
        a = _Automaton(_backwards(tree) if back else tree, MAX_PLACES)
        self.nodes, self.start, self.perl, self.back, self.first = a.nodes, a.start, perl, back, first
        self.ats = any(n[0] == "at" for n in a.nodes)
        self.rows, self.left, self.what = {}, work, what

    def row(self, kernel, beside):
        key = kernel, beside
        got = self.rows.get(key)
        if got is None:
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
        self.left -= len(done) + 5
        if self.left < 0:
            raise NotSupported("%s with a regular expression that has this many ways to match" % self.what)
        if self.back and c:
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
        self.perl, self.what, work = perl, what, MAX_WORK // (2 * share)
        self.ends, self.begins = _States(tree, perl, False, perl, work, what), _States(tree, perl, True, False, work, what)
        self.text, self.marks, self.left = None, None, MAX_READ // share

    def count(self, n):
        self.left -= n
        if self.left < 0:
            raise NotSupported("%s with a regular expression that reads this much text over again" % self.what)

    def mark(self, s):
        """Every place where a match can start."""
        self.count(len(s))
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
        stop = n - 1 if self.perl and t.ats and s.endswith("\n") else n
        while j < stop:
            got = row.get(s[j])
            if got is None:
                got = t.step(row, s[j], t.kind(s[j]))
            if got[0]:
                best = j
            row = got[1]
            if row is None:
                break
            j += 1
        if row is not None and j < n:
            kept = row.pop("\n", None)
            matched, after = t.step(row, "\n", _LAST)
            del row["\n"]
            if kept:
                row["\n"] = kept
            if matched:
                best = j
            row, j = after, n
        if row is not None and (row.get("") or t.step(row, "", _EDGE))[0]:
            best = n
        self.count(j - b)
        return best

    def search(self, s, at=0):
        if s is not self.text:
            self.mark(s)
        b = self.marks.find(1, at)
        return None if b < 0 else Span(s, b, self.end(s, b))
