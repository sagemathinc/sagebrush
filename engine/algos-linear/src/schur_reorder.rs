//! Schur forms with their eigenvalues in another order (engine/algo-linear-schur-reorder), for
//! lib/_packs/linear_schur_reorder.py.
//!
//! A matrix is n^2 numbers by columns, a complex one n^2 pairs (re, im): the transpose of a NumPy array in C order.

use algohost::*;
use schur_reorder::{Error, Field, Scalar, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::BadLength(_) => HOST,
        Error::NonFinite => own(0),
        Error::NotSchur { .. } => own(1),
        Error::NotUnitary(_) => own(2),
        Error::Refused { .. } => own(3),
        Error::Inaccurate { .. } => own(4),
        Error::Overflow => own(5),
        Error::CutsBlock => own(6),
        // (n^2 numbers that no memory of 32-bit addresses holds; the last two are schur_sorted's, which isn't bound)
        Error::TooLarge => MEMORY,
        Error::ConditionLost(_) | Error::Schur(_) => HOST,
    }
}

fn pairs(v: Vec<f64>) -> Vec<C64> {
    v.chunks_exact(2).map(|z| C64::new(z[0], z[1])).collect()
}
fn numbers<T: Scalar>(v: Vec<T>) -> Vec<f64> {
    let width = 1 + T::COMPLEX as usize;
    let mut out = Vec::with_capacity(width * v.len());
    for x in v {
        let (re, im) = x.parts();
        out.push(re);
        if T::COMPLEX {
            out.push(im);
        }
    }
    out
}

/// The work space that a thread's first large product makes and keeps (engine/nd), a little more than its 1,245,184
/// bytes, and what the lists of the exchanges take.
const FIXED: f64 = 1_400_000.0;
/// The most columns of a factor that a product takes at a time.
const BLOCK: f64 = 256.0;

/// Reorder T, and update Q.  Arrays: T, Q or None for I, a number for each eigenvalue.  Numbers: n, 1 for complex, 1 if the numbers
/// are clusters (the largest first), else those not 0 are selected.  Results: T, Q, the eigenvalues as pairs,
/// [m, backward error, orthogonality, how far an eigenvalue moved].
pub const ORDER: Kernel = Kernel {
    name: "schur-reorder",
    what: "Reordering a Schur form",
    // In numbers of T's type (8 or 16 bytes), b = min(n, 256).  Live together at most: T as it was scaled, sorted and
    // scaled back, W, and either Q W and a copy for the norm of T, or the two copies of `residual`: 5 n^2.  Beside them a
    // product by blocks: the residual (n b), a factor packed in a list that doubles (3 n b with the old one while it
    // grows), the other one (3 b^2), its result (n b).  A window (k <= 67 rows) has 2 n^2 live and takes as much with k
    // for b, and its rows' old numbers, 3 n k in a list that doubles, and two k x k matrices: less than 7 n b + 5 b^2.
    // Complex numbers are copied from pairs, 2 n^2, and back, one matrix at a time, when only the results are left.  The
    // lists with a row for each eigenvalue: under 400 bytes a row.
    need: |x, _| {
        let &[n, complex, _] = x else { return Need::default() };
        let (width, b) = (8.0 + 8.0 * complex, n.min(BLOCK));
        let live = (5.0 + 2.0 * complex) * n * n + 7.0 * n * b + 5.0 * b * b;
        Need {
            work: width * live + 400.0 * n + FIXED,
            largest: (width * n * n).max(2.0 * width * n * b).max(FIXED),
            results: 2.0 * width * n * n + 16.0 * n + 32.0,
        }
    },
    run: |call| {
        let [_, complex, _] = call.numbers()?;
        if complex == 1.0 { order(call, pairs) } else { order(call, |v| v) }
    },
};

fn order<T: Field>(call: &mut Call, read: fn(Vec<f64>) -> Vec<T>) -> Result<(), i32> {
    let [n, _, clusters] = call.numbers()?;
    let n = n as usize;
    let (t, q, key) = (read(call.f64s(0)?), call.f64s_or_none(1)?.map(read), call.f64s(2)?);
    let r = if clusters == 1.0 {
        schur_reorder::ordschur_clusters(&t, q.as_deref(), n, &key, &stop)
    } else {
        let select: Vec<bool> = key.iter().map(|k| *k != 0.0).collect();
        schur_reorder::ordschur(&t, q.as_deref(), n, &select, &stop)
    }
    .map_err(code)?;
    drop((t, q));
    let shape = [n, n, 2];
    let shape = &shape[..2 + T::COMPLEX as usize];
    call.give(Array::F64(numbers(r.t)), shape)?;
    call.give(Array::F64(numbers(r.q)), shape)?;
    call.give(Array::F64(numbers(r.w)), &[n, 2])?;
    call.give_f64s(vec![r.m as f64, r.backward_error, r.orthogonality, r.moved])
}

/// The eigenvalues along the diagonal of T.  Array: T.  Numbers: n, 1 for complex.  Result: they as pairs.
pub const EIGENVALUES: Kernel = Kernel {
    name: "schur-reorder-eigenvalues",
    what: "The eigenvalues of a Schur form",
    // (a complex T is copied; the eigenvalues twice)
    need: |x, _| {
        let &[n, complex] = x else { return Need::default() };
        let copy = 16.0 * complex * n * n;
        Need { work: copy + 64.0 * n, largest: copy.max(16.0 * n), results: 16.0 * n }
    },
    run: |call| {
        let [n, complex] = call.numbers()?;
        let (n, t) = (n as usize, call.f64s(0)?);
        let w = if complex == 1.0 { schur_reorder::ordeig(&pairs(t), n) } else { schur_reorder::ordeig(&t, n) };
        call.give(Array::F64(numbers(w.map_err(code)?)), &[n, 2])
    },
};

/// How sensitive the first m eigenvalues of T are, and their invariant subspace.  Array: T.  Numbers: n, 1 for complex,
/// m.  Result: the mean of these eigenvalues (re, im), s, sep, the 1-norm of T.
pub const CONDITION: Kernel = Kernel {
    name: "schur-reorder-condition",
    what: "The condition numbers of a cluster of eigenvalues",
    // In numbers of T's type, k = m (n - m), b = min(n, 256): T's copies (2 n^2 with that from pairs); X, its scaled copy, the vectors of the
    // 1-norm's estimate (13 with the products' own), and what the halving keeps of a right side, 2 k in all: 17 k; and a
    // product by blocks as above.
    need: |x, _| {
        let &[n, complex, m] = x else { return Need::default() };
        let (width, b, k) = (8.0 + 8.0 * complex, n.min(BLOCK), m * (n - m));
        Need {
            work: width * ((1.0 + complex) * n * n + 17.0 * k + 5.0 * n * b + 4.0 * b * b) + 64.0 * n + FIXED,
            largest: (width * n * n).max(2.0 * width * n * b).max(FIXED),
            results: 40.0,
        }
    },
    run: |call| {
        let [n, complex, m] = call.numbers()?;
        let (n, m, t) = (n as usize, m as usize, call.f64s(0)?);
        let c = if complex == 1.0 { schur_reorder::cluster_condition(&pairs(t), n, m, &stop) } else { schur_reorder::cluster_condition(&t, n, m, &stop) };
        let c = c.map_err(code)?;
        call.give_f64s(vec![c.mean.re, c.mean.im, c.s, c.sep, c.norm])
    },
};
