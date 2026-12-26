//! Radial basis functions (engine/algo-scattered-rbf), for lib/_packs/scattered_rbf.py.

use algohost::*;
use int_rbf::{evaluate, Error, Input, Kernel as Phi, LocalRbf, Options, Rbf, Smoothing};

/// `STOPPED`, `MEMORY` or `HOST`; or what the pack refuses, as the call's one result, for the Python file to put in
/// words: [a number for the error, and two of its details].
fn refuse(call: &mut Call, e: Error) -> Result<(), i32> {
    let of = |i: Input| match i {
        Input::Points => 0.0,
        Input::Values => 1.0,
        Input::Smoothing => 2.0,
        Input::Evaluation => 3.0,
    };
    let e = match e {
        Error::AtPoint { cause, .. } => *cause,
        e => e,
    };
    let said = match e {
        Error::Cancelled => return Err(STOPPED),
        Error::Memory => return Err(MEMORY),
        Error::NonFinite(i, at) => [0.0, of(i), at as f64],
        Error::EqualPoints(i, j) => [1.0, i as f64, j as f64],
        Error::RankDeficient { rank, columns } => [2.0, rank as f64, columns as f64],
        Error::IllConditioned { condition, bound } => [3.0, condition, bound.unwrap_or(f64::NAN)],
        Error::Range => [4.0, 0.0, 0.0],
        Error::TooManyPoints { most } => [5.0, most as f64, 0.0],
        // (the Python file has checked the rest)
        _ => return Err(HOST),
    };
    call.give_f64s(said.to_vec())
}

fn options(kernel: f64, shape: f64, degree: f64) -> Result<Options, i32> {
    let kernel = *Phi::ALL.get(kernel as usize).ok_or(HOST)?;
    Ok(Options { kernel, shape, degree: Some(degree as i32) })
}

/// What one system of n points takes, all it ever allocates added up (some of it is given back before the rest is asked
/// for).  In numbers of 8 bytes, with k value columns and m monomials (src/system.rs, src/dense.rs of the pack):
/// - K + L, n^2, and K again up to 4096 points;
/// - P twice, its reflectors' factors and order (2 m), a row of it, the estimate of its condition (2 m);
/// - n k for each of: y, a, b's right side, its low part, the best a (5), and m k for b and the best b (2);
/// - the points by columns, box and midpoint (d (n + 2)), two points (2 d), exponents and the best residuals (2 k);
/// - n for each of: smoothing, a column of K, column sums, the condition's two, two of a second residual (7);
/// - the basis's copy: m (d / 2 + 1).
///
/// The buffers of the products (`Work`) are the caller's.
fn system(n: f64, d: f64, k: f64, m: f64) -> f64 {
    let matrices = if n <= 4096.0 { 2.0 } else { 1.0 };
    8.0 * (matrices * n * n + 2.0 * n * m + 5.0 * n * k + 2.0 * m * k + d * (n + 4.0) + 7.0 * n + 2.0 * k + m * (0.5 * d + 6.0))
}

/// The products' buffers: `scratch` (nd's packed blocks, 96 x 256 + 256 x 512, and 128^2), and three that grow, each counted
/// twice since the old one is copied: 64 n, 128 n and n max(128, k) numbers.
fn work(n: f64, k: f64) -> f64 {
    8.0 * (155_648.0 + 16_384.0 + 2.0 * n * (64.0 + 128.0 + k.max(128.0)))
}

/// Its largest array.
fn widest(n: f64, d: f64, k: f64, m: f64) -> f64 {
    8.0 * (n * n).max(n * k.max(128.0)).max(n * m).max(n * d).max(m * k).max(155_648.0)
}

/// The coefficients on all points.  Arrays: the points (n x d), the values (n x k), the smoothing (n).  Numbers: n, d, k, the
/// number of monomials, the kernel (its place in the pack's list), its shape, the degree.  Results: a (n x k), b (m x k),
/// the monomials' shift and scale; or a refusal.
pub const FIT: Kernel = Kernel {
    name: "rbf_fit",
    what: "radial basis function interpolation",
    // One system; the basis (exponents m d and two u32s for each); the order of the points in the search for equal ones (n u32s); a and b by rows, in the units of the
    // values, and once more as results.
    need: |x, _| {
        let &[n, d, k, m, ..] = x else { return Need::default() };
        let results = 8.0 * (n * k + m * k + 2.0 * d);
        Need {
            work: system(n, d, k, m) + work(n, k) + 4.0 * m * (d + 2.0) + 4.0 * n + 2.0 * results,
            largest: widest(n, d, k, m),
            results,
        }
    },
    run: |call| {
        let [n, d, k, m, kernel, shape, degree] = call.numbers()?;
        let (n, d, k, m) = (n as usize, d as usize, k as usize, m as usize);
        let (points, values, smoothing) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let fit = match Rbf::fit(&points, d, &values, Smoothing::Each(&smoothing), &options(kernel, shape, degree)?, &stop) {
            Ok(fit) => fit,
            Err(e) => return refuse(call, e),
        };
        if fit.report().points != n || fit.report().monomials != m {
            return Err(HOST);
        }
        call.give(Array::F64(fit.kernel_coefficients().to_vec()), &[n, k])?;
        call.give(Array::F64(fit.polynomial_coefficients().to_vec()), &[m, k])?;
        call.give_f64s(fit.shift_scale().0.to_vec())?;
        call.give_f64s(fit.shift_scale().1.to_vec())
    },
};

/// Values from the coefficients.  Arrays: the points, a, b, shift and scale (as `rbf_fit` gives them), the evaluation points (q x d).
/// Numbers: as `rbf_fit`, then q.  Result: q x k values; or a refusal.
pub const VALUES: Kernel = Kernel {
    name: "rbf_values",
    what: "radial basis function interpolation",
    // Everything the function is made of, by columns; the basis; four rows of buffers; the values.
    need: |x, _| {
        let &[n, d, k, m, _, _, _, q] = x else { return Need::default() };
        Need {
            work: 8.0 * (n * d + n * k + m * k + 3.0 * d + k + 2.0 * n + 2.0 * m + q * k) + 4.0 * m * (d + 2.0),
            largest: 8.0 * (n * d).max(n * k).max(q * k).max(m * k).max(m * d),
            results: 8.0 * q * k,
        }
    },
    run: |call| {
        let [_, d, k, _, kernel, shape, degree, q] = call.numbers()?;
        let (points, a, b) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let (shift, scale, x) = (call.f64s(3)?, call.f64s(4)?, call.f64s(5)?);
        match evaluate(&points, d as usize, &a, &b, &shift, &scale, &options(kernel, shape, degree)?, &x, &stop) {
            Ok(v) => call.give(Array::F64(v), &[q as usize, k as usize]),
            Err(e) => refuse(call, e),
        }
    },
};

/// Values from the nearest points only.  Arrays: the points, the values, the smoothing, the evaluation points (q x d).  Numbers:
/// as `rbf_fit`, then q and the number of neighbours.  Result: q x k values; or a refusal.
pub const LOCAL: Kernel = Kernel {
    name: "rbf_local",
    what: "radial basis function interpolation",
    // - the pack's copies of points, values and smoothing, n (d + k + 1);
    // - its tree: the points again, n u32s, and at most n / 4 + 1 nodes (a leaf of a split one has 8 points or more) of 12 + 16 d
    //   bytes, in lists that double: each counted four times, what the outgrown ones leave between them included;
    // - for a block of evaluation points, their neighbours (u32s, at most 2^24, or one row) and order;
    // - the search's heap (16 bytes a neighbour) and its list of nodes to visit (a few hundred);
    // - one system at a time, with the points once more by rows and their order; the buffers of an evaluation; the basis; the values.
    need: |x, _| {
        let &[n, d, k, m, _, _, _, q, near] = x else { return Need::default() };
        let block = q.min(16_384.0).min((16_777_216.0 / near.max(1.0)).floor().max(1.0));
        let nodes = 0.25 * n + 1.0;
        Need {
            work: 8.0 * n * (d + k + 1.0)
                + 8.0 * n * d
                + 4.0 * n
                + 4.0 * nodes * (12.0 + 16.0 * d)
                + 4.0 * block * (near + 1.0)
                + 16.0 * near
                + 16_384.0
                + system(near, d, k, m)
                + work(near, k)
                + 8.0 * near * d
                + 4.0 * near
                + 8.0 * (2.0 * near + 2.0 * m + d)
                + 4.0 * m * (d + 2.0)
                + 8.0 * q * k,
            largest: widest(near, d, k, m).max(8.0 * n * d).max(8.0 * n * k).max(8.0 * q * k).max(4.0 * block * near).max(32.0 * nodes * d),
            results: 8.0 * q * k,
        }
    },
    run: |call| {
        let [_, d, k, _, kernel, shape, degree, q, near] = call.numbers()?;
        let options = options(kernel, shape, degree)?;
        let local = {
            let (points, values, smoothing) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
            LocalRbf::new(&points, d as usize, &values, Smoothing::Each(&smoothing), near as usize, &options, &stop)
        };
        let x = call.f64s(3)?;
        match local.and_then(|f| f.eval(&x, &stop)) {
            Ok(v) => call.give(Array::F64(v), &[q as usize, k as usize]),
            Err(e) => refuse(call, e),
        }
    },
};
