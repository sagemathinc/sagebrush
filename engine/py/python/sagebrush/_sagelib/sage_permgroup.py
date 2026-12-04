"""Sage's permutation groups, on Sagebrush's engine (engine/group):

    G = PermutationGroup(['(1,2,3)(4,5)', '(1,4)'])
    G.order(), G.is_transitive(), G.is_primitive(), G.blocks_all()
    MathieuGroup(23).order()            # 10200960

By default points are 1..n. Elements multiply left to right (g*h applies g first),
as in Sage and GAP.  Orders and membership are exact: the engine's
stabilizer chains are completed by the deterministic Schreier-Sims test.
"""

import operator

from _sagebrush_lib._engine import call as _call

__all__ = ["PermutationGroup", "PermutationGroupElement", "SymmetricGroup", "AlternatingGroup",
           "CyclicPermutationGroup", "DihedralGroup", "MathieuGroup", "PSL", "PGL", "AGL1",
           "KleinFourGroup", "TransitiveGroup", "TransitiveGroups", "GL", "MatrixGroup"]


# Preserve the reference exception name without exporting a GAP interface.
_GAPError = type("GAPError", (ValueError,), {})


def _Int(x):
    try:
        from _sage_lang import Integer
        return Integer(x)
    except ImportError:
        return int(x)


def _parse_cycles(s):
    s = s.strip().replace(" ", "")
    if s in ("", "()"):
        return []
    if not (s.startswith("(") and s.endswith(")")):
        raise ValueError("cannot read %r as cycles" % s)
    return [tuple(int(x) for x in c.split(",")) for c in s[1:-1].split(")(") if c]


def _cycles_of(g):
    """Return cycles or None for a list in one-line notation."""
    if isinstance(g, PermutationGroupElement):
        return g.cycle_tuples()
    if isinstance(g, str):
        return _parse_cycles(g)
    if isinstance(g, tuple):
        return [g] if g and not isinstance(g[0], (tuple, list)) else g
    if isinstance(g, list):
        return g if g and all(isinstance(x, (tuple, list)) for x in g) else None
    if g is None or isinstance(g, int) and g in (0, 1):
        return ()
    raise ValueError("invalid data to initialize a permutation")


def _generator_scratch(g):
    # Domain inference retains a set of labels. Image conversion may also
    # hold parsed points, index lists and a set used to detect duplicates.
    if isinstance(g, PermutationGroupElement):
        count = len(g._im)
    elif isinstance(g, str):
        count = len(g)
    elif isinstance(g, (list, tuple)):
        count = sum(len(x) if isinstance(x, (list, tuple)) else 1 for x in g)
    else:
        count = 0
    return 128 * count


def _point_index(domain, positions, point):
    if positions is not None:
        return positions[point]
    try:
        i = int(point)
    except (TypeError, ValueError, OverflowError):
        raise KeyError(point) from None
    if i != point or not 1 <= i <= len(domain):
        raise KeyError(point)
    return i - 1


def _infer_domain(gens):
    lo, hi = 1, 1
    labels = set()
    for g in gens:
        cycles = _cycles_of(g)
        if cycles is None:
            hi = max(hi, len(g))
        else:
            labels.update(x for cycle in cycles for x in cycle)
    if all(isinstance(x, int) for x in labels):
        lo = min(labels, default=lo)
        hi = max(hi, max(labels, default=hi))
        return range(min(1, lo), hi + 1)
    if hi > 1:
        labels.update(range(1, hi + 1))
    try:
        return tuple(sorted(labels))
    except TypeError:
        return tuple(sorted(labels, key=lambda x: (type(x).__name__, repr(x))))


def _images(g, domain, positions):
    """Translate a permutation into zero-based images in an ordered domain."""
    n = len(domain)
    if isinstance(g, PermutationGroupElement) and (
            g._parent is None or g._parent._labels == domain
            or g._parent._positions is None and positions is None):
        if any(g._im[i] != i for i in range(n, len(g._im))):
            raise ValueError("invalid list of cycles to initialize a permutation")
        return g._im[:n] + tuple(range(len(g._im), n))

    cycles = _cycles_of(g)
    if cycles is None:
        try:
            im = [_point_index(domain, positions, x) for x in g]
        except (KeyError, TypeError):
            raise ValueError("invalid data to initialize a permutation") from None
        if sorted(im) != list(range(len(im))) or len(im) > n:
            raise ValueError("invalid data to initialize a permutation")
        return tuple(im) + tuple(range(len(im), n))

    im = list(range(n))
    for cycle in cycles:
        if len(cycle) <= 1 and not (cycle and isinstance(g, str)):
            continue
        try:
            indices = [_point_index(domain, positions, x) for x in cycle]
        except (KeyError, TypeError):
            raise ValueError("invalid list of cycles to initialize a permutation") from None
        distinct = set(indices)
        if len(distinct) == 1:
            continue
        if len(distinct) != len(indices):
            raise ValueError("invalid data to initialize a permutation")
        for x, y in zip(indices, indices[1:] + indices[:1]):
            if im[x] != x:
                raise ValueError("invalid data to initialize a permutation")
            im[x] = y
    return tuple(im)


def _group_budget(what):
    """An admission against the memory guard's allowance for one group
    operation: admit(need) raises the memory guard's error past it.

    The domain is admitted before its tables are built (points below 1 make
    it the whole integer range up to the largest), and the subgroups made by
    collecting elements admit the group's order first::

        sage: import _capacity; saved_eg = _capacity.effective_guard_bytes  # sagebrush only
        sage: _capacity.effective_guard_bytes = lambda c: 10^6  # sagebrush only
        sage: def refused(f):  # sagebrush only
        ....:     try:
        ....:         f()
        ....:     except MemoryError as e:
        ....:         return str(e).splitlines()[1].split(" needs")[0]
        sage: refused(lambda: PermutationGroup([(-10^5, 1)])), PermutationGroup([(-3, 1)]).degree()  # sagebrush only
        ('A permutation group domain of 100002 points', 5)
        sage: _capacity.effective_guard_bytes = lambda c: 2 * 10^7  # sagebrush only
        sage: refused(lambda: PermutationGroup([(-10^5, 1)]))  # sagebrush only
        'A permutation group domain of 100002 points'
        sage: _capacity.effective_guard_bytes = lambda c: 10^5  # sagebrush only
        sage: S = SymmetricGroup(6); g = S((1,2))  # sagebrush only
        sage: refused(lambda: S.centralizer(g)), refused(lambda: S.intersection(S)), refused(lambda: S.normalizer(S))  # sagebrush only
        ('A centralizer in a permutation group', 'An intersection of permutation groups', 'A normalizer in a permutation group')
        sage: _capacity.effective_guard_bytes = saved_eg; _capacity.effective_guard_bytes is saved_eg  # sagebrush only
        True
    """
    from _capacity import capacity, effective_guard_bytes
    from _memguard import memory_guard
    record = capacity()
    allowance = effective_guard_bytes(record)

    def admit(need):
        if allowance is None or need > allowance:
            raise memory_guard(what, need, allowance or 0, "this group operation",
                               record=record, unmeasured="no memory figure" if allowance is None else None)

    return admit


def _orbit_representatives(seed, gens, action, admit, entry_bytes):
    """Breadth-first orbit and words taking the seed to its images."""
    from collections import deque
    admit(entry_bytes)
    reps = {seed: None}
    pending = deque([seed])
    while pending:
        x = pending.popleft()
        for g in gens:
            y = action(x, g)
            if y not in reps:
                admit((len(reps) + 1) * entry_bytes)
                reps[y] = (x, g)
                pending.append(y)
    return reps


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
        if parent is None:
            cycles = _cycles_of(g)
            if isinstance(g, PermutationGroupElement):
                parent = g._parent
                n = len(g._im)
            elif cycles is None:
                n = len(g)
            else:
                points = [x for cycle in cycles for x in cycle]
                if any(not isinstance(x, int) or x < 1 for x in points):
                    raise ValueError("all elements should be strictly positive integers")
                n = max(points, default=0)
            if parent is None:
                parent = SymmetricGroup(n)
        self._im = _images(g, parent._labels, parent._positions)
        self._parent = parent
        if check and not parent._contains_images(self._im):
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
        if left is right:
            return PermutationGroupElement._make((other._im[x] for x in self._im), left)
        elif isinstance(right, SymmetricGroup) and left._n <= right._n and left.is_subgroup(right):
            parent = right
        elif isinstance(left, SymmetricGroup) and right._n <= left._n and right.is_subgroup(left):
            parent = left
        elif right.is_subgroup(left):
            parent = left
        elif left.is_subgroup(right):
            parent = right
        else:
            if left._positions is not None or right._positions is not None:
                raise NotImplementedError("mixed permutation parents with incompatible point labels")
            parent = PermutationGroup(left.gens() + right.gens(), domain=range(1, max(left._n, right._n) + 1))
        a = _images(self, parent._labels, parent._positions)
        b = _images(other, parent._labels, parent._positions)
        return PermutationGroupElement._make((b[x] for x in a), parent)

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
        from sage_all import Rational
        if isinstance(k, Rational):
            raise TypeError("a permutation exponent must be an integer")
        k = operator.index(k)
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
        try:
            return self._label(self._im[self._parent._index(i)])
        except (KeyError, TypeError):
            pass
        if isinstance(i, (list, tuple, str)):
            items = [i[x] for x in self._im]
            items.extend(i[len(self._im):])
            return "".join(items) if isinstance(i, str) else type(i)(items)
        if isinstance(i, int):
            return _Int(i)
        raise ValueError("must be in the domain or a list, tuple or string")

    def _label(self, i):
        return self._parent._label(i) if self._parent is not None else _Int(i + 1)

    def _moves(self):
        return {self._label(i): self._label(x) for i, x in enumerate(self._im) if i != x}

    def __eq__(self, other):
        if not isinstance(other, PermutationGroupElement):
            return False
        if ((self._parent is not None and self._parent._positions is not None)
                or (other._parent is not None and other._parent._positions is not None)):
            return self._moves() == other._moves()
        a, b = self._common(other)
        return a == b

    def __ne__(self, other):
        return not self == other

    def __lt__(self, other):
        a, b = self._common(other)
        return a < b

    def __hash__(self):
        return hash(frozenset(self._moves().items()))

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
                c.append(self._label(x))
                x = self._im[x]
            if len(c) > 1 or singletons:
                out.append(tuple(c))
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
        return list(self.tuple())

    def tuple(self):
        """The images of 1, 2, ..., n, as a tuple.

        EXAMPLES::

            sage: SymmetricGroup(4)('(1,2,3)').tuple()
            (2, 3, 1, 4)
        """
        return tuple(self._label(x) for x in self._im)

    def dict(self):
        """The permutation as a dictionary {i: g(i)}.

        EXAMPLES::

            sage: SymmetricGroup(3)('(1,2)').dict()
            {1: 2, 2: 1, 3: 3}
        """
        return {self._label(i): self._label(x) for i, x in enumerate(self._im)}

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


class _PermutationConjugacyClass:
    def __init__(self, group, elements):
        self._group = group
        self._elements = elements

    def representative(self):
        return self._elements[0]

    def cardinality(self):
        return _Int(len(self))

    def __len__(self):
        return len(self._elements)

    def list(self):
        return list(self._elements)

    def __iter__(self):
        return iter(self._elements)

    def __contains__(self, element):
        return element in self._elements

    def __repr__(self):
        return "Conjugacy class of %s in %s" % (self.representative(), self._group)


class PermutationGroup:
    """The group generated by permutations of an ordered point domain.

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
            gens = ()
        elif isinstance(gens, PermutationGroup):
            gens = gens.gens()
        buffered_bytes = 0
        if type(gens) not in (list, tuple):
            # Admit the growing list of references when an iterable needs buffering.
            admit = _group_budget("The generator data of a permutation group")
            buffered = []
            for g in gens:
                buffered_bytes += 16
                admit(256 + buffered_bytes)
                buffered.append(g)
            gens = buffered
        largest_scratch = 0
        if domain is None and gens:
            inference_bytes = 0
            for g in gens:
                scratch = _generator_scratch(g)
                inference_bytes += scratch
                largest_scratch = max(largest_scratch, scratch)
            _group_budget("The generator data of a permutation group")(256 + buffered_bytes + inference_bytes)
        labels = _infer_domain(gens) if domain is None else domain
        if not isinstance(labels, range):
            labels = tuple(labels)
            if all(x == i for i, x in enumerate(labels, 1)):
                labels = range(1, len(labels) + 1)
        self._labels = labels
        self._n = len(labels)
        # Charge the retained images, the position table when present and
        # the scratch used while converting one generator.
        positioned = not (isinstance(labels, range) and labels.start == labels.step == 1)
        admit = _group_budget("A permutation group domain of %d points" % self._n)
        image_bytes = 256 + buffered_bytes + self._n * (48 * (len(gens) + 1) + (128 if positioned else 0))
        if domain is not None:
            admit(image_bytes)
            largest_scratch = max((_generator_scratch(g) for g in gens), default=0)
        admit(image_bytes + largest_scratch)
        self._positions = None if not positioned else {
            label: i for i, label in enumerate(labels)}
        if self._positions is not None and len(self._positions) != self._n:
            raise ValueError("permutation group domain contains duplicate points")
        ims = [_images(g, labels, self._positions) for g in gens]
        if canonicalize:
            ims = sorted(set(ims))
        self._gens = ims or ([tuple(range(self._n))] if type(self) is PermutationGroup else [])
        self._cache = {}

    def _index(self, point):
        return _point_index(self._labels, self._positions, point)

    def _label(self, i):
        return _Int(i + 1) if self._positions is None else self._labels[i]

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
        generators = [PermutationGroupElement._make(g) for g in gens
                      if any(i != x for i, x in enumerate(g))]
        group = PermutationGroup(generators or [()], domain=self._labels)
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
        return [self._label(i) for i in range(self._n)]

    def gens(self):
        """The generators.

        EXAMPLES::

            sage: DihedralGroup(4).gens()
            ((1,2,3,4), (1,4)(2,3))
        """
        return tuple(self._elt(g) for g in self._gens)

    def gen(self, i=0):
        """The i-th generator.

        EXAMPLES::

            sage: DihedralGroup(4).gen(1)
            (1,4)(2,3)
        """
        return self.gens()[i]

    def ngens(self):
        """The number of generators.

        EXAMPLES::

            sage: DihedralGroup(4).ngens()
            2
        """
        return _Int(len(self._gens))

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
        (a loop). With elements= the graph is induced on those vertices.
        For side='twosided', edges also carry the side of multiplication.
        Repeated generators are refused because the graph has no parallel edges.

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
        if side not in ("right", "left", "twosided"):
            raise ValueError("option 'side' must be 'left', 'right' or 'twosided'")
        if generators is not None and connecting_set is not None:
            raise ValueError("give generators or connecting_set, not both")
        given = generators if generators is not None else connecting_set
        admit = _group_budget("A Cayley graph")
        entry_bytes = 256 + 32 * self._n

        def checked(items):
            for i, item in enumerate(items, 1):
                admit(i * entry_bytes)
                yield item

        # (label, generator) pairs: Sage's defaults, a mapping, or a list
        if given is None:
            if isinstance(self, SymmetricGroup):
                d = list(self.domain())
                pairs = [(i + 1, self([(d[i], d[i + 1])])) for i in range(len(d) - 1)]
            elif type(self) is PermutationGroup:
                pairs = [(i, g) for i, g in enumerate(checked(self.gens()))]
            else:
                raise NotImplementedError("the default generators of %s's Cayley graph are not Sage's in Sagebrush: give generators=" % type(self).__name__)
        elif isinstance(given, dict):
            pairs = [(k, self(v)) for k, v in checked(given.items())]
        else:
            pairs = [(self(s), self(s)) for s in checked(given)]
        gens = [g for _, g in pairs]
        if not simple and len(set(gens)) != len(gens):
            raise NotImplementedError("a Cayley graph with a repeated generator has multiple edges, which Sagebrush's graphs do not have")
        sides = ("right", "left") if side == "twosided" else (side,)
        if elements is None:
            admit(int(self.order()) * (entry_bytes + 256 * len(sides) * len(gens)))
            elts = dict.fromkeys(self.list())
        else:
            elts = dict.fromkeys(self(g) for g in checked(elements))
            admit(len(elts) * (entry_bytes + 256 * len(sides) * len(gens)))
        G = DiGraph()
        G.add_vertices(elts)
        # For coincident two-sided edges, later generators take priority,
        # with right multiplication first for a tie on the same generator.
        if side == "twosided":
            pairs.reverse()
        for g in elts:
            for label, s in pairs:
                for direction in sides:
                    h = g * s if direction == "right" else s * g
                    if h not in elts or G.has_edge(g, h):
                        continue
                    if simple:
                        if h != g:
                            G.add_edge(g, h)
                    elif h == g:
                        raise ValueError("cannot add edge from %s to %s in graph without loops" % (g, h))
                    else:
                        G.add_edge(g, h, (label, direction) if side == "twosided" else label)
        return G

    def __contains__(self, g):
        try:
            im = _images(g, self._labels, self._positions)
        except (TypeError, ValueError):
            return False
        return self._contains_images(im)

    def __eq__(self, other):
        if not isinstance(other, PermutationGroup):
            return False
        if self.order() != other.order():
            return False
        n = max(self._n, other._n)
        gens = [list(g) + list(range(self._n, n)) for g in self._gens]
        sub = [list(g) + list(range(other._n, n)) for g in other._gens]
        return _call("perm_group", n=n, gens=gens, what=["is_subgroup"], sub=sub)["is_subgroup"]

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
        if not isinstance(other, PermutationGroup):
            raise TypeError("expected a permutation group")
        try:
            sub = [_images(g, other._labels, other._positions) for g in self.gens()]
        except ValueError:
            return False
        return other._q("is_subgroup", sub=sub)

    def is_normal(self, other):
        """Is self a normal subgroup of other?

        EXAMPLES::

            sage: A = AlternatingGroup(4); S = SymmetricGroup(4)
            sage: A.is_normal(S), PermutationGroup(['(1,2)']).is_normal(S)
            (True, False)
        """
        if not self.is_subgroup(other):
            raise TypeError("%s must be a subgroup of %s" % (self, other))
        sub = [_images(g, other._labels, other._positions) for g in self.gens()]
        return other._q("is_normal", sub=sub)

    def ambient_group(self):
        """The group of which this group was constructed as a subgroup."""
        try:
            return self._ambient
        except AttributeError:
            raise AttributeError("this permutation group has no ambient group") from None

    def subgroup(self, gens):
        """The subgroup generated by the given elements.

        EXAMPLES::

            sage: G = SymmetricGroup(4)
            sage: H = G.subgroup([G('(1,2,3,4)')]); H.order()
            4
        """
        return self._sub(self(g)._im for g in gens)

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

            sage: sorted(str(g) for g in SymmetricGroup(3).list())
            ['()', '(1,2)', '(1,2,3)', '(1,3)', '(1,3,2)', '(2,3)']
        """
        order = int(self.order())
        _group_budget("A list of permutation group elements")(order * (256 + 64 * self._n))
        return [self._elt(g) for g in self._q("elements", limit=order)]

    def __iter__(self):
        yield self.one()
        if not any(x != i for g in self._gens for i, x in enumerate(g)):
            return
        from itertools import product
        data = self._q("base", "strong_gens")
        gens = [self._elt(g) for g in data["strong_gens"]]
        transversals = []
        admit = _group_budget("A permutation group iterator")
        used = 0
        entry_bytes = 256 + 16 * self._n
        for point in data["base"]:
            reps = _orbit_representatives(
                point, gens, lambda x, g: g._im[x], lambda need: admit(used + need), entry_bytes)
            words = {point: self.one()}
            for x, step in reps.items():
                if step is not None:
                    previous, g = step
                    words[x] = words[previous] * g
            transversals.append(tuple(words.values()))
            used += len(words) * entry_bytes
            gens = [g for g in gens if g._im[point] == point]
        powers = product(*reversed(transversals))
        next(powers)  # the identity was yielded before building the chain
        for factors in powers:
            g = self.one()
            for factor in factors:
                g = g * factor
            yield g

    def conjugacy_classes(self):
        """The conjugacy classes under conjugation by this group."""
        gens = [(g.inverse(), g) for g in self.gens()]
        admit = _group_budget("Conjugacy classes of a permutation group")
        entry_bytes = 512 + 96 * self._n
        admit(int(self.order()) * entry_bytes)
        elements = self.list()
        remaining = set(elements)
        classes = []
        for g in elements:
            if g not in remaining:
                continue
            conjugates = _orbit_representatives(
                g, gens, lambda x, pair: pair[0] * x * pair[1], admit, entry_bytes)
            for h in conjugates:
                remaining.remove(h)
            classes.append(_PermutationConjugacyClass(self, tuple(conjugates)))
        return classes

    def conjugacy_classes_representatives(self):
        """One representative of each conjugacy class."""
        return [c.representative() for c in self.conjugacy_classes()]

    def cosets(self, subgroup, side="right"):
        """The right or left cosets of a subgroup."""
        if side not in ("right", "left"):
            raise ValueError("side should be 'right' or 'left', not %s" % side)
        if not subgroup.is_subgroup(self):
            raise ValueError("%s is not a subgroup of %s" % (subgroup, self))
        _group_budget("Cosets of a permutation group")(int(self.order()) * (512 + 96 * self._n))
        elements = sorted(self.list(), key=lambda g: g._im)
        members = sorted((self(h, check=False) for h in subgroup.list()), key=lambda h: h._im)
        remaining = set(elements)
        cosets = []
        for g in elements:
            if g not in remaining:
                continue
            # The first element is the least right representative in image
            # order. Its inverse represents the corresponding left coset.
            right = [h * g for h in members]
            remaining.difference_update(right)
            if side == "left":
                inverse = g.inverse()
                cosets.append([inverse * h for h in members])
            else:
                cosets.append(right)
        if side == "left":
            cosets.sort(key=lambda coset: coset[0]._im)
        return cosets

    def subgroups(self):
        """The subgroups of this finite permutation group."""
        admit = _group_budget("Subgroups of a permutation group")
        entry_bytes = 256 + 32 * self._n
        members = self.list()
        trivial = frozenset((self.identity()._im,))
        seen = {trivial: self._sub(())}
        pending = [trivial]
        used = len(members) * entry_bytes
        admit(used)
        for current in pending:
            base = seen[current]
            for g in members:
                if g._im in current:
                    continue
                # One-element extensions from each discovered subgroup
                # suffice, since every finite subgroup is finitely generated.
                subgroup = self._sub([*base._gens, g._im])
                order = int(subgroup.order())
                need = (order + len(subgroup._gens)) * entry_bytes
                admit(used + need)
                images = frozenset(h._im for h in subgroup.list())
                if images not in seen:
                    used += need
                    seen[images] = subgroup
                    pending.append(images)
        return sorted(seen.values(), key=lambda h: (h.order(), h._gens))

    def normal_subgroups(self):
        """The subgroups invariant under conjugation by this group."""
        return [h for h in reversed(self.subgroups()) if h.is_normal(self)]

    def intersection(self, other):
        """The subgroup of elements belonging to both groups."""
        smaller = self if self.order() <= other.order() else other
        larger = other if smaller is self else self
        # (an element collected: its image tuple and the generator made of
        # it, measured about 1.1 KB at degree 9)
        _group_budget("An intersection of permutation groups")(
            int(smaller.order()) * (512 + 128 * max(self._n, other._n)))
        domain = range(1, larger._n + 1)
        generators = []
        degree = 1
        for g in smaller:
            moved = next((i + 1 for i in range(smaller._n - 1, -1, -1) if g._im[i] != i), 0)
            if not moved or moved > larger._n:
                continue
            raw = PermutationGroupElement._make(g._im[:moved])
            if larger._contains_images(_images(raw, domain, None)):
                generators.append(raw)
                degree = max(degree, moved)
        return PermutationGroup(generators, domain=range(1, degree + 1))

    def centralizer(self, other):
        """The subgroup commuting with an element or with every element of a group."""
        if isinstance(other, PermutationGroup):
            gens = other._gens
        else:
            if not isinstance(other, PermutationGroupElement):
                other = self(other, check=False)
            gens = (other._im,)

        def commutes(g, h):
            # Outside an image tuple the permutation fixes every point.
            # Agreement on the support of g forces h to preserve that
            # support, so the products agree off the support as well.
            for i, j in enumerate(g):
                if i != j:
                    hi = h[i] if i < len(h) else i
                    hj = h[j] if j < len(h) else j
                    if hj != (g[hi] if hi < len(g) else hi):
                        return False
            return True

        _group_budget("A centralizer in a permutation group")(int(self.order()) * (512 + 128 * self._n))
        return self._sub(g._im for g in self if all(commutes(g._im, h) for h in gens))

    def center(self):
        """The subgroup commuting with every element of this group."""
        return self.centralizer(self)

    def normalizer(self, sub):
        """The subgroup whose elements preserve sub under conjugation."""
        gens = sub.gens()
        _group_budget("A normalizer in a permutation group")(int(self.order()) * (512 + 128 * self._n))
        return self._sub(g._im for g in self if all(g.inverse() * h * g in sub for h in gens))

    # --- orbits and blocks
    def orbits(self):
        """The orbits on the points.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(5,6)']).orbits()
            ((1, 2), (3, 4), (5, 6))
        """
        return tuple(tuple(self._label(x) for x in o) for o in self._cached("orbits", "orbits"))

    def orbit(self, point, action="OnPoints"):
        """The orbit of a point, tuple, or set.

        EXAMPLES::

            sage: PermutationGroup(['(1,2)(3,4)', '(2,3)']).orbit(1)
            (1, 2, 3, 4)
        """
        if action not in ("OnPoints", "OnTuples", "OnSets"):
            raise NotImplementedError("this action is not implemented (yet?)")
        hash(point)
        try:
            if action == "OnPoints":
                seed = self._index(point)
                if self._positions is None:
                    return tuple(self._label(x) for x in self._q("orbit", point=seed))
                reps = _orbit_representatives(seed, self._gens, lambda x, g: g[x],
                                              _group_budget("An orbit on labelled points"), 256)
                return tuple(self._label(x) for x in reps)
            seed = tuple(self._index(x) for x in point)
        except KeyError as error:
            raise ValueError("%s is not part of the domain" % error.args[0]) from None
        if action == "OnTuples":
            reps = _orbit_representatives(seed, self.gens(), lambda x, g: tuple(g._im[i] for i in x),
                                          _group_budget("An orbit on tuples"), 256 + 16 * len(seed))
            return tuple(tuple(self._label(i) for i in x) for x in reps)
        from _sage_combinat import Set
        points = frozenset(seed)
        if len(points) != len(seed):
            raise _GAPError("OnSets: <set> must be a set")
        reps = _orbit_representatives(points, self.gens(), self._act_on_set,
                                      _group_budget("An orbit on sets"), 256 + 64 * len(seed))
        return tuple(Set(self._label(i) for i in x) for x in reps)

    @staticmethod
    def _act_on_set(points, g):
        return frozenset(g._im[i] for i in points)

    def is_transitive(self, domain=None):
        """Whether the group is transitive.

        EXAMPLES::

            sage: DihedralGroup(5).is_transitive(), PermutationGroup(['(1,2)']).is_transitive()
            (True, True)
        """
        if domain is not None:
            try:
                dom = {self._index(x) for x in domain}
            except (KeyError, TypeError):
                return False
            return not dom or set(self._q("orbit", point=min(dom))) == dom
        return self._cached("is_transitive", "is_transitive")

    def is_primitive(self, domain=None):
        """Whether the group is primitive (no nontrivial blocks).

        EXAMPLES::

            sage: SymmetricGroup(4).is_primitive(), DihedralGroup(4).is_primitive()
            (True, False)
        """
        if domain is not None:
            try:
                dom = sorted({self._index(x) for x in domain})
            except (KeyError, TypeError):
                return False
            if not dom:
                return True
            if len(dom) != self._n:
                if set(self._q("orbit", point=dom[0])) != set(dom):
                    return False
                pos = {x: i for i, x in enumerate(dom)}
                gens = [PermutationGroupElement._make([pos[g[x]] for x in dom]) for g in self._gens]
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
        if not self._n:
            return []
        if not self.is_transitive():
            return []
        bs = self._q("blocks", point=0)
        if representatives:
            return [[self._label(x) for x in b] for b in bs]
        return [[[self._label(x) for x in c] for c in self._q("block_system", block=b)] for b in bs]

    def minimal_block(self, points):
        """the smallest block containing the given points (Sagebrush)

        EXAMPLES::

            sage: DihedralGroup(6).minimal_block([1, 4])  # sagebrush only
            [1, 4]
        """
        return [self._label(x) for x in self._q("min_block", block=[self._index(p) for p in points])]

    # --- subgroups
    def stabilizer(self, point, action="OnPoints"):
        """The stabilizer of a point or a set.

        EXAMPLES::

            sage: SymmetricGroup(4).stabilizer(1).order()
            6
        """
        if action not in ("OnPoints", "OnSets"):
            raise ValueError("'action' must be equal to 'OnPoints' or to 'OnSets'")
        try:
            if action == "OnPoints":
                r = self._q("stabilizer", point=self._index(point))
                H = self._sub(r["gens"])
                H._cache["order"] = r["order"]
                return H
            points = tuple(self._index(x) for x in point)
        except KeyError as error:
            raise ValueError("%s does not belong to the domain" % error.args[0]) from None
        seed = frozenset(points)
        if len(seed) != len(points):
            raise ValueError("the set to stabilize contains repeated points")
        gens = self.gens()
        admit = _group_budget("A setwise stabilizer")
        entry_bytes = 256 + 64 * len(seed) + 32 * self._n
        reps = _orbit_representatives(seed, gens, self._act_on_set, admit, entry_bytes)
        words = {seed: self.one()}
        for x, step in reps.items():
            if step is not None:
                previous, g = step
                words[x] = words[previous] * g
        inverses = {x: g.inverse() for x, g in words.items()}
        # Schreier's lemma: t_x g t_{x^g}^{-1} generates the stabilizer.
        schreier = set()
        for x, t in words.items():
            for g in gens:
                h = t * g * inverses[self._act_on_set(x, g)]
                if not h.is_one() and h._im not in schreier:
                    admit((len(reps) + len(schreier) + 1) * entry_bytes)
                    schreier.add(h._im)
        H = self._sub(schreier)
        H._cache["order"] = str(int(self.order()) // len(reps))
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
    n = int(n)
    r = _call("perm_group_named", name=name, n=n)
    G = object.__new__(cls)
    degree = r["n"]
    gens = r["gens"]
    if name == "symmetric":
        gens = list(reversed(gens)) if n > 2 else gens[:1]
    elif name == "alternating":
        if n <= 3:
            gens = gens[:1] or [range(n)]
        elif n > 4:
            long = gens[1] if n % 2 else list(range(1, n - 1)) + [0, n - 1]
            gens = [long, list(range(n - 3)) + [n - 2, n - 1, n - 3]]
    elif name == "cyclic":
        gens = gens or [range(n)]
    elif name == "dihedral":
        if n == 2:
            gens = gens[::-1]
        elif n >= 3:
            gens = [gens[0], range(n - 1, -1, -1)]
    PermutationGroup.__init__(G, [PermutationGroupElement._make(g) for g in gens],
                              domain=range(1, degree + 1), canonicalize=False)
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
        return _named("symmetric", n, cls, "Symmetric group of order %d! as a permutation group" % int(n))

    def __init__(self, n):
        pass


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
        (Cyclic group of order 6 as a permutation group, ((1,2,3,4,5,6),))
    """
    def __new__(cls, n):
        if int(n) < 1:
            raise ValueError("n (=%s) must be >= 1" % n)
        return _named("cyclic", n, cls, "Cyclic group of order %d as a permutation group" % int(n))

    def __init__(self, n):
        pass


class DihedralGroup(_Named):
    """The dihedral group of order 2n acting on the n vertices of a polygon.

    EXAMPLES::

        sage: D = DihedralGroup(5); D
        Dihedral group of order 10 as a permutation group
        sage: D.order(), D.gens()
        (10, ((1,2,3,4,5), (1,5)(2,4)))
    """
    def __new__(cls, n):
        if int(n) < 1:
            raise ValueError("n must be positive")
        return _named("dihedral", n, cls, "Dihedral group of order %d as a permutation group" % (2 * int(n)))

    def __init__(self, n):
        pass


# Public permutation generators recorded from Sage 10.10 for the catalog
# entries that are absent from the engine's named-group dispatch.
_MATHIEU_GENERATORS = {
    9: ("(1,4,9,8)(2,5,3,6)", "(1,6,5,2)(3,7,9,8)"),
    10: ("(1,9,6,7,5)(2,10,3,8,4)", "(1,10,7,8)(2,9,4,6)"),
    21: ("(1,4,5,9,3)(2,8,10,7,6)(12,15,16,20,14)(13,19,21,18,17)",
         "(1,21,5,12,20)(2,16,3,4,17)(6,18,7,19,15)(8,13,9,14,11)"),
}


class MathieuGroup(_Named):
    """The Mathieu group M9, M10, M11, M12, M21, M22, M23 or M24.

    EXAMPLES::

        sage: MathieuGroup(11)
        Mathieu group of degree 11 and order 7920 as a permutation group
        sage: [MathieuGroup(n).order() for n in [11, 12, 22, 23, 24]]
        [7920, 95040, 443520, 10200960, 244823040]
    """
    def __new__(cls, n):
        n = int(n)
        if n in _MATHIEU_GENERATORS:
            G = object.__new__(cls)
            PermutationGroup.__init__(G, _MATHIEU_GENERATORS[n], domain=range(1, n + 1), canonicalize=False)
        else:
            G = _named("mathieu", n, cls, "")
        G._text = "Mathieu group of degree %d and order %d as a permutation group" % (int(n), int(G.order()))
        G._simple = int(n) in (11, 12, 21, 22, 23, 24)
        return G

    def __init__(self, n):
        pass


def _projective_group(n, q, general):
    """The action of elementary matrices on lines in GF(q)^n."""
    from itertools import product
    from _sage_ff import GF

    if n < 2:
        raise NotImplementedError("projective groups of dimension less than two")
    admit = _group_budget("A projective linear group presentation")
    entry_bytes = 384 + 128 * n + 64 * q.bit_length()
    degree = 0
    for _ in range(n):
        degree = 1 + degree * q
        admit(degree * entry_bytes)
    field = GF(q)
    basis = [field.gen() ** i for i in range(int(field.degree()))]
    zero, one = field(0), field(1)
    values = tuple(field)
    points = [(zero,) * i + (one,) + tail
              for i in range(n) for tail in product(values, repeat=n - i - 1)]
    indices = {p: i for i, p in enumerate(points)}

    def image(p):
        first = next(x for x in p if x)
        return indices[tuple(x / first for x in p)]

    # An elementary transvection for each field-basis coefficient, along
    # with a determinant-one cyclic shift. Conjugation moves a transvection
    # around the cycle and commutators give the other elementary positions.
    gens = [[image((p[0] + a * p[1],) + p[1:]) for p in points] for a in basis]
    sign = one if n % 2 else -one
    gens.append([image(p[1:] + (sign * p[0],)) for p in points])
    if general:
        a = field.multiplicative_generator()
        gens.append([image((a * p[0],) + p[1:]) for p in points])
    G = object.__new__(_Named)
    PermutationGroup.__init__(G, [PermutationGroupElement._make(g) for g in gens],
                              domain=range(1, degree + 1), canonicalize=False)
    return G


def _projective(n, q, general):
    from _sage_ff import _is_prime_power
    n, q = operator.index(n), operator.index(q)
    power = _is_prime_power(q)
    if power is None:
        raise ValueError("q must be a prime power")
    kind = "general" if general else "special"
    text = "The projective %s linear group of degree %d over Finite Field of size %d" % (kind, n, q)
    if n == 2 and power[1] == 1:
        G = _named("pgl2" if general else "psl2", q, _Named, text)
    else:
        G = _projective_group(n, q, general)
        G._text = text
    if not general and (n, q) not in ((2, 2), (2, 3)):
        G._simple = True
    return G


def PSL(n, q):
    """PSL(n, q) acting on the points of the projective space.

    EXAMPLES::

        sage: PSL(2, 7).order(), PSL(2, 11).is_simple()
        (168, True)
    """
    return _projective(n, q, general=False)


def PGL(n, q):
    """PGL(n, q) acting on the points of the projective space.

    EXAMPLES::

        sage: PGL(2, 5).order()
        120
    """
    return _projective(n, q, general=True)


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

        sage: KleinFourGroup(), KleinFourGroup().list()
        (The Klein 4 group of order 4, as a permutation group, [(), (3,4), (1,2), (1,2)(3,4)])
    """
    G = PermutationGroup([(3, 4), (1, 2)], canonicalize=False)
    G.__class__ = _Named
    G._text = "The Klein 4 group of order 4, as a permutation group"
    return G


class TransitiveGroup(_Named):
    """The transitive group nTk: number k of degree n in the standard
    numbering (degrees up to 13, and 17, 19, 23).  Sagebrush computed these groups itself
    (engine/group); the numbering and the names were matched against GAP's
    transitive groups library.

    EXAMPLES::

        sage: G = TransitiveGroup(5, 3); G
        Transitive group number 3 of degree 5
        sage: G.order(), G.gens()
        (20, ((1,3,4,5,2), (1,2)(3,5), (1,4,3,2)))
        sage: TransitiveGroup(23, 5).order()
        10200960
    """

    def __new__(cls, n, k):
        n, k = int(n), int(k)
        if n == 0:
            if k != 1:
                raise ValueError("index n must be in {1,..,1}")
            r = {"gens": [[]], "name": "1", "order": "1"}
        else:
            r = _call("transitive_group", n=n, k=k)
        # The catalog identifies abstract permutation groups up to conjugacy.
        # Sage's representative of 4T1 acts by this specific four-cycle.
        gens = [(1, 2, 3, 4)] if (n, k) == (4, 1) else [
            PermutationGroupElement._make(g) for g in r["gens"]]
        G = object.__new__(cls)
        PermutationGroup.__init__(G, gens, domain=range(1, n + 1), canonicalize=False)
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
        self._count = 1 if self._n == 0 else _call("transitive_group", n=self._n)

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


class _MatrixGroup:
    def __init__(self, n, base, generators, known_order=None):
        self._n = n
        self._base = base
        self._gens = generators
        self._order = known_order

    def degree(self):
        return _Int(self._n)

    def base_ring(self):
        return self._base

    def one(self):
        from _sage_matrix import identity_matrix
        return identity_matrix(self._base, self._n)

    identity = one

    def gens(self):
        if self._gens is None:
            raise NotImplementedError("the general linear group over the rationals is not finitely generated")
        if callable(self._gens):
            self._gens = self._gens()
        return self._gens

    def gen(self, i=0):
        return self.gens()[i]

    def ngens(self):
        return _Int(len(self.gens()))

    def order(self):
        """The exact number of elements, or +Infinity."""
        if self._order is None:
            self._order = self._generated_order()
        return self._order

    cardinality = order

    def is_finite(self):
        from _sage_expr import Infinity
        return self.order() is not Infinity

    def _generated_order(self):
        from _sage_expr import Infinity
        from _sage_poly import QQ, ZZ
        gens = self.gens()
        if self._base is ZZ or self._base is QQ:
            prime = 3 if self._base is ZZ else _good_reduction_prime(gens)

            def residue(entries):
                return tuple(_rational_residue(x, prime) for x in entries)
        else:
            def residue(entries):
                return entries

        one = self.one()
        key = tuple(one.list())
        pending = [one]
        seen = {residue(key): key}
        admit = _group_budget("The closure of a matrix group")
        for g in pending:
            for h in gens:
                gh = g * h
                key = tuple(gh.list())
                reduced = residue(key)
                if reduced in seen:
                    if seen[reduced] != key:
                        # Two different matrices with the same reduction give a
                        # nonidentity element in the torsion-free kernel.
                        return Infinity
                else:
                    admit((len(seen) + 1) * (512 + 128 * len(key)))
                    seen[reduced] = key
                    pending.append(gh)
        return _Int(len(seen))


def _rational_parts(x):
    if isinstance(x, int):
        return int(x), 1
    return int(x.numerator()), int(x.denominator())


def _rational_residue(x, prime):
    numerator, denominator = _rational_parts(x)
    return numerator * pow(denominator, -1, prime) % prime


def _good_reduction_prime(gens):
    from itertools import count
    from _sage_ff import _is_prime
    # Make both each generator and its inverse integral at an odd prime.
    forbidden = []
    for g in gens:
        forbidden.extend(_rational_parts(x)[1] for x in g.list())
        numerator, denominator = _rational_parts(g.det())
        forbidden.extend((numerator, denominator))
    for p in count(3, 2):
        if all(x % p for x in forbidden) and _is_prime(p):
            return p


def MatrixGroup(*gens):
    """The group generated by invertible matrices over a finite field, ZZ or QQ."""
    from _sage_ffmat import _vector_pushout
    from _sage_matrix import matrix
    from _sage_poly import QQ, ZZ
    if len(gens) == 1 and isinstance(gens[0], (list, tuple)):
        gens = tuple(gens[0])
    if not gens:
        raise ValueError("need at least one generator")
    n = int(gens[0].nrows())
    if n == 0:
        raise ValueError("need at least one generator")
    base = ZZ
    for g in gens:
        if g.nrows() != n or g.ncols() != n:
            raise ValueError("the matrices must have a common square matrix space")
        ring = g.base_ring()
        if ring is not ZZ and ring is not QQ and not (ring.is_field() and getattr(ring, "is_finite", lambda: False)()):
            raise NotImplementedError("matrix groups over this base ring")
        base = _vector_pushout(base, ring)
        if base is None:
            raise TypeError("all generators must be matrices over a common ring")
    copied = []
    for g in gens:
        h = matrix(base, n, n, g.list()) if g.base_ring() == base else g.change_ring(base)
        determinant = h.det()
        if not determinant or base is ZZ and abs(determinant) != 1:
            raise ValueError("each generator must be an invertible matrix")
        h.set_immutable()
        copied.append(h)
    return _MatrixGroup(n, base, tuple(copied))


def GL(n, R):
    """The general linear group over a finite field, ZZ or QQ."""
    from math import prod
    from _sage_expr import Infinity
    from _sage_ff import GF
    from _sage_matrix import identity_matrix
    from _sage_poly import QQ, ZZ
    n = operator.index(n)
    if n < 1:
        raise ValueError("the degree must be at least 1")
    base = GF(R, "a") if isinstance(R, int) else R
    if base is QQ:
        return _MatrixGroup(n, base, None, Infinity)
    if base is ZZ:
        order = _Int(2) if n == 1 else Infinity
    elif base.is_field() and getattr(base, "is_finite", lambda: False)():
        q = int(base.cardinality())
        _group_budget("The order of a general linear group")(64 + n * n * q.bit_length())
        qn = q ** n
        order = _Int(prod(qn - q ** i for i in range(n)))
    else:
        raise NotImplementedError("general linear groups over this base ring")

    def generators():
        # Scaling a coordinate, a transvection, and a cyclic shift generate
        # GL by elementary elimination (over ZZ, by Euclidean elimination).
        from _sage_matrix import matrix
        a = -1 if base is ZZ else base.multiplicative_generator()
        scale = identity_matrix(base, n)
        scale[0, 0] = a
        gens = [scale]
        if n > 1:
            elementary = identity_matrix(base, n)
            elementary[0, 1] = 1
            shift = matrix(base, [[int(j == (i + 1) % n) for j in range(n)] for i in range(n)])
            gens.extend((elementary, shift))
        for g in gens:
            g.set_immutable()
        return tuple(gens)

    return _MatrixGroup(n, base, generators, order)
