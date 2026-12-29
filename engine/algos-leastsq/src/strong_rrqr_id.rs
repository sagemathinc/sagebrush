//! Interpolative decompositions (engine/algo-leastsq-strong-rrqr-id), for lib/_packs/leastsq_strong_rrqr_id.py.

use algohost::*;
use strong_rrqr::{front, Mat, RqError, Scalar, C64};

fn code(e: RqError) -> i32 {
    match e {
        RqError::Cancelled => STOPPED,
        // (the lengths are bounded in Python, so an array too large is one that the memory has no room for)
        RqError::TooLarge => MEMORY,
        RqError::NotFinite => own(0),
        RqError::Tolerance => own(1),
        RqError::Rank => own(2),
        RqError::Range => own(3),
        RqError::Overflow => own(4),
        RqError::Shape | RqError::Factor | RqError::Index => HOST,
    }
}

/// An entry as the host's arrays have it.
trait Entry: Scalar {
    fn from_host(x: Vec<f64>) -> Result<Vec<Self>, i32>;
    fn to_host(x: Vec<Self>) -> Result<Vec<f64>, i32>;
}
impl Entry for f64 {
    fn from_host(x: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(x)
    }
    fn to_host(x: Vec<f64>) -> Result<Vec<f64>, i32> {
        Ok(x)
    }
}
impl Entry for C64 {
    fn from_host(x: Vec<f64>) -> Result<Vec<C64>, i32> {
        let mut y = Vec::new();
        y.try_reserve_exact(x.len() / 2).map_err(|_| MEMORY)?;
        y.extend(x.chunks_exact(2).map(|z| C64::new(z[0], z[1])));
        Ok(y)
    }
    fn to_host(x: Vec<C64>) -> Result<Vec<f64>, i32> {
        let mut y = Vec::new();
        y.try_reserve_exact(2 * x.len()).map_err(|_| MEMORY)?;
        x.iter().for_each(|z| y.extend([z.re, z.im]));
        Ok(y)
    }
}
fn matrix<T: Entry>(call: &mut Call, m: f64, n: f64) -> Result<Mat<T>, i32> {
    Mat::new(m as usize, n as usize, T::from_host(call.f64s(0)?)?).map_err(code)
}

// What the calls need.  Bytes: s for an entry (8, or 16 if complex), 4 for an index.  `a` is the host's array and not counted;
// a complex one is copied into entries, 16 m n, and then dropped.  In all of them A's scaled copy is s m n.

/// engine/nd's scratch.
const SCRATCH: f64 = 8.0 * (96.0 * 256.0 + 256.0 * 512.0);

/// The buffers of products of m x k and k x n matrices with k up to `k` (scalar.rs, `gemm`): the scratch, and if complex the real forms of
/// A (2 m k numbers), of h of B's columns (4 k h) and of as many of C's (2 m h), where h is at most n and max(24, 2^25 / (4 m k)).
fn product(s: f64, m: f64, n: f64, k: f64) -> f64 {
    if s == 8.0 || m * n * k == 0.0 {
        return SCRATCH;
    }
    let most = 2f64.powi(23);
    SCRATCH + 16.0 * m * k + 32.0 * (n * k).min((24.0 * k).max(most / m)) + 16.0 * (m * n).min((24.0 * m).max(most))
}
/// `partial` (qrcp.rs): perm and flagged (4 n each), tau, the norms (5 of 8 n), F and F^H (n x nb), tmp (m + n + nb), and the product V F^H.
fn partial(s: f64, m: f64, n: f64) -> f64 {
    let nb = m.min(n).min(48.0);
    48.0 * n + s * (m.min(n) + 2.0 * n * nb + m + n + nb) + product(s, m, n, nb)
}
/// `factor` (core.rs) beside the matrix it works in, for at most k columns.  After `partial`, of which perm and tau stay: R11; `State`
/// (W, k (n - k); R11^-1, k^2; two norms); in `fresh` a copy of R11, the exponents and in `solve_upper` up to 48 rows of W; `keep`'s copies of R11, of the
/// rest, m (n - k), and of perm; in `swap` a column, the rotations (at most 24 k) and three of length k.  Together
/// s (4 k^2 + k (n - k) + m (n - k)) and vectors, which is convex in k, so largest at an end of 0..k.  Then the estimate's two vectors.
fn factor(s: f64, m: f64, n: f64, k: f64) -> f64 {
    let at = |k: f64| s * (4.0 * k * k + (k + m) * (n - k));
    let vectors = 40.0 * n + 40.0 * k + s * (k.min(48.0) * n + 2.0 * m + n + 4.0 * k);
    partial(s, m, n).max(at(0.0).max(at(k)) + vectors + product(s, m.max(k), n, k.min(48.0)))
}

/// `idx` and `proj` of an interpolative decomposition A[:, idx[k..]] ~ A[:, idx[..k]] proj.  Array: A by columns, a complex entry as two
/// numbers.  Numbers: rows, columns, 1 if complex, eps_or_k (under 1 a tolerance, from 1 on a rank).
/// Results: idx, proj by columns, as A is (complex: with a last axis of 2).
pub const DECOMP: Kernel = Kernel {
    name: "strong-rrqr-id",
    what: "the interpolative decomposition",
    need: |x, _| {
        let &[m, n, complex, eps_or_k] = x else { return Need::default() };
        let (s, most) = (8.0 + 8.0 * complex, m.min(n));
        let k = if eps_or_k >= 1.0 { eps_or_k.floor().min(most) } else { most };
        let half = k.min((n / 2.0).ceil());
        Need {
            work: 16.0 * complex * m * n + s * m * n + factor(s, m, n, k) + 4.0 * n,
            // (R11^-1 and W are no larger than A, as k <= m)
            largest: (s * m * n).max(most.min(48.0) * s * n).max(s * (m + n + 48.0)).max(product(s, m, n, most.min(48.0))),
            results: 4.0 * n + s * half * (n - half),
        }
    },
    run: |call| {
        let [_, _, complex, ..] = call.numbers::<4>()?;
        if complex == 1.0 { decomp::<C64>(call) } else { decomp::<f64>(call) }
    },
};
fn decomp<T: Entry>(call: &mut Call) -> Result<(), i32> {
    let [m, n, _, eps_or_k] = call.numbers()?;
    let a = matrix::<T>(call, m, n)?;
    let (idx, t) = front::scipy_idx_proj(a, eps_or_k, &stop).map_err(code)?;
    let shape = [t.cols(), t.rows(), 2];
    call.give_u32s(idx)?;
    call.give(Array::F64(T::to_host(t.into_data())?), &shape[..if T::COMPLEX { 3 } else { 2 }])
}

/// The number of leading |R_kk| > eps |R_11| in QR with column pivoting.  Array: A as above.  Numbers: rows, columns, 1 if complex, eps.
/// Result: that number.
pub const RANK: Kernel = Kernel {
    name: "strong-rrqr-id-rank",
    what: "the rank",
    need: |x, _| {
        let &[m, n, complex, _] = x else { return Need::default() };
        let s = 8.0 + 8.0 * complex;
        Need { work: 16.0 * complex * m * n + s * m * n + partial(s, m, n), largest: (s * m * n).max(m.min(n).min(48.0) * s * n).max(s * (m + n + 48.0)).max(product(s, m, n, m.min(n).min(48.0))), results: 8.0 }
    },
    run: |call| {
        let [m, n, complex, eps] = call.numbers()?;
        let k = if complex == 1.0 {
            front::scipy_estimate_rank(&matrix::<C64>(call, m, n)?, eps, &stop)
        } else {
            front::scipy_estimate_rank(&matrix::<f64>(call, m, n)?, eps, &stop)
        };
        call.give_f64s(vec![k.map_err(code)? as f64])
    },
};

/// The 2-norm from below, by the power method.  Array: A as above.  Numbers: rows, columns, 1 if complex, the steps, a seed.  Result: the norm.
pub const NORM: Kernel = Kernel {
    name: "strong-rrqr-id-norm",
    what: "the spectral norm",
    need: |x, _| {
        let &[m, n, complex, ..] = x else { return Need::default() };
        let s = 8.0 + 8.0 * complex;
        Need { work: 16.0 * complex * m * n + s * (m * n + m + n), largest: s * (m * n).max(m).max(n), results: 8.0 }
    },
    run: |call| {
        let [m, n, complex, its, seed] = call.numbers()?;
        let (its, seed) = (its as usize, seed as u64);
        let x = if complex == 1.0 {
            front::scipy_estimate_spectral_norm(&matrix::<C64>(call, m, n)?, its, seed, &stop)
        } else {
            front::scipy_estimate_spectral_norm(&matrix::<f64>(call, m, n)?, its, seed, &stop)
        };
        call.give_f64s(vec![x.map_err(code)?])
    },
};
