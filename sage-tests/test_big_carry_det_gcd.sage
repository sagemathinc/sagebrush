# det, gcd and division of integers with long runs of one bits (issue #7916): products of more than 4000 machine
# words could lose a carry, so det([[x, 0], [0, x]]) was not x^2 and gcd(x, x^2) was a proper divisor of x.
# Every answer is known from the construction, and each product is also checked modulo a prime from the words of x.
def words(w, n):
    m = (n + 3)//4
    return [(1 if i % 3 == 0 else 2^w - 1) if m <= i < 2*m or i >= 3*m else 0 for i in range(n)]

p = 2^61 - 1
for w, n in [(32, 4001), (32, 4095), (32, 8190), (64, 4001), (64, 5344), (64, 8000)]:
    v = words(w, n)
    x = sum(ZZ(d) << (w*i) for i, d in enumerate(v))
    r = 0
    for d in reversed(v):
        r = (r*2^w + d) % p
    y = x*x
    print(w, n, x.nbits(), x % p == r, y % p == r^2 % p)
    print(matrix(ZZ, 2, 2, [x, 0, 0, x]).det() == y, matrix(ZZ, 2, 2, [x, 1, 1, x]).det() == y - 1, (matrix(ZZ, 1, 1, [x])^2)[0, 0] == y)
    print(gcd(x, y) == x, gcd(-x, y) == x, gcd(3*x, 5*x) == x, y.quo_rem(x) == (x, 0))
