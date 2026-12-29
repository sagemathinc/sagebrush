//! Angles between subspaces and the polar decomposition (engine/algo-linear-subspace), for lib/_packs/linear_subspace.py.
//!
//! A matrix comes column by column in float64; a complex one has the real and the imaginary part of each entry in turn.

use algohost::*;
use la_subspace::{more, polar, singular_values, svd as decomposed, How, Mat, Method, PolarSide, Scalar, SvdError, Vectors, C64};

fn code(e: SvdError) -> i32 {
    match e {
        SvdError::Cancelled => STOPPED,
        SvdError::TooLarge => MEMORY,
        SvdError::NotFinite => own(0),
        SvdError::Shape => own(1),
        SvdError::NoConvergence => own(2),
        // (other functions' of the pack)
        SvdError::Empty | SvdError::Range => HOST,
    }
}

/// Numbers of the matrix's kind from the host's, and back; a real matrix isn't copied.
trait Number: Scalar {
    fn read(v: Vec<f64>) -> Result<Vec<Self>, i32>;
    fn write(v: Vec<Self>) -> Result<Vec<f64>, i32>;
}
impl Number for f64 {
    fn read(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
    fn write(v: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(v)
    }
}
impl Number for C64 {
    fn read(v: Vec<f64>) -> Result<Vec<C64>, i32> {
        let mut z = Vec::new();
        z.try_reserve_exact(v.len() / 2).map_err(|_| MEMORY)?;
        z.extend(v.chunks_exact(2).map(|x| C64::new(x[0], x[1])));
        Ok(z)
    }
    fn write(z: Vec<C64>) -> Result<Vec<f64>, i32> {
        let mut v = Vec::new();
        v.try_reserve_exact(2 * z.len()).map_err(|_| MEMORY)?;
        v.extend(z.iter().flat_map(|z| [z.re, z.im]));
        Ok(v)
    }
}
fn matrix<T: Number>(call: &mut Call, i: usize, rows: usize, cols: usize) -> Result<Mat<T>, i32> {
    let v = call.f64s(i)?;
    Mat::new(rows, cols, T::read(v)?).map_err(code)
}

// What a call needs.  Each function below follows the pack's function of a like name: what is held at the same time at each
// of its steps, in bytes, for entries of z bytes (8 or 16).  An array left out has at most a few numbers for each row
// or column: FEW counts them.  What `Ctx` keeps (the pieces of a complex product, the engine's room for packing) is counted once a
// decomposition, each at its largest.

/// The engine's room for packing (engine/nd/src/gemm.rs, `scratch_len`), unless every product is a small one (scalar.rs,
/// `small`), which goes without.  Two `Ctx` at once have one each; and twice more, since every decomposition gives its room back
/// and the next asks anew, when something smaller may lie in the hole (with two, 1 call in 30 near 4 MB was refused halfway).
fn packing(terms: f64) -> f64 {
    if terms > 2000.0 { 4.0 * 8.0 * (96.0 * 256.0 + 256.0 * 512.0) } else { 0.0 }
}
const FEW: f64 = 400.0;

/// The buffers of a product m x n x k (scalar.rs, `gemm`): the three copies of a complex one, whose n goes in pieces of at most
/// 2^25 / (m k) columns or 96, and the second summand of each halving for a k over 2^14.
fn product(z: f64, m: f64, n: f64, k: f64) -> [f64; 4] {
    const LONG: f64 = 16384.0;
    let h = k.min(LONG);
    let halves = if k > LONG { z * m * n * (k / LONG).log2().ceil() } else { 0.0 };
    if z == 8.0 || m * n * k == 0.0 {
        return [0.0, 0.0, 0.0, halves];
    }
    let piece = if k > LONG { n } else { n.min((33554432.0 / (m * k)).max(96.0)) };
    [16.0 * m * h, 32.0 * (n * h).min((96.0 * h).max(33554432.0 / m)), 16.0 * m * piece, halves]
}
fn both(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    std::array::from_fn(|i| a[i].max(b[i]))
}
/// A block of k <= 96 reflectors of `rows` rows with what it does to nc columns (house.rs, `Block`): its arrays, and the products'.
fn block(z: f64, rows: f64, k: f64, nc: f64) -> (f64, [f64; 4]) {
    let k = k.min(96.0);
    (z * k * (2.0 * rows + nc + 2.0 * k), both(both(product(z, k, nc, rows), product(z, rows, nc, k)), product(z, k, k, rows)))
}

/// svd.rs, `svd_scaled` of an m x n matrix by divide and conquer, thin factors or none: the most held, and the factors.
fn svd(z: f64, m: f64, n: f64, factors: bool) -> (f64, f64) {
    let (r, c) = (m.max(n), m.min(n));
    if c == 0.0 {
        return (0.0, 0.0);
    }
    let first = r > c && r >= (if z == 16.0 { c * 17.0 / 9.0 } else { c * 11.0 / 6.0 }).floor();
    // the matrix copied (b), its QR factorization first if it is long, then R (else b itself) reduced, with P beside it
    let (b, square, rows) = (z * r * c, z * c * c, if first { c } else { r });
    let nb = if c <= 32.0 { 1.0 } else if c <= 128.0 { 8.0 } else { 24.0 };
    let reduced = if first { b + 2.0 * square } else { b + square };
    let panels = 3.0 * z * nb * (rows + c);
    let (q, mut kept) = block(z, r, 32.0, c);
    let mut held = (reduced + panels).max(if first { b + q } else { 0.0 });
    kept = if first { kept } else { [0.0; 4] };
    kept = both(kept, product(z, rows, c, 2.0 * nb));
    if factors {
        // bddc.rs: the factors of the bidiagonal matrix (2 c^2 numbers), and at the last merge at most c^2 of their old
        // columns with 2 c^2 for the deflated ones or for the middle matrix's factors
        let inner = 16.0 * c * c;
        held = held.max(reduced + inner + 24.0 * c * (c + 2.0));
        // both sides' reflectors applied
        let ((left, p), (right, s)) = (block(z, rows, 96.0, c), block(z, c, 96.0, c));
        kept = both(kept, both(p, s));
        held = held.max(reduced + inner + z * rows * c + square + left.max(right));
        if first {
            let (q, p) = block(z, r, 96.0, c);
            kept = both(kept, p);
            held = held.max(b + 2.0 * square + b + q);
        }
        return (held + kept.iter().sum::<f64>(), b + square);
    }
    (held + kept.iter().sum::<f64>(), 0.0)
}

/// angles.rs, `basis` of an m x n matrix: by QR, or that kept beside the SVD, or Q after both; the basis is m x min(m, n).
fn basis(z: f64, m: f64, n: f64) -> f64 {
    let a = z * m * n;
    let (most, factors) = svd(z, m, n, true);
    if n > m {
        return most;
    }
    let ((q, p), (o, s)) = (block(z, m, 32.0, n), block(z, m, 96.0, n));
    let new = a + p.iter().sum::<f64>() + q.max(z * n * n + svd(z, n, n, false).0);
    new.max(a + most).max(a + factors + a + o + s.iter().sum::<f64>())
}

/// The principal angles, descending, of the column spaces of two matrices (arrays 0 and 1), their dimensions counted as SciPy
/// does.  Numbers: rows, the columns of each, 1 for complex entries, and for each matrix 1 if it came in single precision
/// (`spanning`).  Result: the angles.
pub const ANGLES: Kernel = Kernel {
    name: "subspace angles",
    what: "The angles between subspaces",
    need: |x, _| {
        let &[m, n, k, complex, single_a, single_b] = x else { return Need::default() };
        let z = 8.0 + 8.0 * complex;
        let (p, q) = (m.min(n), m.min(k));
        let (p, q) = (p.max(q), p.min(q));
        // (a complex matrix is copied into pairs; the bases of both; then `between`: C, and Q^H or S with the singular values
        // of C or S)
        let copies = complex * z * m * (n + k);
        let buffers = both(product(z, p, q, m), product(z, m, q, p)).iter().sum::<f64>();
        let between = z * m * (p + q) + z * p * q + buffers + (z * m * p).max(z * m * q + svd(z, p, q, false).0.max(svd(z, m, q, false).0));
        // (`spanning`: beside both matrices, which `copies` has if they are complex; U stays, at most m x min(m, n))
        let taken = |single: f64, n: f64| if single == 1.0 { svd(z, m, n, true).0 + z * m * m.min(n) } else { 0.0 };
        let most = basis(z, m, n).max(z * m * m.min(n) + basis(z, m, k)).max(between).max(taken(single_a, n)).max(taken(single_b, k));
        Need {
            work: copies + most + packing(m.max(p) * n.max(k).max(p) * n.max(k)) + FEW * (m + n + k),
            largest: (z * m * n.max(k)).max(z * p * p).max(if complex == 1.0 { 16.0 * m * q } else { 0.0 }).max(16.0 * p * (p + 1.0)),
            results: 8.0 * q,
        }
    },
    run: |call| {
        let [m, n, k, complex, single_a, single_b] = call.numbers()?;
        let (m, n, k, single) = (m as usize, n as usize, k as usize, [single_a == 1.0, single_b == 1.0]);
        let theta = if complex == 1.0 { angles::<C64>(call, m, n, k, single) } else { angles::<f64>(call, m, n, k, single) }?;
        call.give_f64s(theta)
    },
};
fn angles<T: Number>(call: &mut Call, m: usize, n: usize, k: usize, single: [bool; 2]) -> Result<Vec<f64>, i32> {
    let (mut a, mut b) = (matrix::<T>(call, 0, m, n)?, matrix::<T>(call, 1, m, k)?);
    for (x, single) in [(&mut a, single[0]), (&mut b, single[1])] {
        if single {
            if let Some(u) = spanning(x)? {
                *x = u;
            }
        }
    }
    more::scipy_subspace_angles(&a, &b, &stop).map_err(code)
}

/// SciPy counts the singular values over max(m, n) eps of the largest, with the eps of the matrix's own precision, and
/// the pack with that of a double.  For a matrix that came in single precision and has fewer that count for float32: the
/// singular vectors of those that do, which stand for it.
fn spanning<T: Scalar>(a: &Mat<T>) -> Result<Option<Mat<T>>, i32> {
    let s = singular_values(a, &stop).map_err(code)?;
    let Some(&first) = s.first() else { return Ok(None) };
    let level = a.rows().max(a.cols()) as f64 * f64::from(f32::EPSILON) * first;
    let count = s.iter().filter(|&&s| s > level).count();
    if count == s.len() {
        return Ok(None);
    }
    let u = decomposed(a, Vectors::Thin, Method::DivideAndConquer, &stop).map_err(code)?.u;
    let mut u = u.ok_or(HOST)?.into_data();
    u.truncate(a.rows() * count);
    Mat::new(a.rows(), count, u).map(Some).map_err(code)
}

/// The polar decomposition of an m x n matrix (array 0): A = P U if the third number is 1, else A = U P.  Numbers: rows,
/// columns, that, 1 for complex entries.  Results: U and P, column by column like A.
pub const POLAR: Kernel = Kernel {
    name: "polar",
    what: "The polar decomposition",
    need: |x, _| {
        let &[m, n, left, complex] = x else { return Need::default() };
        let z = 8.0 + 8.0 * complex;
        let (k, order) = (m.min(n), if left == 1.0 { m } else { n });
        let (a, u, p) = (z * m * n, z * m * n, z * order * order);
        let (most, factors) = svd(z, m, n, true);
        // (polar.rs: the SVD's factors, V^H, U, W^H for the left side, P; then, for complex numbers, each result copied from pairs)
        let buffers = both(product(z, m, n, k), product(z, order, order, k)).iter().sum::<f64>();
        let formed = a + factors + z * n * k + u + left * z * m * k + p + buffers;
        let copied = complex * 2.0 * (u + p);
        Need {
            work: complex * a + (a + most).max(formed).max(copied) + packing(m.max(n).powi(2) * k) + FEW * (m + n),
            largest: a.max(p).max(16.0 * k * (k + 1.0)),
            results: u + p,
        }
    },
    run: |call| {
        let [m, n, left, complex] = call.numbers()?;
        let (m, n) = (m as usize, n as usize);
        let side = if left == 1.0 { PolarSide::Left } else { PolarSide::Right };
        if complex == 1.0 { factors::<C64>(call, m, n, side) } else { factors::<f64>(call, m, n, side) }
    },
};
fn factors<T: Number>(call: &mut Call, m: usize, n: usize, side: PolarSide) -> Result<(), i32> {
    let r = {
        let a = matrix::<T>(call, 0, m, n)?;
        polar(&a, side, How::Svd, &stop).map_err(code)?
    };
    for x in [r.u, r.p] {
        call.give_f64s(T::write(x.into_data())?)?;
    }
    Ok(())
}
