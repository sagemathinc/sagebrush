import numpy as np

# np.real_if_close: the real part when every imaginary part is below tol machine epsilons of the array's dtype (an
# absolute tol when tol <= 1), the array itself otherwise and for real input; complex64 by its own epsilon; the
# eigenvalues of a real matrix with real eigenvalues


def show(*a, **k):
    try:
        r = np.real_if_close(*a, **k)
        print(repr(r), r.dtype)
    except Exception as e:
        print(type(e).__name__, e)


show(np.array([1 + 1e-15j, 2 + 0j]))
show(np.array([1 + 1e-13j, 2 + 0j]))
show(np.array([1 + 1e-13j, 2 + 0j]), tol=1000)
show(np.array([1 + 1e-3j, 2]), tol=1e-2)
show(np.array([1 + 1e-3j, 2]), tol=1)
show(np.array([1 + 1e-6j, 2], dtype=np.complex64))
show(np.array([1 + 0.25j, 2], dtype=np.complex64))
show(np.array([1.5, 2.5]))
show(np.array([1, 2]))
show([1 + 0j, 2 - 0j])
show(3 + 1e-17j)
show(np.array([], dtype=complex))
show(np.array([[1 + 0j, 2], [3, 4 + 1e-20j]]))
show(np.array([np.nan + 0j, 1]))
show(np.array([1 + np.nan * 1j]))
show(np.array([1 - 1e-15j]))
w = np.linalg.eigvals(np.array([[2.0, 1.0], [1.0, 3.0]]))
print(np.real_if_close(w + 0j).dtype)
