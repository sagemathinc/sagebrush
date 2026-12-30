# test_polyhedron_arguments: recorded deviations from Sage 10.10

Every line of test_polyhedron_arguments.out is Sage 10.10's, but for the 21 lines named under "Row numbers". The other differences are on purpose, tested in test/ec-base-rings.test.ts.

- A coordinate or coefficient that is infinite or NaN is a ValueError. Sage 10.10 passes it to cdd, with a warning: `Polyhedron(rays=[[RDF('inf')]])` has 2 lines in a space of dimension 1, and a NaN ray or inequality is dropped or empties the polyhedron. No such data describes a polyhedron.
- `Polyhedron(eqns=..., base_ring=ZZ)` with lines succeeds when the vertex Sagebrush lists is integral. Sage lists another point of the same line and may refuse: 3x - 2y + 2 = 0 contains (0, 1, 0), which Sagebrush lists, and (-2/3, 0, 0), which Sage does.
- `h.eval(v)` and `h.contains(v)` take a list or tuple of coordinates too. Sage has only vectors and vertices, rays and lines.
- `Polyhedron(ieqs=[[]])` is an IndexError for every backend. In Sage it is one for the default backend, and a ValueError for 'cdd' and 'field'.

Not compared: which vertex, ray or inequality represents its class modulo the lines or the equations. The sets are the same.

## Row numbers

The computed side of a polyhedron is sorted here (design/sage-deviations.md, "The order of the rows of a polyhedron"), so `inequalities()[0]` of a segment typed by its vertices is another of its two inequalities than in Sage. The set of inequalities is the same.

| Lines | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `y.32` | `[[0, 0, 1], [1, 0, -1]]` | `[[1, 0, -1], [0, 0, 1]]` |
| `B.eval0` to `B.eval3`, `B.eval5` to `B.eval9`: the 2nd and 3rd value; `B.cont5.hq`, `B.cont6.hq`, `B.cont6.hz`, `B.cont7.hq`, `B.cont7.hz`, `B.cont9.hq`, `B.cont9.hz`; `B.res0.hz`, `B.res1.hz`, `B.res3.hz`, `B.res4.hz` | `hq` is x - 1/2 >= 0, `hz` is x >= 0 | `hq` is 3 - x >= 0, `hz` is 3 - x >= 0 |

With `sorted(...)` in `y.32`, and `hq` and `hz` taken as the least row instead of the first, all 479 lines are the same in both.
