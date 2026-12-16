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

def keys(a, b):
    return bool(a == b), hash(a) == hash(b), {a:1}.get(b), len({a,b})

# Sage 10.10, then the same contract for every additional proof.
u = log(8)/log(2)
assert keys(u, 3) == (True, True, 1, 1)
def equal_keys(a, b):
    assert keys(a, b) == (True, True, 1, 1), (a, b)
    assert keys(b, a) == (True, True, 1, 1), (b, a)

for v in [int(3), Integer(3), QQ(3), Fraction(int(3)), AA(3), QQbar(3)]:
    equal_keys(u, v)
equal_keys(log(6), log(2)+log(3))
equal_keys(exp(log(6)-log(2)-log(3)), 1)
equal_keys(log(2)/log(4), Fraction(int(1), int(2)))
equal_keys(log(6)/log(36), 1/2)
equal_keys(log(sqrt(2))/log(2), 1/2)
equal_keys(exp(log(6)-log(2)-log(3)+1), e)
zero = log(6)-log(2)-log(3)
equal_keys(zero + I, QQbar(I))
equal_keys(zero + sqrt(2), sqrt(2))
rng = Random(1216)
for i in range(32):
    a, b = rng.randint(2, 50), rng.randint(2, 50)
    equal_keys(log(a*b), log(a)+log(b))
    equal_keys(log(a*b)-log(a)-log(b)+i, i)
for a, b in [(u, float(3)), (u, float(4)), (x+log(6), x+log(2)+log(3)),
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
# The large term cancels before the proof of the difference. It cannot
# give these two unsupported keys a new equality.
assert not bool(large + zero == large)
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
