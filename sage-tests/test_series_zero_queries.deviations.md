# test_series_zero_queries: recorded deviations from Sage 10.10

`O(y^n).sqrt()` for a Laurent series is O(y^n) in Sage, though y^4 = O(y^4) has the root y^2. A root of a series of valuation n or more has the valuation n/2 or more: here it is O(y^(n/2)), rounded up, as for power series of even n in both.
