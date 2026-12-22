# Generated from ../test_polyhedron_lineality.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5)# Recession directions that generate lineality without an opposite pair.
P = Polyhedron(rays=[[_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ], [-_sage_const_1 , -_sage_const_1 ]])
print(P.is_compact(), P.n_vertices(), P.n_rays(), P.n_lines(), P.f_vector())

# Keep the extreme rays in the pointed quotient, including over QQ.
P = Polyhedron(vertices=[[_sage_const_1 /_sage_const_2 , _sage_const_2 , _sage_const_3 ]],
               rays=[[_sage_const_2 , _sage_const_2 , _sage_const_0 ], [-_sage_const_1 , -_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 ]])
print(P.n_vertices(), P.n_rays(), P.n_lines(), P.f_vector())
P = Polyhedron(lines=[[_sage_const_0 , _sage_const_0 , _sage_const_1 ]], rays=[[_sage_const_1 , _sage_const_0 , _sage_const_1 ], [-_sage_const_1 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_0 ]])
print(P.rays_list(), P.lines_list(), P.f_vector())

# Two lines with the same last nonzero coordinate need distinct pivots.
lines = [[_sage_const_1 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]]
P = Polyhedron(lines=lines, rays=[[_sage_const_1 , -_sage_const_1 , _sage_const_0 ]])
print(P.n_rays(), P.n_lines(), P.f_vector())
P = Polyhedron(lines=lines, rays=[[_sage_const_0 , _sage_const_1 , _sage_const_0 ], [_sage_const_1 , _sage_const_0 , _sage_const_0 ]],
               vertices=[[_sage_const_0 , _sage_const_0 , _sage_const_0 ], [_sage_const_1 , -_sage_const_1 , _sage_const_0 ]])
print(P.vertices_list(), P.rays_list(), P.f_vector())
P = Polyhedron(lines=[[_sage_const_0 , _sage_const_1 ]], rays=[[_sage_const_1 , _sage_const_0 ], [_sage_const_1 , _sage_const_2 ]], base_ring=RDF)
print(P.n_rays(), P.n_lines(), P.f_vector())

# Affine equations can make distinct input rows define the same facet.
P = Polyhedron(eqns=[[_sage_const_0 , _sage_const_1 , _sage_const_0 ]], ieqs=[[_sage_const_0 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]])
print(P.inequalities_list(), P.f_vector(), len(P.facets()))
eqns = [[-_sage_const_1 , _sage_const_1 , _sage_const_0 , _sage_const_1 ], [-_sage_const_2 , _sage_const_0 , _sage_const_1 , _sage_const_1 ]]
ieqs = [[_sage_const_0 , _sage_const_0 , _sage_const_0 , _sage_const_1 ], [-_sage_const_1 , _sage_const_1 , _sage_const_0 , _sage_const_2 ], [-_sage_const_3 , _sage_const_1 , _sage_const_1 , _sage_const_3 ], [_sage_const_4 , _sage_const_0 , _sage_const_0 , -_sage_const_1 ]]
for ring in [QQ, RDF]:
    P = Polyhedron(eqns=eqns, ieqs=ieqs, base_ring=ring)
    print(P.n_inequalities(), P.f_vector(), P.contains([_sage_const_1 , _sage_const_2 , _sage_const_0 ]), P.contains([-_sage_const_4 , -_sage_const_3 , _sage_const_5 ]))
P = Polyhedron(ieqs=[[_sage_const_0 , _sage_const_1 , _sage_const_0 ], [_sage_const_0 , -_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 , _sage_const_1 ], [_sage_const_0 , _sage_const_1 , _sage_const_1 ]])
print(P.inequalities_list(), P.f_vector(), len(P.facets()))