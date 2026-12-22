# test_polyhedron_arguments: recorded deviations from Sage 10.10

Every line of test_polyhedron_arguments.out is Sage 10.10's. These differences are on purpose, tested in test/ec-base-rings.test.ts.

- A coordinate or coefficient that is infinite or NaN is a ValueError. Sage 10.10 passes it to cdd, with a warning: `Polyhedron(rays=[[RDF('inf')]])` has 2 lines in a space of dimension 1, and a NaN ray or inequality is dropped or empties the polyhedron. No such data describes a polyhedron.
- `Polyhedron(eqns=..., base_ring=ZZ)` with lines succeeds when the vertex Sagebrush lists is integral. Sage lists another point of the same line and may refuse: 3x - 2y + 2 = 0 contains (0, 1, 0), which Sagebrush lists, and (-2/3, 0, 0), which Sage does.
- `h.eval(v)` and `h.contains(v)` take a list or tuple of coordinates too. Sage has only vectors and vertices, rays and lines.
- `Polyhedron(ieqs=[[]])` is an IndexError for every backend. In Sage it is one for the default backend, and a ValueError for 'cdd' and 'field'.

Not compared: which vertex, ray or inequality represents its class modulo the lines or the equations. The sets are the same.
