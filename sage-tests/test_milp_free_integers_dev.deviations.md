# test_milp_free_integers_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Bounds of variables in linear programs".
- All lines: integer programs that Sage doesn't answer within 8 seconds, with PPL or GLPK. Sagebrush gives the optimum, or proves that the program is unbounded or has no integer point.
