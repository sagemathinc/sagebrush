# bool() under assumptions, round two of #2640's review: a positive multiple of an assumption by an irrational
# constant (in several variables too), an assumption whose bounds can't be computed (1/x > 0: a division by zero),
# and an exact integer past the floats.  Sage 10.10's answers; where it decides more than Sagebrush, the row says.
x, y = var('x y')

def q(tag, assumptions, queries):
    forget()
    for a in assumptions:
        assume(a)
    out = []
    for e in queries:
        try:
            out.append(bool(e))
        except Exception as err:
            out.append(type(err).__name__)
    print(tag, out)

q("x>y", [x > y], [pi*x > pi*y, sqrt(2)*x > sqrt(2)*y, x > y, 2*x >= 2*y, x + 1 > y, x > y + 1])
q("x>=y+1", [x >= y + 1], [x > y, x - y > 0, x >= y + 1])
q("x>0", [x > 0], [x + 10^400 > 0, x + 10^400 >= 10^400])
q("x>pi", [x > pi], [x > 3, x > 0, pi*x > 9])
forget()
# solve(True, ...): each unknown an arbitrary constant with a fresh name, never one of the unknowns (Sage's
# indices depend on the session; the test prints whether each constant is new)
c1, c2 = var('c1 c2')
s = solve(True, c1, y)[0]
print([str(r.lhs()) for r in s], [str(r.rhs()) not in ('c1', 'y') for r in s], len(set(str(r.rhs()) for r in s)))
