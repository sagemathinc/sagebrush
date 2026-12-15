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

assert bool(log(6) == log(2)+log(3))
assert bool(3 == log(8)/log(2))
assert bool(exp(log(6)-log(2)-log(3)) == 1)
assert (log(sqrt(2))+log(sqrt(8))).simplify()._s == (2*log(2))._s
assert (log(-sqrt(2))+log(sqrt(2))).simplify()._s == (log(2)+I*pi)._s
assert (log(6)-log(2)).simplify()._s == log(3)._s
assert (log(8)/log(2)).simplify_full()._s == SR(3)._s
assert (log(-2)-log(2)).simplify()._s == (I*pi)._s
assert log(exp(2*I*pi/3)).simplify()._s == (2*I*pi/3)._s
assert (log(6)-log(2)-log(3)+10^-310).simplify()._s == SR(10^-310)._s
print("normal forms")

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
print("fallback")
