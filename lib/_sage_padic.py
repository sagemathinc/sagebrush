"""The p-adic numbers of Sage mode: Zp(p, prec) and Qp(p, prec) with capped
relative precision, O(p^n), and their elements, printed as Sage prints them
(print modes 'series', 'val-unit', 'terse', 'digits' and 'bars';
print_pos and print_max_terms).  The arithmetic and its precision are
lib/_padic.py's, which Magma mode shares; this layer adds the parents,
coercion and printing, matched to Sage's (used as a black-box oracle)."""

import operator as _operator
from fractions import Fraction as _F

from _parents import member as _member, _is_real
from _padic import Padic as _Padic, PrecisionError, NotASquare


def _sa():
    import sage_all
    return sage_all


def _is_prime(p):
    return _sa().is_prime(p)


_RINGS = {}

_MODES = ("series", "val-unit", "terse", "digits", "bars")
_DIGITS = tuple("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")


def _check(p, prec, type, print_mode):
    p = int(_sa().ZZ(p))
    if p < 2 or not _is_prime(p):
        raise ValueError("p must be prime")
    prec = int(_sa().ZZ(prec))
    if prec < 0:
        raise ValueError("prec_cap must be nonnegative")
    if type not in ("capped-rel", None):
        raise NotImplementedError("p-adic rings of type %r are not available in sagebrush yet (only 'capped-rel')" % (type,))
    mode = "series" if print_mode is None else print_mode
    if mode not in _MODES:
        raise ValueError("print_mode must be one of %s" % ", ".join(repr(m) for m in _MODES))
    return p, prec, mode


def _parent(p, prec, field, mode, pos, max_terms, alphabet, name, sep, show):
    key = (p, prec, field, mode, pos, max_terms, alphabet, name, sep, show)
    if key not in _RINGS:
        cls = pAdicFieldCappedRelative if field else pAdicRingCappedRelative
        _RINGS[key] = cls(p, prec, mode, pos, max_terms, alphabet, name, sep, show)
    return _RINGS[key]


def _factory(p, prec, field, type, print_mode, print_pos, print_alphabet, print_max_terms, label, names, print_sep, show_prec):
    p, prec, mode = _check(p, prec, type, print_mode)
    if label is not None:
        raise ValueError("label keyword only supported for lattice precision")
    if isinstance(names, tuple):
        names = names[0]
    name = str(p if names is None else names)
    sep = str(print_sep) if mode == "bars" and print_sep is not None else "|"
    positional = mode in ("digits", "bars")
    if show_prec is None or show_prec is True:
        show_prec = "dots" if positional else "bigoh"
    if show_prec is False:
        show_prec = "none"
    if show_prec not in ("bigoh", "none") and not (positional and show_prec == "dots"):
        raise ValueError("unsupported precision display for %s" % mode)
    if mode in ("val-unit", "terse") or print_max_terms == -1:
        print_max_terms = None
    if print_max_terms is not None:
        print_max_terms = int(_sa().ZZ(print_max_terms))
        if show_prec == "dots":
            raise ValueError("max_ram_terms must be unset when show_prec is 'dots'")
        if print_max_terms < 0:
            raise ValueError("invalid term limit for this precision display")
    alphabet = None
    if mode == "digits":
        alphabet = _DIGITS if print_alphabet is None else tuple(print_alphabet)
        if p > len(alphabet):
            raise ValueError("the digit alphabet is too short for the prime")
        alphabet = alphabet[:p]
        print_pos = True
    return _parent(p, prec, field, mode, p == 2 or print_pos is not False, print_max_terms, alphabet, name, sep, show_prec)


def Zp(p, prec=20, type="capped-rel", print_mode=None, names=None, print_pos=None, print_sep=None,
       print_alphabet=None, print_max_terms=None, show_prec=None, check=True, label=None):
    """The ring of p-adic integers, with capped relative precision prec (the
    one type available so far).

    EXAMPLES::

        sage: R = Zp(5); R
        5-adic Ring with capped relative precision 20
        sage: R(7), R(-1/3)
        (2 + 5 + O(5^20), 3 + 5 + 3*5^2 + 5^3 + 3*5^4 + 5^5 + 3*5^6 + 5^7 + 3*5^8 + 5^9 + 3*5^10 + 5^11 + 3*5^12 + 5^13 + 3*5^14 + 5^15 + 3*5^16 + 5^17 + 3*5^18 + 5^19 + O(5^20))
        sage: Zp(7, 4)(2).sqrt()
        3 + 7 + 2*7^2 + 6*7^3 + O(7^4)
        sage: Zp(5, 6, print_mode='terse')(-1)
        15624 + O(5^6)
    """
    return _factory(p, prec, False, type, print_mode, print_pos, print_alphabet, print_max_terms, label, names, print_sep, show_prec)


def Qp(p, prec=20, type="capped-rel", print_mode=None, names=None, print_pos=None, print_sep=None,
       print_alphabet=None, print_max_terms=None, show_prec=None, check=True, label=None):
    """The field of p-adic numbers, with capped relative precision prec.

    EXAMPLES::

        sage: K = Qp(5, 6); K
        5-adic Field with capped relative precision 6
        sage: K(3/10)
        4*5^-1 + 2 + 2*5 + 2*5^2 + 2*5^3 + 2*5^4 + O(5^5)
        sage: K(2/25).valuation(), K(2/25).unit_part()
        (-2, 2 + O(5^6))

    A real converts as the simplest rational that rounds to it, up to 16384
    bits of precision (the search's work grows as the square of the bits;
    Sage converts more)::

        sage: Qp(5, 3)(RealField(16000)(QQ(1)/5))
        5^-1 + O(5^2)
        sage: Qp(5, 3)(RealField(16385)(QQ(1)/5))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: ...
    """
    return _factory(p, prec, True, type, print_mode, print_pos, print_alphabet, print_max_terms, label, names, print_sep, show_prec)


def ZpCR(p, prec=20, *args, **kwds):
    """Zp(p, prec, type='capped-rel').

    EXAMPLES::

        sage: ZpCR(5, 3)
        5-adic Ring with capped relative precision 3
    """
    kwds.pop("type", None)
    return Zp(p, prec, "capped-rel", *args, **kwds)


def QpCR(p, prec=20, *args, **kwds):
    """Qp(p, prec, type='capped-rel').

    EXAMPLES::

        sage: QpCR(5, 3)
        5-adic Field with capped relative precision 3
    """
    kwds.pop("type", None)
    return Qp(p, prec, "capped-rel", *args, **kwds)


def _bigoh(x):
    """O(p^n) for x = p^n (n an integer of any sign, x an Integer or
    Rational): an inexact zero of Zp(p) (Qp(p) for n < 0)."""
    x = _F(x)
    if x <= 0:
        raise ArithmeticError("x must be prime power")
    if x.denominator == 1:
        n = x.numerator
        neg = False
    elif x.numerator == 1:
        n = x.denominator
        neg = True
    else:
        raise ArithmeticError("x must be prime power")
    f = _sa().factor(n) if n > 1 else []
    f = list(f)
    if len(f) != 1:
        raise ArithmeticError("x must be prime power" if not neg else "x must be a prime power >= 2")
    p, e = int(f[0][0]), int(f[0][1])
    if neg:
        return Qp(p)._element(_Padic.inexact_zero(p, -e))
    return Zp(p)._element(_Padic.inexact_zero(p, e))


class pAdicGeneric_:
    """A ring Zp(p, prec) or field Qp(p, prec) of p-adic numbers with capped
    relative precision.

    EXAMPLES::

        sage: R = Zp(5, 6); R.prime(), R.precision_cap(), R.is_field()
        (5, 6, False)
    """

    _field = False

    def __init__(self, p, prec, mode, pos, max_terms, alphabet, name, sep, show):
        self._p, self._prec, self._mode, self._pos, self._max_terms = p, prec, mode, pos, max_terms
        self._alphabet, self._name, self._sep, self._show = alphabet, name, sep, show

    def __setstate__(self, state):
        # Earlier capped-relative parents stored the mode but no
        # printer options. Elements and extensions share that parent.
        self._name, self._sep = str(state["_p"]), "|"
        self._show = "dots" if state["_mode"] in ("digits", "bars") else "bigoh"
        self.__dict__.update(state)

    def __reduce__(self):
        return _parent, (self._p, self._prec, self._field, self._mode, self._pos,
                         self._max_terms, self._alphabet, self._name, self._sep, self._show)

    def __repr__(self):
        return "%d-adic %s with capped relative precision %d" % (self._p, "Field" if self._field else "Ring", self._prec)

    def _latex_(self):
        return "\\Bold{%s}_{%d}" % ("Q" if self._field else "Z", self._p)

    def __hash__(self):
        return hash((self._p, self._prec, self._field, self._mode, self._pos, self._max_terms, self._alphabet, self._name, self._sep, self._show))

    def __eq__(self, o):
        return self is o

    def __ne__(self, o):
        return self is not o

    def _element(self, x):
        return pAdicCappedRelativeElement(self, x)

    # ------------------------------------------------------------ queries
    def prime(self):
        """p.

        EXAMPLES::

            sage: Zp(7).prime()
            7
        """
        return self._p

    residue_characteristic = prime

    def precision_cap(self):
        """The relative precision cap.

        EXAMPLES::

            sage: Qp(5, 6).precision_cap()
            6
        """
        return self._prec

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: Zp(5).characteristic()
            0
        """
        return 0

    def is_field(self, proof=True):
        """Whether this is Qp.

        EXAMPLES::

            sage: Zp(5).is_field(), Qp(5).is_field()
            (False, True)
        """
        return self._field

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: Zp(5).is_exact()
            False
        """
        return False

    def is_finite(self):
        """False.

        EXAMPLES::

            sage: Zp(5).is_finite()
            False
        """
        return False

    def absolute_degree(self):
        """1.

        EXAMPLES::

            sage: Zp(5).absolute_degree()
            1
        """
        return 1

    degree = relative_degree = absolute_degree
    e = absolute_e = relative_e = ramification_index = absolute_degree
    f = absolute_f = relative_f = inertia_degree = absolute_degree

    def variable_name(self):
        """The uniformizer name used for printing."""
        return self._name

    def ngens(self):
        """1.

        EXAMPLES::

            sage: Zp(5).ngens()
            1
        """
        return 1

    def residue_field(self):
        """GF(p).

        EXAMPLES::

            sage: Zp(5).residue_field()
            Finite Field of size 5
        """
        return _sa().GF(self._p)

    residue_class_field = residue_field

    def fraction_field(self):
        """Qp with the same precision cap and printing.

        EXAMPLES::

            sage: Zp(5, 6).fraction_field()
            5-adic Field with capped relative precision 6
        """
        return _parent(self._p, self._prec, True, self._mode, self._pos, self._max_terms, self._alphabet, self._name, self._sep, self._show)

    def integer_ring(self):
        """Zp with the same precision cap and printing.

        EXAMPLES::

            sage: Qp(5, 6).integer_ring()
            5-adic Ring with capped relative precision 6
        """
        return _parent(self._p, self._prec, False, self._mode, self._pos, self._max_terms, self._alphabet, self._name, self._sep, self._show)

    def zero(self):
        """The exact zero.

        EXAMPLES::

            sage: Zp(5).zero()
            0
        """
        return self._element(_Padic.exact_zero(self._p))

    def one(self):
        """1 to the precision cap.

        EXAMPLES::

            sage: Zp(5, 6).one()
            1 + O(5^6)
        """
        return self(1)

    def gen(self, n=0):
        """p.

        EXAMPLES::

            sage: Zp(5, 6).gen()
            5 + O(5^7)
        """
        return self(self._p)

    uniformizer = uniformiser = gen

    def uniformizer_pow(self, n):
        """The nth power of the uniformizer, including zero at infinity."""
        if n == _sa().infinity:
            return self.zero()
        n = int(_sa().ZZ(n))
        if n < 0 and not self._field:
            raise ValueError("negative valuation")
        return self._element(_Padic(self._p, n, int(self._prec > 0), self._prec))

    uniformiser_pow = uniformizer_pow

    def gens(self):
        """(p,).

        EXAMPLES::

            sage: Zp(5, 6).gens()
            (5 + O(5^7),)
        """
        return (self.gen(),)

    def teichmuller(self, x, prec=None):
        """The (p-1)-st root of unity congruent to x mod p, to absolute
        precision prec (default the cap).

        EXAMPLES::

            sage: Zp(5, 6).teichmuller(2)
            2 + 5 + 2*5^2 + 5^3 + 3*5^4 + 4*5^5 + O(5^6)
            sage: Zp(5, 6).teichmuller(3, 3)
            3 + 3*5 + 2*5^2 + O(5^3)
        """
        y = self(x)._x
        n = self._prec if prec is None else _prec_arg(prec)
        if n is None:
            raise TypeError("precision must be an integer")
        if n < 1 or y.v == 0 and y.is_zero():
            raise ValueError("not enough precision to determine Teichmuller representative")
        if y.v is not None and y.v < 0:
            raise ValueError("element has negative valuation")
        if y.v != 0:
            return self.zero() if prec is None else self(0, n)
        if n > self._prec:
            raise PrecisionError("precision higher than allowed by the precision cap")
        w = _Padic.teichmuller(self._p, y.u, n)
        return self._element(_Padic.from_abs(self._p, w, 0, n, self._prec))

    def teichmuller_system(self):
        """The Teichmuller lifts of 1, ..., p - 1.

        EXAMPLES::

            sage: Zp(3, 4).teichmuller_system()
            [1 + O(3^4), 2 + 2*3 + 2*3^2 + 2*3^3 + O(3^4)]
        """
        return [self.teichmuller(a) for a in range(1, self._p)]

    def random_element(self):
        """A random element to the precision cap.

        EXAMPLES::

            sage: Zp(5, 6).random_element().parent()
            5-adic Ring with capped relative precision 6
        """
        import random
        return self(random.randrange(self._p ** self._prec))

    def cardinality(self):
        """+Infinity.

        EXAMPLES::

            sage: Zp(5).cardinality()
            +Infinity
        """
        return _sa().infinity

    # -------------------------------------------------------- conversion
    def __getitem__(self, names):
        # K[['T']]: power series; K['x'], K[] (preparsed R.<x> = K[]): a
        # univariate polynomial ring (lib/_sage_padic_ext.py)
        if isinstance(names, list):
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        import _sage_poly
        ns = _sage_poly.ring_names(names.strip() if isinstance(names, str) else names)
        if len(ns) != 1:
            # (Sage: a multivariate polynomial ring, Qp(5)['x,y'] or [('x', 'y')])
            raise NotImplementedError("multivariate polynomial rings over p-adic rings are not available in sagebrush yet")
        import _sage_padic_ext
        return _sage_padic_ext.PolynomialRing_padic(self, ns[0])

    def extension(self, modulus, prec=None, names=None, print_mode=None, implementation=None, **kwds):
        """The extension by a root of modulus: totally ramified quadratic
        (monic Eisenstein) polynomials only (lib/_sage_padic_ext.py).

        EXAMPLES::

            sage: R.<x> = Qp(19, 5)[]
            sage: L.<alpha> = Qp(19, 5).extension(x^2 + 19); L
            19-adic Eisenstein Extension Field in alpha defined by x^2 + 19
            sage: Zp(19, 5).extension(x^2 + 19, names='a')
            19-adic Eisenstein Extension Ring in a defined by x^2 + 19
        """
        import _sage_padic_ext
        return _sage_padic_ext.extension(self, modulus, names=names, prec=prec, print_mode=print_mode, implementation=implementation, **kwds)

    def __call__(self, x=0, absprec=None, relprec=None):
        """Convert x (an integer, rational, p-adic number, element of
        Integers(p^k)) to precision absprec (absolute) and relprec
        (relative), each at most what x and the cap allow.

        EXAMPLES::

            sage: R = Zp(5, 6); R(7, 3), R(25), R(Mod(3, 25)), R(0, 4)
            (2 + 5 + O(5^3), 5^2 + O(5^8), 3 + O(5^2), O(5^4))
        """
        p, cap = self._p, self._prec
        absprec, relprec = _prec_arg(absprec), _prec_arg(relprec)
        if isinstance(x, pAdicCappedRelativeElement):
            if x._parent._p != p:
                raise TypeError("no conversion between %r and %r" % (x._parent, self))
            y = x._x
            if not self._field and y.v is not None and y.v < 0:
                raise ValueError("negative valuation")
            if relprec is not None and relprec < 0 and not y.is_zero():
                raise ValueError("n must be nonnegative")
            y = y.recap(cap)
            if absprec is not None:
                y = y.add_bigoh(absprec)
            if relprec is not None and y.r:
                y = y.recap(relprec)
            return self._element(y)
        if type(x).__name__.startswith("IntegerMod"):
            if relprec is not None and relprec < 0:
                raise ValueError("n must be nonnegative")
            k = _prime_power_exponent(x.modulus(), p)
            a = k if absprec is None else min(k, absprec)
            return self._element(_Padic.from_rational(p, int(x.lift()), cap, absprec=a, relprec=relprec))
        kind = "" if isinstance(x, (int, _F)) else type(x).__name__
        if kind in ("UnramifiedExtensionElement", "EisensteinExtensionElement"):
            y = x._ground() if x.parent().prime() == p else None
            if y is None:
                raise TypeError("no conversion of %r to %r" % (x, self))
            if y._x.is_zero() and not y._x.is_exact_zero() and y._x.v < 0 and relprec is None:
                return self._element(y._x if absprec is None else y._x.add_bigoh(absprec))  # (Zq's own O(p^-1))
            return self(y, absprec, relprec)
        if kind in ("Polynomial_padic", "Polynomial") and x.degree() <= 0:
            return self(x[0], absprec, relprec)
        if kind == "MPolynomial" and x.is_constant() and isinstance(x.constant_coefficient(), (int, _F)):
            return self(x.constant_coefficient(), absprec, relprec)
        from_real = _sa()._real_kind(x) is not None
        from_rational = isinstance(x, _F)
        if from_real:
            q = _F(_sa()._simplest_rational(x, "Conversion of a real to a p-adic", literal=True,
                                             admit=_check_padic_memory))
        else:
            if isinstance(x, str):
                x = _sa().QQ(x)
            if hasattr(x, "_rational_") and not isinstance(x, (int, _F)):
                x = x._rational_()
            try:
                q = _F(x)
            except (TypeError, ValueError):
                raise TypeError("unable to convert %r to %r" % (x, self))
        if q and relprec is not None and relprec < 0:
            raise ValueError("invalid relative precision")
        if q and from_rational and relprec == 0:
            if absprec is None or not _Padic.from_rational(p, q, 1, absprec).is_zero():
                raise ValueError("invalid relative precision")
        if not self._field and (q.denominator % p == 0 or
                                from_rational and absprec is not None and absprec < 0):
            raise ValueError("negative valuation" if from_real else "p divides the denominator")
        return self._element(_Padic.from_rational(p, q, cap, absprec=absprec, relprec=relprec))

    def __contains__(self, x):
        if type(x).__name__ in ("UnramifiedExtensionElement", "EisensteinExtensionElement"):
            try:
                y = self(x)
                return y._x.is_zero() and not y._x.is_exact_zero() and y._x.v < 0 or bool(y == x)  # (O(p^-1) is 0 there)
            except (TypeError, ValueError, ArithmeticError):
                return False
        return not _is_real(x) and _member(self, x)


class pAdicRingCappedRelative(pAdicGeneric_):
    """Zp(p, prec).

    EXAMPLES::

        sage: Zp(3, 5)(-1)
        2 + 2*3 + 2*3^2 + 2*3^3 + 2*3^4 + O(3^5)
    """
    _field = False


class pAdicFieldCappedRelative(pAdicGeneric_):
    """Qp(p, prec).

    EXAMPLES::

        sage: Qp(5, 6)(-2/125)
        3*5^-3 + 4*5^-2 + 4*5^-1 + 4 + 4*5 + 4*5^2 + O(5^3)
    """
    _field = True


def _prime_power_exponent(n, p):
    k, n = 0, int(n)
    if n < 1:
        raise TypeError("the modulus must be positive")
    while n % p == 0:
        n //= p
        k += 1
    if n != 1:
        raise TypeError("the modulus must be a power of the same prime")
    return k


def _exact_number(n):
    """The exact rational value of an integer, rational, real (of any
    precision: its exact binary value, never rounded through a double) or
    numeric symbolic constant (validated by the number it wraps); TypeError
    for anything else, an infinity or NaN (a Python float infinity or NaN
    raises OverflowError or ValueError, as in Sage)."""
    if isinstance(n, (int, _F)):
        return _F(n)
    if isinstance(n, float):
        if n in (float("inf"), float("-inf")) and type(n) is float:
            # (Sage's error for a Python infinity; TypeError for a real one)
            raise OverflowError("cannot convert float infinity to integer")
        if n != n and type(n) is float:
            # (Sage's error for a Python NaN)
            raise ValueError("cannot convert float NaN to integer")
        if n != n or n in (float("inf"), float("-inf")):
            raise TypeError("unable to convert %r to an integer" % (n,))
        return _F(n)
    if hasattr(n, "exact_rational"):
        for t in ("is_infinity", "is_NaN"):
            if hasattr(n, t) and getattr(n, t)():
                raise TypeError("unable to convert %r to an integer" % (n,))
        try:
            return _F(n.exact_rational())
        except (TypeError, ValueError, OverflowError, ArithmeticError):
            raise TypeError("unable to convert %r to an integer" % (n,))
    if type(n).__name__ == "Expression":
        try:
            v = n.pyobject()
        except (TypeError, ValueError, AttributeError):
            raise TypeError("unable to convert %r to an integer" % (n,))
        # (the wrapped number, validated by its own exact value: SR(RR(2))
        # holds a double, SR(RealField(100)(...)) a 100-bit real)
        if type(v).__name__ != "Expression":
            return _exact_number(v)
    raise TypeError("unable to convert %r to an integer" % (n,))


def _prec_arg(n):
    """A precision argument as an int, None for None or +Infinity: an
    integral rational or real is accepted, a fractional one refused (as
    Sage), never truncated or rounded.  The exact value is checked (a
    100-bit 1 + 2^-80 is fractional)."""
    if n is None or isinstance(n, int):
        return n
    if type(n).__name__ == "Expression" and str(n) == "+Infinity":
        return None
    q = _exact_number(n)
    if q.denominator != 1:
        if isinstance(n, _F):
            raise TypeError("no conversion of this rational to integer")
        raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
    return q.numerator


def _int_exponent(n):
    """An integer exponent as an int; a float, even 2.0, raises TypeError
    (as Sage)."""
    if isinstance(n, int):
        return n
    if isinstance(n, float):
        raise TypeError("exponent must be an integer or rational, not %r" % (n,))
    try:
        return _operator.index(n)
    except (TypeError, AttributeError):
        raise TypeError("exponent must be an integer or rational, not %r" % (n,))


def _capped(x, cap):
    """x with its relative precision at most cap, as a conversion into a
    parent of precision cap gives (an exact zero stays exact)."""
    if x.r is None and x.is_zero():
        return x
    if x.is_zero() or (x.r is not None and x.r <= cap):
        return x
    return _Padic(x.p, x.v, x.u % x.p ** cap, cap)


def _pushout(A, B):
    """The parent of a binary operation on elements of A and B (same p):
    a field if either is; between two rings or two fields the larger cap;
    for parents differing only in printing, B's (as Sage)."""
    if A is B:
        return A
    if A._field != B._field:
        return A if A._field else B
    if A._prec != B._prec:
        return A if A._prec > B._prec else B
    return B


def _coerces(Y, X):
    """Whether Sage coerces the parent Y into X (same p): a ring into any
    field; within rings, or within fields, a smaller cap into a larger."""
    if Y is X:
        return True
    if Y._field != X._field:
        return X._field
    return Y._prec <= X._prec


def _series_pushout(X, Y):
    """The base of a series over X combined with an element of Y (as Sage):
    X when Y coerces into it, else the p-adics with the larger cap, a field
    if either is (Zp(5, 20)[[T]] plus an element of Qp(5, 4) is over
    Qp(5, 20): the coefficients keep their precision, unlike _pushout's
    choice for one element operation; the review's CORR-D9E-1)."""
    if _coerces(Y, X):
        return X
    return _parent(X._p, max(X._prec, Y._prec), X._field or Y._field, X._mode, X._pos, X._max_terms, X._alphabet, X._name, X._sep, X._show)


class _PadicExpansion:
    """A finite sequence of digits displayed with its source element."""

    def __init__(self, value, digits, mode):
        self._value, self._digits, self._mode = value, digits, mode

    def __repr__(self):
        suffix = {"simple": "", "smallest": " (balanced)", "teichmuller": " (teichmuller)"}
        return "%s-adic expansion of %s%s" % (self._value._x.p, self._value, suffix[self._mode])

    def __iter__(self):
        return iter(self._digits)

    def __len__(self):
        return len(self._digits)

    def __getitem__(self, i):
        if isinstance(i, slice):
            from itertools import islice
            return islice(self, i.start, i.stop, i.step)
        i = _sa()._c_long(i)
        if i < 0:
            raise ValueError("negative indices not supported")
        if i >= len(self._digits):
            raise PrecisionError("the element is not known to that precision")
        return self._digits[i]


class pAdicCappedRelativeElement:
    """An element of Zp(p, prec) or Qp(p, prec): p^v u + O(p^(v + r)).

    EXAMPLES::

        sage: a = Zp(5, 6)(23); a, a.valuation(), a.precision_absolute()
        (3 + 4*5 + O(5^6), 0, 6)
        sage: (2 + O(5^3))^5
        2 + 5 + 5^2 + O(5^4)
    """

    __slots__ = ("_parent", "_x")

    def __init__(self, parent, x):
        self._parent, self._x = parent, x

    def parent(self):
        """Zp(p, prec) or Qp(p, prec).

        EXAMPLES::

            sage: Zp(5)(1).parent()
            5-adic Ring with capped relative precision 20
        """
        return self._parent

    # ---------------------------------------------------------- printing
    def __repr__(self):
        return self._repr_()

    def _repr_(self, mode=None, latex=False):
        P = self._parent
        mode = P._mode if mode is None else mode
        x, p = self._x, P._p
        if x.is_exact_zero():
            return "0"
        name = P._name
        if latex and name != str(p):
            from _sage_poly import _latex_variable_name
            name = _latex_variable_name(name)
        big = _bigoh_str(name, x.absprec(), latex) if P._show == "bigoh" else ""
        suffix = " + " + big if big else ""
        if not x.u and P._show != "dots":
            return big or "0"
        if mode == "series":
            ds = x.digits() if P._pos else x.balanced_digits()
            terms = [(e, d) for e, d in ds if d != 0]
            mt = P._max_terms
            shown = terms if mt is None or len(terms) <= mt else terms[:mt]
            s = ""
            for i, (e, d) in enumerate(shown):
                t = _term_str(abs(d), name, e, latex)
                if i == 0:
                    s = ("-" + t) if d < 0 else t
                else:
                    s += (" - " if d < 0 else " + ") + t
            if len(shown) < len(terms):
                s += " + \\cdots" if latex else " + ..."
            return s + suffix
        if mode == "val-unit":
            u = x.u if P._pos else _centered(x.u, p ** x.r)
            us = str(u) if u >= 0 or x.v == 0 else "(%d)" % u
            if x.v == 0:
                return us + suffix
            pv = _term_str(1, name, x.v, latex)
            return "%s %s %s" % (pv, "\\cdot" if latex else "*", us) + suffix
        if mode == "terse":
            u = x.u if P._pos else _centered(x.u, p ** x.r)
            if x.v >= 0:
                return str(u * p ** x.v) + suffix
            den = _term_str(1, name, -x.v, latex)
            return "%d/%s" % (u, den) + suffix
        digits = _digits_str(x, mode, P)
        return digits + suffix if digits else big or "0"

    def _latex_(self):
        return self._repr_(latex=True)

    def str(self):
        """The printed form.

        EXAMPLES::

            sage: Zp(5, 6)(23).str()
            '3 + 4*5 + O(5^6)'
        """
        return self._repr_()

    # ---------------------------------------------------------- queries
    def valuation(self, p=None):
        """The p-adic valuation (+Infinity for the exact zero; n for
        O(p^n)).

        EXAMPLES::

            sage: Zp(5)(75).valuation(), Qp(5)(2/25).valuation(), Zp(5)(0).valuation()
            (2, -2, +Infinity)
        """
        if p is not None and p != self._parent._p:
            raise ValueError("residue field of the wrong characteristic")
        if self._x.is_exact_zero():
            return _sa().infinity
        return self._x.v

    def ordp(self, p=None):
        """The valuation (as a rational, as Sage).

        EXAMPLES::

            sage: Zp(5)(75).ordp()
            2
        """
        return _sa().QQ(self.valuation(p))

    def unit_part(self):
        """u, with self = p^v u.

        EXAMPLES::

            sage: Zp(5)(75).unit_part(), Zp(5, 6)(0, 3).unit_part()
            (3 + O(5^20), O(5^0))
        """
        x = self._x
        if x.is_exact_zero():
            raise ValueError("unit part of 0 not defined")
        if x.is_zero():
            return self._parent._element(_Padic.inexact_zero(x.p, 0))
        return self._parent._element(_Padic(x.p, 0, x.u, x.r))

    def precision_absolute(self):
        """The absolute precision (+Infinity for the exact zero).

        EXAMPLES::

            sage: Zp(5, 6)(75).precision_absolute(), Zp(5)(0).precision_absolute()
            (8, +Infinity)
        """
        a = self._x.absprec()
        return _sa().infinity if a is None else a

    def precision_relative(self):
        """The relative precision.

        EXAMPLES::

            sage: Zp(5, 6)(75).precision_relative(), Zp(5, 6)(0, 3).precision_relative()
            (6, 0)
        """
        return self._x.r or 0

    def lift(self):
        """The integer (rational, for negative valuation) p^v u.

        EXAMPLES::

            sage: Zp(5, 6)(-1).lift(), Qp(5, 6)(2/5).lift()
            (15624, 2/5)
        """
        x = self._x
        if x.is_zero() and x.v is not None and x.v < 0:
            return self
        lf = x.lift()
        return _sa().QQ(lf) if isinstance(lf, _F) else _sa().Integer(lf)

    def _integer_(self, Z=None):
        x = self._x
        if not x.is_zero() and x.v < 0:
            raise ValueError("negative valuation")
        return _sa().Integer(x.lift())

    def _rational_(self):
        try:
            return self.rational_reconstruction()
        except ArithmeticError as e:
            if type(e) is not ArithmeticError:
                raise
            return _sa().QQ(_F(self._x.lift()))

    def rational_reconstruction(self):
        """A rational with small numerator and denominator congruent to self
        modulo p^(absolute precision).

        EXAMPLES::

            sage: Zp(5, 6)(1/3).rational_reconstruction(), Qp(5, 6)(2/5).rational_reconstruction()
            (1/3, 2/5)
        """
        x = self._x
        if x.is_zero():
            return _sa().QQ(0)
        m = x.p ** x.r
        a = _ratrec(x.u, m)
        if a is None:
            raise ArithmeticError("rational reconstruction of %s (mod %s) does not exist" % (x.u, m))
        return _sa().QQ(a * _F(x.p) ** x.v)

    def residue(self, absprec=1, field=None, check_prec=True):
        """self modulo p^absprec, in GF(p) or Integers(p^absprec).

        EXAMPLES::

            sage: Zp(5, 6)(-1).residue(), Zp(5, 6)(-1).residue(2)
            (4, 24)
        """
        k = _prec_arg(absprec)
        if k is None:
            raise TypeError("residue precision must be an integer")
        if k < 0:
            raise ValueError("cannot reduce modulo a negative power of p")
        if field and k != 1:
            raise ValueError("field keyword may only be set at precision 1")
        x = self._x
        A = x.absprec()
        if check_prec and A is not None and k > A:
            raise PrecisionError("not enough precision known in order to compute residue")
        if x.v is not None and x.v < 0:
            raise ValueError("element must have nonnegative valuation in order to compute residue")
        p = x.p
        if k > 1:
            _check_padic_memory("A p-adic residue", ((k * p.bit_length() + 7) // 8) * 8)
        r = 0 if x.is_zero() or x.v >= k else (x.u % p ** min(x.r, k - x.v)) * p ** x.v
        return _sa().GF(p)(r) if k == 1 and field is not False else _sa().Integers(p ** k)(r)

    def expansion(self, n=None, lift_mode="simple", start_val=None):
        """The p-adic digits, from p^0 in the ring or p^v in the field,
        or the coefficient of p^n.

        EXAMPLES::

            sage: Zp(3, 6)(28).expansion()
            3-adic expansion of 1 + 3^3 + O(3^6)
            sage: list(Zp(5, 6)(23).expansion()), Zp(5, 6)(23).expansion(1)
            ([3, 4, 0, 0, 0, 0], 4)
        """
        x, P = self._x, self._parent
        if lift_mode not in ("simple", "smallest", "teichmuller"):
            raise ValueError("unknown lift mode")
        if n is not None:
            n = _prec_arg(n)
            if n is None:
                raise TypeError("digit index must be an integer")
            if not x.is_exact_zero() and n >= x.absprec():
                raise PrecisionError("the element is not known to that precision")
            if x.is_zero() or n < x.v:
                return _sa().Integer(0)
            if lift_mode == "simple":
                return _sa().Integer(x.u // x.p ** (n - x.v) % x.p)
        elif x.is_zero():
            return _PadicExpansion(self, [], lift_mode)
        start = x.v if P._field else min(0, x.v)
        if start_val is not None:
            start = _prec_arg(start_val)
            if start is None:
                raise TypeError("starting valuation must be an integer")
        if n is None:
            # List slots, digit objects and temporary digit pairs. In the
            # Teichmuller mode the coefficients retain decreasing precision.
            bits = x.p.bit_length()
            if lift_mode == "teichmuller":
                bits *= x.r
            need = max(0, x.v - start) * 8 + x.r * (128 + (bits + 7) // 8)
            _check_padic_memory("A p-adic digit expansion", need)
        if lift_mode == "teichmuller":
            ds = _teichmuller_digits(P, x)
        else:
            digits = x.balanced_digits() if lift_mode == "smallest" else x.digits()
            ds = (_sa().Integer(d) for _, d in digits)
        if n is not None:
            return next(d for e, d in enumerate(ds, x.v) if e == n)
        if start > x.v:
            out = [d for e, d in enumerate(ds, x.v) if e >= start]
        else:
            out = [_sa().Integer(0)] * (x.v - start) + list(ds)
        return _PadicExpansion(self, out, lift_mode)

    def is_zero(self, absprec=None):
        """Whether self is zero (to its precision, or modulo p^absprec).

        EXAMPLES::

            sage: O(5^2).is_zero(), Zp(5)(5).is_zero(), Zp(5)(5).is_zero(1)
            (True, False, True)
        """
        x = self._x
        if absprec is None:
            return x.is_zero()
        if x.is_exact_zero():
            return True
        n = _prec_arg(absprec)
        if n is None:
            return False
        if x.is_zero() and n > x.v:
            raise PrecisionError("not enough precision to determine if element is zero")
        return x.v >= n

    def __bool__(self):
        return not self._x.is_zero()

    def is_unit(self):
        """Whether self is a unit of its parent (valuation 0 in Zp).

        EXAMPLES::

            sage: Zp(5)(2).is_unit(), Zp(5)(5).is_unit(), Qp(5)(5).is_unit()
            (True, False, True)
        """
        x = self._x
        if x.is_zero():
            return False
        return self._parent._field or x.v == 0

    def is_equal_to(self, right, absprec=None):
        """Whether self and right agree modulo p^absprec (default: to the
        smaller precision).

        EXAMPLES::

            sage: Zp(5, 6)(23).is_equal_to(23 + 5^3, 3), Zp(5, 6)(23).is_equal_to(24, 1)
            (True, False)
        """
        P, x = self._parent, self._x
        t = self._coerce(right)
        if t is None or t[0] is not P:
            raise TypeError("no canonical coercion into %r" % (P,))
        y = t[2].recap(P._prec)
        if absprec is not None:
            n = _prec_arg(absprec)
            for a in (x.absprec(), y.absprec()):
                if a is not None and (n is None or n > a):
                    raise PrecisionError("elements not known to enough precision")
            if n is not None:
                x, y = x.add_bigoh(n), y.add_bigoh(n)
        return _compare(x, y) == 0

    def add_bigoh(self, absprec):
        """self + O(p^absprec).

        EXAMPLES::

            sage: Zp(5, 6)(23).add_bigoh(2)
            3 + 4*5 + O(5^2)

        The precision is checked by its exact value, not rounded::

            sage: Zp(5, 6)(23).add_bigoh(RealField(100)(2) + 2^-80)
            Traceback (most recent call last):
            ...
            TypeError: Attempt to coerce non-integral RealNumber to Integer
        """
        n = _prec_arg(absprec)
        if n is None:
            return self
        P = self._parent
        if n < 0 and not P._field:
            P = P.fraction_field()
        return P._element(self._x.add_bigoh(n))

    def lift_to_precision(self, absprec=None):
        """self, lifted (with digits 0) to absolute precision absprec
        (default: the cap's).

        EXAMPLES::

            sage: Zp(5, 6)(2, 3).lift_to_precision(5), Zp(5, 6)(2, 3).lift_to_precision()
            (2 + O(5^5), 2 + O(5^6))
        """
        x, P = self._x, self._parent
        if x.is_exact_zero():
            return self
        v = x.v
        if absprec is None:
            if x.is_zero():
                return P.zero()
            n = v + P._prec
        else:
            n = _prec_arg(absprec)
            if n is None:
                raise TypeError("precision must be an integer")
            if not x.is_zero() and n - v > P._prec:
                raise PrecisionError("precision higher than allowed by the precision cap")
        if n <= x.absprec():
            return self
        if x.is_zero():
            return P._element(_Padic.inexact_zero(x.p, n))
        return P._element(_Padic(x.p, v, x.u, n - v))

    def multiplicative_order(self):
        """The order of self in the unit group (+Infinity unless a root of
        unity to its precision).

        EXAMPLES::

            sage: Zp(5, 6)(2).multiplicative_order(), Zp(5, 6).teichmuller(2).multiplicative_order()
            (+Infinity, 4)
        """
        x = self._x
        if x.is_zero() or x.v != 0:
            return _sa().infinity
        p, m = x.p, x.p ** x.r
        cands = [1, 2] if p == 2 else [d for d in range(1, p) if (p - 1) % d == 0]
        for d in cands:
            if pow(x.u, d, m) == 1 % m:
                return _sa().Integer(d)
        return _sa().infinity

    def norm(self):
        """self (Q_p over itself).

        EXAMPLES::

            sage: Zp(5, 6)(23).norm()
            3 + 4*5 + O(5^6)
        """
        return self

    trace = norm

    def abs(self, prec=None):
        """The p-adic absolute value p^-v (a rational; a real of prec bits
        if prec is given).

        EXAMPLES::

            sage: Zp(5, 6)(75).abs(), Qp(5, 6)(2/5).abs()
            (1/25, 5)
        """
        x = self._x
        if x.is_zero():
            return _sa().QQ(0)
        a = _sa().QQ(_F(x.p) ** -x.v)
        if prec is None:
            return a
        return _sa().RealField(int(prec))(a)

    def __invert__(self):
        P = self._parent
        return P.fraction_field()._element(self._x.inverse(P._prec))

    def inverse_of_unit(self):
        """1/self, in the same ring (for a unit).

        EXAMPLES::

            sage: Zp(5, 6)(2).inverse_of_unit()
            3 + 2*5 + 2*5^2 + 2*5^3 + 2*5^4 + 2*5^5 + O(5^6)
        """
        x = self._x
        if x.is_zero() or (x.v != 0 and not self._parent._field):
            raise ZeroDivisionError("element must be a unit")
        return self._parent._element(x.inverse(self._parent._prec))

    # ---------------------------------------------------------- arithmetic
    def _coerce(self, b):
        """(parent, self's value, b's value) or None."""
        P = self._parent
        if isinstance(b, pAdicCappedRelativeElement):
            if b._parent._p != P._p:
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (P, b._parent))
            return _pushout(P, b._parent), self._x, b._x
        if isinstance(b, bool) or isinstance(b, int):
            if b == 0:
                return P, self._x, _Padic.exact_zero(P._p)
            return P, self._x, _Padic.from_rational(P._p, b, P._prec)
        if isinstance(b, _F):
            Q = P.fraction_field()
            if b == 0:
                return Q, self._x, _Padic.exact_zero(P._p)
            return Q, self._x, _Padic.from_rational(P._p, b, Q._prec)
        return None

    def _ring_for(self, P, x):
        """P, or its fraction field when x has negative valuation."""
        if not P._field and not x.is_zero() and x.v < 0:
            return P.fraction_field()
        return P

    def _make(self, P, x):
        return self._ring_for(P, x)._element(x)

    def __add__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return self._make(P, x.add(y, P._prec))

    __radd__ = __add__

    def __sub__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return self._make(P, x.sub(y, P._prec))

    def __rsub__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return self._make(P, y.sub(x, P._prec))

    def __mul__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return self._make(P, x.mul(y, P._prec))

    __rmul__ = __mul__

    def __truediv__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return P.fraction_field()._element(x.div(y, P._prec))

    def __rtruediv__(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return P.fraction_field()._element(y.div(x, P._prec))

    def __neg__(self):
        return self._parent._element(self._x.neg())

    def __pos__(self):
        return self

    def __pow__(self, n, mod=None):
        if isinstance(n, _F):
            if n.denominator != 1:
                raise NotImplementedError("fractional powers of p-adic numbers are not available in sagebrush yet")
            n = n.numerator
        if isinstance(n, pAdicCappedRelativeElement):
            raise NotImplementedError("p-adic exponents are not available in sagebrush yet")
        n = _int_exponent(n)
        P = self._parent
        y = self._x.pow(n, P._prec)
        return (P.fraction_field() if n < 0 else P)._element(y)

    def __mod__(self, m):
        t = self._coerce(m)
        if t is None:
            return NotImplemented
        P, x, y = t
        return P._element(_remainder(x.recap(P._prec), y.recap(P._prec), P._prec))

    def __rmod__(self, m):
        t = self._coerce(m)
        if t is None:
            return NotImplemented
        P, x, y = t
        return P._element(_remainder(y.recap(P._prec), x.recap(P._prec), P._prec))

    def __floordiv__(self, m):
        t = self._coerce(m)
        if t is None:
            return NotImplemented
        _, x, y = t
        P = self._parent
        if not P._field and y.v is not None and y.v < 0:
            raise ValueError("negative valuation")
        return P._element(_floor_quotient(x, y.recap(P._prec), P._prec))

    def __rfloordiv__(self, m):
        t = self._coerce(m)
        if t is None:
            return NotImplemented
        P, x, y = t
        return P._element(_floor_quotient(y, x, P._prec))

    def __eq__(self, b):
        try:
            c = self._cmp(b)
        except TypeError:
            return False
        return NotImplemented if c is NotImplemented else c == 0

    def __ne__(self, b):
        r = self.__eq__(b)
        return r if r is NotImplemented else not r

    def _cmp(self, b):
        t = self._coerce(b)
        if t is None:
            return NotImplemented
        P, x, y = t
        return _compare(x.recap(P._prec), y.recap(P._prec))

    def _cmp_scalar_left(self, b):
        # (b < self with b on the left: Sage's comparison is not symmetric
        # at unequal precisions, where the left operand is the greater)
        t = self._coerce(b)
        if t is None:
            return None
        cap = t[0]._prec
        return _capped(t[2], cap).cmp(_capped(t[1], cap))

    def __lt__(self, b):
        c = self._cmp(b)
        return NotImplemented if c is NotImplemented else c < 0

    def __le__(self, b):
        c = self._cmp(b)
        return NotImplemented if c is NotImplemented else c <= 0

    def __gt__(self, b):
        c = self._cmp(b)
        return NotImplemented if c is NotImplemented else c > 0

    def __ge__(self, b):
        c = self._cmp(b)
        return NotImplemented if c is NotImplemented else c >= 0

    def __hash__(self):
        return hash(self._x.lift())

    # ------------------------------------------------------- functions
    def log(self, p_branch=None, pi_branch=None, aprec=None, change_frac=False, algorithm=None):
        """The p-adic logarithm (Iwasawa's for p_branch = 0): known to the
        relative precision of the unit part, as an absolute precision.

        EXAMPLES::

            sage: Zp(5, 6)(2).log()
            2*5 + 3*5^2 + 2*5^3 + 4*5^4 + O(5^6)
            sage: Zp(5, 6)(10).log(p_branch=5)
            3*5 + 3*5^2 + 2*5^3 + 4*5^4 + O(5^6)
            sage: Zp(2, 10)(3).log()
            2^2 + 2^4 + 2^5 + 2^6 + 2^7 + O(2^10)
        """
        if algorithm not in (None, "generic", "binary_splitting"):
            raise ValueError("unknown logarithm algorithm")
        if pi_branch is not None and p_branch is not None:
            raise ValueError("specify only one logarithm branch")
        n = _prec_arg(aprec)
        P, x = self._parent, self._x
        pb = None
        Q = P
        branch = p_branch if p_branch is not None else pi_branch
        if not x.is_zero() and x.v != 0 and branch is not None:
            t = self._coerce(branch)
            if t is None:
                raise TypeError("incompatible logarithm branch")
            Q, _, pb = t
            if p_branch is not None:
                Q = Q.fraction_field()
        y = x.log(Q._prec, pb, None if algorithm == "generic" else n)
        if n is not None:
            y = y.add_bigoh(n)
            # The generic series accepts negative precision, so its
            # truncated result belongs to a field.
            if n < 0:
                Q = Q.fraction_field()
        if not P._field and y.v is not None and y.v < 0 and not change_frac:
            raise ValueError("logarithm is not integral, use change_frac=True to obtain a result in the fraction field")
        P = Q if change_frac else P
        return P._element(y.recap(P._prec))

    def exp(self, aprec=None, algorithm=None):
        """The p-adic exponential (for valuation >= 1, >= 2 if p = 2), to
        the absolute precision of self.

        EXAMPLES::

            sage: Zp(5, 6)(5).exp()
            1 + 5 + 3*5^2 + 3*5^3 + 4*5^4 + 5^5 + O(5^6)
            sage: Zp(5, 6)(2).log().exp()
            1 + 2*5 + 2*5^3 + 3*5^4 + O(5^6)
        """
        if algorithm not in (None, "generic", "binary_splitting", "newton"):
            raise ValueError("unknown exponential algorithm")
        n = _prec_arg(aprec)
        P = self._parent
        y = self._x.exp(P._prec, None if algorithm == "generic" else n)
        return P._element(y if n is None else y.add_bigoh(n))

    # rewritten from public sources: Sage p-adic generic element manual,
    # Sage 10.10 printed answers
    def square_root(self, extend=True, all=False, algorithm=None):
        """A square root in this parent, or both roots if all=True.
        Choose the smaller leading unit digit (unit 1 mod 4 at 2).
        Exact zero always gives zero. At 2 a nonzero square loses one
        relative digit. Raise PrecisionError if squarehood is undecided.

        For a nonsquare, extensions are not implemented. With extend=False
        raise ValueError or return [] if all=True. The choices None, 'pari'
        and 'sage' for algorithm all use the same Newton lift.

        EXAMPLES::

            sage: Qp(2, 5)(9).sqrt(all=True)
            [1 + 2^2 + 2^3 + O(2^4), 1 + 2 + O(2^4)]
            sage: Zp(5, 5)(2).square_root(extend=False, all=True)
            []
        """
        if algorithm not in (None, "pari", "sage"):
            raise ValueError("algorithm must be None, 'pari' or 'sage'")
        P = self._parent
        try:
            y = self._x.sqrt(P._prec)
        except NotASquare:
            if extend:
                raise NotImplementedError("extending using the sqrt function not yet implemented")
            if all:
                return []
            raise ValueError("element is not a square")
        root = P._element(y)
        return [root, -root] if all and not y.is_exact_zero() else root

    sqrt = square_root

    def is_square(self):
        """Whether this is a square in its parent. Raise PrecisionError
        if the known digits do not decide.

        EXAMPLES::

            sage: Zp(5)(0).is_square()
            True
            sage: Zp(2, 2)(3).is_square()
            False
        """
        return self._x.is_square()


def _compare(x, y):
    """Compare valuations and then unit lifts at common absolute precision."""
    if x.is_exact_zero():
        return 0 if y.is_zero() else 1
    if y.is_exact_zero():
        return 0 if x.is_zero() else -1
    n = min(x.absprec(), y.absprec())
    a, b = x.add_bigoh(n), y.add_bigoh(n)
    ka, kb = a.cmp_key(), b.cmp_key()
    # Sage compares equal values at the shared precision. For distinct
    # units at the same valuation with unequal precision, either order
    # of the comparison reports the left operand as greater.
    if a.v == b.v and x.r != y.r and ka != kb and not (a.is_zero() or b.is_zero()):
        return 1
    return (ka > kb) - (ka < kb)


def _remainder(x, y, cap):
    y._check_divisor()
    p, n = x.p, y.v
    if x.is_exact_zero() or x.v >= n and not x.is_zero():
        return _Padic.exact_zero(p)
    if x.absprec() < n:
        return x.recap(cap)
    if x.is_zero():
        # At the exact boundary Sage retains the cut's valuation and cap
        # even though the unit lift is zero.
        return _Padic(p, n, 0, cap) if x.v == n else _Padic.exact_zero(p)
    r = min(n - x.v, x.r)
    return _Padic(p, x.v, x.u % p ** r, cap)


def _floor_quotient(x, y, cap):
    y._check_divisor()
    if x.is_exact_zero():
        return x
    n = y.v
    if x.v >= n:
        return x.div(y, cap)
    A = min(x.absprec(), y.absprec())
    if A <= n:
        return _Padic.inexact_zero(x.p, 0)
    high = x.u // x.p ** (n - x.v)
    return _Padic.from_abs(x.p, high, n, A, cap).div(y, cap)


def _check_padic_memory(what, need):
    import _capacity, _memguard
    rec = _capacity.capacity()
    limit = _capacity.share_of(rec["bytes"])
    if limit is None:
        reason = ", ".join(rec["unknown_parts"]) or "capacity unavailable"
        raise _memguard.memory_guard(what, need, None, "one p-adic operation", unmeasured=reason)
    if need > limit:
        raise _memguard.memory_guard(what, need, limit, "one p-adic operation")


def _teichmuller_digits(P, x):
    p, u = x.p, x.u
    for r in range(x.r, 0, -1):
        w = _Padic.teichmuller(p, u, r)
        yield P(w, r) if w else P.zero()
        u = (u - w) // p % p ** (r - 1)


def _centered(u, m):
    return u - m if u > m // 2 else u


def _bigoh_str(p, n, latex=False):
    if latex:
        return "O(%s^{%d})" % (p, n)
    return "O(%s)" % p if n == 1 else "O(%s^%d)" % (p, n)


def _term_str(d, p, e, latex=False):
    """d p^e for a digit d >= 1."""
    if e == 0:
        return str(d)
    if latex:
        pe = str(p) if e == 1 else "%s^{%d}" % (p, e)
        return pe if d == 1 else "%d \\cdot %s" % (d, pe)
    pe = str(p) if e == 1 else "%s^%d" % (p, e)
    return pe if d == 1 else "%d*%s" % (d, pe)


def _digits_str(x, mode, P):
    """Write known digits high to low. Dots preserve leading zeros and
    mark missing places with '?'. A zero ball has one extra low zero."""
    bars = mode == "bars"
    dots = P._show == "dots"
    sep = P._sep if bars else ""
    alphabet = _DIGITS if P._alphabet is None else P._alphabet
    if not bars and x.p > len(alphabet):
        raise ValueError("the digit alphabet is too short for the prime")
    A = x.absprec()
    v = A - 1 if x.is_zero() and A <= 0 else x.v
    _check_padic_memory("p-adic digit display", (abs(v) + abs(A) + 1) * (96 + len(sep)))
    dig = dict(x.balanced_digits() if bars and not P._pos else x.digits())
    high = A - 1
    if not dots:
        # Trim the full expansion before truncating. A zero at the
        # truncation boundary is still a displayed digit.
        limit = A if P._max_terms is None else min(A, max(v + P._max_terms, 0))
        while high >= v and not dig.get(high):
            high -= 1
        high = min(high, limit - 1)
        if high < v and not v:
            if bars:
                raise IndexError("empty digit display")
            return ""
    out = []
    if v < 0 and high < 0:
        if bars:
            out.extend(["", "."])
            if dots:
                out.extend(["?"] * -A)
            else:
                high = -1
        elif dots:
            out.extend(["?", "."] + ["?"] * -A)
        elif limit <= 0 and high == limit - 1:
            out.extend([alphabet[0], "."] + [alphabet[0]] * (-limit))
        else:
            out.extend(["."] + [alphabet[0]] * max(0, 1 - limit))
    for k in range(high, min(v, 0) - 1, -1):
        if k == -1 and high >= 0:
            out.append(".")
        d = dig.get(k, 0)
        out.append(str(d) if bars else alphabet[d])
    return ("..." if dots else "") + sep.join(out)


def _ratrec(a, m):
    """n/d = a mod m with |n|, d <= sqrt(m/2), or None."""
    import math
    bound = math.isqrt(m // 2)
    r0, r1, s0, s1 = m, a % m, 0, 1
    while r1 > bound:
        q = r0 // r1
        r0, r1 = r1, r0 - q * r1
        s0, s1 = s1, s0 - q * s1
    if s1 == 0 or abs(s1) > bound or math.gcd(r1, s1) != 1:
        return None
    return _F(r1, s1)


# ------------------------------------------------------------------ matrices
# Dense matrices over Zp and Qp (capped relative precision): the ring
# operations, entry by entry in the field's own arithmetic, so every entry
# carries the precision its computation proves (an inexact zero O(p^k) is
# kept, never skipped as 0).  Gaussian elimination (rank, inverse, kernels,
# echelon forms) would decide pivots on inexact entries and is not
# available: it raises NotImplementedError.

def _is_padic_ring(R):
    return isinstance(R, pAdicGeneric_)


# Limits (the arithmetic is entry by entry in Python): entries of one
# matrix, multiplications of one product or power, bits of an exponent.
# Beyond them NotImplementedError, never a hang.
_PADIC_MATRIX_MAX_ENTRIES = 1 << 16
_PADIC_MATRIX_MAX_WORK = 1 << 18
_PADIC_MATRIX_MAX_EXPONENT_BITS = 4096


def _matrix_dim(v, what):
    """An exact non-negative integer dimension (2.9 and -1 are refused, as
    by Sage)."""
    if isinstance(v, float):
        raise TypeError("the number of %s must be an integer, not %r" % (what, v))
    try:
        n = _operator.index(v)
    except TypeError:
        raise TypeError("the number of %s must be an integer, not %r" % (what, v))
    if n < 0:
        raise ArithmeticError("the number of %s must be non-negative, not %d" % (what, n))
    return n


def _check_entries(m, n):
    """Each dimension and the number of entries at most the limit (a
    65537 x 0 matrix still has 65537 rows to hold)."""
    L = _PADIC_MATRIX_MAX_ENTRIES
    if m > L or n > L or m * n > L:
        raise NotImplementedError("a %d x %d matrix over the p-adics exceeds sagebrush's limit of %d entries (and rows, columns)" % (m, n, L))


def _check_work(w, what):
    if w > _PADIC_MATRIX_MAX_WORK:
        raise NotImplementedError("%s over the p-adics needs about %d multiplications, beyond sagebrush's limit of %d" % (what, w, _PADIC_MATRIX_MAX_WORK))


def _scalar_parent(B, c):
    """(P, c in P) for a matrix over B with the scalar c: Sage's coercion,
    (B when c's parent coerces into it, else the greater precision, a field if
    either is, so that c takes no digits from the entries: _series_pushout;
    the same prime; integers stay in B, a rational moves Zp to Qp, as Sage's
    pushout with QQ); other scalars are refused.

    EXAMPLES::

        sage: matrix(Zp(5, 3), [[1]]) + Qp(5, 1)(0)
        [1 + O(5^3)]
        sage: matrix(Zp(5, 3), [[1, 0], [2, 1]]) + Qp(5, 1)(5)
        [1 + 5 + O(5^2)              0]
        [    2 + O(5^3) 1 + 5 + O(5^2)]
    """
    if isinstance(c, pAdicCappedRelativeElement):
        if c._parent._p != B._p:
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (B, c._parent))
        P = _series_pushout(B, c._parent)
        return P, P(c)
    if isinstance(c, int) or type(c).__name__ == "Integer":
        return B, B(c)
    if isinstance(c, _F) or type(c).__name__ == "Rational":
        q = _F(c.numerator, c.denominator)
        P = B if B._field else B.fraction_field()
        return P, P(q)
    raise NotImplementedError("the scalar %r with a matrix over %r is not available in sagebrush yet" % (c, B))


class PadicMatrix:
    """A dense matrix over Zp or Qp.

    EXAMPLES::

        sage: K = Qp(5, 5)
        sage: A = matrix(K, 2, 2, [1, 2, 3, 4]); A
        [1 + O(5^5) 2 + O(5^5)]
        [3 + O(5^5) 4 + O(5^5)]
        sage: A.parent()
        Full MatrixSpace of 2 by 2 dense matrices over 5-adic Field with capped relative precision 5
        sage: B = matrix(K, 2, 2, [K(0, 3), 1, 1, K(0, 2)]); B^2
        [1 + O(5^5)     O(5^2)]
        [    O(5^2) 1 + O(5^4)]
        sage: B.det(), B.trace()
        (4 + 4*5 + 4*5^2 + 4*5^3 + 4*5^4 + O(5^5), O(5^2))

    Matrices and scalars over other p-adic rings of the same prime combine
    as p-adic numbers do, over the pushout of the rings (a field if one is,
    the larger cap), each entry keeping its own precision::

        sage: Z = matrix(Zp(5, 4), 2, 2, [1, 5, 25, 7]); (A*Z).parent()
        Full MatrixSpace of 2 by 2 dense matrices over 5-adic Field with capped relative precision 5
        sage: Z * (1/5)
        [      5^-1 + O(5^3)          1 + O(5^4)]
        [         5 + O(5^5) 2*5^-1 + 1 + O(5^3)]

    A matrix or vector over ZZ or QQ comes into the p-adic ring; rows and
    columns are vectors over it::

        sage: C = matrix(ZZ, [[1, 2], [3, 4]]); A == C, (A + C).base_ring() is K, (C*A - A*C).is_zero()
        (True, True, True)
        sage: K(1/5)*matrix(QQ, [[1, 2]])
        [  5^-1 + O(5^4) 2*5^-1 + O(5^4)]
        sage: A[0], A.column(1), vector([1, 2])*A
        ((1 + O(5^5), 2 + O(5^5)), (2 + O(5^5), 4 + O(5^5)), (2 + 5 + O(5^5), 2*5 + O(5^5)))

    The rank, the inverse and the kernel are given where the precision of
    the entries decides them: an entry O(5^5) may be 0 or not, so it is
    neither a pivot nor a zero (Sage takes it for 0)::

        sage: A.rank(), A.is_invertible(), A.right_kernel().dimension(), A*A.inverse() == 1
        (2, True, 0, True)
        sage: matrix(K, 2, 2, [1, 2, 2, 4]).rank()  # sagebrush only (Sage: 1)
        Traceback (most recent call last):
        ...
        NotImplementedError: the rank of this matrix over 5-adic Field with capped relative precision 5 is at least 1, but the precision of its entries doesn't decide it

    Matrices, products and powers beyond fixed sizes are refused rather than
    left to run::

        sage: A^(3/2)
        Traceback (most recent call last):
        ...
        NotImplementedError: non-integral exponents not supported
        sage: matrix(K, 300, 300)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a 300 x 300 matrix over the p-adics exceeds sagebrush's limit of 65536 entries (and rows, columns)
        sage: matrix(K, 65537, 0)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a 65537 x 0 matrix over the p-adics exceeds sagebrush's limit of 65536 entries (and rows, columns)
        sage: matrix(K, 512, 1) * matrix(K, 1, 512)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a 512 x 512 matrix over the p-adics exceeds sagebrush's limit of 65536 entries (and rows, columns)
        sage: A^(2^5000)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: an exponent of 5001 bits exceeds sagebrush's limit of 4096 for matrices over the p-adics
    """

    __hash__ = None
    _immutable = False

    def __init__(self, base, rows, ncols=None):
        # (rows: lists, already read; entries converted into base: integers,
        # rationals and p-adic numbers of the same prime, as Sage converts)
        from _sage_matrix import _read_rows
        self._base = base
        # read boundedly and check the shape before converting anything
        rows = _read_rows(rows, _PADIC_MATRIX_MAX_ENTRIES)
        ncols = ncols if ncols is not None else (len(rows[0]) if rows else 0)
        _check_entries(len(rows), ncols)
        if any(len(r) != ncols for r in rows):
            raise ValueError("the rows of a matrix must all have the same length")
        self._rows = [[base(x) for x in r] for r in rows]
        self._ncols = ncols

    _subdiv = None  # (its lines, as those of a Matrix)

    def _new(self, rows, ncols=None):
        return PadicMatrix(self._base, rows, self._ncols if ncols is None else ncols)

    # ---- data
    def parent(self):
        return PadicMatrixSpace(self._base, self.nrows(), self._ncols)

    def base_ring(self):
        return self._base

    def nrows(self):
        return len(self._rows)

    def ncols(self):
        return self._ncols

    def dimensions(self):
        return (self.nrows(), self._ncols)

    def is_square(self):
        return self.nrows() == self._ncols

    def __repr__(self):
        if not self._rows or not self._ncols:
            return "[]"
        cells = [[repr(x) for x in r] for r in self._rows]
        # one width for every entry, as Sage prints matrices over Zp and Qp
        from _sage_ffmat import _cells_text
        return _cells_text(cells, max(len(c) for r in cells for c in r), *(self._subdiv or ([], [])))

    def _latex_(self):
        import _sage_expr
        return _sage_expr._latex_matrix(self._rows, self._ncols)

    def subdivide(self, row_lines=None, col_lines=None):
        """Divide the matrix into blocks (printed with | and -+- lines).

        EXAMPLES::

            sage: A = matrix(Qp(5, 2), 2, 2, [1, 2, 3, 4]); A.subdivide(1, 1); A
            [1 + O(5^2)|2 + O(5^2)]
            [----------+----------]
            [3 + O(5^2)|4 + O(5^2)]
        """
        from _sage_matrix import Matrix
        Matrix.subdivide(self, row_lines, col_lines)

    def subdivisions(self):
        """(row lines, column lines) of the subdivision.

        EXAMPLES::

            sage: matrix(QQ, [[1]]).stack(matrix(Qp(5, 4), [[2]]), subdivide=True).subdivisions()
            ([1], [])
        """
        return tuple(list(x) for x in (self._subdiv or ([], [])))

    get_subdivisions = subdivisions

    def str(self):
        return repr(self)

    def _vector(self, entries):
        from _sage_matrix import Vector
        v = Vector(entries)
        v._ring = self._base
        return v

    def __getitem__(self, ij):
        """A row, an entry, or the block of the rows and columns that an
        index, a slice or a list of indices selects.

        EXAMPLES::

            sage: A = matrix(Qp(5, 2), [[1, 2], [3, 4]]); A[1], A[0, -1], A[:, 1]
            (
                                                     [2 + O(5^2)]
            (3 + O(5^2), 4 + O(5^2)), 2 + O(5^2), [4 + O(5^2)]
            )
        """
        from _sage_matrix import _count, _read_key, _select
        whole = not isinstance(ij, tuple)
        if not whole and len(ij) != 2:
            raise IndexError("a matrix index is a row and a column")
        i, j = (ij, slice(None)) if whole else ij
        _check_entries(_count(i, self.nrows()), _count(j, self._ncols))
        rs, r1 = _select(_read_key(i), self.nrows())
        if whole and r1:
            return self._vector(self._rows[rs[0]])
        cs, c1 = _select(_read_key(j), self._ncols)
        if r1 and c1:
            return self._rows[rs[0]][cs[0]]
        return self._new([[self._rows[a][b] for b in cs] for a in rs], len(cs))

    def __setitem__(self, ij, v):
        from _sage_matrix import _set_matrix_entries
        _set_matrix_entries(self, ij, [list(r) for r in v._rows] if isinstance(v, PadicMatrix) else v, self._base)

    def __iter__(self):
        return (self._vector(r) for r in self._rows)

    def __len__(self):
        raise TypeError("object of type 'PadicMatrix' has no len()")

    def rows(self):
        return [self.row(i) for i in range(self.nrows())]

    def columns(self):
        return [self.column(j) for j in range(self._ncols)]

    def row(self, i):
        from _sage_matrix import _select
        return self._vector(self._rows[_select(_operator.index(i), self.nrows(), "row index out of range")[0][0]])

    def column(self, j):
        from _sage_matrix import _select
        j = _select(_operator.index(j), self._ncols, "column index out of range")[0][0]
        return self._vector([r[j] for r in self._rows])

    def dict(self):
        """The entries that aren't zero, by (row, column)."""
        return {(i, j): x for i, r in enumerate(self._rows) for j, x in enumerate(r) if not x.is_zero()}

    def set_immutable(self):
        self._immutable = True

    def is_immutable(self):
        return self._immutable

    def is_mutable(self):
        return not self._immutable

    def is_symmetric(self):
        """Whether the matrix equals its transpose, to the precision of the entries.

        EXAMPLES::

            sage: matrix(Qp(5, 3), [[1, 2], [2, 4]]).is_symmetric(), matrix(Zp(5, 3), [[1, 2], [3, 4]]).is_symmetric()
            (True, False)
        """
        return self.is_square() and all(self._rows[i][j] == self._rows[j][i] for i in range(self.nrows()) for j in range(i))

    def change_ring(self, R):
        """The matrix over R; in ZZ and QQ each entry is the number its digits give, as Sage reads it.

        EXAMPLES::

            sage: A = matrix(Zp(5, 3), [[1, 2], [3, 1/3]]); A.change_ring(Qp(5, 3)).base_ring(), A.change_ring(QQ)
            (
                                                            [  1   2]
            5-adic Field with capped relative precision 3, [  3 1/3]
            )
        """
        if R is self._base:
            return self.copy()
        if not callable(R) or not hasattr(R, "characteristic") and not hasattr(R, "is_field"):
            raise TypeError("%s is not a ring" % (R,))
        from sage_all import QQ
        from _sage_ffmat import _nf_ring
        from _sage_matrix import matrix
        into = QQ if _nf_ring(R) else lambda x: x
        M = matrix(R, self.nrows(), self._ncols, [into(x) for r in self._rows for x in r])
        M._subdiv = self._subdiv
        return M

    def base_extend(self, R):
        import _sage_entries
        return _sage_entries.base_extend(self, R)

    def list(self):
        return [x for r in self._rows for x in r]

    def diagonal(self):
        return [self._rows[i][i] for i in range(min(self.nrows(), self._ncols))]

    def transpose(self):
        M = self._new([[r[j] for r in self._rows] for j in range(self._ncols)], self.nrows())
        M._subdiv = self._subdiv and tuple(list(x) for x in reversed(self._subdiv))
        return M

    T = property(transpose)

    def copy(self):
        M = self._new([list(r) for r in self._rows])
        M._subdiv = self._subdiv and tuple(list(x) for x in self._subdiv)
        return M

    __copy__ = copy

    def __bool__(self):
        return not self.is_zero()

    def is_zero(self):
        return all(x.is_zero() for r in self._rows for x in r)

    # ---- arithmetic: Sage's coercion, as for p-adic numbers.  Two matrices
    # (or a matrix and a p-adic scalar) of the same prime are combined over
    # the pushout of their rings (a field if one is, the larger cap: each
    # entry keeps its own precision); different primes are a TypeError.
    def _over(self, P):
        return self if P is self._base else PadicMatrix(P, self._rows, self._ncols)

    def _over_numbers(self, o):
        """o, a matrix over ZZ or QQ, over this one's ring (its field for QQ);
        TypeError for a matrix over another ring.

        EXAMPLES::

            sage: A = matrix(Zp(5, 3), 1, 2, [1, 2]); M = matrix(QQ, 1, 2, [1, 1/5])
            sage: A + M
            [       2 + O(5^3) 5^-1 + 2 + O(5^2)]
            sage: (M - A).list(), (A*M.transpose()).list(), (M*A.transpose()).list()
            ([O(5^3), 5^-1 + 3 + 4*5 + O(5^2)], [2*5^-1 + 1 + O(5^2)], [2*5^-1 + 1 + O(5^2)])
        """
        sa, R = _sa(), o.base_ring()
        if type(o).__name__ != "Matrix" or R is not sa.ZZ and R is not sa.QQ:
            raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (self.parent(), o.parent()))
        return padic_matrix(self._base if R is sa.ZZ else self._base.fraction_field(), o)

    def _common(self, o, op):
        P = _meet(self._base, o.base_ring(), op, self, o)
        if not isinstance(o, PadicMatrix):
            o = self._over_numbers(o)
        return self._over(P), o._over(P)

    def _scalar_matrix(self, c):
        """c (in self's ring) times the identity."""
        if not self.is_square():
            raise TypeError("a scalar can only be added to a square matrix")
        z = self._base(0)
        return self._new([[c if i == j else z for j in range(self._ncols)] for i in range(self.nrows())])

    def _with_scalar(self, c):
        """(self over P, c times the identity over P); the integer 0 is the zero
        matrix of any shape, as in Sage.

        EXAMPLES::

            sage: A = matrix(Qp(5, 3), 1, 2)
            sage: A == 0, A != 0, A == 1, A == QQ(0), sum([A, A])
            (True, False, False, False, [0 0])
        """
        if isinstance(c, int) and not c and not self.is_square():
            z = self._base(0)
            return self, self._new([[z] * self._ncols for _ in self._rows])
        P, c = _scalar_parent(self._base, c)
        a = self._over(P)
        return a, a._scalar_matrix(c)

    def __add__(self, o):
        if _is_matrix(o):
            a, m = self._common(o, "+")
        else:
            a, m = self._with_scalar(o)
        if m.dimensions() != a.dimensions():
            raise TypeError("unsupported operand parent(s) for +: '%r' and '%r'" % (self.parent(), m.parent()))
        return a._new([[x + y for x, y in zip(r, t)] for r, t in zip(a._rows, m._rows)])

    __radd__ = __add__

    def __neg__(self):
        return self._new([[-x for x in r] for r in self._rows])

    def __sub__(self, o):
        if _is_matrix(o):
            a, m = self._common(o, "-")
        else:
            a, m = self._with_scalar(o)
        if m.dimensions() != a.dimensions():
            raise TypeError("unsupported operand parent(s) for -: '%r' and '%r'" % (self.parent(), m.parent()))
        return a._new([[x - y for x, y in zip(r, t)] for r, t in zip(a._rows, m._rows)])

    def __rsub__(self, o):
        a, m = self._common(o, "-") if _is_matrix(o) else self._with_scalar(o)
        if m.dimensions() != a.dimensions():
            raise TypeError("unsupported operand parent(s) for -: '%r' and '%r'" % (o.parent(), self.parent()))
        return a._new([[y - x for x, y in zip(r, t)] for r, t in zip(a._rows, m._rows)])

    def _product(self, m):
        """self m, both over one ring (at most the work limit)."""
        if self._ncols != m.nrows():
            raise TypeError("unsupported operand parent(s) for *: '%r' and '%r'" % (self.parent(), m.parent()))
        # the output's size, then the work, before either is spent (an
        # m x 0 times 0 x n product does no multiplications but has m n
        # entries)
        _check_entries(self.nrows(), m._ncols)
        _check_work(self.nrows() * self._ncols * m._ncols, "this product")
        out = []
        for r in self._rows:
            row = []
            for j in range(m._ncols):
                s = self._base(0)
                for k in range(self._ncols):
                    s = s + r[k] * m._rows[k][j]
                row.append(s)
            out.append(row)
        return self._new(out, m._ncols)

    def _times_vector(self, v, left=False):
        """self v, or v self (left), over the ring where the two meet."""
        op = "*"
        if len(v) != (self.nrows() if left else self._ncols):
            raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % ((v.parent(), self.parent()) if left else (self.parent(), v.parent())))
        S = v.base_ring()
        if type(S).__name__ == "SeriesRing_" and not S._laurent:
            # (over the series with p-adic coefficients)
            from _sage_matrix import SeriesVector
            R = (self._base(1) + S(1)).parent()
            return SeriesVector(R, [sum((x * y for x, y in zip(r, v)), R(0)) for r in (zip(*self._rows) if left else self._rows)])
        P = _meet(self._base, S, op, self, v)
        a, w = self._over(P), [P(x) for x in v]
        r = a._new([w], len(w))._product(a) if left else a._product(a._new([[x] for x in w], 1))
        return r._vector([x for t in r._rows for x in t])

    def _vecmat(self, v):
        """v self.

        TESTS::

            sage: u = QQ[['u']].gen(); B = matrix(Qp(5, 3), [[1, 2], [3, 4]]); w = vector([u, 1])*B
            sage: w[0], w.base_ring() is Qp(5, 3)[['u']], (B*vector([u, 0]))[1][1]
            (3 + O(5^3) + (1 + O(5^3))*u, True, 3 + O(5^3))
        """
        return self._times_vector(v, True)

    def __mul__(self, o):
        if _is_matrix(o):
            a, m = self._common(o, "*")
            return a._product(m)
        if _is_vector(o):
            return self._times_vector(o)
        P, c = _scalar_parent(self._base, o)
        a = self._over(P)
        return a._new([[x * c for x in r] for r in a._rows])

    def __rmul__(self, o):
        if _is_matrix(o):
            a, m = self._common(o, "*")
            return m._product(a)
        if _is_vector(o):
            return self._times_vector(o, True)
        P, c = _scalar_parent(self._base, o)
        a = self._over(P)
        return a._new([[c * x for x in r] for r in a._rows])

    def __pow__(self, e):
        """An integer power (binary powering, within the work limit); a
        non-integral exponent is refused, as by Sage."""
        if isinstance(e, float) or not (isinstance(e, int) or type(e).__name__ == "Integer"
                                        or ((isinstance(e, _F) or type(e).__name__ == "Rational") and e.denominator == 1)):
            raise NotImplementedError("non-integral exponents not supported")
        e = int(e.numerator) if (isinstance(e, _F) or type(e).__name__ == "Rational") else _operator.index(e)
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        if e < 0:
            return self.inverse() ** -e
        n = self.nrows()
        if e.bit_length() > _PADIC_MATRIX_MAX_EXPONENT_BITS:
            raise NotImplementedError("an exponent of %d bits exceeds sagebrush's limit of %d for matrices over the p-adics" % (e.bit_length(), _PADIC_MATRIX_MAX_EXPONENT_BITS))
        _check_work(2 * e.bit_length() * n ** 3, "this power")
        r = self._scalar_matrix(self._base(1))
        b = self
        while e:
            if e & 1:
                r = r._product(b)
            e >>= 1
            if e:
                b = b._product(b)
        return r

    def __invert__(self):
        return self.inverse()

    def __truediv__(self, o):
        """Each entry over a number, in the field; by a matrix, times its inverse.

        EXAMPLES::

            sage: A = matrix(Zp(5, 2), [[1, 2], [3, 4]]); A/5, A/A == 1
            (
            [  5^-1 + O(5) 2*5^-1 + O(5)]
            [3*5^-1 + O(5) 4*5^-1 + O(5)], True
            )
        """
        if _is_matrix(o):
            return self * (o if isinstance(o, PadicMatrix) else self._common(o, "/")[1]).inverse()
        P, c = _scalar_parent(self._base, o)
        P = P if P._field else P.fraction_field()
        a, c = self._over(P), P(c)
        if c.is_zero():
            raise ZeroDivisionError("cannot divide by zero; if it is zero to its precision, cannot divide by something indistinguishable from zero")
        return a._new([[x / c for x in r] for r in a._rows])

    def __rtruediv__(self, o):
        return o * self.inverse()

    def __eq__(self, o):
        try:
            if _is_matrix(o):
                if o.dimensions() != self.dimensions():
                    return False
                a, m = self._common(o, "==")
            elif _is_vector(o):
                return False
            else:
                if not self.is_square():
                    # (Sage: the integer 0 only)
                    from _sage_ffmat import _integral_zero
                    return _integral_zero(o) and all(x == 0 for r in self._rows for x in r)
                a, m = self._with_scalar(_number_of(o))
        except TypeError as e:
            from _sage_ffmat import _shape
            if not _is_matrix(o) or isinstance(o, PadicMatrix) or _shape(o)[1] is o.base_ring():
                return False
            import _sage_entries
            return _sage_entries.equal_apart(self, o, NotImplementedError(str(e)))
        except NotImplementedError as e:
            # (another ring's matrix, or a scalar that isn't p-adic)
            if not _is_matrix(o) or _apart(self._base, o.base_ring()):
                return False
            import _sage_entries
            return _sage_entries.equal_apart(self, o, e)
        return m.dimensions() == a.dimensions() and all(x == y for r, t in zip(a._rows, m._rows) for x, y in zip(r, t))

    def __ne__(self, o):
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    # ---- invariants without division
    def trace(self):
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        s = self._base(0)
        for x in self.diagonal():
            s = s + x
        return s

    def det(self):
        """The determinant, by its expansion (n <= 3): no pivot is chosen.

        EXAMPLES::

            sage: matrix(Qp(5, 5), 3, 3, [2, 0, 1, 1, 5, 0, 0, 1, 25]).det()
            1 + 2*5^3 + O(5^5)
        """
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        n = self.nrows()
        a = self._rows
        if n == 0:
            return self._base(1)
        if n == 1:
            return a[0][0]
        if n == 2:
            return a[0][0] * a[1][1] - a[0][1] * a[1][0]
        if n == 3:
            return (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1])
                    - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
                    + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
        raise NotImplementedError("the determinant of a %d x %d matrix over %r is not available in sagebrush yet" % (n, n, self._base))

    determinant = det

    def charpoly(self, var="x"):
        """The characteristic polynomial (n <= 2).

        EXAMPLES::

            sage: matrix(Qp(5, 5), 2, 2, [1, 2, 3, 4]).charpoly()
            (1 + O(5^5))*x^2 + (4*5 + 4*5^2 + 4*5^3 + 4*5^4 + O(5^5))*x + 3 + 4*5 + 4*5^2 + 4*5^3 + 4*5^4 + O(5^5)
        """
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        n = self.nrows()
        if n > 2:
            raise NotImplementedError("the characteristic polynomial of a %d x %d matrix over %r is not available in sagebrush yet" % (n, n, self._base))
        import _sage_padic_ext
        from sage_all import PolynomialRing, QQ
        P = _sage_padic_ext.PolynomialRing_padic(self._base, PolynomialRing(QQ, var).variable_name())  # (a name, or its error)
        if n == 0:
            return P([self._base(1)])
        if n == 1:
            return P([-self._rows[0][0], self._base(1)])
        return P([self.det(), -self.trace(), self._base(1)])

    characteristic_polynomial = charpoly

    # ---- elimination: an entry that is zero only to its precision is neither
    # a pivot nor a zero, so an answer that depends on it is refused
    def _undecided(self, what):
        return NotImplementedError("%s over %r %s, but the precision of its entries doesn't decide it" % (what[0], self._base, what[1]))

    def _reduced(self, more=0, leftmost=False):
        """(rows, pivots, v): the rows over the field after Gauss and Jordan's
        elimination in the columns but the last more; row k has its 1 in
        column pivots[k], and v is the valuation of the pivots' product,
        a square matrix's determinant. A pivot is an entry of least valuation, among
        all, or in the first column that has one (leftmost)."""
        F = self._base if self._base._field else self._base.fraction_field()
        M, m, n = [[F(x) for x in r] for r in self._rows], self.nrows(), self._ncols - more
        _check_work(m * m * self._ncols, "this elimination")
        pivots, v = [], 0
        for k in range(min(m, n)):
            best = None
            for j in range(n):
                if j in pivots:
                    continue
                for i in range(k, m):
                    if not M[i][j].is_zero() and (best is None or M[i][j].valuation() < best[0]):
                        best = M[i][j].valuation(), i, j
                if leftmost and best is None and not all(_exact_zero(M[i][j]) for i in range(k, m)):
                    raise self._undecided(("the echelon form of this matrix", "has a first pivot in column %d or later" % j))
                if leftmost and best is not None:
                    break
            if best is None:
                break
            i, j = best[1:]
            M[k], M[i] = M[i], M[k]
            c, v = M[k][j], v + best[0]
            M[k] = [F(1) if l == j else x / c for l, x in enumerate(M[k])]
            for i in range(m):
                if i != k and not _exact_zero(c := M[i][j]):
                    M[i] = [F(0) if l == j else x - c * y for l, (x, y) in enumerate(zip(M[i], M[k]))]
            pivots.append(j)
        if len(pivots) < min(m, n) and not all(_exact_zero(M[i][j]) for i in range(len(pivots), m) for j in range(n)):
            raise self._undecided(("the rank of this matrix", "is at least %d" % len(pivots)))
        return M, pivots, v

    def rank(self):
        """The rank, where the precision of the entries decides it.

        EXAMPLES::

            sage: K = Qp(5, 6); matrix(K, [[1, 2], [3, 4]]).rank(), matrix(K, [[1, 2, 3], [2, 4, 7]]).rank(), matrix(K, 2, 3).rank()
            (2, 2, 0)
        """
        from sage_all import Integer
        return Integer(len(self._reduced()[1]))

    def nullity(self):
        return self.nrows() - self.rank()

    left_nullity = nullity

    def right_nullity(self):
        return self._ncols - self.rank()

    def pivots(self):
        """The pivot columns of the echelon form."""
        if self.nrows() >= self._ncols and len(self._reduced()[1]) == self._ncols:
            return tuple(range(self._ncols))
        return tuple(self._reduced(leftmost=True)[1])

    def is_singular(self):
        """Whether the determinant is 0, where the precision decides it."""
        if not self.is_square():
            raise ValueError("self must be a square matrix")
        return len(self._reduced()[1]) < self.nrows()

    def is_invertible(self):
        """Whether the matrix has an inverse over its ring: over Zp the
        determinant must be a unit, which the digits modulo p tell.

        EXAMPLES::

            sage: L = [[1, 2], [3, 1]]; matrix(Qp(5, 6), L).is_invertible(), matrix(Zp(5, 6), L).is_invertible()
            (True, False)
            sage: matrix(Qp(5, 6), [[0, 1], [0, 2]]).is_invertible()
            False
        """
        if not self.is_square():
            return False
        if not self._base._field and all(x.precision_absolute() >= 1 for r in self._rows for x in r):
            p = self._base._p
            return _rank_mod([[int(x.residue(1).lift()) for x in r] for r in self._rows], p) == self.nrows()
        pivots, v = self._reduced()[1:]
        return len(pivots) == self.nrows() and (self._base._field or v == 0)

    is_unit = is_invertible

    def inverse(self):
        """The inverse, over the field.

        EXAMPLES::

            sage: B = matrix(Zp(5, 3), [[1, 2], [3, 4]]).inverse(); B, B.base_ring()
            (
            [3 + 4*5 + 4*5^2 + O(5^3)                 1 + O(5^3)]
            [4 + 2*5 + 2*5^2 + O(5^3) 2 + 2*5 + 2*5^2 + O(5^3)], 5-adic Field with capped relative precision 3
            )
            sage: matrix(Qp(5, 3), [[0, 1], [0, 2]]).inverse()
            Traceback (most recent call last):
            ...
            ZeroDivisionError: input matrix must be nonsingular
        """
        if not self.is_square():
            raise ArithmeticError("self must be a square matrix")
        return self._solved([[self._base(int(i == j)) for j in range(self._ncols)] for i in range(self.nrows())], self._ncols, ZeroDivisionError("input matrix must be nonsingular"))

    def _solved(self, right, k, singular):
        """X with self X = right (k columns), self certainly invertible."""
        n = self.nrows()
        M, pivots, _ = PadicMatrix(self._base, [a + b for a, b in zip(self._rows, right)], n + k)._reduced(more=k)
        if len(pivots) < n:
            raise singular
        X = [None] * n
        for r, j in zip(M, pivots):
            X[j] = r[n:]
        return PadicMatrix(self._base if self._base._field else self._base.fraction_field(), X, k)

    def solve_right(self, B, check=True):
        """X with self X = B, for a matrix that is certainly invertible.

        EXAMPLES::

            sage: A = matrix(Qp(5, 3), [[1, 2], [3, 4]]); b = vector([1, 2]); x = A.solve_right(b); x, A*x == b
            ((O(5^3), 3 + 2*5 + 2*5^2 + O(5^3)), True)
        """
        if not (_is_matrix(B) or _is_vector(B)):
            raise TypeError("the second argument must be a vector or a matrix")
        one = _is_vector(B)
        if (len(B) if one else B.nrows()) != self.nrows():
            raise ValueError("number of rows of self must equal %s of right-hand side" % ("degree" if one else "number of rows"))
        P = _meet(self._base, B.base_ring(), "\\", self, B)
        refused = NotImplementedError("solving with a matrix over %r that isn't invertible is not available in sagebrush yet" % (self._base,))
        if not self.is_square():
            raise refused
        X = self._over(P)._solved([[P(x)] for x in B] if one else [[P(x) for x in r] for r in B._rows], 1 if one else B.ncols(), refused)
        return X._vector([r[0] for r in X._rows]) if one else X

    def solve_left(self, B, check=True):
        """X with X self = B, for a matrix that is certainly invertible."""
        if _is_vector(B):
            return self.transpose().solve_right(B)
        if not _is_matrix(B):
            raise TypeError("the second argument must be a vector or a matrix")
        return self.transpose().solve_right(B.transpose()).transpose()

    def right_kernel(self, basis=None):
        """The vectors v with self v = 0, where the precision decides the rank.

        EXAMPLES::

            sage: K = Qp(5, 3); matrix(K, [[1, 2], [3, 4]]).right_kernel()
            Vector space of degree 2 and dimension 0 over 5-adic Field with capped relative precision 3
            Basis matrix:
            []
            sage: matrix(K, [[1, 2]]).right_kernel().basis()
            [(1 + O(5^3), 2 + 2*5 + 2*5^2 + O(5^3))]
        """
        if basis not in (None, "echelon"):
            raise NotImplementedError("right_kernel(basis=%r) over %r is not available in sagebrush yet" % (basis, self._base))
        F, n = self._base, self._ncols
        self._over_field("kernel")
        M, pivots, _ = self._reduced(leftmost=self.nrows() < n)
        rows = []
        for j in (j for j in range(n) if j not in pivots):
            v = [F(int(l == j)) for l in range(n)]
            for r, l in zip(M, pivots):
                v[l] = -r[j]
            rows.append(v)
        N = PadicMatrix(F, rows, n)
        return EntrySpace(F, n, N._reduced(leftmost=True)[0] if rows else [])

    def _over_field(self, what):
        if not self._base._field:
            raise NotImplementedError("the %s of a matrix over %r is not available in sagebrush yet; change_ring(%r) gives one over the field" % (what, self._base, self._base.fraction_field()))

    def echelon_form(self):
        """The reduced echelon form over Qp, where the precision decides its pivots.

        EXAMPLES::

            sage: matrix(Qp(5, 2), [[1, 2], [3, 4]]).echelon_form()
            [1 + O(5^2)          0]
            [         0 1 + O(5^2)]
        """
        self._over_field("echelon form")
        M, pivots, _ = self._reduced()
        if len(pivots) < self._ncols:
            M = self._reduced(leftmost=True)[0]
        else:
            M = [M[pivots.index(j)] for j in range(self._ncols)] + M[len(pivots):]
        return self._new(M)

    rref = echelon_form

    def row_space(self):
        self._over_field("row space")
        return EntrySpace(self._base, self._ncols, self.echelon_form()._rows[:int(self.rank())])

    image = row_space

    def column_space(self):
        return self.transpose().row_space()

    def left_kernel(self, basis=None):
        return self.transpose().right_kernel(basis)

    kernel = left_kernel

    def minpoly(self, var="x"):
        """The minimal polynomial: the characteristic one where the precision
        tells that it has no double root (n <= 2).

        EXAMPLES::

            sage: A = matrix(Qp(5, 2), [[1, 2], [3, 4]]); A.minpoly() == A.charpoly()
            True
        """
        n = self.nrows()
        f = self.charpoly(var)
        if n < 2:
            return f
        t, d = self.trace(), self.det()
        if (t * t - 4 * d).is_zero():
            raise self._undecided(("the minimal polynomial of this matrix", "divides (x - %s)^2 to that precision" % (t / 2 if self._base._p != 2 else "a")))
        return f

    minimal_polynomial = minpoly

    def norm(self, p=2):
        """The p-norm for p = 1, Infinity or 'frob', from the p-adic absolute values of the entries, in RDF.

        EXAMPLES::

            sage: A = matrix(Qp(5), [[3, 1/5]]); A.norm(1), A.norm(Infinity)
            (5.0, 6.0)
            sage: A.norm()
            Traceback (most recent call last):
            ...
            TypeError: a p-adic number is not a real or complex number
        """
        from _sage_rdf import _matrix_norm
        if p == 2 and self._rows and self._ncols:
            raise TypeError("a p-adic number is not a real or complex number")
        return _matrix_norm(self, p)

    def __getattr__(self, name):
        from _sage_matrix import Matrix
        if not name.startswith("_") and callable(getattr(Matrix, name, None)):
            # (what a matrix over QQ has, in clear words)
            base = object.__getattribute__(self, "_base")
            def unavailable(*args, **kwds):
                raise NotImplementedError("%s of a matrix over %r is not available in sagebrush yet" % (name, base))
            return unavailable
        raise AttributeError("'PadicMatrix' object has no attribute '%s'" % name)


class EntrySpace:
    """The space of vectors over Qp, or over another field whose matrices
    hold their entries (Laurent series, intervals, QQ[z]/(f)): a kernel or a
    row space.  Two are equal when they have the same reduced echelon basis.

    EXAMPLES::

        sage: V = matrix(Qp(5, 2), [[1, 0, 0]]).right_kernel(); V
        Vector space of degree 3 and dimension 2 over 5-adic Field with capped relative precision 2
        Basis matrix:
        [         0 1 + O(5^2)          0]
        [         0          0 1 + O(5^2)]
        sage: V.dimension(), V.degree(), V.basis_matrix().rank(), V.basis()[0] in V, vector([1, 0, 0]) in V
        (2, 3, 2, True, False)
        sage: A = matrix(LaurentSeriesRing(QQ, 't'), [[1, 2]]); V = A.right_kernel(basis='pivot')
        sage: V == A.right_kernel(), V != A.right_kernel(), V.basis()[0] in V, vector([2, 1]) in V
        (True, False, True, False)
    """

    def __init__(self, base, degree, rows):
        self._base, self._degree, self._rows, self._echelon = base, degree, rows, None

    def _reduced(self):
        """The matrix whose rows are the reduced echelon basis (that of a
        space over Qp is its basis)."""
        if self._echelon is None:
            B = self.basis_matrix()
            self._echelon = B if _is_padic_ring(self._base) or not self._rows else B.rref()
        return self._echelon

    def __repr__(self):
        return "Vector space of degree %d and dimension %d over %r\nBasis matrix:\n%r" % (self._degree, len(self._rows), self._base, self.basis_matrix())

    def basis_matrix(self):
        if _is_padic_ring(self._base):
            return PadicMatrix(self._base, self._rows, self._degree)
        import _sage_entries
        return _sage_entries.over_held(self._base, self._rows, self._degree)

    matrix = basis_matrix

    def basis(self):
        from _sage_ffmat import _Basis
        return _Basis(self.basis_matrix().rows(), self)

    gens = basis

    def base_ring(self):
        return self._base

    def degree(self):
        from sage_all import Integer
        return Integer(self._degree)

    def dimension(self):
        from sage_all import Integer
        return Integer(len(self._rows))

    rank = dimension

    def __contains__(self, v):
        """Whether v, converted into the space's ring, equals v and is a
        combination of the basis (over intervals: certainly, as their ==).

        TESTS::

            sage: V = matrix(RIF, [[1, 2]]).right_kernel(); vector([2, -1]) in V, vector([2, 1]) in V, vector(GF(5), [0, 0]) in V, 0 in V
            (True, False, False, True)

        A vector of the basis is in its space, though 1/3 is only an interval. One of numbers isn't certainly in it, nor
        in Sage; one of intervals that may be is refused::

            sage: V = matrix(QQ, [[3, 1]]).change_ring(RIF).right_kernel(); b = V.basis()[0]; b in V, 2*b in V, vector(RIF, [0, 1]) in V
            (True, True, False)
            sage: V == matrix(QQ, [[3, 1]]).change_ring(RIF).right_kernel(), vector(QQ, [0, 0]) in V
            (True, True)
            sage: vector([1, -3]) in V
            False
            sage: b/7 in V
            Traceback (most recent call last):
            ...
            NotImplementedError: whether the vector is in the space can't be decided from the intervals
        """
        if isinstance(v, int):
            return v == 0
        if not _is_vector(v) or len(v) != self._degree:
            return False
        from sage_all import AA, QQ, RDF
        import _sage_entries
        import _sage_matrix_sr
        F, R, field = self._base, v.base_ring(), True
        numbers, padic, unknown = _sage_entries._number_sort(R), _is_padic_ring(F), False
        if type(F).__name__ == "QuotientRing_" and numbers not in (None, "ZZ", "QQ") and not (numbers == "mod" and R.characteristic() == R.cardinality()):
            # (over the larger field R the classes by F's modulus are a field, or they aren't and no space has both)
            unknown = (numbers == "padic" or R is RDF) and not F.characteristic()
            field = unknown or numbers == "nf" and R["x"]([R(c) for c in F.modulus().list()]).is_irreducible()
        elif padic or type(F).__name__ == "RealIntervalField_":
            built = _sage_entries._built(R)
            if padic and numbers is None and not R.is_field():
                unknown = field = built is not None and built[0] == "poly" and len(built[2]) == 1
            elif not padic:
                unknown = R is AA or numbers is None and not R.is_field()

        def entry(x):
            try:
                return F(x)
            except (TypeError, ValueError, ArithmeticError, AttributeError):
                if numbers is None and type(x).__name__ == "Series" and not padic and R(x[0]) == x:
                    return F(x[0])  # (a constant)
                if numbers in (None, "nf") and type(F).__name__ != "SeriesRing_":
                    return F(QQ(x))
                if numbers is not None and x == 0:
                    return F(0)
                raise
        try:
            w = self.basis_matrix()._vector([entry(x) for x in v])
        except (TypeError, ValueError, ArithmeticError, AttributeError):
            return False
        own = type(F).__name__ == "RealIntervalField_" and F == R  # (an interval doesn't equal itself)
        if not field or not unknown and not own and not w == v:  # (vector(GF(5), [0, 0]) isn't in one over QQ[z]/(f), as in Sage)
            return False
        if len(self._rows) < self._degree:
            u, s = w, self.basis_matrix()._vector([F(0)] * self._degree)
            for r in self._reduced()._rows:
                r = self.basis_matrix()._vector(r)
                c = w[next(j for j, x in enumerate(r) if not x == 0)]
                w, s = w - r * c, s + r * c
            if own and any(_same_ends([u], [b]) for b in (s, *self._rows)):
                return True
            if not all(bool(x == 0) for x in w):
                if own and not all(x._lo == x._hi for x in u) and all(0 in x for x in w):
                    raise NotImplementedError("whether the vector is in the space can't be decided from the intervals")
                return False
        if unknown:
            raise NotImplementedError("whether a vector over %r is in a space over %r isn't known in sagebrush yet" % (R, F))
        return True

    def __eq__(self, o):
        if not isinstance(o, EntrySpace) or (self._base, self._degree, len(self._rows)) != (o._base, o._degree, len(o._rows)):
            return False
        A, B = self._reduced(), o._reduced()
        return A == B or type(self._base).__name__ == "RealIntervalField_" and _same_ends(A._rows, B._rows)

    __hash__ = None


def _same_ends(A, B):
    """Whether two lists of rows of intervals are the same intervals."""
    return all(x._lo == y._lo and x._hi == y._hi for r, s in zip(A, B) for x, y in zip(r, s))


def _is_matrix(o):
    from _sage_matrix import Matrix
    return isinstance(o, (PadicMatrix, Matrix)) or getattr(o, "_is_ffmatrix", False)


def _is_vector(o):
    from _sage_matrix import Vector
    return isinstance(o, Vector) or type(o).__name__ == "FFVector"


def _exact_zero(x):
    """Whether x is 0, not only O(p^n)."""
    from sage_all import Infinity
    return x.is_zero() and x.precision_absolute() == Infinity


def _rank_mod(rows, p):
    k = 0
    for j in range(len(rows)):
        i = next((i for i in range(k, len(rows)) if rows[i][j] % p), None)
        if i is None:
            continue
        rows[k], rows[i] = rows[i], rows[k]
        c = pow(rows[k][j], -1, p)
        for i in range(k + 1, len(rows)):
            f = rows[i][j] * c % p
            if f:
                rows[i] = [(x - f * y) % p for x, y in zip(rows[i], rows[k])]
        k += 1
    return k


def _number_of(x):
    """A constant polynomial, series or class as the number it is; anything
    else as it is.

    TESTS::

        sage: B = matrix(Qp(5, 6), 1, 1, [2]); R = QQ['x']; U = QQ[['t']]
        sage: B == R(2), B == U(2), B == R.fraction_field()(2), B == R.gen(), B == U.gen(), B == GF(5)[['t']](2)
        (True, True, True, False, False, False)
    """
    from _sage_matrix import _kind_of
    from _sage_matrix_sr import _constant
    if type(x).__name__ == "FractionFieldElement":
        return _number_of(x._num) / _number_of(x._den) if x._num.degree() <= 0 and x._den.degree() == 0 else x
    if type(x).__name__ in ("Polynomial", "MPolynomial"):
        return x.constant_coefficient() if x.degree() <= 0 else x
    if _kind_of(x) == 2 and type(x).__name__ in ("Series", "QuotientElement", "QuotientRingElement"):
        c = _constant(x)
        return c if x == c else x
    return x


def _apart(P, R):
    """Whether no ring takes elements of P, p-adic, and of R: real numbers,
    or a ring of another characteristic (Zp maps into those of p^k).

    TESTS::

        sage: A = matrix(QQ, [[1, 2], [3, 4]]); B = A.change_ring(Qp(5, 6))
        sage: [B == A.change_ring(R) for R in (GF(5), GF(5)[['t']], GF(7), QQ)], A.change_ring(GF(5)) == B
        ([False, False, False, True], False)
        sage: matrix(Zp(5), 1, 1, [1]) == matrix(GF(7), 1, 1, [1])
        False
    """
    from _sage_ffmat import _characteristic, _num_kind
    from sage_all import AA, QQbar
    if _num_kind(R) is not None or R is AA or R is QQbar or type(R).__name__ == "RealIntervalField_":
        return True
    n = _characteristic(R)
    while not P._field and n % P._p == 0 and n:
        n //= P._p
    return n > 1 or P._field and _characteristic(R) > 0


def _meet(P, R, op, a, b):
    """The ring where a matrix over P, p-adic, meets a matrix or vector over R."""
    from sage_all import QQ, SR, ZZ
    if _is_padic_ring(R):
        if R._p == P._p:
            return _pushout(P, R)
    elif R is ZZ:
        return P
    elif R is QQ:
        return P if P._field else P.fraction_field()
    elif R is not SR and not _apart(P, R):
        raise NotImplementedError("%s with a matrix over %r and one over %r is not available in sagebrush yet" % (op, P, R))
    raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, a.parent(), b.parent()))


def vector_times(v, M):
    """v M for a vector v over a p-adic ring and a matrix M that isn't p-adic."""
    P = _meet(v.base_ring(), M.base_ring(), "*", v, M)
    return PadicMatrix(P, M._rows, M.ncols())._times_vector(v, True)


def beside(a, o, op, left):
    """a op o, or o op a (left), for a matrix or vector a that isn't p-adic
    and a p-adic number, vector or matrix o: a comes into the p-adic ring.
    None where that is not for this module to say.

    TESTS::

        sage: K = Qp(5, 3); M = matrix([[1, 2], [3, 4]]); (M + K(2))[0, 0], (K(2) - M)[0, 0], (M/K(5)).base_ring() is K
        (3 + O(5^3), 1 + O(5^3), True)
        sage: (matrix(QQ, [[1, 1/5]])*Zp(5, 3)(2)).base_ring(), (vector([1, 2])*K(0, 2)).list()
        (5-adic Field with capped relative precision 3, [O(5^2), O(5^2)])
    """
    from _sage_matrix import Matrix, vector
    from sage_all import QQ, ZZ
    R = a.base_ring()
    if isinstance(o, PadicMatrix):
        f = {"+": o.__radd__, "-": o.__rsub__, "*": o.__rmul__, "/": o.__rtruediv__}.get(op) if not left else None
        if f is not None and (isinstance(a, Matrix) or op in "*/"):
            return f(a)
        if op == "solve":
            P = _meet(o._base, R, "\\", o, a)
            return PadicMatrix(P, a._rows, a.ncols()).solve_right(o)
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (op, a.parent(), o.parent()))
    if R is not ZZ and R is not QQ:
        return None
    number = isinstance(o, pAdicCappedRelativeElement)
    P = o._parent if number else o.base_ring()
    P = _meet(P, R, op, a, o)
    if number and op not in "+-*/" or not number and not isinstance(a, Matrix):
        return None
    a = PadicMatrix(P, a._rows, a.ncols()) if isinstance(a, Matrix) else vector(P, list(a))
    if op == "solve":
        return a.solve_right(o)
    x, y = (o, a) if left else (a, o)
    return x + y if op == "+" else x - y if op == "-" else x * y if op == "*" else x / y


class PadicMatrixSpace:
    """The m x n matrices over Zp or Qp.

    EXAMPLES::

        sage: M = MatrixSpace(Zp(5, 4), 2); M
        Full MatrixSpace of 2 by 2 dense matrices over 5-adic Ring with capped relative precision 4
        sage: M([1, 5, 25, 7])
        [    1 + O(5^4)     5 + O(5^5)]
        [  5^2 + O(5^6) 2 + 5 + O(5^4)]
        sage: M({(1, 0): 5, (0, 1): 3, (0, -1): 0}).list()
        [0, 0, 5 + O(5^5), 0]
    """

    _sparse = False  # (sparse=True changes only how a dict is read)

    def __init__(self, base, nrows, ncols):
        self._base = base
        self._nrows, self._ncols = _matrix_dim(nrows, "rows"), _matrix_dim(ncols, "columns")
        _check_entries(self._nrows, self._ncols)

    def __repr__(self):
        return "Full MatrixSpace of %d by %d dense matrices over %r" % (self._nrows, self._ncols, self._base)

    def __eq__(self, o):
        return isinstance(o, PadicMatrixSpace) and (o._base, o._nrows, o._ncols) == (self._base, self._nrows, self._ncols)

    def __ne__(self, o):
        return not self == o

    def __hash__(self):
        return hash((repr(self._base), self._nrows, self._ncols))

    def base_ring(self):
        return self._base

    def nrows(self):
        return self._nrows

    def ncols(self):
        return self._ncols

    def dims(self):
        return (self._nrows, self._ncols)

    def zero(self):
        return padic_matrix(self._base, self._nrows, self._ncols, 0)

    def identity_matrix(self):
        if self._nrows != self._ncols:
            raise TypeError("identity matrix must be square")
        return padic_matrix(self._base, self._nrows, self._ncols, 1)

    def __contains__(self, x):
        """Whether x is a matrix of this shape with entries in the base, or a
        number of the base for a square shape (0 for any).

        EXAMPLES::

            sage: M = MatrixSpace(Zp(5, 3), 1, 2); A = matrix(Qp(5, 3), 1, 2, [1, 5])
            sage: A in M, matrix(QQ, 1, 2, [1/5, 0]) in M, matrix(ZZ, 2, 2) in M, 0 in M, 1 in M
            (True, False, False, True, False)
            sage: matrix(Qp(3), 0, 2) in MatrixSpace(Qp(5), 0, 2)
            False
        """
        if isinstance(x, PadicMatrix) and x.base_ring().prime() != self._base.prime():
            return False  # (an empty one too)
        if isinstance(x, PadicMatrix) or type(x).__name__ == "Matrix" and (x.base_ring() is _sa().ZZ or x.base_ring() is _sa().QQ):
            return (x.nrows(), x.ncols()) == self.dims() and all(c in self._base for c in x.list())
        if x is None or isinstance(x, (str, bytes, list, tuple, dict)) or hasattr(x, "nrows") or getattr(type(x), "_is_vector", False):
            return False
        if self._nrows != self._ncols:
            return isinstance(x, int) and not x
        return x in self._base

    def __call__(self, entries=0):
        if isinstance(entries, PadicMatrix):
            if entries.dimensions() != (self._nrows, self._ncols):
                raise TypeError("the matrix has the wrong dimensions")
            return PadicMatrix(self._base, entries._rows, self._ncols)
        if isinstance(entries, dict):
            # (the entries by position; its keys were read as the entries)
            return _sa().matrix(self._base, self._nrows, self._ncols, entries, sparse=self._sparse)
        return padic_matrix(self._base, self._nrows, self._ncols, entries)


def padic_matrix(base, *args):
    """matrix(K, rows), matrix(K, m, n, entries or scalar), matrix(K, n, entries)
    for K = Zp(p) or Qp(p) (lib/_sage_matrix.py dispatches here).  Inputs
    are read boundedly (at most m n + 1 entries when the shape is given);
    entries are converted into K (integers, rationals, p-adic numbers of
    the same prime, as Sage converts them)."""
    from _sage_matrix import _bounded_list, _bounded_rows, _int_dims
    # (an integral Rational dimension became the scalar entry: CORR-87F-1)
    args = list(_int_dims(args))
    _int = lambda v: isinstance(v, int) or type(v).__name__ == "Integer"
    lim = _PADIC_MATRIX_MAX_ENTRIES
    if not args:
        return PadicMatrix(base, [], 0)
    if len(args) == 1 and not _int(args[0]) and not isinstance(args[0], float):
        rows = args[0]
        if isinstance(rows, PadicMatrix):
            return PadicMatrix(base, rows._rows, rows.ncols())
        if type(rows).__name__ in ("Matrix", "FFMatrix") and not rows.nrows():
            return PadicMatrix(base, [], rows.ncols())  # (no row tells the columns)
        rows = _bounded_rows(rows, lim)
        return PadicMatrix(base, rows, len(rows[0]) if rows else 0)
    m = _matrix_dim(args[0], "rows")
    if len(args) == 1:
        n, ent = m, 0
    elif _int(args[1]) or isinstance(args[1], float):
        n = _matrix_dim(args[1], "columns")
        ent = args[2] if len(args) > 2 else 0
    else:
        n, ent = None, args[1]
    if n is not None:
        _check_entries(m, n)
    # (a ring element is a scalar even when it has __iter__ or __getitem__: a polynomial, as in Sage)
    if isinstance(ent, (list, tuple, range)) or not getattr(ent, "_sb_ring_element", False) and (
            (hasattr(ent, "__iter__") and not isinstance(ent, (str, pAdicCappedRelativeElement)))
            or (hasattr(ent, "__getitem__") and not isinstance(ent, (str, pAdicCappedRelativeElement)))):
        e = _bounded_list(ent, max(m * n, m) if n is not None else lim)
        if e and isinstance(e[0], (list, tuple)):
            rows = _bounded_rows(e, max(m * n, m) if n is not None else lim)
            if len(rows) != m:
                raise ValueError("entries do not fill a matrix with %d rows" % m)
            return PadicMatrix(base, rows, n if n is not None else (len(rows[0]) if rows else 0))
        if n is None:
            if m == 0 or len(e) % m:
                raise ValueError("entries do not fill a matrix with %d rows" % m)
            n = len(e) // m
            _check_entries(m, n)  # (matrix(K, 10^9, []): 10^9 empty rows)
        if len(e) != m * n:
            raise ValueError("entries has the wrong length")
        return PadicMatrix(base, [e[i * n:(i + 1) * n] for i in range(m)], n)
    if n is None:
        n = m
    c = base(ent)
    if not c.is_zero() and m != n:
        raise TypeError("nonzero scalar matrix must be square")
    zero = base(0)
    return PadicMatrix(base, [[c if i == j else zero for j in range(n)] for i in range(m)], n)
