# weakref.finalize as CPython 3.14.10's: a rejected re-__init__ keeps the callback, a copy is a dead finalizer,
# peek() never exposes the stored kwargs, atexit is a flag of the live finalizer, detach, and the live finalizers run at
# normal exit in reverse order of creation. test/weakref-finalize.test.ts; the .out is CPython's.
import copy
import weakref


class C:
    pass


calls = []
keep = C()
f = weakref.finalize(keep, lambda: 10)
try:
    f.__init__(0, lambda: 20)
except TypeError as e:
    print("TypeError", e)
print("rejected init", f(), f(), f.alive)

target = C()
f = weakref.finalize(target, calls.append, 1)
g = copy.copy(f)
print("copy", g.alive, g(), f.alive)
print("copy call", f(), calls, f.alive)

c = C()
f = weakref.finalize(c, dict)
f.peek()[3]["x"] = 1
print("peek", f())

c2 = C()
f = weakref.finalize(c2, print, "never")
f.atexit = []
print("atexit", f.atexit)
d = f.detach()
print("detach", d[0] is c2, d[1] is print, d[2], d[3], f.alive, f.detach(), f.peek())
f.atexit = True
print("atexit dead", f.atexit)

live1, live2 = C(), C()
weakref.finalize(live1, print, "cleanup 1")
weakref.finalize(live2, print, "cleanup 2")
k3 = C()
skipped = weakref.finalize(k3, print, "skipped")
skipped.atexit = False
print("body")
