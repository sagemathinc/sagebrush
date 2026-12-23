# SciPy 1.18.1 FFT tutorial and scipy.fft docstring examples (see NOTICE.md).
# Print expression results as in an interactive session. Plotting calls draw
# figures and have no deterministic artist repr.
import sys
sys.tracebacklimit = 0

import numpy as np
from scipy.linalg import dft
from scipy.fft import fft
np.set_printoptions(precision=2, suppress=True)
print(repr(dft(4)))
print(repr(fft(np.eye(4))))
from scipy.fft import fft, irfft, rfft
x = np.array([4, 1, 0, 1])
X = rfft(x)
y0, y1 = irfft(X, n=4), irfft(X, n=5)
print(repr(np.allclose(y0, x)))
print(repr(len(y1) == len(x)))
print(repr(np.allclose(rfft(y1), rfft(x))))
from scipy.fft import ifftn
import matplotlib.pyplot as plt
import matplotlib.cm as cm
N = 30
f, ((ax1, ax2, ax3), (ax4, ax5, ax6)) = plt.subplots(2, 3, sharex='col', sharey='row')
xf = np.zeros((N,N))
xf[0, 5] = 1
xf[0, N-5] = 1
Z = ifftn(xf)
ax1.imshow(xf, cmap=cm.Reds)
ax4.imshow(np.real(Z), cmap=cm.gray)
xf = np.zeros((N, N))
xf[5, 0] = 1
xf[N-5, 0] = 1
Z = ifftn(xf)
ax2.imshow(xf, cmap=cm.Reds)
ax5.imshow(np.real(Z), cmap=cm.gray)
xf = np.zeros((N, N))
xf[5, 10] = 1
xf[N-5, N-10] = 1
Z = ifftn(xf)
ax3.imshow(xf, cmap=cm.Reds)
ax6.imshow(np.real(Z), cmap=cm.gray)
plt.show()
from scipy.fft import dct, idct
x = np.array([1.0, 2.0, 1.0, -1.0, 1.5])
print(repr(dct(dct(x, type=2, norm='ortho'), type=3, norm='ortho')))
print(repr(dct(dct(x, type=2), type=3)))
print(repr(idct(dct(x, type=2), type=2)))
print(repr(dct(dct(x, type=1, norm='ortho'), type=1, norm='ortho')))
print(repr(dct(dct(x, type=1), type=1)))
print(repr(idct(dct(x, type=1), type=1)))
print(repr(dct(dct(x, type=4, norm='ortho'), type=4, norm='ortho')))
print(repr(dct(dct(x, type=4), type=4)))
print(repr(idct(dct(x, type=4), type=4)))
from scipy.fft import dct, idct
N = 100
t = np.linspace(0,20,N, endpoint=False)
x = np.exp(-t/3)*np.cos(2*t)
y = dct(x, norm='ortho')
window = np.zeros(N)
window[:20] = 1
yr = idct(y*window, norm='ortho')
print(repr(sum(abs(x-yr)**2) / sum(abs(x)**2)))
plt.plot(t, x, '-bx')
plt.plot(t, yr, 'ro')
window = np.zeros(N)
window[:15] = 1
yr = idct(y*window, norm='ortho')
print(repr(sum(abs(x-yr)**2) / sum(abs(x)**2)))
plt.plot(t, yr, 'g+')
plt.legend(['x', '$x_{20}$', '$x_{15}$'])
plt.grid()
plt.show()
from scipy.fft import dst, idst
x = np.array([1.0, 2.0, 1.0, -1.0, 1.5])
print(repr(dst(dst(x, type=2, norm='ortho'), type=3, norm='ortho')))
print(repr(dst(dst(x, type=2), type=3)))
print(repr(idst(dst(x, type=2), type=2)))
print(repr(dst(dst(x, type=1, norm='ortho'), type=1, norm='ortho')))
print(repr(dst(dst(x, type=1), type=1)))
print(repr(idst(dst(x, type=1), type=1)))
print(repr(dst(dst(x, type=4, norm='ortho'), type=4, norm='ortho')))
print(repr(dst(dst(x, type=4), type=4)))
print(repr(idst(dst(x, type=4), type=4)))

np.set_printoptions(precision=8, suppress=False)

# Function examples, using a fixed seed for the plots and round trips.

# fft
import scipy.fft
print(repr(scipy.fft.fft(np.exp(2j * np.pi * np.arange(8) / 8))))
from scipy.fft import fft, fftfreq, fftshift
t = np.arange(256)
sp = fftshift(fft(np.sin(t)))
freq = fftshift(fftfreq(t.shape[-1]))
plt.plot(freq, sp.real, freq, sp.imag)
plt.show()

# ifft
print(repr(scipy.fft.ifft([0, 4, 0, 0])))
rng = np.random.default_rng(42)
t = np.arange(400)
n = np.zeros((400,), dtype=complex)
n[40:60] = np.exp(1j*rng.uniform(0, 2*np.pi, (20,)))
s = scipy.fft.ifft(n)
plt.plot(t, s.real, 'b-', t, s.imag, 'r--')
plt.legend(('real', 'imaginary'))
plt.show()

# fft2
x = np.mgrid[:5, :5][0]
print(repr(scipy.fft.fft2(x)))

# ifft2
x = 4 * np.eye(4)
print(repr(scipy.fft.ifft2(x)))

# fftn
x = np.mgrid[:3, :3, :3][0]
print(repr(scipy.fft.fftn(x, axes=(1, 2))))
print(repr(scipy.fft.fftn(x, (2, 2), axes=(0, 1))))
rng = np.random.default_rng(42)
[X, Y] = np.meshgrid(2 * np.pi * np.arange(200) / 12,
                     2 * np.pi * np.arange(200) / 34)
S = np.sin(X) + np.cos(Y) + rng.uniform(0, 1, X.shape)
FS = scipy.fft.fftn(S)
plt.imshow(np.log(np.abs(scipy.fft.fftshift(FS))**2))
plt.show()

# ifftn
x = np.eye(4)
print(repr(scipy.fft.ifftn(scipy.fft.fftn(x, axes=(0,)), axes=(1,))))
rng = np.random.default_rng(42)
n = np.zeros((200,200), dtype=complex)
n[60:80, 20:40] = np.exp(1j*rng.uniform(0, 2*np.pi, (20, 20)))
im = scipy.fft.ifftn(n).real
plt.imshow(im)
plt.show()

# rfft
print(repr(scipy.fft.fft([0, 1, 0, 0])))
print(repr(scipy.fft.rfft([0, 1, 0, 0])))

# irfft
print(repr(scipy.fft.ifft([1, -1j, -1, 1j])))
print(repr(scipy.fft.irfft([1, -1j, -1])))

# rfft2
x = np.broadcast_to([1, 0, -1, 0], (4, 4))
print(repr(scipy.fft.rfft2(x)))


# rfftn
x = np.ones((2, 2, 2))
print(repr(scipy.fft.rfftn(x)))
print(repr(scipy.fft.rfftn(x, axes=(2, 0))))

# irfftn
x = np.zeros((3, 2, 2))
x[0, 0, 0] = 3 * 2 * 2
print(repr(scipy.fft.irfftn(x)))

# hfft
from scipy.fft import fft, hfft
a = 2 * np.pi * np.arange(10) / 10
signal = np.cos(a) + 3j * np.sin(3 * a)
print(repr(fft(signal).round(10)))
print(repr(hfft(signal[:6]).round(10)))
print(repr(hfft(signal, 10)))

# ihfft
from scipy.fft import ifft, ihfft
spectrum = np.array([ 15, -4, 0, -1, 0, -4])
print(repr(ifft(spectrum)))
print(repr(ihfft(spectrum)))

# dct
from scipy.fft import fft, dct
print(repr(fft(np.array([4., 3., 5., 10., 5., 3.])).real))
print(repr(dct(np.array([4., 3., 5., 10.]), 1)))

# idct
from scipy.fft import ifft, idct
print(repr(ifft(np.array([ 30.,  -8.,   6.,  -2.,   6.,  -8.])).real))
print(repr(idct(np.array([ 30.,  -8.,   6.,  -2.]), 1)))

# dst
from scipy.fft import dst
x = np.array([1, -1, 1, -1])
print(repr(dst(x, type=2)))

# idst
from scipy.fft import idst
N = 15
X = np.array([0, N])  # the last `N-2` bin zero-valued bins are not needed
_, ax = plt.subplots()
ax.set(title=f"Inverse of one component DST ({N} samples)",
       xlim=(0, N), xlabel="k", ylabel="x[k]")
for t_ in range(1, 5):
    x = idst(X, type=t_, n=N)  # parameter `n` pads `X` to length `N`.
    ax.plot(x, '.-', alpha=0.5, label=f"Type {t_}")
ax.grid(True)
ax.legend()
plt.show()

# dctn
from scipy.fft import dctn, idctn
rng = np.random.default_rng(42)
y = rng.standard_normal((16, 16))
print(repr(np.allclose(y, idctn(dctn(y)))))

# idctn
from scipy.fft import dctn, idctn
rng = np.random.default_rng(42)
y = rng.standard_normal((16, 16))
print(repr(np.allclose(y, idctn(dctn(y)))))

# dstn
from scipy.fft import dstn, idstn
rng = np.random.default_rng(42)
y = rng.standard_normal((16, 16))
print(repr(np.allclose(y, idstn(dstn(y)))))

# idstn
from scipy.fft import dstn, idstn
rng = np.random.default_rng(42)
y = rng.standard_normal((16, 16))
print(repr(np.allclose(y, idstn(dstn(y)))))

# fftfreq
signal = np.array([-2, 8, 6, 4, 1, 0, 3, 5], dtype=float)
fourier = scipy.fft.fft(signal)
n = signal.size
timestep = 0.1
freq = scipy.fft.fftfreq(n, d=timestep)
print(repr(freq))

# rfftfreq
signal = np.array([-2, 8, 6, 4, 1, 0, 3, 5, -3, 4], dtype=float)
fourier = scipy.fft.rfft(signal)
n = signal.size
sample_rate = 100
freq = scipy.fft.fftfreq(n, d=1./sample_rate)
print(repr(freq))
freq = scipy.fft.rfftfreq(n, d=1./sample_rate)
print(repr(freq))

# fftshift
freqs = np.fft.fftfreq(10, 0.1)
print(repr(freqs))
print(repr(np.fft.fftshift(freqs)))
freqs = np.fft.fftfreq(9, d=1./9).reshape(3, 3)
print(repr(freqs))
print(repr(np.fft.fftshift(freqs, axes=(1,))))

# ifftshift
freqs = np.fft.fftfreq(9, d=1./9).reshape(3, 3)
print(repr(freqs))
print(repr(np.fft.ifftshift(np.fft.fftshift(freqs))))

# next_fast_len
from scipy import fft
rng = np.random.default_rng(42)
min_len = 93059  # prime length is worst case for speed
a = rng.standard_normal(min_len)
b = fft.fft(a)
print(repr(fft.next_fast_len(min_len, real=True)))
b = fft.fft(a, 93312)
b = fft.fft(a, 131072)

# prev_fast_len
from scipy import fft
rng = np.random.default_rng(42)
max_len = 93059  # prime length is worst case for speed
a = rng.standard_normal(max_len)
b = fft.fft(a)
print(repr(fft.prev_fast_len(max_len, real=True)))
c = fft.fft(a[:92160]) # discard last 899 samples

# The three plots included by the tutorial.

# fft_ParametricClosedCurve
from matplotlib.collections import LineCollection
from scipy.fft import fft, fftshift

z_pts = [  0.1-27.8j,  12.5-48.9j,  40.3-60.8j,  69.0-36.8j,  77.1- 8.1j,  77.5+24.1j,
          62.2+54.2j,  37.8+67.4j,  41.7+56.2j,  53.1+29.6j,  55.3- 3.1j,  49.4-39.3j,
          24.2-47.3j,   7.8-23.3j,   9.7+ 8.8j,   5.6+40.9j,  -5.2+40.5j,  -9.5+ 8.5j,
          -7.7-23.5j, -24.4-47.7j, -49.6-39.2j, -55.6- 2.8j, -53.4+29.8j, -41.4+56.3j,
         -37.8+67.6j, -62.3+54.7j, -77.4+24.2j, -77.3- 7.9j, -69.1-36.4j, -40.2-60.9j,
         -12.4-48.9j]
z_pts = np.asarray(z_pts)  # the samples
cc = fftshift(fft(z_pts, norm='forward'))  # calculate Fourier coefficients

# Use Fourier series to calculate curve points:
N, k0 = len(z_pts), -(len(cc) // 2)  # number of samples, first Fourier series index
t = np.linspace(0, 1, N * 8, endpoint=False)
z = sum(c_k * np.exp(2j * np.pi * k * t) for k, c_k in enumerate(cc, start=k0))

fg0, ax0 = plt.subplots(1, 1, tight_layout=True)
ax0.set(title=f"Parametric Closed Curve $z(t)$ created from {N} Samples",
        xlabel=r"Re$\{z(t)\}$", ylabel=r"Im$\{z(t)\}$")

ax0.scatter(z_pts.real, z_pts.imag, c=np.arange(N) / N, s=8, cmap='twilight')

lpts = np.stack((z.real, z.imag), axis=1)  # extract 2d points
ln0 = ax0.add_collection(LineCollection(np.stack((lpts[:-1], lpts[1:]), axis=1),
                                        array=t[:-1], cmap='twilight'))
cb0 = fg0.colorbar(ln0, label="Parameter $t$")
plt.show()

# fft_compare_DFT_fft_rfft
from scipy.fft import fft, fftfreq, irfft, rfft, rfftfreq

# Create signals:
x0 = np.array([4, 1, 0, 1])
x1 = irfft(rfft(x0), n=5)  # Here: rfft(x1) == rfft(x0)
tau = 1  # signal duration in seconds

ll = np.arange(-3, 6)  # indices of DFT coefficients
_, ax01 = plt.subplots(3, 2, sharex='col', tight_layout=True, figsize=(6., 4.))
for x, axx in zip((x1, x0), ax01.T):
    N = len(x)  # number of samples
    T, delta_f = tau / N, 1 / tau  # sampling interval and frequency resolution
    kk = np.arange(0, N)  # sample indices of DFT

    X_DFT = np.array([sum(x * np.exp(-2j * np.pi * l_ * kk / N)) for l_ in ll])
    f_DFT = ll * delta_f  # frequencies of DFT

    XX = fft(x), fft(x), rfft(x)  # DFT values and FFT values coincide
    ff = np.arange(N) * delta_f, fftfreq(N, T), rfftfreq(N, T)

    t_strs = ["DFT", "fft / fftfreq", "rfft / rfftfreq"]  # do the plotting:
    for p, (ax, f, X, ts) in enumerate(zip(axx, ff, XX, t_strs)):
        lns = axx[p].stem(f_DFT, abs(X_DFT), linefmt='k-', markerfmt="k.", basefmt=' ')
        [ln_.set_alpha(0.1) for ln_ in lns]  # set transparency
        axx[p].stem(f, abs(X), linefmt=f'C{p}-', markerfmt=f'C{p}.', basefmt=' ')
        ax.set(title=f"{ts} for len(x) = {N}", yticks=[], ylim=(0, 6.5))
    axx[-1].set(xticks=f_DFT, xlim=(f_DFT[0]-0.5, f_DFT[-1]+0.5))
    axx[-1].set_xlabel(rf"Frequency $f$ in hertz ($\Delta f ={delta_f:g}\,$Hz)")
plt.show()

# fft_remove_trend

from scipy.fft import rfft, rfftfreq
from scipy.signal import detrend

rng = np.random.default_rng(42)

N, tau = 1000, 0.1 # number of samples and signal duration in seconds
T = tau / N  # sampling interval
t = np.arange(N) * T  # sample times

# Create signal:
x_sines = sum(np.sin(2 * np.pi * f_ * t) for f_ in [200, 300, 400])
x_drift = 1e3 * (1 - np.cos(2*t))  # almost linear drift
x_noise = rng.normal(scale=np.sqrt(5), size=t.shape)  # Gaussian noise
x = x_drift + x_sines + x_noise  # the signal
x_d = detrend(x, type='linear')  # signal with linear trend removed

f = rfftfreq(N, T)  # frequency values
aX, aX_d = abs(rfft(x) / N), abs(rfft(x_d) / N)  # Magnitude spectrum

fig = plt.figure(figsize=(6., 5.))
ax0, ax1, ax2 = [fig.add_axes((0.11, bottom, .85, .2)) for bottom in [.7, .33, .1]]
for c_, (x_, n_) in enumerate(zip((x, x_d), ("$x(t)$", "$x_d(t)$"))):
    ax0.plot(t, x_, f'C{c_}-', alpha=0.5, label=n_)
ax0.set(title="Signal $x(t)$ and detrended signal $x_d(t)$", ylabel="Amplitude",
        xlabel=rf"Time $t$ in seconds ($T={1e3*T:g}\,$ms, {N} samples)", xlim=(0, tau))
for c_, (ax_, aX_, n_) in enumerate(zip((ax1, ax2), (aX, aX_d), ("X", "X_d"))):
    ax_.plot(f, aX_, f'C{c_}-', alpha=0.5, label=f"$|{n_}(f)|$")
    ax_.set(xlim=(0, 500), ylim=(0, 1.3), ylabel="Magnitude")
ax1.set(title="Magnitude Spectrum", xticklabels=[])
ax2.set_xlabel(rf"Frequency $f$ in hertz ($Δf={f[1]:g}\,$Hz, $f_S={1e-3/T:g}\,$kHz)")
for ax_ in (ax0, ax1, ax2):
    ax_.grid(True)
    ax_.legend()

plt.show()
