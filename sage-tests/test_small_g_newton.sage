import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    t=QQ['t'].gen()
    f=3*t**4+t**2+9
    print(f.newton_slopes(3),f.newton_slopes(3,lengths=True))
    print((t**2*f).newton_slopes(3,lengths=True))
    print((t**2+1/9).newton_slopes(3))
    print((t**3+3*t**2+9*t).newton_slopes(3,lengths=True))
    for K in [Qp(3,10),Zp(3,10)]:
        t=K['t'].gen()
        f=3*t**4+t**2+9
        p=f.newton_polygon()
        q=(t+3).newton_polygon()
        print(p,p.parent(),p.vertices())
        print(p.slopes(),p.slopes(False),p.last_slope(),p(1/2),p(8))
        print(f.newton_slopes(),f.newton_slopes(False))
        print(p+q,p*q,q**2)
        r=p.parent()([(0,2),(2,0),(4,1)],last_slope=0)
        print(r,r.last_slope(),r(5),r.slopes())
        print(p.parent()([2,-1,2]).vertices())
        print((t**2).newton_polygon(),(t**2).newton_slopes())
        show(lambda:(t**2+O(3**1)*t+3**5).newton_polygon())
except Exception as e:
    print(type(e).__name__, str(e))
