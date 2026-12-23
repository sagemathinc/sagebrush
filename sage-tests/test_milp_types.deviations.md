# test_milp_types: where Sagebrush differs from Sage 10.10

With `solver='GLPK'` Sage refuses an integer or binary variable that has a bound that is not an integer
(`MIPSolverException`, incorrect bounds). Sagebrush solves the program: the largest integer up to 5/2 is 2, and the
largest binary value up to 1/2 is 0. Sage's default solver gives the same values.
