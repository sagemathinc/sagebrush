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

# An assumption forgotten and made again inside the block ends with it.
def again(f, *a):
    forget()
    with assuming(*a):
        forget(); f()
    print(st(), abs(x), abs(y)); forget()
again(lambda: assume(x > 0), x > 0)
again(lambda: assume(x, 'integer'), x, 'integer')
again(lambda: assume(x > 0, y > 0), x > 0)
again(lambda: assume(0 < x), x > 0)
again(lambda: assume(2*x > 0), x > 0)
again(lambda: assume(x < 3), x > 0)
with assuming(x > 0):
    with assuming(y > 0):
        forget(); assume(x > 0); assume(y > 0)
    print(st())
print(st())

# sage.misc has a submodule reset, and two modules have an i of their own.
ns = {"i": 7, "reset": 8, "restore": 9}
exec("from sage.misc import *", ns)
print(ns["i"], ns["reset"].__name__, ns["restore"])
for m in ["sage.structure.factory", "sage.rings.number_field.totallyreal_data"]:
    exec("from %s import i as j\nfrom %s import *" % (m, m), ns)
    print(ns["i"], ns["j"], type(ns["i"]).__name__, ns["restore"])
