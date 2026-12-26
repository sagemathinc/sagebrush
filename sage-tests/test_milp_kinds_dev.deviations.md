# test_milp_kinds_dev: recorded deviations from Sage 10.10
Each row differs from Sage 10.10 (Sage's output first). The reasons are in `design/sage-deviations.md`, "Bounds of variables in linear programs" and "Sums of quotient ring elements and other elements".
- Minimum `False`: Sage keeps the 7 set before. `True` counts as 1 there, so `False` is 0 here.
- Minimum `'3'` or an element of GF(7): Sage reads 3. Neither is a real number: a TypeError.
- PPL, minimum `nan`, `sqrt(2)`, `oo`, `I`: Sage stores the object and fails when the program is solved. Refused at once here.
- GLPK, minimum `oo`: Sage stores it. No number is at least infinity: a MIPSolverException, as with HiGHS in Sage.
- s of ZZ[s,u]/(s^2-2) plus i of an order: Sage raises a TypeError, but takes the same i as an element of the field. The sum over the field here.
- Over RR, a plus the a of QQ[b,a]: Sage takes the second a to b, by position. By name here: 2a.
- A fraction beside an element of a quotient by a prime ideal: Sage goes to the quotient's field of fractions, which is not available here: a TypeError.
- `c + e` with e of QQ[c,d,e]: Sage gives a polynomial over the quotient ring. Those rings are not available here: a TypeError.
- `solve` and `learn` of sage.sat.boolean_polynomials import, but Sagebrush has no SAT solver: calling them is a NotImplementedError that says so. In Sage they need an optional solver.
