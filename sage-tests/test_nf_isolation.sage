# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    x = polygen(QQ, 'x')
    d = 10^200
    for q in (2,3,5,7,11):
        for a,b,c in ((1,0,d),(d,0,1),(d,1,1)):
            try:
                f = (a*(x-b))^2 - q*c^2
                rows = []
                for r in f.roots(AA, multiplicities=False):
                    y = a*(r-b)/c
                    rows.append((r.parent()==AA, r==0, r==None, y<0, y^2==q))
                print(q, a==1, b, rows)
            except Exception as err:
                print(type(err).__name__)
except Exception as err:
    print(type(err).__name__, str(err))
