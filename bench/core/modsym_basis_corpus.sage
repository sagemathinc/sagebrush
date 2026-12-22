# The Sage-basis rule against Sage outputs: run under Sage as a black box.
# usage: sage modsym_basis_corpus.sage SHARD NSHARDS OUTFILE
import sys, time
shard, nshards, outfile = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]

def corpus():
    T = []
    # weight 2, all signs: composite and prime-power levels to 2000
    comp = [2**a for a in range(1, 11)] + [3**a * 5 for a in range(1, 6)] + [3**a for a in range(1, 7)] + \
           [5**a for a in range(1, 5)] + [7**3, 11**2 * 2, 13**2 * 3] + \
           [210, 330, 390, 420, 462, 510, 546, 570, 630, 660, 770, 840, 858, 910, 924, 990, 1001, 1020,
            1050, 1092, 1155, 1170, 1260, 1365, 1386, 1430, 1470, 1540, 1560, 1638, 1710, 1785, 1820, 1870, 1890, 1995] + \
           [500, 576, 600, 648, 720, 750, 800, 864, 900, 960, 1000, 1200, 1296, 1440, 1500, 1600, 1728, 1800, 1944, 2000]
    for N in sorted(set(n for n in comp if n <= 2000)):
        for s in [0, 1, -1]:
            T.append(("g0", N, 2, s))
    # weight 2, sign 0 at large primes
    for N in [997, 1009, 1201, 1499, 1601, 1789, 1997, 1999]:
        T.append(("g0", N, 2, 0))
        T.append(("g0", N, 2, 1))
    # higher weights at smaller levels, all signs
    for N in [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 15, 16, 18, 21, 24, 25, 27, 30, 32, 36, 45, 64]:
        for k in [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]:
            if N * k > 1100: continue
            for s in [0, 1, -1]:
                T.append(("g0", N, k, s))
    for N in [100, 120, 128, 150, 180, 210]:
        for k in [4, 6]:
            for s in [0, 1, -1]:
                T.append(("g0", N, k, s))
    # characters (eps(-1) must equal (-1)^k)
    for N in [5, 7, 8, 9, 12, 13, 15, 16, 20, 21, 25, 28, 39, 45, 63]:
        G = DirichletGroup(N)
        for ci, eps in enumerate(G):
            if eps.is_trivial(): continue
            if ci > 6: break
            for k in [2, 3, 4]:
                if eps(-1) != (-1)**k: continue
                for s in [0, 1, -1]:
                    T.append(("chi", N, k, s, ci))
    return T

def incremental():
    piv = {}
    def add(v):
        v = v.__copy__()
        for p in sorted(piv):
            c = v[p]
            if c: v -= c * piv[p]
        nz = v.nonzero_positions()
        if not nz: return False
        p = nz[0]; piv[p] = v / v[p]
        return True
    return add

def roots(m, gens, s):
    N = m.level(); k = m.weight(); n = len(gens)
    P1 = P1List(N)
    where = {(x.i, x.u % N, x.v % N): j for j, x in enumerate(gens)}
    class _P:
        @staticmethod
        def index(t):
            i, u, v = t
            uu, vv = P1.normalize(u, v)
            return where[(i, uu % N, vv % N)]
    P = _P
    par = list(range(n))
    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    def img(j, w):
        x = gens[j]; i, u, v = x.i, x.u, x.v
        t = (k - 2 - i, v % N, (-u) % N) if w == "s" else (i, (-u) % N, v % N)
        return P.index(t)
    for j in range(n):
        for w in (["s", "e"] if s else ["s"]):
            a, b = find(j), find(img(j, w))
            if a != b: par[a] = b
    return sorted(set(find(j) for j in range(n)))

T = corpus()
mine = [t for idx, t in enumerate(T) if idx % nshards == shard]
with open(outfile, "w") as out:
    for t in mine:
        t0 = time.time()
        try:
            if t[0] == "g0":
                _, N, k, s = t; m = ModularSymbols(N, k, sign=s)
            else:
                _, N, k, s, ci = t; m = ModularSymbols(DirichletGroup(N)[ci], k, sign=s)
            gens = m.manin_generators()
            want = sorted(m.manin_basis())
            add = incremental(); kept = []
            for j in reversed(roots(m, gens, s)):
                v = m(gens[j]).element()
                if v != 0 and add(v): kept.append(j)
            got = sorted(kept)
            tag = "OK" if got == want else "MISS"
            out.write("%s %s dim=%d %.1fs\n" % (tag, t, len(want), time.time() - t0))
            if tag == "MISS":
                out.write("   want %s\n   got  %s\n" % (want[:12], got[:12]))
        except Exception as e:
            out.write("ERR %s %s: %s\n" % (t, type(e).__name__, str(e)[:200]))
        out.flush()
