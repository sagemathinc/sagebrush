"""MATLAB's sparse matrices, for lib/_matlab.py (see its Sparse class).

A sparse matrix is stored as MATLAB stores it, in compressed sparse column
form.  An m-by-n matrix has:
- jc: n + 1 column starts;
- ir: each nonzero's row (0-based, increasing within its column);
- pr: the nonzeros (float64, complex128 or bool).
No zero is stored.  (MATLAB's sparse matrices are double, single or
logical: pr float32 or complex64 for single.)  Values are immutable: an operation makes a new one, so a
sparse matrix is never copied.

The operations here work on that storage, so they stay fast on large
matrices: construction, queries, display, indexing, and (see below) the
arithmetic and functions that keep a matrix sparse.  Any other function sees
a sparse matrix as the full matrix it stands for (_matlab's _arr and _farr
expand it), and computes what it computes on a full one.  activate() wraps
the built-in functions for that, the first time a sparse matrix is made, so
that programs without one pay nothing.
"""

import math as _math
import sys as _sys

import numpy as np

import _matlab as _m
from _matlab import Sparse, COLON, NOVAL, _err

_I = np.int64

# the most elements a sparse matrix is expanded to as a full one (2 GB of doubles)
MAX_FULL = 1 << 28

# (class-1 runtime protection, plan-matlab-nocliffs r6 section 2.8, measured
# by M1b: the largest uninterrupted NumPy element kernel, E elements, and the
# largest single allocation, A_SAFE bytes; E = min(E_TIME, A_SAFE / 32) so
# that every block holds whole chunks of every dtype and every kernel's
# output, at most 2E elements of 16 bytes, fits one call.  _matlab_lu, the
# sparse solves, imports them)
E_TIME = 1 << 14
A_SAFE = 1 << 31
E = min(E_TIME, A_SAFE // 32)
assert A_SAFE >= 32 * E

# (the first-use fix, plan r3 section 2; the coordinator's ruling of Oct 29: an authorized admission exemption for
# unmanaged allocations, NOT a safety guarantee) full() and the not-big dense solve whose whole peak need, counted as
# their admitted routes count it plus each fill's chunk transients, is at most SMALL_NEED bytes run the same chunked
# code with no capacity record, Ledger or _matlab_lu import (master never checked them either).  Larger needs, and
# the diagonal, band and LU routes, keep full admission.  No aggregate bound at this layer, as on master: the
# engine's heap limit is the backstop.  A test seam
SMALL_NEED = 1 << 22


# ------------------------------------------------------------------ storage

def _new(m, n, jc, ir, pr):
    S = Sparse.__new__(Sparse)
    S.m, S.n, S.jc, S.ir, S.pr = m, n, jc, ir, pr
    S.cap = 0
    activate()
    return S


def _cols(S):
    """each nonzero's column (0-based)"""
    return np.repeat(np.arange(S.n, dtype=_I), np.diff(S.jc))


def _keys(S):
    """each nonzero's column-major position (0-based): increasing"""
    return _cols(S) * S.m + S.ir


def _jc(cols, n):
    jc = np.zeros(n + 1, dtype=_I)
    if cols.size:
        jc[1:] = np.cumsum(np.bincount(cols, minlength=n))
    return jc


def _canon_vals(vals):
    k = vals.dtype.kind
    if k == "b":
        return vals
    single = vals.dtype.itemsize == (8 if k == "c" else 4)
    if k == "c":
        vals = vals.astype(np.complex64 if single else np.complex128)
        return np.array(vals.real) if not np.any(vals.imag) else vals
    return vals.astype(np.float32 if single else np.float64)


def _in_order(m, n, key, vals, rows=None):
    """the m-by-n sparse matrix of the values at increasing column-major positions (in these rows, if known); zeros
    dropped"""
    keep = vals != 0
    if not np.all(keep):
        key, vals, rows = key[keep], vals[keep], None if rows is None else rows[keep]
    if key.size > n:
        # (each column's start found among the positions: several times faster than their quotients, counted)
        jc = np.searchsorted(key, np.arange(n + 1, dtype=_I) * m).astype(_I)
        rows = key - np.repeat(np.arange(n, dtype=_I) * m, np.diff(jc)) if rows is None else rows
    else:
        cols = key // m if m else key
        jc, rows = _jc(cols, n), key - cols * m
    return _new(m, n, jc, np.array(rows, dtype=_I), np.array(_canon_vals(vals)))


def make(m, n, rows, cols, vals, combine="sum"):
    """an m-by-n sparse matrix from coordinates (0-based) and values: values
    at the same place summed (or-ed when logical), or with combine="last" the
    last one kept; zeros dropped"""
    rows = np.asarray(rows, dtype=_I).reshape(-1)
    cols = np.asarray(cols, dtype=_I).reshape(-1)
    vals = _canon_vals(np.asarray(vals).reshape(-1))
    if rows.size:
        key = cols * m + rows
        order = np.argsort(key, kind="stable")
        key = key[order]
        vals = vals[order]
        if key.size > 1 and np.any(key[1:] == key[:-1]):
            if combine == "last":
                last = np.ones(key.size, dtype=bool)
                last[:-1] = key[1:] != key[:-1]
                key, vals = key[last], vals[last]
            else:
                uk, inv = np.unique(key, return_inverse=True)
                dt = vals.dtype
                if vals.dtype.kind == "b":
                    vals = np.bincount(inv, weights=vals.astype(np.float64), minlength=uk.size) > 0
                elif vals.dtype.kind == "c":
                    vals = _m._cplx(np.bincount(inv, weights=vals.real, minlength=uk.size),
                                    np.bincount(inv, weights=vals.imag, minlength=uk.size))
                else:
                    vals = np.bincount(inv, weights=vals, minlength=uk.size)
                if dt in (np.float32, np.complex64):
                    # (bincount sums in double: single values stay single, each sum rounded once, #16572; a sum
                    # beyond single's range is Inf, without NumPy's overflow warning)
                    with np.errstate(over="ignore"):
                        vals = vals.astype(dt)
                key = uk
        return _in_order(m, n, key, vals)
    return _new(m, n, np.zeros(n + 1, dtype=_I), np.array(rows, dtype=_I), np.array(vals))


def from_full(v, name="sparse"):
    """a full numeric or logical matrix as a sparse one"""
    if type(v) is Sparse:
        return v
    cls = _m.class_(v)
    if cls not in ("double", "single", "logical") or not _m._isnumlike(v):
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, cls), "MATLAB:UndefinedFunction")
    a = _m._arr(v)
    if a.ndim > 2:
        raise _err("N-dimensional sparse arrays are not supported.")
    n, m = a.shape
    if a.dtype.kind == "c" and not np.any(a.imag):
        a = np.array(a.real)
    total = int(np.count_nonzero(a))
    if total == 0:
        return _new(m, n, np.zeros(n + 1, dtype=_I), np.zeros(0, dtype=_I), _canon_vals(np.zeros(0, dtype=a.dtype)))
    if total == a.size:
        # (no zero at all, cos's usual result: every row of every column)
        return _new(m, n, np.arange(n + 1, dtype=_I) * m, np.tile(np.arange(m, dtype=_I), n), _canon_vals(np.array(a.reshape(-1))))
    if a.size < 1 << 12:
        nz = np.nonzero(a)  # (stored transposed: column by column, each column's rows in order)
        return _new(m, n, _jc(nz[0].astype(_I), n), nz[1].astype(_I), _canon_vals(np.array(a[nz])))
    # (by a mask, some columns at a time: several times faster than nonzero, its index arrays and their count)
    step = min(n, max(1, (1 << 20) // m))
    rows, at = np.tile(np.arange(m, dtype=_I), step), np.arange(step * m, dtype=_I)
    jc, ir, pr = np.zeros(n + 1, dtype=_I), np.empty(total, dtype=_I), np.empty(total, dtype=a.dtype)
    p = 0
    for j in range(0, n, step):
        b = a[j:j + step].reshape(-1)
        mask = b != 0
        key = at[:b.size][mask]
        k = b.size // m
        jc[j:j + k + 1] = np.searchsorted(key, np.arange(k + 1, dtype=_I) * m) + p
        ir[p:p + key.size] = rows[:b.size][mask]
        pr[p:p + key.size] = b[mask]
        p += key.size
    return _new(m, n, jc, ir, _canon_vals(pr))


def zeros(m, n, like=None):
    """an all-zero m-by-n sparse matrix, of the class of like (a sparse matrix) or double"""
    dt = like.pr.dtype if type(like) is Sparse else np.float64
    if type(like) is Sparse and dt.kind == "c":
        # (no imaginary part to keep: real, as make's result is)
        dt = np.float32 if dt == np.complex64 else np.float64
    return _new(m, n, np.zeros(n + 1, dtype=_I), np.zeros(0, dtype=_I), np.zeros(0, dtype=dt))


def nzmax(S):
    return max(S.cap, nnz(S), 1)


def isreal(v):
    if type(v) is Sparse:
        return v.pr.dtype.kind != "c"
    return _m._arr(v).dtype.kind != "c"


def nbytes(S):
    """MATLAB's storage of a sparse matrix: its column starts, and a row index and a value for each of nzmax places"""
    return (S.n + 1) * 8 + nzmax(S) * (8 + S.pr.dtype.itemsize)


def _too_big(m, n):
    gb = m * n * 8 / 2.0 ** 30
    return _err("Requested %dx%d (%.1fGB) array exceeds maximum array size preference. Creation of arrays greater "
                "than this limit may take a long time and cause MATLAB to become unresponsive." % (m, n, gb),
                "MATLAB:array:SizeLimitExceeded")


def _full_need(S, step=None):
    """full_arr's bytes: the result, and the fill's chunk transients (a
    chunk's column numbers: an arange, a diff and a repeat of E indices)"""
    return S.m * S.n * S.pr.dtype.itemsize + 3 * (step or E) * 8


def full_arr(S):
    """the full matrix S stands for, stored as _matlab stores arrays
    (transposed): admitted against the capacity record (r6 section 2.5), its
    copy made in chunks of at most E entries; where the record can't admit
    memory (no figure, or one without the JS domains: the browser today),
    master's MAX_FULL check and fill, verbatim (ruling d2)"""
    need = _full_need(S)
    if need <= SMALL_NEED:
        # (exempt: the chunked fill _full_need counts, unadmitted; nothing imported, no capacity read)
        return _fill_full(S)
    rec = _capacity_record()
    if unmeasured_reason(rec) is not None:
        return _legacy_full_arr(S)
    import _matlab_ledger as LG

    led = LG.Ledger("A %dx%d full matrix" % (S.m, S.n), "one array", rec=rec)
    try:
        led.reserve(need, "full")
    except MemoryError as g:
        e = _too_big(S.m, S.n)
        e.record, e.need_bytes, e.limit_bytes = g.record, g.need_bytes, g.limit_bytes
        raise e
    return _fill_full(S)


def _fill_full(S):
    """S's full array (transposed), filled by chunks of at most E columns and
    E entries (as bandwidths): no call proportional to nnz"""
    a = np.zeros((S.n, S.m), dtype=S.pr.dtype)
    n, jc, ir, pr = S.n, S.jc, S.ir, S.pr
    if not pr.size:
        return a
    c0 = 0
    while c0 < n:
        lo = int(jc[c0])
        if int(jc[c0 + 1]) - lo > E:
            hi = int(jc[c0 + 1])
            for s in range(lo, hi, E):
                t = min(hi, s + E)
                a[c0, ir[s:t]] = pr[s:t]
            c0 += 1
            continue
        p = int(np.searchsorted(jc[c0:c0 + E + 1], lo + E, "right"))
        c1 = min(n, c0 + p - 1)
        hi = int(jc[c1])
        if hi > lo:
            a[np.repeat(np.arange(c0, c1, dtype=_I), np.diff(jc[c0:c1 + 1])), ir[lo:hi]] = pr[lo:hi]
        c0 = c1
    return a


# MASTER'S full_arr, kept verbatim as an interim (ruling d2, Oct 27 2026):
# where the capacity record does not cover the js-heap and js-arraybuffer
# domains, full() keeps master's fixed cap.  Registered to D0: removed, with
# MAX_FULL, when every production browser's record covers both domains
def _legacy_full_arr(S):
    if S.m * S.n > MAX_FULL:
        raise _too_big(S.m, S.n)
    a = np.zeros((S.n, S.m), dtype=S.pr.dtype)
    if S.pr.size:
        a[_cols(S), S.ir] = S.pr
    return a


def full(v):
    """full(S) as a MATLAB value"""
    if type(v) is not Sparse:
        return _m.cp(v)
    return _m._box(full_arr(v))


def islogical(S):
    return S.pr.dtype.kind == "b"


def class_(S):
    return _m._dtclass(S.pr.dtype)


def nnz(S):
    return int(S.pr.size)


def transpose(S, conj=False):
    if not S.pr.size:
        return zeros(S.n, S.m, S)
    vals = S.pr
    if conj and vals.dtype.kind == "c":
        # (a real element's imaginary part stays 0, not -0)
        vals = _m._cplx(vals.real, np.where(vals.imag == 0, 0.0, -vals.imag)).astype(vals.dtype)
    return make(S.n, S.m, _cols(S), S.ir, vals)


# ------------------------------------------------------------------ display

def blocks(S):
    """(header blocks, body blocks) of S's display"""
    d = (S.m, S.n)
    nz = nnz(S)
    kind = class_(S) if S.pr.dtype.kind != "c" else "complex " + class_(S)
    if S.m * S.n == 0:
        return ["  %s empty sparse %s %s" % (_m._dimstr(d), kind, "array" if kind == "logical" else "matrix")], []
    if S.m == 1 and S.n == 1:
        what = "sparse %s scalar" % kind
    else:
        word = _m._shape_word(d)
        what = "%s sparse %s %s" % (_m._dimstr(d), kind, "array" if kind == "logical" and word == "matrix" else word)
    if nz == 0:
        return ["  " + what], ["   All zero"]
    head = ["  " + what if S.m == S.n == 1 else "  %s (%d nonzero%s)" % (what, nz, "" if nz == 1 else "s")]
    # (each value as a full matrix of the nonzeros would show it, after its
    # (row,col): the commas in a column, the indices in fields K wide as a
    # full matrix's integers are (less one), each value ending K + W past the
    # comma, W the width of the full matrix's columns)
    rows = S.ir + 1
    cols = _cols(S) + 1
    K = 5 if max(int(np.max(rows)), int(np.max(cols))) < 1000 else 11
    vals = S.pr
    body = []
    # (under format longG and the others but short and long, each value by itself, as a column of them shows it)
    M = vals.reshape((-1, 1))
    alt = _m._alt_blocks(M, M, class_(S), nz == 1, nz, 1) if vals.dtype.kind in "fc" else None
    if alt is not None:
        shown = [x for b in alt for x in b.split("\n")]
        w = max(len(x) for x in shown)
        texts = [x.strip() for x in shown]
    elif vals.dtype.kind == "b":
        texts, w = ["1"] * nz, 4
    elif vals.dtype.kind == "c":
        f, scale = _m._fmt_complex_parts(vals.reshape((-1, 1)), nz == 1, vals.dtype == np.complex64)
        parts = [(f(z.real + 0.0), "-" if z.imag < 0 else "+", f(abs(z.imag)) if z.imag == z.imag else "NaN")
                 for z in (complex(x) for x in vals)]
        wr = max(9 if _m._format["num"] != "long" else 11 if vals.dtype == np.complex64 else 19, max(len(p[0]) for p in parts) + 2)
        wi = max(max(len(p[2]) for p in parts), len(f(1.0)) + ("e" not in f(1.0)))
        texts = ["%s %s%si" % (p[0].rjust(wr), p[1], p[2].rjust(wi)) for p in parts]
        w = wr + wi + 3 - (_m._format["num"] == "long")
        if scale:
            body.append(("%s *" % scale).rjust(12))
    else:
        nf = _m._NumFmt(vals.reshape((-1, 1)), nz == 1, _m._format["num"] == "long", vals.dtype == np.float32)
        texts = [nf.fmt(float(x)) for x in vals]
        w = nf.width
        longest = max(len(t) for t in texts)
        if longest + 2 > w:
            w = longest + 3 if nf.kind == "int" else longest + 2
        if nf.scale is not None:
            body.append(("%s *" % nf.scale_text).rjust(12))
    lines = []
    for k in range(nz):
        r = str(int(rows[k]))
        c = str(int(cols[k]))
        t = texts[k]
        lines.append("%s(%s,%s)%s" % (" " * max(0, K - 1 - len(r)), r, c, t.rjust(max(K + w - len(c) - 1, len(t) + 1))))
    body.append("\n".join(lines))
    return head, body


# ------------------------------------------------------------------ indexing

def _vec_out(dims, idims, count):
    """the dimensions of v(k) for a linear index k (as _matlab's _positions)"""
    src_vec = dims[0] == 1 or dims[1] == 1
    ivec = len(idims) == 2 and (idims[0] == 1 or idims[1] == 1)
    if src_vec and ivec and not (dims[0] == 1 and dims[1] == 1):
        return (1, count) if dims[0] == 1 else (count, 1)
    return tuple(idims)


def index_arg(a):
    """an index that is itself sparse, as the full value it stands for"""
    return full(a) if type(a) is Sparse else a


def _subscripts(args):
    """subscripts for _matlab's _ivec: a sparse logical one stays as it is, S(S > 5), and is read by its true elements"""
    return [a if type(a) is Sparse and islogical(a) else index_arg(a) for a in args]


def index(S, args):
    """S(args): always sparse, as MATLAB's (S(2,2) too)"""
    args = _subscripts(args)
    if not args:
        return S
    if len(args) == 1:
        a = args[0]
        total = S.m * S.n
        if a is COLON:
            return reshape(S, total, 1)
        idx, idims, _ = _m._ivec(a, total, -1, False)
        if idx.size == 0 and type(a) is not _m.Char and _m._isnumlike(a) and _is_scalar(a):
            # (the index is one false: 0-by-0, as a full matrix gives, _matlab's _positions)
            return zeros(0, 0, S)
        out = _vec_out((S.m, S.n), idims, idx.size)
        if len(out) > 2:
            raise _err("N-dimensional sparse arrays are not supported.")
        key = _keys(S)
        p = np.searchsorted(key, idx)
        pc = np.minimum(p, max(key.size - 1, 0))
        found = (p < key.size) & (key[pc] == idx) if key.size else np.zeros(idx.size, dtype=bool)
        k = np.nonzero(found)[0].astype(_I)
        return _in_order(out[0], out[1], k, S.pr[pc[found]])
    for k in range(2, len(args)):
        if _m._ivec(args[k], 1, k, False)[0].size != 1:
            raise _err("N-dimensional sparse arrays are not supported.")
    I = _m._ivec(args[0], S.m, 0, False)[0] if args[0] is not COLON else None
    J = _m._ivec(args[1], S.n, 1, False)[0]
    return _submatrix(S, I, J)


def _gather(S, J):
    """the nonzeros of the columns J, in order: (their indices in ir/pr, their column's place in J)"""
    starts = S.jc[J]
    counts = S.jc[J + 1] - starts
    total = int(np.sum(counts)) if counts.size else 0
    if total == 0:
        return np.zeros(0, dtype=_I), np.zeros(0, dtype=_I)
    offs = np.cumsum(counts) - counts
    e = np.arange(total, dtype=_I) - np.repeat(offs, counts) + np.repeat(starts, counts)
    return e, np.repeat(np.arange(J.size, dtype=_I), counts)


def _submatrix(S, I, J):
    """S(I, J) for 0-based index vectors (I None: every row)"""
    e, oc = _gather(S, J)
    vals = S.pr[e]
    rows = S.ir[e]
    if I is None:
        return make(S.m, J.size, rows, oc, vals)
    # each nonzero once for every place its row has in I
    order = np.argsort(I, kind="stable")
    Is = I[order]
    lo = np.searchsorted(Is, rows, side="left")
    hi = np.searchsorted(Is, rows, side="right")
    cnt = hi - lo
    tot = int(np.sum(cnt)) if cnt.size else 0
    if tot == 0:
        return zeros(I.size, J.size, S)
    offs = np.cumsum(cnt) - cnt
    place = np.arange(tot, dtype=_I) - np.repeat(offs, cnt) + np.repeat(lo, cnt)
    return make(I.size, J.size, order[place], np.repeat(oc, cnt), np.repeat(vals, cnt))


def reshape(S, m, n):
    if m * n != S.m * S.n:
        raise _err("Number of elements must not change. Use [] as one of the size inputs to automatically calculate the appropriate size for that dimension.", "MATLAB:getReshapeDims:notSameNumel")
    if n == 1 and S.pr.size == m:
        return _new(m, 1, np.array([0, m], dtype=_I), np.arange(m, dtype=_I), _canon_vals(S.pr))
    # (the positions stay in order: nothing to sort)
    return _in_order(m, n, _keys(S), S.pr)


def columns(S):
    """the values a for loop takes over S: its columns, each sparse"""
    J = np.zeros(1, dtype=_I)
    for j in range(S.n):
        J[0] = j
        yield _submatrix(S, None, J)


def truth(S):
    """S as the condition of if or while: nonempty, every element nonzero"""
    if S.m * S.n == 0 or nnz(S) != S.m * S.n:
        return False
    if S.pr.dtype.kind in "fc" and np.any(np.isnan(S.pr)):
        # (a NaN in either part of a complex value)
        raise _err("NaN's cannot be converted to logicals.", "MATLAB:nologicalnan")
    return True


# ------------------------------------------------------------------ assignment and concatenation

def _rhs_values(v, cls):
    """the values assigned into a sparse matrix of class cls, column-major"""
    c = _m.class_(v)
    if c in ("cell", "struct", "string", "function_handle") or not (_m._isnumlike(v) or type(v) is Sparse):
        raise _err("Conversion to %s from %s is not possible." % (cls, c), "MATLAB:invalidConversion")
    a = _m._farr(full(v) if type(v) is Sparse else v).reshape(-1)
    if cls == "logical":
        if a.dtype.kind == "c":
            if np.any(a.imag):
                raise _err("Complex values cannot be converted to logicals.", "MATLAB:nologicalcomplex")
            a = a.real
        if np.any(np.isnan(a)):
            raise _err("NaN's cannot be converted to logicals.", "MATLAB:nologicalnan")
        return a != 0
    return a


def assign(S, args, v):
    """S(args) = v: sparse, its class kept (complex if a complex value goes in)"""
    args = _subscripts(args)
    cls = class_(S)
    if S.m == 0 and S.n == 0 and cls == "double" and _m.class_(v) in ("single", "logical"):
        # ([] takes the class of what is assigned into it)
        cls = _m.class_(v)
        S = _zeros_of(0, 0, cls)
    vals = _rhs_values(v, cls)
    dims = (S.m, S.n)
    # (an empty matrix and a subscript that selects nothing: only the size can change)
    none = _m._empty_selection(dims, args)
    try:
        nd = _m._grow_dims(dims, args, _m._dims(v)) if none is None else _m._grow_empty(dims, none, _m._dims(v))
    except _m.MatlabError as e:
        if e.identifier == "MATLAB:indexed_matrix_cannot_be_resized":
            raise _err("In an assignment  A(I) = B, a matrix A cannot be resized.", "MATLAB:indexed_matrix_cannot_be_resized")
        raise
    while len(nd) > 2 and nd[-1] == 1:
        nd = nd[:-1]  # (S(i, j, 1) = v)
    if len(nd) > 2:
        raise _err("N-dimensional sparse arrays are not supported.")
    m, n = nd
    if none is not None:
        tk, out = np.zeros(0, dtype=_I), [0]
    elif len(args) == 1:
        a = args[0]
        if a is COLON:
            tk = np.arange(m * n, dtype=_I)
        else:
            tk, _, _ = _m._ivec(a, m * n, -1, True)
    else:
        more = [_m._ivec(args[k], 1, k, False)[0].size for k in range(2, len(args))]
        I, J = (None if a is COLON else _m._ivec(a, k, i, True)[0] for i, (a, k) in enumerate(zip(args, nd)))
        out = [m if I is None else I.size, n if J is None else J.size] + more
        if _m._prod(out) == 0:
            tk = np.zeros(0, dtype=_I)  # (nothing selected: no colon's subscripts made)
        else:
            I, J = np.arange(m, dtype=_I) if I is None else I, np.arange(n, dtype=_I) if J is None else J
            tk = (J.reshape((-1, 1)) * m + I.reshape((1, -1))).reshape(-1)
            if any(k != 1 for k in more):
                tk = np.tile(tk, _m._prod(more))
    if vals.size != 1 and vals.size != tk.size:
        if vals.size == 0 and len(args) == 1:
            raise _err("In an assignment  A(I) = B, the number of elements in B and I must be the same.",
                       "MATLAB:index_assign_element_count_mismatch")
        raise _err("Unable to perform assignment because the indices on the left side are not compatible with the size of the right side.", "MATLAB:subsassigndimmismatch")
    if vals.size > 1 and len(args) > 1:
        # (the sizes must agree but for dimensions of 1, not only the counts, as for a full matrix)
        vd = _m._dims(v)
        if [k for k in out if k != 1] != [k for k in vd if k != 1]:
            raise _err("Unable to perform assignment because the size of the left side is %s and the size of the right side is %s."
                       % ("-by-".join(str(k) for k in out), "-by-".join(str(k) for k in vd)), "MATLAB:subsassigndimmismatch")
    # the old nonzeros, where nothing is assigned, and the assigned values (the last one at a place)
    old = _cols(S) * m + S.ir
    keep = ~np.isin(old, tk) if tk.size else np.ones(old.size, dtype=bool)
    new = np.repeat(vals, tk.size) if vals.size == 1 else vals
    ov = S.pr[keep]
    if ov.dtype.kind != new.dtype.kind or ov.dtype != new.dtype:
        if cls == "logical":
            new = new.astype(bool)
        else:
            dt = np.result_type(ov.dtype if ov.size else np.float64, new.dtype)
            if dt.kind == "b":
                dt = np.float64
            # (nothing kept: no old values to convert, a complex one's imaginary part to discard)
            ov, new = ov.astype(dt) if ov.size else np.zeros(0, dtype=dt), new.astype(dt)
    keys = np.concatenate([old[keep], tk])
    allv = np.concatenate([ov, new])
    r = make(m, n, keys % m if m else keys, keys // m if m else keys, allv, combine="last")
    r = _cast(r, cls) if cls != "logical" else r
    r.cap = max(nzmax(S), nnz(r))  # (the storage lasts: an element set to zero does not release it)
    return r


def delete(S, args):
    """S(args) = []"""
    args = _subscripts(args)
    m, n = S.m, S.n
    key = _keys(S)
    if len(args) == 1:
        a = args[0]
        if a is COLON:
            return zeros(0, 0, S)
        R = np.unique(_m._del_ivec(a, m * n, -1)[0])
        if R.size == 0:
            # (nothing deleted: S keeps its size)
            return S
        keep = ~np.isin(key, R)
        k = key[keep] - np.searchsorted(R, key[keep])
        total = m * n - R.size
        if n == 1 and m != 1:
            return make(total, 1, k, np.zeros(k.size, dtype=_I), S.pr[keep])
        return make(1, total, np.zeros(k.size, dtype=_I), k, S.pr[keep])
    d = [m, n]
    which = [k for k, arg in enumerate(args) if arg is not COLON]
    if len(which) > 1:
        raise _err("A null assignment can have only one non-colon index.", "MATLAB:badnullassign")
    if not which:
        return zeros(0, n, S)
    k = which[0]
    R = np.unique(_m._del_ivec(args[k], d[k] if k < 2 else 1, k)[0])
    if R.size == 0:
        return S
    if k >= 2:
        # (the one page deleted: m-by-n-by-0)
        raise _err("N-dimensional sparse arrays are not supported.")
    rows, cols = S.ir, _cols(S)
    sub = rows if k == 0 else cols
    keep = ~np.isin(sub, R)
    sub = sub[keep] - np.searchsorted(R, sub[keep])
    if k == 0:
        return make(m - R.size, n, sub, cols[keep], S.pr[keep])
    return make(m, n - R.size, rows[keep], sub, S.pr[keep])


def cat(vals, dim):
    """[...] with a sparse part: sparse; None for cells and other containers"""
    cls = _m._cat_class(vals)
    if cls in ("cell", "struct", "string", "handle"):
        return None
    if dim > 2:
        raise _err("Dimension for sparse matrix concatenation must be <= 2.", "MATLAB:catenate:sparseDimensionBad")
    if cls in _m._INTS or cls == "char":
        raise _err("The following error occurred converting from double to %s:\nAttempt to convert to unimplemented sparse type" % cls, "MATLAB:UnableToConvert")
    parts = [v for v in vals if _m._numel(v) != 0]
    if not parts:
        dims = [_m._dims(x) for x in vals if tuple(_m._dims(x)) != (0, 0)]
        # (their sizes joined; of sizes that do not fit, 0-by-0)
        m, n = (0, 0) if not dims or not _m._empties_fit(vals, dim) else (sum(d[0] for d in dims), dims[0][1]) if dim == 1 else \
            (dims[0][0], sum(d[1] for d in dims))
        return _zeros_of(m, n, cls)
    mats = [_as_sparse(v) for v in parts]
    for A in mats[1:]:
        if (dim == 2 and A.m != mats[0].m) or (dim == 1 and A.n != mats[0].n):
            raise _err("Dimensions of arrays being concatenated are not consistent.", "MATLAB:catenate:dimensionMismatch")
    rows, cols, vs = [], [], []
    off = 0
    for A in mats:
        r, c = A.ir, _cols(A)
        rows.append(r + off if dim == 1 else r)
        cols.append(c + off if dim == 2 else c)
        vs.append(A.pr)
        off += A.m if dim == 1 else A.n
    m = off if dim == 1 else mats[0].m
    n = off if dim == 2 else mats[0].n
    allv = np.concatenate([x.astype(np.float64) if x.dtype.kind == "b" and cls != "logical" else x for x in vs]) if vs else np.zeros(0)
    r = make(m, n, np.concatenate(rows), np.concatenate(cols), allv)
    return _cast(r, cls) if cls != "logical" else r


# ------------------------------------------------------------------ arithmetic

def _is_scalar(x):
    return _m._numel(x) == 1


def _value_class(a, b, name):
    """the class of a ⊕ b with a sparse operand: double, single or logical"""
    for x in (a, b):
        if _m.class_(x) in _m._INTS:
            raise _err("Sparse integer array arithmetic operations are not supported.", "MATLAB:sparseInteger")
    return _m._arith_class(a, b, name)


def _sparse_result(name, a, b):
    """whether MATLAB keeps a ⊕ b sparse"""
    sa, sb = type(a) is Sparse, type(b) is Sparse
    if name in ("plus", "minus", "or", "xor"):
        return sa and sb
    if name == "times":
        return True
    if name in ("rdivide", "power"):
        return sa
    if name == "ldivide":
        return sb
    if name == "mtimes":
        # (with a scalar, as .*)
        return (sa and sb) or _is_scalar(a) or _is_scalar(b)
    if name == "mrdivide":
        return (sa and sb) or (sa and _is_scalar(b))
    if name == "mldivide":
        return (sa and sb) or (sb and _is_scalar(a))
    if name == "mpower":
        return sa
    return True  # comparisons, and


def _as_sparse(x):
    return x if type(x) is Sparse else from_full(x)


def _cast(S, cls):
    """S with its values in class cls (double or single; logical kept)"""
    k = S.pr.dtype.kind
    if k == "b" and cls != "logical":
        return _new(S.m, S.n, S.jc, S.ir, S.pr.astype(np.float32 if cls == "single" else np.float64))
    if cls == "single" and k in "fc" and S.pr.dtype.itemsize == (4 if k == "f" else 8) * 2:
        vals = S.pr.astype(np.complex64 if k == "c" else np.float32)
        keep = vals != 0
        if np.all(keep):
            return _new(S.m, S.n, S.jc, S.ir, vals)
        # (a value below single's range rounds to zero, and no zero is stored)
        return make(S.m, S.n, S.ir[keep], _cols(S)[keep], vals[keep])
    return S


def _fvals(S):
    """S's nonzeros as float64 or complex128"""
    v = S.pr
    if v.dtype.kind == "b":
        return v.astype(np.float64)
    return v.astype(np.complex128) if v.dtype.kind == "c" else v.astype(np.float64)


def _with(S, vals, cls):
    """S's pattern with new values (zeros dropped), in class cls"""
    vals = np.asarray(vals)
    if cls == "logical":
        vals = vals.astype(bool)
    elif cls == "single":
        vals = vals.astype(np.complex64 if vals.dtype.kind == "c" else np.float32)
    keep = vals != 0
    if np.all(keep):
        return _new(S.m, S.n, S.jc, S.ir, _canon_vals(np.array(vals)))
    return make(S.m, S.n, S.ir[keep], _cols(S)[keep], vals[keep])


def _scalar_value(x):
    a = _m._farr(x).reshape(-1)
    v = a[0]
    return complex(v) if a.dtype.kind == "c" else float(v)


def _finite(z):
    return z == z and abs(z) != _math.inf


def _union(A, B):
    """the union of two same-sized sparse matrices' patterns: (keys, A's values there, B's)"""
    ka, kb = _keys(A), _keys(B)
    keys = np.unique(np.concatenate([ka, kb]))
    va = np.zeros(keys.size, dtype=np.complex128 if A.pr.dtype.kind == "c" else np.float64)
    vb = np.zeros(keys.size, dtype=np.complex128 if B.pr.dtype.kind == "c" else np.float64)
    if ka.size:
        va[np.searchsorted(keys, ka)] = _fvals(A)
    if kb.size:
        vb[np.searchsorted(keys, kb)] = _fvals(B)
    return keys, va, vb


def _spread(s, like):
    """a sparse scalar at every element of a matrix of like's size"""
    if not s.pr.size:
        return zeros(like.m, like.n, s)
    with _m._made((like.m, like.n), 16):
        return from_full(np.full((like.n, like.m), s.pr[0]))


def complex_parts(A, B=None):
    """complex(A) and complex(A, B) of sparse matrices: sparse, and stored complex even with no imaginary part"""
    if B is None:
        S = make(A.m, A.n, A.ir, np.repeat(np.arange(A.n, dtype=np.int64), np.diff(A.jc)), _fvals(A).astype(np.complex128))
        single = class_(A) == "single"
    else:
        # (asked of the parts as given: complex storage counts, whatever the imaginary parts are)
        if A.pr.dtype.kind == "c" or B.pr.dtype.kind == "c":
            raise _m._err("complex: the real and imaginary parts must both be real when two are given.")
        if A.m * A.n == 1 and B.m * B.n != 1:
            A = _spread(A, B)
        elif B.m * B.n == 1 and A.m * A.n != 1:
            B = _spread(B, A)
        if (A.m, A.n) != (B.m, B.n):
            raise _m._err("complex: sparse real and imaginary parts must have the same size.", "MATLAB:sizeDimensionsMustMatch")
        keys, re_, im = _union(A, B)
        S = make(A.m, A.n, keys % A.m if A.m else keys, keys // A.m if A.m else keys, _m._cplx(re_, im))
        single = "single" in (class_(A), class_(B))
    if S.pr.dtype.kind != "c":
        S.pr = S.pr.astype(np.complex128)
    if single:
        S.pr = S.pr.astype(np.complex64)
        keep = S.pr != 0
        if not np.all(keep):
            # (a value below single's range is zero there, and no zero is stored)
            S = make(S.m, S.n, S.ir[keep], _cols(S)[keep], S.pr[keep])
            S.pr = S.pr.astype(np.complex64)
    return S


def _from_keys(m, n, keys, vals, cls):
    vals = np.asarray(vals)
    if cls == "logical":
        vals = vals.astype(bool)
    elif cls == "single":
        vals = vals.astype(np.complex64 if vals.dtype.kind == "c" else np.float32)
    keep = vals != 0
    keys, vals = keys[keep], vals[keep]
    return make(m, n, keys % m if m else keys, keys // m if m else keys, vals)


_ELEM = {
    "plus": _m._add, "minus": _m._sub, "times": _m._mul, "rdivide": _m._div,
    "ldivide": lambda A, B: _m._div(B, A), "power": _m._pow,
}
_CMP = {
    "eq": lambda x, y: x == y, "ne": lambda x, y: x != y, "lt": lambda x, y: x < y,
    "le": lambda x, y: x <= y, "gt": lambda x, y: x > y, "ge": lambda x, y: x >= y,
}


def _native(name, a, b, cls):
    """a ⊕ b on the sparse storage, when the result is sparse and that is exact; else None"""
    sa, sb = type(a) is Sparse, type(b) is Sparse
    same = _m._dims(a) == _m._dims(b)
    # (single by single: single arithmetic at each step, as _matlab's _elementwise does)
    mul = _m._mul_single if cls == "single" and "double" not in (_m.class_(a), _m.class_(b)) else _m._mul
    if name in ("plus", "minus") and sa and sb and same:
        rows = np.concatenate([a.ir, b.ir])
        cols = np.concatenate([_cols(a), _cols(b)])
        vb = _fvals(b)
        vals = np.concatenate([_fvals(a).astype(np.complex128) if vb.dtype.kind == "c" else _fvals(a),
                               -vb if name == "minus" else vb])
        r = make(a.m, a.n, rows, cols, vals)
        return _cast(r, cls)
    if name == "times" and (sa != sb) and _is_scalar(b if sa else a) and not (sa and sb):
        S, k = (a, b) if sa else (b, a)
        z = _scalar_value(k)
        if _finite(z):
            return _with(S, mul(_fvals(S), np.array([z])), cls)
        return None
    if name in ("rdivide", "ldivide") and (sa if name == "rdivide" else sb):
        S, k = (a, b) if name == "rdivide" else (b, a)
        if type(k) is not Sparse and _is_scalar(k):
            z = _scalar_value(k)
            if z != 0 and z == z:
                return _with(S, _m._div(_fvals(S), np.array([z])), cls)
        return None
    if name == "times" and same:
        if sa and sb:
            keys, va, vb = _union(a, b)
            return _from_keys(a.m, a.n, keys, mul(va, vb), cls)
        S, F = (a, b) if sa else (b, a)
        f = _m._farr(F).reshape(-1)
        if np.all(np.isfinite(f)):
            return _with(S, mul(_fvals(S), f[_keys(S)]), cls)
        return None
    if name == "power" and sa and type(b) is not Sparse and _is_scalar(b):
        z = _scalar_value(b)
        if type(z) is float and z > 0:
            return _with(a, _m._pow(_fvals(a), np.array([z])), cls)
        return None
    if name in _CMP:
        f = _CMP[name]
        if (sa != sb) and _is_scalar(b if sa else a):
            S, k = (a, b) if sa else (b, a)
            z = _scalar_value(k)
            z = z.real if type(z) is complex and name not in ("eq", "ne") else z
            g = f if sa else (lambda x, y: f(y, x))
            if not g(0.0, z):
                vals = _fvals(S)
                if vals.dtype.kind == "c" and name not in ("eq", "ne"):
                    vals = vals.real
                return _with(S, g(vals, z), "logical")
            return None
        if sa and sb and same and not f(0.0, 0.0):
            keys, va, vb = _union(a, b)
            if name not in ("eq", "ne"):
                va, vb = va.real, vb.real
            return _from_keys(a.m, a.n, keys, f(va, vb), "logical")
        return None
    if name == "and" and same:
        if sa and sb:
            keys, va, vb = _union(a, b)
            return _from_keys(a.m, a.n, keys, (va != 0) & (vb != 0), "logical")
        S, F = (a, b) if sa else (b, a)
        f = _m._logical_arr(F, "and").reshape(-1)
        return _with(S, f[_keys(S)], "logical")
    if name in ("or", "xor") and sa and sb and same:
        keys, va, vb = _union(a, b)
        x, y = va != 0, vb != 0
        return _from_keys(a.m, a.n, keys, (x | y) if name == "or" else (x != y), "logical")
    return None


def _full_pm(name, a, b):
    """S + F, S - F, F - S with a full matrix F the same size: full, as MATLAB
    computes it (F, or -F, with S's nonzeros added: -0 where S is zero in S - F)"""
    S, F = (a, b) if type(a) is Sparse else (b, a)
    out = _m._farr(F).astype(np.complex128 if S.pr.dtype.kind == "c" else _m._farr(F).dtype)
    if S.pr.dtype.kind == "c" and out.dtype.kind != "c":
        out = out.astype(np.complex128)
    flat = np.array(out).reshape(-1)
    k = _keys(S)
    fk = flat[k]
    sv = _fvals(S)
    if name == "plus":
        flat[k] = sv + fk
    elif type(a) is Sparse:  # S - F
        flat = -flat
        flat[k] = sv - fk
    else:  # F - S
        flat[k] = fk - sv
    return _m._box(flat.reshape(out.shape))


def binop(name, a, b):
    """a ⊕ b (an operator) with a sparse operand"""
    cls = _value_class(a, b, name) if name not in _CMP and name not in ("and", "or", "xor") else "logical"
    if name in ("and", "or", "xor"):
        for x in (a, b):
            if _m.class_(x) in ("cell", "struct", "string", "function_handle"):
                raise _err("Operator '%s' is not supported for operands of type '%s'." % (_m._OPSYM.get(name, name), _m.class_(x)))
            if type(x) is Sparse and np.any(np.isnan(_fvals(x))):
                raise _err("NaN's cannot be converted to logicals.", "MATLAB:nologicalnan")
    elif name in _CMP:
        for x in (a, b):
            if _m.class_(x) in _m._INTS:
                raise _err("Sparse integer array arithmetic operations are not supported.", "MATLAB:sparseInteger")
    keep = _sparse_result(name, a, b)
    if keep:
        r = _native(name, a, b, cls)
        if r is not None:
            return r
    if name in ("mtimes", "mrdivide", "mldivide", "mpower"):
        return _matrix_op(name, a, b, cls, keep)
    if name in ("plus", "minus") and not keep and _m._dims(a) == _m._dims(b) and not (type(a) is Sparse and type(b) is Sparse):
        return _finish(_full_pm(name, a, b), cls)
    r = _dense(name, full(a), full(b))
    return _finish(from_full(r) if keep else r, cls)


def _finish(r, cls):
    if type(r) is Sparse:
        return _cast(r, cls)
    if cls == "single" and _m.class_(r) == "double":
        a = _m._farr(r)
        return _m._canon(a.astype(np.complex64 if a.dtype.kind == "c" else np.float32))
    return r


def _dense(name, a, b):
    if name == "xor":
        return _FULL["xor"](1, a, b)
    return getattr(_m, {"and": "and_", "or": "or_"}.get(name, name))(a, b)


def _matmul(A, B):
    """A * B for 2-D values with a sparse one (neither scalar): sparse if both are"""
    if _m._dims(A)[1] != _m._dims(B)[0]:
        raise _err("Incorrect dimensions for matrix multiplication. Check that the number of columns in the first matrix matches the number of rows in the second matrix. To operate on each element of the matrix individually, use TIMES (.*) for elementwise multiplication.", "MATLAB:innerdim")
    if type(A) is Sparse and type(B) is Sparse:
        # each nonzero B(k,j) times column k of A
        e, oc = _gather(A, B.ir)
        vals = _fvals(A)[e] * _fvals(B)[oc]
        return make(A.m, B.n, A.ir[e], _cols(B)[oc], vals)
    if type(A) is Sparse:
        # (each column of B: sums over A's nonzeros, row by row, in column order)
        Bf = _m._farr(B)  # stored transposed: Bf[j] is column j
        av = _fvals(A)
        ac = _cols(A)
        cplx = av.dtype.kind == "c" or Bf.dtype.kind == "c"
        out = np.zeros((Bf.shape[0], A.m), dtype=np.complex128 if cplx else np.float64)
        for j in range(Bf.shape[0]):
            prod = av * Bf[j][ac]
            if cplx:
                out[j] = _m._cplx(np.bincount(A.ir, weights=prod.real, minlength=A.m), np.bincount(A.ir, weights=prod.imag, minlength=A.m))
            else:
                out[j] = np.bincount(A.ir, weights=prod, minlength=A.m)
        return _m._box(out)
    # full * sparse: each column of B a sum over its nonzeros
    Af = _m._farr(A)  # (n, m) stored: Af[:, i] is row i of A... (stored transposed)
    M = Af.T  # m-by-k, MATLAB orientation
    bv = _fvals(B)
    bc = _cols(B)
    cplx = bv.dtype.kind == "c" or M.dtype.kind == "c"
    out = np.zeros((B.n, M.shape[0]), dtype=np.complex128 if cplx else np.float64)
    for i in range(M.shape[0]):
        prod = M[i][B.ir] * bv
        if cplx:
            out[:, i] = _m._cplx(np.bincount(bc, weights=prod.real, minlength=B.n), np.bincount(bc, weights=prod.imag, minlength=B.n))
        else:
            out[:, i] = np.bincount(bc, weights=prod, minlength=B.n)
    return _m._box(out)


def _matrix_op(name, a, b, cls, keep):
    if name == "mtimes":
        if _is_scalar(a) or _is_scalar(b):
            r = binop("times", a, b)
            return r if keep or type(r) is not Sparse else full(r)
        return _finish(_matmul(a, b), cls)
    if name == "mrdivide" and _is_scalar(b):
        return binop("rdivide", a, b)
    if name == "mldivide" and _is_scalar(a):
        return binop("ldivide", a, b)
    if name == "mldivide" and type(a) is Sparse:
        return _finish(mldivide(a, b), cls)
    if name == "mrdivide" and type(b) is Sparse and b.m == b.n and b.n > MAX_DENSE_SOLVE:
        # (a / b is (b.' \\ a.').', by the sparse factorizations of \\: b is too large to be made full)
        if _m._dims(a)[1] != b.n:
            raise _err("Matrix dimensions must agree.", "MATLAB:dimagree")
        return _finish(_m.transpose(mldivide(_m.transpose(b), _m.transpose(a))), cls)
    if name == "mpower" and _is_scalar(b) and not _is_scalar(a):
        p = _m._farr(b).reshape(-1)[0]
        if p.imag == 0 and np.isfinite(p) and p.real == _math.floor(p.real) and p.real >= 0:
            p = p.real
            if a.m != a.n:
                raise _err("Incorrect dimensions for raising a matrix to a power. Check that the matrix is square and the power is a scalar. To operate on each element of the matrix individually, use POWER (.^) for elementwise power.")
            # (by squaring from A itself, so that A^1 is A; each product is refused for Inf or
            # NaN as mtimes's is, so an Inf in A or from an overflowing square stops it)
            R = None
            A = a
            p = int(p)
            while p:
                if p & 1:
                    if R is None:
                        R = A
                    else:
                        _m._matprod_finite(R, A)
                        R = _matmul(R, A)
                p >>= 1
                if p:
                    _m._matprod_finite(A, A)
                    A = _matmul(A, A)
            if R is None:
                k = np.arange(a.n, dtype=_I)
                R = make(a.n, a.n, k, k, np.ones(a.n))
            return _cast(R, cls)
    r = getattr(_m, name)(full(a), full(b))
    return _finish(from_full(r) if keep and _m._isnumlike(r) else r, cls)


def unop(name, a):
    """-S, +S, ~S"""
    if name == "uminus":
        if islogical(a):
            return _with(a, -_fvals(a), "double")
        return _new(a.m, a.n, a.jc, a.ir, -a.pr)
    if name == "uplus":
        return _cast(a, "double") if islogical(a) else a
    # not: true where S is zero
    vals = a.pr.real if a.pr.dtype.kind == "c" else a.pr
    if vals.dtype.kind == "f" and np.any(np.isnan(vals)):
        raise _err("NaN's cannot be converted to logicals.", "MATLAB:nologicalnan")
    if vals.size == a.m * a.n:
        return _zeros_of(a.m, a.n, "logical")  # (no zero in S, as in ~isnan(S))
    return from_full(np.logical_not(full_arr(a) != 0))


# ------------------------------------------------------------------ elementwise functions

# f(0) = 0: applied to the nonzeros alone
_ZERO_KEEPING = set("""abs sqrt sign round floor ceil fix real imag conj angle sin tan asin atan sinh tanh asinh
atanh expm1 log1p deg2rad rad2deg isnan isinf nthroot cbrt""".split())
# kept sparse, though most of their values are nonzero: computed on the full matrix
_SPARSE_FULL = set("""exp cos log log2 log10 cosh acos acosh sec csc cot asec acsc acot sech csch coth asech acsch
acoth gamma mod rem atan2 double logical single""".split())


def _elementwise_fn(name):
    f = _full_fn(name)

    def g(nargout, *args):
        if not _has_sparse(args):
            return f(nargout, *args)
        x = args[0]
        if name in _ZERO_KEEPING and len(args) == 1 and type(x) is Sparse:
            col = _m._box(np.array(x.pr.reshape((1, -1))))
            r = f(1, col)
            vals = _m._arr(r).reshape(-1)
            if vals.dtype.kind == "c":
                # (a zero imaginary part is 0, not -0)
                vals = _m._cplx(vals.real, np.where(vals.imag == 0, 0.0, vals.imag)).astype(vals.dtype)
            out = make(x.m, x.n, x.ir, _cols(x), vals) if vals.size == x.pr.size else from_full(r)
            return out
        r = _on_stored(name, f, nargout, args) if type(x) is Sparse else None
        if r is not None:
            return r
        r = f(nargout, *[full(a) if type(a) is Sparse else a for a in args])
        if type(x) is Sparse and _m._isnumlike(r) and _m.class_(r) in ("double", "single", "logical") and len(_m._dims(r)) == 2:
            return from_full(r)
        return r
    return g


# ------------------------------------------------------------------ reductions and shape

def _dim_arg(S, args):
    """sum(S), sum(S, dim), sum(S, 'all'): 1, 2, 3+ (S itself), "all"; None for other options"""
    if not args:
        return 2 if S.m == 1 else 1
    if len(args) > 1:
        return None
    a = args[0]
    if type(a) is _m.Char or type(a) is _m.Str:
        return "all" if _m._text(a).lower() == "all" else None
    if not _is_scalar(a):
        return None
    if _m._isnumlike(a) and _m._arr(a).dtype.kind == "c":
        return None  # (refused as for a full matrix)
    d = _m._scalar(a)
    if d != _math.floor(d) or d < 1:
        return None
    return int(d)


def _group_sum(groups, vals, n):
    if vals.dtype.kind == "c":
        return _m._cplx(np.bincount(groups, weights=vals.real, minlength=n), np.bincount(groups, weights=vals.imag, minlength=n))
    return np.bincount(groups, weights=vals, minlength=n)


def _reduced(S, d, vals):
    """a sum along dimension d (1, 2 or "all") as a sparse matrix"""
    k = np.arange(S.n if d == 1 else S.m if d == 2 else 1, dtype=_I)
    z = np.zeros(k.size, dtype=_I)
    if d == 1:
        return make(1, S.n, z, k, vals)
    if d == 2:
        return make(S.m, 1, k, z, vals)
    return make(1, 1, z, z, vals)


def _stored(S, d):
    """how many nonzeros (NaN among them) each column (d = 1), each row (2) or all of S ("all") has: without a look at
    each where the column starts, or a matrix without zeros, tell it"""
    if d == "all":
        return np.array([S.pr.size], dtype=_I)
    if d == 1:
        return np.diff(S.jc)
    if S.pr.size == S.m * S.n:
        return np.full(S.m, S.n, dtype=_I)
    return np.bincount(S.ir, minlength=S.m)


def sum_(S, d):
    v = _fvals(S)
    if islogical(S):
        r = _reduced(S, d, _stored(S, d).astype(np.float64))
    elif d == "all":
        r = _reduced(S, d, np.array([_group_sum(np.zeros(v.size, dtype=_I), v, 1)[0]]))
    else:
        r = _reduced(S, d, _group_sum(_cols(S) if d == 1 else S.ir, v, S.n if d == 1 else S.m))
    return _cast(r, "single" if class_(S) == "single" else "double")


def _single_sums(S, d):
    """a single S's sums, added in single as sum's page says of the default outtype, in the order of the elements"""
    v = S.pr
    if d == "all":
        g, size = np.zeros(v.size, dtype=_I), 1
    else:
        g, size = (_cols(S), S.n) if d == 1 else (S.ir, S.m)
    if d == 2:
        v = v[np.argsort(g, kind="stable")]
    count = np.bincount(g, minlength=size)
    out = np.zeros(size, dtype=v.dtype)
    if v.size:
        at = np.cumsum(count) - count
        left = np.nonzero(count)[0]
        with np.errstate(over="ignore", invalid="ignore"):
            if left.size * 8 < v.size:
                # (few long sums: each by itself)
                for j in left.tolist():
                    out[j] = np.add.accumulate(v[at[j]:at[j] + count[j]])[-1]
            else:
                # (many short ones: every sum's next term at once)
                k = 0
                while left.size:
                    out[left] = out[left] + v[at[left] + k]
                    k += 1
                    left = left[count[left] > k]
    return _reduced(S, d, out)


def _not_nan(v):
    """the stored values that are not NaN: a complex value is NaN when either part is"""
    if v.dtype.kind == "c":
        return ~(np.isnan(v.real) | np.isnan(v.imag))
    return ~np.isnan(v) if v.dtype.kind == "f" else np.ones(v.size, dtype=bool)


def anyall(S, d, is_all):
    v = S.pr
    if is_all:
        # (a NaN counts as nonzero)
        return _reduced(S, d, _stored(S, d) == (S.m * S.n if d == "all" else S.m if d == 1 else S.n))
    if v.dtype.kind == "b" or np.all(_not_nan(v)):
        return _reduced(S, d, _stored(S, d) > 0)
    nz = _not_nan(v)
    if d == "all":
        g, size = np.zeros(v.size, dtype=_I), 1
    else:
        g, size = (_cols(S), S.n) if d == 1 else (S.ir, S.m)
    return _reduced(S, d, np.bincount(g[nz], minlength=size) > 0)


def diag_(S, k=0):
    k = int(k)
    if S.m == 1 or S.n == 1:
        # a vector: the matrix with it on diagonal k
        n = S.m * S.n + abs(k)
        p = _keys(S)
        return make(n, n, p + max(-k, 0), p + max(k, 0), S.pr)
    rows, cols = S.ir, _cols(S)
    on = (cols - rows) == k
    length = max(0, min(S.m + min(k, 0), S.n - max(k, 0)))
    r = rows[on] - max(-k, 0)
    return make(length, 1, r, np.zeros(r.size, dtype=_I), S.pr[on])


def tri(S, k, lower):
    rows, cols = S.ir, _cols(S)
    keep = (cols - rows <= k) if lower else (cols - rows >= k)
    return make(S.m, S.n, rows[keep], cols[keep], S.pr[keep])


def kron_(A, B):
    A, B = _as_sparse(A), _as_sparse(B)
    na, nb = A.pr.size, B.pr.size
    ra, ca = np.repeat(A.ir, nb), np.repeat(_cols(A), nb)
    rb, cb = np.tile(B.ir, na), np.tile(_cols(B), na)
    vals = np.repeat(_fvals(A), nb) * np.tile(_fvals(B), na)
    r = make(A.m * B.m, A.n * B.n, ra * B.m + rb, ca * B.n + cb, vals)
    return r if not (islogical(A) and islogical(B)) else r


def repmat_(S, r, c):
    if r == 0 or c == 0 or not S.pr.size:
        return zeros(S.m * r, S.n * c, S)
    rows, cols = S.ir, _cols(S)
    k = S.pr.size
    br = np.repeat(np.arange(r, dtype=_I), k)
    allr = np.tile(rows, r) + br * S.m
    allc = np.tile(cols, r)
    vals = np.tile(S.pr, r)
    bc = np.repeat(np.arange(c, dtype=_I), allr.size)
    return make(S.m * r, S.n * c, np.tile(allr, c), np.tile(allc, c) + bc * S.n, np.tile(vals, c))


def flip(S, lr):
    rows, cols = S.ir, _cols(S)
    if lr:
        return make(S.m, S.n, rows, S.n - 1 - cols, S.pr)
    return make(S.m, S.n, S.m - 1 - rows, cols, S.pr)


def _size_list(args):
    """reshape's sizes: (m, n), one of them [] for 'whatever fits'"""
    if len(args) == 1:
        d = [float(x) for x in _m._arr(args[0]).reshape(-1)]
        return d
    out = []
    for a in args:
        out.append(None if _m._numel(a) == 0 else float(_m._scalar(a)))
    return out


def _reshape_b(nargout, S, *args):
    if type(S) is not Sparse:
        return _SPARSE_OUT_FN["reshape"](nargout, S, *args)
    d = _size_list(args)
    if len(d) > 2:
        if all(x == 1 for x in d[2:] if x is not None) and None not in d[2:]:
            d = d[:2]
        else:
            raise _err("N-D sparse arrays are not supported.", "MATLAB:reshape:sparseNDmatrix")
    total = S.m * S.n
    if d.count(None) > 1:
        raise _err("Only one size input can be [].")
    d = [x if x is None else _m._int_arg(x, "size") for x in d]
    if None in d:
        known = [x for x in d if x is not None]
        other = int(known[0]) if known else 1
        d = [total // other if x is None else int(x) for x in d]
    return reshape(S, int(d[0]), int(d[1]))


def _sum_b(nargout, x, *args):
    if type(x) is Sparse:
        d = _dim_arg(x, args)
        if not args and x.m == 0 and x.n == 0:
            # (sum of a 0-by-0 matrix is the 1-by-1 0, as dense sum([]) is; down the first
            # dimension it would be 1-by-0)
            d = "all"
        if d is not None:
            # (along a higher dimension each element alone, a logical one as a double)
            return _cast(x, "single" if class_(x) == "single" else "double") if d not in (1, 2, "all") else \
                _single_sums(x, d) if class_(x) == "single" else sum_(x, d)
    return _SPARSE_OUT_FN["sum"](nargout, x, *args)


def _anyall_b(is_all):
    name = "all" if is_all else "any"

    def g(nargout, x, *args):
        if len(args) > 1:
            raise _m._err("Too many input arguments.", "MATLAB:TooManyInputs")
        if type(x) is Sparse:
            d = _dim_arg(x, args)
            if d is not None:
                if d not in (1, 2, "all"):
                    # (each element alone: any ignores a NaN, all counts it as nonzero)
                    if islogical(x):
                        return x
                    return _with(x, x.pr != 0 if is_all else (x.pr != 0) & _not_nan(x.pr), "logical")
                if not args and x.m == x.n == 0:
                    # (any's and all's pages: a scalar for a 0-by-0 matrix)
                    d = "all"
                return anyall(x, d, is_all)
        return _SPARSE_OUT_FN[name](nargout, x, *args)
    return g


def _mean_b(nargout, x, *args):
    if type(x) is Sparse and x.m * x.n:
        d = _dim_arg(x, args)
        if d in (1, 2, "all"):
            n = x.m if d == 1 else x.n if d == 2 else x.m * x.n
            return binop("rdivide", sum_(x, d), float(n))
    return _SPARSE_OUT_FN["mean"](nargout, x, *args)


def _diag_b(nargout, x, k=0.0):
    if type(x) is Sparse:
        return diag_(x, _m._int_arg(k))
    return _SPARSE_OUT_FN["diag"](nargout, x, k)


def _tri_b(lower):
    name = "tril" if lower else "triu"

    def g(nargout, x, k=0.0):
        if type(x) is Sparse:
            return tri(x, _m._int_arg(k), lower)
        return _SPARSE_OUT_FN[name](nargout, x, k)
    return g


def _kron_b(nargout, a, b):
    if type(a) is Sparse or type(b) is Sparse:
        for x in (a, b):
            if _m.class_(x) in _m._INTS:
                raise _err("Sparse integer array arithmetic operations are not supported.", "MATLAB:sparseInteger")
        r = kron_(a, b)
        return _cast(r, _m._arith_class(a, b, "times")) if not (islogical(r) and False) else r
    return _FULL["kron"](nargout, a, b)


def _repmat_b(nargout, x, *args):
    if type(x) is Sparse:
        if len(args) == 1:
            d = [_m._int_arg(float(v)) for v in _m._arr(args[0]).reshape(-1)]
            d = d * 2 if len(d) == 1 else d
        else:
            d = [_m._int_arg(a) for a in args]
        if len(d) == 2 or all(v == 1 for v in d[2:]):
            return repmat_(x, max(d[0], 0), max(d[1], 0))
    return _SPARSE_OUT_FN["repmat"](nargout, x, *args)


def _flip_b(lr):
    name = "fliplr" if lr else "flipud"

    def g(nargout, x):
        if type(x) is Sparse:
            return flip(x, lr)
        return _FULL[name](nargout, x)
    return g


def _flipdim_b(nargout, x, dim=None):
    """flip(S, dim): a sparse matrix stays sparse, flipped along its rows or columns (its first non-singleton dimension
    by default), unchanged along a higher dimension (audit B1363)"""
    if type(x) is Sparse:
        d = _m._int_arg(dim) if dim is not None else (2 if x.m == 1 else 1)
        if d < 1:
            raise _err("Dimension argument must be a positive integer scalar within indexing range.")
        return x if d > 2 else flip(x, d == 2)
    return _FULL["flip"](nargout, x) if dim is None else _FULL["flip"](nargout, x, dim)


# built-ins MATLAB keeps sparse, computed on the full matrix: which of their
# outputs are sparse (the others, such as max's indices, full)
_SPARSE_OUT = {
    "prod": (0,), "cumsum": (0,), "cumprod": (0,), "max": (0,), "min": (0,), "median": (0,), "std": (0,),
    "var": (0,), "dot": (0,), "circshift": (0,), "rot90": (0,), "permute": (0,), "squeeze": (0,),
    "blkdiag": (0,), "sort": (0,), "unique": (0,), "sum": (0,), "any": (0,), "all": (0,), "mean": (0,),
    "diag": (0,), "tril": (0,), "triu": (0,), "repmat": (0,), "reshape": (0,),
    "sortrows": (0,), "repelem": (0,), "fftshift": (0,), "ifftshift": (0,), "bounds": (0, 1),
    "inv": (0,), "lu": (0, 1, 2), "chol": (0,), "qr": (0, 1),
}
_SPARSE_OUT_FN = {}
# (of these, the ones _matlab_sparse_large computes on the stored elements)
_STORED = set("max min prod sum circshift rot90 permute squeeze dot sort unique".split())


def _on_stored(name, f, nargout, args):
    """the result computed on the stored elements, so that a large matrix is never made full; None where it isn't"""
    import _matlab_sparse_large

    return _matlab_sparse_large.native(name, f, nargout, args)


def _keeps_sparse(name, args):
    """whether the matrix computed on is sparse: a sparse size, dimension, order or spacing alone gives a full result"""
    if name in ("max", "min", "dot", "cross"):
        # (max(A, [], dim): the [] is no operand)
        return _has_sparse(args[:1] if name in ("max", "min") and len(args) > 2 and _m._numel(args[1]) == 0 else args[:2])
    if name in ("trapz", "cumtrapz") and (len(args) == 3 or len(args) == 2 and not (_is_scalar(args[1]) and _m._numel(args[0]) > 1)):
        return type(args[1]) is Sparse  # (after the spacing or the points)
    return type(args[0]) is Sparse


def _chol_partial_rows(R11, S, q, lower):
    """[R, p] = chol(S) of a sparse S that is not positive definite: MATLAB's chol page
    gives R as q-by-n (n-by-q for 'lower'), q = p-1, so that the first q rows and the
    first q columns of R'*R agree with S's (L*L' with L's for 'lower'); the dense kernel
    returns only the q-by-q block, so the rest is R11' \\ S(1:q, q+1:n)"""
    A = _m._mat(full(S))
    n = A.shape[0]
    T = _m._mat(R11)[:q, :q] if q else np.zeros((0, 0))
    if lower:
        T = np.conj(T.T)  # (the upper factor of L11*L11', the lower triangle of S read)
        A12 = np.conj(A[q:, :q].T)
    else:
        A12 = A[:q, q:]
    dt = np.result_type(T.dtype, A12.dtype, np.float64)
    R = np.zeros((q, n), dtype=dt)
    if q:
        R[:, :q] = T
        R[:, q:] = np.linalg.solve(np.conj(T.T).astype(dt), A12.astype(dt))
    out = np.conj(R.T) if lower else R
    # (single kept; _finish takes the stored orientation, the transpose of MATLAB's)
    return _m._finish(_m._contig(out.T), "single") if _m.class_(R11) == "single" else _m._unmat(out)


def _sparse_out(name):
    f = _full_fn(name)
    which = _SPARSE_OUT[name]

    def g(nargout, *args):
        if not _has_sparse(args):
            return f(nargout, *args)
        r = _on_stored(name, f, nargout, args) if name in _STORED else None
        if r is not None:
            return r
        r = f(nargout, *[full(a) if type(a) is Sparse else a for a in args])
        if name == "chol" and type(r) is list and len(r) == 2 and float(r[1]) > 0:
            lower = len(args) > 1 and _m._istext(args[1]) and _m._text(args[1]) == "lower"
            r = [_chol_partial_rows(r[0], args[0], int(float(r[1])) - 1, lower), r[1]]
        keep = which
        if name == "lu" and any(_m._istext(a) and _m._text(a).lower() == "vector" for a in args):
            keep = (0, 1)  # (a permutation vector is full)
        elif name == "qr" and len(args) > 1 and type(args[1]) is not Sparse and not _m._istext(args[1]) \
                and not _m._qr_econ_flag(args[1]):
            keep = (1,)  # ([C, R] = qr(S, B): C = Q'*B is full for a full B)
        return _sparse_results(r, keep) if _keeps_sparse(name, args) else r
    return g


def _sparse_results(r, keep):
    """a full built-in's results, those numbered in keep made sparse"""
    multi = type(r) is list
    outs = r if multi else [r]
    outs = [from_full(o) if k in keep and _m._isnumlike(o) and _m.class_(o) in ("double", "single", "logical")
            and len(_m._dims(o)) == 2 else o for k, o in enumerate(outs)]
    return outs if multi else outs[0]


def blkdiag_b(nargout, *args):
    """blkdiag(A, B, ...): the matrices along the diagonal; sparse if one is"""
    if not args:
        return np.zeros((0, 0))
    mats = []
    for a in args:
        if not (_m._isnumlike(a) or type(a) is Sparse) or len(_m._dims(a)) > 2:
            raise _err("Inputs must be 2-D numeric or logical arrays.")
        mats.append(_as_sparse(a) if _m.class_(a) in ("double", "single", "logical") else from_full(_m._farr(a)))
    rows, cols, vals = [], [], []
    m = n = 0
    for A in mats:
        rows.append(A.ir + m)
        cols.append(_cols(A) + n)
        vals.append(_fvals(A))
        m += A.m
        n += A.n
    r = make(m, n, np.concatenate(rows), np.concatenate(cols), np.concatenate(vals))
    cls = "single" if any(_m.class_(a) == "single" for a in args) else "double"
    r = _cast(r, cls)
    return r if _has_sparse(args) else full(r)


def _fft_sizes_first(name):
    """fft2, ifft2, fftn and ifftn of a sparse X: the full transform, every argument after X
    checked as sizes before X is made full (only the inverses' text flags, such as
    'symmetric', are left to the full function), so a bad size of any class is refused at once"""
    f = _full_fn(name)

    def g(nargout, *args):
        if _has_sparse(args):
            rest = list(args[1:])
            for a in rest:
                if type(a) is Sparse and a.m * a.n > 64:
                    raise _err("%s: a sparse size argument with %d elements is not supported." % (name, a.m * a.n))
            # (the whole signature, as the full function checks it: count, sizes, flag)
            _m._fft_parse(name, [full(a) if type(a) is Sparse else a for a in rest])
            args = [full(a) if type(a) is Sparse else a for a in args]
        return f(nargout, *args)
    return g


_SPECIAL = {
    "sum": _sum_b, "any": _anyall_b(False), "all": _anyall_b(True), "mean": _mean_b, "diag": _diag_b,
    "tril": _tri_b(True), "triu": _tri_b(False), "kron": _kron_b, "repmat": _repmat_b, "reshape": _reshape_b,
    "fliplr": _flip_b(True), "flipud": _flip_b(False), "flip": _flipdim_b,
}


# ------------------------------------------------------------------ linear algebra

# the largest square matrix solved through its full form (beyond, a banded one)
MAX_DENSE_SOLVE = 4000


def bandwidths(S, step=None, charge=None):
    """(lower, upper) bandwidths, scanned in chunks bounded on both axes
    (plan r6 section 2.4a, step 1): at most step (E) columns and at most E
    stored entries per chunk, a column of more than E entries alone in entry
    slices of E, so no call is proportional to n or nnz.  charge(units), if
    given, is told each chunk's work before it is read: its jc entries and
    its stored entries (columns + 1 + entries; a long column's first slice
    counts its jc entry, each slice 1 more), n + K + nnz in all for K
    chunks.  Its peak, four arrays of E indices, is the caller's to reserve"""
    step = step or E
    if not S.pr.size:
        return 0, 0
    n, jc, ir = S.n, S.jc, S.ir
    lo = hi = 0
    c0 = 0
    while c0 < n:
        a = int(jc[c0])
        if int(jc[c0 + 1]) - a > step:
            # (a long column, alone: its column index a scalar)
            b = int(jc[c0 + 1])
            extra = 1
            for s in range(a, b, step):
                t = min(b, s + step)
                if charge is not None:
                    charge((t - s) + 1 + extra)
                extra = 0
                r = ir[s:t]
                lo = max(lo, int(np.max(r)) - c0)
                hi = max(hi, c0 - int(np.min(r)))
            c0 += 1
            continue
        # (the most columns, at most step, whose entries total at most step)
        p = int(np.searchsorted(jc[c0:c0 + step + 1], a + step, "right"))
        c1 = min(n, c0 + p - 1)
        b = int(jc[c1])
        if charge is not None:
            charge((c1 - c0 + 1) + (b - a))
        if b > a:
            cols = np.repeat(np.arange(c0, c1, dtype=_I), np.diff(jc[c0:c1 + 1]))
            d = cols - ir[a:b]
            lo = max(lo, -int(np.min(d)))
            hi = max(hi, int(np.max(d)))
        c0 = c1
    return int(max(0, lo)), int(max(0, hi))


# MASTER'S band solve, kept verbatim as an interim (ruling d2): taken, with
# master's MAX_FULL and MAX_BAND_WORK route, only where the capacity record
# can't admit memory.  Registered to D0, removed with them
def _legacy_band_solve(S, B):
    """S \\ B for a square sparse S of small bandwidth: LU with partial pivoting
    in LAPACK's band storage (gbtrf, then the two triangular solves); B a
    MATLAB-oriented full matrix"""
    n = S.n
    kl, ku = bandwidths(S)
    ldab = 2 * kl + ku + 1
    cplx = S.pr.dtype.kind == "c" or B.dtype.kind == "c"
    dt = np.complex128 if cplx else np.float64
    AB = np.zeros((ldab, n), dtype=dt)
    rows, cols = S.ir, _cols(S)
    AB[kl + ku + rows - cols, cols] = _fvals(S)
    X = np.array(B, dtype=dt)
    piv = np.zeros(n, dtype=_I)
    singular = False
    for k in range(n):
        last = min(n - 1, k + kl)
        col = AB[kl + ku: kl + ku + last - k + 1, k]
        p = int(np.argmax(np.abs(col))) + k
        piv[k] = p
        if AB[kl + ku + p - k, k] == 0:
            singular = True
            continue
        hi = min(n - 1, k + kl + ku)
        cs = np.arange(k, hi + 1, dtype=_I)
        if p != k:
            a = AB[kl + ku + k - cs, cs].copy()
            AB[kl + ku + k - cs, cs] = AB[kl + ku + p - cs, cs]
            AB[kl + ku + p - cs, cs] = a
            X[[k, p]] = X[[p, k]]
        if last > k:
            rs = np.arange(k + 1, last + 1, dtype=_I)
            l = AB[kl + ku + rs - k, k] / AB[kl + ku, k]
            AB[kl + ku + rs - k, k] = l
            if hi > k:
                c2 = cs[1:]
                urow = AB[kl + ku + k - c2, c2]
                AB[kl + ku + rs.reshape((-1, 1)) - c2.reshape((1, -1)), c2.reshape((1, -1))] -= l.reshape((-1, 1)) * urow.reshape((1, -1))
            X[k + 1:last + 1] -= l.reshape((-1, 1)) * X[k].reshape((1, -1))
    if singular:
        _m.warning_("Matrix is singular to working precision.")
    with np.errstate(divide="ignore", invalid="ignore"):
        for k in range(n - 1, -1, -1):
            hi = min(n - 1, k + kl + ku)
            if hi > k:
                c2 = np.arange(k + 1, hi + 1, dtype=_I)
                X[k] -= (AB[kl + ku + k - c2, c2].reshape((-1, 1)) * X[k + 1:hi + 1]).sum(axis=0)
            X[k] /= AB[kl + ku, k]
    return X


# the most multiply-adds a band solve may take (beyond, the sparse LU)
MAX_BAND_WORK = 1 << 29


# master's band route, PR 2's routing floor (the routing amendment r1, variant (d)): _matlab_lu.solve takes band
# at once wherever master's mldivide took band, so no system master bands pays the ordering.  A route only,
# never a refusal: the band path is still admitted by the ledger, and a refused band takes the other path
def legacy_band_route(n, kl, ku):
    return (2 * kl + ku + 1) * n <= MAX_FULL and n * (kl + 1) * (kl + ku + 1) <= MAX_BAND_WORK


# MASTER'S LU, kept verbatim as an interim (the coordinator's ruling (d) on M1b,
# Oct 26 2026): where the capacity record does not cover the js-heap and
# js-arraybuffer domains (the browser worker today), memory can't be
# admitted, so the LU path keeps master's fixed caps and behaviour (no
# column ordering, refused past MAX_LU_FILL or MAX_LU_WORK) rather than
# refuse everything.  Owner D0; removed when the browser reports a figure
# for those domains (python's D0 follow-up).
# the most a sparse LU factorization may hold (nonzeros of L and U together)
# and do (multiply-adds); a matrix whose factors fill in beyond is refused
MAX_LU_FILL = 1 << 22
MAX_LU_WORK = 1 << 24


class _LU:
    """P*A = L*U for a square sparse A, by columns: at step k row prow[k] of A is
    the pivot, L's column k (unit diagonal) is lrow[k] (A's rows; lstep[k], the
    steps they are pivoted at) with values lval[k], and U's column j is
    ustep[j] (steps before j) with values uval[j] over the diagonal udiag[j]"""

    def solve(self, B, trans=False):
        """A \\ B, or A' \\ B (the conjugate transpose); B an n-by-k full matrix"""
        n = self.n
        dt = np.complex128 if self.udiag.dtype.kind == "c" or B.dtype.kind == "c" else np.float64
        b = np.array(B, dtype=dt).reshape((n, -1))
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            if not trans:
                # (L y = P b, then U x = y)
                y = np.zeros_like(b)
                for k in range(n):
                    y[k] = b[self.prow[k]]
                    if self.lrow[k].size:
                        b[self.lrow[k]] -= self.lval[k].reshape((-1, 1)) * y[k].reshape((1, -1))
                for j in range(n - 1, -1, -1):
                    y[j] /= self.udiag[j]
                    if self.ustep[j].size:
                        y[self.ustep[j]] -= self.uval[j].reshape((-1, 1)) * y[j].reshape((1, -1))
                return y
            # (A' = U' L' P: U' w = b, then L' v = w, then x = P' v)
            w = b
            for j in range(n):
                if self.ustep[j].size:
                    w[j] -= (np.conj(self.uval[j]).reshape((-1, 1)) * w[self.ustep[j]]).sum(axis=0)
                w[j] /= np.conj(self.udiag[j])
            for k in range(n - 1, -1, -1):
                if self.lstep[k].size:
                    w[k] -= (np.conj(self.lval[k]).reshape((-1, 1)) * w[self.lstep[k]]).sum(axis=0)
            x = np.zeros_like(w)
            x[self.prow] = w
            return x


def _too_much_fill(n):
    return _err("Out of memory: the LU factors of this %dx%d sparse matrix fill in too far to solve with it (Sagebrush orders no columns to reduce fill)." % (n, n), "MATLAB:nomem")


def _legacy_lu(S):
    """the LU factorization of a square sparse S, never its full form:
    left-looking, each column by a sparse triangular solve over the steps it
    reaches (as Gilbert and Peierls's; a row in L's column k is pivoted after
    step k, so the steps in increasing order are a topological one), with
    partial pivoting that keeps the diagonal while it is within a factor of 10
    of the largest candidate.  A zero pivot is kept (the solves then give Inf
    or NaN, as MATLAB's do, with its warning)"""
    n = S.n
    dt = np.complex128 if S.pr.dtype.kind == "c" else np.float64
    vals = _fvals(S).astype(dt)
    jc, ir = S.jc, S.ir
    pinv = np.full(n, -1, dtype=_I)
    reached = np.zeros(n, dtype=bool)
    prow = [0] * n
    lrow, lval = [None] * n, [None] * n
    ustep, uval = [None] * n, [None] * n
    udiag = np.zeros(n, dtype=dt)
    x = np.zeros(n, dtype=dt)
    free = 0  # (no row before it is unpivoted)
    fill = work = 0
    for j in range(n):
        a0, a1 = int(jc[j]), int(jc[j + 1])
        rows = ir[a0:a1]
        x[rows] = vals[a0:a1]
        # (the steps this column reaches through L, level by level)
        levels = []
        f = pinv[rows]
        f = f[f >= 0]
        while f.size:
            f = np.unique(f[~reached[f]])
            if not f.size:
                break
            reached[f] = True
            levels.append(f)
            nxt = [lrow[k] for k in f.tolist() if lrow[k].size]
            if not nxt:
                break
            f = pinv[np.concatenate(nxt)]
            f = f[f >= 0]
        order = np.sort(np.concatenate(levels)).tolist() if levels else []
        if levels:
            reached[order] = False
        touched = [rows]
        uv = np.zeros(len(order), dtype=dt)
        for t, k in enumerate(order):
            xk = x[prow[k]]
            uv[t] = xk
            if xk != 0 and lrow[k].size:
                x[lrow[k]] -= lval[k] * xk
            touched.append(lrow[k])
            work += lrow[k].size
        if work > MAX_LU_WORK:
            raise _too_much_fill(n)
        ustep[j] = np.array(order, dtype=_I)
        uval[j] = uv
        allr = np.unique(np.concatenate(touched)) if len(touched) > 1 else np.unique(rows)
        cand = allr[pinv[allr] < 0]
        cv = x[cand]
        amax = float(np.max(np.abs(cv))) if cand.size else 0.0
        if amax > 0:
            if pinv[j] < 0 and abs(x[j]) >= 0.1 * amax:
                p = j
            else:
                p = int(cand[int(np.argmax(np.abs(cv)))])
        else:
            while pinv[free] >= 0:
                free += 1
            p = j if pinv[j] < 0 else int(free)
        pinv[p] = j
        prow[j] = p
        udiag[j] = x[p]
        keep = (cand != p) & (cv != 0)
        lrow[j] = cand[keep]
        lval[j] = cv[keep] / x[p] if amax > 0 else cv[keep]
        x[allr] = 0
        fill += lrow[j].size + len(order) + 1
        if fill > MAX_LU_FILL:
            raise _too_much_fill(n)
    F = _LU()
    F.n = n
    F.prow = np.array(prow, dtype=_I)
    F.lrow, F.lval, F.ustep, F.uval, F.udiag = lrow, lval, ustep, uval, udiag
    F.lstep = [pinv[r] for r in lrow]
    F.singular = bool(np.any(udiag == 0))
    return F


# the capacity module, imported by unmeasured_reason when it first needs it
# (a test seam: a stand-in may be put here)
_capacity = None


def _capacity_record():
    """a fresh capacity record (_capacity imported at the first need)"""
    global _capacity
    if _capacity is None:
        import _capacity
    return _capacity.capacity()


def unmeasured_reason(rec=None):
    """why this host's capacity record can't admit the LU's memory, or None:
    no figure, or one that doesn't cover the js-heap and js-arraybuffer
    domains (Ledger's refusal; _matlab_sparse._sparse_lu then keeps master's
    LU, @sagebrush's interim ruling (d))"""
    global _capacity
    if rec is None and _capacity is None:
        # (imported at the first solve, not at MATLAB mode's start)
        import _capacity
    rec = rec if rec is not None else _capacity.capacity()
    if rec.get("bytes") is None:
        return "no memory figure"
    missing = [d for d in ("js-heap", "js-arraybuffer") if d not in (rec.get("domains") or [])]
    return "the figure doesn't cover %s" % " or ".join(missing) if missing else None


def _sparse_lu(S, q=None):
    """the LU factorization of a square sparse S, never its full form:
    left-looking, each column by a sparse triangular solve over the steps it
    reaches (as Gilbert and Peierls's), its columns in a fill-reducing order
    (an approximate minimum degree ordering of S'*S, internal), with partial
    pivoting that keeps the diagonal while it is within a factor of 10 of
    the largest candidate.  No size or work cap: it reserves its memory
    before each step, Stop interrupts it, and the opt-in limit
    matlab.lu_work bounds its work (lib/_matlab_lu.py).  A zero pivot is
    kept (the solves then give Inf or NaN, as MATLAB's do, with its
    warning).  q: a column order to use instead (a test seam)"""
    if q is None and unmeasured_reason() is not None:
        # (no figure for the JS memory here: master's LU and its caps, _legacy_lu;
        # checked before _matlab_lu is imported, so the browser doesn't fetch
        # its chunk, matlab-lu, for a solve that doesn't use it)
        return _legacy_lu(S)
    import _matlab_lu

    return _matlab_lu.factor(S, "Solving with this %d-by-%d sparse matrix" % (S.n, S.n), q=q)


# the dense route's simultaneous copies, per element of A and of B (full(a),
# full(b), and _matlab's solve's own: its transposed copies, the factored copy,
# the result): A's from M2 (r6 section 2.2: VmHWM - VmRSS over A's bytes, 6.05
# copies at most, real and complex, n = 2000-4000, times 1.25, rounded up); B's
# still PROVISIONAL (M2 measured A's copies with k = 1)
DENSE_A_COPIES = 8
DENSE_B_COPIES = 4


def mldivide(a, b):
    """a \\ b with a sparse a (not scalar): through the full matrix when small;
    beyond, by its diagonal, its band, or its sparse LU factorization, the
    band and the LU chosen by their estimated cost and admitted memory
    (plan-matlab-nocliffs r6 sections 2.4, 2.4a).  Where the capacity record
    can't admit memory (the browser today), master's route and caps, verbatim
    (ruling d2)"""
    A = a
    if A.m != _m._dims(b)[0]:
        raise _err("Matrix dimensions must agree.", "MATLAB:dimagree")
    big = A.m == A.n and A.n > MAX_DENSE_SOLVE
    k = _m._dims(b)[1] if len(_m._dims(b)) > 1 else 1
    cv = 16 if A.pr.dtype.kind == "c" or not isreal(b) else 8
    dense_need = (DENSE_A_COPIES * A.m * A.n + DENSE_B_COPIES * A.m * k) * cv
    rec0 = None
    if A.m == A.n and not big:
        r, rec0 = _small_triangular(A, b, k)
        if r is not None:
            return r
    if not big and dense_need + 3 * E * 8 * (2 if type(b) is Sparse else 1) <= SMALL_NEED:
        # (exempt: the dense route below, unadmitted; its fills' chunk transients counted; no capacity read)
        return _dense_solve(a, b)
    rec = rec0 if rec0 is not None else _capacity_record()
    if unmeasured_reason(rec) is not None:
        return _legacy_mldivide(a, b)
    import _matlab_ledger as LG

    if not big:
        # (the dense route: every simultaneous copy admitted before the first)
        led = LG.Ledger("Solving this %dx%d system" % (A.m, A.n), "this solve", rec=rec)
        led.reserve(dense_need, "dense")
        return _dense_solve(a, b)
    import _matlab_lu as L

    Bm = _LazyRhs(A.n, k, b)
    what = "Solving this %dx%d sparse system" % (A.n, A.n)
    out = L.solve(A, Bm, what, rec=rec, tri=lambda lower, led, work, bound:
                  _big_triangular(A, b, k, lower, led, work, bound))
    if type(out) is _Solved:
        return out.value
    if out is None:
        Bm = Bm.make()
        # (diagonal: each row divided by its element; its arrays admitted)
        led = LG.Ledger(what, rec=rec)
        led.reserve(A.n * cv + 2 * A.n * Bm.shape[1] * cv, "diagonal")
        dvals = np.zeros(A.n, dtype=np.complex128 if A.pr.dtype.kind == "c" else np.float64)
        dvals[A.ir] = _fvals(A)
        if np.any(dvals == 0):
            _m.warning_("Matrix is singular to working precision.", "MATLAB:singularMatrix")
        with np.errstate(divide="ignore", invalid="ignore"):
            X = Bm / dvals.reshape((-1, 1))
    else:
        X, singular = out
        if singular:
            _m.warning_("Matrix is singular to working precision.", "MATLAB:singularMatrix")
    r = _m._unmat(X)
    return from_full(r) if type(b) is Sparse else r


# (bytes per index and per array object, r6 section 2.2's c_idx and the measured ndarray header: _matlab_lu's
# constants, defined here so that the small triangular route needs nothing of that module)
C_IDX, C_HDR = 8, 534


def tri_block(k):
    """a triangular solve's right-hand-side width per block and rows per block: entries*width at most E"""
    w = max(1, min(k, E))
    return w, max(1, E // w)


def triangular_solve(S, X, lower, work=None):
    """X (n by k, in the result's class) overwritten by S \\ X for a sparse triangular S, column by column in the
    order substitution takes (forward for lower, backward for upper): each column's diagonal divides its row, then its
    other entries update theirs, in blocks of at most E entries*width; work (None: uncharged) charged before each
    block, one unit per off-diagonal entry per right-hand side (the band route's own count of those multiply-adds).
    A zero or missing diagonal divides in IEEE arithmetic; returns whether one was met"""
    n = S.n
    k = X.shape[1] if X.ndim == 2 else 1
    if k == 0 or n == 0:
        return False
    jc, ir, pr = S.jc, S.ir, S.pr
    w, rows = tri_block(k)
    singular = False
    order = range(n) if lower else range(n - 1, -1, -1)
    with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
        for c in order:
            s, e = int(jc[c]), int(jc[c + 1])
            d = 0.0
            if lower:
                if s < e and int(ir[s]) == c:
                    d = pr[s]
                    s += 1
            elif s < e and int(ir[e - 1]) == c:
                d = pr[e - 1]
                e -= 1
            if d == 0:
                singular = True
            for q0 in range(0, k, w):
                q1 = min(k, q0 + w)
                X[c, q0:q1] = X[c, q0:q1] / d
                if e > s:
                    xc = X[c, q0:q1]
                    for a in range(s, e, rows):
                        b = min(e, a + rows)
                        if work is not None:
                            work.charge((b - a) * (q1 - q0), "triangular")
                        r = ir[a:b]
                        X[r, q0:q1] = X[r, q0:q1] - np.outer(pr[a:b], xc)
    return singular


def from_full_need(n, k, cv):
    """the bytes a solve's sparse result takes from the dense matrix r it is converted from: r (n by k, and _box's real
    copy when r is complex with all imaginary parts zero) with from_full's index, value, pointer and canonical copies at
    nnz(r) <= n*k; the same for the triangular route and the dense route, which both end so for a sparse b"""
    H = C_HDR
    nk = n * k
    real_copy = nk * 8 + H if cv == 16 else 0
    return (nk * cv + H) + real_copy + 4 * nk * C_IDX + 3 * nk * cv + 3 * (k + 1) * C_IDX + 10 * H


def small_triangular_need(n, k, cplx_a, cplx_b, sparse_b):
    """the bytes the small triangular route's phases hold at once, the largest of them, and every single array's size
    (for A_SAFE), past the bandwidths' discovery (a constant workspace under the small-need floor): P1 b's dense copy (a
    sparse b's full value, its fill's chunks and _mat's copy together), promoted to the result's class when b is real
    and A complex; P2 X and one block's temporaries (at most min(E, n*k) values each); P3 X and the result: _unmat's
    copy (and _box's real copy when its imaginary parts are all zero), then for a sparse b, X deleted, the result's
    conversion (from_full_need)"""
    cvb = 16 if cplx_b else 8
    cv = 16 if (cplx_a or cplx_b) else 8
    H = C_HDR
    nk = n * k
    B1 = nk * cvb + H
    X = nk * cv + H
    promote = cv != cvb
    if sparse_b:
        fill = 3 * E * 8 * 2
        p1 = max(B1 + fill, 2 * B1, B1 + (X if promote else 0))
    else:
        p1 = B1 + (X if promote else 0)
    p2 = X + 3 * min(E, nk) * cv + 3 * H
    real_copy = nk * 8 + H if cv == 16 else 0
    p3 = X + (nk * cv + H) + real_copy
    if sparse_b:
        p3 = max(p3, from_full_need(n, k, cv))
    arrays = [nk * cvb, nk * cv, nk * 8, nk * C_IDX, (k + 1) * C_IDX]
    return max(p1, p2, p3), max(arrays)


def _small_triangular(A, b, k):
    """A \\ b for a triangular (or diagonal) sparse A of order at most MAX_DENSE_SOLVE, by substitution: O(nnz)
    rather than the dense route's O(n^3), charging no lu_work units, as the dense route charges none.  Whether to try
    it is decided from A and b alone, never the host's free memory: A triangular (its bandwidths), no single array past
    A_SAFE, and its whole need (small_triangular_need) under the small-need floor (where nothing is admitted, so it
    never refuses) or at most the dense route's (so a refusal refuses the dense route's admitted need too: the dense
    route is exempt only under the floor).  For a sparse b the dense route's side also counts its own conversion of
    its result, which it makes unreserved after its admitted copies, at the worst case nnz = n*k (from the shape
    alone, deterministic): a conservative bound, so some sparse-b solves the dense route answered within a guard (its
    actual result smaller) are refused here.  Then, past the small-need
    floor, the need is reserved before anything is made, and a guard that refuses it ends the solve with the
    out-of-memory error naming this solve: never the dense route, which, needing at least as much, would refuse too.
    Returns (result or None, the capacity record if one was read, for the dense route to use: one read per solve); a
    solve the dense route would take exempt reads none (its need at most the dense route's, under the floor too)"""
    n = A.n
    sparse_b = type(b) is Sparse
    cplx_a = A.pr.dtype.kind == "c"
    cplx_b = not isreal(b)
    need, largest = small_triangular_need(n, k, cplx_a, cplx_b, sparse_b)
    cv = 16 if cplx_a or cplx_b else 8
    dense = (DENSE_A_COPIES * n * n + DENSE_B_COPIES * n * k) * cv
    if sparse_b:
        # (the dense route ends so too: its result's conversion, after its solve's copies are gone)
        dense = max(dense, from_full_need(n, k, cv))
    if largest > A_SAFE or (need > SMALL_NEED and need > dense):
        return None, None
    # (the bandwidths first, the one piece before the reservation: a fixed workspace of 4E indices with their headers
    # and views, far under the small-need floor, made before any copy of b and any capacity read, deciding no route by
    # capacity; a Stop or MemoryError in it ends the solve.  Then a triangular A's need is admitted, or refused naming
    # it.  This exempts the discovery only, nothing else of a larger solve)
    kl, ku = bandwidths(A)
    if kl and ku:
        return None, None
    led = rec = None
    if need > SMALL_NEED:
        rec = _capacity_record()
        if unmeasured_reason(rec) is not None:
            return None, rec
        import _matlab_ledger as LG

        led = LG.Ledger("Solving this %dx%d triangular system" % (n, n), "this solve", rec=rec)
        led.reserve(need, "triangular")
    try:
        if k == 0:
            r = _m._unmat(np.zeros((n, 0), dtype=np.complex128 if cplx_a or cplx_b else np.float64))
            return (from_full(r) if sparse_b else r), rec
        lu = _sys.modules.get("_matlab_lu")
        if lu is not None:
            lu._route("triangular")
        # (a sparse b's full value filled under this route's reservation, P1: no admission or capacity read of its own)
        Bf = _m._box(_fill_full(b)) if sparse_b else b
        Bm = _m._mat(Bf)
        del Bf
        dt = np.complex128 if cplx_a or cplx_b else np.float64
        X = Bm.astype(dt) if Bm.dtype != dt else Bm
        del Bm
        if triangular_solve(A, X, ku == 0):
            _m.warning_("Matrix is singular to working precision.", "MATLAB:singularMatrix")
        r = _m._unmat(X)
        del X
        return (from_full(r) if sparse_b else r), rec
    finally:
        if led is not None:
            led.release(need)


class _LazyRhs:
    """b's dense copy for the sparse solver's old routes (band, LU, the diagonal shortcut), made by make() only once one
    of them is taken, as mldivide made it before; its shape and class known before (the triangular route makes its own
    copy, under its reservation)"""

    def __init__(self, n, k, b):
        self.b, self.shape = b, (n, k)
        self.dtype = np.dtype(np.float64 if isreal(b) else np.complex128)

    def make(self):
        b, self.b = self.b, None
        return _m._mat(full(b) if type(b) is Sparse else b)


class _Solved:
    """the triangular route's value, returned through _matlab_lu.solve"""

    __slots__ = ("value",)

    def __init__(self, value):
        self.value = value


def big_triangular_need(n, k, cplx_a, cplx_b, sparse_b, convert_b=False):
    """the bytes the triangular route above MAX_DENSE_SOLVE holds at once, from its choice (before any copy of b) to
    its result, and every single array's size (for A_SAFE).  X is b's copy in the result's class, made under the
    route's reservation: P1 X's making, from a sparse b's full value (its fill's chunks, then the value and X), or
    from a full b, through a converted copy when b isn't double (convert_b); P2 X and one block's temporaries (at
    most min(E, n*k) values each); P3 X and the result, _unmat's copy (and _box's real copy when its imaginary parts
    are all zero), and for a sparse b from_full's arrays as the small route's P3"""
    cvb = 16 if cplx_b else 8
    cv = 16 if (cplx_a or cplx_b) else 8
    H = C_HDR
    nk = n * k
    X = nk * cv + H
    if sparse_b:
        F = nk * cvb + H
        p1 = max(F + 3 * E * 8 * 2, F + X)
    else:
        p1 = X + (nk * cvb + H if convert_b else 0)
    p2 = X + 3 * min(E, nk) * cv + 3 * H
    real_copy = nk * 8 + H if cv == 16 else 0
    p3 = X + nk * cv + H + real_copy
    if sparse_b:
        p3 += 4 * nk * C_IDX + 3 * nk * cv + 3 * (k + 1) * C_IDX + 10 * H
    return max(p1, p2, p3), max(nk * cvb, nk * cv, nk * 8, nk * C_IDX, (k + 1) * C_IDX)


def _big_triangular(A, b, k, lower, led, work, bound):
    """the triangular route of mldivide above MAX_DENSE_SOLVE, offered by _matlab_lu.solve for every triangular A once
    its bandwidths are known, with bound, the least need of the routes it replaces (the band's, the ordering's that the
    LU needs first).  Taken where its whole need (big_triangular_need) is at most bound and no single array passes
    A_SAFE, by those formulas alone: which route a triangular A takes, and its lu_work units, never depend on the
    host's free memory.  Its need is then reserved, from before X is made until the result is, released only after; a
    guard that refuses it ends the solve with the out-of-memory error, never another route (one the old routes would
    have given too: each needs at least bound).  Returns _Solved(the result) or None (the old routes, nothing made).

    Its lu_work units, k per stored off-diagonal entry, are never more than the band's: its solve charges every
    position of the band per right-hand side, a superset of the stored entries.  Against the LU: its factorization
    charges 3 units per stored entry of A before any solve, besides its ordering, and its solve k per kept factor
    entry and k per row; its factors cover A's pattern but drop zero values.  So this route's total passes the LU's
    only if k * (entries lost) > 3 nnz(A) + the ordering's units: k >= 4 and more than 3 nnz(A)/k of A's pattern
    lost to stored zeros or exact cancellation; never for k <= 3, never for an A without stored zeros whose
    elimination cancels nothing"""
    n = A.n
    sparse_b = type(b) is Sparse
    cplx_a = A.pr.dtype.kind == "c"
    cplx_b = not isreal(b)
    dt = np.complex128 if cplx_a or cplx_b else np.float64
    a = None if sparse_b else _m._arr(b)
    convert = a is not None and a.dtype not in (np.dtype(np.float64), np.dtype(np.complex128))
    need, largest = big_triangular_need(n, k, cplx_a, cplx_b, sparse_b, convert)
    if largest > A_SAFE or need > bound:
        return None
    led.reserve(need, "triangular")
    _sys.modules["_matlab_lu"]._route("triangular")
    try:
        if sparse_b:
            F = _fill_full(b)
            X = np.array(F.T, dtype=dt)
            del F
        else:
            X = np.array(_m._farr(a).T, dtype=dt)
        del a
        if triangular_solve(A, X, lower, work):
            _m.warning_("Matrix is singular to working precision.", "MATLAB:singularMatrix")
        r = _m._unmat(X)
        del X
        return _Solved(from_full(r) if sparse_b else r)
    finally:
        led.release(need)


def _dense_solve(a, b):
    """the dense route of mldivide: a's and a sparse b's chunked fills, then _matlab's solve"""
    r = _m.mldivide(_m._box(_fill_full(a)), _m._box(_fill_full(b)) if type(b) is Sparse else b)
    return from_full(r) if type(b) is Sparse and _m._isnumlike(r) else r


# MASTER'S mldivide, kept verbatim as an interim (ruling d2, Oct 27 2026):
# its route by MAX_FULL and MAX_BAND_WORK, its band solve and the dense
# route, where the capacity record can't admit memory.  Registered to D0,
# removed with the caps
def _legacy_mldivide(a, b):
    A = a
    if A.m == A.n and A.n > MAX_DENSE_SOLVE and bandwidths(A) == (0, 0):
        # (diagonal: each row divided by its element)
        dvals = np.zeros(A.n, dtype=np.complex128 if A.pr.dtype.kind == "c" else np.float64)
        dvals[A.ir] = _fvals(A)
        if np.any(dvals == 0):
            _m.warning_("Matrix is singular to working precision.")
        Bm = _m._mat(full(b) if type(b) is Sparse else b)
        with np.errstate(divide="ignore", invalid="ignore"):
            X = Bm / dvals.reshape((-1, 1))
        r = _m._unmat(X)
        return from_full(r) if type(b) is Sparse else r
    if A.m == A.n and A.n > MAX_DENSE_SOLVE:
        kl, ku = bandwidths(A)
        Bm = _m._mat(full(b) if type(b) is Sparse else b)
        if (2 * kl + ku + 1) * A.n <= MAX_FULL and A.n * (kl + 1) * (kl + ku + 1) <= MAX_BAND_WORK:
            X = _legacy_band_solve(A, Bm)
        else:
            F = _sparse_lu(A)
            if F.singular:
                _m.warning_("Matrix is singular to working precision.")
            X = F.solve(Bm)
        r = _m._unmat(X)
        return from_full(r) if type(b) is Sparse else r
    r = _m.mldivide(full(a), full(b))
    return from_full(r) if type(b) is Sparse and _m._isnumlike(r) else r


def _eig_b(nargout, x, *args):
    if type(x) is Sparse:
        if x.pr.dtype.kind == "c" or x.m != x.n or nnz(binop("ne", x, transpose(x))) != 0:
            raise _err("Input matrix must be real and symmetric when matrix is sparse. Use eigs to compute a subset of eigenvectors and eigenvalues of a sparse matrix.", "MATLAB:eig:useEigsForSparseStandard")
    return _FULL["eig"](nargout, *[full(a) if type(a) is Sparse else a for a in (x,) + args])


def _svd_b(nargout, x, *args):
    if type(x) is Sparse:
        raise _err("SVD does not support sparse matrices. Use SVDS to compute a subset of the singular values and vectors of a sparse matrix.", "MATLAB:svd:noSVDsparse")
    return _FULL["svd"](nargout, x, *args)


def _norm_b(nargout, x, p=None):
    if type(x) is Sparse and class_(x) == "single":
        # (of single values: summed in double, the result single)
        r = _norm(nargout, x, p)
        with np.errstate(over="ignore"):
            return _finish(r, "single")
    return _norm(nargout, x, p)


def _norm(nargout, x, p):
    if type(x) is Sparse:
        vec = x.m == 1 or x.n == 1
        two = p is None or (not _m._istext(p) and _m._scalar(p) == 2)
        if two and not vec:
            raise _err("Sparse norm(S,2) is not available.", "MATLAB:norm:spNorm2notAvailable")
        if not vec and p is not None and not _m._istext(p) and _m._scalar(p) in (1.0, _math.inf):
            # (on the nonzeros: column or row sums of magnitudes)
            d = 1 if _m._scalar(p) == 1 else 2
            v = np.abs(_fvals(x))
            sums = _group_sum(_cols(x) if d == 1 else x.ir, v, x.n if d == 1 else x.m)
            return float(np.max(sums)) if sums.size else 0.0
        if not vec and p is not None and _m._istext(p) and _m._text(p) == "fro":
            v = np.abs(_fvals(x))
            sc = float(np.max(v)) if v.size else 0.0
            if not _math.isfinite(sc):
                # (Inf for an Inf, NaN with a NaN in either part, not Inf/Inf's NaN)
                return _math.nan if np.any(np.isnan(_fvals(x))) else sc
            return 0.0 if sc == 0 else float(sc * np.sqrt(np.sum((v / sc) ** 2)))
    args = [full(x)] + ([] if p is None else [full(p)])
    return _FULL["norm"](nargout, *args)


def _cond_b(nargout, x, p=None):
    """cond of a sparse matrix: the page's "cond ignores any specified p value and calls condest" (NaN for an Inf
    or NaN, as for a full one)"""
    if type(x) is Sparse:
        if not np.all(np.isfinite(_fvals(x))):
            return _math.nan
        return _condest_b(1, x)
    args = [x] + ([] if p is None else [full(p)])
    return _FULL["cond"](nargout, *args)


def _normest_b(nargout, S, tol=None):
    """[nrm, count] = normest(S, tol): the 2-norm by the power method for
    the p-norm (Higham, "Accuracy and Stability of Numerical Algorithms",
    2nd ed., section 15.2, with p = 2): for a unit vector x, the estimate is
    gamma = ||S x||, and the next x is S'(S x) normalized.  The stopping
    rule is the one MATLAB documents rather than Higham's: the iteration
    ends when two successive estimates agree to within the relative
    tolerance tol (1e-6), the first being compared with 0.  The start is
    the unit vector along ones; MATLAB documents no start, so the count can
    differ from MATLAB's.  As S may annihilate that vector, or take it to a
    smaller singular value for good, two more starts are tried, one without
    any pattern and the unit vector of S's largest column, and the largest
    estimate is returned with its count"""
    if _m.class_(S) == "single":
        # (computed in double, the estimate then single)
        r = _normest_b(2, _m._box(_m._farr(S)), tol)
        r[0] = _m._finish(np.array([[r[0]]]), "single")
        return r if nargout > 1 else r[0]
    d = _m._dims(S)
    if 0 in d or type(S) is Sparse and not S.pr.size:
        return [0.0, 0.0] if nargout > 1 else 0.0
    k = _m._extreme(_fvals(S).reshape((-1, 1)) if type(S) is Sparse else _m._farr(S))
    if k:
        # (values near the ends of the range: S times a power of two, exactly, and the estimate scaled back)
        h = k // 2
        r = _normest_b(2, _m.times(_m.times(S, 2.0 ** h), 2.0 ** (k - h)), tol)
        r[0] = float(_m._scale2(np.array([r[0]]), -k)[0])
        return r if nargout > 1 else r[0]
    tol = 1e-6 if tol is None else float(_m._scalar(tol))
    n = d[1] if len(d) == 2 else int(np.prod(d[1:]))
    St = _m.ctranspose(S)

    def mul(M, v):
        r = np.asarray(_m._mat(_m.mtimes(M, _m._unmat(v))))
        return r if r.dtype.kind == "c" else r.astype(np.float64)

    def norm2(v):
        a = np.abs(v)
        top = float(np.max(a)) if a.size else 0.0
        return 0.0 if top == 0 else top * float(np.sqrt(np.sum((a / top) ** 2)))

    def power(x):
        x = x / norm2(x)
        previous, count = 0.0, 0
        while True:
            y = mul(S, x)
            gamma = norm2(y)
            count += 1
            if abs(gamma - previous) <= tol * gamma or gamma == 0:
                break
            previous = gamma
            # (of y's direction: S'(S x) itself may underflow or overflow, or only in some of S's columns)
            z = mul(St, y / gamma)
            nz = norm2(z)
            if nz == 0:
                break
            x = z / nz
            if count >= 1000:
                _m.warning_("normest: no convergence within 1000 iterations to the tolerance %g." % tol)
                break
        return gamma, count
    gamma, count = power(np.ones((n, 1)))
    if n > 1 and gamma == gamma:
        # (multiples of the golden ratio modulo 1, between -1 and 1: the same at every call)
        t = np.arange(1.0, n + 1) * 0.6180339887498949
        other = power((2 * (t - np.floor(t)) - 1).reshape((n, 1)))
        if other[0] > gamma * (1 + tol) or gamma == 0:
            gamma, count = other
        # (S may annihilate both; not the unit vector of its largest column)
        a = _m._B["abs"].call(1, [S])
        top = float(np.max(_fvals(a) if type(a) is Sparse else _m._farr(a)))
        a = _m.times(a, 1 / top) if top > 0 else a
        other = np.zeros((n, 1))
        other[int(np.argmax(mul(_m.ctranspose(_m.times(a, a)), np.ones((d[0], 1))).reshape(-1)))] = 1
        other = power(other)
        if other[0] > gamma * (1 + tol):
            gamma, count = other
    return [gamma, float(count)] if nargout > 1 else gamma


def _condest_b(nargout, A, *args):
    """condest(A), condest(A, t), [c, v] = condest(...): the 1-norm condition number, estimated from below: norm(A, 1)
    times norm1est's estimate of norm(inv(A), 1), which takes a few solves with A and A' (never inv(A); a large sparse
    A by its sparse LU factorization), exactly for n up to 4 or t; norm(A*v, 1) is norm(A, 1)*norm(v, 1)/c"""
    if _m.class_(A) == "single":
        # (computed in double, the estimate and its vector then single)
        r = _condest_b(nargout, _m._box(_m._farr(A)), *args)
        one = lambda v: _m._finish(_m._farr(v), "single")
        return [one(v) for v in r] if nargout > 1 else one(r)
    d = _m._dims(A)
    if len(d) != 2 or d[0] != d[1]:
        raise _err("Matrix must be square.")
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    t = _m._scalar(args[0]) if args else 2.0
    if not (t >= 1 and t == _math.floor(t)):
        raise _err("condest: t must be a positive integer.")
    n = d[0]
    if n == 0:
        return [0.0, np.zeros((0, 0))] if nargout > 1 else 0.0
    k = _m._extreme(_fvals(A).reshape((-1, 1)) if type(A) is Sparse else _m._farr(A))
    if k:
        # (values near the ends of the range: the condition number and v are those of A times a power of 2)
        h = k // 2
        return _condest_b(nargout, _m.times(_m.times(A, 2.0 ** h), 2.0 ** (k - h)), *args)
    if type(A) is Sparse:
        norm1 = float(np.max(_group_sum(_cols(A), np.abs(_fvals(A)), A.n))) if A.pr.size else 0.0
    else:
        norm1 = float(np.max(np.sum(np.abs(_m._mat(A)), axis=0)))
    if norm1 == 0:
        return [_math.inf, _m._unmat(np.full((n, 1), 1.0 / n))] if nargout > 1 else _math.inf
    At = _m.ctranspose(A)

    if type(A) is Sparse and n > MAX_DENSE_SOLVE:
        # (one factorization, for the solves with A and with A')
        F = _sparse_lu(A)

        def solve(M, v):
            return F.solve(v.reshape((-1, 1)), trans=M is At).reshape(-1)
    else:
        def solve(M, v):
            with np.errstate(all="ignore"):
                r = _m.mldivide(M, _m._unmat(v.reshape((-1, 1))))
            return _m._mat(full(r) if type(r) is Sparse else r).reshape(-1)
    warn = _m.warning_
    _m.warning_ = lambda *a, **k: None  # (the solves' own warnings: the estimate says it)
    try:
        est, w = _norm1est(lambda X: np.stack([solve(A, X[:, j]) for j in range(X.shape[1])], axis=1),
                           lambda X: np.stack([solve(At, X[:, j]) for j in range(X.shape[1])], axis=1), n, int(min(t, n)))
    finally:
        _m.warning_ = warn
    if nargout <= 1:
        return norm1 * est
    if not np.isfinite(est):
        # (singular: the direction of the smallest singular value)
        M = _m._mat(full(A) if type(A) is Sparse else A)
        M = _m._scale2(M, _m._extreme(M, -459, 459))
        if M.dtype.kind == "c":
            w = np.linalg.svd(_m._realified(M))[2][-1]
            w = w[:n] + 1j * w[n:]
        else:
            w = np.linalg.svd(M)[2][-1]
    return [norm1 * est, _m._unmat((w / np.sum(np.abs(w))).reshape((-1, 1)))]


def _norm1est(apply, apply_t, n, t):
    """(a lower bound of norm(B, 1), B x of a unit vector x that reaches it), from products B X and B' X alone: the block
    1-norm estimator with t columns (Higham and Tisseur, SIAM J. Matrix Anal. Appl. 21, 2000, Algorithm 2.4); exact for
    n up to 4 or t.  inf when a product isn't finite"""
    def best(Y):
        s = np.sum(np.abs(Y), axis=0)
        j = int(np.argmax(np.where(np.isnan(s), _math.inf, s)))
        return float(s[j]), j
    if n <= max(4, t):
        Y = apply(np.eye(n))
        e, j = best(Y)
        return (e, Y[:, j]) if np.isfinite(e) else (_math.inf, None)
    import random as _random
    rng = _random.Random(1)  # (its own numbers: the same estimate each time, and the program's rand left alone)
    signs = lambda: np.array([1.0 if rng.random() < 0.5 else -1.0 for _ in range(n)])

    def distinct(S, old):
        # (columns parallel to another, or to one of the last step's, tell nothing new)
        if np.iscomplexobj(S):
            return S
        for j in range(S.shape[1]):
            for _ in range(10):
                other = S[:, :j] if old is None else np.concatenate([S[:, :j], old], axis=1)
                if not (other.size and np.any(np.abs(other.T @ S[:, j]) == n)):
                    break
                S[:, j] = signs()
        return S
    X = np.ones((n, t))
    if t > 1:
        X = distinct(X, None)
    X = X / n
    est, w, at, seen, old, where = 0.0, None, -1, set(), None, None
    for k in range(6):
        Y = apply(X)
        e, j = best(Y)
        if not np.isfinite(e):
            return _math.inf, None
        if k > 0 and e <= est:
            break
        est, w = e, Y[:, j]
        at = -1 if where is None else where[j]
        if k == 5:
            break
        a = np.abs(Y)
        S = np.where(a == 0, 1.0, Y / np.where(a == 0, 1.0, a))
        if old is not None and not np.iscomplexobj(S) and np.all(np.max(np.abs(old.T @ S), axis=0) == n):
            break
        if t > 1:
            S = distinct(S, old)
        old = S
        h = np.max(np.abs(apply_t(S)), axis=1)
        if at >= 0 and np.max(h) == h[at]:
            break
        order = [int(i) for i in np.argsort(-h, kind="stable")]
        if all(i in seen for i in order[:t]):
            break
        where = [i for i in order if i not in seen][:t]
        seen.update(where)
        X = np.zeros((n, len(where)))
        X[np.array(where), np.arange(len(where))] = 1.0
    return est, w


# ------------------------------------------------------------------ the sparse functions

def _spfun_b(nargout, f, S):
    S = _as_sparse(S)
    # (the values in S's own class, as spfun's page has it: a single S gives a single result)
    single = class_(S) == "single"
    v = np.array(S.pr.reshape((1, -1)))
    r = _m._call(f, [_m._canon(v) if single else _m._box(v)])
    vals = _m._arr(r).reshape(-1)
    if single and vals.dtype.kind in "fc":
        vals = vals.astype(np.complex64 if vals.dtype.kind == "c" else np.float32)
    if vals.size != S.pr.size:
        raise _err("SPFUN: the function must return as many values as it is given.")
    return make(S.m, S.n, S.ir, _cols(S), vals)


def _diag_index(m, n, d):
    """the rows and columns of diagonal d, and each one's row of spdiags's B
    (B's rows go with A's columns when m >= n, else with its rows)"""
    i0, j0 = max(0, -d), max(0, d)
    length = max(0, min(m - i0, n - j0))
    i = np.arange(i0, i0 + length, dtype=_I)
    j = np.arange(j0, j0 + length, dtype=_I)
    return i, j, (j if m >= n else i)


def _diag_numbers(v):
    """spdiags' diagonal numbers: integers"""
    a = _m._arr(full(v) if type(v) is Sparse else v).reshape(-1) if _m._isnumlike(v) or type(v) is Sparse else None
    if a is None or a.dtype.kind == "c" or not np.all(np.isfinite(a.astype(np.float64))) or np.any(a != np.floor(a)):
        raise _err("spdiags: the diagonals must be numbered by integers.")
    return [int(float(x)) for x in a]


def _truth(v):
    """numbers as logicals, which NaN and complex ones aren't (logical's page)"""
    if v.dtype.kind == "c":
        if np.any(v.imag != 0):
            raise _err("Conversion to logical from complex is not possible.")
        v = v.real
    if v.dtype.kind == "f" and np.any(np.isnan(v)):
        raise _err("NaN's cannot be converted to logicals.", "MATLAB:nologicalnan")
    return v != 0


def _as_class(v, cls):
    """values v in the class of a sparse matrix"""
    if cls == "logical":
        return _truth(v)
    if cls == "single":
        return v.astype(np.complex64 if v.dtype.kind == "c" else np.float32)
    return v.astype(np.float64) if v.dtype.kind not in "fc" else v


def _spdiags_b(nargout, *args):
    if len(args) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) <= 2:
        # B = spdiags(A), [B, d] = spdiags(A), B = spdiags(A, d)
        A = _as_sparse(args[0])
        m, n = A.m, A.n
        if len(args) == 2:
            ds = _diag_numbers(args[1])
        else:
            ds = sorted(set(int(x) for x in (_cols(A) - A.ir)[_fvals(A) != 0]))
        k = min(m, n)
        single = class_(A) == "single"
        cplx = A.pr.dtype.kind == "c"
        out = np.zeros((len(ds), k), dtype=(np.complex64 if single else np.complex128) if cplx else (np.float32 if single else np.float64))
        key = _keys(A)
        vals = _fvals(A)
        for c, d in enumerate(ds):
            i, j, b = _diag_index(m, n, d)
            p = j * m + i
            pos = np.searchsorted(key, p)
            pc = np.minimum(pos, max(key.size - 1, 0))
            found = (pos < key.size) & (key[pc] == p) if key.size else np.zeros(p.size, dtype=bool)
            out[c, b[found]] = vals[pc[found]]
        B = _m._box(out) if not single else _m._canon(out)
        if nargout >= 2:
            return [B, _m._box(np.array([[float(d) for d in ds]]))]
        return B
    B = _m._mat(full(args[0]) if type(args[0]) is Sparse else args[0])
    ds = _diag_numbers(args[1])
    cls = _m.class_(args[0])
    if len(args) == 3:
        # S = spdiags(B, d, A): A with diagonals d replaced, of A's class
        A = _as_sparse(args[2])
        cls = _m.class_(A)
        m, n = A.m, A.n
        drop = np.isin(_cols(A) - A.ir, np.array(ds, dtype=_I))
        rows, cols, vals = [A.ir[~drop]], [_cols(A)[~drop]], [_fvals(A)[~drop]]
    else:
        # (checked as given, before int(): int(-0.5) is 0, which would pass a check made after it; a size is one real
        # number, so an empty or complex one is refused too rather than read as its real part or an index error, #16736)
        # (text first, before any numeric conversion, whose own error would come first; a sparse size by its
        # dimensions and class, never expanded: a huge one would allocate its full form; Codex on #18492)
        sz = []
        for a in (args[2], args[3]):
            if _m._istext(a):
                raise _err("Size inputs must be nonnegative integers.", "MATLAB:spdiags:InvalidSize")
            if type(a) is Sparse:
                if a.m * a.n != 1 or a.pr.dtype.kind == "c":
                    raise _err("Size inputs must be nonnegative integers.", "MATLAB:spdiags:InvalidSize")
                a = full(a)
            v = _m._arr(a)
            if v.size != 1 or v.dtype.kind == "c":
                raise _err("Size inputs must be nonnegative integers.", "MATLAB:spdiags:InvalidSize")
            sz.append(_m._scalar(a))
        m, n = sz
        if not all(0 <= v < _math.inf and v == _math.floor(v) for v in (m, n)):
            raise _err("Size inputs must be nonnegative integers.", "MATLAB:spdiags:InvalidSize")
        if m * n > 2 ** 48 - 1 or max(m, n) > 2 ** 48 - 1:
            # (the limit sparse(i, j, v, m, n) reports, on either dimension too, since 1e20-by-0 has no elements;
            # 1e20 overflowed int() below)
            raise _err("Requested %.15gx%.15g sparse matrix exceeds the maximum allowed size." % (m, n))
        m, n = int(m), int(n)
        rows, cols, vals = [], [], []
    if B.ndim == 1:
        B = B.reshape((-1, len(ds)))
    if B.shape[0] == 1 and B.shape[1] in (1, len(ds)):
        # (a scalar or a row, one element per diagonal: each diagonal constant, as spdiags's page
        # allows Bin to be a scalar or vector, only a column or matrix needing min(m, n) rows)
        constant = True
    else:
        constant = False
        if B.shape[0] < min(m, n):
            raise _err("spdiags: a column of the first input must have at least min(m,n) = %d elements." % min(m, n))
    for c, d in enumerate(ds):
        i, j, b = _diag_index(m, n, d)
        col = B[:, c if B.shape[1] > 1 else 0]
        rows.append(i)
        cols.append(j)
        # (a value past its column's end is not stored)
        ok = np.ones(b.size, dtype=bool) if constant else b < B.shape[0]
        if not constant and not np.all(ok):
            rows[-1], cols[-1], b = i[ok], j[ok], b[ok]
        vals.append(np.full(i.size, col[0], dtype=col.dtype) if constant else col[b])
    vals = [_as_class(v, cls) for v in vals]
    return make(m, n, np.concatenate(rows) if rows else np.zeros(0, dtype=_I), np.concatenate(cols) if cols else np.zeros(0, dtype=_I),
                np.concatenate(vals) if vals else np.zeros(0))


def _rand_values(name, k):
    return _m._arr(_m._B[name].f(1, float(k), 1.0)).reshape(-1)


def _sprand(name, args):
    if len(args) == 1:
        S = _as_sparse(args[0])
        return make(S.m, S.n, S.ir, _cols(S), _rand_values(name, S.pr.size) if S.pr.size else np.zeros(0))
    m, n = int(_m._scalar(args[0])), int(_m._scalar(args[1]))
    density = _density(args[2])
    want = int(round(m * n * density)) if m * n else 0
    if want == 0:
        return zeros(m, n)
    # (places drawn with replacement, a repeated one kept once, then their
    # values: consistent with the documented "approximately density*m*n
    # uniformly distributed nonzero entries" and "significantly fewer ... if
    # m*n is small or density is large", and with the published
    # nnz(sprand(500, 1000, 0.1)) of 47663.  The exact places and values are
    # not claimed to be MATLAB's)
    i = _m._arr(_m._B["randi"].f(1, float(m), float(want), 1.0)).reshape(-1).astype(_I) - 1
    j = _m._arr(_m._B["randi"].f(1, float(n), float(want), 1.0)).reshape(-1).astype(_I) - 1
    key = np.unique(i * n + j)
    vals = _rand_values(name, key.size)
    return make(m, n, key // n, key % n, vals)


def _density(d):
    v = _m._scalar(d)
    if not (0.0 <= v <= 1.0):
        raise _err("Density must be between 0 and 1.")
    return v


def _sprand_b(nargout, *args):
    return _sprand("rand", args)


def _sprandn_b(nargout, *args):
    return _sprand("randn", args)


def _symmetric_places(n, density):
    """distinct random places on and below the diagonal, row * n + column in order, until a symmetric n-by-n matrix with
    them has density * n^2 nonzeros"""
    want = int(round(density * n * n))
    keys = np.zeros(0, dtype=_I)
    count = 0
    places = n * (n + 1) // 2
    while count < want:
        if 2 * keys.size >= places:
            # (most places taken: the rest from the ones still free, in a
            # random order, rather than sampling until they turn up)
            free = np.setdiff1d(_lower_keys(n), keys, assume_unique=True)
            order = _m._arr(_m._B["randperm"].f(1, float(free.size))).reshape(-1).astype(_I) - 1
            keys = np.concatenate([keys, free[order]])
            weight = np.where(keys // n == keys % n, 1, 2)
            keys = keys[:int(np.searchsorted(np.cumsum(weight), want)) + 1]
            break
        k = max(16, want - count)
        i = _m._arr(_m._B["randi"].f(1, float(n), float(k), 1.0)).reshape(-1).astype(_I) - 1
        j = _m._arr(_m._B["randi"].f(1, float(n), float(k), 1.0)).reshape(-1).astype(_I) - 1
        lo, hi = np.minimum(i, j), np.maximum(i, j)
        new = hi * n + lo  # (row hi, column lo: on or below the diagonal)
        allk = np.concatenate([keys, new])
        _, first = np.unique(allk, return_index=True)
        keys = allk[np.sort(first)]
        weight = np.where(keys // n == keys % n, 1, 2)
        total = np.cumsum(weight)
        if total.size and total[-1] >= want:
            keys = keys[:int(np.searchsorted(total, want)) + 1]
        count = int(np.sum(np.where(keys // n == keys % n, 1, 2))) if keys.size else 0
        if keys.size >= n * (n + 1) // 2:
            break
    return np.sort(keys)


def _rotated(w, density):
    """a symmetric matrix with the eigenvalues w and about density * n^2 nonzeros: diag(w) turned in random planes, a
    rotation of rows and columns p and q at a time (which keeps every eigenvalue), until it is full enough.  As
    (rows, columns, values)"""
    n = w.size
    row = [({i: float(w[i])} if w[i] != 0 else {}) for i in range(n)]
    count, want = int(np.count_nonzero(w)), int(round(density * n * n))
    # (equal eigenvalues stay diagonal however they are turned: 4 n log2(n) turns fill any other matrix)
    turns = 4 * n * (int(_math.log2(n)) + 1) if n > 1 and np.any(w != w[0]) else 0
    while turns > 0 and count < want:
        k = min(turns, n)
        turns -= k
        P = (_rand_values("rand", k) * n).astype(_I).tolist()
        Q = (_rand_values("rand", k) * (n - 1)).astype(_I).tolist()
        for p, q, t in zip(P, Q, (_rand_values("rand", k) * (2 * _math.pi)).tolist()):
            if count >= want:
                break
            q += q >= p
            c, s, a, b = _math.cos(t), _math.sin(t), row[p], row[q]
            app, aqq, apq = a.pop(p, 0.0), b.pop(q, 0.0), a.pop(q, 0.0)
            b.pop(p, None)
            count -= (app != 0) + (aqq != 0) + 2 * (apq != 0) + 2 * (len(a) + len(b))
            u, v = {}, {}
            for j in set(a) | set(b):
                x, y = a.get(j, 0.0), b.get(j, 0.0)
                other = row[j]
                for d, i, z in ((u, p, c * x - s * y), (v, q, s * x + c * y)):
                    if z != 0:
                        d[j] = other[i] = z
                    else:
                        other.pop(i, None)
            count += 2 * (len(u) + len(v))
            for d, i, j, z in ((u, p, p, c * c * app - 2 * c * s * apq + s * s * aqq),
                               (v, q, q, s * s * app + 2 * c * s * apq + c * c * aqq),
                               (u, p, q, c * s * (app - aqq) + (c * c - s * s) * apq)):
                if z != 0:
                    d[j] = z
                    count += 1 if i == j else 2
                    if i != j:
                        v[p] = z
            row[p], row[q] = u, v
    i = np.repeat(np.arange(n, dtype=_I), np.array([len(d) for d in row], dtype=_I))
    j = np.array([k for d in row for k in d], dtype=_I)
    return i, j, np.array([z for d in row for z in d.values()], dtype=np.float64)


def _outer_sum(n, keys, rc):
    """a positive definite matrix of condition number about 1/rc (exactly, but for rounding, up to n = 500) with
    nonzeros at the given places on and below the diagonal, and on it: the sum of the outer products v v' of random
    vectors v with one or two nonzeros, one for each place, and a multiple of the identity"""
    k = np.arange(n, dtype=_I)
    lo, hi = keys % n, keys // n
    two = lo != hi
    x, y = _rand_values("randn", keys.size), _rand_values("randn", keys.size)
    rows = np.concatenate([lo, hi[two], hi[two], lo[two]])
    cols = np.concatenate([lo, hi[two], lo[two], hi[two]])
    xy = (x * y)[two]
    S = make(n, n, rows, cols, np.concatenate([x * x, (y * y)[two], xy, xy]))
    if n <= 500:
        w = np.linalg.eigvalsh(_m._mat(full(S)))
        low, high = float(w[0]), float(w[-1])
    else:
        # (the largest eigenvalue by the power method; the smallest is at least 0)
        ir, jc, pr = S.ir, _cols(S), S.pr
        z, low, high = np.ones(n) + _rand_values("rand", n), 0.0, 0.0
        for _ in range(50):
            t = np.bincount(ir, weights=pr * z[jc], minlength=n)
            high = float(np.max(np.abs(t)))
            if high == 0:
                break
            z = t / high
    # ((high + c) / (low + c) = 1 / rc)
    if rc == 1 or n == 1:
        return k, k, np.ones(n)
    if high == low:
        # (no two eigenvalues to move apart: a diagonal matrix)
        return k, k, float(rc) ** (k / (n - 1))
    c = (rc * high - low) / (1 - rc)
    top = high + c
    return (np.concatenate([S.ir, k]), np.concatenate([_cols(S), k]),
            np.concatenate([S.pr / top, np.full(n, c / top)]))


def _sprandsym_b(nargout, *args):
    """sprandsym(S), (S, [], rc, 3), (n, density), (n, density, rc), (n, density, rc, kind) and a class name after
    them, as its page says. The constructions are Sagebrush's own, from the page's words ("random Jacobi rotations",
    "a shifted sum of outer products"), so the values are not MATLAB's"""
    args, kind = list(args), "double"
    if len(args) > 1 and _m._istext(args[-1]):
        kind = _m._text(args.pop())
        if kind not in ("double", "single"):
            raise _err("sprandsym: the class must be 'double' or 'single'.")
    if len(args) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    form = _m._scalar(args[3]) if len(args) == 4 else 0
    if len(args) == 4 and form not in (1, 2, 3):
        raise _err("sprandsym: kind must be 1, 2 or 3.")
    if len(args) == 1 or form == 3:
        S = _as_sparse(args[0])
        if S.m != S.n:
            raise _err("Matrix must be square.")
        L = tri(S, 0, True)
        n, keys = S.n, np.sort(L.ir * S.n + _cols(L))
    else:
        n = _int(_scalar_arg(args[0], "Size inputs"), "Size inputs")
        density = _density(args[1])
        keys = None
    if len(args) < 3:
        if keys is None:
            keys = _symmetric_places(n, density)
        R = make(n, n, keys // max(n, 1), keys % max(n, 1), _rand_values("randn", keys.size) if keys.size else np.zeros(0))
        R = binop("plus", R, transpose(tri(R, -1, True)))
    else:
        rc = _m._farr(full(args[2]) if type(args[2]) is Sparse else args[2]).reshape(-1)
        if rc.dtype.kind == "c" or not np.all((rc >= 0) & (rc <= 1)):
            raise _err("sprandsym: rc must lie between 0 and 1.")
        if rc.size != 1 and (form in (2, 3) or rc.size != n):
            raise _err("sprandsym: rc must be a scalar%s." % ("" if form in (2, 3) else " or a vector of n eigenvalues"))
        if form in (2, 3):
            i, j, v = _outer_sum(n, keys if form == 3 else _symmetric_places(n, density), float(rc[0])) if n else (np.zeros(0),) * 3
        else:
            w = np.array(rc, dtype=np.float64)
            if rc.size == 1 and n:
                # (the largest magnitude 1 and the smallest rc; the ones between spread evenly in their exponents,
                # or, for a singular matrix, evenly)
                t = np.arange(n) / max(n - 1, 1)
                w = np.ones(1) if n == 1 else rc[0] ** t if rc[0] > 0 else 1 - t
                if n > 1:
                    w[-1] = rc[0]
                if not form:
                    w = np.where(_rand_values("rand", n) < 0.5, -w, w)
            if n:
                w = w[np.argsort(_rand_values("rand", n), kind="stable")]
            i, j, v = _rotated(w, density) if n else (np.zeros(0),) * 3
        R = make(n, n, i, j, v)
    return _cast(R, kind)


def _lower_keys(n):
    """row * n + column of each place on or below the diagonal of an n-by-n matrix"""
    k = np.arange(n * n, dtype=_I)  # (already in order)
    return k[k // n >= k % n]


def _like_proto(args):
    if len(args) >= 2 and _m._istext(args[-2]) and _m._text(args[-2]).lower() == "like":
        return args[-1]
    return None


def _like_fn(name, ok):
    f = _full_fn(name)

    def g(nargout, *args):
        proto = _like_proto(args)
        if type(proto) is Sparse:
            if not ok:
                raise _err('Sparse input following "like" is not supported.', "MATLAB:%s:sparsePrototype" % name)
            if name in ("true", "false"):
                # (a logical result, from a logical prototype only, as the pages say: never
                # the prototype's class or complexity)
                if class_(proto) != "logical":
                    raise _err("%s: the prototype following \"like\" must be logical." % name)
                return from_full(f(nargout, *args[:-2]))
            # (the prototype's class and complexity, from its storage)
            r = from_full(f(nargout, *(args[:-2] + (_m.Char(class_(proto)),))))
            if proto.pr.dtype.kind == "c":
                r = _new(r.m, r.n, r.jc, r.ir, r.pr.astype(np.complex64 if class_(proto) == "single" else np.complex128))
            return r
        return f(nargout, *args)
    return g


def _cast_b(nargout, x, *args):
    """cast(x, class), cast(x, 'like', p): p's class, sparsity and complexity"""
    if len(args) == 2 and _m._istext(args[0]) and _m._text(args[0]).lower() == "like":
        p = args[1]
        cls = _m.class_(p)
        pc = (p.pr.dtype.kind == "c") if type(p) is Sparse else (_m._isnumlike(p) and _m._arr(p).dtype.kind == "c")
        if type(x) is Sparse and (type(p) is Sparse or cls in ("double", "single", "logical")):
            # (on the stored values: neither matrix expanded)
            v = x.pr
            if cls == "logical":
                v = _truth(v)
            else:
                single = cls == "single"
                if pc or v.dtype.kind == "c":
                    v = v.astype(np.complex64 if single else np.complex128)
                else:
                    v = v.astype(np.float32 if single else np.float64)
            r = make(x.m, x.n, x.ir, _cols(x), v)
            if pc and r.pr.dtype.kind != "c":
                r = _new(r.m, r.n, r.jc, r.ir, r.pr.astype(np.complex64 if cls == "single" else np.complex128))
            return r if type(p) is Sparse else full(r)
        r = _m._B[cls].f(1, full(x) if type(x) is Sparse else x) if cls in _m._B else x
        if type(p) is Sparse:
            r = from_full(r)
        if pc:
            if type(r) is Sparse:
                r = _new(r.m, r.n, r.jc, r.ir, r.pr.astype(np.complex64 if cls == "single" else np.complex128))
            else:
                a = _m._arr(r)
                r = _m._canon(a.astype(np.complex64 if cls == "single" else np.complex128))
        return r
    if len(args) != 1 or not _m._istext(args[0]):
        raise _err("Unsupported data type for conversion.")
    cls = _m._text(args[0])
    if cls not in _m._B:
        raise _err("Unsupported data type for conversion: '%s'." % cls)
    return _m._B[cls].f(1, x)


def _accumarray_b(nargout, *args):
    sparse_ = len(args) >= 6 and _m._numel(args[5]) == 1 and _m.cond(args[5])
    r = _FULL["accumarray"](nargout, *[full(a) if type(a) is Sparse else a for a in args])
    return from_full(r) if sparse_ else r


# matrix structure: for full matrices too
def _structure(S):
    S = _as_sparse(S)
    return S, S.ir, _cols(S)


def _skew_arg(args, name):
    """issymmetric's and ishermitian's mode: 'nonskew' (the default) or 'skew'"""
    if not args:
        return False
    mode = _m._text(args[0]).lower() if _m._istext(args[0]) else None
    if mode not in ("skew", "nonskew"):
        raise _err("Second input must be 'skew' or 'nonskew'.")
    return mode == "skew"


def _issymmetric_b(nargout, x, *args):
    if not (_m._isnumlike(x) or type(x) is Sparse) or len(_m._dims(x)) > 2:
        return False
    if type(x) is not Sparse and _m.class_(x) in _m._INTS:
        # (integer classes, which a sparse matrix can't hold; differences in double, so that -intmin is not intmax)
        x = _m._box(_m._farr(x))
    S = _as_sparse(x)
    if S.m != S.n:
        return False
    skew = _skew_arg(args, "issymmetric")
    T = transpose(S)
    return nnz(binop("ne", S, unop("uminus", T) if skew else T)) == 0


def _ishermitian_b(nargout, x, *args):
    if not (_m._isnumlike(x) or type(x) is Sparse) or len(_m._dims(x)) > 2:
        return False
    if type(x) is not Sparse and _m.class_(x) in _m._INTS:
        # (integer classes, which a sparse matrix can't hold; differences in double, so that -intmin is not intmax)
        x = _m._box(_m._farr(x))
    S = _as_sparse(x)
    if S.m != S.n:
        return False
    skew = _skew_arg(args, "ishermitian")
    T = transpose(S, conj=True)
    return nnz(binop("ne", S, unop("uminus", T) if skew else T)) == 0


def _banded(x):
    """the bandwidths of a sparse matrix, or of a full one of any numeric class; None for an array of more dimensions,
    which is neither triangular nor banded"""
    if type(x) is Sparse:
        return bandwidths(x)
    if not _m._isnumlike(x) or type(x) is _m.Char:
        raise _err("The matrix must be numeric or logical, not %s." % _m.class_(x))
    a = _m._arr(x)
    if a.ndim > 2:
        return None
    # (stored transposed: the first index is the column)
    c, r = np.nonzero(a)
    d = r - c
    return (max(int(d.max()), 0), max(int(-d.min()), 0)) if d.size else (0, 0)


def _bandwidth_b(nargout, x, which=None):
    if len(_m._dims(x)) > 2:
        raise _err("bandwidth: the matrix must have two dimensions.")
    w = None if which is None else _m._text(which).lower()
    if w not in (None, "lower", "upper"):
        raise _err("bandwidth: the type must be 'lower' or 'upper'.")
    kl, ku = _banded(x)
    if w is not None:
        return float(kl if w == "lower" else ku)
    return [float(kl), float(ku)] if nargout > 1 else float(kl)


def _isbanded_b(nargout, x, lower, upper):
    kl, ku = _m._int_arg(lower, "lower bandwidth"), _m._int_arg(upper, "upper bandwidth")
    if kl < 0 or ku < 0:
        raise _err("isbanded: the bandwidths must be nonnegative integers.")
    b = _banded(x)
    return b is not None and b[0] <= kl and b[1] <= ku


def _istril_b(nargout, x):
    b = _banded(x)
    return b is not None and b[1] == 0


def _istriu_b(nargout, x):
    b = _banded(x)
    return b is not None and b[0] == 0


def _isdiag_b(nargout, x):
    return _banded(x) == (0, 0)


# ------------------------------------------------------------------ built-in functions

def _int(x, what="Sparse matrix sizes", clip=False):
    v = _m._scalar(x)
    if clip and v < 0:
        return 0
    if v != v or v != _math.floor(v) or v < 0 or v == _math.inf:
        raise _err("%s must be nonnegative integers." % what)
    return int(v)


def _ijv(x):
    a = _m._arr(index_arg(x))
    return a.reshape(-1)


def sparse_(nargout, *args):
    n = len(args)
    if n == 1:
        return from_full(args[0])
    args, cls = _typename(args)
    if len(args) == 2:
        # (sparse(m, n) and sparse(m, n, typename): all zero)
        m, nn = (_int(_scalar_arg(a, "Sparse matrix sizes"), "Sparse matrix sizes") for a in args)
        _size_limit(m, nn)
        return _zeros_of(m, nn, cls)
    if len(args) < n:
        raise _err("sparse takes a class name only after two sizes: sparse(m, n, typename).")
    if n not in (3, 5, 6):
        raise _err("Too many input arguments." if n > 6 else "Not enough input arguments.")
    if _m.class_(args[0]) != _m.class_(args[1]):
        raise _err("sparse: the row and column subscripts must have the same class, not %s and %s."
                   % (_m.class_(args[0]), _m.class_(args[1])), "MATLAB:sparsfcn:subscriptClassMismatch")
    iv, jv, vv = (_ijv(a) for a in args[:3])
    room = max(iv.size, jv.size, vv.size, 1)
    vcls = _m.class_(args[2])
    # (sparse's page: the values are double, single or logical; single values give a single sparse matrix, #16572)
    if vcls not in ("double", "single", "logical"):
        raise _err("Undefined function 'sparse' for input arguments of type '%s'." % _m.class_(args[2]), "MATLAB:UndefinedFunction")
    for v in (iv, jv):
        if v.dtype.kind == "c" or (v.size and (np.any(v != np.floor(v)) or np.any(v < 1))):
            raise _err("Index into matrix must be positive.", "MATLAB:sparsfcn:nonPosIndex") if v.size and np.all(v == np.floor(v)) else \
                _err("Sparse matrix indices must be positive integers.", "MATLAB:sparsfcn:nonIntegerIndex")
    sizes = [v.size for v in (iv, jv, vv)]
    if sizes[0] == sizes[1] == 1 and sizes[2] > 1:
        # (sparse's page: a v of several values needs an i or a j of as many)
        raise _err("Vectors must be the same length.", "MATLAB:samelen")
    if 0 in sizes and max(sizes) <= 1:
        # (a scalar with an empty: no entries; the scalar indices still give the size)
        k = 0
    else:
        k = max(sizes)
    parts = []
    for v in (iv, jv, vv):
        if v.size not in (1, k) and not (k == 0 and v.size == 1):
            raise _err("Vectors must be the same length.", "MATLAB:samelen")
        parts.append(np.repeat(v, k) if v.size == 1 and k != 1 else v)
    if k == 0:
        m0 = int(np.max(iv)) if iv.size else 0
        n0 = int(np.max(jv)) if jv.size else 0
        iv, jv = np.zeros(0), np.zeros(0)
        # (no entries, but logical values still give a logical matrix)
        vv = np.zeros(0, dtype={"logical": bool, "single": np.float32}.get(vcls, np.float64))
    else:
        iv, jv, vv = parts
    if n >= 5:
        m, nn = _int(args[3]), _int(args[4])
        if iv.size and (int(np.max(iv)) > m or int(np.max(jv)) > nn):
            raise _err("Index exceeds array bounds.", "MATLAB:sparsfcn:indexOutOfRange")
    elif k == 0:
        m, nn = m0, n0
    else:
        m = int(np.max(iv)) if iv.size else 0
        nn = int(np.max(jv)) if jv.size else 0
    _size_limit(m, nn)
    if vv.dtype.kind == "c" and not np.any(vv.imag):
        vv = np.array(vv.real)
    S = make(m, nn, iv.astype(_I) - 1, jv.astype(_I) - 1, vv)
    if n == 6:
        S.cap = _int(args[5], "nzmax")
    else:
        # (room for every triplet given, zeros and repeated ones too: nzmax's default on sparse's page)
        S.cap = room
    return S


def _size_limit(m, n):
    if m * n > 2 ** 48 - 1 or max(m, n) > 2 ** 48 - 1:
        raise _err("Requested %dx%d sparse matrix exceeds the maximum allowed size." % (m, n))


def full_b(nargout, x):
    return full(x)


def _size_args(args, name):
    if not args:
        return 1, 1
    if len(args) == 1:
        d = [float(x) for x in _m._arr(args[0]).reshape(-1)]
        if len(d) == 1:
            k = _int(d[0], "Size inputs", True)
            return k, k
        if len(d) == 2:
            return _int(d[0], "Size inputs", True), _int(d[1], "Size inputs", True)
        raise _err("N-dimensional sparse arrays are not supported.")
    return tuple(_int(_scalar_arg(a, "Size inputs"), "Size inputs", True) for a in args)


def _typename(args):
    """the arguments without a trailing class name, and that class ("double" when there is none)"""
    if not args or not _m._istext(args[-1]):
        return args, "double"
    cls = _m._text(args[-1])
    if cls not in ("double", "single", "logical"):
        raise _err('sparse: the data type must be "double", "single" or "logical".')
    return args[:-1], cls


_DTYPES = {"double": np.float64, "single": np.float32, "logical": bool}


def _zeros_of(m, n, cls):
    return _new(m, n, np.zeros(n + 1, dtype=_I), np.zeros(0, dtype=_I), np.zeros(0, dtype=_DTYPES[cls]))


def speye_(nargout, *args):
    args, cls = _typename(args)
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    m, n = _size_args(args, "speye")
    k = np.arange(min(m, n), dtype=_I)
    return make(m, n, k, k, np.ones(k.size, dtype=_DTYPES[cls]))


def spalloc_(nargout, m, n, nzmax=None, typename=None):
    m, n = (_scalar_arg(a, "Sparse matrix sizes") for a in (m, n))
    S = _zeros_of(_int(m), _int(n), "double" if typename is None else _typename([typename])[1])
    if nzmax is not None:
        S.cap = _int(nzmax, "nzmax")
    return S


def spones_(nargout, S):
    S = from_full(S, "spones")
    return _new(S.m, S.n, S.jc.copy(), S.ir.copy(), np.ones(S.pr.size))


def issparse_(nargout, x):
    return type(x) is Sparse


def nnz_(nargout, x):
    if type(x) is Sparse:
        return float(nnz(x))
    return _m.nnz_(x)


def nzmax_(nargout, x):
    if type(x) is Sparse:
        return float(nzmax(x))
    return float(_m._numel(x))


def nonzeros_(nargout, x):
    if type(x) is not Sparse:
        a = _m._arr(x).reshape(-1)
        v = a[a != 0]
        return _m._box(np.array(v.reshape((1, -1))))
    return _m._box(np.array(x.pr.reshape((1, -1))))


def S_vals(S):
    return S.pr.astype(np.float64) if S.pr.dtype.kind == "b" else S.pr


def _scalar_arg(v, what):
    """a count or a size as one real number: neither a vector's first element nor a complex number's real part"""
    a = _m._arr(full(v) if type(v) is Sparse else v) if _m._isnumlike(v) or type(v) is Sparse else None
    if a is None or a.size != 1 or a.dtype.kind == "c" and np.any(a.imag):
        raise _err("%s must be a real scalar." % what)
    return v


def find_(nargout, x, k=None, direction=None):
    if type(x) is not Sparse:
        return _FULL["find"](nargout, x, *[a for a in (k, direction) if a is not None])
    S = x
    key = _keys(S)
    vals = S.pr
    sel = np.arange(key.size, dtype=_I)
    if k is not None:
        kk = _int(_scalar_arg(k, "Second argument"), "Second argument")
        if kk < 1:
            raise _err("Second argument must be a positive integer.", "MATLAB:find:InvalidN")
        d = "first" if direction is None else _m._text(direction, "direction").lower()
        if d not in ("first", "last"):
            raise _err('Invalid search direction. Use "first" or "last".', "MATLAB:find:InvalidDirection")
        last = d == "last"
        sel = sel[-kk:] if last and kk else sel[:kk] if not last else sel[:0]
    key, vals = key[sel], vals[sel]
    row = S.m == 1 and S.n != 1

    def shaped(a):
        a = np.array(a, dtype=np.float64)
        if a.size == 0 and (S.m, S.n) in ((0, 0), (1, 1)):
            # ([] and a zero scalar give [], find's page)
            return np.zeros((0, 0))
        return _m._box(a.reshape((a.size, 1)) if row else a.reshape((1, a.size)))
    if nargout <= 1:
        return shaped(key + 1)
    out = [shaped(key % S.m + 1 if S.m else key), shaped(key // S.m + 1 if S.m else key)]
    if nargout >= 3:
        v = vals
        none = v.size == 0 and (S.m, S.n) in ((0, 0), (1, 1))
        out.append(_m._box(np.array(v.reshape((0, 0) if none else (v.size, 1) if row else (1, v.size)))))
    return out


def _operator_fn(name):
    f = _full_fn(name)
    op = getattr(_m, name)

    def g(nargout, *args):
        if len(args) == 2 and _has_sparse(args):
            return op(*args)
        return f(nargout, *args)
    return g


def _xor(nargout, a, b):
    if type(a) is Sparse or type(b) is Sparse:
        return binop("xor", a, b)
    return _FULL["xor"](nargout, a, b)


def _fvals_full(S):
    a = full_arr(S)
    return a.astype(np.float64) if a.dtype.kind == "b" else a


def _by_blocks(mats, n, fn, over=0):
    """the sparse matrix of n columns that fn gives, computed on full matrices, some columns at a time (about 2^20
    elements), so that neither a full matrix nor a full result is ever whole; for the columns j to k of the result fn
    takes the columns j to k + over of each of mats, stored transposed. For matrices with many nonzeros faster than
    work on the nonzeros, which must be put in order"""
    m = mats[0].m
    if m * (n + over) <= 1 << 20:
        return from_full(fn(*[_fvals_full(S) for S in mats]))
    step = max(1, (1 << 20) // max(m, 1), over)
    parts = []
    for j in range(0, n, step):
        k = min(j + step, n) + over
        blocks = []
        for S in mats:
            p, q = int(S.jc[j]), int(S.jc[k])
            a = np.zeros((k - j) * m, dtype=np.float64 if islogical(S) else S.pr.dtype)
            a[np.repeat(np.arange(k - j, dtype=_I) * m, np.diff(S.jc[j:k + 1])) + S.ir[p:q]] = S.pr[p:q]
            blocks.append(a.reshape((k - j, m)))
        parts.append(from_full(fn(*blocks)))
    if len(parts) == 1:
        return parts[0]
    at = np.cumsum([0] + [P.pr.size for P in parts])
    jc = np.concatenate([np.zeros(1, dtype=_I)] + [P.jc[1:] + at[i] for i, P in enumerate(parts)])
    return _new(parts[0].m, n, jc.astype(_I), np.concatenate([P.ir for P in parts]), _canon_vals(np.concatenate([P.pr for P in parts])))


def _hypot_s(f, nargout, *args):
    """hypot: sparse for two sparse operands, computed on their nonzeros when the sizes agree; full for a mixed pair"""
    if len(args) != 2 or type(args[0]) is not Sparse or type(args[1]) is not Sparse:
        return f(nargout, *_fulls(args))
    a, b = args
    if (a.m * a.n == 1) != (b.m * b.n == 1) and not (islogical(a) or islogical(b)):
        r = _on_stored("hypot", f, nargout, args)
        if r is not None:
            return r
    if (a.m, a.n) != (b.m, b.n) or islogical(a) or islogical(b):
        return from_full(f(nargout, full(a), full(b)))  # (for logical ones hypot's refusal)
    if (a.pr.size + b.pr.size) * 10 >= a.m * a.n:
        return _by_blocks((a, b), a.n, lambda x, y: _m._arr(f(nargout, _m._box(x), _m._box(y))))
    keys, va, vb = _union(a, b)
    # (each operand in its own class: single arithmetic for a single one, as for full matrices)
    va, vb = (_m._box(v.astype(x.pr.dtype).reshape((1, -1))) for v, x in ((va, a), (vb, b)))
    r = f(nargout, va, vb)
    return _from_keys(a.m, a.n, keys, _m._arr(r).reshape(-1), _m.class_(r))


def _trace_s(f, nargout, *args):
    r = _on_stored("trace", f, nargout, args)
    return f(nargout, *_fulls(args)) if r is None else r


def _keeping(name, keep):
    """the results numbered in keep are sparse, computed on the full matrix"""
    def on(f, nargout, *args):
        r = f(nargout, *_fulls(args))
        return _sparse_results(r, keep) if _keeps_sparse(name, args) else r
    return on


_diff_full = _keeping("diff", (0,))
# (diff works by blocks of full columns from one nonzero in 12 up at order 1, in 36 at order 2, and so on, as each order
# works on the nonzeros of the one before: measured for n = 200 to 2000)
DIFF_BLOCKS = 6


def _diff_s(f, nargout, x, n=1.0, dim=None):
    """diff of a sparse matrix, without the full one; what else diff takes and refuses is the full one's"""
    if type(x) is Sparse and not _m._istext(n) and not _m._istext(dim):
        # (the order and the dimension read as the full one reads them: of any class, an empty order 1)
        order = 1 if _m._numel(n) == 0 else _m._int_arg(index_arg(n))
        d = _m._default_dim((x.m, x.n)) if dim is None else _m._int_arg(index_arg(dim))
        size = x.m if d == 1 else x.n if d == 2 else 0
        if order == 0 and d >= 1:
            return x
        if 1 <= size <= order:
            return _zeros_of(0 if d == 1 else x.m, 0 if d == 2 else x.n, "single" if class_(x) == "single" else "double")
        if 1 <= order < size:
            x = _cast(x, "double") if islogical(x) else x
            if x.pr.size * order * (order + 1) * DIFF_BLOCKS >= x.m * x.n:
                def fn(a):
                    with np.errstate(invalid="ignore", over="ignore"):
                        for _ in range(order):
                            a = np.diff(a, axis=2 - int(d))
                    return a
                return _by_blocks((x,), x.n, fn) if d == 1 else _by_blocks((x,), x.n - order, fn, order)
            for _ in range(order):
                # (each element once in the difference it ends and once, negated, in the one it begins)
                size -= 1
                m, nn = (size, x.n) if d == 1 else (x.m, size)
                rows, cols = x.ir, _cols(x)
                hi, lo = (rows > 0, rows < size) if d == 1 else (cols > 0, cols < size)
                key = cols * m + rows
                key = np.concatenate([key[hi] - (1 if d == 1 else m), key[lo]])
                rows = np.concatenate([rows[hi] - 1 if d == 1 else rows[hi], rows[lo]])
                vals = np.concatenate([x.pr[hi], -x.pr[lo]])
                at = np.argsort(key, kind="stable")
                key, vals, rows = key[at], vals[at], rows[at]
                two = np.flatnonzero(key[1:] == key[:-1])
                if two.size:
                    with np.errstate(invalid="ignore", over="ignore"):
                        vals[two] += vals[two + 1]
                    once = np.ones(key.size, dtype=bool)
                    once[two + 1] = False
                    key, vals, rows = key[once], vals[once], rows[once]
                x = _in_order(m, nn, key, vals, rows)
            return x
    return _diff_full(f, nargout, x, n, *(() if dim is None else (dim,)))


def _dims_moved(f, nargout, x, *args):
    """ipermute and shiftdim: by permute and reshape, which keep a sparse matrix sparse"""
    return f(nargout, x, *_fulls(args))


def _shiftdim_s(f, nargout, x, *args):
    """shiftdim: as _dims_moved; with new leading dimensions the result has more than two, so it is full"""
    n = _fulls(args[:1])
    if type(x) is Sparse and n and _m._isnumlike(n[0]) and _m._numel(n[0]) == 1 and _m._scalar(n[0]).real < 0:
        return _sparse_results(f(nargout, full(x), *_fulls(args)), (0,))
    return _dims_moved(f, nargout, x, *args)


def _bsxfun_s(f, nargout, *args):
    """bsxfun: passed on to its function, whose result it gives, so that bsxfun(@plus, S, T) is S + T; beside an array of
    more than two dimensions as the full matrix"""
    return f(nargout, *(_fulls(args) if any(len(_m._dims(a)) > 2 for a in args) else args))


def _pages_s(conj):
    def on(f, nargout, *args):
        # (a sparse matrix is one page)
        return transpose(args[0], conj) if len(args) == 1 else f(nargout, *args)
    return on


def _no_sparse(name):
    def on(f, nargout, *args):
        raise _err("%s: the input cannot be sparse. Use full to convert it." % name)
    return on


# What a built-in does with sparse arguments, where that isn't its result for the full matrices: called by _expanding's
# wrapper, only when an argument is sparse, so that full arguments go the same way whether or not this file is loaded.
_ON_SPARSE = {"hypot": _hypot_s, "diff": _diff_s, "mode": _keeping("mode", (0, 1))}
_ON_SPARSE.update((_n, _keeping(_n, (0,))) for _n in "cummax cummin trapz cumtrapz cross gammaln".split())
_ON_SPARSE.update(trace=_trace_s, bsxfun=_bsxfun_s, ipermute=_dims_moved, shiftdim=_shiftdim_s, pagetranspose=_pages_s(False), pagectranspose=_pages_s(True))
# ("x cannot be sparse", each one's page)
_ON_SPARSE.update((_n, _no_sparse(_n)) for _n in "erf erfc erfcx erfinv erfcinv".split())


def _refusing(name, msg, ident):
    """a built-in MATLAB does not take sparse arguments to"""
    f = _full_fn(name)

    def g(nargout, *args):
        if _has_sparse(args):
            raise _err(msg, ident)
        return f(nargout, *args)
    return g


def isreal_(nargout, x):
    if type(x) is Sparse:
        return x.pr.dtype.kind != "c"
    return _FULL["isreal"](nargout, x)


_NATIVE = {
    "sparse": sparse_, "full": full_b, "speye": speye_, "spalloc": spalloc_, "spones": spones_,
    "issparse": issparse_, "nnz": nnz_, "nzmax": nzmax_, "nonzeros": nonzeros_, "find": find_,
    "isreal": isreal_,
}
# built-ins that take a sparse matrix as it is: they ask only its size and
# class, or pass it on (subsref and subsasgn index it)
_PASS = set("""size numel length ndims isempty isscalar isvector ismatrix isrow iscolumn issquare class isa
isnumeric isfloat islogical isinteger mustBeReal mustBeNonmissing ischar iscell isstruct isstring iscellstr isobject is_function_handle
disp display feval struct cell deal isfield whos exist clear jsonencode anynan allfinite typecast
height width isStringScalar convertStringsToChars convertCharsToStrings
plus minus times rdivide ldivide power mtimes mrdivide mldivide mpower eq ne lt le gt ge and or not uminus uplus
transpose ctranspose cat horzcat vertcat
pcg minres gmres bicgstab lsqr eigs subsref subsasgn containers.Map""".split())
_FULL = {}  # the built-ins as they were, for full arguments
_active = [False]
# (isequal compares stored elements; complex of sparse parts is sparse; the two validators ask whether the value is)
_PASS |= {"isequal", "isequaln", "complex", "mustBeNonsparse", "mustBeSparse"}


def _has_sparse(args):
    for a in args:
        if type(a) is Sparse:
            return True
    return False


def _fulls(args):
    return [full(a) if type(a) is Sparse else a for a in args]


def _full_fn(name):
    """the built-in for full arguments; a lazy family's stub is looked up at each call, since late() puts the real one
    in its place"""
    f = _FULL[name]
    if getattr(f, "_lazy_family", False):
        return lambda nargout, *args: _FULL[name](nargout, *args)
    return f


def _expanding(name, b):
    """a built-in that sees sparse arguments as the full matrices they stand for, or does with them what _ON_SPARSE
    says"""
    f = b.f
    on = _ON_SPARSE.get(name)

    def g(nargout, *args):
        if _has_sparse(args):
            if on is not None:
                return on(f, nargout, *args)
            args = _fulls(args)
        return f(nargout, *args)
    g._expanding = True
    # (the built-in's documentation stays its own: the documentation search reads the built-in's function, which is
    # this wrapper once sparse matrices are active; #17190)
    g.__doc__ = f.__doc__
    return g


def activate():
    """(once) make the built-ins take sparse matrices"""
    if _active[0]:
        return
    _active[0] = True
    for name, b in list(_m._B.items()):
        if name in _NATIVE or name in _PASS or getattr(b.f, "_lazy_family", False):
            # a lazy family's stub stays as it is: its first call imports the family, whose real built-ins late()
            # wraps, so the real built-in's argument counts are checked before sparse arguments are expanded, as
            # when the family is loaded first (Codex on #17202: optimget(sparse(1e6,1e5)) must be MATLAB:minrhs)
            continue
        _FULL[name] = b.f
        b.f = _expanding(name, b)


def late(names):
    """a lazily loaded family's built-ins, registered after activate(): wrapped as activate() wraps the start's,
    so that a family moved out of the start (_matlab._lazy_family) sees sparse arguments as it did there, on its
    first call and after (Codex on #17162: eigs's sparse B meant one thing through the stub, another after)"""
    for name in names:
        # (one that this file computes for sparse arguments: the family's file registered the full matrices' over it)
        b = _m._B.get(name)
        if b is not None and name in _NATIVE and b.f is not _NATIVE[name]:
            _FULL[name] = b.f
            b.f = _NATIVE[name]
    if not _active[0]:
        return
    for name in names:
        b = _m._B.get(name)
        if b is None or name in _NATIVE or name in _PASS or getattr(b.f, "_expanding", False):
            continue
        _FULL[name] = b.f
        b.f = _expanding(name, b)


def _register():
    # (as in MATLAB mode's start, whenever this module is imported: over the built-ins of that point)
    start = _m._SPARSE_START
    _m._B["blkdiag"] = _m.Builtin(blkdiag_b, "blkdiag")
    _PASS.add("blkdiag")  # (it takes sparse arguments itself, and its stub is registered after _SPARSE_START)
    for name, f in (("spfun", _spfun_b), ("spdiags", _spdiags_b), ("sprand", _sprand_b), ("sprandn", _sprandn_b),
                    ("sprandsym", _sprandsym_b), ("normest", _normest_b), ("condest", _condest_b), ("cast", _cast_b),
                    ("issymmetric", _issymmetric_b), ("ishermitian", _ishermitian_b), ("bandwidth", _bandwidth_b),
                    ("isbanded", _isbanded_b), ("istril", _istril_b), ("istriu", _istriu_b), ("isdiag", _isdiag_b)):
        if name not in start:
            _m._B[name] = _m.Builtin(f, name)
            _PASS.add(name)
    for name, f in (("eig", _eig_b), ("svd", _svd_b), ("norm", _norm_b), ("cond", _cond_b), ("accumarray", _accumarray_b)):
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = f
    for name, ok in (("zeros", True), ("ones", True), ("eye", True), ("true", True), ("false", True), ("rand", False), ("randn", False), ("randi", False),
                     ("eps", True), ("realmax", True), ("realmin", True), ("flintmax", True)):
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = _like_fn(name, ok)
    for name in sorted(_ZERO_KEEPING | _SPARSE_FULL):
        if name in start:
            _FULL[name] = _m._B[name].f
            _NATIVE[name] = _elementwise_fn(name)
    for name in _SPARSE_OUT:
        if name in start:
            _FULL[name] = _m._B[name].f
            _SPARSE_OUT_FN[name] = _sparse_out(name)
            _NATIVE[name] = _SPARSE_OUT_FN[name]
    for name in ("fft2", "ifft2", "fftn", "ifftn"):
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = _fft_sizes_first(name)
    for name, f in _SPECIAL.items():
        if name in start:
            _FULL.setdefault(name, _m._B[name].f)
            _NATIVE[name] = f
    for name in ("plus", "minus", "times", "rdivide", "power"):
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = _operator_fn(name)
    for name in list(_m._INTS) + ["char"]:
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = _refusing(name, "Attempt to convert to unimplemented sparse type", "MATLAB:unimplementedSparseType")
    _FULL["arrayfun"] = _m._B["arrayfun"].f
    _NATIVE["arrayfun"] = _refusing("arrayfun", "Sparse inputs are not supported by ARRAYFUN.", "MATLAB:arrayfun:SparseInputNotSupported")
    _NATIVE["xor"] = _xor
    _FULL["xor"] = _m._B["xor"].f
    for name in ("sprintf", "fprintf"):
        _FULL[name] = _m._B[name].f
        _NATIVE[name] = _refusing(name, "Function is not defined for sparse inputs.", "MATLAB:printf:invalidInputAttribute")
    for name, f in _NATIVE.items():
        if name in start:
            _FULL[name] = _m._B[name].f
            _m._B[name].f = f
        else:
            _m._B[name] = _m.Builtin(f, name)


_register()
