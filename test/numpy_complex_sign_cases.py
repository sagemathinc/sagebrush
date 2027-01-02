# np.sign of complex numbers: z / |z|, 0 for 0. The expected output, numpy_complex_sign_cases.out, is NumPy 2.5.1's for
# this file (|z| past the dtype's largest number is in python-deviations.test.ts).
import random
import warnings
import numpy as np

warnings.simplefilter("error")
inf, nan = float("inf"), float("nan")


def show(label, f):
    try:
        x = f()
        print(label, type(x).__name__, x.dtype, x.shape, [(z.real.hex(), z.imag.hex()) for z in np.ravel(x).tolist()])
    except Exception as e:
        print(label, type(e).__name__, e)


parts = [0.0, -0.0, 2.0, -0.75, inf, -inf, nan, 1e-310, 3e-45, -5e-324, 1e30]
random.seed(1231)
for t in np.complex128, np.complex64:
    name = t.__name__
    for p in parts:
        for q in parts:
            show("%s %r %r" % (name, p, q), lambda: np.sign(np.array([complex(p, q)], t)))
    z = np.array([complex(random.uniform(-9, 9), random.gauss(0, 1) * 10 ** random.randint(-12, 12)) for _ in range(240)], t)
    show(name + " random", lambda: np.sign(z))
    show(name + " reversed", lambda: np.sign(z[:12:-7]))
    show(name + " columns", lambda: np.sign(z[:24].reshape(4, 6).T))
    show(name + " scalar", lambda: np.sign(z[5]))
    show(name + " 0-d", lambda: np.sign(np.array(z[6])))
    show(name + " empty", lambda: np.sign(z[:0]))
    show(name + " out", lambda: np.sign(z[:3], out=np.zeros(3, np.complex128)))
    show(name + " where", lambda: np.sign(z[:3], out=np.ones(3, t), where=[True, False, True]))
    show(name + " dtype", lambda: np.sign(z[:3], dtype=np.complex64, casting="same_kind"))
    show(name + " into float", lambda: np.sign(z[:3], out=np.zeros(3)))
show("Python complex", lambda: np.sign(-5 + 12j))
show("list", lambda: np.sign([8 - 15j, 0, -2]))
show("int32 as complex", lambda: np.sign(np.array([3, 0, -4], np.int32), dtype=complex))
show("signature", lambda: np.sign([20 + 21j], signature="D->D"))
