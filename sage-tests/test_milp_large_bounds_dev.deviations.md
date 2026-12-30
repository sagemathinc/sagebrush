# test_milp_large_bounds_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Bounds of variables in linear programs".
- `GLPK`: Sage's GLPK refuses every fractional bound of an integer variable, also the double `3*0.1*10` just above 3 (`MIPSolverException`). The optimum here, never above a maximum or below a minimum: 0 for at most 0.999999999, and infeasible with `x == 1`; 2 for at most 2.9999999999999996.
- `4`: a real variable is at most 99999999999999.75, and equals an integer variable, or is at least $10^{14}$. Sage gives 99999999999999.0 and a MIPSolverException. 100000000000000.0 here, twice: a bound that is a double has a tolerance of $2^{-48}$ of its size, 0.36, in rows with several variables and for real variables.
- `6`: a bound given to a whole family in a copy changes the program that was copied in Sage, and the copy here.
- `5`, `row`, `9` with the numbers 1, 1 and 99999999999999.75: a row with one integer variable, `2*x <= 1999999999999999.0`. The largest `x` is 999999999999999, and Sage gives it. 1000000000000000.0 here: a row with doubles has a tolerance of $2^{-48}$ of their size, which reaches the next integer when the side is near $10^{14}$.
- `7`: the same tolerance for a real variable, `x <= 99999999999999.75`.
- `8` GLPK, HiGHS with `==`: `0.7*x == 2100000000` is a `MIPSolverException` in Sage, by the last bits of the doubles. The decimals have the solution 3000000000. `0.001*x <= 7000000000000.999` is 7000000000000999 in Sage and one more here, by the tolerance.
- `9`, the other two: with a constant, `200000.01 + 0.0001*x <= 200000.02`, the optimum of the decimals is 100. `<=` and `==` lose it here, as in Sage with HiGHS; `max=` and `min=` give it.
- `exact HiGHS`: rows of integers and rationals, `1/3*x >= 55249244110721/3`. The minimum is 55249244110721; Sage gives one more, or no solution for `==`, because it divides doubles. Here the optimum of the numbers as they are.
