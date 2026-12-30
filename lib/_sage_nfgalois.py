"""Absolute field maps and the regular action on embeddings of a normal closure."""

from _sage_nf import _NumberFieldMap
from math import gcd
from sage_permgroup import PermutationGroup, PermutationGroupElement, _Subgroup as _PermutationSubgroup, galois_group


class _Maps(tuple):
    def __repr__(self):
        return "[\n" + ",\n".join(map(str, self)) + "\n]" if self else "[]"

    __str__ = __repr__


class _Hom(_NumberFieldMap):
    """A map of simple extensions, specified by the image of the generator."""

    def __init__(self, K, image):
        self._K = K
        self._image = image

    def domain(self):
        return self._K

    def codomain(self):
        return self._image.parent()

    def im_gens(self):
        return [self._image]

    def __call__(self, x):
        from _sage_nf import _sa
        if self._K is _sa().QQ:
            return self.codomain()(self._K(x))
        y = self.codomain()(0)
        for c in reversed(self._argument(x).list()):
            y = y * self._image + c
        return y

    def __repr__(self):
        if self.domain() is self.codomain():
            text = "Ring endomorphism of %s" % self._K
        else:
            text = "Ring morphism:\n  From: %s\n  To:   %s" % (self._K, self.codomain())
        return "%s\n  Defn: %s |--> %s" % (text, self._K.gen(), self._image)


def automorphisms(K):
    a = K.gen()
    m = getattr(K, "_cyclotomic_order", None)
    if m is not None:
        images = [a ** i for i in range(1, m + 1) if gcd(i, m) == 1]
    else:
        from functools import cmp_to_key
        from _sage_nfpoly import _element_key
        images = K.polynomial().roots(K, multiplicities=False)
        images.remove(a)
        images.sort(key=cmp_to_key(_element_key(K)))
        images.insert(0, a)
    return _Maps(_Hom(K, b) for b in images)


def _cubic(K, name):
    from _sage_nf import NumberField, _sa
    # Depress the integral model to X^3 + p X + q. For its roots r,s,t,
    # u = s-r has six distinct conjugates (q != 0 by irreducibility).
    # u^2 = -3t^2 - 4p and t(u^2+p) = 3q.
    x = _sa().QQ[K._var].gen()
    shift = _sa().QQ(K._f[2]) / 3
    f = _sa().QQ[K._var](K._f)(x - shift)
    p, q = f[1], f[0]
    L = NumberField((x**2 + 4*p)*(x**2 + p)**2 + 27*q**2, names=name)
    u = L.gen()
    t = 3*q / (u**2 + p)
    r, s = (-t-u)/2, (-t+u)/2
    return L, _Hom(K, (r-shift)/K._d), [u, t-s, r-t, t-r, s-t, -u]


def closure(K, name):
    from _sage_nf import NumberField, _sa
    if K.is_galois():
        L = NumberField(_sa().QQ[K._var](K._f), names=name)
        return L, _Hom(K, L.gen()/K._d)
    if K.degree() == 3:
        return _cubic(K, name)[:2]
    raise NotImplementedError("explicit normal closure of this non-Galois field is unavailable")


class _Element(PermutationGroupElement):
    def as_hom(self):
        return self._parent._hom(self)

    def __call__(self, x):
        from _sage_nf import NumberFieldElement
        G = self._parent
        if isinstance(x, NumberFieldElement) and x.parent() is G.number_field():
            x = G._embed(x)
        return self.as_hom()(x)

    def __mul__(self, other):
        g = super().__mul__(other)
        if g is not NotImplemented and g.parent() is self._parent:
            return self._parent._elt(g._im)
        return g

    def inverse(self):
        return self._parent._elt(super().inverse()._im)

    __invert__ = inverse

    def __pow__(self, n):
        return self._parent._elt(super().__pow__(n)._im)


def _check_table(n):
    import _capacity, _memguard
    need = 32 * n * n
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        raise _memguard.memory_guard("The regular permutation action", need, allowance, "one group")


class FieldGroup(PermutationGroup):
    """Keep the transitive group on the roots for cheap invariant queries.
    Materialize permutations of the closure only on demand.
    """

    _labels = None  # (the points are 1..n)

    def __init__(self, K, names, proof):
        self._K = K
        self._name = names or K.variable_name() + "c"
        self._roots = R = galois_group(K._f, proof=proof)
        self._size = int(R._order_str)
        self.proven = R.proven
        self.galois_log = R.galois_log
        self._cache = {}

    def __repr__(self):
        name = "S1" if self._K.degree() == 1 else self._roots.name().split(" = ")[-1]
        return "Galois group %s (%s) with order %s of %s" % (
            self.transitive_label(), name, self._size, self._K.polynomial())

    def transitive_label(self):
        return self._roots.transitive_label()

    def transitive_number(self):
        return self._roots.transitive_number()

    def number_field(self):
        return self._K

    def order(self):
        from _sage_nf import _sa
        return _sa().Integer(self._size)

    cardinality = degree = __len__ = order

    @property
    def _n(self):
        # Inherited permutation operations can allocate an entire domain
        # even before asking for generators (identity, membership, ...).
        if "admitted" not in self._cache:
            _check_table(self._size)
            self._cache["admitted"] = True
        return self._size

    def gens(self):
        return list(super().gens())  # (a list, as Sage's; its subgroups' is a tuple)

    def __getitem__(self, i):
        return self.list()[i]

    def is_galois(self):
        return self._size == self._K.degree()

    def is_abelian(self):
        return self._roots.is_abelian()

    is_commutative = is_abelian

    def is_cyclic(self):
        if not self.is_abelian():
            return False
        # In an abelian group the exponent is the lcm of generator orders.
        e = 1
        for g in self._roots.gens():
            m = g.order()
            e = e * m // gcd(e, m)
        return e == self._size

    def _closure(self):
        if "closure" not in self._cache:
            K = self._K
            if self.is_galois():
                data = K, _Hom(K, K.gen()), None
            elif K.degree() == 3:
                data = _cubic(K, self._name)
            else:
                raise NotImplementedError("explicit normal closure is unavailable")
            self._cache["closure"] = data
        return self._cache["closure"]

    def splitting_field(self):
        return self._closure()[0]

    def _embed(self, x):
        return self._closure()[1](x)

    def _hom(self, g):
        L, _, images = self._closure()
        if images is None:
            images = self._normal_action()[0]
        return _Hom(L, images[g._im[0]])

    def _elt(self, im):
        return _Element._make(im, self)

    def __call__(self, g, check=True):
        if isinstance(g, int):
            if g not in (0, 1):
                raise ValueError("integer does not define an element of this group")
            return self.one()
        # The element constructor pads its input to degree() itself.
        _check_table(self._size)
        return _Element(g, self, check=check)

    def _normal_action(self):
        if "action" in self._cache:
            return self._cache["action"]
        K, n = self._K, self._n
        a = K.gen()
        images = [h(a) for h in K.automorphisms()]
        if len(images) != n:
            raise ArithmeticError("missing conjugates in a normal field")
        # Point i labels an embedding h_i, with the identity first.
        # Right composition h_i -> h_i o g makes (g*h)(x) = g(h(x)).
        if self.is_cyclic() and n > 1:
            for b in images[1:]:
                g = _Hom(K, b)
                orbit = [a]
                while b != a and len(orbit) < n:
                    orbit.append(b)
                    b = g(b)
                if len(orbit) == n and b == a:
                    break
            else:
                raise ArithmeticError("missing generator of cyclic Galois group")
            step = -1 if n == 3 else 1
            images = [orbit[i*step] for i in range(n)]
            gens = [tuple((i+step) % n for i in range(n))]
        else:
            images[1:] = reversed(images[1:])
            index = {b: i for i, b in enumerate(images)}
            gens = []
            reached = {0}
            for j, b in enumerate(images):
                if j in reached:
                    continue
                gens.append(tuple(index[_Hom(K, c)(b)] for c in images))
                todo = list(reached)
                while todo:
                    i = todo.pop()
                    for g in gens:
                        if g[i] not in reached:
                            reached.add(g[i])
                            todo.append(g[i])
        self._cache["action"] = images, gens
        return images, gens

    @property
    def _gens(self):
        if self.is_galois():
            return self._normal_action()[1]
        if self._K.degree() == 3:
            # The 3-cycle (r,s,t) and the transposition exchanging s,t.
            return [(1, 2, 0, 4, 5, 3), (3, 5, 4, 0, 2, 1)]
        if "regular" not in self._cache:
            _check_table(self._size)
            elements = sorted(self._roots.list())
            index = {g: i for i, g in enumerate(elements)}
            self._cache["regular"] = [tuple(index[h*g] for h in elements) for g in self._roots.gens()]
        return self._cache["regular"]

    def list(self):
        _check_table(self._size)
        return sorted(super().list(), key=lambda g: g._im[0])

    def __iter__(self):
        return iter(self.list())

    def subgroup(self, gens):
        return _Subgroup(self, gens)

    def _prime(self, P):
        from _sage_nf_ideal import PrimeIdeal, NumberFieldIdeal, _as_prime_ideal
        if not self.is_galois():
            raise TypeError("prime operations require a Galois number field")
        L = self._K
        if not isinstance(P, (NumberFieldIdeal, PrimeIdeal)):
            P = L.ideal(P)
        if P.number_field() is not L:
            raise TypeError("expected an ideal of the splitting field")
        if not P.is_prime():
            raise ValueError("expected a prime ideal")
        return _as_prime_ideal(L, P)

    def _local(self, P, inertia):
        order = P._e if inertia else P._e * P._f
        if order == 1:
            return self.subgroup([])
        if order == self._n:
            return self.subgroup(self.gens())
        if self.is_cyclic():
            return self.subgroup([self.gen() ** (self._n // order)])
        # D stabilizes (p,pi). I acts identically on O/P, so it suffices
        # to test the images of a Z-basis of O.
        basis, zero, _ = _residue(P)
        tests = basis if inertia else [P._pi]
        gens = [g for g in self if g != self.one() and all(zero(g(b)-b) for b in tests)]
        H = self.subgroup(gens)
        if H.order() != order:
            raise ArithmeticError("inconsistent local group order")
        return H

    def decomposition_group(self, P):
        return self._local(self._prime(P), False)

    def inertia_group(self, P):
        return self._local(self._prime(P), True)

    def artin_symbol(self, P):
        P = self._prime(P)
        if P._e != 1:
            raise ValueError("the prime ramifies")
        if P._f == 1:
            return self.one()
        if P._f == 2:
            return self(self._local(P, False).gen())
        # Identify the unique lift of Frobenius on an integral basis.
        # Reduce modulo pO between products, including at index primes.
        basis, zero, reduce = _residue(P)
        def frobenius(b):
            y = self._K.one()
            for bit in bin(P._p)[2:]:
                y = reduce(y*y)
                if bit == "1":
                    y = reduce(y*b)
            return y
        targets = [(b, frobenius(b)) for b in basis]
        for g in self._local(P, False):
            if all(zero(g(b)-c) for b, c in targets):
                return g
        raise ArithmeticError("no lift of residue Frobenius")

    def ramification_breaks(self, P):
        P = self._prime(P)
        e, f, p = P._e, P._f, P._p
        if e == 1:
            return {-2} if f == 1 else {-1}
        breaks = set()
        if e % p:
            breaks.add(0)
        elif e == p:
            # One wild jump b. The discriminant exponent is
            # (n/e) times the different exponent (b+1)(e-1).
            d = P.number_field().discriminant()
            v = 0
            while d % p == 0:
                v += 1
                d //= p
            breaks.add(v // ((self._n // e)*(e-1)) - 1)
        else:
            raise NotImplementedError("higher wild ramification groups are unavailable")
        if f > 1:
            breaks.add(-1)
        return breaks


def _residue(P):
    from _sage_nf import _sa
    # Modulo p, the multiples of pi span P/pO inside O/pO. Use the
    # integral basis even at primes dividing the index of the power basis.
    sa = _sa()
    B = P.number_field()._integers_basis()
    M = sa.matrix(sa.QQ, [b.list() for b in B]).inverse()

    def coords(b):
        return [sa.ZZ(c) % P._p for c in sa.vector(sa.QQ, b.list()) * M]

    F = sa.GF(P._p)
    rows = [coords(P._pi * b) for b in B]
    rank = len(B) - P._f
    if sa.matrix(F, rows).rank() != rank:
        raise ArithmeticError("inconsistent prime ideal basis")
    def zero(b):
        return sa.matrix(F, rows + [coords(b)]).rank() == rank

    def reduce(b):
        return sum(c*a for c, a in zip(coords(b), B))

    return B, zero, reduce


def _new_name(K, i, name=None):
    name = name or K.variable_name()
    return name + ("_" if name[-1:].isdigit() else "") + str(i)


def _reduced_quadratic(K, name, var="x", embedding=False):
    from math import isqrt
    from _sage_nf import NumberField, _sa
    D = K.discriminant()
    t = D % 2
    c = (t-D)//4
    x = _sa().QQ[var].gen()
    b = K._f[1]
    # Express sqrt(D) in the integral model, then undo its scaling.
    m = isqrt((b*b-4*K._f[0])//D)
    if t and b >= 0:
        m = -m
    theta = ((2*K._d*K.gen()+b)/m + t)/2
    target = None
    if embedding and K._emb is not None:
        # Transport the *same* affine change of generator to the chosen
        # root. An approximation can select the opposite conjugate.
        from _sage_qqbar import _embed_nf
        target = _embed_nf(K._to_user(theta._c), K._chosen_root())
        if K._real_embedding():
            target = _sa().AA(target)
    if target is None:
        L = NumberField(x**2 - t*x + c, name)
    else:
        from _sage_nf import NumberField_absolute, _unique
        from _sage_nf_embed import _image_text, _set_embedding
        L = NumberField_absolute(x**2 - t*x + c, name)
        _set_embedding(L, target)
        L._emb = _image_text(L._chosen_root())
        L._embedding_key = ("real" if K._real_embedding() else "complex", L._embedding_key[1])
        L = _unique(L)
    image = (m*(2*L.gen()-t)-b)/(2*K._d)
    return L, _Hom(L, theta), _Hom(K, image)


def optimized(K, name):
    if K.degree() != 2 or hasattr(K, "_cyclotomic_order"):
        raise NotImplementedError("optimized representation requires a quadratic number field")
    return _reduced_quadratic(K, _new_name(K, 1, name), embedding=True)


def _adjoin_quadratic(f, b, c):
    # Norm of f(X-v) with v^2 + b*v + c = 0. A + B*v is the
    # intermediate value in Horner evaluation.
    x = f.parent().gen()
    A = B = f.parent()(0)
    for u in reversed(f.list()):
        A, B = x*A+c*B+u, (x+b)*B-A
    return A*A-b*A*B+c*B*B


def splitting(f, names, simplify_all):
    from _sage_nf import NumberField, _sa
    sa = _sa()
    if f.base_ring() not in (sa.ZZ, sa.QQ):
        raise NotImplementedError("splitting field requires rational coefficients")
    if not f:
        raise ZeroDivisionError("zero polynomial")
    f = f.change_ring(sa.QQ)
    x = f.parent().gen()
    factors = [g for g, e in f.factor() if g.degree() > 1]
    if not factors:
        return NumberField(x, names=names)
    K = NumberField(factors[0], names=names)
    if len(factors) == 1 and K.is_galois():
        if simplify_all:
            if K.degree() == 2:
                return _reduced_quadratic(K, K.variable_name(), f.variable_name())[0]
            raise NotImplementedError("absolute polynomial reduction beyond quadratic fields")
        return closure(K, K.variable_name())[0]
    if simplify_all:
        raise NotImplementedError("absolute reduction of a compositum")
    h = f.parent()(K._f)
    if len(factors) == 2 and [g.degree() for g in factors] == [2, 2]:
        if factors[1].roots(K):
            return NumberField(h, names=names)
        c, b, _ = NumberField(factors[1], names=names)._f
    elif len(factors) == 1 and h.degree() == 3:
        # A non-normal cubic and its quadratic discriminant field are
        # linearly disjoint. The sum of their generators is primitive.
        d = sa.squarefree_part(K.discriminant())
        b = int(d % 4 == 1)
        c = (1-d)//4 if b else -d
    elif len(factors) == 1 and h.degree() == 4 and h == x**4 + h[0]:
        # For X^4 - a with dihedral group, sqrt(-a) together with
        # the fourth root generates i, hence all four roots.
        b, c = 0, -sa.squarefree_part(sa.ZZ(h[0]))
    else:
        raise NotImplementedError("splitting field of this polynomial is unavailable")
    return NumberField(_adjoin_quadratic(h, b, c), names=names)


class _Subgroup(_PermutationSubgroup):
    def __init__(self, G, gens):
        self._ambient = G
        PermutationGroup.__init__(self, [G(g) for g in gens], domain=G.domain())

    def __call__(self, g, check=True):
        return self._ambient(super().__call__(g, check=check))

    def _elt(self, im):
        return self._ambient._elt(im)

    def fixed_field(self, name=None):
        from _sage_nf import NumberField, _sa
        G = self._ambient
        K = G.splitting_field()
        if self.order() == 1:
            return K, _Hom(K, K.gen())
        if self.order() == G.order():
            return _sa().QQ, _Hom(_sa().QQ, K.one())
        _, f, image = _fixed_generator(K, self)
        L = NumberField(f, name or _new_name(G.number_field(), 0))
        if L.degree() == 2:
            R, i, _ = _reduced_quadratic(L, L.variable_name())
            return R, _Hom(R, _Hom(L, image)(i(R.gen())))
        return L, _Hom(L, image)


def _fixed_generator(K, H):
    # Traces of powers span the fixed field. Only accept a primitive
    # trace, verified by the degree of its exact minimal polynomial.
    d = K.degree() // H.order()
    images = [g(K._d*K.gen()) for g in H]
    for j in range(1, K.degree()):
        t = sum(b**j for b in images)
        f = t.minpoly(K._var)
        if f.degree() == d:
            return j, f, t
    raise NotImplementedError("no single power trace generates this fixed field")


def subfields(K, degree, name):
    from _sage_nf import _sa
    from _sage_nf_embed import _transport
    if int(degree) != degree:
        return _Maps()
    degree = int(degree)
    n = K.degree()
    if degree and (degree < 0 or n % degree):
        return _Maps()
    x = _sa().QQ[K._var].gen()
    out = []
    if n > 1 and degree in (0, 1):
        a = K.gen().trace() if hasattr(K, "_cyclotomic_order") else 0
        L = _transport(K, x-a, _new_name(K, 0, name), K(a))
        out.append((L, _Hom(L, K(a)), None))
    for d in range(2, n):
        if n % d or degree not in (0, d):
            continue
        # rewritten from public sources: Lang, Algebra VI §§1–3, Sage 10.10 printed answers
        # For positive pure quartics and sextics a real copy is disjoint
        # from the imaginary quadratic field of n-th roots of unity.
        # Rotation therefore acts as an n-cycle on the roots. Its only
        # blocks through the generator are the subgroups of Z/nZ.
        if n in (4, 6) and K._f[0] < 0 and not any(K._f[1:-1]):
            k = n // d
            image = (-1)**(k-1) * (K._d*K.gen())**k
            L = _transport(K, image.minpoly(K._var), _new_name(K, len(out), name), image)
            out.append((L, _Hom(L, image), None))
            continue
        G = K.galois_group()
        if G.is_cyclic():
            gens = [G.gen()**d]
        elif G.is_galois() and n == 4:
            gens = sorted((g for g in G if g != G.one()), key=lambda g: -g._im[0])
        else:
            raise NotImplementedError("intermediate fields require a cyclic or biquadratic field")
        items = [_fixed_generator(K, G.subgroup([g])) for g in gens]
        for _, f, image in sorted(items, key=lambda item: item[0]):
            L = _transport(K, f, _new_name(K, len(out), name), image)
            out.append((L, _Hom(L, image), None))
    if degree in (0, n):
        L = _transport(K, x.parent()(K._f), _new_name(K, len(out), name), K._d*K.gen())
        out.append((L, _Hom(L, K._d*K.gen()), _Hom(K, L.gen()/K._d)))
    return _Maps(out)
