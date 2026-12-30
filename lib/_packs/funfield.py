"""The kernels of function fields over finite fields (engine/algos-funfield): places of a degree, bad places of curves."""

import numpy as np
import _algos


def fits(k):
    """Whether the constant field k is one for the kernels: fewer than 2^64 elements."""
    return int(k.order()) < 2 ** 64


def _words(xs):
    """Numbers below 2^64 as pairs of uint32, the low one first."""
    out = []
    for x in xs:
        x = int(x)
        out += (x & 0xffffffff, x >> 32)
    return np.array(out, dtype=np.uint32)


def _numbers(a):
    a = a.tolist()
    return [a[i] | a[i + 1] << 32 for i in range(0, len(a), 2)]


def _field(k):
    # (a prime field with a modulus of its own: any linear one says the same)
    g = [0, 1] if k.is_prime_field() else [int(c) for c in k.modulus().list()]
    return _words([k.characteristic()] + g)


def _index(k):
    """The kernels' number of a constant: c_0 + c_1 p + ..."""
    return int if k.is_prime_field() else lambda c: int(c.to_integer())


def _constant(k):
    if k.is_prime_field():
        return k
    p, gen = int(k.characteristic()), k.gen()

    def made(n):
        c, power = k(0), k(1)
        while n:
            c += int(n % p) * power
            power *= gen
            n //= p
        return c
    return made


def places(k, d):
    """The lower coefficients of the monic irreducible polynomials of degree d over k, a list for each, piece by piece."""
    made, field, start = _constant(k), _field(k), np.zeros(0, dtype=np.uint32)
    known = {}
    while True:
        found, start = _algos.call("funfield", "places", (field, start), (d, 1 << 16))
        for row in found:
            yield [known[n] if n in known else known.setdefault(n, made(n)) for n in _numbers(row)]
        if not len(start):
            return


KINDS = ("I%d", "II", "III", "IV", "I%d*", "IV*", "III*", "II*")


def bad_places(k, curves):
    """For each curve (the numerators and denominators of a1, a2, a3, a4, a6, as lists of constants) None if its discriminant
    is 0, else a list of (polynomial's lower coefficients or None at infinity, type, f, c, split, v(disc)), split
    True or False for multiplicative reduction and else None."""
    # (in pieces: what a call may need grows with all of its coefficients)
    out, piece, size = [], [], 0
    for a in curves:
        n = sum(map(len, a))
        if piece and size + n > 1 << 14:
            out += _bad_places(k, piece)
            piece, size = [], 0
        piece.append(a)
        size += n
    return out + _bad_places(k, piece) if piece else out


def _bad_places(k, curves):
    index, made = _index(k), _constant(k)
    lengths = [len(f) for a in curves for f in a]
    words = _words([index(c) for a in curves for f in a for c in f])
    rows, polys, singular = _algos.call("funfield", "curves", (_field(k), np.array(lengths, dtype=np.uint32), words), (max(sum(map(len, a)) for a in curves),))
    out = [None if s else [] for s in singular.tolist()]
    polys, at = _numbers(polys), 0
    for i, kind, n, f, c, split, v, d in rows.tolist():
        place = [made(x) for x in polys[at:at + d]] if d else None
        at += d
        name = KINDS[kind]
        out[i].append((place, name % n if "%" in name else name, f, c, (None, True, False)[split], v))
    return out
