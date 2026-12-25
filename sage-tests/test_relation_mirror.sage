# A relation and its mirror image (2 == x and x == 2, 2 < x and x > 2) print
# as typed and are equal, with one hash: one key of a dictionary or set, found
# by in, index, count and remove, and one assumption (#1634).
x, y = var('x, y')
pairs = [(2 == x, x == 2), (2 != x, x != 2), (2 < x, x > 2), (2 <= x, x >= 2), (2 > x, x < 2), (2 >= x, x <= 2),
         (x == y, y == x), (x != y, y != x), (x < y, y > x), (x <= y, y >= x), (x^2 == y + 1, y + 1 == x^2),
         (1/2 < x, x > 1/2), (RR(1.5) == x, x == RR(1.5)), (RR(1.5) == x, x == RDF(1.5)), (CC(1, 2) == x, x == CC(1, 2)),
         (pi == x, x == pi), (log(2) == x, x == log(2)), (log(3) < x, x > log(3)), (oo == x, x == oo), (0 == x, x == 0),
         (x + y == 2, 2 == y + x), (sqrt(2)*x == y, y == x*sqrt(2)), (x == x, x == x)]
for a, b in pairs:
    print(a, '|', b, bool(a == b), bool(b == a), bool(a != b), hash(a) == hash(b), a in [b], b in {a}, {a: 1}.get(b), len({a, b}), [y == 7, b].index(a))
different = [(x == 2, x == 3), (x - 2 == 0, x == 2), (x == 2, -x == -2), (2*x == 4, x == 2), (2 < x, 2 <= x), (2 < x, x < 2),
             (x < y, y < x), (2 == x, 2 != x), (2 == x, 2 == y), (2 == x, SR(2)), (2 == x, x),
             (y == x^2 + 2*x + 1, (x + 1)^2 == y), (y > x^2 + 2*x + 1, (x + 1)^2 < y), (x*(y + 1) == 2, 2 == x*y + x),
             (x == RR(2), RR(2) + 2^(-51) == x), (RR(2) < x, x > RR(2) + 2^(-51))]
for a, b in different:
    print(a, '|', b, bool(a == b), bool(b == a), bool(a != b), a in [b], a in {b}, {a: 1}.get(b), len({a, b}))
s = solve(x - 2, x)
print((2 == x) in s, (x == 2) in s, bool(s[0] == (2 == x)), s == [2 == x], [r for r in solve(x^2 - 4, x) if r == (2 == x)] == [x == 2])
L = [x == 2, y == 3]; L.remove(2 == x); print(L, (2 == x, 1) == (x == 2, 1), Set([2 == x, x == 2]).cardinality())
assume(2 < x); print(assumptions(), bool(x > 2), bool(2 < x)); forget(x > 2); print(assumptions())
assume(x > 2); assume(2 < x); print(assumptions()); forget(2 < x); print(assumptions())
assume(x < y); assume(y > x); print(assumptions(), bool(y > x)); forget(y > x); print(assumptions())
# A mirror image has the same two sides: neither an equal expression nor one
# that prints alike is the assumption.
assume(y > x^2 + 2*x + 1, (x + 1)^2 < y); print(assumptions()); forget((x + 1)^2 < y); print(assumptions()); forget()
assume(y > x^2 + 2*x + 1, y > (x + 1)^2); forget(y > (x + 1)^2); print(assumptions()); forget()
hi = RR(2) + 2^(-51)
assume(y > x + RR(2)); print(bool(x + hi < y), bool(y > x + hi), bool(x + RR(2) < y))
forget(x + hi < y); print(assumptions()); forget(y > x + hi); print(assumptions()); forget(x + RR(2) < y); print(assumptions())
assume(x > RR(2), RDF(2) < x); print(len(assumptions())); forget(RDF(2) < x); print(assumptions())
