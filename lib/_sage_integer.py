"""The methods of Sage's integers (elements of ZZ) in Sagebrush.

In pyjs, ZZ's elements are Python ints, and _sage_lang installs these
functions on int as its methods; under CPython they are the methods of
sage_all.Integer, an int subclass.  Each takes the integer as its first
argument, so ``ZZ(60).factor()`` calls ``factor(60)``.  The help text and
the examples here are what ``help(n.factor)`` shows, and the examples run
in CI (test/doctest.test.ts) and are checked against Sage
(scripts/doctest-oracle.py).
"""

import builtins as _b
import math as _m


def _sa():
    import sage_all
    return sage_all


# ------------------------------------------------------------------ primes and factors

def factor(n, proof=None, **kwds):
    """The factorization of n into primes, with the sign as a unit.

    EXAMPLES::

        sage: ZZ(360).factor()
        2^3 * 3^2 * 5
        sage: ZZ(-60).factor()
        -1 * 2^2 * 3 * 5
        sage: list(ZZ(360).factor())
        [(2, 3), (3, 2), (5, 1)]
    """
    return _sa().factor(n, proof=proof)


def is_prime(n, proof=None):
    """Whether n is a prime number.

    EXAMPLES::

        sage: ZZ(97).is_prime(), ZZ(91).is_prime(), ZZ(1).is_prime()
        (True, False, False)
        sage: ZZ(2^61 - 1).is_prime()
        True
    """
    return _sa().is_prime(n, proof=proof)


def is_pseudoprime(n):
    """Whether n passes a probable-prime test (every prime does).

    EXAMPLES::

        sage: ZZ(101).is_pseudoprime(), ZZ(100).is_pseudoprime()
        (True, False)
    """
    return _sa().is_prime(n)


def is_irreducible(n):
    """Whether n is irreducible in ZZ: whether its absolute value is prime.

    EXAMPLES::

        sage: [n for n in [-10..10] if ZZ(n).is_irreducible()]
        [-7, -5, -3, -2, 2, 3, 5, 7]
    """
    return _sa().is_prime(_b.abs(n))


def is_prime_power(n, get_data=False):
    """Whether n is p^k for a prime p and some k >= 1.

    EXAMPLES::

        sage: ZZ(81).is_prime_power(), ZZ(7).is_prime_power(), ZZ(12).is_prime_power(), ZZ(1).is_prime_power()
        (True, True, False, False)
    """
    return _sa().is_prime_power(n, get_data=get_data)


def perfect_power(n):
    """A pair (b, e) with n = b^e and e maximal, taking e = 1 for 0 and units.

    EXAMPLES::

        sage: ZZ(-729).perfect_power(), ZZ(4096).perfect_power()
        ((-9, 3), (2, 12))
    """
    # Extract prime exponents successively, without factoring n. Negative
    # bases admit only odd exponents. A base of magnitude >= 2 bounds e.
    sa = _sa()
    b, e = _b.abs(int(n)), 1
    if b > 1:
        for p in sa.prime_range(3 if n < 0 else 2, b.bit_length()):
            if p >= b.bit_length():
                break
            while p < b.bit_length():
                root, exact = nth_root(b, p, truncate_mode=True)
                if not exact:
                    break
                b, e = root, e * p
    return sa.Integer(-b if n < 0 else b), sa.Integer(e)


def is_perfect_power(n):
    """Whether n is an integer power of exponent at least two.

    EXAMPLES::

        sage: ZZ(-8).is_perfect_power(), ZZ(-4).is_perfect_power()
        (True, False)
    """
    return -1 <= n <= 1 or perfect_power(n)[1] > 1


def is_power_of(self, n):
    """Whether self is n^b for an integer b >= 0 (so 1 is a power of every
    n, 0^0 = 1); n is converted to an integer first.

    EXAMPLES::

        sage: ZZ(64).is_power_of(4), ZZ(64).is_power_of(16)
        (True, False)
        sage: ZZ(-8).is_power_of(-2), ZZ(-8).is_power_of(2), ZZ(1).is_power_of(0)
        (True, False, True)
    """
    a, n = int(self), int(_sa().ZZ(n))
    if a == 1:
        return True
    if n in (0, 1, -1):
        # (0^1 = 0; 1 has no other powers; -1 has -1 besides 1)
        return a == n and n != 1
    s, m = _b.abs(a), _b.abs(n)
    if s < m:
        return False
    # the exponent is log(s)/log(m) up to rounding; check its neighbours exactly
    e = int(_b.round((s.bit_length() - 1) / _m.log2(m)))
    return any(n ** k == a for k in range(_b.max(1, e - 2), e + 3))


def divides(self, n):
    """Whether n is a multiple of self in ZZ.

    EXAMPLES::

        sage: ZZ(0).divides(0), ZZ(-5).divides(13)
        (True, False)
    """
    n = _sa().ZZ(n)
    return n == 0 if not self else n % self == 0


def radical(n, *args, **kwds):
    """Product of the distinct prime divisors, or zero for zero.

    EXAMPLES::

        sage: ZZ(-200).radical()
        10
    """
    return _sa().radical(n, *args, **kwds)


def rational_reconstruction(n, m):
    """A small rational congruent to n modulo m.

    EXAMPLES::

        sage: ZZ(6).rational_reconstruction(11)
        1/2
    """
    return _sa().rational_reconstruction(n, m)


def trial_division(n, bound=2**63-1, start=2):
    """First trial divisor in the trial range, or the absolute value of n.

    EXAMPLES::

        sage: ZZ(-143).trial_division(10), ZZ(-143).trial_division(11)
        (143, 11)
    """
    sa = _sa()
    n, bound, start = _b.abs(n), sa._c_long(bound), sa._c_long(start)
    if not n:
        raise ValueError("self must be nonzero")
    if bound < 1:
        raise ValueError("bound must be positive")
    end = min(bound, _m.isqrt(n))
    # The initial divisibility checks precede application of the bound.
    for p in (2, 3, 5):
        if start <= p and n % p == 0:
            return sa.Integer(p)
    if end > 10000 and sa.is_prime(n):
        return sa.Integer(n)
    for d in range(max(7, start | 1), end + 1, 2):
        # The wheel skips multiples of 2, 3 and 5, but includes composite
        # candidates such as 49 when the start skipped their factors.
        if d % 3 and d % 5 and n % d == 0:
            return sa.Integer(d)
    return sa.Integer(n)


def is_square(n):
    """Whether n is the square of an integer.

    EXAMPLES::

        sage: ZZ(144).is_square(), ZZ(2).is_square(), ZZ(0).is_square()
        (True, False, True)
    """
    return _sa().is_square(n)


def is_squarefree(n):
    """Whether no square of a prime divides n.

    EXAMPLES::

        sage: ZZ(30).is_squarefree(), ZZ(12).is_squarefree()
        (True, False)
    """
    return all(e == 1 for _, e in _sa().factor(_b.abs(n))) if n else False


def prime_divisors(n):
    """The primes dividing n, in increasing order.

    EXAMPLES::

        sage: ZZ(360).prime_divisors(), ZZ(-12).prime_divisors()
        ([2, 3, 5], [2, 3])
    """
    return _sa().prime_divisors(n)


prime_factors = prime_divisors


def next_prime(n, proof=None):
    """The least prime greater than n (proof as in the function next_prime).

    EXAMPLES::

        sage: ZZ(100).next_prime(), ZZ(-7).next_prime()
        (101, 2)
    """
    return _sa().next_prime(n, proof=proof)


def next_probable_prime(n):
    """The smallest probable prime greater than n.

    EXAMPLES::

        sage: ZZ(1000).next_probable_prime()
        1009
    """
    return _sa().next_prime(n)


def previous_prime(n, proof=None):
    """The greatest prime less than n (proof as in the function next_prime).

    EXAMPLES::

        sage: ZZ(100).previous_prime(), ZZ(3).previous_prime()
        (97, 2)
    """
    return _sa().previous_prime(n, proof=proof)


def divisors(n):
    """The positive divisors of n, in increasing order.

    EXAMPLES::

        sage: ZZ(12).divisors()
        [1, 2, 3, 4, 6, 12]
        sage: ZZ(-9).divisors()
        [1, 3, 9]
    """
    return _sa().divisors(n)


def number_of_divisors(n):
    """How many positive divisors n has.  (A Sagebrush method: in Sage, call
    the function, number_of_divisors(n).)

    EXAMPLES::

        sage: number_of_divisors(12)
        6

        sage: ZZ(12).number_of_divisors()  # sagebrush only
        6
    """
    return _sa().number_of_divisors(n)


def squarefree_part(n, bound=-1):
    """The squarefree part of n: n divided by its largest square factor, with n's sign.

    EXAMPLES::

        sage: ZZ(12).squarefree_part(), ZZ(-50).squarefree_part(), ZZ(7).squarefree_part()
        (3, -2, 7)
    """
    sa = _sa()
    if not n:
        return sa.Integer(0)
    bound = sa._c_long(bound)
    if bound < -1:
        raise ValueError("bound must be positive")
    if bound >= 0:
        for p in sa.primes(min(bound, _m.isqrt(_b.abs(n))) + 1):
            if p*p > _b.abs(n):
                break
            while n % (p*p) == 0:
                n //= p*p
        return sa.Integer(n)
    part = _m.prod(p for p, e in sa.factor(_b.abs(n)) if e % 2)
    return sa.Integer(part if n > 0 else -part)


def _valuation_base(p):
    """p as a Python int >= 2, or the errors of valuation's second argument."""
    p = _sa()._the_integer(p)
    if p < 2:
        raise ValueError("You can only compute the valuation with respect to a integer larger than 1.")
    return p


def _valuation(n, p):
    """The largest e with p^e dividing n != 0, for p >= 2."""
    # (a plain int: the products of a NumPy integer would have its width)
    n = _b.abs(_b.int.__index__(n))
    if p == 2:
        return (n & -n).bit_length() - 1
    # (by p, p^2, p^4, ... while they divide, then back down through them:
    # about 2 log2(e) divisions, where one step at a time takes e long ones)
    powers, e = [p], 0
    while True:
        q, r = _b.divmod(n, powers[-1])
        if r:
            break
        n, e = q, e + (1 << len(powers) - 1)
        if 2 * powers[-1].bit_length() - 1 > n.bit_length():
            break
        powers.append(powers[-1] * powers[-1])
    for i in _b.range(len(powers) - 1, -1, -1):
        q, r = _b.divmod(n, powers[i])
        if not r:
            n, e = q, e + (1 << i)
    return e


def valuation(n, p):
    """The largest e with p^e dividing n, for an integer p >= 2, prime or not.

    EXAMPLES::

        sage: ZZ(-162).valuation(3), ZZ(64).valuation(4), ZZ(35).valuation(2), ZZ(0).valuation(2)
        (4, 3, 0, +Infinity)
        sage: ZZ(10).valuation(5/2)
        Traceback (most recent call last):
        ...
        TypeError: no conversion of this rational to integer
    """
    sa = _sa()
    if not n:
        # (at any integer p, 1 and -1 too, as Sage)
        sa._the_integer(p)
        return sa.oo
    return sa.Integer(_valuation(n, _valuation_base(p)))


# ------------------------------------------------------------------ arithmetic functions

def euler_phi(n):
    """Euler's totient: how many of 1, ..., n are coprime to n.  (A Sagebrush
    method: in Sage, call the function, euler_phi(n).)

    EXAMPLES::

        sage: euler_phi(12), euler_phi(13)
        (4, 12)
        sage: ZZ(12).euler_phi()  # sagebrush only
        4
    """
    return _sa().euler_phi(n)


def sigma(n, k=1):
    """The sum of the k-th powers of the positive divisors of n.  (A
    Sagebrush method: in Sage, call the function, sigma(n, k).)

    EXAMPLES::

        sage: sigma(6), sigma(6, 2), sigma(6, 0)
        (12, 50, 4)
        sage: ZZ(6).sigma(2)  # sagebrush only
        50
    """
    return _sa().sigma(n, k)


def moebius(n):
    """The Moebius function: 0 if a square divides n, else (-1)^r for r prime
    factors.  (The method is Sagebrush's: in Sage, call the function,
    moebius(n).)

    EXAMPLES::

        sage: [moebius(k) for k in [1, 2, 4, 6, 30]]
        [1, -1, 0, 1, -1]
        sage: ZZ(30).moebius()  # sagebrush only
        -1
    """
    return _sa().moebius(n)


def kronecker(n, b):
    """The Kronecker symbol (n/b), which extends the Legendre and Jacobi symbols.

    EXAMPLES::

        sage: ZZ(2).kronecker(7), ZZ(3).kronecker(7), ZZ(7).kronecker(7)
        (1, -1, 0)
    """
    return _sa().kronecker_symbol(n, b)


def binomial(n, k):
    return _sa().binomial(n, _sa().ZZ(k))


def factorial(n):
    """n! for n >= 0.

    EXAMPLES::

        sage: ZZ(7).factorial(), ZZ(0).factorial()
        (5040, 1)
        sage: (2^64).factorial()
        Traceback (most recent call last):
        ...
        OverflowError: argument too large for factorial
    """
    if n >= 1 << 64:
        raise OverflowError("argument too large for factorial")
    return _sa()._int_factorial(int(n))


# ------------------------------------------------------------------ gcd and modular arithmetic

def gcd(n, m):
    """The greatest common divisor of n and m.

    EXAMPLES::

        sage: ZZ(12).gcd(18), ZZ(7).gcd(0)
        (6, 7)
    """
    return _sa().gcd(n, m)


def lcm(n, m):
    """The least common multiple of n and m.

    EXAMPLES::

        sage: ZZ(4).lcm(6)
        12
    """
    return _sa().lcm(n, m)


def xgcd(n, m):
    """(g, s, t) with g = gcd(n, m) = s*n + t*m.

    EXAMPLES::

        sage: g, s, t = ZZ(12).xgcd(18); (g, s * 12 + t * 18)
        (6, 6)
        sage: ZZ(240).xgcd(46)
        (2, -9, 47)
    """
    return _sa().xgcd(n, m)


def inverse_mod(n, m):
    """The inverse of n modulo m (an error when gcd(n, m) is not 1).

    EXAMPLES::

        sage: ZZ(3).inverse_mod(7), ZZ(3) * 5 % 7
        (5, 1)
    """
    return _sa().inverse_mod(n, m)


def powermod(n, k, m):
    """n^k modulo m, computed by repeated squaring.

    EXAMPLES::

        sage: ZZ(2).powermod(10, 1000), ZZ(3).powermod(100, 7)
        (24, 4)
        sage: ZZ(2).powermod(3, -5), ZZ(2).powermod(-1, 5)
        (3, 3)

    The result is in 0, ..., |m| - 1, for a negative m too::

        sage: ZZ(5).powermod(3, -3), ZZ(5).powermod(-1, -3)
        (2, 2)
    """
    m = _b.abs(m)
    if m == 0:
        raise ZeroDivisionError("the modulus must not be 0")
    if not (isinstance(k, int) and isinstance(m, int)):
        k, m = _sa()._int_value(k), _sa()._int_value(m)  # (a whole number of QQ or SR)
    return pow(n, k, m)


def mod(n, m):
    """n modulo the integer m, in 0, ..., |m| - 1 (n % m has the sign of m); n itself modulo 0.

    EXAMPLES::

        sage: ZZ(17).mod(5), ZZ(-17).mod(5)
        (2, 3)
        sage: ZZ(5).mod(-3), 5 % -3, ZZ(5).mod(0)
        (2, -1, 5)
    """
    m = _b.abs(m if type(m) is int else int(_sa().ZZ(m)))
    return n % m if m else n


def quo_rem(n, m):
    """(q, r) with n = q*m + r, q the floor of n/m.

    EXAMPLES::

        sage: ZZ(17).quo_rem(5), ZZ(-17).quo_rem(5)
        ((3, 2), (-4, 3))
    """
    return (n // m, n % m)


# ------------------------------------------------------------------ roots

def sqrt(n):
    """The square root of n: an integer when n is a perfect square, else exact and symbolic.

    EXAMPLES::

        sage: ZZ(16).sqrt(), ZZ(8).sqrt()
        (4, 2*sqrt(2))
    """
    r = _m.isqrt(n) if n >= 0 else -1
    return r if r * r == n else _sa().sqrt(n)


def isqrt(n):
    """The integer part of the square root of n >= 0.

    EXAMPLES::

        sage: ZZ(17).isqrt(), ZZ(16).isqrt()
        (4, 4)
    """
    return _m.isqrt(n)


def nth_root(n, k, truncate_mode=False):
    """The integer k-th root of n; an error when n is not a k-th power, unless
    truncate_mode, which gives (the root truncated toward zero, whether it
    is exact).

    EXAMPLES::

        sage: ZZ(125).nth_root(3), ZZ(-32).nth_root(5)
        (5, -2)
        sage: ZZ(10).nth_root(3, truncate_mode=True), ZZ(-10).nth_root(3, truncate_mode=True)
        ((2, False), (-2, False))
        sage: ZZ(10).nth_root(3)
        Traceback (most recent call last):
        ...
        ValueError: 10 is not a 3rd power
    """
    # (exact: integer Newton's method, as a float root was wrong past 2^53
    # and overflowed past 2^1024; an even root of a negative number is an
    # error, as in Sage)
    k = int(k)
    if k < 1:
        raise ValueError("k=%d must be positive" % k)
    if k >= 1 << 31:
        raise OverflowError("the index %d doesn't fit a C int" % k)
    if n < 0 and k % 2 == 0:
        raise ValueError("cannot take even root of negative number")
    a = _b.abs(int(n))
    if a < 2 or k == 1:
        c = a
    elif k >= a.bit_length():
        # (1 < a < 2^k; the powers below would be huge)
        c = 1
    else:
        c = 1 << -(-a.bit_length() // k)
        while True:
            d = ((k - 1) * c + a // c ** (k - 1)) // k
            if d >= c:
                break
            c = d
    exact = c ** k == a
    r = -c if n < 0 else c
    if truncate_mode:
        return r, exact
    if not exact:
        sfx = "th" if 10 <= k % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(k % 10, "th")
        raise ValueError("%d is not a %d%s power" % (n, k, sfx))
    return r


# ------------------------------------------------------------------ digits and bits

def odd_part(n):
    """Remove all factors of two, preserving the sign and zero."""
    n = int(n)
    return _sa().Integer(n // (n & -n) if n else 0)


def digits(n, base=10, digits=None, padto=0):
    """Signed digits of n, least significant first, padded to at least padto
    places. With digits=, use the given symbols for 0, 1, ...

    EXAMPLES::

        sage: ZZ(1234).digits(), ZZ(10).digits(2), ZZ(41943).digits(base=16, digits="0123456789ABCDEF")
        ([4, 3, 2, 1], [0, 1, 0, 1], ['7', 'D', '3', 'A'])
    """
    return _sa().digits(n, base, digits, padto)


def bits(n):
    """The bits of n, least significant first (n.digits(2)).

    EXAMPLES::

        sage: ZZ(41943).bits()
        [1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 1]
    """
    return _sa().digits(n, 2)


def ndigits(n, base=10):
    """How many digits n has in the given base (0 for n = 0).

    EXAMPLES::

        sage: ZZ(1234).ndigits(), ZZ(255).ndigits(2), ZZ(0).ndigits()
        (4, 8, 0)
    """
    return len(_sa().digits(_b.abs(n), base)) if n else 0


def binary(n):
    """n written in base 2, as a string.

    EXAMPLES::

        sage: ZZ(10).binary(), ZZ(-5).binary()
        ('1010', '-101')
    """
    return bin(n)[2:] if n >= 0 else "-" + bin(n)[3:]


def str(n, base=10):
    """n written in the given base (2 to 36), as a string.

    EXAMPLES::

        sage: ZZ(255).str(16), ZZ(255).str(2), ZZ(-35).str(36)
        ('ff', '11111111', '-z')
    """
    if base == 10:
        return int.__repr__(n)
    if not isinstance(base, int):
        base = int(base)
    if not 2 <= base <= 36:
        raise ValueError("base (=%s) must be between 2 and 36" % base)
    digs = "0123456789abcdefghijklmnopqrstuvwxyz"
    if n == 0:
        return "0"
    s, m = "", _b.abs(n)
    while m:
        s = digs[m % base] + s
        m //= base
    return ("-" if n < 0 else "") + s


def nbits(n):
    """How many bits |n| has.

    EXAMPLES::

        sage: ZZ(255).nbits(), ZZ(256).nbits(), ZZ(0).nbits()
        (8, 9, 0)
    """
    return _b.abs(n).bit_length()


def popcount(n):
    """How many 1s n has in base 2.

    EXAMPLES::

        sage: ZZ(255).popcount(), ZZ(10).popcount()
        (8, 2)

    A negative integer has infinitely many, in two's complement::

        sage: ZZ(-1).popcount()
        +Infinity
    """
    return _sa().infinity if n < 0 else bin(n).count("1")


# ------------------------------------------------------------------ predicates and the rest

def is_even(n):
    """Whether n is divisible by 2.

    EXAMPLES::

        sage: ZZ(10).is_even(), ZZ(7).is_even()
        (True, False)
    """
    return n % 2 == 0


def is_odd(n):
    """Whether n is not divisible by 2.

    EXAMPLES::

        sage: ZZ(7).is_odd(), ZZ(-3).is_odd(), ZZ(10).is_odd()
        (True, True, False)
    """
    return n % 2 == 1


def prime_to_m_part(n, m):
    return _sa().prime_to_m_part(n, m)


def is_one(n):
    """Whether n is 1.

    EXAMPLES::

        sage: ZZ(1).is_one(), ZZ(-1).is_one()
        (True, False)
    """
    return n == 1


def is_zero(n):
    """Whether n is 0.

    EXAMPLES::

        sage: ZZ(0).is_zero(), ZZ(3).is_zero()
        (True, False)
    """
    return n == 0


def is_unit(n):
    """Whether n is invertible in ZZ: 1 or -1.

    EXAMPLES::

        sage: ZZ(-1).is_unit(), ZZ(2).is_unit()
        (True, False)
    """
    return n in (1, -1)


def is_integral(n):
    """Whether n is an integer: always True for an element of ZZ.

    EXAMPLES::

        sage: ZZ(7).is_integral()
        True
    """
    return True


def abs(n):
    """The absolute value of n.

    EXAMPLES::

        sage: ZZ(-5).abs(), ZZ(5).abs()
        (5, 5)
    """
    return _b.abs(n)


def floor(n):
    """n itself: an integer is its own floor.

    EXAMPLES::

        sage: ZZ(7).floor(), ZZ(-7).floor()
        (7, -7)
    """
    return n


def ceil(n):
    """n itself: an integer is its own ceiling.

    EXAMPLES::

        sage: ZZ(7).ceil()
        7
    """
    return n


def round(n):
    """n itself: an integer is already rounded.

    EXAMPLES::

        sage: ZZ(7).round()
        7
    """
    return n


def n(n, prec=None, digits=None):
    """n as a real number, with 53 bits, or prec bits, or digits decimal
    digits.  n.n() and n.numerical_approx() are Sage's methods too; n.N() is
    Sagebrush's (in Sage, call the function, N(n), or use n.n()).

    EXAMPLES::

        sage: ZZ(2).n(), ZZ(2).n(digits=5)
        (2.00000000000000, 2.0000)
        sage: ZZ(10).n(prec=10)
        10.
        sage: ZZ(10).N(prec=10)  # sagebrush only
        10.
        sage: ZZ(3).numerical_approx()
        3.00000000000000
    """
    from _sage_lang import _int_n
    return _int_n(n, prec, digits)


N = numerical_approx = n


def is_fundamental_discriminant(n):
    """Whether n is the discriminant of a quadratic field.

    EXAMPLES::

        sage: [n for n in range(-24, 25) if ZZ(n).is_fundamental_discriminant()]
        [-24, -23, -20, -19, -15, -11, -8, -7, -4, -3, 5, 8, 12, 13, 17, 21, 24]
    """
    return n not in (0, 1) and n % 16 in (1, 5, 8, 9, 12, 13) and _sa().fundamental_discriminant(n) == n


def parent(n):
    """The ring n belongs to: the integers, ZZ.

    EXAMPLES::

        sage: ZZ(5).parent()
        Integer Ring
        sage: ZZ(5).parent() is ZZ
        True
    """
    return _sa().ZZ


# The methods, by name: _sage_lang installs these (ints in pyjs, the
# Integer class under CPython)
METHODS = {name: globals()[name] for name in (
    "factor", "is_prime", "is_irreducible", "is_pseudoprime", "is_prime_power", "is_square", "is_squarefree",
    "is_even", "is_odd", "is_one", "is_zero", "is_unit", "is_integral",
    "sqrt", "isqrt", "nth_root", "digits", "ndigits", "divisors", "number_of_divisors",
    "prime_divisors", "prime_factors", "next_prime", "previous_prime", "next_probable_prime",
    "binomial", "factorial", "binary", "str", "nbits", "bits", "odd_part", "popcount", "abs",
    "inverse_mod", "powermod", "gcd", "lcm", "xgcd", "mod", "quo_rem", "valuation",
    "euler_phi", "sigma", "moebius", "n", "N", "numerical_approx", "parent",
    "perfect_power", "is_perfect_power", "is_power_of", "divides", "radical", "trial_division", "rational_reconstruction",
    "prime_to_m_part",
    "floor", "ceil", "round", "squarefree_part", "is_fundamental_discriminant", "kronecker")}
