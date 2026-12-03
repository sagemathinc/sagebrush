"""Univariate polynomials over ZZ and QQ, as in Sage: PolynomialRing(ZZ, 'x'),
ZZ['x'], R.<x> = QQ[]; arithmetic, evaluation, gcd, resultants, roots and
factorization (sagebrush.poly: the Rust engine's Zassenhaus factoring),
printed as Sage prints them.  Dense, coefficients constant term first."""

from fractions import Fraction as _F
import re as _re
import sys as _sys


def _sa():
    import sage_all
    return sage_all


def _norm(c):
    """A coefficient as an int when integral, else a Sage Rational."""
    if isinstance(c, int):
        return int(c)
    f = _F(c)
    if f.denominator == 1:
        return _sa().Integer(f.numerator)
    return _sa().Rational._from_coprime_ints(f.numerator, f.denominator)


# (a class's own MRO, read through type's slot: no attribute hook of an
# untrusted class or metaclass runs)
_type_mro = type.__dict__["__mro__"].__get__


def _int_value(x):
    """x's value when its class is int or derives from it (bool, Sage's
    integers, Sagebrush's bundled numpy integers, IntEnum), found by
    identity along the class's MRO and read through int's own __index__;
    else None.  No hook of x's class or metaclass runs.  (CPython NumPy's
    integers, numpy.int64 and the like, don't derive from int: refused.)"""
    for k in _type_mro(type(x)):
        if k is int:
            return int.__index__(x)
    return None


# (the real number classes a numeric symbolic exponent's value may have,
# float-based, by module and name: an integral one counts, as Sage)
_REAL_FLOATS = (("_sage_lang", ("RealNumber", "_RealLiteral")), ("_sage_rdf", ("RealDoubleElement",)))


def _is_polynomial(x):
    """Whether x's class is Polynomial itself, by identity (type(x):
    isinstance would read the instance's own __class__, a hook of an
    untrusted value).  A subclass is declined, as any other unclassified
    operand: its fields would be read through its own attribute hooks."""
    return type(x) is Polynomial


def _from_tokens(ring, r):
    """The polynomial of ring whose coefficients are an engine reply's tokens
    (hex, `[-]num[/den]` in lowest terms, constant first, trailing zeros
    dropped): each coefficient made once, an int or a Rational (the decoding
    pass; no arithmetic)."""
    p = Polynomial.__new__(Polynomial)
    p._ring = ring
    if not r:
        p._c = []
        return p
    rat = _sa().Rational._from_coprime_ints
    c = []
    for tok in r.split(","):
        n, _, d = tok.partition("/")
        c.append(rat(int(n, 16), int(d, 16)) if d else int(n, 16))
    p._c = c
    return p


def _qq_coeff(a):
    """a as an element of QQ when it is an integer: an integral coefficient
    of a QQ polynomial is stored as an int (_norm), but Sage hands it out
    with parent QQ."""
    # (Rational's own constructor: QQ(a) parses its argument, 15 times slower)
    return _sa().Rational._from_coprime_ints(a, 1) if isinstance(a, int) and not isinstance(a, bool) else a


def _poly_repr(coeffs, name):
    # Sage's Polynomial._repr for atomic coefficients (_sage_modular has the general one)
    from _sage_modular import _poly_repr as r
    return r(coeffs, name)


# Greek letters with a LaTeX command (Sage leaves Alpha, omicron, varpi, ...
# alone), and two symbols
_LATEX_LETTERS = frozenset(
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon "
    "phi chi psi omega varphi Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega ast star".split())


def _latex_variable_name(x, is_fname=False):
    """A variable name in LaTeX, by Sage's documented rules
    (sage.misc.latex.latex_variable_name; its output served as the oracle):
    a single letter stays; a Greek letter gets its command; any other
    longer name is \\mathit{...} ({\\rm ...} for a function name); an
    underscore starts a subscript, recursively, and otherwise trailing
    digits are the subscript.

    EXAMPLES::

        sage: from _sage_poly import _latex_variable_name as L  # sagebrush only
        sage: [L(n) for n in ['a12', 'alpha', 'theta_1', 'x_y_z', 'abc', 'Omega84', 'Alpha']]  # sagebrush only
        ['a_{12}', '\\alpha', '\\theta_{1}', 'x_{y_{z}}', '\\mathit{abc}', '\\Omega_{84}', '\\mathit{Alpha}']
    """
    def atom(t):
        if t in _LATEX_LETTERS:
            return "\\" + t
        if len(t) <= 1:
            return t
        return ("{\\rm %s}" if is_fname else "\\mathit{%s}") % t

    x = str(x)
    if "_" in x:
        head, tail = x.split("_", 1)
        h = atom(head)
        return h if not tail else "%s_{%s}" % (h, _latex_variable_name(tail, is_fname))
    i = len(x)
    while i > 0 and x[i - 1].isdigit():
        i -= 1
    if i == 0 or i == len(x):
        return x if i == 0 else atom(x)
    return "%s_{%s}" % (atom(x[:i]), x[i:])


class _Ring:
    """ZZ and QQ, which also make polynomial rings: ZZ['x']."""

    def __init__(self, name, field):
        self._name = name
        self._field = field

    def __repr__(self):
        return self._name

    def __call__(self, x=0, *base):
        """Convert x into the ring (ZZ(x, base) as Integer(x, base)).

        EXAMPLES::

            sage: ZZ(7), QQ(3/6), QQ('2/3'), ZZ(4/2)
            (7, 1/2, 2/3, 2)
        """
        if isinstance(x, Polynomial):
            if x.degree() > 0:
                raise TypeError("not a constant polynomial")
            x = x[0]
        if self._field:
            return _sa()._QQ(x, *base)
        if _sa()._real_kind(x) is None and hasattr(x, "_integer_") and not isinstance(x, (int, _F, str)):
            return x._integer_()
        # (Sage's conversion: integral reals, whole rationals, strings with a
        # prefix or in a base, None as 0; TypeError otherwise)
        return _sa().Integer(x, *base)

    def __getitem__(self, names):
        """QQ['x'] (a polynomial ring), QQ[['x']] (power series), and QQ[a]
        for an algebraic number a: the number field it generates, as in Sage.

        EXAMPLES::

            sage: QQ[sqrt(2)]
            Number Field in sqrt2 with defining polynomial x^2 - 2 with sqrt2 = 1.414213562373095?
            sage: L.<a> = QQ[sqrt(2 - sqrt(3))]; L, a^4 - 4*a^2 + 1
            (Number Field in a with defining polynomial x^4 - 4*x^2 + 1 with a = 0.5176380902050415?, 0)
            sage: QQ[pi]
            Univariate Polynomial Ring in pi over Rational Field
        """
        if isinstance(names, list):
            # QQ[['x']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        K = _algebraic_extension(self, names)
        if K is not None:
            return K
        return PolynomialRing(self, names)

    def _latex_(self):
        return "\\Bold{Q}" if self._field else "\\Bold{Z}"

    def __iter__(self):
        """The elements, in Sage's order: ZZ as 0, 1, -1, 2, -2, ...; QQ by
        height max(|p|, q), and within height h, a/h then h/a for each a < h
        prime to h, each followed by its negative.  (Without this, Python
        iterated ZZ through __getitem__: ZZ[0], ZZ[1], ... polynomial rings.)

        EXAMPLES::

            sage: W = iter(ZZ); [next(W) for _ in range(5)]
            [0, 1, -1, 2, -2]
            sage: Q = iter(QQ); [next(Q) for _ in range(11)]
            [0, 1, -1, 1/2, -1/2, 2, -2, 1/3, -1/3, 3, -3]
        """
        import math
        yield _sa().Integer(0) if not self._field else _sa().Rational(0)
        h = 1
        while True:
            if not self._field:
                yield _sa().Integer(h)
                yield _sa().Integer(-h)
            else:
                for a in range(1, h + 1):
                    if math.gcd(a, h) != 1 or (a == h and h > 1):
                        continue
                    for r in ((_F(a, h), _F(h, a)) if a < h else (_F(1),)):
                        yield _sa().Rational(r)
                        yield _sa().Rational(-r)
            h += 1

    def __contains__(self, x):
        try:
            return self._field and _F(x) is not None or (not self._field and _F(x).denominator == 1)
        except Exception:
            return False

    def is_field(self):
        """Whether the ring is a field.

        EXAMPLES::

            sage: ZZ.is_field(), QQ.is_field()
            (False, True)
        """
        return self._field

    def fraction_field(self):
        """The fraction field.

        EXAMPLES::

            sage: ZZ.fraction_field()
            Rational Field
        """
        return QQ

    def characteristic(self):
        """The characteristic.

        EXAMPLES::

            sage: ZZ.characteristic(), QQ.characteristic()
            (0, 0)
        """
        return 0

    def __pow__(self, n):
        """QQ^n: the vector space of dimension n.

        EXAMPLES::

            sage: QQ^3
            Vector space of dimension 3 over Rational Field
        """
        return _sa().VectorSpace(self, n)

    def random_element(self, x=None, y=None, distribution=None):
        """A random element: ZZ.random_element(n) is uniform in [0, n),
        ZZ.random_element(a, b) uniform in [a, b); QQ.random_element(): a
        quotient of small random integers.

        EXAMPLES::

            sage: 0 <= ZZ.random_element(10) < 10
            True
            sage: -5 <= ZZ.random_element(-5, 5) < 5
            True
        """
        import random as _r
        if self._field:
            n = x if x is not None else 2
            num = _r.randint(-int(n), int(n))
            den = _r.randint(1, int(n))
            return _sa()._QQ(num, den)
        if x is None:
            # Sage's default: most often small, |n| with probability ~ 1/|n|
            k = _r.choice([-2, -1, 0, 1, 2]) if _r.random() < 0.5 else int(_r.expovariate(0.1)) * _r.choice([-1, 1])
            return _sa().Integer(k)
        if y is None:
            x, y = 0, x
        return _sa().Integer(_r.randrange(int(x), int(y)))


class IntegerRing_class(_Ring):
    """The ring of integers, ZZ: exact integers of any size.

    ZZ(x) makes an integer from an int, a string, or an integral rational
    or real number (ZZ(2.5) is a TypeError); ZZ['t'] (or R.<t> = ZZ[]) is
    the polynomial ring over the integers.  Dividing two integers gives a
    rational number, in QQ.

    EXAMPLES::

        sage: ZZ
        Integer Ring
        sage: ZZ(7) + ZZ('5'), ZZ(4/2), ZZ(10) / ZZ(4)
        (12, 2, 5/2)
        sage: 5 in ZZ, 1/2 in ZZ, ZZ.is_field(), ZZ.characteristic()
        (True, False, False, 0)
        sage: R.<t> = ZZ[]; (t + 1)^2
        t^2 + 2*t + 1
        sage: ZZ(2)^100
        1267650600228229401496703205376
        sage: ZZ(4.0)
        4
    """

    def __reduce__(self):
        # (one ZZ: a pickle or a copy of it is ZZ itself, as in Sage)
        return "ZZ"


ZZ = IntegerRing_class("Integer Ring", False)
# The largest degree QQ[a] builds: the number field and every qqbar step on
# the way (daybreak2's HARD-EC1-1; degree 16 takes 0.2 s, 32 took 8 s).
_QQ_ALGEBRAIC_MAX_DEGREE = 16


def _degree_bound(e):
    """An upper bound for the degree of a constant symbolic expression over
    QQ, from its tree (a product of the operands' bounds; a power with
    exponent p/q multiplies by q; I is 2), or None when a node is not of
    those kinds (QQbar decides then, under its own cap)."""
    from fractions import Fraction
    import _sage_expr
    stack, total = [e], 1
    while stack:
        x = stack.pop()
        try:
            r = Fraction(QQ(x))
            continue
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            pass
        s = str(x)
        if s == "I":
            total *= 2
            continue
        op = x.operator()
        if op is None:
            return None
        import operator as o
        args = x.operands()
        if op is o.pow and len(args) == 2:
            try:
                q = Fraction(QQ(args[1]))
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                return None
            total *= q.denominator
            stack.append(args[0])
        elif op in (o.add, o.mul):
            stack.extend(args)
        else:
            return None
        if total > 1 << 20:
            break
    return total


def _algebraic_extension(R, gens):
    """R[a] for a constant symbolic algebraic number a: for R = QQ the
    number field of a's minimal polynomial, embedded at a (the generator is
    named after a, as Sage does: sqrt(2) gives sqrt2, I gives I, anything else
    a). None when gens are names or symbols (a polynomial ring); a
    transcendental constant (pi) is also a polynomial ring, as in Sage. (A
    polynomial ring "in sqrt(2)" made sqrt(2)^2 a polynomial: the sagebook,
    p. 211.)"""
    import _sage_expr
    import _sage_qqbar
    if isinstance(gens, int) and not isinstance(gens, bool):
        # QQ[2] and QQ[sqrt(4)] (an Integer): a number is not a name, as Sage
        raise ValueError("variable name %r does not start with a letter" % str(gens))
    gs = gens if isinstance(gens, tuple) else (gens,)
    cs = [g for g in gs if (isinstance(g, _sage_expr.Expression) and not g.variables())
          or isinstance(g, (_F, _sage_qqbar.AlgebraicNumber))]
    if not cs:
        return None
    bound = _degree_bound(cs[0]) if isinstance(cs[0], _sage_expr.Expression) else None
    if bound is not None and bound > _QQ_ALGEBRAIC_MAX_DEGREE:
        raise NotImplementedError("QQ[%s]: a number field of degree up to %d (more than %d) is not available in sagebrush yet" % (cs[0], bound, _QQ_ALGEBRAIC_MAX_DEGREE))
    old_cap = _sage_qqbar._degree_cap
    _sage_qqbar._degree_cap = _QQ_ALGEBRAIC_MAX_DEGREE
    try:
        a = _sage_qqbar.QQbar(cs[0])
    except NotImplementedError as e:
        if "more than %d" % _QQ_ALGEBRAIC_MAX_DEGREE in str(e):
            raise NotImplementedError("QQ[%s]: %s" % (cs[0], e)) from None
        a = None
    except (TypeError, ValueError, ArithmeticError):
        a = None
    finally:
        _sage_qqbar._degree_cap = old_cap
    if a is None:
        if str(cs[0]).isidentifier():
            return None  # QQ[pi]: a polynomial ring in the name, as Sage
        # Sage makes QQ[sin(pi/7)] a number field (it is algebraic) and
        # refuses QQ[log(2)] (not a name); sagebrush tells neither apart
        # here, so it refuses both (a polynomial ring "in sin(1/7*pi)" was
        # a wrong answer: astra's report on ec120478)
        raise NotImplementedError("QQ[%s]: %s is not recognised as an algebraic number in sagebrush, and is not a variable name" % (cs[0], cs[0])) from None
    if len(gs) > 1:
        raise NotImplementedError("%s[%s]: relative number fields are not available in sagebrush yet" % ("QQ" if R._field else "ZZ", ", ".join(map(str, gs))))
    if not R._field:
        raise NotImplementedError("ZZ[%s]: orders of number fields are not available in sagebrush yet" % (cs[0],))
    f = a.minpoly()
    if f.degree() > _QQ_ALGEBRAIC_MAX_DEGREE:
        # (a QQbar element given directly: its field is not built)
        raise NotImplementedError("QQ[%s]: a number field of degree %d (more than %d) is not available in sagebrush yet" % (cs[0], f.degree(), _QQ_ALGEBRAIC_MAX_DEGREE))
    if f.degree() == 1:
        # Sage: the number field x - r (QQ[2/3], QQ[SR(2)], QQ[QQbar(2)])
        raise NotImplementedError("QQ[%s]: number fields of degree 1 are not available in sagebrush yet" % (cs[0],))
    name = str(cs[0]).replace("(", "").replace(")", "")
    if not isinstance(cs[0], _sage_expr.Expression) or not name.isidentifier():
        name = "a"
    import _sage_nf
    try:
        emb = repr(_sage_qqbar.AA(a)) if a._is_real() else repr(a)
        if emb in ("I", "-I"):
            emb = emb[:-1] + "1*I"  # (as Sage prints the embeddings of QQ[I], QQ[-I])
        return _sage_nf._unique(_sage_nf.NumberField_absolute(f, name, emb))
    except (TypeError, ValueError, NotImplementedError) as e:
        # (e.g. a minimal polynomial with non-integral coefficients, as for
        # cos(2*pi/5): Sage's field is defined by x^2 + 1/2*x - 1/4)
        raise NotImplementedError("QQ[%s]: the number field of %s is not available in sagebrush yet (%s)" % (cs[0], f, e)) from None


class RationalField(_Ring):
    """The field of rational numbers, QQ: exact fractions, always in lowest terms.

    QQ(x) makes a rational from an integer, a fraction, a string such as
    '2/3' or a real number: the simplest rational that rounds to it (the
    smallest denominator), as Sage converts it, so QQ(0.1) is 1/10; an
    integral real number is that integer.  x.exact_rational() is a real
    number's exact binary value.  QQ['t'] is the polynomial ring over the
    rationals.

    EXAMPLES::

        sage: QQ
        Rational Field
        sage: QQ(3/6), QQ('2/3') + 1, QQ(0.75)
        (1/2, 5/3, 3/4)
        sage: 1/2 in QQ, QQ.is_field(), QQ.characteristic()
        (True, True, 0)
        sage: R.<t> = QQ[]; (t^2 - 1/4).factor()
        (t - 1/2) * (t + 1/2)
        sage: QQ(0.1), QQ(float(1/3)), QQ(float(1e-20)), RR(0.1).exact_rational()
        (1/10, 1/3, 1/99999999999999997962, 3602879701896397/36028797018963968)

    A decimal literal not yet used in arithmetic converts as in Sage: from
    the interval around its decimal value rounded to one more bit, so
    QQ(1e-20) differs from QQ(1e-20 + 0.0).  A literal of more than 15
    significant digits has more bits, as in Sage (1.2345678901234567: 57),
    and converts from its own precision.  A string is read as Sage reads it:
    an integer or p/q (hexadecimal 0x, binary 0b, octal with a leading 0),
    never a decimal: QQ('0.5') is Sage's TypeError.

        sage: QQ(1e-20), QQ(1e-20 + 0.0)
        (1/99999999999999990439, 1/99999999999999997962)
        sage: QQ('3/-4'), QQ(' 3 / 4 '), QQ('0x10'), QQ('010'), QQ(None)
        (-3/4, 3/4, 16, 8, 0)
        sage: QQ('12', 5), QQ('3', 4), QQ('1/ff', 16)
        (7, 3, 1/255)
        sage: QQ('3', '4')
        Traceback (most recent call last):
        ...
        TypeError: an integer is required
        sage: QQ('0.5')
        Traceback (most recent call last):
        ...
        TypeError: unable to convert '0.5' to a rational
        sage: QQ('1/0')
        Traceback (most recent call last):
        ...
        TypeError: unable to convert '1/0' to a rational
    """

    def __reduce__(self):
        # (one QQ: a pickle or a copy of it is QQ itself, as in Sage)
        return "QQ"

    def degree(self):
        """The degree over QQ: 1 (QQ as the number field of degree 1, as in
        Sage: so a newform's hecke_eigenvalue_field().degree() is 1 for every
        rational newform).

        EXAMPLES::

            sage: QQ.degree(), QQ.absolute_degree()
            (1, 1)
            sage: Newforms(11, names='a')[0].hecke_eigenvalue_field().degree()
            1
        """
        return 1

    absolute_degree = degree


QQ = RationalField("Rational Field", True)


def _derivative_count(args, gen, name):
    """How many derivatives f.derivative(*args) asks for, in the generator
    gen named name: x, 2 is two, x, 0 none, 2 alone two (the second review's
    R2-POL-F2: the variable and the orders were discarded)."""
    if not args:
        return 1
    k = 0
    seen = False
    for idx, a in enumerate(args):
        if isinstance(a, int) and not isinstance(a, bool):
            if a < 0:
                raise ValueError("derivative counts must be nonnegative")
            if seen:
                k += a - 1
            elif idx == 0:
                k += a  # derivative(2): the generator twice
            elif a:
                # a count with no variable just before it (x, 2, 3), as Sage
                raise ValueError("a derivative count must follow a variable")
            seen = False
        elif a is None or (isinstance(a, str) and a == name) or (not isinstance(a, str) and (a == gen or repr(a) == name)):
            k += 1
            seen = True
        else:
            raise ValueError("cannot differentiate with respect to %r" % (a,))
    return k


class PolynomialRing_:
    """Univariate Polynomial Ring in x over ZZ or QQ.

    EXAMPLES::

        sage: R = PolynomialRing(ZZ, 'x'); R
        Univariate Polynomial Ring in x over Integer Ring
    """

    def __init__(self, base, name):
        self._base = base
        self._name = name

    def _repr_name(self):
        # the variable's name in printed polynomials (Magma mode's rings
        # override it: lib/_magma.py _MPolyRingZQ)
        return self._name

    def __repr__(self):
        if self._name == "$.1":
            return "Univariate Polynomial Ring over %r" % (self._base,)
        return "Univariate Polynomial Ring in %s over %r" % (self._name, self._base)

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: latex(QQ['alpha']), latex(ZZ['y_2'])
            (\\Bold{Q}[\\alpha], \\Bold{Z}[y_{2}])
        """
        return "\\Bold{%s}[%s]" % ("Q" if self._base is QQ else "Z", _latex_variable_name(self._name))

    def __eq__(self, other):
        return isinstance(other, PolynomialRing_) and other._base is self._base and other._name == self._name

    def __hash__(self):
        return hash((self._name, self._base._name))

    def base_ring(self):
        """The base ring.

        EXAMPLES::

            sage: PolynomialRing(ZZ, 'x').base_ring()
            Integer Ring
        """
        return self._base

    def change_ring(self, R):
        """The polynomial ring over R in the same variable.

        EXAMPLES::

            sage: PolynomialRing(ZZ, 'x').change_ring(GF(5))
            Univariate Polynomial Ring in x over Finite Field of size 5
        """
        return _sa().PolynomialRing(R, self._name, _internal=True)

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: PolynomialRing(QQ, 't').variable_name()
            't'
        """
        return self._name

    def variable_names(self):
        """The names of the variables (a 1-tuple).

        EXAMPLES::

            sage: PolynomialRing(QQ, 't').variable_names()
            ('t',)
        """
        return (self._name,)

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: PolynomialRing(QQ, 't').gen()
            t
        """
        if i != 0:
            raise IndexError("generator not defined")
        return Polynomial(self, [0, 1])

    def gens(self):
        """The variables (a 1-tuple).

        EXAMPLES::

            sage: PolynomialRing(QQ, 't').gens()
            (t,)
        """
        return (self.gen(),)

    def ngens(self):
        """The number of variables: 1.

        EXAMPLES::

            sage: PolynomialRing(QQ, 't').ngens()
            1
        """
        return 1

    def _first_ngens(self, n):
        return self.gens()[:n]

    def __call__(self, x=0):
        """Convert a list of coefficients (constant first), a number or a polynomial into the ring.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: R([1, 2, 3]), R(5), R(x^2 + 1)
            (3*x^2 + 2*x + 1, 5, x^2 + 1)
            sage: try:  # sagebrush only
            ....:     ZZ['x'](PolynomialRing(ZZ, 2, 'x,y')({(2000000, 0): 1}))
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1])
            Converting this polynomial of degree 2000000 to a dense one needs about 17 MB, but Sagebrush has a fixed limit of about 8.3 MB for this conversion.
        """
        if isinstance(x, Polynomial):
            # (Sage converts between univariate rings by coefficients, so
            # QQ['y'](f) for f in ZZ['x'] maps x to y; into ZZ only integral
            # coefficients)
            if self._base is ZZ and any(_F(a).denominator != 1 for a in x._c):
                raise TypeError("no conversion of this rational to integer")
            return Polynomial(self, x._c)
        if type(x).__name__ == "MPolynomial" and hasattr(x, "_ring") and hasattr(x._ring, "_names"):
            # ZZ['x'](x) for x in ZZ['x', 'y']: in the variable of this
            # ring's name, else a constant, as Sage converts
            names = list(x._ring._names)
            k = names.index(self._name) if self._name in names else None
            cs = {}
            for e, c in x._d.items():
                if any(v for i, v in enumerate(e) if i != k):
                    raise TypeError("cannot convert nonconstant polynomial")
                cs[e[k] if k is not None else 0] = x._ring._dom._out(c)
            # the coefficient list is dense: refused past the limit before
            # it is made (one term of degree 2000000 made 2000001
            # coefficients, the review's HARD-0FE-1)
            if cs and max(cs) >= _MAX_DENSE_COEFFS:
                # (the memory guard's error, item D: d + 1 coefficients
                # against the limit's, at 8 bytes a slot, a lower bound)
                import _memguard
                raise _memguard.memory_guard("Converting this polynomial of degree %d to a dense one" % max(cs),
                                             (max(cs) + 1) * 8, _MAX_DENSE_COEFFS * 8, "this conversion", fixed=True)
            return Polynomial(self, [cs.get(i, 0) for i in range(max(cs) + 1)] if cs else [])
        if type(x).__name__ == "FractionFieldElement" and isinstance(x._den, Polynomial):
            # a quotient with denominator 1 (its normal form), as Sage:
            # R((x^2 - 1)/(x - 1)) is x + 1; else Sage's TypeError, worded by
            # whether the fraction's base ring is this ring's
            d = x._den
            if d == 1:
                return self(x._num)
            if d._ring._base is self._base:
                raise TypeError("fraction must have unit denominator")
            raise TypeError("denominator must be a unit")
        if isinstance(x, (list, tuple)):
            return Polynomial(self, list(x))
        if isinstance(x, str):
            import sage_all
            return eval(x.replace("^", "**"), {self._name: self.gen(), "__builtins__": {}})
        return Polynomial(self, [x])

    def is_field(self):
        """False: a polynomial ring is not a field.

        EXAMPLES::

            sage: PolynomialRing(QQ, 'x').is_field()
            False
        """
        return False

    def characteristic(self):
        """The characteristic of the base ring.

        EXAMPLES::

            sage: PolynomialRing(QQ, 'x').characteristic()
            0
        """
        return 0

    @property
    def lagrange_polynomial(self):
        """The polynomial of degree less than n through n points (QQ[x] only:
        ZZ[x] has no such method, as in Sage).

        EXAMPLES::

            sage: R = QQ['x']
            sage: R.lagrange_polynomial([(0, 1), (1, 2)]), R.lagrange_polynomial([])
            (x + 1, 0)
            sage: R.lagrange_polynomial([(0, 1), (1, 2), (2, 7)], algorithm='neville')
            [7, 5*x - 3, 2*x^2 - x + 1]
            sage: R.lagrange_polynomial([(0, 1), (0, 2)])
            Traceback (most recent call last):
            ...
            ZeroDivisionError: rational division by zero
            sage: hasattr(ZZ['x'], 'lagrange_polynomial')
            False
            sage: try:  # Neville's row: n(n + 1)/2 coefficients, admitted first
            ....:     R.lagrange_polynomial([(i, i) for i in range(10^5)], algorithm='neville')
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        if self._base is not QQ:
            raise AttributeError("'PolynomialRing_integral_domain_with_category' object has no attribute 'lagrange_polynomial'")

        def lagrange_polynomial(points, algorithm="divided_difference", previous_row=None):
            return _lagrange(self, points, algorithm, previous_row, "rational division by zero",
                             "impossible inverse in gdiv: 0")
        return lagrange_polynomial


_RINGS = {}

# The most coefficients a conversion from a sparse polynomial writes densely.
_MAX_DENSE_COEFFS = 1 << 20


def _coeffs_admit(n, what):
    """Admit a dense list of n coefficients (shift, reverse), or raise the
    memory guard's refusal: n slots of 8 bytes (a reference each, the zeros
    shared), against a quarter of the heap (_capacity.heap_figure, the
    guards' figure), before the list is made."""
    need = 8 * n
    import _capacity
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard(what, need, limit, "one polynomial")


def _pseudo_divide(a, b, zero):
    """Sage's pseudo-division of coefficient lists (constant first, trimmed;
    b not empty), by the classical recurrence: while deg R >= deg b,
    Q <- d Q + s x^k and R <- d R - s x^k b (d = lc(b), s = lc(R),
    k = deg R - deg b), each step lowering e = deg a - deg b + 1 by one.
    Returns (Q, R, e): Sage's answer is (d^e Q, d^e R), e < 0 included (a
    of degree below deg b - 1)."""
    d, db = b[-1], len(b) - 1
    e = len(a) - db
    Q = [zero] * max(e, 0)
    R = list(a)
    while R and len(R) - 1 >= db:
        s, k = R[-1], len(R) - 1 - db
        Q = [d * c for c in Q]
        Q[k] = Q[k] + s
        R = [d * c for c in R]
        for j, bj in enumerate(b):
            R[k + j] = R[k + j] - s * bj
        while R and not R[-1]:
            R.pop()
        e -= 1
    return Q, R, e


def _lcm_bits(cs):
    """(the largest numerator's bits, the bits of the lcm of the
    denominators) of the rationals cs."""
    from math import gcd
    num, den = 0, 1
    for c in cs:
        f = _F(c)
        num = max(num, f.numerator.bit_length())
        den = den * f.denominator // gcd(den, f.denominator)
    return num, den.bit_length()


def _pseudo_admit(a, b, parts=lambda c: (c,), width=1, red=0):
    """Admit the pseudo-division of the coefficient lists a by b over a ring
    whose coefficients grow: QQ (or ZZ), or a number field whose
    coefficients have `width` rational coordinates (parts(c)) and whose
    products are reduced by a monic integral h, each adding up to red bits
    to a coordinate.  With denominators cleared (Da, Db: the lcms of a's
    and b's), d^e a = Q b + R is prem(Da a, Db b) / (Da Db^e), so each of
    the about len(a) coordinates of Q and R has at most
    num_a + 2 bits(Da) + e (num_b + 2 bits(Db) + 1 + red) bits, e =
    deg a - deg b + 1: the remainder takes on all of b's denominators, not
    one coefficient's."""
    e = max(len(a) - len(b) + 1, 0)
    na, da = _lcm_bits(t for c in a for t in parts(c))
    nb, db = _lcm_bits(t for c in b for t in parts(c))
    bits = na + 2 * da + e * (nb + 2 * db + 1 + red)
    # (in 8-byte slots, the unit of _coeffs_admit)
    _coeffs_admit((len(a) + 1) * width * (1 + bits // 64 + 1),
                  "Pseudo-division of a polynomial of degree %d by one of degree %d" % (len(a) - 1, len(b) - 1))


def _valuation_arg(f, p, coerces):
    """p, the argument of f.valuation(p), as an element of f's ring, checked
    as Sage checks it: a polynomial of a ring that coerces into f's
    (coerces(ring)) is converted, one of another ring refused; anything else
    is not a polynomial of f's ring."""
    R = f.parent()
    if type(p).__name__ in ("Polynomial", "Polynomial_ff", "Polynomial_nf", "Polynomial_padic"):
        P = p.parent()
        if P is R:
            return p
        if P == R or coerces(P):
            return R(p)
        raise TypeError("no canonical coercion from %r to %r" % (P, R))
    if not hasattr(p, "parent"):
        raise AttributeError("'%s' object has no attribute 'parent'" % type(p).__name__)
    raise TypeError("The polynomial, p, must have the same parent as self.")


def _factor_valuation(f, p, zero_message, exact_quotient):
    """The largest k with p^k dividing f, as Sage's f.valuation(p): f = 0
    gives +Infinity (before p is looked at), p = 0 ZeroDivisionError, a
    constant p ArithmeticError.  exact_quotient(g, p) is g/p when p divides
    g, else None."""
    if not f._c:
        return _sa().infinity
    if not p._c:
        raise ZeroDivisionError(zero_message)
    if len(p._c) == 1:
        raise ArithmeticError("The polynomial, p, must be non-constant.")
    k = 0
    while True:
        q = exact_quotient(f, p)
        if q is None:
            return _sa().Integer(k)
        f, k = q, k + 1


def _x_valuation(c):
    """The exponent of the lowest nonzero term (+Infinity for none)."""
    for i, a in enumerate(c):
        if a:
            return _sa().Integer(i)
    return _sa().infinity


def _lower_hull(points):
    """The vertices of the lower convex hull of points (i, v), i increasing
    (collinear points dropped)."""
    hull = []
    for pt in points:
        while len(hull) >= 2:
            (i0, v0), (i1, v1) = hull[-2], hull[-1]
            if (i1 - i0) * (pt[1] - v0) - (v1 - v0) * (pt[0] - i0) > 0:
                break
            hull.pop()
        hull.append(pt)
    return hull


def _hull_slopes(hull):
    """[(slope, length)] of the segments of a hull, left to right."""
    return [(_F(v1 - v0) / (i1 - i0), i1 - i0) for (i0, v0), (i1, v1) in zip(hull, hull[1:])]


def _pari_prime(p):
    """p as PARI's valuation takes it (an integer of absolute value at least
    2), else PARI's domain error."""
    q = None
    try:
        f = _F(p) if isinstance(p, int) or type(p).__name__ in ("Integer", "Rational") else None
        if f is not None and f.denominator == 1 and abs(f.numerator) >= 2:
            q = abs(f.numerator)
    except (TypeError, ValueError):
        pass
    if q is None:
        from _sage_numfun import PariError
        raise PariError("domain error in gvaluation: p = %s" % (p,))
    return q


def _vp(n, p):
    """The exponent of the integer p >= 2 in the integer n != 0."""
    k = 0
    while n % p == 0:
        n //= p
        k += 1
    return k


def _vq(c, p):
    """The exponent of p in the nonzero rational c (PARI's valuation)."""
    f = _F(c)
    return _vp(f.numerator, p) - _vp(f.denominator, p)


def _newton_slopes(vals, lengths):
    """newton_slopes from the valuations of the coefficients (constant
    first; None for a zero one), as Sage's ZZ/QQ newton_slopes (PARI's
    newtonpoly): the valuations of the roots, one per root, from the
    segments of the lower hull left to right; zero roots are +Infinity,
    which only lengths=True can give ([(slope, length)])."""
    n = len(vals) - 1
    if n < 1:
        return []
    _coeffs_admit(n, "The Newton slopes of a polynomial of degree %d" % n)
    sa = _sa()
    k = 0
    while vals[k] is None:
        k += 1
    if k and not lengths:
        raise TypeError("Unable to coerce PARI +oo to an Integer")
    segs = [(-s, m) for s, m in _hull_slopes(_lower_hull([(i, v) for i, v in enumerate(vals) if v is not None]))]
    if lengths:
        out = [(sa.infinity, sa.Integer(k))] if k else []
        return out + [(sa.QQ(s), sa.Integer(m)) for s, m in segs]
    return [sa.QQ(s) for s, m in segs for _ in range(m)]


def _lagrange(R, points, algorithm, previous_row, zero_message, pari_message):
    """R.lagrange_polynomial(points, algorithm, previous_row), as Sage's:
    the polynomial of degree less than n through the n points (x, y) by
    divided differences ('divided_difference', also standing for 'pari'),
    or Neville's last row ('neville': [P_{n-1}, P_{n-2,n-1}, ...,
    P_{0..n-1}], continuing previous_row, that of the first points).  A
    repeated x divides by zero: ZeroDivisionError(zero_message) (pari:
    PariError(pari_message)).  The memory guard admits the coefficients'
    count first (the divided differences and the polynomial, 2n of them;
    Neville's two live rows, about n(n + 1)), then, after every step, the
    live coefficients' real size (8-byte slots per coordinate, as
    _coeffs_admit counts them): over QQ and number fields they grow with
    the steps, and no product bound of the x's differences is close (the
    denominators share their factors)."""
    if algorithm not in ("divided_difference", "neville", "pari"):
        raise ValueError("algorithm can be 'divided_difference', 'neville' or 'pari'")
    B = R.base_ring()
    pts = list(points)
    n = len(pts)
    neville = algorithm == "neville"
    what = "Interpolating %d points%s" % (n, " by Neville's algorithm" if neville else "")
    _coeffs_admit(2 * (n * (n + 1) if neville else 2 * n), what)
    xs = [B(p[0]) for p in pts]
    ys = [B(p[1]) for p in pts]
    if B is QQ:
        def slots(c):
            f = _F(c)
            return 2 + (f.numerator.bit_length() + f.denominator.bit_length()) // 64
    elif type(B).__name__ == "NumberField_absolute":
        def slots(c):
            return 2 + sum((_F(t).numerator.bit_length() + _F(t).denominator.bit_length()) // 64 + 2 for t in c._c)
    else:
        def slots(c):
            return 2

    def poly_slots(P):
        # (previous_row may hold anything: Sage takes it as given)
        cs = getattr(P, "_c", None)
        return sum(slots(c) for c in cs) + 2 if isinstance(cs, (list, tuple)) else 2

    def inv(d):
        if not d:
            raise ZeroDivisionError(zero_message)
        return 1 / d
    X = R.gen()
    if neville:
        prev = list(previous_row) if previous_row is not None else []
        held = sum(poly_slots(P) for P in prev)
        for k in range(len(prev), n):
            row = [R(ys[k])]
            for j in range(1, k + 1):
                xa, xb = xs[k - j], xs[k]
                row.append(((X - xa) * row[j - 1] - (X - xb) * prev[j - 1]) * inv(xb - xa))
            # (the row made and the one it was made from, both live here)
            size = sum(poly_slots(P) for P in row)
            _coeffs_admit(held + size, what)
            prev, held = row, size
        return prev
    if algorithm == "pari":
        seen = set()
        for x in xs:
            if repr(x) in seen:
                from _sage_numfun import PariError
                raise PariError(pari_message)
            seen.add(repr(x))
    F = list(ys)
    for j in range(1, n):
        for i in range(n - 1, j - 1, -1):
            F[i] = (F[i] - F[i - 1]) * inv(xs[i] - xs[i - j])
        _coeffs_admit(sum(slots(c) for c in F), what)
    held = sum(slots(c) for c in F)
    P = R(0)
    for i in range(n - 1, -1, -1):
        P = P * (X - xs[i]) + F[i]
        _coeffs_admit(held + poly_slots(P), what)
    return P


def _c_long(n):
    """n as a C long, as Sage's truncate takes it (truncate(2.0) is
    truncate(2), truncate(1/2) truncate(0)): past it Sage's OverflowError."""
    n = int(n)
    if not -(1 << 63) <= n < 1 << 63:
        raise OverflowError("Python int too large to convert to C long")
    return n


def _reverse_degree(degree, deg):
    """The degree reverse(degree) reverses to, checked as Sage checks it (a
    nonnegative integer: 2.0 is one, 1/2 is not; at least 2^64 is
    OverflowError's, as Sage's number fields'), or deg when None."""
    if degree is None:
        return deg
    try:
        d = int(degree)
        ok = d == degree and d >= 0
    except (TypeError, ValueError):
        ok = False
    if not ok:
        raise ValueError("degree argument must be a nonnegative integer, got %s" % (degree,))
    if d >= 1 << 64:
        raise OverflowError("Python int too large to convert to C unsigned long")
    return d


def _reversed_coeffs(c, d, zero, what):
    """The coefficients of x^d c(1/x) (c those of a polynomial, constant
    first; the terms above x^d dropped), trailing zeros removed; the list
    admitted by the memory guard first."""
    if d < 0:
        return []
    _coeffs_admit(d + 1, what)
    out = [zero] * (d + 1 - len(c)) + c[d::-1]
    while out and not out[-1]:
        out.pop()
    return out


def _shifted_coeffs(c, n, zero, what):
    """The coefficients of x^n c (n < 0: the terms below x^-n dropped); the
    list admitted by the memory guard first."""
    if n <= 0:
        return c[-n:] if -n < len(c) else []
    if not c:
        return []
    _coeffs_admit(len(c) + n, what)
    return [zero] * n + c


def _field_resultant(a, b, zero, one):
    """The resultant of two polynomials over a field (0 when one is 0), by
    the Euclidean algorithm: res(a, b) = (-1)^(m n) lc(b)^(m - k) res(b, r)
    for r = a mod b of degree k, and res(a, c) = c^m for a constant c."""
    if not a or not b:
        return zero
    res = one
    while b.degree() > 0:
        r = a % b
        if not r:
            return zero
        m, n, k = a.degree(), b.degree(), r.degree()
        if m * n % 2:
            res = -res
        res = res * b.leading_coefficient() ** (m - k)
        a, b = b, r
    return res * b.leading_coefficient() ** a.degree()


def _check_ring_names(names):
    """Sage's refusals of a ring's variable names: none, one with a character
    other than a letter, a digit or _ (a{b, x.y, 'x '), or one that does not
    start with a letter (1x, _x), in that order; a name of digits alone is
    no name at all.  Keywords and letters beyond ASCII are names."""
    for n in names:
        if n == "":
            raise ValueError("variable name must be nonempty")
        if n.replace("_", "").isdigit():
            raise TypeError("you must specify the names of the variables")
        if not n.replace("_", "").isalnum():
            raise ValueError("variable name %r is not alphanumeric" % (n,))
        if not n[0].isalpha():
            raise ValueError("variable name %r does not start with a letter" % (n,))


def ring_names(names, n=None):
    """The names a user gives a ring (a string, 'x,y', a tuple or a list, and
    with n variables 'x' as x0, x1, ...), each checked as Sage checks it
    (_check_ring_names) before any ring is built; the one way user names
    reach a ring constructor.

    EXAMPLES::

        sage: import _sage_poly
        sage: _sage_poly.ring_names('x,y'), _sage_poly.ring_names(('t',)), _sage_poly.ring_names('x', 2)  # sagebrush only
        (['x', 'y'], ['t'], ['x0', 'x1'])
    """
    import _sage_mpoly
    if isinstance(names, (list, tuple)):
        out = [str(t) for t in names]
        if n is not None:
            out = _sage_mpoly._normalize_names(n, out)
    elif isinstance(names, str) and "," in names:
        out = [t.strip() for t in names.split(",")]
    elif n is not None:
        out = _sage_mpoly._normalize_names(n, str(names))
    else:
        out = [str(names)]
    _check_ring_names(out)
    return out


def PolynomialRing(base, *args, **kwds):
    """PolynomialRing(ZZ, 'x'), PolynomialRing(QQ, names=('y',)); several
    variables: PolynomialRing(QQ, 'x,y'), PolynomialRing(QQ, 3, 'x'),
    PolynomialRing(QQ, 2, 'xy', order='lex') (see _sage_mpoly).

    EXAMPLES::

        sage: R.<x> = PolynomialRing(QQ); R
        Univariate Polynomial Ring in x over Rational Field
        sage: PolynomialRing(ZZ, 't')
        Univariate Polynomial Ring in t over Integer Ring
        sage: S.<y> = ZZ[]; S
        Univariate Polynomial Ring in y over Integer Ring
        sage: PolynomialRing(QQ, 3, 'x'), PolynomialRing(QQ, 'a,b')
        (Multivariate Polynomial Ring in x0, x1, x2 over Rational Field, Multivariate Polynomial Ring in a, b over Rational Field)
    """
    import _sage_ff
    internal = kwds.pop("_internal", False)
    n = None
    names = kwds.get("names", kwds.get("name"))
    for a in args:
        if isinstance(a, int) and not isinstance(a, bool):
            n = int(a)
        elif type(a).__name__ == "Rational":
            # (PolynomialRing(QQ, 4/2, 'x') was a ring in a variable named 2)
            n = a.__index__()
        elif a is not None and names is None:
            names = a
    order = kwds.get("order")
    if names is None:
        names = "x"
    multi = n is not None or (isinstance(names, (list, tuple)) and len(names) != 1) or (isinstance(names, str) and "," in names)
    if multi:
        import _sage_mpoly
        if not internal:
            ring_names(names, n)
        return _sage_mpoly.MPolynomialRing(base, n, names, order or "degrevlex")
    if isinstance(names, (tuple, list)):
        names = names[0]
    if not internal:
        ring_names(names)
    names = str(names).strip()
    if _sage_ff._is_ff_base(base):
        # (an internal ring, _t, is built without the user-name check)
        return _sage_ff.PolynomialRing_ff(base, names) if internal else _sage_ff._poly_ring_from_names(base, names)
    import _sage_nfpoly
    if _sage_nfpoly.is_number_field(base):
        return _sage_nfpoly.PolynomialRing_nf(base, names)
    if type(base).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative"):
        import _sage_padic_ext
        return _sage_padic_ext.PolynomialRing_padic(base, names)
    import _sage_rpoly
    if _sage_rpoly.is_inexact_field(base):
        return _sage_rpoly.PolynomialRing_inexact(base, names)
    if base is not ZZ and base is not QQ:
        raise NotImplementedError("polynomial rings over %r are not available in sagebrush yet" % (base,))
    key = (base._name, names)
    if key not in _RINGS:
        _RINGS[key] = PolynomialRing_(base, names)
    return _RINGS[key]


def polygen(base=None, name="x"):
    """The variable of the polynomial ring over base (default QQ) in the given name.

    EXAMPLES::

        sage: x = polygen(QQ); x
        x
        sage: y = polygen(ZZ, 'y'); (y + 1)^3
        y^3 + 3*y^2 + 3*y + 1
    """
    return PolynomialRing(base or ZZ, name).gen()


def poly_hash(terms):
    """The hash of the polynomial sum c * prod(v^e) over terms {monomial: c},
    a monomial a sorted tuple of (variable name, exponent > 0): a constant
    hashes as itself; else the set of (monomial, c) pairs.  Shared by
    univariate, multivariate and symbolic polynomials, which compare equal
    across these representations."""
    t = {m: c for m, c in terms.items() if c != 0}
    if not t:
        return hash(0)
    if list(t) == [()]:
        return hash(t[()])
    return hash(frozenset((m, hash(c)) for m, c in t.items()))


class Polynomial:
    """An element of ZZ[x] or QQ[x].

    EXAMPLES::

        sage: R.<x> = QQ[]
        sage: f = x^3 - 2*x + 1/2; f
        x^3 - 2*x + 1/2
        sage: f.degree(), f(2), f.parent()
        (3, 9/2, Univariate Polynomial Ring in x over Rational Field)
    """

    __slots__ = ("_ring", "_c")

    def __init__(self, ring, coeffs):
        c = [_norm(a) for a in coeffs]
        while c and c[-1] == 0:
            c.pop()
        if ring._base is ZZ and any(not isinstance(a, int) for a in c):
            ring = ring.change_ring(QQ)
        self._ring = ring
        self._c = c

    # ---- basic data
    def parent(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x + 1).parent()
            Univariate Polynomial Ring in x over Integer Ring
        """
        return self._ring

    def base_ring(self):
        """The ring of coefficients.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x + 1).base_ring()
            Integer Ring
        """
        return self._ring._base

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: R.<t> = QQ[]
            sage: (t^2).variable_name()
            't'
        """
        # (the ring's, as it says it: Magma mode's shared rings show a name their _name doesn't carry)
        return self._ring.variable_name()

    def degree(self):
        """The degree (-1 for the zero polynomial).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^5 + 1).degree(), R(3).degree(), R(0).degree()
            (5, 0, -1)
        """
        return len(self._c) - 1

    def list(self):
        """The coefficients, constant term first.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 - 2*x + 1).list()
            [1, -2, 0, 1]

        Over QQ the coefficients are elements of QQ, as in Sage::

            sage: (x + 1).list()[0].parent()
            Rational Field
            sage: R(0).list(), R(0).coefficients(sparse=False)
            ([], [])
        """
        # (the zero polynomial's list is empty, as Sage's)
        if self._ring._base is QQ:
            return [_qq_coeff(a) for a in self._c]
        return list(self._c)

    def _out(self, a):
        """A coefficient as handed out: over QQ an element of QQ (an
        integral one is stored as an int)."""
        return _qq_coeff(a) if self._ring._base is QQ else a

    def dict(self):
        """The nonzero coefficients, by exponent.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (3*x^3 - x + 2).dict()
            {0: 2, 1: -1, 3: 3}
        """
        return {i: self._out(a) for i, a in enumerate(self._c) if a != 0}

    def coefficients(self, sparse=True):
        """The nonzero coefficients (sparse=False: all of them), constant term first.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: f = x^4 - 2*x + 1
            sage: f.coefficients(), f.coefficients(sparse=False)
            ([1, -2, 1], [1, -2, 0, 0, 1])
        """
        return [self._out(a) for a in self._c if a != 0] if sparse else self.list()

    def exponents(self):
        """The exponents of the nonzero terms.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^4 - 2*x + 1).exponents()
            [0, 1, 4]
        """
        return [i for i, a in enumerate(self._c) if a != 0]

    def leading_coefficient(self):
        """The leading coefficient.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (3*x^2 + 1).leading_coefficient(), (3*x^2 + 1).lc()
            (3, 3)
        """
        return self._out(self._c[-1] if self._c else 0)

    lc = leading_coefficient

    def constant_coefficient(self):
        """The constant term.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (3*x^2 + 7).constant_coefficient()
            7
        """
        return self._out(self._c[0] if self._c else 0)

    def __getitem__(self, i):
        return self._out(self._c[i] if 0 <= i < len(self._c) else 0)

    def __len__(self):
        return len(self._c)

    def __iter__(self):
        return iter(self.list())

    def is_zero(self):
        """Whether the polynomial is 0.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: R(0).is_zero(), x.is_zero()
            (True, False)
        """
        return not self._c

    def __bool__(self):
        return bool(self._c)

    def is_monic(self):
        """Whether the leading coefficient is 1.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 + 3).is_monic(), (2*x^2).is_monic()
            (True, False)
        """
        return bool(self._c) and self._c[-1] == 1

    def is_constant(self):
        """Whether the degree is at most 0.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: R(5).is_constant(), x.is_constant()
            (True, False)
        """
        return len(self._c) <= 1

    def __hash__(self):
        # the canonical polynomial hash shared with multivariate and symbolic
        # polynomials, which compare equal (t == SR(t) with different hashes:
        # the second review's R2-API-F1)
        n = self._ring._name
        return poly_hash({((n, i),) if i else (): c for i, c in enumerate(self._c)})

    def _qq_ring(self):
        # the ring over QQ in the same variable: our own when it is over QQ
        # (an equal ring either way; keeping ours keeps its class, e.g. Magma
        # mode's ring, which names its variable when printing)
        return self._ring if self._ring._base is QQ else self._ring.change_ring(QQ)

    def __repr__(self):
        return _poly_repr(self._c, self._ring._repr_name()) if self._c else "0"

    def _latex_(self):
        # Sage's form: x^{20} - \frac{1}{2} x + 3
        if not self._c:
            return "0"
        v = _latex_variable_name(self._ring._name)
        out = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if c == 0:
                continue
            q = _F(c)
            neg = q < 0
            q = -q if neg else q
            num = str(q.numerator) if q.denominator == 1 else "\\frac{%d}{%d}" % (q.numerator, q.denominator)
            mono = "" if i == 0 else v if i == 1 else "%s^{%d}" % (v, i)
            if not mono:
                t = num
            elif q == 1:
                t = mono
            else:
                # (Sage: 2x over ZZ, but 2 t over QQ)
                t = num + (" " if q.denominator != 1 or self._ring._base is QQ else "") + mono
            out.append(("-" if neg else "+", t))
        s = ("-" if out[0][0] == "-" else "") + out[0][1]
        for sign, t in out[1:]:
            s += " %s %s" % (sign, t)
        return s

    # ---- arithmetic
    def _coerce(self, other):
        if _is_polynomial(other):
            if other._ring._name != self._ring._name:
                raise TypeError("unsupported operation on polynomials in %s and %s" % (self._ring._name, other._ring._name))
            return other
        if type(other) is _sa().Rational:
            # (an element of QQ, integral or not: the constant is over QQ,
            # so the result is, as Sage's coercion takes the parents, not
            # the values)
            return Polynomial(self._qq_ring(), [other])
        # (an integer, its class int or derived from it, by identity along
        # its MRO, its value read through int's own method; a fraction by
        # the identity of its class against the registered ones: no hash,
        # equality or subclass hook of an untrusted class runs, as
        # Fraction's ABC isinstance would)
        n = _int_value(other)
        if n is not None:
            return Polynomial(self._ring, [n])
        t = type(other)
        from _sagebrush_lib import poly
        for k in poly._QCLEAR_FRACTIONS:
            if t is k:
                return Polynomial(self._ring, [other])
        return None

    def _make(self, coeffs, other=None):
        ring = self._ring
        if other is not None and other._ring._base is QQ:
            ring = other._ring
        return Polynomial(ring, coeffs)

    def _inexact(self, other):
        # (an inexact number moves the polynomial to its field: QQ[t] times RR(1.5) is
        # over RR, as Sage)
        import _sage_rpoly
        return _sage_rpoly.lift(self, other)

    def __add__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else L + other
        # (in the engine: sagebrush.poly.qadd, refused past its caps)
        from _sagebrush_lib import poly
        ring = o._ring if o._ring._base is QQ else self._ring
        return _from_tokens(ring, poly.qadd(self._c, o._c, raw=True))

    def __radd__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else other + L
        return self.__add__(other)

    def __neg__(self):
        # (in the engine: sagebrush.poly.qscale by -1, its tokens' signs flipped)
        from _sagebrush_lib import poly
        return _from_tokens(self._ring, poly.qscale(self._c, -1, raw=True))

    def __pos__(self):
        return self

    def __sub__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else L - other
        # (in the engine: sagebrush.poly.qsub, one call)
        from _sagebrush_lib import poly
        ring = o._ring if o._ring._base is QQ else self._ring
        return _from_tokens(ring, poly.qsub(self._c, o._c, raw=True))

    def __rsub__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else other - L
        from _sagebrush_lib import poly
        ring = self._ring if self._ring._base is QQ else o._ring
        return _from_tokens(ring, poly.qsub(o._c, self._c, raw=True))

    def __mul__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else L * other
        if not self._c or not o._c:
            return self._make([], o)
        from _sagebrush_lib import poly
        if len(o._c) == 1 or len(self._c) == 1:
            # a constant (a number, or a polynomial of degree 0), in either
            # order: each coefficient scaled in the engine (qpoly_scale),
            # with no common denominator to clear
            f, c = (self, o._c[0]) if len(o._c) == 1 else (o, self._c[0])
            ring = o._ring if o._ring._base is QQ else self._ring
            return _from_tokens(ring, poly.qscale(f._c, c, raw=True))
        # every product in the engine, by the ring: ZZ[x] by poly_mul (one
        # integer product), QQ[x] by qpoly_mul (the common denominators, the
        # product and each coefficient's reduction, all in Rust)
        if self._ring._base is ZZ and o._ring._base is ZZ:
            # (the engine's coefficients are already ints, trailing zeros
            # dropped: Polynomial's normalization pass would change nothing)
            r = Polynomial.__new__(Polynomial)
            r._ring = self._ring
            r._c = poly.mul(self._c, o._c)
            return r
        return self._make(poly.qmul(self._c, o._c), o)

    def __rmul__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else other * L
        return self.__mul__(other)

    def __xor__(self, other):
        # plain Python (sagebrush.sage under CPython): ^ is xor, with the
        # wrong precedence; the Sage preparser (and pyjs) make it a power
        raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")

    def __pow__(self, n):
        """self^n for an integer n (an int, a Sage integer, a Rational with
        denominator 1, an element of Z/nZ, a symbolic expression whose
        value is an integer), as Sage.  The exponent is classified without
        running any of its hooks; a float, a real number, a string or a
        Python Fraction is refused, as Sage refuses them.  A fractional
        power is made for the constants 0, 1 and -1 only.

        EXAMPLES::

            sage: R.<t> = ZZ[]
            sage: (t + 1)^3, t^QQ(2)
            (t^3 + 3*t^2 + 3*t + 1, t^2)
            sage: try:
            ....:     t^1.5
            ....: except TypeError as e:
            ....:     print(e)
            no canonical coercion of this exponent to Rational Field
        """
        n = self._exponent(n)
        if type(n) is tuple:
            return self._root_power(*n)
        if n < 0:
            raise ValueError("negative exponent")
        r, b = Polynomial(self._ring, [1]), self
        while n:
            if n & 1:
                r = r * b
            b = b * b
            n >>= 1
        return r

    @staticmethod
    def _exponent(n):
        # (an int, p/q as a pair for a fractional Rational, else TypeError, as
        # Sage.  An integer by identity along its class's MRO, read through
        # int's own method; a Rational, an element of Z/nZ (its lift) or a
        # symbolic expression whose value is an integer (SR(2), x/x,
        # SR(2.0)) by the identity of its class, read through that class's
        # own methods: no hook of n runs.  Anything else is refused, a
        # Python Fraction too, as Sage refuses it; the old int(n) truncated
        # a fractional exponent toward zero, a wrong value)
        k = _int_value(n)
        if k is not None:
            return k
        t = type(n)
        if t is _sa().Rational:
            from _sagebrush_lib import poly
            p, q = int.__index__(poly._numerator(n)), int.__index__(poly._denominator(n))
            return p if q == 1 else (p, q)
        ff = _sys.modules.get("_sage_ff")
        if ff is not None:
            d = ff.__dict__
            for name in ("IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp"):
                if d.get(name) is t:
                    return int.__index__(t.lift(n))
        ex = _sys.modules.get("_sage_expr")
        if ex is not None and ex.__dict__.get("Expression") is t:
            try:
                v = t.pyobject(n)
            except (TypeError, ValueError):
                v = None
            k = _int_value(v)
            if k is not None:
                return k
            import _sage_rpoly
            if _sage_rpoly._known(type(v), _REAL_FLOATS) and float.is_integer(v):
                return float.__trunc__(v)
        raise TypeError("no canonical coercion of this exponent to Rational Field")

    def _root_power(self, p, q):
        # self^(p/q), p/q in lowest terms with q > 1: Sage's q-th root of
        # self to the p, made here for the constants 0, 1 and -1, as Sage
        # (0 to a negative power and an even root of -1 are its errors)
        c = self._c
        if not c:
            if p < 0:
                raise ZeroDivisionError("negative exponent in power of zero")
            return self
        if c == [1]:
            return self
        if c == [-1]:
            if q % 2 == 0:
                raise ValueError("cannot take even root of negative number")
            return self if p % 2 else Polynomial(self._ring, [1])
        raise NotImplementedError("a polynomial to a fractional power (an n-th root) is not implemented in Sagebrush")

    def __eq__(self, other):
        try:
            o = self._coerce(other)
        except TypeError:
            # polynomials in different variables are different
            return False
        if o is None:
            return NotImplemented
        return self._c == o._c

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def quo_rem(self, other):
        """(q, r) with self = q other + r, deg r < deg other over QQ; over ZZ
        as Sage divides there (by a non-monic divisor the remainder may keep
        a higher degree).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 + 2*x + 1).quo_rem(x^2 + 1)
            (x, x + 1)
            sage: S.<t> = ZZ[]
            sage: t.quo_rem(2*t + 1), (3*t^2 + 1).quo_rem(2*t + 1), (-3*t^2).quo_rem(2*t + 1)
            ((0, t), (t, t^2 - t + 1), (-2*t + 1, t^2 - 1))
        """
        o = self._coerce(other)
        if o is None:
            # (no common parent: Sage's quo_rem by a real number is over
            # its field, not made here)
            raise TypeError("no common canonical parent for this polynomial and the divisor")
        if not o._c:
            raise ZeroDivisionError("division by zero polynomial")
        if self._ring._base is ZZ and o._ring._base is ZZ:
            # (Sage's rule in ZZ[x], in the engine: sagebrush.poly.zdivrem)
            from _sagebrush_lib import poly
            q, r = poly.zdivrem(self._c, o._c)
            return Polynomial(self._ring, q), Polynomial(self._ring, r)
        # (exact division in QQ[x], in the engine: sagebrush.poly.qdivrem)
        from _sagebrush_lib import poly
        q, r = poly.qdivrem(self._c, o._c)
        return Polynomial(self._qq_ring(), q), Polynomial(self._qq_ring(), r)

    def _floor_divisor(self, other):
        """other as an int when it is an integer (its class int or derived
        from it, by identity: bool, Sage's, Sagebrush's bundled numpy's,
        IntEnum; not CPython NumPy's, which don't derive from int) or a Rational
        with denominator 1, else None: Sage's // of a ZZ polynomial by a number
        is the floor of each coefficient."""
        from _sagebrush_lib import poly
        n = _int_value(other)
        if n is not None:
            return n
        if type(other) is _sa().Rational:
            if int.__index__(poly._denominator(other)) == 1:
                return int.__index__(poly._numerator(other))
            raise TypeError("no conversion of this rational to integer")
        return None

    def __floordiv__(self, other):
        """Over ZZ by a number: the floor of each coefficient (in the
        engine, sagebrush.poly.zfdiv); otherwise quo_rem's quotient, as Sage.

        EXAMPLES::

            sage: R.<t> = ZZ[]
            sage: (3*t + 5)//2, (-t - 1)//3, divmod(-t - 1, 3)
            (t + 2, -t - 1, (0, -t - 1))
        """
        if self._ring._base is ZZ:
            n = self._floor_divisor(other)
            if n is not None:
                if n == 0:
                    raise ZeroDivisionError("division by zero")
                from _sagebrush_lib import poly
                return _from_tokens(self._ring, poly.zfdiv(self._c, n, raw=True))
        # (an operand nobody classifies, 1.5 or a string: declined, so
        # Python's TypeError unless the operand's own reflected method
        # answers)
        o = self._coerce(other)
        return NotImplemented if o is None else self.quo_rem(o)[0]

    def __mod__(self, other):
        """quo_rem's remainder, as Sage (over ZZ by a number too: (-t-1) % 3
        is -t - 1, not the floor remainder)."""
        o = self._coerce(other)
        return NotImplemented if o is None else self.quo_rem(o)[1]

    def __divmod__(self, other):
        o = self._coerce(other)
        return NotImplemented if o is None else self.quo_rem(o)

    def _plain(self):
        # (self as a Polynomial itself: a subclass's own fields, read
        # through its own access, for an operand that declines subclasses)
        if type(self) is Polynomial:
            return self
        p = Polynomial.__new__(Polynomial)
        p._ring, p._c = self._ring, self._c
        return p

    def __rfloordiv__(self, other):
        o = self._coerce(other)
        return NotImplemented if o is None else o.quo_rem(self._plain())[0]

    def __rmod__(self, other):
        # (a Rational % a polynomial is a TypeError in Sage, though // is
        # defined, and a ZeroDivisionError by zero; an integer's is
        # quo_rem's remainder)
        o = self._rational_left(other, "Rational modulo by zero")
        return NotImplemented if o is None else o.quo_rem(self._plain())[1]

    def __rdivmod__(self, other):
        o = self._rational_left(other, "rational division by zero")
        return NotImplemented if o is None else o.quo_rem(self._plain())

    def _rational_left(self, other, by_zero):
        # (a Rational on the left of % or divmod: Sage's ZeroDivisionError
        # by zero, else declined, so a TypeError)
        if type(other) is _sa().Rational:
            if not self._c:
                raise ZeroDivisionError(by_zero)
            return None
        return self._coerce(other)

    def __truediv__(self, other):
        o = self._coerce(other)
        if o is None:
            L = self._inexact(other)
            return NotImplemented if L is None else L / other
        if not _is_polynomial(other) and o.degree() <= 0:
            # a number: a polynomial over the fraction field of the base
            # (x/2 is 1/2*x in QQ[x])
            if not o._c:
                raise ZeroDivisionError("rational division by zero")
            # each coefficient times 1/c in the engine (qpoly_scale), over
            # QQ whatever the values ((2t + 4)/2 is t + 2 in QQ[t], as Sage)
            from _sagebrush_lib import poly
            c = _F(o._c[0])
            return _from_tokens(self._qq_ring(), poly.qscale(self._c, 1 / c, raw=True))
        # a polynomial: an element of the fraction field, even when the
        # division is exact (x/x is 1 in Frac(ZZ[x]), as Sage)
        if not o._c:
            raise ZeroDivisionError("fraction field element division by zero")
        import _sage_frac
        if self._ring._base is ZZ and o._ring._base is ZZ:
            return _sage_frac.FractionFieldElement(self, o)
        a = self if self._ring._base is QQ else Polynomial(self._qq_ring(), self._c)
        b = o if o._ring._base is QQ else Polynomial(self._qq_ring(), o._c)
        return _sage_frac.FractionFieldElement(a, b)

    def __rtruediv__(self, other):
        # a number over a polynomial: 2/x in Frac(ZZ[x]), QQ(2)/x and 1/2/x
        # in Frac(QQ[x]) (by the number's parent, not its value), 2/R(4) is
        # 1/2 in Frac(R), as Sage
        # (from the classified constant, never the operand itself: an int
        # subclass's own __int__ or numerator is not read)
        o = self._coerce(other)
        if o is None:
            # (an inexact number: over its field, as Sage, RR(1.5)/t in Frac(RR[t]))
            # (a Python float or complex is refused, as Sage)
            L = None if (type(other) is float or type(other) is complex) else self._inexact(other)
            return NotImplemented if L is None else other / L
        if not self._c:
            raise ZeroDivisionError("fraction field element division by zero")
        import _sage_frac
        R = self._qq_ring() if o._ring._base is QQ else self._ring
        return _sage_frac.FractionFieldElement(Polynomial(R, o._c), Polynomial(R, self._c))

    # ---- evaluation and calculus
    def __call__(self, *args, **kwds):
        """The value at a point (a number, or another polynomial).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: f = x^2 + 1
            sage: f(3), f(1/2), f(x + 1)
            (10, 5/4, x^2 + 2*x + 2)
        """
        if kwds:
            if set(kwds) != {self._ring._name}:
                raise TypeError("unknown variable")
            v = kwds[self._ring._name]
        else:
            (v,) = args
        if len(self._c) <= 1 and not isinstance(v, (int, _F)):
            # (a constant at a ring element: c0 v^0, in the common parent
            # of the coefficients' ring and the argument's, as Sage's: R(0)(x)
            # is R's zero, not a scalar)
            return self._out(self._c[0] if self._c else 0) * v ** 0
        from _sagebrush_lib import poly
        # (an exact type, compared by identity only: no hash or equality of
        # the point's class runs while classifying it)
        t, Q = type(v), _sa().Rational
        routed = t is Q
        for k in poly._QCLEAR_INTS:
            if routed:
                break
            routed = t is k
        if routed:
            # an exact integer or rational point: in the engine (qpoly_eval,
            # one token in lowest terms), in QQ when the ring or the point
            # is, else in ZZ, as Sage
            n, _, d = poly.qeval(self._c, v, raw=True).partition("/")
            if self._ring._base is QQ or t is Q:
                return Q._from_coprime_ints(int(n, 16), int(d, 16) if d else 1)
            return int(n, 16)
        r = 0
        for a in reversed(self._c):
            r = r * v + a
        return self._out(_norm(r)) if isinstance(r, (int, _F)) else r

    subs = __call__

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 + 2*x).derivative(), (x^3).diff()
            (3*x^2 + 2, 3*x^2)
            sage: (x^3).derivative(2), (x^3).derivative(x, 0), (x^3).derivative(x, 2, x)
            (6*x, x^3, 6)

        In the engine (sagebrush.poly.qderivative), refused past its caps.
        """
        k = _derivative_count(args, self._ring.gen(), self._ring._name)
        # (in the engine: sagebrush.poly.qderivative, refused past its caps)
        from _sagebrush_lib import poly
        return _from_tokens(self._ring, poly.qderivative(self._c, int(k), raw=True))

    diff = differentiate = derivative

    def integral(self):
        """The antiderivative with constant term 0.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (3*x^2 + 1).integral()
            x^3 + x

        In the engine (sagebrush.poly.qintegral), refused past its caps.
        """
        from _sagebrush_lib import poly
        return _from_tokens(self._qq_ring(), poly.qintegral(self._c, 0, raw=True))

    def change_ring(self, R):
        """The polynomial with its coefficients converted to the ring R.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 + 3*x + 5).change_ring(QQ)
            x^2 + 3*x + 5
        """
        import _sage_ffsub as S
        refuse = lambda: NotImplementedError("change_ring of a polynomial of degree %d to %r is not supported yet (work)" % (self.degree(), R))
        if R is QQ or R is ZZ:
            # (a word each, charged before any coefficient is visited, by the
            # shared core's budget; daybreak2 LIMIT-F3-2)
            S.charge([S.WORK], len(self._c), refuse)
            if R is QQ:
                return self._ring.change_ring(R)(self._c)
            if any(int(a.denominator) != 1 for a in self._c):
                raise TypeError("no conversion of this rational to integer")
            return self._ring.change_ring(R)([int(a) for a in self._c])
        if isinstance(R, PolynomialRing_):
            return R(self._c)
        import _sage_ff
        if isinstance(R, (_sage_ff.IntegerModRing_, _sage_ff.FiniteField_ext)):
            # (each coefficient reduced, by the shared core: its work, from
            # the coefficients' number and sizes, admitted before any is
            # reduced or copied)
            m = int(R.characteristic())
            fail = lambda c: ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (int(c.denominator) % m, m)
                                               if isinstance(R, _sage_ff.IntegerModRing_) else "division by zero in finite field")
            cs = S.from_rationals(self._c, R, [S.WORK], refuse, fail)
            return _sage_ff.PolynomialRing_ff(R, self._ring._name)(cs)
        import _sage_nfpoly
        if _sage_nfpoly.is_number_field(R):
            return _sage_nfpoly.PolynomialRing_nf(R, self._ring._name)(self._c)
        if isinstance(R, _sage_nfpoly.PolynomialRing_nf_):
            return R(self._c)
        raise NotImplementedError("change_ring to %r" % (R,))

    def map_coefficients(self, f, new_base_ring=None):
        """The polynomial with f applied to each nonzero coefficient (as
        Sage's: a zero stays zero), over new_base_ring (this base ring when
        None).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (3*x^2 + 1).map_coefficients(lambda c: c + 1)
            4*x^2 + 2
        """
        # (each coefficient as an element of this ring, as Sage passes it: an
        # integral one of a polynomial over QQ is QQ's, not an int; astra
        # CORR-F3-1)
        B = self._ring._base
        T = B if new_base_ring is None else new_base_ring
        return _sa().PolynomialRing(T, self._ring._name, _internal=True)([T(f(B(c))) if c else T(0) for c in self._c])

    def monic(self):
        """The polynomial divided by its leading coefficient.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (2*x^2 + 3).monic()
            x^2 + 3/2

        In the engine (sagebrush.poly.qscale), refused past its caps.
        """
        if not self._c:
            # (the zero polynomial has no leading coefficient to divide by,
            # as Sage)
            raise ZeroDivisionError("rational division by zero")
        lc = _F(self.leading_coefficient())
        if lc == 1:
            return Polynomial(self._ring, self._c)
        from _sagebrush_lib import poly
        return _from_tokens(self._qq_ring(), poly.qscale(self._c, 1 / lc, raw=True))

    def _raw(self, c):
        # (a polynomial of this ring from coefficients already normal and
        # trimmed: a shift's million zeros are not renormalized one by one)
        p = Polynomial.__new__(Polynomial)
        p._ring, p._c = self._ring, c
        return p

    def reverse(self, degree=None):
        """x^d self(1/x) for d the degree (or the given one; the terms above
        x^d dropped).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: f = 2 + 4*x + 6*x^2
            sage: f.reverse(), f.reverse(4), f.reverse(1), (x^3).reverse()
            (2*x^2 + 4*x + 6, 2*x^4 + 4*x^3 + 6*x^2, 2*x + 4, 1)
            sage: f.reverse(-1)
            Traceback (most recent call last):
            ...
            ValueError: degree argument must be a nonnegative integer, got -1
            sage: try:
            ....:     f.reverse(10^12)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        if self._ring._base is QQ and degree is not None:
            # (QQ's: degree as a C int, reverse(1/2) is reverse(0); -1
            # reverses no terms, less is refused as an unsigned long)
            degree = int(degree)
            if degree < -1:
                raise OverflowError("can't convert negative value to unsigned long")
            if degree == -1:
                return self._raw([])
        d = _reverse_degree(degree, self.degree())
        return self._raw(_reversed_coeffs(self._c, d, 0, "The reverse of degree %d of a polynomial" % d))

    def truncate(self, n):
        """The terms of degree less than n.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: f = 2 + 4*x + 6*x^2
            sage: f.truncate(2), f.truncate(0), f.truncate(-1), f.truncate(9)
            (4*x + 2, 0, 0, 6*x^2 + 4*x + 2)
        """
        n = _c_long(n)
        return self._raw(self._c[:n] if n > 0 else [])

    def shift(self, n):
        """self x^n (n < 0: the terms of degree at least -n, divided by
        x^-n).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: f = 2 + 4*x + 6*x^2
            sage: f.shift(2), f.shift(-1), f.shift(-5)
            (6*x^4 + 4*x^3 + 2*x^2, 6*x + 4, 0)
            sage: try:
            ....:     f.shift(10^12)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        if isinstance(n, _F) and n.denominator != 1:
            # (Sage's, from its coefficient list times the rational)
            raise TypeError("unsupported operand parent(s) for *: '<class 'list'>' and 'Rational Field'")
        n = int(n)
        return self._raw(_shifted_coeffs(self._c, n, 0, "%s^%d times a polynomial of degree %d" % (self._ring._name, n, self.degree())))

    def content(self):
        """The gcd of the coefficients (over ZZ), as Sage's content().

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (6*x^2 + 4*x + 2).content()
            2
        """
        from math import gcd
        g = 0
        for a in self._c:
            if self._ring._base is ZZ:
                g = gcd(g, a)
        return g if self._ring._base is ZZ else _F(1)

    def _integral(self):
        """(d, the integer coefficients of d * self): over ZZ the coefficients
        themselves; over QQ the engine's (sagebrush.poly.qclear: d the lcm
        of the nonzero coefficients' denominators)."""
        if self._ring._base is ZZ:
            return 1, list(self._c)
        from _sagebrush_lib import poly
        return poly.qclear(self._c)

    def gcd(self, other):
        """The gcd: monic over QQ; over ZZ with positive leading coefficient
        and the gcd of the contents (as Sage).  Modular, in the engine
        (sagebrush.poly.gcd).  Exception, as in Sage: over ZZ, gcd(0, f) and
        gcd(f, 0) are f itself, whatever the sign of its leading coefficient.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 - 1).gcd(x^2 + 2*x + 1)
            x + 1
        """
        # (a number as the constant of its parent's ring, classified without
        # running any of its hooks: gcd(5t, 5) is 5 in ZZ[t], as Sage)
        o = self._coerce(other)
        if o is None:
            raise TypeError("unsupported operand for gcd")
        over_zz = self._ring._base is ZZ and o._ring._base is ZZ
        if not self._c or not o._c:
            # Sage returns the other one unchanged (monic over QQ)
            a = o if not self._c else self
            if over_zz or not a._c:
                return Polynomial(self._ring if over_zz else a._ring, a._c)
            return a.change_ring(QQ).monic()
        from _sagebrush_lib import poly
        da, ca = self._integral()
        db, cb = o._integral()
        g = poly.gcd(ca, cb)
        if over_zz:
            return Polynomial(self._ring, g)
        return Polynomial(self._qq_ring(), g).monic()

    def xgcd(self, other):
        """(g, s, t) with g = s self + t other, as Sage's: over QQ g is the
        monic gcd (0 for two zeros, with s = t = 0).  Over ZZ, for coprime
        polynomials g is their resultant; otherwise the QQ answer times the
        least common denominator of its coefficients; with a zero operand the
        other one as it is; for two constants the integers' xgcd.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (2 + 4*x + 6*x^2).xgcd(x + 1), (x^2 - 1).xgcd(x^2 + 2*x + 1)
            ((4, 1, -6*x + 2), (2*x + 2, -1, 1))
            sage: S.<y> = QQ[]
            sage: (2 + 4*y + 6*y^2).xgcd(y + 1), (2 + 4*y + 6*y^2).xgcd(S(0)), S(0).xgcd(S(0))
            ((1, 1/4, -3/2*y + 1/2), (y^2 + 2/3*y + 1/3, 1/6, 0), (0, 0, 0))
            sage: R(0).xgcd(R(0)), R(6).xgcd(R(-4)), parent(R(0).xgcd(x)[1])
            ((0, 0, 1), (2, 1, 1), Integer Ring)
        """
        o = self._coerce(other)
        if o is None:
            raise TypeError("xgcd of %r and %r" % (self, other))
        over_zz = self._ring._base is ZZ and o._ring._base is ZZ
        R = self._ring if over_zz else self._qq_ring()
        if over_zz and (not self._c or not o._c):
            # (Sage's: the cofactors are integers here, not polynomials)
            I = _sa().Integer
            return (self, I(1), I(0)) if self._c else (o, I(0), I(1))
        if not self._c and not o._c:
            return R(0), R(0), R(0)
        if over_zz and len(self._c) == 1 and len(o._c) == 1:
            # (Sage's: the integers' xgcd, three integers)
            return _sa().Integer(self._c[0]).xgcd(o._c[0])
        # the extended Euclidean algorithm over QQ, made monic
        Q = self._qq_ring()
        r0, r1 = Polynomial(Q, self._c), Polynomial(Q, o._c)
        s0, s1, t0, t1 = Q(1), Q(0), Q(0), Q(1)
        while r1._c:
            q, r = r0.quo_rem(r1)
            r0, r1 = r1, r
            s0, s1 = s1, s0 - q * s1
            t0, t1 = t1, t0 - q * t1
        u = 1 / _F(r0._c[-1])
        g, s, t = r0 * u, s0 * u, t0 * u
        if not over_zz:
            return g, s, t
        if g.degree() == 0:
            # coprime: the Bezout relation of the resultant
            k = self.resultant(o)
            return R(k), R([int(_F(c) * k) for c in s._c]), R([int(_F(c) * k) for c in t._c])
        from math import lcm
        L = 1
        for c in g._c + s._c + t._c:
            L = lcm(L, _F(c).denominator)
        return tuple(R([int(_F(c) * L) for c in p._c]) for p in (g, s, t))

    def lcm(self, other):
        """The least common multiple.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 - 1).lcm(x^2 + 2*x + 1)
            x^3 + x^2 - x - 1
        """
        return (self * other).quo_rem(self.gcd(other))[0]

    def resultant(self, other):
        """The resultant, by the Euclidean algorithm over QQ.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 - 2).resultant(x^2 - 3)
            1
            sage: (2 + 4*x + 6*x^2).resultant(2), R(0).resultant(x)
            (4, 0)
        """
        o = self._coerce(other)
        if o is None:
            raise TypeError("resultant of %r and %r" % (self, other))
        a, b = self.change_ring(QQ), o.change_ring(QQ)
        res = _F(1) if a and b else _F(0)
        while res and b.degree() > 0:
            r = a.quo_rem(b)[1]
            if not r:
                res = _F(0)
                break
            m, n, k = a.degree(), b.degree(), r.degree()
            res *= (-1) ** (m * n) * _F(b.leading_coefficient()) ** (m - k)
            a, b = b, r
        if res and b.degree() == 0:
            res *= _F(b.leading_coefficient()) ** a.degree()
        # (in QQ when either polynomial is over QQ, as Sage's)
        return _norm(res) if self._ring._base is ZZ and o._ring._base is ZZ else _qq_coeff(_norm(res))

    def discriminant(self):
        """The discriminant.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 + x + 1).discriminant(), (x^3 - 2).discriminant()
            (-3, -108)
            sage: R(0).discriminant(), R(3).discriminant()
            (0, 0)
        """
        n = self.degree()
        if n < 1:
            # (a constant's, zero's included: 0 in the base ring, as Sage's)
            return self._out(0)
        r = _F(self.resultant(self.derivative())) / _F(self.leading_coefficient())
        return self._out(_norm((-1) ** (n * (n - 1) // 2) * r))

    def pseudo_quo_rem(self, other):
        """(Q, R) with d^e self = Q other + R, d the leading coefficient of
        other and e = deg self - deg other + 1 (Sage's pseudo-division: over
        ZZ no fraction is made; e < 0 divides by d^-e, over QQ).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (2 + 4*x + 6*x^2).pseudo_quo_rem(2*x + 1), (x^3 + 1).pseudo_quo_rem(2*x + 1)
            ((12*x + 2, 6), (4*x^2 - 2*x + 1, 7))
            sage: (2*x + 1).pseudo_quo_rem(2 + 4*x + 6*x^2), x.pseudo_quo_rem(2*x^3 + 1)
            ((0, 2*x + 1), (0, 1/2*x))
            sage: x.pseudo_quo_rem(0)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: Pseudo-division by zero is not possible

        The coefficients grow with e: the work is admitted by the memory
        guard first::

            sage: try:
            ....:     x.shift(10^6).pseudo_quo_rem(2^64*x + 1)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__, e.allowance_for)
            SagebrushMemoryError one polynomial
        """
        o = self._coerce(other)
        if o is None:
            raise TypeError("unsupported operand parent(s) for -: '%r' and '%r'" % (self._ring, _sa().parent(other)))
        if not o._c:
            raise ZeroDivisionError("Pseudo-division by zero is not possible")
        _pseudo_admit(self._c, o._c)
        Q, R, e = _pseudo_divide([_F(a) for a in self._c], [_F(a) for a in o._c], _F(0))
        d = _F(o._c[-1])
        q = d ** e
        ring = self._ring if self._ring._base is ZZ and o._ring._base is ZZ and e >= 0 else self._qq_ring()
        return Polynomial(ring, [c * q for c in Q]), Polynomial(ring, [c * q for c in R])

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring,
        the largest k with p^k dividing self (over ZZ, in ZZ[x]).  The zero
        polynomial's is +Infinity.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: ((x + 1)^3).valuation(x + 1), (x^2*(x + 1)).valuation(), R(0).valuation()
            (3, 2, +Infinity)
            sage: ((x + 1)^3).valuation(2*x + 2), ((2*x + 2)^3).valuation(2*x + 2)
            (0, 3)
            sage: ((x + 1)^3).valuation(R(2))
            Traceback (most recent call last):
            ...
            ArithmeticError: The polynomial, p, must be non-constant.
        """
        if p is None:
            return _x_valuation(self._c)
        p = _valuation_arg(self, p, lambda P: isinstance(P, PolynomialRing_) and P._name == self._ring._name
                           and P._base is ZZ)
        Q = self._qq_ring()

        def quotient(g, h):
            q, r = Polynomial(Q, g._c).quo_rem(Polynomial(Q, h._c))
            if r._c or (self._ring._base is ZZ and any(not isinstance(a, int) for a in q._c)):
                return None
            return Polynomial(self._ring, q._c)
        return _factor_valuation(self, p, "division by zero polynomial", quotient)

    def newton_slopes(self, p, lengths=False):
        """The p-adic valuations of the roots, from the Newton polygon of the
        coefficients' valuations (PARI's newtonpoly, as Sage): one per root,
        segments left to right; with lengths=True [(slope, length)].  A zero
        root's is +Infinity, which only the lengths form can give.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (25 + 5*x + x^2).newton_slopes(5), (125 + 5*x^2 + x^5).newton_slopes(5, lengths=True)
            ([1, 1], [(1, 2), (1/3, 3)])
            sage: (x^2/5 + 1).newton_slopes(5), (x^3 + 5*x^2).newton_slopes(5, lengths=True)
            ([1/2, 1/2], [(+Infinity, 2), (1, 1)])
        """
        if len(self._c) <= 1:
            return []
        q = _pari_prime(p)
        return _newton_slopes([_vq(a, q) if a else None for a in self._c], lengths)

    # ---- factoring
    def factor(self):
        """The factorization into irreducibles, as Sage: over ZZ the content's
        primes and primitive factors with positive leading coefficients; over
        QQ a rational unit and monic factors.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^4 - 1).factor()
            (x - 1) * (x + 1) * (x^2 + 1)
            sage: (2*x^2 - 2).factor()
            2 * (x - 1) * (x + 1)
            sage: (x^6 - 1).factor()
            (x - 1) * (x + 1) * (x^2 - x + 1) * (x^2 + x + 1)
        """
        if not self._c:
            raise ArithmeticError("factorization of 0 is not defined")
        from _sagebrush_lib import poly
        sa = _sa()
        if self._ring._base is ZZ:
            content, fs = poly.factor(self._c) if self.degree() > 0 else (self._c[0], [])
            items = [(Polynomial(self._ring, g), e) for g, e in fs]
            unit = 1 if content > 0 else -1
            if self.degree() == 0:
                # the prime factors of a constant are part of the factorization
                # (list(F) and the product of F agree with what it prints)
                # (printed as Sage prints the integer factorization: 2^2 * 3)
                cf = sa.factor(abs(content)) if abs(content) > 1 else None
                return PolyFactorization([(p, e) for p, e in (cf or [])], unit, constant=cf, constant_value=1)
            for p, e in (sa.factor(abs(content)) if abs(content) > 1 else []):
                items.append((p, e))
            return PolyFactorization(items, unit)
        d, c = self._integral()
        content, fs = poly.factor(c) if self.degree() > 0 else (c[0], [])
        items = []
        unit = _F(content) / d
        for g, e in fs:
            lc = g[-1]
            unit *= _F(lc) ** e
            # (each factor made monic in the engine: qpoly_scale by 1/lc)
            items.append((_from_tokens(self._ring, poly.qscale(g, _F(1, lc), raw=True)), e))
        return PolyFactorization(items, _norm(unit), field=True)

    def is_irreducible(self):
        """Whether the polynomial is irreducible.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 + 1).is_irreducible(), (x^2 - 1).is_irreducible()
            (True, False)
            sage: R(0).is_irreducible(), R(3).is_irreducible(), ZZ['x'](3).is_irreducible()
            (False, False, True)
        """
        if not self._c:
            # (zero is not irreducible, as Sage's: not refused as factor(0) is)
            return False
        f = self.factor()
        if self._ring._base is QQ:
            return len(f) == 1 and f[0][1] == 1
        return len(f) == 1 and f[0][1] == 1 and f.unit() in (1, -1)

    def galois_group(self, pari_group=False, algorithm=None, proof=None):
        """The Galois group of this irreducible polynomial over QQ (degree at
        most 13, or 17, 19, 23), as Sage's TransitiveGroup(n, k), computed by Sagebrush's
        engine/galois (Frobenius cycle types, then Stauduhar's descent with
        p-adic roots).  G.proven says whether every step was proven; by
        default the cheap steps are, with proof=True all of them.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 - 2).galois_group()
            Transitive group number 2 of degree 3
            sage: (x^5 - x - 1).galois_group()
            Transitive group number 5 of degree 5
            sage: (x^4 + 1).galois_group().order()
            4
        """
        d, c = self._integral()
        from sage_permgroup import galois_group
        return galois_group(c, proof=proof)

    def is_squarefree(self):
        """Whether the polynomial has no repeated factor.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 - 1).is_squarefree(), ((x - 1)^2).is_squarefree()
            (True, False)
            sage: S.<y> = ZZ[]
            sage: (4*y).is_squarefree(), S(4).is_squarefree(), (6*y).is_squarefree(), (4*x).is_squarefree()
            (False, False, True, True)
        """
        if self == 0:
            # (as Sage: over a field the zero polynomial is squarefree, over
            # ZZ it is not)
            base = self._ring._base
            return base is not ZZ and bool(getattr(base, "is_field", lambda: False)())
        if self._ring._base is ZZ:
            # over ZZ the content counts: 4x = 2^2 x is not squarefree (the
            # second review's R2-POL-F3); over a field it is a unit
            return all(e == 1 for _, e in self.factor())
        return all(e == 1 for _, e in self.factor() if isinstance(_, Polynomial))

    def squarefree_decomposition(self):
        """The square-free decomposition, as Sage's: one factor for each
        exponent, by the exponent; over QQ monic ones, the leading
        coefficient in the factor of exponent 1 (else the unit); over ZZ
        primitive ones with positive leading coefficients, the content and
        sign the unit.  By Yun's algorithm (gcds, no factoring).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: ((x - 1)^2*(2*x + 1)*(x^2 + 1)^3).squarefree_decomposition()
            (2*x + 1) * (x - 1)^2 * (x^2 + 1)^3
            sage: (3*(x - 1)^2/7).squarefree_decomposition(), R(-5).squarefree_decomposition()
            ((3/7) * (x - 1)^2, -5)
            sage: S.<y> = ZZ[]
            sage: F = (-6*(y + 1)^2*(y^2 - 3)).squarefree_decomposition(); F
            (-6) * (y^2 - 3) * (y + 1)^2
            sage: F.unit(), list(F)
            (-6, [(y^2 - 3, 1), (y + 1, 2)])
            sage: ((2*y + 1)^2*(3*y - 1)).squarefree_decomposition()
            (3*y - 1) * (2*y + 1)^2
            sage: (3/7*x*(x + 1)^2).squarefree_decomposition(), (-3*x*(x + 1)^2).squarefree_decomposition()
            (3/7*x * (x + 1)^2, (-3*x) * (x + 1)^2)
            sage: F = S(0).squarefree_decomposition(); F, F.unit(), list(F)
            (0, 0, [])
            sage: R(0).squarefree_decomposition()
            Traceback (most recent call last):
            ...
            ValueError: square-free decomposition not defined for zero polynomial
        """
        if not self._c:
            if self._ring._base is ZZ:
                # (as Sage's: over ZZ, 0 is the empty decomposition with unit 0)
                return PolyFactorization([], _norm(0), field=True, by_exponent=True)
            raise ValueError("square-free decomposition not defined for zero polynomial")
        lc = _F(self._c[-1])
        parts = []
        if self.degree() > 0:
            # (Yun's algorithm over QQ, on the monic polynomial: f = prod a_i^i
            # with b_1 = f/gcd(f, f'), and a_i = gcd(b_i, b_i' ... ) as below)
            Q = self._qq_ring()
            f = Polynomial(Q, [_F(a) / lc for a in self._c])
            fp = f.derivative()
            a = f.gcd(fp)
            b, c = f.quo_rem(a)[0], fp.quo_rem(a)[0]
            d = c - b.derivative()
            i = 1
            while b.degree() > 0:
                g = b.gcd(d)
                if g.degree() > 0:
                    parts.append((g, i))
                b = b.quo_rem(g)[0]
                d = d.quo_rem(g)[0] - b.derivative()
                i += 1
        unit = lc
        if self._ring._base is ZZ:
            items = []
            for g, e in parts:
                # (primitive, the leading coefficient positive: that of the
                # monic factor's integral multiple, divided by its content)
                _, cg = g._integral()
                from math import gcd
                k = 0
                for a in cg:
                    k = gcd(k, a)
                h = Polynomial(self._ring, [a // k for a in cg])
                unit /= _F(h._c[-1]) ** e
                items.append((h, e))
        else:
            items = parts
            if parts and parts[0][1] == 1:
                g = parts[0][0]
                items = [(Polynomial(g._ring, [_F(a) * lc for a in g._c]), 1)] + parts[1:]
                unit = _F(1)
        return PolyFactorization(items, _norm(unit), field=True, by_exponent=True)

    def roots(self, ring=None, multiplicities=True):
        """The roots in the base ring (or `ring`, ZZ or QQ): [(root, m)].

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: ((x - 1)^2 * (x + 1/2)).roots()
            [(-1/2, 1), (1, 2)]
            sage: (x^2 - 2).roots(), (x^2 - 2).roots(multiplicities=False)
            ([], [])
            sage: sorted((x^2 - 2).roots(QuadraticField(2, 'a')), key=str)
            [(-a, 1), (a, 1)]

        In a finite field, as the polynomial over it::

            sage: (x^2 - 1).roots(ring=GF(5)), (x^2 + 1).roots(GF(9, 'c'), multiplicities=False)
            ([(4, 1), (1, 1)], [2*c + 2, c + 1])
            sage: ZZ['x'](0).roots(GF(5))
            Traceback (most recent call last):
            ...
            ValueError: roots of 0 are not defined
        """
        R = ring if ring is not None else self._ring._base
        sa = _sa()
        import _sage_ff
        import _sage_qqbar
        if not self._c:
            # (Sage's refusals of the zero polynomial's roots, by the
            # coefficient ring and the target; in a finite field the
            # polynomial over it refuses)
            if self._ring._base is ZZ or R is ZZ:
                raise ValueError("roots of 0 are not defined")
            if R is QQ or type(R).__name__ == "NumberField_absolute":
                raise NotImplementedError("root finding for this polynomial not implemented")
            if R is _sage_qqbar.QQbar:
                raise ValueError("square-free decomposition not defined for zero polynomial")
            if R is _sage_qqbar.AA:
                return []
        if _sage_ff._is_ff_base(R):
            return self.change_ring(R).roots(multiplicities=multiplicities)
        if R is QQ and self._ring._base is ZZ:
            # (in the order of the factors over QQ, monic: x + 1/2 before x + 3)
            return self.change_ring(QQ).roots(multiplicities=multiplicities)
        if type(R).__name__ == "NumberField_absolute" and self._ring._base in (ZZ, QQ):
            # in a number field K: those of the polynomial over K (they were
            # always [], the rational roots' path)
            return R[self._ring._name](self).roots(multiplicities=multiplicities)
        if (R is _sage_qqbar.QQbar or R is _sage_qqbar.AA) and self._ring._base in (ZZ, QQ):
            # QQbar / AA: exact roots, real ones first (increasing), then the
            # others by real and imaginary part, as Sage lists them
            import _sage_qqbar
            T = _sage_qqbar.AlgebraicReal if R is _sage_qqbar.AA else _sage_qqbar.AlgebraicNumber
            out = []
            for g, e in self.factor():
                if isinstance(g, Polynomial):
                    for r in _sage_qqbar._roots_of(_sage_qqbar._primitive(g.list()), _sage_qqbar.AlgebraicNumber):
                        if r._is_real_gen():
                            out.append((T(r._gen, r._c, r._civ), e))
                        elif T is _sage_qqbar.AlgebraicNumber:
                            out.append((r, e))
            out.sort(key=lambda t: (0, float(t[0]._approx(20)[0]), 0) if t[0]._is_real_gen() else (1, float(t[0]._approx(20)[0]), float(t[0]._approx(20)[1])))
            return out if multiplicities else [r for r, _ in out]
        if R is sa.RR or R is getattr(sa, "CC", None):
            from _sage_matrix import numeric_roots
            out = numeric_roots(self.list(), R)
            return out if multiplicities else [r for r, _ in out]
        if R not in (ZZ, QQ):
            # (any other ring got the rational roots: [] for a number field)
            raise NotImplementedError("roots in %s are not available in sagebrush yet" % (R,))
        out = []
        for g, e in self.factor():
            if isinstance(g, Polynomial) and g.degree() == 1:
                r = _F(-g[0]) / _F(g[1])
                if R is ZZ and r.denominator != 1:
                    continue
                out.append((_norm(r), e))
        return out if multiplicities else [r for r, _ in out]


def _latex_factorization(factors, unit=None, bare_unit=False):
    """latex() of a factorization, as Sage writes it: the factors joined by
    \\cdot, a factor of several terms in plain parentheses (even alone), an
    exponent other than 1 braced, and a unit other than 1 first, in
    \\left( \\right) (bare_unit: as is, for integers' -1).  factors are
    (LaTeX, exponent) pairs; unit is the unit's LaTeX, or None for 1.

    EXAMPLES::

        sage: from _sage_poly import _latex_factorization  # sagebrush only
        sage: _latex_factorization([("x", 10), ("x + 1", 15)], "6")
        '\\\\left(6\\\\right) \\\\cdot x^{10} \\\\cdot (x + 1)^{15}'
    """
    parts = []
    for s, e in factors:
        if " + " in s or " - " in s:
            s = "(%s)" % s
        parts.append(s if e == 1 else "%s^{%d}" % (s, e))
    if unit is not None:
        parts.insert(0, unit if bare_unit else "\\left(%s\\right)" % unit)
    return " \\cdot ".join(parts)


def _latex_univariate(terms, name):
    """latex() of a univariate polynomial from its (coefficient LaTeX,
    coefficient has several terms, exponent) terms, highest first, as Sage
    writes it: x^{10} + 3 x^{2} + \\left(a + 1\\right) x + 5, every exponent
    braced, a coefficient of several terms in \\left( \\right).

    EXAMPLES::

        sage: from _sage_poly import _latex_univariate  # sagebrush only
        sage: _latex_univariate([("1", False, 10), ("a + 1", True, 1), ("5", False, 0)], "x")
        'x^{10} + \\\\left(a + 1\\\\right) x + 5'
    """
    v = _latex_variable_name(name)
    out = []
    for s, compound, i in terms:
        if i == 0:
            out.append(s)
            continue
        mono = v if i == 1 else "%s^{%d}" % (v, i)
        if s == "1":
            out.append(mono)
        else:
            out.append("%s %s" % ("\\left(%s\\right)" % s if compound else s, mono))
    return " + ".join(out).replace("+ -", "- ") if out else "0"


class PolyFactorization(list):
    """[(factor, exponent)] with a unit, printed as Sage prints the
    factorization of a polynomial.

    EXAMPLES::

        sage: R.<x> = ZZ[]
        sage: F = (2*x^2 - 2).factor(); F
        2 * (x - 1) * (x + 1)
        sage: list(F), F.unit()
        ([(2, 1), (x - 1, 1), (x + 1, 1)], 1)
    """

    def __init__(self, items, unit=1, field=False, constant=None, constant_value=None, by_exponent=False):
        # Sage's order: degree, then exponent, then the factor (a square-free
        # decomposition's, one factor for each exponent: by the exponent)
        def key(it):
            f, e = it
            if by_exponent:
                return e
            if isinstance(f, Polynomial):
                return (f.degree(), e, [_F(a) for a in reversed(f._c)])
            return (0, e, [_F(f)])
        super().__init__(sorted(items, key=key))
        self._unit = unit
        self._field = field
        self._constant = constant
        self._cv = constant_value

    def unit(self):
        """The unit (constant) factor.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (-3*x^2 + 3).factor().unit()
            -1
        """
        return self._unit

    def prod(self):
        """The product of the factorization: value() (as Sage's prod(F)).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: f = -3*x^2 + 3; f.factor().prod(), prod(f.factor())
            (-3*x^2 + 3, -3*x^2 + 3)
        """
        return self.value()

    def value(self):
        """The product of the factorization.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (-3*x^2 + 3).factor().value()
            -3*x^2 + 3
        """
        v = self._unit if self._cv is None else self._unit * self._cv
        for f, e in self:
            v = f ** e * v
        return v

    expand = value

    def __repr__(self):
        if self._constant is not None or (self._cv is not None and not self):
            s = repr(self._constant) if self._constant is not None else ""
            if self._unit == -1:
                return "-" + s if s else "-1"
            return s or "1"

        # Sage's Factorization._repr_: parenthesize compound factors unless
        # the factorization is a lone factor to the first power with unit 1.
        paren = len(self) > 1 or self._unit != 1

        def term(f, e):
            s = repr(f)
            # (a sign or a space only, as Sage's: 3/7*x * (x + 1)^2, (-3*x) * (x + 1)^2)
            if (e != 1 or paren) and any(c in s for c in "+- "):
                s = "(%s)" % s
            return s if e == 1 else "%s^%d" % (s, e)

        parts = [term(f, e) for f, e in self]
        if self._field:
            # (a lone unit prints bare, as Sage's: -5, not (-5))
            if self._unit != 1 and parts:
                parts.insert(0, "(%r)" % (self._unit,))
        elif self._unit == -1:
            parts.insert(0, "(-1)")
        return " * ".join(parts) if parts else repr(self._unit)

    __str__ = __repr__

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: R.<x> = QQ[]; latex((-2*x^10*(x + 1)^15).factor())
            \\left(-2\\right) \\cdot x^{10} \\cdot (x + 1)^{15}
            sage: S.<s> = ZZ[]; latex((-s^2 + 1).factor()), latex((s + 1).factor())
            (\\left(-1\\right) \\cdot (s - 1) \\cdot (s + 1), (s + 1))
        """
        from _sage_expr import latex
        if self._constant is not None or (self._cv is not None and not self):
            return str(latex(self._constant)) if self._constant is not None else ("-1" if self._unit == -1 else "1")
        if not self:
            return str(latex(self._unit))
        return _latex_factorization([(str(latex(f)), e) for f, e in self],
                                    None if self._unit == 1 else str(latex(self._unit)))


import _sage_frac as _frac
_frac._install_ring_extras(PolynomialRing_)
