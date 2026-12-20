"""Sage's permutation groups, on Sagebrush's engine (engine/group):

    G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)'])
    G.order(), G.is_transitive(), G.is_primitive(), G.blocks_all()
    MathieuGroup(23).order()            # 10200960

Points are 1..n and elements multiply left to right (g*h applies g first),
as in Sage and GAP.  Orders and membership are exact: the engine's
stabilizer chains are completed by the deterministic Schreier-Sims test.
"""

import operator
import sys as _sys

from _sagebrush_lib._engine import call as _call

__all__ = ["PermutationGroup", "PermutationGroupElement", "SymmetricGroup", "AlternatingGroup",
           "CyclicPermutationGroup", "DihedralGroup", "MathieuGroup", "PSL", "PGL", "AGL1",
           "KleinFourGroup", "TransitiveGroup", "TransitiveGroups"]


def _Int(x):
    try:
        from _sage_lang import Integer
        return Integer(x)
    except ImportError:
        return int(x)


def _pt(x):
    """A point as an int: integers only (2.9 is not a point)."""
    try:
        return operator.index(x)
    except TypeError:
        pass
    try:
        i = int(x)
    except (TypeError, ValueError):
        raise TypeError("a point must be an integer, not %r" % (x,))
    if i != x:
        raise ValueError("a point must be an integer, not %r" % (x,))
    return i


def _domain_points(domain):
    """A supplied domain as a set of int points, None when a point is not an
    integer (1.5 is no point of the group; 1.0 is 1, as in Sage)."""
    from fractions import Fraction
    out = set()
    for x in domain:
        if isinstance(x, (str, bytes)):
            # (text is no point, even '1', as in Sage)
            return None
        if callable(getattr(x, "lift", None)) and not isinstance(x, int):
            # (a residue is its lift, as Sage takes GF(5)(1) for 1, and an
            # integral p-adic too; one of negative valuation is no point,
            # Qp(5)(6/5) is not 1)
            padic = _sys.modules.get("_sage_padic")
            if padic is not None and type(x) is padic.pAdicCappedRelativeElement and x != 0 and x.valuation() < 0:
                return None
            try:
                x = int(x.lift())
            except (TypeError, ValueError):
                return None
        try:
            q = Fraction(x) if not isinstance(x, int) else Fraction(int(x))
        except (TypeError, ValueError, OverflowError):
            return None
        if q.denominator != 1:
            return None
        out.add(int(q))
    return out


def _named_degree(n):
    """n as Integer(n) converts it (2.5 and 3/2 are refused, '3' and 3.0 are
    3), as Sage's named groups take it."""
    import sage_all
    return sage_all._int_value(n)


def _parse_cycles(s):
    import re
    s = s.strip()
    if s in ("", "()"):
        return []
    if not (s.startswith("(") and s.endswith(")")):
        raise ValueError("cannot read %r as cycles" % s)
    # (as Sage reads them: spaces or tabs around a point, and spaces between cycles; a space inside a point, an empty
    # point ("(1,,2)", "(1,2,)", "(\t)", "( )") or an empty cycle among others is an error, never dropped, B1320)
    cycles = []
    for c in re.split(r"\) *\(", s[1:-1]):
        pts = []
        for x in c.split(","):
            x = x.strip()
            if not x:
                raise ValueError("cannot read %r as cycles: an empty point" % s)
            if re.search(r"\s", x):
                raise ValueError("invalid literal for int() with base 10: %r" % x)
            pts.append(int(x))
        cycles.append(tuple(pts))
    return cycles


def _cycles_of(g):
    """cycles (1-based tuples) from a string, tuple of points, list of tuples, or element"""
    if isinstance(g, PermutationGroupElement):
        return g.cycle_tuples()
    if isinstance(g, str):
        return _parse_cycles(g)
    if isinstance(g, tuple):
        return [tuple(_pt(x) for x in g)] if g and not isinstance(g[0], (tuple, list)) else [tuple(_pt(x) for x in c) for c in g]
    if isinstance(g, list):
        if g and all(isinstance(x, (tuple, list)) for x in g):
            return [tuple(_pt(x) for x in c) for c in g]
        return None  # one-line notation: images
    raise TypeError("cannot make a permutation from %r" % (g,))


def _images(g, n=None, exact_domain=False):
    """0-based images, padded to n when given."""
    if isinstance(g, PermutationGroupElement):
        if hasattr(g.parent(), "_labels") and not g.is_one():
            raise ValueError("subset permutation on an integer domain")
        im = list(g._im)
        if exact_domain and len(im) > n:
            if any(im[i] != i for i in range(n, len(im))):
                raise ValueError("invalid list of cycles to initialize a permutation")
            im = im[:n]
    else:
        cyc = _cycles_of(g)
        if cyc is None:
            if exact_domain and len(g) > n:
                raise AssertionError
            im = [_pt(x) - 1 for x in g]
            if sorted(im) != list(range(len(im))):
                raise ValueError("%r is not a permutation of 1..%d" % (g, len(im)))
        else:
            m = max((max(c) for c in cyc if c), default=0)
            if exact_domain and m > n:
                raise ValueError("invalid list of cycles to initialize a permutation")
            im = list(range(m))
            seen = set()
            for c in cyc:
                for i, x in enumerate(c):
                    if x < 1:
                        raise ValueError("points are 1, 2, 3, ...")
                    if x in seen:
                        raise ValueError("the cycles of %r are not disjoint" % (g,))
                    seen.add(x)
                    im[x - 1] = c[(i + 1) % len(c)] - 1
    if n is not None and len(im) < n:
        im += list(range(len(im), n))
    return im


class PermutationGroupElement:
    """A permutation of 1..n, printed in cycle notation as Sage does.

    EXAMPLES::

        sage: G = SymmetricGroup(4)
        sage: g = G('(1,2,3)'); h = G('(1,4)')
        sage: g, g*h, h*g, g^-1, g^3
        ((1,2,3), (1,2,3,4), (1,4,2,3), (1,3,2), ())
    """
    __slots__ = ("_im", "_parent")

    def __init__(self, g, parent=None, check=True):
        n = parent.degree() if parent is not None else None
        im = _images(g, n)
        if parent is not None and len(im) > n:
            if any(im[i] != i for i in range(n, len(im))):
                raise ValueError("%s is not in %s" % (g, parent))
            im = im[:n]
        self._im = tuple(im)
        self._parent = parent
        if check and parent is not None and not parent._contains_images(self._im):
            raise ValueError("permutation %s not in %s" % (self, parent))

    @classmethod
    def _make(cls, im, parent=None):
        e = cls.__new__(cls)
        e._im = tuple(im)
        e._parent = parent
        return e

    def parent(self):
        """The group the permutation belongs to.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').parent()
            Symmetric group of order 3! as a permutation group
        """
        return self._parent

    def _common(self, other):
        if not isinstance(other, PermutationGroupElement):
            other = PermutationGroupElement(other)
        n = max(len(self._im), len(other._im))
        a = list(self._im) + list(range(len(self._im), n))
        b = list(other._im) + list(range(len(other._im), n))
        return a, b

    def __mul__(self, other):
        if not isinstance(other, (PermutationGroupElement, str, tuple, list)):
            return NotImplemented
        if not isinstance(other, PermutationGroupElement):
            other = PermutationGroupElement(other)
        left, right = self._parent, other._parent
        if left is not right and (hasattr(left, "_labels") or hasattr(right, "_labels")):
            if getattr(left, "_positions", {}).keys() != getattr(right, "_positions", {}).keys():
                if left == right:
                    if other.is_one():
                        return self
                    raise KeyError(other.cycle_tuples()[0][0])
                raise NotImplementedError("products on different permutation domains")
            # Equal graph actions check the incoming coordinates before
            # translating vertices, which may be ordered differently.
            if not hasattr(left, "_subset_domain") and left._gens == right._gens:
                if not left._contains_images(other._im):
                    raise ValueError("permutation %s not in %s" % (other, left))
                return self * left(other, check=False)
            # Even identities participate in common parent selection.
            parent = self._product_parent(left, right, left._n)
            return parent(self) * parent(other)
        a, b = self._common(other)
        im = [b[x] for x in a]
        if left is right and left is not None:
            parent = left
        else:
            # A standalone element has the full symmetric group on its points.
            left = SymmetricGroup(len(self._im)) if left is None else left
            right = SymmetricGroup(len(other._im)) if right is None else right
            parent = self._product_parent(left, right, len(im))
        return PermutationGroupElement._make(im[:parent._n], parent)

    @staticmethod
    def _product_parent(left, right, n):
        if isinstance(left, SymmetricGroup) and left._n == n:
            return left
        if isinstance(right, SymmetricGroup) and right._n == n and (left._n == n or n > 1):
            return right
        if right.is_subgroup(left):
            return left
        if left.is_subgroup(right):
            return right
        if hasattr(left, "_labels") and not hasattr(left, "_subset_domain"):
            gens = left._gens + [left(g, check=False)._im for g in right.gens()]
            return type(left)(left._labels, gens)
        domain = getattr(left, "_subset_domain", range(1, n + 1))
        return PermutationGroup(list(left.gens()) + list(right.gens()), domain=domain)

    def __rmul__(self, other):
        return PermutationGroupElement(other) * self

    def inverse(self):
        """The inverse permutation.

        EXAMPLES::

            sage: SymmetricGroup(5)('(1,2,3)(4,5)').inverse()
            (1,3,2)(4,5)
        """
        r = [0] * len(self._im)
        for x, y in enumerate(self._im):
            r[y] = x
        return PermutationGroupElement._make(r, self._parent)

    __invert__ = inverse

    def __pow__(self, k):
        k = int(k)
        base = self if k >= 0 else self.inverse()
        r = PermutationGroupElement._make(range(len(self._im)), self._parent)
        k = abs(k)
        while k:
            if k & 1:
                r = r * base
            base = base * base
            k >>= 1
        return r

    def __truediv__(self, other):
        if not isinstance(other, PermutationGroupElement):
            other = PermutationGroupElement(other)
        return self * other.inverse()

    def __call__(self, i):
        """The image of a point.

        EXAMPLES::

            sage: g = SymmetricGroup(5)('(1,2,3)(4,5)')
            sage: [g(i) for i in range(1, 6)]
            [2, 3, 1, 5, 4]
        """
        if self._parent is not None and hasattr(self._parent, "_labels"):
            # Integers, strings and tuples can themselves be graph vertices.
            try:
                pos = self._parent._positions[i]
            except (KeyError, TypeError):
                if isinstance(i, int):
                    return i
                if isinstance(i, (list, tuple, str)):
                    values = [i[j] for j in self._im] + list(i[len(self._im):])
                    return "".join(values) if isinstance(i, str) else type(i)(values)
                raise ValueError("must be in the domain or a list, tuple or string")
            return self._parent._labels[self._im[pos]]
        i = int(i)
        return _Int(self._im[i - 1] + 1) if 1 <= i <= len(self._im) else _Int(i)

    def __eq__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return NotImplemented
        if self._parent is not other._parent and (hasattr(self._parent, "_labels")
                                                 or hasattr(other._parent, "_labels")):
            # Comparing two graph actions requires every moved vertex of
            # the right permutation to exist in the left domain.
            if (hasattr(self._parent, "_positions") and type(self._parent) is type(other._parent)
                    and not hasattr(self._parent, "_subset_domain")):
                for cycle in other.cycle_tuples():
                    for v in cycle:
                        if v not in self._parent._positions:
                            raise KeyError(v)
            return self._moved_pairs() == other._moved_pairs()
        a, b = self._common(other)
        return a == b

    def _moved_pairs(self):
        return frozenset((x, y) for x, y in self.dict().items() if x != y)

    def __ne__(self, other):
        return not self == other

    def __lt__(self, other):
        a, b = self._common(other)
        return a < b

    def __hash__(self):
        if hasattr(self._parent, "_labels") and not self.is_one():
            return hash(self._moved_pairs())
        im = list(self._im)
        while im and im[-1] == len(im) - 1:
            im.pop()
        return hash(tuple(im))

    def cycle_tuples(self, singletons=False):
        """The cycles as tuples (singletons=True: also the fixed points).

        EXAMPLES::

            sage: g = SymmetricGroup(5)('(1,2,3)')
            sage: g.cycle_tuples(), g.cycle_tuples(singletons=True)
            ([(1, 2, 3)], [(1, 2, 3), (4,), (5,)])
        """
        n, seen, out = len(self._im), set(), []
        for s in range(n):
            if s in seen:
                continue
            c, x = [], s
            while x not in seen:
                seen.add(x)
                c.append(x + 1)
                x = self._im[x]
            if len(c) > 1 or singletons:
                if self._parent is not None and hasattr(self._parent, "_labels"):
                    out.append(tuple(self._parent._labels[v - 1] for v in c))
                else:
                    out.append(tuple(_Int(v) for v in c))
        return out

    def cycle_string(self):
        """The cycle notation, as a string.

        EXAMPLES::

            sage: SymmetricGroup(5)('(1,2,3)(4,5)').cycle_string()
            '(1,2,3)(4,5)'
        """
        def point(v):
            if isinstance(v, tuple):
                return "(" + ",".join(point(x) for x in v) + (",)" if len(v) == 1 else ")")
            return repr(v) if isinstance(v, str) else str(v)

        return "".join("(" + ",".join(point(v) for v in c) + ")" for c in self.cycle_tuples()) or "()"

    def __repr__(self):
        return self.cycle_string()

    __str__ = __repr__

    def _latex_(self):
        cs = self.cycle_tuples()
        return "".join("(" + ",".join(str(v) for v in c) + ")" for c in cs) or "()"

    def cycle_type(self, singletons=True):
        """The partition given by the cycle lengths.

        EXAMPLES::

            sage: SymmetricGroup(6)('(1,2,3)(4,5)').cycle_type()
            [3, 2, 1]
        """
        t = sorted((len(c) for c in self.cycle_tuples(singletons=True)), reverse=True)
        if not singletons:
            t = [l for l in t if l > 1]
        return [_Int(l) for l in t]

    def order(self):
        """The order of the permutation.

        EXAMPLES::

            sage: SymmetricGroup(6)('(1,2,3)(4,5)').order()
            6
        """
        from math import gcd
        r = 1
        for c in self.cycle_tuples():
            r = r * len(c) // gcd(r, len(c))
        return _Int(r)

    def sign(self):
        """The sign: 1 for even, -1 for odd permutations.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: G('(1,2)').sign(), G('(1,2,3)').sign()
            (-1, 1)
        """
        return _Int(-1 if sum(len(c) - 1 for c in self.cycle_tuples()) % 2 else 1)

    def is_one(self):
        """Whether this is the identity.

        EXAMPLES::

            sage: G = SymmetricGroup(3)
            sage: G('(1,2)').is_one(), G.identity().is_one()
            (False, True)
        """
        return all(x == i for i, x in enumerate(self._im))

    def domain(self):
        """The images of 1, 2, ..., n, as a list.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').domain()
            [2, 3, 1, 4]
        """
        if hasattr(self._parent, "_labels"):
            return [self._parent._labels[x] for x in self._im]
        return [_Int(x + 1) for x in self._im]

    def tuple(self):
        """The images of 1, 2, ..., n, as a tuple.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').tuple()
            (2, 3, 1, 4)
        """
        return tuple(self.domain())

    def dict(self):
        """The permutation as a dictionary {i: g(i)}.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').dict()
            {1: 2, 2: 1, 3: 3}
        """
        if hasattr(self._parent, "_labels"):
            return dict(zip(self._parent._labels, self.domain()))
        return {_Int(i + 1): _Int(x + 1) for i, x in enumerate(self._im)}

    def conjugate(self, h):
        """h^-1 g h.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: G('(1,2)').conjugate(G('(2,3)'))
            (1,3)
        """
        h = PermutationGroupElement(h)
        return h.inverse() * self * h


# (is_isomorphic: the largest order it handles, and its search's budget)
_ISO_MAX = 5040
_ISO_STEPS = 2_000_000


def _iso_closure(G):
    """All elements of G as image tuples (0-based), by closure under its generators."""
    gens = list(G._gens)
    e = tuple(range(G._n))
    seen = {e}
    todo = [e]
    while todo:
        x = todo.pop()
        for g in gens:
            y = tuple(g[i] for i in x)
            if y not in seen:
                seen.add(y)
                todo.append(y)
    return seen


def _iso_orders(S):
    """Each element's order."""
    out = {}
    for x in S:
        k, y = 1, x
        while any(v != i for i, v in enumerate(y)):
            y = tuple(x[i] for i in y)
            k += 1
        out[x] = k
    return out


class PermutationGroup:
    """The group generated by permutations of 1..n (Sage's PermutationGroup).

    EXAMPLES::

        sage: G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)']); G
        Permutation Group with generators [(1,2,3)(4,5), (1,4)]
        sage: G.order(), G.is_transitive()
        (120, True)
        sage: PermutationGroup([[(1,2),(3,4)], [(1,3)]]).order()
        8
    """

    def __init__(self, gens=None, gap_group=None, domain=None, canonicalize=True, category=None):
        if gens is None:
            gens = []
        if isinstance(gens, PermutationGroup):
            gens = gens.gens()
        if domain is None:
            ims = [_images(g) for g in gens]
            n = max(1, max(map(len, ims), default=0))
        else:
            from _sage_combinat import Subsets
            if isinstance(domain, Subsets):
                from _sage_enumerated import _admit_list
                _admit_list(int(domain.cardinality()), domain._k or domain._n)
            dom = list(domain)
            n = len(dom)
            if isinstance(domain, Subsets):
                # A permutation on subsets is given by its images in
                # enumeration order. Keep the engine's 1-based coordinates.
                self._subset_domain = domain
                self._labels = dom
                self._positions = {x: i for i, x in enumerate(dom)}
                gens = [self._coordinates(g) for g in gens]
            elif dom != list(range(1, n + 1)):
                raise NotImplementedError("only the domain 1..n is supported")
            ims = [_images(g, n, exact_domain=True) for g in gens]
        self._n = n
        self._gens = [tuple(i + list(range(len(i), n))) for i in ims]
        self._cache = {}

    def _coordinates(self, g):
        """Translate cycles or a one-line image list to engine coordinates."""
        if isinstance(g, PermutationGroupElement):
            g = g.cycle_tuples()
        if isinstance(g, tuple) and g and not isinstance(g[0], (list, tuple)):
            g = [g]
        try:
            if not g or all(isinstance(c, (tuple, list)) for c in g):
                return [tuple(self._positions[x] + 1 for x in c) for c in g]
            # _images checks the permuted prefix and pads fixed points.
            return [self._positions[x] + 1 for x in g]
        except KeyError:
            raise ValueError("image outside the permutation domain")

    def _point(self, i):
        return self._labels[i] if hasattr(self, "_labels") else _Int(i + 1)

    def _index(self, point):
        return self._positions[point] if hasattr(self, "_labels") else int(point) - 1

    # --- the engine
    def _q(self, *what, **args):
        r = _call("perm_group", n=self._n, gens=[list(g) for g in self._gens], what=list(what), **args)
        return r if len(what) > 1 else r[what[0]]

    def _cached(self, key, *what, **args):
        if key not in self._cache:
            self._cache[key] = self._q(*what, **args)
        return self._cache[key]

    def _elt(self, im):
        return PermutationGroupElement._make(im, self)

    def _sub(self, gens):
        domain = getattr(self, "_subset_domain", range(1, self._n + 1))
        group = PermutationGroup([self._elt(g) for g in gens], domain=domain)
        group._ambient = self
        return group

    def _contains_images(self, im):
        if all(x == i for i, x in enumerate(im)):
            return True
        return self._q("contains", g=list(im))

    # --- basics
    def __repr__(self):
        return "Permutation Group with generators [%s]" % ", ".join(str(g) for g in self.gens())

    def _latex_(self):
        return "\\langle " + ", ".join(g._latex_() for g in self.gens()) + " \\rangle"

    def degree(self):
        """The degree n (the group acts on 1..n).

        EXAMPLES::

            sage: PermutationGroup(['(1,2,3)(4,5)']).degree()
            5
        """
        return _Int(self._n)

    def domain(self):
        """The points the group acts on.

        EXAMPLES::

            sage: PermutationGroup(['(1,2,3)']).domain()
            [1, 2, 3]
        """
        if hasattr(self, "_labels"):
            return list(self._labels)
        return [_Int(i) for i in range(1, self._n + 1)]

    def gens(self):
        """The generators.

        EXAMPLES::

            sage: DihedralGroup(4).gens()
            [(1,2,3,4), (2,4)]
        """
        # (the trivial group's generators are [()], as Sage lists them)
        return [self._elt(g) for g in self._gens] or [self._elt(range(self._n))]

    def gen(self, i=0):
        """The i-th generator.

        EXAMPLES::

            sage: DihedralGroup(4).gen(1)
            (2,4)
        """
        return self.gens()[i]

    def ngens(self):
        """The number of generators.

        EXAMPLES::

            sage: DihedralGroup(4).ngens()
            2
        """
        return _Int(len(self.gens()))

    def identity(self):
        """The identity element.

        EXAMPLES::

            sage: SymmetricGroup(3).identity(), SymmetricGroup(3).one()
            ((), ())
        """
        return self._elt(range(self._n))

    one = identity

    def __call__(self, g, check=True):
        """A permutation of the group, from cycle notation or a list.

        EXAMPLES::

            sage: G = SymmetricGroup(3)
            sage: G('(1,2)'), G([(1,2,3)]), G([2, 3, 1])
            ((1,2), (1,2,3), (1,2,3))
        """
        if hasattr(self, "_labels"):
            # Coercing a generator from another group establishes the
            # source's stabilizer chain at its first moved point.
            if check and isinstance(g, PermutationGroupElement) and g.parent() is not self:
                source = g.parent()
                if hasattr(source, "_labels") and "orbit_base" not in source._cache:
                    source._cache["orbit_base"] = (source._first_moved(), True)
            g = self._coordinates(g)
        return PermutationGroupElement(g, self, check=check)

    def order(self):
        """The order (Schreier-Sims).

        EXAMPLES::

            sage: SymmetricGroup(10).order(), MathieuGroup(24).order()
            (3628800, 244823040)
        """
        return _Int(int(self._cached("order", "order")))

    cardinality = order

    def cayley_graph(self, side="right", simple=False, elements=None, generators=None, connecting_set=None):
        """The Cayley graph: a DiGraph on the elements, with an edge from g to
        g*s for each generator s (side='left': to s*g), labelled by s's label.
        generators (or connecting_set) is a list, its generators their own
        labels, or a dict {label: generator}. Without them, as Sage: a
        symmetric group's adjacent transpositions (i, i+1), labelled i, and a
        group made from generators its gens(), labelled 0, 1, ...; other
        named groups need generators given. simple=True drops the loops and
        the labels; without it, the identity as a generator is Sage's error
        (a loop). Groups of more than 10000 elements, side='twosided',
        elements= and repeated generators (a multigraph, which Sagebrush's
        graphs do not have) are refused.

        EXAMPLES::

            sage: S = SymmetricGroup(4); C = S.cayley_graph(); C.order(), C.size()
            (24, 72)
            sage: sorted((str(v), l) for u, v, l in C.edges(sort=False) if u == S.identity())
            [('(1,2)', 1), ('(2,3)', 2), ('(3,4)', 3)]
            sage: SymmetricGroup(2).cayley_graph().size()
            2
            sage: P = PermutationGroup(['(1,2)', '(1,2,3,4)']); sorted(set(l for _, _, l in P.cayley_graph().edges(sort=False)))
            [0, 1]
            sage: G = SymmetricGroup(3); a, b = G('(1,2)'), G('(1,2,3)')
            sage: [(str(v), str(l)) for u, v, l in G.cayley_graph(generators={a: b}).edges(sort=False) if u == G.identity()]
            [('(1,2,3)', '(1,2)')]
            sage: G.cayley_graph(generators={'swap': a, 'turn': b}).size()
            12
            sage: CyclicPermutationGroup(3).cayley_graph(generators=[()], simple=True).size()
            0
            sage: CyclicPermutationGroup(3).cayley_graph(generators=[()])
            Traceback (most recent call last):
            ...
            ValueError: cannot add edge from () to () in graph without loops
        """
        from _sage_graph import DiGraph
        import itertools
        if side not in ("right", "left"):
            raise NotImplementedError("cayley_graph with side=%r is not supported in Sagebrush (only 'right' and 'left')" % (side,))
        if elements is not None:
            raise NotImplementedError("cayley_graph with elements= is not supported in Sagebrush")
        if generators is not None and connecting_set is not None:
            raise ValueError("give generators or connecting_set, not both")
        given = generators if generators is not None else connecting_set
        if self.order() > 10000:
            raise NotImplementedError("the Cayley graph of a group of more than 10000 elements is not supported in Sagebrush")

        def bounded(xs):
            out = list(itertools.islice(iter(xs), 10001))
            if len(out) > 10000:
                raise NotImplementedError("a Cayley graph with more than 10000 generators is not supported in Sagebrush")
            return out
        # (label, generator) pairs: Sage's defaults, a mapping, or a list
        if given is None:
            if isinstance(self, SymmetricGroup):
                d = list(self.domain())
                pairs = [(i + 1, self([(d[i], d[i + 1])])) for i in range(len(d) - 1)]
            elif type(self) is PermutationGroup:
                pairs = [(i, g) for i, g in enumerate(bounded(self.gens()))]
            else:
                raise NotImplementedError("the default generators of %s's Cayley graph are not Sage's in Sagebrush: give generators=" % type(self).__name__)
        elif isinstance(given, dict):
            pairs = [(k, self(v)) for k, v in bounded(given.items())]
        else:
            pairs = [(self(s), self(s)) for s in bounded(given)]
        gens = [g for _, g in pairs]
        if not simple and len(set(gens)) != len(gens):
            raise NotImplementedError("a Cayley graph with a repeated generator has multiple edges, which Sagebrush's graphs do not have")
        if len(gens) * self.order() > 200000:
            raise NotImplementedError("a Cayley graph of more than 200000 edges is not supported in Sagebrush")
        G = DiGraph()
        elts = self.list()
        for g in elts:
            G.add_vertex(g)
        for g in elts:
            for label, s in pairs:
                h = g * s if side == "right" else s * g
                if simple:
                    if h != g:
                        G.add_edge(g, h)
                elif h == g:
                    raise ValueError("cannot add edge from %s to %s in graph without loops" % (g, h))
                else:
                    G.add_edge(g, h, label)
        return G

    def __contains__(self, g):
        try:
            if hasattr(self, "_labels"):
                g = self._coordinates(g)
            im = _images(g, self._n)
        except (TypeError, ValueError):
            return False
        if len(im) > self._n:
            if any(im[i] != i for i in range(self._n, len(im))):
                return False
            im = im[:self._n]
        return self._contains_images(im)

    def __eq__(self, other):
        # (the same permutations, whatever the degrees: SymmetricGroup(1) ==
        # AlternatingGroup(2), as in Sage, B71-F11)
        if not isinstance(other, PermutationGroup):
            return False
        if self is other:
            return True
        # A subgroup on the left also compares its ambient group. Group
        # equality itself uses coordinates, while is_subgroup uses labels.
        if hasattr(self, "_ambient") and self._ambient != getattr(other, "_ambient", other):
            return False
        return self.order() == other.order() and other._subgroup_query(self, "is_subgroup")

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(int(self.order()))

    def is_isomorphic(self, right):
        """Whether self and right are isomorphic as groups (Sage's, by GAP's
        IsomorphismGroups): different orders or element-order counts prove
        they aren't; else an isomorphism is searched for from self's
        generators (images of the same orders, extended to all of self and
        checked to be a bijective homomorphism). An exhausted search proves
        there is none. Groups of order above _ISO_MAX, or a search past
        _ISO_STEPS steps, are refused rather than guessed.

        EXAMPLES::

            sage: SymmetricGroup(3).is_isomorphic(DihedralGroup(3)), CyclicPermutationGroup(4).is_isomorphic(KleinFourGroup())
            (True, False)
            sage: TransitiveGroup(5, 5).is_isomorphic(SymmetricGroup(5)), AlternatingGroup(4).is_isomorphic(DihedralGroup(6))
            (True, False)
        """
        if not isinstance(right, PermutationGroup):
            raise TypeError("right must be a permutation group")
        n = int(self.order())
        if n != int(right.order()):
            return False
        if n > _ISO_MAX:
            raise NotImplementedError("is_isomorphic of permutation groups of order %d (above %d) is not available in Sagebrush yet" % (n, _ISO_MAX))
        A, B = _iso_closure(self), _iso_closure(right)
        oa, ob = _iso_orders(A), _iso_orders(B)
        if sorted(oa.values()) != sorted(ob.values()):
            return False
        gens = [g for g in self._gens if any(x != i for i, x in enumerate(g))]
        if not gens:
            return True
        cands = [[h for h in B if ob[h] == oa[g]] for g in gens]
        steps = [0]

        def comp(p, q):
            return tuple(q[i] for i in p)

        def extends(ims):
            # the map gens[i] -> ims[i], extended along words; None if it isn't a bijective homomorphism
            ida, idb = tuple(range(len(gens[0]))), tuple(range(len(ims[0])))
            m = {ida: idb}
            todo = [ida]
            while todo:
                x = todo.pop()
                for g, h in zip(gens, ims):
                    steps[0] += 1
                    if steps[0] > _ISO_STEPS:
                        raise NotImplementedError("is_isomorphic: the isomorphism search passed %d steps; not available in Sagebrush for these groups yet" % _ISO_STEPS)
                    y, z = comp(x, g), comp(m[x], h)
                    w = m.get(y)
                    if w is None:
                        m[y] = z
                        todo.append(y)
                    elif w != z:
                        return False
            return len(m) == n and len(set(m.values())) == n

        def search(ims):
            k = len(ims)
            if k == len(gens):
                return extends(ims)
            for h in cands[k]:
                # (a product of two generators keeps its order under an isomorphism)
                if all(oa[comp(gens[j], gens[k])] == ob[comp(ims[j], h)] for j in range(k)):
                    if search(ims + [h]):
                        return True
            return False

        return search([])

    def is_subgroup(self, other):
        """Is self a subgroup of other?

        EXAMPLES::

            sage: AlternatingGroup(4).is_subgroup(SymmetricGroup(4)), SymmetricGroup(4).is_subgroup(AlternatingGroup(4))
            (True, False)
        """
        if hasattr(self, "_labels") or hasattr(other, "_labels"):
            return all(g in other for g in self.gens())
        return self._subgroup_query(other, "is_subgroup")

    def _subgroup_query(self, other, what):
        if not isinstance(other, PermutationGroup):
            raise TypeError("other must be a permutation group")
        n = max(self._n, other._n)

        def pad(gens):
            return [list(g) + list(range(len(g), n)) for g in gens] or [list(range(n))]

        return _call("perm_group", n=n, gens=pad(other._gens), what=[what], sub=pad(self._gens))[what]

    def is_normal(self, other):
        """Is self a normal subgroup of other?

        EXAMPLES::

            sage: A = AlternatingGroup(4); S = SymmetricGroup(4)
            sage: A.is_normal(S), PermutationGroup(['(1,2)']).is_normal(S)
            (True, False)
        """
        if not self.is_subgroup(other):
            raise TypeError("%s must be a subgroup of %s" % (self, other))
        return self._subgroup_query(other, "is_normal")

    def subgroup(self, gens):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: H = G.subgroup([G('(1,2,3,4)')]); H.order()
            4
        """
        return self._sub([self(g)._im for g in gens])

    def random_element(self):
        """A random element.

        EXAMPLES::

            sage: G = SymmetricGroup(5)
            sage: G.random_element() in G.list()  # random
        """
        import random
        return self._elt(self._q("random", seed=random.getrandbits(62))[0])

    def list(self):
        """All the elements.

        EXAMPLES::

            sage: SymmetricGroup(3).list()
            [(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)]
        """
        return [self._elt(g) for g in self._q("elements", limit=10 ** 6)]

    def __iter__(self):
        return iter(self.list())

    # --- orbits and blocks
    def _first_moved(self):
        return next((i for i in range(self._n) if any(g[i] != i for g in self._gens)), None)

    def _label_orbit(self, start, inverse=False):
        # Traverse the generators in canonical order. A stabilizer chain
        # records a transversal in the reverse direction from its base.
        gens = sorted(self._gens)
        if inverse:
            gens = [self._elt(g).inverse()._im for g in gens]
        seen = {start}
        orbit = [start]
        for i in orbit:
            for g in gens:
                if g[i] not in seen:
                    seen.add(g[i])
                    orbit.append(g[i])
        return orbit

    @staticmethod
    def _cyclic_transversal(orbit):
        # Coercion builds a cyclic group's transversal by prime-index
        # subgroups. Visit each coset before taking the next power.
        n, step, prime = len(orbit), 1, 2
        indices = [0]
        while n > 1:
            while n % prime:
                prime += 1
                if prime * prime > n:
                    prime = n
            indices = [i + k * step for i in indices for k in range(prime)]
            step *= prime
            n //= prime
        return [orbit[i] for i in indices]

    def orbits(self):
        """The orbits on the points.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(5,6)']).orbits()
            [(1, 2), (3, 4), (5, 6)]
        """
        if hasattr(self, "_labels"):
            seen, result = set(), []
            for i in range(self._n):
                if i not in seen:
                    orbit = self._label_orbit(i)
                    seen.update(orbit)
                    result.append(tuple(self._point(x) for x in orbit))
            return tuple(result)
        return [tuple(self._point(x) for x in o) for o in self._cached("orbits", "orbits")]

    def orbit(self, point):
        """The orbit of a point.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(2,3)']).orbit(1)
            (1, 2, 3, 4)
        """
        i = self._index(point)
        if hasattr(self, "_labels"):
            # A previously queried point keeps its traversal order.
            base, coerced = self._cache.setdefault(("orbit", i), self._cache.get("orbit_base", (None, False)))
            if base is not None:
                orbit = self._label_orbit(base, inverse=True)
                if i in orbit:
                    if coerced and len(self._gens) == 1:
                        orbit = self._cyclic_transversal(orbit)
                    return tuple(self._point(x) for x in orbit)
            return tuple(self._point(x) for x in self._label_orbit(i))
        return tuple(self._point(x) for x in self._q("orbit", point=i))

    def is_transitive(self, domain=None):
        """Whether the group is transitive.

        EXAMPLES::

            sage: DihedralGroup(5).is_transitive(), PermutationGroup(['(1,2)']).is_transitive()
            (True, True)
        """
        if domain is not None:
            dom = set(domain)
            return not dom or any(dom == set(o) for o in self.orbits())
        return self._cached("is_transitive", "is_transitive")

    def is_primitive(self, domain=None):
        """Whether the group is primitive (no nontrivial blocks).

        EXAMPLES::

            sage: SymmetricGroup(4).is_primitive(), DihedralGroup(4).is_primitive()
            (True, False)
        """
        if domain is not None:
            dom = set(domain)
            if not dom:
                return True
            orbit = next((o for o in self.orbits() if dom == set(o)), None)
            if orbit is None:
                # (not transitive on the domain)
                return False
            if len(dom) != self._n:
                # The domain is one orbit; relabel its points 1..m.  (Its
                # points are the orbit's integers, not the objects given,
                # which need only equal them: Zp(5)(2) is the point 2.)
                points = sorted(self._index(x) + 1 for x in orbit)
                pos = {x: i for i, x in enumerate(points)}
                gens = [PermutationGroupElement._make(pos[g[x - 1] + 1] for x in points) for g in self._gens]
                return PermutationGroup(gens, domain=range(1, len(dom) + 1)).is_primitive()
        return self._cached("is_primitive", "is_primitive")

    def transitivity(self):
        """the largest k for which the group is k-transitive (Sagebrush; GAP's Transitivity)

        EXAMPLES::

            sage: SymmetricGroup(5).transitivity(), AlternatingGroup(5).transitivity(), MathieuGroup(24).transitivity()  # sagebrush only
            (5, 3, 5)
        """
        return _Int(self._cached("transitivity", "transitivity"))

    def blocks_all(self, representatives=True):
        """For a transitive group, the block containing 1 of each nontrivial
        block system (or, with representatives=False, the systems).

        EXAMPLES::

            sage: DihedralGroup(6).blocks_all()
            [[1, 4], [1, 3, 5]]
        """
        # (none for an intransitive group or one on at most one point, as
        # Sage answers, B102-3)
        if self._n <= 1 or not self.is_transitive():
            return []
        bs = self._q("blocks", point=0)
        if representatives:
            return [[_Int(x + 1) for x in b] for b in bs]
        return [[[_Int(x + 1) for x in c] for c in self._q("block_system", block=b)] for b in bs]

    def minimal_block(self, points):
        """the smallest block containing the given points (Sagebrush)

        EXAMPLES::

            sage: DihedralGroup(6).minimal_block([1, 4])  # sagebrush only
            [1, 4]
        """
        return [_Int(x + 1) for x in self._q("min_block", block=[int(p) - 1 for p in points])]

    # --- subgroups
    def stabilizer(self, point):
        """The stabilizer of a point.

        EXAMPLES::

            sage: SymmetricGroup(4).stabilizer(1).order()
            6
        """
        i = self._index(point)
        r = self._q("stabilizer", point=i)
        if hasattr(self, "_labels"):
            if self._cache.get("orbit_base", (None, False))[0] != i:
                self._cache["orbit_base"] = (i, False)
        H = self._sub(r["gens"])
        H._cache["order"] = r["order"]
        return H

    def derived_subgroup(self):
        """The commutator subgroup.

        EXAMPLES::

            sage: SymmetricGroup(4).derived_subgroup().order(), SymmetricGroup(4).commutator().order()
            (12, 12)
        """
        r = self._q("derived_subgroup")
        H = self._sub(r["gens"])
        H._cache["order"] = r["order"]
        return H

    commutator = derived_subgroup

    def derived_series(self):
        """The derived series.

        EXAMPLES::

            sage: [H.order() for H in SymmetricGroup(4).derived_series()]
            [24, 12, 4, 1]
        """
        out = []
        for r in self._q("derived_series"):
            H = self._sub(r["gens"])
            H._cache["order"] = r["order"]
            out.append(H)
        return out

    def is_abelian(self):
        """Whether the group is abelian.

        EXAMPLES::

            sage: CyclicPermutationGroup(6).is_abelian(), SymmetricGroup(3).is_abelian(), KleinFourGroup().is_commutative()
            (True, False, True)
        """
        return self._cached("is_abelian", "is_abelian")

    is_commutative = is_abelian

    def is_solvable(self):
        """Whether the group is solvable.

        EXAMPLES::

            sage: SymmetricGroup(4).is_solvable(), SymmetricGroup(5).is_solvable()
            (True, False)
        """
        return self._cached("is_solvable", "is_solvable")

    def is_perfect(self):
        """Whether the group equals its commutator subgroup.

        EXAMPLES::

            sage: AlternatingGroup(5).is_perfect(), SymmetricGroup(5).is_perfect()
            (True, False)
        """
        return self.derived_subgroup().order() == self.order()

    def is_simple(self):
        """Whether the group is simple.  Rigorous answers: abelian groups (simple
        iff of prime order), non-perfect groups (not simple), A_n (n >= 5: a
        transitive group of degree n and order n!/2) and the named simple groups
        (Mathieu groups M11, M12, M21, M22, M23, M24, PSL(2, p) for p >= 5); a
        perfect group with a proper normal closure of some element (searched
        among random elements) is not simple.  Otherwise NotImplementedError.

        EXAMPLES::

            sage: AlternatingGroup(5).is_simple(), AlternatingGroup(4).is_simple(), MathieuGroup(11).is_simple()
            (True, False, True)
        """
        order = self.order()
        if order == 1:
            return False
        if self.is_abelian():
            from sage_all import is_prime
            return is_prime(order)
        if self.derived_subgroup().order() != order:
            return False
        known = getattr(self, "_simple", None)
        if known is not None:
            return known
        import math
        n = self._n
        if n >= 5 and 2 * order == math.factorial(n) and self.is_transitive():
            return True
        for g in [self.random_element() for _ in range(30)]:
            if g.is_one():
                continue
            r = _call("perm_group", n=n, gens=[list(h) for h in self._gens], what=["normal_closure"], sub=[list(g._im)])["normal_closure"]
            if int(r["order"]) != order:
                return False
        raise NotImplementedError("is_simple: undecided for this perfect group (every normal closure tried is the whole group)")

    def cycle_type_counts(self, limit=200000, samples=10000):
        """{cycle type: number of elements}, exact when the order is at most
        limit.  Otherwise a CycleTypeSample: {cycle type: number among
        `samples` uniformly random elements}, with .samples and .exact =
        False (Sagebrush).

        EXAMPLES::

            sage: SymmetricGroup(4).cycle_type_counts()  # sagebrush only
            {(1, 1, 1, 1): 1, (2, 1, 1): 6, (2, 2): 3, (3, 1): 8, (4,): 6}
            sage: c = SymmetricGroup(4).cycle_type_counts(limit=1, samples=7)  # sagebrush only
            sage: c.exact, c.samples, sum(c.values())  # sagebrush only
            (False, 7, 7)
        """
        r = self._q("cycle_type_counts", limit=limit, samples=samples)
        d = {tuple(_Int(x) for x in t): _Int(k) for t, k in r["counts"]}
        if r.get("exact", True):
            return d
        return CycleTypeSample(d, int(samples))


class CycleTypeSample(dict):
    """Cycle types among random group elements: {cycle type: count in the
    sample}; not numbers of group elements (Sagebrush)."""
    _latex_container = True  # (latex() writes it as a dict, as before; not yet as Sage writes it)

    exact = False

    def __init__(self, counts, samples):
        dict.__init__(self, counts)
        self.samples = samples

    def __repr__(self):
        return "CycleTypeSample(%d random elements: %s)" % (self.samples, dict.__repr__(self))


def _named(name, n, cls, text):
    r = _call("perm_group_named", name=name, n=int(n))
    G = object.__new__(cls)
    PermutationGroup.__init__(G, [PermutationGroupElement._make(g) for g in r["gens"]], domain=range(1, r["n"] + 1))
    G._text = text
    return G


class _Named(PermutationGroup):
    def __repr__(self):
        return self._text


class SymmetricGroup(_Named):
    """The symmetric group on n points.

    EXAMPLES::

        sage: G = SymmetricGroup(5); G
        Symmetric group of order 5! as a permutation group
        sage: G.order()
        120
    """
    def __new__(cls, n):
        if isinstance(n, (list, tuple, range)):
            if any(x != i for i, x in enumerate(n, 1)):
                raise NotImplementedError("only the domain 1..n is supported")
            n = len(n)
        return _named("symmetric", n, cls, "Symmetric group of order %d! as a permutation group" % int(n))

    def __init__(self, n):
        pass

    def gens(self):
        # The long cycle followed by the transposition, with duplicates
        # and identities omitted in small degrees.
        if self._n < 2:
            return ()
        cycle = self._elt(list(range(1, self._n)) + [0])
        if self._n == 2:
            return (cycle,)
        return (cycle, self._elt([1, 0] + list(range(2, self._n))))

    def list(self):
        if self._n != 3:
            return super().list()
        # S3 enumerates the two cosets of A3, cycling backwards within each.
        cycle, swap = self.gens()
        return [rep * rotation for rep in (self.identity(), cycle * swap)
                for rotation in (self.identity(), cycle.inverse(), cycle)]

    def an_element(self):
        result = self.identity()
        for g in self.gens():
            result *= g
        return result

    def conjugacy_classes(self):
        """Classes in ascending order of cycle type, without enumerating the group."""
        from _sage_combinat import Partitions, _admit_depth
        types = Partitions(self._n)
        _admit_depth(int(types.cardinality()) & ~1023, "The conjugacy classes of %s" % self)
        return [_SymmetricClass(self, p) for p in types][::-1]


class _SymmetricClass:
    def __init__(self, group, partition):
        self._group = group
        self._partition = partition

    def __repr__(self):
        return "Conjugacy class of cycle type %s in %s" % (self._partition, self._group)

    def __eq__(self, other):
        if not isinstance(other, _SymmetricClass):
            return NotImplemented
        return self._partition == other._partition and self._group == other._group

    def representative(self):
        images = []
        for size in self._partition:
            start = len(images)
            images.extend(range(start + 1, start + int(size)))
            images.append(start)
        return self._group._elt(images)

    def cardinality(self):
        # Divide n! by rotations within cycles and permutations of
        # cycles of equal length.
        from math import factorial
        count = factorial(self._group._n)
        seen = {}
        for size in self._partition:
            k = int(size)
            seen[k] = seen.get(k, 0) + 1
            count //= k * seen[k]
        return _Int(count)


class AlternatingGroup(_Named):
    """The alternating group on n points.

    EXAMPLES::

        sage: AlternatingGroup(5), AlternatingGroup(5).order()
        (Alternating group of order 5!/2 as a permutation group, 60)
    """
    def __new__(cls, n):
        return _named("alternating", n, cls, "Alternating group of order %d!/2 as a permutation group" % int(n))

    def __init__(self, n):
        pass


class CyclicPermutationGroup(_Named):
    """The cyclic group of order n acting on n points.

    EXAMPLES::

        sage: CyclicPermutationGroup(6), CyclicPermutationGroup(6).gens()
        (Cyclic group of order 6 as a permutation group, [(1,2,3,4,5,6)])
    """
    def __new__(cls, n):
        n = _named_degree(n)
        if n < 1:
            raise ValueError("n (=%d) must be >= 1" % n)
        return _named("cyclic", n, cls, "Cyclic group of order %d as a permutation group" % int(n))

    def __init__(self, n):
        pass


class DihedralGroup(_Named):
    """The dihedral group of order 2n acting on the n vertices of a polygon.

    EXAMPLES::

        sage: D = DihedralGroup(5); D
        Dihedral group of order 10 as a permutation group
        sage: D.order(), D.gens()
        (10, [(1,2,3,4,5), (2,5)(3,4)])
    """
    def __new__(cls, n):
        # (n as Sage converts it, Integer(n): 2.5 and 3/2 are Sage's TypeErrors,
        # as CyclicPermutationGroup's)
        n = _named_degree(n)
        if n < 1:
            raise ValueError("n must be positive")
        return _named("dihedral", n, cls, "Dihedral group of order %d as a permutation group" % (2 * int(n)))

    def __init__(self, n):
        pass

    def __iter__(self):
        """Factor order for Cartesian products: rotations, then reflections."""
        from sage_all import factor
        n = int(self.order()) // 2
        if n <= 2:
            yield self.identity()
            yield from reversed(self.gens())
            if n == 2:
                yield self.an_element()
            return
        # In the chain of rotation subgroups of prime index, the smallest
        # subgroup varies fastest. Reverse the mixed-radix digits of the
        # rank to get the clockwise offset, e.g. 0,2,4,1,3,5 for n=6.
        radices = [int(p) for p, e in factor(n) for _ in range(int(e))][::-1]
        for sign in (1, -1):
            for rank in range(n):
                offset = 0
                for p in radices:
                    rank, digit = divmod(rank, p)
                    offset = offset * p + digit
                yield self._elt([(sign * j - offset) % n for j in range(n)])

    def list(self):
        from _sage_enumerated import _admit_list
        _admit_list(int(self.order()), self._n)
        return list(self)

    def an_element(self):
        """The distinguished reflection, also used in Cartesian products."""
        # The actions for one and two sides use disjoint transpositions.
        if self.order() <= 4:
            result = self.identity()
            for g in self.gens():
                result *= g
            return result
        # Rotate once, then reverse the polygon. The last vertex is fixed.
        return self._elt(list(range(self._n - 2, -1, -1)) + [self._n - 1])


class MathieuGroup(_Named):
    """The Mathieu group M9, M10, M11, M12, M21, M22, M23 or M24.

    EXAMPLES::

        sage: MathieuGroup(11)
        Mathieu group of degree 11 and order 7920 as a permutation group
        sage: [MathieuGroup(n).order() for n in [11, 12, 22, 23, 24]]
        [7920, 95040, 443520, 10200960, 244823040]
    """
    def __new__(cls, n):
        G = _named("mathieu", n, cls, "")
        G._text = "Mathieu group of degree %d and order %d as a permutation group" % (int(n), int(G.order()))
        G._simple = int(n) in (11, 12, 21, 22, 23, 24)
        return G

    def __init__(self, n):
        pass


def PSL(n, q):
    """PSL(n, q) acting on the points of the projective space (n = 2: q prime).

    EXAMPLES::

        sage: PSL(2, 7).order(), PSL(2, 11).is_simple()
        (168, True)
    """
    if int(n) != 2:
        raise NotImplementedError("PSL(n, q) for n = 2 (on the projective line) only")
    G = _named("psl2", q, _Named, "The projective special linear group of degree 2 over Finite Field of size %d" % int(q))
    if int(q) >= 5:
        G._simple = True
    return G


def PGL(n, q):
    """PGL(n, q) acting on the points of the projective space (n = 2: q prime).

    EXAMPLES::

        sage: PGL(2, 5).order()
        120
    """
    if int(n) != 2:
        raise NotImplementedError("PGL(n, q) for n = 2 (on the projective line) only")
    return _named("pgl2", q, _Named, "The projective general linear group of degree 2 over Finite Field of size %d" % int(q))


def AGL1(p):
    """AGL(1, p) = {x -> ax + b} on the p points of F_p (Sagebrush)

    EXAMPLES::

        sage: from sage_permgroup import AGL1  # sagebrush only
        sage: AGL1(5).order()  # sagebrush only
        20
    """
    return _named("agl1", p, _Named, "The affine group AGL(1, %d) as a permutation group" % int(p))


def KleinFourGroup():
    """The Klein four group as a permutation group.

    EXAMPLES::

        sage: KleinFourGroup(), KleinFourGroup().gens()
        (The Klein 4 group of order 4, as a permutation group, [(3,4), (1,2)])
    """
    # (Sage's Klein four group: <(3,4), (1,2)>, which contains (1,2),
    # B102-1)
    G = PermutationGroup(["(3,4)", "(1,2)"])
    G.__class__ = _Named
    G._text = "The Klein 4 group of order 4, as a permutation group"
    return G


class TransitiveGroup(_Named):
    """The transitive group nTk: number k of degree n in the standard
    numbering (degrees up to 13, and 17, 19, 23).  Sagebrush computed these groups itself
    (engine/group); the numbering and the names were matched against GAP's
    transitive groups library.

    A recorded deviation: each group is conjugate in S_n to Sage's
    TransitiveGroup(n, k) (the same group up to relabelling the points),
    but it has its own generators, so membership of a given permutation can
    differ.  (1,2,3,4) is in Sage's TransitiveGroup(4, 1) and not in this
    one, which is generated by (1,2)(3,4) and (1,3,2,4).

    EXAMPLES::

        sage: PermutationGroupElement('(1,3,2,4)') in TransitiveGroup(4, 1)  # sagebrush only
        True
        sage: G = TransitiveGroup(5, 3); G
        Transitive group number 3 of degree 5
        sage: G.order(), G.gens()
        (20, [(1,3,4,5,2), (1,2)(3,5), (1,4,3,2)])
        sage: TransitiveGroup(23, 5).order()
        10200960
    """

    def __new__(cls, n, k):
        r = _call("transitive_group", n=int(n), k=int(k))
        G = object.__new__(cls)
        PermutationGroup.__init__(G, [PermutationGroupElement._make(g) for g in r["gens"]], domain=range(1, int(n) + 1))
        G._text = "Transitive group number %d of degree %d" % (int(k), int(n))
        G._n, G._k, G._name = int(n), int(k), r["name"]
        G._order_str = r["order"]
        return G

    def __init__(self, n, k):
        pass

    def transitive_number(self):
        """k, for the group nTk.

        EXAMPLES::

            sage: TransitiveGroup(8, 47).transitive_number()  # sagebrush only
            47
        """
        return _Int(self._k)

    def transitive_label(self):
        """The label nTk.

        EXAMPLES::

            sage: TransitiveGroup(8, 47).transitive_label()  # sagebrush only
            '8T47'
        """
        return "%dT%d" % (self._n, self._k)

    def name(self):
        """The name in the transitive groups library, e.g. 'F(5) = [5]4 = 5:4'.

        EXAMPLES::

            sage: TransitiveGroup(5, 3).name()  # sagebrush only
            'F(5) = 5:4'
        """
        return self._name


class TransitiveGroups:
    """The transitive groups of degree n, up to conjugacy (n <= 13 or n = 17, 19, 23).

    EXAMPLES::

        sage: TransitiveGroups(6)
        Transitive Groups of degree 6
        sage: TransitiveGroups(6).cardinality(), len(TransitiveGroups(8))
        (16, 50)
    """

    def __init__(self, n):
        self._n = int(n)
        self._count = _call("transitive_group", n=self._n)

    def __repr__(self):
        return "Transitive Groups of degree %d" % self._n

    def cardinality(self):
        """The number of transitive groups of the degree.

        EXAMPLES::

            sage: [TransitiveGroups(n).cardinality() for n in range(1, 12)]
            [1, 1, 2, 5, 5, 16, 7, 50, 34, 45, 8]
        """
        return _Int(self._count)

    def __len__(self):
        return self._count

    def __getitem__(self, k):
        return TransitiveGroup(self._n, k)

    def __iter__(self):
        return (TransitiveGroup(self._n, k) for k in range(1, self._count + 1))

    def __contains__(self, G):
        return isinstance(G, TransitiveGroup) and G._n == self._n


def galois_group(f, proof=None):
    """The Galois group of an irreducible polynomial over QQ (degree <= 13, or 17, 19, 23),
    given by its integer coefficients (constant term first), as a
    TransitiveGroup.  G.proven tells whether every step was proven
    (proof=None proves the steps that are cheap to prove, proof=True all of
    them, however long that takes, raising an error when a step cannot be
    proven, proof=False none); G.galois_log() says
    how the group was found.

    EXAMPLES::

        sage: x = polygen(QQ, 'x')
        sage: from sage_permgroup import galois_group  # sagebrush only
        sage: galois_group(x^4 - 2)  # sagebrush only
        Transitive group number 3 of degree 4
        sage: galois_group(x^5 - x - 1).order()  # sagebrush only
        120
    """
    c = [str(a) for a in f]
    r = _call("galois_group", f=",".join(c), proof=proof)
    G = TransitiveGroup(r["n"], r["k"])
    G.proven = r["proven"]
    G._log = r["log"]
    G.galois_log = lambda: print("\n".join(G._log))
    return G
