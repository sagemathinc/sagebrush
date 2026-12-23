# Where Sagebrush's answer is better than Sage 10.10's, or a refusal where
# Sage's answer isn't defined: see test_audit_b.deviations.md.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


# the same ideal gives the same quotient, whatever its generators
R = PolynomialRing(GF(2), 'x,y'); x,y = R.gens()
row(lambda: R.quo([x^2-x,y^2-y]) == R.quo([y^2-y,x^2-x]))


# the largest b in {0, 1} with b <= 1/2
def half():
    p = MixedIntegerLinearProgram(solver='GLPK')
    b = p.new_variable(binary=True)
    p.set_max(b[0], 1/2)
    p.set_objective(b[0])
    return p.solve()


row(half)


# counts too large to list: against recurrences and Euler and conjugation identities
def tribonacci(n):
    a, b, c = 0, 0, 1
    for _ in range(n):
        a, b, c = b, c, a + b + c
    return c


def distinct(n):
    t = [1] + [0]*n
    for k in range(1, n+1):
        for i in range(n, k-1, -1):
            t[i] += t[i-k]
    return t[n]


row(lambda: Compositions(500,max_part=3).cardinality() == tribonacci(500))
row(lambda: Partitions(300,max_slope=-1).cardinality() == distinct(300))
row(lambda: Partitions(300,max_length=40,max_part=60).cardinality() == Partitions(300,max_length=60,max_part=40).cardinality())
row(lambda: Partitions(300,max_length=40,max_part=60).cardinality() == Partitions(2100,max_length=40,max_part=60).cardinality())
