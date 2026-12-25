"""Coding theory, as in Sage: linear codes (LinearCode, Hamming, Golay,
generalized Reed-Solomon and random codes), the encoder/decoder/channel
framework (AbstractCode, AbstractLinearCode, Encoder, Decoder, Channel),
syndrome, nearest neighbor, information set, Gao, Berlekamp-Welch and
error-erasure decoding, channels, linear rank metric codes; linear feedback
shift registers and Berlekamp-Massey; classical cryptosystems."""

import itertools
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


def _systematic(G, positions=None):
    """The generator matrix whose columns at the given positions (the pivots of the echelon form by
    default) are the identity: (G at those columns)^-1 G, as Sage's; the positions were ignored."""
    if positions is None:
        return G.echelon_form()
    P = [int(j) for j in positions]
    k = G.nrows()
    F = G.base_ring()
    if len(P) != k:
        raise ValueError("the number of systematic positions must be the dimension of the code")
    A = _matrix(F, [[G[i, j] for j in P] for i in range(k)])
    if A.rank() < k:
        raise ValueError("the given positions are not an information set")
    return A.inverse() * G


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
        if type(number).__name__ not in ("IntegerMod_int", "IntegerMod", "FiniteFieldElement"):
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
        """The generator matrix in reduced echelon (systematic) form.

        EXAMPLES::

            sage: G = matrix(GF(3), [[1, 2, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])
            sage: LinearCode(G).systematic_generator_matrix()
            [1 0 0 0 0 0 1]
            [0 1 0 0 2 1 0]
            [0 0 1 2 2 2 2]

        Systematic in given positions: the identity in those columns, in
        their order, as Sage's (they were ignored)::

            sage: LinearCode(G).systematic_generator_matrix(systematic_positions=(4, 5, 6))
            [1 1 1 2 1 0 0]
            [1 2 1 2 0 1 0]
            [1 0 0 0 0 0 1]
            sage: LinearCode(G).systematic_generator_matrix(systematic_positions=(1, 2, 3))
            Traceback (most recent call last):
            ...
            ValueError: systematic_positions are not an information set
            sage: LinearCode(matrix(GF(5), [[1, 2]])).systematic_generator_matrix(systematic_positions=(1,))
            [3 1]
        """
        G = self.generator_matrix()
        # (Sage's systematic encoder: no positions, or empty ones, give the
        # echelon form; else distinct integers in range, as many as the rows)
        pos = tuple(systematic_positions) if systematic_positions else None
        if not pos:
            # (an empty iterator, too: Sage tests the tuple it makes)
            return _frozen(_systematic(G))
        ZZ = _sa().ZZ

        def integral(e):
            # (Sage's e in ZZ: ZZ(e) == e, so '0' is not, and Mod(1, 7) is)
            if isinstance(e, str):
                return False
            try:
                return ZZ(e) == e
            except (TypeError, ValueError, ArithmeticError):
                return False
        if not all(integral(e) and 0 <= ZZ(e) < G.ncols() for e in pos) or len(pos) != len(set(pos)):
            raise ValueError("systematic positions must be a tuple of distinct integers in the range 0 to n-1 where n is the length of the code")
        if len(pos) != G.nrows():
            raise ValueError("systematic_positions must be a tuple of length equal to the dimension of the code")
        # (an inexact real such as 1.0 passes Sage's test but fails building
        # its encoder, with this message)
        if any(isinstance(e, float) or not getattr(getattr(e, "parent", lambda: ZZ)(), "is_exact", lambda: True)() for e in pos):
            raise ValueError("Constructing the Systematic encoder failed, possibly due to missing or incorrect parameters.\n"
                             "The constructor requires no arguments.\nIt takes the optional arguments ['systematic_positions'].\n"
                             "See the documentation of sage.coding.linear_code_no_metric.LinearCodeSystematicEncoder for more details.")
        pos = [int(ZZ(e)) for e in pos]
        S = _sa().matrix(G.base_ring(), [[G[i, j] for j in pos] for i in range(G.nrows())])
        if S.rank() < S.nrows():
            raise ValueError("systematic_positions are not an information set")
        return _frozen(_systematic(G, pos))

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
        return self._code._generator_matrix


class LinearCodeSystematicEncoder(Encoder):
    """The encoder by the systematic generator matrix.

    EXAMPLES::

        sage: C = LinearCode(matrix(GF(3), [[1, 0, 0, 0, 1, 2, 1], [0, 1, 0, 0, 2, 1, 0], [0, 0, 1, 2, 2, 2, 2]])); C.encoder('Systematic')
        Systematic encoder for [7, 3] linear code over GF(3)
    """

    def __init__(self, code, systematic_positions=None):
        Encoder.__init__(self, code)
        self._positions = tuple(int(j) for j in systematic_positions) if systematic_positions is not None else None

    def _repr_(self):
        return "Systematic encoder for %s" % (self._code,)

    def _base_matrix(self):
        C = self._code
        return C._generator_matrix if hasattr(C, "_generator_matrix") else C.encoder(C._default_encoder_name if C._default_encoder_name != "Systematic" else None).generator_matrix()

    def generator_matrix(self):
        """The systematic generator matrix (identity at the systematic positions).

        EXAMPLES::

            sage: codes.HammingCode(GF(2), 3).encoder("Systematic").generator_matrix()[0]
            (1, 0, 0, 0, 0, 1, 1)
            sage: LinearCode(matrix(GF(5), [[1, 2]])).encoder("Systematic", systematic_positions=(1,)).generator_matrix()
            [3 1]
        """
        return _frozen(_systematic(self._base_matrix(), self._positions))

    def systematic_positions(self):
        """The systematic positions (the information set the encoder uses).

        EXAMPLES::

            sage: LinearCode(matrix(GF(5), [[1, 2]])).encoder("Systematic", systematic_positions=(1,)).systematic_positions()
            (1,)
        """
        if self._positions is not None:
            return self._positions
        return tuple(_info_set(self._base_matrix()))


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

class BCHCode(AbstractLinearCode):
    """The cyclic BCH code with the prescribed consecutive powers as zeros.

    A given primitive root must lie in the splitting field itself, as Sage's; and the cached generator
    matrix is immutable, so changing it in place is refused and the encodings stay::

        sage: try:
        ....:     codes.BCHCode(GF(2), 3, 2, primitive_root=GF(16, 'b').gen()^5)
        ....: except ValueError as e:
        ....:     print(e)
        primitive_root must be a primitive n-th root of unity
        sage: C = codes.BCHCode(GF(2), 3, 2)
        sage: try:
        ....:     C.generator_matrix().rescale_col(0, 0)
        ....: except ValueError:
        ....:     print("immutable")
        immutable
        sage: C.encode(vector(GF(2), [1]))
        (1, 1, 1)

    The supplied primitive root is used as given, in every field. Known
    difference from Sage, by ruling (correctness over bug-compatibility,
    #9431): Sage's default fields of odd characteristic and degree 2 below
    2^16 elements (its Givaro backend) use the root's conjugate instead, so
    over GF(9) Sage gives x + b + 2 where its PARI fields, GF(9, impl='pari_ffelt'),
    and every larger field give x + 2*b, the generator here::

        sage: F = GF(9, 'b'); codes.BCHCode(F, 8, 2, primitive_root=F.gen()).generator_polynomial()
        x + 2*b

    Sage conjugates the root in the same way, with either backend, over a
    field whose modulus is not primitive: with a^2 = -1 and the root a, its
    generator is x + a (the root -a); here it is x - a::

        sage: K = GF(9, 'a', modulus=PolynomialRing(GF(3), 't')([1, 0, 1]))
        sage: codes.BCHCode(K, 4, 2, primitive_root=K.gen()).generator_polynomial()
        x + 2*a
        sage: codes.BCHCode(F, 8, 2) == codes.BCHCode(F, 8, 2, primitive_root=F.gen())
        True
    """

    _registered_encoders = {"Vector": LinearCodeGeneratorMatrixEncoder, "Systematic": LinearCodeSystematicEncoder}
    _registered_decoders = dict(LinearCode._registered_decoders)

    def __init__(self, base_field, length, designed_distance, primitive_root=None, offset=1, jump_size=1):
        from math import gcd
        from _sage_ffmat import _admit_vector
        S, F = _sa(), base_field
        n, delta = int(S.ZZ(length)), int(S.ZZ(designed_distance))
        if not 1 <= delta <= n:
            raise ValueError("designed_distance must belong to [1, n]")
        q = int(F.order())
        m = int(S.Mod(q, n).multiplicative_order()) if n > 1 else 1
        order = q ** m - 1
        jump = int(S.ZZ(jump_size))
        if gcd(jump, order) != 1:
            raise ValueError("jump_size must be coprime with the order of the multiplicative group of the splitting field")
        offset = int(S.ZZ(offset))
        if primitive_root is None:
            K = F if m == 1 else S.GF(order + 1)
            root = K(1) if n == 1 else K.multiplicative_generator() ** (order // n)
        else:
            root = primitive_root
            if not hasattr(root, "parent") or not _has_order(root, n):
                raise ValueError("primitive_root must be a primitive n-th root of unity")
            K = root.parent()
            # (in the splitting field GF(q^m) itself, as Sage's: a root of the right order in a larger
            # field, GF(16) for GF(4), was accepted)
            if not (K.is_field() and K.characteristic() == F.characteristic() and int(K.order()) == order + 1):
                raise ValueError("primitive_root must be a primitive n-th root of unity")

        self._given_root = root
        self._offset, self._jump_size = offset, jump
        self._grs = None
        # The Frobenius closure gives all conjugate roots over F. The product
        # of their distinct linear factors is the monic generator polynomial.
        _admit_vector(K, n + 1)
        exponents = set()
        g = [K(1)]
        for i in range(delta - 1):
            e = (offset + jump * i) % n
            while e not in exponents:
                exponents.add(e)
                g = _pmul(g, [-root ** e, K(1)], K(0))
                e = e * q % n
        if K is F or F.degree() == 1:
            coefficients = [F(c) for c in g]
        else:
            import _sage_ffsub
            def refuse():
                return NotImplementedError("BCH generator polynomial requires coefficient descent to the base field")
            budget = [_sage_ffsub.WORK]
            coefficients = [_sage_ffsub.down(c, F, budget, refuse) for c in g]
        self._root = root
        self._generator_polynomial = S.PolynomialRing(F, "x")(coefficients)
        # (the default decoder decodes up to the designed distance's radius, as Sage's: audit B1350 item 3)
        AbstractLinearCode.__init__(self, F, n, "Vector", "UnderlyingGRS")
        self._dimension = n - len(exponents)
        self._designed_distance = delta
        self._G = None

    def _repr_(self):
        return "[%d, %d] BCH Code over %s with designed distance %d" % (
            self._length, self._dimension, _field_name(self._base_field), self._designed_distance)

    def generator_polynomial(self):
        """The monic generator of the cyclic code."""
        return self._generator_polynomial

    def primitive_root(self):
        """The primitive n-th root of unity the code is built on (the one given, else the default).

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 7, 3).primitive_root()
            z3
        """
        return self._given_root

    def bch_to_grs(self):
        """The GRS code over the splitting field that this code is a subfield subcode of, as Sage's: its
        evaluation points are a_i = r^(jump*i) and its column multipliers a_i / (n r^(offset*i)), r the
        primitive root, of dimension n - designed_distance + 1 (Codex review of #9431).

        EXAMPLES::

            sage: C = codes.BCHCode(GF(2), 7, 3); C.bch_to_grs()
            [7, 5, 3] Reed-Solomon Code over GF(8)
            sage: codes.BCHCode(GF(3), 8, 3).bch_to_grs().column_multipliers()
            (2, 2, 2, 2, 2, 2, 2, 2)
        """
        if self._grs is None:
            n = self._length
            if n == 1:
                # (Sage's: a code of length 1 has no underlying GRS code)
                raise TypeError("a BCH code of length 1 has no underlying GRS code")
            r = self._root
            K = r.parent()
            from _sage_ffmat import _admit_vector
            _admit_vector(K, 2 * n)
            pts = [r ** ((self._jump_size * i) % n) for i in range(n)]
            nK = K(n)
            mults = [pts[i] / (nK * r ** ((self._offset * i) % n)) for i in range(n)]
            self._grs = GeneralizedReedSolomonCode(pts, n - self._designed_distance + 1, mults)
        return self._grs

    def designed_distance(self):
        """The designed distance."""
        return _sa().Integer(self._designed_distance)

    @property
    def _generator_matrix(self):
        if self._G is None:
            from _sage_ffmat import _admit_size
            F, k, n = self._base_field, self._dimension, self._length
            _admit_size(F, k, n)
            g, zero = self._generator_polynomial.list(), F(0)
            rows = [[zero] * i + g + [zero] * (k - i - 1) for i in range(k)]
            self._G = _frozen(_sa().matrix(F, k, n if k else 0, rows))
        return self._G

    def parity_check_matrix(self):
        """The cyclic code's parity check matrix, as Sage's: its rows the shifts of the reciprocal of the
        check polynomial h = (x^n - 1)/g (audit B1350 item 2: a systematic form gave other syndromes).

        EXAMPLES::

            sage: codes.BCHCode(GF(2), 7, 3).parity_check_matrix()
            [1 0 1 1 1 0 0]
            [0 1 0 1 1 1 0]
            [0 0 1 0 1 1 1]
        """
        if not self._dimension:
            return _frozen(_sa().identity_matrix(self._base_field, self._length))
        F, n, k = self._base_field, self._length, self._dimension
        from _sage_ffmat import _admit_size
        # (admitted before the rows are built, so a large code is a SagebrushMemoryError, not a heap abort;
        # Codex review of #9431)
        _admit_size(F, n - k, n)
        R = self._generator_polynomial.parent()
        x = R.gen()
        h = (x ** n - 1) // self._generator_polynomial
        hc = [F(c) for c in h.list()]
        hc += [F(0)] * (k + 1 - len(hc))
        hrev = list(reversed(hc[:k + 1]))
        rows = [[F(0)] * i + hrev + [F(0)] * (n - k - 1 - i) for i in range(n - k)]
        return _frozen(_matrix(F, rows))


class BCHUnderlyingGRSDecoder(Decoder):
    """A BCH code's default decoder, as Sage's: the word, read in the splitting field, is decoded in the
    underlying GRS code (bch_to_grs) by its decoder grs_decoder (KeyEquationSyndrome by default, with the
    remaining keywords), and the codeword found must lie in the base field (a ValueError otherwise). Its
    radius is that decoder's (audit B1350 item 3, Codex review of #9431).

    EXAMPLES::

        sage: B = codes.BCHCode(GF(2), 7, 3); D = B.decoder(); D.decoding_radius(), D.grs_decoder()
        (1, Key equation decoder for [7, 5, 3] Reed-Solomon Code over GF(8))
        sage: D.decode_to_code(vector(GF(2), [1, 0, 0, 0, 0, 0, 0]))
        (0, 0, 0, 0, 0, 0, 0)
        sage: codes.BCHCode(GF(2), 3, 2).decoder().decoding_radius()
        0
    """

    def __init__(self, code, grs_decoder="KeyEquationSyndrome", **kwargs):
        if code._length == 1:
            raise ValueError("a BCH code of length 1 has no decoder through an underlying GRS code")
        self._grs_code = code.bch_to_grs()
        self._grs_decoder = self._grs_code.decoder(grs_decoder, **kwargs)
        Decoder.__init__(self, code, code.ambient_space(), "Vector")

    def _repr_(self):
        return "Decoder through the underlying GRS code of %s" % (self._code,)

    def grs_code(self):
        """The underlying GRS code."""
        return self._grs_code

    def grs_decoder(self):
        """The decoder of the underlying GRS code."""
        return self._grs_decoder

    def decoder_type(self):
        """Sage's types of this decoder."""
        return {"always-succeed", "hard-decision"}

    def decoding_radius(self):
        return self._grs_decoder.decoding_radius()

    def decode_to_code(self, r):
        C = self._code
        F, n = C.base_field(), C._length
        r = list(r)
        if len(r) != n:
            raise ValueError("The word to decode has to be in the ambient space of the code")
        K = self._grs_code.base_field()
        r = [F(a) for a in r]
        if K is F:
            return _vector(F, list(self._grs_decoder.decode_to_code(_vector(K, r))))
        import _sage_ffsub

        def refuse():
            return ValueError("The decoded word is not in the base field of the BCH code")
        budget = [_sage_ffsub.WORK]
        # (the word read in the splitting field through the base field's embedding)
        w = self._grs_decoder.decode_to_code(_vector(K, [_sage_ffsub.up(a, K, budget, refuse) for a in r]))
        out = []
        for c in w:
            d = _sage_ffsub.down(c, F, budget, refuse)
            if d is None:
                raise refuse()
            out.append(d)
        return _vector(F, out)

    def decode_to_message(self, r):
        return self.connected_encoder().unencode(self.decode_to_code(r))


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
    """Decodes (word, erasure vector) pairs."""

    def __init__(self, code):
        Decoder.__init__(self, code, None, "EvaluationVector")

    def input_space(self):
        """The pairs (received word, erasure vector), as Sage's: the Cartesian product of the code's ambient
        space and GF(2)^n (it was the ambient space alone, so no pair was in it; audit B1350 item 5)."""
        C = self._code
        return _Cartesian([_sa().VectorSpace(C.base_field(), C._length), _sa().VectorSpace(_sa().GF(2), C._length)])

    def _repr_(self):
        return "Error-Erasure decoder for %s" % (self._code,)

    def decoding_radius(self, number_erasures):
        """The number of errors correctable in addition to the given erasures (floor division, a
        float's too, as Sage's).

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(5).list()[1:], 2, [GF(5)(x) for x in [1, 2, 3, 4]])
            sage: D = C.decoder("ErrorErasure"); D.decoding_radius(1), D.decoding_radius(float(0.5))
            (0, 0.0)
        """
        C = self._code
        remaining = C._length - C._dimension - number_erasures
        if remaining < 0:
            raise ValueError("The number of erasures exceed decoding capability")
        # (floor division for every type, as Sage's: a float's 1.5 gave 0.75, not 0.0)
        if isinstance(remaining, int):
            return _sa().Integer(remaining // 2)
        return remaining // 2

    def decode_to_message(self, word_and_erasure_vector):
        """The message from a (received word, erasure vector) pair.

        EXAMPLES::

            sage: C = codes.GeneralizedReedSolomonCode(GF(7).list()[1:7], 2)
            sage: D = C.decoder("ErrorErasure"); r = vector(GF(7), [2, 0, 0, 5, 6, 0]); e = vector(GF(2), [0, 1, 1, 0, 0, 0])
            sage: D.decode_to_message((r, e))
            (1, 1)

        Five erasures leave one evaluation, too few for a message of length 2::

            sage: D.decode_to_message((r, vector(GF(2), [1, 1, 1, 1, 1, 0])))
            Traceback (most recent call last):
            ...
            DecodingError: Too many erasures in the received word
            sage: D.decode_to_message((vector(GF(7), [2, 0, 0, 5, 1, 1]), e))
            Traceback (most recent call last):
            ...
            DecodingError: Decoding failed because the number of errors exceeded the decoding radius

        An erasure is any nonzero entry of the mask, an integer one's 2 too, as Sage's; and a word over
        a subfield is accepted::

            sage: F.<a> = GF(4); G = codes.GeneralizedReedSolomonCode([F(1), a, a + 1], 1)
            sage: G.decode_to_code((vector(F, [0, 0, 1]), vector(ZZ, [2, 2, 0])), "ErrorErasure")
            (1, 1, 1)
            sage: G.encode(vector(GF(2), [1])), G.decode_to_code(vector(GF(2), [1, 1, 1]), "Gao")
            ((1, 1, 1), (1, 1, 1))
        """
        r, e = word_and_erasure_vector
        C = self._code
        F = C._base_field
        if not _in_vector_space(r, F, C._length):
            raise ValueError("The word to decode has to be in the ambient space of the code")
        if not _in_vector_space(e, _sa().GF(2), C._length) and not _vector_in(e, _sa().VectorSpace(_sa().GF(2), C._length)):
            # (a vector over GF(4) whose entries lie in GF(2) is an erasure vector too, as Sage's)
            raise ValueError("The erasure vector has to be a vector over GF(2) of the same length as the code")
        # (an erasure is any nonzero entry, as Sage's: an integer mask's 2 was reduced mod 2 to "kept")
        keep = [i for i, value in enumerate(e) if value == 0]
        # the punctured code has minimum distance len(keep) - k + 1, so at
        # least k evaluations must survive for the message to be determined
        if len(keep) < C._dimension:
            raise DecodingError("Too many erasures in the received word")
        pts = [C._pts[i] for i in keep]
        ys = [F(r[i]) / C._mult[i] for i in keep]
        f = _gao(F, pts, ys, C._dimension)
        if f is None:
            raise DecodingError("Decoding failed because the number of errors exceeded the decoding radius")
        return _vector(F, f + [F(0)] * (C._dimension - len(f)))

    def decode_to_code(self, word_and_erasure_vector):
        m = self.decode_to_message(word_and_erasure_vector)
        return self._code._evaluate(list(m))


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
        import math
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
