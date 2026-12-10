# svd, pinv and matrix_rank with hermitian=True refuse a non-square matrix (or stack of them) with NumPy's
# squareness LinAlgError, as eigh does, before anything else is looked at: a NaN, an empty matrix, the dtype (#3778)
import numpy as np

calls = [
    ("svd", lambda a: np.linalg.svd(a, hermitian=True)),
    ("svd compute_uv=False", lambda a: np.linalg.svd(a, compute_uv=False, hermitian=True)),
    ("svd full_matrices=False", lambda a: np.linalg.svd(a, full_matrices=False, hermitian=True)),
    ("pinv", lambda a: np.linalg.pinv(a, hermitian=True)),
    ("matrix_rank", lambda a: np.linalg.matrix_rank(a, hermitian=True)),
]
inputs = [
    ("2x3 with NaN", [[1, np.nan, 2], [np.nan, 1, 3]]),
    ("2x3 finite", [[1., 2, 3], [4, 5, 6]]),
    ("3x2 with inf", [[1., np.inf], [2, 3], [4, 5]]),
    ("2x3 int64", np.arange(6).reshape(2, 3)),
    ("2x3 float32", np.ones((2, 3), dtype=np.float32)),
    ("2x3 bool", np.ones((2, 3), dtype=bool)),
    ("2x3 complex", np.ones((2, 3), dtype=complex)),
    ("0x2", np.zeros((0, 2))),
    ("2x0", np.zeros((2, 0))),
    ("stack 3x2x3", np.zeros((3, 2, 3))),
    ("empty stack 0x2x3", np.zeros((0, 2, 3))),
    ("stack 2x3x2", np.ones((2, 3, 2))),
    ("1-d", [1., 2.]),
    ("0-d", 3.0),
]
for name, f in calls:
    for label, a in inputs:
        try:
            r = f(a)
            r = r[1] if isinstance(r, tuple) else r
            r = np.asarray(r)
            print(name, label, "->", r.dtype, r.shape)
        except Exception as e:
            print(name, label, "->", type(e).__name__, e)

# square input still works (a symmetric matrix: the same singular values, pseudoinverse and rank as without hermitian)
S = np.array([[2., 1, 0], [1, 2, 1], [0, 1, 2]])
print(np.round(np.linalg.svd(S, compute_uv=False, hermitian=True), 12))
print(np.round(np.linalg.svd(S, hermitian=True)[1], 12))
print(np.round(np.linalg.pinv(S, hermitian=True), 12))
print(np.linalg.matrix_rank(S, hermitian=True), np.linalg.matrix_rank(np.ones((3, 3)), hermitian=True))
print(np.linalg.matrix_rank(np.stack([S, np.ones((3, 3))]), hermitian=True))
print(np.round(np.linalg.pinv(np.zeros((2, 0)), hermitian=True), 12).shape)
# hermitian=False keeps the general SVD of a non-square matrix
print(np.round(np.linalg.svd([[1., 2, 3], [4, 5, 6]], compute_uv=False), 12))
print(np.linalg.matrix_rank([[1., 2, 3], [4, 5, 6]]))

# pinv conjugates its input before the SVD, hermitian or not, as NumPy's: a string array, or an object array of
# strings, is refused with conjugate's TypeError, before the squareness check (an empty one returns first)
for h in (True, False):
    for label, a in [("str 1x2", np.array([["1", "2"]])), ("str 2x2", np.array([["1", "2"], ["3", "4"]])),
                     ("object str 1x2", np.array([["1", "2"]], dtype=object)),
                     ("object str 2x2", np.array([["1", "2"], ["3", "4"]], dtype=object)),
                     ("str 0x2", np.zeros((0, 2), dtype=str))]:
        try:
            r = np.linalg.pinv(a, hermitian=h)
            print("pinv", h, label, "->", r.dtype, r.shape)
        except Exception as e:
            print("pinv", h, label, "->", type(e).__name__, e)
# svd and matrix_rank (eigh's path) check squareness first, a string array too
for f in (lambda a: np.linalg.svd(a, hermitian=True), lambda a: np.linalg.matrix_rank(a, hermitian=True)):
    for a in (np.array([["1", "2"]]), np.array([["1", "2"]], dtype=object)):
        try:
            f(a)
        except Exception as e:
            print(type(e).__name__, e)
