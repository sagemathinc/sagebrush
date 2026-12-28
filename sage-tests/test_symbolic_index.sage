# A symbolic number that is whole is an index, a count and a size, as in Sage 10.10: the degree and the coefficients of an
# expression and a derivative are elements of SR (here Integers in the browser, where the answers are the same)
import itertools, math, operator
import numpy as np
def show(*fs):
    out = []
    for g in fs:
        try:
            out.append(str(g()))
        except Exception as e:
            out.append(type(e).__name__)
    print('; '.join(out))
x = SR.var('x'); f = 3*x^2 + x + 5; g = x + 1; L = list(range(10)); n = f.degree(x)
show(lambda: range(n+1), lambda: [f.coefficient(x,k) for k in range(n+1)], lambda: range(n), lambda: [k for k in range(n,-1,-1)], lambda: L[n])
show(lambda: L[:n], lambda: [0]*n, lambda: 'a'*n, lambda: n in [1,2], lambda: {2:'two'}[n], lambda: bool(n==2), lambda: bool(n>1), lambda: '%d'%n, lambda: '%s'%n)
show(lambda: int(n), lambda: binomial(n,1), lambda: factorial(n), lambda: x^n, lambda: 2^n, lambda: QQ['t'].gen()^n, lambda: n/2)
show(lambda: n.is_integer(), lambda: matrix(ZZ,n,n), lambda: max(n,1), lambda: max([n,g.degree(x)]))
show(lambda: min(n,g.degree(x)), lambda: n-g.degree(x), lambda: [f.derivative(x,k) for k in range(n)])
show(lambda: f.coefficient(x,n), lambda: srange(n+1), lambda: sum(f.coefficient(x,k)*3^k for k in range(n+1)), lambda: list(range(10))[n-1])
show(lambda: is_prime(n), lambda: gcd(n,4), lambda: round(n/3,2), lambda: bool(n), lambda: not n, lambda: str(np.array([1,2,3])[n]))
show(lambda: [c for c,e in f.coefficients(x)], lambda: [e for c,e in f.coefficients(x)])
show(lambda: [L[e] for c,e in f.coefficients(x)], lambda: range(f.coefficients(x)[-1][1]+1), lambda: sum(c*3^e for c,e in f.coefficients(x)))
show(lambda: sorted(e for c,e in f.coefficients(x)), lambda: [2^e for c,e in f.coefficients(x)], lambda: [factor(c) for c,e in f.coefficients(x)])
show(lambda: [gcd(c,2) for c,e in f.coefficients(x)], lambda: gcd([c for c,e in f.coefficients(x)]), lambda: lcm([c for c,e in f.coefficients(x)]))
show(lambda: [ZZ(c) for c,e in f.coefficients(x)], lambda: [c/2 for c,e in f.coefficients(x)], lambda: [c%2 for c,e in f.coefficients(x)])
show(lambda: [is_prime(c) for c,e in f.coefficients(x)], lambda: [L[c] for c,e in f.coefficients(x)], lambda: f.coefficients(x,sparse=False)[n])
show(lambda: QQ['t']([c for c in f.coefficients(x,sparse=False)]), lambda: vector(QQ,[c for c in f.coefficients(x,sparse=False)]))
show(lambda: matrix(QQ,1,3,f.coefficients(x,sparse=False)), lambda: range(diff(5*x,x)), lambda: L[diff(2*x,x)], lambda: diff(4*x,x)/2)
show(lambda: gcd(diff(4*x,x),2), lambda: is_prime(diff(5*x,x)), lambda: diff(4), lambda: diff(5), lambda: derivative(5)+1)
show(lambda: matrix(SR,2,2,[1,2,3,4]).list()[1], lambda: [L[a] for a in identity_matrix(SR,2).list()])
# every whole symbolic number, wherever Python and the library want an integer
K = QuadraticField(5, 'a'); P = K.primes_above(5)[0]; t = QQ['t'].gen(); s = QQ[['s']].gen(); M = matrix(ZZ, 4, 4, range(16))
for d in [f.degree(x), f.coefficients(x)[2][1], f.coefficients(x)[1][0], f.coefficients(x, sparse=False)[2], diff(3), diff(3*x, x), matrix(SR, 2, 2, [1, 2, 3, 4]).list()[3], SR(2), sqrt(SR(4)), 2*sin(pi/6), SR(9)/3, P.norm(), norm(K(2)), K(3).trace(), list(K(6))[0], divisors(QQ(12))[2]]:
    z = d if parent(d) is SR else ZZ(d)  # Sage refuses a rational as a count of a list and as padto; here it is taken in the browser
    show(lambda: operator.index(d), lambda: range(d), lambda: L[d], lambda: L[d:], lambda: L[::d + 1], lambda: [7]*z, lambda: d*'ab', lambda: bytes(d), lambda: hex(d), lambda: L.pop(d - d), lambda: L.insert(0, 0), lambda: 'a'.ljust(d + 1, '.'))
    show(lambda: math.factorial(d), lambda: math.gcd(d, 4), lambda: math.comb(7, d), lambda: math.floor(d), lambda: len(list(itertools.product([0, 1], repeat=d))), lambda: list(itertools.combinations(range(3), d)))
    show(lambda: np.zeros(d).tolist(), lambda: np.ones(d, int).tolist(), lambda: np.array([5, 6, 7, 8, 9, 10, 11]).tolist()[d], lambda: np.zeros((d, 2)).shape, lambda: vector([1, 2, 3, 4, 5, 6, 7])[d], lambda: (1 + 2*t + 3*t^2)[d], lambda: (1 + s + O(s^9))[d], lambda: M[d - d, 1], lambda: Zmod(d + 5), lambda: K.gen()^d)
    show(lambda: gcd(d, 4), lambda: gcd(4, d), lambda: lcm(d, 6), lambda: gcd([d, 6, 4]), lambda: 9.gcd(d), lambda: binomial(9, d), lambda: factorial(d), lambda: falling_factorial(9, d), lambda: rising_factorial(9, d), lambda: fibonacci(d))
    show(lambda: 3 << d, lambda: 99 >> d, lambda: 5.powermod(d, 7), lambda: power_mod(3, d, 7), lambda: pow(3, d), lambda: 24.str(d + 7), lambda: 24.digits(padto=z), lambda: 24.digits(d + 2), lambda: QuadraticField(d + 11), lambda: K.primes_above(d + 2)[0].norm())
    show(lambda: matrix(ZZ, d, d), lambda: matrix(d).nrows(), lambda: matrix(ZZ, 2, d), lambda: matrix(2, 2, d), lambda: matrix(QQ, 2, 2, d).det(), lambda: matrix(GF(7), 2, 2, d).trace(), lambda: matrix(z + 1, 1, [d]*(z + 1)).dimensions(), lambda: matrix(QQ, d + 1, d + 1, lambda i, j: i + j).trace(), lambda: M^d == prod([M]*z, M^0))
# one that is not whole is refused, and so is an unknown
for d in [SR(5/2), sqrt(SR(2)), x, pi, SR(I), x == 2]:
    show(lambda: operator.index(d), lambda: range(d), lambda: L[d], lambda: L[:d], lambda: [7]*d, lambda: math.factorial(d), lambda: np.zeros(d), lambda: vector([1, 2, 3])[d], lambda: 3 << d, lambda: matrix(ZZ, d, d), lambda: 5.powermod(d, 7))
# gcd and lcm in SR
show(lambda: gcd(SR(6), 2/3), lambda: gcd(SR(1/2), 2/3), lambda: gcd(SR(4/3), SR(0)), lambda: gcd(SR(-4), 0), lambda: gcd([SR(4/3), 0, 2]), lambda: gcd(4/3, SR(1)))
show(lambda: lcm(SR(6), 2/3), lambda: lcm(SR(1/2), 2/3), lambda: lcm(SR(-6), 4), lambda: lcm(SR(-6), SR(-4)), lambda: lcm([SR(6), 4, 10]), lambda: lcm(SR(6), 0))
print(parent(gcd(SR(6), 4)) is SR, parent(lcm(4, SR(6))) is SR, parent(K.gen()^SR(2)) is K, parent(falling_factorial(5, SR(2))) is ZZ, 24.digits(padto=sqrt(SR(2))))
