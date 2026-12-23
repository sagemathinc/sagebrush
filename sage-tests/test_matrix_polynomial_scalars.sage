# A polynomial beside a matrix or a vector over a number field, QQ or ZZ: scalar, sum, block and determinant
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def t(name, f):
    try:
        r = f()
        print(name, r.list() if hasattr(r, "nrows") else r)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError) as e:
        print(name, type(e).__name__)
K.<s> = QuadraticField(2); x = polygen(QQ); y = polygen(K); z = ZZ['z'].gen(); I2 = identity_matrix(2)
A = matrix([[s, 1], [2, 1/2]]); C5 = matrix([[CyclotomicField(5).gen(), 1], [0, 2]])
# the characteristic polynomial, written out
print((x*I2 - A).det(), "|", (z*I2 - A).det(), "|", (y*I2 - A).det(), "|", A.charpoly())
print((x*identity_matrix(QQ, 2) - matrix(QQ, [[1/2, 1], [3, 4]])).det())
for n, p in [("x", x), ("z", z), ("y", y)]:
    for m, M in [("A", A), ("Q", matrix(QQ, [[1/2, 1], [3, 4]])), ("Z", matrix(ZZ, [[1, 1], [3, 4]]))]:
        for k, f in [("p*M", lambda: p*M), ("M*p", lambda: M*p), ("p - M", lambda: p - M), ("M + p", lambda: M + p), ("p*I - M", lambda: p*I2 - M), ("M*(p*I)", lambda: M*(p*I2)),
                     ("augment", lambda: (p*I2).augment(M)), ("stack", lambda: M.stack(p*I2)), ("diagonal", lambda: diagonal_matrix([p, p]) - M), ("M*vector", lambda: M*vector([p, 1])), ("p*row", lambda: p*vector(M.row(0)))]:
            t(n + " " + m + " " + k, f)
for k, f in [("x*C5", lambda: x*C5), ("det(x*I - C5)", lambda: (x*I2 - C5).det())]:
    t(k, f)
# a vector or a list is no scalar beside a polynomial: it was read as an element's coordinates
for n, v in [("QQ", vector(QQ, [1/2, 1])), ("ZZ", vector(ZZ, [1, 1])), ("ZZ^4", vector(ZZ, [1, 2, 3, 4])), ("K", vector(K, [s, 1])), ("list", [1/2, 1]), ("tuple", (1/2, 1))]:
    for k, f in [("y*v", lambda: y*v), ("y + v", lambda: y + v), ("v + y", lambda: v + y), ("y - v", lambda: y - v), ("y/v", lambda: y/v), ("y % v", lambda: y % v), ("y == v", lambda: y == v)]:
        t(n + " " + k, f)
# blocks keep their subdivision lines where a number field meets QQ
Q = matrix(QQ, [[1, 2], [3, 4]])
print(block_matrix([[A, Q]])); print(block_matrix([[Q, A]])); print(block_matrix([[A, 1], [0, A]])); print(block_matrix([[A, Q]], subdivide=False))

# Lists that hold a polynomial and a number-field element, and matrices of polynomials beside a finite field's: entries stay as written.
def beside(name, f):
    try: print(name, str(f()).replace("\n", " "))
    except Exception as e: print(name, type(e).__name__)
K.<s>=QuadraticField(2); x=polygen(QQ,'x'); y=polygen(K,'y'); C.<a>=NumberField(polygen(QQ)^3-2); w=CyclotomicField(3).gen(); Y=polygen(C,'Y')
P.<g,h>=QQ[]; Q.<G,H>=K[]
beside('v1',lambda: vector([x,s]))
beside('v2',lambda: vector([y,s]))
beside('v3',lambda: vector([Y,a]))
beside('v4',lambda: vector([g,s]))
beside('v5',lambda:vector([G,s]))
beside('v6',lambda: vector([x,a]))
beside('v7',lambda:vector([g,a]))
beside('d1',lambda: matrix([[x,s],[s,x]]).det())
beside('d2',lambda: matrix([[x,1],[2,s]]).det())
beside('d3',lambda: matrix([[y,s],[s,y]]).det())
beside('d4',lambda: matrix([[Y,a],[1,Y]]).det())
beside('d5',lambda: matrix([[x,w],[w,x]]).det())
beside('d6',lambda: matrix([[g,s],[s,h]]).det())
beside('d7',lambda: matrix([[G,s],[s,H]]).det())
beside('d8',lambda: matrix([[x,a],[1,x]]).det())
beside('m1',lambda: matrix([[x,s],[s,x]]))
beside('m4',lambda: matrix([[Y,a],[1,Y]]))
beside('m8',lambda: matrix([[x,a],[1,x]]))
beside('dg',lambda: diagonal_matrix([x,s]))
beside('dg2',lambda: diagonal_matrix([Y,a]))
A=matrix(K,2,2,[1,s,0,1]); B=matrix(C,2,2,[1,a,0,1])
beside('au',lambda: A.augment(vector([y,s])))
beside('st',lambda: A.stack(vector([y,s])))
beside('mv',lambda: A*vector([y,s]))
beside('mv2',lambda: B*vector([Y,a]))
beside('au2',lambda: B.augment(vector([Y,a])))
R.<z>=GF(7)[]; W=matrix([[z,1],[0,z]]); I=identity_matrix(2)
beside('g1',lambda: GF(7)(3)*I - W)
beside('g2',lambda: W - GF(7)(3)*I)
beside('g3',lambda: (GF(7)(3)*I-W).det())
beside('g7', lambda: W*GF(7)(3))
beside('g8',lambda: matrix(GF(7),2,2,[1,2,3,4])+W)
beside('g9',lambda: z*I-matrix(GF(7),2,2,[1,2,3,4]))
R9.<v>=GF(9,'c')[]; c=R9.base_ring().gen()
beside('h4',lambda: c*I-matrix([[v,1],[0,v]]))
beside('su',lambda: vector([x,s])+vector([1,s]))
beside('sc',lambda: s*vector([x,s]))
beside('dt',lambda: vector([x,s])*vector([x,s]))
beside('dt4',lambda: vector([Y,a])*vector([Y,a]))
