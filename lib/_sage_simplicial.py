"""Simplicial complexes as Sage has them: Simplex, SimplicialComplex and the catalogue simplicial_complexes, on sagebrush.simplicial.

Written from Sage's reference manual (Finite simplicial complexes; Examples of simplicial complexes; Generic cell complexes; Homology
groups).  On purpose different: a simplex with a vertex twice is refused where a complex is made of it, the link and the star of what is
no face are refused, and renamed vertices that would fall together are refused.

EXAMPLES::

    sage: K = SimplicialComplex([[1,2], [2,3], [1,3], [3,4,5]]); K
    Simplicial complex with vertex set (1, 2, 3, 4, 5) and facets {(1, 2), (1, 3), (2, 3), (3, 4, 5)}
    sage: K.homology()
    {0: 0, 1: Z, 2: 0}
    sage: K.f_vector(), K.euler_characteristic()
    ([1, 5, 6, 1], 0)
"""

import operator as _operator
from itertools import combinations as _combinations

from _sage_additive_groups import AdditiveAbelianGroup


def _sa():
    import sage_all
    return sage_all


def _engine():
    from sagebrush import simplicial
    return simplicial


def _in_order(vertices):
    return _engine()._in_order(vertices)


def _integers(counts):
    return [_sa().Integer(n) for n in counts]


class Simplex:
    """A simplex: the tuple of its vertices; Simplex(n) has the vertices 0, 1, ..., n.

    EXAMPLES::

        sage: Simplex(2), Simplex(['x', 'y'])
        ((0, 1, 2), ('x', 'y'))
        sage: Simplex([5, 2, 7]).faces()
        [(2, 7), (5, 7), (5, 2)]
    """

    def __init__(self, X):
        if isinstance(X, Simplex):
            self._tuple = X._tuple
        elif hasattr(X, "__index__"):
            n = _operator.index(X)
            if n < -1:
                raise ValueError("the n-simplex is only defined if n > -2")
            self._tuple = tuple(_integers(range(n + 1)))
        else:
            self._tuple = tuple(X)
        self._set = frozenset(self._tuple)

    def tuple(self):
        """The tuple of the vertices.

        EXAMPLES::

            sage: Simplex([4, 6]).tuple()
            (4, 6)
        """
        return self._tuple

    def set(self):
        """The set of the vertices.

        EXAMPLES::

            sage: Simplex([4, 6]).set() == frozenset([6, 4])
            True
        """
        return self._set

    def __repr__(self):
        return repr(self._tuple)

    def __iter__(self):
        return iter(self._tuple)

    def __len__(self):
        return len(self._tuple)

    def __getitem__(self, i):
        return self._tuple[i]

    def __contains__(self, v):
        return v in self._set

    def __hash__(self):
        return hash(self._set)

    def __eq__(self, other):
        return self._set == other._set if isinstance(other, Simplex) else NotImplemented

    def __lt__(self, other):
        if not isinstance(other, Simplex):
            return NotImplemented
        try:
            return self._tuple < other._tuple
        except TypeError:
            return _key(self._tuple) < _key(other._tuple)

    def __le__(self, other):
        return self == other or self < other if isinstance(other, Simplex) else NotImplemented

    def __gt__(self, other):
        return other < self if isinstance(other, Simplex) else NotImplemented

    def __ge__(self, other):
        return other <= self if isinstance(other, Simplex) else NotImplemented

    def is_face(self, other):
        """Whether every vertex of this simplex is one of the other's.

        EXAMPLES::

            sage: Simplex([1, 4]).is_face(Simplex(4)), Simplex([1, 5]).is_face(Simplex(4))
            (True, False)
        """
        return self._set <= frozenset(other)

    def dimension(self):
        """One less than the number of vertices.

        EXAMPLES::

            sage: Simplex(['a', 'b', 'c']).dimension()
            2
        """
        return _sa().Integer(len(self._tuple) - 1)

    def is_empty(self):
        """Whether there are no vertices.

        EXAMPLES::

            sage: Simplex([]).is_empty(), Simplex(0).is_empty()
            (True, False)
        """
        return not self._tuple

    def face(self, n):
        """The simplex without its n-th vertex.

        EXAMPLES::

            sage: Simplex(['a', 'b', 'c']).face(1)
            ('a', 'c')
        """
        n = _operator.index(n)
        if not 0 <= n < len(self._tuple):
            raise IndexError("simplex does not have an nth face for n=%s" % n)
        return Simplex(self._tuple[:n] + self._tuple[n + 1:])

    def faces(self):
        """The faces with one vertex less.

        EXAMPLES::

            sage: Simplex(2).faces()
            [(1, 2), (0, 2), (0, 1)]
        """
        return [self.face(i) for i in range(len(self._tuple))]

    def join(self, right, rename_vertices=True):
        """The simplex with the vertices of both.

        EXAMPLES::

            sage: Simplex(1).join(Simplex(0))
            ('L0', 'L1', 'R0')
        """
        if rename_vertices:
            return Simplex(["L" + str(v) for v in self] + ["R" + str(w) for w in right])
        return Simplex(self._tuple + tuple(right))

    def product(self, other, rename_vertices=True):
        """The simplices of highest dimension in the product with another simplex.

        EXAMPLES::

            sage: Simplex(['a', 'b']).product(Simplex([5]))
            [('LaR5', 'LbR5')]
            sage: Simplex(1).product(Simplex(['x', 'y']), rename_vertices=False)
            [((0, 'x'), (0, 'y'), (1, 'y')), ((0, 'x'), (1, 'x'), (1, 'y'))]
        """
        name = (lambda p: "L%sR%s" % p) if rename_vertices else (lambda p: p)
        return [Simplex([name(p) for p in path]) for path in lattice_paths(self._tuple, tuple(other))]

    def alexander_whitney(self, dim):
        """[(1, left, right)]: the simplex on the vertices up to the one numbered dim, and that on the vertices from it on.

        EXAMPLES::

            sage: Simplex(['a', 'b', 'c']).alexander_whitney(1)
            [(1, ('a', 'b'), ('b', 'c'))]
        """
        dim = _operator.index(dim)
        return [(_sa().Integer(1), Simplex(self._tuple[:dim + 1]), Simplex(self._tuple[dim:]))]


def _key(t):
    return [(type(v).__name__, repr(v)) for v in t]


def lattice_paths(t1, t2, length=None):
    """The paths from (first, first) to (last, last) that go one step on in t1 or in t2 each time; with a length: the paths of so many
    points, where a step may also go on in both.

    EXAMPLES::

        sage: from sage.topology.simplicial_complex import lattice_paths
        sage: lattice_paths([4, 5], ['x', 'y'])
        [[(4, 'x'), (4, 'y'), (5, 'y')], [(4, 'x'), (5, 'x'), (5, 'y')]]
        sage: lattice_paths([4, 5], ['x', 'y'], length=2)
        [[(4, 'x'), (5, 'y')]]
    """
    t1, t2 = tuple(t1), tuple(t2)
    if not t1 or not t2:
        return []
    ends = {(0, 0): [[(t1[0], t2[0])]]}
    for i in range(len(t1)):
        for j in range(len(t2)):
            if i or j:
                before = [(i - 1, j), (i, j - 1)] + ([(i - 1, j - 1)] if length is not None else [])
                ends[i, j] = [path + [(t1[i], t2[j])] for b in before if b in ends for path in ends[b]]
    paths = ends[len(t1) - 1, len(t2) - 1]
    return paths if length is None else [p for p in paths if len(p) == length]


class HomologyGroup_class(AdditiveAbelianGroup):
    """An abelian group that is written as Z^2 x C6.

    EXAMPLES::

        sage: from sage.homology.homology_group import HomologyGroup
        sage: HomologyGroup(3, ZZ, [0, 2, 6]), HomologyGroup(0, ZZ)
        (Z x C2 x C6, 0)
        sage: HomologyGroup(2, GF(5))
        Vector space of dimension 2 over Finite Field of size 5
    """

    def __repr__(self):
        factors = []
        for m in dict.fromkeys(sorted(self._orders, key=lambda m: m != 0)):
            name, k = "C%d" % m if m else "Z", self._orders.count(m)
            factors += [name] * k if k <= _WRITTEN else ["%s^%d" % (name, k)]
        return " x ".join(factors) or "0"


# (Z x Z x Z x Z, but Z^5; the same for each C_m)
_WRITTEN = 4


def HomologyGroup(n, base_ring, invfac=None):
    """The group on n generators with these orders (0: Z), or the vector space of dimension n.

    EXAMPLES::

        sage: from sage.homology.homology_group import HomologyGroup
        sage: HomologyGroup(2, ZZ, [3, 9]).order()
        27
    """
    n = _operator.index(n)
    if base_ring.is_field():
        return _sa().VectorSpace(base_ring, n)
    orders = [_operator.index(m) for m in invfac or []]
    if len(orders) > n:
        raise ValueError("invfac (={}) must have length n (={})".format(list(invfac), n))
    # (the free part first, as it is written)
    return HomologyGroup_class([0] * (n - len(orders)) + sorted(orders, key=lambda m: m != 0))


def _outermost(simplices):
    """Those of the sets that lie in no other one."""
    out = []
    holders = {}
    for s in sorted(set(simplices), key=len, reverse=True):
        # (one that holds s is among the holders of each of its vertices)
        few = min((holders.get(v, ()) for v in s), key=len) if s else out
        if not (few if not s else any(s <= out[i] for i in few)):
            for v in s:
                holders.setdefault(v, []).append(len(out))
            out.append(s)
    return out


class SimplicialComplex:
    """The simplicial complex with these facets, each a list of vertices; its faces are all their subsets.

    EXAMPLES::

        sage: SimplicialComplex([['a','b'], ['b','c'], ['a']])
        Simplicial complex with vertex set ('a', 'b', 'c') and facets {('a', 'b'), ('b', 'c')}
        sage: SimplicialComplex([2])
        Simplicial complex with vertex set (0, 1, 2) and facets {(0, 1, 2)}
        sage: SimplicialComplex(from_characteristic_function=(lambda S: prod(S) < 12, [2..5]))
        Simplicial complex with vertex set (2, 3, 4, 5) and facets {(2, 3), (2, 4), (2, 5)}
        sage: SimplicialComplex([[1, 1, 2]])
        Traceback (most recent call last):
        ...
        ValueError: the simplex (1, 1, 2) has a vertex twice
    """

    _name = None

    def __init__(self, maximal_faces=None, from_characteristic_function=None, maximality_check=True, sort_facets=None,
                 name_check=False, immutable=False, category=None):
        order = None
        if from_characteristic_function is not None:
            if maximal_faces is not None:
                raise ValueError("give the maximal faces or a characteristic function, not both")
            maximal_faces = _hereditary(*from_characteristic_function)
        if maximal_faces is None:
            maximal_faces = []
        if isinstance(maximal_faces, SimplicialComplex):
            maximal_faces, order = maximal_faces._facets, maximal_faces._vertices
        elif not isinstance(maximal_faces, (list, tuple, set, frozenset)) and hasattr(maximal_faces, "_simplicial_"):
            maximal_faces = maximal_faces._simplicial_()._facets
        faces = list(maximal_faces)
        if len(faces) == 1 and hasattr(faces[0], "__index__"):
            if faces[0] < 0:
                raise ValueError("the n-simplex is only defined if n > -1")
            faces = [Simplex(faces[0])]
        sets = []
        for f in faces:
            f = tuple(f)
            sets.append(frozenset(f))
            if len(sets[-1]) != len(f):
                raise ValueError("the simplex %s has a vertex twice" % (f,))
        if sort_facets is not None:
            vertices = {v for s in sets for v in s}
            if set(sort_facets) != vertices:
                raise ValueError("the set of keys of sort_facets must equal the set of vertices")
            order = sorted(vertices, key=sort_facets.__getitem__)
        self._mutable = True
        self._set_facets(_outermost(sets) if maximality_check else list(dict.fromkeys(sets)), order)
        if name_check:
            self._ring_names()
        self._mutable = not immutable

    def _set_facets(self, sets, order=None):
        """The facets are these sets; order: the vertices, or more than those, in their order."""
        used = {v for s in sets for v in s}
        self._vertices = tuple(_in_order(used) if order is None else [v for v in order if v in used])
        self._number = place = {v: i for i, v in enumerate(self._vertices)}
        facets = sorted((sorted(map(place.__getitem__, s)) for s in sets), key=lambda f: (len(f), f))
        # (no facets: the empty face alone, as in Sage)
        self._facets = [Simplex([self._vertices[i] for i in f]) for f in facets] or [Simplex([])]
        self._cache = {}

    def _made(self, sets, immutable=False, order=None, name=None):
        out = SimplicialComplex.__new__(SimplicialComplex)
        out._set_facets(sets, order)
        out._mutable = not immutable
        out._name = name
        return out

    def _known(self, what, find):
        if what not in self._cache:
            self._cache[what] = find()
        return self._cache[what]

    def _numbered(self):
        return self._known("numbered", lambda: _engine()._Numbered(self._facets, self._vertices))

    def __repr__(self):
        if self._name:
            return self._name
        vertices, facets = repr(self._vertices), "{%s}" % ", ".join(map(repr, self._facets))
        n, m = len(self._vertices), len(self._facets)
        first = "vertex set " + vertices if len(vertices) <= _VERTICES else "%d vertices" % n
        second = "facets " + facets if len(facets) <= _FACETS else "%d facets" % m
        return "Simplicial complex with %s and %s" % (first, second)

    def __eq__(self, other):
        return set(self._facets) == set(other._facets) if isinstance(other, SimplicialComplex) else NotImplemented

    def __hash__(self):
        if self._mutable:
            raise ValueError("this simplicial complex must be immutable; call set_immutable()")
        return hash(frozenset(self._facets))

    def __copy__(self):
        return self._made([f._set for f in self._facets], order=self._vertices, name=self._name)

    def __contains__(self, simplex):
        return self._is_face(simplex)

    def _is_face(self, simplex):
        s = frozenset(simplex)
        return any(s <= f._set for f in self._facets)

    def _face(self, simplex, said="this simplex is not in this simplicial complex"):
        s = Simplex(simplex)
        if len(s._set) != len(s) or not self._is_face(s):
            raise ValueError(said)
        return s

    def set_immutable(self):
        """From now on this complex can't be changed, and has a hash.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2]]); K.set_immutable(); K.is_immutable()
            True
        """
        self._mutable = False

    def is_mutable(self):
        """Whether this complex can be changed.

        EXAMPLES::

            sage: SimplicialComplex([[1,2]]).is_mutable()
            True
        """
        return self._mutable

    def is_immutable(self):
        """Whether this complex can't be changed.

        EXAMPLES::

            sage: SimplicialComplex([[1,2]], immutable=True).is_immutable()
            True
        """
        return not self._mutable

    def vertices(self):
        """The vertices, in order.

        EXAMPLES::

            sage: SimplicialComplex([[7, 3], [5]]).vertices()
            (3, 5, 7)
        """
        return self._vertices

    def maximal_faces(self):
        """The set of the facets: the faces that lie in no other one.

        EXAMPLES::

            sage: SimplicialComplex([[7, 3], [5], [3]]).facets()
            {(5,), (3, 7)}
        """
        return _Faces(self._facets)

    facets = maximal_faces

    def dimension(self):
        """The largest dimension of a face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [4,5]]).dimension(), SimplicialComplex().dimension()
            (2, -1)
        """
        return _sa().Integer(max(map(len, self._facets)) - 1)

    def is_pure(self):
        """Whether all facets have the same dimension.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [4,5]]).is_pure()
            False
        """
        return len({len(f) for f in self._facets}) == 1

    def _list(self, d):
        """The faces of dimension d, in order."""
        d = _operator.index(d)
        def find():
            k = self._numbered()
            return [Simplex(s) for s in k.simplices(*k.call("faces", [_engine()._dimension(d)]))]
        return self._known(("faces", d), find)

    def _outside(self, d, subcomplex):
        return [f for f in self._list(d) if subcomplex is None or not subcomplex._is_face(f)]

    def faces(self, subcomplex=None):
        """{dimension: the set of the faces}, without those in the subcomplex.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2], [5]]); K.faces()
            {-1: {()}, 0: {(1,), (2,), (5,)}, 1: {(1, 2)}}
            sage: K.faces(subcomplex=SimplicialComplex([[1]]))
            {-1: set(), 0: {(2,), (5,)}, 1: {(1, 2)}}
        """
        return {_sa().Integer(d): _Faces(self._outside(d, subcomplex)) for d in range(-1, self.dimension() + 1)}

    cells = faces

    def n_cells(self, n, subcomplex=None):
        """The list of the faces of dimension n, without those in the subcomplex.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,4]]).n_faces(1)
            [(1, 2), (1, 4), (2, 4)]
        """
        return self._outside(n, subcomplex)

    n_faces = _n_cells_sorted = n_cells

    def face_iterator(self, increasing=True):
        """The faces one after the other, beginning with the empty one or with those of highest dimension.

        EXAMPLES::

            sage: list(SimplicialComplex([[1,2]]).face_iterator())
            [(), (1,), (2,), (1, 2)]
        """
        dims = range(-1, self.dimension() + 1)
        return (f for d in (dims if increasing else reversed(dims)) for f in self._list(d))

    def f_vector(self):
        """The numbers of faces of dimension -1, 0, 1, ...

        EXAMPLES::

            sage: SimplicialComplex([[1,2,4], [4,5]]).f_vector()
            [1, 4, 4, 1]
        """
        return self._known("f", lambda: _integers(int(n) for n in self._numbered().call("counts")[0].tolist()))[:]

    def euler_characteristic(self):
        """The number of vertices minus that of edges plus that of triangles, and so on.

        EXAMPLES::

            sage: simplicial_complexes.Torus().euler_characteristic()
            0
        """
        return _sa().Integer(sum((-1) ** i * n for i, n in enumerate(self.f_vector()[1:])))

    def h_vector(self):
        """The h-vector: sum h_i x^(d+1-i) = sum f_(i-1) (x-1)^(d+1-i).

        EXAMPLES::

            sage: simplicial_complexes.Torus().h_vector()
            [1, 4, 10, -1]
        """
        from math import comb
        f = self.f_vector()
        return _integers(sum((-1) ** (j - i) * comb(len(f) - 1 - i, j - i) * int(f[i]) for i in range(j + 1)) for j in range(len(f)))

    def g_vector(self):
        """The first half of the differences of the h-vector.

        EXAMPLES::

            sage: simplicial_complexes.Sphere(4).suspension().g_vector()
            [1, 0, 0, 0]
        """
        h = self.h_vector()
        return [h[0]] + [h[i] - h[i - 1] for i in range(1, (len(h) - 1) // 2 + 1)]

    def f_triangle(self):
        """The rows f_(i,j), j = 0, ..., i: how many faces of j vertices have i vertices in the largest face around them.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).f_triangle()
            [[0], [0, 0], [0, 1, 1], [1, 3, 3, 1]]
        """
        top = int(self.dimension()) + 1
        rows = [[0] * (i + 1) for i in range(top + 1)]
        for s in self.face_iterator():
            rows[max(len(f) for f in self._facets if s._set <= f._set)][len(s)] += 1
        return [_integers(row) for row in rows]

    def h_triangle(self):
        """The rows h_(i,j) = sum (-1)^(j-k) binomial(i-k, j-k) f_(i,k), k from 0 to j.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).h_triangle()
            [[0], [0, 0], [0, 1, 0], [1, 0, 0, 0]]
        """
        from math import comb
        return [_integers(sum((-1) ** (j - k) * comb(i - k, j - k) * int(row[k]) for k in range(j + 1)) for j in range(i + 1))
                for i, row in enumerate(self.f_triangle())]

    # Homology

    def _groups(self, p):
        """{degree: (rank, torsion)} of the reduced homology with coefficients in Z (p = 0) or Z/p."""
        def find():
            engine = _engine()
            return dict(enumerate(engine.homology(self._facets, p, reduced=True), -1))
        return self._known(("homology", p), find)

    def _relative(self, subcomplex):
        """The complex whose reduced homology is that of the pair: with a cone over the subcomplex."""
        if not all(self._is_face(f) for f in subcomplex._facets):
            raise ValueError("the subcomplex is not a subcomplex")
        if not subcomplex._vertices:
            return None
        top = object()  # (a vertex like no other)
        return self._made([f._set for f in self._facets] + [f._set | {top} for f in subcomplex._facets], order=self._vertices + (top,))

    def _homology(self, base_ring, subcomplex, cohomology, reduced):
        """{degree: (rank, torsion)} from -1 on, over Z or as dimensions."""
        integers = base_ring is _sa().ZZ
        if not integers and not base_ring.is_field():
            raise NotImplementedError("homology is computed over the integers or a field, not over %s" % base_ring)
        p = 0 if integers else int(base_ring.characteristic())
        pair = None if subcomplex is None else self._relative(subcomplex)
        groups = (self if pair is None else pair)._groups(p)
        out = {}
        for d in range(-1, int(self.dimension()) + 1):
            rank, torsion = groups.get(d, (0, []))
            if cohomology:
                torsion = groups.get(d - 1, (0, []))[1]
            out[d] = (rank, torsion if integers else [])
        if pair is None and not reduced:
            out[-1] = (0, [])
            if 0 in out:
                out[0] = (out[0][0] + 1, out[0][1])
        return out

    def _degrees(self, groups, dim, made):
        whole = _sa().Integer
        if dim is None:
            return {whole(d): made(groups[d]) for d in groups if d >= 0}
        nothing = (0, [])
        if hasattr(dim, "__index__"):
            return made(groups.get(_operator.index(dim), nothing))
        dims = [_operator.index(d) for d in dim]
        return {whole(d): made(groups.get(d, nothing)) for d in range(min(dims), max(dims) + 1)} if dims else {}

    def fundamental_group(self, *args, **kwds):
        raise NotImplementedError("the fundamental group of a simplicial complex is not supported yet")

    def homology(self, dim=None, base_ring=None, subcomplex=None, generators=False, cohomology=False, algorithm="pari",
                 verbose=False, reduced=True, **kwds):
        """The reduced homology {dimension: group}, or the group of one dimension; over the integers or a field; of the pair, if a
        subcomplex is given.

        EXAMPLES::

            sage: K = simplicial_complexes.RealProjectivePlane(); K.homology()
            {0: 0, 1: C2, 2: 0}
            sage: K.homology(1, base_ring=GF(2)), K.homology(reduced=False)[0]
            (Vector space of dimension 1 over Finite Field of size 2, Z)
            sage: SimplicialComplex([[1,2,3]]).homology(subcomplex=SimplicialComplex([[1,2], [2,3], [1,3]]))
            {0: 0, 1: 0, 2: Z}
        """
        if generators:
            raise NotImplementedError("generators of homology groups are not supported yet")
        if kwds:
            raise TypeError("homology() got an unexpected keyword argument '%s'" % next(iter(kwds)))
        if algorithm not in ("auto", "dhsw", "pari", "no_chomp"):
            raise NotImplementedError("algorithm not recognized")
        base_ring = _sa().ZZ if base_ring is None else base_ring
        groups = self._homology(base_ring, subcomplex, cohomology, reduced)
        return self._degrees(groups, dim, lambda g: HomologyGroup(g[0] + len(g[1]), base_ring, None if base_ring.is_field() else g[1]))

    def cohomology(self, dim=None, base_ring=None, subcomplex=None, generators=False, algorithm="pari", verbose=False, reduced=True):
        """The reduced cohomology, as homology() gives the homology.

        EXAMPLES::

            sage: simplicial_complexes.RealProjectivePlane().cohomology()
            {0: 0, 1: 0, 2: C2}
        """
        return self.homology(dim, base_ring, subcomplex, generators, True, algorithm, verbose, reduced)

    def betti(self, dim=None, subcomplex=None):
        """The Betti numbers {dimension: rank of the homology group}, not reduced, or the one of this dimension.

        EXAMPLES::

            sage: simplicial_complexes.SurfaceOfGenus(2).betti(), simplicial_complexes.Torus().betti(1)
            ({0: 1, 1: 4, 2: 1}, 2)
        """
        return self._degrees(self._homology(_sa().ZZ, subcomplex, False, False), dim, lambda g: _sa().Integer(g[0]))

    def is_acyclic(self, base_ring=None):
        """Whether the reduced homology is zero.

        EXAMPLES::

            sage: K = simplicial_complexes.RealProjectivePlane(); K.is_acyclic(), K.is_acyclic(QQ)
            (False, True)
        """
        groups = self._homology(_sa().ZZ if base_ring is None else base_ring, None, False, True)
        return not any(rank or torsion for rank, torsion in groups.values())

    def is_cohen_macaulay(self, base_ring=None, ncpus=0):
        """Whether the link of every face, the empty one too, has no reduced homology below its dimension (Reisner's condition).

        EXAMPLES::

            sage: simplicial_complexes.Torus().is_cohen_macaulay(), simplicial_complexes.Sphere(3).is_cohen_macaulay(ZZ)
            (False, True)
        """
        base_ring = _sa().QQ if base_ring is None else base_ring
        if not self.is_pure():
            return False
        for s in self.face_iterator():
            link = self.link(s) if len(s) else self
            top = int(link.dimension())
            if any(d < top and (g[0] or g[1]) for d, g in link._homology(base_ring, None, False, True).items()):
                return False
        return True

    def bigraded_betti_numbers(self, base_ring=None, verbose=False):
        """{(-a, 2b): number}: the sums of the ranks of the homology in degree b - a - 1 of the full subcomplexes with b vertices.

        EXAMPLES::

            sage: sorted(SimplicialComplex([[1,2], [3]]).bigraded_betti_numbers().items())
            [((-2, 6), 1), ((-1, 4), 2), ((0, 0), 1)]
        """
        base_ring = _sa().ZZ if base_ring is None else base_ring
        def find():
            out = {(0, 0): 1}
            for b in range(1, len(self._vertices) + 1):
                for some in _combinations(self._vertices, b):
                    part = self.generated_subcomplex(some)
                    for d, (rank, _) in part._homology(base_ring, None, False, True).items():
                        if rank:
                            out[d + 1 - b, 2 * b] = out.get((d + 1 - b, 2 * b), 0) + rank
            return out
        if verbose:
            raise NotImplementedError("bigraded_betti_numbers(verbose=True) is not supported yet")
        whole = _sa().Integer
        return {(whole(a), whole(b)): whole(n) for (a, b), n in self._known(("bigraded", base_ring), find).items()}

    def bigraded_betti_number(self, a, b, base_ring=None, verbose=False):
        """The bigraded Betti number for (a, b); a is not above 0, and b is even where it isn't zero.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [3]]).bigraded_betti_number(-1, 4)
            2
        """
        return self.bigraded_betti_numbers(base_ring, verbose).get((a, b), _sa().Integer(0))

    def boundary_matrix(self, n, base_ring=None, augmented=False):
        """The matrix of the boundary map on the faces of dimension n, its rows for those of dimension n - 1.  (Not in Sage: there
        chain_complex().differential(n).)

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3]]).boundary_matrix(1)
            [-1  0]
            [ 1 -1]
            [ 0  1]
        """
        rows, columns, entries = _engine().boundary_matrix(self._facets, n, augmented)
        return _sa().matrix(_sa().ZZ if base_ring is None else base_ring, rows, columns, entries)

    # New complexes

    def _changeable(self):
        if not self._mutable:
            raise ValueError("this simplicial complex is not mutable")

    def _change(self, sets):
        self._set_facets(_outermost(sets))
        self._name = None

    def add_face(self, face):
        """Add a face, with all its subsets.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2]]); K.add_face([2,3]); K
            Simplicial complex with vertex set (1, 2, 3) and facets {(1, 2), (2, 3)}
        """
        self._changeable()
        s = Simplex(face)
        if len(s._set) != len(s):
            raise ValueError("the simplex %s has a vertex twice" % (s,))
        if not self._is_face(s):
            self._change([f._set for f in self._facets] + [s._set])

    def remove_face(self, face, check=False):
        """Remove a face, with all faces that it lies in.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3]]); K.remove_face([1,2]); K
            Simplicial complex with vertex set (1, 2, 3) and facets {(1, 3), (2, 3)}
        """
        self._changeable()
        s = Simplex(face)
        if not self._is_face(s):
            if check:
                raise ValueError("trying to remove a face which is not in the simplicial complex")
            return
        if not s._set:
            raise ValueError("the empty face can't be removed: it lies in every simplicial complex here")
        self._change([f._set for f in self._facets if not s._set <= f._set]
                     + [f._set - {v} for f in self._facets if s._set <= f._set for v in s])

    def remove_faces(self, faces, check=False):
        """Remove faces one after the other.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3]]); K.remove_faces([[1,2], [3]]); K
            Simplicial complex with vertex set (1, 2) and facets {(1,), (2,)}
        """
        for face in faces:
            self.remove_face(face, check)

    def is_subcomplex(self, other):
        """Whether every face of this complex is one of the other.

        EXAMPLES::

            sage: SimplicialComplex([[1,2]]).is_subcomplex(SimplicialComplex([[1,2,3]]))
            True
        """
        return all(other._is_face(f) for f in self._facets)

    def intersection(self, other):
        """The complex of the faces that both have.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3]]).intersection(SimplicialComplex([[2,3,4], [1]]))
            Simplicial complex with vertex set (1, 2, 3) and facets {(1,), (2, 3)}
        """
        return self._made(_outermost([f._set & g._set for f in self._facets for g in other._facets]))

    def n_skeleton(self, n):
        """The complex of the faces of dimension at most n.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).n_skeleton(1)
            Simplicial complex with vertex set (1, 2, 3, 4) and facets {(1, 2), (1, 3), (2, 3), (3, 4)}
        """
        n = _operator.index(n)
        if n >= self.dimension():
            return self
        # (every face of dimension n is a facet then, and the facets below stay)
        return self._made([f._set for f in self._facets if len(f) <= n] + [f._set for f in self._list(n)], not self._mutable, self._vertices)

    def generated_subcomplex(self, sub_vertex_set, immutable=None):
        """The complex of the faces with all vertices in the given set.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).generated_subcomplex([2,3,4])
            Simplicial complex with vertex set (2, 3, 4) and facets {(2, 3), (3, 4)}
        """
        some = frozenset(sub_vertex_set)
        if not some <= set(self._vertices):
            raise ValueError("input must be a subset of the vertex set")
        return self._made(_outermost([f._set & some for f in self._facets]), not self._mutable if immutable is None else immutable, self._vertices)

    def link(self, simplex, immutable=None):
        """The complex of the faces that are disjoint from this one and together with it are a face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).link([3])
            Simplicial complex with vertex set (1, 2, 4) and facets {(4,), (1, 2)}
        """
        s = self._face(simplex)._set
        return self._made([f._set - s for f in self._facets if s <= f._set], not self._mutable if immutable is None else immutable, self._vertices)

    def star(self, simplex, immutable=None):
        """The complex of the facets that hold this face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).star([4])
            Simplicial complex with vertex set (3, 4) and facets {(3, 4)}
        """
        s = self._face(simplex)._set
        return self._made([f._set for f in self._facets if s <= f._set], not self._mutable if immutable is None else immutable, self._vertices)

    def face(self, simplex, i):
        """The i-th face of a simplex of this complex: without its i-th vertex.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).face([1,2,3], 0)
            (2, 3)
        """
        return self._face(simplex).face(i)

    def alexander_whitney(self, simplex, dim_left):
        """The simplex cut at a vertex, as Simplex.alexander_whitney() does it.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3]]).alexander_whitney(Simplex([1,2,3]), 1)
            [(1, (1, 2), (2, 3))]
        """
        return Simplex(simplex).alexander_whitney(dim_left)

    def _renamed(self, side):
        names = {v: side + str(v) for v in self._vertices}
        if len(set(names.values())) != len(names):
            raise ValueError("two vertices would both get the name %r; use rename_vertices=False"
                             % next(n for n in names.values() if list(names.values()).count(n) > 1))
        return [frozenset(names[v] for v in f) for f in self._facets]

    def _apart(self, right, rename):
        if rename:
            return self._renamed("L"), right._renamed("R")
        both = set(self._vertices) & set(right._vertices)
        if both:
            raise ValueError("both complexes have the vertex %r; use rename_vertices=True" % (next(iter(both)),))
        return [f._set for f in self._facets], [f._set for f in right._facets]

    def join(self, right, rename_vertices=True, immutable=False):
        """The complex of the unions of a face of each; its vertices are named L... and R...

        EXAMPLES::

            sage: SimplicialComplex([[1], [2]]).join(SimplicialComplex([[5]]))
            Simplicial complex with vertex set ('L1', 'L2', 'R5') and facets {('L1', 'R5'), ('L2', 'R5')}
        """
        mine, other = self._apart(right, rename_vertices)
        return self._made([f | g for f in mine for g in other], immutable)

    def __mul__(self, right):
        return self.join(right) if isinstance(right, SimplicialComplex) else NotImplemented

    def disjoint_union(self, right, immutable=False):
        """The complex of both side by side; its vertices are named L... and R...

        EXAMPLES::

            sage: SimplicialComplex([[1,2]]).disjoint_union(SimplicialComplex([[2]]))
            Simplicial complex with vertex set ('L1', 'L2', 'R2') and facets {('R2',), ('L1', 'L2')}
        """
        mine, other = self._apart(right, True)
        return self._made(_outermost(mine + other), immutable)

    def cone(self, immutable=False):
        """The join with one point, 'R0'.

        EXAMPLES::

            sage: SimplicialComplex([[1], [2]]).cone()
            Simplicial complex with vertex set ('L1', 'L2', 'R0') and facets {('L1', 'R0'), ('L2', 'R0')}
        """
        return self.join(_from([[0]]), immutable=immutable)

    def suspension(self, n=1, immutable=False):
        """The n-fold suspension: each time the join with two points, or for a pseudomanifold a smaller complex with one more
        vertex.

        EXAMPLES::

            sage: SimplicialComplex([[0], [1]]).suspension()
            Simplicial complex with vertex set (0, 1, 2) and facets {(0, 1), (0, 2), (1, 2)}
            sage: simplicial_complexes.Torus().suspension(2).homology()
            {0: 0, 1: 0, 2: 0, 3: Z x Z, 4: Z}
        """
        n = _operator.index(n)
        if n < 0:
            raise ValueError("n must be non-negative")
        out = self
        for _ in range(n):
            if out.is_pseudomanifold():
                u, w = out._vertices[0], _new(out._vertices)
                out = self._made([f._set | {u} for f in out._facets if u not in f] + [f._set | {w} for f in out._facets])
            else:
                out = out.join(_from([[0], [1]]))
        return self._made([f._set for f in out._facets], immutable, out._vertices)

    def wedge(self, right, rename_vertices=True, immutable=False):
        """Both complexes with their first vertices made one, which is named 0; the others are named L... and R...

        EXAMPLES::

            sage: SimplicialComplex([[1,2]]).wedge(SimplicialComplex([[1,5]]))
            Simplicial complex with vertex set (0, 'L2', 'R5') and facets {(0, 'L2'), (0, 'R5')}
        """
        if not self._vertices or not right._vertices:
            raise ValueError("the wedge needs a vertex in both complexes")
        a, b = self._vertices[0], right._vertices[0]
        if rename_vertices:
            zero = _sa().Integer(0)
            mine, other = {v: "L" + str(v) for v in self._vertices}, {v: "R" + str(v) for v in right._vertices}
            mine[a] = other[b] = zero
        else:
            mine, other = {v: v for v in self._vertices}, {v: v for v in right._vertices}
            other[b] = a
        if len({*mine.values(), *other.values()}) != len(mine) + len(other) - 1:
            raise ValueError("two vertices would have the same name")
        return self._made(_outermost([frozenset(mine[v] for v in f) for f in self._facets] + [frozenset(other[v] for v in f) for f in right._facets]),
                          immutable)

    def connected_sum(self, other, immutable=False):
        """Both complexes without their first facets, joined along the boundaries of these, whose vertices are named 0, 1, ...; the
        others are named L... and R...

        EXAMPLES::

            sage: P = simplicial_complexes.RealProjectivePlane(); (P + P).homology()
            {0: 0, 1: Z x C2, 2: 0}
        """
        if not (self.is_pure() and other.is_pure() and self.dimension() == other.dimension()):
            raise ValueError("complexes are not pure of the same dimension")
        if self.dimension() < 0:
            raise ValueError("the connected sum needs complexes with vertices")
        sets = []
        for k, side in ((self, "L"), (other, "R")):
            keep = k._facets[0]
            names = {v: side + str(v) for v in k._vertices}
            names.update(zip(keep, _integers(range(len(keep)))))
            if len(set(names.values())) != len(names):
                raise ValueError("two vertices would have the same name")
            sets += [frozenset(names[v] for v in f) for f in k._facets[1:]]
            # (a complex of one simplex: only its boundary is left)
            sets += [frozenset(names[v] for v in f) for f in keep.faces()]
        return self._made(_outermost(sets), immutable)

    def __add__(self, other):
        return self.connected_sum(other) if isinstance(other, SimplicialComplex) else NotImplemented

    def product(self, right, rename_vertices=True, immutable=False):
        """A triangulation of the product; the vertex (v, w) is named LvRw.

        EXAMPLES::

            sage: P = SimplicialComplex([['a','b'], ['b','c']]).product(simplicial_complexes.KleinBottle()); P.dimension(), P.homology()
            (3, {0: 0, 1: Z x C2, 2: 0, 3: 0})
            sage: sorted(SimplicialComplex([[1,2]]).product(SimplicialComplex([['a'], ['b']])).facets())
            [('L1Ra', 'L2Ra'), ('L1Rb', 'L2Rb')]
        """
        # (each factor's vertices in its own order, which its labels may not say: so by number)
        number = [[tuple(k._number[v] for v in f) for f in k._facets] for k in (self, right)]
        facets = _engine().product(*number)
        pair = lambda p: (self._vertices[p[0]], right._vertices[p[1]])
        if rename_vertices:
            names = {(v, w): "L%sR%s" % (v, w) for v in self._vertices for w in right._vertices}
            if len(set(names.values())) != len(names):
                raise ValueError("two vertices would have the same name; use rename_vertices=False")
            return self._made([frozenset(names[pair(p)] for p in f) for f in facets], immutable)
        return self._made([frozenset(map(pair, f)) for f in facets], immutable, [(v, w) for v in self._vertices for w in right._vertices])

    def barycentric_subdivision(self):
        """The complex whose vertices are the faces but the empty one, and whose faces are the chains of them.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3], [3,4]]).barycentric_subdivision(); K
            Simplicial complex with 9 vertices and 8 facets
            sage: K.is_flag_complex()
            True
        """
        from itertools import permutations
        flags = []
        for f in self._facets:
            if not len(f):
                continue
            for p in permutations(range(len(f))):
                flags.append(frozenset(tuple(f[i] for i in sorted(p[:k])) for k in range(1, len(p) + 1)))
        return self._made(list(dict.fromkeys(flags)), order=[f._tuple for d in range(int(self.dimension()) + 1) for f in self._list(d)])

    def stellar_subdivision(self, simplex, inplace=False, immutable=False):
        """The complex with a new vertex in the middle of a face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3]]).stellar_subdivision([1,2])
            Simplicial complex with vertex set (0, 1, 2, 3) and facets {(0, 1, 3), (0, 2, 3)}
        """
        if inplace:
            self._changeable()
        s = self._face(simplex, "the face to subdivide is not a face of self")
        if not len(s):
            raise ValueError("the empty face can't be subdivided")
        w = _new(self._vertices)
        sets = [f._set for f in self._facets if not s._set <= f._set]
        sets += [f._set - {v} | {w} for f in self._facets if s._set <= f._set for v in s]
        if inplace:
            return self._change(sets)
        return self._made(sets, immutable)

    def alexander_dual(self, immutable=False):
        """The complex whose faces are the complements of what is no face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3], [3,4]]).alexander_dual()
            Simplicial complex with vertex set (1, 2, 3, 4) and facets {(1, 3), (2, 3), (2, 4)}
        """
        whole = frozenset(self._vertices)
        return self._made([whole - f._set for f in self._nonfaces()], immutable, self._vertices)

    def _nonfaces(self):
        def find():
            out, below = [], {frozenset()}
            for d in range(int(self.dimension()) + 1):
                here = {f._set for f in self._list(d)}
                larger = {f._set for f in self._list(d + 1)}
                for f in self._list(d):
                    for v in self._vertices[self._number[f[-1]] + 1:]:
                        s = f._set | {v}
                        if s not in larger and all(s - {x} in here for x in f):
                            out.append(Simplex(f._tuple + (v,)))
            return out
        return self._known("nonfaces", find)

    def minimal_nonfaces(self):
        """The sets of vertices that are no face although all their proper subsets are.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3], [1,3], [3,4]]).minimal_nonfaces()
            {(1, 4), (2, 4), (1, 2, 3)}
        """
        return _Faces(self._nonfaces())

    def cone_vertices(self):
        """The vertices that lie in every facet.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3]]).cone_vertices()
            [2]
        """
        return [v for v in self._vertices if all(v in f for f in self._facets)]

    def decone(self):
        """The part on the vertices that don't lie in every facet.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3]]).decone()
            Simplicial complex with vertex set (1, 3) and facets {(1,), (3,)}
        """
        return self.generated_subcomplex(set(self._vertices) - set(self.cone_vertices()))

    def connected_component(self, simplex=None):
        """The connected component with this simplex, or with the first vertex.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [3,4,5]]).connected_component([4])
            Simplicial complex with vertex set (3, 4, 5) and facets {(3, 4, 5)}
        """
        if not self._vertices:
            raise ValueError("the empty simplicial complex has no connected components")
        at = self._vertices[0]
        if simplex is not None:
            s = self._face(simplex)
            if not len(s):
                raise ValueError("the empty face lies in every connected component")
            at = s[0]
        seen, todo, holders = {at}, [at], {}
        for f in self._facets:
            for v in f:
                holders.setdefault(v, []).append(f)
        while todo:
            for f in holders.pop(todo.pop(), ()):
                for v in f:
                    if v not in seen:
                        seen.add(v)
                        todo.append(v)
        return self.generated_subcomplex(seen)

    def is_connected(self):
        """Whether there is one connected component.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [3,4,5]]).is_connected()
            False
        """
        return bool(self._vertices) and len(self.connected_component()._vertices) == len(self._vertices)

    # Graphs, orders, symmetries

    def graph(self):
        """The graph of the vertices and edges.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).graph().edges(sort=True, labels=False)
            [(1, 2), (1, 3), (2, 3), (3, 4)]
        """
        return _sa().Graph([list(self._vertices), [tuple(e) for e in self._list(1)]], format="vertices_and_edges")

    def face_poset(self):
        """The faces but the empty one, ordered by inclusion.

        EXAMPLES::

            sage: SimplicialComplex([[1,2,3], [3,4]]).face_poset()
            Finite poset containing 9 elements
        """
        faces = [f for f in self.face_iterator() if len(f)]
        return _sa().Poset((faces, [[g, f] for f in faces if len(f) > 1 for g in f.faces()]))

    def flip_graph(self):
        """The graph on the facets in which two are joined if they have all vertices but one in common; None if the facets don't
        all have one dimension.

        EXAMPLES::

            sage: simplicial_complexes.Sphere(3).flip_graph().is_isomorphic(graphs.CompleteGraph(5))
            True
            sage: SimplicialComplex([[1,2,3], [3,4]]).flip_graph() is None
            True
        """
        if not self.is_pure():
            return None
        ridges = {}
        for f in self._facets:
            for g in f.faces() if len(f) else ():
                ridges.setdefault(g, []).append(f)
        edges = {frozenset(pair) for some in ridges.values() for pair in _combinations(some, 2)}
        return _sa().Graph([list(self._facets), [tuple(e) for e in edges]], format="vertices_and_edges")

    def is_pseudomanifold(self):
        """Whether all facets have one dimension, each face of one dimension less lies in exactly two, and one gets from every facet
        to every other through such faces.

        EXAMPLES::

            sage: simplicial_complexes.Torus().is_pseudomanifold(), SimplicialComplex([[1,2,3]]).is_pseudomanifold()
            (True, False)
        """
        if not self.is_pure() or not self._vertices:
            return False
        ridges = {}
        for i, f in enumerate(self._facets):
            for v in f:
                ridges.setdefault(f._set - {v}, []).append(i)
        if any(len(some) != 2 for some in ridges.values()):
            return False
        seen, todo = {0}, [0]
        while todo:
            f = self._facets[todo.pop()]
            for v in f:
                for j in ridges[f._set - {v}]:
                    if j not in seen:
                        seen.add(j)
                        todo.append(j)
        return len(seen) == len(self._facets)

    def is_flag_complex(self):
        """Whether every set of vertices that are joined two by two is a face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3], [1,3]]).is_flag_complex(), SimplicialComplex([[1,2,3], [3,4]]).is_flag_complex()
            (False, True)
        """
        return all(len(f) == 2 for f in self._nonfaces())

    def is_balanced(self, check_purity=False, certificate=False):
        """Whether the vertices can have as many colours as the largest face has vertices, with different ones in every face; with
        certificate: the classes of a colouring.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3], [2,3,4]]); K.is_balanced(), sorted(K.is_balanced(certificate=True))
            (True, [[1, 4], [2], [3]])
            sage: simplicial_complexes.Sphere(2).is_balanced()
            False
        """
        if check_purity and not self.is_pure():
            return False
        d = int(self.dimension()) + 1
        colours = _colouring(self._vertices, [e._tuple for e in self._list(1)], d)
        if colours is None:
            return False
        if not certificate:
            return True
        classes = {}
        for v in self._vertices:
            classes.setdefault(colours[v], []).append(v)
        return list(classes.values())

    def _incidence(self):
        """A graph that has the complex in it: vertices ('v', v), facets ('f', number), and one more vertex joined to the facets by
        edges with another label."""
        edges = [(("v", v), ("f", i), 0) for i, f in enumerate(self._facets) for v in f]
        edges += [(("f", i), ("f", -1), 1) for i in range(len(self._facets))]
        return _sa().Graph([[("v", v) for v in self._vertices] + [("f", i) for i in range(-1, len(self._facets))], edges],
                           format="vertices_and_edges")

    def automorphism_group(self):
        """The permutations of the vertices that take faces to faces.

        EXAMPLES::

            sage: simplicial_complexes.Torus().automorphism_group().order()
            42
            sage: SimplicialComplex([[1,2,3], [3,4]]).automorphism_group().order()
            2
        """
        group = self._incidence().automorphism_group(edge_labels=True)
        gens = []
        for g in group.gens():
            cycles, seen = [], set()
            for v in self._vertices:
                cycle = []
                while v not in seen:
                    seen.add(v)
                    cycle.append(v)
                    v = g(("v", v))[1]
                if len(cycle) > 1:
                    cycles.append(tuple(cycle))
            if cycles:
                gens.append(cycles)
        return _sa().PermutationGroup(gens, domain=list(self._vertices))

    def is_isomorphic(self, other, certificate=False):
        """Whether the complexes differ only in the names of the vertices; with certificate: (True, {vertex: vertex}) or (False, None).

        EXAMPLES::

            sage: K, L = SimplicialComplex([[1,2,3], [3,4]]), SimplicialComplex([['a','b'], ['b','c','d']])
            sage: found, names = K.is_isomorphic(L, certificate=True); found, names[4]
            (True, 'a')
        """
        same = self.f_vector() == other.f_vector() and sorted(map(len, self._facets)) == sorted(map(len, other._facets))
        if same and not certificate:
            return self._incidence().is_isomorphic(other._incidence(), edge_labels=True)
        found, names = self._incidence().is_isomorphic(other._incidence(), certificate=True, edge_labels=True) if same else (False, None)
        if not certificate:
            return False
        return (True, {v: names["v", v][1] for v in self._vertices}) if found else (False, None)

    def fixed_complex(self, G):
        """The complex whose vertices are the orbits of G that are faces, named by their first elements, and whose faces are the
        sets of orbits that together are a face.  G is a group of automorphisms or a list of them.

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3,4], [4,5], [4,6]]); G = K.automorphism_group()
            sage: K.fixed_complex([G([(1,2), (5,6)])])
            Simplicial complex with vertex set (1, 3, 4) and facets {(1, 3, 4)}
        """
        gens = list(G) if isinstance(G, (list, tuple)) else list(G.gens())
        orbit = {}
        for v in self._vertices:
            if v in orbit:
                continue
            found, todo = [v], [v]
            orbit[v] = found
            while todo:
                x = todo.pop()
                for g in gens:
                    y = g(x)
                    if y not in self._number:
                        raise ValueError("the group doesn't act on the vertices of this simplicial complex")
                    if y not in orbit:
                        orbit[y] = found
                        found.append(y)
                        todo.append(y)
        here = {f._set for f in self._facets}
        for g in gens:
            if any(frozenset(map(g, f)) not in here for f in self._facets):
                raise ValueError("%s is no automorphism of this simplicial complex" % (g,))
        return self._made(_outermost([frozenset(v for v in f if orbit[v][0] == v and f._set.issuperset(orbit[v])) for f in self._facets]),
                          order=self._vertices)

    # Shellings and partitions

    def is_shelling_order(self, shelling_order, certificate=False):
        """Whether each facet after the first meets the union of those before it in faces of one dimension less than its own, and
        nothing beside them; with certificate: (False, the number of the first that doesn't).

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2], [2,3], [3,4]])
            sage: K.is_shelling_order([[1,2], [2,3], [3,4]]), K.is_shelling_order([[1,2], [3,4], [2,3]], certificate=True)
            (True, (False, 1))
        """
        order = [frozenset(f) for f in shelling_order]
        if len(order) != len(self._facets) or set(order) != {f._set for f in self._facets}:
            raise ValueError("this is not an order of the facets of this simplicial complex")
        for k in range(1, len(order)):
            if not _shells(order[k], order[:k]):
                return (False, _sa().Integer(k)) if certificate else False
        return (True, None) if certificate else True

    def is_shellable(self, certificate=False):
        """Whether the facets have a shelling order; with certificate: such an order.  (All ways are tried, which may take long.)

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2,3], [2,3,4], [4,5]]); K.is_shelling_order(K.is_shellable(certificate=True))
            True
            sage: SimplicialComplex([[1,2], [3,4]]).is_shellable()
            False
        """
        sets, n = [f._set for f in self._facets], len(self._facets)
        # Whether a facet may come next depends on which are there, not on their order: each set of facets is looked at once.
        # The dimensions may be taken to fall.  For let F1, F2, ... be a shelling and put the larger facets first, those of one size
        # as before; F, G two facets, G before F now.  If G came before F in the shelling too, the meet of F and G lies in a ridge
        # of F that some H from before F has; H is no part of F, so it isn't smaller than F, and is before F now too.  If G came
        # after F, G is larger, and the meet lies in a ridge of G that some H from before G has, no smaller than G: so it lies in
        # the meet of F and H.  Go on with H for G; H comes earlier each time, until it is before F, which is the first case.
        first = sorted(range(n), key=lambda i: -len(sets[i]))
        seen, path, choices = set(), [], [iter(first)]
        while choices:
            if len(path) == n:
                return tuple(self._facets[i] for i in path) if certificate else True
            for i in choices[-1]:
                now = frozenset(path) | {i}
                if i in path or now in seen or (path and not _shells(sets[i], [sets[j] for j in path])):
                    continue
                seen.add(now)
                path.append(i)
                left = max(len(sets[j]) for j in range(n) if j not in now) if len(now) < n else 0
                choices.append(iter([j for j in first if len(sets[j]) == left]))
                break
            else:
                choices.pop()
                if path:
                    path.pop()
        return False

    def restriction_sets(self, order):
        """For a shelling order the smallest new face of every facet.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3], [1,3]]).restriction_sets([[1,2], [2,3], [1,3]])
            [(), (3,), (1, 3)]
        """
        if not self.is_shelling_order(order):
            raise ValueError("not a shelling order")
        order = [Simplex(f) for f in order]
        return [Simplex([v for v in f if any(f._set - {v} <= g._set for g in order[:k])]) for k, f in enumerate(order)]

    def is_partitionable(self, certificate=False, *, solver=None, integrality_tolerance=1e-3):
        """Whether the faces are divided into intervals from a face R to a facet F, one for every facet; with certificate: the list of
        the (R, F, how many vertices F has more).  (All ways are tried.)

        EXAMPLES::

            sage: K = SimplicialComplex([[1,2], [2,3]]); K.is_partitionable()
            True
            sage: sum(2^k for R, F, k in K.is_partitionable(certificate=True)) == sum(K.f_vector())
            True
            sage: SimplicialComplex([[1,2], [3,4]]).is_partitionable()
            False
        """
        faces = [f for f in self.face_iterator()]
        place = {f: i for i, f in enumerate(faces)}
        holders = [[f for f in self._facets if g._set <= f._set] for g in faces]
        def interval(low, high):
            more = [v for v in high if v not in low]
            return [place[Simplex(low._tuple + s)] for k in range(len(more) + 1) for s in _combinations(more, k)]
        # The first face that is not covered yet is the smallest one of its interval: smaller ones come before it.
        covered, used, chosen, levels = [False] * len(faces), set(), [], []
        at = 0
        while True:
            while at < len(faces) and covered[at]:
                at += 1
            if at == len(faces):
                if not certificate:
                    return True
                return [(low, high, _sa().Integer(len(high) - len(low))) for low, high, _ in chosen]
            levels.append((at, iter(holders[at])))
            while levels:
                at, left = levels[-1]
                for high in left:
                    if high in used:
                        continue
                    part = interval(faces[at], high)
                    if any(covered[i] for i in part):
                        continue
                    for i in part:
                        covered[i] = True
                    used.add(high)
                    chosen.append((faces[at], high, part))
                    break
                else:
                    levels.pop()
                    if chosen:
                        _, high, part = chosen.pop()
                        used.discard(high)
                        for i in part:
                            covered[i] = False
                    continue
                break
            if not levels:
                return False

    # Algebra

    def _ring_names(self):
        names = ["x%s" % v if not isinstance(v, str) and hasattr(v, "__index__") and v >= 0 else str(v) for v in self._vertices]
        if len(set(names)) != len(names) or not all(n.isidentifier() for n in names):
            raise ValueError("the vertices can't be used as names of the variables of a polynomial ring")
        return names

    def stanley_reisner_ring(self, base_ring=None):
        """The polynomial ring with a variable for every vertex, modulo the products of the variables of what is no face.

        EXAMPLES::

            sage: SimplicialComplex([[1,2], [2,3]]).stanley_reisner_ring(QQ)
            Quotient of Multivariate Polynomial Ring in x1, x2, x3 over Rational Field by the ideal (x1*x3)
        """
        sa = _sa()
        names, some = self._ring_names(), self._nonfaces()
        ring = sa.PolynomialRing(sa.ZZ if base_ring is None else base_ring, len(names), names)
        if not some:
            return ring
        x = dict(zip(self._vertices, ring.gens()))
        return ring.quotient(ring.ideal([sa.prod(x[v] for v in f) for f in some]))


class _Faces(set):
    """A set of simplices that is written in their order."""

    def __repr__(self):
        return "{%s}" % ", ".join(map(repr, sorted(self, key=lambda f: (len(f), _place(f))))) if self else "set()"


def _place(simplex):
    try:
        sorted(simplex._tuple)
        return (0, simplex._tuple)
    except TypeError:
        return (1, _key(simplex._tuple))


# (how many characters a tuple of the vertices and a set of the facets may have to be written)
_VERTICES, _FACETS = 29, 48


def _new(vertices):
    """The smallest number that is no vertex yet."""
    n = 0
    have = set(vertices)
    while n in have:
        n += 1
    return _sa().Integer(n)


def _from(facets, name=None):
    out = SimplicialComplex([[_sa().Integer(v) if type(v) is int else v for v in f] for f in facets], immutable=name is not None)
    out._name = name
    return out


def _shells(facet, before):
    """Whether the facet meets the union of those before it in faces of one dimension less, and nothing beside them."""
    meets = {facet & g for g in before}
    large = [m for m in meets if len(m) == len(facet) - 1]
    return bool(large) and all(any(m <= g for g in large) for m in meets)


def _colouring(vertices, edges, d):
    """{vertex: colour below d} with different ones at the ends of every edge, or None.  (All ways are tried: a vertex with the
    fewest colours left first.)"""
    near = {v: [] for v in vertices}
    for a, b in edges:
        near[a].append(b)
        near[b].append(a)
    colour = {}
    def pick():
        best = None
        for v in vertices:
            if v not in colour:
                key = (-len({colour[w] for w in near[v] if w in colour}), -len(near[v]))
                if best is None or key < best[0]:
                    best = (key, v)
        if best is None:
            return None
        v = best[1]
        taken = {colour[w] for w in near[v] if w in colour}
        # (colours not used yet are alike: one of them is enough)
        most = min(d, max(colour.values(), default=-1) + 2)
        return v, iter([c for c in range(most) if c not in taken])
    levels = []
    now = pick()
    while now is not None:
        levels.append(now)
        while levels:
            v, left = levels[-1]
            colour.pop(v, None)
            c = next(left, None)
            if c is not None:
                colour[v] = c
                break
            levels.pop()
        if not levels:
            return None
        now = pick()
    return colour


def _hereditary(f, X):
    """The largest sets of elements of X for which f is true, if it is true for every subset of a set for which it is true."""
    X = list(X)
    if not f([]):
        raise ValueError("the function must be true for the empty set")
    level, found = [()], []
    alone = [i for i in range(len(X)) if f([X[i]])]
    while level:
        after = []
        for s in level:
            more = [i for i in alone if not s or i > s[-1]]
            after += [s + (i,) for i in more if f([X[j] for j in s] + [X[i]])]
        covered = {t[:k] + t[k + 1:] for t in after for k in range(len(t))}
        found += [s for s in level if s not in covered]
        level = after
    return [[X[i] for i in s] for s in found]


def rename_vertex(n, keep, left=True):
    """The place of n in the list keep, or its name with L (or R) before it.

    EXAMPLES::

        sage: from sage.topology.simplicial_complex import rename_vertex
        sage: rename_vertex(8, [4, 8]), rename_vertex(9, [4, 8], left=False)
        (1, 'R9')
    """
    keep = list(keep)
    return _sa().Integer(keep.index(n)) if n in keep else ("L" if left else "R") + str(n)


def _on(n):
    n = _operator.index(n)
    if n < 0:
        raise ValueError("the dimension must not be negative")
    return n


# (found by exchanging diagonals at random in the connected sum of two projective planes, until a vertex could be taken out)
_KLEIN = [(0, 1, 2), (0, 1, 3), (0, 2, 4), (0, 3, 5), (0, 4, 7), (0, 5, 6), (0, 6, 7), (1, 2, 6),
          (1, 3, 4), (1, 4, 7), (1, 5, 6), (1, 5, 7), (2, 3, 4), (2, 3, 5), (2, 5, 7), (2, 6, 7)]


class _Catalogue:
    """simplicial_complexes.<tab>: well-known simplicial complexes.

    EXAMPLES::

        sage: simplicial_complexes.Sphere(3), simplicial_complexes.Torus().f_vector()
        (Minimal triangulation of the 3-sphere, [1, 7, 21, 14])
    """

    def Simplex(self, n):
        """The simplex on 0, 1, ..., n with all its faces.

        EXAMPLES::

            sage: simplicial_complexes.Simplex(4).f_vector()
            [1, 5, 10, 10, 5, 1]
        """
        return _from([range(_on(n) + 1)], "The %d-simplex" % n)

    def Sphere(self, n):
        """The boundary of the simplex on 0, 1, ..., n + 1.

        EXAMPLES::

            sage: simplicial_complexes.Sphere(4).homology()
            {0: 0, 1: 0, 2: 0, 3: 0, 4: Z}
        """
        return _from(_combinations(range(_on(n) + 2), n + 1), "Minimal triangulation of the %d-sphere" % n)

    def RealProjectivePlane(self):
        """The real projective plane on 6 vertices: the icosahedron with opposite points made one.

        EXAMPLES::

            sage: P = simplicial_complexes.RealProjectivePlane(); P.f_vector(), P.automorphism_group().order()
            ([1, 6, 15, 10], 60)
        """
        # 0 and around it 1, ..., 5; and the triangle on each edge {i, i + 2} of the star of five points with the vertex between
        ring = lambda i: i % 5 + 1
        return _from([[0, ring(i), ring(i + 1)] for i in range(5)] + [[ring(i), ring(i + 1), ring(i + 3)] for i in range(5)],
                     "Minimal triangulation of the real projective plane")

    ProjectivePlane = RealProjectivePlane

    def Torus(self):
        """The torus on the 7 vertices 0, ..., 6, every two of them joined.

        EXAMPLES::

            sage: simplicial_complexes.Torus().homology()
            {0: 0, 1: Z x Z, 2: Z}
        """
        return _from([[i, (i + a) % 7, (i + 3) % 7] for i in range(7) for a in (1, 2)], "Minimal triangulation of the torus")

    def KleinBottle(self):
        """The Klein bottle on 8 vertices.

        EXAMPLES::

            sage: K = simplicial_complexes.KleinBottle(); K.homology(), K.f_vector()
            ({0: 0, 1: Z x C2, 2: 0}, [1, 8, 24, 16])
        """
        return _from(_KLEIN, "Minimal triangulation of the Klein bottle")

    def SurfaceOfGenus(self, g, orientable=True):
        """The connected sum of g tori, or of g real projective planes.

        EXAMPLES::

            sage: simplicial_complexes.SurfaceOfGenus(3).homology(1), simplicial_complexes.SurfaceOfGenus(3, orientable=False).homology(1)
            (Z^6, Z x Z x C2)
        """
        g = _on(g)
        if g == 0:
            if not orientable:
                raise ValueError("no such surface")
            return self.Sphere(2)
        if g == 1 and orientable:
            return self.Torus()
        one = self.Torus() if orientable else self.RealProjectivePlane()
        out = one
        for _ in range(g - 1):
            # (numbered again: the names would grow with g)
            out = _from([[out._number[v] for v in f] for f in out._facets]).connected_sum(one)
        out = SimplicialComplex(out, immutable=True)
        out._name = "Triangulation of %s surface of genus %d" % ("an orientable" if orientable else "a non-orientable", g)
        return out

    def MooreSpace(self, q):
        """A complex with the reduced homology Z/q in dimension 1 and no other.

        EXAMPLES::

            sage: simplicial_complexes.MooreSpace(6), simplicial_complexes.MooreSpace(6).homology()
            (Triangulation of the mod 6 Moore space, {0: 0, 1: C6, 2: 0})
        """
        q = _operator.index(q)
        if q < 2:
            raise ValueError("the mod q Moore space is only defined if q is at least 2")
        if q == 2:
            return self.RealProjectivePlane()
        facets = []
        for i in range(q):
            a, b, c = "A%d" % i, "B%d" % i, "A%d" % ((i + 1) % q)
            facets += [[1, 2, a], [2, 3, a], [3, 1, b], [3, b, a], [1, b, c], [b, a, c]]
        facets += [["A0", "A%d" % i, "A%d" % (i + 1)] for i in range(1, q - 1)]
        return _from(facets, "Triangulation of the mod %d Moore space" % q)

    def RealProjectiveSpace(self, n):
        """The real projective space of dimension n.  For n above 2 it is the barycentric subdivision of the boundary of a simplex
        with opposite points made one, on 2^(n+1) - 1 vertices.  (Sage has smaller complexes for n = 3 and 4.)

        EXAMPLES::

            sage: simplicial_complexes.RealProjectiveSpace(3).homology()
            {0: 0, 1: C2, 2: 0, 3: Z}
        """
        n = _on(n)
        if n == 0:
            return self.Simplex(0)
        if n == 1:
            return self.Sphere(1)
        if n == 2:
            return self.RealProjectivePlane()
        from itertools import permutations
        whole, facets = frozenset(range(n + 2)), set()
        for p in permutations(range(n + 2)):
            chain = [frozenset(p[:k]) for k in range(1, n + 2)]
            facets.add(frozenset(tuple(sorted(whole - s if 0 in s else s)) for s in chain))
        # (each vertex is a set without 0; the 2^(n+1) - 1 of them are numbered by size and order)
        order = {s: i for i, s in enumerate(sorted({s for f in facets for s in f}, key=lambda s: (len(s), s)))}
        return SimplicialComplex([[_sa().Integer(order[s]) for s in f] for f in facets], maximality_check=False, immutable=True)

    def ChessboardComplex(self, n, i):
        """The sets of squares of an n by i chessboard with no two in one row or column; the vertex (r, c) is a square.

        EXAMPLES::

            sage: simplicial_complexes.ChessboardComplex(3, 4).homology()
            {0: 0, 1: Z x Z, 2: Z}
        """
        n, i = _operator.index(n), _operator.index(i)
        if n < 1 or i < 1:
            raise ValueError("the size of the chessboard must be positive")
        from itertools import permutations
        if n <= i:
            return _from([[(r, c) for r, c in enumerate(p)] for p in permutations(range(i), n)])
        return _from([[(r, c) for c, r in enumerate(p)] for p in permutations(range(n), i)])

    def MatchingComplex(self, n):
        """The sets of pairs of n points with no point in two of them; the vertex (a, b) is the pair of a < b.

        EXAMPLES::

            sage: simplicial_complexes.MatchingComplex(5).homology()
            {0: 0, 1: Z^6}
        """
        n = _operator.index(n)
        if n < 1:
            raise ValueError("n must be positive")
        def matchings(left):
            if len(left) < 2:
                yield []
                return
            a = left[0]
            for b in left[1:]:
                for m in matchings([v for v in left[1:] if v != b]):
                    yield [(a, b)] + m
        points = list(range(n))
        lists = matchings(points) if n % 2 == 0 else (m for v in points for m in matchings([w for w in points if w != v]))
        return _from(lists)

    def NotIConnectedGraphs(self, n, i):
        """The graphs on n points, as sets of edges, that fewer than i points taken away can cut in two; 0 < i < n.

        EXAMPLES::

            sage: simplicial_complexes.NotIConnectedGraphs(4, 2).homology()
            {0: 0, 1: 0, 2: 0, 3: Z x Z}
        """
        n, i = _operator.index(n), _operator.index(i)
        if not 0 < i < n:
            raise ValueError("i must be from 1 to n - 1: otherwise there are no such graphs, or all are")
        facets, points = [], range(n)
        for cut in _combinations(points, i - 1):
            left = [v for v in points if v not in cut]
            for k in range(1, len(left) // 2 + 1):
                for part in _combinations(left, k):
                    if 2 * k < len(left) or left[0] in part:
                        apart = set(part)
                        facets.append([(a, b) for a, b in _combinations(points, 2)
                                       if a in cut or b in cut or (a in apart) == (b in apart)])
        return _from(facets)

    def RandomComplex(self, n, d, p=0.5):
        """All sets of at most d of the points 0, ..., n - 1, and each set of d + 1 with probability p.

        EXAMPLES::

            sage: K = simplicial_complexes.RandomComplex(7, 3, 1/4); K, K.f_vector()[:4]
            (Random 3-dimensional simplicial complex on 7 vertices, [1, 7, 21, 35])
        """
        n, d = _operator.index(n), _operator.index(d)
        if d > n - 1:
            return self.Simplex(n - 1)
        if d < 0:
            raise ValueError("the dimension must not be negative")
        if not 0 <= p <= 1:
            raise ValueError("the probability must be from 0 to 1")
        sa = _sa()
        some = [s for s in _combinations(range(n), d + 1) if sa.random() < p]
        out = _from(list(_combinations(range(n), d)) + some if d else some or [[]])
        out._name, out._mutable = "Random %d-dimensional simplicial complex on %d vertices" % (d, n), False
        return out

    def SumComplex(self, n, A):
        """The sets of as many residues modulo n as A has elements, with their sum in A.

        EXAMPLES::

            sage: K = simplicial_complexes.SumComplex(7, [0, 1, 5]); K, K.f_vector()
            (Sum complex on vertices Z/7Z associated to {0, 1, 5}, [1, 7, 21, 15])
        """
        n = _operator.index(n)
        if n < 1:
            raise ValueError("n must be positive")
        A = sorted({_operator.index(a) % n for a in A})
        sums = set(A)
        facets = [s for s in _combinations(range(n), len(A)) if sum(s) % n in sums]
        return _from(facets, "Sum complex on vertices Z/%dZ associated to {%s}" % (n, ", ".join(map(str, A))))

    def ShiftedComplex(self, generators):
        """The smallest complex on positive integers that has these faces and with a face every set got by making elements of it
        smaller.

        EXAMPLES::

            sage: sorted(simplicial_complexes.ShiftedComplex([[2, 3], [5]]).facets())
            [(1, 2), (1, 3), (2, 3), (4,), (5,)]
        """
        def below(top):
            def grow(start, k):
                if k == len(top):
                    yield ()
                    return
                for v in range(start, top[k] + 1):
                    for more in grow(v + 1, k + 1):
                        yield (v,) + more
            return grow(1, 0)
        faces = set()
        for g in generators:
            top = sorted(_operator.index(v) for v in g)
            if len(set(top)) != len(top) or (top and top[0] < 1):
                raise ValueError("the faces must be sets of positive integers")
            # (with a set its subsets are there too: without its first, second, ... element; by making smaller all follow)
            for k in range(len(top)):
                faces.update(below(top[k:]))
        return _from(_outermost([frozenset(f) for f in faces]) if faces else [[]])

    def FareyMap(self, p):
        """The pairs (x, y) modulo a prime p, not both 0, up to sign, with a triangle for every three that SL(2, p) takes (1, 0),
        (0, 1), (1, 1) to.

        EXAMPLES::

            sage: K = simplicial_complexes.FareyMap(11); K, K.is_pseudomanifold(), K.homology(2)
            (Simplicial complex with 60 vertices and 220 facets, True, Z)
        """
        p = _operator.index(p)
        if p < 3 or not _sa().is_prime(p):
            raise ValueError("p must be an odd prime")
        name = lambda x, y: min((x % p, y % p), (-x % p, -y % p))
        # (a matrix with columns (a, c), (b, d) takes them to its columns and their sum)
        facets = set()
        for a in range(p):
            for c in range(p):
                if a or c:
                    # the solutions (b, d) of a d - b c = 1: one of them and all multiples of (a, c) more
                    b, d = (0, pow(a, -1, p)) if a else (-pow(c, -1, p) % p, 0)
                    for t in range(p):
                        x, y = b + t * a, d + t * c
                        facets.add(frozenset((name(a, c), name(x, y), name(a + x, c + y))))
        return _from(facets)

    def _not_yet(name):
        def refuse(self, *args, **kwds):
            raise NotImplementedError("simplicial_complexes.%s is not supported yet" % name)
        refuse.__name__ = name
        refuse.__doc__ = "Not supported yet."
        return refuse

    BarnetteSphere, BrucknerGrunbaumSphere = _not_yet("BarnetteSphere"), _not_yet("BrucknerGrunbaumSphere")
    ComplexProjectivePlane, DunceHat, GenusSix = _not_yet("ComplexProjectivePlane"), _not_yet("DunceHat"), _not_yet("GenusSix")
    K3Surface, PoincareHomologyThreeSphere = _not_yet("K3Surface"), _not_yet("PoincareHomologyThreeSphere")
    QuaternionicProjectivePlane, RandomTwoSphere = _not_yet("QuaternionicProjectivePlane"), _not_yet("RandomTwoSphere")
    RudinBall, ZieglerBall = _not_yet("RudinBall"), _not_yet("ZieglerBall")
    del _not_yet


simplicial_complexes = _Catalogue()
