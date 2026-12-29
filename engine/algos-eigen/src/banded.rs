//! Banded and tridiagonal systems and eigenvalues (engine/algo-eigen-banded), for lib/_packs/eigen_banded.py.
//! The pack's refined, periodic, bordered and block solvers and its inverses aren't bound: nothing public calls them.
//!
//! Band arrays come as NumPy has them, a row for each diagonal: a[i, j] is at [ku + i - j, j] (`scipy.linalg.solve_banded`), a
//! symmetric matrix's at [w + i - j, j] (upper) or [i - j, j] (lower).  Right-hand sides are k rows of n numbers, one after another.

use algohost::*;
use sagebrush_la_banded::{
    eigenvalues_in, sturm_count, BandChol, BandLu, BandMatrix, Error, Factor, SpdTri, SymBand, Trans, TriLu, Tridiag,
};

/// The pack's errors for `eigen_banded._call`; 3 + i: the pivot i of a matrix that isn't positive definite.
fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge => MEMORY,
        Error::NonFinite { .. } => own(0),
        Error::ZeroPivot { .. } => own(1),
        Error::Overflow => own(2),
        Error::NotPositiveDefinite { index } => own(3 + index as u32),
        // (the binding's shapes are right, and the solvers bound here have no other error)
        _ => HOST,
    }
}

/// Memory for `len` numbers.
fn zeros(len: usize) -> Result<Vec<f64>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| MEMORY)?;
    v.resize(len, 0.0);
    Ok(v)
}

/// Every so many numbers of a plain loop the host is asked: a few milliseconds.
const STEP: usize = 1 << 20;

/// `f(j)` for the columns j of `rows` numbers each, asking in between.
fn each_column(n: usize, rows: usize, mut f: impl FnMut(usize)) -> Result<(), i32> {
    let some = (STEP / rows.max(1)).max(1);
    for from in (0..n).step_by(some) {
        if stop() {
            return Err(STOPPED);
        }
        (from..n.min(from.saturating_add(some))).for_each(&mut f);
    }
    Ok(())
}

/// A bandwidth of a matrix of order n: diagonals outside it don't count.
fn cut(n: usize, w: f64) -> usize {
    (w as usize).min(n.saturating_sub(1))
}

/// The band matrix of a row for each diagonal, `ku` above the main one, and the array given back.
fn band(ab: &[f64], n: usize, kl: f64, ku: f64) -> Result<BandMatrix, i32> {
    if ab.len() as f64 != n as f64 * (kl + ku + 1.0) {
        return Err(HOST);
    }
    let (l, u) = (cut(n, kl), cut(n, ku));
    let (rows, first) = (l + u + 1, ku as usize - u);
    let mut a = zeros(n * rows)?;
    each_column(n, rows, |j| {
        for r in 0..rows {
            a[j * rows + r] = ab[(first + r) * n + j];
        }
    })?;
    BandMatrix::from_columns(n, n, l, u, a).map_err(code)
}

/// The place of a[j + d, j] = a[j, j + d] of a symmetric matrix in its array with w diagonals beside the main one.
fn place(n: usize, w: usize, lower: bool, j: usize, d: usize) -> usize {
    if lower { d * n + j } else { (w - d) * n + j + d }
}

/// The symmetric matrix of such an array.
fn symmetric(ab: &[f64], n: usize, w: f64, lower: bool) -> Result<SymBand, i32> {
    if ab.len() as f64 != n as f64 * (w + 1.0) {
        return Err(HOST);
    }
    let (all, w) = (w as usize, cut(n, w));
    let mut a = zeros(n * (w + 1))?;
    each_column(n, w + 1, |j| {
        for d in 0..=w.min(n - 1 - j) {
            a[j * (w + 1) + d] = ab[place(n, all, lower, j, d)];
        }
    })?;
    SymBand::from_columns(n, w, a).map_err(code)
}

/// Put a symmetric band matrix into the places of `ab`; the unused ones keep what they have, as LAPACK's do.
fn put(l: &SymBand, ab: &mut [f64], w: f64, lower: bool) -> Result<(), i32> {
    let (n, from) = (l.order(), l.as_lower());
    let (all, w) = (w as usize, l.bandwidth());
    each_column(n, w + 1, |j| {
        for d in 0..=w.min(n - 1 - j) {
            ab[place(n, all, lower, j, d)] = from[j * (w + 1) + d];
        }
    })
}

/// The heap grows by whole pages for each large array, and what is left of the last page may be too small for the next one: a page
/// for each array that a call holds at once, at most 24.
const PAGES: f64 = 24.0 * 65536.0;

/// What the band LU of order n takes with its matrix, and its largest array.
fn lu_bytes(n: f64, kl: f64, ku: f64) -> (f64, f64) {
    let (kl, ku) = (kl.min(n - 1.0).max(0.0), ku.min(n - 1.0).max(0.0));
    (8.0 * n * (3.0 * kl + 2.0 * ku + 2.0) + 4.0 * n, 8.0 * n * (2.0 * kl + ku + 1.0))
}

/// The three diagonals of a tridiagonal matrix's band array.
fn tridiagonal(ab: &[f64], n: usize) -> Result<Tridiag, i32> {
    if n == 0 || ab.len() != 3 * n {
        return Err(HOST);
    }
    let part = |from: usize, len: usize| -> Result<Vec<f64>, i32> {
        let mut v = zeros(len)?;
        v.copy_from_slice(&ab[from..from + len]);
        Ok(v)
    };
    Tridiag::new(part(2 * n, n - 1)?, part(n, n)?, part(1, n - 1)?).map_err(code)
}

/// a x = b, a banded.  Arrays: a, b.  Numbers: n, the diagonals below and above the main one, k.  Result: x.
pub const SOLVE: Kernel = Kernel {
    name: "banded_solve",
    what: "A banded system",
    // (the matrix and its factors; tridiagonal: four diagonals and the interchanges; x takes b's place)
    need: |x, _| {
        let &[n, kl, ku, k] = x else { return Need::default() };
        let (work, largest) = if kl == 1.0 && ku == 1.0 { (33.0 * n, 8.0 * n) } else { lu_bytes(n, kl, ku) };
        Need { work: PAGES + work, largest, results: 8.0 * n * k }
    },
    run: |call| {
        let [n, kl, ku, k] = call.numbers()?;
        let (size, ab, mut b) = (n as usize, call.f64s(0)?, call.f64s(1)?);
        if kl == 1.0 && ku == 1.0 {
            let a = tridiagonal(&ab, size)?;
            drop(ab);
            TriLu::new(a, &stop).and_then(|f| f.solve(&mut b, Trans::No, &stop)).map_err(code)?;
        } else {
            let a = band(&ab, size, kl, ku)?;
            drop(ab);
            let f = BandLu::new(&a, &stop).map_err(code)?;
            drop(a);
            f.solve(&mut b, Trans::No, &stop).map_err(code)?;
        }
        call.give(Array::F64(b), &[k as usize, size])
    },
};

/// a x = b, a symmetric positive definite and banded.  Arrays: a, b.  Numbers: n, the diagonals beside the main one, 1 for the
/// lower ones, k.  Result: x.
pub const SOLVE_DEFINITE: Kernel = Kernel {
    name: "banded_solve_definite",
    what: "A positive definite banded system",
    // (the matrix and its factor; tridiagonal: two diagonals)
    need: |x, _| {
        let &[n, w, _, k] = x else { return Need::default() };
        let one = 8.0 * n * (w.min(n - 1.0) + 1.0);
        Need { work: PAGES + 2.0 * one, largest: one, results: 8.0 * n * k }
    },
    run: |call| {
        let [n, w, lower, k] = call.numbers()?;
        let (size, lower, ab, mut b) = (n as usize, lower == 1.0, call.f64s(0)?, call.f64s(1)?);
        if w == 1.0 && size > 1 {
            if ab.len() != 2 * size {
                return Err(HOST);
            }
            let (mut d, mut e) = (zeros(size)?, zeros(size - 1)?);
            d.copy_from_slice(&ab[place(size, 1, lower, 0, 0)..][..size]);
            e.copy_from_slice(&ab[place(size, 1, lower, 0, 1)..][..size - 1]);
            drop(ab);
            SpdTri::new(d, e, &stop).and_then(|f| f.solve(&mut b, Trans::No, &stop)).map_err(code)?;
        } else {
            let a = symmetric(&ab, size, w, lower)?;
            drop(ab);
            let f = BandChol::new(&a, &stop).map_err(code)?;
            drop(a);
            f.solve(&mut b, Trans::No, &stop).map_err(code)?;
        }
        call.give(Array::F64(b), &[k as usize, size])
    },
};

/// The Cholesky factor of a symmetric positive definite band matrix.  Array: a.  Numbers: n, the diagonals beside the main
/// one, 1 for the lower ones.  Result: the factor in a's places.
pub const CHOLESKY: Kernel = Kernel {
    name: "banded_cholesky",
    what: "The Cholesky factor of a banded matrix",
    need: |x, len| {
        let (&[n, w, _], &[given]) = (x, len) else { return Need::default() };
        let one = 8.0 * n * (w.min(n - 1.0) + 1.0);
        Need { work: PAGES + 2.0 * one, largest: one, results: 8.0 * given }
    },
    run: |call| {
        let [n, w, lower] = call.numbers()?;
        let (n, mut ab) = (n as usize, call.f64s(0)?);
        let a = symmetric(&ab, n, w, lower == 1.0)?;
        let f = BandChol::new(&a, &stop).map_err(code)?;
        drop(a);
        put(f.factor(), &mut ab, w, lower == 1.0)?;
        call.give(Array::F64(ab), &[w as usize + 1, n])
    },
};

/// u' u x = b, u upper triangular and banded (from a Cholesky factor).  Arrays: u, b.  Numbers: n, the diagonals below the main
/// one (0; 1 where complex numbers are pairs of real ones), those above, 1 if the array is u' (then none below), k.  Result: x.
pub const CHO_SOLVE: Kernel = Kernel {
    name: "banded_cho_solve",
    what: "A banded system with its Cholesky factor",
    need: |x, _| {
        let &[n, kl, ku, _, k] = x else { return Need::default() };
        let (work, largest) = lu_bytes(n, kl, ku);
        Need { work: PAGES + work, largest, results: 8.0 * n * k }
    },
    run: |call| {
        let [n, kl, w, lower, k] = call.numbers()?;
        let (size, ab, mut b) = (n as usize, call.f64s(0)?, call.f64s(1)?);
        let u = if lower == 1.0 {
            if ab.len() as f64 != n * (w + 1.0) {
                return Err(HOST);
            }
            let w = cut(size, w);
            let mut a = zeros(size * (w + 1))?;
            each_column(size, w + 1, |j| {
                for d in 0..=w.min(j) {
                    a[j * (w + 1) + w - d] = ab[d * size + j - d];
                }
            })?;
            BandMatrix::from_columns(size, size, 0, w, a).map_err(code)?
        } else {
            band(&ab, size, kl, w)?
        };
        drop(ab);
        // (a triangular matrix is its own LU factorization)
        let f = BandLu::new(&u, &stop).map_err(code)?;
        drop(u);
        f.solve(&mut b, Trans::Yes, &stop).and_then(|()| f.solve(&mut b, Trans::No, &stop)).map_err(code)?;
        call.give(Array::F64(b), &[k as usize, size])
    },
};

/// Eigenvalues of a symmetric tridiagonal matrix, ascending.  Arrays: its diagonal, n numbers, and the n - 1 beside it.
/// Numbers: 0 and an interval lo, hi: those in (lo, hi]; or 1 and the first and the last one's number, from 0.  Result: they.
pub const EIGENVALUES: Kernel = Kernel {
    name: "tridiagonal_eigenvalues",
    what: "Eigenvalues of a tridiagonal matrix",
    // (the scaled matrix, and all eigenvalues at most)
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: PAGES + 24.0 * n, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [by_number, lo, hi] = call.numbers()?;
        let (d, e) = (call.f64s(0)?, call.f64s(1)?);
        if by_number != 1.0 {
            return call.give_f64s(eigenvalues_in(&d, &e, lo, hi, &stop).map_err(code)?);
        }
        let (first, last) = (lo as usize, hi as usize);
        if first > last || last >= d.len() {
            return Err(HOST);
        }
        // an interval with these and hardly any others: every eigenvalue is within 3 times the largest entry
        let size = d.iter().chain(&e).fold(0.0f64, |m, v| m.max(v.abs()));
        // (all are 0, and no interval around them is narrow enough to count in)
        if size == 0.0 {
            return call.give_f64s(zeros(last - first + 1)?);
        }
        let end = (3.0 * size).clamp(f64::MIN_POSITIVE, f64::MAX);
        let count = |x: f64| sturm_count(&d, &e, x, &stop).map_err(code);
        // its lower end: at most `first` eigenvalues up to it; the upper one: at least `last` + 1
        let narrow = |wanted: usize, upper: bool| -> Result<f64, i32> {
            let (mut a, mut z) = (-end, end);
            while z - a > 4.0 * f64::EPSILON * size {
                let mid = a / 2.0 + z / 2.0;
                if mid <= a || mid >= z {
                    break;
                }
                let c = count(mid)?;
                if c == wanted {
                    return Ok(mid);
                }
                if c < wanted { a = mid } else { z = mid }
            }
            Ok(if upper { z } else { a })
        };
        let (a, z) = (narrow(first, false)?, narrow(last + 1, true)?);
        let skip = first - count(a)?.min(first);
        let mut w = eigenvalues_in(&d, &e, a, z, &stop).map_err(code)?;
        w.drain(..skip.min(w.len()));
        w.truncate(last - first + 1);
        if w.len() != last - first + 1 {
            return Err(HOST);
        }
        call.give_f64s(w)
    },
};
