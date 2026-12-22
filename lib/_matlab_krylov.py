"""MATLAB's Krylov solvers pcg, minres, gmres, bicgstab and lsqr, for lib/_matlab.py.  Loaded lazily: lib/_matlab.py
registers each name as a stub that imports this module the first time one of them is called (so it is in the lazy
matlab-more chunk, web/lib-chunks.mts); importing it registers the real built-ins over the stubs.

The arguments, defaults and outputs are those of each solver's MATLAB documentation page; the iterations are the
published algorithms: conjugate gradients (Hestenes and Stiefel, 1952), MINRES (Paige and Saunders, 1975), GMRES
(Saad and Schultz, 1986), BiCGSTAB (van der Vorst, 1992) and LSQR (Paige and Saunders, 1982).  MATLAB R2026b's
outputs on small systems (observed 2026-11-24) fix what the pages leave open:

- a solver that doesn't converge returns the iterate with the least residual among all it computed, x0 included
  (iteration 0), and iter is that iterate's number;
- resvec holds the residual norm before the first iteration and after each one: one entry per half iteration for
  bicgstab, whose iter counts halves (9.5), and one per inner iteration for gmres, whose iter is [outer inner];
- a residual that meets the tolerance by its recurrence is checked against b - A*x before convergence is declared,
  and resvec's last entry is that true residual;
- pcg stops with flag 4 at the first step whose p'*A*p is not positive (a matrix that is not positive definite);
- lsqr's relres is norm(b - A*x)/norm(b) even when it converged by its least-squares test;
- gmres with a restart longer than size(A,1) warns (MATLAB:gmres:tooManyInnerItsRestart) and restarts never;
- without a flag output, a solver prints what happened: "pcg stopped at iteration 2 without converging to the
  desired tolerance 1e-12 / because the maximum number of iterations was reached. / The iterate returned (number 0)
  has relative residual 1." (the other messages follow that one's pattern, and are not yet checked against MATLAB).
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _err, _istext, _text
import _matlab_sparse as _sp
from _matlab_lu import C_ENT, C_HDR, C_IDX, C_LIST
from _matlab_sparse import E
from _numcore_krylov import _History, _finite, _pcg, _minres, _gmres, _bicgstab, _lsqr

# (the memory admitted: each vector of the problem's length at 8 bytes an element, complex data twice that; the short
# recurrences hold this many such vectors at once, with the copies each product with A or M makes: measured under
# CPython's tracemalloc on a sparse tridiagonal system of 20,000 unknowns, at most 25 for bicgstab with M1 and M2, 19
# to 24 for the others, and gmres the same 20 or so besides its basis)
_VECTOR_BYTES = 8
_SHORT = 32
# (a residual history's entry: a list's entry, pointer and float object, at the engine's measured C_ENT, then its
# element in the output array and in that array's copy as a MATLAB value; the entries reserved this many at a time)
_HISTORY_ENTRY = C_ENT + 2 * _VECTOR_BYTES
_HISTORY_STEP = 1024


def _col(v):
    return _m._unmat(np.asarray(v).reshape(-1, 1))


def _vec(v):
    """a MATLAB value as a flat vector, in its column order"""
    if type(v) is _m.Sparse:
        v = _m._B["full"].call(1, [v])
    return np.array(_m._farr(v).reshape(-1))


def _empty(v):
    return v is None or (not _m._iscallable(v) and _m._numel(v) == 0)


def _matrix_arg(v, fname, what):
    """a matrix argument's class checked: double, full or sparse"""
    if _istext(v) or not _m._isnumlike(v):
        raise _err("%s: %s must be a numeric matrix or a function handle." % (fname, what))
    cls = _m.class_(v)
    if cls == "single":
        raise _err("%s: single precision is not supported in Sagebrush; use double." % fname)
    if cls != "double":
        raise _err("%s: %s must be of class double." % (fname, what))
    if len(_m._dims(v)) > 2:
        raise _err("%s: %s must be a 2-D matrix." % (fname, what))


def _isdiag(v, sparse):
    """whether a square matrix is diagonal, read in blocks of at most E entries, so that nothing larger is made: a full
    one's rows (its nonzeros counted, less its diagonal's), a sparse one's columns (each stored entry's row its
    column); the isdiag built-in would make a sparse copy of a full matrix first"""
    if sparse:
        jc, ir, n = v.jc, v.ir, v.n
        c0 = 0
        while c0 < n:
            # (columns up to E entries; a longer column alone, by E entries at a time)
            a = int(jc[c0])
            c1 = c0 + 1
            while c1 < n and int(jc[c1 + 1]) - a <= E:
                c1 += 1
            b = int(jc[c1])
            for s0 in range(a, b, E):
                s1 = min(b, s0 + E)
                cols = np.searchsorted(jc[c0:c1 + 1], np.arange(s0, s1), "right") - 1 + c0
                if np.any(ir[s0:s1] != cols):
                    return False
            c0 = c1
        return True
    S = _m._farr(v)
    n = S.shape[0]
    # (blocks of at most E entries on both axes: rows by up to E columns; the diagonal counted where a block meets it)
    cols = max(1, min(n, E))
    rows = max(1, E // cols)
    for a in range(0, n, rows):
        a1 = min(n, a + rows)
        for c in range(0, n, cols):
            c1 = min(n, c + cols)
            block = S[a:a1, c:c1]
            lo, hi = max(a, c), min(a1, c1)
            diag = int(np.count_nonzero(S[np.arange(lo, hi), np.arange(lo, hi)])) if hi > lo else 0
            if int(np.count_nonzero(block)) != diag:
                return False
    return True


class _Op:
    """A (or a preconditioner): a matrix or a function handle.  A matrix is applied as MATLAB mode's mtimes applies it
    (the same NumPy product for a full one, the same sums for a sparse one: the same values), but by the solver's own
    code, so that each product's arrays are the ones the solver admitted: A's Inf and NaN refused once, as mtimes
    refuses them, rather than checked at every product.  A preconditioner matrix is factored once (a diagonal one
    divides; a sparse one by _matlab_lu's sparse LU; a full one by Gaussian elimination with partial pivoting) and
    each M\\x is then two triangular solves; a handle returns A*x or M\\x itself"""

    def __init__(self, v, fname, what, m, n, transp=False, precond=False):
        self.fname, self.what, self.m, self.n, self.transp = fname, what, m, n, transp
        self.handle = _m._iscallable(v)
        self.precond = precond
        self.sparse = False
        self.isdiag = False
        if not self.handle:
            _matrix_arg(v, fname, what)
            d = _m._dims(v)
            if (d[0], d[1]) != (m, n):
                raise _err("%s: %s must be %d-by-%d." % (fname, what, m, n))
            self.sparse = type(v) is _m.Sparse
            self.isdiag = precond and _isdiag(v, self.sparse)
        self.v = v
        self.diag = self.cols = self.lu = self.perm = self.F = None

    # ---- what each kind holds and makes, for the solver's budget

    def nnz(self):
        return int(self.v.jc[self.v.n]) if self.sparse else self.m * self.n

    def retained(self, per):
        """the bytes this operator keeps for the solve, besides what it was given: a sparse A's column of each nonzero,
        a diagonal preconditioner's diagonal, a full one's factors (a sparse one's are admitted by its factorization,
        in the same budget)"""
        if self.handle:
            return 0
        if self.precond:
            if self.isdiag:
                return self.n * per + C_HDR
            if not self.sparse:
                return self.n * self.n * per + self.n * C_IDX + 2 * C_HDR
            return 0
        return self.nnz() * C_IDX + C_HDR if self.sparse else 0

    def step(self, per):
        """the bytes one application makes and drops: a product's gathered values and terms (with a complex product's
        two parts and two sums), or a triangular solve's vector and a full factorization's row block"""
        N = max(self.m, self.n)
        if self.handle:
            return 0
        if self.precond:
            # (a full factorization's step: its pivot search and row swap, n each, and a row block's product and
            # difference, E each; a solve's vectors)
            return 3 * N * per + 3 * E * per + 3 * C_HDR
        if self.sparse:
            return self.nnz() * (2 * per + 2 * _VECTOR_BYTES) + 4 * N * per + 8 * C_HDR
        return 3 * N * per + 3 * C_HDR

    def prepare(self, budget, cplx):
        """the one-time work, after the solver's memory is admitted: A's finiteness, a sparse A's columns, a
        preconditioner's diagonal or factors"""
        if self.handle:
            return
        v = self.v
        if not self.precond:
            vals = v.pr if self.sparse else _m._farr(v)
            flat = vals.reshape(-1)
            for a in range(0, flat.size, E):
                if not np.all(np.isfinite(flat[a:a + E])):
                    raise _err("Matrix multiplication of values that include Inf or NaN is not supported in Sagebrush: "
                               "where Inf and NaN appear in the result depends on how the product is computed. "
                               "Multiply finite values, or write the sums out with .* and sum.")
            if self.sparse:
                self.cols = _sp._cols(v)
            return
        if self.isdiag:
            self.diag = _vec(_m._B["diag"].call(1, [v]))
        elif self.sparse:
            import _matlab_lu as L
            self.F = L.factor(v, "The preconditioner's sparse LU", ledger=budget)
        else:
            self._dense_factor(cplx)

    def _dense_factor(self, cplx):
        """P*M = L*U in place in one n-by-n array (L's unit diagonal implied), each step's update by row blocks of at
        most E elements; a zero pivot leaves its column as it is, and the solves then give Inf or NaN"""
        n = self.n
        dt = np.complex128 if cplx else np.float64
        LU = np.array(_m._farr(self.v).T, dtype=dt)
        perm = np.arange(n)
        for j in range(n):
            p = j + int(np.argmax(np.abs(LU[j:, j])))
            if p != j:
                row = np.array(LU[j])
                LU[j] = LU[p]
                LU[p] = row
                perm[j], perm[p] = perm[p], perm[j]
            piv = LU[j, j]
            if piv == 0 or j == n - 1:
                continue
            LU[j + 1:, j] = LU[j + 1:, j] / piv
            w = n - j - 1
            rows = max(1, E // w)
            for a in range(j + 1, n, rows):
                b = min(n, a + rows)
                LU[a:b, j + 1:] = LU[a:b, j + 1:] - np.outer(LU[a:b, j], LU[j, j + 1:])
        self.lu, self.perm = LU, perm

    # ---- the applications

    def _handle_call(self, x, opt, rows):
        args = [_col(x)] + ([_m.Char(opt)] if self.transp else [])
        r = _m._call(self.v, args)
        if not _m._isnumlike(r) or _istext(r) or _m._numel(r) != rows:
            raise _err("%s: the function handle for %s must return a vector of length %d."
                       % (self.fname, self.what, rows))
        return _vec(r)

    def _finite_operand(self, x):
        if not _finite(x):
            raise _err("Matrix multiplication of values that include Inf or NaN is not supported in Sagebrush: "
                       "where Inf and NaN appear in the result depends on how the product is computed. "
                       "Multiply finite values, or write the sums out with .* and sum.")

    def times(self, x):
        """A*x, with mtimes's arithmetic"""
        if self.handle:
            return self._handle_call(x, "notransp", self.m)
        self._finite_operand(x)
        v = self.v
        if not self.sparse:
            # (mtimes: stored transposed, (A x)' = x' A', one NumPy product)
            return _m._matmul(x.reshape((1, -1)), _m._farr(v)).reshape(-1)
        av = v.pr
        prod = av * x[self.cols]
        if np.iscomplexobj(prod):
            return _m._cplx(np.bincount(v.ir, weights=prod.real, minlength=v.m),
                            np.bincount(v.ir, weights=prod.imag, minlength=v.m))
        return np.bincount(v.ir, weights=prod, minlength=v.m)

    def ctimes(self, u):
        """A'*u, as (u'*A)' with mtimes's arithmetic, so that A is never transposed into a copy"""
        if self.handle:
            return self._handle_call(u, "transp", self.n)
        self._finite_operand(u)
        v = self.v
        uc = np.conj(u)
        if not self.sparse:
            return np.conj(_m._matmul(_m._farr(v), uc.reshape((-1, 1))).reshape(-1))
        prod = uc[v.ir] * v.pr
        if np.iscomplexobj(prod):
            r = _m._cplx(np.bincount(self.cols, weights=prod.real, minlength=v.n),
                         np.bincount(self.cols, weights=prod.imag, minlength=v.n))
        else:
            r = np.bincount(self.cols, weights=prod, minlength=v.n)
        return np.conj(r)

    def solve(self, x, trans=False, keep=False):
        """M\\x (M'\\x with trans), or None when it isn't finite (an ill-conditioned preconditioner); keep: returned
        even so"""
        if self.handle:
            y = self._handle_call(x, "transp" if trans else "notransp", self.n)
        elif self.isdiag:
            with np.errstate(divide="ignore", invalid="ignore"):
                y = x / (np.conj(self.diag) if trans else self.diag)
        elif self.F is not None:
            with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
                y = np.asarray(self.F.solve(x.reshape((-1, 1)), trans=trans)).reshape(-1)
        else:
            y = self._dense_solve(x, trans)
        return y if keep or _finite(y) else None

    def csolve(self, x):
        """M'\\x"""
        return self.solve(x, trans=True)

    def _dense_solve(self, x, trans):
        """M\\x from P*M = L*U: x permuted, then L and U solved; M'\\x: U' and L' solved, then permuted back"""
        LU, perm, n = self.lu, self.perm, self.n
        dt = np.result_type(LU.dtype, x.dtype)
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            if not trans:
                y = np.array(x[perm], dtype=dt)
                for i in range(1, n):
                    y[i] = y[i] - np.dot(LU[i, :i], y[:i])
                for i in range(n - 1, -1, -1):
                    y[i] = (y[i] - np.dot(LU[i, i + 1:], y[i + 1:])) / LU[i, i]
                return y
            w = np.array(x, dtype=dt)
            for i in range(n):
                w[i] = (w[i] - np.dot(np.conj(LU[:i, i]), w[:i])) / np.conj(LU[i, i])
            for i in range(n - 2, -1, -1):
                w[i] = w[i] - np.dot(np.conj(LU[i + 1:, i]), w[i + 1:])
            y = np.zeros(n, dtype=dt)
            y[perm] = w
            return y


class _Precond:
    """M = M1*M2 (either may be absent): M\\x is M2\\(M1\\x), M'\\x is M1'\\(M2'\\x)"""

    def __init__(self, ops):
        self.ops = [o for o in ops if o is not None]

    def solve(self, x, keep=False):
        for o in self.ops:
            x = o.solve(x, keep=keep)
            if x is None:
                return None
        return x

    def csolve(self, x):
        for o in reversed(self.ops):
            x = o.csolve(x)
            if x is None:
                return None
        return x


def _scalar_arg(v, fname, what, default, integer=False):
    if _empty(v):
        return default
    if _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_m._farr(v)):
        raise _err("%s: %s must be a real scalar." % (fname, what))
    s = _m._scalar(v)
    if integer:
        if not _math.isfinite(s) or s != _math.floor(s) or s < 0:
            raise _err("%s: %s must be a nonnegative integer." % (fname, what))
        return int(s)
    if _math.isnan(s):
        raise _err("%s: %s must be a real scalar." % (fname, what))
    return s


def _its(n, maxit):
    """the iterations a short-recurrence solver may run: maxit, or the pages' default, min(n, 20)"""
    return min(n, 20) if maxit is None else maxit


def _setup(fname, nargout, args, vectors, restart=False, square=True, nout=5):
    """the problem from a solver's arguments: (A, b, [restart,] tol, maxit, M1, M2, x0), as its page lists them; its
    work, vectors(n, restart, maxit) -> (vectors of the problem's length, other elements, (history entries at most,
    histories)), admitted before any vector is made (_Budget)"""
    names = ["A", "b"] + (["restart"] if restart else []) + ["tol", "maxit", "M1", "M2", "x0"]
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > len(names):
        # (the old trailing parameters passed on to a function handle are not supported: use an anonymous function)
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if nargout > nout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    a = dict(zip(names, args))
    A, b = a["A"], a["b"]
    if _istext(b) or not _m._isnumlike(b):
        raise _err("%s: b must be a numeric column vector." % fname)
    _matrix_arg(b, fname, "b")
    bd = _m._dims(b)
    if _m._iscallable(A):
        m = bd[0]
        n = m
        if not square:
            # (a handle's A has as many columns as A'*b has elements)
            probe = _m._call(A, [b, _m.Char("transp")])
            if _istext(probe) or not _m._isnumlike(probe):
                raise _err("%s: the function handle for A must return a numeric vector." % fname)
            n = _m._numel(probe)
            probe = None
    else:
        _matrix_arg(A, fname, "A")
        m, n = _m._dims(A)[0], _m._dims(A)[1]
        if square and m != n:
            raise _err("%s: the coefficient matrix A must be square." % fname, "MATLAB:%s:NonSquareMatrix" % fname)
    if bd[1] != 1 or bd[0] != m:
        raise _err("Right-hand side must be a column vector of length %d to match the coefficient matrix." % m,
                   "MATLAB:%s:RSHsizeMatchCoeffMatrix" % fname)
    tol = _scalar_arg(a.get("tol"), fname, "tol", 1e-6)
    r = None
    if restart:
        r = None if _empty(a.get("restart")) else _scalar_arg(a.get("restart"), fname, "restart", None, integer=True)
        if r is not None and r < 1:
            raise _err("%s: restart must be a positive integer." % fname)
    maxit = a.get("maxit")
    maxit = None if _empty(maxit) else _scalar_arg(maxit, fname, "maxit", None, integer=True)
    op = _Op(A, fname, "A", m, n, transp=not square)
    pre = []
    for k in ("M1", "M2"):
        v = a.get(k)
        if not _empty(v):
            pre.append(_Op(v, fname, k, n, n, transp=not square, precond=True))
    x0 = a.get("x0")
    if not _empty(x0):
        if _istext(x0) or not _m._isnumlike(x0):
            raise _err("%s: x0 must be a numeric column vector." % fname)
        _matrix_arg(x0, fname, "x0")
        xd = _m._dims(x0)
        if xd[1] != 1 or xd[0] != n:
            raise _err("Initial guess must be a column vector of length %d to match the problem size." % n,
                       "MATLAB:%s:WrongInitGuessSize" % fname)
    # (complex arithmetic, charged at 16 bytes an element, wherever any operand may make it complex: a complex b, x0,
    # A, M1 or M2, or a function handle, whose results' class isn't known until it is called)
    isreal = _m._B["isreal"]
    operands = [b] + ([] if _empty(x0) else [x0]) + [A] + [a.get(k) for k in ("M1", "M2") if not _empty(a.get(k))]
    # (the arrays' class is the data's: complex only when a given value is; a handle's complex results promote them as
    # they come)
    data_cplx = any(not _m._iscallable(v) and not isreal.call(1, [v]) for v in operands)
    cplx = data_cplx or any(_m._iscallable(v) for v in operands)
    count, extra, history = vectors(max(m, n), r, maxit)
    N = max(m, n)
    per = _VECTOR_BYTES * (2 if cplx else 1)
    ops = [op] + pre
    lists = history[1]
    budget = _Budget("%s of a system of %d unknowns" % (fname, N))
    # (before any vector: the Krylov vectors and the extra elements, with their arrays' headers; each history's list,
    # array and copy; what each operator keeps; the largest one application makes and drops; and the first history
    # entries)
    first = min(_HISTORY_STEP, history[0])
    budget.reserve(per * (N * count + extra) + C_HDR * (count + 2 * lists) + C_LIST * lists
                   + sum(o.retained(per) for o in ops) + max(o.step(per) for o in ops) + _HISTORY_ENTRY * first)
    budget.reserved = first
    for o in ops:
        o.prepare(budget, data_cplx)
    bv = _vec(b)
    x0v = np.zeros(n, dtype=np.complex128 if data_cplx else np.float64) if _empty(x0) else _vec(x0)
    return op, bv, tol, maxit, r, _Precond(pre), x0v, m, n, cplx, budget


class _Budget:
    """the solver's memory, one ledger for the whole solve: reserve before each growth, release after, every
    reservation admitted as the total owned (so a preconditioner's factorization and each of its solves, which reserve
    here, count on top of the Krylov vectors and histories the solver holds).  Admission is _admit_bytes's: nothing
    checked under its small-need floor, the fixed bound where memory can't be measured.  Residual histories, whose
    length depends on the iterations run rather than on n, are reserved _HISTORY_STEP entries at a time (take)"""

    def __init__(self, what):
        self.what = what
        self.owned = 0
        self.reserved = self.used = 0

    def reserve(self, nbytes, tag=None, parts=None):
        need = self.owned + max(0, int(nbytes))
        _m._admit_bytes(need, self.what)
        self.owned = need

    def release(self, nbytes):
        self.owned = max(0, self.owned - max(0, int(nbytes)))

    def take(self):
        """room for one more history entry, admitted before it is made"""
        if self.used >= self.reserved:
            self.reserve(_HISTORY_ENTRY * _HISTORY_STEP)
            self.reserved += _HISTORY_STEP
        self.used += 1


def _nan_rhs(fname, nargout, b, x0, tol, budget, maxit=0, inner=0, outer=0, capped=False, M=None, name=None):
    """b with a NaN, as MATLAB's solvers answer it, each its own way (no iteration is run); None when b has none.
    maxit 0: pcg, bicgstab and gmres do nothing: flag 1, x0 returned, iter 0, resvec [NaN] (gmres preconditioned
    flag 2); minres takes maxit 0 as 1.  Preconditioned, from maxit 1 (minres from 0), pcg, minres, gmres and bicgstab
    stop with flag 2 (the preconditioner's system), x0 returned, resvec [NaN], at iteration 1 (pcg, bicgstab), 0
    (minres) or [0 0] (gmres).  Otherwise pcg and minres flag 1 (maxit reached), x all NaN, iter maxit, resvec
    maxit + 1 NaNs; gmres flag 1, x all NaN, iter [0 0], resvec inner*outer + 1 NaNs, its last 0 where maxit reached
    size(A,1) without restarts (capped), warning that the Hessenberg system is ill conditioned once per outer cycle
    when it restarts, else once from maxit 2; bicgstab at maxit 1 flag 1 at iteration 1, resvec 3 NaNs, from maxit 2
    flag 4 (a scalar quantity NaN) at iteration 2, resvec 2 maxit + 1 entries, 3 NaNs then zeros, x all NaN; lsqr
    at iteration 0, x0 returned, resvec [NaN], flag 2 preconditioned, else flag 1 at maxit 0 and 4 (a scalar
    quantity NaN) from maxit 1.  name: gmres's name in its message (gmres(restart) when it
    restarts)"""
    if not np.any(np.isnan(b)):
        return None
    nan = _math.nan
    xnan = np.full_like(x0, nan)
    nans = None
    ret = 0
    pre = M is not None and bool(M.ops)
    if fname == "lsqr":
        flag, x, it, count = (2 if pre else 1 if maxit == 0 else 4), x0, 0, 1
    elif maxit == 0 and fname != "minres" and not (pre and fname == "gmres"):
        flag, x, it, count = 1, x0, 0, 1
    elif pre:
        flag, x, it, count = 2, x0, {"pcg": 1, "bicgstab": 1, "minres": 0}.get(fname), 1
    elif fname == "bicgstab" and maxit == 1:
        flag, x, it, count = 1, xnan, 1, 3
        ret = 1
    elif fname == "bicgstab":
        flag, x, it, count, nans = 4, xnan, 2, 2 * maxit + 1, 3
    elif fname == "gmres":
        flag, x, it, count = 1, xnan, None, inner * outer + 1
        nans = count - 1 if capped else None
        restarts = name is not None and name != "gmres"
        for _ in range(outer if restarts else (1 if inner >= 2 else 0)):
            _m.warning_("Matrix is singular, close to singular or badly scaled. Results may be inaccurate. "
                        "RCOND = NaN.", "MATLAB:illConditionedMatrix")
    else:
        m = max(maxit, 1) if fname == "minres" else maxit
        flag, x, it, count = 1, xnan, m, m + 1
        ret = m
    # (each entry admitted before it is made, as every history)
    resvec = _History(budget)
    for i in range(count):
        resvec.append(nan if nans is None or i < nans else 0.0)
    if nargout < 2:
        if fname == "gmres":
            stop = (outer, inner) if flag == 1 else (0, 0)
            _m._write("%s stopped at outer iteration %d (inner iteration %d) without converging to the desired "
                      "tolerance %.2g\nbecause %s.\nThe iterate returned (number 0(0)) has relative residual NaN.\n"
                      % (name or "gmres", stop[0], stop[1], tol, _REASONS[flag]))
        else:
            _report(fname, flag, nan, ret, it, tol)
    if fname == "gmres":
        it = _m._unmat(np.array([[0.0, 0.0]]))
    return _outputs(nargout, x, flag, nan, it, resvec, extra=[_col(np.zeros(0))] if fname == "lsqr" else ())


_REASONS = {
    1: "the maximum number of iterations was reached",
    2: "the system involving the preconditioner was ill conditioned",
    3: "the method stagnated",
    4: "a scalar quantity became too small or too large to continue computing",
    5: "the preconditioner is not symmetric positive definite",
}


def _it(v):
    return "%d" % v if v == int(v) else "%g" % v


def _g2(v):
    """a value in a solver's message, as MATLAB prints it (%.2g, with NaN and Inf as MATLAB spells them)"""
    if v != v:
        return "NaN"
    if v in (_math.inf, -_math.inf):
        return "Inf" if v > 0 else "-Inf"
    return "%.2g" % v


def _report(fname, flag, relres, it_ret, it_stop, tol):
    """the message a solver prints when its flag isn't requested"""
    if flag == 0:
        _m._write("%s converged at iteration %s to a solution with relative residual %s.\n"
                  % (fname, _it(it_ret), _g2(relres)))
        return
    _m._write("%s stopped at iteration %s without converging to the desired tolerance %.2g\n"
              "because %s.\nThe iterate returned (number %s) has relative residual %s.\n"
              % (fname, _it(it_stop), tol, _REASONS[flag], _it(it_ret), _g2(relres)))


def _outputs(nargout, x, flag, relres, it, resvec, extra=()):
    outs = [_col(x), float(flag), float(relres), it if not isinstance(it, (int, float)) else float(it),
            _col(np.array(resvec, dtype=np.float64))] + list(extra)
    if nargout <= 1:
        return outs[0]
    return outs[:nargout]


# ------------------------------------------------------------------ pcg

@_bi("pcg")
def pcg_(nargout, *args):
    """[x, flag, relres, iter, resvec] = pcg(A, b, tol, maxit, M1, M2, x0): preconditioned conjugate gradients for a
    symmetric (Hermitian) positive definite A, a matrix or a function handle returning A*x; M = M1*M2 the
    preconditioner, matrices or handles returning M\\x; tol 1e-6 and maxit min(size(A,1), 20) by default"""
    op, b, tol, maxit, _, M, x0, m, n, cplx, budget = _setup("pcg", nargout, args,
                                                              lambda n, r, k: (_SHORT, 0, (_its(n, k) + 1, 1)))
    maxit = min(n, 20) if maxit is None else maxit
    nan = _nan_rhs("pcg", nargout, b, x0, tol, budget, maxit, M=M)
    if nan is not None:
        return nan
    x, flag, relres, it, resvec, stop = _pcg(op, b, tol, maxit, M, x0, budget)
    if nargout < 2:
        _report("pcg", flag, relres, it, stop, tol)
    return _outputs(nargout, x, flag, relres, it, resvec)


# ------------------------------------------------------------------ minres

@_bi("minres")
def minres_(nargout, *args):
    """[x, flag, relres, iter, resvec] = minres(A, b, tol, maxit, M1, M2, x0): the minimum residual method for a
    symmetric (Hermitian) A, which may be indefinite; M = M1*M2 symmetric positive definite (flag 5 when it isn't);
    tol 1e-6 and maxit min(size(A,1), 20) by default.  The sixth output, resveccg, is not supported in Sagebrush"""
    if nargout > 5:
        raise _err("minres: the sixth output (resveccg) is not supported in Sagebrush.")
    op, b, tol, maxit, _, M, x0, m, n, cplx, budget = _setup("minres", nargout, args,
                                                              lambda n, r, k: (_SHORT, 0, (_its(n, k) + 1, 1)))
    maxit = min(n, 20) if maxit is None else maxit
    nan = _nan_rhs("minres", nargout, b, x0, tol, budget, maxit, M=M)
    if nan is not None:
        return nan
    x, flag, relres, it, resvec, stop = _minres(op, b, tol, maxit, M, x0, budget)
    if nargout < 2:
        _report("minres", flag, relres, it, stop, tol)
    return _outputs(nargout, x, flag, relres, it, resvec)


# ------------------------------------------------------------------ gmres

def _gmres_inner(n, restart, maxit):
    """(inner iterations per cycle, outer cycles) from gmres's restart and maxit, as its page gives them"""
    if restart is not None and restart > n:
        restart = n
    if restart is None or restart == n:
        return (min(n, 10) if maxit is None else min(maxit, n)), 1
    return restart, (min(-(-n // restart), 10) if maxit is None else maxit)


def _gmres_work(n, restart, maxit):
    """gmres's work: its Krylov basis, a vector for each inner iteration and one more, besides the short
    recurrences' vectors; the Hessenberg matrix's elements; and its history, an entry for each inner iteration of each
    outer one"""
    inner, outer = _gmres_inner(n, restart, maxit)
    inner = max(inner, 1)
    return inner + 1 + _SHORT, (inner + 1) * (inner + 4), (inner * outer + 1, 1)


@_bi("gmres")
def gmres_(nargout, *args):
    """[x, flag, relres, iter, resvec] = gmres(A, b, restart, tol, maxit, M1, M2, x0): the generalized minimum
    residual method, restarted every restart inner iterations ([] or size(A,1): never), left preconditioned by
    M = M1*M2; tol 1e-6; maxit outer iterations, min(ceil(size(A,1)/restart), 10) by default, or min(size(A,1), 10)
    iterations without restarts; iter is [outer inner], and relres and resvec are of the preconditioned residual"""
    op, b, tol, maxit, restart, M, x0, m, n, cplx, budget = _setup("gmres", nargout, args, _gmres_work, restart=True)
    if restart is not None and restart > n:
        _m.warning_("Number of inner iterations before restart is %d but should be bounded by size(A,1). "
                    "Setting the number of inner iterations to %d." % (restart, n),
                    "MATLAB:gmres:tooManyInnerItsRestart")
        restart = n
    restarts = restart is not None and restart < n
    if not restarts and maxit is not None and maxit > n:
        _m.warning_("Maximum number of outer iterations is %d but should be bounded by size(A,1). Setting the "
                    "maximum number of outer iterations to %d." % (maxit, n), "MATLAB:gmres:tooManyInnerItsMaxit")
    # (its name in its messages: gmres(restart) when it restarts)
    name = "gmres(%d)" % restart if restarts else "gmres"
    inner, outer = _gmres_inner(n, restart, maxit)
    # (maxit 0 without restarts: no iteration at all)
    nan = _nan_rhs("gmres", nargout, b, x0, tol, budget, maxit, inner=inner, outer=outer,
                   capped=not restarts and maxit is not None and maxit >= n, M=M, name=name)
    if nan is not None:
        return nan
    x, flag, relres, it, resvec, stop = _gmres(op, b, tol, max(inner, 1), outer if inner else 0, M, x0, n, budget, _m._matmul)
    if nargout < 2:
        if flag == 0:
            _m._write("%s converged at outer iteration %d (inner iteration %d) to a solution with relative "
                      "residual %s.\n" % (name, it[0], it[1], _g2(relres)))
        else:
            _m._write("%s stopped at outer iteration %d (inner iteration %d) without converging to the desired "
                      "tolerance %.2g\nbecause %s.\nThe iterate returned (number %d(%d)) has relative residual %s.\n"
                      % (name, stop[0], stop[1], tol, _REASONS[flag], it[0], it[1], _g2(relres)))
    return _outputs(nargout, x, flag, relres, _m._unmat(np.array([[float(it[0]), float(it[1])]])), resvec)


# ------------------------------------------------------------------ bicgstab

@_bi("bicgstab")
def bicgstab_(nargout, *args):
    """[x, flag, relres, iter, resvec] = bicgstab(A, b, tol, maxit, M1, M2, x0): the biconjugate gradients
    stabilized method, right preconditioned by M = M1*M2; tol 1e-6 and maxit min(size(A,1), 20) by default; iter
    and resvec count half iterations"""
    op, b, tol, maxit, _, M, x0, m, n, cplx, budget = _setup("bicgstab", nargout, args,
                                                              lambda n, r, k: (_SHORT, 0, (2 * _its(n, k) + 1, 1)))
    maxit = min(n, 20) if maxit is None else maxit
    nan = _nan_rhs("bicgstab", nargout, b, x0, tol, budget, maxit, M=M)
    if nan is not None:
        return nan
    x, flag, relres, it, resvec, stop = _bicgstab(op, b, tol, maxit, M, x0, budget)
    if nargout < 2:
        _report("bicgstab", flag, relres, it, stop, tol)
    return _outputs(nargout, x, flag, relres, it, resvec)


# ------------------------------------------------------------------ lsqr

@_bi("lsqr")
def lsqr_(nargout, *args):
    """[x, flag, relres, iter, resvec, lsvec] = lsqr(A, b, tol, maxit, M1, M2, x0): least squares by LSQR for any
    m-by-n A, a matrix or a function handle afun(x, 'notransp') = A*x, afun(x, 'transp') = A'*x; right
    preconditioned by an n-by-n M = M1*M2; tol 1e-6 and maxit min(size(A,1), 20) by default (the page's); lsvec the
    estimates of norm((A*inv(M))'*(b - A*x))/norm(A*inv(M), 'fro'), one each iteration"""
    op, b, tol, maxit, _, M, x0, m, n, cplx, budget = _setup("lsqr", nargout, args,
                                                              lambda n, r, k: (_SHORT, 0, (2 * _its(n, k) + 2, 2)),
                                                              square=False, nout=6)
    maxit = min(m, 20) if maxit is None else maxit
    nan = _nan_rhs("lsqr", nargout, b, x0, tol, budget, maxit, M=M)
    if nan is not None:
        return nan
    x, flag, relres, it, resvec, lsvec, stop = _lsqr(op, b, tol, maxit, M, x0, budget)
    if nargout < 2:
        _report("lsqr", flag, relres, it, stop, tol)
    return _outputs(nargout, x, flag, relres, it, resvec, extra=[_col(np.array(lsvec, dtype=np.float64))])
