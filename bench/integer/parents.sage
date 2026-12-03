# M1b phase 2's gate: arithmetic with Sage's other parents before and after the
# native Integer, both operand directions (Integer op X and X op Integer), and
# the constructions that take Integers (Rational(n, d), Mod(a, p), polynomial
# and matrix entries).  The results must be byte-identical before and after;
# the timings within noise.  Sage's lane reruns it after wiring the parents'
# unwrapping (M1b-1).
#
#   sagebrush --sage bench/integer/parents.sage [ROWS]
#
# One line per row: parents <TAB> name <TAB> microseconds per iteration (the
# median of 5 runs) <TAB> SHA-256 prefix of repr(result) <TAB> repr(result),
# cut to 60 characters.  ROWS: a substring of the row names to run only those.
import sys, time, hashlib

only = sys.argv[1] if len(sys.argv) > 1 else ""
N = 2000


def tm(f, reps=5):
    ds = []
    for _ in range(reps):
        s = time.perf_counter()
        f()
        ds.append(time.perf_counter() - s)
    ds.sort()
    return ds[reps // 2]


def row(name, f, n=N):
    if only not in name:
        return
    r = f()
    us = tm(f) * 1e6 / n
    s = repr(r)
    print("parents\t%s\t%.3f\t%s\t%s" % (name, us, hashlib.sha256(s.encode()).hexdigest()[:16], s.replace("\n", " ")[:60]))


R.<t> = QQ[]
S.<u> = GF(101)[]
fields = [("QQ", QQ), ("GF(101)", GF(101)), ("Zmod(101)", Zmod(101)), ("RR", RR), ("RDF", RDF)]

for pname, P in fields:
    a, b = P(3), P(2)

    def same_parent(P=P, a=a, b=b):  # x = x*a + b, a and b in P
        x = P(1)
        for i in range(N):
            x = x * a + b
        return x
    row(pname + ": x = x*a + b, a, b in P", same_parent)

    def x_op_int(P=P):  # X op Integer: x = x*3 + 2
        x = P(1)
        for i in range(N):
            x = x * 3 + 2
        return x
    row(pname + ": x = x*3 + 2 (X op Integer)", x_op_int)

    def int_op_x(P=P):  # Integer op X: x = 3*x + 2, 2 - x, 5/x
        x = P(1)
        for i in range(N):
            x = 2 + 3 * x
        return x
    row(pname + ": x = 2 + 3*x (Integer op X)", int_op_x)

    def mixed(P=P):
        x = P(5)
        s = P(0)
        for i in range(N):
            s = s + (7 - x) * (x - 7) + 11 / x
        return s
    row(pname + ": s += (7 - x)*(x - 7) + 11/x", mixed)

    def coerce_in(P=P):  # P(Integer)
        s = P(0)
        for i in range(N):
            s = s + P(12345)
        return s
    row(pname + ": P(12345)", coerce_in)

    def compare(P=P):
        c = 0
        x = P(5)
        for i in range(N):
            if x == 5:
                c += 1
            if 5 == x:
                c += 1
        return c
    row(pname + ": x == 5, 5 == x", compare)


def rational_nd():
    s = 0
    for i in range(N):
        s = Rational(12345, 7)
    return s
row("Rational(12345, 7)", rational_nd)


def rational_sum():
    s = QQ(0)
    for i in range(N):
        s = s + 1/7
    return s
row("s += 1/7 (Integer / Integer)", rational_sum)


def mod_a_p():
    s = 0
    for i in range(N):
        s = Mod(123, 101)
    return s
row("Mod(123, 101)", mod_a_p)


def mod_pow():
    s = Mod(3, 101)
    r = s
    for i in range(N):
        r = s ^ 100
    return r
row("Mod(3, 101)^100", mod_pow)


def poly_qq():
    f = 3*t^2 + 2*t + 1
    g = f
    for i in range(N // 10):
        g = (g * 2 + f) % (t^5 + 7)
    return g
row("QQ[t]: g = (g*2 + f) % (t^5 + 7), f = 3*t^2 + 2*t + 1", poly_qq, N // 10)


def poly_gf():
    f = 3*u^2 + 2*u + 1
    g = f
    for i in range(N // 10):
        g = (2 * g + f) % (u^5 + 7)
    return g
row("GF(101)[u]: g = (2*g + f) % (u^5 + 7)", poly_gf, N // 10)


def poly_build():
    s = 0
    for i in range(N // 10):
        s = R([1, 2, 3, 4, 5]) + S([5, 4, 3, 2, 1]).degree()
    return s
row("R([1, 2, 3, 4, 5]), S([5, 4, 3, 2, 1])", poly_build, N // 10)


def primes_list():  # a list-valued result: its ints become Integers (lib/_int_boundary.py), per element
    return len(prime_range(10^6))
row("prime_range(10^6): a list of 78498 Integers", primes_list, 1)


for mname, F in [("QQ", QQ), ("GF(101)", GF(101))]:
    def mat_build(F=F):
        m = None
        for i in range(N // 10):
            m = matrix(F, 3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10])
        return m
    row("matrix(%s, 3, 3, Integer entries)" % mname, mat_build, N // 10)

    def mat_arith(F=F):
        A = matrix(F, 3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10])
        B = A
        for i in range(N // 10):
            B = 2 * B * A - 3 * A + B * 5
        return B.det()
    row("matrix(%s): B = 2*B*A - 3*A + B*5" % mname, mat_arith, N // 10)

    def mat_entries(F=F):
        A = matrix(F, 3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10])
        s = F(0)
        for i in range(N // 10):
            s = s + A[1, 2] * 3 + A.det() + A.inverse()[0, 0]
        return s
    row("matrix(%s): A[1, 2]*3 + det + inverse" % mname, mat_entries, N // 10)
