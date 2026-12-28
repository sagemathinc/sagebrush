import _sage_logforms as forms

def check(x, zero):
    x = SR(x)
    # Pin the proof too. A fallback that happens to answer False must fail.
    assert forms.decide(x) is zero, x
    assert x.is_zero() is zero, x
    assert bool(x == 0) is zero and bool(x != 0) is not zero, x
    assert bool(x) is not zero, x
    assert x.simplify().is_trivial_zero() is zero, x
    assert x.simplify_full().is_trivial_zero() is zero, x

# Sage 10.10 returned True for both is_zero() and bool(x == 0).
for t in [sqrt(sqrt(3)+2)-(sqrt(6)+sqrt(2))/2, log(abs(1+sqrt(2)*I))-log(3)/2,
          log(abs(sqrt(2)-2))-log(2-sqrt(2)), log(8)/log(2)-3, sqrt(2)*log(4)-2*sqrt(2)*log(2),
          log(-1)-I*pi, log(-2)-log(2)-I*pi, log(I)-I*pi/2,
          exp(log(6)-log(2)-log(3)+4*I*pi)-1, exp(log(8)/log(2)-3)-1,
          log(-sqrt(2))+log(sqrt(2))-log(2)-I*pi,
          log(sqrt(2))+log(sqrt(8))-2*log(2),
          log(-I-1)+log(I-1)-log(2), log((-1-I)^2)-2*log(-1-I)-2*I*pi]:
    check(t, True)
for n in [3, 4, 6, 7, 8, 12]:
    check(log(exp(2*I*pi/n))-2*I*pi/n, True)
print("matching zeros")

# Sage 10.10 returned False for both. Proofs in design/sage-deviations.md.
for t in [log(6)-log(2)-log(3), log(101*103)-log(101)-log(103),
          log((1+sqrt(5))/2)+log((sqrt(5)-1)/2),
          log(3+2*sqrt(2))-2*log(1+sqrt(2)),
          log(1+2^(1/3))+log(1-2^(1/3)+2^(2/3))-log(3),
          (sqrt(2)+I)*log(6)-sqrt(2)*log(2)-I*log(3)-sqrt(2)*log(3)-I*log(2),
          10^100*(log(6)-log(2)-log(3)), log(2^1024)-1024*log(2),
          log((-1+I/10^310)^2)-2*log(-1+I/10^310)+2*I*pi,
          log((-1-I/10^310)^2)-2*log(-1-I/10^310)-2*I*pi]:
    check(t, True)
# Sage 10.10 raised TypeError (floating-point overflow).
check(log(2^4096)-4096*log(2), True)
check(log(2^1024+1)-log(2^1024), False)
print("additional zeros")

# Sage 10.10 returned False for both.
for t in [log(2)+log(3)-log(6)+10^-50, log(6)-log(2)-log(3)+10^-310,
          log(2^100+1)-100*log(2), log(2^1024+1)-1024*log(2),
          log(1+sqrt(2))-log(1+sqrt(2)+10^-310),
          log((-1+I/10^310)/(-1-I/10^310)),
          log(-2)-log(2), log(-2)-log(2)+I*pi, log((-1+I)^2)-2*log(-1+I),
          log(1+sqrt(2)), log(1+sqrt(2))-log(sqrt(2)-1),
          exp(log(8)/log(2)-3+I*pi)-1, exp(log(6)-log(2)-log(3)+I*pi)-1, exp(2*I*pi*sqrt(2))-1]:
    check(t, False)
print("nonzeros")

from fractions import Fraction
from random import Random
from itertools import permutations

def keys(a, b):
    return bool(a == b), hash(a) == hash(b), {a:1}.get(b), len({a,b})

# Sage 10.10 has 198 keys in each set. Bound comparisons instead of
# elapsed time, and stop early if every insertion scans the whole set.
original_eq = forms.Expression.__eq__
calls = [0]
def counted_eq(a, b):
    calls[0] += 1
    assert calls[0] <= 200, "quadratic logarithm comparisons"
    return original_eq(a, b)

try:
    forms.Expression.__eq__ = counted_eq
    for f in [lambda k: log(k), lambda k: sqrt(k)+log(k), lambda k: log(k)/log(2)]:
        calls[0] = 0
        values = set(f(k) for k in range(2, 200))
        assert len(values) == 198
        assert len(set(hash(v) for v in values)) >= 190
finally:
    forms.Expression.__eq__ = original_eq

# Sage 10.10, then the same contract for every additional proof.
u = log(8)/log(2)
assert keys(u, 3) == (True, True, 1, 1)
def equal_keys(a, b):
    assert keys(a, b) == (True, True, 1, 1), (a, b)
    assert keys(b, a) == (True, True, 1, 1), (b, a)

def own_keys(a, b):
    # Equal, but with a hash each, as 1/2, 0.5 and AA(1/2) have in Sage.
    for x, y in [(a, b), (b, a)]:
        assert bool(x == y) and not bool(x != y) and hash(x) != hash(y), (x, y)
        assert len({x, y}) == 2 and {x:1}.get(y) is None, (x, y)

def triple(a, b, c):
    for x, y, z in permutations((a, b, c)):
        assert bool(x == y) and not bool(x != y) and hash(x) == hash(y), (x, y)
        assert len({x, y, z}) == 1
        d = {x:1, y:2}
        assert len(d) == 1 and d.get(z) == 2, (x, y, z)

v = log(27)/log(3)

# Sage 10.10 compares all 196 ordered pairs equal. AA and QQbar have
# hashes of their own there and here, so they are other keys of a dict.
three = [u, v, 3, 3.0, float(3), RR(3), RDF(3), RealField(100)(3),
         CC(3), CDF(3), complex(3), ComplexField(100)(3), QQbar(3), AA(3)]
matches = {}
for i, a in enumerate(three):
    for j, b in enumerate(three):
        same = bool(a == b)
        # The only existing non-symbolic exceptions are RealField(100)
        # against CC and Python complex. Neither involves a logarithm.
        assert same or sorted((i, j)) in ([7, 8], [7, 10]), (i, j)
        assert bool(a != b) != same, (i, j)
        own = (i >= 12) != (j >= 12)
        assert not same or (hash(a) == hash(b)) != own, (i, j)
        hit = 1 if same and not own else None
        assert {a:1}.get(b) == hit and {b:1}.get(a) == hit, (i, j)
        assert len({a, b}) == (1 if hit else 2), (i, j)
        matches[i, j] = bool(hit)

# Every insertion order of every triple. The first key stays in the
# dictionary after an equal key overwrites its value.
for i, j, k in permutations(range(len(three)), int(3)):
    a, b, c = three[i], three[j], three[k]
    ab, ac, bc = matches[i, j], matches[i, k], matches[j, k]
    assert len({a, b, c}) == (1 if ab and ac else 2 if ab or ac or bc else 3), (i, j, k)
    if ab:
        expected = 2 if ac else None
    else:
        expected = 1 if ac else (2 if bc else None)
    assert {a:1, b:2}.get(c) == expected, (i, j, k)

# For all fourteen keys, only the first representative and the first
# key unequal to it can survive, but for a third with a hash of its own.
# Check every such prefix and every possible next insertion.
for i, a in enumerate(three):
    seconds = [j for j in range(len(three)) if not matches[i, j]]
    for prefix in ([(i, j) for j in seconds] or [(i,)]):
        for k in range(len(three)):
            new = not any(matches[j, k] for j in prefix)
            assert not new or 7 in prefix or i >= 12 or k >= 12 or k == 7, (prefix, k)
            assert len({three[j] for j in prefix + (k,)}) == len(prefix) + int(new), (prefix, k)

for t in [u, v]:
    # (a point interval compares as its number, as in Sage 10.10)
    assert bool(t == RIF(3)) and bool(RIF(3) == t)
    assert not bool(t == RIF(4)) and not bool(RIF(1, 2) == t)
for p in [2, 52, 53, 54, 100, 200]:
    equal_keys(u, ComplexField(p)(3))
    equal_keys(u, RealField(p)(3))
# Sage 10.10 distinguishes both coordinates from 3, even when a
# double conversion would erase the difference or the hashes collide.
F = ComplexField(200)
near = F(3 + (2^61-1)/2^160)
assert hash(near) == hash(u)
for t in [near, F(3, 2^-1100), F(3, 2^-5000)]:
    assert not bool(u == t) and not bool(t == u)
    assert bool(u != t) and bool(t != u)
    assert {u:1}.get(t) is None and {t:1}.get(u) is None
assert forms._complex_value(F(3 + 2^-100, 2^-1100)) == QQbar(3 + 2^-100 + I/2^1100)
# Even beyond the usual rational conversion range, these compare
# unequal in both orders, as in Sage 10.10.
for power in [1220000, -1220000]:
    t = F(3)*F(2)^power
    assert not bool(u == t) and not bool(t == u)
# Sage 10.10 rounds the symbolic operand and compares equal despite
# different hashes. Keep the exact key contract for the rounded third.
third = log(2)/log(8)
assert not bool(F(1/3) == third) and not bool(third == F(1/3))

# Sage 10.10 gives 2 in both orders for float(3) and the real literal.
for t in [float(3), 3.0, RR(3), RDF(3)]:
    assert {u:1, 3:2}.get(t) == 2 and {u:1, t:2}.get(3) == 2
    triple(u, v, t)
# Sage 10.10 gives 2 for each lookup and one key in all six orders.
for t in [3+0j, complex(3), CC(3), CDF(3)]:
    d = {u:1, t:2}
    assert (d.get(3.0), d.get(float(3)), d.get(RR(3)), {u:1, 3.0:2}.get(t)) == (2, 2, 2, 2)
    triple(u, 3.0, t)
for t in [3+1e-300j, complex(3, 2**-60), CC(3, 2**-60), CDF(3, 2**-60)]:
    assert not bool(u == t) and not bool(t == u)
    for a, b, c in permutations((u, 3.0, t)):
        assert len({a, b, c}) == 2
equal_keys(I*u, QQbar(3*I))
# Check both coordinates independently of the hash guard.
for field in [complex, CC, CDF]:
    assert forms._complex_value(field(3, 2**-60)) == QQbar(3 + I/2**60)
    # Sage 10.10 also distinguishes these keys despite the collision.
    collision = field(-1000000, 1)
    assert hash(u) == hash(collision) and not bool(u == collision) and not bool(collision == u)
    equal_keys(log(-1)/(I*pi), field(1))
    # Sage 10.10: equal, but a rational that is not an integer hashes
    # apart from the equal floats, so a set keeps both.
    for c in [log(2)/log(4), SR(1/2), 1/2]:
        assert keys(c, field(0.5)) == (True, False, None, 2), (c, field)
        assert keys(field(0.5), c) == (True, False, None, 2), (field, c)
    equal_keys(log(2)/log(4), 1/2)
    assert not bool(log(2)/log(8) == field(float(1/3)))
    # Equal in Sage 10.10 too, and two keys of a dictionary, as there.
    t = field(0, 3)
    own_keys(I*u, t)
    for a, b, c in permutations((I*u, QQbar(3*I), t)):
        assert len({a, b, c}) == 2
# Ordinary algebraic comparisons bypass log certificates in both orders.
# As Sage 10.10: the imaginary pairs are equal, a rounded third isn't 1/3.
for field in [complex, CC, CDF]:
    a, b = QQbar(3*I), field(0, 3)
    assert a == b and b == a and not (a != b or b != a) and hash(a) != hash(b)
    a, b = QQbar(1/3), field(float(1/3))
    assert not (a == b or b == a) and a != b and b != a
a, b = QQbar(1/4), CDF(0.25)
assert a == b and b == a and not (a != b or b != a)
for t in [3, int(3), Integer(3), Rational(3), QQ(3)]:
    triple(u, v, t)
for t in [AA(3), QQbar(3)]:
    own_keys(u, t)
# A Python Fraction has no place in SR: unequal, two keys, as in Sage 10.10.
t = Fraction(int(3))
assert not bool(u == t) and not bool(t == u) and len({u, t}) == len({t, u}) == 2
for t in [float(4), float(3.5), 3.5, float(3)+float(2)^(-51)]:
    assert not bool(u == t) and not bool(t == u)
# As the complex fields above: equal, with a hash apart (Sage 10.10).
for t in [float(0.5), 0.5, RDF(0.5), RealField(100)(0.5)]:
    assert keys(log(2)/log(4), t) == keys(t, log(2)/log(4)) == (True, False, None, 2), t
# A rounded third differs from the exact ratio, even though Sage 10.10
# compares them equal at the precision of the real operand.
assert not bool(log(2)/log(8) == float(1/3))
triple(sqrt(2)*u, sqrt(2)*v, 3*AA(2).sqrt())
assert not bool(sqrt(2)*u == -sqrt(2)*v)  # conjugates share a hash
triple(log(5)*u, 3*log(5), log(5)*v)
triple(log(5)/log(2), log(25)/log(4), log(125)/log(8))
for z in [log(6)-log(2)-log(3), log(3+2*sqrt(2))-2*log(1+sqrt(2)),
          (2-I)*(log(6/5)-log(2/5)-log(3))]:
    triple(3*log(5)+z, log(5)*u, log(5)*v)
equal_keys(log(6), log(2)+log(3))
equal_keys(exp(log(6)-log(2)-log(3)), 1)
equal_keys(log(2)/log(4), 1/2)
assert not bool(log(2)/log(4) == Fraction(int(1), int(2)))
equal_keys(log(6)/log(36), 1/2)
equal_keys(log(sqrt(2))/log(2), 1/2)
equal_keys(exp(log(6)-log(2)-log(3)+1), e)
zero = log(6)-log(2)-log(3)
equal_keys(zero + I, QQbar(I))
# One number a + b*I in SR, in QQbar and in the number fields that hold it.
i4, j = CyclotomicField(4).gen(), QuadraticField(-1, 'j').gen()
equal_keys(I, j)
equal_keys(I, i4)
equal_keys(j, QQbar(I))
equal_keys(1/2 - 3*I, 1/2 - 3*j)
equal_keys(1/2 - 3*i4, QQbar(1/2) - 3*QQbar(I))
equal_keys(1/2 - 3*I, QQbar(1/2) - 3*QQbar(CyclotomicField(8).gen())^2)
assert len({hash(v) for v in (I, -I, j, -j, i4^3, QQbar(-I))}) == 2
equal_keys(zero + sqrt(2), sqrt(2))
# Sage 10.10 gives (True, True, 1, 1) for I*pi and log(-1), including
# the large multiple below. Check the same contract across reductions.
equal_keys(I*pi, log(-1))
equal_keys(log(1+I), log(2)/2 + I*pi/4)
equal_keys(log(-sqrt(2)), log(2)/2 + I*pi)
equal_keys(log(2)/pi, log(4)/(2*pi))
equal_keys(log(3)/log(2), log(9)/(2*log(2)))
assert hash(I*pi) != hash(2*I*pi)
equal_keys(exp(sqrt(2) + 2*I*pi), exp(sqrt(2)))
assert hash(exp(sqrt(2))) != hash(exp(sqrt(3)))
huge = 10^100*I*pi
assert hash(huge) == forms._LOG_HASH
equal_keys(huge, 10^100*log(-1))
equal_keys(huge, 10^100*(log(-2)-log(2)))
# log(1 + 2^-k) is just above zero. At 80 bits past a half cell
# refinement succeeds, at 512 bits the hash falls back on both sides.
for k in [80, 512]:
    a = 1 + 2^-k
    t = 2^-25 + log(a)
    assert (hash(t) == forms._LOG_HASH) == (k == 512)
    assert hash(t) == hash(2^-25 + log(2*a) - log(2))
    equal_keys(t, log(a) + 2^-25)
    equal_keys(t, 2^-25 + log(2*a) - log(2))

# Each side is within a double ulp of a half-cell boundary.
below, above = [2^-25 + log(1+s*2^-80) for s in [-1, 1]]
assert hash(below) != hash(above) and not bool(below == above)
equal_keys(below, 2^-25 + log(2*(1-2^-80)) - log(2))
# The extra whole turns overwhelm the disk refinement on just one side.
a, b = exp(1+(2*10^100+1/3)*I*pi), exp(1+I*pi/3)
assert forms.decide(a-b) is True
assert hash(a) == forms._LOG_HASH and hash(b) != forms._LOG_HASH
assert not bool(a == b) and not bool(b == a)
assert len({a,b}) == 2 and {a:1}.get(b) is None

rng = Random(1216)
for i in range(32):
    a, b = rng.randint(2, 50), rng.randint(2, 50)
    equal_keys(log(a*b), log(a)+log(b))
    equal_keys(log(a*b)-log(a)-log(b)+i, i)
for a, b in [(x+log(6), x+log(2)+log(3)),
             (log(2)*log(3)+zero, log(2)*log(3))]:
    if bool(a == b):
        equal_keys(a, b)
print("hashes")

# Keep the symbolic ring's spelling unless the certificate proves zero.
assert str(log(4).simplify()) == "log(4)"
assert str(log(4).simplify_full()) == "log(4)"
assert str(zero.simplify()) == str(zero.simplify_full()) == "0"
for v in [log(sqrt(2))+log(sqrt(8)), log(-sqrt(2))+log(sqrt(2)),
          log(6)-log(2), u, log(-2)-log(2), log(exp(2*I*pi/3)), zero+10^-310]:
    assert v.simplify()._s == v._s, v
    assert v.simplify_full()._s == v._s, v
print("simplify")

assert forms.decide(log(2)*log(3)) is None
assert forms.decide(log(2)/(log(6)-log(2)-log(3))) is None
assert forms.decide(log(x)) is None
assert forms.decide(log(pi)) is None
large = log(1+sqrt(2)) - 10^100*log(1+sqrt(3))
try:
    forms._decide(large)
    assert False
except MemoryError as err:
    assert err.need_bytes > err.limit_bytes
assert forms.decide(large) is None
# The large term is out of reach of the certificate, but zero vanishes over
# the logarithms of 2 and 3: one value and one key (Sage 10.10: False).
equal_keys(large + zero, large)
# A cached refusal stays with its key if the allowance later increases.
blocked = log(3+2*sqrt(2))
other = 2*log(1+sqrt(2))
heap = forms._capacity.heap_figure
try:
    forms._capacity.heap_figure = lambda: 0
    old = hash(blocked)
finally:
    forms._capacity.heap_figure = heap
assert forms.decide(blocked-other) is True
assert hash(blocked) == old and not bool(blocked == other)
equal_keys(log(3+2*sqrt(2)), other)
print("fallback")
