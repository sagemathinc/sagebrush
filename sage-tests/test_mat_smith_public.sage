# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for m,n,L in [(2,3,[2,4,6,12,16,8]),(3,2,[0,6,4,2,2,4]),(2,2,[6,2,3,1]),(2,2,[-4,0,0,6]),(2,0,[]),(0,3,[])]:
    try:
        A=matrix(ZZ,m,n,L)
        D,U,V=A.smith_form()
        print(D.dimensions(),D.list(),U*A*V==D,abs(U.det()),abs(V.det()),A.elementary_divisors())
        print(A.integer_kernel().basis_matrix().list())
    except Exception as e: print(type(e).__name__,str(e))
for R in [QQ,GF(5),GF(4,'a'),GF(9,'b')]:
    try: print(matrix(R,[[2,4],[4,8]]).elementary_divisors(),matrix(R,[[3]]).elementary_divisors())
    except Exception as e: print(type(e).__name__,str(e))
try: print(matrix(QQ,[[1/2,1],[1,2]]).integer_kernel().basis_matrix().list())
except Exception as e: print(type(e).__name__,str(e))
for R in [QQ['t'],GF(5)['t']]:
    t=R.gen()
    for rows in [[[t,1],[0,t]],[[2*t,0],[0,3*t^2]],[[t,0],[0,t+1]],[[t^2,t],[t,1]],[[t,2],[t,3]]]:
        try: print(matrix(rows).elementary_divisors())
        except Exception as e: print(type(e).__name__,str(e))
for R in [QQ['t'],GF(5)['t']]:
    t=R.gen()
    for L in [[[t,t],[t+1,t]],[[2*t,1],[t^2+1,t]],[[0,t,0],[0,0,t+1]],[[0,1],[t,1]]]:
        try: print(matrix(L).elementary_divisors())
        except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(ZZ,[[1,0,0,6],[2,1,0,1],[3,1,0,7]])
    D,U,V=A.smith_form()
    print(D.list(),U*A*V==D,abs(U.det()),abs(V.det()))
except Exception as e: print(type(e).__name__,str(e))
