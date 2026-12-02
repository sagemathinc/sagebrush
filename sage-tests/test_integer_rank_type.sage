# rank and nullity over ZZ and QQ are Python ints at every size, like nrows and ncols
# (design/integer.md section 3; Sage 10.10 switches to Integer from 7x7: test_integer_rank_type.deviations.md)
def m(R, r, c):
    return matrix(R, r, c, [power_mod(i + 2, j + 3, 17) - 8 for i in range(r) for j in range(c)])
for R in [ZZ, QQ]:
    for r, c in [(3, 3), (5, 5), (5, 7), (8, 8)]:
        M = m(R, r, c)
        print(R, r, c, type(M.rank()), type(M.left_nullity()), type(M.nrows()), M.rank() / M.ncols())
