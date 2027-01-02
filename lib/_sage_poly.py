"""Univariate polynomials over ZZ and QQ, as in Sage: PolynomialRing(ZZ, 'x'),
ZZ['x'], R.<x> = QQ[]; arithmetic, evaluation, gcd, resultants, roots and
factorization (sagebrush.poly: the Rust engine's Zassenhaus factoring),
printed as Sage prints them.  Dense, coefficients constant term first."""

from fractions import Fraction as _F
import re as _re
import _parents
# (Sage's sage.structure.coerce_exceptions.CoercionException and
# sage.categories.pushout.pushout, served to Sage's module paths)
from _parents import CoercionException, member as _member, pushout, value_member as _value_member, _is_expression, _is_real, _finite
import sys as _sys


def _sa():
    import sage_all
    return sage_all


def _norm(c):
    """A coefficient as an int when integral, else a Sage Rational."""
    if isinstance(c, int):
        return int(c)
    f = c if isinstance(c, _F) else _F(c._rational_() if type(c).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement") else c)
    if f.denominator == 1:
        return _sa().Integer(f.numerator)
    return _sa().Rational._from_coprime_ints(f.numerator, f.denominator)


def _rational(c):
    """The int or fraction c in QQ, an integral one too: 5 // 3 is 5/3 there."""
    f = _F(c)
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
    return type(x) is Polynomial  # (a subclass is declined: its hooks could run)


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


def _poly_repr(coeffs, name, atomic=True):
    """A polynomial with coefficients coeffs (constant first), as Sage prints
    it (Polynomial._repr): highest degree first, unit coefficients dropped,
    non-atomic coefficients with several terms in parentheses."""
    s = " "
    m = len(coeffs)
    for n in range(m - 1, -1, -1):
        c = coeffs[n]
        if c == 0 or (isinstance(c, str) and c == "0"):
            continue
        if s != " ":
            s += " + "
        x = y = c if isinstance(c, str) else repr(c)
        if y.startswith("-"):
            y = y[1:]
        if not atomic and n > 0 and ("+" in y or "-" in y):
            x = "(%s)" % x
        if n > 1:
            v = "*%s^%s" % (name, n)
        elif n == 1:
            v = "*%s" % name
        else:
            v = ""
        s += x + v
    s = s.replace(" + -", " - ")
    s = _re.sub(r" 1\*", " ", s)
    s = _re.sub(r" -1\*", " -", s)
    if s == " ":
        return "0"
    s = s[1:]
    if s.startswith("1*"):
        s = s[2:]
    elif s.startswith("-1*"):
        s = "-" + s[3:]
    return s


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


_NOT_GIVEN = object()


def _takes_no_base(x):
    """Whether Sage converts x to ZZ by a map that takes no base: rationals, integers modulo n, p-adic numbers and
    polynomials."""
    if isinstance(x, (_sa().Rational, Polynomial)):
        return True
    names = {C.__name__ for C in type(x).__mro__ if C.__module__ != "__main__"}
    return not names.isdisjoint(("IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "IntegerMod", "pAdicCappedRelativeElement",
                                 "Polynomial_nf", "MPolynomial", "_TowerPolynomial"))


_RING_ELEMENTS = frozenset(("IntegerMod", "IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "FiniteFieldElement", "Polynomial_ff", "PolynomialInexact",
                            "MPolynomial", "FractionFieldElement", "MFraction"))


class _Ring:
    """ZZ and QQ, which also make polynomial rings: ZZ['x']."""

    def __init__(self, name, field):
        self._name = name
        self._field = field

    def __repr__(self):
        return self._name

    def __call__(self, x=_NOT_GIVEN, *base, **kw):
        """Convert x into the ring (ZZ(x, base) as Integer(x, base)).

        EXAMPLES::

            sage: ZZ(7), QQ(3/6), QQ('2/3'), ZZ(4/2)
            (7, 1/2, 2/3, 2)

        ZZ lifts an element of the prime field of GF(q); a constant
        polynomial or fraction is its value, as in Sage::

            sage: ZZ(GF(7)(3)), ZZ(GF(49, 'a')(3)), ZZ(GF(7)['y'](3)), QQ(QQ['u, v'](1/2))
            (3, 3, 3, 1/2)
            sage: QQ(GF(49, 'a')(3))
            Traceback (most recent call last):
            ...
            TypeError: unable to convert 3 to a rational
            sage: ZZ(GF(49, 'a').gen())
            Traceback (most recent call last):
            ...
            TypeError: not in prime subfield
        """
        if x is _NOT_GIVEN:
            if "base" in kw and not self._field:
                raise NotImplementedError("ZZ(base=...) without a number")
            x = 0
        given = x
        # (a residue into ZZ is lifted below, to an Integer)
        if (not isinstance(x, (int, _F, float, complex, str)) and type(x).__name__ in _RING_ELEMENTS
                and (self._field or not type(x).__name__.startswith("IntegerMod"))):
            from _sage_frac_more import _constant_value
            x = _constant_value(self, x)
        if isinstance(x, Polynomial):
            if x.degree() > 0:
                raise TypeError("%s is not a constant polynomial" % (x,))
            x = x[0]
        nfp = _sys.modules.get("_sage_nfpoly")
        if nfp is not None and isinstance(x, nfp.Polynomial_nf):
            # (a constant over a number field: its value, as Sage's QQ(R(2)))
            if x.degree() > 0:
                raise TypeError("%s is not a constant polynomial" % (x,))
            x = x[0]
        if type(x) is not int and getattr(type(x), "__float__", None) is _parents._constant_float:
            if base and self._field:
                raise TypeError("QQ(x, base) takes a string or a number, not %r" % type(given).__name__)
            x = _parents._constant_number(x)  # (through rings over other rings, QQ['s']['x'])
        if "base" in kw:
            # (QQ('10', base=2) and ZZ([1, 2], base=10), as Sage takes them)
            base = base + (kw.pop("base"),)
        if self._field:
            if kw:
                raise TypeError("unexpected keyword argument %r" % next(iter(kw)))
            return _sa()._QQ_call(x, *base)
        if kw:
            raise TypeError("unexpected keyword argument %r" % next(iter(kw)))
        if base:
            if len(base) > 1:
                raise TypeError("ZZ() got more than one base")
            if _takes_no_base(given):
                raise NotImplementedError("ZZ(x, base) for an element x of %s" % type(given).__name__)
        if _is_expression(x):
            # (by proof only; Integer(x) also bounds the error of a double)
            return x._integer_()
        # (Sage's conversion: integral reals, whole rationals, strings with a
        # prefix or in a base, None as 0; TypeError otherwise)
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(x, ff.IntegerMod):
            return ff._integer_lift(x.lift())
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
        K = None if isinstance(names, list) else _algebraic_extension(self, names)
        if K is not None:
            return K
        return _bracket_ring(self, names)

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
        if type(x) is int:
            return True
        if isinstance(x, _F):
            return self._field or x.denominator == 1 if type(x) is _F else self._field or x.denominator() == 1
        if self._field:
            if _is_real(x):
                return _finite(x)  # (it is rational, whatever simple fraction QQ(x) is)
            P = _parents.parent_of(x)
            if not isinstance(P, type) and _parents._layer(x)[0] is None and not getattr(P, "is_exact", lambda: True)():
                return _value_member(self, x)
        elif type(x).__name__ in ("FiniteFieldElement", "RealIntervalElement"):
            # (an element of the prime field is an integer's residue; an interval that is one integer)
            if type(x).__name__ == "RealIntervalElement":
                v = x.lower()
                return bool(v == x.upper()) and v in self
            import _sage_ffsub
            return _sage_ffsub.prime_value(x) is not None
        return _member(self, x)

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
        if self is ZZ:
            return _sa().FreeModule(self, n)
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
            # Validate before drawing. Truncating a positive fraction
            # to zero makes a nonzero leading coefficient impossible.
            n = (ZZ(x) or 2) if x is not None else 2
            d = ZZ(y) if x is not None and y is not None else n
            if n < 0 or (x is not None and y is not None and d <= 0):
                raise TypeError("x must be < y")
            num = _r.randint(-n, n)
            den = _r.randint(1, d or 1)
            return _sa()._QQ(num, den)
        if x is None:
            # Sage's default: most often small, |n| with probability ~ 1/|n|
            import math
            k = _r.choice([-2, -1, 0, 1, 2]) if _r.random() < 0.5 else int(-10 * math.log(1 - _r.random())) * _r.choice([-1, 1])
            return _sa().Integer(k)
        if y is None:
            x, y = 0, x
        x, y = int(ZZ(x)), int(ZZ(y))  # (5/2 is refused, as Sage: it was 2)
        if x >= y:
            raise TypeError("x must be < y")
        return _sa().Integer(_r.randrange(x, y))


class IntegerRing_class(_Ring, _parents.Parent):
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

    def _coerce_map_from_(self, S):
        """ZZ from int (Sage's native morphism), bool and NumPy's integer
        types; nothing else coerces in.

        EXAMPLES::

            sage: ZZ.coerce_map_from(int)
            Native morphism:
              From: Set of Python objects of class 'int'
              To:   Integer Ring
            sage: ZZ.has_coerce_map_from(bool), ZZ.has_coerce_map_from(float)
            (True, False)
        """
        # (an int: ZZ's element is the int itself, a NumPy integer's value)
        if S is int:
            return _parents.Map(int, self, int, kind="Native morphism")
        if S is bool or (isinstance(S, type) and _parents._numpy_kind(S) == "int"):
            return _parents.Map(S, self, int)
        return None

    def _get_action_(self, S, op, self_on_left):
        return _parents.coercion_model.sequence_action(self, S, op, self_on_left)

    def ideal(self, *gens):
        """The principal ideal generated by these integers.

        EXAMPLES::

            sage: ZZ.ideal(6, 9), 12 in ZZ.ideal(-4)
            (Principal ideal (3) of Integer Ring, True)
        """
        from math import gcd
        from _sage_frac import PrincipalIdeal
        if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
            gens = gens[0]
        values = (g.gen() if isinstance(g, PrincipalIdeal) and g.ring() is self else self(g)
                  for g in gens)
        return PrincipalIdeal(self, self(gcd(*values)))

    def construction(self):
        """None: ZZ is a base, built from nothing.

        EXAMPLES::

            sage: ZZ.construction() is None
            True
        """
        return None


ZZ = IntegerRing_class("Integer Ring", False)
_parents._ZZ[0] = ZZ
# The largest degree QQ[a] builds: the number field and every qqbar step on
# the way (the hardening review's HARD-EC1-1; degree 16 takes 0.2 s, 32 took 8 s).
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
    import _sage_qqbar
    if isinstance(gens, int) and not isinstance(gens, bool):
        # QQ[2] and QQ[sqrt(4)] (an Integer): a number is not a name, as Sage
        raise ValueError("variable name %r does not start with a letter" % str(gens))
    gs = gens if isinstance(gens, tuple) else (gens,)
    cs = [g for g in gs if (_is_expression(g) and not g.variables())
          or isinstance(g, (_F, _sage_qqbar.AlgebraicNumber))]
    if not cs:
        return None
    bound = _degree_bound(cs[0]) if _is_expression(cs[0]) else None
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
        # a wrong answer: the correctness review's report on ec120478)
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
    if not _is_expression(cs[0]) or not name.isidentifier():
        name = "a"
    import _sage_nf
    try:
        emb = repr(_sage_qqbar.AA(a)) if a._is_real() else repr(a)
        if emb in ("I", "-I"):
            emb = emb[:-1] + "1*I"  # (as Sage prints the embeddings of QQ[I], QQ[-I])
        K = _sage_nf.NumberField_absolute(f, name, emb)
        K._embedding_key = ("real" if a._is_real() else "complex", next(i for i, z in enumerate(K._algebraic_roots()) if z == a))
        K = _sage_nf._unique(K)
        if _is_expression(cs[0]):
            K._generator_expr = cs[0]
        if a._is_real():
            # Retain the exact embedding for ordering roots in this field.
            K._exact_root = _sage_qqbar.AA(a)
        return K
    except (TypeError, ValueError, NotImplementedError) as e:
        # (e.g. a minimal polynomial with non-integral coefficients, as for
        # cos(2*pi/5): Sage's field is defined by x^2 + 1/2*x - 1/4)
        raise NotImplementedError("QQ[%s]: the number field of %s is not available in sagebrush yet (%s)" % (cs[0], f, e)) from None


class RationalField(_Ring, _parents.Parent):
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

    Known difference from Sage, by ruling: an element of Z/nZ or of a finite
    field has no rational value (GF(5)(4) is also -1 and 9), so QQ refuses it
    where Sage 10.10 gives its representative 4; lift() gives that integer::

        sage: try:  # sagebrush only
        ....:     QQ(GF(5)(4))
        ....: except TypeError:
        ....:     print("TypeError")
        TypeError
        sage: try:  # sagebrush only
        ....:     QQ(Zmod(6)(5))
        ....: except TypeError:
        ....:     print("TypeError")
        TypeError
        sage: QQ(GF(5)(4).lift()), QQ(Zmod(6)(5).lift())
        (4, 5)
    """

    def completion(self, p, prec, extras=None):
        """The real completion at infinity, or the p-adic field at a prime."""
        options = {} if extras is None else extras
        if p == _sa().infinity:
            return _sa().RealField(prec, **options)
        return _sa().Qp(p, prec, **options)

    def __reduce__(self):
        # (one QQ: a pickle or a copy of it is QQ itself, as in Sage)
        return "QQ"

    def _coerce_map_from_(self, S):
        """QQ from ZZ (Sage's natural morphism) and int (native); the other
        integer types through ZZ, its declared source.

        EXAMPLES::

            sage: QQ.coerce_map_from(ZZ)
            Natural morphism:
              From: Integer Ring
              To:   Rational Field
            sage: QQ.has_coerce_map_from(QQ['x']), QQ.has_coerce_map_from(float)
            (False, False)
        """
        if S is ZZ:
            return _parents.Map(ZZ, self, _sa().Rational, kind="Natural morphism", injective=True, surjective=False)
        if S is int:
            return _parents.Map(int, self, _sa().Rational, kind="Native morphism")
        return None

    def _get_action_(self, S, op, self_on_left):
        return _parents.coercion_model.sequence_action(self, S, op, self_on_left)

    def construction(self):
        """(FractionField, ZZ): QQ is the fraction field of ZZ.

        EXAMPLES::

            sage: QQ.construction()
            (FractionField, Integer Ring)
        """
        return _parents.FractionField(), ZZ

    def gen(self, i=0):
        """The generator of QQ as a number field, including as a fixed field.

        EXAMPLES::

            sage: QQ.gen(), QQ.gen().parent()
            (1, Rational Field)
        """
        if i != 0:
            raise IndexError("only one generator")
        return self(1)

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
QQ._declare_coercion_source(ZZ)
ZZ._declare_coercion_target(QQ)
ZZ._freeze_coercion_()
QQ._freeze_coercion_()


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


def _inner_ring(f):
    """Whether f's coefficients are polynomials or fractions of them, in which f(2, z=3) and f.subs(z=3) substitute
    as well."""
    return _inner_ring_of(f.base_ring())


def _inner_ring_of(R):
    if type(R).__name__ == "_FractionField":
        R = R.ring()
    return type(R).__name__.startswith(("PolynomialRing", "_TowerRing", "MPolynomialRing"))


def _call_inner(f, args, kwds):
    """f(x, *rest, **kwds) for f over a ring of polynomials, as Sage: rest and the keywords, except f's own
    variable, are given to its coefficients."""
    name = f.parent().variable_name()
    kwds = dict(kwds)
    if args and name in kwds:
        raise TypeError("unsupported mix of keyword and positional arguments")
    if len(args) > 1 and not _inner_ring(f):
        raise TypeError("Wrong number of arguments")
    x, rest = (args[0], args[1:]) if args else (kwds.pop(name, f.parent().gen()), ())
    cs = f.list() or [f.base_ring().zero()]
    value = cs[-1](*rest, **kwds) * x ** 0
    for c in reversed(cs[:-1]):
        value = value * x + c(*rest, **kwds)
    return value


def _degree_index(d):
    # A dense coefficient vector needs an integer length. Even an
    # integral element of QQ is not a valid sequence repeat count.
    import operator
    if isinstance(d, _F):
        raise TypeError("unsupported operand parent(s) for *: '<class 'list'>' and 'Rational Field'")
    return operator.index(d)


def _zero_range(B, args, kwds):
    """Can these options produce only zero, even in a coefficient ring?"""
    if B is QQ:
        # Zero selects the default numerator bound.
        return False
    if B is ZZ:
        x = args[0] if args else kwds.get("x")
        y = args[1] if len(args) > 1 else kwds.get("y")
        if x is None:
            return False
        return int(x) == 1 if y is None else (int(x), int(y)) == (0, 1)
    if hasattr(B, "precision"):
        x = args[0] if args else kwds.get("min", -1)
        y = args[1] if len(args) > 1 else kwds.get("max", 1)
        if B is _sa().RR or B is _sa().RDF:
            x, y = float(x), float(y)
        return x == y == 0
    if args or kwds:
        from _sage_ff import PolynomialRing_ff_
        from _sage_mpoly import MPolynomialRing_
        if isinstance(B, MPolynomialRing_):
            terms = args[1] if len(args) > 1 else kwds.get("terms", 5)
            return int(terms) <= 0
        if isinstance(B, (PolynomialRing_, PolynomialRing_ff_)):
            # The first two positional arguments belong to the inner
            # polynomial sampler, the rest to its coefficient ring.
            degree = args[0] if args else (-1, 2)
            upper = degree[-1] if isinstance(degree, (list, tuple)) and degree else degree
            monic = len(args) > 1 and args[1]
            return upper == -1 or (not monic and _zero_range(B.base_ring(), args[2:], kwds))
    return False


def _random_polynomial(R, degree, monic, args, kwds):
    """Sample the high coefficients conditioned on the degree bound.
    With uniform base samples each allowed vector is equally likely.
    For monics each nonzero leading value maps to the same one.
    """
    if isinstance(degree, (tuple, list)):
        if len(degree) != 2:
            raise ValueError("degree argument must be an integer or a tuple of 2 integers (min_degree, max_degree)")
        lo, hi = map(_degree_index, degree)
        if hi < -1:
            raise ValueError("maximum degree (=%d) must be at least -1" % hi)
        if lo > hi:
            raise ValueError("minimum degree must be less or equal than maximum degree")
    else:
        lo = hi = _degree_index(degree)
        if hi < -1:
            raise ValueError("degree (=%d) must be at least -1" % hi)
    if hi == -1:
        return R(0)
    _admit_terms(hi + 1, "Sampling a polynomial of degree %d" % hi, _EACH_MADE)
    B = R.base_ring()
    if monic:
        lo = max(0, lo)
    source = B.base_ring() if isinstance(B, _frac.QuotientRing_) else B
    if source is QQ:
        for key, param in (("num_bound", "x"), ("den_bound", "y")):
            if key in kwds:
                kwds[param] = kwds.pop(key)
    # A singleton coefficient range containing only zero cannot meet
    # a nonnegative lower bound by rejection sampling.
    only_zero = not B(1) or _zero_range(source, args, kwds)
    if isinstance(B, _frac.QuotientRing_) and not B.degree():
        only_zero = True
    if only_zero:
        B.random_element(*args, **kwds)  # validate even for a monic constant
        if monic and B(1):
            return R.gen() ** lo
        if lo < 0:
            return R(0)
        raise ValueError("no nonzero leading coefficient in this range")
    while True:
        d = hi
        while d >= max(0, lo):
            lead = B.random_element(*args, **kwds)
            if lead or (monic and d == lo == hi):
                return R([B.random_element(*args, **kwds) for _ in range(d)] + [B(1) if monic else lead])
            d -= 1
        if lo < 0:
            return R(0)


from _parents import ParentMethods as _ParentMethods  # Sage's generic parent methods (defaults)
def _numbers(x, B):
    """The coefficients x with symbolic numbers in the ring B (SR(0.1) is 1/10 in QQ, as Sage)."""
    if not any(hasattr(c, "_s") for c in x):
        return x
    from _sage_expr import _in_base
    return [_in_base(B, c) if _is_expression(c) else c for c in x]


def _coefficients(B, x):
    """The entries of x as coefficients over B, each converted as B converts
    it: None is 0, a constant polynomial its constant term, a residue its
    lift where B has characteristic 0.

    TESTS::

        sage: QQ['s']([GF(5)(3), None, ZZ['t'](2)]), GF(5)['s']([None, 1])
        (2*s^2 + 3, s)
        sage: K.<a> = NumberField(polygen(QQ)^2 + 5); K['s']([Zmod(6)(5), a])
        a*s + 5
        sage: QQ['s']([ZZ['t'].gen(), 1])
        Traceback (most recent call last):
        ...
        TypeError: not a constant polynomial
    """
    if isinstance(x, range) and x:
        n = (x[-1] - x.start) // x.step + 1  # (len() of a range stops at 2^63)
        _admit_terms(n, "Converting a range to a polynomial of degree %d" % (n - 1), _EACH_NEW)
    x = list(x)  # (read once: a caller's list may count its reads)
    plain = (int, _F, _sa().Rational) if B is QQ else (int,)
    return [c if type(c) in plain else _coefficient(B, c) for c in _numbers(x, B)]


def _coefficient(B, c):
    ff = _sys.modules.get("_sage_ff")
    if c is None:
        if ff is not None and isinstance(B, ff.FiniteField_ext) and B._p == 2 and B._n >= 16:
            # (the binary fields of 2^16 elements and more convert no None)
            raise TypeError("unable to convert None to an element of %r" % (B,))
        return 0
    name = type(c).__name__
    if name in ("Polynomial", "Polynomial_ff", "Polynomial_nf", "PolynomialInexact", "MPolynomial"):
        if c.degree() > 0:
            if B is ZZ or B is QQ:
                raise TypeError("not a constant polynomial")
            return B(c)
        return _coefficient(B, c.constant_coefficient())
    if type(B).__name__ in ("_AlgebraicRealField", "_AlgebraicField"):
        return c  # (they take no residue and no p-adic number)
    if ff is not None and isinstance(c, ff.IntegerMod) and B.characteristic() == 0:
        return B(c.lift())
    if name == "pAdicCappedRelativeElement" and B.characteristic() == 0:
        return ZZ(c) if B is ZZ else B(QQ(c))
    return _ring_coefficient(B, c) if B is ZZ or B is QQ else c


def _series_list(x, R):
    """The coefficients of the power series x, for the polynomial ring R; a
    Laurent series converts into none, not even a constant one, as in Sage.

    A coefficient ring with no way into R's is refused, as Sage refuses it::

        sage: t = PowerSeriesRing(GF(5), 't').gen(); u = PowerSeriesRing(SR, 't').gen()
        sage: for R, f in ((AA['x'], t), (QQbar['x'], t), (GF(25, 'a')['x'], u), (AA['x'], 0*t)):
        ....:     try: print(R(f))
        ....:     except TypeError: print("TypeError")
        TypeError
        TypeError
        TypeError
        0
    """
    S, K = x.parent(), R.base_ring()
    B, name = S._base, type(S._base).__name__
    ext, padic = type(K).__name__ == "FiniteField_ext", name.startswith("pAdic")
    algebraic, p = K is _sa().AA or K is _sa().QQbar, _parents._ring_characteristic(B)
    if (S._laurent or padic and (algebraic or ext) or any(x._c) and (
            algebraic and (padic or p) or ext and (B is _sa().SR or name == "_FractionField")
            or name == "_FractionField" and p and not K.characteristic())):
        raise TypeError("unable to convert %r to an element of %r" % (x, R))
    if name in ("_FractionField", "_TowerRing") and K is not B:
        return [_constant_value(c) for c in x.list()]
    return x.list()


def _constant_value(c):
    """The number a constant polynomial in several levels, or fraction, is; c itself if it isn't constant."""
    f = c
    while True:
        name = type(f).__name__
        if name == "FractionFieldElement" and f._den.degree() == 0 and f._num.degree() <= 0:
            n, d = f._num[0], f._den[0]
            return n if d == 1 else QQ(n) / d if isinstance(n, int) else n / d
        if name not in ("_TowerPolynomial", "Polynomial", "Polynomial_ff", "Polynomial_nf") or f.degree() > 0:
            return c if name in ("_TowerPolynomial", "Polynomial", "Polynomial_ff", "Polynomial_nf", "FractionFieldElement") else f
        f = f[0]


def _symbolic_poly(x, ring):
    """A symbolic expression or function x as a polynomial in ring; None for any other x.

    A fraction that reduces to a polynomial is one over every base::

        sage: Zmod(6)['x']((x^2 - 1)/(x - 1)), Qp(5, 2)['x']((x^2 - 1)/(x - 1))  # sagebrush only (Sage: TypeError)
        (x + 1, (1 + O(5^2))*x + 1 + O(5^2))
        sage: try:  # sagebrush only
        ....:     QQ['x'](x^(2^21))
        ....: except MemoryError as e:
        ....:     print(e.need_bytes)
        16777224
    """
    if not hasattr(x, "_s") and type(x).__name__ != "SymbolicFunction":
        return None  # (without loading the symbolic module)
    from _sage_expr import _callable, _expr, _in_ring
    return _in_ring(_expr(x), ring) if _is_expression(x) or _callable(x) else None


class PolynomialRing_(_ParentMethods):
    """Univariate Polynomial Ring in x over ZZ or QQ.

    EXAMPLES::

        sage: R = PolynomialRing(ZZ, 'x'); R
        Univariate Polynomial Ring in x over Integer Ring
    """

    def __init__(self, base, name, sparse=False, implementation=None):
        self._base = base
        self._name = name
        self._sparse = sparse
        self._implementation = implementation

    def _repr_name(self):
        # the variable's name in printed polynomials (Magma mode's rings
        # override it: lib/_magma.py _MPolyRingZQ)
        return self._name

    def __repr__(self):
        if self._name == "$.1":
            return "Univariate Polynomial Ring over %r" % (self._base,)
        prefix = "Sparse " if self._sparse else ""
        suffix = " (using NTL)" if self._implementation == "NTL" else ""
        return "%sUnivariate Polynomial Ring in %s over %r%s" % (prefix, self._name, self._base, suffix)

    def is_sparse(self):
        """Whether this parent was requested as sparse (storage is dense).

        EXAMPLES::

            sage: PolynomialRing(ZZ, 'u', sparse=True).is_sparse()
            True
        """
        return self._sparse

    def _latex_(self):
        """LaTeX, as Sage writes it.

        EXAMPLES::

            sage: latex(QQ['alpha']), latex(ZZ['y_2'])
            (\\Bold{Q}[\\alpha], \\Bold{Z}[y_{2}])
        """
        return "\\Bold{%s}[%s]" % ("Q" if self._base is QQ else "Z", _latex_variable_name(self._name))

    def __eq__(self, other):
        return (isinstance(other, PolynomialRing_) and other._base is self._base and other._name == self._name
                and other._sparse == self._sparse and other._implementation == self._implementation)

    def __hash__(self):
        return hash((self._name, self._base._name, self._sparse, self._implementation))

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
        return _sa().PolynomialRing(R, self._name, sparse=self._sparse, _internal=True)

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
            raise IndexError("generator n not defined")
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

    def __iter__(self):
        raise NotImplementedError("object does not support iteration")

    def __getitem__(self, names):
        return _bracket_ring(self, names)

    def random_element(self, degree=(-1, 2), monic=False, *args, **kwds):
        """A random polynomial of the specified degree or degree range.

        EXAMPLES::

            sage: ZZ['s'].random_element(7, monic=True).degree()
            7
            sage: QQ['s'].random_element(1, num_bound=1/2, den_bound=2)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        return _random_polynomial(self, degree, monic, args, kwds)

    def __call__(self, x=0):
        """Convert a coefficient list (constant first), an exponent dictionary,
        a number or a polynomial into the ring.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: u = var('u'); QQ['u']((u-1)^2/5)
            1/5*u^2 - 2/5*u + 1/5
            sage: QQ['u']((u^4-1)/(u^2+1)-u^2)
            -1
            sage: R([1, 2, 3]), R(5), R(x^2 + 1)
            (3*x^2 + 2*x + 1, 5, x^2 + 1)
            sage: R({0: 2, 3: 1/2, 5: 0}), R(R['y'](x)), QQ['y'](R['y'].gen()/2)
            (1/2*x^3 + 2, x, 1/2*y)
            sage: QQ['y'](R['y'](x))
            Traceback (most recent call last):
            ...
            TypeError: not a constant polynomial

        Coefficients that are not in the base ring are refused (they moved
        the result to QQ[x], so that 1/2 was in ZZ['x'])::

            sage: ZZ['x'](1/2)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
            sage: 1/2 in ZZ['x'], 3 in ZZ['x'], ZZ['x']([1, 4/2])
            (False, True, 2*x + 1)
            sage: ZZ['x']([1, 1.5])
            Traceback (most recent call last):
            ...
            TypeError: Attempt to coerce non-integral RealNumber to Integer

        A symbolic expression is a polynomial in the variable of the ring's name::

            sage: y = var('y')
            sage: R(SR.var('x')^2/2 + 1), GF(5)['x'](SR.var('x') + 7)
            (1/2*x^2 + 1, x + 2)
            sage: R(y)
            Traceback (most recent call last):
            ...
            TypeError: y is not a variable of Univariate Polynomial Ring in x over Rational Field

        Over ZZ each coefficient is converted to an integer, or refused::

            sage: S = ZZ['s']; S(GF(5)(3)), S([QQ['s'](2), 6/3]), S(RR['s']([1, 2]))
            (3, 2*s + 2, 2*s + 1)
            sage: S(QQ['s', 't'](1/2))
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer

        A range converts; one that the memory cannot hold is refused before
        it is read, over every base ring::

            sage: [B['s'](range(2^20 + 2)).degree() for B in (ZZ, QQ, GF(5), Zmod(8))]
            [1048577, 1048577, 1048577, 1048577]
            sage: K.<a> = NumberField(polygen(QQ)^2 + 5)
            sage: for B in (ZZ, QQ, GF(5), Zmod(8), GF(4, 'c'), K):  # sagebrush only
            ....:     for r in (range(2^40), range(2^41, 0, -1)):
            ....:         try: print(B['s'](r).degree())
            ....:         except MemoryError: pass

        A power series converts by its known coefficients, a Laurent series
        not at all::

            sage: w = PowerSeriesRing(QQ, 'w').gen(); QQ['s'](w^2 + 1/2 + O(w^4)), GF(5)['s'](3*w)
            (s^2 + 1/2, 3*s)
            sage: for B in (QQ, GF(5), K):
            ....:     try: B['s'](LaurentSeriesRing(QQ, 's').gen())
            ....:     except TypeError: print("TypeError")
            TypeError
            TypeError
            TypeError

        A dictionary or a polynomial becomes a dense list::

            sage: ZZ['x'](PolynomialRing(ZZ, 2, 'x,y')({(2000000, 0): 1})).degree(), R({2000000: 1}).degree()
            (2000000, 2000000)
            sage: try:  # sagebrush only
            ....:     R({2^40: 1})
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1].split(",")[0])
            Converting a dictionary of degree 1099511627776 to a dense polynomial needs about 35185 GB
            sage: try:  # sagebrush only
            ....:     ZZ['x'](PolynomialRing(ZZ, 2, 'x,y')({(2^40, 0): 1}))
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1].split(",")[0])
            Converting this polynomial of degree 1099511627776 to a dense one needs about 35185 GB
        """
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(x, ff.Polynomial_ff):
            # Reuse the budgeted prime-subfield conversion, then rename.
            return self(x.change_ring(self._base))
        if type(x).__name__ in ("PolynomialInexact", "Polynomial_nf"):
            return Polynomial(self, [self._base(c) for c in x.list()])
        if isinstance(x, dict):
            return Polynomial(self, _dict_coeffs(self._base, x))
        if type(x).__name__ == "_TowerPolynomial" and not x._ring._symbolic:
            # (a constant of QQ['x']['y'] is its value in QQ['x']; into another ring by the coefficients, which must
            # be numbers there: y of QQ['x']['y'] is z in QQ['z'], and x is nothing)
            if x._ring._inner != self or x._ring._inner is self._base:
                return self(x.list())
            if x.is_constant():
                return self(x[0])
            raise TypeError("%r is not a constant polynomial" % (x,))
        if isinstance(x, Polynomial):
            # (Sage converts between univariate rings by coefficients, so
            # QQ['y'](f) for f in ZZ['x'] maps x to y; into ZZ only integral
            # coefficients)
            if self._base is ZZ and any(_F(a).denominator != 1 for a in x._c):
                raise TypeError("no conversion of this rational to integer")
            return Polynomial(self, x._c)
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(x, ff.Polynomial_ff):
            # Explicit coefficient conversion uses the same lifts and
            # work budget as change_ring, including for quotient ideals.
            return self(x.change_ring(self._base))
        if type(x).__name__ == "MPolynomial" and hasattr(x, "_ring") and hasattr(x._ring, "_names"):
            # ZZ['x'](x) for x in ZZ['x', 'y']: in the variable of this
            # ring's name, else a constant, as Sage converts
            cs = _mpoly_coeffs(x, self._name)
            # (the coefficient list is dense: its memory is looked at first)
            if cs:
                _admit_terms(max(cs) + 1, "Converting this polynomial of degree %d to a dense one" % max(cs))
            return self([cs.get(i, 0) for i in range(max(cs) + 1)] if cs else [])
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
        if type(x).__name__ == "FractionFieldElement":
            import _sage_frac
            return _sage_frac._fraction_polynomial(self, x)
        if type(x).__name__ == "Series":
            return self(_series_list(x, self))
        if type(x).__name__ in ("Vector", "FFVector"):
            raise TypeError("unable to convert %r to an element of %r" % (x, self))
        if isinstance(x, (list, tuple, range)):
            if type(x).__name__ == "_ContinuedFraction":
                return x._element_of(self)
            # (each coefficient in the base or an error: Polynomial() itself
            # moves to QQ for one that is not integral, as arithmetic wants)
            return Polynomial(self, _coefficients(self._base, x))
        if isinstance(x, str):
            # (integer literals are rationals: plain eval made '1/10' a float
            # and '3' a Python int; a rational result in ZZ['x'] is refused
            # by the conversions below, as in Sage)
            import _sage_ff
            r = _sage_ff._eval_str(x, self._name, self.gen(), QQ, implied=True)
            return self(r if isinstance(r, Polynomial) else self._base(r))
        p = _symbolic_poly(x, self)
        if p is not None:
            return p
        if type(x).__name__ in ("Polynomial_nf", "PolynomialInexact"):
            return self(x.list())
        if type(x).__name__ == "_SeriesPolynomial":
            if x:
                raise TypeError("unable to convert %s to an element of %r" % (x, self))
            return self([])  # (as Sage: the zero alone)
        if self._base is QQ and type(x).__name__ == "FiniteFieldElement":
            x = ZZ(x)  # (alone, as Sage; in a list, a dictionary or a polynomial it is refused)
        return self([x])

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
            from _sage_polyops import _lagrange
            # (PARI divides an integer value other than 1 by dvmdii)
            return _lagrange(self, points, algorithm, previous_row, "rational division by zero",
                             lambda y: "impossible inverse in %s: 0" % ("gdiv" if y == 1 or _F(y).denominator != 1 else "dvmdii"))
        return lagrange_polynomial


def _ring_coefficient(B, c):
    """c converted into ZZ or QQ as a coefficient: a residue lifted, as in
    Sage, and TypeError where c has no value in B."""
    if type(c) is int:
        return c
    if c is None:
        # (0 in Sage; a fraction's operators pass None on when the two operands have no common parent)
        raise TypeError("None is not a coefficient")
    if isinstance(c, _F):
        if B is ZZ and c.denominator != 1:
            raise TypeError("no conversion of this rational to integer")
        return c
    if type(c).__name__ in _RING_ELEMENTS:
        from _sage_frac_more import _constant_value
        c = _constant_value(B, c, True)
    elif type(c).__name__ == "Expression" and c._s.startswith("f"):
        c = c.pyobject()  # (a decimal by its exact value: SR(0.1) is 1/10 in QQ)
    elif type(c).__module__ in ("_sage_padic", "_sage_padic_ext"):
        # (its integer in Sage; a fraction's operators rely on the refusal: 1/x + Zp(5)(2) is over Zp(5))
        raise TypeError("%s is not a coefficient over %s" % (c, B))
    return B(c)


_RINGS = {}

# The coefficients from which the memory of a dense polynomial is looked at
# before its list is made (below them it takes some tens of MB at most).
_TERMS_ASKED = 1 << 20
# The bytes a coefficient takes where each is a number of its own, not one
# shared zero: its places in the lists and the number (measured in CPython:
# 48 to 96); and where it is made by the ring's own calls as well (80 to 140).
_EACH_NEW = 96
_EACH_MADE = 144


def _dict_int(k):
    """QQ and multivariate keys take the integer part of a number."""
    if isinstance(k, (str, bytes, bytearray)):
        raise TypeError("an integer is required")
    return int(k)


def _dict_coefficient(B, c):
    """Convert in the base before building the polynomial (in particular,
    a nonintegral coefficient in ZZ must not promote the ring to QQ)."""
    import _sage_ff
    import _sage_nfpoly
    c = _numbers([c], B)[0]
    if isinstance(c, _sage_ff.IntegerMod) and (B is QQ or _sage_nfpoly.is_number_field(B)):
        c = c.lift()
    if isinstance(B, _sage_ff.FiniteField_ext):
        # Large binary extensions use a different coefficient conversion
        # from the small fields (orders below 2^16).
        binary = B._p == 2 and B._n >= 16
        if c is None and not binary:
            return B(0)
        if isinstance(c, _sage_ff.Polynomial_ff):
            A = c.base_ring()
            if isinstance(A, _sage_ff.FiniteField_ext):
                # An extension polynomial used as a scalar must be constant.
                if c.degree() > 0:
                    raise TypeError("not a constant polynomial")
                return B(c[0])
            if A._n % B._p and (not binary or c.degree() > 0):
                raise TypeError("incompatible coefficient rings")
        if binary and isinstance(c, Polynomial) and c.base_ring() is QQ and c.degree() > 0:
            raise TypeError("cannot convert a rational polynomial to this field")
        if isinstance(c, _sage_nfpoly.Polynomial_nf):
            raise TypeError("cannot convert a number field polynomial to this field")
        from _sage_rpoly import PolynomialInexact
        if isinstance(c, PolynomialInexact):
            raise TypeError("cannot convert an inexact polynomial to this field")
        return B(c)
    if c is None and (isinstance(B, _sage_ff.IntegerModRing_) or _sage_nfpoly.is_number_field(B)
                      or type(B).__name__ in ("ComplexField_", "ComplexDoubleField_")):
        c = 0
    if isinstance(c, (list, tuple)):
        if B is QQ and isinstance(c, list) and len(c) == 1:
            c = c[0]
        elif type(B).__name__ == "ComplexField_":
            if len(c) != 2:
                raise ValueError("expected a real and an imaginary part")
            return B(*c)
        elif _sage_nfpoly.is_number_field(B) and len(c) != B.degree():
            raise ValueError("wrong number of coordinates")
    if isinstance(c, str):
        if isinstance(B, _sage_ff.IntegerModRing_):
            c = ZZ(c)
        elif _sage_nfpoly.is_number_field(B) and c.isidentifier():
            if c != B._name:
                raise NameError("name %r is not defined" % c)
            return B.gen()
        elif type(B).__name__ in ("_RealField", "RealField_"):
            try:
                return B(c)
            except ValueError:
                raise TypeError("unable to convert %r to a real number" % c) from None
    return B(c)


def _is_matrix(x):
    return type(x).__name__ in ("Matrix", "PadicMatrix") or getattr(x, "_is_ffmatrix", False)


def _zero_matrix(x):
    return _is_matrix(x) and x.is_zero()


def _substitution_base(B, P):
    """Find the common coefficient ring before converting any entries."""
    S = P.base_ring()
    if B is S or S is ZZ:
        return B
    if B is ZZ:
        return S
    from _sage_padic import _is_padic_ring, _series_pushout
    if _is_padic_ring(B) or _is_padic_ring(S):
        if B is QQ or S is QQ:
            return (S if B is QQ else B).fraction_field()
        if _is_padic_ring(B) and _is_padic_ring(S) and B.prime() == S.prime():
            return _series_pushout(S, B)
        raise TypeError("incompatible coefficient rings for substitution")
    from _sage_ffmat import _vector_pushout, _num_kind
    from _sage_rpoly import is_inexact_field, _place_beside, _embedded
    for C, F in ((B, S), (S, B)):
        if is_inexact_field(F) and _embedded(C):
            T = _place_beside(C, F)
            if T is None:
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (B, P))
            return T
    if not hasattr(P, "nrows") and _num_kind(S) is not None and _num_kind(B) is not None:
        # The point is the polynomial, the original coefficients are scalars.
        from _sage_rpoly import _meet_scalar, _info
        return _meet_scalar(S, _info(B), B)
    if (B is QQ and type(P).__name__ == "_FractionField"
            and type(S).__name__ in ("IntegerModRing_", "FiniteField_ext") and S.is_field()):
        return S
    # Two symbolic generators related by an invertible rational affine
    # change describe the same embedded field. Evaluate in the value's base.
    if hasattr(B, "_generator_expr") and hasattr(S, "_generator_expr"):
        from _sage_nf import _affine_part
        if _affine_part(B._generator_expr)[2] == _affine_part(S._generator_expr)[2]:
            return S
    T = _vector_pushout(B, S)
    if T is None:
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (B, P))
    return T


_STRUCTURED = frozenset(("Polynomial", "Polynomial_ff", "Polynomial_nf", "PolynomialInexact", "Polynomial_padic",
                         "MPolynomial", "FractionFieldElement"))


def _over_padics(P):
    """Whether the ring P, of polynomials, fractions or matrices, is over a p-adic ring."""
    padic = _sys.modules.get("_sage_padic")
    return padic is not None and padic._is_padic_ring(P.base_ring())


def _common_value(f, v):
    """f(v) for a polynomial, a fraction or a square matrix v, in v's ring over the field where its coefficients and
    f's meet; None for another value, and where no such field is known or the plain Horner's rule finds it itself.
    Every f(v) asks here first, and f.subs(t=v) is f(v): there is one choice of the ring.

    EXAMPLES::

        sage: t = polygen(RR, 't'); f = t^2 + 1; z = polygen(QQbar, 'z')
        sage: f(z + 1), f.subs(t=1/z), f(matrix(QQbar, [[I]])).base_ring()
        (z^2 + 2.00000000000000*z + 2.00000000000000, (z^2 + 1.00000000000000)/z^2, Complex Field with 53 bits of precision)
    """
    matrix = _is_matrix(v)
    kind = type(v).__name__
    if matrix:
        if v.nrows() != v.ncols():
            return None
    elif kind not in _STRUCTURED:
        return None
    B, S = f.parent().base_ring(), v.parent()
    base = S.base_ring()
    if base is B and f.degree() > 0:
        return None
    if matrix:
        from _sage_ffmat import _num_kind
        kinds = _num_kind(B), _num_kind(base)
        if None not in kinds and (kinds[0][1] or kinds[1][1]):
            # (RDF or CDF beside RR or CC: the field Horner's rule meets, RR for a matrix over RR in RDF[t])
            return None
    try:
        T = _substitution_base(B, S)
    except NotImplementedError:
        return None
    except TypeError:
        from _sage_rpoly import apart
        if f.degree() > 0 and not _over_padics(S) and not apart(B, base):
            return None  # (Horner's rule says it, or knows the ring)
        raise  # (a constant meets no power of v, and would hide it)
    if matrix:
        if T is not base:
            v = _sa().matrix(T, v.nrows(), v.ncols(), _substitution_entries(v, T))
        one = v ** 0
        cs = _substitution_entries(f, T)
        r = one * T(cs[-1] if cs else 0)
        for c in reversed(cs[:-1]):
            r = r * v + one * T(c)
        return r
    # Frac(ZZ[x]) already accepts rational coefficients. Only evaluation
    # of a nonconstant polynomial at a reciprocal promotes to Frac(QQ[x]).
    keep_fraction = (kind == "FractionFieldElement" and B is QQ and base is ZZ
                     and (v.numerator() != 1 or f.degree() <= 0))
    if T is not base and not keep_fraction:
        if kind == "MPolynomial":
            v = v.change_ring(T)
        elif kind == "FractionFieldElement":
            from _sage_frac import FractionField_
            P = S.ring()
            L = FractionField_(PolynomialRing(T, P.variable_name(), sparse=P.is_sparse()))
            if hasattr(P.base_ring(), "_as_expression"):
                v = L(_substitution_entries(v.numerator(), T), _substitution_entries(v.denominator(), T))
            else:
                v = L(v)
        else:
            v = PolynomialRing(T, S.variable_name(), sparse=S.is_sparse())(_substitution_entries(v, T))
        S = v.parent()
    r = S(0)
    for c in reversed(_substitution_entries(f, T)):
        r = r * v + S(T(c))
    return r


def _substitution_entries(v, T):
    """Convert a matrix or polynomial using its chosen embedding, if needed."""
    S = v.parent().base_ring()
    if S is not T:
        from _sage_rpoly import is_inexact_field, image, _embedded
        if is_inexact_field(T) and _embedded(S):
            return [image(c, T) for c in v.list()]
    if S is not T and hasattr(S, "_as_expression"):
        try:
            return [T(S._as_expression(c)) for c in v.list()]
        except TypeError:
            pass  # (a cyclotomic field: its own map into T)
    return v.list()


def _ignores_keyword(B):
    """Whether f.subs({t: 3}, t=2) over the inexact field B is f(3), as over RR and RealField(p); over RDF and the
    complex fields it is a TypeError, as in Sage."""
    from _sage_rpoly import _info
    double, cplx, _ = _info(B)
    return not (double or cplx)


def _subs_arguments(name, args, kwds):
    """The arguments of f.subs(*args, **kwds) as (args, kwds), for f in the variable name: in_dict is the name of the first
    one, a keyword name=None is none, and beside name=v a zero or an empty value given by position is none, as in Sage.

    EXAMPLES::

        sage: from _sage_poly import _subs_arguments as a
        sage: a('x', (), {'in_dict': 2}), a('x', (2,), {'x': None}), a('x', (0,), {'x': None, 's': 1}), a('x', ({},), {'x': 3})
        (((2,), {}), ((2,), {}), ((), {'s': 1}), ((), {'x': 3}))
    """
    if "in_dict" in kwds:
        if args:
            raise TypeError("subs() got multiple values for argument 'in_dict'")
        args = (kwds["in_dict"],)
        kwds = {k: v for k, v in kwds.items() if k != "in_dict"}
    if name in kwds and len(args) < 2:
        if kwds[name] is None:
            kwds = {k: v for k, v in kwds.items() if k != name}
        args = args if args and args[0] else ()
    return args, kwds


def _univariate_subs(f, args, kwds, strict=False):
    """f.subs(*args, **kwds).  A zero matrix or vector given by position, {} and None are no value, as in Sage;
    a keyword's or a dictionary's is one, even if all of its entries are zero, and so is any other positional zero
    (design/sage-deviations.md, "Substitution of zero").

    EXAMPLES::

        sage: x = QQ['x'].gen(); f = x^2 + 1; f.subs(matrix([[0]])), f.subs({x: 0}), f.subs({0: 2}), f.subs(2, q=3)
        (x^2 + 1, 1, 5, 5)
        sage: f.subs(0), f.subs(0, x=2)  # sagebrush only
        (1, 5)
        sage: f.subs(2, x=None), f.subs(0, x=None), f.subs(x=None)
        (5, x^2 + 1, x^2 + 1)
        sage: s = QQ['s'].gen(); x = QQ['s']['x'].gen(); g = x + s; g.subs(0, x=None, s=1), g.subs(None, s=1), g.subs({}, s=1)
        (x + 1, x + 1, x + 1)
        sage: g.subs(in_dict={x: 2}), g.subs({}, x=3)
        (s + 2, s + 3)
    """
    R = f.parent()
    B = R.base_ring()
    name = R.variable_name()
    extension = type(B).__name__ == "FiniteField_ext" and not R.is_sparse()
    none = kwds.get(name, name) is None
    args, kwds = _subs_arguments(name, args, kwds)
    if none and args and extension:
        # (as in Sage, over these fields alone)
        raise TypeError("unsupported mix of keyword and positional arguments")
    if kwds:
        # (a name of no variable is ignored, as Sage: f.subs(q=2) is f; polynomials in several variables refuse it,
        # and the symbolic ring looks for it in each coefficient)
        names, S = {name}, B
        while names and _inner_ring_of(S):
            S = S.ring() if type(S).__name__ == "_FractionField" else S
            names = None if type(S).__name__.startswith("MPolynomialRing") else names | {S.variable_name()}
            S = S.base_ring()
        if names and S is not _sa().SR and not (extension and args):
            kwds = {k: v for k, v in kwds.items() if k in names}
    if none and not args and not kwds:
        return f
    if len(args) > 1:
        raise TypeError("Wrong number of arguments")
    tower = _inner_ring_of(B) or type(f).__name__ == "_TowerPolynomial" or type(f).__name__ == "Polynomial_nf" and isinstance(B, _frac.QuotientRing_)

    def value(x):
        # (the one of a dictionary {generator: value})
        if len(x) > 1:
            raise TypeError("only the generator can be substituted, use __call__ instead")
        for key in x:
            if key != R.gen() and key != 0:
                raise TypeError("keys do not match self's parent")
        return x.get(R.gen(), x.get(0))
    if tower:
        # (the coefficients take values as well, and None is none for them either)
        kwds = {k: v for k, v in kwds.items() if v is not None}
        if not args:
            return f(**kwds) if kwds else f
        x = args[0]
        if (strict or _inner_ring_of(B)) and name in kwds:
            raise TypeError("unsupported mix of keyword and positional arguments")
        if x is None or isinstance(x, (dict, list, tuple)) and not x:
            return f(**kwds) if kwds else f
        if isinstance(x, dict):
            x = value(x)
        return f(x, **kwds)
    v, keyword = args[0] if args else None, False
    # (over the p-adics a positional zero is no value either, as in Sage)
    # (nor beside the variable's keyword over any ring: f.subs(0, t=2) is f(2), as in Sage)
    empty = not v if type(f).__name__ == "Polynomial_padic" or name in kwds and not isinstance(v, dict) else v is None or type(v) in (list, tuple, dict) and not v
    if empty or _zero_matrix(v) or (type(v).__name__ in ("Vector", "FFVector") and not any(v)):
        v, keyword = kwds.get(name), True
        if v is None and extension and name not in kwds:
            raise TypeError("expected one substitution value")
    else:
        if kwds and (extension or name in kwds and (strict or R.is_sparse() or getattr(R, "_implementation", None)
                                                    or type(f).__name__ in ("Polynomial_ff", "Polynomial_nf", "Polynomial_padic")
                                                    or type(f).__name__ == "PolynomialInexact" and not _ignores_keyword(B))):
            raise TypeError("unsupported mix of keyword and positional arguments")
        if isinstance(v, dict):
            v = value(v)
    if type(v) in (list, tuple) and (args or extension):
        if len(v) != 1:
            raise TypeError("Wrong number of arguments")
        v = v[0]
    if v is None:
        return f
    if type(v) in (list, tuple, dict):
        raise TypeError("no common canonical parent for substitution")
    if type(v).__name__ in ("Vector", "FFVector") or _is_matrix(v) and v.nrows() != v.ncols():
        # Only ZZ acts on a module without an identity. A constant term
        # requires one, even if a dot product would yield a scalar.
        if B is not ZZ or f[0] or _is_matrix(v) and f.degree() > 1:
            raise TypeError("no common canonical parent for substitution")
        if not f:
            return v * 0
        r = f.leading_coefficient()
        for c in reversed(f.list()[:-1]):
            r = r * v
            if c:
                r = r + c
        return r
    # (the ring of the value is the call's choice alone: f.subs(t=v) is f(v))
    if args and not extension and not isinstance(args[0], dict) and type(v).__name__ in _STRUCTURED and not v:
        try:
            return f(v)
        except TypeError:
            return f  # (a zero given by position, from a ring f knows nothing of: no value, as every zero in Sage)
    if keyword and type(f).__name__ == "PolynomialInexact":
        return f(**{name: v})  # (rounded as f(t=v), which over RR isn't f(v))
    return f(v)


def _dense_beside(R, p):
    """The ring R in which the polynomial p over another base ring meets R's: its dense one when R is sparse and p's ring
    is not (dense wins, as in Sage), over Z/n the NTL one when p's ring is an NTL one."""
    S = p.parent()
    if S.is_sparse() or not R.is_sparse():
        return R
    import _sage_ff
    ntl = getattr(S, "_implementation", None) == "NTL" and isinstance(R._base, _sage_ff.IntegerModRing_)
    return PolynomialRing(R._base, R._name, implementation="NTL" if ntl else None, _internal=True)


def _preferred_parent(a, b):
    """Same base and variable. Prefer dense, then the default implementation."""
    if a._sparse != b._sparse:
        return b if a._sparse else a
    if a._implementation != b._implementation:
        if a._implementation is None:
            return a
        if b._implementation is None:
            return b
        return PolynomialRing(a._base, a._name, _internal=True)
    return a


def _mpoly_coeffs(x, name):
    """Sparse univariate coefficients, rejecting any other active variable."""
    names = x._ring._names
    k = names.index(name) if name in names else None
    cs = {}
    for e, c in x._d.items():
        if any(v for i, v in enumerate(e) if i != k):
            raise TypeError("cannot convert nonconstant polynomial")
        cs[e[k] if k is not None else 0] = x._ring._dom._out(c)
    return cs


def _dict_coeffs(B, terms, indexed=False, padic=False):
    """Dense coefficients from an exponent dictionary. Over real, complex,
    number and p-adic fields and large modular rings, keys index a list
    of length max(key) + 1, including Python's indexing from the end.
    QQ converts numeric keys with int()."""
    import operator
    import _sage_ff
    import _sage_rpoly
    if not terms:
        return []
    cs = {}
    blocks = not indexed and _sage_ff._is_ff_base(B)
    tuples = indexed and not padic and isinstance(next(iter(terms)), tuple)
    for k, c in terms.items():
        if indexed and isinstance(k, tuple) != tuples:
            raise TypeError("incompatible exponent keys")
        if tuples or (B is ZZ and isinstance(k, tuple)):
            k = k[0]
        if indexed and isinstance(k, _F):
            raise TypeError("an integer is required")
        i = _dict_int(k) if B is QQ else operator.index(k)
        if i < 0 and not indexed:
            # Extension fields and GF(2) ignore negative degrees. Some
            # other backends crash in Sage 10.10; refuse those as for ZZ.
            if not blocks or (isinstance(B, _sage_ff.IntegerModRing_) and B.order() != 2):
                raise ValueError("Negative monomial degrees not allowed: %d" % i)
        if blocks:
            # A list or polynomial here adds a shifted polynomial. Blocks
            # may overlap and cancel, in either insertion order.
            if isinstance(c, (Polynomial, _sage_ff.Polynomial_ff)):
                c = c.list()
            block = c if isinstance(c, (list, tuple)) else (c,)
            for j, a in enumerate(block, i):
                v = _dict_coefficient(B, a)
                # Validate even an ignored block, including its tail.
                if i >= 0:
                    cs[j] = cs[j] + v if j in cs else v
        else:
            cs[i] = _dict_coefficient(B, c)
    # Zero terms do not force a large dense allocation. For list indexing
    # the highest key still determines what a negative index refers to.
    if not padic and (not indexed or all(i >= 0 for i in cs)):
        cs = {i: c for i, c in cs.items() if c}
    if not cs:
        return []
    n = max(cs) + 1
    _admit_terms(n, "Converting a dictionary of degree %d to a dense polynomial" % (n - 1))
    # (0 for QQ's zero, which Polynomial makes of it anyway: a rational zero
    # for each absent degree took 8 s for x^(10^6))
    coeffs = [None if padic else 0 if B is QQ else B(0)] * n
    for i, c in cs.items():
        coeffs[i] = c
    return coeffs


def _check_ring_names(names):
    """Sage's refusals of a ring's variable names: none, one with a character
    other than a letter, a digit or _ (a{b, x.y, 'x '), or one that does not
    start with a letter (1x, _x), in that order. Keywords and letters
    beyond ASCII are names."""
    seen = set()
    for n in names:
        if n in seen:
            raise ValueError("variable name %r appears more than once" % n)
        seen.add(n)
        if n == "":
            raise ValueError("variable name must be nonempty")
        if not n.replace("_", "").isalnum():
            raise ValueError("variable name %r is not alphanumeric" % (n,))
        if not n[0].isalpha():
            raise ValueError("variable name %r does not start with a letter" % (n,))


def _bracket_ring(base, names):
    """base['x'], base['x', 'y'] and base[]: a polynomial ring; base[['x']]
    and base[[]]: a power series ring.

    EXAMPLES::

        sage: P.<p> = QQ[]; T.<w> = P[[]]; T, 1/(1 - w) + O(w^3)
        (Power Series Ring in w over Univariate Polynomial Ring in p over Rational Field, 1 + w + w^2 + O(w^3))
    """
    if isinstance(names, list):
        import _sage_series
        return _sage_series._series_ring_from_list(base, names)
    # Brackets strip whitespace even around a single name. Pass it as
    # a name, since a positional string of digits would specify a count.
    if isinstance(names, str) and "," not in names:
        names = (names,)
    return PolynomialRing(base, names)


def ring_names(names, n=None):
    if isinstance(names, (list, tuple)):
        result = [str(t).strip() for t in names]
    else:
        text = str(names)
        if "," in text:
            result = [t.strip() for t in text.split(",")]
        elif n is None or n == 1:
            result = [text]
        elif len(text) == n and text.isalpha() and len(set(text)) == n:
            result = list(text)
        else:
            from _capacity import heap_figure
            size = n * (96 + 4 * len(text) + n.bit_length())
            limit = heap_figure() // 4
            if size > limit:
                from _memguard import memory_guard
                raise memory_guard("Variable names", size, limit, "one list")
            result = [text + str(i) for i in range(n)]
    seen = set()
    for name in result:
        if not name:
            raise ValueError("variable name must be nonempty")
        if not name.replace("_", "").isalnum():
            raise ValueError("variable name %r is not alphanumeric" % name)
        if not name[0].isalpha():
            raise ValueError("variable name '%s' does not start with a letter" % name)
        if name in seen:
            raise ValueError("variable name '%s' appears more than once" % name)
        seen.add(name)
    if n is not None and len(result) != n:
        raise IndexError("the number of names must equal the number of generators")
    return tuple(result)


def _check_implementation(base, implementation, sparse):
    """Sage's refusal of a univariate dense ring's unknown implementation=
    over ZZ, QQ and a number field (the implementation is otherwise not
    used: sagebrush has one for each base).  Other bases are not checked.

    EXAMPLES::

        sage: PolynomialRing(ZZ, 'x', implementation='NTL')
        Univariate Polynomial Ring in x over Integer Ring (using NTL)
        sage: PolynomialRing(QQ, 'x', implementation='FLINT')
        Traceback (most recent call last):
        ...
        ValueError: unknown implementation 'FLINT' for dense polynomial rings over Rational Field
    """
    if implementation is None:
        return
    # (an unhashable value is Sage's TypeError (Codex's review of #11295))
    hash(implementation)
    if sparse:
        # (a sparse ring takes 'generic' and 'singular', as Sage: 'FLINT' and
        # unknown names are refused (Codex's final round on #11295))
        if implementation not in ("generic", "singular"):
            raise ValueError("unknown implementation %r for sparse polynomial rings over %s" % (implementation, base))
        return
    if base is ZZ:
        known = ("generic", "FLINT", "NTL", "singular")
    elif base is QQ:
        known = ("generic", "singular")
    else:
        import _sage_ff, _sage_nfpoly, _sage_rpoly
        if isinstance(base, _sage_ff.IntegerModRing_):
            if implementation == "GF2X" and base._n != 2:
                raise ValueError("GF2X only supports modulus 2")
            known = ("generic", "singular", "FLINT", "NTL", "GF2X")
        elif isinstance(base, _sage_ff.FiniteField_ext):
            known = ("generic", "singular", "NTL")
        elif (_sage_nfpoly.is_number_field(base) or _sage_rpoly.is_inexact_field(base)
              or type(base).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative")):
            known = ("generic", "singular")
        else:
            return
    if implementation not in known:
        raise ValueError("unknown implementation %r for dense polynomial rings over %s" % (implementation, base))


def PolynomialRing(base, *args, **kwds):
    """PolynomialRing(ZZ, 'x'), PolynomialRing(QQ, names=('y',)); several
    variables: PolynomialRing(QQ, 'x,y'), PolynomialRing(QQ, 3, 'x'),
    PolynomialRing(QQ, 2, 'xy', order='lex') (see _sage_mpoly).

    EXAMPLES::

        sage: R.<x> = PolynomialRing(QQ); R
        Univariate Polynomial Ring in x over Rational Field
        sage: PolynomialRing(ZZ, 't')
        Univariate Polynomial Ring in t over Integer Ring
        sage: PolynomialRing(QQ, Zmod(3)(2), 't') is PolynomialRing(QQ, '0x2', 't')
        True
        sage: PolynomialRing(QQ, name='a', names='a')
        Traceback (most recent call last):
        ...
        TypeError: keyword argument 'name' cannot be combined with 'names'
        sage: QQ[' t '] is QQ['t']
        True
        sage: PolynomialRing(QQ, names=[])
        Multivariate Polynomial Ring in no variables over Rational Field
        sage: QQ['u,v,u']
        Traceback (most recent call last):
        ...
        ValueError: variable name 'u' appears more than once
        sage: S.<y> = ZZ[]; S
        Univariate Polynomial Ring in y over Integer Ring
        sage: PolynomialRing(QQ, 3, 'x'), PolynomialRing(QQ, 'a,b')
        (Multivariate Polynomial Ring in x0, x1, x2 over Rational Field, Multivariate Polynomial Ring in a, b over Rational Field)
        sage: Zmod(6)['t']['x']  # and ZZ['t']['x']['y']: use Zmod(6)['t,x']
        Traceback (most recent call last):
        ...
        NotImplementedError: polynomial rings over Univariate Polynomial Ring in t over Ring of integers modulo 6 are not available in sagebrush yet
    """
    internal = kwds.pop("_internal", False)
    if "name" in kwds and "names" in kwds:
        raise TypeError("keyword argument 'name' cannot be combined with 'names'")
    n = None
    names = [kwds["name"]] if "name" in kwds else None
    for a in args:
        if a is None:
            raise TypeError("invalid arguments %r for PolynomialRing" % (args,))
        # Positional arguments convertible to ZZ specify the arity.
        # This includes integral reals, residues and base-prefixed strings.
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and isinstance(a, ff.FiniteFieldElement):
            count = ff._ffsub().prime_value(a)
        else:
            try:
                count = int(ZZ(a))
            except (TypeError, ValueError):
                count = None
        if count is not None:
            if n is not None:
                raise TypeError("number of variables specified twice: %s and %r" % (n, a))
            if count < 0:
                raise ValueError("number of variables must be nonnegative")
            n = count
        else:
            if names is not None:
                raise TypeError("variable names specified twice: %r and %r" % (names, a))
            names = a
    if names is None:
        if "names" not in kwds:
            raise TypeError("you must specify the names of the variables")
        names = kwds["names"] if kwds["names"] is not None else "None"
    elif "names" in kwds:
        given = kwds["names"]
        normalized = tuple(ring_names(names, n))
        if normalized != given:
            raise TypeError("variable names specified twice inconsistently: %r and %r" % (normalized, given))
    order = kwds.get("order")
    multi = n is not None or (isinstance(names, (list, tuple)) and len(names) != 1) or (isinstance(names, str) and "," in names)
    for key in kwds:
        if key not in ("names", "name", "order", "implementation", "sparse"):
            kind = "_multi_variate" if multi else "_single_variate"
            raise TypeError("%s() got an unexpected keyword argument %r" % (kind, key))
    if multi:
        import _sage_mpoly
        if not internal:
            names = ring_names(names, n)
        return _sage_mpoly.MPolynomialRing(base, n, names, order or "degrevlex")
    if not internal:
        ring_names(names)
    if isinstance(names, (tuple, list)):
        names = names[0]
    names = str(names).strip()
    sparse = bool(kwds.get("sparse"))
    impl = kwds.get("implementation")
    _check_implementation(base, impl, sparse)
    # A rational Hecke polynomial, for example, needs none of the
    # other coefficient rings. Keep their modules lazy.
    if base is ZZ or base is QQ:
        if impl == "FLINT" or sparse or (base is QQ and impl == "generic"):
            impl = None
        key = (base._name, names, sparse, impl)
        if key not in _RINGS:
            _RINGS[key] = PolynomialRing_(base, names, sparse, impl)
        return _RINGS[key]
    import _sage_ff
    # The generic coefficient arithmetic also used by characteristic
    # polynomials of matrices over these exact fields.
    if getattr(base, "_use_generic_polynomials", False):
        return _sage_ff.PolynomialRing_ff(base, names, sparse and type(base).__name__ in ("_AlgebraicRealField", "_AlgebraicField"))
    if _sage_ff._is_ff_base(base):
        return _sage_ff.PolynomialRing_ff(base, names, sparse, impl)
    import _sage_nfpoly
    if _sage_nfpoly.is_number_field(base):
        return _sage_nfpoly.PolynomialRing_nf(base, names, sparse)
    if isinstance(base, _frac.QuotientRing_):
        return _sage_nfpoly._over_ring(base, names)
    import _sage_mpoly
    if isinstance(base, (PolynomialRing_, _sage_ff.PolynomialRing_ff_, _sage_mpoly.MPolynomialRing_)):
        import _sage_tower
        if _sage_tower.supports(base):
            return _sage_tower.ring(base, names)
    if type(base).__name__ in ("pAdicRingCappedRelative", "pAdicFieldCappedRelative"):
        import _sage_padic_ext
        return _sage_padic_ext.PolynomialRing_padic(base, names, sparse)
    if type(base).__name__ == "SeriesRing_":
        import _sage_series_poly
        return _sage_series_poly.ring(base, names)
    import _sage_rpoly
    if _sage_rpoly.is_inexact_field(base):
        return _sage_rpoly.PolynomialRing_inexact(base, names, sparse)
    import _sage_tower
    if _sage_tower.supports(base):
        return _sage_tower.ring(base, names)
    raise NotImplementedError("polynomial rings over %r are not available in sagebrush yet" % (base,))


def Frac(R):
    """Return the fraction field of R.

    EXAMPLES::

        sage: Frac(QQ['s'])['t'].base_ring()
        Fraction Field of Univariate Polynomial Ring in s over Rational Field
    """
    from _sage_expr import SR_parent
    if R is SR_parent or R.is_field():
        return R
    if not hasattr(R, "fraction_field"):
        raise TypeError("R must be an integral domain")
    return R.fraction_field()


def polygen(base=None, name="x"):
    """The variable of the polynomial ring over base (default QQ) in the given name.

    EXAMPLES::

        sage: x = polygen(QQ); x
        x
        sage: y = polygen(ZZ, 'y'); (y + 1)^3
        y^3 + 3*y^2 + 3*y + 1
    """
    return PolynomialRing(base or ZZ, name).gen()


def hash_key(x):
    """x, or for a plain Fraction (an element of QQ inside the library) the
    Rational equal to it: Sage's elements that contain
    rationals hash them through it.

    EXAMPLES::

        sage: from _sage_poly import hash_key  # sagebrush only
        sage: from fractions import Fraction
        sage: hash(hash_key(Fraction(int(1), int(2)))) == hash(1/2), hash(1/2) == hash(0.5), hash(2/1) == hash(2.0)  # sagebrush only
        (True, False, True)
    """
    if type(x) is _F and x._denominator != 1:
        return _sa().Rational._from_coprime_ints(x._numerator, x._denominator)
    return x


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
        return hash(hash_key(t[()]))
    return hash(frozenset((m, hash(hash_key(c))) for m, c in t.items()))


def _polynomial_slice_stop(f, s):
    """The number of coefficients in the requested prefix."""
    if s.step is not None:
        raise IndexError("polynomial slicing with a step is not defined")
    if s.start is not None:
        raise IndexError("polynomial slicing with a start is not defined")
    stop = s.stop
    if _parents._is_a(stop, _parents._NUMBER_FIELD) and stop._K._n > 2 and not stop._K._real_embedding():
        return len(f._c)
    if stop is None or stop > len(f._c):
        stop = len(f._c)
    elif not isinstance(stop, int):
        if not hasattr(type(stop), "__index__"):
            from _sage_series import _sage_type_name
            raise TypeError("'%s' object cannot be interpreted as an integer" % _sage_type_name(stop))
        stop = stop.__index__()
    return max(0, stop)


def _polynomial_slice(f, s):
    """A prefix in the same parent, with the stop interpreted as a degree."""
    return type(f)(f.parent(), f._c[:_polynomial_slice_stop(f, s)])


# The numbers, by class, that a constant polynomial over ZZ or QQ equals as its coefficient does.
_VALUES_OF_CONSTANTS = frozenset((
    "float", "complex", "RealNumber", "_RealLiteral", "RealNumberMP", "RealDoubleElement", "ComplexNumber", "ComplexNumberMP",
    "ComplexDoubleElement", "RealIntervalElement", "AlgebraicReal", "AlgebraicNumber", "pAdicCappedRelativeElement"))


class Polynomial:
    """An element of ZZ[x] or QQ[x].

    EXAMPLES::

        sage: R.<x> = QQ[]
        sage: f = x^3 - 2*x + 1/2; f
        x^3 - 2*x + 1/2
        sage: f.degree(), f(2), f.parent()
        (3, 9/2, Univariate Polynomial Ring in x over Rational Field)
    """

    # (an element of a ring: iterable, as Sage's, but an entry, never a matrix or vector row)
    _sb_ring_element = True
    __slots__ = ("_ring", "_c")

    def __init__(self, ring, coeffs):
        c = [_norm(a) for a in coeffs]
        while c and c[-1] == 0:
            c.pop()
        if ring._base is ZZ and any(not isinstance(a, int) for a in c):
            ring = ring.change_ring(QQ)
        self._ring = ring
        self._c = c

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        from _sage_rpoly import _sage_class
        cls = _sage_class(self) or type(self).__name__
        raise AttributeError("'%s' object has no attribute '%s'" % (cls, name))

    # ---- basic data
    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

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

    def variables(self):
        """The generator if it occurs, as a tuple."""
        return (self._ring.gen(),) if self.degree() > 0 else ()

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

    def items(self):
        """Pairs of exponents and nonzero coefficients."""
        return self.dict().items()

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
        if isinstance(i, slice):
            return _polynomial_slice(self, i)
        i = _parents.coefficient_index(i)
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

    def is_square(self, root=False):
        """Whether the polynomial is a square in its ring; with root=True also a square root, or None.

        EXAMPLES::

            sage: R.<x> = QQ[]; (x^2 + 2*x + 1).is_square(), (x^2/4).is_square(root=True), (2*x^2).is_square(root=True)
            (True, (True, 1/2*x), (False, None))
        """
        import _sage_nt_more
        return _sage_nt_more.polynomial_is_square(self, root)

    def is_unit(self):
        """Whether the polynomial has an inverse in its ring.

        EXAMPLES::

            sage: R.<x> = ZZ[]; R(-1).is_unit(), R(2).is_unit(), QQ['x'](2).is_unit(), (x + 1).is_unit()
            (True, False, True, False)
        """
        from _sage_polyops import _is_unit
        return _is_unit(self)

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

    def _result_ring(self, other):
        a, b = self._ring, other._ring
        if a is b:
            return a
        if a._base is not b._base:
            z, q = (a, b) if a._base is ZZ else (b, a)
            if z._implementation == "NTL" and q._sparse:
                raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (a, b))
            if q._implementation is None and q._sparse == (a._sparse and b._sparse):
                return q  # (without the constructor, which costs more than a small product)
            return PolynomialRing(QQ, a._name, sparse=a._sparse and b._sparse, _internal=True)
        return _preferred_parent(a, b)

    def _make(self, coeffs, other=None):
        # (with no other operand the result stays in self's ring, as callers
        # outside the binary operations, such as the Magma layer, expect)
        return Polynomial(self._ring if other is None else self._result_ring(other), coeffs)

    def _nf_lift(self, other):
        """(self over other's number field, other), the indeterminate kept;
        (None, other) when other isn't in a number field.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: K.<a> = QuadraticField(2)
            sage: x + a, a - x, (x - a) * (x + a), x^2 - a*x + 1
            (x + a, -x + a, x^2 - 2, x^2 - a*x + 1)
            sage: (R(3) + a).parent() is K['x'], x / a, a / x
            (True, 1/2*a*x, a/x)
        """
        nf = _sys.modules.get("_sage_nf")
        # (by type(other): isinstance may read an operand's own __class__)
        if nf is not None and issubclass(type(other), nf.NumberFieldElement):
            if type(other) is not nf.NumberFieldElement:
                other = other._K(other)  # (an element of an order)
            return other.parent()[self.variable_name()](self), other
        return None, other

    def _scalar_lift(self, other, scale=False):
        L, other = self._nf_lift(other)
        if L is not None:
            return L, other
        # (an inexact number moves the polynomial to its field: QQ[t] times RR(1.5) is
        # over RR, as Sage; a residue moves one over ZZ to its ring, and one over QQ to its
        # field when it scales it, by * or / only: (x/2 + 1)*GF(7)(2) is x + 2)
        ff = _sys.modules.get("_sage_ff")
        if ff is not None and issubclass(type(other), (ff.IntegerMod, ff.FiniteFieldElement)):
            # (by its class: no attribute of other is read)
            K = other.parent()
            if self._ring._base is ZZ or scale and self._ring._base is QQ and K.is_field() and ff._is_finite_field(K):
                return PolynomialRing(K, self._ring._name)([K(c) for c in self.list()]), other
            return None, other
        import _sage_rpoly
        return _sage_rpoly.lift(self, other), other

    def __add__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._scalar_lift(other)
            return NotImplemented if L is None else L + other
        # (in the engine: sagebrush.poly.qadd, of any size the memory allows)
        from _sagebrush_lib import poly
        ring = self._result_ring(o)
        return _from_tokens(ring, poly.qadd(self._c, o._c, raw=True))

    def __radd__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._scalar_lift(other)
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
            L, other = self._scalar_lift(other)
            return NotImplemented if L is None else L - other
        # (in the engine: sagebrush.poly.qsub, one call)
        from _sagebrush_lib import poly
        ring = self._result_ring(o)
        return _from_tokens(ring, poly.qsub(self._c, o._c, raw=True))

    def __rsub__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._scalar_lift(other)
            return NotImplemented if L is None else other - L
        from _sagebrush_lib import poly
        ring = o._result_ring(self)
        return _from_tokens(ring, poly.qsub(o._c, self._c, raw=True))

    def __mul__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._scalar_lift(other, True)
            return NotImplemented if L is None else L * other
        if not self._c or not o._c:
            return self._make([], o)
        from _sagebrush_lib import poly
        if len(o._c) == 1 or len(self._c) == 1:
            # a constant (a number, or a polynomial of degree 0), in either
            # order: each coefficient scaled in the engine (qpoly_scale),
            # with no common denominator to clear
            f, c = (self, o._c[0]) if len(o._c) == 1 else (o, self._c[0])
            ring = self._result_ring(o)
            return _from_tokens(ring, poly.qscale(f._c, c, raw=True))
        # every product in the engine, by the ring: ZZ[x] by poly_mul (one
        # integer product), QQ[x] by qpoly_mul (the common denominators, the
        # product and each coefficient's reduction, all in Rust)
        if self._ring._base is ZZ and o._ring._base is ZZ:
            # (the engine's coefficients are already ints, trailing zeros
            # dropped: Polynomial's normalization pass would change nothing)
            r = Polynomial.__new__(Polynomial)
            r._ring = self._result_ring(o)
            r._c = poly.mul(self._c, o._c)
            return r
        return self._make(poly.qmul(self._c, o._c), o)

    def __rmul__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._scalar_lift(other, True)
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
        power is that of the q-th root, where there is one; of the two even
        roots, the one whose lowest coefficient is positive, as Sage.

        EXAMPLES::

            sage: R.<t> = ZZ[]
            sage: (t + 1)^3, t^QQ(2), (2*t)^-2
            (t^3 + 3*t^2 + 3*t + 1, t^2, 1/(4*t^2))
            sage: try:
            ....:     t^1.5
            ....: except TypeError as e:
            ....:     print(e)
            no canonical coercion of this exponent to Rational Field

        A result that the memory cannot hold is refused before any work::

            sage: def refused(f):  # sagebrush only
            ....:     try:
            ....:         f()
            ....:     except MemoryError as e:
            ....:         return str(e).splitlines()[1].split(" needs")[0]
            sage: refused(lambda: (t + 1)^(2^40)), refused(lambda: (t + 1)^(2^19))  # sagebrush only
            ('A power of degree 1099511627776 of a polynomial', 'A power of degree 524288 of a polynomial')
            sage: refused(lambda: (2^256*(t + 1))^(2^17))  # a common factor counts too; sagebrush only
            'A power of degree 131072 of a polynomial'
            sage: S.<s> = QQ[]; refused(lambda: ((s + 1)/2^256)^(2^17))  # sagebrush only
            'A power of degree 131072 of a polynomial'
            sage: refused(lambda: ((2^1100+1)/2^1100*s^1000 + 1/2^1100)^1000)  # sagebrush only
            'A power of degree 1000000 of a polynomial'
            sage: refused(lambda: (s^1000 + (2^1100+1)/2^1100*s^500 + 1)^1000)  # sagebrush only
            'A power of degree 1000000 of a polynomial'

        A long one that fits is computed::

            sage: A.<u> = Zmod(16)[]; A([0]*350000 + [2])^3 == A({1050000: 8})
            True
            sage: B.<v> = Zmod(4)[]; B([0]*349525 + [1, 2])^3 == B({1048575: 1, 1048576: 2})
            True
            sage: (t^2000000).degree(), ((t^400000 + 1)^3).degree()
            (2000000, 1200000)
            sage: (t^1000000).degree(), (-2*t^3)^5
            (1000000, -32*t^15)

        The powers of 0, 1 and -1 are made for every exponent (Sage 10.10 raises an OverflowError)::

            sage: R(0)^(10^30), R(1)^(10^30), R(-1)^(10^30 + 1)  # sagebrush only
            (0, 1, -1)

        A fractional power is that of a root, where there is one::

            sage: (t^2 - 2*t + 1)^(1/2), (t^3)^(2/3)
            (-t + 1, t^2)
            sage: (t^2 + 1)^(1/2)
            Traceback (most recent call last):
            ...
            ValueError: not a 2nd power

        In a sparse ring, or with another implementation, it is refused, also for a constant::

            sage: s = PolynomialRing(ZZ, 's', sparse=True).gen(); (s^2)^(1/2)
            Traceback (most recent call last):
            ...
            TypeError: non-integral exponents not supported
            sage: PolynomialRing(ZZ, 's', implementation='NTL')(1)^(1/2)
            Traceback (most recent call last):
            ...
            TypeError: non-integral exponents not supported
        """
        n = self._exponent(n)
        if type(n) is tuple:
            return self._root_power(*n)
        if n < 0:
            F = self._ring.fraction_field()
            return F(1) / F(self ** -n)
        if n > 1 and self._c:
            if not any(self._c[:-1]):
                return _monomial_power(self, n)
            p = _packed_power(self, n)
            if p is not None:
                return p
            _admit_power(self, n)
        # (from the first factor, not from 1: a product by a constant is the
        # engine's qpoly_scale, which takes less than its products do)
        r, b, k = None, self, n
        while k:
            if k & 1:
                r = b if r is None else r * b
            k >>= 1
            if k:
                b = b * b
        return Polynomial(self._ring, [1]) if r is None else r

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
        if self._ring._sparse or self._ring._implementation is not None:
            raise TypeError("non-integral exponents not supported")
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
        from _sage_frac_more import _polynomial_root
        r = _polynomial_root(self, q)
        if p < 0 and r.degree() == 0:
            # (a constant's is one of the ring, as Sage; TypeError where 1/2 isn't in ZZ)
            return self._ring(_sa().QQ(r[0]) ** p)
        return r ** p if p > 0 else r._ring.fraction_field()(r) ** p

    def _order(self, other, op):
        if type(self) is Polynomial and type(other) is Polynomial and self._ring is other._ring:
            a, b = self._c, other._c
            m, n = len(a), len(b)
            if m != n:
                if m > 1 or n > 1:
                    return op(m, n)
                # The empty list is the constant zero.
                return op(a[0] if m else 0, b[0] if n else 0)
            for i in range(m - 1, -1, -1):
                if a[i] != b[i]:
                    return op(a[i], b[i])
            return op(0, 0)
        return _parents.polynomial_order(self, other, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, other):
        """Whether self is other, a polynomial or a number: a constant is
        the number it is, in the real, complex, algebraic and p-adic fields
        too.

        EXAMPLES::

            sage: R.<t> = QQ[]; [R(2) == F(2) for F in (RR, RDF, CC, CDF, AA, QQbar, RIF)]
            [True, True, True, True, True, True, True]
            sage: 0.5 == R(1/2), t == 2.0, R(2) == 2.5, ZZ['t'](7) == GF(5)(2), R(7) == GF(5)(2)
            (True, False, False, True, False)
        """
        if type(self) is Polynomial and type(other) is Polynomial and self._ring is other._ring:
            return self._c == other._c
        if type(other).__name__ == "_TowerPolynomial" and other.parent()._symbolic:
            return self._order(other, _parents._op.eq)
        if self._ring._base is ZZ and type(other).__name__.startswith(("IntegerMod", "FiniteFieldElement")):
            return self._order(other, _parents._op.eq)
        try:
            o = self._coerce(other)
        except TypeError:
            # polynomials in different variables are different (but t is a constant of (QQ['t']/(f))['z'])
            if type(other).__name__ == "Polynomial_nf":
                from _sage_nfpoly import _from_cover
                x = _from_cover(other.base_ring(), self)
                return x is not self and other == x
            return False
        if o is None:
            import _sage_rpoly
            if type(other).__name__ != "RealIntervalElement" and not _sage_rpoly._known(type(other), _sage_rpoly._FINITE):
                # (a real or complex number: over its field, each coefficient converted first)
                r = _sage_rpoly.equals_number(iter(self._c), other)
                if r is not None:
                    return r
            if len(self._c) < 2 and type(other).__name__ in _VALUES_OF_CONSTANTS:
                return self[0] == other
            return _parents.left_of_several(self, other)
        return self._c == o._c

    def __ne__(self, other):
        if type(self) is Polynomial and type(other) is Polynomial and self._ring is other._ring:
            return self._c != other._c
        if (type(other).__name__ == "RealIntervalElement" or
                type(other).__name__ == "_TowerPolynomial" and other.parent()._symbolic):
            return self._order(other, _parents._op.ne)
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
        from _sagebrush_lib import poly
        ring = self._result_ring(o)
        divide = poly.zdivrem if ring._base is ZZ else poly.qdivrem
        q, r = divide(self._c, o._c)
        if ring._sparse and ring._base is ZZ and len(r) >= len(o._c):
            raise ArithmeticError("Division non exact (consider coercing to polynomials over the fraction field)")
        return Polynomial(ring, q), Polynomial(ring, r)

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
        # Sparse // takes a divisor from a different parent as a
        # scalar. quo_rem and divmod still use the common ring.
        if self._ring._sparse and _is_polynomial(other) and other._ring is not self._ring:
            if other.degree() > 0:
                if self._ring._base is QQ and other._ring._base is ZZ:
                    raise TypeError("cannot convert nonconstant polynomial")
                raise TypeError("%s is not a constant polynomial" % other)
            other = self._ring._base(other)
            if not other and self._ring._base is ZZ:
                raise ZeroDivisionError("Integer division by zero")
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
        if o is None:
            L, other = self._nf_lift(other)
            return NotImplemented if L is None else L % other
        return self.quo_rem(o)[1]

    def __divmod__(self, other):
        o = self._coerce(other)
        if o is None:
            L, other = self._nf_lift(other)
            return NotImplemented if L is None else divmod(L, other)
        return self.quo_rem(o)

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
        if o is None:
            L, other = self._nf_lift(other)
            return NotImplemented if L is None else other // L
        return o.quo_rem(self._plain())[0]

    def __rmod__(self, other):
        # (a Rational % a polynomial is a TypeError in Sage, though // is
        # defined, and a ZeroDivisionError by zero; an integer's is
        # quo_rem's remainder)
        o = self._rational_left(other, "Rational modulo by zero")
        if o is None:
            L, other = self._nf_lift(other)
            return NotImplemented if L is None else other % L
        return o.quo_rem(self._plain())[1]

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
            L, other = self._scalar_lift(other, True)
            if L is not None and type(other).__name__.startswith("IntegerMod_") and not other.is_unit() and not other.parent().is_field():
                # (by a zero divisor of Z/n, as Sage)
                raise TypeError("self must be an integral domain")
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
        R = self._result_ring(o)
        a = self if self._ring is R else R(self)
        b = o if o._ring is R else R(o)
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
            L, other = (None, other) if (type(other) is float or type(other) is complex) else self._scalar_lift(other)
            return NotImplemented if L is None else other / L
        if not self._c:
            raise ZeroDivisionError("fraction field element division by zero")
        import _sage_frac
        R = self._result_ring(o)
        return _sage_frac.FractionFieldElement(Polynomial(R, o._c), Polynomial(R, self._c))

    # ---- evaluation and calculus
    def __call__(self, *args, **kwds):
        """The value at a point (a number, or another polynomial).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: f = x^2 + 1
            sage: f(3), f(1/2), f(x + 1)
            (10, 5/4, x^2 + 2*x + 2)
            sage: L.<w> = LaurentSeriesRing(QQ); f(w^-2 + O(w^-1))
            w^-4 + O(w^-3)
            sage: ZZ['x']([1, 10])(GF(7)(2)), f(GF(7)(2))
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Rational Field' and 'Finite Field of size 7'
        """
        if args:
            # (a value given by position wins over a keyword, as Sage: f(2, x=None)
            # is f(2) (Codex's review of #11295))
            (v,) = args
        elif kwds:
            if set(kwds) != {self._ring._name}:
                raise TypeError("unknown variable")
            v = kwds[self._ring._name]
        else:
            (v,) = args
        if v is None:
            # (Sage: f(None) is f, a constant or not)
            return self
        from _sagebrush_lib import poly
        if _is_polynomial(v):
            ring = v._ring
            if self._ring._base is QQ and ring._base is ZZ:
                ring = v._qq_ring()
            if len(self._c) <= 1:
                # a constant: its value, whatever the argument (which is
                # not sent to the engine)
                return Polynomial(ring, list(self._c))
            return _from_tokens(ring, poly._compose(self._c, v._c))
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
        if (type(v).__name__ == "FractionFieldElement" and self._ring._base is QQ
                or (type(v).__name__ in _STRUCTURED or _is_matrix(v)) and _over_padics(v.parent())):
            r = _common_value(self, v)
            if r is not None:
                return r
        S = _sys.modules.get("_sage_series")
        if S is not None and isinstance(v, S.Series):
            S._check_point(self._ring._base, v)
        elif not isinstance(v, (int, _F, float, complex)):
            # (the coefficients are rational numbers: at an element of GF(7),
            # or a polynomial or matrix over it, those of QQ[x] would be
            # reduced)
            import _sage_frac_more
            _sage_frac_more._check_values(self._ring._base, [v])
            if self._ring._base is QQ and (type(v).__name__ == "MPolynomial" or callable(getattr(v, "nrows", None))) and v.base_ring() is ZZ:
                v = v.change_ring(QQ)  # (the coefficients may be stored as integers)
            if self._ring._base is QQ and type(v).__name__ == "QuotientElement":
                # (in ZZ[x]/(f), whose elements meet 1/2 over QQ)
                import _sage_frac
                v = (_sage_frac._meet_quotient(v, _sa().QQ(1)) or (v,))[0]
        if len(self._c) <= 1 and not isinstance(v, (int, _F)):
            c0 = self._out(self._c[0] if self._c else 0)
            nr, nc = getattr(v, "nrows", None), getattr(v, "ncols", None)
            if callable(nr) and callable(nc):
                if nr() == nc():
                    # (a square matrix: c0 times its identity, as Sage's)
                    return c0 * v ** 0
                # (a rectangular one has no v^0: evaluated below, as before, a nonzero constant raising as
                # Sage's; R(0) is the scalar 0, false as Sage's zero matrix is, no 0*inf in its entries)
            elif hasattr(v, "dot_product"):
                # (a vector: evaluated below, as before (R(0)(v) is the scalar 0, whose truth value is Sage's;
                # Sage gives v's zero vector, but Sagebrush's vectors are true when they have entries))
                pass
            else:
                # (a constant at a ring element: c0 v^0, in the common parent
                # of the coefficients' ring and the argument's, as Sage's: R(0)(x)
                # is R's zero, not a scalar)
                return c0 * v ** 0
        c, r = self._c, 0
        if c and type(v).__name__ == "Series":
            # (from the leading coefficient: 0*(w^-2 + O(w^-1)) is O(w^-1), not 0; the coefficients as
            # elements of their ring: over QQ, a series over ZZ gives one over QQ, as Sage's)
            c = [self._out(a) for a in c]
            r = c.pop()
        elif len(c) > 1 and (v - v != 0 if type(v) is float else type(v).__name__ == "Expression" or getattr(v, "is_infinity", bool)()):
            # (from the leading coefficient: 0*infinity is NaN)
            c = list(c)
            r = self._out(c.pop())
        for a in reversed(c):
            r = r * v + a
        return self._out(_norm(r)) if isinstance(r, (int, _F)) else r

    def subs(self, *args, **kwds):
        """Substitute a value for the generator, by position, dictionary or name; a
        positional zero matrix is ignored.

        EXAMPLES::

            sage: polygen(QQ, 'u').subs(matrix([[0]]))
            u
            sage: x = QQ['x'].gen()
            sage: (x + 1).change_ring(RR).subs(x=1/x)
            (x + 1.00000000000000)/x
            sage: K = QQ[sqrt(2)]; J = QQ[1+sqrt(2)]
            sage: (J['t'].gen() + J.gen()).subs(t=matrix(K, [[K.gen()]]))
            [2*sqrt2 + 1]
            sage: y = ZZ['y'].gen()
            sage: (K['t'].gen() + K.gen()).subs(t=1/y)  # sagebrush only (Sage raises TypeError)
            (sqrt2*y + 1)/y
            sage: u = QQ['u'].gen()
            sage: x,y = ZZ['x,y'].gens()
            sage: (u+1).subs({u:x+y}).quo_rem(2)
            (1/2*x + 1/2*y + 1/2, 0)
        """
        return _univariate_subs(self, args, kwds)

    substitute = subs

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 + 2*x).derivative(), (x^3).diff()
            (3*x^2 + 2, 3*x^2)
            sage: (x^3).derivative(2), (x^3).derivative(x, 0), (x^3).derivative(x, 2, x)
            (6*x, x^3, 6)

        In the engine (sagebrush.poly.qderivative), of any size the memory allows.
        """
        k = _derivative_count(args, self._ring.gen(), self._ring._name)
        # (in the engine: sagebrush.poly.qderivative, of any size the memory allows)
        from _sagebrush_lib import poly
        return _from_tokens(self._ring, poly.qderivative(self._c, int(k), raw=True))

    diff = differentiate = derivative

    def integral(self, var=None):
        """The antiderivative with constant term 0, in the ring's variable
        (the only one var may be).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (3*x^2 + 1).integral()
            x^3 + x

        In the engine (sagebrush.poly.qintegral), of any size the memory allows.
        """
        from _sagebrush_lib import poly
        if var is not None:
            from _sage_polyops import _check_integral_variable
            _check_integral_variable(self, var)
        return _from_tokens(self._qq_ring(), poly.qintegral(self._c, 0, raw=True))

    def change_ring(self, R):
        """The polynomial with its coefficients converted to the ring R.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 + 3*x + 5).change_ring(QQ)
            x^2 + 3*x + 5
            sage: x.change_ring(QQ['z']), x.change_ring(QQ['z']).parent()
            (x, Univariate Polynomial Ring in x over Univariate Polynomial Ring in z over Rational Field)
        """
        import _sage_ffsub as S
        refuse = lambda: NotImplementedError("change_ring of a polynomial of degree %d to %r is not supported yet (work)" % (self.degree(), R))
        if R is QQ or R is ZZ:
            # (a word each, charged before any coefficient is visited, by the
            # shared core's budget; the hardening review LIMIT-F3-2)
            S.charge([S.WORK], len(self._c), refuse)
            if R is QQ:
                return self._ring.change_ring(R)(self._c)
            if any(int(a.denominator) != 1 for a in self._c):
                raise TypeError("no conversion of this rational to integer")
            return self._ring.change_ring(R)([int(a) for a in self._c])
        if isinstance(R, PolynomialRing_):
            return _sa().PolynomialRing(R, self._ring._name, _internal=True)([R(c) for c in self.list()])
        import _sage_ff
        if isinstance(R, (_sage_ff.IntegerModRing_, _sage_ff.FiniteField_ext)):
            # (each coefficient reduced, by the shared core: its work, from
            # the coefficients' number and sizes, admitted before any is
            # reduced or copied)
            m = int(R.characteristic())
            fail = lambda c: ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (int(c.denominator) % m, m)
                                               if isinstance(R, _sage_ff.IntegerModRing_) else "division by zero in finite field")
            cs = S.from_rationals(self._c, R, [S.WORK], refuse, fail)
            return self._ring.change_ring(R)(cs)
        import _sage_nfpoly
        if _sage_nfpoly.is_number_field(R):
            return self._ring.change_ring(R)(self._c)
        if isinstance(R, _sage_nfpoly.PolynomialRing_nf_):
            return _sa().PolynomialRing(R, self._ring._name, sparse=self._ring._sparse, _internal=True)([R(c) for c in self.list()])
        import _sage_rpoly
        if _sage_rpoly.is_inexact_field(R):
            return self._ring.change_ring(R)(self)
        from _sage_padic import _is_padic_ring
        if _is_padic_ring(R):
            return R[self._ring._name](self)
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
        # integral one of a polynomial over QQ is QQ's, not an int; the correctness review
        # CORR-F3-1)
        B = self._ring._base
        if new_base_ring is None and callable(getattr(f, "codomain", None)):
            new_base_ring = f.codomain()  # (a homomorphism of the coefficients)
        T = B if new_base_ring is None else new_base_ring
        return _sa().PolynomialRing(T, self._ring._name, _internal=True)([T(f(B(c))) if c else T(0) for c in self._c])

    def monic(self):
        """The polynomial divided by its leading coefficient.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (2*x^2 + 3).monic()
            x^2 + 3/2

        In the engine (sagebrush.poly.qscale), of any size the memory allows.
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

    def inverse_mod(self, m):
        """self^-1 modulo m, which is converted into this ring.

        EXAMPLES::

            sage: R.<x> = QQ[]; (2*x + 1).inverse_mod(x^2 + 1), R(2).inverse_mod(0)
            (-2/5*x + 1/5, 1/2)
            sage: S.<z> = ZZ[]; z.inverse_mod(2*z^2 + 1), (3*z + 2).inverse_mod(3)
            (-2*z, -1)
            sage: x.inverse_mod(x^2)
            Traceback (most recent call last):
            ...
            ArithmeticError: element is non-invertible
        """
        import _sage_frac_more
        return _sage_frac_more.polynomial_inverse_mod(self, m)

    def content(self):
        """The gcd of the coefficients (over ZZ), with the sign of the leading
        one, as Sage's content().

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (6*x^2 + 4*x + 2).content(), (3 - 6*x).content()
            (2, -3)
        """
        from math import gcd
        g = 0
        for a in self._c:
            if self._ring._base is ZZ:
                g = gcd(g, a)
        if self._ring._base is not ZZ:
            return _rational(1)
        return -g if self._c and self._c[-1] < 0 else g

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
        ring = self._result_ring(o)
        over_zz = ring._base is ZZ
        if not self._c or not o._c:
            # Sage returns the other one unchanged (monic over QQ)
            a = o if not self._c else self
            if over_zz or not a._c:
                return Polynomial(ring, a._c)
            return ring(a).monic()
        from _sagebrush_lib import poly
        da, ca = self._integral()
        db, cb = o._integral()
        g = poly.gcd(ca, cb)
        if over_zz:
            return Polynomial(ring, g)
        return Polynomial(ring, g).monic()

    def lcm(self, other):
        """The least common multiple.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^2 - 1).lcm(x^2 + 2*x + 1)
            x^3 + x^2 - x - 1

        Over QQ it is monic, as Sage's (#3133)::

            sage: (x^2/2 - 1).lcm(x/3 + 1), (2*x^2 + 4).lcm(3*x - 3)
            (x^3 + 3*x^2 - 2*x - 6, x^3 - x^2 + 2*x - 2)
        """
        g = self.gcd(other)
        if not g:
            return g  # (lcm(0, 0) is 0)
        m = (self * other).quo_rem(g)[0]
        # (over a field Sage's lcm is monic; over ZZ it is left as it was)
        if m._c and m._ring._base is not ZZ:
            m = m.monic()
        return m

    def xgcd(self, other):
        """(g, s, t) with g = s*self + t*other.

        Over QQ, g is the monic gcd, and s, t the cofactors of least degree
        (deg s < deg other - deg g, deg t < deg self - deg g), the unique
        pair, as Sage's.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: xgcd(x^2 + 1, x^3)
            (1, -x^2 + 1, x)
            sage: (x^4 - 1).xgcd(x^6 - 1), xgcd(R(0), x + 1), xgcd(R(0), R(0))
            ((x^2 - 1, -x^2, 1), (x + 1, 0, 1), (0, 0, 0))
            sage: f, g = 2/3*x^3 - x + 1/5, 3*x^2 + 1/2
            sage: d, s, t = f.xgcd(g); d, s*f + t*g
            (1, 1)
            sage: (3*x^2 - 3).xgcd(2*x + 2), R(3).xgcd(x), R(3).xgcd(R(2))
            ((x + 1, 0, 1/2), (1, 1/3, 0), (1, 0, 1/2))

        Over ZZ, as Sage: for polynomials without a common factor, not both
        constant, g is a constant polynomial, the resultant of the longer
        and the shorter one (self first when the degrees are equal), and s, t
        are the cofactors in ZZ[x] with deg s < deg other, deg t < deg self::

            sage: S.<y> = ZZ[]
            sage: f, g = y^2 + 1, 3*y
            sage: r, s, t = f.xgcd(g); r, s, t
            (9, 9, -3*y)
            sage: s*f + t*g == r == f.resultant(g), r.parent() is S
            (True, True)
            sage: S(-3).xgcd(y^2 + 1)
            (9, -3, 0)
            sage: f, g = y - 3, -3*y^3 + y^2 + 3*y - 3
            sage: f.xgcd(g), f.resultant(g), g.resultant(f)
            ((66, -3*y^2 - 8*y - 21, -1), -66, 66)

        With a common factor of positive degree, the triple over QQ times
        the least common multiple of all its denominators::

            sage: (6*y).xgcd(4*y), (2*y^2 - 2).xgcd(4*y - 4)
            ((4*y, 0, 1), (4*y - 4, 0, 1))
            sage: f, g = (y^2 + 2)*(3*y + 1), (y^2 + 2)*(y - 5)
            sage: r, s, t = f.xgcd(g); (r, s, t), s*f + t*g == r
            ((16*y^2 + 32, 1, -3), True)

        Two nonzero constants give the integers' xgcd, as integers; with a
        zero argument g is the other one, unchanged, and s, t are integers::

            sage: d, s, t = S(4).xgcd(S(6)); (d, s, t), d.parent()
            ((2, -1, 1), Integer Ring)
            sage: S(0).xgcd(-2*y), (-2*y).xgcd(S(0)), S(0).xgcd(S(0))
            ((-2*y, 0, 1), (-2*y, 1, 0), (0, 0, 1))
            sage: (y + 1).xgcd(QQ(2))
            (1, 0, 1/2)

        In the engine (sagebrush.poly.xgcd and qxgcd): multimodular, with
        enough primes for Hadamard's bound on the cofactors; refused when the
        cofactors of the bound's size would not fit its memory.
        """
        from _sage_polyops import _pair
        f, o = _pair(self, other)
        if type(f) is not Polynomial:
            return f.xgcd(o)
        self = f
        if self._ring._base is ZZ:
            return self._xgcd_zz(o)
        if self._ring._base is not QQ:
            raise NotImplementedError("xgcd of polynomials over %s is not available in sagebrush yet" % (self._ring._base,))
        from _sagebrush_lib import poly
        R = self._result_ring(o)
        zero = R(0)
        if not self._c or not o._c:
            # (the other one made monic, by its cofactor 1/lc)
            a = self if self._c else o
            if not a._c:
                return zero, zero, zero
            g, u = R(a._c).monic(), R(1 / _F(a.leading_coefficient()))
            return (g, u, zero) if self._c else (g, zero, u)
        da, A = self._integral()
        db, B = o._integral()
        return tuple([_from_tokens(R, r) for r in poly.qxgcd(A, B, da, db)])

    def _xgcd_zz(self, o):
        """xgcd over ZZ (its docstring has the rules), o in this ring."""
        from _sagebrush_lib import poly
        S, a, b = self._result_ring(o), self._c, o._c
        Integer = _sa().Integer
        if not a:
            return Polynomial(S, b), Integer(0), Integer(1)
        if not b:
            return Polynomial(S, a), Integer(1), Integer(0)
        if len(a) == len(b) == 1:
            return tuple([Integer(c) for c in _sa().xgcd(Integer(a[0]), Integer(b[0]))])
        # (Res(longer, shorter): the whole triple's sign follows the order)
        if len(a) < len(b):
            r = poly.xgcd(b, a)
            r = r and (r[0], r[2], r[1])
        else:
            r = poly.xgcd(a, b)
        if r is not None:
            return Polynomial(S, [r[0]]), Polynomial(S, r[1]), Polynomial(S, r[2])
        # a common factor: the monic triple over QQ, cleared by the lcm L of
        # its denominators (nearly every one is L's own size, and a divisor
        # of the lcm so far)
        gcd, L, rows = _sa().gcd, 1, []
        for text in poly.qxgcd(a, b):
            row = []
            for tok in text.split(",") if text else []:
                n, _, d = tok.partition("/")
                d = int(d, 16) if d else 1
                if L % d:
                    L *= d // int(gcd(L, d))
                row.append((int(n, 16), d))
            rows.append(row)
        return tuple([Polynomial(S, [n * (L // d) for n, d in row]) for row in rows])

    def reverse(self, degree=None):
        """The polynomial with its coefficients reversed: x^d * f(1/x), d the
        degree (or `degree`, the terms past it dropped).

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: (x^3 + 2*x + 5).reverse(), (x^3 + 2*x + 5).reverse(5), (x^3 + 2*x + 5).reverse(1)
            (5*x^3 + 2*x^2 + 1, 5*x^5 + 2*x^4 + x^2, 5*x + 2)
        """
        c = list(self._c)
        if degree is not None:
            # (as Sage's: over ZZ a nonnegative integer; over QQ anything int() takes, truncated, -1 the zero polynomial)
            if self._ring._base is ZZ:
                if isinstance(degree, str) or _F(degree).denominator != 1 or degree < 0:
                    raise ValueError("degree argument must be a nonnegative integer, got %s" % (degree,))
                d = int(degree)
            else:
                if isinstance(degree, str):
                    raise ValueError("degree must be convertible to long")
                d = int(degree)
                if d == -1:
                    return Polynomial(self._ring, [])
                if d < 0:
                    raise OverflowError("can't convert negative value to unsigned long")
            _admit_terms(d + 1, "Reversing a polynomial to degree %d" % d)
            c = (c + [0] * (d + 1 - len(c)))[:d + 1]
        return Polynomial(self._ring, c[::-1])

    def truncate(self, n):
        """The terms of degree below n.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^6 + 4*x^4 - x^2 + 9).truncate(3), (x^2 + 1).truncate(0)
            (-x^2 + 9, 0)
        """
        if isinstance(n, str):
            raise TypeError("an integer is required")
        return Polynomial(self._ring, self._c[:max(int(n), 0)])

    def shift(self, n):
        """self times x^n; for n < 0 the terms of degree -n and up, divided by
        x^-n (the others dropped).

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 + 1).shift(3), (x^5 + x^3 + x).shift(-2), (x^2 + 1).shift(-5)
            (x^5 + x^3, x^3 + x, 0)
            sage: (x^2 + 1) << 2, (x^5 + x^3 + x) >> 2
            (x^4 + x^2, x^3 + x)
            sage: f = (x^2 + 1).shift(3000000); f.degree(), f.shift(-3000000), f.reverse()
            (3000002, x^2 + 1, x^2 + 1)
        """
        import operator
        try:
            # (an integer only, as Sage's: shift(3/2), shift(2.0) and shift('2') are refused)
            n = operator.index(n)
        except TypeError:
            raise TypeError("the shift must be an integer, not %r" % (n,)) from None
        if n >= 0:
            if not self._c:
                return Polynomial(self._ring, [])
            _admit_terms(len(self._c) + n, "Shifting a polynomial of degree %d by %d" % (len(self._c) - 1, n))
            return Polynomial(self._ring, [0] * n + self._c)
        return Polynomial(self._ring, self._c[-n:])

    def __lshift__(self, n):
        return self.shift(n)

    def __rshift__(self, n):
        # (Sage's >> takes what int() takes: y >> 2.0 is y >> 2)
        return self.shift(-int(n))

    def change_variable_name(self, var):
        """The same polynomial in a ring with the variable named var.

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: f = (x^2 + 1).change_variable_name('z'); f, f.parent()
            (z^2 + 1, Univariate Polynomial Ring in z over Rational Field)
        """
        if isinstance(var, (list, tuple)):
            if len(var) != 1:
                raise TypeError("Could not find a mapping of the passed element to this ring.")
            var = var[0]
        return _sa().PolynomialRing(self._ring._base, str(var))(self._c)

    def _residue_resultant(self, other):
        """The resultant with a polynomial over GF(q) or Z/n, else None.
        Residues are never lifted into ZZ or QQ: Sage reduces a polynomial
        over ZZ and answers there; one over QQ has no common parent with it.

        EXAMPLES::

            sage: t = ZZ['x'].gen(); x = GF(7)['x'].gen()
            sage: r = (t^2 + 3).resultant(x + 5); r, r.parent()
            (0, Finite Field of size 7)
            sage: (4*t^3 + t + 1).resultant(Zmod(4)['x']([1, 2, 3]))
            2
            sage: (QQ['x'].gen()/2).resultant(x)
            Traceback (most recent call last):
            ...
            TypeError: no common canonical parent for objects with parents: 'Univariate Polynomial Ring in x over Rational Field' and 'Univariate Polynomial Ring in x over Finite Field of size 7'
        """
        if _is_polynomial(other) or not hasattr(other, "parent"):
            return None
        P = other.parent()
        if type(other).__name__ == "Series":
            # (its list is not the whole of a truncated one)
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self._ring, P))
        if not hasattr(P, "variable_name") or not hasattr(P, "base_ring") or not hasattr(other, "list"):
            return None
        B = P.base_ring()
        if not hasattr(B, "characteristic") or not B.characteristic():
            return None
        if P.variable_name() != self._ring._name or self._ring._base is not ZZ:
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self._ring, P))
        a = P(self)
        if B.is_field():
            return a.resultant(other)
        if B.characteristic() == 1:
            return B(0)
        if not a or not other:
            raise ValueError("The Sylvester matrix is not defined for zero polynomials")
        # (Z/n: a determinant commutes with reduction, and lifting the reduced
        # pair keeps both degrees)
        f, g = (Polynomial(self._ring, [int(c) for c in h.list()]) for h in (a, other))
        return B(f.resultant(g))

    def resultant(self, other):
        """The resultant, by modular reduction after clearing denominators.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 - 2).resultant(x^2 - 3)
            1
            sage: (2 + 4*x + 6*x^2).resultant(2), R(0).resultant(x)
            (4, 0)
            sage: f, g = 2*x^5 + 3*x + 1, 3*x^3 - 5
            sage: f.resultant(g), g.resultant(f), f.discriminant()
            (-24028, 24028, 547664)
            sage: h, k = f/7, g/11
            sage: h.resultant(k), k.resultant(h), h.discriminant()
            (-24028/55240493, 24028/55240493, 547664/5764801)
            sage: S.<t> = QQ[]
            sage: a, b = S([2/3, -5/7, 3/10, 1/6]), S([5/14, -7/12, 3/8])
            sage: a.resultant(b), b.resultant(a), a.discriminant(), b.discriminant()
            (12193/13335840, 12193/13335840, -93473/171500, -197/1008)
            sage: S([3, 1]).resultant(RR['t']([1.5, 2]))
            -4.50000000000000

        The memory check before the computation uses Hadamard's bound
        ||a||^deg b ||b||^deg a on the integral resultant and allows
        for reconstruction and denominator powers::

            sage: try:  # sagebrush only
            ....:     R(2^100000 + 1).resultant(x^100000 + 1)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__)
            SagebrushMemoryError
        """
        from _sagebrush_lib import poly
        import fractions
        if type(other) is fractions.Fraction:
            # (a Python Fraction is not a Sage number: Sage refuses it here)
            raise TypeError("the resultant needs a polynomial in %s or a Sage number" % self._ring._name)
        r = self._residue_resultant(other)
        if r is not None:
            return r
        o = self._coerce(other)
        if o is None:
            # (over another ring that a common ring holds both of, there:
            # QQ's and a number field's, ZZ's and a finite field's)
            from _sage_polyops import _pair
            # (AA and QQbar: below)
            algebraic = type(getattr(_sa().parent(other), "base_ring", lambda: None)()).__name__ in ("_AlgebraicRealField", "_AlgebraicField")
            try:
                f, o = (None, None) if algebraic else _pair(self, other)
            except NotImplementedError:
                o = None
            if o is not None:
                return f.resultant(o)
            # (a polynomial in the same variable over another ring, RR or AA: the
            # result is in that ring, over RR the exact resultant of the two over RR, rounded)
            try:
                if other.parent().variable_name() != self._ring._name:
                    raise TypeError
                B = other.base_ring()
                if algebraic:
                    return _sa().PolynomialRing(B, self._ring._name)(self.list()).resultant(other)
                # (a real number's exact value: QQ(0.1) is the simplest fraction that rounds to it)
                exact = _F if B is _sa().RDF else lambda c: c.exact_rational() if hasattr(c, "exact_rational") else c
                # (both in B first: x - 100/3 and its image over RR have the resultant 0)
                f, o = (Polynomial(self._qq_ring(), [_F(exact(c)) for c in p]) for p in (map(B, self.list()), other.list()))
            except (AttributeError, TypeError, ValueError, ArithmeticError):
                raise TypeError("the resultant needs a polynomial in %s or a number" % self._ring._name) from None
            return other.base_ring()(f.resultant(o))
        # (over QQ the result is in QQ, integral or not, as Sage's)
        over_qq = self._ring._base is QQ or o._ring._base is QQ
        a, b = self.change_ring(QQ), o.change_ring(QQ)
        if not a or not b:
            return _sa().Rational._from_coprime_ints(0, 1) if over_qq else _sa().Integer(0)
        # (the engine's multimodular resultant of the integer polynomials
        # A = da a and B = db b: Res(a, b) = Res(A, B) / (da^deg b db^deg a);
        # the Euclidean algorithm over QQ grew its remainders' coefficients)
        da, A = a._integral()
        db, B = b._integral()
        _admit_resultant(A, B, da, db)
        r = poly.resultant(A, B)
        if not over_qq:
            return _sa().Integer(r)
        # Fraction division would run math.gcd's remainder loop in the
        # host on two integers of up to millions of bits. Sage's integer
        # gcd routes large operands to the engine's guarded half-gcd.
        d = da ** (len(B) - 1) * db ** (len(A) - 1) if r else 1
        g = _sa().gcd(r, d)
        return _sa().Rational._from_coprime_ints(r // g, d // g)

    def subresultants(self, other):
        """Nonzero Sylvester subresultants, in increasing index below the
        smaller degree. A degree gap can give two proportional rows.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^2 + 1).subresultants(x)
            [1]
            sage: f, g = 3*x^5 + 2*x + 1, 5*x^4 + 2
            sage: g.subresultants(f)
            [3637, 320*x + 400, 20*x + 25]
            sage: (f/2).subresultants(g/3)
            [3637/3888, 40/81*x + 50/81, 10/9*x + 25/18]
            sage: f.subresultants(f), g.subresultants(2)
            ([], [])
            sage: R(0).subresultants(x)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: Pseudo-division by zero is not possible
        """
        import _capacity
        import _memguard
        from _sagebrush_lib import poly
        f, g = self, self._coerce(other)
        if g is None:
            raise TypeError("expected a polynomial or a number")
        if not f or not g:
            raise ZeroDivisionError("Pseudo-division by zero is not possible")
        if f.degree() < g.degree():
            f, g = g, f
        m, n = len(f._c) - 1, len(g._c) - 1
        if not n:
            return []
        ring = self._qq_ring() if f._ring._base is QQ or g._ring._base is QQ else self._ring
        da, a = f._integral()
        db, b = g._integral()
        # Sum the minor sizes over j: sum(j+1)(n-j) = N(n+2)/3.
        # Include the denominator and the hex reply alongside the result.
        count = n * (n + 1) // 2
        x = max(abs(c).bit_length() for c in a) + len(a).bit_length() + (da - 1).bit_length()
        y = max(abs(c).bit_length() for c in b) + len(b).bit_length() + (db - 1).bit_length()
        bits = count * ((n + 2) * x + (3 * m - 2 * n + 2) * y) // 3
        need = 4096 + 256 * count + bits + 128 * (m + n)
        limit = _capacity.poly_share()
        if limit is None:
            limit = _ENGINE_POLY_DEFAULT_BYTES
        if need > limit:
            raise _memguard.memory_guard("Polynomial subresultants", need, limit, "one polynomial computation")
        # The engine has trimmed each row. As in _from_tokens, build
        # each coefficient just once, keeping integral ones as ints.
        from math import gcd
        rat = _sa().Rational._from_coprime_ints
        out = []
        for j, row in poly._subresultants(a, b):
            d = da ** (n - j) * db ** (m - j)
            if d != 1:
                for i, c in enumerate(row):
                    h = gcd(c, d)
                    row[i] = c // h if h == d else rat(c // h, d // h)
            p = Polynomial.__new__(Polynomial)
            p._ring, p._c = ring, row
            out.append(p)
        return out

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
            # (as Sage: the discriminant of a constant, or of 0, is 0)
            return self._ring._base(0)
        r = (-1) ** (n * (n - 1) // 2) * _F(self.resultant(self.derivative())) / _F(self.leading_coefficient())
        if self._ring._base is QQ:
            return _sa().Rational._from_coprime_ints(r.numerator, r.denominator)
        return _norm(r)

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
        from _sage_polyops import _pseudo_quo_rem
        return _pseudo_quo_rem(self, other)

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring,
        the largest k with p^k dividing self (over ZZ, in ZZ[x]).  The zero
        polynomial's is +Infinity, and at +Infinity it is minus the degree.

        EXAMPLES::

            sage: (QQ['t'].gen()^3 + 1).valuation(infinity)
            -3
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
        from _sage_polyops import _valuation
        Q = self._qq_ring()

        def quotient(g, h):
            q, r = Polynomial(Q, g._c).quo_rem(Polynomial(Q, h._c))
            if r._c or (self._ring._base is ZZ and any(not isinstance(a, int) for a in q._c)):
                return None
            return Polynomial(self._ring, q._c)
        return _valuation(self, p, "division by zero polynomial", quotient)

    def newton_slopes(self, p, lengths=False):
        from _sage_polyops import _newton_slopes, _pari_prime, _vq
        if len(self._c) < 2:
            return []
        q = _pari_prime(p)
        return _newton_slopes([_vq(c, q) if c else None for c in self._c], lengths)

    # ---- factoring
    def factor(self):
        """The factorization into irreducibles, as Sage: over ZZ the content's
        primes and primitive factors with positive leading coefficients; over
        QQ a rational unit and monic factors.

        EXAMPLES::

            sage: R.<x> = ZZ[]
            sage: (x^4 - 1).factor()
            (x - 1) * (x + 1) * (x^2 + 1)
            sage: F = (2*x^2 - 2).factor(); F, [g.degree() for g, e in F]
            (2 * (x - 1) * (x + 1), [0, 1, 1])
            sage: (x^6 - 1).factor()
            (x - 1) * (x + 1) * (x^2 - x + 1) * (x^2 + x + 1)
        """
        if not self._c:
            if self._ring._base is ZZ:
                raise ZeroDivisionError("division by zero")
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
            # (the content's primes and the unit are constants of ZZ[x], as Sage's)
            for p, e in (sa.factor(abs(content)) if abs(content) > 1 else []):
                items.append((Polynomial(self._ring, [p]), e))
            return PolyFactorization(items, Polynomial(self._ring, [unit]))
        d, c = self._integral()
        content, fs = poly.factor(c) if self.degree() > 0 else (c[0], [])
        items = []
        unit = _F(content) / d
        for g, e in fs:
            lc = g[-1]
            unit *= _F(lc) ** e
            # (each factor made monic in the engine: qpoly_scale by 1/lc)
            items.append((_from_tokens(self._ring, poly.qscale(g, _F(1, lc), raw=True)), e))
        return PolyFactorization(items, sa.QQ(unit), field=True)

    def root_field(self, names=...):
        """The number field generated by a root of this irreducible polynomial.

        EXAMPLES::

            sage: u = QQ['u'].gen()
            sage: (u^2 - 3).root_field('c').gen()^2
            3
        """
        if names is ...:
            raise TypeError("root_field() takes at least 1 positional argument (0 given)")
        # NumberField tests the primitive part over QQ. Content matters
        # over ZZ, where a prime constant is itself irreducible.
        if self.degree() <= 0:
            if self and self.base_ring() is ZZ and _sa().is_prime(abs(self[0])):
                return QQ
            raise ValueError("polynomial must be irreducible")
        if self.base_ring() is ZZ and abs(self.content()) != 1:
            raise ValueError("polynomial must be irreducible")
        if self.degree() == 1:
            return QQ
        if names is None:
            if not self.is_irreducible():
                raise ValueError("polynomial must be irreducible")
            raise TypeError("You must specify the name of the generator.")
        from _sage_nf import NumberField, _generator_name
        try:
            return NumberField(self, name=_generator_name(names))
        except ValueError as e:
            if "must be irreducible" in str(e):
                raise ValueError("polynomial must be irreducible") from None
            raise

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

    def splitting_field(self, names, map=False, simplify_all=False):
        """A field over which this rational polynomial splits.

        EXAMPLES::

            sage: x = polygen(QQ, 'x')
            sage: (x^3-2).splitting_field('s')
            Number Field in s with defining polynomial x^6 + 3*x^5 + 6*x^4 + 3*x^3 + 9*x + 9
        """
        from _sage_nfgalois import splitting, _Hom
        L = splitting(self, names, simplify_all)
        return (L, _Hom(QQ, L.one())) if map else L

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
        return all(e == 1 for _, e in self.factor())

    def __invert__(self):
        """1/self, in the field of fractions.

        EXAMPLES::

            sage: R.<x> = QQ[]; ~x, ~(2*x + 1), parent(~R(2)) is R.fraction_field()
            (1/x, 1/2/(x + 1/2), True)
        """
        return self.parent().fraction_field()(1) / self

    def radical(self):
        """The product of the distinct irreducible factors, with the
        leading coefficient; over ZZ times the radical of the content.

        EXAMPLES::

            sage: R.<x> = QQ[]; (5*(x - 2)^3*(x + 1)).radical()
            5*x^2 - 5*x - 10
            sage: S.<y> = ZZ[]; (18*y^4*(y - 1)).radical()
            6*y^2 - 6*y
        """
        import _sage_nthroot
        return _sage_nthroot.poly_radical(self)

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient is 1 when self's is, else the root in
        QQ or ZZ, positive for n even.

        EXAMPLES::

            sage: R.<x> = QQ[]; (9/4*(x - 2)^2).nth_root(2), ((x - 2)^3).nth_root(3)
            (-3/2*x + 3, x - 2)
            sage: (x^3 + 8).nth_root(3)
            Traceback (most recent call last):
            ...
            ValueError: not a 3rd power
        """
        import _sage_nthroot
        return _sage_nthroot.poly_root(self, n)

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
        # (over QQ the unit is a constant polynomial, and that of a constant its value, as Sage's)
        unit = _norm(unit) if self._ring._base is ZZ else Polynomial(self._ring, [unit]) if parts else _rational(unit)
        return PolyFactorization(items, unit, field=True, by_exponent=True)

    def roots(self, ring=None, multiplicities=True):
        """The roots in the base ring (or `ring`, ZZ or QQ): [(root, m)].

        EXAMPLES::

            sage: R.<x> = QQ[]
            sage: ((x - 1)^2 * (x + 1/2)).roots()
            [(-1/2, 1), (1, 2)]
            sage: (x^2 - 2).roots(), (x^2 - 2).roots(multiplicities=False)
            ([], [])
            sage: (x - 5).roots()[0][0] // 3, (x - 5).roots(ZZ)[0][0] // 3
            (5/3, 1)
            sage: sorted((x^2 - 2).roots(QuadraticField(2, 'a')), key=str)
            [(-a, 1), (a, 1)]

        In a finite field, as the polynomial over it::

            sage: (x^2 - 1).roots(ring=GF(5)), (x^2 + 1).roots(GF(9, 'c'), multiplicities=False)
            ([(4, 1), (1, 1)], [2*c + 2, c + 1])
            sage: (x^2 - 1).roots(Zmod(6), multiplicities=False)
            [5, 1]
            sage: ZZ['x'](0).roots(GF(5))
            Traceback (most recent call last):
            ...
            ValueError: roots of 0 are not defined

        A root far below 1 is kept to RR's precision; Sage 10.10 returns 0.0
        here, an intentional divergence (design/sage-deviations.md, "Roots that
        Sage rounds below its own precision")::

            sage: (x - 1/2^125).roots(RR)  # sagebrush only
            [(2.35098870164458e-38, 1)]
        """
        R = ring if ring is not None else self._ring._base
        sa = _sa()
        from _sage_padic import _is_padic_ring
        if _is_padic_ring(R) and self._ring._base in (ZZ, QQ):
            from _sage_padic_ext import exact_padic_roots
            return exact_padic_roots(self, R, multiplicities)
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
            if R is _sage_qqbar.AA or type(R).__name__ in ("RealDoubleField_", "ComplexDoubleField_"):
                return []
            if type(R).__name__ in ("_RealField", "RealField_", "ComplexField_"):
                from _sage_numfun import PariError
                raise PariError("zero polynomial in roots")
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
            if not self:
                if R is _sage_qqbar.AA:
                    return []
                raise ValueError("square-free decomposition not defined for zero polynomial")
            T = _sage_qqbar.AlgebraicReal if R is _sage_qqbar.AA else _sage_qqbar.AlgebraicNumber
            out = []
            factors = self.factor()
            # AA isolates the roots of each square-free part together.
            # A linear part alone has an exact rational root.
            degrees = {}
            for g, e in factors:
                if isinstance(g, Polynomial) and g.degree() > 0:
                    degrees[e] = degrees.get(e, 0) + g.degree()
            for g, e in factors:
                if isinstance(g, Polynomial) and g.degree() > 0:
                    for r in _sage_qqbar._roots_of(_sage_qqbar._primitive(g.list()), _sage_qqbar.AlgebraicNumber):
                        if r._is_real_gen():
                            root = T(r._gen, r._c, r._civ)
                            if R is _sage_qqbar.AA and r._is_rational():
                                q = r._q()
                                radius = abs(q) / 2**_sage_qqbar.PREC if degrees[e] > 1 else 0
                                root._isolation = _sage_qqbar._Iv._around(q, radius)
                            out.append((root, e))
                        elif T is _sage_qqbar.AlgebraicNumber:
                            out.append((r, e))
            from functools import cmp_to_key
            out.sort(key=cmp_to_key(lambda s, t: _sage_qqbar._root_cmp(s[0], t[0])))
            if R is _sage_qqbar.AA:
                # Splitting a quadratic into linear factors loses the
                # precision of the joint real-root isolation.
                previous = {}
                for r, e in out:
                    if degrees[e] == 2 and r._is_rational():
                        if e in previous:
                            _sage_qqbar._isolate_pair(previous[e], r)
                        previous[e] = r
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
                # (an element of the ring asked for: 2 in QQ, not in ZZ)
                out.append((_norm(r) if R is ZZ else _qq_coeff(_norm(r)), e))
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
        if " + " in s or " - " in s or not bare_unit and s.startswith("-"):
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


class PolyFactorization(_parents.FactorizationOrder, list):
    """Factors ordered by degree, multiplicity and polynomial.

    EXAMPLES::

        sage: x = ZZ['x'].gen(); factor(-12*x)
        (-1) * 3 * 2^2 * x
        sage: factor(ZZ['x'](-12))
        -1 * 2^2 * 3
    """
    def __init__(self, items, unit, field=False, by_exponent=False, constant=None, constant_value=None, sort_key=None):
        # (sort_key: another order of the factors, such as that of inexact ones by their coefficients)
        self._sort_key = sort_key
        scalar = constant_value is not None or constant is not None
        self._set_powers(items, unit, scalar, sort=not by_exponent)

    def sort(self):
        key = getattr(self, "_sort_key", None)
        if key is None:
            return super().sort()
        list.sort(self, key=key)


class _FractionFactorization(PolyFactorization):
    def __init__(self, field, items, unit):
        # The input factorizations are already ordered within each
        # (degree, exponent) group. Keep their native coefficient order.
        super().__init__([], unit, field=True)
        self._parent = field
        if field is QQ:
            list.extend(self, sorted(items))
        else:
            list.extend(self, sorted(items, key=lambda t: (t[0].degree(), t[1])))

    def __repr__(self):
        if self._parent is QQ and self:
            return repr(_sa().Factorization(self, self._unit))
        return super().__repr__()

    __str__ = __repr__

    def value(self):
        """Reconstruct in the fraction field, including negative powers."""
        v = self._parent(self._unit)
        for f, e in self:
            v *= self._parent(f) ** e
        return v

    expand = value


import _sage_frac as _frac
_frac._install_ring_extras(PolynomialRing_)


# (the engine's own default when no memory figure is known: poly_share's None)
_ENGINE_POLY_DEFAULT_BYTES = 512 << 20


def _resultant_bound_bits(A, B):
    """An upper bound on the bits of Res(A, B) for integer coefficient lists
    (constant term first, nonzero, trimmed): Hadamard's on the Sylvester
    determinant, deg B log2 ||A|| + deg A log2 ||B|| + 2, with log2 ||C|| at
    most the largest coefficient's bits plus half log2 of their number; for
    a constant c, c^n."""
    m, n = len(A) - 1, len(B) - 1
    if m == 0:
        return abs(A[0]).bit_length() * n + 1
    if n == 0:
        return abs(B[0]).bit_length() * m + 1

    def lg(C):
        return max(abs(c).bit_length() for c in C) + len(C).bit_length() / 2 + 1

    return int(n * lg(A) + m * lg(B)) + 2


def _resultant_pow_peak(c, e):
    """An upper bound on the live bytes of the engine's c^e, the resultant
    of the constant c and a polynomial of degree e (engine/arith zpoly.rs,
    const_pow): binary powering on the k 64-bit words of |c|, where c^j has
    at most ceil(j bits(c) / 64) words.  A product of la- and lb-word factors
    into m = la + lb words holds |c|, the power so far (the previous
    product's m words, or k) and the product, 8 (k + previous m + m) bytes,
    and 64 N more when both factors are over 128 words (zmul's
    SCHOOLBOOK_WORDS: ntt.rs's mul_words_local_peak, 64 N + 8 m with the
    product, N = m - 1 padded to a power of two); at the end |c|, the last
    product and the result made from it (dashu's buffer, m + m/8 + 2 words).

    The engine's test of these bytes (engine/arith/tests/
    resultant_const_alloc.rs) pins the same values::

        sage: from _sage_poly import _resultant_pow_peak  # sagebrush only
        sage: [_resultant_pow_peak(c, e) for c, e in ((2^1024, 1024), (2, 100000), (2^100000, 1))]  # sagebrush only
        [2294088, 299672, 39088]
    """
    if e <= 0:
        return 0
    cb = abs(c).bit_length()
    k = -(-cb // 64)
    peak, j, cap = 0, 1, k

    def product(la, lb):
        nonlocal peak, cap
        m = la + lb
        ntt = 0 if min(la, lb) <= 128 else 64 * (1 << (m - 2).bit_length())
        peak, cap = max(peak, 8 * (k + cap + m) + ntt), m

    for bit in bin(e)[3:]:
        product(-(-(j * cb) // 64), -(-(j * cb) // 64))
        j *= 2
        if bit == "1":
            product(-(-(j * cb) // 64), k)
            j += 1
    return max(peak, 8 * (k + 2 * cap + cap // 8 + 2))


def _admit_terms(n, what, each=32):
    """Refuse, before any coefficient list is built, a dense polynomial of n
    coefficients that the memory left cannot hold (the memory guard's error):
    each bytes a coefficient.  32 is for a list whose new entries are one
    shared zero (a shift, one large power of x): the list, the ring's own
    copy of it and the room that copy grows into."""
    if n > _TERMS_ASKED:
        import _capacity
        import _memguard
        need, limit = n * each, _capacity.room()
        if need > limit:
            raise _memguard.memory_guard(what, need, limit, "one polynomial")
        if n >= 1 << 27 and _memguard.where() != "package":
            # (V8's longest list, whatever the memory; past it by half, V8 ends the process)
            raise MemoryError("%s needs a list of %d coefficients, more than the JavaScript engine's longest (about 2^27 = 134217728). "
                              "The Python package (pip install sagebrush) has no such limit." % (what, n))


# The bits of a power (its number of coefficients times the width of each)
# from which its memory is looked at before the first product: below them the
# engine's product takes at most 64 MiB or so, which it doesn't ask for either.
_POWER_BITS_ASKED = 1 << 25


def _monomial_power(f, n):
    """(c x^d)^n for c != 0 and n > 1, made without a product of polynomials."""
    d, c = (len(f._c) - 1) * n, f._c[-1]
    _admit_terms(d + 1, "A power of degree %d of a polynomial" % d)
    if c != 1 and c != -1:
        m = max(abs(int(c.numerator)), int(c.denominator)) if isinstance(c, _F) else abs(int(c))
        # (m^n has more than (bits(m) - 1) n bits: a lower bound; 2^30 bits is the longest int of a JavaScript
        # engine; elsewhere the memory decides, for the number and the last product's work, about as much again)
        bits = (m.bit_length() - 1) * n
        if bits > 1 << 30:
            import _capacity
            import _memguard
            what, room = "A coefficient of this power of a polynomial", _capacity.room()
            if _memguard.where() != "package":
                raise _memguard.memory_guard(what, bits // 8, 1 << 27, "one number", fixed=True)
            if bits // 2 > room:
                raise _memguard.memory_guard(what, bits // 2, room, "one number")
    return Polynomial(f._ring, [0] * d + [c ** n])


def _packed_power(f, n):
    """f^n, for n > 1 and f of at least two terms, as the power of one integer, or None where that is too long.

    With L the common denominator, P = L f and s the sum of the absolute values of P's coefficients, every coefficient of
    P^n is at most s^n in absolute value.  So P^n is read off P(2^w)^n when 2^(w - 1) > s^n: the digits to base 2^w
    between -2^(w - 1) and 2^(w - 1), found by halving."""
    import math
    L = math.lcm(*(int(c.denominator) for c in f._c if isinstance(c, _F)))
    c = [int(x * L) for x in f._c]
    size = (len(c) - 1) * n + 1
    s = sum(abs(x) for x in c)
    # (outside the browser's integers a long product is slower than the engine's)
    most = 1 << 29 if _sys.implementation.name == "pyjs" else 1 << 20
    if size * n * (s.bit_length() - 1) > most:
        return None
    w = (s ** n).bit_length() + 2
    if size * w > most:
        return None
    if size * w > _POWER_BITS_ASKED:
        # (the integer, its two halves and the coefficients read off it, and the working space of its last product)
        import _capacity
        share = _capacity.poly_share()
        if size * w > (_ENGINE_POLY_DEFAULT_BYTES if share is None else share):
            return None
    a = q = _joined(c, w)
    for bit in bin(n)[3:]:
        q = _long_product(q, q)
        if bit == "1":
            q = _long_product(q, a)
    out, rest = [], [(q, size)]
    while rest:
        q, m = rest.pop()
        if m == 1:
            out.append(q)
            continue
        h = m // 2
        k = h * w
        lo = q & ((1 << k) - 1)
        q >>= k
        if lo >> (k - 1):  # (a negative number below: it borrowed one)
            lo -= 1 << k
            q += 1
        rest.append((q, m - h))
        rest.append((lo, h))
    if L == 1:
        return Polynomial(f._ring, out)
    from _sagebrush_lib import poly
    return _from_tokens(f._ring, poly.qscale(out, _F(1, L ** n), raw=True))


def _long_product(a, b):
    """The integer a b, by products of at most 2^26 bits.  Stop is heard where a pass of a loop begins, never within a
    product of integers, so the shorter products are made in one."""
    if a.bit_length() + b.bit_length() <= 1 << 26:
        return a * b
    if abs(a) < abs(b):
        a, b = b, a
    h = a.bit_length() // 2
    hi, lo = a >> h, a & ((1 << h) - 1)
    if a != b:
        x, z = [_long_product(u, b) for u in (hi, lo)]
        return (x << h) + z
    x, z, m = [_long_product(u, u) for u in (hi, lo, hi + lo)]
    return (x << (2 * h)) + ((m - x - z) << h) + z


def _joined(c, w):
    """The sum of c[i] 2^(w i), by halves."""
    while len(c) > 1:
        c = [c[i] + (c[i + 1] << w) if i + 1 < len(c) else c[i] for i in range(0, len(c), 2)]
        w *= 2
    return c[0]


def _admit_power(f, n):
    """Refuse f^n, for n > 1 and f of at least two terms, before its first
    product when the memory cannot hold the last one: by its degree, or by a
    lower bound of its size (a product of m words takes at least 80 m bytes
    in the engine, zmul's peak), so that no power that fits is refused.  With L the lcm of f's denominators and P = L f, the numerators
    of f^n over the common denominator L^n are P^n's coefficients (Gauss: L
    is prime to P's content), the largest at least M^n / (n deg f + 1), M
    the largest absolute value of P on the unit circle, itself at least
    |P(1)|, |P(-1)| and the 2-norm of P's coefficients (Parseval).  The
    engine's slot for a coefficient also holds the denominators and the
    largest numerators of the last product's two factors f^i and f^(n - i):
    together L^n, and a numerator at least the n-th power of f's content
    (its numerators' gcd), of its first and of its last nonzero one."""
    import math
    d = (len(f._c) - 1) * n
    what = "A power of degree %d of a polynomial" % d
    _admit_terms(d + 1, what, _EACH_NEW)
    if f._ring._base is ZZ and \
            (d + 1) * n * (max(abs(c) for c in f._c).bit_length() + len(f._c).bit_length()) <= _POWER_BITS_ASKED:
        return  # (an upper bound of its size: the usual case)
    pairs = [(int(c.numerator), int(c.denominator)) if isinstance(c, _F) else (int(c), 1) for c in f._c]
    content, L = 0, 1
    for p, q in pairs:
        content = math.gcd(content, p)
        if L % q:
            L = L // math.gcd(L, q) * q
    # the coefficients in units of 2^-s, cut towards 0, the largest of about 64 bits
    s = 64 - max(p.bit_length() - q.bit_length() for p, q in pairs if p)
    v = []
    for p, q in pairs:
        a = (abs(p) << s) // q if s >= 0 else (abs(p) >> -s) // q
        v.append(-a if p < 0 else a)
    # (at 1 and at -1 the cuts cost less than a unit for each coefficient)
    value = max(0, max(abs(sum(v)), abs(sum(v[::2]) - sum(v[1::2]))) - len(v))

    def lg(m):
        k = max(m.bit_length() - 53, 0)
        return k + math.log2(m >> k)

    each = n * (lg(max(sum(a * a for a in v), value * value)) / 2 - s + lg(L) - 1e-9) - math.log2(d + 1)
    ends = max(content, abs(pairs[-1][0]), abs(next(p for p, q in pairs if p)))
    each = max(each, n * (lg(L) + lg(ends) - 1e-9))
    if each > 0 and (d + 1) * each > _POWER_BITS_ASKED:
        import _capacity
        import _memguard
        need, limit = 10 * int((d + 1) * each) // 8, _capacity.poly_share()
        if limit is None:
            limit = _ENGINE_POLY_DEFAULT_BYTES
        if need > limit:
            raise _memguard.memory_guard(what, need, limit, "one polynomial computation")


def _admit_resultant(A, B, da=1, db=1):
    """Refuse a resultant that cannot fit the memory share of one polynomial
    computation (_capacity.poly_share), before the engine builds it: at the
    end of the call the result (its bound's size, b bytes), its hex string
    (2b) and the serialized reply (2b) coexist, 5b in all. Allow
    separately for powering, the wasm CRT tree and normalization."""
    import _capacity
    import _memguard
    size = (_resultant_bound_bits(A, B) + 7) // 8
    need = 5 * size
    if len(A) == 1 or len(B) == 1:
        c, e = (A[0], len(B) - 1) if len(A) == 1 else (B[0], len(A) - 1)
        need = max(need, _resultant_pow_peak(c, e))
    elif _sys.implementation.name == "pyjs":
        # Linear live space: a pair of words per 30 result bits,
        # digit powers and geometrically shrinking subtree products.
        # Allow the bigint gcd's 160x workspace for large products,
        # reductions and transform scratch, plus both residue vectors.
        need = 160 * size + 8 * (len(A) + len(B)) + 4096
    if da != 1 or db != 1:
        bits = (da - 1).bit_length() * (len(B) - 1) + (db - 1).bit_length() * (len(A) - 1)
        need = max(need, 5 * ((bits + 8) // 8))
    limit = _capacity.poly_share()
    if limit is None:
        limit = _ENGINE_POLY_DEFAULT_BYTES
    if need > limit:
        raise _memguard.memory_guard("This resultant of polynomials of degrees %d and %d" % (len(A) - 1, len(B) - 1),
                                     need, limit, "one polynomial computation")
