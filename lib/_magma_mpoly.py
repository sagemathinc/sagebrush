"""Magma's lexicographic polynomial rings, loaded on the first construction.
The elements wrap _sage_mpoly polynomials. Keep names on the Magma parent
so renaming never mutates a cached backend ring.
"""

import _magma as _m
import _sage_mpoly as _mp
from _magma import (MRange, MSeq, MTuple, _MFinField, _MMRefusal, _MPairUniverse,
                    _QQ, _ZZ, _int, _is_ff, _num, _poly_admit, _qelt)


def _refuse(name, what, pos=None):
    raise _MMRefusal(what + " is not supported yet", "'%s'" % name, True, pos)


def _admit(n, terms, degree=0, bits=0):
    # The collection allowance for rank, degree and number of terms, plus
    # space for exponent tuples, coefficients and temporary products.
    need = max(n, degree, terms) * _m._COLLECT_COST
    _poly_admit(max(need, terms * (32 * n + 32 * ((bits + 7) // 8))),
                "A multivariate polynomial computation")


def _bits(c):
    return abs(c.numerator).bit_length() + c.denominator.bit_length()


def ring(base, n):
    if not (base is _QQ or base is _ZZ or isinstance(base, _MFinField) and base.n == 1):
        _refuse("PolynomialRing", "a multivariate polynomial ring over this base")
    _admit(n, 0)
    return _MMRing(base, n)


_COMMON = frozenset("Type Sprint Sprintf BaseRing CoefficientRing".split())


class _MMValue:
    # Sort and the extrema compare sequence entries directly.
    def __lt__(self, other):
        _refuse("lt", "ordering multivariate values")

    __gt__ = __lt__


class _MMRing(_MMValue):
    _intrinsics = _COMMON | {"Rank", "AssignNames"}

    def __init__(self, base, n):
        self.base, self.n, self.names = base, n, None
        B = _m._sa.QQ if base is _QQ else _m._sa.ZZ if base is _ZZ else base.K
        self.P = _mp.MPolynomialRing(B, n, "x", order="lex")

    def rank(self):
        return self.n

    def _magma_names(self, names):
        if len(names) != self.n or not all(type(s) is str for s in names):
            _refuse("AssignNames", "this list of variable names")
        self.names = tuple(names)

    def _magma_gen(self, i):
        if not _int(i) or not 1 <= i <= self.n:
            _refuse(".", "this generator index")
        return _MMPoly(self, i - 1)

    def __repr__(self):
        if self.names is None:
            _refuse("Sprint", "printing an unnamed multivariate polynomial ring")
        base = _m._gf_name(self.base) if isinstance(self.base, _MFinField) else str(self.base)
        _poly_admit(sum(len(s) + 2 for s in self.names) * 8, "Printing a multivariate polynomial ring")
        return "Polynomial ring of rank %d over %s\nOrder: Lexicographical\nVariables: %s" % (
            self.n, base, ", ".join(self.names))

    def has_scalar(self, x):
        if isinstance(self.base, _MFinField):
            return _int(x) or _is_ff(x) and x.parent() is self.base.K
        return _int(x) if self.base is _ZZ else _num(x) and not isinstance(x, bool)

    def base_scalar(self, c):
        return self.scalar(c if isinstance(self.base, _MFinField) else int(c) if self.base is _ZZ else c)

    def scalar(self, x):
        if self.base is _QQ and _num(x):
            return _qelt(x)
        if self.base is _ZZ and _int(x):
            return int(x)
        if isinstance(self.base, _MFinField):
            if _int(x) or _is_ff(x) and x.parent() is self.base.K:
                return self.base.K(x)
        _refuse("!", "this multivariate coefficient coercion")

    def _magma_contains(self, x):
        if isinstance(x, _MMPoly):
            if x.R is not self:
                _refuse("in", "membership of a polynomial of another ring")
        else:
            self.scalar(x)
        return True

    def admit_length(self, size):
        # Even when every element is already in this ring, the result needs slots.
        _poly_admit(size * _m._COLLECT_COST, "A multivariate polynomial computation")

    def admit_constants(self, count):
        # Coercing each scalar needs its own constant exponent tuple.
        _admit(self.n, count)

    def admit_items(self, items):
        self.admit_constants(items.size() if isinstance(items, MRange) else sum(1 for x in items if not isinstance(x, _MMPoly)))

    def _magma_coerce(self, x):
        if isinstance(x, _MMPoly) and x.R is self:
            return x
        _admit(self.n, 1)
        return _MMPoly(self, self.P(self.scalar(x)))


class _MMPoly(_MMValue):
    _intrinsics = _COMMON | frozenset((
        "Parent Degree TotalDegree Terms Monomials Coefficients LeadingTerm Evaluate "
        "Derivative Factorization Factorisation IsZero IsOne LeadingMonomial Content PrimitivePart ContentAndPrimitivePart Contpp").split())

    def __init__(self, R, p):
        # A generator needs only its index. Never retain a rank-sized
        # exponent tuple per generator in a sequence such as [R.i : i in I].
        self.R, self._value = R, p

    @property
    def p(self):
        if isinstance(self._value, int):
            _admit(self.R.n, 1)
            return self.R.P.gen(self._value)
        return self._value

    def exponent_bytes(self):
        return 0 if isinstance(self._value, int) else 32 * self.R.n * len(self._value)

    def _magma_parent(self):
        return self.R

    def _magma_degree(self):
        return int(self.p.total_degree())

    def __repr__(self):
        # GF(p) uses nonnegative residues. In particular -x over GF(5)
        # prints as 4*x, unlike the backend's balanced representatives.
        names = self.R.names
        parts = []
        for e, c in self.p._terms():
            mono = "*".join((names[i] if names else "$.%d" % (i + 1)) +
                            ("^%d" % k if k > 1 else "") for i, k in enumerate(e) if k)
            a = abs(c)
            term = str(a) if not any(e) else mono if a == 1 else str(a) + "*" + mono
            sign = (" - " if parts else "-") if c < 0 else (" + " if parts else "")
            parts.append(sign + term)
        return "".join(parts) if parts else "0"

    def __neg__(self):
        return _MMPoly(self.R, -self.p)

    def __eq__(self, other):
        if _int(other):
            return self.p == other
        return isinstance(other, _MMPoly) and self.R is other.R and self.p == other.p

    def __lt__(self, other):
        # The ring's lex order compares monomials independently of their
        # display names. No coefficient ordering is assumed.
        if isinstance(other, _MMPoly) and self.R is other.R:
            f, g = self.p, other.p
            if f and g:
                a, b = f._leading()[0], g._leading()[0]
                if a != b or f == g:
                    return a < b
        _refuse("lt", "ordering multivariate values")

    def __gt__(self, other):
        if isinstance(other, _MMPoly):
            return other < self
        _refuse("gt", "ordering multivariate values")

    @staticmethod
    def binary(op, a, b, pos):
        if op == "^":
            if not isinstance(a, _MMPoly) or not _int(b) or b < 0:
                _refuse(op, "this multivariate power", pos)
            return a.power(b)
        R = (a if isinstance(a, _MMPoly) else b).R
        f, g = R._magma_coerce(a).p, R._magma_coerce(b).p
        if op == "/" and (not g.is_constant() or not g or R.base is _ZZ and g != 1 and g != -1):
            _refuse(op, "multivariate division by a non-unit", pos)
        if isinstance(R.base, _MFinField):
            bits = R.base.p.bit_length()
        else:
            # A common denominator divides the product of the input
            # denominators, even for a sum of products.
            bits = sum(_bits(c) for p in (f, g) for c in p._d.values())
        if op == "*":
            _admit(R.n, len(f) * len(g), int(f.degree() + g.degree()), bits)
            return _MMPoly(R, f * g)
        _admit(R.n, len(f) + len(g), bits=bits)
        if op == "/":
            if R.base is _ZZ:
                return _MMPoly(R, f if g == 1 else -f)
            return _MMPoly(R, f / g)
        return _MMPoly(R, f + g if op == "+" else f - g)

    def power(self, k):
        R, f = self.R, self.p
        if k == 0:
            return _MMPoly(R, R.P.one())
        if k == 1 or not f:
            return self
        degree = self._magma_degree() * k
        _admit(R.n, 1, degree)
        # At most binomial(k + t - 1, t - 1) products of t distinct
        # terms. Stop at the first partial bound that cannot fit.
        terms = 1
        for i in range(1, min(k, len(f) - 1) + 1):
            terms = terms * (max(k, len(f) - 1) + i) // i
            _admit(R.n, terms, degree)
        if isinstance(R.base, _MFinField):
            bits = R.base.p.bit_length()
        else:
            # Clearing denominators costs at most the sum of their bit
            # lengths. A coefficient adds at most len(f)^k products.
            bits = k * (sum(_bits(c) for c in f._d.values()) + len(f).bit_length())
        _admit(R.n, terms, degree, bits)
        return _MMPoly(R, f ** k)

    def coefficients(self):
        return MSeq((self.R.scalar(c) for c in self.p.coefficients()), self.R.base)

    def terms(self):
        return MSeq((_MMPoly(self.R, self.p._new({e: c})) for e, c in self.p._terms()), self.R)

    def monomials(self):
        return MSeq((_MMPoly(self.R, g) for g in self.p.monomials()), self.R)

    def leading_term(self):
        if not self.p:
            _refuse("LeadingTerm", "the leading term of zero")
        return _MMPoly(self.R, self.p.lt())

    def evaluate(self, xs):
        if not isinstance(xs, (MRange, MSeq, MTuple)):
            raise _m._bad_types("Evaluate", (self, xs))
        if len(xs) != self.R.n:
            raise _m._arg_error("Evaluate", "Argument 2 must have length %d" % self.R.n)
        if not all(self.R.has_scalar(x) for x in xs):
            return self._evaluate_in(list(xs))
        vals = [self.R.scalar(x) for x in xs]
        if not isinstance(self.R.base, _MFinField):
            bits = max(_bits(x) for x in vals) * max(0, self._magma_degree())
            _admit(self.R.n, len(self.p), bits=bits)
        return self.R.scalar(self.p(vals))

    def _evaluate_in(self, xs):
        """The value at elements of other rings (rationals for a polynomial over the integers, polynomials, reals):
        in the ring where they and the coefficients meet, a constant polynomial's too."""
        for k, x in enumerate(xs, 1):
            if isinstance(x, (bool, str, MSeq, MRange, MTuple)):
                raise _m._arg_error("Evaluate", "Tuple entry %d is not a ring element" % k)
            if isinstance(self.R.base, _MFinField) and _num(x) and not _int(x):
                raise _m._arg_error("Evaluate", "Tuple entry %d is not compatible" % k)
        total = _m._mul(self.R.base_scalar(0), xs[0])
        for x in xs[1:]:
            total = _m._add(total, _m._mul(0, x))
        for exps, c in self.p._d.items():
            t = self.R.base_scalar(c)
            for x, e in zip(xs, exps):
                if e:
                    t = _m._mul(t, _m._pow(x, int(e)))
            total = _m._add(total, t)
        return total

    def evaluate_one(self, var, x):
        """The polynomial with x for one variable, given by its number or itself: in the same ring."""
        n = self.R.n
        if isinstance(var, _MMPoly) and var.R is self.R and var.p.is_monomial() and var.p.degree() == 1:
            var = next(i for i in range(1, n + 1) if var.p == self.R._magma_gen(i).p)
        if isinstance(var, _MMPoly):
            raise _m._arg_error("Evaluate", "Argument 2 is not a variable")
        if not _int(var):
            raise _m._bad_types("Evaluate", (self, var, x))
        if not 1 <= var <= n:
            raise _m._arg_error("Evaluate", "Value for variable number (%d) should be in the range [1..%d]" % (var, n))
        if not (self.R.has_scalar(x) or isinstance(x, _MMPoly) and x.R is self.R):
            raise _m._arg_error("Evaluate", "Argument 3 not coercible into coefficient ring")
        x = self.R._magma_coerce(x)
        return self.R._magma_coerce(self._evaluate_in([x if i == var else self.R._magma_gen(i) for i in range(1, n + 1)]))

    def derivative(self, var):
        if not (isinstance(var, _MMPoly) and var.R is self.R and var.p.is_monomial() and var.p.degree() == 1):
            _refuse("Derivative", "a partial derivative without a generator of this ring")
        return _MMPoly(self.R, self.p.derivative(var.p))

    def factorization(self):
        if self.R.base is not _QQ or not self.p:
            _refuse("Factorization", "this multivariate factorization")
        # Monic over Q. For a common monomial support compare coefficients
        # from the leading term down (x-y before x+y). No order pinned yet
        # between factors with different supports.
        try:
            raw = self.p.factor()
        except (ArithmeticError, ValueError, RuntimeError):
            _refuse("Factorization", "factoring this polynomial")
        _admit(self.R.n, sum(len(g) for g, e in raw))
        factors = [(g / g.lc(), int(e)) for g, e in raw if not g.is_constant()]
        if any(g._d.keys() != factors[0][0]._d.keys() for g, e in factors):
            _refuse("Factorization", "ordering factors with different monomials")
        factors.sort(key=lambda t: t[0].coefficients())
        out = MSeq((MTuple([_MMPoly(self.R, g), e]) for g, e in factors), _MPairUniverse((self.R, _ZZ)))
        return _m._multi([out, _qelt(self.p.lc())], show=1)


class _MMIdeal(_MMValue):
    _intrinsics = {"GroebnerBasis", "Type"}

    def __init__(self, R, gens):
        if len(gens) == 1 and isinstance(gens[0], MSeq):
            gens = gens[0]
        self.R = R
        # The ideal retains the expanded generators, unlike a sequence.
        _admit(R.n, len(gens))
        self.gens = [R._magma_coerce(g).p for g in gens]

    def __repr__(self):
        _refuse("Sprint", "printing a multivariate ideal")

    def basis(self):
        if self.R.base is _ZZ or not any(self.gens):
            _refuse("GroebnerBasis", "a basis over the integers or for the zero ideal")
        _admit(self.R.n, sum(len(g) for g in self.gens))
        try:
            basis = self.R.P.ideal(self.gens).groebner_basis()
        except (ArithmeticError, ValueError, RuntimeError):
            _refuse("GroebnerBasis", "computing this basis")
        _admit(self.R.n, sum(len(g) for g in basis))
        _admit(self.R.n, 0, max(int(g.degree()) for g in basis))
        return MSeq((_MMPoly(self.R, g) for g in basis), self.R)


_m._MMRing, _m._MMPoly, _m._MMIdeal = _MMRing, _MMPoly, _MMIdeal
