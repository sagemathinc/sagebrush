import json
import math
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from backward_error import (
    check_factor,
    check_qr,
    check_rcond,
    check_solve,
    inverse,
    rational,
    solve_error,
    unpack_cholesky,
    unpack_lu,
)


HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "src"
PINS = json.loads((HERE / "lapack.json").read_text())["rows"]
MUTANTS = [
    ("getrf", "pivot-chain", "lu.rs", "\n        ipiv[k] = p;", "\n        ipiv[k] = k;",
     "factor residual"),
    ("potrf", "spd", "chol.rs", "(col[j] - dot(colj,", "(col[j] + dot(colj,", "factor residual"),
    ("getrs", "pivot-chain", "lu.rs", "    laswp(b, ldb, r, ipiv, 0, n);", "", "solve residual"),
    ("potrs", "spd", "chol.rs",
     "    trsm_upper(kern, rf, lda, n, b, ldb, r, tmp, scratch);\n    if (0..r)",
     "    if (0..r)", "solve residual"),
    ("rcond", "scalar-rcond", "cond.rs", "(1.0 / est) / anorm", "(2.0 / est) / anorm",
     "rcond above inverse-norm estimator bound"),
]


# (the changed line, the row it breaks and the check that sees it; 33 columns cross the 32-column block's boundary)
QR_MUTANTS = [
    ("tau", "9x9", "reflect.rs", "let tau = (beta - *alpha) / beta;", "let tau = (beta + *alpha) / beta;", "not orthogonal"),
    ("scaling", "9x9-graded", "reflect.rs", "let norm = if s >= lo && s <= hi {", "let norm = if s <= hi {", "exceeds|orthogonal|finite"),
    ("block-boundary", "34x33", "qr.rs", "        if j + jb < n {", "        if j + jb + 1 < n {", "QR residual"),
    ("t-factor", "34x33", "reflect.rs", "            for i in 0..j {\n                let mut s", "            for i in 1..j {\n                let mut s",
     "QR residual"),
    ("transposed-update", "34x33", "qr.rs", "b.apply(kern, true, &mut right[j..]", "b.apply(kern, false, &mut right[j..]", "QR residual"),
    ("q-order", "34x33", "qr.rs", "for j in (0..k).step_by(QR_NB).rev() {", "for j in (0..k).step_by(QR_NB) {", "formed Q"),
    ("q-transposed", "34x33", "qr.rs", "b.apply(kern, trans, &mut c[j..]", "b.apply(kern, !trans, &mut c[j..]", "Q'B"),
]


def build(directory, src):
    lib = directory / "libsagebrush_nd.rlib"
    exe = directory / "nd-check"
    options = ["rustc", "--edition=2021", "-D", "unsafe_code", "-O"]
    subprocess.run(
        [*options, "--crate-type=rlib", "--crate-name=sagebrush_nd", src / "lib.rs", "-o", lib],
        cwd=HERE, check=True,
    )
    subprocess.run(
        [*options, HERE / "driver.rs", "--extern", f"sagebrush_nd={lib}", "-o", exe],
        cwd=HERE, check=True,
    )
    return exe


@pytest.fixture(scope="session")
def driver(tmp_path_factory):
    return build(tmp_path_factory.mktemp("nd-check"), SRC)


def case(name, kind, a, b, info=0):
    return {"name": name, "kind": kind, "a": a, "b": b, "info": info}


def probe(exe, rows, backend):
    lines = []
    for row in rows:
        a, b = row["a"], row["b"]
        fields = [row["kind"], backend, len(a), len(a[0]), len(b[0])]
        fields.extend(v for matrix in (a, b) for col in zip(*matrix) for v in col)
        lines.append(" ".join(map(str, fields)))
    run = subprocess.run([exe], input="\n".join(lines) + "\n", text=True, capture_output=True, check=True)
    return run.stdout.splitlines()


def checked(row, result, *, finite_solve=True):
    """Verify one case. Return the decoded outputs for optional LAPACK comparisons."""
    a, b = row["a"], row["b"]
    m, n, nrhs = len(a), len(a[0]), len(b[0])
    kernel, info, rcond, *values = result.split()
    info, rcond = int(info), float(rcond)
    assert info == row["info"], f"{kernel}: expected info {row['info']}, got {info}"
    k = min(m, n) if row["kind"] == "lu" else 0
    assert len(values) == k + m * (n + nrhs)
    pivots = list(map(int, values[:k]))
    factor = [list(map(float, values[k + i:k + m * n:m])) for i in range(m)]
    solution = [list(map(float, values[k + m * n + i::m])) for i in range(m)]

    if row["kind"] == "lu":
        a = rational(a)
        left, right = unpack_lu(a, rational(factor), pivots)
        zero = next((j + 1 for j in range(k) if right[j][j] == 0), 0)
        assert zero == info, "first zero LU pivot disagrees with info"
    elif info:
        return pivots, factor, solution, rcond
    else:
        # DPOTRF uses the upper triangle, and any input below it is ignored.
        a = rational([[a[min(i, j)][max(i, j)] for j in range(n)] for i in range(n)])
        left, right = unpack_cholesky(factor)
        factor = [list(row) for row in right]

    growth, error = check_factor(a, left, right)
    if m == n:
        inv = inverse(a)
        if info:
            assert inv is None and rcond == 0, "singular LU must have rcond zero"
        else:
            assert inv is not None, "expected an exactly invertible input"
            delta, floor = solve_error(left, right, growth, error)
            b = rational(b)
            for i, p in enumerate(pivots):
                b[i], b[p] = b[p], b[i]
            if finite_solve:
                check_solve(a, rational(solution), b, delta, floor)
            check_rcond(a, inv, rcond, delta, floor)
    return pivots, factor, solution, rcond


def property_rows():
    rng = random.Random(0x4E44)
    for n in range(1, 9):
        for trial in range(4):
            a = [[rng.uniform(-1, 1) for _ in range(n)] for _ in range(n)]
            gram = [[math.fsum(x * y for x, y in zip(ai, aj)) + (0.25 if i == j else 0)
                     for j, aj in enumerate(a)] for i, ai in enumerate(a)]
            # Five RHSs, including a zero column, also exercise the wide RHS entry.
            b = [[0, *(rng.uniform(-2, 2) for _ in range(4))] for _ in range(n)]
            for kind, matrix in [("lu", a), ("chol", gram)]:
                for scale in [1e-300, 1.0, 1e300]:
                    yield case(f"{kind}-n{n}-{trial}-{scale:g}", kind,
                               [[scale * v for v in row] for row in matrix],
                               [[scale * v for v in row] for row in b])

    d = 2**-38
    for s in [1e-300, 1.0, 1e300]:
        # Keep the large-scale LU substitution's intermediate products finite.
        t = s * 2**-20
        b = [[t, -t], [0, 2 * t]]
        yield case(f"near-singular-lu-{s:g}", "lu", [[s, s], [s / 2, s * (0.5 + d)]], b)
        yield case(f"near-singular-chol-{s:g}", "chol", [[s, s], [s, s * (1 + d)]], b)
        yield case(f"singular-lu-{s:g}", "lu", [[s, 0], [s / 2, 0]], b, info=2)
        yield case(f"singular-chol-{s:g}", "chol", [[s, 0], [0, 0]], b, info=2)
    yield case("upper-triangle-only", "chol", [[4, 2], [math.nan, 2]], [[3], [1]])
    yield case("wide-lu", "lu", [[0, 2, -2, 1], [4, -3, 1, 2]], [[], []])
    # Wilkinson growth matrix, with a large U caused by cancellation and pivot ties.
    yield case("lu-growth", "lu",
               [[1 if i == j or j == 7 else -1 if i > j else 0 for j in range(8)] for i in range(8)],
               [[1, (-1)**i] for i in range(8)])


@pytest.mark.parametrize("backend", ["scalar", "native"])
def test_properties(driver, backend):
    rows = list(property_rows())
    for row, output in zip(rows, probe(driver, rows, backend), strict=True):
        try:
            checked(row, output)
        except AssertionError as error:
            pytest.fail(f"{row['name']}: {error}\ninput={row}\noutput={output}")


def close_matrix(got, want):
    for gr, wr in zip(got, want, strict=True):
        assert gr == pytest.approx(wr, rel=2e-14, abs=2e-14)


@pytest.mark.parametrize("row", PINS, ids=[row["name"] for row in PINS])
def test_lapack_pin(driver, row):
    (output,) = probe(driver, [row], "scalar")
    want_x = row["solution"]
    if want_x is not None:
        want_x = [list(map(float, values)) for values in want_x]
    # The pinned overflowing LAPACK solve still has finite factors and rcond.
    finite_solve = want_x is None or all(math.isfinite(x) for values in want_x for x in values)
    pivots, factor, solution, rcond = checked(row, output, finite_solve=finite_solve)
    assert pivots == row["pivots"]
    if row["factor"] is not None:
        close_matrix(factor, row["factor"])
    if want_x is not None:
        close_matrix(solution, want_x)
    if row["rcond"] is not None:
        assert rcond == pytest.approx(row["rcond"], rel=2e-14, abs=0)


@pytest.mark.parametrize("kernel,name,file,old,new,diagnostic", MUTANTS, ids=[m[0] for m in MUTANTS])
def test_kernel_mutants(driver, tmp_path, kernel, name, file, old, new, diagnostic):
    row = next(row for row in PINS if row["name"] == name)
    (control,) = probe(driver, [row], "scalar")
    checked(row, control)

    src = tmp_path / "src"
    shutil.copytree(SRC, src)
    path = src / file
    code = path.read_text()
    assert code.count(old) == 1, f"{kernel} mutation anchor changed"
    path.write_text(code.replace(old, new))
    mutant = build(tmp_path, src)
    (output,) = probe(mutant, [row], "scalar")
    with pytest.raises(AssertionError, match=diagnostic):
        checked(row, output)


def qr_rows():
    rng = random.Random(0x5152)
    shapes = [(m, n) for m in range(1, 10) for n in {1, m - 1, m, m + 1, 9} if n > 0] + [(12, 9), (9, 20), (34, 33)]
    for m, n in shapes:
        a = [[rng.uniform(-1, 1) for _ in range(n)] for _ in range(m)]
        b = [[0, rng.uniform(-1, 1)] for _ in range(m)]
        yield case(f"{m}x{n}", "qr", a, b)
        if m > 12:
            continue
        for scale in [1e-300, 1e300]:
            yield case(f"{m}x{n}-{scale:g}", "qr", [[scale * v for v in row] for row in a], b)
        yield case(f"{m}x{n}-graded", "qr", [[v * 10.0 ** (-300 * (j % 2)) for j, v in enumerate(row)] for row in a], b)
        yield case(f"{m}x{n}-rank-1", "qr", [[row[0] * 2.0**-j for j in range(n)] for row in a], b)
        yield case(f"{m}x{n}-zeros", "qr", [[v if i <= j and j % 3 else 0 for j, v in enumerate(row)] for i, row in enumerate(a)], b)


def checked_qr(row, result):
    a, b = row["a"], row["b"]
    m, n, nrhs = len(a), len(a[0]), len(b[0])
    k = min(m, n)
    _, *values = result.split()
    values = list(map(float, values))
    assert len(values) == k + m * (n + m + nrhs)
    tau, at = values[:k], k
    out = []
    for cols in (n, m, nrhs):
        out.append(rational([values[at + i:at + m * cols:m] for i in range(m)]))
        at += m * cols
    (tau,) = rational([tau])
    check_qr(rational(a), out[0], tau, out[1], rational(b), out[2])


@pytest.mark.parametrize("backend", ["scalar", "native"])
def test_qr(driver, backend):
    rows = list(qr_rows())
    for row, output in zip(rows, probe(driver, rows, backend), strict=True):
        try:
            checked_qr(row, output)
        except AssertionError as error:
            pytest.fail(f"{row['name']}: {error}")


@pytest.mark.parametrize("name,case_name,file,old,new,diagnostic", QR_MUTANTS, ids=[m[0] for m in QR_MUTANTS])
def test_qr_mutants(driver, tmp_path, name, case_name, file, old, new, diagnostic):
    row = next(row for row in qr_rows() if row["name"] == case_name)
    (control,) = probe(driver, [row], "scalar")
    checked_qr(row, control)

    src = tmp_path / "src"
    shutil.copytree(SRC, src)
    path = src / file
    code = path.read_text()
    assert code.count(old) == 1, f"{name} mutation anchor changed"
    path.write_text(code.replace(old, new))
    (output,) = probe(build(tmp_path, src), [row], "scalar")
    with pytest.raises(AssertionError, match=diagnostic):
        checked_qr(row, output)
