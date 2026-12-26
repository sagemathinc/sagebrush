"""The memory a read takes at its peak (tracemalloc, on the host's python3) against what it reserves: 200,000 values, and
sizes just past where a dict grows."""
import gc, tracemalloc
import rill_stub as R
from _rill import mem, adapt as A, values as V
from _rill.parts.one_index import one_index
peak = [0]; real = mem.Reservation.__enter__
def spy(self):
    r = real(self); peak[0] = max(peak[0], mem.open_bytes()); return r
mem.Reservation.__enter__ = spy
view, call = A._RUNNING[-1]
def go(x, *subs, **o):
    return lambda: one_index.subset(view, call, [(None, x)] + [(None, i) for i in subs] + [("drop", v) for v in o.values()])
N = 200000; _ = V.MISSING
d = [i * 1.5 for i in range(N)]; names = ["name%d" % i for i in range(N)]
m = V.RVector("double", d, {"dim": V.int_([N // 100, 100])}); a = V.RVector("double", d, {"dim": V.int_([100, 100, 20])})
an = V.RVector("double", d, {"dim": V.int_([N // 100, 10, 10]), "dimnames": V.RList([V.chr_(names[:N // 100]), V.chr_(names[:10]), V.chr_(names[:10])], None)})
t = V.RVector("integer", list(range(N)), {"dim": V.int_([N]), "dimnames": V.RList([V.chr_(names)], None), "class": V.chr_(["table"])})
ints = V.int_(list(range(1, N + 1))); mask = V.lgl([i % 2 == 0 for i in range(N)]); na = V.lgl([None if i % 3 == 0 else True for i in range(N)])
T, F = V.lgl([True]), V.lgl([False])
jobs = {"m[numbers]": go(m, ints), "m[doubles]": go(m, V.dbl([float(i) for i in range(1, N + 1)])), "m[-1]": go(m, V.int_([-1])), "m[mask]": go(m, mask), "m[mask with NA]": go(m, na), "m[TRUE]": go(m, T),
 "m[-(1:n)]": go(m, V.int_([-i for i in range(1, N + 1)])), "a[, , 1]": go(a, _, _, V.int_([1])), "a[-1, , ]": go(a, V.int_([-1]), _, _), "a[, , ]": go(a, _, _, _), "a[mask]": go(a, mask),
 "a[TRUE, TRUE, TRUE]": go(a, T, T, T), "an[-1, , ]": go(an, V.int_([-1]), _, _), "an[names, , ]": go(an, V.chr_(names[:N // 100]), _, _), "t[numbers]": go(t, ints), "t[-1]": go(t, V.int_([-1])), "t[mask]": go(t, mask),
 "t[names]": go(t, V.chr_(names)), "t[5 names]": go(t, V.chr_(names[-5:])), "m[]": go(m), "m[5]": go(m, V.int_([5])), "t[1]": go(t, V.int_([1])), "m[long mask]": go(m, V.lgl([True] * (2 * N)))}
# (an extent as long as the values, beside one of which nothing is taken: the lists of the places are there all the same)
none = V.int_([]); flags = [i % 2 == 0 for i in range(N)]
tall = V.RVector("logical", flags, {"dim": V.int_([N, 1])}); cube = V.RVector("logical", flags, {"dim": V.int_([N // 100, 100, 1])})
named = V.RVector("logical", flags, {"dim": V.int_([N, 1]), "dimnames": V.RList([V.chr_(names), V.NULL], None)})
flat = V.RVector("logical", flags, None); down = V.dbl([float(i) for i in range(1, N + 1)])
jobs.update({"tall[, 0]": go(tall, _, none), "tall[numbers, 0]": go(tall, ints, none), "tall[doubles, 0]": go(tall, down, none), "tall[-1, 0]": go(tall, V.int_([-1]), none),
 "tall[mask, 0]": go(tall, mask, none), "tall[TRUE, 0]": go(tall, T, none), "named[names, 0]": go(named, V.chr_(names), none), "cube[, , 0]": go(cube, _, _, none), "cube[TRUE, TRUE, 0]": go(cube, T, T, none),
 "tall[numbers, 1]": go(tall, ints, V.int_([1])), "tall[, 1]": go(tall, _, V.int_([1])), "named[-1, 1]": go(named, V.int_([-1]), V.int_([1])), "flat[numbers]": go(flat, ints), "flat[-1]": go(flat, V.int_([-1])),
 "flat[names]": go(flat, V.chr_(names))})
for n in (87500, 175000):
    long = V.RVector("integer", list(range(n)), {"names": V.chr_(names[:n])})
    jobs["x[names], %d" % n] = go(long, V.chr_(names[:9]))
bad = 0
for k, f in jobs.items():
    f(); gc.collect(); peak[0] = 0; tracemalloc.start(); f(); got = tracemalloc.get_traced_memory()[1]; tracemalloc.stop()
    # (a read of a few values reserves next to nothing: its lists, below 4 kB, are what every call takes)
    if got > max(peak[0], 4096):
        bad += 1
        print("%s: measured %d, reserved %d" % (k, got, peak[0]))
print("\n%s reads, %s above its reservation, %d bytes still open" % (len(jobs), bad or "none", mem.open_bytes()))
