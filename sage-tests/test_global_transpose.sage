# Sage 10.10. Rectangles distinguish transpose from the identity.
print(transpose(matrix(ZZ, [[2, 3, 5], [7, 11, 13]])).rows())
print(transpose(matrix(QQ, [[1/3], [2/5]])).rows())
print(transpose(matrix(GF(7), [[8, 9], [3, 4]])).rows())
print(transpose(matrix(Zmod(8), [[9, 10, 11]])).nrows())
print(transpose(matrix(RDF, [[1, 2], [3, 4]])).rows())
print(transpose(matrix(CDF, [[1+I, 2]])).list())
print(transpose(matrix(SR, [[var('t'), 2]])).list())
print(transpose(matrix(RealField(100), [[2, 3]])).ncols())
print(transpose(matrix(Zp(5), [[2, 3]])).nrows())
print(transpose(matrix(ZZ, 0, 3)).dimensions())
try:
    transpose([1, 2])
except Exception as exc:
    print(type(exc).__name__, str(exc))
