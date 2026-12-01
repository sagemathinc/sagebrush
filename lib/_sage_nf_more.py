"""The number fields' less used half, loaded the first time it is needed:
text as they read it (an integer as Sage's Integer reads it, for an order,
a degree or a cyclotomic tuple's entries; a rational as primes_above reads
it, the value of an expression of numbers), and the powers of prime ideals
that are not rational ideals."""

import re
from fractions import Fraction

def text_integer(x):
    """The integer text (or bytes) x writes as Sage's Integer reads it, None
    for other text: up to a NUL, underscores dropped anywhere, a sign, then
    decimal digits or digits after a base prefix ('0x3', '0b11', '0o3'),
    ASCII blanks ignored after the sign and among the digits ('_3' and
    '2__0' are 3 and 20; '3.0', '1/1' and a non-ASCII digit are not
    integers).

    EXAMPLES::

        sage: from _sage_nf_more import text_integer
        sage: [text_integer(t) for t in ['_3', '2__0', b'0x_3', ' - 1 2', '3.0', '1/1', '0 x3']]
        [3, 20, 3, -12, None, None, None]
    """
    if isinstance(x, (bytes, bytearray)):
        try:
            # (up to a NUL first, as Sage reads it: b'3\x00\xff' is 3)
            x = bytes(x).split(b"\0")[0].decode("ascii")
        except UnicodeDecodeError:
            return None
    # (one pass, never a regular expression: three runs of blanks that touch
    # backtrack in cubic time on a long blank text)
    s = x.split("\0")[0].replace("_", "")
    blank = " \t\n\r\f\v"
    i, n = 0, len(s)
    while i < n and s[i] in blank:
        i += 1
    sign = ""
    if i < n and s[i] in "+-":
        sign, i = s[i], i + 1
        while i < n and s[i] in blank:
            i += 1
    base = 10
    if s[i:i + 2] in ("0x", "0X", "0b", "0B", "0o", "0O"):
        base, i = {"x": 16, "b": 2, "o": 8}[s[i + 1].lower()], i + 2
    digits = "".join(c for c in s[i:] if c not in blank)
    ok = "0123456789abcdefghijklmnopqrstuvwxyz"[:base]
    ok += ok.upper()
    if not digits or any(c not in ok for c in digits):
        return None
    return int(sign + digits, base)


def integer_literal(x):
    """Text as Sage's Integer reads it; other text is refused."""
    v = text_integer(x)
    if v is None:
        raise TypeError("unable to convert %r to an integer" % (x,))
    return v


# (Sage's numbers: integers with base prefixes and leading zeros, decimals
# with exponents, single underscores between digits; then the operators)
_TOKEN = re.compile(r"""
    (?P<blank>[ \t\n\r\f\v]+)
  | (?P<int>0[xX](?:_?[0-9a-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+)
  | (?P<dec>(?:\d(?:_?\d)*)?\.\d(?:_?\d)*(?:[eE][+-]?\d(?:_?\d)*)?
           |\d(?:_?\d)*\.(?:[eE][+-]?\d(?:_?\d)*)?
           |\d(?:_?\d)*[eE][+-]?\d(?:_?\d)*)
  | (?P<num>0*[1-9](?:_?\d)*|0+)
  | (?P<name>[A-Za-z_]\w*)
  | (?P<op>\*\*|//|[-+*/^()])
""", re.VERBOSE | re.ASCII)


def _bits(q):
    # (the larger of a rational's numerator and denominator, in bits)
    q = Fraction(q)
    return max(abs(q.numerator).bit_length(), q.denominator.bit_length())


def _name(q):
    # (a number for a message: in full when small, else by its size, never
    # str() of a huge one, which Python refuses past 4300 digits)
    b = _bits(q)
    return str(q) if b <= 64 else "a %d-bit number" % b


def _combine(op, v, w):
    """v op w, its result admitted first: about bits(v) + bits(w) for a
    product, a quotient or a sum of rationals, the larger and one for a
    sum of integers, bits(v) for an integer quotient."""
    bv, bw = _bits(v), _bits(w)
    if op in "+-" and isinstance(v, int) and isinstance(w, int):
        bits = max(bv, bw) + 1
    elif op == "//" and isinstance(v, int) and isinstance(w, int):
        bits = bv
    else:
        bits = bv + bw + 1
    _guard("The result of %s %s %s" % (_name(v), op, _name(w)), (bits + 7) // 8)
    if op == "*":
        return v * w
    if op in "+-":
        return v + w if op == "+" else v - w
    if w == 0:
        raise ZeroDivisionError("rational division by zero")
    if op == "//" and isinstance(v, int) and isinstance(w, int):
        # (an integer quotient is floored, as Sage's 7 // 3; in QQ, a
        # field, it is the quotient)
        return v // w
    return Fraction(v) / w


def _guard(what, need):
    import _capacity
    import _memguard
    limit = _capacity.heap_figure() // 4
    if need > limit:
        raise _memguard.memory_guard(what, need, limit, "one number")


def _decimal(t):
    # (a decimal literal exactly, its exponent admitted first: '1e300000000'
    # would be a number of 10^9 bits; leading zeros in it are no size)
    t = t.replace("_", "")
    mant, _, ex = t.lower().partition("e")
    if ex:
        digits = ex.lstrip("+-").lstrip("0")
        e = int(digits or "0") if len(digits) <= 18 else 10 ** 18
        _guard("The rational %s" % (t[:40],), ((e + len(mant)) * 3322 // 1000 + 7) // 8)
    return Fraction(t)


def _tokens(s):
    out, i = [], 0
    while i < len(s):
        m = _TOKEN.match(s, i)
        if m is None:
            raise SyntaxError("invalid syntax")
        i = m.end()
        kind = m.lastgroup
        if kind == "name":
            raise NameError("name %r is not defined" % (m.group(),))
        if kind != "blank":
            out.append((kind, m.group()))
    return out


def rational_text(x):
    """Text as Sage's primes_above reads it: the value of an expression of
    numbers, + - * / // ** ^ and parentheses, exactly ('7/-3', '0x7/0x3',
    '7.0', '1e3', '2^3'); refused otherwise, with Python's SyntaxError or
    NameError, as Sage.  A decimal exponent, a power and each operation's
    result are admitted before they are made, a typed memory guard.  (Its
    examples are primes_above's.)"""
    if isinstance(x, (bytes, bytearray)):
        x = bytes(x).decode("ascii", "replace")
    toks = _tokens(x)
    pos = [0]

    def peek():
        return toks[pos[0]][1] if pos[0] < len(toks) else None

    def take():
        pos[0] += 1
        return toks[pos[0] - 1]

    def atom():
        if peek() == "(":
            take()
            v = expr()
            if peek() != ")":
                raise SyntaxError("invalid syntax")
            take()
            return v
        if pos[0] >= len(toks) or toks[pos[0]][0] == "op":
            raise SyntaxError("invalid syntax")
        kind, t = take()
        if kind == "dec":
            return _decimal(t)
        return int(t.replace("_", ""), 0) if kind == "int" else int(t.replace("_", "").lstrip("0") or "0")

    def power():
        b = atom()
        if peek() in ("**", "^"):
            take()
            e = unary()
            if isinstance(e, Fraction):
                if e.denominator != 1:
                    raise TypeError("unable to convert %r to a rational" % (x,))
                e = int(e)
            if b not in (0, 1, -1):
                # (|b|^e's numerator and denominator, about |e| bits(b))
                bits = max(abs(Fraction(b).numerator).bit_length(), Fraction(b).denominator.bit_length())
                _guard("The power %s^%s" % (_name(b), _name(e)), (abs(e) * bits + 7) // 8)
            if e < 0:
                if b == 0:
                    raise ZeroDivisionError("rational division by zero")
                return Fraction(1) / Fraction(b) ** -e
            return b ** e
        return b

    def unary():
        if peek() in ("+", "-"):
            sign = take()[1]
            v = unary()
            return -v if sign == "-" else v
        return power()

    def term():
        v = unary()
        while peek() in ("*", "/", "//"):
            op = take()[1]
            v = _combine(op, v, unary())
        return v

    def expr():
        v = term()
        while peek() in ("+", "-"):
            op = take()[1]
            v = _combine(op, v, term())
        return v

    if not toks:
        raise SyntaxError("invalid syntax")
    v = expr()
    if pos[0] != len(toks):
        raise SyntaxError("invalid syntax")
    return v


def ideal_factors(I):
    """The prime factorization of an ideal as {prime's key: exponent}, None
    for the zero ideal."""
    from _sage_nf import NumberFieldIdeal, PrimeIdeal
    if isinstance(I, NumberFieldIdeal):
        if I._n == 0:
            return None
        return {P._key(): e for P, e in I.factor()}
    if isinstance(I, PrimeIdeal):
        return {I._key(): 1}
    return {I._P._key(): I._k}


class PrimeIdealPower:
    """P^k for a prime ideal P and k other than 0 and 1 that is not a rational
    ideal: its norm and factorization, equal to any ideal with the same
    factorization.  (Printed by its factorization; Sage prints a generator.)

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^2 + 5); P = K.prime_above(3)
        sage: Q = P^2; Q.norm(), Q.factor(), Q == P^2, Q == K.ideal(9)
        (9, (Fractional ideal (3, a + 1))^2, True, False)
    """

    def __init__(self, P, k):
        self._P, self._k, self._K = P, k, P._K

    def __repr__(self):
        return "(%r)^%d" % (self._P, self._k)

    def number_field(self):
        return self._K

    def norm(self):
        from _sage_nf import _sa
        n = int(self._P.norm())
        ideal_power_admit(n, abs(self._k))
        return _sa().QQ(n) ** self._k

    absolute_norm = norm

    def factor(self):
        from _sage_nf import IdealFactorization
        return IdealFactorization([(self._P, self._k)])

    def is_prime(self):
        return False

    def __pow__(self, e):
        # (an integer, True too, as Sage's (Q^2)^True)
        if not isinstance(e, int):
            from _sage_nf import _sa
            raise TypeError("unsupported operand parent(s) for ^: 'Monoid of ideals of %s' and '%s'" % (self._K, _sa().parent(e)))
        return self._P ** (self._k * int(e))

    def __eq__(self, other):
        from _sage_nf import NumberFieldIdeal, PrimeIdeal
        if not isinstance(other, (NumberFieldIdeal, PrimeIdeal, PrimeIdealPower)) or other._K is not self._K:
            return False
        return ideal_factors(other) == ideal_factors(self)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(frozenset(ideal_factors(self).items()))


def ideal_power_admit(n, e):
    """Admit (n)^e's generator, about e log2(n) bits, against a quarter of
    the memory figure, before it is computed."""
    if n <= 1:
        # ((0)^e and (1)^e stay small)
        return
    import _capacity
    import _memguard
    need, limit = (e * max(1, n.bit_length()) + 7) // 8, _capacity.heap_figure() // 4
    if need > limit:
        raise _memguard.memory_guard("The ideal (%s)^%s" % (_name(n), _name(e)), need, limit, "one ideal")
