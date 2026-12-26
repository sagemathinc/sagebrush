"""The faces of a polyhedron from its incidences.

Rewritten from public sources: V. Kaibel, M. E. Pfetsch, Computing the Face Lattice of
a Polytope from its Vertex-Facet Incidences, arXiv math/0106043v2 (2002), sections 2.1
and 3.3; printed answers of Sage 10.10 for the order.

A face is a set of vertices, rays and lines that contains every one on which all its
inequalities vanish. Unbounded polyhedra are treated as the cone over them: there "at
infinity" is one more row, which vanishes on the rays and lines, and only the faces
with a vertex count.

Order: by dimension upwards. Within one dimension the sets of vanishing inequalities
are compared by their largest number, then the next one, and so on; the larger comes
first. If the polyhedron is bounded and has more inequalities than vertices, the
positions of the vertices are compared instead.
"""

try:
    _count = int.bit_count
except AttributeError:
    def _count(z):
        return bin(z).count("1")


def _bits(numbers):
    z = 0
    for i in numbers:
        z |= 1 << i
    return z


def _levels(rows, full):
    """The closed sets, one level for each dimension, from the empty set up.

    rows[i] is the bit set of rows vanishing on item i, full the set of all rows.
    Each level is a dictionary: rows vanishing on the face -> items of the face."""
    levels = [{full: 0}]
    while True:
        above = {}
        for r, items in levels[-1].items():
            step = {}
            for i, z in enumerate(rows):
                if not items >> i & 1:
                    z &= r
                    step[z] = step.get(z, 0) | 1 << i
            kept = []
            for z in sorted(step, key=_count, reverse=True):
                for other in kept:
                    if z & other == z:
                        break
                else:
                    kept.append(z)
                    above[z] = items | step[z]
        if not above:
            return levels
        levels.append(above)


def proper_faces(count, vanishing, lines, dim, rays):
    """All proper nonempty faces as (frozenset of positions, dimension), in order.

    count: number of inequalities; vanishing: for each vertex, ray and line, in the
    order of the V-representation, the inequalities vanishing on it; lines, rays: the
    positions of the lines and of the rays; dim: dimension of the polyhedron. The rays
    must be told: a triangle and a half-strip have the same incidences."""
    lines = frozenset(lines)
    rays = frozenset(rays)
    places = [i for i in range(len(vanishing)) if i not in lines]
    depth = dim - len(lines)
    if depth <= 0:
        return []           # a point or an affine subspace
    bounded = not lines and not rays
    rows = [_bits(vanishing[i]) | (1 << count if i in rays else 0) for i in places]
    size = count if bounded else count + 1
    if size < len(rows):
        items = [_bits([k for k, z in enumerate(rows) if z >> i & 1]) for i in range(size)]
        levels = _levels(items, (1 << len(rows)) - 1)
        faces = [[(z, r) for r, z in level.items()] for level in reversed(levels[1:-1])]
    else:
        levels = _levels(rows, (1 << size) - 1)
        faces = [list(level.items()) for level in levels[1:-1]]
    if len(faces) != depth:
        raise ValueError("these are not the incidences of a polyhedron of this dimension")
    vertex = _bits([k for k, i in enumerate(places) if i not in rays])
    inside = (1 << count) - 1
    by_vertices = bounded and count > len(places)
    out = []
    for q, level in enumerate(faces):
        level = [(z & inside, r) for z, r in level if r & vertex]
        level.sort(key=(lambda f: f[1]) if by_vertices else None, reverse=True)
        for z, r in level:
            face = [i for k, i in enumerate(places) if r >> k & 1]
            out.append((lines.union(face), q + len(lines)))
    return out
