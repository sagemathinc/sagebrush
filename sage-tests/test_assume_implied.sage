# bool() of a relation follows from the assumptions: a bound implies the weaker ones (assume(x > 1) gives x > 0),
# on either side, through a positive multiple and a constant offset; and gradient([]) asks for no derivatives.

x, y = var('x y')

# gradient: only None means all the variables
g = (x^2 + y^3).gradient([])
print(g, g.parent(), len(g))
print((x^2 + y^3).gradient(()), (x^2 + y^3).gradient([y]), (x^2 + y^3).gradient(None), (x^2 + y^3).gradient())
print(SR(5).gradient(), SR(5).gradient([]).parent())

def q(tag, assumptions, queries):
    forget()
    for a in assumptions:
        assume(a)
    print(tag, [bool(e) for e in queries])

Q = lambda x: [x > 0, x >= 0, x > 1, x >= 1, x > 2, x < 0, x <= 1, x < 1, x != 0, x == 0, x > -5, 0 < x, 1 <= x,
               2*x > 1, -x < 0, x + 1 > 2, x - 1 >= 0, 3*x > 3, x/2 > 0, x > pi/4, x > sqrt(2) - 1]
q("x>1", [x > 1], Q(x))
q("x>=1", [x >= 1], Q(x))
q("x>0", [x > 0], Q(x))
q("x<-1", [x < -1], [x < 0, x <= -1, x < -1, x < -2, x > 0, x <= 0, -x > 0, x + 1 < 0, x < 5, 2*x < -1])
q("x<=0", [x <= 0], [x < 0, x <= 0, x <= 1, x < 1, -x >= 0])
q("1<x", [1 < x], [x > 0, x > 1])
q("0<x<1", [x > 0, x < 1], [x > 0, x < 1, x < 2, x > -1, x <= 1, x >= 0, x > 1/2, 1 - x > 0])
q("2x>1", [2*x > 1], [x > 0, x > 1/2, x >= 1/2, x > 1])
q("-x>1", [-x > 1], [x < 0, x < -1, x > 0, 1 - x > 2])
q("x>pi", [x > pi], [x > 3, x > 4, x > 0, x > e])
q("x>1 y", [x > 1], [y > 0, x + y > 0, x*y > 0, x > y])
q("x>y", [x > y], [x > y, x - y > 0, y < x, x >= y, x > y + 1, 2*x > 2*y])
q("x>1 x<3", [x > 1, x < 3], [x > 0, x < 4, x > 2, x < 3, x <= 3])
q("x>1 complex", [x > 1], [I*x > 0])
forget()
print(bool(x > 0), bool(x >= 1), bool(x != 0), assumptions())
assume(x > 1); forget(x > 1)
print(bool(x > 0), assumptions())
