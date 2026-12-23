"""Two questions about a pattern's tree (regex.py, _Parser): is the first match always the longest, and can the tree
take one text in two ways.  A first-use module, for regex.py.

Both look for a counterexample among all texts.  The tree is unrolled into its spots, one for each character it can
take (a repeat's {m,n} written out), each with what can come after it in order of preference.  [Aho, Lam, Sethi, Ullman,
Compilers, 2nd ed., section 3.9: there these are sets.  That lists keep the order of the ways: NOTES.md, proof 1.]
"""

# Rill's own limits.  Measured in CPU time (CPython 3.14, one core of the busy development host; tests/timing.py and
# large.py): the slowest of 40 made to be slow and of 4,000 random large patterns took 0.23 s for one question, and
# 8.3 MB; ordinary ones 0.1 ms.  (a?){255}: 0.05 s and 0.15 s.
SPOTS_LONGEST, SPOTS_WAYS = 400, 3000  # spots of a tree, for each of the questions
BUILD = 200000           # entries of all the lists of a tree: 390 parts like "a*" come to it, in 0.03 s and 5 MB
STEPS_LONGEST = 1000000  # entries and letters gone through: 0.15 to 0.22 s where it ran out
STEPS_WAYS = 1000000     # pairs looked at: 0.20 s where it ran out
NEW_PAIR = 10            # (a pair kept counts as this many, for its memory: 100,000 at most)

DONE = -1  # (in a list: the tree is through; under it, the loops of _Spots)
NONE = frozenset()
_WORDS = frozenset(("word", "inside", "opens", "closes"))


class _Spots:
    """sets: the characters of each spot; after: for each spot, and last for the beginning, the list of what can come
    next: (spot or DONE, the place conditions passed on the way there), the preferred first; twice: whether something
    came up twice in one list; idle: whether a repeat without end has a turn that takes nothing.  With conditions False
    those are taken as true."""

    def __init__(self, tree, most, conditions):
        self.most, self.conditions, self.left = most, conditions, BUILD
        self.idle = self.twice = False
        self.sets, self.after, self.loops, self.same = [], [], [], {}
        self.after.append(self.build(tree, [(DONE, NONE)]))
        # (a loop's list names only loops around it, which were numbered before it: one pass opens them all)
        for k, items in enumerate(self.loops):
            self.loops[k] = self.opened(items)
        lists = {id(items): items for items in self.after}
        lists = {k: self.opened(items) for k, items in lists.items()}
        self.after = [lists[id(items)] for items in self.after]

    def spend(self, n):
        self.left -= n
        if self.left < 0 or len(self.sets) > self.most:
            self.refuse()

    def refuse(self):
        from .regex import _Costly  # (here, not above: regex.py imports this module in its middle)
        raise _Costly()

    def both(self, passed, more):
        got = passed | more
        return self.same.setdefault(got, got)  # (one copy of each: there are at most 64, and a set is 216 bytes)

    def once(self, items):
        """items without what is there already: a way that comes later to the same spot, by the same conditions, has the
        same continuations as the earlier one, so it is never first and adds no end."""
        self.spend(len(items))
        out = list(dict.fromkeys(items))
        self.twice |= len(out) < len(items)
        return out

    def opened(self, items):
        if all(q >= DONE for q, _ in items):
            return items
        out = []
        for q, passed in items:
            more = [(q, passed)] if q >= DONE else [(r, self.both(passed, c)) for r, c in self.loops[DONE - 1 - q]]
            self.spend(len(more))
            out += more
        return self.once(out)

    def build(self, node, then):
        """The list for the place before node, from `then`, the one for the place after it: the definition of the ways,
        case by case (NOTES.md, proof 1).  It recurses as deep as the tree is, not as long as it gets."""
        self.spend(1)
        kind = node[0]
        if kind == "set":
            self.sets.append(node[1])
            self.after.append(then)
            return [(len(self.sets) - 1, NONE)]
        if kind == "group":
            return self.build(node[1], then)
        if kind == "cat":
            for n in reversed(node[1]):
                then = self.build(n, then)
            return then
        if kind == "alt":
            out = []
            for n in node[1]:
                more = self.build(n, then)
                self.spend(len(more))
                out += more
            return self.once(out)
        if kind == "at":
            if not self.conditions:
                return then
            self.spend(len(then))
            return [(q, self.both(passed, {node[1]})) for q, passed in then]
        if kind != "rep":
            self.refuse()
        _, body, least, most, lazy, _ = node
        either = lambda turn: self.once(then + turn if lazy else turn + then)
        if most is None:
            loop = DONE - 1 - len(self.loops)
            self.loops.append(None)
            turn = self.build(body, [(loop, NONE)])
            if any(q == loop for q, _ in turn):
                # (a turn that takes nothing: the lists leave it out, and both questions get the unsure answer)
                self.idle = self.twice = True
                turn = [item for item in turn if item[0] != loop]
            self.loops[DONE - 1 - loop] = again = either(turn)
            at = turn if least else again
            least -= 1  # (the loop's own first turn is one of them)
        else:
            at = then
            for _ in range(most - least):
                at = either(self.build(body, at))
        for _ in range(least):
            at = self.build(body, at)
        return at


def _letters(sets):
    """(how many letters there are, for each of sets the numbers of the letters in it).  A letter stands for all
    characters that the same sets hold: changing one for another in a text changes no way (NOTES.md, proof 2).  Which
    sets hold a character changes only where an interval begins or has ended."""
    from .regex import TOP
    changes, numbers, within = {0: []}, set(), [[] for _ in sets]
    for i, ivs in enumerate(sets):
        for lo, hi in ivs:
            changes.setdefault(lo, []).append(i)
            changes.setdefault(hi + 1, []).append(i)
    now, key = set(), 0  # (the sets that hold c, and the same as the bits of a number, which takes less memory)
    for c in sorted(changes):
        for i in changes[c]:
            now ^= {i}
            key ^= 1 << i
        if c <= TOP and key not in numbers:
            for i in now:
                within[i].append(len(numbers))
            numbers.add(key)
    return len(numbers), within


def _true(before, after):
    """The conditions that hold between two neighbours: each True for a word character, False for another one, or the
    text's "start", an earlier match's "edge", the text's "end"."""
    out = {before, after} & {"start", "end"}
    out.add("word" if before != after else "inside")  # (an end of the text is never equal to what is beside it)
    if after is True and before is not True:
        out.add("opens")
    if before is True and after is not True:
        out.add("closes")
    return out


def always_longest(tree, share=1):
    """Whether the first match ends where the longest does, for every text and beginning; False too when not sure.

    A text is read letter by letter, with the spots its ways have come to: `better`, in order, those of the ways
    preferred to the best match so far (all, while there is none), `worse` those of the others, and `behind`, whether
    a worse way has matched since that best match, further on.  A text that ends with `behind` true is a counterexample,
    and there is no other kind (NOTES.md, proof 3)."""
    from .regex import _CLASS
    spots = _Spots(tree, SPOTS_LONGEST, True)
    if spots.idle:
        return False
    used = {kind for items in spots.after for _, passed in items for kind in passed}
    distinct = {ivs: i for i, ivs in enumerate(dict.fromkeys(spots.sets))}
    count, within = _letters(list(distinct) + [_CLASS["word"] if used & _WORDS else ()])
    word = set(within.pop())
    sides = []  # (the next letters by what a condition sees of them, and for each spot those it takes)
    for side, letters in (False, set(range(count)) - word), (True, word):
        if letters:
            some = [[c for c in w if c in letters] for w in within]
            sides.append((side, letters, [some[distinct[ivs]] for ivs in spots.sets]))
    lists, left = {}, STEPS_LONGEST // share
    todo = [((len(spots.sets),), (), False, before) for before in ("start", "edge", False, True)]
    seen = set(todo)
    for better, worse, behind, before in todo:  # (it grows)
        got = {}
        for side, letters, holds in sides + [("end", (), ())]:
            true = frozenset(_true(before, side) & used)
            if true not in got:
                now, kept, rest, met = behind, [], [], set()
                into = kept
                for group in better, worse:
                    for spot in group:
                        ahead = lists.get((spot, true))
                        if ahead is None:
                            ahead = lists[spot, true] = [q for q, passed in spots.after[spot] if passed <= true]
                        left -= 1 + len(ahead) // 8
                        if met.issuperset(ahead):
                            continue
                        left -= len(ahead)
                        for q in ahead:
                            if q in met:
                                continue
                            met.add(q)
                            if q != DONE:
                                into.append(q)
                            elif group is better:
                                now, into = False, rest  # (the new best match: what comes after it is worse)
                            else:
                                now = True
                    into = rest
                got[true] = now, kept, rest
            now, kept, rest = got[true]
            if side == "end":
                if now:
                    return False
                continue
            firsts, others = {}, {}
            for group, by in (kept, firsts), (rest, others):
                for q in group:
                    left -= len(holds[q])
                    for c in holds[q]:
                        by.setdefault(c, []).append(q)
            if left < 0 or now and len(firsts) < len(letters):
                return False  # (or after some letter no better way is left, so none can match any more)
            for c in firsts.keys() | others.keys():
                state = tuple(firsts.get(c, ())), tuple(sorted(others.get(c, ()))), now, side
                if state not in seen:
                    seen.add(state)
                    todo.append(state)
    return True


def two_ways(tree, share=1):
    """Whether some text leads from the beginning to one place in the tree, or through it, by two different ways; True
    too when not sure.  Place conditions are taken as true.

    Two such ways part at some list, or the same thing is in it twice; from there on they are at two different spots
    after each letter, until one list of each has the same thing in it.  So all pairs of spots that one text can lead
    to are gone through (NOTES.md, proof 4)."""
    spots = _Spots(tree, SPOTS_WAYS, False)
    if spots.twice:
        return True
    distinct = {ivs: i for i, ivs in enumerate(dict.fromkeys(spots.sets))}
    within = _letters(list(distinct))[1]
    masks = [sum(1 << c for c in w) for w in within]  # (two sets share a letter: their masks share a bit)
    takes = [masks[distinct[ivs]] for ivs in spots.sets]
    lists = {id(items): [q for q, _ in items] for items in spots.after}  # (many spots share one)
    after = [lists[id(items)] for items in spots.after]
    todo, seen, left = [], set(), STEPS_WAYS // share

    def pair(p, others):
        for q in others:
            if p != DONE != q and takes[p] & takes[q]:
                both = (p, q) if p < q else (q, p)
                if both not in seen:
                    seen.add(both)
                    todo.append(both)

    for items in lists.values():
        left -= len(items) ** 2 // 2
        if left < 0:
            return True
        for i, p in enumerate(items):
            pair(p, items[i + 1:])
    for p, q in todo:  # (it grows)
        left -= NEW_PAIR + len(after[p]) * len(after[q])
        if left < 0 or not set(after[p]).isdisjoint(after[q]):
            return True
        for r in after[p]:
            pair(r, after[q])
    return False
