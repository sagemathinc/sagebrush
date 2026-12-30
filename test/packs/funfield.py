# lib/_sage_funfield.py over its kernels (engine/algos-funfield).  The conductors are checked by a law and plain counting:
# the L-function of a curve over F_p(t) that isn't constant is a polynomial of degree deg N - 4 whose coefficients satisfy
# c_(D-i) = w p^(D-2i) c_i, w = 1 or -1.  The points are counted here, value by value of t, without the kernels.
from sage.all import *
from _sage_funfield import elliptic_curve_reductions


class Tables:
    """F_(p^n): elements are numbers in base p."""
    def __init__(self, p, n):
        self.p, self.q = p, p**n
        F = GF(p**n, "u")
        g = F.multiplicative_generator() if n > 1 else F(primitive_root(p)) if p > 2 else F(1)
        num = lambda c: int(c.to_integer()) if n > 1 else int(c)
        self.exp, c = [], F(1)
        for _ in range(self.q - 1):
            self.exp.append(num(c))
            c *= g
        self.log = {a: i for i, a in enumerate(self.exp)}
        self.n = n
        self.squares = set(self.exp[::2]) if p > 2 else None
        self.trace = None
        if p == 2:
            self.trace = {}
            for a in range(self.q):
                s = b = a
                for _ in range(n - 1):
                    b = self.mul(b, b)
                    s ^= b
                self.trace[a] = s

    def add(self, a, b):
        if self.p == 2:
            return a ^ b
        r, m = 0, 1
        while a or b:
            r += (a + b) % self.p * m
            a, b, m = a // self.p, b // self.p, m * self.p
        return r

    def mul(self, a, b):
        return self.exp[(self.log[a] + self.log[b]) % (self.q - 1)] if a and b else 0

    def at(self, f, t):
        r = 0
        for c in reversed(f):
            r = self.add(self.mul(r, t), c)
        return r

    def points_less(self, a):
        """q + 1 - #E."""
        a1, a2, a3, a4, a6 = a
        s = 0
        if self.p == 2:  # y^2 + b y = c has 2 solutions if Tr(c/b^2) = 0, none if 1; one if b = 0
            for x in range(self.q):
                b, c = self.mul(a1, x) ^ a3, self.at([a6, a4, a2, 1], x)
                if b:
                    s -= 1 - 2 * self.trace[self.mul(c, self.exp[-2 * self.log[b] % (self.q - 1)])]
            return s
        assert not a1 and not a3
        for x in range(self.q):
            c = self.at([a6, a4, a2, 1], x)
            if c:
                s -= 1 if c in self.squares else -1
        return s


def law(p, make):
    K = FunctionField(GF(p), "t")
    E = make(K.gen())
    bad = E.local_data()
    assert E.minimal_discriminant().degree() % 12 == 0
    degree = E.conductor().degree() - 4
    assert any(d.place().is_infinite_place() for d in bad)  # (its fibre at infinity isn't counted below)
    poly = [([int(c) for c in a.numerator().list()], [int(c) for c in a.denominator().list()]) for a in E.a_invariants()]
    disc = [int(c) for c in E.discriminant().numerator().list()]
    places = [[int(c) for c in d.place().local_uniformizer().numerator().list()] for d in bad if not d.place().is_infinite_place()]
    S = []
    for n in range(1, degree + 3):
        T, s = Tables(p, n), 0
        for d in bad:
            v = int(d.place().degree())
            if n % v == 0 and d.has_multiplicative_reduction():
                s += v if d.has_split_multiplicative_reduction() else v * (-1) ** (n // v)
        for t in range(T.q):
            if any(not T.at(f, t) for f in places):
                continue
            assert T.at(disc, t) and all(T.at(b, t) for _, b in poly)  # (good, and this model shows it)
            s += T.points_less([T.mul(T.at(a, t), T.exp[-T.log[T.at(b, t)] % (T.q - 1)]) for a, b in poly])
        S.append(s)
    c = [Integer(1)]
    for n in range(1, len(S) + 1):
        c.append(sum(S[k - 1] * c[n - k] for k in range(1, n + 1)) / n)
    assert c[degree + 1:] == [0, 0], c
    w = c[degree] / p**degree
    assert w in (1, -1) and all(c[degree - i] * p**i == w * p**(degree - i) * c[i] for i in range(degree + 1)), c
    print(p, [(d.place(), str(d.kodaira_symbol()), d.conductor_valuation(), d.tamagawa_number()) for d in bad], c[:degree + 1])


law(2, lambda t: EllipticCurve([1, 0, 0, 0, 1/t**7]))
law(2, lambda t: EllipticCurve([t, 0, 1, 0, 0]))
law(2, lambda t: EllipticCurve([0, 0, t, 0, 1]))
law(3, lambda t: EllipticCurve([t, 1]))
law(3, lambda t: EllipticCurve([0, 1, 0, 0, t]))
law(5, lambda t: EllipticCurve([t, 1]))
law(5, lambda t: EllipticCurve([0, t, 0, 1, 0]))

# many at once, in pieces, are the curves one by one
K = FunctionField(GF(9, "a"), "t")
t, a = K.gen(), GF(9, "a").gen()
many = [EllipticCurve([t**i + a, t**j * a + 1]) for i in range(1, 12) for j in range(1, 12)]
many = [EllipticCurve(E.a_invariants()) for E in many * 5]
print(len(many), elliptic_curve_reductions(many) == [E.local_data() for E in many[:121]] * 5)

# reduction and lift, at every place of small degree
for k in (GF(2), GF(3), GF(4, "a"), GF(9, "a"), GF(2**61 - 1)):
    K = FunctionField(k, "x")
    x = K.gen()
    f = (x**5 + x + 1) / (x**2 + x + k.gen())
    places = K.places(1) + K.places(2) if k.order() < 10 else [K.place_infinite(), K.get_place(1), K.get_place(2)]
    good = 0
    for P in places:
        F, lift, red = P.residue_field()
        assert F.order() == k.order() ** P.degree()
        g = f * P.local_uniformizer() ** -f.valuation(P)
        assert (lift(red(g)) - g).valuation(P) > 0 and red(lift(F.gen())) == F.gen() and red(g * g + g) == red(g) ** 2 + red(g)
        good += 1
    print(k, good, f.divisor().degree(), sum(f.valuation(P) * P.degree() for P in f.divisor().support()))

# isotrivial and constant curves
K = FunctionField(GF(7), "t")
t = K.gen()
print(EllipticCurve(K, [1, 1]).conductor(), "|", EllipticCurve([t**2, t**3]).conductor(), "|", EllipticCurve([t**4, t**6]).conductor())


# refused in words
def refused(f):
    try:
        print("not refused:", f())
    except (NotImplementedError, TypeError, ValueError, ArithmeticError) as e:
        print(type(e).__name__ + ":", e)


big = FunctionField(GF(2**89 - 1), "x")
refused(lambda: big.places())
refused(lambda: EllipticCurve([big.gen(), 1]).conductor())
refused(lambda: EllipticCurve([FunctionField(QQ, "t").gen(), 1]).conductor())
refused(lambda: FunctionField(Frac(GF(3)["u"]), "x").place_infinite())
refused(lambda: FunctionField(GF(5), "x")["y"])
refused(lambda: EllipticCurve([t, 1])(0, 1))
refused(lambda: EllipticCurve([0 * t, 0]))
refused(lambda: FunctionField(GF(5), "x").gen() + GF(7)(3))
refused(lambda: FunctionField(GF(5), "x").get_place(0))
refused(lambda: elliptic_curve_reductions(many[:2], threads=0))
refused(lambda: elliptic_curve_reductions(many[:2], threads=1.5))

# a residue field with a name of one's own, and the usual one after it
P = FunctionField(GF(5), "x").get_place(2)
print(P.residue_field("w")[0], "|", P.residue_field()[0])
print([f.is_nth_power(n) for f in (t, t**4) for n in (0, 1, 2, 4, -4)], (t**0).is_nth_power(0))

# by the j-invariant, over FunctionField(k) and over the fractions of k[t]
for k in (GF(2), GF(3), GF(5), QQ):
    for F in (FunctionField(k, "t"), Frac(k["t"])):
        j = F.gen() + 1
        E = EllipticCurve(j=j)
        assert E.j_invariant() == j and E.base_field() == F
law(3, lambda t: EllipticCurve(j=t))
