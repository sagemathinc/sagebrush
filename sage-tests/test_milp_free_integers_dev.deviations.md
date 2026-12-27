# test_milp_free_integers_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Bounds of variables in linear programs".
- All lines but the last: integer programs that Sage doesn't answer within 8 seconds, with PPL or GLPK. Sagebrush gives the optimum, or proves that the program is unbounded or has no integer point.
- Line 12: Sage gives `-19999900.0` with a point that misses the row by 99.5. The row's left side is an integer at all integers, so it is never 1/2: `GLPK: Problem has no feasible solution`.
