import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// np.r_ and np.c_, as NumPy's index tricks: the expected lines of the first test are what NumPy 2.5.1 (CPython
// 3.14.10) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("np.r_ and np.c_ as NumPy's: slices as ranges (a complex step a point count), arrays and scalars joined in their common dtype, the directives '0,2', '0,2,0', '1,2,0' and an axis, c_'s columns, and NumPy's errors", () => {
  const out = run("import numpy as np\ncases = [\"np.r_[0, np.arange(3), 10]\", \"np.r_[1:4, 7]\", \"np.r_[:3]\", \"np.r_[1:10:3]\", \"np.r_[5:1:-2]\",\n         \"np.r_[-1:1:5j]\", \"np.r_[0:1:4j, 9]\", \"np.r_[0:1:0.25]\", \"np.r_[1, 2.5, True]\", \"np.r_[[1, 2], [3.0]]\",\n         \"np.r_[np.array([1, 2]), np.int8(3)]\", \"np.r_[np.array([1, 2], dtype=np.int8), 300]\", \"np.r_[True, False]\",\n         \"np.r_[np.array([1.5]), 2j]\", \"np.r_['0,2', [1, 2], [3, 4]]\", \"np.r_['0,2,0', [1, 2], [3, 4]]\",\n         \"np.r_['1,2,0', [1, 2], [3, 4]]\", \"np.r_['-1', [[1, 2]], [[3]]]\", \"np.r_['1', [[1, 2]], [[3]]]\",\n         \"np.r_['0,3', [1, 2]]\", \"np.r_['0,2', 1:3, [7, 8]]\", \"np.r_['0,2,0', 1:3]\",\n         \"np.c_[np.arange(3), np.arange(3)]\", \"np.c_[1:3, 4:6]\", \"np.c_[np.array([[1, 2], [3, 4]]), [5, 6]]\",\n         \"np.c_[[1, 2], [[3], [4]]]\", \"np.c_[0:1:3j, [1, 2, 3]]\", \"np.c_[[1.5, 2], [3, 4]]\",\n         \"np.r_[()]\", \"np.r_['x', 1]\", \"np.r_[1, '0']\", \"np.r_['1,a', 1]\", \"np.r_['0', [[1]], [2]]\",\n         \"len(np.r_)\", \"len(np.c_)\"]\nfor e in cases:\n    try:\n        v = eval(e)\n        print(e, '->', repr(v), getattr(v, 'dtype', ''))\n    except Exception as ex:\n        print(e, '->', type(ex).__name__, str(ex))");
  assert.equal(out,
    "np.r_[0, np.arange(3), 10] -> array([ 0,  0,  1,  2, 10]) int64\n" +
    "np.r_[1:4, 7] -> array([1, 2, 3, 7]) int64\n" +
    "np.r_[:3] -> array([0, 1, 2]) int64\n" +
    "np.r_[1:10:3] -> array([1, 4, 7]) int64\n" +
    "np.r_[5:1:-2] -> array([5, 3]) int64\n" +
    "np.r_[-1:1:5j] -> array([-1. , -0.5,  0. ,  0.5,  1. ]) float64\n" +
    "np.r_[0:1:4j, 9] -> array([0.        , 0.33333333, 0.66666667, 1.        , 9.        ]) float64\n" +
    "np.r_[0:1:0.25] -> array([0.  , 0.25, 0.5 , 0.75]) float64\n" +
    "np.r_[1, 2.5, True] -> array([1. , 2.5, 1. ]) float64\n" +
    "np.r_[[1, 2], [3.0]] -> array([1., 2., 3.]) float64\n" +
    "np.r_[np.array([1, 2]), np.int8(3)] -> array([1, 2, 3]) int64\n" +
    "np.r_[np.array([1, 2], dtype=np.int8), 300] -> OverflowError Python integer 300 out of bounds for int8\n" +
    "np.r_[True, False] -> array([ True, False]) bool\n" +
    "np.r_[np.array([1.5]), 2j] -> array([1.5+0.j, 0. +2.j]) complex128\n" +
    "np.r_['0,2', [1, 2], [3, 4]] -> array([[1, 2],\n" +
    "       [3, 4]]) int64\n" +
    "np.r_['0,2,0', [1, 2], [3, 4]] -> array([[1],\n" +
    "       [2],\n" +
    "       [3],\n" +
    "       [4]]) int64\n" +
    "np.r_['1,2,0', [1, 2], [3, 4]] -> array([[1, 3],\n" +
    "       [2, 4]]) int64\n" +
    "np.r_['-1', [[1, 2]], [[3]]] -> array([[1, 2, 3]]) int64\n" +
    "np.r_['1', [[1, 2]], [[3]]] -> array([[1, 2, 3]]) int64\n" +
    "np.r_['0,3', [1, 2]] -> array([[[1, 2]]]) int64\n" +
    "np.r_['0,2', 1:3, [7, 8]] -> array([[1, 2],\n" +
    "       [7, 8]]) int64\n" +
    "np.r_['0,2,0', 1:3] -> array([[1],\n" +
    "       [2]]) int64\n" +
    "np.c_[np.arange(3), np.arange(3)] -> array([[0, 0],\n" +
    "       [1, 1],\n" +
    "       [2, 2]]) int64\n" +
    "np.c_[1:3, 4:6] -> array([[1, 4],\n" +
    "       [2, 5]]) int64\n" +
    "np.c_[np.array([[1, 2], [3, 4]]), [5, 6]] -> array([[1, 2, 5],\n" +
    "       [3, 4, 6]]) int64\n" +
    "np.c_[[1, 2], [[3], [4]]] -> array([[1, 3],\n" +
    "       [2, 4]]) int64\n" +
    "np.c_[0:1:3j, [1, 2, 3]] -> array([[0. , 1. ],\n" +
    "       [0.5, 2. ],\n" +
    "       [1. , 3. ]]) float64\n" +
    "np.c_[[1.5, 2], [3, 4]] -> array([[1.5, 3. ],\n" +
    "       [2. , 4. ]]) float64\n" +
    "np.r_[()] -> ValueError need at least one array to concatenate\n" +
    "np.r_['x', 1] -> ValueError unknown special directive\n" +
    "np.r_[1, '0'] -> ValueError special directives must be the first entry.\n" +
    "np.r_['1,a', 1] -> ValueError unknown special directive '1,a'\n" +
    "np.r_['0', [[1]], [2]] -> ValueError all the input arrays must have same number of dimensions, but the array at index 0 has 2 dimension(s) and the array at index 1 has 1 dimension(s)\n" +
    "len(np.r_) -> 0 \n" +
    "len(np.c_) -> 0 \n");
});

test("np.r_'s 'r' and 'c' directives and a string expression, which make an np.matrix in NumPy, raise NotImplementedError rather than return something else", () => {
  const out = run("import numpy as np\nfor e in [\"np.r_['r', 1:3, 5]\", \"np.r_['c', 1:3]\", \"np.r_['a']\", \"np.r_[2j:4j:3j]\", \"np.c_[[0, 1]:[2, 3]:3j]\", \"np.r_[1j:3j]\", \"np.r_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j]\", \"np.c_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j]\", \"np.r_[np.array(1j):np.array(3j)]\"]:\n    try:\n        print(e, eval(e))\n    except Exception as ex:\n        print(e, type(ex).__name__)");
  assert.equal(out,
    "np.r_['r', 1:3, 5] NotImplementedError\n" +
    "np.r_['c', 1:3] NotImplementedError\n" +
    "np.r_['a'] NotImplementedError\n" +
    // (complex or array endpoints of a slice: refused by name, not yet in Sagebrush)
    "np.r_[2j:4j:3j] NotImplementedError\n" +
    "np.c_[[0, 1]:[2, 3]:3j] NotImplementedError\n" +
    "np.r_[1j:3j] NotImplementedError\n" +
    // (0-d complex arrays as endpoints are complex endpoints too)
    "np.r_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j] NotImplementedError\n" +
    "np.c_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j] NotImplementedError\n" +
    "np.r_[np.array(1j):np.array(3j)] NotImplementedError\n");
});

test("a complex-step slice's points are in NumPy's linspace dtype: float32 endpoints give float32 points (NumPy 2.5.1's lines)", () => {
  const out = run("import numpy as np\nfor e in ['np.r_[np.float32(0):np.float32(1):3j, 1.2]', 'np.r_[np.float32(0):np.float32(1):5j]', 'np.c_[np.float32(0):np.float32(1):3j]', 'np.r_[0:1:3j, np.float32(2)]']:\n    a = eval(e); print(e, a.dtype, a.tolist())");
  assert.equal(out,
    "np.r_[np.float32(0):np.float32(1):3j, 1.2] float32 [0.0, 0.5, 1.0, 1.2000000476837158]\n" +
    "np.r_[np.float32(0):np.float32(1):5j] float32 [0.0, 0.25, 0.5, 0.75, 1.0]\n" +
    "np.c_[np.float32(0):np.float32(1):3j] float32 [[0.0], [0.5], [1.0]]\n" +
    "np.r_[0:1:3j, np.float32(2)] float64 [0.0, 0.5, 1.0, 2.0]\n");
});

test("float32 complex-step points are computed in float32, as NumPy's linspace computes them: each point, and an overflow's nan and inf (NumPy 2.5.1's lines)", () => {
  const out = run("import numpy as np\nfor e in ['np.r_[np.float32(0):np.float32(1):7j]', 'np.r_[np.float32(0):np.float32(1):11j]', 'np.r_[np.float32(-3e38):np.float32(3e38):3j]', 'np.r_[np.float32(0.1):np.float32(0.7):4j]', 'np.r_[np.float32(5):np.float32(5):3j]', 'np.r_[np.float32(1):np.float32(2):1j]']:\n    a = eval(e); print(e, a.dtype, [float(v) for v in a])");
  assert.equal(out,
    "np.r_[np.float32(0):np.float32(1):7j] float32 [0.0, 0.1666666716337204, 0.3333333432674408, 0.5, 0.6666666865348816, 0.8333333730697632, 1.0]\n" +
    "np.r_[np.float32(0):np.float32(1):11j] float32 [0.0, 0.10000000149011612, 0.20000000298023224, 0.30000001192092896, 0.4000000059604645, 0.5, 0.6000000238418579, 0.699999988079071, 0.800000011920929, 0.9000000357627869, 1.0]\n" +
    "np.r_[np.float32(-3e38):np.float32(3e38):3j] float32 [nan, inf, 3.0000000054977558e+38]\n" +
    "np.r_[np.float32(0.1):np.float32(0.7):4j] float32 [0.10000000149011612, 0.29999998211860657, 0.4999999701976776, 0.699999988079071]\n" +
    "np.r_[np.float32(5):np.float32(5):3j] float32 [5.0, 5.0, 5.0]\n" +
    "np.r_[np.float32(1):np.float32(2):1j] float32 [1.0]\n");
});
