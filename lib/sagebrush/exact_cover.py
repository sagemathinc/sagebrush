"""Exact covers: all ways to choose options so that every item is covered exactly once.

    from sagebrush import exact_cover
    options = [[0, 1], [2, 3], [0, 2], [1, 3]]      # dominoes on 2 by 2 squares
    list(exact_cover.solutions(options))        # [[0, 1], [2, 3]]
    exact_cover.count(options)                  # 2

An option is a list of items, which are the numbers 0, 1, 2, ...; a solution is the list of the numbers of its options, ascending.
Tilings, sudokus, Latin squares and queens on a board are such problems.  Of `primary` + `secondary` items the last `secondary`
ones needn't be covered: they are covered at most once.  An option without a primary item is in no solution, and with no primary
item at all there is one solution, the empty list.  An option may not hold an item twice.

The method is Knuth's dancing links (arXiv cs/0011047).  It ends with an answer, when it is stopped, or when memory is short; the
search may take very long, as the problem is NP-complete.
"""

__all__ = ["solutions", "count"]

_MOST = 2 ** 32 - 3
_LARGE = "the exact cover problem has more items and entries than 32-bit numbers can count"


class _Problem:
    """Options checked and put into two arrays, for the kernels."""

    def __init__(self, options, primary=None, secondary=0):
        import operator
        import numpy as np
        secondary = operator.index(secondary)
        if secondary < 0:
            raise ValueError("the number of secondary items can't be negative")
        rows = [[operator.index(i) for i in option] for option in options]
        top = max((max(row) for row in rows if row), default=-1) + 1
        if primary is None:
            primary = max(top - secondary, 0)
        primary = operator.index(primary)
        if primary < 0:
            raise ValueError("the number of primary items can't be negative")
        for k, row in enumerate(rows):
            if row and (min(row) < 0 or max(row) >= primary + secondary):
                bad = next(i for i in row if not 0 <= i < primary + secondary)
                raise ValueError("option %d has the item %d, which is not one of 0, ..., %d" % (k, bad, primary + secondary - 1)
                                 if primary + secondary else "option %d has the item %d, but there are no items" % (k, bad))
            if len(set(row)) != len(row):
                raise ValueError("option %d has the item %d twice" % (k, next(i for i in row if row.count(i) > 1)))
        ends, total = [], 0
        for row in rows:
            total += len(row)
            ends.append(total)
        if primary + secondary + total > _MOST:
            raise OverflowError(_LARGE)
        self.primary, self.secondary = primary, secondary
        self.arrays = [np.array(ends, dtype=np.uint32), np.array([i for row in rows for i in row], dtype=np.uint32)]

    def _call(self, kernel, arrays, numbers):
        import _algos  # (which a page fetches: an ImportError without a connection)
        got = _algos.call("exactcover", kernel, arrays, numbers)
        if type(got) is int:
            raise OverflowError(_LARGE) if got == -10 else ValueError("an option has an item twice, or one that doesn't exist")
        return got

    def solutions(self, ascending=True):
        path = mark = None
        most, more = 16, True
        while more:
            row, ends, path, state = self._call("solutions", self.arrays + [path, mark], [self.primary, self.secondary, most, 2 ** 20, ascending])
            more, mark = bool(state[0]), state[1:]
            row, start = row.tolist(), 0
            for end in ends.tolist():
                yield row[start:end]
                start = end
            most = min(4 * most, 2 ** 16)  # (the first ones soon, and later a longer page for each call)

    def count(self):
        digits, = self._call("count", self.arrays, [self.primary, self.secondary])
        return sum(d << 32 * i for i, d in enumerate(digits.tolist()))


def solutions(options, primary=None, secondary=0):
    """An iterator over all solutions, each the ascending list of its options' numbers.  Equal options give separate solutions.
    The solutions come in the order of the search, found as they are asked for.  primary: how many items must be covered
    exactly once (None: all that occur but the last `secondary` ones)."""
    return _Problem(options, primary, secondary).solutions()


def count(options, primary=None, secondary=0):
    """The number of solutions, exactly, without listing them."""
    return _Problem(options, primary, secondary).count()
