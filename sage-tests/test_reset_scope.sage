# reset, restore and i belong to the session: other modules' star imports leave a user's alone.
ns = {"i": 7, "reset": 8, "restore": 9}
exec("from sage.rings.integer import *\nfrom sage.rings.all import *", ns)
print(ns["i"], ns["reset"], ns["restore"])
for m in ["sage.rings.integer", "sage.symbolic.constants", "sage.calculus.all"]:
    try:
        exec("from %s import i" % m, {})
        print(m)
    except ImportError:
        print("ImportError")
exec("from sage.all import *\nfrom sage.misc.reset import reset as r2, restore as r3", ns)
print(ns["i"], ns["r2"] is ns["reset"], ns["r3"] is ns["restore"])

# A with block of assumptions ends its own only.
x, y = var('x,y')
def st():
    return sorted(map(str, assumptions()))
assume(x > 0)
with assuming(x < 10):
    forget()
print(st(), abs(x)); forget(); assume(x > 0)
with assuming(x < 10):
    forget(x > 0)
print(st()); forget(); assume(x > 0)
with assuming(x < 10):
    assume(y > 0)
print(st(), abs(y)); forget(); assume(x > 0)
with assuming(y > 0, replace=True):
    print(st()); assume(x < 5)
print(st()); forget(); assume(x > 0)
with assuming(y > 0, replace=True):
    forget()
print(st()); forget(); assume(x > 0)
with assuming(x < 10):
    with assuming(x < 5):
        print(st())
    print(st())
print(st())
