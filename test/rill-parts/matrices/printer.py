"""A small printer for the tests: vectors on one line and matrices, as print() shows them."""
import math
from rill_stub import *


# ---- a small printer for vectors and matrices
def seven(col):
    """Common text of numbers: the fewest digits (at most 7) that show each to 7 digits."""
    ok = [v for v in col if v is not None and math.isfinite(v)]; dec = 0
    for v in ok:
        s = "%.6e" % v; m, e = s.split("e"); sig = len(m.replace("-", "").replace(".", "").rstrip("0")) or 1
        dec = max(dec, sig - 1 - int(e))
    return ["NA" if v is None else "NaN" if v != v else ("Inf" if v > 0 else "-Inf") if math.isinf(v) else "%.*f" % (dec, v) for v in col]


def texts(v, data, quote=True):
    if is_factor(v): return ["<NA>" if c is None or levels_of(v)[c - 1] is None else levels_of(v)[c - 1] for c in data]
    if v.type == "double": return seven(data)
    if v.type == "character": return ["NA" if s is None else '"%s"' % s if quote else s for s in data]
    return ["NA" if s is None else s for s in to_strings(RVector(v.type, data))]


def show(v):
    a = v.attrs
    if "dim" in a and len(a["dim"].data) == 2:
        r, c = a["dim"].data; dn = a.get("dimnames"); left = v.type == "character" or is_factor(v)
        rn, cn, title = None, None, None
        if dn:
            rn, cn = [None if e is NULL else ["<NA>" if s is None else s for s in e.data] for e in dn.data]
            if "names" in dn.attrs: title = dn.attrs["names"].data
        rows = rn or [("[%d,]" % (i + 1)).rjust(len(str(r)) + 3) for i in range(r)]; w0 = max([len(s) + 2 * bool(title) for s in rows] + [len(title[0]) if title else 0] or [0])
        if title: rows = [s.ljust(max(map(len, rows))).rjust(w0) for s in rows]
        head, lines = [(title[0] if title else "").ljust(w0)], [s.ljust(w0) for s in rows]; first = True
        for j in range(c):
            t = texts(v, v.data[j * r:(j + 1) * r]); h = cn[j] if cn else "[,%d]" % (j + 1); w = max([len(s) for s in t] + [len(h)])
            f = (lambda s: s.ljust(w)) if left else (lambda s: s.rjust(w))
            head[0] += " " + (f(h)); lines = [l + " " + f(s) for l, s in zip(lines, t)]
        out = ([" " * w0 + title[1]] if title else []) + head + lines
        if is_factor(v): out.append("Levels: " + " ".join("<NA>" if s is None else s for s in levels_of(v)))
        return "\n".join(s.rstrip() for s in out)
    t = texts(v, v.data); w = max(map(len, t)) if t else 0; names = a.get("names")
    if names is None and "dimnames" in a: names = a["dimnames"].data[0]
    if names:
        names = chr_(["<NA>" if s is None else s for s in names.data])
        w = max([w] + [len(s) for s in names.data]); return " ".join(s.rjust(w) for s in names.data) + "\n" + " ".join(s.rjust(w) for s in t)
    if not t: return {"double": "numeric(0)", "integer": "integer(0)"}.get(v.type, v.type + "(0)")
    return "[1] " + " ".join(s.rjust(w) for s in t)
