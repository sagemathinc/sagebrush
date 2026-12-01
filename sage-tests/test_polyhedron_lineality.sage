# Recession directions that generate lineality without an opposite pair.
P = Polyhedron(rays=[[1, 0], [0, 1], [-1, -1]])
print(P.is_compact(), P.n_vertices(), P.n_rays(), P.n_lines(), P.f_vector())

# Keep the extreme rays in the pointed quotient, including over QQ.
P = Polyhedron(vertices=[[1/2, 2, 3]],
               rays=[[2, 2, 0], [-1, -1, 0], [0, 1, 0], [0, 0, 1]])
print(P.n_vertices(), P.n_rays(), P.n_lines(), P.f_vector())
P = Polyhedron(lines=[[0, 0, 1]], rays=[[1, 0, 1], [-1, 0, 1], [0, 1, 0]])
print(P.rays_list(), P.lines_list(), P.f_vector())

# Two lines with the same last nonzero coordinate need distinct pivots.
lines = [[1, 0, 1], [0, 1, 1]]
P = Polyhedron(lines=lines, rays=[[1, -1, 0]])
print(P.n_rays(), P.n_lines(), P.f_vector())
P = Polyhedron(lines=lines, rays=[[0, 1, 0], [1, 0, 0]],
               vertices=[[0, 0, 0], [1, -1, 0]])
print(P.vertices_list(), P.rays_list(), P.f_vector())
P = Polyhedron(lines=[[0, 1]], rays=[[1, 0], [1, 2]], base_ring=RDF)
print(P.n_rays(), P.n_lines(), P.f_vector())

# Affine equations can make distinct input rows define the same facet.
P = Polyhedron(eqns=[[0, 1, 0]], ieqs=[[0, 0, 1], [0, 1, 1]])
print(P.inequalities_list(), P.f_vector(), len(P.facets()))
eqns = [[-1, 1, 0, 1], [-2, 0, 1, 1]]
ieqs = [[0, 0, 0, 1], [-1, 1, 0, 2], [-3, 1, 1, 3], [4, 0, 0, -1]]
for ring in [QQ, RDF]:
    P = Polyhedron(eqns=eqns, ieqs=ieqs, base_ring=ring)
    print(P.n_inequalities(), P.f_vector(), P.contains([1, 2, 0]), P.contains([-4, -3, 5]))
P = Polyhedron(ieqs=[[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 1, 1]])
print(P.inequalities_list(), P.f_vector(), len(P.facets()))
