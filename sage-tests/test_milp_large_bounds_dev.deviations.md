# test_milp_large_bounds_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Bounds of variables in linear programs".
- `GLPK`: Sage's GLPK refuses every fractional bound of an integer variable, also the double `3*0.1*10` just above 3 (`MIPSolverException`). The optimum here, never above a maximum or below a minimum: 0 for at most 0.999999999, and infeasible with `x == 1`; 2 for at most 2.9999999999999996.
- `4`: a real variable is at most 99999999999999.75, and equals an integer variable, or is at least $10^{14}$. Sage gives 99999999999999.0 and a MIPSolverException. 100000000000000.0 here, twice: a bound that is a double has a tolerance of $2^{-48}$ of its size, 0.36, in rows with several variables and for real variables.
- `6`: a bound given to a whole family in a copy changes the program that was copied in Sage, and the copy here.
