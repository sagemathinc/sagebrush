"""Adapted from SciPy 1.18.1 signal/_lti_conversion.py, _ltisys.py (BSD-3-Clause, see NOTICE.md)."""

import math

import numpy as np
from numpy import array, asarray, atleast_2d, dot, eye, outer, poly, r_, zeros

from scipy import linalg

from ._design import freqs, freqs_zpk, freqz, freqz_zpk, normalize, tf2zpk, zpk2tf
from ._support import _atleast, _unsupported, _unwrap, xp_promote


def tf2ss(num, den):
    """Transfer function to state-space representation."""
    num, den = normalize(num, den)
    nn = len(num.shape)
    if nn == 1:
        num = asarray([num], num.dtype)
    M = num.shape[1]
    K = len(den)
    if M > K:
        msg = "Improper transfer function. `num` is longer than `den`."
        raise ValueError(msg)
    if M == 0 or K == 0:
        return (array([], float), array([], float), array([], float), array([], float))
    num = np.hstack((np.zeros((num.shape[0], K - M), dtype=num.dtype), num))
    if num.shape[-1] > 0:
        D = atleast_2d(num[:, 0])
    else:
        D = array([[0]], float)
    if K == 1:
        D = D.reshape(num.shape)
        return (zeros((1, 1)), zeros((1, D.shape[1])), zeros((D.shape[0], 1)), D)
    frow = -array([den[1:]])
    A = r_[frow, eye(K - 2, K - 1)]
    B = eye(K - 1, 1)
    C = num[:, 1:] - outer(num[:, 0], den[1:])
    D = D.reshape((C.shape[0], B.shape[1]))
    return (A, B, C, D)


def _block_diag(a, b):
    rows, cols = a.shape
    result = zeros((rows + b.shape[0], cols + b.shape[1]), dtype=np.result_type(a, b))
    result[:rows, :cols] = a
    result[rows:, cols:] = b
    return result


def abcd_normalize(A=None, B=None, C=None, D=None):
    """Check state-space matrices compatibility and ensure they are 2d arrays."""
    if A is None and B is None and (C is None):
        raise ValueError("Dimension n is undefined for parameters A = B = C = None!")
    if B is None and D is None:
        raise ValueError("Dimension p is undefined for parameters B = D = None!")
    if C is None and D is None:
        raise ValueError("Dimension q is undefined for parameters C = D = None!")
    A, B, C, D = xp_promote(A, B, C, D, force_floating=True)
    dtype = next(m.dtype for m in (A, B, C, D) if m is not None)
    A, B, C, D = (
        _atleast(np.asarray(M_), ndim=2) if M_ is not None else np.zeros((0, 0), dtype=dtype)
        for M_ in (A, B, C, D)
    )
    n = A.shape[0] or B.shape[0] or C.shape[1]
    p = B.shape[1] or D.shape[1]
    q = C.shape[0] or D.shape[0]
    A = np.zeros((n, n), dtype=dtype) if np.size(A) == 0 else A
    B = np.zeros((n, p), dtype=dtype) if np.size(B) == 0 else B
    C = np.zeros((q, n), dtype=dtype) if np.size(C) == 0 else C
    D = np.zeros((q, p), dtype=dtype) if np.size(D) == 0 else D
    if A.shape != (n, n):
        raise ValueError(f"Parameter A has shape {A.shape} but should be ({n}, {n})!")
    if B.shape != (n, p):
        raise ValueError(f"Parameter B has shape {B.shape} but should be ({n}, {p})!")
    if C.shape != (q, n):
        raise ValueError(f"Parameter C has shape {C.shape} but should be ({q}, {n})!")
    if D.shape != (q, p):
        raise ValueError(f"Parameter D has shape {D.shape} but should be ({q}, {p})!")
    return (A, B, C, D)


def ss2tf(A, B, C, D, input=0):
    """State-space to transfer function."""
    A, B, C, D = abcd_normalize(A, B, C, D)
    nout, nin = D.shape
    if input >= nin:
        raise ValueError("System does not have the input specified.")
    B = B[:, input : input + 1]
    D = D[:, input : input + 1]
    try:
        den = _characteristic(A)
    except ValueError:
        den = 1
    if B.size == 0 and C.size == 0:
        num = np.ravel(D)
        if D.size == 0 and A.size == 0:
            den = []
        return (num, den)
    num_states = A.shape[0]
    type_test = A[:, 0] + B[:, 0] + C[0, :] + D + 0.0
    num = np.empty((nout, num_states + 1), type_test.dtype)
    for k in range(nout):
        Ck = atleast_2d(C[k, :])
        num[k] = _characteristic(A - dot(B, Ck)) + (D[k] - 1) * den
    return (num, den)


def zpk2ss(z, p, k):
    """Zero-pole-gain representation to state-space representation."""
    return tf2ss(*zpk2tf(z, p, k))


def ss2zpk(A, B, C, D, input=0):
    """State-space representation to zero-pole-gain representation."""
    return tf2zpk(*ss2tf(A, B, C, D, input=input))


def _input_scale(a, b):
    """A power of two that brings the input gains down to the size of the state matrix.

    The states' response is linear in the gains: scaling them keeps a large
    gain from hiding the state matrix in the exponential."""
    if not (a.size and b.size):
        return 1.0
    gain, state = float(np.max(abs(b))), float(np.max(abs(a)))
    if not (math.isfinite(gain) and gain > 1024 * max(state, 1.0)):
        return 1.0
    return 2.0 ** min(math.frexp(gain)[1] - math.frexp(max(state, 1.0))[1], 1000)


def cont2discrete(system, dt, method="zoh", alpha=None):
    """Transform a continuous to a discrete state-space system."""
    if hasattr(system, "to_discrete") and callable(system.to_discrete):
        return system.to_discrete(dt=dt, method=method, alpha=alpha)
    if len(system) == 2:
        sysd = cont2discrete(tf2ss(system[0], system[1]), dt, method=method, alpha=alpha)
        return ss2tf(sysd[0], sysd[1], sysd[2], sysd[3]) + (dt,)
    elif len(system) == 3:
        sysd = cont2discrete(zpk2ss(system[0], system[1], system[2]), dt, method=method, alpha=alpha)
        return ss2zpk(sysd[0], sysd[1], sysd[2], sysd[3]) + (dt,)
    elif len(system) == 4:
        a, b, c, d = system
    else:
        raise ValueError("First argument must either be a tuple of 2 (tf), 3 (zpk), or 4 (ss) arrays.")
    if method == "gbt":
        if alpha is None:
            raise ValueError(
                "Alpha parameter must be specified for the generalized bilinear transform (gbt) method"
            )
        elif alpha < 0 or alpha > 1:
            raise ValueError("Alpha parameter must be within the interval [0,1] for the gbt method")
    if method == "gbt":
        ima = np.eye(a.shape[0]) - alpha * dt * a
        ad = linalg.solve(ima, np.eye(a.shape[0]) + (1.0 - alpha) * dt * a)
        bd = linalg.solve(ima, dt * b)
        cd = linalg.solve(ima.transpose(), c.transpose())
        cd = cd.transpose()
        dd = d + alpha * np.dot(c, bd)
    elif method == "bilinear" or method == "tustin":
        return cont2discrete(system, dt, method="gbt", alpha=0.5)
    elif method == "euler" or method == "forward_diff":
        return cont2discrete(system, dt, method="gbt", alpha=0.0)
    elif method == "backward_diff":
        return cont2discrete(system, dt, method="gbt", alpha=1.0)
    elif method == "zoh":
        scale = _input_scale(a, b)
        em_upper = np.hstack((a, b / scale))
        em_lower = np.hstack((np.zeros((b.shape[1], a.shape[0])), np.zeros((b.shape[1], b.shape[1]))))
        em = np.vstack((em_upper, em_lower))
        ms = linalg.expm(dt * em)
        ms = ms[: a.shape[0], :]
        ad = ms[:, 0 : a.shape[1]]
        bd = ms[:, a.shape[1] :] * scale
        cd = c
        dd = d
    elif method == "foh":
        n = a.shape[0]
        m = b.shape[1]
        scale = _input_scale(a, b)
        em_upper = _block_diag(np.hstack((a, b / scale)) * dt, np.eye(m))
        em_lower = zeros((m, n + 2 * m))
        em = np.vstack((em_upper, em_lower))
        ms = linalg.expm(em)
        ms11 = ms[:n, 0:n]
        ms12 = ms[:n, n : n + m] * scale
        ms13 = ms[:n, n + m :] * scale
        ad = ms11
        bd = ms12 - ms13 + ms11 @ ms13
        cd = c
        dd = d + c @ ms13
    elif method == "impulse":
        if not np.allclose(d, 0):
            raise ValueError("Impulse method is only applicable to strictly proper systems")
        ad = linalg.expm(a * dt)
        bd = ad @ b * dt
        cd = c
        dd = c @ b * dt
    else:
        raise ValueError(f"Unknown transformation method '{method}'")
    return (ad, bd, cd, dd, dt)


import copy

from numpy import atleast_1d, linspace, ones, real, squeeze, transpose


class LinearTimeInvariant:
    def __new__(cls, *system, **kwargs):
        if cls is LinearTimeInvariant:
            raise NotImplementedError(
                "The LinearTimeInvariant class is not meant to be used directly, use `lti` or `dlti` instead."
            )
        return super().__new__(cls)

    def __init__(self):
        super().__init__()
        self.inputs = None
        self.outputs = None
        self._dt = None

    @property
    def dt(self):
        """Return the sampling time of the system, `None` for `lti` systems."""
        return self._dt

    @property
    def _dt_dict(self):
        if self.dt is None:
            return {}
        else:
            return {"dt": self.dt}

    @property
    def zeros(self):
        """Zeros of the system."""
        return self.to_zpk().zeros

    @property
    def poles(self):
        """Poles of the system."""
        return self.to_zpk().poles

    def _as_ss(self):
        if isinstance(self, StateSpace):
            return self
        else:
            return self.to_ss()

    def _as_zpk(self):
        if isinstance(self, ZerosPolesGain):
            return self
        else:
            return self.to_zpk()

    def _as_tf(self):
        if isinstance(self, TransferFunction):
            return self
        else:
            return self.to_tf()


class lti(LinearTimeInvariant):
    def __new__(cls, *system):
        if cls is lti:
            N = len(system)
            if N == 2:
                return TransferFunctionContinuous.__new__(TransferFunctionContinuous, *system)
            elif N == 3:
                return ZerosPolesGainContinuous.__new__(ZerosPolesGainContinuous, *system)
            elif N == 4:
                return StateSpaceContinuous.__new__(StateSpaceContinuous, *system)
            else:
                raise ValueError("`system` needs to be an instance of `lti` or have 2, 3 or 4 arguments.")
        return super().__new__(cls)

    def __init__(self, *system):
        super().__init__(*system)

    def impulse(self, X0=None, T=None, N=None):
        """Return the impulse response of a continuous-time system."""
        return impulse(self, X0=X0, T=T, N=N)

    def step(self, X0=None, T=None, N=None):
        """Return the step response of a continuous-time system."""
        return step(self, X0=X0, T=T, N=N)

    def output(self, U, T, X0=None):
        """Return the response of a continuous-time system to input `U`."""
        return lsim(self, U, T, X0=X0)

    def bode(self, w=None, n=100):
        """Calculate Bode magnitude and phase data of a continuous-time system."""
        return bode(self, w=w, n=n)

    def freqresp(self, w=None, n=10000):
        """Calculate the frequency response of a continuous-time system."""
        return freqresp(self, w=w, n=n)

    def to_discrete(self, dt, method="zoh", alpha=None):
        """Return a discretized version of the current system."""
        raise NotImplementedError("to_discrete is not implemented for this system class.")


class dlti(LinearTimeInvariant):
    def __new__(cls, *system, dt=None):
        if cls is dlti:
            N = len(system)
            if N == 2:
                return TransferFunctionDiscrete.__new__(TransferFunctionDiscrete, *system, dt=dt)
            elif N == 3:
                return ZerosPolesGainDiscrete.__new__(ZerosPolesGainDiscrete, *system, dt=dt)
            elif N == 4:
                return StateSpaceDiscrete.__new__(StateSpaceDiscrete, *system, dt=dt)
            else:
                raise ValueError("`system` needs to be an instance of `dlti` or have 2, 3 or 4 arguments.")
        return super().__new__(cls)

    def __init__(self, *system, **kwargs):
        dt = kwargs.pop("dt", True)
        super().__init__(*system, **kwargs)
        self.dt = dt

    @property
    def dt(self):
        """Return the sampling time of the system."""
        return self._dt

    @dt.setter
    def dt(self, dt):
        self._dt = dt

    def impulse(self, x0=None, t=None, n=None):
        """Return the impulse response of the discrete-time `dlti` system."""
        return dimpulse(self, x0=x0, t=t, n=n)

    def step(self, x0=None, t=None, n=None):
        """Return the step response of the discrete-time `dlti` system."""
        return dstep(self, x0=x0, t=t, n=n)

    def output(self, u, t, x0=None):
        """Return the response of the discrete-time system to input `u`."""
        return dlsim(self, u, t, x0=x0)

    def bode(self, w=None, n=100):
        """Calculate Bode magnitude and phase data of a discrete-time system."""
        return dbode(self, w=w, n=n)

    def freqresp(self, w=None, n=10000, whole=False):
        """Calculate the frequency response of a discrete-time system."""
        return dfreqresp(self, w=w, n=n, whole=whole)


class TransferFunction(LinearTimeInvariant):
    def __new__(cls, *system, dt=None):
        if len(system) == 1 and isinstance(system[0], LinearTimeInvariant):
            return system[0].to_tf()
        if cls is TransferFunction:
            if dt is None:
                return TransferFunctionContinuous.__new__(TransferFunctionContinuous, *system)
            else:
                return TransferFunctionDiscrete.__new__(TransferFunctionDiscrete, *system, dt=dt)
        return super().__new__(cls)

    def __init__(self, *system, **kwargs):
        if isinstance(system[0], LinearTimeInvariant):
            return
        super().__init__(**kwargs)
        self._num = None
        self._den = None
        self.num, self.den = normalize(*system)

    def __repr__(self):
        return f"{self.__class__.__name__}(\n{repr(self.num)},\n{repr(self.den)},\ndt: {repr(self.dt)}\n)"

    @property
    def num(self):
        """Numerator of the `TransferFunction` system."""
        return self._num

    @num.setter
    def num(self, num):
        self._num = atleast_1d(num)
        if len(self.num.shape) > 1:
            self.outputs, self.inputs = self.num.shape
        else:
            self.outputs = 1
            self.inputs = 1

    @property
    def den(self):
        """Denominator of the `TransferFunction` system."""
        return self._den

    @den.setter
    def den(self, den):
        self._den = atleast_1d(den)

    def _copy(self, system):
        self.num = system.num
        self.den = system.den

    def to_tf(self):
        """Return a copy of the current `TransferFunction` system."""
        return copy.deepcopy(self)

    def to_zpk(self):
        """Convert system representation to `ZerosPolesGain`."""
        return ZerosPolesGain(*tf2zpk(self.num, self.den), **self._dt_dict)

    def to_ss(self):
        """Convert system representation to `StateSpace`."""
        return StateSpace(*tf2ss(self.num, self.den), **self._dt_dict)

    @staticmethod
    def _z_to_zinv(num, den):
        diff = len(num) - len(den)
        if diff > 0:
            den = np.hstack((np.zeros(diff), den))
        elif diff < 0:
            num = np.hstack((np.zeros(-diff), num))
        return (num, den)

    @staticmethod
    def _zinv_to_z(num, den):
        diff = len(num) - len(den)
        if diff > 0:
            den = np.hstack((den, np.zeros(diff)))
        elif diff < 0:
            num = np.hstack((num, np.zeros(-diff)))
        return (num, den)


class TransferFunctionContinuous(TransferFunction, lti):
    def to_discrete(self, dt, method="zoh", alpha=None):
        """Returns the discretized `TransferFunction` system."""
        return TransferFunction(*cont2discrete((self.num, self.den), dt, method=method, alpha=alpha)[:-1], dt=dt)


class TransferFunctionDiscrete(TransferFunction, dlti):
    pass


class ZerosPolesGain(LinearTimeInvariant):
    def __new__(cls, *system, dt=None):
        if len(system) == 1 and isinstance(system[0], LinearTimeInvariant):
            return system[0].to_zpk()
        if cls is ZerosPolesGain:
            if dt is None:
                return ZerosPolesGainContinuous.__new__(ZerosPolesGainContinuous, *system)
            else:
                return ZerosPolesGainDiscrete.__new__(ZerosPolesGainDiscrete, *system, dt=dt)
        return super().__new__(cls)

    def __init__(self, *system, **kwargs):
        if isinstance(system[0], LinearTimeInvariant):
            return
        super().__init__(**kwargs)
        self._zeros = None
        self._poles = None
        self._gain = None
        self.zeros, self.poles, self.gain = system

    def __repr__(self):
        return f"{self.__class__.__name__}(\n{repr(self.zeros)},\n{repr(self.poles)},\n{repr(self.gain)},\ndt: {repr(self.dt)}\n)"

    @property
    def zeros(self):
        """Zeros of the `ZerosPolesGain` system."""
        return self._zeros

    @zeros.setter
    def zeros(self, zeros):
        self._zeros = atleast_1d(zeros)
        if len(self.zeros.shape) > 1:
            self.outputs, self.inputs = self.zeros.shape
        else:
            self.outputs = 1
            self.inputs = 1

    @property
    def poles(self):
        """Poles of the `ZerosPolesGain` system."""
        return self._poles

    @poles.setter
    def poles(self, poles):
        self._poles = atleast_1d(poles)

    @property
    def gain(self):
        """Gain of the `ZerosPolesGain` system."""
        return self._gain

    @gain.setter
    def gain(self, gain):
        self._gain = gain

    def _copy(self, system):
        self.poles = system.poles
        self.zeros = system.zeros
        self.gain = system.gain

    def to_tf(self):
        """Convert system representation to `TransferFunction`."""
        return TransferFunction(*zpk2tf(self.zeros, self.poles, self.gain), **self._dt_dict)

    def to_zpk(self):
        """Return a copy of the current 'ZerosPolesGain' system."""
        return copy.deepcopy(self)

    def to_ss(self):
        """Convert system representation to `StateSpace`."""
        return StateSpace(*zpk2ss(self.zeros, self.poles, self.gain), **self._dt_dict)


class ZerosPolesGainContinuous(ZerosPolesGain, lti):
    def to_discrete(self, dt, method="zoh", alpha=None):
        """Returns the discretized `ZerosPolesGain` system."""
        return ZerosPolesGain(
            *cont2discrete((self.zeros, self.poles, self.gain), dt, method=method, alpha=alpha)[:-1], dt=dt
        )


class ZerosPolesGainDiscrete(ZerosPolesGain, dlti):
    pass


class StateSpace(LinearTimeInvariant):
    __array_priority__ = 100.0
    __array_ufunc__ = None

    def __new__(cls, *system, dt=None):
        if len(system) == 1 and isinstance(system[0], LinearTimeInvariant):
            return system[0].to_ss()
        if cls is StateSpace:
            if dt is None:
                return StateSpaceContinuous.__new__(StateSpaceContinuous, *system)
            else:
                return StateSpaceDiscrete.__new__(StateSpaceDiscrete, *system, dt=dt)
        return super().__new__(cls)

    def __init__(self, *system, **kwargs):
        if isinstance(system[0], LinearTimeInvariant):
            return
        super().__init__(**kwargs)
        self._A = None
        self._B = None
        self._C = None
        self._D = None
        self.A, self.B, self.C, self.D = abcd_normalize(*system)

    def __repr__(self):
        return f"{self.__class__.__name__}(\n{repr(self.A)},\n{repr(self.B)},\n{repr(self.C)},\n{repr(self.D)},\ndt: {repr(self.dt)}\n)"

    def _check_binop_other(self, other):
        return isinstance(other, StateSpace | np.ndarray | float | complex | np.number | int)

    def __mul__(self, other):
        if not self._check_binop_other(other):
            return NotImplemented
        if isinstance(other, StateSpace):
            if type(other) is not type(self):
                return NotImplemented
            if self.dt != other.dt:
                raise TypeError("Cannot multiply systems with different `dt`.")
            n1 = self.A.shape[0]
            n2 = other.A.shape[0]
            a = np.vstack((np.hstack((self.A, np.dot(self.B, other.C))), np.hstack((zeros((n2, n1)), other.A))))
            b = np.vstack((np.dot(self.B, other.D), other.B))
            c = np.hstack((self.C, np.dot(self.D, other.C)))
            d = np.dot(self.D, other.D)
        else:
            a = self.A
            b = np.dot(self.B, other)
            c = self.C
            d = np.dot(self.D, other)
        common_dtype = np.result_type(a.dtype, b.dtype, c.dtype, d.dtype)
        return StateSpace(
            np.asarray(a, dtype=common_dtype),
            np.asarray(b, dtype=common_dtype),
            np.asarray(c, dtype=common_dtype),
            np.asarray(d, dtype=common_dtype),
            **self._dt_dict,
        )

    def __rmul__(self, other):
        if not self._check_binop_other(other) or isinstance(other, StateSpace):
            return NotImplemented
        a = self.A
        b = self.B
        c = np.dot(other, self.C)
        d = np.dot(other, self.D)
        common_dtype = np.result_type(a.dtype, b.dtype, c.dtype, d.dtype)
        return StateSpace(
            np.asarray(a, dtype=common_dtype),
            np.asarray(b, dtype=common_dtype),
            np.asarray(c, dtype=common_dtype),
            np.asarray(d, dtype=common_dtype),
            **self._dt_dict,
        )

    def __neg__(self):
        return StateSpace(self.A, self.B, -self.C, -self.D, **self._dt_dict)

    def __add__(self, other):
        if not self._check_binop_other(other):
            return NotImplemented
        if isinstance(other, StateSpace):
            if type(other) is not type(self):
                raise TypeError(f"Cannot add {type(self)} and {type(other)}")
            if self.dt != other.dt:
                raise TypeError("Cannot add systems with different `dt`.")
            a = _block_diag(self.A, other.A)
            b = np.vstack((self.B, other.B))
            c = np.hstack((self.C, other.C))
            d = self.D + other.D
        else:
            other = np.atleast_2d(other)
            if self.D.shape == other.shape:
                a = self.A
                b = self.B
                c = self.C
                d = self.D + other
            else:
                raise ValueError(
                    f"Cannot add systems with incompatible dimensions ({self.D.shape} and {other.shape})"
                )
        common_dtype = np.result_type(a.dtype, b.dtype, c.dtype, d.dtype)
        return StateSpace(
            np.asarray(a, dtype=common_dtype),
            np.asarray(b, dtype=common_dtype),
            np.asarray(c, dtype=common_dtype),
            np.asarray(d, dtype=common_dtype),
            **self._dt_dict,
        )

    def __sub__(self, other):
        if not self._check_binop_other(other):
            return NotImplemented
        return self.__add__(-other)

    def __radd__(self, other):
        if not self._check_binop_other(other):
            return NotImplemented
        return self.__add__(other)

    def __rsub__(self, other):
        if not self._check_binop_other(other):
            return NotImplemented
        return (-self).__add__(other)

    def __truediv__(self, other):
        if not self._check_binop_other(other) or isinstance(other, StateSpace):
            return NotImplemented
        if isinstance(other, np.ndarray) and other.ndim > 0:
            raise ValueError("Cannot divide StateSpace by non-scalar numpy arrays")
        return self.__mul__(1 / other)

    @property
    def A(self):
        """State matrix of the `StateSpace` system."""
        return self._A

    @A.setter
    def A(self, A):
        self._A = np.atleast_2d(A) if A is not None else None

    @property
    def B(self):
        """Input matrix of the `StateSpace` system."""
        return self._B

    @B.setter
    def B(self, B):
        self._B = np.atleast_2d(B) if B is not None else None
        self.inputs = self.B.shape[-1]

    @property
    def C(self):
        """Output matrix of the `StateSpace` system."""
        return self._C

    @C.setter
    def C(self, C):
        self._C = np.atleast_2d(C) if C is not None else None
        self.outputs = self.C.shape[0]

    @property
    def D(self):
        """Feedthrough matrix of the `StateSpace` system."""
        return self._D

    @D.setter
    def D(self, D):
        self._D = np.atleast_2d(D) if D is not None else None

    def _copy(self, system):
        self.A = system.A
        self.B = system.B
        self.C = system.C
        self.D = system.D

    def to_tf(self, **kwargs):
        """Convert system representation to `TransferFunction`."""
        return TransferFunction(*ss2tf(self._A, self._B, self._C, self._D, **kwargs), **self._dt_dict)

    def to_zpk(self, **kwargs):
        """Convert system representation to `ZerosPolesGain`."""
        return ZerosPolesGain(*ss2zpk(self._A, self._B, self._C, self._D, **kwargs), **self._dt_dict)

    def to_ss(self):
        """Return a copy of the current `StateSpace` system."""
        return copy.deepcopy(self)


class StateSpaceContinuous(StateSpace, lti):
    def to_discrete(self, dt, method="zoh", alpha=None):
        """Returns the discretized `StateSpace` system."""
        return StateSpace(
            *cont2discrete((self.A, self.B, self.C, self.D), dt, method=method, alpha=alpha)[:-1], dt=dt
        )


class StateSpaceDiscrete(StateSpace, dlti):
    pass


def lsim(system, U, T, X0=None, interp=True):
    """Simulate output of a continuous-time linear system."""
    if isinstance(system, lti):
        sys = system._as_ss()
    elif isinstance(system, dlti):
        raise AttributeError("lsim can only be used with continuous-time systems.")
    else:
        sys = lti(*system)._as_ss()
    T = atleast_1d(T)
    if len(T.shape) != 1:
        raise ValueError("T must be a rank-1 array.")
    A, B, C, D = map(np.asarray, (sys.A, sys.B, sys.C, sys.D))
    n_states = A.shape[0]
    n_inputs = B.shape[1]
    n_steps = T.size
    if X0 is None:
        X0 = zeros(n_states, sys.A.dtype)
    xout = np.empty((n_steps, n_states), sys.A.dtype)
    if T[0] == 0:
        xout[0] = X0
    elif T[0] > 0:
        xout[0] = dot(X0, linalg.expm(transpose(A) * T[0]))
    else:
        raise ValueError("Initial time must be nonnegative")
    no_input = U is None or (isinstance(U, int | float) and U == 0.0) or (not np.any(U))
    if n_steps == 1:
        yout = squeeze(xout @ C.T)
        if not no_input:
            yout += squeeze(U @ D.T)
        return (T, yout, squeeze(xout))
    dt = T[1] - T[0]
    if not np.allclose(np.diff(T), dt):
        raise ValueError("Time steps are not equally spaced.")
    if no_input:
        expAT_dt = linalg.expm(A.T * dt)
        for i in range(1, n_steps):
            xout[i] = xout[i - 1] @ expAT_dt
        yout = squeeze(xout @ C.T)
        return (T, yout, squeeze(xout))
    U = atleast_1d(U)
    if U.ndim == 1:
        U = U[:, np.newaxis]
    if U.shape[0] != n_steps:
        raise ValueError("U must have the same number of rows as elements in T.")
    if U.shape[1] != n_inputs:
        raise ValueError("System does not define that many inputs.")
    if not interp:
        M = np.vstack([np.hstack([A * dt, B * dt]), np.zeros((n_inputs, n_states + n_inputs))])
        expMT = linalg.expm(M.T)
        Ad = expMT[:n_states, :n_states]
        Bd = expMT[n_states:, :n_states]
        for i in range(1, n_steps):
            xout[i] = xout[i - 1] @ Ad + U[i - 1] @ Bd
    else:
        M = np.vstack(
            [
                np.hstack([A * dt, B * dt, np.zeros((n_states, n_inputs))]),
                np.hstack([np.zeros((n_inputs, n_states + n_inputs)), np.identity(n_inputs)]),
                np.zeros((n_inputs, n_states + 2 * n_inputs)),
            ]
        )
        expMT = linalg.expm(M.T)
        Ad = expMT[:n_states, :n_states]
        Bd1 = expMT[n_states + n_inputs :, :n_states]
        Bd0 = expMT[n_states : n_states + n_inputs, :n_states] - Bd1
        for i in range(1, n_steps):
            xout[i] = xout[i - 1] @ Ad + U[i - 1] @ Bd0 + U[i] @ Bd1
    yout = squeeze(xout @ C.T) + squeeze(U @ D.T)
    return (T, yout, squeeze(xout))


def _default_response_times(A, n):
    vals = linalg.eigvals(A)
    r = min(abs(real(vals)))
    if r == 0.0:
        r = 1.0
    tc = 1.0 / r
    t = linspace(0.0, 7 * tc, n)
    return t


def impulse(system, X0=None, T=None, N=None):
    """Impulse response of continuous-time system."""
    if isinstance(system, lti):
        sys = system._as_ss()
    elif isinstance(system, dlti):
        raise AttributeError("impulse can only be used with continuous-time systems.")
    else:
        sys = lti(*system)._as_ss()
    if X0 is None:
        X = squeeze(sys.B)
    else:
        X = squeeze(sys.B + X0)
    if N is None:
        N = 100
    if T is None:
        T = _default_response_times(sys.A, N)
    else:
        T = asarray(T)
    _, h, _ = lsim(sys, 0.0, T, X, interp=False)
    return (T, h)


def step(system, X0=None, T=None, N=None):
    """Step response of continuous-time system."""
    if isinstance(system, lti):
        sys = system._as_ss()
    elif isinstance(system, dlti):
        raise AttributeError("step can only be used with continuous-time systems.")
    else:
        sys = lti(*system)._as_ss()
    if N is None:
        N = 100
    if T is None:
        T = _default_response_times(sys.A, N)
    else:
        T = asarray(T)
    U = ones(T.shape, sys.A.dtype)
    vals = lsim(sys, U, T, X0=X0, interp=False)
    return (vals[0], vals[1])


def bode(system, w=None, n=100):
    """Calculate Bode magnitude and phase data of a continuous-time system."""
    w, y = freqresp(system, w=w, n=n)
    mag = 20.0 * np.log10(abs(y))
    phase = _unwrap(np.arctan2(y.imag, y.real)) * 180.0 / np.pi
    return (w, mag, phase)


def freqresp(system, w=None, n=10000):
    """Calculate the frequency response of a continuous-time system."""
    if isinstance(system, lti):
        if isinstance(system, TransferFunction | ZerosPolesGain):
            sys = system
        else:
            sys = system._as_zpk()
    elif isinstance(system, dlti):
        raise AttributeError("freqresp can only be used with continuous-time systems.")
    else:
        sys = lti(*system)._as_zpk()
    if sys.inputs != 1 or sys.outputs != 1:
        raise ValueError("freqresp() requires a SISO (single input, single output) system.")
    if w is not None:
        worN = w
    else:
        worN = n
    if isinstance(sys, TransferFunction):
        w, h = freqs(sys.num.ravel(), sys.den, worN=worN)
    elif isinstance(sys, ZerosPolesGain):
        w, h = freqs_zpk(sys.zeros, sys.poles, sys.gain, worN=worN)
    return (w, h)


def dlsim(system, u, t=None, x0=None):
    """Simulate output of a discrete-time linear system."""
    if isinstance(system, lti):
        raise AttributeError("dlsim can only be used with discrete-time dlti systems.")
    elif not isinstance(system, dlti):
        system = dlti(*system[:-1], dt=system[-1])
    is_ss_input = isinstance(system, StateSpace)
    system = system._as_ss()
    u = np.atleast_1d(u)
    if u.ndim == 1:
        u = np.atleast_2d(u).T
    if t is None:
        out_samples = len(u)
        stoptime = (out_samples - 1) * system.dt
    else:
        stoptime = t[-1]
        out_samples = int(np.floor(stoptime / system.dt)) + 1
    xout = np.zeros((out_samples, system.A.shape[0]))
    yout = np.zeros((out_samples, system.C.shape[0]))
    tout = np.linspace(0.0, stoptime, num=out_samples)
    if x0 is None:
        xout[0, :] = np.zeros((system.A.shape[1],))
    else:
        xout[0, :] = np.asarray(x0)
    if t is None:
        u_dt = u
    else:
        from scipy.interpolate import interp1d

        # A degree-one spline extends the first interval back to time zero.
        t = np.asarray(t, dtype=float)
        if not np.all(np.isfinite(t)) or not np.all(np.isfinite(u)):
            raise ValueError("Array must not contain infs or nans.")
        if len(t) != len(u):
            raise ValueError(f"Shapes of x {t.shape} and y {u.shape} are incompatible")
        if np.any(t[1:] == t[:-1]):
            raise ValueError("Expect x to not have duplicates")
        if t.ndim != 1 or np.any(t[1:] < t[:-1]):
            raise ValueError("Expect x to be a 1D strictly increasing sequence.")
        if len(t) == 1 and t[0] > 0:
            _unsupported("dlsim interpolation with a single knot")
        u_dt = interp1d(t, u, axis=0, assume_sorted=True, fill_value="extrapolate")(tout)
    for i in range(0, out_samples - 1):
        xout[i + 1, :] = np.dot(system.A, xout[i, :]) + np.dot(system.B, u_dt[i, :])
        yout[i, :] = np.dot(system.C, xout[i, :]) + np.dot(system.D, u_dt[i, :])
    yout[out_samples - 1, :] = np.dot(system.C, xout[out_samples - 1, :]) + np.dot(
        system.D, u_dt[out_samples - 1, :]
    )
    if is_ss_input:
        return (tout, yout, xout)
    else:
        return (tout, yout)


def dimpulse(system, x0=None, t=None, n=None):
    """Impulse response of discrete-time system."""
    if isinstance(system, dlti):
        system = system._as_ss()
    elif isinstance(system, lti):
        raise AttributeError("dimpulse can only be used with discrete-time dlti systems.")
    else:
        system = dlti(*system[:-1], dt=system[-1])._as_ss()
    if n is None:
        n = 100
    if t is None:
        t = np.linspace(0, n * system.dt, n, endpoint=False)
    else:
        t = np.asarray(t)
    yout = None
    for i in range(0, system.inputs):
        u = np.zeros((t.shape[0], system.inputs))
        u[0, i] = 1.0
        one_output = dlsim(system, u, t=t, x0=x0)
        if yout is None:
            yout = (one_output[1],)
        else:
            yout = yout + (one_output[1],)
        tout = one_output[0]
    return (tout, yout)


def dstep(system, x0=None, t=None, n=None):
    """Step response of discrete-time system."""
    if isinstance(system, dlti):
        system = system._as_ss()
    elif isinstance(system, lti):
        raise AttributeError("dstep can only be used with discrete-time dlti systems.")
    else:
        system = dlti(*system[:-1], dt=system[-1])._as_ss()
    if n is None:
        n = 100
    if t is None:
        t = np.linspace(0, n * system.dt, n, endpoint=False)
    else:
        t = np.asarray(t)
    yout = None
    for i in range(0, system.inputs):
        u = np.zeros((t.shape[0], system.inputs))
        u[:, i] = np.ones((t.shape[0],))
        one_output = dlsim(system, u, t=t, x0=x0)
        if yout is None:
            yout = (one_output[1],)
        else:
            yout = yout + (one_output[1],)
        tout = one_output[0]
    return (tout, yout)


def dfreqresp(system, w=None, n=10000, whole=False):
    """Calculate the frequency response of a discrete-time system."""
    if not isinstance(system, dlti):
        if isinstance(system, lti):
            raise AttributeError("dfreqresp can only be used with discrete-time systems.")
        system = dlti(*system[:-1], dt=system[-1])
    if isinstance(system, StateSpace):
        system = system._as_tf()
    if not isinstance(system, TransferFunction | ZerosPolesGain):
        raise ValueError("Unknown system type")
    if system.inputs != 1 or system.outputs != 1:
        raise ValueError("dfreqresp requires a SISO (single input, single output) system.")
    if w is not None:
        worN = w
    else:
        worN = n
    if isinstance(system, TransferFunction):
        num, den = TransferFunction._z_to_zinv(system.num.ravel(), system.den)
        w, h = freqz(num, den, worN=worN, whole=whole)
    elif isinstance(system, ZerosPolesGain):
        w, h = freqz_zpk(system.zeros, system.poles, system.gain, worN=worN, whole=whole)
    return (w, h)


def dbode(system, w=None, n=100):
    """Calculate Bode magnitude and phase data of a discrete-time system."""
    w, y = dfreqresp(system, w=w, n=n)
    if isinstance(system, dlti):
        dt = system.dt
    else:
        dt = system[-1]
    mag = 20.0 * np.log10(abs(y))
    phase = np.rad2deg(_unwrap(np.angle(y)))
    return (w / dt, mag, phase)


def _characteristic(A):
    # The trace cancels in ss2tf for strictly proper systems. Reproduce
    # balancing by powers of two and the real Schur rotation for a 2x2
    # conjugate pair so this subtraction sees the rounded eigenvalues.
    if A.shape != (2, 2) or np.iscomplexobj(A):
        return poly(A)
    a, b, c, d = map(float, A.ravel())
    if not b or not c or ((a - d) / 2) ** 2 + b * c >= 0:
        return poly(A)
    if not all(map(math.isfinite, (a, b, c, d))):
        return poly(A)
    while abs(b) * 2 < abs(c):
        b, c = b * 2, c / 2
    while abs(c) * 2 < abs(b):
        b, c = b / 2, c * 2
    if a != d:
        sigma = b + c
        length = math.hypot(sigma, a - d)
        cs = math.sqrt(0.5 * (1 + abs(sigma) / length))
        sn = -(a - d) / 2 / (length * cs) * math.copysign(1, sigma)
        aa, bb = a * cs + b * sn, -a * sn + b * cs
        cc, dd = c * cs + d * sn, -c * sn + d * cs
        a, b = cs * aa + sn * cc, cs * bb + sn * dd
        c, d = cs * cc - sn * aa, cs * dd - sn * bb
    re = (a + d) / 2
    im = math.sqrt(abs(b)) * math.sqrt(abs(c))
    return poly([complex(re, im), complex(re, -im)])
