# test_series_poly_ring: recorded deviations from Sage 10.10

- `R([1, O(t^2)]).resultant(Y + t)`, over QQ[[x]] and GF(7)[[x]]: 1 in Sage, which drops the last coefficient. A resultant depends on the degrees, which aren't known here: with the coefficient 0 it is 1, with t^2 it is -1 + t^3. A TypeError here.
