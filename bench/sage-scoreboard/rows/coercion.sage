# Coercion and parents: what parent a mixed expression lands in, conversions,
# and the errors for impossible ones.  Owner: coercion/parents/structure lead.

#@ arith-parent zz-plus-qq
parent(ZZ(1) + QQ(1)/2)
#@ arith-parent int-plus-zz
parent(int(3) + ZZ(4))
#@ arith-parent int-div-int
parent(ZZ(6) / ZZ(3))
#@ arith-parent zz-floordiv
parent(ZZ(7) // ZZ(2))
#@ arith-parent qq-plus-rr
parent(QQ(1)/3 + RR(1))
#@ arith-parent zz-times-rdf
parent(ZZ(2) * RDF(1.5))
#@ arith-parent rr-plus-cc
parent(RR(1) + CC(0, 1))
#@ arith-parent rr-prec-mix
parent(RealField(100)(1) + RealField(53)(1))
#@ arith-parent rdf-plus-rr
parent(RDF(1) + RR(1))
#@ arith-parent float-plus-qq
parent(1.5 + QQ(1)/2)
#@ arith-parent python-float-plus-zz
type(float(1.5) + ZZ(1))
#@ arith-parent zz-plus-gf
parent(ZZ(3) + GF(7)(5))
#@ arith-parent qq-plus-gf
parent(QQ(1)/2 + GF(7)(1))
#@ arith-parent gf-plus-gf-other
GF(5)(1) + GF(7)(1)
#@ arith-parent zmod-plus-zmod-other
Zmod(4)(1) + Zmod(6)(1)
#@ arith-parent zmod-plus-gf
parent(Zmod(7)(1) + GF(7)(1))
#@ arith-parent qq-plus-qqbar
parent(QQ(1)/2 + QQbar(2).sqrt())
#@ arith-parent aa-plus-qqbar
parent(AA(2).sqrt() + QQbar(-1).sqrt())
#@ arith-parent qqbar-plus-rr
parent(QQbar(2).sqrt() + RR(1))
#@ arith-parent qqbar-plus-cc
parent(QQbar(-1).sqrt() + CC(1))
#@ arith-parent nf-plus-qq
K.<a> = QuadraticField(2)
parent(a + QQ(1)/2)
#@ arith-parent nf-plus-rr
K.<a> = QuadraticField(2)
a + RR(1)
#@ arith-parent nf-two-fields
K.<a> = QuadraticField(2)
L.<b> = QuadraticField(3)
a + b
#@ arith-parent zz-plus-sr
parent(ZZ(1) + pi)
#@ arith-parent rr-plus-sr
parent(RR(1.5) + pi)
#@ arith-parent qqbar-plus-sr
parent(QQbar(2).sqrt() + x)
#@ arith-parent gf-plus-sr
GF(5)(1) + x
#@ poly-parent zz-poly-plus-qq
R.<x> = ZZ[]
parent(x + QQ(1)/2)
#@ poly-parent zz-poly-div-int
R.<x> = ZZ[]
parent(x / 2)
#@ poly-parent poly-div-poly
R.<x> = QQ[]
parent((x^2 - 1) / (x - 1))
#@ poly-parent poly-floordiv
R.<x> = QQ[]
(x^2 - 1) // (x - 1)
#@ poly-parent poly-diff-vars
R.<x> = QQ[]
S.<y> = QQ[]
parent(x + y)
#@ poly-parent poly-tower
R.<x> = QQ[]
S.<y> = R[]
parent(x + y)
#@ poly-parent poly-zz-plus-gf
R.<x> = ZZ[]
parent(x + GF(5)(1))
#@ poly-parent poly-gf-plus-poly-zz
R.<x> = GF(5)[]
S.<x> = ZZ[]
parent(R.gen() + S.gen())
#@ poly-parent poly-plus-sr
R.<t> = QQ[]
parent(t + sin(x))
#@ poly-parent multivar-plus-univar
R.<x, y> = QQ[]
S.<x> = QQ[]
parent(R.gen(1) + S.gen())
#@ poly-parent poly-eval-parent
R.<x> = ZZ[]
parent((x^2 + 1)(QQ(1)/2))
#@ poly-parent poly-eval-rr
R.<x> = QQ[]
(x^2 + 1)(RR(0.5))
#@ poly-parent poly-eval-matrix
R.<x> = QQ[]
(x^2 + 1)(matrix(QQ, [[0, 1], [-1, 0]]))
#@ matrix-parent mat-zz-times-qq
parent(matrix(ZZ, [[1, 2], [3, 4]]) * QQ(1)/2)
#@ matrix-parent mat-zz-plus-mat-qq
parent(matrix(ZZ, [[1, 2], [3, 4]]) + matrix(QQ, [[1/2, 0], [0, 1]]))
#@ matrix-parent mat-inverse-parent
parent(matrix(ZZ, [[2, 1], [1, 1]]).inverse())
#@ matrix-parent mat-inverse-zz-nonunit
parent(matrix(ZZ, [[2, 0], [0, 1]]).inverse())
#@ matrix-parent mat-times-vector
parent(matrix(ZZ, [[1, 2], [3, 4]]) * vector(QQ, [1, 1]))
#@ matrix-parent mat-gf-times-zz
parent(matrix(GF(5), [[1, 2], [3, 4]]) * 7)
#@ matrix-parent mat-incompatible
matrix(GF(5), [[1, 2], [3, 4]]) + matrix(GF(7), [[1, 2], [3, 4]])
#@ matrix-parent mat-wrong-shape
matrix(QQ, [[1, 2]]) * matrix(QQ, [[1, 2]])
#@ matrix-parent mat-rdf-times-qq
parent(matrix(RDF, [[1, 2], [3, 4]]) * matrix(QQ, [[1, 0], [0, 1]]))
#@ matrix-parent vector-zz-plus-qq
parent(vector(ZZ, [1, 2]) + vector(QQ, [1/2, 1]))
#@ matrix-parent vector-dot
parent(vector(ZZ, [1, 2]) * vector(QQ, [1/2, 1]))
#@ matrix-parent mat-det-parent
parent(matrix(ZZ, [[1, 2], [3, 4]]).det())
#@ matrix-parent mat-sr-entries
parent(matrix([[x, 1], [0, 1]]))
#@ conversion conv-qq-to-zz
ZZ(QQ(4)/2)
#@ conversion conv-qq-to-zz-fail
ZZ(QQ(1)/2)
#@ conversion conv-rr-to-zz
ZZ(RR(3.0))
#@ conversion conv-rr-to-zz-fail
ZZ(RR(3.5))
#@ conversion conv-rr-to-qq
QQ(RR(0.125))
#@ conversion conv-gf-to-zz
ZZ(GF(7)(5))
#@ conversion conv-qq-to-gf
GF(7)(QQ(1)/3)
#@ conversion conv-qq-to-gf-fail
GF(7)(QQ(1)/7)
#@ conversion conv-zmod-to-gf-other
GF(7)(Zmod(5)(3))
#@ conversion conv-str-to-zz
ZZ('123456789012345678901234567890')
#@ conversion conv-str-to-zz-base
ZZ('ff', 16)
#@ conversion conv-str-bad
ZZ('12a')
#@ conversion conv-cc-to-rr
RR(CC(2, 0))
#@ conversion conv-cc-to-rr-fail
RR(CC(2, 1))
#@ conversion conv-sr-to-qq
QQ(sqrt(4))
#@ conversion conv-sr-to-qq-fail
QQ(sqrt(2))
#@ conversion conv-sr-to-rr
RR(sqrt(2) + pi)
#@ conversion conv-sr-to-qqbar
QQbar(sqrt(2) + sqrt(3))
#@ conversion conv-sr-to-aa
AA(2^(1/3))
#@ conversion conv-sr-to-zz-fail
ZZ(x)
#@ conversion conv-poly-to-coeff
R.<x> = QQ[]
QQ(R(5))
#@ conversion conv-poly-to-coeff-fail
R.<x> = QQ[]
QQ(x + 1)
#@ conversion conv-sr-to-poly
R = PolynomialRing(QQ, 'x')
R(x^2 + 2*x + 1)
#@ conversion conv-sr-to-poly-fail
R = PolynomialRing(QQ, 'x')
R(sin(x))
#@ conversion conv-poly-change-ring
R.<x> = ZZ[]
(3*x^2 + 5).change_ring(GF(2))
#@ conversion conv-list-to-poly
QQ['x']([1, 2, 3])
#@ conversion conv-nf-to-qq
K.<a> = QuadraticField(5)
(QQ(K(3)), QQ(a^2))
#@ conversion conv-nf-to-qq-fail
K.<a> = QuadraticField(5)
QQ(a)
#@ conversion conv-qqbar-to-nf
K.<a> = QuadraticField(2)
K(QQbar(2).sqrt())
#@ conversion conv-int-overflow
int(ZZ(2)^70)
#@ conversion conv-float-of-qq
float(QQ(1)/3)
#@ conversion conv-complex-of-cc
complex(CC(1, 2))
#@ coercion-maps has-coerce-map
(QQ.has_coerce_map_from(ZZ), ZZ.has_coerce_map_from(QQ), RR.has_coerce_map_from(QQ), QQ.has_coerce_map_from(RR))
#@ coercion-maps has-coerce-map-gf
(GF(5).has_coerce_map_from(ZZ), GF(5).has_coerce_map_from(QQ), GF(25, 'a').has_coerce_map_from(GF(5)))
#@ coercion-maps has-coerce-map-poly
(QQ['x'].has_coerce_map_from(ZZ['x']), ZZ['x'].has_coerce_map_from(QQ['x']), QQ['x'].has_coerce_map_from(QQ))
#@ coercion-maps has-coerce-map-algebraic
(QQbar.has_coerce_map_from(AA), AA.has_coerce_map_from(QQbar), CC.has_coerce_map_from(QQbar), RR.has_coerce_map_from(AA))
#@ coercion-maps coerce-model-common-parent
from sage.structure.element import get_coercion_model
get_coercion_model().common_parent(ZZ, QQ, RR)
#@ coercion-maps coerce-explicit
QQ.coerce(ZZ(3))
#@ coercion-maps coerce-explicit-fail
ZZ.coerce(QQ(1)/2)
#@ coercion-maps convert-map-from
QQ.convert_map_from(ZZ)(5)
#@ parents parent-of-int
parent(5)
#@ parents parent-of-float
parent(1.5)
#@ parents parent-of-i
parent(I)
#@ parents parent-of-pi
parent(pi)
#@ parents parent-of-x
parent(x)
#@ parents parent-of-sqrt2
parent(sqrt(2))
#@ parents parent-of-sqrt4
parent(sqrt(4))
#@ parents parent-of-int-sqrt
parent(ZZ(4).sqrt())
#@ parents parent-of-int-sqrt-nonsquare
parent(ZZ(2).sqrt())
#@ parents parent-of-power-neg
parent(ZZ(2)^-1)
#@ parents parent-of-power-frac
2^(1/2)
#@ parents parent-of-list-sum
parent(sum([ZZ(1), QQ(1)/2, ZZ(3)]))
#@ parents parent-of-gcd-qq
parent(gcd(QQ(4), QQ(6)))
#@ parents parent-of-abs
(parent(abs(ZZ(-3))), parent(abs(CC(3, 4))))
#@ parents parent-of-exp-int
exp(2)
#@ parents parent-of-exp-rr
exp(RR(2))
#@ parents parent-of-log-zz
(log(ZZ(8), 2), parent(log(ZZ(8), 2)))
#@ parents parent-of-n
parent(n(pi))
#@ parents parent-of-n-digits
n(pi, digits=30)
#@ parents base-ring
[R.base_ring() for R in [QQ['x'], MatrixSpace(GF(5), 2), QuadraticField(2, 'a'), PowerSeriesRing(ZZ, 't')]]
#@ parents element-in-parent
(ZZ(2) in QQ, QQ(1)/2 in ZZ, 2.5 in QQ, sqrt(2) in RR, pi in QQbar)
#@ parents element-in-gf
(5 in GF(5), QQ(1)/2 in GF(5))
#@ parents element-in-poly-ring
R.<x> = QQ[]
(x in R, 3 in R, x in ZZ['x'])
#@ parents is-parent-of
(QQ(1) in ZZ, ZZ(1).parent() is ZZ)
#@ structure matrix-space
MatrixSpace(QQ, 2, 3)
#@ structure matrix-space-dims
M = MatrixSpace(ZZ, 2)
(M.dimension(), M.dims(), M.identity_matrix())
#@ structure vector-space
VectorSpace(GF(2), 3)
#@ structure vector-space-subspace
V = QQ^3
W = V.subspace([[1, 0, 1], [0, 1, 1]])
(W.dimension(), W.basis())
#@ structure free-module
ZZ^3
#@ structure free-module-span
M = ZZ^2
M.span([[2, 4], [6, 8]])
#@ structure vector-space-quotient-dim
V = QQ^3
W = V.subspace([[1, 1, 1]])
(V/W).dimension()
#@ structure cartesian-product
C = cartesian_product([GF(2), GF(3)])
(C.cardinality(), C((1, 2)))
#@ structure hom-ring
H = Hom(ZZ, QQ)
H
#@ structure ring-hom
R.<x> = QQ[]
f = R.hom([x + 1], R)
f(x^2)
#@ structure ring-hom-nf
K.<a> = QuadraticField(2)
f = K.hom([-a], K)
(f(a + 1), f(a)^2)
#@ structure ring-hom-gf
R.<x> = ZZ[]
f = R.hom([GF(5)(2)], GF(5))
f(x^3 + 1)
#@ structure ring-hom-bad
R.<x> = QQ[]
R.hom([QQ(2)], GF(5))
#@ structure sequences
s = Sequence([ZZ(1), QQ(1)/2])
(s, s.universe())
#@ structure sequences-mixed
Sequence([1, GF(5)(2)]).universe()
#@ structure sets-set
s = Set([3, 1, 2, 1])
(s.cardinality(), 2 in s)
#@ structure sets-union
Set([1, 2]).union(Set([2, 3]))
#@ structure range-srange
(srange(0, 1, 1/4), parent(srange(3)[0]))
#@ structure xsrange
list(xsrange(1, 10, 3))
#@ structure zz-range-in
[ZZ(i) for i in range(3)]
#@ m4-aa-into-reals aa-into-rr
RR.has_coerce_map_from(AA)
#@ m4-aa-into-reals aa-into-realfield-100
RealField(100).has_coerce_map_from(AA)
#@ m4-aa-into-reals aa-into-realfield-20
RealField(20).has_coerce_map_from(AA)
#@ m4-aa-into-reals aa-into-realfield-53-rndd
RealField(53, rnd='RNDD').has_coerce_map_from(AA)
#@ m4-aa-into-reals aa-into-rdf
RDF.has_coerce_map_from(AA)
#@ m3-rounding-modes realfield-rndd-into-rr
RR.has_coerce_map_from(RealField(53, rnd='RNDD'))
#@ m3-rounding-modes realfield-rndd-into-rdf
RDF.has_coerce_map_from(RealField(53, rnd='RNDD'))
