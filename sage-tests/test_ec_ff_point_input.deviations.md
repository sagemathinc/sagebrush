# test_ec_ff_point_input: recorded deviations from Sage 10.10
All of them are in the last group, "where we differ". `T` is the point (11/49 : 617/343 : 1) over QQ, whose coordinates have no residue at 7.
- **`E2(T)`, for a curve over GF(49):** Sage gives the infinite point of a curve over GF(7). Here a point of `E2` lies on `E2`. For the same reason `EllipticCurve(GF(7), [1, 4])(T)` prints the same text in both, but in Sage its curve is y^2 = x^3 + x + 3.
- **`E(E(4, 1), 1)`:** Sage ignores what follows a point. Here it is a TypeError, as a point isn't a coordinate.
- **`E0(None, None)`:** Sage reads None as 0. Here it is a TypeError, as `E(None, 0)` is in both.
- **`E(infinity)`:** TypeError instead of ValueError, as for any other number that isn't zero.
