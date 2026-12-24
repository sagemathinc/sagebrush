# Generated from ../test_audit_b.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_500 = Integer(500); _sage_const_3 = Integer(3); _sage_const_300 = Integer(300); _sage_const_40 = Integer(40); _sage_const_60 = Integer(60); _sage_const_2100 = Integer(2100)# Where Sagebrush's answer is better than Sage 10.10's, or a refusal where
# Sage's answer isn't defined: see test_audit_b.deviations.md.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


# the same ideal gives the same quotient, whatever its generators
R = PolynomialRing(GF(_sage_const_2 ), 'x,y'); x,y = R.gens()
row(lambda: R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y]) == R.quo([y**_sage_const_2 -y,x**_sage_const_2 -x]))


# the largest b in {0, 1} with b <= 1/2
def half():
    p = MixedIntegerLinearProgram(solver='GLPK')
    b = p.new_variable(binary=True)
    p.set_max(b[_sage_const_0 ], _sage_const_1 /_sage_const_2 )
    p.set_objective(b[_sage_const_0 ])
    return p.solve()


row(half)


# counts too large to list: against recurrences and Euler and conjugation identities
def tribonacci(n):
    a, b, c = _sage_const_0 , _sage_const_0 , _sage_const_1 
    for _ in range(n):
        a, b, c = b, c, a + b + c
    return c


def distinct(n):
    t = [_sage_const_1 ] + [_sage_const_0 ]*n
    for k in range(_sage_const_1 , n+_sage_const_1 ):
        for i in range(n, k-_sage_const_1 , -_sage_const_1 ):
            t[i] += t[i-k]
    return t[n]


row(lambda: Compositions(_sage_const_500 ,max_part=_sage_const_3 ).cardinality() == tribonacci(_sage_const_500 ))
row(lambda: Partitions(_sage_const_300 ,max_slope=-_sage_const_1 ).cardinality() == distinct(_sage_const_300 ))
row(lambda: Partitions(_sage_const_300 ,max_length=_sage_const_40 ,max_part=_sage_const_60 ).cardinality() == Partitions(_sage_const_300 ,max_length=_sage_const_60 ,max_part=_sage_const_40 ).cardinality())
row(lambda: Partitions(_sage_const_300 ,max_length=_sage_const_40 ,max_part=_sage_const_60 ).cardinality() == Partitions(_sage_const_2100 ,max_length=_sage_const_40 ,max_part=_sage_const_60 ).cardinality())