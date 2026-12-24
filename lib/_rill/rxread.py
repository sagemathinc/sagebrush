"""Reading a text with a regular expression one character at a time, for the patterns that Sagebrush's re can't be
given: where matches start, and where they end. No loop over a text is here: the caller has them. NOTES.md of this
module's making holds the proofs in full.

    readable(tree)                         _Costly if this module can't read the tree
    r = Reading(tree, perl, what, share)   the same, or NotSupported once the allowance of steps is used up
    t = r.text(s)                          s as its kinds of characters, with "nothing" before and after it: place i
                                           is between t[i] and t[i + 1]
    stand = stand[t[j]]                    reads a character. It judges the place between that one and the one before:
                                           stand.yes: a match starts (or ends) there; stand.over: no yes can follow

    Starts:      stand = r.back;           read t[n], ..., t[0];   yes after t[i]: a match starts at i
    End from b:  stand = r.at(t[b]);       read t[b + 1], ... to over or the end of t;   the last yes, after t[i + 1]:
                                           the match ends at i
    Later:       stand = r.later(t[b + 1]);  for a match from b to e > b: read t[b + 2], ..., t[e + 1];
                 stand = stand.closed();   read t[e + 2], ...;   the first yes: another match starts in b + 1 .. e and
                                           ends after e; over or the end of t: none does

A stand is all that matters of what was read: the places in the pattern where a way can go on. There are finitely
many, made when a text first needs them. (Aho, Sethi, Ullman, Compilers, 1986, 3.6 and 3.7: the subset construction,
and making its transitions only when they are used.)
"""

import bisect

from .eval import NotSupported
from .regex import _CLASS, TOP, _Costly

LONGEST = 3000          # characters of a tree with {m,n} written out (the caller's rule)
# The allowance of a call, in steps: a step is one entry of a walk (_Stand.__missing__), or as below. All constants are
# measured, CPython 3.14 on the development host (tests/limits.py, search.py, sizes.py): a step takes at most about 0.2
# microseconds, so a call's take 0.8 s at most; the largest call found takes 27 MB, 40 MB are allowed.
STEPS = 3500000
WAY = 20                # a way made: 158 bytes, 0.6 microseconds
MET = 12                # one that a walk can meet once more for each turn around it, in perl's: 100 bytes meanwhile
STAND = 60              # a stand, 470 bytes, and 1 for each way in it, 8 bytes
READ = 10               # a stand's answer to one more kind of character
CELL = 20               # a stretch of characters looked up,
SET = 2                 # and each set it is looked up in: 0.4 microseconds
KEPT = 65536            # characters whose kind is kept, of all patterns of a call: 112 bytes each; others are looked
#                         up, 0.25 microseconds each time (outside the allowance: that is reading, not building)

PLAIN, WORD, NOTHING, LAST = range(4)           # what a condition can ask of a neighbour; LAST: perl's "\n" at the end
BACK, FIRST, ANY, OPEN = range(4)               # what a stand is for: starts, perl's end, the greatest end, later ones
_ATS = frozenset(("start", "end", "word", "inside", "opens", "closes"))
_FLAG = 20                                      # bits for the number of a way: at most STEPS / WAY of them


def readable(tree):
    """(ways, depth) of tree as _link writes it out, at most; _Costly if it isn't for this module."""
    long, ways, deep = _measure(tree)
    if long > LONGEST:
        raise _Costly()
    return ways, deep


def _measure(node):
    kind = node[0]
    if kind == "set" or kind == "at" and node[1] in _ATS:
        return int(kind == "set"), 1, 0
    if kind == "group":
        return _measure(node[1])
    if kind in ("cat", "alt"):
        parts = [_measure(n) for n in node[1]]
        return sum(p[0] for p in parts), 1 + sum(p[1] for p in parts), max((p[2] for p in parts), default=0)
    if kind != "rep":
        raise _Costly()
    long, ways, deep = _measure(node[1])
    least, most = node[2:4]
    turns, free = (max(least, 1), 1) if most is None else (most, most - least)
    return turns * long, 1 + turns * ways + 3 * free, deep + (free > 0)     # (3: choice, turn and turned in _link)


def _holding(before, after, perl):
    """The conditions that hold between two characters (the task's table, line by line)."""
    left, right = before == WORD, after == WORD
    word = left != right or not perl and NOTHING in (before, after)
    return ("start" if before == NOTHING else "", "end" if after in (NOTHING, LAST) else "",
            "word" if word else "inside", "opens" if right and not left else "closes" if left and not right else "")


class _Kinds(dict):
    """Code point -> its kind, as a character: characters that no set and no condition tells apart are one kind
    (Compilers, 3.9, on the size of tables). So a stand has few answers, whatever the text."""
    __slots__ = ("reading", "sets", "cuts", "cells", "numbers", "words", "room")

    def __init__(self, reading, sets, words, room):
        self.reading, self.sets, self.room = reading, sets, room
        reading.spend(2 * sum(map(len, sets)))
        self.words = _CLASS["word"] if words else ()
        # (Between two neighbouring cuts no set changes: each is a union of such cells.)
        self.cuts = sorted({c for ivs in (*sets, self.words) for lo, hi in ivs for c in (lo, hi + 1)})
        self.cells, self.numbers = {}, {}

    def takes(self, c):
        """For each set, whether c is in it."""
        self.reading.spend(CELL + SET * len(self.sets))
        return bytes([_within(ivs, c) for ivs in self.sets])

    def __missing__(self, c):
        cell = bisect.bisect(self.cuts, c)
        kind = self.cells.get(cell)
        if kind is None:
            key = self.takes(c), WORD if _within(self.words, c) else PLAIN
            kind = self.numbers.get(key)
            if kind is None:
                kind = self.numbers[key] = chr(len(self.reading.kinds))
                self.reading.kinds.append(key)
            self.cells[cell] = kind
        if len(self) < self.room:
            self[c] = kind
        return kind


def _within(ivs, c):
    i = bisect.bisect(ivs, (c, TOP + 1))
    return i > 0 and c <= ivs[i - 1][1]


class Reading:
    """A tree made ready to read texts with. share: how many patterns the call has; what: its name in a refusal."""

    def __init__(self, tree, perl, what, share=1):
        ways, deep = readable(tree)
        self.perl, self.what, self.left = perl, what, STEPS // share
        self.spend(ways * (2 * WAY + (MET * deep if perl else 0)))
        # A way is what can come next in the pattern: (what, its value, the way after it). Number 0: the pattern's end
        self.ways, sets, ats = [("done", None, None)], {}, set()
        self.begin = self._link(tree, 0, 0, False, sets, ats)
        self.backwards = self._link(tree, 0, 0, True, sets, ats)
        self.stands = {}
        self.kinds = []                         # for each kind: which sets take it, and what conditions ask of it
        self.kind = _Kinds(self, tuple(sets), ats & {"word", "inside", "opens", "closes"}, KEPT // share)
        self.kinds += [(bytes(len(sets)), NOTHING if ats else PLAIN), (self.kind.takes(10), LAST if ats else PLAIN)]
        self.back = self.stand(BACK, self.kinds[0][1], False, ())

    def spend(self, steps):
        self.left -= steps
        if self.left < 0:
            raise NotSupported("%s with a regular expression that has this many ways to match" % self.what)

    def _way(self, *way):
        self.ways.append(way)
        return len(self.ways) - 1

    def _link(self, node, to, deep, back, sets, ats):
        """The way that begins node and goes on with way `to` (back: node read from its end). deep: how many turns
        are around it whose being empty matters. (Compilers, 3.7, builds from the parts in the same manner.)"""
        kind = node[0]
        if kind == "group":
            return self._link(node[1], to, deep, back, sets, ats)
        if kind == "cat":
            for n in node[1] if back else reversed(node[1]):
                to = self._link(n, to, deep, back, sets, ats)
            return to
        if kind == "alt":       # (Choices are kept last first: _Stand takes them from the end of a list.)
            return self._way("choice", None, [self._link(n, to, deep, back, sets, ats) for n in reversed(node[1])])
        if kind == "set":
            return self._way("set", sets.setdefault(node[1], len(sets)), to)
        if kind == "at":
            ats.add(node[1])
            return self._way("at", node[1], to)
        _, body, least, most, lazy, _ = node
        out, need = to, least

        def choice(more):
            return self._way("choice", None, [more, out] if lazy else [out, more])

        # X{2,4} is XX(X(X)?)?; X{2,} is XX+, where one turn can come again, also the last that must be (proof 3)
        for _ in range(1 if most is None else most - least):
            end = self._way("turned", (deep + 1, out), to)
            begin = self._way("turn", deep + 1, self._link(body, end, deep + 1, back, sets, ats))
            to = choice(begin)
            if most is None:
                self.ways[end] = "turned", (deep + 1, out), to
                if least:
                    to, need = begin, least - 1
        for _ in range(need):
            to = self._link(body, to, deep, back, sets, ats)
        return to

    def text(self, s):
        end = "\0"
        if self.perl and s[-1:] == "\n":
            s, end = s[:-1], "\1\0"
        return "\0" + s.translate(self.kind) + end

    def at(self, before):
        return self.stand(FIRST if self.perl else ANY, self.kinds[ord(before)][1], False, (self.begin,))

    def later(self, before):
        return self.stand(OPEN, self.kinds[ord(before)][1], False, ())

    def stand(self, use, side, yes, ways):
        key = use, side, yes, ways
        found = self.stands.get(key)
        if found is None:
            self.spend(STAND + len(ways))
            found = self.stands[key] = _Stand()
            found.reading, found.use, found.side, found.yes, found.ways = self, use, side, yes, ways
            found.over = not ways and use in (FIRST, ANY)
        return found


class _Stand(dict):
    """Between two characters: kind of the next one -> the stand after it. ways: where the pattern can go on, for
    perl's end in the order of preference. side: what conditions ask of the character just read."""
    __slots__ = ("reading", "use", "side", "yes", "ways", "over")

    def closed(self):
        return self.reading.stand(ANY, self.side, False, self.ways)

    def __missing__(self, kind):
        r, use = self.reading, self.use
        takes, side = r.kinds[ord(kind)]
        holding = _holding(side, self.side, r.perl) if use == BACK else _holding(self.side, side, r.perl)
        todo = list(reversed(self.ways))
        if use == BACK or use == OPEN:          # (A match may begin at each place.)
            todo.append(r.backwards if use == BACK else r.begin)
        # All ways that take nothing are gone through, the preferred first, up to a set that takes the character. One
        # that was met is left out: what it leads to is there already, and earlier (NOTES.md, proof 1).
        # An entry is a way's number, and above it the outermost turn that began at this very place, 0 for none: all
        # turns inside that one began here too, so whether a turn took nothing is known (proof 2).
        ways, left, met, found, yes = r.ways, r.left - READ, set(), {}, False
        while todo:
            entry = todo.pop()
            left -= 1
            if left < 0:
                break
            if entry in met:
                continue
            met.add(entry)
            what, value, to = ways[entry & (1 << _FLAG) - 1]
            begun = entry >> _FLAG << _FLAG
            if what == "set":
                if takes[value]:
                    found[to] = None
            elif what == "choice":
                todo += [begun + n for n in to] if begun else to
            elif what == "turn":
                # (Only the first way's end depends on it, not which ends there are: proof 4.)
                todo.append((begun or value << _FLAG) + to if use == FIRST else to)
            elif what == "turned":
                if begun:                       # it took nothing: the last one of its repeat
                    todo.append((0 if begun >> _FLAG == value[0] else begun) + value[1])
                else:
                    todo.append(to)
            elif what == "at":
                if value in holding:
                    todo.append(begun + to)
            else:
                yes = True
                if use == FIRST:                # what comes after it in the order can't be the first way
                    break
        r.left = left
        r.spend(len(found))
        after = self[kind] = r.stand(use, side, yes, tuple(found) if use == FIRST else tuple(sorted(found)))
        return after
