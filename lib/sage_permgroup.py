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
           "KleinFourGroup", "TransitiveGroup", "TransitiveGroups", "SymmetricGroupRepresentation"]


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


def _domain_size(n):
    """The n of SymmetricGroup(n) and AlternatingGroup(n), as Sage takes it:
    3, '3', 3.0 and QQ(4) are sizes; 3/2 and 2.5 are TypeErrors (they were
    truncated to 1 and 2), and a negative size is a ValueError, as are NaN
    and a p-adic of negative valuation (Integer's own ValueErrors)."""
    try:
        k = _named_degree(n)
    except TypeError:
        raise TypeError("domain (=%s) must be an integer >= 0 or a finite set (but domain has type %s)" % (n, type(n)))
    if k < 0:
        raise ValueError("domain (=%s) must be an integer >= 0 or a list" % n)
    return k


def _parse_cycles(s):
    s = s.strip().replace(" ", "")
    if s in ("", "()"):
        return []
    if not (s.startswith("(") and s.endswith(")")):
        raise ValueError("cannot read %r as cycles" % s)
    return [tuple(int(x) for x in c.split(",") if x) for c in s[1:-1].split(")(")]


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
    combinat = _sys.modules.get("_sage_combinat")
    if combinat is not None and isinstance(g, combinat.Permutation):
        # (Sage's combinatorial Permutation([2,1,3]): its one-line notation,
        # all n points, as Sage reads it)
        return None
    raise TypeError("cannot make a permutation from %r" % (g,))


def _one_line(g):
    """Whether g is a permutation in one-line notation (a list of images, or
    a combinatorial Permutation), not cycles or an element."""
    if isinstance(g, (str, PermutationGroupElement)):
        return False
    try:
        return _cycles_of(g) is None
    except (TypeError, ValueError):
        return False


def _images(g, n=None, exact_domain=False, disjoint=False):
    """0-based images, padded to n when given.  Cycles that repeat a point
    are read as Sage reads a group's generators: each cycle's maps apply in
    turn, a later one replacing an earlier image, and the result must be a
    permutation ((1,1) is (), (1,2,2) is (1,2), (1,2,1) is refused).  With
    disjoint=True a repeated point is refused, as a lone
    PermutationGroupElement((1,1)) is in Sage."""
    if isinstance(g, PermutationGroupElement):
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
            if exact_domain and not isinstance(g, str):
                # (a fixed point named outside a given domain is dropped, as
                # Sage drops (2,) in PermutationGroup([[(2,)]], domain=[1]);
                # the string '(2)' and a moved point stay refused)
                cyc = [c for c in cyc if len(c) != 1 or 1 <= c[0] <= n]
            m = max((max(c) for c in cyc if c), default=0)
            if exact_domain and m > n:
                raise ValueError("invalid list of cycles to initialize a permutation")
            im = list(range(m))
            seen = set()
            for c in cyc:
                for i, x in enumerate(c):
                    if x < 1:
                        raise ValueError("points are 1, 2, 3, ...")
                    if disjoint and x in seen:
                        raise ValueError("the cycles of %r are not disjoint" % (g,))
                    seen.add(x)
                    if len(c) > 1:
                        # (a 1-cycle only names a point: it fixes nothing a
                        # cycle before it moved, as in Sage)
                        im[x - 1] = c[(i + 1) % len(c)] - 1
            if not disjoint and sorted(im) != list(range(m)):
                raise ValueError("the cycles of %r are not a permutation" % (g,))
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
        if isinstance(g, int) and not isinstance(g, bool) and parent is not None:
            # (G(1) is the identity, as Sage's; any other integer is Sage's error)
            if g != 1:
                raise ValueError("invalid data to initialize a permutation")
            g = []
        elif parent is not None and _one_line(g) and len(g) > n:
            # (a one-line permutation longer than the group's degree, a list of
            # any numbers or a combinatorial Permutation: Sage's
            # AssertionError, never cut to fit)
            raise AssertionError()
        im = _images(g, n, disjoint=parent is None)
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
        a, b = self._common(other)
        im = [b[x] for x in a]
        left, right = self._parent, other._parent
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
        return PermutationGroup(left.gens() + right.gens(), domain=range(1, n + 1))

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
        i = int(i)
        return _Int(self._im[i - 1] + 1) if 1 <= i <= len(self._im) else _Int(i)

    def __eq__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return NotImplemented
        a, b = self._common(other)
        return a == b

    def __ne__(self, other):
        return not self == other

    def __lt__(self, other):
        a, b = self._common(other)
        return a < b

    def __hash__(self):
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
                out.append(tuple(_Int(v) for v in c))
        return out

    def cycle_string(self):
        """The cycle notation, as a string.

        EXAMPLES::

            sage: SymmetricGroup(5)('(1,2,3)(4,5)').cycle_string()
            '(1,2,3)(4,5)'
        """
        return "".join("(" + ",".join(str(v) for v in c) + ")" for c in self.cycle_tuples()) or "()"

    def __repr__(self):
        return self.cycle_string()

    __str__ = __repr__

    def _latex_(self):
        cs = self.cycle_tuples()
        return "".join("(" + ",".join(str(v) for v in c) + ")" for c in cs) or "()"

    def cycle_type(self, singletons=True, as_list=False):
        """The partition given by the cycle lengths (a list with as_list=True).

        EXAMPLES::

            sage: c = SymmetricGroup(6)('(1,2,3)(4,5)').cycle_type(); c, c.size()
            ([3, 2, 1], 6)
            sage: SymmetricGroup(0).one().cycle_type(as_list=True), {c: 1}[c]
            ([], 1)
        """
        t = sorted((len(c) for c in self.cycle_tuples(singletons=True)), reverse=True)
        if not singletons:
            t = [l for l in t if l > 1]
        if as_list:
            return [_Int(l) for l in t]
        from _sage_combinat import Partition
        return Partition(t)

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
        return [_Int(x + 1) for x in self._im]

    def tuple(self):
        """The images of 1, 2, ..., n, as a tuple.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').tuple()
            (2, 3, 1, 4)
        """
        return tuple(_Int(x + 1) for x in self._im)

    def dict(self):
        """The permutation as a dictionary {i: g(i)}.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').dict()
            {1: 2, 2: 1, 3: 3}
        """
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
            if gap_group is None:
                # (PermutationGroup() is no group in Sage; PermutationGroup([])
                # is the trivial one)
                raise ValueError("you must specify gens or gap_group")
            gens = []
        if isinstance(gens, PermutationGroup):
            gens = gens.gens()
        if domain is None:
            # (an element brings its largest moved point, not its parent's
            # degree: PermutationGroup([SymmetricGroup(4)('(2,3)')]) has
            # degree 3 and PermutationGroup([SymmetricGroup(2).one()]) degree 1,
            # as in Sage; cycles and lists bring every point they name)
            ims = [_images(g) for g in gens]
            for k, g in enumerate(gens):
                if isinstance(g, PermutationGroupElement):
                    im = ims[k]
                    ims[k] = im[:max((i + 1 for i, x in enumerate(im) if x != i), default=0)]
            n = max(1, max(map(len, ims), default=0))
        else:
            dom = list(domain)
            n = len(dom)
            if dom != list(range(1, n + 1)):
                raise NotImplementedError("only the domain 1..n is supported")
            ims = [_images(g, n, exact_domain=True) for g in gens]
        self._n = n
        self._gens = [tuple(i + list(range(len(i), n))) for i in ims]
        self._cache = {}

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
        return PermutationGroup([self._elt(g) for g in gens], domain=range(1, self._n + 1))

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
        if _one_line(g) and len(g) > self._n:
            # (a one-line permutation longer than the degree is not one of its
            # elements, as in Sage, whatever it fixes)
            return False
        try:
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
        return self is other or (self.order() == other.order() and other.is_subgroup(self))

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
        H = PermutationGroup([PermutationGroupElement(g, self) for g in gens], domain=range(1, self._n + 1))
        return H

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
            [(), (1,2), (1,3,2), (2,3), (1,2,3), (1,3)]
        """
        return [self._elt(g) for g in self._q("elements", limit=10 ** 6)]

    def __iter__(self):
        return iter(self.list())

    # --- orbits and blocks
    def orbits(self):
        """The orbits on the points.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(5,6)']).orbits()
            [(1, 2), (3, 4), (5, 6)]
        """
        return [tuple(_Int(x + 1) for x in o) for o in self._cached("orbits", "orbits")]

    def orbit(self, point):
        """The orbit of a point.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(2,3)']).orbit(1)
            (1, 2, 3, 4)
        """
        return tuple(_Int(x + 1) for x in self._q("orbit", point=int(point) - 1))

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
                points = sorted(int(x) for x in orbit)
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
        r = self._q("stabilizer", point=int(point) - 1)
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

    def is_nilpotent(self):
        """Whether the group is nilpotent: its lower central series
        G = L_1 > L_2 > ... (L_{i+1} = [L_i, G]) reaches the trivial group.

        L_{i+1} is the normal closure in G of the commutators [x, y], x a
        generator of L_i and y one of G (Holt, Eick and O'Brien, Handbook of
        Computational Group Theory, the lemma on commutator subgroups of
        generated subgroups); each L_i is normal and contains the next, so
        the series stops either at 1 or at an L_i of the same order.

        EXAMPLES::

            sage: SymmetricGroup(3).is_nilpotent(), DihedralGroup(4).is_nilpotent()
            (False, True)
        """
        if "is_nilpotent" in self._cache:
            return self._cache["is_nilpotent"]
        n = self._n
        G = [g for g in self._gens if any(x != i for i, x in enumerate(g))]

        def inv(a):
            out = [0] * n
            for i, x in enumerate(a):
                out[x] = i
            return out

        def comm(a, b):
            # a^-1 b^-1 a b, applied left to right
            ai, bi = inv(a), inv(b)
            return [b[a[bi[ai[i]]]] for i in range(n)]

        L, order, ans = G, int(self.order()), None
        while ans is None:
            cs = [c for c in (comm(x, y) for x in L for y in G) if any(v != i for i, v in enumerate(c))]
            if not cs:
                ans = True
                break
            r = self._q("normal_closure", sub=cs)
            k = int(r["order"])
            if k == 1:
                ans = True
            elif k == order:
                ans = False
            L, order = [list(g) for g in r["gens"]], k
        self._cache["is_nilpotent"] = ans
        return ans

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
        if isinstance(n, (list, tuple, range, set, frozenset)):
            # (a finite domain: 1, ..., k in this order is SymmetricGroup(k), its
            # points numbers equal to them (QQ(2) is 2); any other order, labels
            # or a repeated point are not modelled, and refused rather than
            # reordered: Sage keeps [3, 2, 1] in its order)
            pts = sorted(n) if isinstance(n, (set, frozenset)) else list(n)
            if pts != list(range(1, len(pts) + 1)):
                raise NotImplementedError("SymmetricGroup on a domain other than 1, ..., n in this order is not supported yet")
            n = len(pts)
        n = _domain_size(n)
        return _named("symmetric", n, cls, "Symmetric group of order %d! as a permutation group" % n)

    def __init__(self, n):
        pass

    def _class_partitions(self, bound=None):
        """Its conjugacy classes' cycle types, in Sage's order (each partition's parts, largest first,
        lexicographically increasing), bounded first (_SN_CLASSES_LIST_MAX, or bound)."""
        return _sn_partitions(int(self.degree()), bound)

    def conjugacy_classes_representatives(self):
        """One permutation of each cycle type, its cycles on 1, 2, ... in turn, in Sage's order.

        EXAMPLES::

            sage: SymmetricGroup(4).conjugacy_classes_representatives()
            [(), (1,2), (1,2)(3,4), (1,2,3), (1,2,3,4)]
        """
        out = []
        for mu in self._class_partitions():
            cycles, k = [], 1
            for m in mu:
                cycles.append(tuple(range(k, k + m)))
                k += m
            out.append(self([c for c in cycles if len(c) > 1]))
        return out

    def character_table(self):
        """The irreducible characters' values (Murnaghan-Nakayama), rows and columns in the order of
        conjugacy_classes_representatives (the character of the partition lambda in row lambda).

        EXAMPLES::

            sage: SymmetricGroup(3).character_table()
            [ 1 -1  1]
            [ 2  0 -1]
            [ 1  1  1]
        """
        from sage_all import matrix, CyclotomicField
        ps = self._class_partitions(_SN_CLASSES_MAX)
        memo = {}
        # (over the cyclotomic field of order 1, QQ as a number field, as Sage's: its characters' values are rational)
        return matrix(CyclotomicField(1), [[_mn_value(la, mu, memo) for mu in ps] for la in ps])

    def irreducible_characters(self):
        """The irreducible characters, in character_table's order.

        EXAMPLES::

            sage: G = SymmetricGroup(3); chi = G.irreducible_characters(); chi[1].values(), chi[0](G('(1,2)'))
            ([2, 0, -1], -1)
        """
        T = self.character_table()
        return [ClassFunction(self, list(T.row(i))) for i in range(T.nrows())]

    def character(self, values):
        """The class function with these values on the classes, in conjugacy_classes_representatives' order.

        EXAMPLES::

            sage: SymmetricGroup(2).character([1, -1]).values()
            [1, -1]
        """
        return ClassFunction(self, values)


# The most conjugacy classes (partitions of n) whose character table Sagebrush computes: p(22) = 1002, a table of
# about a million entries
_SN_CLASSES_MAX = 1024
# The most it lists (class representatives, one character's values): p(31) = 6842 (one value per class)
_SN_CLASSES_LIST_MAX = 8192


def _sn_partitions(n, bound=None):
    """The partitions of n (parts largest first), lexicographically increasing, as Sage orders S_n's classes;
    refused past bound of them (_SN_CLASSES_LIST_MAX; the character table's _SN_CLASSES_MAX), before any is
    listed beyond the bound."""
    bound = _SN_CLASSES_LIST_MAX if bound is None else bound
    out = []

    def gen(rest, top, pre):
        if len(out) > bound:
            return
        if rest == 0:
            out.append(tuple(pre))
            return
        for p in range(1, min(rest, top) + 1):
            gen(rest - p, p, pre + [p])
    gen(n, n, [])
    if len(out) > bound:
        if bound == _SN_CLASSES_MAX:
            raise NotImplementedError("the character table of SymmetricGroup(%d) is not supported yet (more than %d conjugacy classes)" % (n, bound))
        raise NotImplementedError("the conjugacy classes of SymmetricGroup(%d) are not supported yet (more than %d of them)" % (n, bound))
    return sorted(out)


def _mn_value(la, mu, memo):
    """chi^la(mu) by the Murnaghan-Nakayama rule on beta-sets: removing a rim hook of length r is moving a bead
    b to b - r (free and >= 0), with sign (-1)^(the beads strictly between)."""
    k = len(la)
    beta = frozenset(la[i] + (k - 1 - i) for i in range(k))
    return _Int(_mn(beta, tuple(mu), memo))


def _mn(beta, mu, memo):
    if not mu:
        return 1
    key = (beta, mu)
    v = memo.get(key)
    if v is None:
        r, rest, v = mu[0], mu[1:], 0
        for b in beta:
            c = b - r
            if c >= 0 and c not in beta:
                sign = -1 if sum(1 for x in beta if c < x < b) % 2 else 1
                v += sign * _mn((beta - {b}) | {c}, rest, memo)
        memo[key] = v
    return v


class ClassFunction:
    """A class function of a symmetric group: its values on the conjugacy classes, in
    conjugacy_classes_representatives' order.

    EXAMPLES::

        sage: G = SymmetricGroup(2); G.character([1, -1])
        Character of Symmetric group of order 2! as a permutation group
    """

    def __init__(self, G, values):
        import itertools
        k = len(G._class_partitions())
        # (read bounded: one value per class, and one more to tell a longer list)
        values = list(itertools.islice(iter(values), k + 1))
        if len(values) != k:
            raise ValueError("a class function of %r needs %d values" % (G, k))
        from sage_all import ZZ
        # (integers in ZZ; any other value (1/2, a root of unity) kept as given, as Sage's class functions take them)
        self._G, self._v = G, [ZZ(v) if isinstance(v, int) and not isinstance(v, bool) else v for v in values]

    def __repr__(self):
        return "Character of %r" % (self._G,)

    def values(self):
        return list(self._v)

    def degree(self):
        return self._v[0]

    def __call__(self, g):
        g = self._G(g)
        ct = tuple(g.cycle_type(as_list=True))
        return self._v[self._G._class_partitions().index(ct)]

    def __eq__(self, other):
        return isinstance(other, ClassFunction) and other._G == self._G and other._v == self._v

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(tuple(self._v))


class SymmetricGroupRepresentation:
    """The irreducible representation of a symmetric group of a partition: its character only.

    EXAMPLES::

        sage: SymmetricGroupRepresentation([2, 1]).to_character().values()
        [2, 0, -1]
    """

    def __init__(self, partition, implementation="specht", ring=None, cache_matrices=True):
        from _sage_combinat import Partition
        if implementation not in ("specht", "seminormal", "orthogonal"):
            raise NotImplementedError("only seminormal, orthogonal and specht are implemented")
        self._p = Partition(partition)
        self._impl, self._ring = implementation, ring

    def __repr__(self):
        return "%s representation of the symmetric group corresponding to %s" % (
            {"specht": "Specht", "seminormal": "Seminormal", "orthogonal": "Orthogonal"}.get(self._impl, self._impl), self._p)

    def to_character(self):
        from sage_all import ZZ, QQ
        if self._ring is not None and self._ring is not ZZ and self._ring is not QQ:
            # (its character over another ring, GF(2) say, is Sage's GAP error: not modelled)
            raise NotImplementedError("the character of a symmetric group representation over %s is not supported yet" % (self._ring,))
        G = SymmetricGroup(int(self._p.size()))
        ps = G._class_partitions()
        memo, la = {}, tuple(int(v) for v in self._p)
        return ClassFunction(G, [_mn_value(la, mu, memo) for mu in ps])

    def __call__(self, g):
        raise NotImplementedError("the matrices of a symmetric group representation are not supported yet")


class AlternatingGroup(_Named):
    """The alternating group on n points.

    EXAMPLES::

        sage: AlternatingGroup(5), AlternatingGroup(5).order()
        (Alternating group of order 5!/2 as a permutation group, 60)
    """
    def __new__(cls, n):
        n = _domain_size(n)
        return _named("alternating", n, cls, "Alternating group of order %d!/2 as a permutation group" % n)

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


class MathieuGroup(_Named):
    """The Mathieu group M9, M10, M11, M12, M21, M22, M23 or M24.

    EXAMPLES::

        sage: MathieuGroup(11)
        Mathieu group of degree 11 and order 7920 as a permutation group
        sage: [MathieuGroup(n).order() for n in [11, 12, 22, 23, 24]]
        [7920, 95040, 443520, 10200960, 244823040]
    """
    def __new__(cls, n):
        # (11.5 is a TypeError, as Sage's Integer(11.5); it was M11)
        n = _named_degree(n)
        G = _named("mathieu", n, cls, "")
        G._text = "Mathieu group of degree %d and order %d as a permutation group" % (int(n), int(G.order()))
        G._simple = int(n) in (11, 12, 21, 22, 23, 24)
        return G

    def __init__(self, n):
        pass


def _field_size(q):
    """q of PSL(2, q) and PGL(2, q): an integer (7/2 was truncated to 3); a
    p-adic number is no field size (Sage's GAP refuses it)."""
    if type(q).__module__ == "_sage_padic":
        raise ValueError("q must be a prime power or a finite field")
    try:
        return _named_degree(q)
    except (TypeError, ValueError):
        raise ValueError("q must be a prime power or a finite field")


def PSL(n, q):
    """PSL(n, q) acting on the points of the projective space (n = 2: q prime).

    EXAMPLES::

        sage: PSL(2, 7).order(), PSL(2, 11).is_simple()
        (168, True)
    """
    if int(n) != 2:
        raise NotImplementedError("PSL(n, q) for n = 2 (on the projective line) only")
    q = _field_size(q)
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
    q = _field_size(q)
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
        # (k as Integer(k) takes it: -3/2 and 3/2 are TypeErrors, not truncated)
        k = _named_degree(k)
        if k < 1:
            # (the engine reads a negative k as no k and answers the count;
            # an index below 1 is Sage's ValueError, as one past the end)
            count = _call("transitive_group", n=int(n))
            raise ValueError("index n must be in {1,..,%d}" % count)
        try:
            r = _call("transitive_group", n=int(n), k=int(k))
        except ValueError as e:
            # (an index past the last: Sage's message, the engine's count in it)
            import re
            m = re.match(r"there are (\d+) transitive groups of degree \d+, not -?\d+$", str(e))
            if m is None:
                raise
            raise ValueError("index n must be in {1,..,%s}" % m.group(1)) from None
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
