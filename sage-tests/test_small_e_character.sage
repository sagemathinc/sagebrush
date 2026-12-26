import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    z=DirichletGroup(7).gen()
    for k in [-1,0,2,7,10**60+1,Mod(3,4),Mod(7,9),Mod(11,12)]:
        print(z**k)
    for k in [QQ(2),3/2,RR(2),Mod(3,5),'2']:
        show(lambda:z**k)
    print((DirichletGroup(8).gen(1)**(-1)).order())
    print((z**Mod(1,2))==z,(z**Mod(3,4))==z)
except Exception as e:
    print(type(e).__name__, str(e))
