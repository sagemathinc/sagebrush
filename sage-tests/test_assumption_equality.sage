# Which assumptions are the same one: to the end of a with assuming(...) block, to forget() and to assume().
# (Fresh variables each time: Sage's own state keeps some facts after a forget().)
count = 0
def fresh():
    global count
    count += 1
    return var('x%d, y%d' % (count, count))
def block(f):
    a, b = f(*fresh())
    with assuming(a):
        forget(); assume(b)
    r = assumptions() == []; forget()
    return r
def forgets(f):
    a, b = f(*fresh())
    assume(a); forget(b)
    r = assumptions() == []; forget()
    return r
def once(f):
    a, b = f(*fresh())
    assume(a); assume(b)
    r = len(assumptions()) == 1; forget()
    return r

same = [lambda x, y: (x > 1, x > 1.0), lambda x, y: (x > 1.0, x > 1), lambda x, y: (x > 0, x > 0.0), lambda x, y: (x > -1, x > -1.0),
        lambda x, y: (x > y, y < x), lambda x, y: (y < x, x > y), lambda x, y: (x >= y, y <= x), lambda x, y: (x == y, y == x),
        lambda x, y: (x != y, y != x), lambda x, y: (x > 1, x > RDF(1)), lambda x, y: (x > 1, x > CC(1)), lambda x, y: (x > 1, x > RealField(20)(1)),
        lambda x, y: (2*x > 1, 2.0*x > 1), lambda x, y: (x > y + 1, x > y + 1.0), lambda x, y: (3.0*x + y > 2, 2 < y + 3*x),
        lambda x, y: (x^2 > 1, x^2.0 > 1), lambda x, y: (sin(2.0*x) > 0, 0 < sin(2*x)), lambda x, y: (x > 2^70, x > 2.0^70),
        lambda x, y: (x > 0.5, x > RealField(100)(0.5)), lambda x, y: (x > RealField(100)(1/3), x > 1/3.0)]
for f in same:
    print(block(f), forgets(f), once(f))

different = [lambda x, y: (x > 1/2, x > 0.5), lambda x, y: (x > 1/3, x > 1/3.0), lambda x, y: (x > 3.14, x > 157/50), lambda x, y: (x > y + 1/2, x > y + 0.5),
             lambda x, y: (1.0*x > 1, x > 1), lambda x, y: (x > 0, 2*x > 0), lambda x, y: (x > y, x - y > 0), lambda x, y: (x > 0, -x < 0),
             lambda x, y: (x > 1, x >= 1), lambda x, y: (x > (y + 1)^2, x > y^2 + 2*y + 1), lambda x, y: (x > pi, x > 1.0*pi),
             lambda x, y: (x > 1.5*y, x > 3/2*y), lambda x, y: (x > 1e30, x > 10^30), lambda x, y: (x > 2^53 + 1, x > 2.0^53), lambda x, y: (x > y, x < y)]
for f in different:
    print(block(f), forgets(f))

# What follows from a leftover assumption.
x, y = var('x, y')
with assuming(x > 1):
    forget(); assume(x > 1.0)
print(assumptions(), abs(x), bool(x > 0))
with assuming(x > y):
    forget(); assume(y < x)
print(assumptions(), bool(x > y))
