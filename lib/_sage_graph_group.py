"""The automorphism group of a graph, for _sage_graph: its own module, so that
a use of Graph does not load the permutation groups."""

from sage_permgroup import PermutationGroup, PermutationGroupElement


class GraphAutomorphisms(PermutationGroup):
    """A permutation group with graph vertices for its point labels."""

    def __init__(self, domain, generators, order=None, orbits=None):
        super().__init__(domain=range(1, len(domain) + 1))
        self._labels = domain
        self._positions = {v: i for i, v in enumerate(domain)}
        self._gens = generators
        if order is not None:
            self._cache["order"] = order
        self._orbits = None
        if orbits is not None:
            self._cache["is_transitive"] = len(orbits) <= 1
            self._orbits = tuple(tuple(part) for part in orbits)

    def __contains__(self, g):
        # Equal actions on the same vertex set can use the coordinates
        # directly. Otherwise translate moved vertices by their labels.
        if isinstance(g, PermutationGroupElement):
            parent = g.parent()
            if (isinstance(parent, GraphAutomorphisms)
                    and self._positions.keys() == parent._positions.keys() and self == parent):
                return self._contains_images(g._im)
        return super().__contains__(g)

    def gen(self, i=None):
        if i is None:
            if len(self._gens) > 1:
                raise ValueError("you must specify which generator you want")
            i = 0
        return super().gen(i)

    def _sub(self, gens):
        group = GraphAutomorphisms(self._labels, gens)
        group._ambient = self
        return group

    def stabilizer(self, point):
        if point not in self._positions:
            raise ValueError("%r does not belong to the domain" % (point,))
        return super().stabilizer(point)

    def orbits(self):
        if self._orbits is None:
            self._orbits = tuple(tuple(self._labels[i] for i in part) for part in self._q("orbits"))
        return self._orbits

    def orbit(self, point):
        for part in self.orbits():
            if point in part:
                return (point,) + tuple(v for v in part if v != point)
        raise ValueError("%s is not part of the domain" % (point,))
