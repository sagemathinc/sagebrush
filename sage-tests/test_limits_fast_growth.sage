# Limits whose answer needs the order of growth of sums of exponentials,
# logarithms and powers (they were refused as "too deep", or never ended),
# one-sided limits at jumps, square roots from the left, and derivatives
# by their definition.
x, h = var('x h')

print("differences at oo")
for f in [sqrt(x + 1) - sqrt(x), sqrt(x + sqrt(x)) - sqrt(x), log(x + 1) - log(x), log(2*x + 1) - log(x),
          x*(log(x + 1) - log(x)), x - log(x), log(1 + exp(x)) - x, x - sqrt(x^2 - x),
          exp(x) - x^10, log(x^2 + 1) - 2*log(x), exp(sqrt(x + 1)) / exp(sqrt(x)), exp(x + exp(-x)) - exp(x)]:
    print(limit(f, x=oo))

print("hyperbolic functions")
print(limit(sinh(x)/exp(x), x=oo), limit(cosh(x)/sinh(x), x=oo), limit(coth(x), x=-oo), limit(arcsinh(x) - log(x), x=oo))

print("bounded terms beside unbounded ones")
print(limit(x + sin(x), x=oo), limit((x + sin(x))/x, x=oo), limit((x + sin(x))/(x - sin(x)), x=oo), limit((2*x + cos(x))/(3*x - sin(x)), x=oo))

print("square roots from the left")
print(limit(sqrt(x^2)/x, x=0, dir='-'), limit(sqrt(x^2 + x^3)/x, x=0, dir='-'), limit(sqrt(x^2 - 2*x + 1)/(x - 1), x=1, dir='-'))
print(bool(limit(sqrt(1 - cos(x))/x, x=0, dir='-') == -sqrt(2)/2), bool(limit(arccos(x)/sqrt(1 - x), x=1, dir='-') == sqrt(2)))

print("jumps from one side")
print(limit(floor(x), x=2, dir='-'), limit(floor(x), x=2, dir='+'), limit(ceil(x), x=2, dir='-'), limit(ceil(x), x=2, dir='+'))
print(limit(x - floor(x), x=3, dir='-'), limit(floor(sin(x)), x=0, dir='-'), limit(floor(-x^2), x=0), limit(heaviside(x), x=0, dir='-'))

print("exponentials of 1/x")
print(limit((1 + 2^(1/x))/(3 + 2^(1/x)), x=0, dir='+'), limit((1 + 2^(1/x))/(3 + 2^(1/x)), x=0, dir='-'), limit(1/(1 + exp(1/x)), x=0, dir='-'))

print("poles of gamma")
print(limit(gamma(x), x=0, dir='+'), limit(x*gamma(x), x=0), limit((x + 1)*gamma(x), x=-1))

print("derivatives by their definition")
assume(x > 0)  # (Sage asks)
for f in [sqrt(x), log(x), 1/sqrt(x), sqrt(2*x + 1), x^(5/2)]:
    d = limit((f(x=x + h) - f)/h, h=0)
    print(f, bool(d == diff(f, x)))

forget()

print("integrals that end in such a limit")
print(integrate(1/(x^2 - 1), x, 2, oo), integrate(1/(1 + exp(x)), x, 0, oo), integrate(log(x)^2, x, 0, 1))

print("a divisor that is 0 for all x near the point, a logarithm of 0")
for f, a, d in [(x/floor(x), 0, '+'), ((x - 2)/floor(x - 2), 2, '+'), (sin(x)/ceil(x), 0, '-'), (x/heaviside(x), 0, '-'), (x^2/(1 - cos(floor(x))), 0, '+'), (x*log(floor(x)), 0, '+'), (sin(x)*arctan(1/floor(x)), 0, '+')]:
    try:
        print(f, limit(f, x=a, dir=d))
    except (RuntimeError, ValueError):
        print(f, "no limit")
print(limit(x/floor(x), x=0, dir='-'), limit(x/floor(x), x=1, dir='+'), limit(x*log(ceil(x)), x=0, dir='+'))
for f in [x/floor(x), (sin(x) + (1 + x)^(1/3) - 1)/floor(x), abs((1 + x)^20 - 1 - x*log(abs(x)))/floor(x)]:
    try:
        print(limit(f, x=0))
    except (RuntimeError, ValueError):
        print("no limit")
