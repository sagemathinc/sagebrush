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


def _partitions(name, n, parts, k=None):
    """The partitions of n into parts from a decreasing list (into k of them), the largest first."""
    # (can[i][m]: how many there are of m with parts from i on; with k, of m into j parts: no branch is empty, and
    # their number is known before any is made)
    out, cur = [], []
    memo = {}

    def count(i, m, j):
        if m == 0:
            return int(j in (None, 0))
        if i == len(parts) or j == 0:
            return 0
        key = (i, m, j)
        if key not in memo:
            memo[key] = count(i + 1, m, j) + (count(i, m - parts[i], None if j is None else j - 1) if parts[i] <= m else 0)
        return memo[key]

    todo = [(0, n, k)]
    # (filled from the last part on and by m upwards, so that count nests no deeper than one step)
    for i in range(len(parts) - 1, -1, -1):
        for m in range(1, n + 1):
            for j in ((None,) if k is None else range(k + 1)):
                count(i, m, j)
    _room(name, count(0, n, k))

    def walk(i, m, j):
        while True:
            if m == 0:
                if j in (None, 0):
                    out.append(_m._seq(list(cur)) if cur else MSeq([], _m._ZZ))
                return
            while i < len(parts) and (parts[i] > m or not count(i, m - parts[i], None if j is None else j - 1)):
                i += 1
            if i == len(parts) or j == 0:
                return
            cur.append(parts[i])
            yield i, m - parts[i], None if j is None else j - 1
            cur.pop()
            i += 1

    # (a stack of the walks, not Python's: a partition can have thousands of parts)
    stack = [walk(*todo[0])]
    while stack:
        step = next(stack[-1], None)
        if step is None:
            stack.pop()
        else:
            stack.append(walk(*step))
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
    return _partitions("Partitions", n, list(range(n, 0, -1)), k)


def RestrictedPartitions(*args):
    _want("RestrictedPartitions", args, "nE", "nnE")
    n, s = args[0], args[-1]
    if n < 0:
        raise _arg_error("RestrictedPartitions", "Argument 1 is not non-negative")
    if not all(_int(x) and 0 < x < 1 << 30 for x in s):
        raise _arg_error("RestrictedPartitions", "Set elements must be positive single integers")
    k = args[1] if len(args) == 3 else None
    if k is not None and k < 0:
        raise _arg_error("RestrictedPartitions", "Argument 2 (%d) is not small and non-negative" % k)
    return _partitions("RestrictedPartitions", n, sorted((x for x in s if x <= n), reverse=True), k)


# ---- sequences and sets

def _like(s, items):
    return _m._carry(MSeq(items, _m._declared(s)), s)


def Rotate(*args):
    """S with its entries moved n places to the right, round the end."""
    _want("Rotate", args, "Sn")
    s, n = args
    _m._complete(s, "Rotate", "Sequence 1 must be complete")
    items = list(s)
    if not items:
        return s
    n = -n % len(items)
    return _like(s, items[n:] + items[:n]) if n else s  # (a range moved by nothing stays one)


def Partition(*args):
    _want("Partition", args, "Sn", "SS")
    s, p = args
    if not len(s) if not isinstance(s, MRange) else not s.size():
        raise _arg_error("Partition", "Sequence argument 1 must be non-empty")
    items = list(s)
    if _int(p):
        if p <= 0:
            raise _arg_error("Partition", "Argument 2 must be > 0")
        if len(items) % p:
            raise _arg_error("Partition", "Argument 2 must be a divisor of sequence length")
        lengths = [p] * (len(items) // p)
    else:
        lengths = list(p)
        if not lengths:
            raise _arg_error("Partition", "Sequence argument 2 must be non-empty")
        if not _is_int_seq(p):
            raise _bad_types("Partition", args)
        if any(x <= 0 for x in lengths) or sum(lengths) != len(items):
            raise _arg_error("Partition", "Illegal sequence 2")
    _m._complete(s, "Partition", "Sequence 1 must be complete")
    out, at = [], 0
    for n in lengths:
        # (a piece of a range is a range, printed as one, but for a single number)
        out.append(MRange(items[at], items[at + n - 1], s.c) if isinstance(s, MRange) and n > 1 else _like(s, items[at:at + n]))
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
