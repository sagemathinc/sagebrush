"""Square roots, nth roots, discrete logarithms, polynomial roots and
factoring for _sage_ff, imported on first use.

These operations are used far less than field and ring arithmetic, so they
live here and _sage_ff imports this module only when one of them is called:
importing _sage_ff then compiles, and in a browser fetches, less code.  Each method keeps a stub in its
class in _sage_ff, with its signature and docstring; the stub calls the
function of the same name here (_Class_method).  The code is _sage_ff's own,
run with _sage_ff's names."""

import _sage_ff

# (every name of _sage_ff, its private ones included, as the moved code
# used them when it was there; _sage_ff rebinds none of its globals)
globals().update({k: v for k, v in vars(_sage_ff).items() if not (k.startswith("__") and k.endswith("__"))})

# (IntegerMod.sqrt, moved from _sage_ff: its docstring is there)
def _IntegerMod_sqrt(self, extend=True, all=False):
    K, n = self._parent, self._parent._n
    if not self and not all:
        return self
    if all:
        roots = _sqrt_mod_all(self._v, n)
        if roots:
            return [_elt(K, r) for r in roots]
        # (Sage 10.10 raises for these moduli, unless extend=False)
        if extend and (not isinstance(self, IntegerMod_int) or (n > 100 and n % 4 == 3 and K.is_field())
                       or (n >= 10000 and len(_factor_int(n)) == 1)):
            raise NotImplementedError("Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).")
        return []
    r = _sqrt_mod_one(self._v, n)
    if r is not None:
        return _elt(K, r)
    if not extend:
        raise ValueError("self must be a square")
    name = "sqrt%s" % self
    if K.is_field():
        return GF(n * n, name, modulus=[-self._v, 0, 1]).gen()
    from _sage_mpoly import _quadratic_quotient_root
    return _quadratic_quotient_root(K, self, name)

# (IntegerMod.square_root, moved from _sage_ff: its docstring is there)
def _IntegerMod_square_root(self, extend=True, all=False):
    if self._parent._n == 1 and all:
        return [0]
    return self.sqrt(extend=extend, all=all)

# (IntegerMod.nth_root, moved from _sage_ff: its docstring is there)
def _IntegerMod_nth_root(self, n, extend=False, all=False, algorithm=None, cunningham=False):
    if extend:
        raise NotImplementedError()
    k = int(_Integer(n))
    K, modulus = self._parent, self._parent._n
    if k == 1:
        return [self] if all else self
    if k == 0:
        return _zeroth_roots(self, all)
    if K._is_gf:
        return _ff_nth_root(self, k, all, algorithm)
    if k < 0:
        if _m.gcd(self._v, modulus) != 1:
            # (Sage 10.10's error is that of the least prime at fault)
            for p, e in _factor_int(modulus):
                if self._v % p == 0:
                    if not all:
                        raise ValueError("")
                elif not _nth_root_mod(self._v % p ** e, p ** e, -k, False, algorithm, _ff_work("nth_root", self)) and not all:
                    raise ValueError("no nth root")
            return []
        return (~self).nth_root(-k, all=all, algorithm=algorithm, cunningham=cunningham)
    if k == 2:
        rs = _sqrt_mod_all(self._v, modulus, first=not all, algorithm=algorithm)
    else:
        rs = _nth_root_mod(self._v, modulus, k, all, algorithm, _ff_work("nth_root", self))
    if all:
        return [_elt(K, v) for v in rs]
    if not rs:
        raise ValueError("no nth root")
    return _elt(K, rs[0])

def _padic_log(c, p, f):
    """log(c) modulo p^f, for c = 1 modulo p (modulo 4 when p = 2)."""
    pf = p ** f
    x = (c - 1) % pf
    if not x:
        return 0
    v = _Integer(x).valuation(p)
    # (x^n/n is 0 modulo p^f once n v - log_p(n) >= f; the extra digits are
    # those the divisions by n lose)
    last, lost = 1, 0
    while last * v - lost < f:
        last += 1
        while p ** (lost + 1) <= last:
            lost += 1
    work = pf * p ** lost
    total, power = 0, 1
    for n in range(1, last):
        power = power * x % work
        d, q = n, 1
        while d % p == 0:
            d //= p
            q *= p
        term = power // q * pow(d, -1, pf)
        total += term if n % 2 else -term
    return total % pf


def _padic_exp(l, p, f):
    """exp(l) modulo p^f, for p | l (4 | l when p = 2)."""
    pf = p ** f
    l %= pf
    if not l:
        return 1
    v = _Integer(l).valuation(p)
    # (the valuation of n! is at most (n - 1)/(p - 1), so l^n/n! is 0 modulo p^f
    # from the least n with n v - (n - 1)/(p - 1) >= f on: the bound grows with
    # n, which the valuation itself does not)
    last = max(1, -((1 - f * (p - 1)) // (v * (p - 1) - 1)))
    work = pf * p ** ((last - 1) // (p - 1))
    total, power, unit, q = 1, 1, 1, 1
    for n in range(1, last):
        power = power * l % work
        d = n
        while d % p == 0:
            d //= p
            q *= p
        unit = unit * d % pf
        total += power // q * pow(unit, -1, pf)
    return total % pf


def _nth_root_unit_count(u, p, f, k):
    """How many k-th roots the unit u has modulo p^f, none being formed."""
    pf = p ** f
    if p == 2:
        if k % 2 or f == 1:
            return 1
        s = 1
        while s < f and k % 2 ** (s + 1) == 0:
            s += 1
        return 2 ** (1 + min(s, f - 2)) if u % min(pf, 2 ** (s + 2)) == 1 else 0
    order = pf // p * (p - 1)
    d = _m.gcd(k, order)
    return d if pow(u, order // d, pf) == 1 else 0


def _nth_root_unit(u, p, f, k, all, budget, work):
    """The k-th roots modulo p^f of the unit u, which has some, in Sage
    10.10's order (all=False: one).  A unit is a root of unity z, of order
    dividing p - 1 (+-1 when p = 2), times exp(l), p | l (4 | l): z's roots
    are those in the field with p elements, and those of exp(l) are the
    exp(l/k), l/k being determined modulo p^(f - s), p^s || k."""
    pf = p ** f
    u %= pf
    s = 0
    while s < f and k % p ** (s + 1) == 0:
        s += 1
    if p == 2:
        if not s:
            return [pow(u, pow(k, -1, max(pf // 2, 1)), pf)]
        if f <= 2:
            return [1, 3][:f] if all else [1]
        zs, c, t0 = [1, pf - 1], u, 2
    else:
        zs = _ff_nth_root(GF(p)(u % p), k, all, None)
        zs = [z._v for z in (zs if all else [zs])]
        if f == 1:
            return zs
        c, t0 = None, 1
    if not all:
        zs = zs[:1]
    S = _ffsub()
    cost = (2 * pf.bit_length() * (len(zs) + 1) + 8 * f) * ((pf.bit_length() + 29) // 30) ** 2
    S.charge(budget, cost, work)
    residues = zs
    if p > 2:
        # (the roots of unity of the classes z: z^(p^(f-1)))
        zs = [pow(z, pf // p, pf) for z in zs]
        c = u * pow(u, -(pf // p), pf) % pf
        if not s:
            y = pow(c, pow(k, -1, pf // p), pf)
            return [y * z % pf for z in zs]
    free = max(f - s, t0)
    times = p ** (f - free) if all else 1
    if p == 2 and s >= f - 1:
        # (all odd residues, l = 0: Sage gives 1, -1, 3, -3, ...)
        return [y * z % pf for y in range(1, 2 * times, 2) for z in zs]
    if p > 2 and s >= f:
        return [z + j for j in range(0, times * p, p) for z in residues]
    l = _padic_log(c, p, f) // p ** s * pow(k // p ** s, -1, pf)
    y, step, ys = _padic_exp(l, p, f), _padic_exp(p ** free, p, f), []
    for _ in range(times):
        ys.extend(y * z % pf for z in zs)
        y = y * step % pf
    return ys


def _nth_root_mod(a, n, k, all, algorithm, work):
    """The k-th roots of a modulo n (all=False: at most one), k > 2, through
    the prime powers of n, in Sage 10.10's order: modulo p^e as below, and
    those of the largest prime varying fastest.  Whether there are any, and how
    many, is known before one is formed."""
    if n == 1 or not a and not all:
        return [0]
    local, count, factors = [], 1, _factor_int(n)
    for p, e in factors:
        pe = p ** e
        u = a % pe
        if not u:
            # (the multiples of p^ceil(e/k))
            m = p ** ((e + k - 1) // k)
            local.append((p, e, 0, 0, pe // m, m))
            count *= pe // m
            continue
        v = 0
        while u % p == 0:
            u //= p
            v += 1
        if v % k:
            if not all:
                return []
            count = 0
            continue
        # x = p^w y, y^k = u modulo p^(e - v): y is taken modulo p^(e - w)
        w = v // k
        roots = _nth_root_unit_count(u, p, e - v, k)
        if not roots:
            if not all:
                return []
            count = 0
            continue
        if algorithm not in (None, "Johnston") and u % p != 1 and _m.gcd(k, p - 1) > 1:
            # (only nontrivial roots of the unit modulo p use an algorithm; as
            # Sage 10.10, all=True looks at every prime, so finds an unknown one
            # after a prime without roots too)
            raise ValueError("unknown algorithm")
        local.append((p, e - v, u, w, p ** (v - w), p ** (e - v + w)))
        count *= roots * p ** (v - w)
    if not count:
        return []
    S = _ffsub()
    budget = [S.WORK]
    if all:
        _guard_residue_list(count, n, "The nth roots")
        S.charge(budget, 4 * count * ((n.bit_length() + 29) // 30) ** 2, work)
    out, M = [0], 1
    for (p, e), (_, f, u, w, shifts, m) in zip(factors, local):
        pe, pw = p ** e, p ** w
        if not all:
            shifts = 1
        ys = _nth_root_unit(u, p, f, k, all, budget, work) if u else [0]
        rs = [pw * y + j * m for y in ys for j in range(shifts)]
        inv = pow(M, -1, pe)
        out = [x + M * ((r - x) * inv % pe) for x in out for r in rs]
        M *= pe
    return out


# (IntegerMod.log, moved from _sage_ff: its docstring is there)
def _IntegerMod_log(self, b=None, order=None, check=False):
    K, n = self._parent, self._parent._n
    if K._impl == "modn" and _m.gcd(self._v, n) != 1:
        raise ValueError("logarithm of %s is not defined since it is not a unit modulo %d" % (self, n))
    if b is None:
        if K._impl != "modn":
            raise TypeError("log() requires a base")
        if n == 1:
            raise ArithmeticError()
        try:
            b = K.multiplicative_generator()
        except ValueError:
            raise ValueError("multiplicative group of this ring is not cyclic") from None
    if isinstance(b, FiniteFieldElement) and b._parent._p != n:
        b = _prime_field_constant(b)
    b = K(b)
    if K._impl == "ntl" and (not b or not self):
        raise ArithmeticError("Multiplicative order of 0 not defined.")
    if K._impl == "givaro":
        if not b:
            raise ValueError()
        if check and order is not None and order % b.multiplicative_order():
            raise ValueError("%s is not a multiple of the order of the base" % order)
        if not self:
            return _Integer(0)
        check = False
    if _m.gcd(b._v, n) != 1:
        raise ValueError("logarithm with base %s is not defined since it is not a unit modulo %d" % (b, n))
    if n == 1:
        return _Integer(0)
    actual = _order_mod(b._v, n)
    if check and order is not None and _Integer(order) != actual:
        raise ValueError("base does not have the provided order")
    k = _dlog(self._v, b._v, n, actual, lambda x, y: x * y % n, 1, prime_modulus=K.is_field())
    if k is None:
        raise ValueError("no logarithm of %s found to base %s modulo %d" % (self, b, n))
    return _Integer(k)

def _sqrt_unit_mod_pk(u, p, f):
    """The square roots of the unit u modulo p^f (f >= 1), as residues
    modulo p^f; [] when u is not a square there."""
    pf = p ** f
    u %= pf
    if p == 2:
        if f == 1:
            return [1]
        if f == 2:
            return [1, 3] if u % 4 == 1 else []
        if u % 8 != 1:
            return []
        # 2-adic lifting: r^2 = u mod 2^i, then fix bit i-1 for 2^(i+1)
        r = 1
        for i in range(3, f):
            if (r * r - u) % (1 << (i + 1)):
                r += 1 << (i - 1)
        h = pf >> 1
        return sorted({r % pf, -r % pf, (r + h) % pf, (h - r) % pf})
    r = _sqrt_unit_lift(u, p, f)
    return [] if r is None else sorted({r, pf - r})


def _sqrt_unit_lift(u, p, f):
    """For odd p: the square root of the unit u modulo p^f lifted from the
    least one modulo p (Newton, precision p^k -> p^(2k)); None when u is
    not a square."""
    rs = _sqrt_mod_prime(u, p)
    if not rs:
        return None
    r, k = rs[0], 1
    while k < f:
        k = min(2 * k, f)
        pk = p ** k
        r = (r - (r * r - u) * pow(2 * r, -1, pk)) % pk
    return r


def _sqrt_mod_pe_classes(a, p, e):
    """The square roots of a modulo p^e as (residues, m): the roots are
    exactly the x = c mod m, c in residues, with m | p^e."""
    pe = p ** e
    a %= pe
    if a == 0:
        m = p ** ((e + 1) // 2)
        return [0], m
    v = 0
    while a % p == 0:
        a //= p
        v += 1
    if v % 2:
        return [], pe
    k = v // 2
    ys = _sqrt_unit_mod_pk(a, p, e - v)
    # x = p^k y with y^2 = a mod p^(e-2k): x is determined modulo p^(e-k)
    return sorted(p ** k * y for y in ys), p ** (e - k)


_SQRT_ALL_MAX = 1 << 22
_SQRT_LEAST_MAX = 1 << 12

# Sage 10.10's sqrt() modulo an odd prime power p^e from this size on, for
# a = p^(2k) u (u a unit, 2k < e): x = p^k y with y the root of u modulo
# p^(e-k) lifted from the least root modulo p, then the lesser of x and
# p^e - x (inferred from Sage's outputs: 1,800 rows, and every such residue
# modulo 3^8, 7^4, 5^5, 19^3 and other powers below 12167, where Sage gives
# the least root).  Other moduli: the least root (see
# design/sage-deviations.md, "Square roots modulo n").
_SQRT_SAGE_LIFT_FROM = 12167


def _sqrt_mod_one(a, n):
    """The square root sqrt() returns (None when a is not a square)."""
    a %= n
    if not a:
        return 0  # (without factoring n)
    if n >= _SQRT_SAGE_LIFT_FROM:
        f = _factor_int(n)
        if len(f) == 1 and f[0][0] != 2:
            p, e = f[0]
            v, u = 0, a
            while u % p == 0:
                u //= p
                v += 1
            if v % 2:
                return None
            k = v // 2
            y = _sqrt_unit_lift(u, p, e - k)
            if y is None:
                return None
            x = p ** k * y % n
            return min(x, n - x)
    rs = _sqrt_mod_all(a, n, first=True)
    return rs[0] if rs else None


def _sqrt_mod_local(a, n, algorithm=None):
    """The square roots of a modulo each prime power of n, as (residues, m)
    (see _sqrt_mod_pe_classes); None when some prime power has none. No
    root modulo n is formed, so this settles is_square().  algorithm is
    nth_root's: an unknown name is an error where a root of a unit other
    than 1 modulo p is taken."""
    out = []
    for p, e in _factor_int(n):
        rs, m = _sqrt_mod_pe_classes(a, p, e)
        if not rs:
            return None
        if algorithm not in (None, "Johnston") and a % p ** e:
            u = a % p ** e
            while u % p == 0:
                u //= p
            if u % p != 1:
                raise ValueError("unknown algorithm")
        out.append((rs, m))
    return out


def _sqrt_mod_crt(local):
    """Every combination of the local roots, as (residues, M)."""
    classes, M = [0], 1
    for rs, m in local:
        inv = pow(M, -1, m)
        classes = [x + M * ((r - x) * inv % m) for x in classes for r in rs]
        M *= m
    return classes, M


def _sqrt_mod_all(a, n, first=False, algorithm=None):
    """All square roots of a modulo n (sorted; first=True: one only, the
    least unless there are too many combinations of local roots to compare),
    via the prime powers and CRT."""
    a %= n
    if n == 1:
        return [0]
    local = _sqrt_mod_local(a, n, algorithm)
    if local is None:
        return []
    # (counted before any combination is formed: a product of 30 odd primes
    # has 2^30 of them)
    count = M = 1
    for rs, m in local:
        count *= len(rs)
        M *= m
    if first:
        if count <= _SQRT_LEAST_MAX:
            return [min(_sqrt_mod_crt(local)[0])]
        x = _sqrt_mod_crt([(rs[:1], m) for rs, m in local])[0][0]
        return [min(x, M - x)]
    count *= n // M
    if count > _SQRT_ALL_MAX:
        raise NotImplementedError("listing the %d square roots of %s modulo %d is not supported yet (at most %d)" % (count, a, n, _SQRT_ALL_MAX))
    _guard_residue_list(count, n, "The square roots")
    classes, M = _sqrt_mod_crt(local)
    classes.sort()
    return [c + t for t in range(0, n, M) for c in classes]

# (FiniteFieldElement.sqrt, moved from _sage_ff: its docstring is there)
def _FiniteFieldElement_sqrt(self, extend=False, all=False):
    K = self._parent
    if not self:
        return [self] if all else self
    q = K._q
    large = K._p != 2 and q >= 2 ** 16
    r = _tonelli_shanks(self) if large else None
    if r is None and (large or not self.is_square()):
        if all:
            return []
        if extend:
            raise NotImplementedError()
        raise ValueError("must be a perfect square.")
    table = K._log_table() if K._p != 2 and not large else None
    h = K._small_generator() if table is not None else None
    if K._p == 2:
        r = self ** (q // 2)
    elif h is not None:
        # (Sage's root below 2^16 elements: h^(k/2) for self = h^k,
        # 0 <= k < q - 1, h its internal generator, _small_generator)
        g, logs = table
        k = logs[K._index(self)]
        if h != g:
            k = k * pow(logs[K._index(h)], -1, q - 1) % (q - 1)
        r = h ** (k // 2)
    elif not large:
        r = _tonelli_shanks(self)
    return [r, -r] if all and K._p != 2 else ([r] if all else r)


def _tonelli_shanks(x):
    """A square root of x != 0 in GF(q), q odd, or None (H. Cohen, A Course in Computational Algebraic Number Theory,
    algorithm 1.5.1).

    With q - 1 = 2^S Q, Q odd, and c of order 2^S, it is x^((Q + 1)/2) c^k with 0 <= k < 2^(S - 1).  So c, which is
    z^Q for a z that is no square, decides which of the two roots this is."""
    K = x._parent
    Q, S = K._q - 1, 0
    while Q % 2 == 0:
        Q //= 2
        S += 1
    b = x ** (Q // 2)
    r = x * b
    t = r * b
    c = None
    while not t.is_one():
        # (the order of t is 2^i)
        i, u = 1, t * t
        while not u.is_one():
            i, u = i + 1, u * u
        if i == S:
            # (only in the first round: x^((q - 1)/2) = -1)
            return None
        if c is None:
            c, M = _nonsquare(K) ** Q, S
        for _ in range(M - i - 1):
            c = c * c
        r, c, M = r * c, c * c, i
        t = t * c
    return r


def _nonsquare(K):
    """The element whose powers _tonelli_shanks works with: the field's multiplicative generator, but for p > 2^20 the
    first of a, a + 1, a + 2, ... that is no square, a the field's generator (the same if a generates the
    multiplicative group).  It needs no factors of q - 1.

    EXAMPLES::

        sage: from _sage_ff_roots import _nonsquare  # sagebrush only
        sage: p = 2^61 - 1; R.<t> = GF(p)[]; _nonsquare(GF(p^2, 'a', modulus=t^2 + 1))  # sagebrush only
        a + 4
    """
    if K._p < 2 ** 20:
        return K.multiplicative_generator()
    if K._root_unit is None:
        z = K.gen()
        while z.is_square():
            z = z + 1
        K._root_unit = z
    return K._root_unit

# (FiniteFieldElement.log, moved from _sage_ff: its docstring is there)
def _FiniteFieldElement_log(self, base, order=None, check=False):
    K = self._parent
    base = K(base)
    actual = None
    if K._impl == "givaro":
        if not base:
            raise ValueError()
        if check and order and (order % base.multiplicative_order()):
            raise ValueError("%s is not a multiple of the order of the base" % order)
        if not self:
            return _Integer(0)
    elif not base or not self:
        if K._impl == "pari_ffelt":
            raise ArithmeticError("discrete logarithm of 0 is not defined")
        raise ArithmeticError("Multiplicative order of 0 not defined.")
    elif order is not None:
        supplied = _Integer(order)
        actual = base.multiplicative_order()
        if check and supplied != actual:
            message = "element" if K._impl == "pari_ffelt" else "base"
            raise ValueError("%s does not have the provided order" % message)
        if supplied <= 0:
            raise ValueError("the provided order must be positive")
        if not (self ** _m.gcd(supplied, K._q - 1)).is_one():
            if K._impl == "pari_ffelt":
                raise ArithmeticError("element %s does not lie in group generated by %s" % (self, base))
            raise ValueError("no logarithm of %s exists to base %s" % (self, base))
        if self.is_one():
            return _Integer(0)
        if supplied != actual:
            raise NotImplementedError("unchecked order differs from the order of the base")
    table = K._log_table()
    if table is not None:
        # small fields: base^k = self <=> k log(base) = log(self) mod q - 1
        g, logs = table
        lx = logs[K._index(self)]
        if base == g:
            return _Integer(lx)
        if base:
            lb, m = logs[K._index(base)], K._q - 1
            d = _m.gcd(lb, m)
            if lx % d == 0:
                return _Integer(lx // d * pow(lb // d, -1, m // d) % (m // d))
        raise ValueError("no logarithm exists")
    if actual is None:
        actual = base.multiplicative_order()
    k = _dlog(self, base, None, int(actual), lambda x, y: x * y, K.one())
    if k is None:
        raise ValueError("no logarithm exists")
    return _Integer(k)

# (FiniteFieldElement.nth_root, moved from _sage_ff: its docstring is there)
def _FiniteFieldElement_nth_root(self, n, extend=False, all=False, algorithm=None, cunningham=False):
    if extend:
        raise NotImplementedError()
    k = int(_Integer(n))
    if k == 0:
        return _zeroth_roots(self, all)
    return _ff_nth_root(self, k, all, algorithm)

def _zeroth_roots(x, all):
    K = x.parent()
    if x != K.one():
        if all:
            return []
        raise ValueError("")
    if not all:
        return x
    q = int(K.order())
    _guard_residue_list(q - 1, q, "The zeroth roots", int(K.degree()))
    return [v for v in K if v]

def _ff_nth_root(x, k, all, algorithm):
    """x.nth_root(k) of a finite field element, as Sage's: the root when
    there is exactly one (x = 0, or gcd(k, q - 1) = 1), else Sage's choice
    among them (_ff_one_root), or with all=True all of them in Sage's order;
    ValueError "no nth root" (all=True: []) when there is none; k < 0 as the
    root of 1/x (of 0: none).  The work of the logarithms, in the subgroups
    of order r^v for the primes r of gcd(k, q - 1), is bounded before it."""
    S = _ffsub()
    if k < 0 and not x:
        if all:
            return []
        raise ValueError("")
    K = x.parent()
    budget = [S.WORK]
    st, r = S.root(x, abs(k), budget,
                   lambda: NotImplementedError("nth_root of an exponent of more than %d bits is not supported yet" % S.ROOT_BITS),
                   _ff_work("nth_root", x), invert=k < 0)
    if st == "none":
        if all:
            return []
        raise ValueError("no nth root")
    if abs(k) != 1 and x and algorithm not in (None, "Johnston"):
        raise ValueError("unknown algorithm")
    if st == "unique":
        return [r] if all else r

    p, degree, q = S.pnq(K)
    group_order = q - 1
    d = _m.gcd(k, group_order)
    if all:
        _guard_residue_list(d, q, "The nth roots", degree)
    rest = group_order
    for prime, _ in _factor_int(d):
        while rest % prime == 0:
            rest //= prime
    smooth = group_order // rest
    # Bound the group arithmetic before the logarithm or result allocation.
    factors = _factor_int(smooth)
    if not x.is_one():
        _guard_residue_list(_m.isqrt(factors[-1][0]) + 1, q, "The discrete logarithm table", degree)
    work = 6 * group_order.bit_length() + sum(4 * e * (_m.isqrt(prime) + 1) for prime, e in factors)
    S.charge(budget, (work + (d if all else 0)) * S.mn(p, degree), _ff_work("nth_root", x))
    r = _ff_one_root(1 / x if k < 0 else x, abs(k))
    if not all:
        return r
    # (Sage's order: from its one root, of 1 from 1 itself, by the powers
    # of w^((q - 1)/d); checked as _ff_one_root)
    step = K.multiplicative_generator() ** (group_order // d)
    roots = [K.one() if x.is_one() else r]
    for _ in range(1, d):
        roots.append(roots[-1] * step)
    return roots


def _ff_one_root(x, k):
    """The k-th root of x != 0 that Sage gives when there are g = gcd(k,
    q - 1) > 1 of them.  Of 1 it is w^((q - 1)/g), w the field's
    multiplicative generator.  Otherwise x^u, with u k = g modulo q - 1,
    takes one root for each prime r of g, the smallest first (A. M. Johnston,
    "A generalized qth root algorithm", SODA 1999): for q - 1 = r^v h, r not
    dividing h, and the least u > 0 with 1 + u h divisible by r, the root is
    y^((1 + u h)/r) w^(-h u t/r), where t is the logarithm of y^h to the base
    w^h, 0 <= t < r^v (_dlog).  (Checked with Sage 10.10 on every element of the
    fields of order at most 125, for k <= 36.)"""
    K = x.parent()
    q = int(K.order())
    g = _m.gcd(k, q - 1)
    w = K.multiplicative_generator()
    one = K.one()
    if x == one:
        return w ** ((q - 1) // g)
    m = (q - 1) // g
    y = x ** (pow(k // g, -1, m) if m > 1 else 1)
    for r, e in _sa().factor(g):
        r = int(r)
        h, v = q - 1, 0
        while h % r == 0:
            h //= r
            v += 1
        u = -pow(h, -1, r) % r
        for _ in range(int(e)):
            a = y ** h
            t = 0 if a == one else _dlog(a, w ** h, None, r ** v, lambda s, z: s * z, one)
            y = y ** ((1 + u * h) // r) * w ** (-h * u * (t // r) % (q - 1))
    return y



# (Polynomial_ff.factor, moved from _sage_ff: its docstring is there)
def _Polynomial_ff_factor(self, **kwds):
    B = self._ring._base
    if kwds and not isinstance(B, FiniteField_ext):
        raise TypeError("factor() got an unexpected keyword argument %r" % next(iter(kwds)))
    if not isinstance(B, FiniteField_ext) and not (isinstance(B, IntegerModRing_) and B.is_field()):
        raise NotImplementedError("factorization over %r" % B)
    if not self._c:
        raise ArithmeticError("factorization of 0 is not defined")
    lc = self._c[-1]
    f = self.monic()
    if f.degree() == 0:
        items = []  # a nonzero constant: a unit, no irreducible factors
    elif isinstance(B, IntegerModRing_) and B._n < 2 ** 32:
        from _sagebrush_lib._engine import call
        p = B._n
        res = call("factor_mod", f=[str(int(c)) for c in f._c], p=p)
        items = [(Polynomial_ff(self._ring, [_elt(B, int(c)) for c in g]), int(e)) for g, e in res]
    else:
        items = _cz_factor(f)
    # Sage's order: by degree, then exponent, then coefficients from the top
    items.sort(key=lambda t: (t[0].degree(), t[1], [_sort_key(c) for c in reversed(t[0]._c)]))
    return _FFFactorization(items, lc, self._ring)

# (Polynomial_ff.roots, moved from _sage_ff: its docstring is there)
def _algebraic_roots(f, R):
    """[(root, multiplicity)] in R of a polynomial f over AA or QQbar: a linear one, or one of any degree."""
    sa = _sa()
    c = f._c
    if len(c) == 2:
        import _sage_qqbar
        r = -c[0] / c[1]
        return [] if R is _sage_qqbar.AA and not r._is_real() else [(R(r), 1)]
    if all(a._is_rational() for a in c):
        return sa.PolynomialRing(sa.QQ, f._ring._name, _internal=True)([sa.QQ(a) for a in c]).roots(R)
    import _sage_eigen
    return [(R(r), e) for r, e in _sage_eigen.closed_roots(c) if R is not _sage_eigen._aa() or r._is_real()]


def _Polynomial_ff_roots(self, ring=None, multiplicities=True, algorithm=None):
    B = self._ring._base
    if type(B).__name__ in ("_AlgebraicField", "_AlgebraicRealField"):
        out = _algebraic_roots(self, B if ring is None else ring)
        return out if multiplicities else [r for r, _ in out]
    if ring is not None and ring is not B and _is_finite_field(ring) and _is_finite_field(B) and _ff_embeds(B, ring):
        return self._roots_in(ring, multiplicities)
    if ring is not None and not _is_ff_base(ring):
        # (as Sage: residues mod n through their lifts, the integers of
        # [0, n), an extension field's only when they are constants; but
        # QQbar and AA take no residue)
        sa = _sa()
        if ring is sa.QQbar or ring is sa.AA:
            raise TypeError("Illegal initializer for algebraic number") if self._c else ValueError("roots of 0 are not defined")
        if isinstance(B, IntegerModRing_):
            return self._lift().change_ring(sa.QQ).roots(ring, multiplicities)
        if ring is not sa.ZZ:
            raise NotImplementedError("roots of a polynomial over %r in %r are not available in sagebrush yet" % (B, ring))
        P = sa.PolynomialRing(ring, self._ring._name, _internal=True)
        return P([_prime_field_constant(c) for c in self._c]).roots(multiplicities=multiplicities)
    if ring is not None and ring is not B:
        coeffs = self._c
        if (_is_finite_field(ring) and _is_finite_field(B) and _ff_embeds(ring, B)
                or isinstance(B, FiniteField_ext) and isinstance(ring, IntegerModRing_) and ring._n == B._p):
            # (a subfield: those of the roots that lie in it, which can exist
            # even when some coefficients don't descend)
            out = []
            for r, e in self.roots():
                try:
                    out.append((ring(r), e))
                except (TypeError, ValueError):
                    pass
            return out if multiplicities else [r for r, e in out]
        if isinstance(B, FiniteField_ext) and isinstance(ring, IntegerModRing_):
            coeffs = [_prime_field_constant(c) for c in coeffs]
        P = PolynomialRing_ff(ring, self._ring._name)
        return Polynomial_ff(P, [ring(c) for c in coeffs]).roots(multiplicities=multiplicities)
    if isinstance(B, IntegerModRing_) and not B.is_field():
        from _sage_polyops import _roots_zmod
        return _roots_zmod(self, multiplicities)
    out = []
    for g, e in self.factor():
        if g.degree() == 1:
            out.append((-g._c[0] / g._c[1], e))
    # Sage lists roots as its factorization does: by the factor x - r
    if multiplicities:
        return out
    return [r for r, e in out]

class _FFFactorization(_FactorizationOrder, list):
    """A factorization of a polynomial over a finite field: (factor,
    exponent) pairs and a unit, printed as Sage prints it."""

    def __init__(self, items, unit, ring):
        list.__init__(self, items)
        self._unit = unit
        self._ring = ring

    def unit(self):
        """The unit (leading coefficient).

        EXAMPLES::

            sage: R.<x> = GF(7)[]; (3*x + 6).factor().unit()
            3
        """
        return self._unit

    def __repr__(self):
        parts = []
        for g, e in self:
            s = repr(g)
            if len(self) > 1 or e > 1 or not self._unit.is_one():
                if g.degree() > 0 and (" " in s):
                    s = "(" + s + ")"
            parts.append(s if e == 1 else "%s^%d" % (s, e))
        out = " * ".join(parts)
        if not parts and self._unit.is_one():
            return "1"
        if not self._unit.is_one():
            out = "(%r) * " % (self._unit,) + out if parts else repr(self._unit)
        return out

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; latex((x^10*(x + 1)^15).factor()), latex((-x^2).factor())
            (x^{10} \\cdot (x + 1)^{15}, \\left(6\\right) \\cdot x^{2})
            sage: latex((x + 1).factor()), latex(R(5).factor())
            ((x + 1), 5)
        """
        from _sage_poly import _latex_factorization
        from _sage_expr import latex
        if not self:
            return str(latex(self._unit))
        return _latex_factorization([(str(latex(g)), e) for g, e in self],
                                    None if self._unit.is_one() else str(latex(self._unit)))

    def prod(self):
        """The product of the factorization: value() (as Sage's prod(F)).

        EXAMPLES::

            sage: R.<x> = GF(7)[]; f = 3*x^2 + 6; f.factor().prod(), prod(f.factor())
            (3*x^2 + 6, 3*x^2 + 6)
        """
        return self.value()

    def value(self):
        """The product.

        EXAMPLES::

            sage: R.<x> = GF(7)[]; f = 3*x^2 + 6; f.factor().value() == f
            True
        """
        r = Polynomial_ff(self._ring, [self._unit])
        for g, e in self:
            r = r * g ** e
        return r

    def expand(self):
        """The product (as value()).

        EXAMPLES::

            sage: R.<x> = GF(7)[]; f = x^2 - 1; f.factor().expand() == f
            True
        """
        return self.value()
