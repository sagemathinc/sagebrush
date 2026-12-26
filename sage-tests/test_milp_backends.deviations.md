# test_milp_backends: recorded deviations from Sage 10.10
Two lines differ from Sage 10.10. The reason is in `design/sage-deviations.md`, "Bounds of variables in linear programs".
- Maximize x with `.1*x <= .3` and `x >= 3`, the rows in both orders: Sage prints 2.9999999999999996, a little below the bound 3. The optimum 3.0 here: `.1` is 1/10 and `.3` is 3/10.
