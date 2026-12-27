"""Exact linear forms in principal logarithms, loaded by the symbolic ring.

A. Baker, Linear forms in the logarithms of algebraic numbers I-III,
Mathematika 13-14 (1966-67), and Transcendental Number Theory
(1975), Thm 2.1: for Q-linearly independent determinations of logarithms
of nonzero algebraic numbers, those logarithms and 1 are linearly
independent over the algebraic numbers.

In particular a basis of the multiplicative group of the arguments
modulo torsion gives independent logs together with i*pi = log(-1):
clear denominators and exponentiate a putative relation. Each original
log differs from its integral combination by q*i*pi, q rational, since
the quotient is a root of unity and branch changes add 2*pi*i.

We can transpose this reduction. In a power basis of a common number
field write every *coefficient* in rational coordinates. By Baker, a
form vanishes iff its constant and each rational row of logs vanish:
expand in the independent logs above, then compare power coordinates.
Thus only the particular products specified by the rows are needed.
Clear denominators, multiply in the field (including units), and count
turns exactly. This avoids computing the whole ideal and unit relation
lattice or assuming GRH (engine/classgroup's nf/bnf documents the
assumptions of its class group certificate). No precision cutoff decides
equality. For exp(x) = 1 only the rational coordinate may retain turns.
"""

import re
from fractions import Fraction as Q
from math import gcd, isfinite, lcm
import _capacity
import _memguard
import _sage_qqbar as qb
from _sage_expr import Expression, I, pi, _call, _expr, _hash_form, _one


def _budget(need):
    # The same share as a working matrix in _sage_ffmat.
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        raise _memguard.memory_guard("A linear form in logarithms", need, allowance, "one number field computation")


def _degree(a):
    return 1 if a._gen is None else len(a._gen.g) - 1


def _height(a):
    # Include reduction by the defining polynomial, and a common
    # denominator for all coordinates of one factor.
    return (sum(abs(c.numerator).bit_length() + c.denominator.bit_length() for c in a._c)
            + (sum(abs(c).bit_length() for c in a._gen.g) if a._gen else 1))


def _power_budget(a, n):
    # Integer bits grow linearly in |n|. Allow for the reduced product,
    # convolution, interval operations and their temporaries.
    _budget(32 * _degree(a) ** 2 * (1 + abs(n) * _height(a)))


def _embedding(a, f, other=None):
    """Match known roots in the same set of disjoint QQbar disks."""
    def ball(digits):
        _budget(64 * digits * len(f) ** 2)
        return a._ball(digits)

    if other is not None:
        return qb._same_root(f, ball, other._ball)
    (root,), digits = qb._identify(f, ball)
    x, y, err = root
    # Separation certifies reality when y == 0. For a tiny nonzero
    # real root its isolating disk can still straddle zero.
    while not y and abs(x) <= err:
        digits *= 2
        x, _, err = ball(digits)
    return x, y


def _side(a):
    """Class of Arg a: negative, zero or positive (including +pi)."""
    if not a:
        raise ValueError("argument of zero")
    if a._gen is None:
        return 1 if a._q() < 0 else 0
    x, y, err = a._ball(40)
    if abs(y) > err:
        return 1 if y > 0 else -1
    if a._gen.real and abs(x) > err:
        return 1 if x < 0 else 0
    # In one field the characteristic polynomial is a power of ONE
    # irreducible polynomial. The isolated roots distinguish a real
    # value from one arbitrarily close to the cut.
    u, v = _embedding(a, a._minpoly_coeffs())
    return (1 if v > 0 else -1) if v else int(u < 0)


def _times(x, y):
    """(a,k) represents log(a) + 2*k*pi*i. Only like signs can wrap."""
    a, i = x
    b, j = y
    c = a * b
    s = _side(a)
    if s and s == _side(b):
        if s > 0 and _side(c) <= 0:
            i += 1
        elif s < 0 and _side(c) > 0:
            i -= 1
    return c, i + j


def _power(a, n):
    _power_budget(a, n)
    r = (qb.QQbar(1), 0)
    b = (a, 0)
    if n < 0:
        inv = 1 / a
        # Inverting on the negative real axis takes +pi to -pi.
        b = (inv, -_times(b, (inv, 0))[1])
        n = -n
    while n:
        if n & 1:
            r = _times(r, b)
        n >>= 1
        if n:
            b = _times(b, b)
    return r


def _compose(c, t):
    r = qb.QQbar(0)
    for x in reversed(c):
        r = r * t + x
    return r


def _extend(theta, a, n):
    """Adjoin t^n = a != 0. Return the old generator and the principal
    root in the new field, and k with new generator theta + k*t.

    In K[T]/(T^n-a) try powers of theta+k*T until they span. Only one k
    per pair of distinct embeddings can identify them. Exact linear solves
    recover theta and T. Enumerate the factors and embeddings, retaining
    the one extending the chosen theta with n Arg(t) in (-pi,pi].
    All subsequent QQbar operations share a generator.
    """
    from _sagebrush_lib import linalg
    d = _degree(theta)
    m = d * n
    # Dense rational matrices, including powers through m and elimination
    # temporaries. Charge coefficient growth before building the matrices.
    qb._check_degree(m, "a logarithm field")
    _budget(m*m * (8192 + 32*m*m*(_height(a) + _height(theta))))
    g = theta._gen.g if d > 1 else [0, 1]
    u = qb._companion(g)
    v = qb._mult_matrix(a._c, g)
    for k in range(1, m*(m-1)//2 + 2):
        mat = [[Q(0)] * m for _ in range(m)]
        # Columns in the basis theta^i T^j, i varying fastest. The
        # shift in T wraps via multiplication by a in the last block.
        for j in range(m):
            for i in range(d):
                mat[j - j%d + i][j] = u[i][j%d]
            if j+d < m:
                mat[j+d][j] = Q(k)
            else:
                for i in range(d):
                    mat[i][j] = k * v[i][j%d]
        powers = [[Q(1)] + [Q(0)] * (m-1)]
        for _ in range(m-1):
            powers.append([sum(x*y for x, y in zip(row, powers[-1])) for row in mat])
        try:
            sol = linalg.solve(list(zip(*powers)), [[int(i == d)] for i in range(m)])
            break
        except ZeroDivisionError:
            continue
    else:
        raise ArithmeticError("could not separate field embeddings")
    tc = [Q(row[0]) for row in sol]
    for f, _ in qb._factor(qb._primitive(qb._charpoly(mat))):
        roots, digits = qb._separated_roots(f)
        for z in roots:
            w = qb.QQbar(Q(-f[0], f[1])) if len(f) == 2 else qb.AlgebraicNumber(qb._Gen(f, z, digits), [0, 1])
            t = _compose(tc, w)
            old = w - k*t
            if d > 1 and not _embedding(old, g, theta):
                continue
            if _power(t, n)[1] == 0:
                return old, t, k
    raise ArithmeticError("could not isolate a principal root")


class _Field:
    """Evaluate exact SR algebraic subtrees in one power basis."""
    def __init__(self):
        self.theta = qb.QQbar(0)
        self.symbol = _expr(0)
        self.values = {}

    def root(self, key, a, n, symbol):
        if key not in self.values:
            if not a:
                return a
            old, t, k = _extend(self.theta, a, n)
            self.values = {s: _compose(v._c, old) for s, v in self.values.items()}
            self.theta = old + k*t
            self.symbol = self.symbol + k*symbol if self.theta._gen else _expr(0)
            self.values[key] = t
        return self.values[key]

    def conjugate(self, e):
        # Build an exact conjugate symbolically for abs. On the negative
        # axis conjugation changes the chosen argument from pi to -pi.
        tag, *args = e._op()
        if tag in ("rational", "fun:abs"):
            return e
        if tag == "complex":
            x, y = e._s[1:-1].split(";")
            return _expr(Q(x)) - I * _expr(Q(y))
        if tag in ("add", "mul"):
            values = [self.conjugate(Expression(s)) for s in args]
            r = values[0]
            for t in values[1:]:
                r = r + t if tag == "add" else r * t
            return r
        if tag == "pow" and args[0] == "ce":
            return 1 / e
        if tag == "pow" and args[1].startswith("n"):
            a = self.values[args[0]]
            q = Q(args[1][1:-1])
            v = self.conjugate(Expression(args[0])) ** _expr(q)
            if a and _side(a) == _side(1/a) == 1:
                v *= _expr(-1) ** _expr(-2*q)
            return v
        raise ValueError("outside algebraic expressions")

    def read(self, e):
        s = e._s
        if s in self.values:
            return self.values[s]
        tag, *args = e._op()
        if tag == "rational":
            r = qb.QQbar(e)
        elif tag == "complex":
            x, y = s[1:-1].split(";")
            r = self.root(I._s, qb.QQbar(-1), 2, I) * Q(y) + Q(x)
        elif tag in ("add", "mul"):
            for t in args:
                self.read(Expression(t))
            r = self.values[args[0]]
            for t in args[1:]:
                r = r + self.values[t] if tag == "add" else r * self.values[t]
        elif tag == "fun:abs":
            base = Expression(args[0])
            a = self.read(base)
            if not a or not _side(a):
                r = a
            elif _side(a) == _side(1/a) == 1:
                r = -a
            else:
                b = self.read(self.conjugate(base))
                r = self.root(s, self.values[args[0]] * b, 2, e)
        elif tag == "pow" and args[0] == "ce":
            # A rational multiple of i*pi in an algebraic argument.
            form = _linear(Expression(args[1]))
            if list(form) != ["pi"] or not form["pi"]._s.startswith("n"):
                raise ValueError("nonalgebraic exponential")
            q = Q(form["pi"]._s[1:-1])
            r = self.read(_expr(-1) ** _expr(q))
        elif tag == "pow" and args[1].startswith("n"):
            q = Q(args[1][1:-1])
            base = Expression(args[0])
            r = self.read(base)
            if q.denominator > 1:
                root = base ** _expr(Q(1, q.denominator))
                r = self.root(root._s, r, q.denominator, root)
            _power_budget(r, q.numerator)
            r = r ** q.numerator
        else:
            raise ValueError("outside algebraic expressions")
        self.values[s] = r
        return r

    def sr(self, a):
        r = _expr(0)
        for x in reversed(a._c):
            r = r * self.symbol + _expr(x)
        return r


def _torsion(a):
    """Arg(a)/pi for a root of unity, else None. If phi(h)=d then
    h <= 2*d^2: in phi(h)^2/h each odd prime-power factor is >= 1
    and the factor at 2 is >= 1/2. Test divisibility by the minimal
    polynomial exactly, then h*log(a) = 2*k*pi*i by counted turns.
    There is no rounding of an angle to a nearby rational.
    """
    if a._gen is None:
        return int(a._q() < 0) if abs(a._q()) == 1 else None
    f = a._minpoly_coeffs()
    if f[-1] != 1 or f[0] != 1:
        return None
    d = len(f) - 1
    p = [Q(1)]
    for h in range(1, 2*d*d + 1):
        p = qb._pmod([0] + p, f)
        if p == [1]:
            return Q(2 * _power(a, h)[1], h)
    return None


def _rational(terms):
    """Factor positive rationals into pairwise coprime integer bases.
    Small primes first. Recursively split remaining factors by gcd:
    even an enormous unfactored cofactor is safe once coprime to every
    other base. A prime dividing just that base proves independence.
    """
    from sage_all import _SMALL
    todo = []
    for a, c in terms:
        todo.extend([(a.numerator, c), (a.denominator, -c)])
    bases = {}
    while todo:
        n, c = todo.pop()
        for p in _SMALL:
            if n == 1:
                break
            e = 0
            if p == 2:
                e = (n & -n).bit_length() - 1
                n >>= e
            while n % p == 0:
                n //= p
                e += 1
            if e:
                bases[p] = bases.get(p, 0) + e*c
        if n == 1:
            continue
        for b in bases:
            g = gcd(b, n)
            if g > 1:
                v = bases.pop(b)
                todo.extend([(g, v+c), (n//g, c), (b//g, v)])
                break
        else:
            bases[n] = c
    return [(qb.QQbar(n), c) for n, c in sorted(bases.items()) if c]


def _reduce(terms, angle, theta):
    """Return angle and remaining log terms. In a nonrational row,
    reduce the primitive integer vector to a single principal log.
    A nontorsion product proves that row nonzero for *any* angle.
    """
    if all(a._gen is None for a, c in terms):
        for a, c in terms:
            if a._q() < 0:
                angle += c
        return angle, _rational([(abs(a._q()), c) for a, c in terms])
    logs, rationals = [], []
    basis = qb.QQbar(1)
    for j in range(_degree(theta)):
        row = [(a, c._c[j]) for a, c in terms if j < len(c._c) and c._c[j]]
        if row:
            den = lcm(*(q.denominator for _, q in row))
            integers = [int(q * den) for _, q in row]
            scale = gcd(*integers)
            powers = [(a, n//scale) for (a, _), n in zip(row, integers)]
            _budget(32 * max(_degree(a) for a, _ in powers)**2 * sum(abs(n)*_height(a) for a, n in powers))
            product = (qb.QQbar(1), 0)
            for a, n in powers:
                product = _times(product, _power(a, n))
            a, turns = product
            c = Q(scale, den) * basis
            angle += 2*turns*c
            q = _torsion(a)
            if q is not None:
                angle += q*c
            elif a._gen is None:
                # Products such as sqrt(2)*sqrt(8) can land back in Q.
                if a._q() < 0:
                    angle += c
                rationals.append((abs(a._q()), c))
            else:
                logs.append((a, c))
        basis *= theta
    return angle, logs + _rational(rationals)


def _linear(e):
    """Map log arguments to SR coefficients. None denotes 1, 'pi'
    denotes i*pi. Reject nonlinear products before field construction.
    """
    if e._s == pi._s:
        return {"pi": -I}
    if e._s.startswith("P{ce}") or ("F3:log" not in e._s and "cp" not in e._s):
        return {None: e}
    tag, *args = e._op()
    if tag == "fun:log" and len(args) == 1:
        return {args[0]: _expr(1)}
    if tag == "add":
        out = {}
        for t in args:
            for s, c in _linear(Expression(t)).items():
                out[s] = out.get(s, 0) + c
        return out
    if tag == "mul":
        out, factor = None, _expr(1)
        for t in args:
            r = _linear(Expression(t))
            if list(r) == [None]:
                factor *= r[None]
            elif out is None:
                out = r
            else:
                raise ValueError("nonlinear logarithms")
        if out is None:
            return {None: factor}
        return {s: c * factor for s, c in out.items()}
    raise ValueError("outside linear forms")


# The grid is only a hash invariant. Expression._compatible_keys still
# requires a proof for the difference, two decided keys and their actual
# hashes to agree. A collision proves nothing and a one-sided precision
# fallback can only leave equality to the ordinary symbolic ring.
_GRID = 1 << 24
_LOG_HASH = hash(b"undecided log cell")


def _real_hash(e):
    # A tiny imaginary coordinate can underflow in the double engine.
    if "z" in e._s:
        return None
    bounds = _call("enclose", e._s)
    if bounds:
        a, b = bounds
        try:
            lo, hi = round(float(a) * _GRID), round(float(b) * _GRID)
        except OverflowError:
            return None
        if lo == hi:
            return hash((lo, 0))


# Recognize one log of an integer > 1, optionally translated by a
# positive integer or an integer multiple of a square root. Baker already
# excludes an algebraic result, without constructing a number field.
_INT = r"n[1-9][0-9]*/1;"
_ROOT = r"P\{" + _INT + r"\}\{n1/2;\}"
_SHIFT = _INT + "|" + _ROOT + r"|M2\{" + _INT + r"\}\{" + _ROOT + r"\}"
_LOG = r"F3:log1\{n([2-9]|[1-9][0-9]+)/1;\}"
_SINGLE = re.compile(r"A2\{(?:" + _SHIFT + r")\}\{" + _LOG + r"\}|" + _LOG)
_RATIO = re.compile(r"M2\{P\{" + _LOG + r"\}\{n-1/1;\}\}\{" + _LOG + r"\}")


def _scalar_key(value):
    # Keep the certificate's value as well as its hash. Subtracting two
    # certified quotients can otherwise leave the linear fragment.
    if isinstance(value, qb.AlgebraicNumber) and value._is_rational():
        value = value._q()
    from _sage_poly import hash_key
    return hash(hash_key(value)), value


def _complex_value(v):
    # Preserve both binary coordinates, even when the imaginary part
    # is too small to affect the norm. Converting through complex()
    # would round multiprecision coordinates to doubles.
    if type(v).__name__ == "ComplexNumberMP":
        re, im = v.real(), v.imag()
        if re._special or im._special:
            return None
        # The exponent can be far wider than the mantissa. Charge the
        # expanded dyadics and temporaries before shifting either part.
        bits = sum(abs(x._e) + x._m.bit_length() for x in (re, im))
        _budget(4 * bits)

        def dyadic(x):
            return Q(x._m << x._e) if x._e >= 0 else Q(x._m, 1 << -x._e)

        return qb._gaussian(dyadic(re), dyadic(im)) if im else dyadic(re)
    z = complex(v)
    if isfinite(z.real) and isfinite(z.imag):
        return qb._gaussian(z.real, z.imag) if z.imag else Q(z.real)


def _simple_hash(e):
    s = e._s
    if _SINGLE.fullmatch(s):
        return _real_hash(e)
    m = _RATIO.fullmatch(s)
    if m:
        b, a = map(int, m.groups())
        # A rational ratio requires identical prime support. For
        # powers of two the valuations give the exact scalar directly.
        if b.bit_count() == 1:
            if a.bit_count() == 1:
                return _scalar_key(Q(a.bit_length() - 1, b.bit_length() - 1))
        elif gcd(a, b) != 1:
            return None
        return _real_hash(e)


def _log_ball(a, C, digits, eps):
    x, y, r = a._ball(digits)
    if x <= 0 and r and abs(y) <= r:
        # Do not cross the principal cut. A certified negative real
        # argument can be projected onto the axis (argument +pi).
        if _side(a) != 1 or _side(1/a) != 1:
            raise ArithmeticError
        y = Q(0)
    z = C(x, y)
    u, v = z._re._q(), z._im._q()
    r += abs(x-u) + abs(y-v)
    lower = max(abs(u), abs(v)) - r
    if lower <= 0:
        raise ArithmeticError
    w = z.log()
    x, y = w._re._q(), w._im._q()
    # Integrate 1/z along the segment, then allow for rounding each
    # component of the logarithm of the dyadic centre.
    return x, y, r/lower + eps*(1 + abs(x) + abs(y))


def _form_ball(form, bits):
    from _sage_real import ComplexField
    const, angle, logs = form
    digits = bits//3 + 10
    C = ComplexField(bits)
    eps = Q(2, 1 << bits)
    x, y, r = const._ball(digits)
    if angle:
        u, v, t = qb._mul_ball(angle._ball(digits), (0, C._R.pi()._q(), 4*eps))
        x, y, r = x+u, y+v, r+t
    for a, c in logs:
        u, v, t = qb._mul_ball(c._ball(digits), _log_ball(a, C, digits, eps))
        x, y, r = x+u, y+v, r+t
    return x, y, r


def _value_hash(e, form, divisor=None, period=False):
    # Start with the engine's outward-rounded real enclosure. For
    # complex values and ambiguous cells refine the reduced form in
    # exact rational disks. Zero lies at the centre of its cell.
    h = _real_hash(e)
    if h is not None:
        return h
    # Spend at most eight times the grid precision on a hash. This
    # limit only controls hashing. Charge the disks and temporaries
    # before each refinement, including coefficient and root sizes.
    def weight_of(f):
        c, t, logs = f
        return sum(_height(a) + _degree(a)**2 for pair in [(c, t)] + logs for a in pair)

    weight = weight_of(form) + (weight_of(divisor) if divisor else 0)
    for bits in (48, 96, 192):
        try:
            _budget(64 * bits * weight)
            x, y, r = _form_ball(form, bits)
            if divisor:
                u, v, t = _form_ball(divisor, bits)
                lower = max(abs(u), abs(v))
                if lower <= t:
                    continue
                # |1/z - 1/w| <= |z-w| / (|z| |w|)
                d = u*u + v*v
                inv = u/d, -v/d, t/(lower*(lower-t))
                x, y, r = qb._mul_ball((x, y, r), inv)
            if period:
                # Hash an exponential by its exponent, imaginary part
                # in turns modulo one. Bound the error of 1/(2*pi)
                # by the error of pi itself (both pi values exceed 3).
                from _sage_real import RealField
                r += abs(y) * Q(8, 1 << bits)
                y /= 2 * RealField(bits).pi()._q()
            lo = round((x-r)*_GRID), round((y-r)*_GRID)
            hi = round((x+r)*_GRID), round((y+r)*_GRID)
            if lo == hi:
                return hash((lo[0], lo[1] % _GRID)) if period else hash(lo)
        except ArithmeticError:
            continue
        except (MemoryError, NotImplementedError, ValueError):
            break
    return _LOG_HASH


def _normal(e, period=False, mode="zero"):
    coeff = _linear(e)
    # No compositum of the argument and coefficient fields is needed.
    field, arguments = _Field(), _Field()
    for arg, c in coeff.items():
        if arg not in (None, "pi"):
            arguments.read(Expression(arg))
        field.read(c)
    zero = qb.QQbar(0)
    const = field.read(coeff[None]) if None in coeff else zero
    angle = field.read(coeff["pi"]) if "pi" in coeff else zero
    terms = [(arguments.values[s], field.read(c)) for s, c in coeff.items() if s not in (None, "pi")]
    if any(not a for a, _ in terms):
        raise ValueError("logarithm of zero")
    angle, logs = _reduce(terms, angle, field.theta)
    if period and angle._is_rational() and (angle._q()/2).denominator == 1:
        angle = zero
    if mode == "zero":
        return not (const or angle or logs)
    form = const, angle, logs
    if mode == "hash":
        if period:
            if not (angle or logs):
                if not const:
                    return _scalar_key(1)
                if const == 1:
                    return hash(b"ce")
            return _value_hash(e, form, period=True)
        return _value_hash(e, form) if angle or logs else _scalar_key(const)
    if mode == "ratio":
        # Expose rational powers on either side, e.g. log(sqrt(2))
        # against log(2). Count turns even for a negative or complex root.
        rest, rationals = [], []
        for a, c in logs:
            if a._gen is not None:
                f = a._minpoly_coeffs()
                if any(f[1:-1]):
                    rest.append((a, c))
                    continue
                d = len(f) - 1
                a, turns = _power(a, d)
                c = c / d
                angle += 2*turns*c
            if a._q() < 0:
                angle += c
            rationals.append((abs(a._q()), c))
        logs = rest + _rational(rationals)
    r = field.sr(const) + field.sr(angle)*I*pi
    for a, c in logs:
        r += field.sr(c) * _one("fun", "log", arguments.sr(a)._s)
    return (r, form) if mode == "ratio" else r


def _scalar(a, b):
    if a.is_trivial_zero():
        return _expr(0)
    # A common coordinate suggests a scalar even when SR cannot cancel
    # a sum such as 2*log(2) + 2*log(3). The two reductions need not have
    # used the same basis, so certify the candidate before using its hash.
    n, d = _linear(a), _linear(b)
    for key in d:
        if key in n:
            scalar = n[key] / d[key]
            if _normal(a - scalar*b):
                return scalar
            break


def _ratio_hash(e, num, den):
    b, bottom = _normal(den, mode="ratio")
    try:
        a, top = _normal(num, mode="ratio")
    except ValueError:
        # A product of two logs is not linear. Cancel one factor only
        # after proving it is an algebraic multiple of the nonzero
        # denominator. The remaining product must itself be linear.
        if num._op()[0] != "mul":
            raise
        factors = num.operands()
        for i, factor in enumerate(factors):
            if "F3:log" in factor._s or "cp" in factor._s:
                scalar = _scalar(_normal(factor, mode="ratio")[0], b)
                if scalar is not None and not scalar.is_trivial_zero():
                    r = scalar
                    for j, other in enumerate(factors):
                        if i != j:
                            r *= other
                    key = _normal(r, mode="hash")
                    return key if isinstance(key, tuple) else (key, r)
        raise
    scalar = _scalar(a, b)
    if scalar is not None:
        return _scalar_key(_Field().read(scalar))
    return _value_hash(e, top, bottom)


def _exponent(e):
    if e._s.startswith("P{ce}"):
        return Expression(e._op()[2])
    if e._s == "ce":
        return _expr(1)
    if e._s == "n1/1;":
        return _expr(0)
    return None


def _exp_argument(e):
    """Reduce log ratios in an exponent before testing its period."""
    if "}{n-1/1;}" not in e._s:
        return e
    result = _expr(0)
    for part in e.operands() if e._op()[0] == "add" else [e]:
        num, den = part.numerator_denominator(normalize=False)
        if "F3:log" not in den._s and "cp" not in den._s:
            result += part
            continue
        if _normal(den):
            raise ValueError("zero denominator")
        value = _expr(1)
        for factor in num.operands() if num._op()[0] == "mul" else [num]:
            value *= _normal(factor, mode="sr")
        result += value / _normal(den, mode="sr")
    return result


def _decide(e, hashing=False):
    if hashing and "F3:log" in e._s:
        h = _simple_hash(e)
        if h is not None:
            return h
    if hashing and e._s.startswith("z"):
        return _scalar_key(qb.QQbar(e))
    if "F3:log" not in e._s and "cp" not in e._s and "P{ce}" not in e._s:
        # Pure algebraic remainder. Estimate the tower before adjoining
        # any roots, as in the symbolic ring's exact sign test.
        from _sage_expr_more import _exact_degree_bound
        d = _exact_degree_bound(e)
        if d is None:
            raise ValueError("outside algebraic expressions")
        _budget(d*d * (8192 + 32*d*d))
        value = _Field().read(e)
        return _scalar_key(value) if hashing else not value
    # exp(u) - exp(v), including exp(u) - 1 in either order.
    if "P{ce}" in e._s:
        tag, *args = e._op()
        if tag == "add" and len(args) == 2:
            for a, b in (args, args[::-1]):
                u, v = _exponent(Expression(a)), _exponent(-Expression(b))
                if u is not None and v is not None:
                    z = _normal(_exp_argument(u - v), period=True)
                    if not hashing or z:
                        return _scalar_key(0) if hashing else z
                    # Only equality to zero is decided for a difference
                    # of exponentials. Use its real enclosure if available.
                    h = _real_hash(e)
                    return h if h is not None else hash(_hash_form(e._s))
        u = _exponent(e)
        if u is not None:
            u = _exp_argument(u)
            if hashing:
                return _normal(u, period=True, mode="hash")
            _normal(u, period=True)
            return False
    # A common linear denominator. Verify each denominator before
    # clearing it, including zeros hidden by a logarithmic relation.
    if "P{" in e._s and "}{n-1/1;}" in e._s:
        parts = e.operands() if e._op()[0] == "add" else [e]
        for part in parts:
            den = part.denominator(normalize=False)
            if "F3:log" not in den._s and "cp" not in den._s:
                continue
            if _normal(den):
                raise ValueError("zero denominator")
            num = _expr(0)
            for p in parts:
                d = p.denominator(normalize=False)
                if d._s != den._s and ("F3:log" in d._s or "cp" in d._s):
                    # Clear distinct denominators only when their ratio
                    # is proved algebraic. Cross multiplication alone
                    # would produce a nonlinear form.
                    if _normal(d):
                        raise ValueError("zero denominator")
                    scale = _scalar(_normal(den, mode="ratio")[0], _normal(d, mode="ratio")[0])
                    if scale is None:
                        raise ValueError("unrelated denominators")
                    num += p.numerator(normalize=False) * scale
                else:
                    num += p * den
            return _ratio_hash(e, num, den) if hashing else _normal(num)
    return _normal(e, mode="hash" if hashing else "zero")


def decide(e, hashing=False):
    """None delegates unsupported syntax or resource refusals to SR."""
    try:
        return _decide(e, hashing)
    except (ValueError, TypeError, ArithmeticError, NotImplementedError, MemoryError, RecursionError):
        return None


def _positive(e):
    """Whether e is certified real and positive."""
    if e.variables():
        return False
    s = _call("const_sign", e._s)[0]
    return s != "" and int(s) > 0


def _real(e):
    return not e.variables() and _call("const_sign", e._s)[0] != ""


def _log_parts(e):
    """log(e) as (terms, turns): log(e) is the sum of c*log(a) over the pairs
    (a, c), a > 0 rational and c real, plus turns*I*pi.  None when e is not a
    product of rationals and real powers of positive numbers."""
    tag, *args = e._op()
    if tag == "rational":
        q = Q(e._s[1:-1])
        return ([(abs(q), _expr(1))], int(q < 0)) if q else None
    if tag == "mul":
        terms, turns = [], 0
        for t in args:
            t = Expression(t)
            r = _log_parts(t)
            # (one negative factor among positive ones turns by pi)
            if r is None or r[1] and turns or not r[1] and not _positive(t):
                return None
            terms, turns = terms + r[0], turns + r[1]
        return terms, turns
    if tag == "pow":
        b, x = Expression(args[0]), Expression(args[1])
        r = _log_parts(b)
        # (log(b^x) = x*log(b) for b > 0 and x real)
        if r is None or r[1] or not _positive(b) or not _real(x):
            return None
        return [(a, c*x) for a, c in r[0]], 0
    return None


def zero_over_logs(e):
    """Whether e vanishes identically once each log(a), a a product of
    rationals and real powers, is written over the logarithms of pairwise
    coprime integers and those are taken for independent variables.  An
    identity in the variables holds at the logarithms, so True is a proof;
    False only says that this gives none: log(2)*log(4) - 2*log(2)^2,
    log(2)/log(4) + log(3)/log(9) - 1 and x*(log(6) - log(2) - log(3)) are 0.
    """
    from _sage_expr import _FLOAT_TOKEN, _exact_values
    if _FLOAT_TOKEN.search(e._s):
        # (no rounding: each float is the rational it is)
        e = _exact_values(e)
        if e is None:
            return False
    if clearly_nonzero(e):
        return False
    r = _log_substituted(e)
    if r is None:
        return False
    try:
        if _TALL.search(r._s):
            return r.expand()._s == "n0/1;"
        return _call("is_zero", r._s)[0] == "1" or _call("is_zero", r.expand()._s)[0] == "1"
    except (ValueError, ZeroDivisionError, ArithmeticError, NotImplementedError):
        return False


def log_key(e, powers=False):
    """e with each log(a), a a product of rationals and real powers, written
    over the logarithms of primes, and expanded: equal products of logarithms
    get one form, which they are hashed by (log(2)*log(4) and 2*log(2)^2).
    With powers, only the logarithm of a power of an integer is rewritten
    (log(8) = 3*log(2)), and nothing is expanded.  e itself when nothing
    changes or an argument is too large to factor."""
    from _sage_expr import _exact_values
    try:
        if powers:
            v = _power_logs(e)
            return e if v is None else v
        v = _exact_values(e)
        r = v if v is None else _log_substituted(v, primes=True)
        return e if r is None else r.expand()
    except (ValueError, ZeroDivisionError, ArithmeticError, NotImplementedError):
        return e


def _log_nodes(e):
    """The distinct subexpressions log(a) of e that _log_parts reads, as
    {serialization: parts}; None when e is too large to walk."""
    found, seen, todo = {}, set(), [e]
    while todo:
        t = todo.pop()
        if t._s in seen or "F3:log" not in t._s:
            continue
        seen.add(t._s)
        if len(seen) > 2000:
            return None
        tag, *args = t._op()
        if tag == "fun:log" and len(args) == 1:
            r = _log_parts(Expression(args[0]))
            if r is not None:
                found[t._s] = r
                continue
        todo.extend(Expression(a) for a in args)
    return found


def _power_logs(e):
    """e with log(b^k) = k*log(b) for the integers and the reciprocals of
    integers in its logarithms, b no power itself."""
    pairs = []
    for s, (terms, turns) in (_log_nodes(e) or {}).items():
        if turns or len(terms) != 1 or terms[0][1]._s != "n1/1;" or 1 not in (terms[0][0].numerator, terms[0][0].denominator):
            continue
        q = terms[0][0]
        n, sign = (q.numerator, 1) if q.denominator == 1 else (q.denominator, -1)
        if n < 2 or n.bit_length() > 512:
            continue
        b, k = _root(n)
        if k*sign != 1:
            pairs.extend((s, (_expr(k*sign)*_one("fun", "log", _expr(b)._s))._s))
    return _one("subs", e._s, *pairs) if pairs else None


def _root(n):
    """(b, k) with n = b^k, k as large as possible, for an integer n > 1."""
    from sage_all import _iroot
    k, p = 1, 2
    while p <= n.bit_length():
        r = _iroot(n, p)
        if r**p == n:
            n, k = r, k*p
        else:
            p += 1
    return n, k


def _log_substituted(e, primes=False):
    """e with each logarithm over the logarithms of pairwise coprime integers,
    which are symbols; or over those of primes, as themselves.  None when
    there is nothing to replace or the result would be too large."""
    from _sage_expr import _sym_s
    found = _log_nodes(e)
    if not found:
        return None
    # (pairwise coprime integers whose products the arguments are)
    bases = []
    for terms, _ in found.values():
        for a, _ in terms:
            bases = _coprime(bases, a.numerator)
            bases = _coprime(bases, a.denominator)
    if primes:
        from sage_all import factor
        if any(b.bit_length() > 64 for b in bases):
            return None
        bases = sorted({int(p) for b in bases for p, _ in factor(b)})
    taken, names, n = set(e._names()), {}, 0
    for b in bases:
        if primes:
            names[b] = _one("fun", "log", _expr(b)._s)
            continue
        while "_log%d" % n in taken:
            n += 1
        names[b] = Expression(_sym_s("_log%d" % n))
        n += 1
    pairs = []
    for s, (terms, turns) in found.items():
        v = _expr(turns)*I*pi
        for a, c in terms:
            for b in bases:
                k = _multiplicity(a.numerator, b) - _multiplicity(a.denominator, b)
                if k:
                    v = v + k*c*names[b]
        pairs.extend((s, v._s))
    try:
        r = _one("subs", e._s, *pairs)
        return None if _expanded_terms(r) > 20000 else r
    except (ValueError, ZeroDivisionError, ArithmeticError, NotImplementedError):
        return None


def clearly_nonzero(e):
    """Whether the exact expression e is not worth a proof that it vanishes:
    it has a certified sign with small rationals for its variables, or it
    would expand into too many terms ((x + 1)^1000 - y, a product of forty
    logarithms).  The zero tests may give up, so this need not be complete."""
    terms = _expanded_terms(e)
    if not e.variables():
        return _witness(e) or terms > 20000
    if terms > 20000:
        return True
    tall, steep = _tall_powers(e)

    def at(s):
        return {x: s if tall and str(x) in tall else Q(2*i + 7) / (i + 5) / steep.get(str(x), 1) for i, x in enumerate(e.variables())}
    if tall is not None:
        # (x^1000000 at 7/5 is a number of millions of digits: at 1 and -1 it
        # is not, and without a witness there the expansion settles it, but
        # for the logarithms, which zero_over_logs replaces first)
        return not tall or any(_witness(e, at(s)) for s in (1, -1)) or "F3:log" not in e._s and e.expand()._s != "n0/1;"
    return _witness(e, at(None))


def _witness(e, at=None):
    """Whether the constant e, or e at the values at, is certified nonzero."""
    try:
        v = e.subs(at) if at else e
        return _call("const_sign", v._s)[0] in ("1", "-1") or _call("number", v._s)[0] in ("q", "z") and v._s != "n0/1;"
    except (ValueError, ZeroDivisionError, ArithmeticError, NotImplementedError):
        return False


_TALL = re.compile(r"\}\{n-?([0-9]{4,})/")


def _tall_powers(e):
    """(names, steep): the names x of e under a power x^n with |n| >= 1000,
    the empty set when a power of something else is as high, None when there
    is none; and {y: m} for an integer m >= 1000 in an exponent of e with the
    variable y (2^(m*y), whose value at y = 7/5 would be as large)."""
    steep = {}
    if not re.search(r"[0-9]{4,}/", e._s):
        return None, steep
    names, seen, todo, other = set(), set(), [e], False
    while todo:
        t = todo.pop()
        if t._s in seen or not re.search(r"[0-9]{4,}/", t._s):
            continue
        seen.add(t._s)
        tag, *args = t._op()
        if tag == "pow":
            b, k = Expression(args[0]), Expression(args[1])
            if k.variables():
                m = max(map(int, re.findall(r"n-?([0-9]{4,})/", k._s)), default=1)
                for y in map(str, k.variables()):
                    steep[y] = max(m, steep.get(y, 1))
            elif _TALL.search("}{" + args[1]):
                if b.is_symbol():
                    names.add(str(b))
                elif b.variables():
                    other = True
        todo.extend(Expression(a) for a in args if a[:1] in "AMPF")
    return set() if other else names or None, steep


def _expanded_terms(e, cap=20000):
    """About how many terms e expands into, as far as cap + 1."""
    from math import comb
    memo = {}

    def count(s):
        if s in memo:
            return memo[s]
        tag, *args = Expression(s)._op()
        ns = [count(a) for a in args] if tag in ("add", "mul", "pow") or tag[:4] == "fun:" else []
        if any(n > cap for n in ns):
            n = cap + 1
        elif tag == "add":
            n = sum(ns)
        elif tag == "mul":
            n = 1
            for m in ns:
                n = min(n*m, cap + 1)
        elif tag == "pow" and ns[0] > 1:
            k = Expression(args[1])
            k = Q(k._s[1:-1]) if k._op()[0] == "rational" else None
            # (t terms to the k)
            n = 1 if k is None or k.denominator != 1 else cap + 1 if abs(k) > cap else min(comb(int(abs(k)) + ns[0] - 1, ns[0] - 1), cap + 1)
        else:
            n = 1
        memo[s] = n
        return n
    try:
        return count(e._s)
    except RecursionError:
        return cap + 1


def _multiplicity(n, b):
    """The exponent of b in n, by b, b^2, b^4, ..."""
    powers = []
    p = b
    while n % p == 0:
        powers.append(p)
        p = p*p
    k = 0
    for i in reversed(range(len(powers))):
        if n % powers[i] == 0:
            n //= powers[i]
            k += 2**i
    return k


def _coprime(bases, n):
    """bases, pairwise coprime integers > 1, refined so that n is a product
    of their powers too."""
    bases, todo = list(bases), [n]
    while todo:
        n = todo.pop()
        if n == 1:
            continue
        for i, b in enumerate(bases):
            g = gcd(b, n)
            if g > 1:
                del bases[i]
                todo += [g, b//g**_multiplicity(b, g), n//g**_multiplicity(n, g)]
                break
        else:
            bases.append(n)
    return bases
