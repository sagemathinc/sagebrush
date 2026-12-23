"""LSODA, ported from ODEPACK (public domain) / SciPy 1.18.1 (BSD-3).

The core follows scipy/integrate/src/lsoda.c; the odeint driver follows
scipy/integrate/_odepackmodule.c and _odepack_py.py. See NOTICE.md for the
copyright, BSD license and ODEPACK attribution. The floating-point order is
pinned by design/odeint-lsoda.md. Banded Jacobians are not implemented.
src/runtime/odeint.ts mirrors odeint_drive's loop, _lsoda, _stoda and their
helpers statement by statement and runs by default (CORE); this port is the
reference: a change is made here first, then mirrored there.
"""
import math
import sys
import warnings
from bisect import bisect_right
import numpy as np
import _numpy

_EPS = 2.220446049250313e-16
_SAFE_MIN = 2.2250738585072014e-308
_WORKSPACE_LIMIT = 2**32
_SM1 = (0.5, 0.575, 0.55, 0.45, 0.35, 0.25, 0.20, 0.15, 0.10, 0.075, 0.050, 0.025)


class error(Exception):
    """The exception used by SciPy's odepack wrapper input checks."""


def _fmax(a, b):
    # C fmax ignores a NaN operand, unlike Python's order-dependent max.
    return b if a != a or b > a else a


def _fmin(a, b):
    return b if a != a or b < a else a


def _sgn(a):
    # a's sign (+-1.0), or a itself when zero or NaN. ODEPACK's direction
    # tests (has tn reached tout or tcrit along h?) multiply two differences,
    # a product that underflows to zero on spans near 1e-170 and so reports
    # tout reached early (#5052). Products of these signs keep each test's
    # outcome without the underflow. intdy's range guard and itask 4's tout
    # tests keep SciPy's product: with tcrit = tout an underflow there takes
    # tout as reached and intdy's value at tout, as SciPy and master do, where
    # the tcrit test would return the state at tn for it (#10930 review).
    return 1.0 if a > 0.0 else -1.0 if a < 0.0 else a


def _div(a, b):
    # Match C double division at zero without changing finite quotients.
    if b != 0.0:
        return a / b
    if a == 0.0 or math.isnan(a):
        return float("nan")
    return math.copysign(float("inf"), a) * math.copysign(1.0, b)


# LU with partial pivoting after LAPACK's dgetrf/dgetrs (documented
# algorithm), in the operation order pinned by design/odeint-lsoda.md
# section 2: matched to SciPy 1.18.1's OpenBLAS (Haswell kernel) by
# experiment, bit-exact for n <= 5. No OpenBLAS implementation source used.
def _getrf(a, n, offset=0):
    """Factor a column-major matrix in place; return zero-based pivots, info."""
    piv = [0] * n
    info = 0
    for j in range(n):
        for i in range(n):
            acc = 0.0
            for k in range(min(i, j)):
                acc = acc + a[offset + i + k*n] * a[offset + k + j*n]
            a[offset + i + j*n] = a[offset + i + j*n] - acc
        jp = j
        for i in range(j + 1, n):
            if abs(a[offset + i + j*n]) > abs(a[offset + jp + j*n]):
                jp = i
        piv[j] = jp
        if a[offset + jp + j*n] != 0.0:
            if jp != j:
                for k in range(n):
                    a[offset + j + k*n], a[offset + jp + k*n] = a[offset + jp + k*n], a[offset + j + k*n]
            pivot = a[offset + j + j*n]
            # A reciprocal overflows for a subnormal pivot. Direct division
            # preserves finite multipliers. The Haswell black-box control
            # leaves an exactly zero multiplier's sign unchanged in this
            # branch (frozen implementation requirement 2).
            if abs(pivot) >= _SAFE_MIN:
                r = 1.0 / pivot
                for i in range(j + 1, n):
                    a[offset + i + j*n] = a[offset + i + j*n] * r
            else:
                for i in range(j + 1, n):
                    if a[offset + i + j*n] != 0.0:
                        a[offset + i + j*n] = a[offset + i + j*n] / pivot
        elif info == 0:
            info = j + 1
    return piv, info


# LU solve in the documented, experimentally pinned order above.
def _getrs(a, piv, b, n, offset=0):
    """Solve the factored system in place, without zero skips or fused sums."""
    for j in range(n):
        jp = piv[j]
        if jp != j:
            b[j], b[jp] = b[jp], b[j]
    for i in range(n):
        for k in range(i):
            b[i] = b[i] - a[offset + i + k*n] * b[k]
    for i in range(n - 1, -1, -1):
        for k in range(n - 1, i, -1):
            b[i] = b[i] - a[offset + i + k*n] * b[k]
        b[i] = _div(b[i], a[offset + i + i*n])


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, vmnorm.
def _vmnorm(n, v, w, offset=0):
    vm = 0.0
    for i in range(n):
        vm = _fmax(vm, abs(v[i + offset]) * w[i])
    return vm


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, fnorm.
def _fnorm(n, a, w, offset=0):
    an = 0.0
    for i in range(n):
        acc = 0.0
        for j in range(n):
            acc = acc + _div(abs(a[offset + i + j*n]), w[j])
        an = _fmax(an, acc * w[i])
    return an


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, cfode.
def _cfode(meth):
    elco = [0.0] * 156
    tesco = [0.0] * 36
    pc = [0.0] * 12
    if meth == 1:
        elco[0] = 1.0
        elco[1] = 1.0
        tesco[0] = 0.0
        tesco[1] = 2.0
        tesco[3] = 1.0
        tesco[35] = 0.0
        pc[0] = 1.0
        rqfac = 1.0
        for nq in range(1, 12):
            rq1fac = rqfac
            rqfac = rqfac / (nq + 1)
            pc[nq] = 0.0
            for ib in range(nq):
                pc[nq - ib] = pc[nq - ib - 1] + nq*pc[nq - ib]
            pc[0] = nq*pc[0]
            pint = pc[0]
            xpin = pc[0]*0.5
            tsign = 1.0
            for i in range(1, nq + 1):
                tsign = -tsign
                pint = pint + tsign * pc[i] / (i + 1)
                xpin = xpin + tsign * pc[i] / (i + 2)
            elco[nq*13] = pint * rq1fac
            elco[1 + nq*13] = 1.0
            for i in range(1, nq + 1):
                elco[i + 1 + nq*13] = rq1fac * pc[i] / (i + 1)
            agamq = rqfac * xpin
            ragq = 1.0 / agamq
            tesco[1 + 3*nq] = ragq
            if nq < 11:
                tesco[3*(nq + 1)] = ragq * rqfac / (nq + 2)
            tesco[2 + 3*(nq - 1)] = ragq
    else:
        pc[0] = 1.0
        rq1fac = 1.0
        for nq in range(5):
            pc[nq + 1] = 0.0
            for ib in range(nq + 1):
                pc[nq - ib + 1] = pc[nq - ib] + (nq + 1)*pc[nq - ib + 1]
            pc[0] = (nq + 1)*pc[0]
            for i in range(nq + 2):
                elco[i + nq*13] = pc[i] / pc[1]
            elco[1 + nq*13] = 1.0
            tesco[3*nq] = rq1fac
            tesco[1 + 3*nq] = (nq + 2) / elco[nq*13]
            tesco[2 + 3*nq] = (nq + 3) / elco[nq*13]
            rq1fac = rq1fac / (nq + 1)
    return elco, tesco


_ADAMS = _cfode(1)
_BDF = _cfode(2)
_CM1 = tuple(_ADAMS[1][1 + i*3] * _ADAMS[0][i + 1 + i*13] for i in range(12))
_CM2 = tuple(_BDF[1][1 + i*3] * _BDF[0][i + 1 + i*13] for i in range(5))


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_first_call_init.
def _stoda_init(st):
    st.lmax = st.maxord + 1
    st.nq = 1
    st.l = 2
    st.ialth = 2
    st.rmax = 10000.0
    st.rc = 0.0
    st.el0 = 1.0
    st.crate = 0.7
    st.hold = st.h
    st.nslp = 0
    st.ipup = st.miter
    st.icount = 20
    st.irflag = 0
    st.pdest = 0.0
    st.pdlast = 0.0
    st.ratio = 5.0
    st.cm1 = _CM1
    st.cm2 = _CM2
    st.elco, st.tesco = _ADAMS



# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_reset.
def _stoda_reset(st):
    for i in range(st.l):
        st.el[i] = st.elco[i + (st.nq - 1) * 13]
    st.nqnyh = st.nq * st.nyh
    st.rc = st.rc * st.el[0] / st.el0
    st.el0 = st.el[0]
    st.conit = 0.5 / (st.nq + 2)


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_adjust_step_size.
def _stoda_rescale(st, rh, yh):
    rh = _fmin(rh, st.rmax)
    rh = rh / _fmax(1.0, abs(st.h) * st.hmxi * rh)
    if st.meth != 2:
        st.irflag = 0
        pdh = _fmax(abs(st.h) * st.pdlast, 0.000001)
        if rh * pdh * 1.00001 >= _SM1[st.nq - 1]:
            rh = _SM1[st.nq - 1] / pdh
            st.irflag = 1
    r = 1.0
    n, nyh = st.n, st.nyh
    for j in range(1, st.l):
        r = r * rh
        for i in range(n):
            yh[i + j * nyh] = yh[i + j * nyh] * r
    st.h = st.h * rh
    st.rc = st.rc * rh
    st.ialth = st.l
    return rh


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_get_predicted_values.
def _stoda_predict(st, yh):
    if abs(st.rc - 1.0) > st.ccmax:
        st.ipup = st.miter
    if st.nst >= st.nslp + st.msbp:
        st.ipup = st.miter
    st.tn = st.tn + st.h
    nyh, nqnyh = st.nyh, st.nqnyh
    i1 = nqnyh
    for jb in range(st.nq):
        i1 -= nyh
        for i in range(i1, nqnyh):
            yh[i] = yh[i] + yh[i + nyh]


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_corrector_loop.
def _stoda_corrector(st, f, y, yh, ewt, savf, acor, wm, ipiv, pnorm):
    n, nyh = st.n, st.nyh
    m = 0
    rate = 0.0
    dl = 0.0
    delp = 0.0
    for i in range(n):
        y[i] = yh[i]
    f(st.tn, y, savf)
    st.nfe += 1
    if st.ipup > 0:
        _prja(st, f, y, yh, ewt, acor, savf, wm, ipiv)
        st.ipup = 0
        st.rc = 1.0
        st.nslp = st.nst
        st.crate = 0.7
        if st.ierpj != 0:
            return _NO_CONV, 0, 0.0
    for i in range(n):
        acor[i] = 0.0
    el = st.el
    while True:
        if st.miter == 0:
            for i in range(n):
                savf[i] = st.h * savf[i] - yh[i + nyh]
                y[i] = savf[i] - acor[i]
            dl = _vmnorm(n, y, ewt, 0)
            for i in range(n):
                y[i] = yh[i] + el[0] * savf[i]
                acor[i] = savf[i]
        else:
            for i in range(n):
                y[i] = st.h * savf[i] - (yh[i + nyh] + acor[i])
            _solsy(st, wm, ipiv, y)
            dl = _vmnorm(n, y, ewt, 0)
            for i in range(n):
                acor[i] = acor[i] + y[i]
                y[i] = yh[i] + el[0] * acor[i]
        if dl <= 100.0 * pnorm * _EPS:
            break
        if m != 0 or st.meth != 1:
            if m != 0:
                rm = 1024.0
                if dl <= 1024.0 * delp:
                    rm = _div(dl, delp)
                rate = _fmax(rate, rm)
                st.crate = _fmax(0.2 * st.crate, rm)
            dcon = dl * _fmin(1.0, 1.5 * st.crate) / (st.tesco[1 + (st.nq - 1) * 3] * st.conit)
            if dcon <= 1.0:
                st.pdest = _fmax(st.pdest, _div(rate, abs(st.h * el[0])))
                if st.pdest != 0.0:
                    st.pdlast = st.pdest
                break
        m = m + 1
        if m == st.maxcor or (m >= 2 and dl > 2.0 * delp):
            if st.miter != 0 and st.jcur != 1:
                st.icf = 1
                st.ipup = st.miter
                return _RETRY, 0, 0.0
            return _NO_CONV, 0, 0.0
        delp = dl
        f(st.tn, y, savf)
        st.nfe += 1
    st.jcur = 0
    return _CONVERGED, m, dl


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_handle_corrector_failure / stoda, history retraction.
def _stoda_retract(st, yh):
    nyh, nqnyh = st.nyh, st.nqnyh
    i1 = nqnyh
    for jb in range(st.nq):
        i1 -= nyh
        for i in range(i1, nqnyh):
            yh[i] = yh[i] - yh[i + nyh]


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda_handle_corrector_failure.
def _stoda_corrector_failure(st, yh, ncf, told):
    st.icf = 2
    ncf += 1
    st.rmax = 2.0
    st.tn = told
    _stoda_retract(st, yh)
    if st.ierpj < 0 or st.iersl < 0:
        st.kflag = -3
        return -1, ncf
    if abs(st.h) <= st.hmin * 1.00001:
        st.kflag = -2
        return -1, ncf
    if ncf == st.mxncf:
        st.kflag = -2
        return -1, ncf
    rh = 0.25
    st.ipup = st.miter
    rh = _fmax(rh, _div(st.hmin, abs(st.h)))
    _stoda_rescale(st, rh, yh)
    return 0, ncf


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, stoda.
def _stoda(st, f, y, yh, ewt, savf, acor, wm, ipiv):
    n, nyh = st.n, st.nyh
    st.kflag = 0
    st.ierpj = 0
    st.iersl = 0
    st.jcur = 0
    st.icf = 0
    told = st.tn
    ncf = 0
    rh = dsm = exup = exdn = exsm = rhup = rhdn = rhsm = 0.0
    dup = ddn = 0.0
    pdh = 0.0
    newq = nqm1 = nqm2 = 0
    should_reset_rmax = 0
    if st.jstart == 0:
        _stoda_init(st)
        _stoda_reset(st)
    elif st.jstart == -1:
        st.ipup = st.miter
        st.lmax = st.maxord + 1
        if st.ialth == 1:
            st.ialth = 2
        if st.meth != st.mused:
            st.elco, st.tesco = _BDF if st.meth == 2 else _ADAMS
            st.ialth = st.l
            _stoda_reset(st)
        if st.h != st.hold:
            rh = _div(st.h, st.hold)
            st.h = st.hold
            rh = _fmax(rh, _div(st.hmin, abs(st.h)))
            _stoda_rescale(st, rh, yh)
    elif st.jstart == -2:
        if st.h != st.hold:
            rh = _div(st.h, st.hold)
            st.h = st.hold
            _stoda_rescale(st, rh, yh)
    _stoda_predict(st, yh)
    pnorm = _vmnorm(n, yh, ewt, 0)
    while True:
        status, mc, dc = _stoda_corrector(st, f, y, yh, ewt, savf, acor, wm, ipiv, pnorm)
        if status == _RETRY:
            continue
        if status == _NO_CONV:
            rc, ncf = _stoda_corrector_failure(st, yh, ncf, told)
            if rc != 0:
                st.hold = st.h
                st.jstart = 1
                return
            _stoda_predict(st, yh)
            pnorm = _vmnorm(n, yh, ewt, 0)
            continue
        st.jcur = 0
        if mc == 0:
            dsm = dc / st.tesco[1 + (st.nq - 1) * 3]
        else:
            dsm = _vmnorm(n, acor, ewt, 0) / st.tesco[1 + (st.nq - 1) * 3]
        # 450: local error test.
        if dsm > 1.0:
            st.kflag -= 1
            st.tn = told
            _stoda_retract(st, yh)
            st.rmax = 2.0
            if abs(st.h) <= st.hmin * 1.00001:
                st.kflag = -1
                st.hold = st.h
                st.jstart = 1
                return
            if st.kflag <= -3:
                if st.kflag == -10:
                    st.kflag = -1
                    st.hold = st.h
                    st.jstart = 1
                    return
                rh = 0.1
                rh = _fmax(_div(st.hmin, abs(st.h)), rh)
                st.h = st.h * rh
                for i in range(n):
                    y[i] = yh[i]
                f(st.tn, y, savf)
                st.nfe += 1
                for i in range(n):
                    yh[i + nyh] = st.h * savf[i]
                st.ipup = st.miter
                st.ialth = 5
                if st.nq == 1:
                    _stoda_predict(st, yh)
                    pnorm = _vmnorm(n, yh, ewt, 0)
                    continue
                st.nq = 1
                st.l = 2
                _stoda_reset(st)
                _stoda_predict(st, yh)
                pnorm = _vmnorm(n, yh, ewt, 0)
                continue
            rhup = 0.0
        else:
            st.kflag = 0
            should_reset_rmax = 1
            st.nst += 1
            st.hu = st.h
            st.nqu = st.nq
            st.mused = st.meth
            el = st.el
            for j in range(st.l):
                ej = el[j]
                for i in range(n):
                    yh[i + j * nyh] = yh[i + j * nyh] + ej * acor[i]
            # 460: method-switch tests, in the C operation order.
            st.icount -= 1
            switched = False
            if st.icount >= 0:
                pass
            elif st.meth == 1:
                condB = (dsm > 100.0 * pnorm * _EPS) and (st.pdest != 0.0)
                if not ((st.nq > 5) or ((not condB) and (st.irflag == 0))):
                    else_branch = 0
                    if not condB:
                        rh2 = 2.0
                        nqm2 = min(st.nq, st.mxords)
                    else:
                        else_branch = 1
                        exsm = 1.0 / st.l
                        rh1 = 1.0 / (1.2 * math.pow(dsm, exsm) + 0.0000012)
                        rh1it = 2.0 * rh1
                        pdh = st.pdlast * abs(st.h)
                        if pdh * rh1 > 0.00001:
                            rh1it = _SM1[st.nq - 1] / pdh
                        rh1 = _fmin(rh1, rh1it)
                        if st.nq > st.mxords:
                            nqm2 = st.mxords
                            lm2 = st.mxords + 1
                            exm2 = 1.0 / lm2
                            dm2 = _vmnorm(n, yh, ewt, lm2 * nyh) / st.cm2[st.mxords - 1]
                            rh2 = 1.0 / (1.2 * math.pow(dm2, exm2) + 0.0000012)
                        else:
                            dm2 = dsm * (st.cm1[st.nq - 1] / st.cm2[st.nq - 1])
                            rh2 = 1.0 / (1.2 * math.pow(dm2, exsm) + 0.0000012)
                            nqm2 = st.nq
                    if (else_branch and rh2 >= st.ratio * rh1) or (not else_branch):
                        # 478: Adams to BDF.
                        rh = rh2
                        st.icount = 20
                        st.meth = 2
                        st.miter = st.jtyp
                        st.pdlast = 0.0
                        st.nq = nqm2
                        st.l = st.nq + 1
                        rh = _fmax(rh, _div(st.hmin, abs(st.h)))
                        _stoda_rescale(st, rh, yh)
                        should_reset_rmax = 1
                        switched = True
            else:
                # 480: BDF to Adams.
                exsm = 1.0 / st.l
                if st.mxordn >= st.nq:
                    dm1 = dsm * (st.cm2[st.nq - 1] / st.cm1[st.nq - 1])
                    rh1 = 1.0 / (1.2 * math.pow(dm1, exsm) + 0.0000012)
                    nqm1 = st.nq
                    exm1 = exsm
                else:
                    nqm1 = st.mxordn
                    lm1 = st.mxordn + 1
                    exm1 = 1.0 / lm1
                    dm1 = _vmnorm(n, yh, ewt, lm1 * nyh) / st.cm1[st.mxordn - 1]
                    rh1 = 1.0 / (1.2 * math.pow(dm1, exm1) + 0.0000012)
                rh1it = 2.0 * rh1
                pdh = st.pdnorm * abs(st.h)
                if pdh * rh1 > 0.00001:
                    rh1it = _SM1[nqm1 - 1] / pdh
                rh1 = _fmin(rh1, rh1it)
                rh2 = 1.0 / (1.2 * math.pow(dsm, exsm) + 0.0000012)
                if rh1 * st.ratio >= 5.0 * rh2:
                    dm1 = math.pow(_fmax(0.001, rh1), exm1) * dm1
                    if dm1 > 1000.0 * _EPS * pnorm:
                        rh = rh1
                        st.icount = 20
                        st.meth = 1
                        st.miter = 0
                        st.pdlast = 0.0
                        st.nq = nqm1
                        st.l = st.nq + 1
                        rh = _fmax(rh, _div(st.hmin, abs(st.h)))
                        _stoda_rescale(st, rh, yh)
                        should_reset_rmax = 1
                        switched = True
            if switched:
                break
            # 488: ordinary step/order selection.
            st.ialth -= 1
            if st.ialth == 0:
                rhup = 0.0
                if st.l != st.lmax:
                    for i in range(n):
                        savf[i] = acor[i] - yh[i + (st.lmax - 1) * nyh]
                    dup = _vmnorm(n, savf, ewt, 0) / st.tesco[2 + (st.nq - 1) * 3]
                    exup = 1.0 / (st.l + 1.0)
                    rhup = 1.0 / (1.4 * math.pow(dup, exup) + 0.0000014)
            else:
                if not (st.ialth > 1 or st.l == st.lmax):
                    for i in range(n):
                        yh[i + (st.lmax - 1) * nyh] = acor[i]
                r = 1.0 / st.tesco[1 + (st.nqu - 1) * 3]
                for i in range(n):
                    acor[i] = acor[i] * r
                st.hold = st.h
                st.jstart = 1
                return
        # 540
        exsm = 1.0 / st.l
        rhsm = 1.0 / (1.2 * math.pow(dsm, exsm) + 0.0000012)
        rhdn = 0.0
        if st.nq != 1:
            ddn = _vmnorm(n, yh, ewt, (st.l - 1) * nyh) / st.tesco[(st.nq - 1) * 3]
            exdn = 1.0 / st.nq
            rhdn = 1.0 / (1.3 * math.pow(ddn, exdn) + 0.0000013)
        if st.meth == 1:
            pdh = _fmax(abs(st.h) * st.pdlast, 0.000001)
            if st.l < st.lmax:
                rhup = _fmin(rhup, _SM1[st.l - 1] / pdh)
            rhsm = _fmin(rhsm, _SM1[st.nq - 1] / pdh)
            if st.nq > 1:
                rhdn = _fmin(rhdn, _SM1[st.nq - 2] / pdh)
            st.pdest = 0.0
        if rhsm >= rhup:
            if rhsm >= rhdn:
                newq = st.nq
                rh = rhsm
            else:
                newq = st.nq - 1
                rh = rhdn
                if st.kflag < 0 and rh > 1.0:
                    rh = 1.0
        else:
            if rhup > rhdn:
                newq = st.l
                rh = rhup
                if rh < 1.1:
                    st.ialth = 3
                    should_reset_rmax = 0
                    break
                r = st.el[st.l - 1] / st.l
                for i in range(n):
                    yh[i + newq * nyh] = acor[i] * r
                st.nq = newq
                st.l = st.nq + 1
                _stoda_reset(st)
                rh = _fmax(rh, _div(st.hmin, abs(st.h)))
                _stoda_rescale(st, rh, yh)
                should_reset_rmax = 1
                break
            else:
                newq = st.nq - 1
                rh = rhdn
                if st.kflag < 0 and rh > 1.0:
                    rh = 1.0
        bypass = (st.meth == 1) and (rh * pdh * 1.00001 >= _SM1[newq - 1])
        if (not bypass) and st.kflag == 0 and rh < 1.1:
            st.ialth = 3
            should_reset_rmax = 0
            break
        if st.kflag <= -2:
            rh = _fmin(rh, 0.2)
        if newq != st.nq:
            st.nq = newq
            st.l = st.nq + 1
            _stoda_reset(st)
        rh = _fmax(rh, _div(st.hmin, abs(st.h)))
        _stoda_rescale(st, rh, yh)
        if st.kflag == 0:
            should_reset_rmax = 1
            break
        _stoda_predict(st, yh)
        pnorm = _vmnorm(n, yh, ewt, 0)
    if should_reset_rmax:
        st.rmax = 10.0
    r = 1.0 / st.tesco[1 + (st.nqu - 1) * 3]
    for i in range(n):
        acor[i] = acor[i] * r
    st.hold = st.h
    st.jstart = 1


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, intdy (k = 0 only).
def _intdy(st, t, yh, dky):
    hu = st.hu
    tp = st.tn - hu - 100.0 * _EPS * (st.tn + hu)
    if (t - tp) * (t - st.tn) > 0.0:
        return -2
    _nordsieck(st, t, yh, dky)
    return 0


def _crosses(d, h):
    """d = t + h - tcrit lies beyond tcrit in h's direction; unlike
    d * h > 0.0, the signs cannot underflow (1e-157 * -1e-154 == -0.0)."""
    return d > 0.0 if h > 0.0 else d < 0.0


def _nordsieck(st, t, yh, dky):
    """The step's Nordsieck polynomial at t, with no range check."""
    s = _div(t - st.tn, st.h)
    n, nyh = st.n, st.nyh
    for i in range(n):
        dky[i] = yh[i + (st.l - 1) * nyh]
    for jb in range(1, st.nq + 1):
        c = st.nq - jb
        for i in range(n):
            dky[i] = yh[i + c * nyh] + s * dky[i]


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, ewset (tolerance vectors expanded by the driver).
def _ewset(st, yh, ewt):
    for i in range(st.n):
        ewt[i] = st.rtol[i] * abs(yh[i]) + st.atol[i]


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, prja (full matrix, miter 1 and 2).
def _prja(st, f, y, yh, ewt, ftem, savf, wm, ipiv):
    st.nje += 1
    st.ierpj = 0
    st.jcur = 1
    hl0 = st.h * st.el0
    n = st.n
    if st.miter == 1:
        values = st.jac(st.tn, y)
        con = -hl0
        for i in range(n*n):
            wm[i + 2] = values[i] * con
    else:
        fac = _vmnorm(n, savf, ewt)
        r0 = 1000.0 * abs(st.h) * _EPS * n * fac
        if r0 == 0.0:
            r0 = 1.0
        wm[0] = math.sqrt(_EPS)
        srur = wm[0]
        j1 = 2
        for j in range(n):
            yj = y[j]
            r = _fmax(srur * abs(yj), _div(r0, ewt[j]))
            y[j] = y[j] + r
            fac = _div(-hl0, r)
            f(st.tn, y, ftem)
            for i in range(n):
                wm[i + j1] = (ftem[i] - savf[i]) * fac
            y[j] = yj
            j1 += n
        st.nfe += n
    st.pdnorm = _div(_fnorm(n, wm, ewt, 2), abs(hl0))
    j = 2
    for i in range(n):
        wm[j] = wm[j] + 1.0
        j += n + 1
    piv, ier = _getrf(wm, n, 2)
    ipiv[:] = piv
    if ier != 0:
        st.ierpj = 1


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, solsy (miter 1 and 2 only).
def _solsy(st, wm, ipiv, x):
    st.iersl = 0
    _getrs(wm, ipiv, x, st.n, 2)


_CONVERGED, _NO_CONV, _RETRY = 0, 1, 3


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, lsoda_mark_error.
def _mark_error(st, t):
    if st.illin == 5:
        return t, -8
    st.illin += 1
    return t, -3


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, lsoda exit block.
def _finish(st, t, istate):
    st.illin = 0
    st.snapshot = (st.hu, st.tn, st.tsw, st.nst, st.nfe, st.nje, st.nqu, st.mused)
    return t, istate


def _admit_workspace(n, dense, reserved=0):
    # The fixed workspace limit is independent of available host memory.
    # The Adams lists hold 13*n history slots, three n-vectors and the work
    # vector y. Dense factorization adds n*n+2 slots and n pivots, only upon
    # a BDF switch. reserved is the bytes of odeint's outputs, admitted
    # together with the workspace (design/odeint-runtime-core.md, open item 2).
    slots = 17*n + 13
    if dense:
        slots += n*n + n + 2
    need = 8*slots + reserved
    if need > _WORKSPACE_LIMIT:
        from _memguard import memory_guard
        what = "LSODA dense workspace" if dense else "LSODA Adams workspace"
        raise memory_guard(what + " and odeint's outputs" if reserved else what,
                           need,_WORKSPACE_LIMIT,"solver workspace",fixed=True)


def _output_bytes(n, m, full_output):
    # out is an m x n float64 array; the infodict has four float64 and five
    # int32 arrays of m-1 entries each.
    return 8*m*n + (52*max(m - 1, 0) if full_output else 0)


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, lsoda (blocks A, C, E, F, G).
def _lsoda(st, f, y, t, tout, itask, istate, opt, tcrit, yh, ewt, savf, acor, wm, ipiv):
    """One LSODA call. Only odeint's itask 1/4, istate 1/2 and jt 1/2.

    A continuation counts mxstep from step st.nsout when set (the driver's
    output interval spans its critical-time calls), else from this call.

    The unused itask 2/3/5, istate 3 and banded paths are intentionally
    omitted. Callback exceptions propagate before snapshot/output copying.
    """
    n = st.n
    # Block A: legality and early optional-input checks precede workspace
    # requirements. In particular ixpr=2 and mxhnil=-1 leave 0/0 lengths.
    if istate not in (1, 2) or itask not in (1, 4):
        return _mark_error(st, t)
    if istate != 1 and st.init == 0:
        return _mark_error(st, t)
    if istate == 1:
        st.init = 0
        if tout == t:
            st.ntrep += 1
            return t, (-8 if st.ntrep >= 5 else istate)
        st.ntrep = 0
        if n <= 0 or st.itol not in (1, 2, 3, 4) or st.jtyp not in (1, 2):
            return _mark_error(st, t)
        if opt["ixpr"] < 0 or opt["ixpr"] > 1:
            return _mark_error(st, t)
        st.ixpr = opt["ixpr"]
        if opt["mxstep"] < 0 or opt["mxhnil"] < 0:
            return _mark_error(st, t)
        st.mxhnil = opt["mxhnil"] or 10
        h0 = opt["h0"]
        st.mxstep = opt["mxstep"] or 500
        st.mxordn = min(opt["mxordn"] or 100, 12)
        st.mxords = min(opt["mxords"] or 100, 5)
        if _sgn(tout - t) * _sgn(h0) < 0.0:
            return _mark_error(st, t)
        if opt["hmax"] < 0.0 or opt["hmin"] < 0.0:
            return _mark_error(st, t)
        st.hmxi = 1.0 / opt["hmax"] if opt["hmax"] > 0.0 else 0.0
        # SciPy 1.18.1 validates a local hmin, leaving the common block zero.
        st.hmin = 0.0
        st.meth = 1
        st.nyh = n
        # block A: the core's required workspace, against the wrapper's allocation (lrw, liw)
        len1n = 20 + (st.mxordn + 1) * n
        len1s = 20 + (st.mxords + 1) * n + (n * n + 2)
        len1c = len1n                      # meth = 1 here
        len1 = max(len1n, len1s)
        st.lenrw = len1 + 3 * n
        lenrwc = len1c + 3 * n
        st.leniw = 20 + n
        leniwc = 20
        if st.lrw < lenrwc or st.liw < leniwc:
            return _mark_error(st, t)
        st.insufr = 2 if st.lrw < st.lenrw else 0
        st.insufi = 2 if st.liw < st.leniw else 0
        for i in range(n):
            if st.rtol[i] < 0.0 or st.atol[i] < 0.0:
                return _mark_error(st, t)
        # Block C: initialization after workspace and tolerance checks.
        st.tn = t
        st.tsw = t
        st.maxord = st.mxordn
        st.h0_short = False
        if itask == 4:
            if _sgn(tcrit - tout) * _sgn(tout - t) < 0.0:
                return _mark_error(st, t)
            if h0 != 0.0 and _crosses(t + h0 - tcrit, h0):
                h0 = tcrit - t
                # t + (tcrit - t) can round past tcrit (1 + (0.1 - 1) ==
                # 0.09999999999999998); then shrink as the in-step clamps do,
                # and take the first step's outputs up to tcrit from its
                # polynomial, not from the step's end just short of tcrit.
                if _crosses(t + h0 - tcrit, h0):
                    h0 *= 1.0 - 4.0 * _EPS
                    st.h0_short = True
        st.jstart = 0
        st.nhnil = 0
        st.nst = 0
        st.nje = 0
        st.nslast = 0
        st.hu = 0.0
        st.nqu = 0
        st.mused = 0
        st.miter = 0
        st.ccmax = 0.3
        st.maxcor = 3
        st.msbp = 20
        st.mxncf = 10
        f(t, y, savf)                           # lands in yh(*,2)
        for i in range(n):
            yh[i + n] = savf[i]
        st.nfe = 1
        for i in range(n):
            yh[i] = y[i]
        st.nq = 1
        st.h = 1.0
        _ewset(st, yh, ewt)
        for i in range(n):
            if ewt[i] <= 0.0:
                return _mark_error(st, t)
            ewt[i] = 1.0 / ewt[i]
        if h0 == 0.0:
            tdist = abs(tout - t)
            w0 = _fmax(abs(t), abs(tout))
            if tdist < 2.0 * _EPS * w0:
                return _mark_error(st, t)
            tol = st.rtol[0]
            if st.itol > 2:
                for i in range(n):
                    tol = _fmax(tol, st.rtol[i])
            if tol <= 0.0:
                for i in range(n):
                    if abs(y[i]) != 0.0:
                        tol = _fmax(tol, st.atol[i] / abs(y[i]))
            tol = _fmax(tol, 100.0 * _EPS)
            tol = _fmin(tol, 0.001)
            sm = _vmnorm(n, yh, ewt, n)
            sm = _div(1.0, tol * w0 * w0) + (tol * sm * sm)
            h0 = _div(1.0, math.sqrt(sm))
            if any(math.isinf(yh[i + n]) and ewt[i] > 0.0 for i in range(n)):
                # As in LSODA: the first step along an infinite derivative is 0, which can't reach a later time.
                h0 = 0.0
                st.no_start = True
            elif not math.isfinite(h0) or h0 <= 0.0:
                # Keep finite master results when the formula underflows or
                # overflows; hmax=0 retains the existing unlimited convention.
                h0 = _fmin(tdist, opt["hmax"]) if opt["hmax"] > 0.0 else tdist
            h0 = _fmin(h0, tdist)
            h0 = math.copysign(h0, tout - t)
        rh = abs(h0) * st.hmxi
        if rh > 1.0:
            h0 = h0 / rh
        st.h = h0
        for i in range(n):
            yh[i + n] = h0 * yh[i + n]
        initial_jump = 0
    else:
        initial_jump = 1
        st.nslast = st.nst if st.nsout is None else st.nsout
        if itask == 1:
            if not (_sgn(st.tn - tout) * _sgn(st.h) < 0.0):
                if _intdy(st, tout, yh, y) != 0:
                    return _mark_error(st, t)
                return _finish(st, tout, 2)
        else:  # itask 4
            if _sgn(st.tn - tcrit) * _sgn(st.h) > 0.0:
                return _mark_error(st, t)
            if _sgn(tcrit - tout) * _sgn(st.h) < 0.0:
                return _mark_error(st, t)
            # itask 4's tout tests keep SciPy's product (see _sgn).
            if (st.tn - tout) * st.h < 0.0:
                hmx = abs(st.tn) + abs(st.h)
                if abs(st.tn - tcrit) <= 100.0 * _EPS * hmx:
                    if st.h0_short and st.nst == 1:
                        _nordsieck(st, tout, yh, y)
                        return _finish(st, tout, 2)
                    for i in range(n):
                        y[i] = yh[i]
                    return _finish(st, tcrit, 2)
                tnext = st.tn + st.h * (1.0 + 4.0 * _EPS)
                if not (_sgn(tnext - tcrit) * _sgn(st.h) <= 0.0):
                    st.h = (tcrit - st.tn) * (1.0 - 4.0 * _EPS)
                    if istate == 2 and st.jstart >= 0:
                        st.jstart = -2
            else:
                if _intdy(st, tout, yh, y) != 0:
                    return _mark_error(st, t)
                return _finish(st, tout, 2)
    while True:
        if initial_jump:
            if st.meth != st.mused and (st.insufr == 1 or st.insufi == 1):
                for i in range(n):
                    y[i] = yh[i]
                return _finish(st, st.tn, -7)
            if st.nst - st.nslast >= st.mxstep:
                for i in range(n):
                    y[i] = yh[i]
                return _finish(st, st.tn, -1)
            _ewset(st, yh, ewt)
            for i in range(n):
                if ewt[i] <= 0.0:
                    for j in range(n):
                        y[j] = yh[j]
                    return _finish(st, st.tn, -6)
                ewt[i] = 1.0 / ewt[i]
        initial_jump = 1
        tolsf = _EPS * _vmnorm(n, yh, ewt, 0)
        if tolsf > 0.01:
            tolsf = tolsf * 200.0
            st.tolsf = tolsf
            if st.nst == 0:
                return _mark_error(st, t)
            for j in range(n):
                y[j] = yh[j]
            return _finish(st, st.tn, -2)
        if abs(st.h) <= math.nextafter(abs(st.tn), 2*abs(st.tn)) - abs(st.tn):
            st.nhnil += 1
        _stoda(st, f, y, yh, ewt, savf, acor, wm, ipiv)
        if st.kflag in (-1, -2):
            big = 0.0
            imxer = 0
            for i in range(n):
                size = abs(acor[i] * ewt[i])
                if size > big:
                    big = size
                    imxer = i + 1
            st.imxer = imxer
            for j in range(n):
                y[j] = yh[j]
            return _finish(st, st.tn, -4 if st.kflag == -1 else -5)
        st.init = 1
        if st.meth != st.mused:
            st.tsw = st.tn
            st.maxord = st.mxords if st.meth == 2 else st.mxordn
            if st.meth == 2 and not (st.insufr or st.insufi):
                if len(wm) == 0:
                    _admit_workspace(n,True,st.reserved)
                    wm.extend([0.0]*(n*n + 2))
                    ipiv.extend([0]*n)
                wm[0] = math.sqrt(_EPS)
            st.insufr = min(st.insufr, 1)
            st.insufi = min(st.insufi, 1)
            st.jstart = -1
        if itask == 1:
            if _sgn(st.tn - tout) * _sgn(st.h) < 0.0:
                continue
            if _intdy(st, tout, yh, y) != 0:
                return _mark_error(st, t)
            return _finish(st, tout, 2)
        # itask 4
        if st.no_start and st.crit_passed:  # (SciPy's call has itask 1 here)
            return _mark_error(st, t)
        if (st.tn - tout) * st.h >= 0.0:
            _intdy(st, tout, yh, y)
            return _finish(st, tout, 2)
        hmx = abs(st.tn) + abs(st.h)
        if abs(st.tn - tcrit) <= 100.0 * _EPS * hmx:
            if st.h0_short and st.nst == 1:
                # tout lies in (tn, tcrit] here: it may be short of tcrit.
                _nordsieck(st, tout, yh, y)
                return _finish(st, tout, 2)
            for i in range(n):
                y[i] = yh[i]
            return _finish(st, tcrit, 2)
        tnext = st.tn + st.h * (1.0 + 4.0 * _EPS)
        if _sgn(tnext - tcrit) * _sgn(st.h) <= 0.0:
            continue
        st.h = (tcrit - st.tn) * (1.0 - 4.0 * _EPS)
        if st.jstart >= 0:
            st.jstart = -2


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepack_py.py, _msgs.
_MSGS = {2: "Integration successful.", 1: "Nothing was done; the integration time was 0.",
         -1: "Excess work done on this call (perhaps wrong Dfun type).",
         -2: "Excess accuracy requested (tolerances too small).",
         -3: "Illegal input detected (internal error).",
         -4: "Repeated error test failures (internal error).",
         -5: "Repeated convergence failures (perhaps bad Jacobian or tolerances).",
         -6: "Error weight became zero during problem.",
         -7: "Internal workspace insufficient to finish (internal error).",
         -8: "Run terminated (internal error)."}


class _State:
    """The common block plus the wrapper's separate optional-output snapshot."""

    def __init__(self, n, rt, at, itol, jt, jac, lrw, liw):
        # Ported from SciPy 1.18.1 (BSD-3): _odepackmodule.c,
        # odepack_odeint's zero-initialized work arrays and common block.
        self.n = n
        self.rtol, self.atol, self.itol = rt, at, itol
        self.jtyp, self.jac = jt, jac
        self.lrw, self.liw = lrw, liw
        self.lenrw = self.leniw = 0
        self.insufr = self.insufi = 0
        self.illin = self.ntrep = self.init = 0
        self.hu = self.tn = self.tsw = self.tolsf = 0.0
        self.nst = self.nfe = self.nje = self.nqu = self.mused = 0
        self.imxer = 0
        self.nsout = None
        self.h0_short = False
        # (the first step is 0, along an infinite derivative; and whether SciPy's first call ignores tcrit)
        self.no_start = self.crit_passed = False
        self.hmin = self.hmxi = 0.0
        self.el = [0.0] * 13
        self.snapshot = (0.0, 0.0, 0.0, 0, 0, 0, 0, 0)
        self.reserved = 0


# SciPy 1.18.1 converts an ndarray that func or Dfun returns to float64 by
# NumPy's 'safe' rule, before any shape check (black-box runs): a complex,
# object or string array is refused, never cast with a ComplexWarning.
def _safe_float(r):
    if isinstance(r, np.ndarray) and r.dtype.kind not in "biuf":
        raise TypeError("Cannot cast %s from %r to dtype('float64') according to the rule 'safe'"
                        % ("scalar" if r.ndim == 0 else "array data", r.dtype))


def _complex_warning():
    # (attributed to odeint's frame in scipy.integrate, as SciPy's cast warns
    # from its odeint wrapper: one location, whatever the RHS's container)
    level, fr = 2, sys._getframe(1)
    while fr is not None and fr.f_globals.get("__name__") != "scipy.integrate":
        level, fr = level + 1, fr.f_back
    warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning,
                  stacklevel=level if fr is not None else 2)


def _array_float(r):
    # (an object's __array__ asked for float64, as NumPy's conversion asks)
    a = type(r).__array__(r, np.dtype(float), copy=None)
    return a if isinstance(a, np.ndarray) else np.asarray(a)


def _discover(v):
    # NumPy's discovery, before any conversion: a list or tuple as it is,
    # another sequence by iterating it (as PySequence_Fast), an array-like
    # as an array; returns the materialized nesting and whether a NumPy
    # complex scalar is in it.
    if isinstance(v, np.complexfloating):
        return v, True
    if not isinstance(v, np.ndarray) and hasattr(type(v), "__array__"):
        return np.asarray(v), False
    if _is_seq(v):
        items = [_discover(x) for x in (v if type(v) in (list, tuple) else list(v))]
        return [x for x, _ in items], any(c for _, c in items)
    return v, False


def _shape_probe(v):
    if isinstance(v, list):
        return [_shape_probe(x) for x in v]
    return np.zeros(v.shape) if isinstance(v, np.ndarray) else 0.0


def _is_seq(v):
    # (a sequence as NumPy discovers one; str and bytes are scalars)
    t = type(v)
    return (not isinstance(v, (str, bytes, bytearray, dict, np.ndarray, np.generic))
            and hasattr(t, "__len__") and hasattr(t, "__getitem__"))


def _real_values(v):
    # Each element in order, as NumPy's float64 conversion: a NumPy complex
    # scalar by its real part (complex's own, not an overridden .real or
    # __float__) with ComplexWarning, a Python complex by float() (its
    # subclass's __float__), anything else by NumPy's conversion, so an
    # earlier bad element raises before a later warning.
    if isinstance(v, np.complexfloating):
        _complex_warning()
        return complex.real.__get__(v)
    if isinstance(v, list):
        return [_real_values(x) for x in v]
    if isinstance(v, complex):
        return float(v)
    return v if isinstance(v, np.ndarray) else np.asarray(v, dtype=float).item()


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c,
# ode_function_thunk's conversion of what func returned: a list of n floats.
# The native core (_numpy._odeint_drive) reads a plain list of n ints, floats
# or np.float64s and a float64 ndarray of shape (n,) itself, and calls this for
# anything else, so the errors are these.
def _rhs_values(r, n):
    _safe_float(r)
    # The common small-RHS list and scalar cases need no temporary
    # ndarray. Only a list of real scalars (or zero-dimensional real arrays): one
    # holding an array of values takes the general path, which checks the
    # rank as SciPy's conversion does; so does a NumPy complex element (its
    # subclass's __float__ is not its value), with the general path's
    # safe-scalar error behavior.  A Python complex subclass is tried as a
    # scalar (its __float__ may give its value, as SciPy reads it); a plain
    # complex fails float() and takes the general path.
    if type(r) is list and len(r) == n and all(
            (isinstance(v, (float, int, complex)) and not isinstance(v, np.complexfloating))
            or (isinstance(v, np.ndarray) and v.ndim == 0 and v.dtype.kind != "c") for v in r):
        try:
            values = [float(v) for v in r]
        except (TypeError, ValueError):
            pass
        else:
            return values
    if n == 1 and isinstance(r, (float, int)):
        return [float(r)]
    # As SciPy's conversion (NumPy's, without forced casting): an array,
    # or an object's __array__, is cast safely, so a complex or object
    # one is refused; NumPy complex scalars, alone or in any sequence,
    # give their real parts with ComplexWarning (a Python complex stays
    # refused).
    # Discovery (shape included) precedes any conversion or warning.
    if not isinstance(r, np.ndarray) and hasattr(type(r), "__array__"):
        r = _array_float(r)
    if isinstance(r, np.ndarray):
        if r.dtype.kind not in "biuf":
            raise TypeError("Cannot cast %s from %r to dtype('float64') according to the rule 'safe'"
                            % ("scalar" if r.ndim == 0 else "array data", r.dtype))
    else:
        found, complex_found = _discover(r)
        if complex_found:
            np.asarray(_shape_probe(found), dtype=float)
            r = _real_values(found)
    a = np.asarray(r, dtype=float)
    if a.ndim > 1:
        raise RuntimeError("The array returned by func must be one-dimensional, but got ndim=%d." % a.ndim)
    if a.size != n:
        raise RuntimeError("The size of the array returned by func (%d) does not match the size of y0 (%d)." % (a.size, n))
    return [float(v) for v in a.reshape(n).tolist()]


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c,
# ode_function_thunk. A fresh array deliberately isolates solver state.
def _rhs_thunk(func, args, n, tfirst):
    def f(tv, yv, out):
        ya = np.array(yv, dtype=float)
        r = func(float(tv), ya, *args) if tfirst else func(ya, float(tv), *args)
        values = _rhs_values(r, n)
        for i in range(n):
            out[i] = values[i]
    return f


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c,
# ode_jacobian_thunk (jt 1 only), including col_deriv's transpose.
def _jac_thunk(jac, args, n, tfirst, col_deriv):
    def j(tv, yv):
        ya = np.array(yv, dtype=float)
        r = jac(float(tv), ya, *args) if tfirst else jac(ya, float(tv), *args)
        _safe_float(r)
        a = np.asarray(r, dtype=float)
        if a.ndim > 2:
            raise RuntimeError("The Jacobian array must be two dimensional, but got ndim=%d." % a.ndim)
        if a.shape != (n, n) and not (n == 1 and a.size == 1):
            rows = a.shape[0] if a.ndim >= 1 else 1
            cols = a.shape[1] if a.ndim >= 2 else (rows if a.ndim == 1 else 1)
            raise RuntimeError("Expected a Jacobian array with shape (%d, %d), but got (%d, %d)" % (n, n, rows, cols))
        a = a.reshape(n, n)
        # col_deriv=True is already column-major data in a C-contiguous
        # return; otherwise transpose before the ordinary flatten.
        return (a if col_deriv else a.T).ravel().tolist()
    return j


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c,
# compute_lrw_liw, full-matrix path. Raw requested orders size allocation;
# the core separately clamps zero to its defaults and checks requirements.
def _lrw_liw(n, mxordn, mxords):
    if mxordn < 0:
        raise error("Incorrect value for mxordn.")
    if mxords < 0:
        raise error("Incorrect value for mxords.")
    # Each size is C int arithmetic: past 2**31-1 it wraps, too small for
    # the core, which then reports illegal input. When the larger one is
    # negative, allocating the workspace fails at once (#5036).
    wrap = lambda v: (v + 0x80000000) % 0x100000000 - 0x80000000
    lrw = max(wrap(20 + n*(mxordn + 1) + 3*n),
              wrap(20 + n*(mxords + 1) + 3*n + n*n + 2))
    if lrw < 0:
        raise MemoryError()
    return lrw, 20 + n


# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3):
# scipy/integrate/src/lsoda.c, intdy (k=0), elementwise over output times.
def _intdy_batch(st, tt, i0, i1, yh, out):
    tp = st.tn - st.hu - 100.0 * _EPS * (st.tn + st.hu)
    if ((tt[i0] - tp)*(tt[i0] - st.tn) > 0.0 or
            (tt[i1 - 1] - tp)*(tt[i1 - 1] - st.tn) > 0.0):
        return -2
    times = tt[i0:i1]
    if type(times) is list:
        times = np.array(times,dtype=float)
    ss = ((times - st.tn) / st.h).reshape(i1 - i0, 1)
    d = np.array(yh[(st.l - 1)*st.n:st.l*st.n], dtype=float)
    for j in range(st.nq - 1, -1, -1):
        d = np.array(yh[j*st.n:(j + 1)*st.n], dtype=float) + ss*d
    out[i0:i1] = d
    return 0


_FLOAT_FIELDS = ("hu", "tcur", "tolsf", "tsw")
_INT_FIELDS = ("nst", "nfe", "nje", "nqu", "mused")
_TABLES = [_ADAMS[0], _ADAMS[1], _BDF[0], _BDF[1], list(_CM1), list(_CM2)]
# Which core runs odeint's loop: "native" (src/runtime/odeint.ts, the same
# float operations in the same order as this port, through _numpy) or
# "python" (this port, the reference; the tests compare the two).
CORE = "native"


def _info_rows(info, k, end, values):
    """The infodict slots of outputs k..end-1: the exit block's snapshot."""
    for key, value in zip(_FLOAT_FIELDS + _INT_FIELDS, values):
        info[key][k - 1:end - 1] = value


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c,
# odepack_odeint, with bit-identical intdy batching on itask 1 only.
def odeint_drive(func, y0, tt, args, Dfun, col_deriv, full_output, rt, at, itol,
                 tcrit, h0, hmax, hmin, ixpr, mxstep, mxhnil, mxordn, mxords, tfirst):
    y = [float(v) for v in y0]
    n, m = len(y), len(tt)
    lrw, liw = _lrw_liw(n, mxordn, mxords)
    reserved = _output_bytes(n, m, full_output)
    _admit_workspace(n,False,reserved)
    jac = None if Dfun is None else _jac_thunk(Dfun, args, n, tfirst, col_deriv)
    native = CORE == "native" and all(type(v) is int and -2**31 <= v < 2**31 for v in (ixpr, mxstep, mxhnil, mxordn, mxords))
    if not native:
        st = _State(n, rt, at, itol, 2 if Dfun is None else 1, jac, lrw, liw)
        st.reserved = reserved
        yh, ewt, savf, acor, wm, ipiv = ([0.0]*(13*n), [0.0]*n, [0.0]*n,
                                       [0.0]*n, [], [])
        f = _rhs_thunk(func, args, n, tfirst)
    out = np.full((m, n), np.nan)
    floats, ints = _FLOAT_FIELDS, _INT_FIELDS
    info = None
    if full_output:
        intervals = max(0, m - 1)
        info = {key: np.full(intervals, np.nan) for key in floats}
        info.update({key: np.zeros(intervals, dtype=np.int32) for key in ints})
    if native:
        # The loop below, _lsoda and _stoda natively: every result, call and
        # slot as this port's (src/runtime/odeint.ts mirrors it).
        istate, imxer, lenrw, leniw = _numpy._odeint_drive(
            func, args, bool(tfirst), jac, y, tt, tcrit, out,
            None if info is None else [info[key] for key in floats + ints],
            rt, at, itol, lrw, liw, (h0, hmax, hmin, ixpr, mxstep, mxhnil, mxordn, mxords),
            _TABLES, _rhs_values, lambda n, dense: _admit_workspace(n, dense, reserved), _info_rows)
        if info is not None:
            info.update(imxer=imxer, lenrw=lenrw, leniw=leniw, message=_MSGS[istate])
        return out, info, istate
    times = tt if type(tt) is list else tt.tolist()
    descending = m > 1 and times[-1] < times[0]
    search_times = [-v for v in times] if descending else times
    cur = float(times[0]) if m else 0.0
    k = 1 if m else 0
    if m:
        out[0] = y
    while k < m and tt[k] == cur:
        out[k] = y
        k += 1
    opt = dict(h0=h0, hmax=hmax, hmin=hmin, ixpr=ixpr, mxstep=mxstep,
               mxhnil=mxhnil, mxordn=mxordn, mxords=mxords)
    crit = [] if tcrit is None else tcrit.tolist()
    ci, tc = 0, (float(crit[0]) if crit else float("nan"))
    direction = -1.0 if descending else 1.0
    itask = 4 if crit else 1
    # (SciPy moves on from a tcrit below the output, whichever way time runs, and has no other here)
    st.crit_passed = len(crit) == 1 and k < m and float(tt[k]) > crit[0]
    istate = 1
    imxer = 0
    while k < m and istate > 0:
        tout = float(tt[k])
        # SciPy makes one LSODA call per output time, so mxstep bounds the
        # steps to tout across the critical-time calls below too (#5052).
        st.nsout = st.nst
        # Unlike SciPy's direction-independent wrapper comparison, preserve
        # the critical boundary for decreasing grids too. No RHS call may
        # cross that boundary (the master-parity contract).
        while itask == 4 and (tout - crit[ci])*direction > 0.0:
            boundary = float(crit[ci])
            # A boundary within LSODA's roundoff threshold of the start is the
            # start: a first call toward it cannot size its initial step (with
            # h0=0 it is illegal input), and a continuation treats a tcrit
            # within its threshold of tn as reached likewise (#5052).
            if (boundary - cur)*direction > 0.0 and not (
                    istate == 1 and abs(boundary - cur) < 2.0*_EPS*max(abs(cur), abs(boundary))):
                cur, istate = _lsoda(st, f, y, cur, boundary, 4, istate, opt, boundary,
                                     yh, ewt, savf, acor, wm, ipiv)
                if istate < 0:
                    break
            ci += 1
            tc = float(crit[ci]) if ci < len(crit) else float("nan")
            if ci >= len(crit):
                itask = 1
        if istate > 0:
            cur, istate = _lsoda(st, f, y, cur, tout, itask, istate, opt, tc,
                                 yh, ewt, savf, acor, wm, ipiv)
        end = k + 1
        out[k] = y
        if itask == 1 and istate == 2:
            if math.isfinite(st.tn) and math.isfinite(st.h) and st.h != 0.0:
                end = bisect_right(search_times, -st.tn if descending else st.tn, end, m)
            else:
                while end < m and _sgn(st.tn - tt[end])*_sgn(st.h) >= 0.0:
                    end += 1
            if end > k + 1 and _intdy_batch(st, tt, k + 1, end, yh, out) != 0:
                # This is the scalar driver's illegal-input return. Avoid
                # claiming a snapshot for an interval intdy cannot evaluate.
                end = k + 1
            if end > k + 1:
                y[:] = out[end - 1].tolist()
                cur = float(tt[end - 1])
                st.nslast = st.nst
        if info is not None:
            hu, tcur, tsw, nst, nfe, nje, nqu, mused = st.snapshot
            _info_rows(info, k, end, (hu, tcur, st.tolsf, tsw, nst, nfe, nje, nqu, mused))
        imxer = st.imxer if istate in (-4, -5) else -1
        k = end
    if istate > 0 and st.no_start:
        # (SciPy takes the step of 0 for the only output reached, and a success, with the start's values there)
        istate = -3
    if info is not None:
        info.update(imxer=imxer, lenrw=st.lenrw, leniw=st.leniw, message=_MSGS[istate])
    return out, info, istate
