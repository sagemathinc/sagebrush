"""A small printer in R's layout, for the tests only (numbers, text, lists).
The layout is read off cases.md; Rill has its own printer."""
import math
from rill_stub import *

WIDTH = 80


def digits_of(x, digits):
    """(negative, exponent, significant digits needed) of a finite number."""
    if x == 0:
        return False, 0, 1
    m, e = ("%.*e" % (digits - 1, abs(x))).split("e")
    return x < 0, int(e), len(m.replace(".", "").rstrip("0")) or 1


def format_numbers(data, digits=7):
    """Strings of one common format."""
    odd = ["NA" if x is None else "NaN" if x != x else
           ("Inf" if x > 0 else "-Inf") if math.isinf(x) else None for x in data]
    fin = [float(x) or 0.0 for x, o in zip(data, odd) if o is None]
    if fin:
        info = [digits_of(x, digits) for x in fin]
        neg = max(i[0] for i in info)
        right = max(max(0, n - 1 - e) for _, e, n in info)
        left = max(s + max(1, e + 1) for s, e, _ in info)
        fixed = left + (right + 1 if right else 0)
        man = max(n for _, _, n in info) - 1
        sci = neg + 1 + (man + 1 if man else 0) + \
            (5 if any(abs(e) >= 100 for _, e, _ in info) else 4)
        out = iter(["%.*f" % (right, x) for x in fin] if fixed <= sci else
                   ["%.*e" % (man, x) for x in fin])
    text = [o if o is not None else next(out) for o in odd]
    w = max(map(len, text), default=0)
    return [t.rjust(w) for t in text]


def format_values(v, digits, quote=True):
    if v.type == "double":
        return format_numbers(v.data, digits)
    if v.type == "character":
        t = ["NA" if x is None else '"%s"' % x if quote else x for x in v.data]
        w = max(map(len, t), default=0)
        return [x.ljust(w) for x in t]
    t = ["NA" if x is None else ("TRUE" if x else "FALSE") if v.type == "logical"
         else str(int(x)) for x in v.data]
    w = max(map(len, t), default=0)
    return [x.rjust(w) for x in t]


def vector_lines(v, digits):
    n = len(v.data)
    if not n:
        return [{"double": "numeric"}.get(v.type, v.type) + "(0)"]
    t = format_values(v, digits)
    names = v.attrs.get("names")
    if names:
        names = ["<NA>" if x is None else x for x in names.data]
        w = max(max(map(len, t)), max(map(len, names)))
        k = max(1, WIDTH // (w + 1))
        out = []
        for i in range(0, n, k):
            out += [" ".join(x.rjust(w) for x in names[i:i + k]) + " ",
                    " ".join(x.rjust(w) for x in t[i:i + k]) + " "]
        return out
    lab = len(str(n)) + 2
    k = max(1, (WIDTH - lab) // (len(t[0]) + 1))
    return [("[%d]" % (i + 1)).rjust(lab) + " " + " ".join(t[i:i + k])
            for i in range(0, n, k)]


def matrix_lines(v, digits):
    m, n = v.attrs["dim"].data
    dn = v.attrs.get("dimnames")
    rows, cols = (None if x is NULL else x.data for x in dn.data) if dn else (None, None)
    if m == 0 and n == 0:
        return ["<0 x 0 matrix>"]
    left = rows if rows is not None else ["[%d,]" % (i + 1) for i in range(m)]
    lw = max(map(len, left), default=0)
    parts = []
    for j in range(n):
        t = format_values(RVector(v.type, v.data[j * m:(j + 1) * m]), digits)
        head = "[,%d]" % (j + 1) if cols is None else cols[j]
        w = max([len(head)] + [len(x) for x in t])
        parts.append([head.rjust(w)] + [x.rjust(w) for x in t])
    out, j = [], 0
    while True:
        k, used = j, lw
        while k < n and (k == j or used + 1 + len(parts[k][0]) <= WIDTH):
            used += 1 + len(parts[k][0])
            k += 1
        for i in range(m + 1):
            out.append(" ".join([("" if i == 0 else left[i - 1]).ljust(lw)] +
                                [p[i] for p in parts[j:k]]))
        j = k
        if j >= n:
            return out if n else [x + ("     " if not i else "") * 0 for i, x in enumerate(out)]


def lines(v, digits=7, prefix=""):
    if v is NULL:
        return ["NULL"]
    if not prefix and has_class(v, "eigen"):
        return ["eigen() decomposition"] + lines(RList(v.data, {k: a for k, a in v.attrs.items() if k != "class"}), digits)
    if isinstance(v, RList):
        out = []
        names = v.attrs.get("names")
        for i, x in enumerate(v.data):
            tag = prefix + ("$" + names.data[i] if names else "[[%d]]" % (i + 1))
            out += [tag] + lines(x, digits, tag) + [""]
        known = ("names",)
    else:
        if "dim" in v.attrs and len(v.attrs["dim"].data) == 2:
            out = matrix_lines(v, digits)
        else:
            out = vector_lines(v, digits)
        known = ("names", "dim", "dimnames")
    for k, a in v.attrs.items():
        if k not in known:
            tag = 'attr(,"%s")' % k
            out += [prefix * 0 + tag] + lines(a, digits, tag)
    return out


def show(v, digits=7):
    return "\n".join(lines(v, digits)) + "\n"
