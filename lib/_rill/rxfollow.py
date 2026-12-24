"""Rill's own matcher, for what Sagebrush's backtracking re can't tell about a regular expression (regex.py): the loops
over a text.  What a pattern does with the next character is rxread.py's.

One search reads a text twice at most, however the pattern is built: once from its end, to mark every place where a
match can start, and then from a place marked, to find where the match that starts there ends.  In the default
dialect that is where the longest one ends, in perl's where the first one does, in the order a backtracking engine
tries.

The marks serve all searches of a text, but each match is read for itself, and as far as it might still get longer:
gsub("a|a.*b", "", x) reads 500,500 characters of 1,000 "a". MAX_READ is the limit on that.

It says where a match is, not what its groups hold.  sure() says whether R's default dialect takes that match: R
4.5.3 sometimes passes over the first place a match can start, for one that starts inside that match and ends later
(sub("(b|c|cc)(b|c|cc)", "-", "bccc") is "b-").  In 15,000 random patterns over all short texts it did so only for
patterns that can match one text in two ways (rxsame.py, two_ways), and never for one whose matches all have the same
length.
"""

from .eval import NotSupported
from .regex import _walk
from .rxread import KEPT, Reading

# Rill's own limits, measured as regex.py's are
MAX_READ = 2 * 10 ** 7  # characters one call reads, going back over the text included
EACH = 15               # what one search costs, in characters: its call and set-up, about 1.5 microseconds
# What a text costs beside its characters, in characters.  Measured (CPython 3.14, one core, the best of 5 passes over
# 200,000 texts, "a?(ab)?a" and "(a|b)*a(a|b){60}"): 0.6 microseconds to mark and search an empty text, 0.7 one of a
# character.  So a call over many short texts stops in time too
EACH_TEXT = 8
# and each of its characters once no more kinds are kept (rxread.KEPT), besides the one it is.  Measured (CPython 3.14,
# one core, the best of 5 passes over 140,000 different characters, "(.|..)*x"): 0.31 microseconds to look one up, 0.04
# where its kind is kept.  A character stands for 0.1 microseconds in MAX_READ, so one looked up is 3 of them
LOOKED_UP = 2
# Looking for the next mark, in places for one character: a look over 100,001 places without one takes 31 microseconds in
# Sagebrush's own Python (the best of 5 passes of 500), so 320 places in the 0.1 a character stands for
PLACES = 256
HELD_BYTES = 5 << 23    # what the patterns of a call can hold, reserved by the caller (40 MB: rxread.py)


def text_bytes(s):
    """What searching s holds besides: a mark for each character, and two copies of it as kinds of characters while the
    second is made; where it isn't ASCII, a kind can take as much as a character.

    The bounds are what these copies can take: for ASCII a byte for the text without its last line end; 2 for the kinds
    and 2 for the kinds with their two ends where another text of the call had over 255 kinds, else 1 each (5; the marks
    are made when one copy is gone); else 4 bytes each for the three copies, and the marks (13).  Measured as the peak
    Python allocates in mark() (tracemalloc, CPython 3.14, 300,001 characters, the kinds already known): 3.0 bytes a
    character for ASCII, 5.0 for one that ends in a line end, in perl's dialect, after a text with over 255 kinds; 6.0
    for characters past U+FFFF, 8.0 with 600 kinds of them.  Short texts took 133 to 189 bytes."""
    return len(s) * (5 if s.isascii() else 13) + 200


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
        # (the reading is made at the first text, when the caller has reserved what it can hold)
        self.what, self.reading, self.made, self.kept = what, None, (tree, perl, what, share), KEPT // share
        # (text's kinds, of the places 0 .. n: place i is between kinds[i] and kinds[i + 1])
        self.text, self.kinds, self.marks, self.left = None, None, None, MAX_READ // share
        self.guarded = False  # (whether sure() is asked about each match)

    def count(self, n):
        self.left -= n
        if self.left < 0:
            self.over()

    def over(self):
        raise NotSupported("%s with a regular expression that reads this much text over again" % self.what)

    def mark(self, s):
        """Every place where a match can start."""
        self.text = self.kinds = self.marks = None
        if self.reading is None:
            self.reading = Reading(*self.made)
        self.count(EACH_TEXT + len(s))
        kinds = self.reading.text(s)
        if len(self.reading.kind) >= self.kept:
            self.count(LOOKED_UP * len(s))
        i = len(s)
        marks, stand = bytearray(i + 1), self.reading.back
        while i >= 0:
            stand = stand[kinds[i]]
            if stand.yes:
                marks[i] = 1
            i -= 1
        self.text, self.kinds, self.marks = s, kinds, marks

    def end(self, b):
        """Where the match that starts at b ends."""
        kinds, stand = self.kinds, self.reading.at(self.kinds[b])
        # (it reads no further than what is left of MAX_READ)
        i, n, far, best = b, len(self.text), b + self.left, b
        while i <= n and not stand.over:
            if i > far:
                self.over()
            stand = stand[kinds[i + 1]]
            if stand.yes:
                best = i
            i += 1
        self.count(i - b)
        return best

    def sure(self, s, b, e):
        """Refuse the match from b to e where another starts in it, after b and before e, and ends later."""
        if s is not self.text:
            self.mark(s)
        if self.marks.find(1, b + 1, e) < 0:
            return
        kinds, n, i, far = self.kinds, len(s), b + 1, b + self.left
        if e > far:
            self.over()
        stand = self.reading.later(kinds[b + 1])
        while i < e:
            stand = stand[kinds[i + 1]]
            i += 1
        stand = stand.closed()  # (none starts at e or later)
        while i <= n and not stand.over:
            if i > far:
                self.over()
            stand = stand[kinds[i + 1]]
            if stand.yes and i > e:
                raise NotSupported("%s with a pattern that matches in two ways, on text where R may not take the first "
                                   "match" % self.what)
            i += 1
        self.count(i - b + EACH)

    def search(self, s, at=0):
        """The first match that starts at `at` or later.  s is always the whole text, so ^ holds at its start only, and
        what stands before `at` is seen.  Where R searches the rest of a text as a text of its own and that makes a
        difference, the pattern doesn't come here (regex.py, _follows)."""
        if s is not self.text:
            self.mark(s)
        b = self.marks.find(1, at)
        # (one that finds nothing costs its look too: the same text can be asked about many times)
        self.count(EACH + ((b if b >= 0 else len(s)) - at) // PLACES)
        if b < 0:
            return None
        e = self.end(b)
        if self.guarded:
            self.sure(s, b, e)
        return Span(s, b, e)
