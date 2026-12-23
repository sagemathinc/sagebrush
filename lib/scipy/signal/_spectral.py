"""Adapted from SciPy 1.18.1 signal/_short_time_fft.py, _spectral_py.py (BSD-3-Clause, see NOTICE.md)."""

import warnings
from functools import partial

import numpy as np
from numpy import fft as fft_lib
from numpy import fft as sp_fft

from . import _filter as _signaltools
from ._filter import detrend
from ._support import _axis_len, _fft, _unwrap
from .windows import get_window

PAD_TYPE = ("zeros", "edge", "even", "odd")
FFT_MODE_TYPE = ("twosided", "centered", "onesided", "onesided2X")
_NoValue = object()


def _reflected(x, j, padding):
    """Sample j of x reflected at its ends, by a half turn for odd padding."""
    n = len(x)
    if 0 <= j < n:
        return x[j]
    if n == 1:
        return x[0]
    period = 2 * (n - 1)
    i = j % period
    if padding == "even":
        return x[min(i, period - i)]
    return (x[i] if i < n else 2 * x[-1] - x[period - i]) + 2 * (j // period) * (x[-1] - x[0])


def _calc_dual_canonical_window(win, hop):
    if hop > len(win):
        raise ValueError(f"hop={hop!r} is larger than window length of {len(win)}" + " => STFT not invertible!")
    if issubclass(win.dtype.type, np.integer):
        raise ValueError(
            "Parameter 'win' cannot be of integer type, but " + f"win.dtype={win.dtype!r} => STFT not invertible!"
        )
    w2 = win.real**2 + win.imag**2
    DD = w2.copy()
    for k_ in range(hop, len(win), hop):
        DD[k_:] += w2[:-k_]
        DD[:-k_] += w2[k_:]
    relative_resolution = np.finfo(win.dtype).resolution * max(DD)
    if not np.all(DD >= relative_resolution):
        raise ValueError("Short-time Fourier Transform not invertible!")
    return win / DD


class ShortTimeFFT:
    _dual_win = None
    _fft_mode = "onesided"
    _scaling = None
    _fac_mag = None
    _fac_psd = None
    _lower_border_end = None
    _cache_post_padding = (-1, (0, 0))
    _cache_upper_border_begin = (-1, (0, 0))
    _cache_t = ((-1, None, None, 0, 0.0), None)
    _cache_f = (("onesided", -1, 1.0), None)

    def __init__(
        self, win, hop, fs, *, fft_mode="onesided", mfft=None, dual_win=None, scale_to=None, phase_shift=0
    ):
        if not (win.ndim == 1 and win.size > 0):
            raise ValueError(f"Parameter win must be 1d, but win.shape={win.shape!r}!")
        if not all(np.isfinite(win)):
            raise ValueError("Parameter win must have finite entries!")
        if not (hop >= 1 and isinstance(hop, int | np.integer)):
            raise ValueError(f"Parameter hop={hop!r} is not an integer >= 1!")
        self._win, self._hop, self.fs = (win, hop, fs)
        self.win.setflags(write=False)
        self.mfft = len(win) if mfft is None else mfft
        if dual_win is not None:
            if dual_win.shape != win.shape:
                raise ValueError(f"dual_win.shape={dual_win.shape!r} must equal win.shape={win.shape!r}!")
            if not all(np.isfinite(dual_win)):
                raise ValueError("Parameter dual_win must be a finite array!")
            dual_win.setflags(write=False)
        self._dual_win = dual_win
        if scale_to is not None:
            self.scale_to(scale_to)
        self.fft_mode, self.phase_shift = (fft_mode, phase_shift)

    @classmethod
    def from_dual(cls, dual_win, hop, fs, *, fft_mode="onesided", mfft=None, scale_to=None, phase_shift=0):
        """Instantiate a `ShortTimeFFT` by only providing a dual window."""
        win = _calc_dual_canonical_window(dual_win, hop)
        return cls(
            win=win,
            hop=hop,
            fs=fs,
            fft_mode=fft_mode,
            mfft=mfft,
            dual_win=dual_win,
            scale_to=scale_to,
            phase_shift=phase_shift,
        )

    @classmethod
    def from_window(
        cls,
        win_param,
        fs,
        nperseg,
        noverlap,
        *,
        symmetric_win=False,
        fft_mode="onesided",
        mfft=None,
        scale_to=None,
        phase_shift=0,
    ):
        """Instantiate `ShortTimeFFT` by using `get_window`."""
        win = get_window(win_param, nperseg, fftbins=not symmetric_win)
        return cls(
            win,
            hop=nperseg - noverlap,
            fs=fs,
            fft_mode=fft_mode,
            mfft=mfft,
            scale_to=scale_to,
            phase_shift=phase_shift,
        )

    @classmethod
    def from_win_equals_dual(
        cls, desired_win, hop, fs, *, fft_mode="onesided", mfft=None, scale_to=None, phase_shift=0
    ):
        """Create instance where the window and its dual are equal up to a scaling factor."""
        if not (desired_win.ndim == 1 and desired_win.size > 0):
            raise ValueError(f"Parameter desired_win is not 1d, but desired_win.shape={desired_win.shape!r}!")
        if issubclass(desired_win.dtype.type, np.integer):
            raise ValueError(
                "Parameter desired_win cannot be of integer type, "
                + f"but desired_win.dtype={desired_win.dtype!r} => cast to float | complex "
            )
        if not all(np.isfinite(desired_win)):
            raise ValueError("Parameter desired_win must have finite entries!")
        if not (1 <= hop <= len(desired_win) and isinstance(hop, int | np.integer)):
            raise ValueError(
                f"Parameter hop={hop!r} is not an integer between 1 and "
                + f"len(desired_win)={len(desired_win)!r}!"
            )
        if scale_to not in ["magnitude", "psd", "unitary", None]:
            raise ValueError(f"Parameter scale_to={scale_to!r} not in " + "['magnitude', 'psd', 'unitary', None]!")
        mfft = len(desired_win) if mfft is None else mfft
        s_fac = np.sqrt(mfft) if scale_to == "unitary" else 1
        win = desired_win.copy()
        relative_resolution = np.finfo(win.dtype).resolution * max(win)
        for m in range(hop):
            a = np.linalg.norm(desired_win[m::hop])
            if not a > relative_resolution:
                raise ValueError(f"Parameter desired_win does not have valid STFT dual window for hop={hop!r}!")
            win[m::hop] /= a
        SFT = cls(
            win=win / s_fac,
            hop=hop,
            fs=fs,
            fft_mode=fft_mode,
            mfft=mfft,
            dual_win=win * s_fac,
            phase_shift=phase_shift,
            scale_to=None if scale_to == "unitary" else scale_to,
        )
        if scale_to == "unitary":
            SFT._scaling = scale_to
        return SFT

    @property
    def win(self):
        """Window function as real- or complex-valued 1d array."""
        return self._win

    @property
    def hop(self):
        """Time increment in signal samples for sliding window."""
        return self._hop

    @property
    def T(self):
        """Sampling interval of input signal and of the window."""
        return 1 / self._fs

    @T.setter
    def T(self, v):
        """Sampling interval of input signal and of the window."""
        if not v > 0:
            raise ValueError(f"Sampling interval T={v} must be positive!")
        self._fs = 1 / v

    @property
    def fs(self):
        """Sampling frequency of input signal and of the window."""
        return self._fs

    @fs.setter
    def fs(self, v):
        """Sampling frequency of input signal and of the window."""
        if not v > 0:
            raise ValueError(f"Sampling frequency fs={v} must be positive!")
        self._fs = v

    @property
    def fft_mode(self):
        """Mode of utilized FFT ('twosided', 'centered', 'onesided' or 'onesided2X')."""
        return self._fft_mode

    @fft_mode.setter
    def fft_mode(self, t):
        """Set mode of FFT."""
        if t not in (fft_mode_types := FFT_MODE_TYPE):
            raise ValueError(f"fft_mode='{t}' not in {fft_mode_types}!")
        if t in {"onesided", "onesided2X"} and np.iscomplexobj(self.win):
            raise ValueError(
                f"One-sided spectra, i.e., fft_mode='{t}', " + "are not allowed for complex-valued windows!"
            )
        if t == "onesided2X" and self.scaling is None:
            raise ValueError(
                f"For scaling is None, fft_mode='{t}' is invalid!Do scale_to('psd') or scale_to('magnitude')!"
            )
        self._fft_mode = t

    @property
    def mfft(self):
        """Length of input for the FFT used - may be larger than window length `m_num`."""
        return self._mfft

    @mfft.setter
    def mfft(self, n_):
        """Setter for the length of FFT utilized."""
        if not n_ >= self.m_num:
            raise ValueError(
                f"Attribute mfft={n_} needs to be at least the " + f"window length m_num={self.m_num}!"
            )
        self._mfft = n_

    @property
    def scaling(self):
        """Normalization applied to the window function ('magnitude', 'psd', 'unitary', or ``None``)."""
        return self._scaling

    def scale_to(self, scaling):
        """Scale window to obtain 'magnitude' or 'psd' scaling for the STFT."""
        if scaling not in (scaling_values := {"magnitude", "psd"}):
            raise ValueError(f"scaling={scaling!r} not in {scaling_values}!")
        if self._scaling == scaling:
            return
        s_fac = self.fac_psd if scaling == "psd" else self.fac_magnitude
        self._win = self._win * s_fac
        self.win.setflags(write=False)
        if self._dual_win is not None:
            self._dual_win = self._dual_win / s_fac
            self.dual_win.setflags(write=False)
        self._fac_mag, self._fac_psd = (None, None)
        self._scaling = scaling

    @property
    def phase_shift(self):
        """If set, add linear phase `phase_shift` / `mfft` * `f` to each FFT slice of frequency `f`."""
        return self._phase_shift

    @phase_shift.setter
    def phase_shift(self, v):
        """The absolute value of the phase shift needs to be less than mfft samples."""
        if v is None:
            self._phase_shift = v
            return
        if not isinstance(v, int | np.integer):
            raise ValueError(
                f"phase_shift={v} has the unit samples. Hence " + "it needs to be an int or it may be None!"
            )
        if not -self.mfft < v < self.mfft:
            raise ValueError(
                "-mfft < phase_shift < mfft does not hold " + f"for mfft={self.mfft}, phase_shift={v}!"
            )
        self._phase_shift = v

    def _x_slices(self, x, k_off, p0, p1, padding):
        if padding not in (padding_types := PAD_TYPE):
            raise ValueError(f"Parameter padding={padding!r} not in {padding_types}!")
        pad_kws = {"zeros": dict(mode="constant", constant_values=0), "edge": dict(mode="edge")}
        n, n1 = (x.shape[-1], (p1 - p0) * self.hop)
        k0 = p0 * self.hop - self.m_num_mid + k_off
        k1 = k0 + n1 + self.m_num
        i0, i1 = (max(k0, 0), min(k1, n))
        pad_width = [(0, 0)] * (x.ndim - 1) + [(-min(k0, 0), max(k1 - n, 0))]
        if padding in ("even", "odd"):
            data = np.moveaxis(x[..., i0:i1], -1, 0)
            lo, hi = pad_width[-1]
            x1 = np.stack([_reflected(data, j, padding) for j in range(-lo, len(data) + hi)], axis=-1)
        else:
            x1 = np.pad(x[..., i0:i1], pad_width, **pad_kws[padding])
        for k_ in range(0, n1, self.hop):
            yield x1[..., k_ : k_ + self.m_num]

    def stft(self, x, p0=None, p1=None, *, k_offset=0, padding="zeros", axis=-1):
        """Perform the short-time Fourier transform."""
        return self.stft_detrend(x, None, p0, p1, k_offset=k_offset, padding=padding, axis=axis)

    def stft_detrend(self, x, detr, p0=None, p1=None, *, k_offset=0, padding="zeros", axis=-1):
        """Calculate short-time Fourier transform with a trend being subtracted from each segment beforehand."""
        if self.onesided_fft and np.iscomplexobj(x):
            raise ValueError(
                f"Complex-valued `x` not allowed for self.fft_mode={self.fft_mode!r}'! Set property `fft_mode` to 'twosided' or 'centered'."
            )
        if isinstance(detr, str):
            detr = partial(detrend, type=detr)
        elif not (detr is None or callable(detr)):
            raise ValueError(f"Parameter detr={detr!r} is not a str, function or " + "None!")
        n = _axis_len(x, axis)
        if not n >= (m2p := (self.m_num - self.m_num_mid)):
            e_str = f"len(x)={len(x)!r}" if x.ndim == 1 else f"of axis={axis!r} of {x.shape}"
            raise ValueError(f"{e_str} must be >= ceil(m_num/2) = {m2p}!")
        if x.ndim > 1:
            x = np.moveaxis(x, axis, -1)
        p0, p1 = self.p_range(n, p0, p1)
        S_shape_1d = (self.f_pts, p1 - p0)
        S_shape = x.shape[:-1] + S_shape_1d if x.ndim > 1 else S_shape_1d
        S = np.zeros(S_shape, dtype=complex)
        for p_, x_ in enumerate(self._x_slices(x, k_offset, p0, p1, padding)):
            if detr is not None:
                x_ = detr(x_)
            S[..., :, p_] = self._fft_func(x_ * self.win.conj())
        if x.ndim > 1:
            return np.moveaxis(S, -2, axis if axis >= 0 else axis - 1)
        return S

    def spectrogram(self, x, y=None, detr=None, *, p0=None, p1=None, k_offset=0, padding="zeros", axis=-1):
        """Calculate spectrogram or cross-spectrogram."""
        Sx = self.stft_detrend(x, detr, p0, p1, k_offset=k_offset, padding=padding, axis=axis)
        if y is None or y is x:
            return Sx.real**2 + Sx.imag**2
        Sy = self.stft_detrend(y, detr, p0, p1, k_offset=k_offset, padding=padding, axis=axis)
        return Sx * Sy.conj()

    @property
    def dual_win(self):
        """Dual window (canonical dual window by default)."""
        if self._dual_win is None:
            self._dual_win = _calc_dual_canonical_window(self.win, self.hop)
            self.dual_win.setflags(write=False)
        return self._dual_win

    @property
    def invertible(self):
        """Check if STFT is invertible."""
        try:
            return len(self.dual_win) > 0
        except ValueError:
            return False

    def istft(self, S, k0=0, k1=None, *, f_axis=-2, t_axis=-1):
        """Inverse short-time Fourier transform."""
        if f_axis == t_axis:
            raise ValueError(f"f_axis={f_axis!r} may not be equal to t_axis={t_axis!r}!")
        if _axis_len(S, f_axis) != self.f_pts:
            raise ValueError(
                f"S.shape[f_axis]={S.shape[f_axis]!r} must be equal to "
                + f"self.f_pts={self.f_pts!r} (S.shape={S.shape!r})!"
            )
        n_min = self.m_num - self.m_num_mid
        if not _axis_len(S, t_axis) >= (q_num := self.p_num(n_min)):
            raise ValueError(
                f"S.shape[t_axis]={S.shape[t_axis]!r} needs to have at least "
                + f"{q_num} slices (S.shape={S.shape!r})!"
            )
        if t_axis != S.ndim - 1 or f_axis != S.ndim - 2:
            t_axis = S.ndim + t_axis if t_axis < 0 else t_axis
            f_axis = S.ndim + f_axis if f_axis < 0 else f_axis
            S = np.moveaxis(S, (f_axis, t_axis), (-2, -1))
        q_max = S.shape[-1] + self.p_min
        k_max = (q_max - 1) * self.hop + self.m_num - self.m_num_mid
        k1 = k_max if k1 is None else k1
        if not self.k_min <= k0 < k1 <= k_max:
            raise ValueError(
                f"(self.k_min={self.k_min!r}) <= (k0={k0!r}) < (k1={k1!r}) <= " + f"(k_max={k_max!r}) is false!"
            )
        if not (num_pts := (k1 - k0)) >= n_min:
            raise ValueError(
                f"(k1={k1!r}) - (k0={k0!r}) = {num_pts} has to be at "
                + f"least the half the window length {n_min}!"
            )
        q0 = k0 // self.hop + self.p_min if k0 >= 0 else k0 // self.hop
        q1 = min(self.p_max(k1), q_max)
        k_q0, k_q1 = (self.nearest_k_p(k0), self.nearest_k_p(k1, left=False))
        n_pts = k_q1 - k_q0 + self.m_num - self.m_num_mid
        x = np.zeros(S.shape[:-2] + (n_pts,), dtype=float if self.onesided_fft else complex)
        for q_ in range(q0, q1):
            xs = self._ifft_func(S[..., :, q_ - self.p_min]) * self.dual_win
            i0 = q_ * self.hop - self.m_num_mid
            i1 = min(i0 + self.m_num, n_pts + k0)
            j0, j1 = (0, i1 - i0)
            if i0 < k0:
                j0 += k0 - i0
                i0 = k0
            x[..., i0 - k0 : i1 - k0] += xs[..., j0:j1]
        x = x[..., : k1 - k0]
        if x.ndim > 1:
            x = np.moveaxis(x, -1, f_axis if f_axis < x.ndim else t_axis)
        return x

    @property
    def fac_magnitude(self):
        """Factor to multiply the STFT values by to scale each frequency slice to a magnitude spectrum."""
        if self.scaling == "magnitude":
            return 1
        if self._fac_mag is None:
            self._fac_mag = 1 / abs(sum(self.win))
        return self._fac_mag

    @property
    def fac_psd(self):
        """Factor to multiply the STFT values by to scale each frequency slice to a power spectral density (PSD)."""
        if self.scaling == "psd":
            return 1
        if self._fac_psd is None:
            self._fac_psd = 1 / np.sqrt(sum(self.win.real**2 + self.win.imag**2) / self.T)
        return self._fac_psd

    @property
    def m_num(self):
        """Number of samples in window `win`."""
        return len(self.win)

    @property
    def m_num_mid(self):
        """Center index of window `win`."""
        return self.m_num // 2

    @property
    def _pre_padding(self):
        w2 = self.win.real**2 + self.win.imag**2
        n0 = -self.m_num_mid
        for p_, n_ in enumerate(range(n0, n0 - self.m_num - 1, -self.hop)):
            n_next = n_ - self.hop
            if n_next + self.m_num <= 0 or all(w2[n_next:] == 0):
                return (n_, -p_)
        raise RuntimeError("This code line should never run! Please file a bug.")

    @property
    def k_min(self):
        """The smallest possible signal index of the STFT."""
        return self._pre_padding[0]

    @property
    def p_min(self):
        """The smallest possible slice index."""
        return self._pre_padding[1]

    def _post_padding(self, n):
        if not n >= (m2p := (self.m_num - self.m_num_mid)):
            raise ValueError(f"Parameter n must be >= ceil(m_num/2) = {m2p}!")
        last_arg, last_return_value = self._cache_post_padding
        if n == last_arg:
            return last_return_value
        w2 = self.win.real**2 + self.win.imag**2
        q1 = n // self.hop
        k1 = q1 * self.hop - self.m_num_mid
        for q_, k_ in enumerate(range(k1, n + self.m_num, self.hop), start=q1):
            n_next = k_ + self.hop
            if n_next >= n or all(w2[: n - n_next] == 0):
                return_value = (k_ + self.m_num, q_ + 1)
                self._cache_post_padding = (n, return_value)
                return return_value
        raise RuntimeError("This code line should never run! Please file a bug.")

    def k_max(self, n):
        """First sample index after signal end not touched by a time slice."""
        return self._post_padding(n)[0]

    def p_max(self, n):
        """Index of first non-overlapping upper time slice for `n` sample input."""
        return self._post_padding(n)[1]

    def p_num(self, n):
        """Number of time slices for an input signal with `n` samples."""
        return self.p_max(n) - self.p_min

    @property
    def lower_border_end(self):
        """First signal index and first slice index unaffected by pre-padding."""
        if self._lower_border_end is not None:
            return self._lower_border_end
        m0 = np.flatnonzero(self.win.real**2 + self.win.imag**2)[0]
        k0 = -self.m_num_mid + m0
        for q_, k_ in enumerate(range(k0, self.hop + 1, self.hop)):
            if k_ + self.hop >= 0:
                self._lower_border_end = (k_ + self.m_num, q_ + 1)
                return self._lower_border_end
        self._lower_border_end = (0, max(self.p_min, 0))
        return self._lower_border_end

    def upper_border_begin(self, n):
        """First signal index and first slice index affected by post-padding."""
        if not n >= (m2p := (self.m_num - self.m_num_mid)):
            raise ValueError(f"Parameter n must be >= ceil(m_num/2) = {m2p}!")
        last_arg, last_return_value = self._cache_upper_border_begin
        if n == last_arg:
            return last_return_value
        w2 = self.win.real**2 + self.win.imag**2
        q2 = n // self.hop + 1
        q1 = max((n - self.m_num) // self.hop - 1, -1)
        for q_ in range(q2, q1, -1):
            k_ = q_ * self.hop + (self.m_num - self.m_num_mid)
            if k_ <= n or all(w2[n - k_ :] == 0):
                return_value = ((q_ + 1) * self.hop - self.m_num_mid, q_ + 1)
                self._cache_upper_border_begin = (n, return_value)
                return return_value
        raise RuntimeError("This code line should never run! Please file a bug.")

    @property
    def delta_t(self):
        """Time increment of STFT."""
        return self.T * self.hop

    def p_range(self, n, p0=None, p1=None):
        """Determine and validate slice index range."""
        p_max = self.p_max(n)
        p0_ = self.p_min if p0 is None else p0
        p1_ = p_max if p1 is None else p1
        if not self.p_min <= p0_ < p1_ <= p_max:
            raise ValueError(
                f"Invalid Parameter p0={p0!r}, p1={p1!r}, i.e., "
                + f"self.p_min={self.p_min!r} <= p0 < p1 <= p_max={p_max!r} "
                + f"does not hold for signal length n={n!r}!"
            )
        return (p0_, p1_)

    def t(self, n, p0=None, p1=None, k_offset=0):
        """Times of STFT for an input signal with `n` samples."""
        if not (n > 0 and isinstance(n, int | np.integer)):
            raise ValueError(f"Parameter n={n!r} is not a positive integer!")
        args = (n, p0, p1, k_offset, self.T)
        last_args, last_return_value = self._cache_t
        if args == last_args:
            return last_return_value
        p0, p1 = self.p_range(n, p0, p1)
        return_value = np.arange(p0, p1) * self.delta_t + k_offset * self.T
        self._cache_t = (args, return_value)
        return return_value

    def nearest_k_p(self, k, left=True):
        """Return nearest sample index k_p for which ``t[k_p] == t[p]`` holds."""
        p_q, remainder = divmod(k, self.hop)
        if remainder == 0:
            return k
        return p_q * self.hop if left else (p_q + 1) * self.hop

    @property
    def delta_f(self):
        """Width of the frequency bins of the STFT."""
        return 1 / (self.mfft * self.T)

    @property
    def f_pts(self):
        """Number of points along the frequency axis."""
        return self.mfft // 2 + 1 if self.onesided_fft else self.mfft

    @property
    def onesided_fft(self):
        """Return True if a one-sided FFT is used."""
        return self.fft_mode in {"onesided", "onesided2X"}

    @property
    def f(self):
        """Frequencies values of the STFT."""
        last_state, last_return_value = self._cache_f
        current_state = (self.fft_mode, self.mfft, self.T)
        if current_state == last_state:
            return last_return_value
        if self.fft_mode in {"onesided", "onesided2X"}:
            return_value = fft_lib.rfftfreq(self.mfft, self.T)
        elif self.fft_mode == "twosided":
            return_value = fft_lib.fftfreq(self.mfft, self.T)
        elif self.fft_mode == "centered":
            return_value = fft_lib.fftshift(fft_lib.fftfreq(self.mfft, self.T))
        else:
            fft_modes = FFT_MODE_TYPE
            raise RuntimeError(f"self.fft_mode={self.fft_mode!r} not in {fft_modes}!")
        self._cache_f = (current_state, return_value)
        return return_value

    def _fft_func(self, x):
        if self.phase_shift is not None:
            if x.shape[-1] < self.mfft:
                z_shape = list(x.shape)
                z_shape[-1] = self.mfft - x.shape[-1]
                x = np.hstack((x, np.zeros(z_shape, dtype=x.dtype)))
            p_s = (self.phase_shift + self.m_num_mid) % self.m_num
            x = np.roll(x, -p_s, axis=-1)
        if self.fft_mode == "twosided":
            return _fft(x, n=self.mfft, axis=-1)
        if self.fft_mode == "centered":
            return fft_lib.fftshift(_fft(x, self.mfft, axis=-1), axes=-1)
        if self.fft_mode == "onesided":
            return fft_lib.rfft(x, n=self.mfft, axis=-1)
        if self.fft_mode == "onesided2X":
            X = fft_lib.rfft(x, n=self.mfft, axis=-1)
            fac = np.sqrt(2) if self.scaling == "psd" else 2
            X[..., 1 : -1 if self.mfft % 2 == 0 else None] *= fac
            return X
        fft_modes = FFT_MODE_TYPE
        raise RuntimeError(f"self.fft_mode={self.fft_mode!r} not in {fft_modes}!")

    def _ifft_func(self, X):
        if self.fft_mode == "twosided":
            x = fft_lib.ifft(X, n=self.mfft, axis=-1)
        elif self.fft_mode == "centered":
            x = fft_lib.ifft(fft_lib.ifftshift(X, axes=-1), n=self.mfft, axis=-1)
        elif self.fft_mode == "onesided":
            x = fft_lib.irfft(X, n=self.mfft, axis=-1)
        elif self.fft_mode == "onesided2X":
            Xc = X.copy()
            fac = np.sqrt(2) if self.scaling == "psd" else 2
            q1 = -1 if self.mfft % 2 == 0 else None
            Xc[..., 1:q1] /= fac
            x = fft_lib.irfft(Xc, n=self.mfft, axis=-1)
        else:
            raise RuntimeError(f"self.fft_mode={self.fft_mode!r} not in {FFT_MODE_TYPE}!")
        if self.phase_shift is None:
            return x[..., : self.m_num]
        p_s = (self.phase_shift + self.m_num_mid) % self.m_num
        return np.roll(x, p_s, axis=-1)[..., : self.m_num]

    def extent(self, n, axes_seq="tf", center_bins=False):
        """Return minimum and maximum values time-frequency values."""
        if axes_seq not in ("tf", "ft"):
            raise ValueError(f"Parameter axes_seq={axes_seq!r} not in ['tf', 'ft']!")
        if self.onesided_fft:
            q0, q1 = (0, self.f_pts)
        elif self.fft_mode == "centered":
            q0 = -(self.mfft // 2)
            q1 = self.mfft // 2 if self.mfft % 2 == 0 else self.mfft // 2 + 1
        else:
            raise ValueError(
                f"Attribute fft_mode={self.fft_mode} must be " + "in ['centered', 'onesided', 'onesided2X']"
            )
        p0, p1 = (self.p_min, self.p_max(n))
        if center_bins:
            t0, t1 = (self.delta_t * (p0 - 0.5), self.delta_t * (p1 - 0.5))
            f0, f1 = (self.delta_f * (q0 - 0.5), self.delta_f * (q1 - 0.5))
        else:
            t0, t1 = (self.delta_t * p0, self.delta_t * p1)
            f0, f1 = (self.delta_f * q0, self.delta_f * q1)
        return (t0, t1, f0, f1) if axes_seq == "tf" else (f0, f1, t0, t1)


from ._arraytools import const_ext, even_ext, odd_ext, zero_ext


def lombscargle(x, y, freqs, *, precenter=_NoValue, normalize=False, weights=None, floating_mean=False):
    """Compute the generalized Lomb-Scargle periodogram."""
    if weights is None:
        weights = np.ones_like(y, dtype=np.float64)
    else:
        weights = np.asarray(weights, dtype=np.float64)
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    freqs = np.asarray(freqs, dtype=np.float64)
    if not (x.ndim == 1 and x.size > 0 and (x.shape == y.shape == weights.shape)):
        raise ValueError("Parameters x, y, weights must be 1-D arrays of equal non-zero length!")
    if not (freqs.ndim == 1 and freqs.size > 0):
        raise ValueError("Parameter freqs must be a 1-D array of non-zero length!")
    if not (np.all(weights >= 0) and np.sum(weights) > 0):
        raise ValueError("Parameter weights must have only non-negative entries which sum to a positive value!")
    if isinstance(normalize, bool):
        normalize = "normalize" if normalize else "power"
    if normalize not in ["power", "normalize", "amplitude"]:
        raise ValueError("Normalize must be: False (or 'power'), True (or 'normalize'), or 'amplitude'.")
    weights = weights * (1.0 / weights.sum())
    if precenter is not _NoValue:
        msg = "Use of parameter 'precenter' is deprecated as of SciPy 1.17.0 and will be removed in 1.19.0. Please leave 'precenter' unspecified. Passing True to 'precenter' can be exactly substituted by passing 'y = (y - y.mean())' into the input. Consider setting `floating_mean` to True instead."
        warnings.warn(msg, DeprecationWarning, stacklevel=2)
        if precenter:
            y = y - y.mean()
    freqs = freqs.reshape(1, -1)
    x = x.reshape(-1, 1)
    y = y.reshape(-1, 1)
    weights = weights.reshape(-1, 1)
    weights_y = weights * y
    freqst = freqs * x
    coswt = np.cos(freqst)
    sinwt = np.sin(freqst)
    Y = np.dot(weights.T, y)
    CC = np.dot(weights.T, coswt * coswt)
    SS = 1.0 - CC
    CS = np.dot(weights.T, coswt * sinwt)
    if floating_mean:
        C = np.dot(weights.T, coswt)
        S = np.dot(weights.T, sinwt)
        CC -= C * C
        SS -= S * S
        CS -= C * S
    tau = 0.5 * np.arctan2(2.0 * CS, CC - SS)
    freqst_tau = freqst - tau
    coswt_tau = np.cos(freqst_tau)
    sinwt_tau = np.sin(freqst_tau)
    YC = np.dot(weights_y.T, coswt_tau)
    YS = np.dot(weights_y.T, sinwt_tau)
    CC = np.dot(weights.T, coswt_tau * coswt_tau)
    SS = 1.0 - CC
    if floating_mean:
        C = np.dot(weights.T, coswt_tau)
        S = np.dot(weights.T, sinwt_tau)
        YC -= Y * C
        YS -= Y * S
        CC -= C * C
        SS -= S * S
    epsneg = np.finfo(y.dtype).eps / 2
    CC[CC < epsneg] = epsneg
    SS[SS < epsneg] = epsneg
    a = YC / CC
    b = YS / SS
    pgram = 2.0 * (a * YC + b * YS)
    pgram = np.squeeze(pgram)
    if normalize == "power":
        pgram *= float(x.shape[0]) / 4.0
    elif normalize == "normalize":
        YY = np.dot(weights_y.T, y)
        if floating_mean:
            YY -= Y * Y
        pgram *= 0.5 / np.squeeze(YY)
    else:
        a = np.squeeze(a)
        b = np.squeeze(b)
        tau = np.squeeze(tau)
        pgram = (a + 1j * b) * np.exp(1j * tau)
    return pgram


def periodogram(
    x, fs=1.0, window="boxcar", nfft=None, detrend="constant", return_onesided=True, scaling="density", axis=-1
):
    """Estimate power spectral density using a periodogram."""
    x = np.asarray(x)
    if x.size == 0:
        return (np.empty(x.shape), np.empty(x.shape))
    if window is None:
        window = "boxcar"
    if nfft is None:
        nperseg = _axis_len(x, axis)
    elif nfft == _axis_len(x, axis):
        nperseg = nfft
    elif nfft > x.shape[axis]:
        nperseg = x.shape[axis]
    elif nfft < x.shape[axis]:
        s = [slice(None)] * len(x.shape)
        s[axis] = slice(nfft)
        x = x[tuple(s)]
        nperseg = nfft
        nfft = None
    if hasattr(window, "size"):
        if window.size != nperseg:
            raise ValueError("the size of the window must be the same size of the input on the specified axis")
    return welch(
        x,
        fs=fs,
        window=window,
        nperseg=nperseg,
        noverlap=0,
        nfft=nfft,
        detrend=detrend,
        return_onesided=return_onesided,
        scaling=scaling,
        axis=axis,
    )


def welch(
    x,
    fs=1.0,
    window="hann_periodic",
    nperseg=None,
    noverlap=None,
    nfft=None,
    detrend="constant",
    return_onesided=True,
    scaling="density",
    axis=-1,
    average="mean",
):
    """Estimate power spectral density using Welch's method."""
    freqs, Pxx = csd(
        x,
        x,
        fs=fs,
        window=window,
        nperseg=nperseg,
        noverlap=noverlap,
        nfft=nfft,
        detrend=detrend,
        return_onesided=return_onesided,
        scaling=scaling,
        axis=axis,
        average=average,
    )
    return (freqs, Pxx.real)


def csd(
    x,
    y,
    fs=1.0,
    window="hann_periodic",
    nperseg=None,
    noverlap=None,
    nfft=None,
    detrend="constant",
    return_onesided=True,
    scaling="density",
    axis=-1,
    average="mean",
):
    """Estimate the cross power spectral density, Pxy, using Welch's method."""
    same_data, axis = (y is x, int(axis))
    x = np.asarray(x)
    if not same_data:
        y = np.asarray(y)
        x_outer, y_outer = (list(x.shape), list(y.shape))
        x_outer.pop(axis)
        y_outer.pop(axis)
        try:
            outer_shape = np.broadcast_shapes(x_outer, y_outer)
        except ValueError as e:
            raise ValueError("x and y cannot be broadcast together.") from e
        if x.size == 0 or y.size == 0:
            out_shape = outer_shape + (min([x.shape[axis], y.shape[axis]]),)
            empty_out = np.moveaxis(np.empty(out_shape), -1, axis)
            return (empty_out, empty_out)
        out_dtype = np.result_type(x, y, np.complex64)
    else:
        if x.size == 0:
            return (np.empty(x.shape), np.empty(x.shape))
        out_dtype = np.result_type(x, np.complex64)
    n = _axis_len(x, axis) if same_data else max(x.shape[axis], y.shape[axis])
    if isinstance(window, str) or isinstance(window, tuple):
        nperseg = int(nperseg) if nperseg is not None else 256
        if nperseg < 1:
            raise ValueError(f"Parameter nperseg={nperseg!r} is not a positive integer!")
        elif n < nperseg:
            warnings.warn(
                f"nperseg={nperseg!r} is greater than signal length max(len(x), "
                + f"len(y)) = {n}, using nperseg = {n}",
                stacklevel=3,
            )
            nperseg = n
        win = get_window(window, nperseg)
    else:
        win = np.asarray(window)
        if nperseg is None:
            nperseg = len(win)
    if nperseg != len(win):
        raise ValueError(f"nperseg={nperseg!r} does not equal len(win)={len(win)!r}")
    nfft = int(nfft) if nfft is not None else nperseg
    if nfft < nperseg:
        raise ValueError(f"nfft={nfft!r} must be greater than or equal to nperseg={nperseg!r}!")
    noverlap = int(noverlap) if noverlap is not None else nperseg // 2
    if noverlap >= nperseg:
        raise ValueError(f"noverlap={noverlap!r} must be less than nperseg={nperseg!r}!")
    if np.iscomplexobj(x) and return_onesided:
        return_onesided = False
    if x.shape[axis] < y.shape[axis]:
        z_shape = list(y.shape)
        z_shape[axis] = y.shape[axis] - x.shape[axis]
        x = np.concatenate((x, np.zeros(z_shape)), axis=axis)
    elif y.shape[axis] < x.shape[axis]:
        z_shape = list(x.shape)
        z_shape[axis] = x.shape[axis] - y.shape[axis]
        y = np.concatenate((y, np.zeros(z_shape)), axis=axis)
    fft_mode = "onesided" if return_onesided else "twosided"
    if scaling not in (scales := {"spectrum": "magnitude", "density": "psd"}):
        raise ValueError(f"Parameter scaling={scaling!r} not in {scales}!")
    SFT = ShortTimeFFT(
        win, nperseg - noverlap, fs, fft_mode=fft_mode, mfft=nfft, scale_to=scales[scaling], phase_shift=None
    )
    Pxy = SFT.spectrogram(
        y,
        x,
        detr=None if detrend is False else detrend,
        p0=0,
        p1=(n - noverlap) // SFT.hop,
        k_offset=nperseg // 2,
        axis=axis,
    )
    if return_onesided:
        f_axis = Pxy.ndim - 1 + axis if axis < 0 else axis
        Pxy = np.moveaxis(Pxy, f_axis, -1)
        Pxy[..., 1 : -1 if SFT.mfft % 2 == 0 else None] *= 2
        Pxy = np.moveaxis(Pxy, -1, f_axis)
    if Pxy.shape[-1] > 1:
        if average == "median":
            bias = _median_bias(Pxy.shape[-1])
            if np.iscomplexobj(Pxy):
                Pxy = np.median(np.real(Pxy), axis=-1) + np.median(np.imag(Pxy), axis=-1) * 1j
            else:
                Pxy = np.median(Pxy, axis=-1)
            Pxy /= bias
        elif average == "mean":
            Pxy = Pxy.mean(axis=-1)
        else:
            raise ValueError(f"Parameter average={average!r} must be 'median' or 'mean'!")
    else:
        Pxy = np.reshape(Pxy, Pxy.shape[:-1])
    Pxy = Pxy.astype(out_dtype)
    if same_data:
        Pxy = Pxy.real
    return (SFT.f, Pxy)


def spectrogram(
    x,
    fs=1.0,
    window=("tukey_periodic", 0.25),
    nperseg=None,
    noverlap=None,
    nfft=None,
    detrend="constant",
    return_onesided=True,
    scaling="density",
    axis=-1,
    mode="psd",
):
    """Compute a spectrogram with consecutive Fourier transforms (legacy function)."""
    modelist = ["psd", "complex", "magnitude", "angle", "phase"]
    if mode not in modelist:
        raise ValueError(f"unknown value for mode {mode}, must be one of {modelist}")
    window, nperseg = _triage_segments(window, nperseg, input_length=_axis_len(x, axis))
    if noverlap is None:
        noverlap = nperseg // 8
    if mode == "psd":
        freqs, time, Sxx = _spectral_helper(
            x, x, fs, window, nperseg, noverlap, nfft, detrend, return_onesided, scaling, axis, mode="psd"
        )
    else:
        freqs, time, Sxx = _spectral_helper(
            x, x, fs, window, nperseg, noverlap, nfft, detrend, return_onesided, scaling, axis, mode="stft"
        )
        if mode == "magnitude":
            Sxx = np.abs(Sxx)
        elif mode in ["angle", "phase"]:
            Sxx = np.angle(Sxx)
            if mode == "phase":
                if axis < 0:
                    axis -= 1
                elif isinstance(axis, bool):
                    raise TypeError("an integer is required for the axis")
                Sxx = _unwrap(Sxx, axis=axis)
    return (freqs, time, Sxx)


def check_COLA(window, nperseg, noverlap, tol=1e-10):
    """Check whether the Constant OverLap Add (COLA) constraint is met (legacy function)."""
    nperseg = int(nperseg)
    if nperseg < 1:
        raise ValueError("nperseg must be a positive integer")
    if noverlap >= nperseg:
        raise ValueError("noverlap must be less than nperseg.")
    noverlap = int(noverlap)
    if isinstance(window, str) or type(window) is tuple:
        win = get_window(window, nperseg)
    else:
        win = np.asarray(window)
        if len(win.shape) != 1:
            raise ValueError("window must be 1-D")
        if win.shape[0] != nperseg:
            raise ValueError("window must have length of nperseg")
    step = nperseg - noverlap
    binsums = sum((win[ii * step : (ii + 1) * step] for ii in range(nperseg // step)))
    if nperseg % step != 0:
        binsums[: nperseg % step] += win[-(nperseg % step) :]
    deviation = binsums - np.median(binsums)
    return np.max(np.abs(deviation)) < tol


def check_NOLA(window, nperseg, noverlap, tol=1e-10):
    """Check whether the Nonzero Overlap Add (NOLA) constraint is met."""
    nperseg = int(nperseg)
    if nperseg < 1:
        raise ValueError("nperseg must be a positive integer")
    if noverlap >= nperseg:
        raise ValueError("noverlap must be less than nperseg")
    if noverlap < 0:
        raise ValueError("noverlap must be a nonnegative integer")
    noverlap = int(noverlap)
    if isinstance(window, str) or type(window) is tuple:
        win = get_window(window, nperseg)
    else:
        win = np.asarray(window)
        if len(win.shape) != 1:
            raise ValueError("window must be 1-D")
        if win.shape[0] != nperseg:
            raise ValueError("window must have length of nperseg")
    step = nperseg - noverlap
    binsums = sum((win[ii * step : (ii + 1) * step] ** 2 for ii in range(nperseg // step)))
    if nperseg % step != 0:
        binsums[: nperseg % step] += win[-(nperseg % step) :] ** 2
    return np.min(binsums) > tol


def stft(
    x,
    fs=1.0,
    window="hann_periodic",
    nperseg=256,
    noverlap=None,
    nfft=None,
    detrend=False,
    return_onesided=True,
    boundary="zeros",
    padded=True,
    axis=-1,
    scaling="spectrum",
):
    """Compute the Short Time Fourier Transform (legacy function)."""
    if scaling == "psd":
        scaling = "density"
    elif scaling != "spectrum":
        raise ValueError(f"Parameter scaling={scaling!r} not in ['spectrum', 'psd']!")
    freqs, time, Zxx = _spectral_helper(
        x,
        x,
        fs,
        window,
        nperseg,
        noverlap,
        nfft,
        detrend,
        return_onesided,
        scaling=scaling,
        axis=axis,
        mode="stft",
        boundary=boundary,
        padded=padded,
    )
    return (freqs, time, Zxx)


def istft(
    Zxx,
    fs=1.0,
    window="hann_periodic",
    nperseg=None,
    noverlap=None,
    nfft=None,
    input_onesided=True,
    boundary=True,
    time_axis=-1,
    freq_axis=-2,
    scaling="spectrum",
):
    """Perform the inverse Short Time Fourier transform (legacy function)."""
    Zxx = np.asarray(Zxx) + 0j
    freq_axis = int(freq_axis)
    time_axis = int(time_axis)
    if Zxx.ndim < 2:
        raise ValueError("Input stft must be at least 2d!")
    if freq_axis == time_axis:
        raise ValueError("Must specify differing time and frequency axes!")
    nseg = _axis_len(Zxx, time_axis)
    _axis_len(Zxx, freq_axis)
    if input_onesided:
        n_default = 2 * (Zxx.shape[freq_axis] - 1)
    else:
        n_default = Zxx.shape[freq_axis]
    if nperseg is None:
        nperseg = n_default
    else:
        nperseg = int(nperseg)
        if nperseg < 1:
            raise ValueError("nperseg must be a positive integer")
    if nfft is None:
        if input_onesided and nperseg == n_default + 1:
            nfft = nperseg
        else:
            nfft = n_default
    elif nfft < nperseg:
        raise ValueError("nfft must be greater than or equal to nperseg.")
    else:
        nfft = int(nfft)
    if noverlap is None:
        noverlap = nperseg // 2
    else:
        noverlap = int(noverlap)
    if noverlap >= nperseg:
        raise ValueError("noverlap must be less than nperseg.")
    nstep = nperseg - noverlap
    if time_axis != Zxx.ndim - 1 or freq_axis != Zxx.ndim - 2:
        if freq_axis < 0:
            freq_axis = Zxx.ndim + freq_axis
        if time_axis < 0:
            time_axis = Zxx.ndim + time_axis
        zouter = list(range(Zxx.ndim))
        for ax in sorted([time_axis, freq_axis], reverse=True):
            zouter.pop(ax)
        Zxx = np.transpose(Zxx, zouter + [freq_axis, time_axis])
    if isinstance(window, str) or type(window) is tuple:
        win = get_window(window, nperseg)
    else:
        win = np.asarray(window)
        if len(win.shape) != 1:
            raise ValueError("window must be 1-D")
        if win.shape[0] != nperseg:
            raise ValueError(f"window must have length of {nperseg}")
    ifunc = sp_fft.irfft if input_onesided else sp_fft.ifft
    xsubs = ifunc(Zxx, axis=-2, n=nfft)[..., :nperseg, :]
    outputlength = nperseg + (nseg - 1) * nstep
    x = np.zeros(list(Zxx.shape[:-2]) + [outputlength], dtype=xsubs.dtype)
    norm = np.zeros(outputlength, dtype=xsubs.dtype)
    if np.result_type(win, xsubs) != xsubs.dtype:
        win = win.astype(xsubs.dtype)
    if scaling == "spectrum":
        xsubs *= win.sum()
    elif scaling == "psd":
        xsubs *= np.sqrt(fs * sum(win**2))
    else:
        raise ValueError(f"Parameter scaling={scaling!r} not in ['spectrum', 'psd']!")
    for ii in range(nseg):
        x[..., ii * nstep : ii * nstep + nperseg] += xsubs[..., ii] * win
        norm[..., ii * nstep : ii * nstep + nperseg] += win**2
    if boundary:
        x = x[..., nperseg // 2 : -(nperseg // 2)]
        norm = norm[..., nperseg // 2 : -(nperseg // 2)]
    if np.sum(norm.real > 1e-10) != len(norm):
        warnings.warn(
            "NOLA condition failed, STFT may not be invertible."
            + (" Possibly due to missing boundary" if not boundary else ""),
            stacklevel=2,
        )
    x /= np.where(norm.real > 1e-10, norm, 1.0)
    if input_onesided:
        x = x.real
    if x.ndim > 1:
        if time_axis != Zxx.ndim - 1:
            if freq_axis < time_axis:
                time_axis -= 1
            x = np.moveaxis(x, -1, time_axis)
    time = np.arange(x.shape[0]) / float(fs)
    return (time, x)


def coherence(
    x, y, fs=1.0, window="hann_periodic", nperseg=None, noverlap=None, nfft=None, detrend="constant", axis=-1
):
    """Estimate the magnitude squared coherence estimate, Cxy, of discrete-time signals X and Y using Welch's method."""
    freqs, Pxx = welch(
        x, fs=fs, window=window, nperseg=nperseg, noverlap=noverlap, nfft=nfft, detrend=detrend, axis=axis
    )
    _, Pyy = welch(
        y, fs=fs, window=window, nperseg=nperseg, noverlap=noverlap, nfft=nfft, detrend=detrend, axis=axis
    )
    _, Pxy = csd(
        x, y, fs=fs, window=window, nperseg=nperseg, noverlap=noverlap, nfft=nfft, detrend=detrend, axis=axis
    )
    Cxy = np.abs(Pxy) ** 2 / Pxx / Pyy
    return (freqs, Cxy)


def _spectral_helper(
    x,
    y,
    fs=1.0,
    window="hann",
    nperseg=None,
    noverlap=None,
    nfft=None,
    detrend="constant",
    return_onesided=True,
    scaling="density",
    axis=-1,
    mode="psd",
    boundary=None,
    padded=False,
):
    if mode not in ["psd", "stft"]:
        raise ValueError(f"Unknown value for mode {mode}, must be one of: {{'psd', 'stft'}}")
    boundary_funcs = {"even": even_ext, "odd": odd_ext, "constant": const_ext, "zeros": zero_ext, None: None}
    if boundary not in boundary_funcs:
        raise ValueError(f"Unknown boundary option '{boundary}', must be one of: {list(boundary_funcs.keys())}")
    same_data = y is x
    if not same_data and mode != "psd":
        raise ValueError("x and y must be equal if mode is 'stft'")
    axis = int(axis)
    x = np.asarray(x)
    if not same_data:
        y = np.asarray(y)
        outdtype = np.result_type(x, y, np.complex64)
    else:
        outdtype = np.result_type(x, np.complex64)
    if not same_data:
        xouter = list(x.shape)
        youter = list(y.shape)
        xouter.pop(axis)
        youter.pop(axis)
        try:
            outershape = np.broadcast_shapes(xouter, youter)
        except ValueError as e:
            raise ValueError("x and y cannot be broadcast together.") from e
    if same_data:
        if x.size == 0:
            return (np.empty(x.shape), np.empty(x.shape), np.empty(x.shape))
    elif x.size == 0 or y.size == 0:
        outshape = outershape + (min([x.shape[axis], y.shape[axis]]),)
        emptyout = np.moveaxis(np.empty(outshape), -1, axis)
        return (emptyout, emptyout, emptyout)
    if x.ndim > 1:
        if axis != -1:
            x = np.moveaxis(x, axis, -1)
            if not same_data and y.ndim > 1:
                y = np.moveaxis(y, axis, -1)
    if not same_data:
        if x.shape[-1] != y.shape[-1]:
            if x.shape[-1] < y.shape[-1]:
                pad_shape = list(x.shape)
                pad_shape[-1] = y.shape[-1] - x.shape[-1]
                x = np.concatenate((x, np.zeros(pad_shape)), -1)
            else:
                pad_shape = list(y.shape)
                pad_shape[-1] = x.shape[-1] - y.shape[-1]
                y = np.concatenate((y, np.zeros(pad_shape)), -1)
    if nperseg is not None:
        nperseg = int(nperseg)
        if nperseg < 1:
            raise ValueError("nperseg must be a positive integer")
    win, nperseg = _triage_segments(window, nperseg, input_length=x.shape[-1])
    if nfft is None:
        nfft = nperseg
    elif nfft < nperseg:
        raise ValueError("nfft must be greater than or equal to nperseg.")
    else:
        nfft = int(nfft)
    if noverlap is None:
        noverlap = nperseg // 2
    else:
        noverlap = int(noverlap)
    if noverlap >= nperseg:
        raise ValueError("noverlap must be less than nperseg.")
    nstep = nperseg - noverlap
    if boundary is not None:
        ext_func = boundary_funcs[boundary]
        x = ext_func(x, nperseg // 2, axis=-1)
        if not same_data:
            y = ext_func(y, nperseg // 2, axis=-1)
    if padded:
        nadd = -(x.shape[-1] - nperseg) % nstep % nperseg
        zeros_shape = list(x.shape[:-1]) + [nadd]
        x = np.concatenate((x, np.zeros(zeros_shape)), axis=-1)
        if not same_data:
            zeros_shape = list(y.shape[:-1]) + [nadd]
            y = np.concatenate((y, np.zeros(zeros_shape)), axis=-1)
    if not detrend:

        def detrend_func(d):
            return d
    elif not hasattr(detrend, "__call__"):

        def detrend_func(d):
            return _signaltools.detrend(d, type=detrend, axis=-1)
    elif axis != -1:

        def detrend_func(d):
            d = np.moveaxis(d, -1, axis)
            d = detrend(d)
            return np.moveaxis(d, axis, -1)
    else:
        detrend_func = detrend
    if np.result_type(win, np.complex64) != outdtype:
        win = win.astype(outdtype)
    if scaling == "density":
        scale = 1.0 / (fs * (win * win).sum())
    elif scaling == "spectrum":
        scale = 1.0 / win.sum() ** 2
    else:
        raise ValueError(f"Unknown scaling: {scaling!r}")
    if mode == "stft":
        scale = np.sqrt(scale)
    if return_onesided:
        if np.iscomplexobj(x):
            sides = "twosided"
            warnings.warn("Input data is complex, switching to return_onesided=False", stacklevel=3)
        else:
            sides = "onesided"
            if not same_data:
                if np.iscomplexobj(y):
                    sides = "twosided"
                    warnings.warn("Input data is complex, switching to return_onesided=False", stacklevel=3)
    else:
        sides = "twosided"
    if sides == "twosided":
        freqs = sp_fft.fftfreq(nfft, 1 / fs)
    elif sides == "onesided":
        freqs = sp_fft.rfftfreq(nfft, 1 / fs)
    result = _fft_helper(x, win, detrend_func, nperseg, noverlap, nfft, sides)
    if not same_data:
        result_y = _fft_helper(y, win, detrend_func, nperseg, noverlap, nfft, sides)
        result = np.conjugate(result) * result_y
    elif mode == "psd":
        result = np.conjugate(result) * result
    result *= scale
    if sides == "onesided" and mode == "psd":
        if nfft % 2:
            result[..., 1:] *= 2
        else:
            result[..., 1:-1] *= 2
    time = np.arange(nperseg / 2, x.shape[-1] - nperseg / 2 + 1, nperseg - noverlap) / float(fs)
    if boundary is not None:
        time -= nperseg / 2 / fs
    result = result.astype(outdtype)
    if same_data and mode != "stft":
        result = result.real
    if axis < 0:
        axis -= 1
    result = np.moveaxis(result, -1, axis)
    return (freqs, time, result)


def _fft_helper(x, win, detrend_func, nperseg, noverlap, nfft, sides):
    if nperseg == 1 and noverlap == 0:
        result = x[..., np.newaxis]
    else:
        step = nperseg - noverlap
        result = np.stack([x[..., i : i + nperseg] for i in range(0, x.shape[-1] - nperseg + 1, step)], axis=-2)
    result = detrend_func(result)
    result = win * result
    if sides == "twosided":
        func = _fft
    else:
        result = result.real
        func = sp_fft.rfft
    result = func(result, n=nfft)
    return result


def _triage_segments(window, nperseg, input_length):
    if isinstance(window, str) or isinstance(window, tuple):
        if nperseg is None:
            nperseg = 256
        if nperseg > input_length:
            warnings.warn(
                f"nperseg = {nperseg:d} is greater than input length  = {input_length:d}, using nperseg = {input_length:d}",
                stacklevel=3,
            )
            nperseg = input_length
        win = get_window(window, nperseg)
    else:
        win = np.asarray(window)
        if len(win.shape) != 1:
            raise ValueError("window must be 1-D")
        if input_length < win.shape[-1]:
            raise ValueError("window is longer than input signal")
        if nperseg is None:
            nperseg = win.shape[0]
        elif nperseg is not None:
            if nperseg != win.shape[0]:
                raise ValueError("value specified for nperseg is different from length of window")
    return (win, nperseg)


def _median_bias(n):
    ii_2 = 2 * np.arange(1.0, (n - 1) // 2 + 1)
    return 1 + np.sum(1.0 / (ii_2 + 1) - 1.0 / ii_2)
