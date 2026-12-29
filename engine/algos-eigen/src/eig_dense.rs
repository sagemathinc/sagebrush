//! Dense eigenproblems (engine/algo-eigen-eig-dense), for lib/_packs/eigen_eig_dense.py.
//!
//! Every matrix is by columns, here and there: NumPy's transpose of what the caller has.  A complex one is float64
//! too, each entry its real and its imaginary part.

use algohost::*;
use eig_dense::{gebal, zgebal, BalanceJob, EigError, EigOpts, Uplo, C64};

fn code(e: EigError) -> i32 {
    match e {
        EigError::Cancelled => STOPPED,
        EigError::NonFinite => own(0),
        EigError::NoConvergence { .. } => own(1),
        EigError::Overflow => own(2),
        EigError::BadArgument => own(3),
        EigError::TooLarge => own(4),
        EigError::BadLength => HOST,
    }
}

fn complex(v: Vec<f64>) -> Vec<C64> {
    v.chunks_exact(2).map(|p| C64::new(p[0], p[1])).collect()
}

fn parts(v: Vec<C64>) -> Vec<f64> {
    let mut out = Vec::with_capacity(2 * v.len());
    v.iter().for_each(|z| out.extend([z.re, z.im]));
    out
}

/// A matrix as a result: a row for each of its columns.
fn give(call: &mut Call, v: Vec<f64>, n: usize) -> Result<(), i32> {
    let row = if n == 0 { 0 } else { v.len() / n };
    call.give(Array::F64(v), &[n, row])
}

/// Eigenvectors in LAPACK's real layout as complex ones, unless they are all real.
fn vectors(v: Vec<f64>, wi: &[f64], n: usize) -> Vec<f64> {
    if wi.iter().all(|&x| x == 0.0) {
        return v;
    }
    let mut out = Vec::with_capacity(2 * v.len());
    let mut j = 0;
    while j < n {
        if wi[j] == 0.0 || j + 1 == n {
            out.extend(v[j * n..(j + 1) * n].iter().flat_map(|&x| [x, 0.0]));
            j += 1;
            continue;
        }
        let (re, im) = v[j * n..(j + 2) * n].split_at(n);
        out.extend(re.iter().zip(im).flat_map(|(&x, &y)| [x, y]));
        out.extend(re.iter().zip(im).flat_map(|(&x, &y)| [x, -y]));
        j += 2;
    }
    out
}

// What the calls need, in float64 numbers beside the given arrays, from the pack's code (its largest moment each).  A
// given complex matrix is copied into the pack's own type and then dropped, so that copy is not counted again.  Results
// are moved out, or turned into float64 when the workspace is gone: less than the largest moment.

/// The packing buffers of engine/nd's product (kept for the instance's next call), and small arrays; twice, since what
/// is kept can split the free memory.
const BUFFERS: f64 = 2.0 * (96.0 * 256.0 + 256.0 * 512.0) + 16384.0;

/// The shifts of a sweep: iparmq's, and at most (n - 3) / 6 of them.
fn shifts(n: f64) -> f64 {
    let most = match n as u32 {
        0..150 => 10.0,
        150..590 => (n / n.log2().round()).max(10.0),
        590..3000 => 64.0,
        3000..6000 => 128.0,
        _ => 256.0,
    };
    most.min(n / 6.0).max(2.0)
}

/// The QR iteration beside H and Z.  Its windows have at most W rows: a third of the matrix where it deflates, and
/// where it sweeps 3 for each real shift or 6 for each complex one.  A window's products need n x W numbers for the
/// result and as many packed, and the window's own matrices W x W; the complex ones, in parts, 5 n W for a product and
/// lists that are kept and may double: 4 n W, and 10 W x W with the windows'.  (A matrix below 49 is iterated in one of 49
/// if it doesn't converge, copied with its Z: 4 x 49 x 49.)
fn iteration(n: f64, z: bool) -> f64 {
    let n = n.max(49.0);
    let w = (n / 3.0 + 1.0).max(if z { 6.0 } else { 3.0 } * shifts(n) + 3.0).min(n);
    9604.0 + if z { 9.0 * n * w + 10.0 * w * w } else { 2.0 * n * w + 4.0 * w * w }
}

/// The reduction to Hessenberg form and Q, beside both: panels of 32 columns; complex products make their whole result.
fn reduction(n: f64, z: bool) -> f64 {
    if z { 2.0 * n * n + 416.0 * n } else { 160.0 * n }
}

/// An array of n x n, with its bytes.
fn square(n: f64, z: bool) -> f64 {
    if z { 16.0 * n * n } else { 8.0 * n * n }
}

fn need(numbers: f64, largest: f64, results: f64) -> Need {
    Need { work: 8.0 * (numbers + BUFFERS), largest, results }
}

/// The largest list of a complex iteration, which may have doubled.
fn largest(n: f64, z: bool) -> f64 {
    if z { (32.0 * n.max(49.0) * (6.0 * shifts(n) + 3.0).max(n / 3.0 + 1.0).min(n.max(49.0))).max(16.0 * n * n) } else { 8.0 * n * n }
}

/// H, Z (if `vectors`) and the iteration or the reduction, whichever is more, with vectors of n.
fn schur_need(n: f64, z: bool, vectors: bool) -> f64 {
    let unit = if z { 2.0 } else { 1.0 };
    unit * n * n * if vectors { 2.0 } else { 1.0 } + iteration(n, z).max(reduction(n, z)) + 24.0 * n
}

/// Eigenvalues and eigenvectors.  Array: the matrix.  Numbers: n, 1 if it is complex, 1 to balance it first, 1 for the
/// left vectors, 1 for the right ones, 1 for the condition numbers of the eigenvalues (with the right vectors).  Results: the eigenvalues
/// (n rows: real part, imaginary part), the left and then the right vectors asked for (a vector a row, real if a real matrix has only
/// real eigenvalues), the condition numbers.
pub const EIG: Kernel = Kernel {
    name: "eig_dense",
    what: "Computing eigenvalues",
    // (beside the iteration: H, Z, the vectors of T, their product with Z and its packed copy of Z, by 64 columns, and the
    // vectors of the other side)
    need: |x, _| {
        let &[n, z, _, left, right, cond] = x else { return Need::default() };
        let (z, unit) = (z == 1.0, if z == 1.0 { 2.0 } else { 1.0 });
        let sides = if cond == 1.0 { 2.0 } else { left + right };
        let after = if sides > 0.0 { (3.0 + sides) * unit * n * n + n * n + if z { 256.0 * n } else { 0.0 } + 24.0 * n } else { 0.0 };
        need(schur_need(n, z, sides > 0.0).max(after), largest(n, z), 16.0 * n * n * (left + right + cond) + 24.0 * n)
    },
    run: |call| {
        let [n, z, balance, left, right, cond] = call.numbers()?;
        let (n, balance, cond) = (n as usize, balance == 1.0, cond == 1.0);
        let options = EigOpts { balance, left: left == 1.0, right: right == 1.0 };
        let a = call.f64s(0)?;
        if z == 1.0 {
            let a = complex(a);
            let (w, vl, vr, c) = if cond {
                let e = eig_dense::zcondeig(&a, n, &stop).map_err(code)?;
                (e.w, None, Some(e.vr), Some(e.c))
            } else {
                let e = eig_dense::zeig(&a, n, options, &stop).map_err(code)?;
                (e.w, e.vl, e.vr, None)
            };
            drop(a);
            call.give(Array::F64(parts(w)), &[n, 2])?;
            for v in [vl, vr].into_iter().flatten() {
                give(call, parts(v), n)?;
            }
            return c.map_or(Ok(()), |c| call.give_f64s(c));
        }
        let (wr, wi, vl, vr, c) = if cond {
            let e = eig_dense::condeig(&a, n, &stop).map_err(code)?;
            (e.wr, e.wi, None, Some(e.vr), Some(e.c))
        } else {
            let e = eig_dense::eig(&a, n, options, &stop).map_err(code)?;
            (e.wr, e.wi, e.vl, e.vr, None)
        };
        drop(a);
        call.give(Array::F64(wr.iter().zip(&wi).flat_map(|(&x, &y)| [x, y]).collect()), &[n, 2])?;
        for v in [vl, vr].into_iter().flatten() {
            give(call, vectors(v, &wi, n), n)?;
        }
        c.map_or(Ok(()), |c| call.give_f64s(c))
    },
};

/// The Schur form A = Z T Z^H, T real with blocks of two or complex as A is.  Array: the matrix.  Numbers: n, 1 if it is
/// complex, 1 for Z.  Results: T, Z.
pub const SCHUR: Kernel = Kernel {
    name: "schur",
    what: "The Schur form",
    need: |x, _| {
        let &[n, z, vectors] = x else { return Need::default() };
        let z = z == 1.0;
        need(schur_need(n, z, vectors == 1.0), largest(n, z), square(n, z) * (1.0 + vectors))
    },
    run: |call| {
        let [n, z, vectors] = call.numbers()?;
        let (n, vectors, a) = (n as usize, vectors == 1.0, call.f64s(0)?);
        let (t, q) = if z == 1.0 {
            let a = complex(a);
            let s = eig_dense::zschur(&a, n, vectors, &stop).map_err(code)?;
            drop(a);
            (parts(s.t), s.z.map(parts))
        } else {
            let s = eig_dense::schur(&a, n, vectors, &stop).map_err(code)?;
            (s.t, s.z)
        };
        give(call, t, n)?;
        q.map_or(Ok(()), |q| give(call, q, n))
    },
};

/// The Hessenberg form A = Q H Q^H.  Array: the matrix.  Numbers: n, 1 if it is complex, 1 for Q.  Results: H, Q.
pub const HESSENBERG: Kernel = Kernel {
    name: "hessenberg",
    what: "The Hessenberg form",
    need: |x, _| {
        let &[n, z, vectors] = x else { return Need::default() };
        let (z, unit) = (z == 1.0, if z == 1.0 { 2.0 } else { 1.0 });
        need(unit * n * n * (1.0 + vectors) + reduction(n, z) + 8.0 * n, square(n, z), square(n, z) * (1.0 + vectors))
    },
    run: |call| {
        let [n, z, vectors] = call.numbers()?;
        let (n, vectors, a) = (n as usize, vectors == 1.0, call.f64s(0)?);
        let (h, q) = if z == 1.0 {
            let a = complex(a);
            let r = eig_dense::zhessenberg(&a, n, vectors, &stop).map_err(code)?;
            drop(a);
            (parts(r.h), r.q.map(parts))
        } else {
            let r = eig_dense::hessenberg(&a, n, vectors, &stop).map_err(code)?;
            (r.h, r.q)
        };
        give(call, h, n)?;
        q.map_or(Ok(()), |q| give(call, q, n))
    },
};

/// Balancing.  Array: the matrix.  Numbers: n, 1 if it is complex, 1 to permute, 1 to scale.  Results: the balanced
/// matrix; LAPACK's `scale` (the factors, and outside the block the row exchanged, from 0); the block's first row and the one after its last.
pub const BALANCE: Kernel = Kernel {
    name: "balance",
    what: "Balancing a matrix",
    need: |x, _| {
        let &[n, z, _, _] = x else { return Need::default() };
        Need { work: square(n, z == 1.0) + 64.0 * n + 1024.0, largest: square(n, z == 1.0), results: square(n, z == 1.0) + 8.0 * n + 16.0 }
    },
    run: |call| {
        let [n, z, permute, scale] = call.numbers()?;
        let (n, mut a) = (n as usize, call.f64s(0)?);
        let job = match (permute == 1.0, scale == 1.0) {
            (false, false) => BalanceJob::None,
            (true, false) => BalanceJob::Permute,
            (false, true) => BalanceJob::Scale,
            _ => BalanceJob::Both,
        };
        let b = if z == 1.0 {
            let mut c = complex(a);
            let b = zgebal(&mut c, n, job, &stop).map_err(code)?;
            a = parts(c);
            b
        } else {
            gebal(&mut a, n, job, &stop).map_err(code)?
        };
        give(call, a, n)?;
        call.give_f64s(b.scale)?;
        call.give_f64s(vec![b.ilo as f64, b.ihi as f64])
    },
};

/// Eigenvalues (ascending) and vectors of a symmetric or Hermitian matrix.  Array: the matrix, of which one triangle is
/// read.  Numbers: n, 1 if it is complex, 1 for the triangle above the diagonal, 1 for the vectors.  Results: the eigenvalues, the vectors (one a row).
pub const EIGH: Kernel = Kernel {
    name: "eigh",
    what: "Computing eigenvalues",
    // (the matrix, and then the larger of: the panels of the reduction; divide and conquer: Z, three matrices of the
    // secular equation, the columns, and their copy to sort them, 6 n x n; the reflectors' product with Z in blocks,
    // whose result is made whole if it is complex)
    need: |x, _| {
        let &[n, z, _, vectors] = x else { return Need::default() };
        let z = z == 1.0;
        let nb = if n >= 1500.0 { 128.0 } else if n >= 600.0 { 64.0 } else { 32.0 };
        let (matrix, panels, back) =
            if z { (2.0, 800.0, 4.0 * n * n + 11.0 * nb * n + 4.0 * nb * nb) } else { (1.0, 260.0, n * n + 4.0 * nb * n + 2.0 * nb * nb) };
        let after = if vectors == 1.0 { (6.0 * n * n + 24.0 * n).max(back) } else { 0.0 };
        need(matrix * n * n + 8.0 * n + after.max(panels * n), square(n, z), square(n, z) * vectors + 8.0 * n)
    },
    run: |call| {
        let [n, z, upper, vectors] = call.numbers()?;
        let (n, vectors, a) = (n as usize, vectors == 1.0, call.f64s(0)?);
        let triangle = if upper == 1.0 { Uplo::Upper } else { Uplo::Lower };
        let (w, v) = if z == 1.0 {
            let a = complex(a);
            let e = eig_dense::zeigh(&a, n, triangle, vectors, &stop).map_err(code)?;
            drop(a);
            (e.w, e.v.map(parts))
        } else {
            let e = eig_dense::eigh(&a, n, triangle, vectors, &stop).map_err(code)?;
            (e.w, e.v)
        };
        call.give_f64s(w)?;
        v.map_or(Ok(()), |v| give(call, v, n))
    },
};

/// Eigenvalues (ascending) and vectors of a symmetric tridiagonal matrix.  Arrays: its diagonal and the one beside it.
/// Number: 1 for the vectors.  Results: the eigenvalues, the vectors (one a row).
pub const TRIDIAGONAL: Kernel = Kernel {
    name: "tridiagonal",
    what: "Computing eigenvalues",
    // (as EIGH without the reduction; the values alone need lists of n)
    need: |x, len| {
        let (&[vectors], &[n, _]) = (x, len) else { return Need::default() };
        if vectors == 1.0 {
            need(6.0 * n * n + 24.0 * n, 8.0 * n * n, 8.0 * n * n + 8.0 * n)
        } else {
            Need { work: 64.0 * n + 1024.0, largest: 8.0 * n, results: 8.0 * n }
        }
    },
    run: |call| {
        let [vectors] = call.numbers()?;
        let (d, e) = (call.f64s(0)?, call.f64s(1)?);
        let (w, v) = eig_dense::tridiag_eig(&d, &e, vectors == 1.0, &stop).map_err(code)?;
        call.give_f64s(w)?;
        v.map_or(Ok(()), |v| give(call, v, d.len()))
    },
};
