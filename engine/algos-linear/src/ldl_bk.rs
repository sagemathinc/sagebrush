//! The symmetric indefinite factorization (engine/algo-linear-ldl-bk), for lib/_packs/linear_ldl_bk.py.
//!
//! A matrix is an array of its columns, a complex one with two numbers (re, im) for each entry.

use algohost::*;
use ldl_bk::front::{matlab_ldl, scipy_ldl};
use ldl_bk::{ldl, LdlError, Mat, Options, Order, Pivoting, Scalar, Symmetry, Triangle, C64};

fn code(e: LdlError) -> i32 {
    use LdlError::*;
    match e {
        Cancelled => STOPPED,
        // (there is no limit of its own: the allocator refused)
        TooLarge => MEMORY,
        NotSquare | Shape | NotHermitian | ComplexDiagonal { .. } => HOST,
        NotFinite => own(0),
        Singular { .. } => own(1),
        Overflow => own(2),
    }
}

/// An entry's numbers in the arrays.
trait Entry: Scalar {
    fn read(v: Vec<f64>) -> Result<Vec<Self>, i32>;
    fn write(v: Vec<Self>) -> Result<Vec<f64>, i32>;
}
impl Entry for f64 {
    fn read(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
    fn write(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
}
impl Entry for C64 {
    fn read(v: Vec<f64>) -> Result<Vec<C64>, i32> {
        let mut c = Vec::new();
        c.try_reserve_exact(v.len() / 2).map_err(|_| MEMORY)?;
        for p in v.chunks(1 << 20) {
            if stop() {
                return Err(STOPPED);
            }
            c.extend(p.chunks_exact(2).map(|p| C64::new(p[0], p[1])));
        }
        Ok(c)
    }
    fn write(c: Vec<C64>) -> Result<Vec<f64>, i32> {
        let mut v = Vec::new();
        v.try_reserve_exact(2 * c.len()).map_err(|_| MEMORY)?;
        for p in c.chunks(1 << 19) {
            if stop() {
                return Err(STOPPED);
            }
            v.extend(p.iter().flat_map(|c| [c.re, c.im]));
        }
        Ok(v)
    }
}

/// Array i as a matrix of n rows.
fn matrix<T: Entry>(call: &mut Call, i: usize, n: usize, columns: usize) -> Result<Mat<T>, i32> {
    Mat::new(n, columns, T::read(call.f64s(i)?)?).map_err(code)
}
/// The next result: a matrix, by columns, an array of (columns, rows) or (columns, rows, 2).
fn give<T: Entry>(call: &mut Call, m: Mat<T>) -> Result<(), i32> {
    let (r, c) = (m.rows(), m.cols());
    let v = T::write(m.into_data())?;
    call.give(Array::F64(v), &[c, r, 2][..2 + T::COMPLEX as usize])
}

/// The matrix product's scratch in bytes (engine/nd's `scratch_len`, 155,648 float64).
const SCRATCH: f64 = 8.0 * 160_000.0;

/// What a call needs in bytes besides arrays of n x n and n x r, `entry` bytes a number: the panel W (113 n), its copies for the
/// matrix product (the left factor, twice as large for complex entries, and the right one: 3 times 112 n; 48 columns of
/// both sides, 96 n) and some twenty arrays of n; and the product's scratch twice, as a second pass,
/// for which it is made anew, may find the place of the first one broken up.
fn panel(entry: f64, n: f64) -> f64 {
    entry * 580.0 * n + 2.0 * SCRATCH
}

/// The options of LAPACK's xSYTRF and xHETRF, which SciPy calls: `lower` is the triangle and the end to begin at.
fn scipy_options(lower: bool, hermitian: bool) -> Options {
    Options {
        triangle: if lower { Triangle::Lower } else { Triangle::Upper },
        order: if lower { Order::Forward } else { Order::Backward },
        symmetry: if hermitian { Symmetry::Hermitian } else { Symmetry::Symmetric },
        pivoting: Pivoting::BunchKaufman,
        block: 0,
        ignore_imaginary_diagonal: true,
    }
}

fn factors<T: Entry>(call: &mut Call, n: usize, matlab: bool, lower: bool, hermitian: bool) -> Result<(), i32> {
    let a: Mat<T> = matrix(call, 0, n, n)?;
    let triangle = if lower { Triangle::Lower } else { Triangle::Upper };
    if matlab {
        let f = matlab_ldl(&a, triangle, Pivoting::Rook, &stop).map_err(code)?;
        drop(a);
        give(call, f.l)?;
        give(call, f.d)?;
        return call.give_u32s(f.p);
    }
    let f = scipy_ldl(&a, lower, hermitian, &stop).map_err(code)?;
    // Only a matrix with entries this far apart can have lost some of them by being scaled down after an overflow
    // (SPEC.md, "Scaling"): the factorization is made once more to ask it.
    let (mut big, mut small) = (0.0f64, f64::INFINITY);
    for a in a.data().chunks(1 << 20) {
        if stop() {
            return Err(STOPPED);
        }
        for v in a.iter().flat_map(|x| [x.re().abs(), x.im().abs()]) {
            big = if v > big { v } else { big };
            small = if v < small && v != 0.0 { v } else { small };
        }
    }
    let mut lost = 0.0;
    if small < 1e-280 * big {
        match ldl(&a, &scipy_options(lower, hermitian), &stop) {
            Ok(f) if !f.loaded_exactly() => lost = 1.0,
            Err(LdlError::Cancelled) => return Err(STOPPED),
            Err(LdlError::TooLarge) => return Err(MEMORY),
            _ => {}
        }
    }
    drop(a);
    give(call, f.lu)?;
    give(call, f.d)?;
    call.give_u32s(f.perm)?;
    call.give_f64s(vec![lost])
}

/// A = lu D lu^H as scipy.linalg.ldl returns it, or (matlab) A(p, p) = L D L' as MATLAB's ldl does, by rook pivoting.  Array:
/// the matrix.  Numbers: n, 1 for complex entries, 1 for matlab, 1 for the lower triangle, 1 for a Hermitian matrix (else
/// symmetric).  Results: the factor, D, the permutation (from 0; matlab: from 1), and for scipy [1 if entries of A were lost
/// in scaling].
pub const FACTORS: Kernel = Kernel {
    name: "ldl-bk",
    what: "the LDL factorization",
    // Beside the array: the scaled matrix, which becomes the factor, the factor's copy in the caller's order, and D (matlab's
    // upper triangle: the factor's adjoint, whose original has gone before D is made); a complex matrix is copied on its way
    // in; the results are copied one by one, when the first two have gone.
    need: |x, _| {
        let &[n, complex, _, _, _] = x else { return Need::default() };
        let (entry, all) = (8.0 * (1.0 + complex), n * n);
        Need { work: entry * (3.0 + complex) * all + panel(entry, n), largest: (entry * all.max(113.0 * n)).max(SCRATCH), results: 2.0 * entry * all + 4.0 * n }
    },
    run: |call| {
        let [n, complex, matlab, lower, hermitian] = call.numbers()?;
        let f = if complex == 1.0 { factors::<C64> } else { factors::<f64> };
        f(call, n as usize, matlab == 1.0, lower == 1.0, hermitian == 1.0)
    },
};

fn solved<T: Entry>(call: &mut Call, n: usize, r: usize, lower: bool, hermitian: bool) -> Result<(), i32> {
    let a: Mat<T> = matrix(call, 0, n, n)?;
    let f = ldl(&a, &scipy_options(lower, hermitian), &stop).map_err(code)?;
    drop(a);
    let b: Mat<T> = matrix(call, 1, n, r)?;
    let x = f.solve(&b, &stop).map_err(code)?;
    drop(b);
    let rcond = f.rcond(&stop).map_err(code)?;
    drop(f);
    give(call, x)?;
    call.give_f64s(vec![rcond])
}

/// X with A X = B, as scipy.linalg.solve(assume_a="sym" or "her").  Arrays: A, B.  Numbers: n, the columns of B, 1 for
/// complex entries, 1 for the lower triangle, 1 for a Hermitian matrix.  Results: X, [rcond].
pub const SOLVE: Kernel = Kernel {
    name: "ldl-bk-solve",
    what: "the solution of a symmetric system",
    // Beside the arrays: the scaled matrix, which becomes the factor; X; up to 256 columns that are being solved and their
    // blocks for the matrix product; complex: A and B copied on their way in, X on its way out.
    need: |x, _| {
        let &[n, r, complex, _, _] = x else { return Need::default() };
        let (entry, some) = (8.0 * (1.0 + complex), r.min(256.0));
        let held = (1.0 + complex) * n * n + (1.0 + 2.0 * complex) * n * r;
        Need { work: entry * (held + (2.0 * n + 48.0) * some) + panel(entry, n), largest: (entry * n * n.max(r).max(113.0)).max(SCRATCH), results: entry * n * r + 8.0 }
    },
    run: |call| {
        let [n, r, complex, lower, hermitian] = call.numbers()?;
        let f = if complex == 1.0 { solved::<C64> } else { solved::<f64> };
        f(call, n as usize, r as usize, lower == 1.0, hermitian == 1.0)
    },
};
