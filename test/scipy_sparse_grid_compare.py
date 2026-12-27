"""Compare two outputs of scipy_sparse_grid.py: compare.py REFERENCE GOT [--list CLASS] [--n COUNT]"""
import sys, re, collections


def load(p):
    d = {}
    for line in open(p, encoding="utf8"):
        parts = line.rstrip("\n").split("\t")
        if len(parts) >= 3:
            d[parts[0]] = ("\t".join(parts[1:-1]), parts[-1])
    return d


NUM = re.compile(r"[-+]?(?:\d+\.\d*(?:e[-+]?\d+)?|\d+e[-+]?\d+|\d+)")


def close(a, b):
    if NUM.sub("#", a) != NUM.sub("#", b):
        return False
    return all(abs(float(x) - float(y)) <= 2e-7 * max(abs(float(x)), abs(float(y)), 1e-300) if "float32" in a or "complex64" in a
               else abs(float(x) - float(y)) <= 4e-15 * max(abs(float(x)), abs(float(y)))
               for x, y in zip(NUM.findall(a), NUM.findall(b)))


def kind(want, got):
    (w, ww), (g, gw) = want, got
    if w == g:
        return "same" if ww == gw else "warning"
    if g[0] == "!":
        if "NotImplementedError" in g and "is not in Sagebrush" in g:
            return "refused" if w[0] == "=" else "refused, SciPy raises"
        if w[0] == "=":
            return "missing attribute" if "has no attribute" in g else "raises, SciPy returns"
        return "exception type" if w.split(":")[0] != g.split(":")[0] else "exception message"
    if w[0] == "!":
        return "returns, SciPy raises"
    if close(w, g):
        return "last digits"
    a, b = w[2:].split("|"), g[2:].split("|")
    if len(a) == len(b) == 5:
        for i, name in enumerate(["class", "dtype", "shape"]):
            if a[i] != b[i]:
                return "SILENT " + name
        if a[3] != b[3]:
            return "SILENT values"
        return "SILENT stored"
    return "SILENT other"


if __name__ == "__main__":
    want, got = load(sys.argv[1]), load(sys.argv[2])
    out = collections.defaultdict(list)
    for k, w in want.items():
        out[kind(w, got[k]) if k in got else "no output"].append(k)
    if "--list" in sys.argv:
        name = sys.argv[sys.argv.index("--list") + 1]
        n = int(sys.argv[sys.argv.index("--n") + 1]) if "--n" in sys.argv else 10**9
        for k in sorted(k for c in out if c.startswith(name) for k in out[c])[:n]:
            print(k, "\n   scipy:", *want[k], "\n   got:  ", *got.get(k, ("",)))
    else:
        print("cases", len(want))
        for c in sorted(out, key=lambda c: (-len(out[c]))):
            print("%7d  %s" % (len(out[c]), c))
