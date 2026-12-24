# Ellipsis ranges [a..b], (a..b), srange: nested ranges, a common parent, steps of any
# ring, and the end point within a tolerance for inexact steps (part of #2945)
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

from itertools import islice
show("nested", lambda: [0..0, [1..1]])
show("nested twice", lambda: [1..2, [3..4, [5..6]], (7..8) == 0])
show("a tuple before the range", lambda: [len((1, 2)), 3..5])
show("a step in each", lambda: [[1, 3..7], 1, 4..10])
show("iterator with the step", lambda: list((1..10, step=3)))
show("decimal step", lambda: [0 .. 0.3, step=0.1])
show("decimal step, iterator", lambda: list((0 .. 0.3, step=0.1)))
show("decimal, down", lambda: [1 .. 0, step=-0.25])
show("rational", lambda: [0 .. 1, step=1/3])
show("rational, by the second term", lambda: [0, 1/2 .. 2])
show("empty", lambda: ([2..1], [1, 2..0], list((2..1))))
show("parents: a rational step", lambda: [parent(t) for t in [0..1, step=1/2]])
show("parents: RealField(100)", lambda: [parent(t) for t in [0..RealField(100)(1)]])
show("parents: RDF", lambda: [parent(t) for t in [RDF(0)..1]])
show("parents: integers", lambda: set(parent(t) for t in [1..5]))
show("AA", lambda: [AA(2).sqrt() .. 4])
show("a zero step, iterated", lambda: type((0, 0..1)).__name__)
show("two ranges in a list", lambda: [1..3, 7..9])
show("a NaN end", lambda: [0 .. RR('NaN')])
show("an infinite iterator", lambda: list(islice((1..oo), 4)))
show("an open iterator", lambda: list(islice((1..2, ...), 4)))
show("symbolic ends", lambda: [pi .. 6])
show("srange, decimal", lambda: len(srange(0, 1, 0.1)))
show("srange, decimal, with its end", lambda: len(srange(0, 1, 0.1, include_endpoint=True)))
show("srange, one argument", lambda: srange(4))
show("srange, down", lambda: srange(5, 0, -2))
show("srange, a universe", lambda: (srange(1, 4, universe=QQ), parent(srange(1, 4, universe=QQ)[0])))
show("srange, zero step", lambda: srange(1, 4, 0))
show("xsrange", lambda: list(xsrange(1, 2, 1/4)))

# an iterator makes its values as they are needed; rings without an order
import itertools
print(next(iter((1..10^30))), list(itertools.islice((1, 3..10^20), 4)), list(itertools.islice((1..3, 3..), 6)))
print(list((1..3, 3..5)), [1, 2..5, 9, 10..12], [1..3..5], [3..1], [1..1..1])
print([GF(7)(5)..GF(7)(2)], [Zmod(6)(4)..Zmod(6)(1)], [GF(7)(5)..GF(7)(5)])
x, y = SR.var('x y')
print(srange(0, 3*I, I), [x, x + y..x + 3*y], [x..x + 3], [pi..7])
t = QQ['t'].gen()
print(list(xsrange(t, t + 3)), [t..t + 3], [0, t..3*t], [I..I + 2])
for a, b in ((t, 2*t), (x, y), (0, I)):
    try:
        print([a..b])
    except (TypeError, ValueError):
        print('refused')
