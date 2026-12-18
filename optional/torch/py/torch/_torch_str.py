"""A tensor's repr, ported from PyTorch 2.15.0's torch/_tensor_str.py (BSD-3-Clause, see _torch_license): the print
options, _Formatter's choice of integer, fixed or scientific form and its width, and the layout of scalars, vectors
and nested rows, summarized past the threshold; for dense CPU tensors without autograd, the only kind this package
has.  The values are read as Python numbers (tolist), as PyTorch's printer reads them."""
import math

import numpy as np


class _torch_Options:
    def __init__(self):
        self.precision = 4
        self.threshold = 1000
        self.edgeitems = 3
        self.linewidth = 80
        self.sci_mode = None


_torch_OPTS = _torch_Options()


def set_printoptions(precision=None, threshold=None, edgeitems=None, linewidth=None, profile=None, sci_mode=None):
    o = _torch_OPTS
    if profile is not None:
        if profile == "default":
            o.precision, o.threshold, o.edgeitems, o.linewidth = 4, 1000, 3, 80
        elif profile == "short":
            o.precision, o.threshold, o.edgeitems, o.linewidth = 2, 1000, 2, 80
        elif profile == "full":
            o.precision, o.threshold, o.edgeitems, o.linewidth = 4, math.inf, 3, 80
    if precision is not None:
        o.precision = precision
    if threshold is not None:
        o.threshold = threshold
    if edgeitems is not None:
        o.edgeitems = edgeitems
    if linewidth is not None:
        o.linewidth = linewidth
    o.sci_mode = sci_mode


def get_printoptions():
    o = _torch_OPTS
    return {"precision": o.precision, "threshold": o.threshold, "edgeitems": o.edgeitems, "linewidth": o.linewidth,
            "sci_mode": o.sci_mode}


class _torch_Formatter:
    def __init__(self, a, floating):
        # (a: the numpy array of the values to measure, real)
        self.floating_dtype = floating
        self.int_mode = True
        self.sci_mode = False
        self.max_width = 1
        p = _torch_OPTS.precision
        flat = a.reshape(-1)
        if not floating:
            for value in flat.tolist():
                self.max_width = max(self.max_width, len(f"{value}"))
            return
        vals = flat[np.isfinite(flat) & (flat != 0)]
        if vals.size == 0:
            return
        absd = np.abs(vals).astype(np.float64)
        mn, mx = float(absd.min()), float(absd.max())
        vs = vals.tolist()
        for value in vs:
            if value != math.ceil(value):
                self.int_mode = False
                break
        o = _torch_OPTS.sci_mode
        self.sci_mode = (mx / mn > 1000.0 or mx > 1.0e8 or mn < 1.0e-4) if o is None else o
        for value in vs:
            if self.sci_mode:
                w = len(f"{{:.{p}e}}".format(value))
            elif self.int_mode:
                w = len(f"{value:.0f}") + 1
            else:
                w = len(f"{{:.{p}f}}".format(value))
            self.max_width = max(self.max_width, w)

    def width(self):
        return self.max_width

    def format(self, value):
        p = _torch_OPTS.precision
        if self.floating_dtype:
            if self.sci_mode:
                ret = f"{{:{self.max_width}.{p}e}}".format(value)
            elif self.int_mode:
                ret = f"{value:.0f}"
                if not (math.isinf(value) or math.isnan(value)):
                    ret += "."
            else:
                ret = f"{{:.{p}f}}".format(value)
        else:
            ret = f"{value}"
        return (self.max_width - len(ret)) * " " + ret


def _torch_val(val, f1, f2):
    if f2 is None:
        return f1.format(val)
    real_str = f1.format(val.real)
    imag_str = (f2.format(val.imag) + "j").lstrip()
    return real_str + imag_str if imag_str[0] in "+-" else real_str + "+" + imag_str


def _torch_vector(a, indent, summarize, f1, f2):
    o = _torch_OPTS
    element_length = f1.width() + 2 + (f2.width() + 1 if f2 is not None else 0)
    per_line = max(1, math.floor((o.linewidth - indent) / element_length))
    if summarize and not o.edgeitems:
        data = ["..."]
    elif summarize and a.shape[0] > 2 * o.edgeitems:
        data = ([_torch_val(v, f1, f2) for v in a[:o.edgeitems].tolist()] + [" ..."]
                + [_torch_val(v, f1, f2) for v in a[-o.edgeitems:].tolist()])
    else:
        data = [_torch_val(v, f1, f2) for v in a.tolist()]
    lines = [", ".join(data[i:i + per_line]) for i in range(0, len(data), per_line)]
    return "[" + ("," + "\n" + " " * (indent + 1)).join(lines) + "]"


def _torch_nested(a, indent, summarize, f1, f2):
    if a.ndim == 0:
        return _torch_val(a.tolist(), f1, f2)
    if a.ndim == 1:
        return _torch_vector(a, indent, summarize, f1, f2)
    e = _torch_OPTS.edgeitems
    n = a.shape[0]
    if summarize and n > 2 * e:
        slices = ([_torch_nested(a[i], indent + 1, summarize, f1, f2) for i in range(e)] + ["..."]
                  + [_torch_nested(a[i], indent + 1, summarize, f1, f2) for i in range(n - e, n)])
    else:
        slices = [_torch_nested(a[i], indent + 1, summarize, f1, f2) for i in range(n)]
    return "[" + ("," + "\n" * (a.ndim - 1) + " " * (indent + 1)).join(slices) + "]"


def _torch_summarized(a):
    e = _torch_OPTS.edgeitems
    if a.ndim == 0:
        return a
    if a.ndim == 1:
        return np.concatenate((a[:e], a[-e:])) if a.shape[0] > 2 * e else a
    if not e:
        return a[tuple(slice(0, 0) for _ in range(a.ndim))]
    rows = [a[i] for i in range(e)] + [a[i] for i in range(a.shape[0] - e, a.shape[0])] if a.shape[0] > 2 * e \
        else [a[i] for i in range(a.shape[0])]
    return np.stack([_torch_summarized(r) for r in rows])


def _torch_body(a, floating, indent):
    if a.size == 0:
        return "[]"
    summarize = a.size > _torch_OPTS.threshold
    m = _torch_summarized(a) if summarize else a
    if np.iscomplexobj(a):
        return _torch_nested(a, indent, summarize, _torch_Formatter(m.real, True), _torch_Formatter(m.imag, True))
    return _torch_nested(a, indent, summarize, _torch_Formatter(m, floating), None)


def _torch_suffixes(s, suffixes, indent):
    parts = [s]
    last = len(s) - s.rfind("\n") + 1
    for suffix in suffixes:
        if last + len(suffix) + 2 > _torch_OPTS.linewidth:
            parts.append(",\n" + " " * indent + suffix)
            last = indent + len(suffix)
        else:
            parts.append(", " + suffix)
            last += len(suffix) + 2
    parts.append(")")
    return "".join(parts)


def tensor_repr(a, dtype, default_dtype):
    """repr of a tensor holding the numpy array a, of torch dtype `dtype`."""
    prefix = "tensor("
    indent = len(prefix)
    suffixes = []
    if a.size == 0:
        if a.ndim != 1:
            suffixes.append("size=" + str(tuple(a.shape)))
        if dtype is not default_dtype:
            suffixes.append("dtype=" + str(dtype))
        body = "[]"
    else:
        if not _torch_OPTS.edgeitems:
            suffixes.append("size=" + str(tuple(a.shape)))
        if dtype.name not in (default_dtype.name, "int64", "bool", "complex64" if default_dtype.name == "float32"
                              else "complex128"):
            suffixes.append("dtype=" + str(dtype))
        body = _torch_body(a, dtype.is_floating_point or dtype.is_complex, indent)
    return _torch_suffixes(prefix + body, suffixes, indent)
