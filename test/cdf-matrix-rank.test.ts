import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The rank of a complex matrix (#18404): Sage's CDF rank and NumPy's matrix_rank on complex arrays raised
// NotImplementedError ("complex matrices are not supported by sagebrush's numpy.linalg yet"). matrix_rank now counts
// the singular values of the matrix's real embedding [[Re, -Im], [Im, Re]], whose singular values are the matrix's,
// each twice, against NumPy's tolerance.

const cli = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", timeout: 120000 });

test("a CDF matrix's rank and nullity as Sage's", () => {
  // (expected lines: Sage 10.10 for the same program)
  const src = "print(matrix(CDF,2,2,[1,2,3,4]).rank())\nprint(matrix(CDF,2,2,[1,I,I,-1]).rank())\n" +
    "print(matrix(CDF,2,2,[1+I,2,2+2*I,4]).rank())\nprint(matrix(CDF,2,3,[0]*6).rank())\n" +
    "print(matrix(CDF,3,3,[1,2,3,4,5,6,7,8,9]).rank())\nprint(matrix(CDF,0,3,[]).rank())\n" +
    "print(matrix(CDF,2,2,[1,2,3,4]).nullity())\n";
  assert.equal(cli(["--sage", "-c", src]), "2\n1\n1\n0\n2\n0\n0\n");
});

test("numpy.linalg.matrix_rank of complex arrays as NumPy's: stacks, complex64, tol and rtol", () => {
  // (expected lines: NumPy 2.5.1 under CPython 3.14.10 for the same program)
  const src = `import numpy as np
print(np.linalg.matrix_rank(np.array([[1, 1j], [1j, -1]])))
print(np.linalg.matrix_rank(np.array([[1 + 1j, 2], [2 + 2j, 4]])))
print(np.linalg.matrix_rank(np.array([[1, 2], [3, 4j]], dtype=np.complex64)))
print(np.linalg.matrix_rank(np.array([[[1, 1j], [1j, -1]], [[1, 0], [0, 1j]]])).tolist())
print(np.linalg.matrix_rank(np.array([[1, 0], [0, 1e-3j]]), tol=1e-2))
print(np.linalg.matrix_rank(np.array([[1, 0], [0, 1e-3j]]), rtol=1e-4))
print(np.linalg.matrix_rank(np.zeros((2, 3), complex)))
`;
  assert.equal(cli(["-c", src]), "1\n1\n2\n[1, 2]\n1\n2\n0\n");
});

test("complex matrix_rank with hermitian=True and non-finite entries (Codex HOLD on #18606)", () => {
  // (hermitian: the lower triangle's Hermitian matrix, square only; not finite: a NaN entry is "SVD did not converge",
  // an infinite one gives NaN singular values, and no
  // rank: LinAlgError, where NumPy says 0. The other lines: NumPy 2.5.1 under CPython 3.14.10 for the same program)
  const src = "import numpy as np\nR = np.linalg.matrix_rank\ndef show(f):\n    try:\n        print(f())\n    except Exception as e:\n        print(type(e).__name__, e)\nshow(lambda: R(np.array([[0, 0], [1j, 0]]), hermitian=True))\nshow(lambda: R(np.array([[1j, 1]]), hermitian=True))\nshow(lambda: R(np.array([[2, 5j], [-1j, 3]]), hermitian=True))\nshow(lambda: R(np.array([[1, np.inf], [0, 1j]]), hermitian=True))\nshow(lambda: R(np.array([[np.nan, 0], [0, 1j]])))\nshow(lambda: R(np.array([[np.inf, 0], [0, 1j]])))\nshow(lambda: R(np.array([[complex(np.nan, np.inf), 0], [0, 1]])))\nshow(lambda: R(np.array([[np.inf, np.nan], [0, 1j]])))\nshow(lambda: R(np.array([[[1, 0], [0, np.inf]], [[1, 0], [0, 1j]]])).tolist())\n";
  assert.equal(cli(["-c", src]), "2\nLinAlgError Last 2 dimensions of the array must be square\n2\n1\nLinAlgError SVD did not converge\nLinAlgError the singular values are not finite, so the rank is not known\nLinAlgError the singular values are not finite, so the rank is not known\nLinAlgError SVD did not converge\nLinAlgError the singular values are not finite, so the rank is not known\n");
});
