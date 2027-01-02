"""Coding theory, as in Sage: linear codes (LinearCode, Hamming, Golay,
generalized Reed-Solomon and random codes), the encoder/decoder/channel
framework (AbstractCode, AbstractLinearCode, Encoder, Decoder, Channel),
syndrome, nearest neighbor, information set, Gao, Berlekamp-Welch and
error-erasure decoding, channels, linear rank metric codes; linear feedback
shift registers and Berlekamp-Massey; classical cryptosystems."""

import itertools
import math
import operator as _operator
import random as _random


def _sa():
    import sage_all
    return sage_all


def _vector(F, xs):
    return _sa().vector(F, list(xs))


def _matrix(F, rows):
    return _sa().matrix(F, [list(r) for r in rows])


def _field_name(F):
    return "GF(%s)" % (F.order() if hasattr(F, "order") else "+Infinity")


def _frozen(M):
    """An immutable copy of a matrix, as the codes return them in Sage (setting an entry of one
    changed the code: a generator matrix entry set to 0 changed its encodings)."""
    if hasattr(M, "is_immutable") and M.is_immutable():
        return M
    M = M.__copy__()
    if hasattr(M, "set_immutable"):
        M.set_immutable()
    return M


def _field_digit(F, i, p, z):
    """The element with base-p digits i in powers of the multiplicative generator."""
    if i < p:
        return F(i)
    value, power = F(i % p), z
    i //= p
    while i:
        value += F(i % p) * power
        i //= p
        power *= z
    return value


def _codeword_generator(F):
    # (Sage orders codewords by its multiplicative generator; for a modulus whose root isn't primitive,
    # Sage's choice follows no rule visible from outside -- GF(9) with a^2 = -1 gives 2*a + 2, ours a + 1 --
    # so the order there can differ; every default field agrees)
    return F.multiplicative_generator()


def _elements(F):
    """Field elements in codeword order, with the constant coefficient varying fastest."""
    from _sage_ffmat import _admit_vector
    q, p = int(F.order()), int(F.characteristic())
    _admit_vector(F, q)
    z = _codeword_generator(F) if q != p else None
    return [_field_digit(F, i, p, z) for i in range(q)]


def _has_order(element, n):
    return element ** n == 1 and all(element ** (n // p) != 1 for p, _ in _sa().ZZ(n).factor())


def _in_vector_space(v, field, length):
    from _sage_ffmat import _vec_base
    base = _vec_base(v)
    if base is None or len(v) != length:
        return False
    # (a vector over a ring that coerces into the field, GF(2) for a code over GF(4), is accepted, as
    # Sage's; only the field itself and ZZ were)
    return base == field or base is _sa().ZZ or bool(field.has_coerce_map_from(base))


def _messages(F, k):
    """All vectors of F^k, the first coordinate varying fastest."""
    els = _elements(F)
    for t in itertools.product(els, repeat=k):
        yield list(reversed(t))


def format_interval(t):
    """'a' or 'between a and b' for an integer or a pair.

    EXAMPLES::

        sage: from sage.coding.channel import format_interval
        sage: format_interval((2, 2)), format_interval((1, 3))
        ('2', 'between 1 and 3')
    """
    if isinstance(t, (tuple, list)):
        if t[0] == t[1]:
            return str(t[0])
        return "between %s and %s" % (t[0], t[1])
    return str(t)


# --------------------------------------------------------- the framework

class AbstractCode:
    """A code: a set of words of a given length, with registered encoders
    and decoders (subclasses define __iter__ and __contains__).

    EXAMPLES::

        sage: from sage.coding.abstract_code import AbstractCode; C = codes.HammingCode(GF(2), 3); isinstance(C, AbstractCode)
        True
    """

    _registered_encoders = {}
    _registered_decoders = {}

    def __init__(self, length, default_encoder_name=None, default_decoder_name=None, metric="Hamming"):
        self._length = int(length)
        self._default_encoder_name = default_encoder_name
        self._default_decoder_name = default_decoder_name
        self._metric = metric
        self._encoder_cache = {}
        self._decoder_cache = {}

    def __repr__(self):
        if hasattr(self, "_repr_"):
            return self._repr_()
        return "Code of length %d" % self._length

    def length(self):
        """The length.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).length()
            7
        """
        return _sa().Integer(self._length)

    def metric(self):
        """The metric.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.metric()
            'Hamming'
        """
        return self._metric

    def list(self):
        """The words (for small codes).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).list()[:3]
            [(0, 0, 0, 0, 0, 0, 0), (1, 0, 0, 0, 0, 1, 1), (0, 1, 0, 0, 1, 0, 1)]
        """
        return list(iter(self))

    def __len__(self):
        return len(self.list())

    @classmethod
    def add_encoder(cls, name, encoder):
        """Register an encoder class under a name.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); MyCode = type('MyCode', (type(C),), {}); MyCode.add_encoder('Sys2', type(C.encoder())); 'Sys2' in MyCode(GF(2), 3).encoders_available(), 'Sys2' in C.encoders_available()  # sagebrush only
            (True, False)
        """
        cls._registered_encoders = dict(cls._registered_encoders)
        cls._registered_encoders[name] = encoder

    @classmethod
    def add_decoder(cls, name, decoder):
        """Register a decoder class under a name.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); MyCode = type('MyCode', (type(C),), {}); MyCode.add_decoder('NN2', type(C.decoder('NearestNeighbor'))); 'NN2' in MyCode(GF(2), 3).decoders_available(), 'NN2' in C.decoders_available()  # sagebrush only
            (True, False)
        """
        cls._registered_decoders = dict(cls._registered_decoders)
        cls._registered_decoders[name] = decoder

    def encoders_available(self, classes=False):
        """The names of the registered encoders.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:8], 3).encoders_available()
            ['EvaluationPolynomial', 'EvaluationVector', 'Systematic']
        """
        if classes:
            return dict(self._registered_encoders)
        return sorted(self._registered_encoders)

    def decoders_available(self, classes=False):
        """The names of the registered decoders.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).decoders_available()
            ['InformationSet', 'NearestNeighbor', 'Syndrome']
        """
        if classes:
            return dict(self._registered_decoders)
        return sorted(self._registered_decoders)

    def encoder(self, encoder_name=None, *args, **kwargs):
        """The encoder of the given name (the default one if None).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).encoder()
            Systematic encoder for [7, 4] Hamming Code over GF(2)
        """
        name = self._default_encoder_name if encoder_name is None else encoder_name
        if name not in self._registered_encoders:
            raise ValueError("There is no Encoder named '%s'. The known Encoders are: %s" % (name, self.encoders_available()))
        key = (name, args, tuple(sorted(kwargs.items())))
        if key not in self._encoder_cache:
            self._encoder_cache[key] = self._registered_encoders[name](self, *args, **kwargs)
        return self._encoder_cache[key]

    def decoder(self, decoder_name=None, *args, **kwargs):
        """The decoder of the given name (the default one if None).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).decoder()
            Syndrome decoder for [7, 4] Hamming Code over GF(2) handling errors of weight up to 1
        """
        name = self._default_decoder_name if decoder_name is None else decoder_name
        if name not in self._registered_decoders:
            raise ValueError("There is no Decoder named '%s'. The known Decoders are: %s" % (name, self.decoders_available()))
        key = (name, args, tuple(sorted(kwargs.items())))
        if key not in self._decoder_cache:
            self._decoder_cache[key] = self._registered_decoders[name](self, *args, **kwargs)
        return self._decoder_cache[key]

    def encode(self, word, encoder_name=None, *args, **kwargs):
        """Encode a message.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.encode(vector(GF(2), [1, 0, 1, 1]))
            (1, 0, 1, 1, 0, 1, 0)
        """
        return self.encoder(encoder_name, *args, **kwargs).encode(word)

    __call__ = encode

    def unencode(self, c, encoder_name=None, nocheck=False, **kwargs):
        """The message of a codeword.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.unencode(vector(GF(2), [1, 0, 1, 1, 0, 1, 0]))
            (1, 0, 1, 1)
        """
        E = self.encoder(encoder_name, **kwargs)
        return E.unencode(c, nocheck)

    def decode_to_code(self, word, decoder_name=None, *args, **kwargs):
        """Decode a received word to a codeword.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decode_to_code(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]), "Syndrome")
            (1, 1, 0, 1, 0, 0, 1)
        """
        return self.decoder(decoder_name, *args, **kwargs).decode_to_code(word)

    def decode_to_message(self, word, decoder_name=None, *args, **kwargs):
        """Decode a received word to a message.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decode_to_message(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 1, 0, 1)
        """
        return self.unencode(self.decode_to_code(word, decoder_name, *args, **kwargs))

    def random_element(self, *args, **kwds):
        """A random codeword.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.random_element() in C
            True
        """
        E = self.encoder()
        return E.encode(E.message_space().random_element())


class Encoder:
    """An encoder: a bijection between a message space and a code.

    EXAMPLES::

        sage: C = codes.HammingCode(GF(2), 3); E = C.encoder(); E
        Systematic encoder for [7, 4] Hamming Code over GF(2)
        sage: E.message_space()
        Vector space of dimension 4 over Finite Field of size 2
    """

    def __init__(self, code):
        self._code = code

    def __repr__(self):
        if hasattr(self, "_repr_"):
            return self._repr_()
        return "Encoder for %s" % (self._code,)

    def code(self):
        """The code.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).encoder().code()
            [7, 4] Hamming Code over GF(2)
        """
        return self._code

    def message_space(self):
        """The message space (F^k by default).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).encoder().message_space()
            Vector space of dimension 4 over Finite Field of size 2
        """
        C = self._code
        return _sa().VectorSpace(C.base_field(), int(C.dimension()))

    def encode(self, word):
        """The codeword of a message (message times the generator matrix).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).encoder().encode(vector(GF(2), [0, 1, 1, 0]))
            (0, 1, 1, 0, 0, 1, 1)
        """
        F = self._code.base_field()
        if not _in_vector_space(word, F, int(self._code.dimension())):
            raise ValueError("The value to encode must be in %s" % self.message_space())
        if not int(self._code.dimension()):
            # (the zero word of the code's length, as Sage's: a zero-dimensional BCH code's generator matrix
            # is 0 x 0, and the product was the empty word; audit B1407)
            return _vector(F, [F(0)] * int(self._code.length()))
        return _vector(F, _vector(F, word) * self.generator_matrix())

    def unencode_nocheck(self, c):
        """The message of a codeword (no membership check).

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.encoder().unencode_nocheck(vector(GF(2), [1, 0, 1, 1, 0, 1, 0]))
            (1, 0, 1, 1)
        """
        G = self.generator_matrix()
        F = self._code.base_field()
        piv = G.transpose().pivots() if False else None
        # solve m G = c on the pivot columns of the echelon form
        k = G.nrows()
        cols = _info_set(G)
        A = _matrix(F, [[G[i, j] for j in cols] for i in range(k)])
        rhs = _vector(F, [c[j] for j in cols])
        return _vector(F, rhs * A.inverse())

    def unencode(self, c, nocheck=False):
        """The message of a codeword.

        EXAMPLES::

            sage: E = codes.HammingCode(GF(2), 3).encoder(); E.unencode(vector(GF(2), [0, 1, 1, 0, 0, 1, 1]))
            (0, 1, 1, 0)
        """
        if not nocheck and c not in self._code:
            raise EncodingError("Given word is not in the code")
        return self.unencode_nocheck(c)


# Rewritten from public sources: Sage's reference manual (Coding Theory: linear_code_no_metric, bch_code, grs_code),
# printed answers of Sage 10.10, S. Fedorenko, "A simple algorithm for decoding Reed-Solomon codes and its relation
# to the Welch-Berlekamp algorithm" (2005, arXiv cs/0501011, section III), S. Fedorenko, "A simple algorithm for
# decoding both errors and erasures of Reed-Solomon codes" (2008, arXiv 0904.2861, section 3, equation (2)).

_TICK_OPERATIONS = 65536
_CHUNK = 16384

_NOT_DISTINCT = "systematic positions must be a tuple of distinct integers in the range 0 to n-1 where n is the length of the code"
_WRONG_NUMBER = "systematic_positions must be a tuple of length equal to the dimension of the code"
_NOT_INFORMATION_SET = "systematic_positions are not an information set"
_TOO_MANY_ERASURES = "Too many erasures in the received word"
_NOT_ZERO_OR_ONE = "the entries of the erasure vector must be 0 or 1"
_TOO_MANY_ERRORS = "Decoding failed because the number of errors exceeded the decoding radius"


class _Meter:
    """Counts operations and calls tick before more than TICK_OPERATIONS of them have passed since the last call."""

    def __init__(self, tick):
        self.tick, self.used = tick, 0

    def spend(self, operations):
        if self.tick is not None:
            if self.used + operations > _TICK_OPERATIONS:
                self.tick()
                self.used = 0
            self.used += operations


def _add_multiple(target, source, factor, shift, meter):
    """target[i + shift] += factor * source[i] for all i."""
    for start in range(0, len(source), _CHUNK):
        stop = min(start + _CHUNK, len(source))
        meter.spend(2 * (stop - start))
        for i in range(start, stop):
            target[i + shift] = target[i + shift] + factor * source[i]


def _strip(poly, zero):
    while poly and poly[-1] == zero:
        poly.pop()
    return poly


def _product(a, b, zero, meter):
    if not a or not b:
        return []
    out = [zero] * (len(a) + len(b) - 1)
    for i, c in enumerate(a):
        _add_multiple(out, b, c, i, meter)
    return out


def _divide(a, b, zero, meter):
    """(quotient, remainder) of a by b; the last coefficient of b is not zero."""
    rest, top = list(a), len(b) - 1
    quotient = [zero] * max(len(rest) - top, 0)
    for d in range(len(rest) - top - 1, -1, -1):
        meter.spend(2)
        c = rest[d + top] / b[-1]
        if not c == zero:
            quotient[d] = c
            _add_multiple(rest, b, zero - c, d, meter)
    return quotient, _strip(rest[:top], zero)


def _power(x, e, one, meter):
    out = one
    while e:
        meter.spend(2)
        if e & 1:
            out = out * x
        e >>= 1
        if e:
            x = x * x
    return out


# ------------------------------------------------------------ systematic form

def _position(x):
    """x as an int, or None if it is no integer: ints and rationals of denominator 1 only."""
    if isinstance(x, int):
        return int(x)
    try:
        if hasattr(x, "parent") and int(x.parent().characteristic()):
            return None
        parts = [v() if callable(v) else v for v in (x.numerator, x.denominator)]
        v = int(parts[0]) if parts[1] == 1 else None
        return v if v is not None and x == v else None  # (pi has the denominator 1)
    except (AttributeError, TypeError, ValueError):
        return None


def _place(x, n):
    """(value, kind) of a systematic position for a code of length n, value None if it is out of range or no integer.
    Kinds: "" for a good one, "number" for an integral number that is no index (a float), "algebraic" for the
    real and complex algebraic numbers and real intervals.  Read off printed answers: a residue v modulo m counts
    as the integer v if v < n modulo m."""
    if type(x) is not bool and type(x).__name__ in ("bool", "bool_"):  # numpy's, an int in our system
        return None, "number"
    if isinstance(x, int):
        return (int(x) if 0 <= x < n else None), ""
    parent, kind = getattr(x, "parent", None), "number"
    try:
        if callable(parent):
            parent = parent()
            name = str(parent)
            if name.startswith("Complex ") or "-adic " in name:
                return None, kind
            if name.startswith(("Algebraic ", "Real Interval ")):
                kind = "algebraic"
            elif name in ("Integer Ring", "Rational Field", "Symbolic Ring"):
                kind = ""
            p = 0 if kind == "algebraic" else int(parent.characteristic())
            if p:
                if int(parent.order()) != p:  # a larger field: its constants
                    c = [int(a) for a in x.polynomial().list()]
                    v = 0 if not c else c[0] if len(c) == 1 else None
                else:
                    v, kind = int(x), ""
                return (v if v is not None and v % p < n % p else None), kind
        else:
            v = _position(x)
            if v is not None:
                return (v if 0 <= v < n else None), ""
            if not isinstance(x, float):
                return None, kind
        try:
            v = int(x)
        except TypeError:  # constant polynomials and intervals have no int in every system
            v = next((i for i in range(n) if x == i), -1)
        return (v if 0 <= v < n and x == v else None), kind
    except (ArithmeticError, AttributeError, TypeError, ValueError, NotImplementedError):
        return None, kind


def _check_positions(positions, n, k):
    """The systematic positions as a tuple, their entries as given; None if there are none.  Refused: entries
    that are not distinct integers of 0..n-1, and a number of entries other than k."""
    if positions is None or not positions:
        return None
    given = tuple(positions)
    if not given:
        return None
    places = [_place(p, n) for p in given]
    where = [p for p, _ in places]
    plain = [p for p, kind in places if kind != "algebraic"]
    if None in where or len(set(plain)) != len(plain):
        raise ValueError(_NOT_DISTINCT)
    if len(where) != k:
        raise ValueError(_WRONG_NUMBER)
    if any(kind == "algebraic" for _, kind in places):
        raise IndexError("a systematic position must be an integer, not an algebraic number or an interval")
    return given


def _columns(M, js):
    # (matrices over QQ and ZZ have no matrix_from_columns)
    return M.matrix_from_columns(js) if hasattr(M, "matrix_from_columns") else M[:, js]


def _systematic(G, positions):
    """The generator matrix with the row space of the matrix G whose columns at the positions are the unit vectors
    in this order; without positions the reduced echelon form (as many rows as G has).

    A position that is an integral number but no index (1.0) is a TypeError, after the check that the positions
    are an information set.  The result is unique: a generator matrix M with M_P = 1 is G_P^-1 G.  It is the
    echelon form of the matrix with the columns at P put first, if its pivots are these columns."""
    if positions is None:
        return G.echelon_form()
    n = int(G.ncols())
    places = [_place(p, n) for p in positions]
    first = [p for p, _ in places]
    taken = set(first)
    order = first + [j for j in range(n) if j not in taken]
    E = _columns(G, order).echelon_form()
    if [int(j) for j in E.pivots()] != list(range(len(first))):
        raise ValueError(_NOT_INFORMATION_SET)
    if any(kind for _, kind in places):
        raise TypeError("systematic positions must be integers")
    back = [0] * n
    for i, j in enumerate(order):
        back[j] = i
    return _columns(E, back)


# ------------------------------------------------------------------ BCH codes

def _cosets(q, n, start, jump, count):
    """The defining set: all e q^i modulo n for e = start, start + jump, ... (count values), sorted."""
    marked = [False] * n
    for t in range(min(count, n)):
        e = (start + t * jump) % n
        while not marked[e]:
            marked[e] = True
            e = e * q % n
    return [e for e in range(n) if marked[e]]


def _parameter(x, n, name):
    """The offset or the jump size x as an int (printed answers): a whole number that is an int, a float or an
    element of ZZ, QQ, ZZ[x] or a real field, or a residue modulo a multiple of n."""
    if isinstance(x, int):
        return int(x)
    refuse = TypeError("the %s must be an integer" % name)
    parent = getattr(x, "parent", None)
    if not callable(parent):
        if isinstance(x, float) and x == int(x):
            return int(x)
        raise refuse
    parent = parent()
    text = str(parent)
    if text.startswith("Univariate Polynomial Ring") and text.endswith("over Integer Ring"):
        if not x == x[0]:
            raise refuse
        return int(x[0])
    if text not in ("Integer Ring", "Rational Field") and not text.startswith("Real Field"):
        p = int(parent.characteristic()) if text.startswith(("Ring of integers", "Finite Field")) else 0
        if not p or parent.order() != p:
            raise refuse
        if p % n:
            raise ArithmeticError("reduction modulo %d not defined" % n)
        return int(x)
    try:
        v = int(x)
    except (ArithmeticError, TypeError, ValueError):
        raise refuse from None
    if x != v:
        raise refuse
    return v


def _distance(x, n):
    """The designed distance x as an int, 1 <= x <= n.  A residue modulo m is compared with n modulo m (read off
    printed answers)."""
    error, v, top = TypeError("the designed distance must be an integer"), None, n
    if not hasattr(x, "parent") and not isinstance(x, (int, float)):
        raise error
    if hasattr(x, "parent") and not isinstance(x, int):
        try:
            parent = x.parent()
            m = int(parent.characteristic())
            if m and parent.order() == m:
                v, top = int(x), n % m
        except (ArithmeticError, AttributeError, TypeError, ValueError, NotImplementedError):
            pass
    try:
        inside = bool(1 <= (x if v is None else v)) and bool((x if v is None else v) <= top)
    except (TypeError, NotImplementedError):
        raise error from None
    if not inside:
        if v is None and _position(x) is None and not isinstance(x, float) and hasattr(x, "denominator") and 0 < x < n:
            raise error  # 1/2
        raise ValueError("designed_distance must belong to [1, n]")
    v = _position(x) if v is None else v
    if v is None or isinstance(x, float) or (hasattr(x, "parent") and str(x.parent()).startswith(("Algebraic ", "Number Field", "Univariate", "Multivariate"))):
        raise error
    return v


def _check_bch(q, n, delta, offset, jump, tick=None):
    """(n, delta, offset, jump, s) as ints, s the degree of the splitting field of x^n - 1 over the field of q
    elements; or the error for parameters that define no BCH code."""
    if not isinstance(n, int):
        if isinstance(n, str) or not hasattr(n, "__add__"):
            raise TypeError("the length must be an integer")
        raise ValueError("length must be a Python int or a Sage Integer")
    n = int(n)
    if n < 1:
        raise ValueError("designed_distance must belong to [1, n]")
    delta = _distance(delta, n)
    offset = _parameter(offset, n, "offset")
    if math.gcd(n, q) != 1:
        raise ArithmeticError("multiplicative order of %d not defined since it is not a unit modulo %d" % (q % n, n))
    s, x, meter = 1, q % n, _Meter(tick)
    while x != 1 % n:
        meter.spend(1)
        x = x * q % n
        s += 1
    refuse = ValueError("jump_size must be coprime with the order of the multiplicative group of the splitting field")
    if hasattr(jump, "denominator") and str(getattr(jump, "parent", int)()) == "Rational Field" and _position(jump) is None:
        raise refuse
    given, jump = jump, _parameter(jump, n, "jump size")
    # (a residue modulo m is prime to q^s - 1 if it is prime to gcd(q^s - 1, m): printed answers)
    m = 0 if isinstance(given, int) or not hasattr(given, "parent") else int(given.parent().characteristic())
    test = math.gcd(jump, m)
    # gcd(test, q^s - 1) without the large number q^s
    if (test == 0 and (q, s) != (2, 1)) or (test != 0 and math.gcd(test, pow(q, s, test) - 1) != 1):
        raise refuse
    return n, delta, offset, jump, s


def _embedding_index(roots, p, by_degree=False):
    """Which root of the modulus of the base field its generator is sent to, when the primitive root is given, or
    when it is not and the modulus is no Conway polynomial: roots as coefficient lists (ints
    modulo p, lowest power first).  The least one, comparing from the highest power down, in the order
    0, p-1, ..., 1 of the coefficients; `by_degree`: the one of least degree, among these the least from the
    constant term up in the same order (rules read off printed answers)."""
    width = max(map(len, roots))
    keys = [[-c % p for c in reversed(list(r) + [0] * (width - len(r)))] for r in roots]
    if by_degree:
        # a key without its leading zeros has the length of the degree plus 1
        keys = [(width - next((i for i, c in enumerate(key) if c), width), key[::-1]) for key in keys]
    return keys.index(min(keys))


def _subfield_map(images, p):
    """The inverse of the map of (x_1..x_k) to the sum of x_i images[i], modulo p, as a function: from a
    coefficient list to the list of the x_i, or to None for a value that is not a sum.  images independent."""
    k, d = len(images), len(images[0])
    # columns: the images, then the unit matrix that records the row operations
    rows = [[images[j][i] % p for j in range(k)] + [int(i == j) for j in range(d)] for i in range(d)]
    for j in range(k):
        i = next((i for i in range(j, d) if rows[i][j]), None)
        if i is None:
            raise ValueError("the images are not independent")
        rows[i], rows[j] = rows[j], rows[i]
        inverse = pow(rows[j][j], p - 2, p) if p > 2 else 1
        rows[j] = [x * inverse % p for x in rows[j]]
        for i in range(d):
            if i != j and rows[i][j]:
                c = rows[i][j]
                rows[i] = [(x - c * y) % p for x, y in zip(rows[i], rows[j])]
    solve = [row[k:] for row in rows]

    def down(value):
        x = [sum(a * b for a, b in zip(row, value)) % p for row in solve]
        return None if any(x[k:]) else x[:k]
    return down


def _generator(rho, n, q, defining, down, one, tick=None):
    """The generator polynomial: the product of x - rho^e over the defining set, a union of cosets.  `down`
    takes an element of the splitting field to the base field, None if it is not there; `one` is the base field's."""
    meter = _Meter(tick)
    unit = rho / rho
    nought = unit - unit
    zero = one - one
    g, left = [one], set(defining)
    for e in defining:
        if e not in left:
            continue
        factor = [unit]
        while e in left:
            left.remove(e)
            factor = _product(factor, [nought - _power(rho, e, unit, meter), unit], nought, meter)
            e = e * q % n
        small = [down(c) for c in factor]
        if any(c is None for c in small):
            raise ArithmeticError("the generator polynomial does not lie over the base field")
        g = _product(small, g, zero, meter)
    return g


def _generator_rows(g, n):
    """The generator matrix with the rows x^i g."""
    zero = g[-1] - g[-1]
    return [[zero] * i + list(g) + [zero] * (n - len(g) - i) for i in range(n - len(g) + 1)]


def _parity_rows(g, n, tick=None):
    """The parity check matrix with the rows x^i times the reversed (x^n - 1)/g."""
    one = g[-1] / g[-1]
    zero = one - one
    h, rest = _divide([zero - one] + [zero] * (n - 1) + [one], g, zero, _Meter(tick))
    if rest:
        raise ArithmeticError("the polynomial does not divide x^n - 1")
    h.reverse()
    return [[zero] * i + h + [zero] * (n - len(h) - i) for i in range(len(g) - 1)]


def _grs_data(rho, n, offset, jump, delta, tick=None):
    """(dimension, points, multipliers) of the GRS code of distance delta that contains the BCH code: points
    rho^(jump i), multipliers rho^((jump - offset) i)/n, for i in 0..n-1."""
    meter = _Meter(tick)
    one = rho / rho
    length, bit, m = one - one, one, n  # n as an element of the field
    while m:
        meter.spend(2)
        if m & 1:
            length = length + bit
        bit = bit + bit
        m >>= 1
    step, turn = _power(rho, jump % n, one, meter), _power(rho, (jump - offset) % n, one, meter)
    points, multipliers, x, v = [], [], one, one / length
    for _ in range(n):
        meter.spend(2)
        points.append(x)
        multipliers.append(v)
        x, v = x * step, v * turn
    return n - delta + 1, points, multipliers


# ------------------------------------------------- errors and erasures (GRS)

def _radius(n, k, erasures):
    """How many errors can be corrected beside this number of erasures: (n - k - erasures)/2, rounded down for an
    integer, a float and in ZZ[x].  Other numbers have no such meaning; the value of the formula in their ring is
    given (as printed answers have it; residues are not compared with n - k)."""
    e, room = erasures, n - k
    refuse = TypeError("the number of erasures must be a number")
    parent = None if isinstance(e, int) else getattr(e, "parent", None)
    if callable(parent):
        parent = parent()
        name = str(parent)
        polynomials = name.startswith(("Univariate Polynomial Ring", "Multivariate Polynomial Ring"))
        if not name.startswith("Real Interval"):
            if name.startswith(("Vector space", "Ambient free module", "Full MatrixSpace")):
                raise refuse
            p = int(parent.characteristic())
            if p:
                if not polynomials and parent.order() != p:
                    raise refuse
                return (room - e) / 2
        try:
            above = (not polynomials or e.is_constant()) and bool(e > room)
        except TypeError:  # (a ring without an order)
            above = False
        if above:
            raise ValueError("The number of erasures exceed decoding capability")
        if name.startswith(("Symbolic", "Real Field", "Real Interval")):
            raise refuse
        return (room - e) // 2 if polynomials and name.endswith("Integer Ring") else (room - e) / 2
    if not isinstance(e, (int, float)):
        raise refuse
    if e > room:
        raise ValueError("The number of erasures exceed decoding capability")
    return (room - (int(e) if isinstance(e, int) else e)) // 2


def _too_many_erasures(n, k, erasures):
    return erasures > n - k


def _erasure_flags(entries, n, k):
    """1 for each erased place, 0 for the others.  An entry other than 0 counts as an erasure; if one of them is
    not 1, the vector is accepted only if at most k places are left (a rule read off printed answers)."""
    flags = [int(not x == 0) for x in entries]
    if sum(flags) < n - k and any(e and not x == 1 for e, x in zip(flags, entries)):
        raise ValueError(_NOT_ZERO_OR_ONE)
    return flags


def _error_erasure_decode(points, multipliers, k, word, erased, tick=None):
    """The k coefficients of the polynomial f of degree < k with multipliers[i] f(points[i]) = word[i] in all
    but at most (m - k)//2 of the m places that are not erased; None if there is no such f, or m < k.
    There is none either, and this is a ValueError, if the last division leaves no remainder but a quotient of
    degree k or more (printed answers tell the two cases apart, and fix where Euclid stops for odd m - k).

    Gao's algorithm: Euclid on prod (x - points[i]) and the interpolant of the word, stopped at the first
    remainder of degree < floor((m + k)/2)."""
    meter = _Meter(tick)
    keep = [i for i, e in enumerate(erased) if not e]
    m = len(keep)
    if m < k:
        return None
    one = multipliers[keep[0]] / multipliers[keep[0]]
    zero = one - one
    whole = [one]
    for i in keep:
        meter.spend(1)
        whole = _product([zero - points[i], one], whole, zero, meter)
    interpolant = [zero] * m
    for i in keep:
        if word[i] == zero:
            continue
        a, quotient, x = points[i], [zero] * m, zero
        for start in range(m, 0, -_CHUNK):  # whole/(x - a)
            stop = max(start - _CHUNK, 0)
            meter.spend(2 * (start - stop))
            for j in range(start, stop, -1):
                x = x * a + whole[j]
                quotient[j - 1] = x
        value = zero
        for start in range(m, 0, -_CHUNK):  # its value at a
            stop = max(start - _CHUNK, 0)
            meter.spend(2 * (start - stop))
            for j in range(start, stop, -1):
                value = value * a + quotient[j - 1]
        meter.spend(2)
        _add_multiple(interpolant, quotient, word[i] / (multipliers[i] * value), 0, meter)
    before, now = whole, _strip(interpolant, zero)
    v_before, v = [], [one]
    while now and len(now) - 1 >= (m + k) // 2:
        quotient, rest = _divide(before, now, zero, meter)
        v_next = _product(quotient, v, zero, meter)
        for j, c in enumerate(v_next):
            meter.spend(1)
            v_next[j] = (v_before[j] if j < len(v_before) else zero) - c
        before, now, v_before, v = now, rest, v, v_next
    f, rest = _divide(now, v, zero, meter)
    if rest:
        return None
    if len(_strip(f, zero)) > k:
        raise ValueError("the polynomial that fits the word has degree %d, more than %d" % (len(f) - 1, k - 1))
    # for odd m - k the division may succeed with one error more than the radius
    errors = 0
    for i in keep:
        value = zero
        for start in range(len(f), 0, -_CHUNK):
            stop = max(start - _CHUNK, 0)
            meter.spend(2 * (start - stop))
            for j in range(start, stop, -1):
                value = value * points[i] + f[j - 1]
        meter.spend(1)
        errors += not value * multipliers[i] == word[i]
    if errors > (m - k) // 2:
        return None
    return f + [zero] * (k - len(f))


# -------------------------------------------------------------------- equality

def _bch_equal(a, b):
    """BCH codes as tuples (base field, length, offset, jump size, defining set, field of the root, root):
    the data Sage compares (length, offset, jump size, root), and the words (base field, defining set)."""
    return len(a) == len(b) and all(x == y for x, y in zip(a, b))


def _hamming_equal(a, b):
    """Hamming codes as pairs (size of the field, order)."""
    return a == b


def _golay_equal(a, b):
    """Golay codes as pairs (size of the field, extended)."""
    return (a[0], bool(a[1])) == (b[0], bool(b[1]))


def _same_words(a, b):
    """Codes as triples (field, length, reduced echelon form of a generator matrix)."""
    return a[0] == b[0] and a[1] == b[1] and [list(r) for r in a[2]] == [list(r) for r in b[2]]


def _info_set(G):
    """The pivot columns of the echelon form of G (an information set)."""
    return list(G.echelon_form().pivots())


class EncodingError(Exception):
    """Raised when a word cannot be unencoded."""


EncodingError.__module__ = "sage.coding.encoder"


class DecodingError(Exception):
    """Raised when a decoder cannot decode a word, as Sage's DecodingError."""


DecodingError.__module__ = "sage.coding.decoder"


class Decoder:
    """A decoder for a code.

    EXAMPLES::

        sage: C = codes.HammingCode(GF(2), 3); D = C.decoder(); D
        Syndrome decoder for [7, 4] Hamming Code over GF(2) handling errors of weight up to 1
        sage: D.code()
        [7, 4] Hamming Code over GF(2)
    """

    def __init__(self, code, input_space=None, connected_encoder_name=None):
        self._code = code
        self._input_space = input_space
        self._connected_encoder_name = connected_encoder_name

    def __repr__(self):
        if hasattr(self, "_repr_"):
            return self._repr_()
        return "Decoder for %s" % (self._code,)

    def code(self):
        """The code.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).decoder().code()
            [7, 4] Hamming Code over GF(2)
        """
        return self._code

    def input_space(self):
        """The input space.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder().input_space()
            Vector space of dimension 7 over Finite Field of size 2
        """
        return self._input_space if self._input_space is not None else self._code.ambient_space()

    def connected_encoder(self):
        """The encoder used by decode_to_message.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).decoder().connected_encoder()
            Systematic encoder for [7, 4] Hamming Code over GF(2)
        """
        return self._code.encoder(self._connected_encoder_name)

    def message_space(self):
        """The message space of the connected encoder.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(13).list()[1:9], 3); C.decoder("Gao").message_space()
            Univariate Polynomial Ring in x over Finite Field of size 13
        """
        return self.connected_encoder().message_space()

    def decode_to_message(self, r):
        """Decode to a message (via the connected encoder).

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder().decode_to_message(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 1, 0, 1)
        """
        return self.connected_encoder().unencode_nocheck(self.decode_to_code(r))


class Channel:
    """A communication channel from an input space to an output space.

    EXAMPLES::

        sage: from sage.coding.channel import Channel; isinstance(channels.StaticErrorRateChannel(GF(2)^4, 1), Channel)
        True
    """

    def __init__(self, input_space, output_space):
        self._input_space, self._output_space = input_space, output_space

    def __repr__(self):
        if hasattr(self, "_repr_"):
            return self._repr_()
        return "Channel"

    def input_space(self):
        """The input space.

        EXAMPLES::

            sage: channels.StaticErrorRateChannel(GF(7)^5, 2).input_space()
            Vector space of dimension 5 over Finite Field of size 7
        """
        return self._input_space

    def output_space(self):
        """The output space.

        EXAMPLES::

            sage: channels.ErrorErasureChannel(GF(7)^5, 1, 2).output_space()
            The Cartesian product of (Vector space of dimension 5 over Finite Field of size 7, Vector space of dimension 5 over Finite Field of size 2)
        """
        return self._output_space

    def transmit(self, message):
        """Transmit a message (checking that it is in the input space).

        EXAMPLES::

            sage: Chan = channels.StaticErrorRateChannel(GF(7)^5, 2); v = vector(GF(7), [1, 2, 3, 4, 5])
            sage: len((Chan.transmit(v) - v).nonzero_positions())
            2
        """
        if message not in self._input_space:
            raise TypeError("Message must be an element of the input space for the given channel")
        return self.transmit_unsafe(message)

    __call__ = transmit


def _vector_in(a, S):
    """Whether a lies in the vector space S by value, as Sage's: it converts into S and equals its image, so
    a vector over ZZ is in GF(5)^n, one over GF(4) whose entries lie in GF(2) is in GF(2)^n; one over QQ
    with 1/2, or over GF(3), is not in GF(5)^n, and a list is not a vector (Codex review of #9431)."""
    if a in S:
        return True
    br = getattr(a, "base_ring", None)
    if br is None:
        # (a plain list or tuple is not a vector; a vector class that is a list has its base_ring)
        return False
    try:
        if len(a) != int(S.dimension()):
            return False
        R, K = br(), S.base_ring()
        if K.has_coerce_map_from(R):
            return True
        if R.has_coerce_map_from(K):
            for c in a:
                try:
                    if R(K(c)) != c:
                        return False
                except (TypeError, ValueError, ArithmeticError):
                    return False
            return True
    except (TypeError, ValueError, AttributeError, NotImplementedError):
        return False
    return False


class _CartesianElement(tuple):
    """An element of a Cartesian product of vector spaces: the tuple of its entries, with its parent."""

    def parent(self):
        return self._parent


class _Cartesian:
    """A Cartesian product of vector spaces, as Sage's: a tuple is in it when each entry is in its factor
    by value (_vector_in); an element is built from a tuple of vectors or lists of the factors' lengths, an
    entry 0 being the zero vector (Codex review of #9431)."""

    def __init__(self, spaces):
        self._spaces = tuple(spaces)

    def __repr__(self):
        return "The Cartesian product of (%s)" % ", ".join(repr(s) for s in self._spaces)

    def cartesian_factors(self):
        """The factors."""
        return self._spaces

    def __eq__(self, other):
        return isinstance(other, _Cartesian) and self._spaces == other._spaces

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(("Cartesian", self._spaces))

    def __contains__(self, x):
        return isinstance(x, tuple) and len(x) == len(self._spaces) and all(_vector_in(a, S) for a, S in zip(x, self._spaces))

    def __call__(self, x):
        """The element of the product with these entries (each converted into its factor)."""
        x = tuple(x)
        if len(x) != len(self._spaces):
            raise TypeError("%r is not an element of %r" % (x, self))
        out = []
        for a, S in zip(x, self._spaces):
            K, n = S.base_ring(), int(S.dimension())
            if not hasattr(a, "__len__"):
                if a != 0:
                    raise TypeError("unable to convert %r to an element of %r" % (a, S))
                a = [0] * n
            if len(a) != n:
                raise TypeError("the entry %r has length %d, not %d" % (a, len(a), n))
            out.append(_vector(K, [K(c) for c in a]))
        e = _CartesianElement(out)
        e._parent = self
        return e


def _count_range(number, name):
    """(number, number) for an integer; a list or tuple (least, most) as it
    was given, as in Sage (rounding 9/2 down to 4 would hide that it is too
    many); ValueError for anything else (1.5 errors were 1), a residue such
    as Mod(1, 4) too."""
    if isinstance(number, (list, tuple)):
        return number
    try:
        if type(number).__name__ not in ("IntegerMod_int", "IntegerMod", "FiniteFieldElement", "Expression"):
            _operator.index(number)
            return (number, number)
    except TypeError:
        pass
    raise ValueError("%s must be a tuple, a list, an Integer or a Python int" % name)


def _random_number(ends):
    """A random integer from ends[0] to ends[1]; a TypeError if one is no
    integer (random.randint has a ValueError before Python 3.12)."""
    return _random.randint(*map(_operator.index, ends))


class StaticErrorRateChannel(Channel):
    """A channel adding a fixed number of errors (or a number in a range).

    EXAMPLES::

        sage: channels.StaticErrorRateChannel(GF(59)^40, (1, 14))
        Static error rate channel creating between 1 and 14 errors, of input and output space Vector space of dimension 40 over Finite Field of size 59
    """

    def __init__(self, space, number_errors):
        number_errors = _count_range(number_errors, "number_errors")
        if number_errors[1] > space.dimension():
            raise ValueError("There might be more errors than the dimension of the input space")
        Channel.__init__(self, space, space)
        self._number_errors = number_errors

    def _repr_(self):
        return "Static error rate channel creating %s errors, of input and output space %s" % (format_interval(self._number_errors), self._input_space)

    def number_errors(self):
        """The number of errors (or the range).

        EXAMPLES::

            sage: channels.StaticErrorRateChannel(GF(7)^5, (1, 3)).number_errors()
            (1, 3)
        """
        return self._number_errors

    def transmit_unsafe(self, message):
        """Transmit a message (adding errors at random positions).

        EXAMPLES::

            sage: Chan = channels.StaticErrorRateChannel(GF(7)^5, 2); v = vector(GF(7), [1, 2, 3, 4, 5])
            sage: len((Chan.transmit_unsafe(v) - v).nonzero_positions())
            2
        """
        V = self._input_space
        F = V.base_ring()
        n = int(V.dimension())
        w = list(message)
        k = _random_number(self._number_errors)
        nonzero = [x for x in _elements(F) if x != 0]
        for i in _random.sample(range(n), k):
            w[i] = w[i] + _random.choice(nonzero)
        return _vector(F, w)


class ErrorErasureChannel(Channel):
    """A channel adding errors and erasures (the output is a pair: the word,
    erasures set to zero, and the erasure vector over GF(2)).

    EXAMPLES::

        sage: channels.ErrorErasureChannel(GF(7)^5, 1, 2)
        Error-and-erasure channel creating 1 errors and 2 erasures of input space Vector space of dimension 5 over Finite Field of size 7 and output space The Cartesian product of (Vector space of dimension 5 over Finite Field of size 7, Vector space of dimension 5 over Finite Field of size 2)
    """

    def __init__(self, space, number_errors, number_erasures):
        self._ne = _count_range(number_errors, "number_errors")
        self._nr = _count_range(number_erasures, "number_erasures")
        n = int(space.dimension())
        if self._ne[1] + self._nr[1] > n:
            raise ValueError("The total number of errors and erasures cannot exceed the dimension of the input space")
        Channel.__init__(self, space, _Cartesian([space, _sa().VectorSpace(_sa().GF(2), n)]))

    def _repr_(self):
        return "Error-and-erasure channel creating %s errors and %s erasures of input space %s and output space %s" % (
            format_interval(self._ne), format_interval(self._nr), self._input_space, self._output_space)

    def number_errors(self):
        """The number of errors (or the range).

        EXAMPLES::

            sage: channels.ErrorErasureChannel(GF(7)^5, 1, 2).number_errors()
            (1, 1)
        """
        return self._ne

    def number_erasures(self):
        """The number of erasures (or the range).

        EXAMPLES::

            sage: channels.ErrorErasureChannel(GF(7)^5, 1, 2).number_erasures()
            (2, 2)
            sage: channels.ErrorErasureChannel(GF(7)^5, 1, (0, 2)).number_erasures()
            (0, 2)
        """
        return self._nr

    def transmit_unsafe(self, message):
        """Transmit (the received word, the erasure vector).

        EXAMPLES::

            sage: Chan = channels.ErrorErasureChannel(GF(7)^5, 1, 2); r, e = Chan.transmit_unsafe(vector(GF(7), [1, 2, 3, 4, 5])); e.hamming_weight()
            2
        """
        V = self._input_space
        F = V.base_ring()
        n = int(V.dimension())
        w = list(message)
        errors, erasures = _random_number(self._ne), _random_number(self._nr)
        pos = _random.sample(range(n), errors + erasures)
        nonzero = [x for x in _elements(F) if x != 0]
        for i in pos[:errors]:
            w[i] = w[i] + _random.choice(nonzero)
        er = [0] * n
        for i in pos[errors:]:
            w[i] = F(0)
            er[i] = 1
        return (_vector(F, w), _vector(_sa().GF(2), er))


class _Channels:
    """The catalog of channels."""

    def __init__(self):
        self.StaticErrorRateChannel = StaticErrorRateChannel
        self.ErrorErasureChannel = ErrorErasureChannel

    def __repr__(self):
        return "The catalog of channels"


channels = _Channels()


# ----------------------------------------------------------- linear codes

class AbstractLinearCode(AbstractCode):
    """A linear code over a finite field.

    EXAMPLES::

        sage: from sage.coding.linear_code import AbstractLinearCode; isinstance(codes.HammingCode(GF(2), 3), AbstractLinearCode)
        True
    """

    _registered_encoders = {}
    _registered_decoders = {}

    def __init__(self, base_field, length, default_encoder_name, default_decoder_name, metric="Hamming"):
        AbstractCode.__init__(self, length, default_encoder_name, default_decoder_name, metric)
        self._base_field = base_field

    def _repr_(self):
        return "[%d, %d] linear code over %s" % (self._length, int(self.dimension()), _field_name(self._base_field))

    def base_field(self):
        """The base field.

        EXAMPLES::

            sage: codes.HammingCode(GF(3), 2).base_field()
            Finite Field of size 3
        """
        return self._base_field

    base_ring = base_field

    def ambient_space(self):
        """The ambient space F^n.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).ambient_space()
            Vector space of dimension 7 over Finite Field of size 2
        """
        return _sa().VectorSpace(self._base_field, self._length)

    def dimension(self):
        """The dimension.

        EXAMPLES::

            sage: codes.HammingCode(GF(3), 3).dimension()
            10
        """
        d = getattr(self, "_dimension", None)
        if d is None:
            d = self.generator_matrix().rank()
            self._dimension = d
        return _sa().Integer(d)

    def generator_matrix(self, encoder_name=None, **kwds):
        """The generator matrix.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).generator_matrix()
            [1 0 0 0 0 1 1]
            [0 1 0 0 1 0 1]
            [0 0 1 0 1 1 0]
            [0 0 0 1 1 1 1]
        """
        M = self.encoder(encoder_name, **kwds).generator_matrix()
        # (Sage's GolayCode.generator_matrix() is a fresh mutable matrix; the code's own, which its
        # encoder returns, is immutable: audit B1337 #3, a mutated encoder matrix corrupted encoding)
        return M.__copy__() if isinstance(self, GolayCode) else _frozen(M)

    def systematic_generator_matrix(self, systematic_positions=None):
        """The generator matrix whose columns at the systematic positions are the unit vectors, in the order of
        the positions; without positions, the reduced row echelon form.

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 2, 1, 0], [2, 1, 1, 1]]))
            sage: C.systematic_generator_matrix()
            [1 2 0 1]
            [0 0 1 2]
            sage: C.systematic_generator_matrix([3, 2])
            [1 2 0 1]
            [1 2 1 0]
            sage: C.systematic_generator_matrix([0, 1])
            Traceback (most recent call last):
            ...
            ValueError: systematic_positions are not an information set
        """
        encoder = self._registered_encoders.get("Systematic", LinearCodeSystematicEncoder)
        if systematic_positions:
            positions = tuple(systematic_positions)
            try:
                return encoder(self, positions).generator_matrix()
            except TypeError:
                # (positions such as 1.0, that are no indices; the text is the one Sage prints)
                raise ValueError("Constructing the Systematic encoder failed, possibly due to missing or incorrect parameters.\n"
                                 "The constructor requires no arguments.\nIt takes the optional arguments ['systematic_positions'].\n"
                                 "See the documentation of sage.coding.linear_code_no_metric.LinearCodeSystematicEncoder for more details.") from None
        if getattr(self, "_systematic_form", None) is None:
            self._systematic_form = encoder(self).generator_matrix()
        return self._systematic_form

    def information_set(self):
        """An information set (the pivots of the echelon form).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).information_set()
            (0, 1, 2, 3)
        """
        return tuple(_sa().Integer(i) for i in _info_set(self.generator_matrix()))

    def parity_check_matrix(self):
        """A parity check matrix (the right kernel of the generator matrix).

        EXAMPLES::

            sage: G = matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])
            sage: LinearCode(G).parity_check_matrix()
            [1 0 0 0 2 2 2]
            [0 1 0 0 1 0 2]
            [0 0 1 0 2 2 0]
            [0 0 0 1 1 1 0]
        """
        return _frozen(self.generator_matrix().right_kernel_matrix())

    def dual_code(self):
        """The dual code.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).dual_code()
            [7, 3] linear code over GF(2)
        """
        return LinearCode(self.parity_check_matrix())

    def syndrome(self, r):
        """The syndrome H r.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.syndrome(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 0, 1)
        """
        H = self.parity_check_matrix()
        return _vector(self._base_field, H * _vector(self._base_field, list(r)))

    def __contains__(self, v):
        if not _in_vector_space(v, self._base_field, self._length):
            return False
        F = self._base_field
        try:
            w = _vector(F, v)
        except Exception:
            return False
        H = self.parity_check_matrix()
        if H.nrows() == 0:
            return True
        return (H * w).is_zero()

    def __iter__(self):
        if not self.dimension():
            yield self.zero()
            return
        G = self.generator_matrix()
        F = self._base_field
        for m in _messages(F, G.nrows()):
            yield _vector(F, _vector(F, m) * G)

    def __getitem__(self, i):
        # (the message of the i-th codeword is the base-q digits of i, the first coordinate fastest, as the
        # iteration orders them: computed, not searched for, so the last index of a length-12 code over
        # GF(7) is immediate; out of range is Sage's IndexError)
        i = int(_sa().ZZ(i))
        F = self._base_field
        q, k = int(F.order()), int(self.dimension())
        top = q ** k - 1
        if not 0 <= i <= top:
            raise IndexError("The value of the index 'i' (=%d) must be between 0 and 'q^k -1' (=%d), inclusive, where 'q' is the size of the base field and 'k' is the dimension of the code." % (i, top))
        if not k:
            return self.zero()
        G = self.generator_matrix()
        p = int(F.characteristic())
        z = _codeword_generator(F) if q != p and i >= p else None
        m = []
        for _ in range(k):
            i, d = divmod(i, q)
            m.append(_field_digit(F, d, p, z))
        return _vector(F, _vector(F, m) * G)

    def cardinality(self):
        """The number of codewords.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.cardinality()
            16
        """
        return _sa().Integer(int(self._base_field.order()) ** int(self.dimension()))

    def __eq__(self, other):
        return isinstance(other, AbstractLinearCode) and self._length == other._length and \
            self._base_field == other._base_field and self.systematic_generator_matrix() == other.systematic_generator_matrix()

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash((self._length, int(self.dimension())))

    def zero(self):
        """The zero codeword.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.zero()
            (0, 0, 0, 0, 0, 0, 0)
        """
        return self.ambient_space().zero()

    def minimum_distance(self, algorithm=None):
        """The minimum distance (by enumeration of the codewords).

        EXAMPLES::

            sage: G = matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])
            sage: LinearCode(G).minimum_distance()  # sagebrush only
            3
        """
        if algorithm not in (None, "gap", "guava"):
            raise ValueError("The algorithm argument must be one of None, 'gap' or 'guava'; got %r" % (algorithm,))
        if not self.dimension():
            raise RuntimeError("Computation failed due to some GAP error")
        d = getattr(self, "_minimum_distance", None)
        if d is None:
            d = min(c.hamming_weight() for c in self if not c.is_zero())
            self._minimum_distance = d
        return _sa().Integer(d)

    def weight_distribution(self, algorithm=None):
        """The numbers of codewords of each weight 0..n.

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).weight_distribution()
            [1, 0, 0, 7, 7, 0, 0, 1]
        """
        if algorithm not in (None, "gap", "leon", "binary"):
            raise NotImplementedError("The only algorithms implemented currently are 'gap', 'leon' and 'binary'.")
        w = [0] * (self._length + 1)
        for c in self:
            w[c.hamming_weight()] += 1
        return [_sa().Integer(x) for x in w]

    spectrum = weight_distribution

    def weight_enumerator(self, names=None, bivariate=True):
        """The weight distribution as a polynomial, with x marking nonzero coordinates."""
        S = _sa()
        weights = self.weight_distribution()
        if not bivariate:
            return S.PolynomialRing(S.ZZ, "x" if names is None else names)(weights)
        R = S.PolynomialRing(S.ZZ, 2, ("x", "y") if names is None else names)
        return R({(i, self._length - i): a for i, a in enumerate(weights) if a})

    def is_self_dual(self):
        """Whether the code is its own orthogonal complement."""
        if 2 * self.dimension() != self._length:
            return False
        G = self.generator_matrix()
        return (G * G.transpose()).is_zero()

    def covering_radius(self):
        """The covering radius (the largest weight of a coset leader).

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])); C.covering_radius()  # sagebrush only
            3
        """
        return self.decoder("Syndrome")._t()


class LinearCode(AbstractLinearCode):
    """The linear code spanned by the rows of a matrix.

    EXAMPLES::

        sage: G = matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])
        sage: C = LinearCode(G); C, C.length(), C.dimension()
        ([7, 3] linear code over GF(3), 7, 3)
    """

    _registered_encoders = {}
    _registered_decoders = {}

    def __init__(self, generator, d=None):
        G = generator
        if hasattr(generator, "basis_matrix"):
            G = generator.basis_matrix()
        elif hasattr(generator, "generator_matrix"):
            G = generator.generator_matrix()
        elif not hasattr(generator, "nrows") and hasattr(generator, "basis"):
            G = _sa().identity_matrix(generator.base_ring(), generator.dimension())
        if not hasattr(G, "base_ring") or not G.base_ring().is_field():
            raise ValueError("'generator' must be defined on a field (not a ring)")
        F = G.base_ring()
        E = G.echelon_form()
        r = E.rank()
        AbstractLinearCode.__init__(self, F, G.ncols(), "GeneratorMatrix", "Syndrome")
        self._generator_matrix = _matrix(F, [list(E.row(i)) for i in range(r)]) if r else _sa().matrix(F, 0, G.ncols())
        self._generator_matrix.set_immutable()
        self._dimension = r
        # (d, a hint, is not taken as the minimum distance: Sage computes it, LinearCode([[1, 0]], d=2) has 1)


class LinearCodeGeneratorMatrixEncoder(Encoder):
    """The encoder by multiplication with the generator matrix.

    EXAMPLES::

        sage: C = LinearCode(matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])); C.encoder()
        Generator matrix-based encoder for [7, 3] linear code over GF(3)
    """

    def _repr_(self):
        return "Generator matrix-based encoder for %s" % (self._code,)

    def generator_matrix(self):
        """The generator matrix.

        EXAMPLES::

            sage: G = matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])
            sage: LinearCode(G).encoder().generator_matrix() == G
            True
        """
        G = getattr(self._code, "_generator_matrix", None)
        return self._code.generator_matrix() if G is None else G


class LinearCodeSystematicEncoder(Encoder):
    """The encoder whose codewords show the message at the systematic positions.

    INPUT: a code, and optionally the positions (as many distinct integers from 0 to n-1 as the dimension, in
    the order of the message; an information set).  Without them the pivots of the echelon form are taken.

    EXAMPLES::

        sage: C = LinearCode(matrix(GF(3), [[1, 2, 1, 0], [2, 1, 1, 1]]))
        sage: E = codes.encoders.LinearCodeSystematicEncoder(C, [3, 2]); E
        Systematic encoder for [4, 2] linear code over GF(3)
        sage: E.encode(vector(GF(3), [1, 2]))
        (0, 0, 2, 1)
        sage: E == codes.encoders.LinearCodeSystematicEncoder(C)
        False
        sage: codes.encoders.LinearCodeSystematicEncoder(C, [0, 1])
        Traceback (most recent call last):
        ...
        ValueError: systematic_positions are not an information set
    """

    def __init__(self, code, systematic_positions=None):
        if not isinstance(code, AbstractLinearCode):
            raise TypeError("a systematic encoder needs a linear code")
        Encoder.__init__(self, code)
        self._matrix = self._positions = None
        if systematic_positions:
            self._positions = _check_positions(systematic_positions, code._length, int(code.dimension()))
            if self._positions is not None:
                self._reduce()

    def _repr_(self):
        return "Systematic encoder for %s" % (self._code,)

    def _latex_(self):
        return "\\textnormal{Systematic encoder for }%s" % (_sa().latex(self._code),)

    def _base_matrix(self):
        """Any generator matrix of the code: that of its own method, or its own, or that of its default encoder,
        or, if that is this encoder, the right kernel of the parity check matrix."""
        C = self._code
        if getattr(C.generator_matrix, "__func__", None) is not AbstractLinearCode.generator_matrix:
            return C.generator_matrix()
        G = getattr(C, "_generator_matrix", None)
        if G is not None:
            return G
        default = C._registered_encoders.get(C._default_encoder_name)
        if default is not None and not issubclass(default, LinearCodeSystematicEncoder):
            return C.encoder().generator_matrix()
        if type(C).parity_check_matrix is AbstractLinearCode.parity_check_matrix:
            raise ValueError("a parity check matrix must be specified if LinearCodeSystematicEncoder is the default encoder")
        return C.parity_check_matrix().right_kernel_matrix()

    def _reduce(self):
        C = self._code
        F, n = C.base_field(), C._length
        G = self._base_matrix()
        if F.is_finite():
            from _sage_ffmat import _admit_size
            _admit_size(F, G.nrows(), n)
        # (the zero BCH code has the 0 x 0 matrix over the integers)
        self._matrix = _frozen(_systematic(G, self._positions) if G.nrows() else _sa().matrix(F, 0, n))

    def generator_matrix(self):
        """The generator matrix with the unit vectors at the systematic positions.

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(2), [[1,1,0,0,1,0,1],[1,1,0,0,1,0,0],[0,0,1,0,0,1,0],[0,0,1,0,1,0,1]]))
            sage: codes.encoders.LinearCodeSystematicEncoder(C).generator_matrix()
            [1 1 0 0 0 1 0]
            [0 0 1 0 0 1 0]
            [0 0 0 0 1 1 0]
            [0 0 0 0 0 0 1]
        """
        if self._matrix is None:
            self._reduce()
        return self._matrix

    def systematic_positions(self):
        """The places of a codeword that hold the message, as a tuple in the order of the message.

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 2, 1, 0], [2, 1, 1, 1]])); E = codes.encoders.LinearCodeSystematicEncoder
            sage: E(C).systematic_positions(), E(C, [3, 2]).systematic_positions()
            ((0, 2), (3, 2))
        """
        if self._positions is None:
            self._positions = tuple(int(j) for j in self.generator_matrix().pivots())
        return self._positions

    def systematic_permutation(self):
        """The permutation of 1, ..., n that lists the systematic positions first, then the others (each plus 1).

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 2, 1, 0], [2, 1, 1, 1]])); E = codes.encoders.LinearCodeSystematicEncoder
            sage: E(C).systematic_permutation(), E(C, [3, 2]).systematic_permutation()
            ([1, 3, 2, 4], [4, 3, 1, 2])
        """
        first = [int(p) for p in self.systematic_positions()]
        taken = set(first)
        return _sa().Permutation([p + 1 for p in first] + [j + 1 for j in range(self._code._length) if j not in taken])

    def __call__(self, m):
        return self.encode(m)

    def unencode_nocheck(self, c):
        """The message of a codeword, without a test that c is one (for another word the answer means nothing).

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 2, 1, 0], [2, 1, 1, 1]]))
            sage: codes.encoders.LinearCodeSystematicEncoder(C, [3, 2]).unencode_nocheck(vector(GF(3), [0, 0, 2, 1]))
            (1, 2)
        """
        if not self.generator_matrix().nrows():
            return _vector(self._code.base_field(), [])
        return Encoder.unencode_nocheck(self, c)

    def __eq__(self, other):
        # (the code and the positions in effect, in their order: none given is the same as the pivots given)
        return isinstance(other, LinearCodeSystematicEncoder) and self._code == other._code and \
            [int(p) for p in self.systematic_positions()] == [int(p) for p in other.systematic_positions()]

    def __ne__(self, other):
        return not self == other

    __hash__ = None


class LinearCodeSyndromeDecoder(Decoder):
    """Decoding by a table of coset leaders (syndrome to error of least
    weight).

    EXAMPLES::

        sage: C = LinearCode(matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])); C.decoder()
        Syndrome decoder for [7, 3] linear code over GF(3) handling errors of weight up to 3
    """

    def __init__(self, code, maximum_error_weight=None):
        Decoder.__init__(self, code, code.ambient_space(), code._default_encoder_name)
        n, k = code._length, int(code.dimension())
        if maximum_error_weight is None:
            maximum_error_weight = n - k
        try:
            self._max = int(_sa().ZZ(maximum_error_weight))
        except (TypeError, ValueError):
            raise ValueError("maximum_error_weight has to be a Sage integer or a Python int") from None
        if self._max > n - k:
            raise ValueError("maximum_error_weight has to be less than code's length minus its dimension")
        self._table = None

    def _build(self):
        if self._table is None:
            C = self._code
            F = C.base_field()
            H = C.parity_check_matrix()
            n = C._length
            nonzero = [x for x in _elements(F) if x != 0]
            q = int(F.order())
            need = q ** H.nrows()
            table = {}
            tmax = 0
            for w in range(0, self._max + 1):
                for pos in itertools.combinations(range(n), w):
                    for vals in itertools.product(nonzero, repeat=w):
                        e = [F(0)] * n
                        for p, v in zip(pos, vals):
                            e[p] = v
                        ev = _vector(F, e)
                        s = H * ev
                        s.set_immutable()
                        if s not in table:
                            table[s] = ev
                            tmax = w
                    if len(table) == need:
                        break
                if len(table) == need:
                    break
            self._table, self._tmax = table, tmax
        return self._table

    def _t(self):
        self._build()
        return _sa().Integer(self._tmax)

    def _repr_(self):
        return "Syndrome decoder for %s handling errors of weight up to %d" % (self._code, self._t())

    def decode_to_code(self, r):
        """The codeword: r minus the coset leader of its syndrome.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); D = C.decoder("Syndrome")
            sage: D.decode_to_code(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 1, 0, 1, 0, 0, 1)
        """
        C = self._code
        F = C.base_field()
        r = _vector(F, list(r))
        s = C.parity_check_matrix() * r
        s.set_immutable()
        return r - self._build()[s]

    def decoding_radius(self):
        """The largest weight of a coset leader.

        EXAMPLES::

            sage: C = LinearCode(matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])); C.decoder().decoding_radius()
            3
        """
        return self._t()

    def syndrome_table(self):
        """The table syndrome -> coset leader.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); len(C.decoder().syndrome_table())
            8
        """
        return dict(self._build())


class LinearCodeNearestNeighborDecoder(Decoder):
    """Decoding to a closest codeword (by enumeration).

    EXAMPLES::

        sage: C = codes.HammingCode(GF(2), 3); C.decoder('NearestNeighbor')
        Nearest neighbor decoder for [7, 4] Hamming Code over GF(2)
    """

    def __init__(self, code):
        Decoder.__init__(self, code, code.ambient_space(), code._default_encoder_name)

    def _repr_(self):
        return "Nearest neighbor decoder for %s" % (self._code,)

    def decode_to_code(self, r):
        """A closest codeword.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder("NearestNeighbor").decode_to_code(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 1, 0, 1, 0, 0, 1)
        """
        F = self._code.base_field()
        r = _vector(F, list(r))
        best = None
        rank = self._code.metric() == "rank"
        for c in self._code:
            # the code's own metric (rank metric codes: rank distance)
            d = self._code.rank_distance_between_vectors(c, r) if rank else (c - r).hamming_weight()
            if best is None or d < best[0]:
                best = (d, c)
        return best[1]

    def decoding_radius(self):
        """(d - 1) // 2.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder('NearestNeighbor').decoding_radius()
            1
        """
        return (self._code.minimum_distance() - 1) // 2


class LinearCodeInformationSetDecoder(Decoder):
    """Information set decoding (Lee-Brickell), here by enumerating
    information sets and low weight error patterns on them.

    EXAMPLES::

        sage: C = codes.HammingCode(GF(2), 3); C.decoder('InformationSet', 1)
        Information-set decoder (Lee-Brickell) for [7, 4] Hamming Code over GF(2) decoding up to 1 errors 
    """

    def __init__(self, code, number_errors, algorithm=None, **kwargs):
        Decoder.__init__(self, code, code.ambient_space(), code._default_encoder_name)
        if isinstance(number_errors, (tuple, list)):
            lo, hi = (int(x) for x in number_errors)
            self._one = False
        else:
            lo, hi = 0, int(number_errors)
            self._one = True
        if lo < 0 or hi < lo:
            raise ValueError("number_errors should be a positive integer or a valid interval within the positive integers")
        self._lo, self._ne = lo, hi

    def _repr_(self):
        if self._one:
            return "Information-set decoder (Lee-Brickell) for %s decoding up to %d errors " % (self._code, self._ne)
        return "Information-set decoder (Lee-Brickell) for %s decoding between %d and %d errors " % (self._code, self._lo, self._ne)

    def decoding_interval(self):
        """The interval of error weights the decoder looks for.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder('InformationSet', 1).decoding_interval(), C.decoder('InformationSet', (1, 2)).decoding_interval()
            ((0, 1), (1, 2))
        """
        return (self._lo, self._ne)

    def decode_to_code(self, r):
        """A codeword within the decoding radius.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder("InformationSet", 1).decode_to_code(vector(GF(2), [1, 1, 0, 1, 1, 0, 1]))
            (1, 1, 0, 1, 0, 0, 1)
        """
        F = self._code.base_field()
        r = _vector(F, list(r))
        # (a codeword is its own decoding, as Sage's: (1) in the full code of length one stays (1); else the
        # nearest codeword at a distance in the interval, (1, 1, 1) for (1, 0, 0) and the interval (2, 2))
        if r in self._code:
            return r
        best = None
        for c in self._code:
            d = (c - r).hamming_weight()
            if self._lo <= d <= self._ne and (best is None or d < best[0]):
                best = (d, c)
                if d == self._lo:
                    break
        if best is None:
            raise ValueError("decoding failed")
        return best[1]

    def decoding_radius(self):
        """The number of errors.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.decoder('InformationSet', 1).decoding_radius()
            1
        """
        return _sa().Integer(self._ne)


for _n, _c in [("GeneratorMatrix", LinearCodeGeneratorMatrixEncoder), ("Systematic", LinearCodeSystematicEncoder)]:
    LinearCode._registered_encoders[_n] = _c
for _n, _c in [("Syndrome", LinearCodeSyndromeDecoder), ("NearestNeighbor", LinearCodeNearestNeighborDecoder), ("InformationSet", LinearCodeInformationSetDecoder)]:
    LinearCode._registered_decoders[_n] = _c
AbstractLinearCode._registered_encoders = dict(LinearCode._registered_encoders)
AbstractLinearCode._registered_decoders = dict(LinearCode._registered_decoders)


class HammingCode(AbstractLinearCode):
    """The q-ary Hamming code of order r: the parity check matrix has the
    points of the projective space PG(r-1, q) as columns.

    EXAMPLES::

        sage: C = codes.HammingCode(GF(3), 3); C
        [13, 10] Hamming Code over GF(3)
        sage: C.parity_check_matrix()
        [1 0 1 1 0 1 0 1 1 1 0 1 1]
        [0 1 1 2 0 0 1 1 2 0 1 1 2]
        [0 0 0 0 1 1 1 1 1 2 2 2 2]
    """

    _registered_encoders = {"Systematic": LinearCodeSystematicEncoder}
    _registered_decoders = dict(LinearCode._registered_decoders)

    def __init__(self, base_field, order):
        if not isinstance(order, int):
            raise ValueError("order has to be a Sage Integer or a Python int")
        if not base_field.is_field():
            raise ValueError("'base_field' must be a field (and %s is not one)" % (base_field,) if base_field.is_finite()
                             else "base_field has to be a finite field")
        if not base_field.is_finite():
            raise ValueError("base_field has to be a finite field")
        r, q = int(order), int(base_field.order())
        if r < 0:
            raise TypeError("no conversion of this rational to integer")
        n = (q ** r - 1) // (q - 1)
        AbstractLinearCode.__init__(self, base_field, n, "Systematic", "Syndrome")
        self._dimension = n - r
        self._order = r
        self._H = self._G = None

    @property
    def _generator_matrix(self):
        if self._G is None:
            self._G = self.parity_check_matrix().right_kernel_matrix()
        return self._G

    def _build_parity_check(self):
        from _sage_ffmat import _admit_size
        F, r = self._base_field, self._order
        if not r:
            raise ValueError("n (=-1) must be nonnegative")
        from _sage_frac import QuotientRing_
        if isinstance(F, QuotientRing_):
            # (GF(5)[x]/(x^2 + 2) as a quotient ring; GF(25) has them, as in Sage)
            raise TypeError("unable to enumerate points over %s" % (F,))
        _admit_size(F, r, self._length, 2)  # columns and the transposed matrix
        q = int(F.order())
        els = _elements(F)
        cols = []
        for t in range(1, q ** r):
            v = []
            for _ in range(r):
                t, digit = divmod(t, q)
                v.append(els[digit])
            if next(a for a in v if a != 0) == 1:
                cols.append(v)
        return _frozen(_matrix(F, zip(*cols)))

    def _repr_(self):
        return "[%d, %d] Hamming Code over %s" % (self._length, self._dimension, _field_name(self._base_field))

    def parity_check_matrix(self):
        """The parity check matrix (the points of PG(r-1, q) as columns).

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.parity_check_matrix()
            [1 0 1 0 1 0 1]
            [0 1 1 0 0 1 1]
            [0 0 0 1 1 1 1]
        """
        if self._H is None:
            self._H = self._build_parity_check()
        return self._H

    def __eq__(self, other):
        # (known without the matrix, which a quotient ring has not)
        if isinstance(other, HammingCode) and (self._base_field, self._order) == (other._base_field, other._order):
            return True
        return super().__eq__(other)

    __hash__ = AbstractLinearCode.__hash__

    def weight_distribution(self, algorithm=None):
        """Compute all weight counts from the two weights of the dual code."""
        from _sage_frac import QuotientRing_
        if (algorithm not in (None, "gap", "leon", "binary")
                or isinstance(self._base_field, QuotientRing_)):
            return super().weight_distribution(algorithm)
        from _capacity import room
        from _memguard import memory_guard
        n, q = int(self._length), int(self._base_field.order())
        # One integer per weight, at most q^(n-r) words in any bin.
        need = (n + 1) * (128 + ((n - self._order) * (q - 1).bit_length() + 7) // 8)
        available = room()
        if need > available:
            raise memory_guard("Hamming weight distribution", need, available, "one distribution")
        # MacWilliams applied to the simplex dual (Tonchev, Thm 11.1).
        # Every nonzero linear form is nonzero at x=q^(r-1) projective
        # points. K=(1-z)^x (1+(q-1)z)^(n-x) therefore satisfies
        # (1-z)(1+(q-1)z) K' = (-1-(q-1)n z) K.
        Integer = _sa().Integer
        nonzero = (q - 1) * n
        counts = [Integer(1)]
        b, prev, k = 1, 0, 1
        for j in range(n):
            b = b * (q - 1) * (n - j) // (j + 1)
            prev, k = k, ((-1 - (q - 2) * j) * k - (q - 1) * (n - j + 1) * prev) // (j + 1)
            counts.append(Integer((b + nonzero * k) // (1 + nonzero)))
        return counts

    spectrum = weight_distribution

    def minimum_distance(self, algorithm=None):
        """3.

        EXAMPLES::

            sage: C = codes.HammingCode(GF(2), 3); C.minimum_distance()
            3
        """
        return _sa().Integer(3)


def _golay(F, extended):
    q = int(F.order())
    rows = {
        (2, True): ["100000000000101011100011", "010000000000111110010010", "001000000000110100101011", "000100000000110001110110",
                    "000010000000110011011001", "000001000000011001101101", "000000100000001100110111", "000000010000101101111000",
                    "000000001000010110111100", "000000000100001011011110", "000000000010101110001101", "000000000001010111000111"],
        (2, False): ["10101110001100000000000", "01010111000110000000000", "00101011100011000000000", "00010101110001100000000",
                     "00001010111000110000000", "00000101011100011000000", "00000010101110001100000", "00000001010111000110000",
                     "00000000101011100011000", "00000000010101110001100", "00000000001010111000110", "00000000000101011100011"],
        (3, True): ["100000201212", "010000122210", "001000111011", "000100110222", "000010212201", "000001021221"],
        (3, False): ["20121100000", "02012110000", "00201211000", "00020121100", "00002012110", "00000201211"],
    }[(q, bool(extended))]
    return _matrix(F, [[F(int(c)) for c in r] for r in rows])


class GolayCode(AbstractLinearCode):
    """The (extended) binary or ternary Golay code.

    EXAMPLES::

        sage: C = codes.GolayCode(GF(3)); C
        [12, 6, 6] Extended Golay code over GF(3)
        sage: C.generator_matrix()
        [1 0 0 0 0 0 2 0 1 2 1 2]
        [0 1 0 0 0 0 1 2 2 2 1 0]
        [0 0 1 0 0 0 1 1 1 0 1 1]
        [0 0 0 1 0 0 1 1 0 2 2 2]
        [0 0 0 0 1 0 2 1 2 2 0 1]
        [0 0 0 0 0 1 0 2 1 2 2 1]
    """

    _registered_encoders = dict(LinearCode._registered_encoders)
    _registered_decoders = dict(LinearCode._registered_decoders)

    def __init__(self, base_field, extended=True):
        F = base_field
        q = int(F.order())
        if q not in (2, 3):
            raise ValueError("finite_field must be either GF(2) or GF(3)")
        if extended not in (True, False):
            raise ValueError("extension must be either True or False")
        G = _golay(F, extended)
        G.set_immutable()
        AbstractLinearCode.__init__(self, F, G.ncols(), "GeneratorMatrix", "Syndrome")
        self._generator_matrix = G
        self._dimension = G.nrows()
        self._extended = bool(extended)
        self._minimum_distance = {(2, True): 8, (2, False): 7, (3, True): 6, (3, False): 5}[(q, self._extended)]

    def _repr_(self):
        return "[%d, %d, %d] %s Golay code over %s" % (self._length, self._dimension, self._minimum_distance, "Extended" if self._extended else "", _field_name(self._base_field))


# --------------------------------------------------------------- BCH codes

def _degree_over_prime(F):
    """k for a field of p^k elements."""
    p, q, k = int(F.characteristic()), int(F.order()), 0
    while q > 1:
        q //= p
        k += 1
    return k


def _coordinates(x, d):
    """The d coefficients of a field element in powers of the field's generator, as ints."""
    if d == 1:
        return [int(x)]
    c = [int(a) for a in x.polynomial().list()]
    return c + [0] * (d - len(c))


class _FieldEmbedding:
    """A map of a finite field F into a field S that contains it, and back (None for an element that is no image).
    The generator of F goes to z^((|S|-1)/(|F|-1)), z the generator of S, if that is a root of its modulus (it is
    for Conway polynomials), else to the root that _embedding_index picks; with `least` always to the latter."""

    def __init__(self, F, S, least=False):
        self._F, self._S = F, S
        self._images = None
        p, self._k, self._d = int(F.characteristic()), _degree_over_prime(F), _degree_over_prime(S)
        if (F is S or F == S) and (self._k == 1 or not least):
            return
        w = S(1)
        if self._k > 1:
            modulus = [int(c) for c in F.modulus().list()]
            w = S.gen() ** ((int(S.order()) - 1) // (int(F.order()) - 1))
            value = S(0)
            for c in reversed(modulus):
                value = value * w + S(c)
            if least or value != 0:
                roots = [r[0] for r in _sa().PolynomialRing(S, "x")([S(c) for c in modulus]).roots()]
                # (the implementation of the field S shows in the choice, for odd p only)
                own = getattr(S, "_impl", None)
                by_degree = p > 2 and (own == "pari_ffelt" or own is None and int(S.order()) >= 2 ** 16)
                w = roots[_embedding_index([_coordinates(r, self._d) for r in roots], p, by_degree)]
        self._images = [S(1)]
        while len(self._images) < self._k:
            self._images.append(self._images[-1] * w)
        self._solve = _subfield_map([_coordinates(w, self._d) for w in self._images], p)

    def up(self, x):
        if self._images is None:
            return self._S(x)
        out = self._S(0)
        for c, w in zip(_coordinates(x, self._k), self._images):
            out = out + self._S(c) * w
        return out

    def down(self, x):
        if self._images is None:
            return self._F(x)
        c = self._solve(_coordinates(x, self._d))
        if c is None:
            return None
        if self._k == 1:
            return self._F(c[0])
        out, a = self._F(0), self._F.gen()
        for t in reversed(c):
            out = out * a + self._F(t)
        return out


def _is_finite_field(F):
    try:
        return bool(F.is_field() and F.is_finite())
    except (AttributeError, NotImplementedError, TypeError):
        return False


def _splitting_field(F, s):
    """The field of degree s over F, by the Conway polynomial and with the generator z<degree>; F itself, if it
    is a prime field and s = 1."""
    p, d = int(F.characteristic()), _degree_over_prime(F) * s
    if d == 1:
        return F
    known = getattr(_sa(), "conway_polynomial", None)
    if known is not None:
        try:
            known(p, d)
        except (ArithmeticError, LookupError, NotImplementedError, RuntimeError, ValueError):
            raise ValueError("no Conway polynomial of degree %d over GF(%d) is known here; give a primitive_root, an element "
                             "of a field with %d^%d elements" % (d, p, p, d)) from None
    # (without a name: the field a user gets by GF(p^d), whose elements are then equal to ours)
    return _sa().GF(p ** d)


class _BCHVectorEncoder(Encoder):
    """Encoding by the generator polynomial: a message m_0, ..., m_{k-1} goes to the coefficients of m(x) g(x)."""

    def __init__(self, code):
        Encoder.__init__(self, code)
        self._matrix = None

    def _repr_(self):
        return "Vector-style encoder for %s" % (self._code,)

    def _latex_(self):
        return "\\textnormal{Vector-style encoder for }%s" % (_sa().latex(self._code),)

    def generator_matrix(self):
        """The generator matrix with the shifts of the generator polynomial as rows; for the zero code the matrix
        without rows and columns over the integers."""
        if self._matrix is None:
            C = self._code
            F, n, k = C._base_field, C._length, C._dimension
            from _sage_ffmat import _admit_size
            _admit_size(F, k, n)
            self._matrix = _frozen(_matrix(F, _generator_rows(C._g, n)) if k else _sa().matrix(_sa().ZZ, 0, 0))
        return self._matrix

    def unencode_nocheck(self, c):
        F = self._code._base_field
        return _vector(F, _divide([F(x) for x in c], self._code._g, F(0), _Meter(None))[0])


class BCHCode(AbstractLinearCode):
    """The BCH code of a designed distance d: the words c of length n over the base field with
    c(r^offset) = c(r^(offset + jump_size)) = ... = 0 for d - 1 powers of a primitive n-th root of unity r.

    The root lies in the splitting field of x^n - 1; by default it is a power of the generator of the field
    given by the Conway polynomial.  jump_size must be coprime to the number of nonzero elements of that field.
    The argument b has no effect.

    EXAMPLES::

        sage: C = codes.BCHCode(GF(2), 15, 7); C
        [15, 5] BCH Code over GF(2) with designed distance 7
        sage: C.generator_polynomial()
        x^10 + x^8 + x^5 + x^4 + x^2 + x + 1
        sage: codes.BCHCode(GF(2), 15, 4, offset=1, jump_size=8).generator_polynomial()
        x^8 + x^7 + x^6 + x^4 + 1
        sage: codes.BCHCode(GF(2), 7, 8)
        Traceback (most recent call last):
        ...
        ValueError: designed_distance must belong to [1, n]

    Two codes are equal if they have the same base field, defining set, offset, jump size and root (a root in the
    base field and the default root are compared through the embedding of the fields)::

        sage: codes.BCHCode(GF(2), 15, 4) == codes.BCHCode(GF(2), 15, 5)
        True
        sage: F = GF(9, 'a'); codes.BCHCode(F, 8, 2) == codes.BCHCode(F, 8, 2, primitive_root=F.gen())
        True

    The code depends on how the base field is embedded in the field of the root; for a given root the generator
    of the base field goes to another root of its modulus than for the default root::

        sage: F = GF(9, 'a'); codes.BCHCode(F, 8, 2).generator_polynomial()
        x + 2*a
        sage: codes.BCHCode(F, 8, 2, primitive_root=F.gen()).generator_polynomial()
        x + a + 2
    """

    _registered_encoders = {"Systematic": LinearCodeSystematicEncoder, "Vector": _BCHVectorEncoder}
    _registered_decoders = dict(LinearCode._registered_decoders)

    def __init__(self, base_field, length, designed_distance, primitive_root=None, offset=1, jump_size=1, b=0):
        F = base_field
        if not _is_finite_field(F):
            raise ValueError("base_field has to be a finite field")
        from _sage_ffmat import _admit_vector
        if isinstance(length, int) and length > 0:
            _admit_vector(F, int(length))
        q, given_offset, given_jump = int(F.order()), offset, jump_size
        n, delta, offset, jump, s = _check_bch(q, length, designed_distance, offset, jump_size)
        if primitive_root is None:
            S, given = _splitting_field(F, s), False
            z = F.multiplicative_generator() if S is F else S.gen()
            root = z ** ((int(S.order()) - 1) // n)
            if not _has_order(root, n):
                raise ValueError("no primitive n-th root of unity was found; give a primitive_root")
        else:
            root, given = primitive_root, True
            S = root.parent() if hasattr(root, "parent") and not isinstance(root, int) else None
            size, degree = 1, 0
            if _is_finite_field(S):
                while size < int(S.order()):
                    size *= q
                    degree += 1
            if S is None or not degree or size != int(S.order()):
                raise ValueError("primitive_root must belong to an extension of the base field")
            if degree != s or not _has_order(root, n):
                raise ValueError("primitive_root must be a primitive n-th root of unity")
        AbstractLinearCode.__init__(self, F, n, "Vector", "UnderlyingGRS")
        self._delta, self._offset, self._jump, self._root = delta, offset, jump, root
        self._given = designed_distance, given_offset, given_jump
        self._defining_set = _cosets(q, n, offset, jump, delta - 1)
        self._dimension = n - len(self._defining_set)
        self._embedding = _FieldEmbedding(F, S, least=given)
        self._g = _generator(root, n, q, self._defining_set, self._embedding.down, F(1))
        self._H = self._grs = self._compared_root = None

    def _repr_(self):
        return "[%d, %d] BCH Code over %s with designed distance %d" % (self._length, self._dimension, _field_name(self._base_field), self._delta)

    def _latex_(self):
        return "[%d, %d] \\textnormal{ BCH Code over } %s \\textnormal{ with designed distance } %d" % (
            self._length, self._dimension, _sa().latex(self._base_field), self._delta)

    def __eq__(self, other):
        return isinstance(other, BCHCode) and _bch_equal(self._data(), other._data())

    def __ne__(self, other):
        return not self == other

    __hash__ = None

    def _data(self):
        # (a root given in the base field is compared as its image in the field of the default root)
        if self._compared_root is None:
            F, root = self._base_field, self._root
            if root.parent() == F and _degree_over_prime(F) > 1:
                try:
                    root = _FieldEmbedding(F, _splitting_field(F, 1)).up(root)
                except ValueError:
                    pass  # no Conway polynomial: no default root either
            self._compared_root = root
        root = self._compared_root
        return (self._base_field, self._length, self._offset, self._jump, self._defining_set, root.parent(), root)

    def decoder(self, decoder_name=None, *args, **kwargs):
        """The decoder of the given name (the default one if None).

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 15, 5).decoder()
            Decoder through the underlying GRS code of [15, 7] BCH Code over GF(2) with designed distance 5
            sage: codes.BCHCode(GF(2), 7, 1).decoder("Syndrome").decoding_radius()
            0
        """
        try:
            D = AbstractLinearCode.decoder(self, decoder_name, *args, **kwargs)
        except TypeError as e:
            raise ValueError("the decoder %s cannot be made with these arguments: %s" % (decoder_name or self._default_decoder_name, e)) from None
        if self._dimension == self._length and isinstance(D, LinearCodeSyndromeDecoder) and D._table is None:
            # (the parity check matrix has no columns; the only syndrome is the empty one)
            s = _vector(self._base_field, [])
            s.set_immutable()
            D._table, D._tmax = {s: self.zero()}, 0
        return D

    def _as_given(self, i):
        x = self._given[i]
        return _sa().Integer(x) if isinstance(x, int) and not isinstance(x, bool) else x

    def designed_distance(self):
        """The designed distance, as given (the minimum distance is at least this).

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 15, 4).designed_distance()
            4
        """
        return self._as_given(0)

    def offset(self):
        """The exponent of the first of the consecutive zeros, as given.

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 15, 4, offset=1).offset()
            1
        """
        return self._as_given(1)

    def jump_size(self):
        """The step between the exponents of the consecutive zeros, as given.

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 15, 4, jump_size=2).jump_size()
            2
        """
        return self._as_given(2)

    def primitive_root(self):
        """The primitive n-th root of unity whose powers are the zeros of the code.

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 21, 5).primitive_root()
            z6^3
            sage: codes.BCHCode(GF(7), 6, 3).primitive_root()
            3
        """
        return self._root

    def defining_set(self, primitive_root=None):
        """The exponents e with c(r^e) = 0 for all codewords c, r the primitive root (of the code, if none is given).

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 15, 3).defining_set()
            [1, 2, 4, 8]
            sage: C = codes.BCHCode(GF(2), 7, 3); C.defining_set(C.primitive_root()^3)
            [3, 5, 6]
        """
        exponents, n = self._defining_set, self._length
        if primitive_root is not None and primitive_root != self._root:
            x, t = self._root, 1
            while x != primitive_root and t < n:
                x, t = x * self._root, t + 1
            if t >= n or math.gcd(t, n) != 1:
                raise ValueError("primitive_root must be a primitive n-th root of unity in the field of the code's root")
            inverse = pow(t, -1, n)
            exponents = sorted(e * inverse % n for e in exponents)
        return [_sa().Integer(e) for e in exponents]

    def generator_polynomial(self):
        """The monic polynomial of least degree whose multiples are the codewords.

        EXAMPLES::

            sage: codes.BCHCode(GF(4, 'a'), 15, 3, jump_size=2).generator_polynomial()
            x^4 + a*x^3 + a
        """
        return _sa().PolynomialRing(self._base_field, "x")(list(self._g))

    def parity_check_matrix(self):
        """The matrix of the shifts of the reversed polynomial (x^n - 1)/g, g the generator polynomial; for the
        whole space the matrix without rows and columns over the integers.

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 7, 3).parity_check_matrix()
            [1 0 1 1 1 0 0]
            [0 1 0 1 1 1 0]
            [0 0 1 0 1 1 1]
            sage: codes.BCHCode(GF(2), 7, 1).parity_check_matrix().dimensions()
            (0, 0)
        """
        if self._H is None:
            F, n = self._base_field, self._length
            m = n - self._dimension
            from _sage_ffmat import _admit_size
            _admit_size(F, m, n)
            self._H = _frozen(_matrix(F, _parity_rows(self._g, n)) if m else _sa().matrix(_sa().ZZ, 0, 0))
        return self._H

    def bch_to_grs(self):
        """The generalized Reed-Solomon code over the splitting field whose words over the base field are this
        code; its minimum distance is the designed distance.  There is none for length 1.

        EXAMPLES::

            sage: C = codes.BCHCode(GF(2), 15, 3); C.bch_to_grs()
            [15, 13, 3] Reed-Solomon Code over GF(16)
            sage: codes.BCHCode(GF(3), 8, 3).bch_to_grs().column_multipliers()
            (2, 2, 2, 2, 2, 2, 2, 2)
        """
        if self._length == 1:
            raise TypeError("a BCH code of length 1 has no underlying generalized Reed-Solomon code")
        if self._grs is None:
            from _sage_ffmat import _admit_vector
            _admit_vector(self._root.parent(), self._length)
            k, points, multipliers = _grs_data(self._root, self._length, self._offset, self._jump, self._delta)
            self._grs = GeneralizedReedSolomonCode(points, k, multipliers)
        return self._grs


class BCHUnderlyingGRSDecoder(Decoder):
    """The decoder of a BCH code that decodes in the generalized Reed-Solomon code around it, by a decoder of
    that code (its name, and the options it takes).

    Up to decoding_radius() errors are always corrected.  For more errors the decoder of the GRS code decides:
    it finds a word, perhaps farther away, or raises a DecodingError (a ZeroDivisionError for some words); a word
    it finds with an entry outside the base field is a ValueError.

    EXAMPLES::

        sage: C = codes.BCHCode(GF(2), 15, 5); D = codes.decoders.BCHUnderlyingGRSDecoder(C); D
        Decoder through the underlying GRS code of [15, 7] BCH Code over GF(2) with designed distance 5
        sage: D.decode_to_code(vector(GF(2), [0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]))
        (1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0)
        sage: D.decode_to_code(vector(GF(2), [0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 0]))
        Traceback (most recent call last):
        ...
        sage.coding.decoder.DecodingError: Decoding failed because the number of errors exceeded the decoding radius
    """

    _NOT_A_WORD = "The word to decode has to be in the ambient space of the code"

    def __init__(self, code, grs_decoder="KeyEquationSyndrome", **kwargs):
        self._grs_code = code.bch_to_grs()
        Decoder.__init__(self, code, code.ambient_space(), "Vector")
        try:
            self._grs_decoder = self._grs_code.decoder(grs_decoder, **kwargs)
        except TypeError as e:
            raise ValueError("the decoder %s cannot be made with these arguments: %s" % (grs_decoder, e)) from None

    def _repr_(self):
        return "Decoder through the underlying GRS code of %s" % (self._code,)

    def _latex_(self):
        return "\\textnormal{Decoder through the underlying GRS code of } %s" % (_sa().latex(self._code),)

    __hash__ = None

    def decoder_type(self):
        """What the decoder does, as a set of words."""
        D = self._grs_decoder
        if isinstance(D, GRSErrorErasureDecoder):
            return D.decoder_type()
        if isinstance(D, LinearCodeInformationSetDecoder):
            return {"hard-decision", "bounded-distance", "might-fail", "not-always-closest", "probabilistic"}
        if isinstance(D, LinearCodeSyndromeDecoder):
            # (the GRS code has minimum distance n - k + 1, so more than (n - k)//2 errors can lead to a wrong word)
            safe = D._max <= (self._grs_code._length - self._grs_code._dimension) // 2
            return {"hard-decision", "bounded_distance", "always-succeed" if safe else "might-error"}
        words = {"hard-decision", "always-succeed"}
        if isinstance(D, LinearCodeNearestNeighborDecoder):
            words.add("complete")
        if isinstance(D, GRSGuruswamiSudanDecoder):
            words.add("list-decoder")
        return words

    def grs_code(self):
        """The generalized Reed-Solomon code around the BCH code.

        EXAMPLES::

            sage: codes.decoders.BCHUnderlyingGRSDecoder(codes.BCHCode(GF(2), 15, 3)).grs_code()
            [15, 13, 3] Reed-Solomon Code over GF(16)
        """
        return self._grs_code

    def grs_decoder(self):
        """The decoder used for that code.

        EXAMPLES::

            sage: codes.decoders.BCHUnderlyingGRSDecoder(codes.BCHCode(GF(4, 'a'), 15, 3, jump_size=2)).grs_decoder()
            Key equation decoder for [15, 13, 3] Generalized Reed-Solomon Code over GF(16)
        """
        return self._grs_decoder

    def decoding_radius(self):
        """The largest number of errors that are always corrected.

        EXAMPLES::

            sage: codes.decoders.BCHUnderlyingGRSDecoder(codes.BCHCode(GF(2), 15, 5)).decoding_radius()
            2
        """
        return self._grs_decoder.decoding_radius()

    def bch_word_to_grs(self, c):
        """The word with its entries taken to the field of the GRS code.

        EXAMPLES::

            sage: D = codes.decoders.BCHUnderlyingGRSDecoder(codes.BCHCode(GF(2), 15, 5))
            sage: D.bch_word_to_grs(vector(GF(2), [1] * 15)).parent()
            Vector space of dimension 15 over Finite Field in z4 of size 2^4
        """
        E = self._code._embedding
        return _vector(self._grs_code.base_field(), [E.up(self._entry(x)) for x in c])

    def grs_word_to_bch(self, c):
        """The word with its entries taken back to the base field; a ValueError if one is not in it.

        EXAMPLES::

            sage: D = codes.decoders.BCHUnderlyingGRSDecoder(codes.BCHCode(GF(2), 15, 5))
            sage: D.grs_word_to_bch(vector(GF(16), [1] * 15)).parent()
            Vector space of dimension 15 over Finite Field of size 2
        """
        out = self._word_over_base(c)
        if out is None:
            raise ValueError("the word has an entry that is not in the image of %s" % (self._code._base_field,))
        return out

    def _word_over_base(self, c):
        S, E = self._grs_code.base_field(), self._code._embedding
        F = self._code._base_field
        out = [x if hasattr(x, "parent") and x.parent() is F and F is not S else E.down(S(x)) for x in c]
        return None if any(x is None for x in out) else _vector(self._code._base_field, out)

    def _entry(self, x):
        """x as an element of the base field: by the field's conversion, whose errors pass through, except that an
        element of a ring of another characteristic, a string and None are a ValueError; so is an element of a
        larger finite field that is not in the base field."""
        F = self._code._base_field
        P = x.parent() if hasattr(x, "parent") and not isinstance(x, int) else None
        if P is F or P == F:
            return F(x)
        if P is None:
            if isinstance(x, float) and x == int(x) or isinstance(x, int):
                return F(int(x))
            if x is None or isinstance(x, str):
                raise ValueError(self._NOT_A_WORD)
            if hasattr(x, "__len__") or isinstance(x, float):
                raise TypeError("%s cannot be converted into %s" % (x, F))
            return F(x)
        if _is_finite_field(P):
            out = None
            try:
                if P == self._grs_code.base_field():
                    out = self._code._embedding.down(x)
                elif F.has_coerce_map_from(P):
                    out = F(x)
                elif P.has_coerce_map_from(F):
                    y = F(x)
                    out = y if P(y) == x else None
            except (ArithmeticError, AttributeError, TypeError, ValueError):
                out = None
            if out is None:
                raise ValueError(self._NOT_A_WORD)
            return out
        try:
            p = int(P.characteristic())
        except (AttributeError, NotImplementedError):
            p = 0
        if p % int(F.characteristic()):
            raise ValueError(self._NOT_A_WORD)
        if getattr(x, "is_constant", None) and hasattr(x, "constant_coefficient") and x.is_constant():
            return self._entry(x.constant_coefficient())
        if F.order() == F.characteristic() and str(P).startswith("Real Interval") and x == int(x.lower()):
            return self._entry(int(x.lower()))
        return F(x)

    def decode_to_code(self, y):
        """The codeword that the decoder of the GRS code finds for y (a list of codewords, if it is a list decoder:
        then the words with an entry outside the base field are left out).

        EXAMPLES::

            sage: C = codes.BCHCode(GF(2), 15, 5)
            sage: y = vector(GF(2), [1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0])
            sage: codes.decoders.BCHUnderlyingGRSDecoder(C, "Gao").decode_to_code(y)
            (1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0)
            sage: codes.decoders.BCHUnderlyingGRSDecoder(C, "GuruswamiSudan", tau=2).decode_to_code(y)
            [(1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0)]
            sage: C = codes.BCHCode(GF(2), 7, 3, offset=2)
            sage: C.decode_to_code(vector(GF(2), [1, 0, 1, 0, 1, 0, 1]))
            Traceback (most recent call last):
            ...
            ValueError: the word has an entry that is not in the image of Finite Field of size 2
        """
        y = list(y)
        if len(y) != self._code._length:
            raise ValueError(self._NOT_A_WORD)
        found = self._grs_decoder.decode_to_code(self.bch_word_to_grs(y))
        if isinstance(found, list) and not hasattr(found, "base_ring"):
            return [c for c in map(self._word_over_base, found) if c is not None]
        return self.grs_word_to_bch(found)

    def decode_to_message(self, r):
        """The message of the codeword (a list, if there is a list of codewords).

        EXAMPLES::

            sage: C = codes.BCHCode(GF(2), 15, 5); D = codes.decoders.BCHUnderlyingGRSDecoder(C)
            sage: D.decode_to_message(vector(GF(2), [1] * 15))
            (1, 1, 1, 1, 0, 0, 1)
        """
        E = self.connected_encoder()
        c = self.decode_to_code(r)
        if isinstance(c, list) and not hasattr(c, "base_ring"):
            return [E.unencode_nocheck(w) for w in c]
        return E.unencode_nocheck(c)


BCHCode._registered_decoders = dict(BCHCode._registered_decoders)
BCHCode._registered_decoders["UnderlyingGRS"] = BCHUnderlyingGRSDecoder
BCHUnderlyingGRSDecoder.__module__ = "sage.coding.bch_code"


# --------------------------------------------- generalized Reed-Solomon codes

class GeneralizedReedSolomonCode(AbstractLinearCode):
    """The GRS code {(v_1 f(a_1), ..., v_n f(a_n)) : deg f < k}.

    EXAMPLES::

        sage: F = GF(13); C = codes.GeneralizedReedSolomonCode(F.list()[:12], 6, F.list()[1:13]); C
        [12, 6, 7] Generalized Reed-Solomon Code over GF(13)
        sage: C.minimum_distance(), C.base_ring()
        (7, Finite Field of size 13)
    """

    _registered_encoders = {}
    _registered_decoders = {}

    def __init__(self, evaluation_points, dimension, column_multipliers=None):
        pts = list(evaluation_points)
        if column_multipliers is not None and not hasattr(column_multipliers, "__len__"):
            # (a generator or another one-shot iterable is Sage's TypeError; it was consumed by the field
            # search and the multipliers silently became 1s (Codex narrow check of #9918))
            raise TypeError("the column multipliers must be a list, a tuple or a vector")
        # (the field of the points: the finite field any of them lies in, as Sage's; it was the first one's,
        # so [0, GF(5)(1)] was over GF(2); none, or integers only, is refused)
        # (the common field of the points and the column multipliers, as Sage's: GF(5) points with a GF(25)
        # multiplier make a code over GF(25), GF(3) and GF(9) points one over GF(9); a ring that is not a
        # field, Zmod(9), and parents with no common field, GF(2) and GF(3), are ValueErrors; audit B1407)
        cands = []
        for a in pts + ([] if column_multipliers is None else list(column_multipliers)):
            P = a.parent() if hasattr(a, "parent") and not isinstance(a, int) else None
            if P is not None and type(P).__name__ not in ("IntegerRing_", "IntegerRing") and hasattr(P, "order") and hasattr(P, "characteristic") and int(P.characteristic()) > 0:
                if not any(P is Q for Q in cands):
                    cands.append(P)
        if not cands:
            raise ValueError("Evaluation points must be in a finite field (and Integer Ring is not one)")
        F = None
        for P in cands:
            try:
                if all(Q is P or P.has_coerce_map_from(Q) for Q in cands):
                    F = P
                    break
            except (TypeError, NotImplementedError):
                continue
        if F is None:
            raise ValueError("the evaluation points and column multipliers must lie in a common finite field")
        try:
            is_field = F.is_field()
        except (AttributeError, NotImplementedError):
            is_field = True
        if not is_field:
            raise ValueError("Evaluation points must be in a finite field, not in %s" % (F,))
        n = len(pts)
        # distinct in F, after conversion (0 and 5 are one point of GF(5):
        # the systematic review's R2-EXT-F3)
        self._pts = [F(a) for a in pts]
        if len(set(self._pts)) != n:
            raise ValueError("there must be n distinct evaluation points")
        AbstractLinearCode.__init__(self, F, n, "EvaluationVector", "Gao")
        multipliers = [] if column_multipliers is None else [F(v) for v in column_multipliers]
        self._mult = multipliers or [F(1)] * n
        # the GRS distance n - k + 1 needs nonzero multipliers and 0 < k <= n
        if len(self._mult) != n:
            raise ValueError("there must be exactly %d column multipliers" % n)
        if any(v == 0 for v in self._mult):
            raise ValueError("all column multipliers must be nonzero")
        if dimension != int(dimension) or not 0 < int(dimension) <= n:
            raise ValueError("the dimension must be an integer with 0 < k <= n")
        self._dimension = int(dimension)

    def __eq__(self, other):
        # (the points, the multipliers and the dimension: Sage's, so GRS codes with multipliers 1 and 2
        # differ, and so does a LinearCode of the same space)
        return isinstance(other, GeneralizedReedSolomonCode) and (self._base_field, self._pts, self._mult, self._dimension) == (other._base_field, other._pts, other._mult, other._dimension)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash((self._length, self._dimension, tuple(self._pts)))

    def _repr_(self):
        kind = "Reed-Solomon Code" if all(v == 1 for v in self._mult) else "Generalized Reed-Solomon Code"
        return "[%d, %d, %d] %s over %s" % (self._length, self._dimension, self._length - self._dimension + 1, kind, _field_name(self._base_field))

    def minimum_distance(self, algorithm=None):
        """n - k + 1.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:7], 2); C.minimum_distance()
            5
        """
        return _sa().Integer(self._length - self._dimension + 1)

    def evaluation_points(self):
        """The evaluation points.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:5], 2).evaluation_points()
            (0, 1, 2, 3, 4)
        """
        return _vector(self._base_field, self._pts)  # (a vector, as Sage's: *2 scales it, a tuple repeated)

    def column_multipliers(self):
        """The column multipliers.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:5], 2).column_multipliers()
            (1, 1, 1, 1, 1)
        """
        return _vector(self._base_field, self._mult)

    def multipliers_product(self):
        """The products 1/prod_{j != i}(a_i - a_j).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:7], 2); C.multipliers_product()
            [6, 5, 4, 3, 2, 1]
        """
        out = []
        for i, a in enumerate(self._pts):
            p = self._base_field(1)
            for j, b in enumerate(self._pts):
                if j != i:
                    p = p * (a - b)
            out.append(1 / p)
        return out

    def dual_code(self):
        """The dual (again a GRS code).

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:12], 6, GF(13).list()[1:13]).dual_code()
            [12, 6, 7] Generalized Reed-Solomon Code over GF(13)
        """
        u = [m / v for m, v in zip(self.multipliers_product(), self._mult)]
        return GeneralizedReedSolomonCode(self._pts, self._length - self._dimension, u)

    def parity_check_matrix(self):
        """A parity check matrix (the generator matrix of the dual).

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:12], 6, GF(13).list()[1:13]).parity_check_matrix()[0]
            (12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12)
        """
        return self.dual_code().generator_matrix()

    def _poly_ring(self):
        return _sa().PolynomialRing(self._base_field, "x")

    def _evaluate(self, coeffs):
        F = self._base_field
        out = []
        for a, v in zip(self._pts, self._mult):
            s = F(0)
            for c in reversed(coeffs):
                s = s * a + c
            out.append(v * s)
        return _vector(F, out)


class GRSEvaluationVectorEncoder(Encoder):
    """Messages are vectors of coefficients."""

    def _repr_(self):
        return "Evaluation vector-style encoder for %s" % (self._code,)

    def generator_matrix(self):
        """The generator matrix (rows v_j a_j^i).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:6], 2); C.generator_matrix()
            [1 1 1 1 1]
            [1 2 3 4 5]
        """
        C = self._code
        F = C._base_field
        G = _matrix(F, [[v * a ** i for a, v in zip(C._pts, C._mult)] for i in range(C._dimension)])
        G.set_immutable()
        return G


class GRSEvaluationPolynomialEncoder(Encoder):
    """Messages are polynomials of degree < k."""

    def __init__(self, code, polynomial_ring=None):
        Encoder.__init__(self, code)
        self._R = code._poly_ring() if polynomial_ring is None else polynomial_ring
        if self._R.base_ring() != code.base_field():
            raise ValueError("polynomial_ring's base field has to be the same as code's")

    def _repr_(self):
        return "Evaluation polynomial-style encoder for %s" % (self._code,)

    def message_space(self):
        """The polynomial ring.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(59).list()[:40], 12).encoder("EvaluationPolynomial").message_space()
            Univariate Polynomial Ring in x over Finite Field of size 59
        """
        return self._R

    polynomial_ring = message_space

    def generator_matrix(self):
        return self._code.encoder("EvaluationVector").generator_matrix()

    def encode(self, p):
        """The evaluations of a polynomial.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:6], 2); x = polygen(GF(7))
            sage: C.encoder("EvaluationPolynomial").encode(x + 1)
            (2, 3, 4, 5, 6)
        """
        F = self._code._base_field
        coeffs = [F(c) for c in self._R(p).list()]
        if len(coeffs) > self._code._dimension:
            raise ValueError("The polynomial to encode must have degree at most %d" % (self._code._dimension - 1))
        return self._code._evaluate(coeffs)

    def unencode_nocheck(self, c):
        m = GRSEvaluationVectorEncoder(self._code).unencode_nocheck(c)
        return self._R(list(m))


class GRSSystematicEncoder(LinearCodeSystematicEncoder):
    def _base_matrix(self):
        return self._code.encoder("EvaluationVector").generator_matrix()


def _poly_divmod(a, b):
    """Polynomials over a field as coefficient lists (low degree first)."""
    a = list(a)
    q = [a[0] * 0] * max(len(a) - len(b) + 1, 1)
    inv = 1 / b[-1]
    while len(a) >= len(b) and any(x != 0 for x in a):
        c = a[-1] * inv
        d = len(a) - len(b)
        q[d] = c
        for i, x in enumerate(b):
            a[i + d] = a[i + d] - c * x
        while a and a[-1] == 0:
            a.pop()
    return q, a


def _ptrim(a):
    a = list(a)
    while a and a[-1] == 0:
        a.pop()
    return a


def _pmul(a, b, zero):
    if not a or not b:
        return []
    out = [zero] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b):
            out[i + j] = out[i + j] + x * y
    return _ptrim(out)


def _psub(a, b, zero):
    n = max(len(a), len(b))
    return _ptrim([(a[i] if i < len(a) else zero) - (b[i] if i < len(b) else zero) for i in range(n)])


def _gao(F, pts, ys, k):
    """Gao's decoding: f of degree < k with f(a_i) = y_i except at most
    (n - k)/2 positions, or None."""
    zero, one = F(0), F(1)
    n = len(pts)
    # interpolate R with R(a_i) = y_i
    R = []
    for i, (a, y) in enumerate(zip(pts, ys)):
        if y == 0:
            continue
        num = [one]
        den = one
        for j, b in enumerate(pts):
            if j != i:
                num = _pmul(num, [-b, one], zero)
                den = den * (a - b)
        R = _psub(R, [-(y / den) * c for c in num], zero)
    G0 = [one]
    for a in pts:
        G0 = _pmul(G0, [-a, one], zero)
    # partial extended Euclid on (G0, R)
    r0, r1 = G0, R
    s0, s1 = [], [one]
    bound = (n + k) / 2
    while r1 and len(r1) - 1 >= bound:
        q, r = _poly_divmod(r0, r1)
        r0, r1 = r1, _ptrim(r)
        s0, s1 = s1, _psub(s0, _pmul(q, s1, zero), zero)
    if not s1:
        return None
    f, rem = _poly_divmod(r1, s1) if r1 else ([zero], [])
    if _ptrim(rem) or len(_ptrim(f)) > k:
        return None
    return _ptrim(f)


class GRSGaoDecoder(Decoder):
    """Gao's decoder (extended Euclid)."""

    def __init__(self, code):
        Decoder.__init__(self, code, code.ambient_space(), "EvaluationPolynomial")

    def _repr_(self):
        return "Gao decoder for %s" % (self._code,)

    def decoding_radius(self):
        """(n - k) // 2.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(13).list()[:12], 6).decoder("Gao").decoding_radius()
            3
        """
        C = self._code
        return _sa().Integer((C._length - C._dimension) // 2)

    def _decode_poly(self, r):
        C = self._code
        F = C._base_field
        if not _in_vector_space(r, F, C._length):
            raise ValueError("The word to decode has to be in the ambient space of the code")
        ys = [F(x) / v for x, v in zip(r, C._mult)]
        f = _gao(F, C._pts, ys, C._dimension)
        if f is None:
            raise DecodingError("Decoding failed because the number of errors exceeded the decoding radius")
        return f

    def decode_to_message(self, r):
        """The polynomial f (with the codeword (v_i f(a_i))).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:6], 2); x = polygen(GF(7))
            sage: c = C.encoder("EvaluationPolynomial").encode(x + 1); r = vector(GF(7), [2, 3, 0, 5, 6])
            sage: C.decoder("Gao").decode_to_message(r)
            x + 1
        """
        return self.connected_encoder().message_space()(self._decode_poly(r))

    def decode_to_code(self, r):
        """The codeword.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:6], 2)
            sage: C.decoder("Gao").decode_to_code(vector(GF(7), [2, 3, 0, 5, 6]))
            (2, 3, 4, 5, 6)
        """
        f = self._decode_poly(r)
        F = self._code._base_field
        return self._code._evaluate(f + [F(0)] * (self._code._dimension - len(f)))


class GRSBerlekampWelchDecoder(GRSGaoDecoder):
    """The Berlekamp-Welch decoder (same results as Gao's for at most
    (n - k)/2 errors)."""

    def _repr_(self):
        return "Berlekamp-Welch decoder for %s" % (self._code,)


class GRSKeyEquationSyndromeDecoder(GRSGaoDecoder):
    """The key equation (syndrome) decoder."""

    def __init__(self, code):
        if any(a == 0 for a in code._pts):
            raise ValueError("Impossible to use this decoder over a GRS code which contains 0 amongst its evaluation points")
        Decoder.__init__(self, code, code.ambient_space(), "EvaluationVector")

    def _repr_(self):
        return "Key equation decoder for %s" % (self._code,)

    def decode_to_code(self, r):
        C = self._code
        F = C._base_field
        if not _in_vector_space(r, F, C._length):
            raise ValueError("The word to decode has to be in the ambient space of the code")
        r = _vector(F, r)
        m = C._length - C._dimension
        if not m:
            return r
        H = C.parity_check_matrix()
        s = _ptrim(H * r)
        if not s:
            return r

        # Solve locator * syndrome = evaluator (mod x^m) with the
        # early-terminated Euclidean algorithm (Roth, Introduction to
        # Coding Theory, pp. 183–195). For odd m, a cancellation in the
        # evaluator can yield a locator of degree m//2 + 1.
        zero, one = F(0), F(1)
        previous, evaluator = [zero] * m + [one], s
        previous_locator, locator = [], [one]
        while evaluator and len(evaluator) > m // 2:
            quotient, remainder = _poly_divmod(previous, evaluator)
            previous, evaluator = evaluator, _ptrim(remainder)
            previous_locator, locator = locator, _psub(previous_locator, _pmul(quotient, locator, zero), zero)

        R = C._poly_ring()
        L, E = R(locator), R(evaluator)
        derivative = L.derivative()
        word = list(r)
        roots = 0
        for i, a in enumerate(C._pts):
            inverse = one / a
            if L(inverse) == 0:
                slope = derivative(inverse)
                # Forney's formula using the first dual multiplier u_i
                # in H, for a locator whose roots are a_i^-1.
                word[i] += a * E(inverse) / (H[0, i] * slope)
                roots += 1
        c = _vector(F, word)
        if roots != L.degree() or not (H * c).is_zero():
            raise DecodingError("Decoding failed because the number of errors exceeded the decoding radius")
        return c

    def decode_to_message(self, r):
        return self.connected_encoder().unencode_nocheck(self.decode_to_code(r))


class GRSErrorErasureDecoder(Decoder):
    """The decoder of errors and erasures.  It takes a pair: the received word, and a vector over GF(2) with a 1
    at each erased place.  Gao's algorithm on the places that are not erased.

    EXAMPLES::

        sage: F = GF(13); C = codes.GeneralizedReedSolomonCode(F.list()[1:11], 4)
        sage: D = codes.decoders.GRSErrorErasureDecoder(C); D
        Error-Erasure decoder for [10, 4, 7] Reed-Solomon Code over GF(13)
        sage: y = vector(F, [11, 10, 12, 1, 6, 10, 0, 11, 9, 5]); e = vector(GF(2), [0, 0, 0, 0, 0, 0, 0, 1, 1, 0])
        sage: D.decode_to_code((y, e))
        (10, 10, 12, 1, 1, 10, 0, 8, 6, 5)
        sage: D.decode_to_code((y, vector(GF(2), [1] * 7 + [0] * 3)))
        Traceback (most recent call last):
        ...
        sage.coding.decoder.DecodingError: Too many erasures in the received word
    """

    def __init__(self, code):
        if not isinstance(code, GeneralizedReedSolomonCode):
            raise ValueError("code has to be a generalized Reed-Solomon code")
        Decoder.__init__(self, code, _Cartesian([code.ambient_space(), _sa().VectorSpace(_sa().GF(2), code._length)]), "EvaluationVector")

    def _repr_(self):
        return "Error-Erasure decoder for %s" % (self._code,)

    def _latex_(self):
        return "\\textnormal{Error-Erasure decoder for }%s" % (_sa().latex(self._code),)

    def __eq__(self, other):
        return isinstance(other, GRSErrorErasureDecoder) and self._code == other._code

    def __ne__(self, other):
        return not self == other

    __hash__ = None

    @staticmethod
    def decoder_type():
        """What the decoder does, as a set of words."""
        return {"error-erasure", "always-succeed"}

    def decoding_radius(self, number_erasures):
        """The largest number of errors that are always corrected beside this number of erasures (for a number
        that is no count the value of (n - k - number)/2, in its own ring).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(59).list()[:40], 12); D = C.decoder("ErrorErasure")
            sage: D.decoding_radius(5)
            11
            sage: D.decoding_radius(-1)
            14
            sage: D.decoding_radius(30)
            Traceback (most recent call last):
            ...
            ValueError: The number of erasures exceed decoding capability
            sage: D.decoding_radius(float(5)), D.decoding_radius(1/2)
            (11.0, 55/4)
        """
        r = _radius(self._code._length, self._code._dimension, number_erasures)
        return _sa().Integer(r) if isinstance(r, int) else r

    @staticmethod
    def _over_two(erasures, n):
        """Whether it is a vector of length n over GF(2), by its values: over a ring that maps to GF(2), or over a
        larger field of characteristic 2 with all entries 0 or 1."""
        if _in_vector_space(erasures, _sa().GF(2), n):
            return True
        base = getattr(erasures, "base_ring", None) if hasattr(erasures, "__len__") else None
        return base is not None and len(erasures) == n and _is_finite_field(base()) and int(base().characteristic()) == 2 and \
            all(x == 0 or x == 1 for x in erasures)

    def _coefficients(self, pair):
        """The coefficients of the message polynomial."""
        word, erasures = pair
        C = self._code
        F, n, k = C._base_field, C._length, C._dimension
        if not self._over_two(erasures, n):
            raise ValueError("The erasure vector has to be a vector over GF(2) of the same length as the code")
        if not _vector_in(word, C.ambient_space()):
            raise ValueError("The word to decode has to be in the ambient space of the code")
        flags = _erasure_flags(list(erasures), n, k)
        if _too_many_erasures(n, k, sum(flags)):
            raise DecodingError(_TOO_MANY_ERASURES)
        f = _error_erasure_decode(C._pts, C._mult, k, [F(x) for x in word], flags)
        if f is None:
            raise DecodingError(_TOO_MANY_ERRORS)
        return f

    def decode_to_message(self, word_and_erasure_vector):
        """The coefficients of the polynomial of degree < k that fits the word at the places that are not
        erased, but for as many errors as the decoding radius allows.

        EXAMPLES::

            sage: F = GF(13); D = codes.GeneralizedReedSolomonCode(F.list()[1:11], 4).decoder("ErrorErasure")
            sage: D.decode_to_message((vector(F, [11, 10, 12, 1, 6, 10, 0, 8, 6, 7]), vector(GF(2), 10)))
            (1, 2, 3, 4)
        """
        return _vector(self._code._base_field, self._coefficients(word_and_erasure_vector))

    def decode_to_code(self, r):
        """The codeword of that polynomial, the erased places filled in.

        EXAMPLES::

            sage: F = GF(13); D = codes.GeneralizedReedSolomonCode(F.list()[1:11], 4).decoder("ErrorErasure")
            sage: D.decode_to_code((vector(F, [11, 10, 12, 1, 6, 10, 0, 8, 6, 7]), vector(GF(2), 10)))
            (10, 10, 12, 1, 1, 10, 0, 8, 6, 5)
        """
        return self._code._evaluate(self._coefficients(r))


class GRSGuruswamiSudanDecoder(GRSGaoDecoder):
    """The Guruswami-Sudan list decoder: every codeword within tau of the received word, for tau below the
    Johnson radius n - sqrt(n (k - 1)), with Sage's parameters (s, l).  Within half the minimum distance by
    Gao's decoder; past it by search over the codewords.

    EXAMPLES::

        sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[:6], 1)
        sage: D = C.decoder("GuruswamiSudan", tau=3); D
        Guruswami-Sudan decoder for [6, 1, 6] Reed-Solomon Code over GF(7) decoding 3 errors with parameters (1, 2)
        sage: D.decoding_radius(), D.decode_to_code(vector(GF(7), (0, 0, 0, 1, 1, 1)))
        (3, [(0, 0, 0, 0, 0, 0), (1, 1, 1, 1, 1, 1)])
        sage: C.decoder("GuruswamiSudan", tau=6)
        Traceback (most recent call last):
        ...
        ValueError: The decoding radius must be less than the Johnson radius (which is 6.00)
    """

    def __init__(self, code, tau=None, parameters=None, interpolation_alg=None, root_finder=None):
        GRSGaoDecoder.__init__(self, code)
        if parameters is not None or interpolation_alg is not None or root_finder is not None:
            raise NotImplementedError("Guruswami-Sudan parameters, interpolation_alg and root_finder are not implemented")
        if not tau:
            raise ValueError("Specify either tau or parameters")
        n, k, tau = code._length, code._dimension, int(tau)
        # (tau below the Johnson radius, checked by _gs_parameters; it was capped at the unique radius, and
        # the radius reported was that, not tau)
        self._params = _gs_parameters(n, k, tau)
        self._tau = tau

    def _repr_(self):
        return "Guruswami-Sudan decoder for %s decoding %d errors with parameters %s" % (self._code, self._tau, self._params)

    def decoding_radius(self):
        """tau.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(7).list()[:6], 1).decoder("GuruswamiSudan", tau=1).decoding_radius()
            1
        """
        return _sa().Integer(self._tau)

    def parameters(self):
        """(s, l): the multiplicity and the list size, Sage's: the smallest s, then the smallest l >= 1, for
        which the interpolation has more unknowns than conditions.

        EXAMPLES::

            sage: codes.GeneralizedReedSolomonCode(GF(7).list()[:6], 1).decoder("GuruswamiSudan", tau=5).parameters()
            (1, 6)
        """
        return self._params

    def decode_to_code(self, r):
        """The list of the codewords within tau of r (in the order of their messages).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[:6], 1)
            sage: C.decoder("GuruswamiSudan", tau=1).decode_to_code(vector(GF(7), [0] * 6))
            [(0, 0, 0, 0, 0, 0)]
        """
        C = self._code
        F = C._base_field
        if not _in_vector_space(r, F, C._length):
            raise ValueError("The word to decode has to be in the ambient space of the code")
        r = _vector(F, r)
        if self._tau <= (C._length - C._dimension) // 2:
            # (one codeword at most: Gao's)
            try:
                c = GRSGaoDecoder.decode_to_code(self, r)
            except DecodingError:
                return []
            return [c] if (c - r).hamming_weight() <= self._tau else []
        return [c for c in C if (c - r).hamming_weight() <= self._tau]

    def decode_to_message(self, r):
        """The messages (polynomials) of the codewords within tau of r.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[:6], 1)
            sage: C.decoder("GuruswamiSudan", tau=3).decode_to_message(vector(GF(7), (0, 0, 0, 1, 1, 1)))
            [0, 1]
        """
        E = self.connected_encoder()
        return [E.unencode_nocheck(c) for c in self.decode_to_code(r)]

    parameters_given_tau = staticmethod(lambda tau, C: _gs_parameters_given_tau(tau, C))
    guruswami_sudan_decoding_radius = staticmethod(lambda C: _gs_decoding_radius(C))


def _gs_max_radius(n, k):
    """The largest tau below the Johnson radius n - sqrt(n (k - 1))."""
    tau = n - 1
    while tau > 0 and not ((n - tau) ** 2 > n * (k - 1)):
        tau -= 1
    return tau


def _gs_parameters_given_tau(tau, C):
    """Sage's GRSGuruswamiSudanDecoder.parameters_given_tau(tau, C)."""
    return _gs_parameters(C._length, C._dimension, int(tau))


def _gs_decoding_radius(C):
    """Sage's GRSGuruswamiSudanDecoder.guruswami_sudan_decoding_radius(C): the largest tau, and its (s, l)."""
    tau = _gs_max_radius(C._length, C._dimension)
    return (_sa().Integer(tau), _gs_parameters(C._length, C._dimension, tau))


def _gs_parameters(n, k, tau):
    """Sage's Guruswami-Sudan (s, l) for tau: the smallest multiplicity s, then the smallest list size
    l >= 1, such that the monomials x^i y^j of (1, k - 1)-weighted degree below s (n - tau), with j <= l,
    outnumber the n s (s + 1) / 2 interpolation conditions.  tau must be below the Johnson radius
    n - sqrt(n (k - 1)), compared exactly (at or past it no (s, l) exists: the search would not end)."""
    if not (0 <= tau < n and (n - tau) ** 2 > n * (k - 1)):
        raise ValueError("The decoding radius must be less than the Johnson radius (which is %.2f)" % (n - math.sqrt(n * (k - 1))))
    w = k - 1
    s = 1
    while True:
        D = s * (n - tau) - 1
        need = n * s * (s + 1) // 2
        l, count = 0, D + 1
        while w * (l + 1) <= D:
            l += 1
            count += D - w * l + 1
            if count > need:
                return (s, l)
        s += 1

for _n, _c in [("EvaluationVector", GRSEvaluationVectorEncoder), ("EvaluationPolynomial", GRSEvaluationPolynomialEncoder), ("Systematic", GRSSystematicEncoder)]:
    GeneralizedReedSolomonCode._registered_encoders[_n] = _c
for _n, _c in [("Gao", GRSGaoDecoder), ("BerlekampWelch", GRSBerlekampWelchDecoder), ("KeyEquationSyndrome", GRSKeyEquationSyndromeDecoder),
               ("ErrorErasure", GRSErrorErasureDecoder), ("GuruswamiSudan", GRSGuruswamiSudanDecoder),
               ("NearestNeighbor", LinearCodeNearestNeighborDecoder), ("Syndrome", LinearCodeSyndromeDecoder), ("InformationSet", LinearCodeInformationSetDecoder)]:
    GeneralizedReedSolomonCode._registered_decoders[_n] = _c

for _cls in (GRSEvaluationVectorEncoder, GRSEvaluationPolynomialEncoder, GRSSystematicEncoder, GRSGaoDecoder, GRSBerlekampWelchDecoder,
             GRSKeyEquationSyndromeDecoder, GRSErrorErasureDecoder, GRSGuruswamiSudanDecoder):
    _cls.__module__ = "sage.coding.grs_code"
del _n, _c, _cls


def random_linear_code(base_field, length, dimension):
    """A random [n, k] linear code.

    EXAMPLES::

        sage: C = codes.random_linear_code(GF(7), 10, 5); C
        [10, 5] linear code over GF(7)
    """
    F = base_field
    n, k = int(length), int(dimension)
    if n < 0:
        raise ArithmeticError("ncols must be nonnegative")
    if k < 0:
        raise ArithmeticError("nrows must be nonnegative")
    if k > n:
        raise ValueError("the dimension cannot exceed the length of the code")
    from _sage_ffmat import _admit_size
    _admit_size(F, k, n)
    if k == 0:
        return LinearCode(_sa().matrix(F, 0, n))
    while True:
        G = _matrix(F, [[F.random_element() for _ in range(n)] for _ in range(k)])
        if G.rank() == k:
            return LinearCode(G)


# ------------------------------------------------- linear rank metric codes

class LinearRankMetricCode(AbstractLinearCode):
    """A linear code over GF(q^m) with the rank metric relative to GF(q).

    EXAMPLES::

        sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C
        [3, 2] linear rank metric code over GF(4)/GF(2)
        sage: list(C)[:4]
        [(0, 0, 0), (1, 1, 0), (z2, z2, 0), (z2 + 1, z2 + 1, 0)]
    """

    _registered_encoders = {"GeneratorMatrix": LinearCodeGeneratorMatrixEncoder}
    _registered_decoders = {"NearestNeighbor": LinearCodeNearestNeighborDecoder}

    def __init__(self, generator, sub_field=None, basis=None):
        G = generator
        F = G.base_ring()
        if not F.is_field():
            raise ValueError("'generator' must be defined on a field (not a ring)")
        if sub_field is not None and not sub_field.is_field():
            raise ValueError("'sub_field' must be a field (and %s is not one)" % (sub_field,))
        if not F.is_finite() or sub_field is not None and (
                not sub_field.is_finite() or sub_field.characteristic() != F.characteristic()):
            raise ValueError("'sub_field' has to be a subfield of 'base_field'")
        AbstractLinearCode.__init__(self, F, G.ncols(), "GeneratorMatrix", "NearestNeighbor", metric="rank")
        r = G.rank()
        if r < G.nrows():
            # dependent rows: a basis of the row space, so that the encoder
            # is a bijection onto the code (the zero row of [[0, 0], [1, 0]]
            # encoded every message as 0: the systematic review's R2-EXT-F8)
            E = G.echelon_form()
            G = _matrix(F, [list(E.row(i)) for i in range(r)]) if r else _sa().matrix(F, 0, G.ncols())
        self._generator_matrix = G
        self._dimension = r
        p = int(F.characteristic())
        self._sub = _sa().GF(p) if sub_field is None else sub_field
        q = int(self._sub.order())
        Q = int(F.order())
        m = 0
        while q ** m < Q:
            m += 1
        if q ** m != Q:
            raise ValueError("'sub_field' has to be a subfield of 'base_field'")
        self._m = m
        z = F.gen() if Q != q else F(1)
        # (the matrix form uses the power basis 1, z, ..., as Sage 10.10's does whatever basis is given: with
        # basis=[a, 1] the vector (1) is the column (1, 0))
        self._basis = [z ** i for i in range(m)]

    def _repr_(self):
        return "[%d, %d] linear rank metric code over GF(%d)/GF(%d)" % (self._length, self._dimension, int(self._base_field.order()), int(self._sub.order()))

    def extension_degree(self):
        """The degree m of GF(q^m) over GF(q).

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.extension_degree()
            2
        """
        return _sa().Integer(self._m)

    def sub_field(self):
        """The subfield GF(q).

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.sub_field()
            Finite Field of size 2
        """
        return self._sub

    def _coords(self, x):
        """The coordinates of x in the basis over the subfield."""
        F = self._base_field
        for t in itertools.product(_elements(self._sub), repeat=self._m):
            s = F(0)
            for c, b in zip(t, self._basis):
                s = s + F(c) * b
            if s == x:
                return list(t)
        raise ValueError("not expressible")

    def matrix_form_of_vector(self, word):
        """The m x n matrix of the coordinates of the entries.

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]]))
            sage: C.matrix_form_of_vector(C[2])
            [0 0 0]
            [1 1 0]
        """
        # (relative to the word's own field, as Sage's: a word over the subfield is one row, its entries;
        # over GF(q^m) it is m rows of coordinates; audit B1407)
        base = getattr(word, "base_ring", lambda: self._base_field)()
        if base is self._sub or (base is not self._base_field and int(base.order()) == int(self._sub.order())):
            return _matrix(self._sub, [[self._sub(x) for x in word]])
        cols = [self._coords(self._base_field(x)) for x in word]
        return _matrix(self._sub, [[c[i] for c in cols] for i in range(self._m)])

    def vector_form_of_matrix(self, M):
        """The vector of a matrix form.

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.vector_form_of_matrix(C.matrix_form_of_vector(C[2])) == C[2]
            True
        """
        F = self._base_field
        # (as Sage's: the matrix has as many rows as F's degree over the matrix's own field, so GF(q^m) is
        # one row, the vector itself, the subfield m rows, and GF(4) under GF(16) two; any other number of
        # rows is a TypeError (audit B1407; Codex narrow check of #9918: GF(4) rows were read as four))
        R = M.base_ring()
        q, Q = int(R.order()), int(F.order())
        rows = 0
        while q ** rows < Q:
            rows += 1
        if q ** rows != Q:
            raise TypeError("%s is not a subfield of %s" % (R, F))
        if M.nrows() != rows:
            raise TypeError("the matrix must have %d rows over %s" % (rows, R))
        if rows == 1:
            return _vector(F, [F(M[0, j]) for j in range(M.ncols())])
        basis = self._basis if rows == self._m else [F.gen() ** i for i in range(rows)]
        return _vector(F, [sum((F(M[i, j]) * basis[i] for i in range(rows)), F(0)) for j in range(M.ncols())])

    def rank_weight_of_vector(self, word):
        """The rank of the matrix form.

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.rank_weight_of_vector(C[1])
            1
        """
        return self.matrix_form_of_vector(word).rank()

    def rank_distance_between_vectors(self, left, right):
        """The rank weight of the difference.

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.rank_distance_between_vectors(C[1], C[2])
            1
        """
        return self.rank_weight_of_vector(left - right)

    def minimum_distance(self, algorithm=None):
        """The minimum rank distance.

        EXAMPLES::

            sage: C = codes.LinearRankMetricCode(Matrix(GF(4), [[1, 1, 0], [0, 0, 1]])); C.minimum_distance()
            1
        """
        return _sa().Integer(min(self.rank_weight_of_vector(c) for c in self if not c.is_zero()))


# ------------------------------------------------------------- the catalog

class _Codes:
    """The catalog of codes (codes.HammingCode, ...)."""

    def __init__(self):
        self.HammingCode = HammingCode
        self.GolayCode = GolayCode
        self.BCHCode = BCHCode
        self.GeneralizedReedSolomonCode = GeneralizedReedSolomonCode
        self.LinearRankMetricCode = LinearRankMetricCode
        self.random_linear_code = random_linear_code
        self.LinearCode = LinearCode
        self.decoders = _Decoders()
        self.encoders = _Encoders()

    def ReedSolomonCode(self, base_field, length, dimension, primitive_root=None):
        """The Reed-Solomon code (GRS with multipliers 1) on the powers of a primitive n-th root of unity.

        EXAMPLES::

            sage: codes.ReedSolomonCode(GF(7), 6, 3)
            [6, 3, 4] Reed-Solomon Code over GF(7)
            sage: codes.ReedSolomonCode(GF(7), 3, 2).evaluation_points(), codes.ReedSolomonCode(GF(7), 3, 2, GF(7)(4)).evaluation_points()
            ((1, 2, 4), (1, 4, 2))
        """
        F = base_field
        n, q = int(length), int(F.order())
        # (the points are the powers of a primitive n-th root of unity, as Sage's: (1, 2, 4) for n = 3 over
        # GF(7); they were the first n field elements, (0, 1, 2))
        if n < 1 or (q - 1) % n:
            raise ValueError("A classical Reed-Solomon code has a length which divides the field cardinality minus 1")
        F1 = F(1)
        if primitive_root is None:
            w = F1 if n == 1 else F.multiplicative_generator() ** ((q - 1) // n)
        else:
            w = F(primitive_root)
            if not _has_order(w, n):
                raise ValueError("Supplied primitive_root is not a primitive n'th root of unity")
        from _sage_ffmat import _admit_vector
        _admit_vector(F, n)
        pts, x = [], F1
        for _ in range(n):
            pts.append(x)
            x = x * w
        return GeneralizedReedSolomonCode(pts, dimension)

    def __repr__(self):
        return "The catalog of codes"


class _Decoders:
    """The catalog of decoders (codes.decoders.LinearCodeInformationSetDecoder, ...), as Sage's."""

    def __init__(self):
        self.LinearCodeSyndromeDecoder = LinearCodeSyndromeDecoder
        self.LinearCodeNearestNeighborDecoder = LinearCodeNearestNeighborDecoder
        self.LinearCodeInformationSetDecoder = LinearCodeInformationSetDecoder
        self.GRSGaoDecoder = GRSGaoDecoder
        self.GRSBerlekampWelchDecoder = GRSBerlekampWelchDecoder
        self.GRSKeyEquationSyndromeDecoder = GRSKeyEquationSyndromeDecoder
        self.GRSErrorErasureDecoder = GRSErrorErasureDecoder
        self.GRSGuruswamiSudanDecoder = GRSGuruswamiSudanDecoder
        self.BCHUnderlyingGRSDecoder = BCHUnderlyingGRSDecoder

    def __repr__(self):
        return "The catalog of decoders"


class _Encoders:
    """The catalog of encoders (codes.encoders.LinearCodeSystematicEncoder, ...), as Sage's."""

    def __init__(self):
        self.LinearCodeGeneratorMatrixEncoder = LinearCodeGeneratorMatrixEncoder
        self.LinearCodeSystematicEncoder = LinearCodeSystematicEncoder
        self.GRSEvaluationVectorEncoder = GRSEvaluationVectorEncoder
        self.GRSEvaluationPolynomialEncoder = GRSEvaluationPolynomialEncoder

    def __repr__(self):
        return "The catalog of encoders"


codes = _Codes()


# -------------------------------------- shift registers and Berlekamp-Massey

def lfsr_sequence(key, fill, n):
    """The first n terms of the LFSR sequence s_{i+k} = sum key_j s_{i+j}.

    EXAMPLES::

        sage: F = GF(2); o = F(0); l = F(1); key = [l,o,o,l]; fill = [l,l,o,l]
        sage: lfsr_sequence(key, fill, 20)
        [1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 0, 1, 0]
    """
    if not isinstance(key, list):
        raise TypeError("key must be a list")
    # (the coefficients' common parent, that of their sum: 1 and GF(7)(1) meet in GF(7))
    try:
        P = _sa().parent(sum(key[1:], key[0]))
        finite = P.is_field() and P.is_finite()
    except (AttributeError, IndexError, TypeError):
        finite = False
    if not finite:
        raise TypeError("universe of sequence must be a finite field")
    # (2.7 and 5/2 terms are a TypeError, as in Sage; SR(3) is 3)
    n = max(int(_sa()._index_value(n)) if _sa().parent(n) is _sa().SR else _operator.index(n), 0)
    k = len(fill)
    s = list(fill)
    # (a term's successor is computed with it, so that a key shorter than the
    # fill is an error for every n > 0, as in Sage)
    for i in range(n):
        t = key[0] * s[i]
        for j in range(1, k):
            t = t + key[j] * s[i + j]
        s.append(t)
    return s[:n]


def lfsr_autocorrelation(L, p, k):
    """The autocorrelation (1/p) sum_{i<p} L_i L_{i+k} (indices mod p).

    EXAMPLES::

        sage: F = GF(2); s = lfsr_sequence([F(1),F(0),F(0),F(1)], [F(1),F(1),F(0),F(1)], 20)
        sage: lfsr_autocorrelation(s, 15, 7), lfsr_autocorrelation(s, 15, 0)
        (4/15, 8/15)
    """
    if p is None or k is None:
        raise TypeError("the period and the shift must be integers, not None")
    p, k = int(_sa()._index_value(p)), int(_sa()._index_value(k))
    if p <= 0:
        return _sa().Integer(0)
    from fractions import Fraction
    tot = sum(int(L[i]) * int(L[(i + k) % p]) for i in range(p))
    return _sa()._q(Fraction(tot, p))


def berlekamp_massey(a):
    """The minimal polynomial of a linear recurrence sequence.

    EXAMPLES::

        sage: from sage.matrix.berlekamp_massey import berlekamp_massey
        sage: F = GF(2); s = lfsr_sequence([F(1),F(0),F(0),F(1)], [F(1),F(1),F(0),F(1)], 20); berlekamp_massey(s)
        x^4 + x^3 + 1
    """
    a = list(a)
    F = a[0].parent()
    C = _connection(a, F)
    R = _sa().PolynomialRing(F, "x")
    L = len(C) - 1
    # the reciprocal of the connection polynomial
    return R(list(reversed(C + [F(0)] * (L + 1 - len(C)))))


def _connection(s, F):
    """The connection polynomial (Berlekamp-Massey), as coefficients."""
    zero, one = F(0), F(1)
    C, B = [one], [one]
    L, m, b = 0, 1, one
    for n in range(len(s)):
        d = s[n]
        for i in range(1, L + 1):
            if i < len(C):
                d = d + C[i] * s[n - i]
        if d == 0:
            m += 1
            continue
        T = list(C)
        coef = d / b
        shifted = [zero] * m + B
        C = C + [zero] * max(0, len(shifted) - len(C))
        for i, x in enumerate(shifted):
            C[i] = C[i] - coef * x
        if 2 * L <= n:
            L = n + 1 - L
            B, b, m = T, d, 1
        else:
            m += 1
    C = C[:L + 1] + [zero] * max(0, L + 1 - len(C))
    return C


def lfsr_connection_polynomial(s):
    """The connection polynomial of a sequence (Berlekamp-Massey).

    EXAMPLES::

        sage: F = GF(2); s = lfsr_sequence([F(1),F(0),F(0),F(1)], [F(1),F(1),F(0),F(1)], 20); lfsr_connection_polynomial(s)
        x^4 + x + 1
    """
    s = list(s)
    F = s[0].parent()
    C = _connection(s, F)
    return _sa().PolynomialRing(F, "x")(C)


class IndexedSequence:
    """A sequence with an index set.

    EXAMPLES::

        sage: IndexedSequence([1, 2, 3], range(3))
        Indexed sequence: [1, 2, 3]
            indexed by range(0, 3)
    """

    def __init__(self, L, index_object):
        self._L, self._J = list(L), index_object

    def __repr__(self):
        return "Indexed sequence: %s\n    indexed by %s" % (self._L, self._J)

    def list(self):
        """The values.

        EXAMPLES::

            sage: IndexedSequence([1, 2, 3], range(3)).list()
            [1, 2, 3]
        """
        return list(self._L)

    def index_object(self):
        """The index set.

        EXAMPLES::

            sage: IndexedSequence([1, 2, 3], range(3)).index_object()
            range(0, 3)
        """
        return self._J

    def plot_histogram(self, clr=(0, 0, 1), eps=0.4):
        """A bar chart of the values.

        EXAMPLES::

            sage: IndexedSequence([1, 2, 3], range(3)).plot_histogram()
            Graphics object consisting of 6 graphics primitives
        """
        sa = _sa()
        g = sa.Graphics()
        for i, v in zip(list(self._J), self._L):
            x = float(i)
            pts = [(x - eps, 0), (x - eps, float(v)), (x + eps, float(v)), (x + eps, 0)]
            g += sa.polygon(pts, rgbcolor=clr)
            g += sa.line(pts + [pts[0]], rgbcolor=(0, 0, 0))
        return g


# ------------------------------------------------------------ cryptosystems

class AlphabeticStringMonoid:
    """The free monoid on the letters A-Z.

    EXAMPLES::

        sage: S = AlphabeticStrings(); S
        Free alphabetic string monoid on A-Z
    """

    def __repr__(self):
        return "Free alphabetic string monoid on A-Z"

    def __call__(self, x):
        """A string (from text or a list of integers).

        EXAMPLES::

            sage: S = AlphabeticStrings(); S('HELLOWORLD'), S([7, 4, 11, 11, 14])
            (HELLOWORLD, HELLO)
        """
        if isinstance(x, AlphabeticString):
            return x
        if isinstance(x, str):
            # the letters A-Z only (other characters, including non-ASCII
            # letters, are dropped)
            return AlphabeticString(self, "".join(c for c in x.upper() if "A" <= c <= "Z"))
        import operator
        out = []
        for i in x:
            try:
                k = operator.index(i)
            except TypeError:
                raise TypeError("letter indices must be integers, not %r" % (i,))
            if not 0 <= k < 26:
                raise ValueError("letter indices must be in 0..25, not %d" % k)
            out.append(chr(65 + k))
        return AlphabeticString(self, "".join(out))

    def ngens(self):
        """The number of letters.

        EXAMPLES::

            sage: S = AlphabeticStrings(); S.ngens()
            26
        """
        return _sa().Integer(26)

    def gens(self):
        """The letters.

        EXAMPLES::

            sage: S = AlphabeticStrings(); S.gens()[:3]
            (A, B, C)
        """
        return tuple(AlphabeticString(self, chr(65 + i)) for i in range(26))

    def __eq__(self, other):
        return isinstance(other, AlphabeticStringMonoid)

    def __hash__(self):
        return hash("AlphabeticStrings")


def AlphabeticStrings():
    """The monoid of strings on A-Z.

    EXAMPLES::

        sage: S = AlphabeticStrings(); S, S("THECAT")
        (Free alphabetic string monoid on A-Z, THECAT)
    """
    return AlphabeticStringMonoid()


class AlphabeticString:
    """

    EXAMPLES::

        sage: S = AlphabeticStrings(); m = S('THECAT'); m, len(m), m * m
        (THECAT, 6, THECATTHECAT)
    """
    def __init__(self, P, s):
        self._P, self._s = P, s

    def __repr__(self):
        return self._s

    def __str__(self):
        return self._s

    def __len__(self):
        return len(self._s)

    def __eq__(self, other):
        return isinstance(other, AlphabeticString) and self._s == other._s

    def __hash__(self):
        return hash(self._s)

    def __mul__(self, other):
        return AlphabeticString(self._P, self._s + other._s)

    def __getitem__(self, i):
        return AlphabeticString(self._P, self._s[i])

    def parent(self):
        """The monoid.

        EXAMPLES::

            sage: S = AlphabeticStrings(); S('AB').parent()
            Free alphabetic string monoid on A-Z
        """
        return self._P


class SubstitutionCryptosystem:
    """Monoalphabetic substitution: a key is a permutation of the alphabet
    (a string of the 26 letters).

    EXAMPLES::

        sage: S = AlphabeticStrings(); E = SubstitutionCryptosystem(S); e = E(S([25 - i for i in range(26)]))
        sage: e(S("THECATINTHEHAT"))
        GSVXZGRMGSVSZG
    """

    def __init__(self, S):
        self._S = S

    def __repr__(self):
        return "Substitution cryptosystem on %s" % (self._S,)

    def __call__(self, K):
        """The cipher of a key.

        EXAMPLES::

            sage: S = AlphabeticStrings(); E = SubstitutionCryptosystem(S); E(S([25 - i for i in range(26)]))
            Substitution cipher on Free alphabetic string monoid on A-Z
        """
        if sorted(K._s) != [chr(65 + i) for i in range(26)]:
            raise ValueError("a substitution key must be a permutation of the 26 letters")
        return _Cipher(self, lambda m: AlphabeticString(self._S, "".join(K._s[ord(c) - 65] for c in m._s)), "Substitution cipher on %s" % (self._S,))

    def key_space(self):
        """The key space.

        EXAMPLES::

            sage: S = AlphabeticStrings(); SubstitutionCryptosystem(S).key_space()
            Free alphabetic string monoid on A-Z
        """
        return self._S

    def plaintext_space(self):
        """The plaintext space.

        EXAMPLES::

            sage: S = AlphabeticStrings(); SubstitutionCryptosystem(S).plaintext_space()
            Free alphabetic string monoid on A-Z
        """
        return self._S

    def ciphertext_space(self):
        """The ciphertext space.

        EXAMPLES::

            sage: S = AlphabeticStrings(); SubstitutionCryptosystem(S).ciphertext_space()
            Free alphabetic string monoid on A-Z
        """
        return self._S


class TranspositionCryptosystem:
    """Block transposition: a key is a permutation of the positions of a
    block.

    EXAMPLES::

        sage: S = AlphabeticStrings(); E = TranspositionCryptosystem(S, 3); g = E.key_space()([3, 2, 1])
        sage: E(g)(S("THECAT"))
        EHTTAC
    """

    def __init__(self, S, n):
        import operator
        try:
            n = operator.index(n)
        except TypeError:
            raise TypeError("the block length must be an integer, not %r" % (n,))
        if n < 1:
            raise ValueError("the block length must be positive")
        self._S, self._n = S, n

    def __repr__(self):
        return "Transposition cryptosystem on %s of block length %d" % (self._S, self._n)

    def key_space(self):
        """The symmetric group on the positions of a block.

        EXAMPLES::

            sage: TranspositionCryptosystem(AlphabeticStrings(), 15).key_space()
            Symmetric group of order 15! as a permutation group
        """
        return _sa().SymmetricGroup(self._n)

    def block_length(self):
        """The block length.

        EXAMPLES::

            sage: S = AlphabeticStrings(); TranspositionCryptosystem(S, 15).block_length()
            15
        """
        return _sa().Integer(self._n)

    def __call__(self, g):
        """The cipher of a key.

        EXAMPLES::

            sage: S = AlphabeticStrings(); E = TranspositionCryptosystem(S, 3); E(E.key_space()([2, 3, 1]))
            Cipher on Free alphabetic string monoid on A-Z
        """
        n = self._n
        img = [int(g(i + 1)) for i in range(n)]
        if sorted(img) != list(range(1, n + 1)):
            raise ValueError("a transposition key must be a permutation of 1..%d" % n)

        def f(m):
            s = m._s
            if len(s) % n:
                raise ValueError("the message length must be a multiple of the block length %d" % n)
            out = []
            for b in range(0, len(s), n):
                blk = s[b:b + n]
                out.append("".join(blk[img[i] - 1] for i in range(n)))
            return AlphabeticString(self._S, "".join(out))
        return _Cipher(self, f, "Cipher on %s" % (self._S,))


class _Cipher:
    def __init__(self, E, f, name):
        self._E, self._f, self._name = E, f, name

    def __repr__(self):
        return self._name

    def __call__(self, m):
        """Encipher.

        EXAMPLES::

            sage: S = AlphabeticStrings(); E = TranspositionCryptosystem(S, 3); e = E(E.key_space()([2, 3, 1])); e(S('ABCDEF'))
            BCAEFD
        """
        return self._f(m)

    def parent(self):
        """The cryptosystem.

        EXAMPLES::

            sage: S = AlphabeticStrings(); E = TranspositionCryptosystem(S, 3); E(E.key_space()([2, 3, 1])).parent()
            Transposition cryptosystem on Free alphabetic string monoid on A-Z of block length 3
        """
        return self._E
