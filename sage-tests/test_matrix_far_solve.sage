# rewritten from public sources: Sage 10.10 printed answers and the MPFR manual
import sys
sys.tracebacklimit = 0

def show(n, f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__, str(e))

for p, e in ((53, 131072), (64, 2097152), (64, 2^45)):
    try: F = RealField(p); x = F(2)^e
    except Exception as err:
        print(type(err).__name__, str(err))
        continue
    show((p, e, 1), lambda: matrix(F,3,2,[1,x,0,x,0,2*x]).solve_right(vector(F,[1,x,2*x])))
    show((p, e, 2), lambda: matrix(F,2,3,[1,x,x,0,x,2*x]).solve_right(vector(F,[1,x])))
    show((p, e, 3), lambda: matrix(F,3,3,[1,x,x,0,x,2*x,0,x,2*x]).solve_right(vector(F,[1,x,x])))
    show((p, e, 4), lambda: matrix(F,3,3,[1,x,x,0,x,2*x,0,x,2*x]).det())
    show((p, e, 5), lambda: matrix(F,3,3,[1,x,x,0,x,2*x,0,x,3*x]).inverse())
    show((p, e, 6), lambda: matrix(F,2,2,[1,x,0,x]).solve_right(vector(F,[1,x])))
    show((p, e, 7), lambda: matrix(F,2,2,[1,x,0,x]).eigenvalues())

for p in (53, 64):
    for e in (60000, 2097152):
        try:
            R = RealField(p)
            x = R(2)^e
            print(p, e, matrix(R, 2, [x, 1, x, 1]).solve_right(vector(R, [x, 1])))
        except Exception as err:
            print(p, e, type(err).__name__, err)

def extra():
    F = RealField(64)
    x = F(2)^(2^45)
    A = matrix(F, 3, 3, [0, 1, x, 0, 0, x, 0, 1, x])
    show('free', lambda: A.solve_right(matrix(F, 3, 2, [1,x,x,0,1,x])))
    show('unchecked', lambda: A.solve_right(vector(F, [1,x,0]), check=False))
    show('cancellation', lambda: A.solve_right(vector(F, [1,x,0])))
    C = ComplexField(64)
    z = C(0,x)
    show('complex', lambda: matrix(C, 2, 3, [1,z,0,0,z,z]).solve_right(vector(C,[1,z])))
    show('whole rows', lambda: matrix(F, 2, [x,x,1/x,2/x]).inverse())
    for mode in ('RNDN', 'RNDZ', 'RNDU', 'RNDD', 'RNDA'):
        R = RealField(8, rnd=mode)
        t = R(2)^(2^45)
        show(mode, lambda: matrix(R, 2, 3, [1,t,0,0,t,t]).solve_right(vector(R,[1,t]))[0]/t)
    H = matrix(F, 2, [1,x,0,x])
    for side in ('left','right'):
        show(side, lambda: getattr(H, 'eigenmatrix_' + side)()[1])
    # A singular matrix of order above ten with a repeated row.
    B = matrix(F, 11, 11, lambda i,j: A[min(i,2),min(j,2)] if i < 3 and j < 3 else int(i == j))
    show('large singular', B.det)
    show('large inverse', B.inverse)
    show('large solve', lambda: B.solve_right(vector(F, [1,x,1] + [0]*8))[:3])

    # An inverse that needs a separate scale on every output column.
    D = matrix(F, 9, 9, lambda i,j: (x if i%2 else 1/x) if i == j else 0)
    show('row scales', lambda: D.inverse().diagonal()[:2])
    show('lower', lambda: H.transpose().eigenmatrix_right()[1])
    show('repeated', lambda: matrix(F, 2, [1,x,0,1]).eigenvectors_left())
    # A dense rank-deficient system. The top ten rows are Vandermonde rows.
    def entry(i,j):
        return F((i%10)+1)^j * (x if j == 1 else 1)
    V = matrix(F, 11, 11, entry)
    show('dense singular', V.det)
    show('dense solve', lambda: V.solve_right(vector(F, [entry(i,1) for i in range(11)]))[:3])

    # Perturb the midpoint between zero and the smallest positive number.
    u = F(0).nextabove()
    T = matrix(F, 2, 3, [2,1,0,0,x,0])
    show('underflow', lambda: [T.solve_right(vector(F,[u,w]))[0] == u for w in (-u,u)])
    show('row residual', lambda: matrix(F, 2, 1, [1,x]).solve_right(vector(F,[1,x.nextabove()])))
    show('mixed residual', lambda: matrix(F, 3, 2, [1,x,0,1,1,x]).solve_right(vector(F,[x,1,x.nextabove()])))
    show('complex residual', lambda: matrix(C, 3, 2, [1,z,0,1,1,z]).solve_right(vector(C,[z,1,C(0,x.nextabove())])))
    # The first two rows alone give (1,0), missing the third equation.
    L = matrix(F, 3, 2, [x,1,x,F(1).nextabove(),1,1])
    b = vector(F, [x,x,2])
    show('least squares', lambda: L.solve_right(b))
    show('first rows', lambda: L.solve_right(b,check=False))
    t = F(2)^32
    E = matrix(F, 3, 2, [1,x,0,1,1,x])
    show('at tolerance', lambda: E.solve_right(vector(F,[(t-1)*x,0,(t+1)*x]))[0]/x)
    show('outside tolerance', lambda: E.solve_right(vector(F,[(t-1)*x,0,(t+4)*x]))[0]/x)
    show('imaginary residual', lambda: matrix(C, 3, 2, [1,z,0,1,1,z]).solve_right(vector(C,[z,1,C(1,x)])))
    h = F(2)^200
    show('relative rows', lambda: matrix(F, 3, 2, [h,1,h,2,1,1]).solve_right(vector(F,[h,h,2])))
    show('complex phase', lambda: matrix(C, 2, [1,z,0,x]).eigenmatrix_right()[1])

try: extra()
except Exception as err: print(type(err).__name__, str(err))
