"""Uniformizers, S-class groups and the Selmer groups K(S, m) of number fields, loaded on first use.

Each step rests on a proof written here (no text is cited for it):
- S-class group. Every ideal of the ring O_S of S-integers is J O_S for an ideal J of O, which is unique once J is
  prime to S; J O_S = x O_S exactly when J differs from (x) by primes of S. So Cl(O_S) = Cl / <classes of S>, computed
  by the Smith form of the relation lattice.
- K(S, m), the x in K* whose valuations outside S are multiples of m, modulo m-th powers. Sending x to the S-class of J
  with x O_S = J^m gives an exact sequence 1 -> O_S^*/m -> K(S, m) -> Cl_S[m] -> 1: if J = y O_S, then x / y^m is an
  S-unit; an S-unit that is an m-th power in K is one of an S-unit; and J^m = x O_S for every class J of order
  dividing m. By Dirichlet's S-unit theorem O_S^* is mu_K x Z^(r1 + r2 - 1 + #S), so |K(S, m)| = gcd(m, w) m^(rank) times
  |Cl_S[m]|. The generators: the S-units, and for each cyclic factor C_d of Cl_S with g = gcd(d, m), the element
  b^(m/g) with J^g = b O_S, J in the class c^(d/g) (c the factor's generator). Each one's stated order kills it, they
  generate (the images generate Cl_S[m], the rest lies in the kernel), and the product of the orders is |K(S, m)|:
  so the group is the direct sum of the cyclic groups they generate.
- The approximation in _uniformizer is our own."""

from _sage_nf_classgroup import ClassGroup, _IdealClass, _cyc_repr, _principal_generator, _smith


def _prime_of(K, P):
    from _sage_nf_ideal import NumberFieldIdeal, _as_prime_ideal
    if not isinstance(P, NumberFieldIdeal):
        P = K.ideal(P)
    if P.number_field() is not K:
        raise ValueError("expected a prime ideal of this field")
    if not P.is_prime():
        raise ValueError("%r is not a prime ideal" % (P,))
    return _as_prime_ideal(K, P)


def _uniformizer(K, P, others):
    if others not in ("positive", "negative"):
        raise ValueError("others must be 'positive' or 'negative'")
    P = _prime_of(K, P)
    # P = (p, pi). If pi is in P^2, then p is not (else P would be in P^2), and v(pi + p) = 1.
    p, pi = K(P.smallest_integer()), P.gens_two()[1]
    x = pi if pi and K.ideal(pi).valuation(P) == 1 else pi + p
    if others == "positive":
        return x
    # (x) = P J with J integral and prime to P. Divide by a z in J that is 1 modulo P.
    J = K.ideal(x) / P
    if J.norm() == 1:
        return x
    return x / K.solve_CRT([0, 1], [J, P])


def _prime_set(K, S):
    """The distinct primes of S (a prime, or a list or tuple of them), in the order given."""
    from _sage_nf_ideal import NumberFieldIdeal
    if S is None:
        S = ()
    if isinstance(S, NumberFieldIdeal):
        S = (S,)
    out = []
    for P in S:
        P = _prime_of(K, P)
        if P not in out:
            out.append(P)
    return tuple(out)


class _SIdealClass(_IdealClass):
    def __repr__(self):
        if self.is_one():
            return "Trivial S-ideal class"
        return "Fractional S-ideal class (%s)" % ", ".join(repr(g) for g in self.ideal().gens_reduced())


class SClassGroup(ClassGroup):
    """The class group of the ring of S-integers: the class group modulo the classes of the primes in S.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: K.<a> = NumberField(x^3 + 12*x + 3)
        sage: K.class_group().invariants(), K.S_class_group(K.primes_above(5)).invariants()
        ((4,), ())
    """
    _element = _SIdealClass

    def __init__(self, K, S, proof=None):
        C = K.class_group(proof=proof)
        self._classes, self._S = C, S
        k = C.ngens()
        rows = [list(C(P).exponents()) for P in S] if k else []
        rows += [[n * int(i == j) for j in range(k)] for i, n in enumerate(C.invariants())]
        # x -> (x V)_t mod d_t maps the class group onto the quotient, Vi its inverse on representatives
        d, self._V, self._Vi = _smith(rows, k, C.order())
        self._places = sorted((t for t in range(k) if d[t] > 1), key=lambda t: -d[t])
        cyc = tuple(d[t] for t in self._places)
        h = 1
        for n in cyc:
            h *= n
        super().__init__(K, h, cyc, C._unconditional)

    def __eq__(self, other):
        return isinstance(other, SClassGroup) and self._classes == other._classes and set(map(repr, self._S)) == set(map(repr, other._S))

    def S(self):
        """The primes that were made trivial."""
        return self._S

    def _project(self, e):
        return [sum(a * row[t] for a, row in zip(e, self._V)) for t in self._places]

    def _representative(self, e):
        # an ideal whose class in the full group maps to the class with coordinates e
        C = self._classes
        x = [sum(a * self._Vi[t][j] for a, t in zip(e, self._places)) for j in range(C.ngens())]
        return C._element(C, x).ideal()

    def _by_relations(self):
        return False

    def _representatives(self):
        return _Representatives(self)

    def __call__(self, ideal):
        from _sage_nf_ideal import NumberFieldIdeal
        if isinstance(ideal, _SIdealClass) and ideal.parent() == self:
            return ideal
        if isinstance(ideal, _IdealClass) and ideal.parent() == self._classes:
            return _SIdealClass(self, self._project(ideal.exponents()), ideal.ideal())
        if not isinstance(ideal, NumberFieldIdeal):
            ideal = self._K.ideal(ideal)
        return _SIdealClass(self, self._project(self._classes(ideal).exponents()), ideal)

    def __repr__(self):
        h = self.order()
        s = "S-class group of order %d" % h
        return s + (" with structure %s" % _cyc_repr(self._cyc) if h > 1 else "") + " of %r" % (self._K,)


class _Representatives:
    def __init__(self, group):
        self._group = group

    def get(self, e):
        return self._group._representative(e)


def _s_class_group(K, S, proof):
    return SClassGroup(K, _prime_set(K, S), proof)


def _split(K, I, S, proof):
    """b in K with (b) = I times a product of powers of the primes in S, for an ideal I whose S-class is trivial."""
    from _sage_nf import _nf
    C = K.class_group(proof=proof)
    k = C.ngens()
    if k and any(C(I).exponents()):
        # The kernel of Z x Z^S -> Cl, (n, e) -> [I^n prod P^e_P]. The first coordinate comes first in the
        # Hermite form of the kernel, so its first row has the least n > 0: 1, as I is trivial modulo S.
        ideals = (I,) + S
        m = len(ideals)
        rows = [list(C(J).exponents()) + [int(i == j) for j in range(m)] for i, J in enumerate(ideals)]
        rows += [[n * int(t == s) for s in range(k)] + [0] * m for t, n in enumerate(C.invariants())]
        kernel = [r[k:] for r in _nf().hermite_form(rows) if not any(r[:k])]
        if not kernel or kernel[0][0] != 1:
            raise ArithmeticError("the ideal is not principal modulo S")
        for P, e in zip(S, kernel[0][1:]):
            if e:
                I = I * P ** int(e)
    return _principal_generator(K, I)


def _selmer_generators(K, S, m, proof, orders):
    from math import gcd
    from _sage_nf import _exact_int
    m = _exact_int(m, "m")
    if m < 1:
        raise ValueError("m must be a positive integer")
    S = _prime_set(K, S)
    gens, ords = [], []
    # An ideal I of order g = gcd(d, m) in the S-class group, for each cyclic factor of order d: I^g is (b) up to S,
    # and b^(m/g) has the valuations of I^m outside S.
    classes = _s_class_group(K, S, proof)
    for i, d in enumerate(classes.gens_orders()):
        g = gcd(d, m)
        if g > 1:
            I = classes._representative([(d // g) * int(j == i) for j in range(classes.ngens())])
            gens.append(_split(K, I ** g, S, proof) ** (m // g))
            ords.append(g)
    units = K.S_unit_group(proof=proof, S=list(S)).gens_values()
    if m > 1:
        free = units[1:]
        r = K.unit_rank()
        gens += free[r:] + free[:r]
        ords += [m] * len(free)
        w = gcd(K.unit_group(proof=proof).torsion_generator_order(), m)
        if w > 1:
            gens.append(units[0])
            ords.append(w)
    return (gens, ords) if orders else gens


def _selmer_elements(K, S, m, proof):
    from itertools import product
    gens, ords = _selmer_generators(K, S, m, proof, True)
    for e in product(*map(range, ords)):
        x = K(1)
        for g, k in zip(gens, e):
            if k:
                x = x * g ** k
        yield x
