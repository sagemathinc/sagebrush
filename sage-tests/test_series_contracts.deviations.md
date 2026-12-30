# test_series_contracts: recorded deviations from Sage 10.10

The derivative of a Laurent series O(x^n) with no known term is exactly 0 in Sage, precision +Infinity. x^n is one of the series that O(x^n) stands for, and its derivative is n*x^(n - 1): here it is O(x^(n - 1)), as for a power series in both.
