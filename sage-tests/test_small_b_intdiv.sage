import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    for a,b in [(4,2),(7,-3),(-10,-6),(0,5),(2**100+3,19)]:
        print(a/b,parent(a/b))
    show(lambda: 3/0)
except Exception as e:
    print(type(e).__name__, str(e))
