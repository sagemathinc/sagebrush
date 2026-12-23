"""Number theory for Sage mode, loaded on first use: the bodies behind
sage_all's thin wrappers (CRT_list, two_squares, solve_mod, hilbert_symbol,
QuadraticForm, ...), kept out of the eagerly loaded prelude."""

import sage_all as _sa
from sage_all import (GAPError, Integer, QQ, RR, SR, ZZ, _Expr, _Fraction, _Polynomial, _QQ, _c_long, _math, _poly_like, _q, _real_kind, _real_qq, _residue, _symbolic, binomial, crt, digits, e, factor, factorial, gamma, inverse_mod, is_prime, lcm, legendre_symbol, matrix, n, next_prime, parent, power_mod, prod, sign, sum, valuation, x)

def is_pseudoprime(n):
    """Whether n passes the probable prime test.

    EXAMPLES::

        sage: is_pseudoprime(2^89-1), is_pseudoprime(2047)
        (True, False)
    """
    return is_prime(ZZ(n), proof=False)

def next_probable_prime(n):
    """Least probable prime strictly greater than n.

    EXAMPLES::

        sage: next_probable_prime(-7), next_probable_prime(13)
        (2, 17)
    """
    return Integer(next_prime(ZZ(n), proof=False))

def trial_division(n, bound=None):
    """Least prime factor up to bound, or abs(n) if none was found.

    EXAMPLES::

        sage: trial_division(-91), trial_division(91, 5)
        (7, 91)
    """
    n = ZZ(n)
    return n.trial_division() if bound is None else n.trial_division(bound)

def carmichael_lambda(n):
    """Exponent of the multiplicative group of units modulo n.

    EXAMPLES::

        sage: carmichael_lambda(16), carmichael_lambda(45)
        (4, 12)
    """
    n = ZZ(n)
    if n <= 0:
        raise ValueError("Input n must be a positive integer.")
    result = 1
    for p, e in factor(n):
        order = (p - 1) * p**(e - 1)
        if p == 2 and e >= 3:
            order //= 2
        result = _math.lcm(result, order)
    return Integer(result)

def squarefree_part(x):
    """Squarefree representative of the square class of x.

    EXAMPLES::

        sage: squarefree_part(0), squarefree_part(-12/5)
        (0, -15)
    """
    if isinstance(x, int):
        x = ZZ(x)
    if isinstance(x, _Polynomial) and x.base_ring() is QQ:
        return prod(f for f, e in x.squarefree_decomposition() if e % 2)
    if type(x).__name__ in _RESIDUES:
        return residue_factor(x).unit()
    return x.squarefree_part()

def radical(n, *args, **kwds):
    """Product of distinct prime factors, with radical(0) = 0.

    EXAMPLES::

        sage: radical(-72), radical(1)
        (6, 1)
    """
    if not n:
        return Integer(0) if isinstance(n, int) else n
    if _real_kind(n):
        return Integer(1)
    if type(n).__name__ in _RESIDUES:
        residue_factor(n)
        return Integer(1)
    if kwds.get("algorithm") not in (None, "pari", "flint", "qsieve", "kash", "magma", "ecm"):
        raise ValueError("algorithm is not known")
    result = Integer(1)
    for p, e in factor(n, *args, **kwds):
        if e < 1:
            raise ValueError("all exponents in the factorization must be positive")
        result *= p
    return result

def CRT_list(values, moduli=None):
    """Simultaneous congruences, given residues and moduli or modular elements.

    EXAMPLES::

        sage: CRT_list([1, 3], [4, 6]), CRT_list([Mod(1, 4), Mod(3, 6)])
        (9, 9)
    """
    if not isinstance(values, list) or (moduli is not None and not isinstance(moduli, list)):
        raise ValueError("arguments to CRT_list should be lists")
    if moduli is not None:
        return crt(values, moduli)
    from _sage_ff import IntegerMod, Mod
    if not all(isinstance(v, IntegerMod) for v in values):
        raise TypeError("expected a list of modular integers")
    if len(values) == 1:
        return values[0]
    moduli = [v.modulus() for v in values]
    return Mod(crt([v.lift() for v in values], moduli), lcm(moduli) if moduli else 1)

def quadratic_residues(n):
    """Sorted squares modulo the absolute value of n, including zero.

    EXAMPLES::

        sage: quadratic_residues(-12)
        [0, 1, 4, 9]
    """
    n = abs(int(n))
    return sorted({Integer(a*a % n) for a in range(n//2 + 1)})

def _mod_polynomial(f, variables, modulus):
    # Expand once into integer monomials, so candidate testing does not
    # need symbolic substitutions or construction of a new polynomial ring.
    terms = [(f, ())]
    for v in variables:
        terms = [(c, powers + (k,)) for g, powers in terms for c, k in g.coefficients(v)]
    result = []
    for c, powers in terms:
        value = QQ(c)
        if value.denominator != 1:
            value = value.numerator * inverse_mod(value.denominator, modulus)
        result.append((ZZ(value) % modulus, powers))
    return result

def _mod_roots(polys, dim, p, e):
    from itertools import product
    if dim == 1 and e == 1 and p > 2:
        # One nonconstant equation of degree at most two suffices to
        # restrict the candidates, even over a very large prime field.
        from _sage_ff import _sqrt_mod_prime
        for f in polys:
            cs = {k: c % p for c, (k,) in f if c % p}
            if not cs or max(cs) > 2:
                continue
            a, b, c = (cs.get(i, 0) for i in (2, 1, 0))
            if a:
                den = inverse_mod(2*a, p)
                candidates = sorted((d-b)*den % p for d in _sqrt_mod_prime(b*b-4*a*c, p))
            elif b:
                candidates = [-c*inverse_mod(b, p) % p]
            else:
                return []
            return [(x,) for x in candidates if all(_mod_zero(g, (x,), p) for g in polys)]
    roots, q = [(0,) * dim], 1
    for _ in range(e):
        # Lift all solutions one base-p digit at a time. The high digits
        # vary slowest, including when a singular root has several lifts.
        modulus = q * p
        lifted = []
        for digits in product(range(p), repeat=dim):
            for root in roots:
                point = tuple(a + q*d for a, d in zip(root, digits))
                if all(_mod_zero(f, point, modulus) for f in polys):
                    lifted.append(point)
        roots, q = lifted, modulus
        if not roots:
            break
    return roots

def _mod_zero(terms, point, modulus):
    total = 0
    for c, powers in terms:
        for a, k in zip(point, powers):
            if k:
                c = c * pow(a, k, modulus) % modulus
        total += c
    return total % modulus == 0

def solve_mod(eqns, modulus, solution_dict=False):
    """Solutions of polynomial congruences modulo a positive integer.

    Coordinates are modular integers in alphabetical variable order.
    With solution_dict=True each solution maps the variables to their values.

    EXAMPLES::

        sage: solve_mod([x^2 == 1], 8)
        [(1,), (3,), (5,), (7,)]
        sage: solve_mod([x^2 - 2], 7, solution_dict=True)
        [{x: 3}, {x: 4}]
    """
    from itertools import product
    modulus = ZZ(modulus)
    if modulus < 1:
        raise ValueError("the modulus must be a positive integer")
    if not isinstance(eqns, (tuple, list)):
        eqns = [eqns]
    variables = sorted({v for f in eqns for v in f.variables()}, key=str)
    from _sage_ff import Zmod
    ring = Zmod(modulus)
    if modulus == 1:
        return [(ring(0),) * len(variables)]
    import operator
    equations = []
    for f in eqns:
        if f.is_relational():
            if f.operator() != operator.eq:
                raise ValueError("expected an equality")
            f = f.lhs() - f.rhs()
        equations.append(f)
    parts, weights = [], []
    for p, e in factor(modulus):
        # An impossible component ends the search before any denominator
        # needs to be inverted in the remaining components.
        polys = [_mod_polynomial(f, variables, p**e) for f in equations]
        roots = _mod_roots(polys, len(variables), p, e)
        if not roots:
            return []
        parts.append(roots)
        m = modulus // p**e
        weights.append(m * inverse_mod(m, p**e))
    result = []
    for roots in product(*parts):
        coords = tuple(ring(sum(w*r[i] for w, r in zip(weights, roots))) for i in range(len(variables)))
        result.append(dict(zip(variables, coords)) if solution_dict else coords)
    return result

def rational_reconstruction(a, m, algorithm='fast'):
    """Recover a reduced fraction congruent to a modulo m with numerator
    and denominator bounded in absolute value by sqrt(abs(m)/2).

    EXAMPLES::

        sage: rational_reconstruction(26, 101)
        3/4
    """
    if algorithm != 'fast':
        raise ValueError("unknown algorithm %r" % algorithm)
    a, m = ZZ(a), abs(ZZ(m))
    if not m:
        raise ZeroDivisionError("rational reconstruction with zero modulus")
    # Each Euclidean remainder is congruent to a times its cofactor.
    bound = _math.isqrt(m // 2)
    r, s, u, v = m, a % m, 0, 1
    while s > bound:
        q, t = divmod(r, s)
        r, s, u, v = s, t, v, u - q*v
    if abs(v) > bound or _math.gcd(s, v) != 1:
        raise ArithmeticError("rational reconstruction of %s (mod %s) does not exist" % (a % m, m))
    return _QQ(s, v)

def hilbert_symbol(a, b, p, algorithm='pari'):
    """Hilbert symbol of two rationals at a prime, or at infinity for p=-1.

    EXAMPLES::

        sage: hilbert_symbol(-3, -2, -1), hilbert_symbol(2, 3, 2)
        (-1, -1)
    """
    p = ZZ(p)
    if p != -1 and not is_prime(p):
        raise ValueError("p must be prime or -1")
    if algorithm == 'all':
        symbol = hilbert_symbol(a, b, p, 'pari')
        if symbol != hilbert_symbol(a, b, p, 'direct'):
            raise ArithmeticError("Hilbert symbol algorithms disagree")
        return symbol
    if algorithm not in ('pari', 'direct'):
        raise ValueError("algorithm %s not defined" % algorithm)
    a, b = QQ(a), QQ(b)
    if not a or not b:
        return Integer(0)
    if p == -1:
        return Integer(-1 if a < 0 and b < 0 else 1)
    # Multiplying by a denominator squared leaves the square class alone.
    a, b = a.numerator*a.denominator, b.numerator*b.denominator
    i, j = valuation(a, p), valuation(b, p)
    u, v = a // p**i, b // p**j
    if algorithm == 'direct':
        # Test isotropy of a X^2 + b Y^2 = Z^2 after removing squares.
        # If both valuations are odd, replace a by -ab (up to squares).
        if i % 2 and j % 2:
            u, i = -u*v, 0
        if i % 2:
            u, v, j = v, u, i
        if p == 2:
            # A primitive solution modulo 8 lifts. Squares of odd entries
            # are 1 and those of even entries are 0 or 4.
            w = v * 2**(j % 2)
            for x in (0, 1, 4):
                for y in (0, 1, 4):
                    z = (u*x + w*y) % 8
                    if z in (0, 1, 4) and 1 in (x, y, z):
                        return Integer(1)
            return Integer(-1)
        return Integer(1 if j % 2 == 0 or pow(u, (p-1)//2, p) == 1 else -1)
    if p == 2:
        parity = (u-1)//2 * ((v-1)//2) + i*((v*v-1)//8) + j*((u*u-1)//8)
        return Integer(-1 if parity % 2 else 1)
    sign = -1 if i*j % 2 and p % 4 == 3 else 1
    if i % 2:
        sign *= legendre_symbol(v, p)
    if j % 2:
        sign *= legendre_symbol(u, p)
    return Integer(sign)

def _prime_squares(p):
    # Cornacchia's algorithm for a prime congruent to 1 modulo 4.
    from _sage_ff import _sqrt_mod_prime
    a, b = p, _sqrt_mod_prime(-1, p)[0]
    while b*b > p:
        a, b = b, a % b
    return _math.isqrt(p - b*b), b

def _two_squares(n):
    if n % 4 == 3:
        return None
    if n < 2**32:
        for b in range(_math.isqrt(n), -1, -1):
            r = n - b*b
            if r > b*b:
                break
            a = _math.isqrt(r)
            if a*a == r:
                return a, b
        return None
    # Absorb squares into the scale. Multiply the remaining representations
    # as Gaussian integers, taking absolute values only at the end.
    a, b, scale = 1, 0, 1
    for p, e in factor(n):
        scale *= p**(e//2)
        if e % 2:
            if p % 4 == 3:
                return None
            u, v = (1, 1) if p == 2 else _prime_squares(p)
            a, b = a*u - b*v, a*v + b*u
    return tuple(sorted((abs(a)*scale, abs(b)*scale)))

def _three_squares(n, large):
    if n % 8 == 7:
        return None
    top = _math.isqrt(n)
    if top*top == n:
        return 0, 0, top
    if large:
        # Search for a prime remainder (twice a prime for n = 3 mod 4).
        # The general search below also handles exceptions to this shortcut.
        twice = n % 4 == 3
        parity = 0 if n % 4 == 1 else 1
        c = top if top % 2 == parity else top - 1
        for z in range(c, max(-1, c - 20*n.bit_length()**2), -2):
            p = (n - z*z) // (2 if twice else 1)
            if p % 4 == 1 and is_pseudoprime(p):
                a, b = _prime_squares(p)
                if twice:
                    a, b = b - a, b + a
                return tuple(sorted((a, b, z)))
    for z in range(top, -1, -1):
        pair = _two_squares(n - z*z)
        if pair is not None:
            return tuple(sorted(pair + (z,)))

def _squares(k, n):
    if k == 0:
        return () if not n else None
    if n < 0:
        return None
    if not n:
        return (0,) * k
    if k == 1:
        a = _math.isqrt(n)
        return (a,) if a*a == n else None
    if k == 2:
        return _two_squares(n)
    if k > 4:
        extra = []
        while k > 4 and n:
            z = _math.isqrt(n)
            extra.append(z)
            n -= z*z
            k -= 1
        return _squares(k, n) + tuple(reversed(extra))
    # Strip powers of four before choosing the largest summand.
    scale = 1 << (((n & -n).bit_length()-1)//2)
    m = n // (scale*scale)
    if k == 3:
        roots = _three_squares(m, n >= 2**32)
        if roots is None:
            return None
    else:
        for z in range(_math.isqrt(m), -1, -1):
            remainder = m - z*z
            # For large inputs Sage also skips nontrivial multiples
            # of four, for which all three remaining roots must be even.
            if n >= 2**32 and remainder > 4 and remainder % 4 == 0:
                continue
            triple = _squares(3, remainder)
            if triple is not None:
                roots = tuple(sorted(triple + (z,)))
                break
    return tuple(scale*x for x in roots)

def sum_of_k_squares(k, n):
    """Represent n by k nonnegative squares in increasing order, or raise ValueError.

    EXAMPLES::

        sage: sum_of_k_squares(5, 12), sum_of_k_squares(0, 0)
        ((0, 1, 1, 1, 3), ())
    """
    k, n = _c_long(k), ZZ(n)
    if k < 0:
        raise ValueError("k = %s must be nonnegative" % k)
    roots = _squares(k, n)
    if roots is None:
        raise ValueError("%s is not a sum of %s squares" % (n, k))
    return tuple(Integer(x) for x in roots)

def two_squares(n):
    """A pair (a, b) with a^2 + b^2 = n.

    EXAMPLES::

        sage: two_squares(65)
        (1, 8)
    """
    return sum_of_k_squares(2, n)

def three_squares(n):
    """Three nonnegative square roots representing n.

    EXAMPLES::

        sage: three_squares(42)
        (1, 4, 5)
    """
    return sum_of_k_squares(3, n)

def four_squares(n):
    """Four nonnegative square roots representing n.

    EXAMPLES::

        sage: four_squares(42)
        (1, 1, 2, 6)
    """
    return sum_of_k_squares(4, n)

def _lucas(n, P, Q, second):
    # Binary doubling of the adjacent terms U_k, U_(k+1).
    n = ZZ(n)
    from _sage_ff import IntegerMod
    # Both parameters are lifted to QQ before the recurrence, including
    # modular representatives and the simplest rationals for real inputs.
    P, Q = (a if isinstance(a, int) else QQ(a.lift() if isinstance(a, IntegerMod) else a)
            for a in (P, Q))
    u, v = 0, 1
    for bit in bin(abs(n))[2:]:
        a = u * (2*v - P*u)
        b = v*v - Q*u*u
        u, v = (a, b) if bit == '0' else (b, P*b - Q*a)
    result = 2*v - P*u if second else u
    if n < 0:
        if not Q:
            raise GAPError("division by zero")
        result = _QQ(result if second else -result) / Q**(-n)
    if isinstance(result, _Fraction) and result.denominator != 1:
        return _q(result)
    return Integer(result)

def lucas_number1(n, P, Q):
    """First Lucas sequence with initial terms 0, 1 and recurrence P*u - Q*v.

    EXAMPLES::

        sage: lucas_number1(10, 1, -1), lucas_number1(-2, 3, 2)
        (55, -3/4)
    """
    return _lucas(n, P, Q, False)

def lucas_number2(n, P, Q):
    """Second Lucas sequence with initial terms 2, P.

    EXAMPLES::

        sage: lucas_number2(5, 3, 2)
        33
    """
    return _lucas(n, P, Q, True)

def _step_factorial(x, a, step):
    if isinstance(a, int) and a >= 0:
        if a == 0:
            return x**0
        if isinstance(x, (int, _Fraction)) and x == int(x) and 0 <= -step*x < a:
            return x*0
        return prod(x + step*i for i in range(a))

    # For other orders the quotient of gamma functions determines which
    # poles are zeros and which are undefined, even for integral QQ orders.
    num, den = (x+a, x) if step == 1 else (x+1, x-a+1)
    if _real_kind(x) or _real_kind(a):
        if (num <= 0 and num == int(num)) or (den <= 0 and den == int(den)):
            return RR("NaN")
        # Round each gamma value before division. Cancelling terms first
        # can change the final displayed digit.
        from _sage_lang import _rr_mp, _rr_from_mp
        R = _rr_mp()
        return _rr_from_mp(R(num).gamma() / R(den).gamma())
    if isinstance(num, (int, _Fraction)) and num <= 0 and num == int(num):
        raise ValueError("factorial quotient has a pole")
    if isinstance(den, (int, _Fraction)) and den <= 0 and den == int(den):
        return Integer(0)
    if isinstance(x, (int, _Fraction)) and x == int(x) and isinstance(a, (int, _Fraction)) and a == int(a):
        a = int(a)
        if a >= 0:
            return _QQ(prod(x + step*i for i in range(a)))
        return _QQ(1) / prod(x - step*i for i in range(1, 1-a))
    return gamma(num) / gamma(den)

def falling_factorial(x, a):
    """Product of a consecutive terms starting at x and decreasing by one.

    EXAMPLES::

        sage: falling_factorial(-3, 4)
        360
    """
    return _step_factorial(x, a, -1)

def rising_factorial(x, a):
    """Product of a consecutive terms starting at x and increasing by one.

    EXAMPLES::

        sage: rising_factorial(3, 4)
        360
    """
    return _step_factorial(x, a, 1)

def multinomial(*ks):
    """Multinomial coefficient for a list of counts or separate arguments.

    EXAMPLES::

        sage: multinomial([2, 1, 3]), multinomial(2, 1, 3)
        (60, 60)
    """
    if len(ks) == 1:
        try:
            ks = iter(ks[0])
        except TypeError:
            pass
    elif not ks:
        raise IndexError("tuple index out of range")
    total, value = 0, Integer(1)
    for k in ks:
        if isinstance(k, int) and k < 0:
            return Integer(0)
        if _symbolic(k) and isinstance(total, int):
            total, k = k, total
        total += k
        if _symbolic(total) and isinstance(k, int):
            # The empty product must also support symbolic substitution.
            value *= prod(total-i for i in range(k)) / factorial(k) if k else SR(1)
        else:
            value *= binomial(total, k)
    return value

def _is_matrix(m):
    return hasattr(m, "nrows") and hasattr(m, "ncols") and hasattr(m, "base_ring")


class QuadraticForm:
    """A quadratic form with upper triangular coefficients in row order.

    EXAMPLES::

        sage: q = QuadraticForm(ZZ, 2, [3, -1, 2])
        sage: q([2, -1]), q.is_positive_definite()
        (16, True)
    """

    def __init__(self, R, n=None, entries=None, unsafe_initialization=False,
                 number_of_automorphisms=None, determinant=None):
        """QuadraticForm(R, n, entries), or from the symmetric matrix M of
        2Q (the Hessian): QuadraticForm(M) or QuadraticForm(R, M), as Sage.
        Over ZZ the diagonal of M must be even.

        EXAMPLES::

            sage: M = matrix(ZZ, 2, [2, 1, 1, 2]); Q = QuadraticForm(M); Q
            Quadratic form in 2 variables over Integer Ring with coefficients: 
            [ 1 1 ]
            [ * 1 ]
            sage: Q([1, 1]), QuadraticForm(ZZ, M)([1, 2]), Q == QuadraticForm(ZZ, 2, [1, 1, 1])
            (3, 7, True)
            sage: QuadraticForm(matrix(ZZ, 2, [1, 1, 1, 2]))
            Traceback (most recent call last):
            ...
            TypeError: the matrix is not a symmetric with even diagonal
        """
        M = None
        if n is None and entries is None and _is_matrix(R):
            M, R = R, R.base_ring()
        elif entries is None and _is_matrix(n):
            M = n
        if M is not None:
            k = M.nrows()
            rows = [[R(M[i, j]) for j in range(M.ncols())] for i in range(k)]
            if M.ncols() != k or any(rows[i][j] != rows[j][i] for i in range(k) for j in range(i)):
                raise TypeError("the matrix is not a symmetric with even diagonal")
            if R is ZZ and any(rows[i][i] % 2 for i in range(k)):
                raise TypeError("the matrix is not a symmetric with even diagonal")
            n = k
            entries = [rows[i][i] / R(2) if i == j else rows[i][j] for i in range(k) for j in range(i, k)]
            if R is ZZ:
                entries = [ZZ(e) for e in entries]
        n = ZZ(n)
        if n < 0:
            raise ValueError("the size must be a nonnegative integer")
        size = n*(n+1)//2
        if entries is None:
            entries = [0]*size
        if not isinstance(entries, (list, tuple)) or len(entries) != size:
            raise TypeError("the entries must be a list of size n(n+1)/2")
        self._ring, self._n = R, n
        pairs = ((i, j) for i in range(n) for j in range(i, n))
        self._coeffs = dict(zip(pairs, map(R, entries)))

    def __repr__(self):
        rows = ["[ " + " ".join(str(self._coeffs.get((i, j), "*")) for j in range(self._n)) + " ]"
                for i in range(self._n)]
        return "Quadratic form in %s variables over %s with coefficients: \n%s" % (
            self._n, self._ring, "\n".join(rows))

    def matrix(self):
        """The symmetric Hessian, with doubled diagonal entries.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [3, -1, 2]).matrix()
            [ 6 -1]
            [-1  4]
        """
        n = self._n
        entries = [self._coeffs[min(i, j), max(i, j)] * (2 if i == j else 1)
                   for i in range(n) for j in range(n)]
        return matrix(self._ring, n, n, entries)

    def Gram_matrix(self):
        """The Gram matrix, half the Hessian: over ZZ only when it is integral.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [1, 2, 3]).Gram_matrix()
            [1 1]
            [1 3]
            sage: QuadraticForm(ZZ, 2, [1, 1, 1]).Gram_matrix()
            Traceback (most recent call last):
            ...
            TypeError: this form does not have an integral Gram matrix
        """
        H = self.matrix()
        n = self._n
        if self._ring is ZZ:
            if any(H[i, j] % 2 for i in range(n) for j in range(n)):
                raise TypeError("this form does not have an integral Gram matrix")
            return matrix(ZZ, n, n, [ZZ(H[i, j]) // 2 for i in range(n) for j in range(n)])
        return matrix(self._ring, n, n, [H[i, j] / self._ring(2) for i in range(n) for j in range(n)])

    def is_positive_definite(self):
        """Test positivity by Sylvester's criterion on the leading principal minors.

        EXAMPLES::

            sage: QuadraticForm(ZZ, 2, [1, 2, 1]).is_positive_definite()
            False
        """
        if self._ring.characteristic():
            raise NotImplementedError("positivity requires an ordered base ring")
        H = self.matrix()
        return all(H[:i, :i].determinant() > 0 for i in range(1, self._n+1))

    def __eq__(self, other):
        return (isinstance(other, QuadraticForm) and self._ring == other._ring
                and self._coeffs == other._coeffs)

    def __hash__(self):
        return hash(tuple(self._coeffs.values()))

    def det(self):
        """Determinant of the symmetric matrix of the form."""
        return self.matrix().determinant()

    determinant = det

    def __call__(self, v):
        if hasattr(v, "ncols"):
            if v.nrows() != self._n:
                raise TypeError("the matrix must have one row per variable")
            # Polarization avoids dividing the transformed Hessian by two
            # and also works in characteristic two.
            cols = [[self._ring(v[i, j]) for i in range(self._n)] for j in range(v.ncols())]
            diag = [self(col) for col in cols]
            entries = []
            for i, a in enumerate(cols):
                entries.append(diag[i])
                for j in range(i+1, len(cols)):
                    entries.append(self([u+w for u, w in zip(a, cols[j])]) - diag[i] - diag[j])
            return QuadraticForm(self._ring, len(cols), entries)
        if len(v) != self._n:
            raise TypeError("your vector needs to have length %s" % self._n)
        if hasattr(self._ring, "has_coerce_map_from"):
            for a in v:
                if not self._ring.has_coerce_map_from(parent(a)):
                    raise TypeError("no canonical coercion from %s to %s" % (parent(a), self._ring))
        v = [self._ring(a) for a in v]
        return sum(c*v[i]*v[j] for (i, j), c in self._coeffs.items())


# ------------------------------------------------------------------ residues
# gcd, lcm, xgcd, valuation and the functions of an integer's factorization
# at an element of GF(q) or Z/nZ.  Such an element belongs to its own ring: a
# nonzero one of a field is a unit, and one of Z/nZ generates the ideal of
# gcd(lift, n).  It is never the integer that represents it (gcd(10,
# Mod(10, 49)) was 10, lcm(GF(7)(3), 11) was 33).

def _residue_meet(a, b):
    """(R, a, b) with a and b in the ring R where their parents meet, R None
    when Sage has no common parent."""
    from _sage_ffmat import _mod_ring, _scalar_parent, _vector_pushout
    A, B = _scalar_parent(a), _scalar_parent(b)
    sr = _sa.SR
    if A is sr or B is sr:
        raise TypeError("positive characteristic not allowed in symbolic computations")
    polys = [isinstance(x, _Polynomial) or type(x).__name__ == "Polynomial_ff" for x in (a, b)]
    if A is None or B is None:
        return None, a, b
    try:
        R = _vector_pushout(A.base_ring() if polys[0] else A, B.base_ring() if polys[1] else B)
    except NotImplementedError:
        R = None
    if R is None or not _mod_ring(R):
        return None, a, b
    if polys[0] and polys[1] and A.variable_name() != B.variable_name():
        return None, a, b
    if any(polys):
        R = _sa.PolynomialRing(R, (A if polys[0] else B).variable_name())
    return R, R(a), R(b)


def _no_common_parent(a, b):
    from _sage_ffmat import _scalar_parent
    A, B = [_scalar_parent(x) or type(x) for x in (a, b)]
    return TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (A, B))


def residue_universe(args):
    """The elements of a list with residues among them in their common ring,
    as in Sage's sequences.

    EXAMPLES::

        sage: lcm([Mod(5, 6), 1/2])
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Ring of integers modulo 6' and 'Rational Field'
    """
    r = next(x for x in args if type(x).__name__ in _RESIDUES)
    for a in args:
        R, _, a1 = _residue_meet(r, a)
        if R is None:
            raise _no_common_parent(r, a)
        r = a1
    R = _sa.parent(r)
    return tuple(R(a) for a in args)


def residue_gcd(a, b):
    """gcd(a, b) when a or b is an element of GF(q) or Z/nZ: in the ring
    where the two meet, the generator dividing n of the ideal (a, b) (1 in a
    field, 0 for two zeros).

    EXAMPLES::

        sage: gcd(10, Mod(10, 49)), gcd(GF(7)(3), 12), gcd(GF(7)(0), 0)
        (1, 1, 0)
        sage: gcd(Mod(8, 12), Mod(2, 12)), gcd(Mod(8, 12), 0), gcd(Mod(8, 12), 0).parent()
        (2, 4, Ring of integers modulo 12)
        sage: gcd(GF(7)(3), 1/2)
        Traceback (most recent call last):
        ...
        TypeError: no common canonical parent for objects with parents: 'Finite Field of size 7' and 'Rational Field'
    """
    R, x, y = _residue_meet(a, b)
    if R is None:
        raise _no_common_parent(a, b)
    if hasattr(x, "gcd"):
        return x.gcd(y)
    if R.is_field():
        return R(1 if x or y else 0)
    return R(_math.gcd(x.lift(), y.lift(), R._n))


def residue_lcm(a, b):
    """lcm(a, b) when a or b is an element of GF(q) or Z/nZ: 1, or 0 when
    either is 0, in a field; in Z/nZ that of the representatives, an integer,
    as in Sage.

    EXAMPLES::

        sage: lcm(GF(7)(3), 11), lcm(GF(7)(3), 11).parent(), lcm(GF(7)(3), 7)
        (1, Finite Field of size 7, 0)
        sage: lcm(Mod(8, 12), Mod(9, 12)), lcm(Mod(8, 12), Mod(9, 12)).parent()
        (72, Integer Ring)
        sage: lcm(1/2, GF(7)(3))
        Traceback (most recent call last):
        ...
        TypeError: unable to find lcm of 1/2 and 3
    """
    ZZ = _sa.ZZ
    try:
        # (Z/nZ's own elements have no lcm in Sage, which then takes the
        # integers that represent the two)
        R, x, y = (None, a, b) if _in_z_mod_n(a) else _residue_meet(a, b)
    except TypeError:
        R = None
    if R is not None:
        if hasattr(x, "lcm"):
            return x.lcm(y)
        if R.is_field() and not _in_z_mod_n(x):
            return R(1 if x and y else 0)
        a, b = x, y
    try:
        if _Fraction in (type(a), type(b)):
            raise TypeError
        x, y = ZZ(a), ZZ(b)
    except TypeError:
        raise TypeError("unable to find lcm of %s and %s" % (a, repr(b) if isinstance(b, str) else b)) from None
    return Integer(_math.lcm(x, y))


def residue_xgcd(a, b):
    """xgcd(a, b) when a or b is an element of GF(q): (1, 1/a, 0), (1, 0,
    1/b) for a = 0, or zeros, in the field where the two meet.

    EXAMPLES::

        sage: xgcd(GF(7)(3), 12), xgcd(7, GF(7)(3)), xgcd(GF(7)(0), 0)
        ((1, 5, 0), (1, 0, 5), (0, 0, 0))
    """
    R, x, y = _residue_meet(a, b)
    if R is None:
        raise _no_common_parent(a, b)
    if hasattr(x, "xgcd"):
        return x.xgcd(y)
    if not R.is_field():
        raise AttributeError("%r object has no attribute 'xgcd'" % type(x).__name__)
    if x:
        return R(1), 1 / x, R(0)
    return (R(1), R(0), 1 / y) if y else (R(0), R(0), R(0))


def residue_valuation(n, p):
    """valuation(n, p) for n in GF(q) or Z/nZ: the largest k with n in the
    ideal of p^k (+Infinity when n is in all of them), as Sage's wherever
    that answers.  A unit p has no valuation.

    EXAMPLES::

        sage: valuation(Mod(2, 12), 2), valuation(Mod(8, 12), 4), valuation(Mod(5, 6), 2)
        (1, +Infinity, 0)
        sage: valuation(GF(7)(3), 3)
        Traceback (most recent call last):
        ...
        ValueError: Valuation with respect to a unit is not defined.
    """
    if _real_kind(p):
        # (Sage converts both into ZZ)
        return valuation(_sa.ZZ(n), p)
    R = n.parent()
    if type(n).__name__ == "FiniteFieldElement":
        # (the integer that an element of the prime field stands for; a generator is Sage's TypeError)
        n, p = _prime_field_integer(n), _prime_field_integer(p)
        return valuation(n, p) if n else _sa.oo
    if type(p).__name__ in _RESIDUES and p.parent() != R:
        # (an element of another ring is known modulo the common one: the ideal it generates there, that of
        # its gcd with both moduli, whichever representative is taken: 4 mod 6 is 2 at 2 mod 12)
        p = _math.gcd(_prime_field_integer(p), int(p.parent().characteristic()), R._n)
    if type(p).__name__ not in _RESIDUES:
        p = _sa.ZZ(p)
    p = R(p)
    if p.is_unit():
        raise ValueError("Valuation with respect to a unit is not defined.")
    if not n:
        return _sa.oo
    if not p:
        return 0
    # (only Z/nZ is left: n is in the ideal of q when gcd(q, N) divides it)
    N, n, p = R._n, n.lift(), p.lift()
    k, g = 0, _math.gcd(p, N)
    while n % g == 0:
        k, last, g = k + 1, g, _math.gcd(g * p, N)
        if g == last:
            return _sa.oo
    return k


_RESIDUES = ("IntegerMod", "IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "FiniteFieldElement")


def _prime_field_integer(x):
    """The integer that represents x, an element of the prime field of its field or of Z/nZ, or an integer."""
    if type(x).__name__ != "FiniteFieldElement":
        return x.lift() if type(x).__name__ in _RESIDUES else _sa.ZZ(x)
    import _sage_ff
    v = _sage_ff._ffsub().prime_value(x)
    if v is None:
        raise TypeError("unable to coerce %s to an integer" % (x,))
    return _sa.ZZ(v)


def _in_z_mod_n(x):
    # (GF(7)'s elements are a field's; Mod(3, 7) is one of Z/7Z, whose lcm Sage takes of the integers)
    return type(x).__name__ in _RESIDUES[:4] and not x.parent()._is_gf


def residue_factor(n):
    """factor(n) for n in GF(q) or Z/nZ: a unit of a field, no prime.

    EXAMPLES::

        sage: factor(GF(7)(3)), list(factor(GF(7)(3))), prime_divisors(GF(7)(3)), moebius(GF(7)(3))
        (3, [], [], 1)
        sage: prime_divisors(Mod(10, 49))
        Traceback (most recent call last):
        ...
        TypeError: unable to factor 10
    """
    if type(n).__name__ != "FiniteFieldElement" and not n.parent()._is_gf:
        # (an element of Zmod(7) isn't factored, one of GF(7) is a unit)
        raise TypeError("unable to factor %s" % n)
    if not n:
        raise ArithmeticError("factorization of 0 is not defined")
    return _sa.Factorization([], n)


def _power_mod(a, k, m):
    # (not three integers)
    if isinstance(a, int) and not isinstance(k, int):
        # (pow(3, 2.0, 7) was 9.0, the modulus dropped)
        k = __import__("_sage_ff")._exponent(k)
    if _residue(a):
        # (a has a modulus already: the second one was ignored)
        # (the second one is the integer it stands for, as Sage: 3 for GF(7)(3) or 3.0)
        N, m = a.parent().characteristic(), abs(int(_sa.ZZ(m)))
        if not m:
            raise ZeroDivisionError("Modulus must be nonzero.")
        if N % m == 0 and type(a).__name__ != "FiniteFieldElement" or m == 1:
            R = __import__("_sage_ff").IntegerModRing(m)
            return R(0) if m == 1 else R(a ** k)
        raise ArithmeticError("reduction modulo %s not defined" % (m,))
    if (_real_kind(a) or _real_kind(m)) and all(_real_kind(x) or isinstance(x, (int, _Fraction)) for x in (a, m)):
        # (likewise, 2.0^2 modulo 3 was 4.0)
        # (from the exact values: 3.0^50 rounds, and its remainder modulo 7 was 0)
        k = __import__("_sage_ff")._exponent(k)
        if not m:
            raise ZeroDivisionError("float modulo by zero")
        if any(_real_kind(x) and x - x != 0 for x in (a, m)):
            raise ValueError("power_mod of a real number that is not finite")
        if k < 0:
            return power_mod(inverse_mod(a, m), -k, m)
        q, m1 = (_Fraction(_real_qq(x)) if _real_kind(x) else _Fraction(x) for x in (a, m))
        a = a if _real_kind(a) else m
        if q.denominator != 1 and k * max(q.numerator.bit_length(), q.denominator.bit_length()) > 1 << 24:
            raise NotImplementedError("power_mod of a non-integral real number with an exponent this large")
        n, d = q.numerator, (q.denominator ** k)
        # (r = q^k - m1 floor(q^k/m1), rounded once; over RR the quotient is the nearest integer, a tie
        # to even, as RR(4) % 5 is -1: so the power is taken modulo 2 m1 first)
        near = _real_kind(a) == "rr"
        m2 = 2 * m1 if near else m1
        r = _Fraction(pow(n, k, int(m2.numerator * d)) if m2.denominator == 1 else n ** k % (m2 * d), d)
        if near:
            r -= m1 * round(r / m1)
        return float(r) if type(a) is float else a.parent()(r)
    return pow(a, k, m)


def _inverse_mod(a, m):
    # (not two integers)
    if not isinstance(a, int) and (_residue(a) or type(a).__name__ in ("ComplexNumber", "ComplexDoubleElement", "ComplexNumberMP", "complex") or type(a).__name__.startswith("pAdic")):
        if not (isinstance(m, (int, str)) or type(m).__name__.startswith("IntegerMod") or _real_kind(m) or type(m) is _Fraction):
            return a ** -1  # (a field's or polynomial ring's unit ideal, as Sage)
        # (1/a was returned, whatever m)
        raise TypeError("inverse_mod of an element of %s modulo %s is not defined" % (parent(a), m))
    if _real_kind(a) == "rr":
        return inverse_mod(Integer(_integer_value(a)), m if isinstance(m, int) else Integer(_integer_value(m)))
    return pow(a, -1, m)


def _integer_value(n):
    """The integer equal to n (not an int), else TypeError."""
    from _sage_padic import _exact_number
    try:
        q = _exact_number(n)
    except TypeError:
        if isinstance(n, _Expr) or _poly_like(n) or type(n).__name__ in ("NumberFieldElement", "PolynomialInexact") or type(n).__name__.startswith("pAdic"):
            raise
        return int(ZZ(n))
    if q.denominator != 1 or type(n) is _Fraction:
        raise TypeError("unable to convert %r to an integer" % (n,))
    return q.numerator
