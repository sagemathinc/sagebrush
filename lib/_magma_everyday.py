"""Everyday intrinsics of Magma mode on integers, partitions, sequences, sets and strings, loaded on first
use.  Each follows its definition (the Handbook of Magma 2.18) and gives the values and errors of Magma 2.18-5."""

import itertools as _it
import random as _random
import time as _time

import _magma as _m
from _magma import (MReal, MRange, MSeq, MSet, MagmaError, _COLLECT_MAX, _Fraction, _NOVAL, _arg_error, _bad_types,
                    _int, _math, _multi, _sa)


def _is_int_seq(s):
    return isinstance(s, MRange) or isinstance(s, MSeq) and all(_int(x) for x in s) and _m._declared(s) in (None, _m._ZZ)


_KINDS = {
    "n": _int,
    "q": lambda x: isinstance(x, _Fraction) or _int(x),
    "s": lambda x: isinstance(x, str),
    "S": lambda x: isinstance(x, (MSeq, MRange)),
    "Z": _is_int_seq,
    "E": lambda x: isinstance(x, MSet) and x.kind not in ("indexed", "multi"),
    "r": lambda x: isinstance(x, MReal),
}


def _want(name, args, *forms):
    """Magma's Bad argument types unless the arguments are of one of the forms (a letter of _KINDS each)."""
    if not any(len(f) == len(args) and all(_KINDS[k](a) for k, a in zip(f, args)) for f in forms):
        raise _bad_types(name, args)


def _least(name, k, n, lo):
    if n < lo:
        raise _arg_error(name, "Argument %d (%d) should be >= %d" % (k, n, lo))


def _room(name, n):
    if n > _COLLECT_MAX:
        raise MagmaError("a collection of more than %d elements is not supported yet" % _COLLECT_MAX, "'%s'" % name)


# ---- integers

def Multinomial(*args):
    _want("Multinomial", args, "nZ")
    n, s = args[0], list(args[1])
    _least("Multinomial", 1, n, 0)
    if not s:
        raise _arg_error("Multinomial", "Argument 2 has length 0: should be >= 2")
    for a in s:
        if a < 0:
            raise _arg_error("Multinomial", "Bad multinomial argument %d" % a)
    if sum(s) != n:
        raise _arg_error("Multinomial", "Sum of elements of argument 2 does not equal argument 1")
    out = 1
    for a in s:
        out *= _math.comb(n, a)
        n -= a
    return out


def _iroot(n, k):
    """The integer part of the k-th root of n >= 1, by Newton's iteration from above."""
    if k >= n.bit_length():
        return 1
    if k == 1:
        return n
    x = 1 << -(-n.bit_length() // k)
    while True:
        y = ((k - 1) * x + n // x ** (k - 1)) // k
        if y >= x:
            return x
        x = y


def Iroot(*args):
    _want("Iroot", args, "nn")
    n, k = args
    _least("Iroot", 1, n, 1)
    if k < 1:
        _least("Iroot", 2, k, 2)  # (Magma's words, though it takes 1)
    return _iroot(n, k)


def _ilog(b, n):
    """The largest e with b^e <= n: by repeated squares of b, then the digits of e from the top."""
    squares, p = [], b
    while p <= n:
        squares.append(p)
        p = p * p
    e, have = 0, 1
    for i in range(len(squares) - 1, -1, -1):
        if have * squares[i] <= n:
            have *= squares[i]
            e += 1 << i
    return e


def Ilog(*args):
    _want("Ilog", args, "nn")
    _least("Ilog", 1, args[0], 2)
    _least("Ilog", 2, args[1], 1)
    return _ilog(*args)


def Ilog2(*args):
    _want("Ilog2", args, "n")
    _least("Ilog2", 1, args[0], 1)
    return args[0].bit_length() - 1


def _kronecker(a, n):
    """The Kronecker symbol (a/n), by quadratic reciprocity."""
    if n == 0:
        return int(abs(a) == 1)
    out = 1
    if n < 0:
        n = -n
        if a < 0:
            out = -out
    if a % 2 == 0 and n % 2 == 0:
        return 0
    twos = (n & -n).bit_length() - 1
    n >>= twos
    if twos % 2 and a % 8 in (3, 5):
        out = -out
    a %= n
    while a:
        twos = (a & -a).bit_length() - 1
        a >>= twos
        if twos % 2 and n % 8 in (3, 5):
            out = -out
        if a % 4 == 3 and n % 4 == 3:
            out = -out
        a, n = n % a, a
    return out if n == 1 else 0


def KroneckerSymbol(*args):
    _want("KroneckerSymbol", args, "nn")
    return _kronecker(*args)


def JacobiSymbol(*args):
    _want("JacobiSymbol", args, "nn")
    _least("JacobiSymbol", 2, args[1], 3)
    if args[1] % 2 == 0:
        raise _arg_error("JacobiSymbol", "Argument 2 (%d) should not be divisible by 2" % args[1])
    return _kronecker(*args)


def LegendreSymbol(*args):
    _want("LegendreSymbol", args, "nn")
    _least("LegendreSymbol", 2, args[1], 3)
    if not _m.IsPrime(args[1]):
        raise _arg_error("LegendreSymbol", "Argument 2 (%d) should be prime" % args[1])
    return _kronecker(*args)


def _group_order(m, factors):
    """#(Z/m)^* and the primes that divide it, from the factorization of m."""
    phi, primes = 1, set()
    for p, e in factors:
        phi *= p ** (e - 1) * (p - 1)
        if e > 1:
            primes.add(p)
        primes.update(q for q, _ in _sa.factor(p - 1)) if p > 2 else None
    return phi, sorted(primes)


def Modorder(*args):
    _want("Modorder", args, "nn")
    a, m = args
    _least("Modorder", 2, m, 2)
    a %= m
    if _math.gcd(a, m) != 1:
        return 0
    order, primes = _group_order(m, [(int(p), int(e)) for p, e in _sa.factor(m)])
    for q in primes:
        while order % q == 0 and pow(a, order // q, m) == 1:
            order //= q
    return order


def PrimitiveRoot(*args):
    """The least primitive root modulo m, 0 if there is none (m not 2, 4, p^e or 2 p^e)."""
    _want("PrimitiveRoot", args, "n")
    m = args[0]
    _least("PrimitiveRoot", 1, m, 2)
    if m in (2, 3, 4):
        return m - 1
    if m % 4 == 0:
        return 0
    factors = [(int(p), int(e)) for p, e in _sa.factor(m)]
    if sum(p > 2 for p, _ in factors) != 1:
        return 0
    phi, primes = _group_order(m, factors)
    g = 2
    while _math.gcd(g, m) != 1 or any(pow(g, phi // q, m) == 1 for q in primes):
        g += 1
    return g


def RandomPrime(*args):
    """A prime below 2^n, each as likely as another: numbers taken at random until one is prime."""
    _want("RandomPrime", args, "n")
    n = args[0]
    _least("RandomPrime", 1, n, 2)
    if _m._SEEDED:
        raise MagmaError("RandomPrime after SetSeed or GetSeed is not supported yet: Sagebrush can't reproduce Magma's random numbers", "'RandomPrime'")
    while True:
        p = _random.getrandbits(n)
        if p == 2 or p % 2 and _m.IsPrime(p):
            return p


def IsPower(*args):
    if len(args) == 2 and _int(args[1]) and (_m._is_ff(args[0]) or isinstance(args[0], (MReal, _m._sp.Polynomial, _m._MFFPoly))):
        raise MagmaError("IsPower of this argument is not supported yet", "'IsPower'")
    _want("IsPower", args, "n", "qn")
    n = args[0]
    if len(args) == 2:
        k = args[1]
        root = _power_root(n, k) if k > 0 else None
        return _multi([False, _NOVAL]) if root is None else _multi([True, root])
    _least("IsPower", 1, n, 2)
    # (n = b^k with k as large as can be: prime roots taken one after another)
    b, k, p = n, 1, 2
    while p < b.bit_length():
        r = _iroot(b, p)
        if r ** p == b:
            b, k = r, k * p
        else:
            p = _m.NextPrime(p)
    return _multi([False, _NOVAL, _NOVAL]) if k == 1 else _multi([True, b, k])


def _power_root(x, k):
    """The k-th root of a rational number in the rationals, the positive one of two; None if there is none."""
    if isinstance(x, _Fraction):
        a, b = _power_root(x.numerator, k), _power_root(x.denominator, k)
        return None if a is None or b is None else _m._qelt(_Fraction(a, b))
    if x < 0:
        r = _power_root(-x, k) if k % 2 else None
        return None if r is None else -r
    r = _iroot(x, k) if x else 0
    return r if x < 2 or r ** min(k, x.bit_length()) == x else None


def _exact_poly(a, b):
    if not b:
        raise _arg_error("ExactQuotient", "Division by zero")
    try:
        q = _m._first(_m.Quotrem(a, b))
        if _m._mul(q, b) == a:
            return q
    except (ArithmeticError, MagmaError):
        pass  # (over the integers, a leading coefficient that doesn't divide)
    raise _arg_error("ExactQuotient", "Argument 1 is not exactly divisible by argument 2")


def ExactQuotient(*args):
    if len(args) == 2 and not all(_KINDS["q"](a) for a in args):
        poly = lambda a: isinstance(a, _m._MFFPoly) or _m._zq_poly(a)
        if all(poly(a) for a in args) and _m.Parent(args[0]) == _m.Parent(args[1]):
            return _exact_poly(*args)
        raise MagmaError("ExactQuotient of these arguments is not supported yet", "'ExactQuotient'")
    _want("ExactQuotient", args, "qq")
    a, b = args
    if not b:
        raise _arg_error("ExactQuotient", "Division by zero")
    if not (_int(a) and _int(b)):
        return _m._qelt(_Fraction(a) / _Fraction(b))
    q, r = divmod(a, b)
    if r:
        raise _arg_error("ExactQuotient", "Argument 1 is not exactly divisible by argument 2")
    return q


def ContinuedFraction(*args):
    """The partial quotients of a rational number, by the Euclidean algorithm."""
    if len(args) == 1 and isinstance(args[0], MReal):
        raise MagmaError("ContinuedFraction of a real number is not supported yet", "'ContinuedFraction'")
    _want("ContinuedFraction", args, "q")
    a, b = _Fraction(args[0]).as_integer_ratio()
    out = []
    while b:
        q, r = divmod(a, b)
        out.append(q)
        a, b = b, r
    return _m._seq(out)


def Convergents(*args):
    """The matrix of the last two convergents, [p_n p_(n-1); q_n q_(n-1)]."""
    if args and len(args) == 1 and isinstance(args[0], MSeq) and not len(args[0]):
        raise _arg_error("Convergents", "Argument 1 should be a sequence of integers")
    _want("Convergents", args, "Z")
    p, p1, q, q1 = 1, 0, 0, 1
    for a in args[0]:
        p, p1, q, q1 = a * p + p1, p, a * q + q1, q
    return _m.Matrix(_m._ZZ, 2, 2, _m._seq([p, p1, q, q1]))


# ---- partitions

def _count_partitions(n):
    """The number of partitions of n, by Euler's pentagonal number theorem."""
    p = [1] + [0] * n
    steps, k = [], 1
    while k * (3 * k - 1) // 2 <= n:
        sign = 1 if k % 2 else -1
        steps += [(k * (3 * k - 1) // 2, sign), (k * (3 * k + 1) // 2, sign)]
        k += 1
    for m in range(1, n + 1):
        t = 0
        for g, sign in steps:
            if g > m:
                break
            t += p[m - g] if sign > 0 else -p[m - g]
        p[m] = t
    return p[n]


def NumberOfPartitions(*args):
    _want("NumberOfPartitions", args, "n")
    _least("NumberOfPartitions", 1, args[0], 0)
    return _count_partitions(args[0])


_ENTRIES_MAX = 30 * 10 ** 6  # (about half a gigabyte of sequences)


def _part_counts(name, n, parts, k=None):
    """The number of partitions of n into parts from an increasing list (into k of them), or a refusal as soon as some
    of the parts alone give more than fit: the coefficients of the product of 1/(1 - y x^p), one factor at a time,
    each power of y one large integer with a slot of w bits for each x^m."""
    rows, w, ways = [1] + [0] * (k or 0), 1, 0
    for t, p in enumerate(parts, 1):
        # (at most prod (n/p + 1) ways for the parts so far, t^k ways to choose k of t, and 2^(4 sqrt n) partitions at all)
        ways += (n // p + 1).bit_length()
        need = min(ways, 4 * _math.isqrt(n) + 4, ways if k is None else k * t.bit_length()) + 1
        if need > w:
            rows, w = [_spread(r, w, max(need, 2 * w), n) for r in rows], max(need, 2 * w)
        mask = (1 << (n + 1) * w) - 1
        if k is None:
            q = p
            while q <= n:  # (1/(1 - x^p) = (1 + x^p)(1 + x^2p)(1 + x^4p) ...)
                rows[0] = (rows[0] + (rows[0] << q * w)) & mask
                q *= 2
        else:
            for j in range(1, k + 1):
                if rows[j - 1]:
                    rows[j] = (rows[j] + (rows[j - 1] << p * w)) & mask
        _room(name, rows[-1] >> n * w)
    return rows[-1] >> n * w


def _room_for_parts(name, count, each):
    """Refuse count partitions of at least `each` parts when their parts together are too many."""
    if count * each > _ENTRIES_MAX:
        raise MagmaError("partitions of more than %d parts in all are not supported yet" % _ENTRIES_MAX, "'%s'" % name)
    return count


def _spread(r, w, to, n):
    """The n + 1 slots of w bits of r, in slots of `to` bits: halved again and again."""
    def go(r, m):
        if not r or m == 1:
            return r
        h = m // 2
        return go(r & ((1 << h * w) - 1), h) | go(r >> h * w, m - h) << h * to
    return go(r, n + 1)


def _walk(n, k, choices):
    """The partitions made of one choice of a part after another, choices(state, m, j) giving (part, next state), for
    the rest m into j parts (None: any number); by a stack of its own, as a partition can have thousands of parts."""
    if n == 0:
        return _m._seq([MSeq([], _m._ZZ)] if not k else [])
    out, cur, stack = [], [], [(n, k, choices(None, n, k))]
    while stack:
        m, j, it = stack[-1]
        step = next(it, None)
        if step is None:
            stack.pop()
            if cur:
                cur.pop()
            continue
        part, state = step
        if part == m:
            out.append(_m._seq(cur + [part]))
            continue
        cur.append(part)
        j = None if j is None else j - 1
        stack.append((m - part, j, choices(state, m - part, j)))
    return _m._seq(out)


def Partitions(*args):
    _want("Partitions", args, "n", "nn")
    n = args[0]
    if n < 0:
        raise _arg_error("Partitions", "Argument 1 is not non-negative")
    k = args[1] if len(args) == 2 else None
    if k is not None and k < 0:
        raise _arg_error("Partitions", "Argument 2 (%d) is not small and non-negative" % k)
    if k is None:
        # (p(n) grows with n: what p(100) has is past the room already)
        _room("Partitions", _count_partitions(min(n, 100)))
        return _walk(n, None, lambda last, m, j: ((p, p) for p in range(min(last or m, m), 0, -1)))
    if n and not 0 < k <= n:
        return _m._seq([])
    if n:
        # (n into k parts: n - k into at most k, or by the conjugate into parts of at most k)
        most = min(k, n - k)
        _room("Partitions", _count_partitions(100) if most >= 100 else 0)
        _room_for_parts("Partitions", _part_counts("Partitions", n - k, range(1, most + 1)), k)
    return _walk(n, k, lambda last, m, j: ((p, p) for p in range(min(last or m, m - j + 1), (m - 1) // j, -1)))


def RestrictedPartitions(*args):
    name = "RestrictedPartitions"
    _want(name, args, "nE", "nnE")
    n, s = args[0], args[-1]
    if n < 0:
        raise _arg_error(name, "Argument 1 is not non-negative")
    if not all(_int(x) and 0 < x < 1 << 30 for x in s):
        raise _arg_error(name, "Set elements must be positive single integers")
    k = args[1] if len(args) == 3 else None
    if k is not None and k < 0:
        raise _arg_error(name, "Argument 2 (%d) is not small and non-negative" % k)
    parts = sorted(x for x in s if x <= n)
    g = _math.gcd(*parts)
    if n and (not parts or n % g or k is not None and not parts[0] * k <= n <= parts[-1] * k):
        return _m._seq([])
    if not n or not _room_for_parts(name, _part_counts(name, n // g, [p // g for p in parts], k), n // parts[-1] if k is None else k):
        return _walk(n, k, lambda *_: iter(()))
    # (ends[t][j]: the bits m for which m is a sum of the first t parts, of j of them with k: so no choice is a dead end)
    mask, ends = (1 << n + 1) - 1, [[1] + [0] * (k or 0)]
    for p in parts:
        row = list(ends[-1])
        if k is None:
            q = p
            while q <= n:
                row[0] |= row[0] << q & mask
                q *= 2
        else:
            for j in range(1, k + 1):
                row[j] |= row[j - 1] << p & mask
        ends.append(row)

    def choices(t, m, j):
        for t in range(len(parts) if t is None else t, 0, -1):
            p = parts[t - 1]
            if p <= m and ends[t][0 if j is None else j - 1] >> m - p & 1:
                yield p, t
    return _walk(n, k, choices)


# ---- sequences and sets

def _like(s, items):
    return _m._carry(MSeq(items, _m._declared(s)), s)


def Rotate(*args):
    """S with its entries moved n places to the right, round the end."""
    _want("Rotate", args, "Sn")
    s, n = args
    _m._complete(s, "Rotate", "Sequence 1 must be complete")
    size = s.size() if isinstance(s, MRange) else len(s)
    n = -n % size if size else 0
    if not n:
        return s  # (a range moved by nothing stays one)
    _room("Rotate", size if isinstance(s, MRange) else 0)
    items = list(s)
    return _like(s, items[n:] + items[:n])


def Partition(*args):
    _want("Partition", args, "Sn", "SS")
    s, p = args
    if not len(s) if not isinstance(s, MRange) else not s.size():
        raise _arg_error("Partition", "Sequence argument 1 must be non-empty")
    size = s.size() if isinstance(s, MRange) else len(s)
    if _int(p):
        if p <= 0:
            raise _arg_error("Partition", "Argument 2 must be > 0")
        if size % p:
            raise _arg_error("Partition", "Argument 2 must be a divisor of sequence length")
        _room("Partition", size // p)
        lengths = [p] * (size // p)
    else:
        if not (p.size() if isinstance(p, MRange) else len(p)):
            raise _arg_error("Partition", "Sequence argument 2 must be non-empty")
        if not _is_int_seq(p):
            raise _bad_types("Partition", args)
        _room("Partition", p.size() if isinstance(p, MRange) else 0)
        lengths = list(p)
        if any(x <= 0 for x in lengths) or sum(lengths) != size:
            raise _arg_error("Partition", "Illegal sequence 2")
    _m._complete(s, "Partition", "Sequence 1 must be complete")
    items, out, at = None if isinstance(s, MRange) else list(s), [], 0
    for n in lengths:
        # (a piece of a range is a range, printed as one, but for a single number; its ends are computed, not listed)
        out.append(MRange(s[at], s[at + n - 1], s.c) if isinstance(s, MRange) and n > 1 else _like(s, [s[at]] if isinstance(s, MRange) else items[at:at + n]))
        at += n
    return _m._seq(out)


def _tuples(name, args, make, count):
    s = args[0]
    items = list(s)
    if len(args) == 2:
        _least(name, 2, args[1], 0)
    k = args[1] if len(args) == 2 else len(items)
    _room(name, count(len(items), k))
    u = _m._declared(s)
    return _m._set([MSeq(t, u) if u is not None or not t else _m._seq(list(t)) for t in make(items, k)])


def Subsequences(*args):
    """The sequences of length k with entries from the set S."""
    _want("Subsequences", args, "En")

    def count(n, k):
        return n if n < 2 and k else n ** min(k, 64)
    return _tuples("Subsequences", args, lambda s, k: _it.product(s, repeat=k), count)


def Permutations(*args):
    """The sequences of k different elements of the set S (of all of them)."""
    _want("Permutations", args, "E", "En")
    return _tuples("Permutations", args, _it.permutations, lambda n, k: _math.perm(n, k) if n <= 1000 or k < 3 else n ** 3 if k <= n else 0)


# ---- strings

def Split(*args):
    """The pieces of S between the characters of D (a newline): a run of them separates once, and one at the start
    leaves an empty piece before it."""
    _want("Split", args, "s", "ss")
    s, d = args[0], args[1] if len(args) == 2 else "\n"
    out, cur = [], []
    for c in s:
        if c not in d:
            cur.append(c)
        elif cur or not out:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return MSeq(out)


def Substring(*args):
    _want("Substring", args, "snn")
    s, n, k = args
    if not 1 <= n <= len(s):
        raise _arg_error("Substring", "Argument 2 (%d) should be in the range [1 .. %d]" % (n, len(s)))
    _least("Substring", 3, k, 0)
    return s[n - 1:n - 1 + k]


def StringToCode(*args):
    _want("StringToCode", args, "s")
    if not args[0]:
        raise _arg_error("StringToCode", "Argument 1 is not non-empty")
    return args[0].encode()[0]


def CodeToString(*args):
    _want("CodeToString", args, "n")
    n = args[0]
    if not 1 <= n <= 255:
        raise _arg_error("CodeToString", "Value for code number (%d) should be in the range [1..255]" % n)
    if n > 127:
        raise MagmaError("CodeToString of a code above 127 is not supported yet", "'CodeToString'")
    return chr(n)


# ---- time

def _seconds(name, args, now):
    if args and not (len(args) == 1 and (_KINDS["q"](args[0]) or _KINDS["r"](args[0]))):
        raise _bad_types(name, args)
    ms = round(now * 1000)
    if args:
        t = args[0]
        ms = max(0, round(now * 1000 - float(str(t)) * 1000 if isinstance(t, MReal) else now * 1000 - float(t) * 1000))
    # (printed with three decimals, as Magma's)
    return MReal.of(_Fraction(ms, 1000), len(str(ms // 1000)) - (ms < 1000) + 3)


def Realtime(*args):
    return _seconds("Realtime", args, _time.time())


def Cputime(*args):
    return _seconds("Cputime", args, _time.process_time())
