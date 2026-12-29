//! QR with column pivoting and minimum-norm least squares (engine/algo-leastsq-cod-lstsq), for
//! lib/_packs/leastsq_cod_lstsq.py.
//!
//! A matrix comes and goes by columns; the parts of a complex entry stand beside each other.

use algohost::*;
use cod_lstsq::front::{matlab_lsqminnorm, matlab_mldivide, matlab_qr, scipy_lstsq_gelsy, scipy_qr};
use cod_lstsq::{LsError, Mat, Scalar, C64};

fn code(e: LsError) -> i32 {
    use LsError::*;
    match e {
        Cancelled => STOPPED,
        TooLarge => MEMORY,
        NotFinite => own(0),
        Tolerance => own(1),
        Overflow => own(2),
        // (the Python file sees to the shapes; the others are of functions that aren't called here)
        Shape | Singular | Empty | BadSvd => HOST,
    }
}

/// An entry's numbers in an array of float64.
trait Entry: Scalar {
    fn from(v: Vec<f64>) -> Result<Vec<Self>, i32>;
    fn into(v: Vec<Self>) -> Result<Vec<f64>, i32>;
}
impl Entry for f64 {
    fn from(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
    fn into(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
}
/// Between two polls in a plain pass.
const PIECE: usize = 1 << 22;
fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}
impl Entry for C64 {
    fn from(v: Vec<f64>) -> Result<Vec<C64>, i32> {
        let mut z = room(v.len() / 2)?;
        for c in v.chunks(PIECE) {
            z.extend(c.chunks_exact(2).map(|c| C64::new(c[0], c[1])));
            if stop() {
                return Err(STOPPED);
            }
        }
        Ok(z)
    }
    fn into(v: Vec<C64>) -> Result<Vec<f64>, i32> {
        let mut x = room(2 * v.len())?;
        for c in v.chunks(PIECE) {
            x.extend(c.iter().flat_map(|z| [z.re, z.im]));
            if stop() {
                return Err(STOPPED);
            }
        }
        Ok(x)
    }
}
fn matrix<T: Entry>(call: &mut Call, i: usize, rows: usize, cols: usize) -> Result<Mat<T>, i32> {
    Mat::new(rows, cols, T::from(call.f64s(i)?)?).map_err(code)
}
/// The next result: a matrix, its columns as rows, with a complex entry's parts beside each other.
fn give<T: Entry>(call: &mut Call, a: Mat<T>) -> Result<(), i32> {
    let (rows, cols) = (a.rows(), a.cols());
    call.give(Array::F64(T::into(a.into_data())?), &[cols, if T::COMPLEX { 2 * rows } else { rows }])
}

// What a call needs, in bytes, from the pack's code (in its order).  `w`: an entry's bytes, 8 or 16; k = min(m, n); a
// usize has 4.

/// The engine's packing buffers (`sagebrush_nd::gemm::scratch_len`, 1.25 MB), and beside them for complex entries the copies a product
/// m x k times k x n makes of its factors and its result, `piece` columns of them at a time; for more than 2^14 terms an entry, a
/// block m x n for each halving.
fn product(w: f64, m: f64, k: f64, n: f64) -> f64 {
    let halves = (k / 16384.0).max(1.0).log2().ceil();
    let mut bytes = w * m * n * halves;
    if w == 16.0 {
        let k = k.min(16384.0);
        let p = n.min((33554432.0 / (m * k).max(1.0)).max(96.0));
        bytes += 16.0 * m * k + 32.0 * k * p + 16.0 * m * p;
    }
    bytes
}
/// (Each step makes the buffers anew.  A call counts them once more: what the step before kept can lie in the hole they left.)
const PACKING: f64 = 1310720.0;
/// The largest array: of a call's own, or `product`'s copy of a factor of `rows` rows, with twice a complex matrix's bytes, but
/// in pieces of at most 2^30, or of 96 columns.
fn largest(w: f64, own: f64, rows: f64) -> f64 {
    own.max(PACKING).max(if w == 16.0 { (2.0 * own).min((3072.0 * rows).max(1073741824.0)) } else { 0.0 })
}
/// V^H V of k reflectors with n rows: two k x k blocks, and one for each halving.
fn gram(w: f64, n: f64, k: f64) -> f64 {
    w * k * k * (3.0 + (n / 4096.0).max(1.0).log2().ceil())
}
/// `geqp3`, beside the copy of A it works in: two n x b blocks, the column brought up to date, nine numbers a column.
fn pivoted(w: f64, m: f64, n: f64) -> f64 {
    let b = m.min(n).min(48.0);
    2.0 * w * n * b + w * (m + n + b) + 56.0 * n + PACKING + product(w, m, b, n)
}
/// What a `PivotedQr` keeps: A's copy, the reflectors' factors, the order, the columns' exponents (twice while they are put in order).
fn kept(w: f64, m: f64, n: f64) -> f64 {
    w * (m * n + m.min(n)) + 16.0 * n
}
/// `apply_q` to s columns: a block of b reflectors twice, T, and b x s numbers.
fn applied(w: f64, m: f64, k: f64, s: f64) -> f64 {
    let b = k.min(if k <= 400.0 { 32.0 } else if k <= 1000.0 { 64.0 } else { 96.0 });
    2.0 * w * m * b + 2.0 * w * b * b + gram(w, m, b) + w * b * s + PACKING + product(w, b, m, s).max(product(w, m, b, s))
}
/// `Rz`'s reflectors applied to s columns, or, for s = r, `tzrzf`: a block n x 32, 32 x s numbers.
fn turned(w: f64, n: f64, k: f64, s: f64) -> f64 {
    let b = k.min(32.0);
    w * n * b + 2.0 * w * b * b + gram(w, n, b) + w * b * s + PACKING + product(w, b, n, s).max(product(w, n, b, s))
}
/// A solution for s right-hand sides; `least`: of least norm.
fn solved(w: f64, m: f64, n: f64, s: f64, least: bool) -> Need {
    let (a, b, x, k) = (w * m * n, w * m * s, w * n * s, m.min(n));
    // (a complex argument is copied into numbers of its own kind)
    let copies = if w == 16.0 { a + b } else { 0.0 };
    let (mut factors, mut making) = (kept(w, m, n), pivoted(w, m, n));
    let mut solving = applied(w, m, k, s);
    if least {
        // (T and Z: r^2 + (n - r) r numbers; T by columns, r^2, for the solutions; below, the part of y that Z turns, twice)
        let decomposition = w * k * (n + 1.0) + 8.0 * k;
        making = making.max(decomposition + turned(w, n, k, k));
        factors += decomposition + w * k * k;
        solving = solving.max(x + turned(w, n, k, s));
    }
    // (B's copy and x, their exponents and norms, a block of the triangular solve; and all of it once more for the
    // columns that are solved again, lower, when x overflows on the way; the exponents' own sums, `true_norms`)
    let solving = 2.0 * (b + x + 24.0 * s) + solving.max(w * 64.0 * s + PACKING + product(w, k, 64.0, s)) + w * (n + 2.0 * m) + 96.0 * (n + 1.0);
    Need { work: PACKING + copies + making.max(factors + solving).max(kept(w, m, n) + pivoted(w, m, n)) + x, largest: largest(w, a.max(b).max(x).max(w * k * n), m.max(n)), results: x + 32.0 }
}
fn width(complex: f64) -> f64 {
    if complex == 0.0 { 8.0 } else { 16.0 }
}

fn gelsy<T: Entry>(call: &mut Call) -> Result<(), i32> {
    let [m, n, s, _, cond] = call.numbers()?;
    let (m, n, s) = (m as usize, n as usize, s as usize);
    let b = matrix::<T>(call, 1, m, s)?;
    let a = matrix::<T>(call, 0, m, n)?;
    let r = scipy_lstsq_gelsy(&a, &b, Some(cond), &stop).map_err(code)?;
    drop((a, b));
    give(call, r.x)?;
    call.give_f64s(vec![r.rank as f64])
}
/// SciPy's `lstsq` with the driver 'gelsy'.  Arrays: a, b.  Numbers: rows, columns, right-hand sides, 1 for complex entries,
/// cond.  Results: x, [rank].
pub const GELSY: Kernel = Kernel {
    name: "cod_lstsq_gelsy",
    what: "The least-squares solution",
    need: |x, _| {
        let &[m, n, s, complex, _] = x else { return Need::default() };
        solved(width(complex), m, n, s, true)
    },
    run: |call| if call.numbers.get(3) == Some(&0.0) { gelsy::<f64>(call) } else { gelsy::<C64>(call) },
};

fn matlab<T: Entry>(call: &mut Call) -> Result<(), i32> {
    let [m, n, s, _, least, given, tol] = call.numbers()?;
    let (m, n, s) = (m as usize, n as usize, s as usize);
    let b = matrix::<T>(call, 1, m, s)?;
    let a = matrix::<T>(call, 0, m, n)?;
    let (x, warning) = if least == 0.0 { matlab_mldivide(&a, &b, &stop) } else { matlab_lsqminnorm(&a, &b, (given != 0.0).then_some(tol), &stop) }.map_err(code)?;
    drop((a, b));
    give(call, x)?;
    call.give_f64s(warning.map_or(vec![], |w| vec![w.rank as f64, w.tol]))
}
/// MATLAB's `A\B` for a rectangular A, and `lsqminnorm`.  Arrays: A, B.  Numbers: rows, columns, right-hand sides, 1 for complex
/// entries, 1 for the solution of least norm, 1 if a tolerance is given (for that one), it.  Results: X; and what a warning says
/// of the rank, [rank, tolerance], or nothing.
pub const MATLAB: Kernel = Kernel {
    name: "cod_lstsq_matlab",
    what: "The least-squares solution",
    need: |x, _| {
        let &[m, n, s, complex, least, ..] = x else { return Need::default() };
        solved(width(complex), m, n, s, least != 0.0)
    },
    run: |call| if call.numbers.get(3) == Some(&0.0) { matlab::<f64>(call) } else { matlab::<C64>(call) },
};

fn qr<T: Entry>(call: &mut Call) -> Result<(), i32> {
    let [m, n, _, economy, ties] = call.numbers()?;
    let a = matrix::<T>(call, 0, m as usize, n as usize)?;
    let f = if ties == 0.0 { scipy_qr(&a, economy != 0.0, &stop) } else { matlab_qr(&a, economy != 0.0, &stop) }.map_err(code)?;
    drop(a);
    give(call, f.q)?;
    give(call, f.r)?;
    call.give_u32s(f.p)
}
/// MATLAB's `[Q, R, p] = qr(A)`, and SciPy's `qr` with pivoting.  Array: A.  Numbers: rows, columns, 1 for complex entries, 1 for
/// "econ", 1 if norms within 1e-12 of the largest count as equal (MATLAB's).  Results: Q, R, and the columns' order, from 0.
pub const QR: Kernel = Kernel {
    name: "cod_lstsq_qr",
    what: "The QR factorization",
    need: |x, _| {
        let &[m, n, complex, economy, _] = x else { return Need::default() };
        let (w, k) = (width(complex), m.min(n));
        let j = if economy == 0.0 { m } else { k };
        let (a, q, r) = (w * m * n, w * m * j, w * j * n);
        let copy = if w == 16.0 { a } else { 0.0 };
        // (Q is made from the last block to the first: the copies of a complex product's factors are made anew for each, a little
        // larger, beside the holes of the ones before; and Q or R once more, as numbers)
        let b = k.min(96.0);
        let again = if w == 16.0 { q.max(r) + 2.0 * product(w, b, m, j).max(product(w, m, b, j)) } else { 0.0 };
        Need {
            work: PACKING + copy + kept(w, m, n) + pivoted(w, m, n).max(q + applied(w, m, k, j) + r + again + 8.0 * n),
            largest: largest(w, a.max(q).max(r), m.max(n)),
            results: q + r + 4.0 * n,
        }
    },
    run: |call| if call.numbers.get(2) == Some(&0.0) { qr::<f64>(call) } else { qr::<C64>(call) },
};
