//! The generalized eigenproblem by the QZ algorithm (engine/algo-linear-qz), for lib/_packs/linear_qz.py.
//!
//! Matrices go by columns: an n x n array here is the transpose of NumPy's.  A complex one has its real and imaginary
//! parts interleaved, 2 n numbers a column.

use algohost::*;
use qz::{EigOpts, QzError, Schur, C64};

fn code(e: QzError) -> i32 {
    use QzError::*;
    match e {
        Cancelled => STOPPED,
        BadLength => HOST,
        NonFinite => own(0),
        NoConvergence { .. } => own(1),
        Overflow => own(2),
        Inaccurate => own(3),
        BadArgument => own(4),
        // (an array of that length can't have come here)
        TooLarge => MEMORY,
    }
}

fn complex(v: Vec<f64>) -> Vec<C64> {
    v.chunks_exact(2).map(|z| C64::new(z[0], z[1])).collect()
}

fn give_complex(call: &mut Call, v: Vec<C64>, n: usize) -> Result<(), i32> {
    let mut out = Vec::with_capacity(2 * v.len());
    v.iter().for_each(|z| out.extend([z.re, z.im]));
    drop(v);
    call.give(Array::F64(out), &[n, 2 * n])
}

/// A result made with the pack's scratch, which is given back whatever became of the call.
fn held<T>(result: Result<T, QzError>) -> Result<T, i32> {
    qz::release();
    result.map_err(code)
}

/// For each eigenvalue a row: alpha (two numbers), beta, and the quotient if there is one.
fn give_pairs(call: &mut Call, alpha: &[C64], beta: &[f64], w: &[C64]) -> Result<(), i32> {
    let mut out = Vec::with_capacity(5 * alpha.len());
    for ((a, &b), w) in alpha.iter().zip(beta).zip(w) {
        out.extend([a.re, a.im, b, w.re, w.im]);
    }
    call.give(Array::F64(out), &[alpha.len(), 5])
}

// The bytes of the gemm's packing (engine/nd) and of the small arrays: a few of n numbers.
fn small(n: f64) -> f64 {
    1.3e6 + 512.0 * n
}

/// What the gaps between arrays take besides the arrays that live at once, in matrices of the input's type: a complex array
/// doesn't fit where a real one was, and two halves of one may lie in two gaps.  Measured, by the memory that calls in a new
/// instance had grown to (n = 150 to 330, dense and triangular): up to 3.9 for the vectors of a real pencil, 1.6 for those of
/// a complex one and for Schur forms, 0.3 without either.
const GAPS: [f64; 3] = [5.0, 2.0, 0.5];

/// Eigenvalues and eigenvectors of a pencil.  Arrays: A, B.  Numbers: n, 1 for complex, 1 for left vectors, 1 for right ones.
/// Results: for each eigenvalue [alpha.re, alpha.im, beta, w.re, w.im]; [1 if the pencil can't be told from a singular one];
/// the right vectors, then the left ones, as far as they were asked for (of a real pencil a real matrix: a pair with the
/// imaginary part of alpha > 0 first has the columns re x, im x).
pub const EIG: Kernel = Kernel {
    name: "qz.eig",
    what: "The generalized eigenproblem",
    // In matrices u of the input's type and c of complex numbers (c = u for a complex pencil, else 2 u), beside A and B:
    // the scaled A and B, H and T: 4 u.  Without vectors R of the test for singular pencils: + u (and a complex input is
    // taken apart one matrix at a time: + u before all of these).
    // With vectors Q and Z: 6 u, and then the largest of
    // - the residuals: Q S, Z^H and the parts of one product: 5 u;
    // - a kind of vectors: they (c), A X (c) and what B X takes, which is the parts of X, those of the product and the product
    //   (3 c), of a complex pencil those of B too (4 c);  for left ones A^H and B^H besides (2 u);
    // - both kinds: the left ones beside the right ones, A X and B X (3 c).
    need: |x, _| {
        let &[n, complex, left, right] = x else { return Need::default() };
        let c = 16.0 * n * n;
        let u = if complex == 1.0 { c } else { c / 2.0 };
        let product = if complex == 1.0 { 4.0 * c } else { 3.0 * c };
        let work = if left + right == 0.0 {
            (5.0 + GAPS[2]) * u
        } else {
            (6.0 + GAPS[complex as usize]) * u + (5.0 * u).max(2.0 * c + product + left * 2.0 * u + left * right * 3.0 * c)
        };
        Need { work: work + small(n), largest: c, results: (left + right) * u + 40.0 * n }
    },
    run: |call| {
        let [n, is_complex, left, right] = call.numbers()?;
        let (n, opts) = (n as usize, EigOpts { left: left != 0.0, right: right != 0.0, ..Default::default() });
        let (a, b) = (call.f64s(0)?, call.f64s(1)?);
        if is_complex != 0.0 {
            let (a, b) = (complex(a), complex(b));
            if !(opts.left || opts.right) {
                let e = held(qz::zeigvals(&a, &b, n, &stop))?;
                give_pairs(call, &e.alpha, &e.beta, &e.w)?;
                return call.give_u32s(vec![usize::from(e.regularity.singular)]);
            }
            let e = held(qz::zeig(&a, &b, n, opts, &stop))?;
            drop((a, b));
            give_pairs(call, &e.alpha, &e.beta, &e.w)?;
            call.give_u32s(vec![usize::from(e.regularity.singular)])?;
            for (wanted, v) in [(opts.right, e.vr), (opts.left, e.vl)] {
                if wanted {
                    give_complex(call, v, n)?;
                }
            }
            return Ok(());
        }
        if !(opts.left || opts.right) {
            let e = held(qz::eigvals(&a, &b, n, &stop))?;
            give_pairs(call, &e.alpha, &e.beta, &e.w)?;
            return call.give_u32s(vec![usize::from(e.regularity.singular)]);
        }
        let e = held(qz::eig(&a, &b, n, opts, &stop))?;
        drop((a, b));
        give_pairs(call, &e.alpha, &e.beta, &e.w)?;
        call.give_u32s(vec![usize::from(e.regularity.singular)])?;
        for (wanted, v) in [(opts.right, e.vr), (opts.left, e.vl)] {
            if wanted {
                call.give(Array::F64(qz::pack_pairs(&v, &e.alpha, n).map_err(code)?), &[n, n])?;
            }
        }
        Ok(())
    },
};

fn give_schur(call: &mut Call, s: Schur<f64>) -> Result<(), i32> {
    give_pairs(call, &s.alpha, &s.beta, &qz::values(&s.alpha, &s.beta))?;
    call.give_u32s(vec![usize::from(s.regularity.singular)])?;
    for m in [s.s, s.t, s.q, s.z] {
        call.give(Array::F64(m), &[s.n, s.n])?;
    }
    Ok(())
}

fn give_zschur(call: &mut Call, s: Schur<C64>) -> Result<(), i32> {
    give_pairs(call, &s.alpha, &s.beta, &qz::values(&s.alpha, &s.beta))?;
    call.give_u32s(vec![usize::from(s.regularity.singular)])?;
    for m in [s.s, s.t, s.q, s.z] {
        give_complex(call, m, s.n)?;
    }
    Ok(())
}

/// The bytes of a Schur form, beside its input, in matrices u of its type: the scaled A and B, H, T, Q and Z (6 u); S and T
/// as they are returned (2 u); then the residuals (5 u) or, before them, S and T scaled once more (2 u).
fn schur_need(n: f64, complex: f64) -> Need {
    let u = if complex == 1.0 { 16.0 * n * n } else { 8.0 * n * n };
    Need { work: (13.0 + GAPS[1]) * u + small(n), largest: u, results: 4.0 * u + 40.0 * n }
}

/// The generalized Schur form A = Q S Z^H, B = Q T Z^H.  Arrays: A, B.  Numbers: n, 1 for complex.  Results: the rows of
/// `EIG`, [1 if the pencil can't be told from a singular one], S, T, Q, Z.
pub const SCHUR: Kernel = Kernel {
    name: "qz.schur",
    what: "The generalized Schur form",
    need: |x, _| match *x {
        [n, complex] => schur_need(n, complex),
        _ => Need::default(),
    },
    run: |call| {
        let [n, is_complex] = call.numbers()?;
        let (n, a, b) = (n as usize, call.f64s(0)?, call.f64s(1)?);
        if is_complex != 0.0 {
            let (a, b) = (complex(a), complex(b));
            let s = held(qz::zqz(&a, &b, n, &stop))?;
            drop((a, b));
            return give_zschur(call, s);
        }
        let s = held(qz::qz(&a, &b, n, &stop))?;
        drop((a, b));
        give_schur(call, s)
    },
};

/// A generalized Schur form sorted by exchanges: rows with larger cluster numbers first.  Arrays: S, T, Q, Z (A = Q S Z^H)
/// and the rows' cluster numbers (uint32).  Numbers: n, 1 for complex.  Results: those of `SCHUR`, and then [1 if an exchange
/// was refused].
pub const REORDER: Kernel = Kernel {
    name: "qz.reorder",
    what: "The reordered generalized Schur form",
    // (the pencil Q S Z^H, Q T Z^H stands for A and B, the scaled S and T become H and T: no more than in `SCHUR`)
    need: |x, _| match *x {
        [n, complex] => schur_need(n, complex),
        _ => Need::default(),
    },
    run: |call| {
        let [n, is_complex] = call.numbers()?;
        let (n, s, t, q, z) = (n as usize, call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let clusters: Vec<usize> = call.u32s(4)?.into_iter().map(|k| k as usize).collect();
        let failed = if is_complex != 0.0 {
            let (s, t, q, z) = (complex(s), complex(t), complex(q), complex(z));
            let r = held(qz::zreorder(&s, &t, &q, &z, n, &clusters, &stop))?;
            drop((s, t, q, z));
            give_zschur(call, r.schur)?;
            r.failed
        } else {
            let r = held(qz::reorder(&s, &t, &q, &z, n, &clusters, &stop))?;
            drop((s, t, q, z));
            give_schur(call, r.schur)?;
            r.failed
        };
        call.give_u32s(vec![usize::from(failed.is_some())])
    },
};

/// The eigenvalues of a (quasi-)triangular pair in the order of its diagonal.  Arrays: S, T.  Numbers: n, 1 for complex.
/// Result: the rows of `EIG`.
pub const ORDEIG: Kernel = Kernel {
    name: "qz.ordeig",
    what: "The eigenvalues of a triangular pair",
    // the scaled S and T; before them a complex input is taken apart, one matrix at a time
    need: |x, _| {
        let &[n, complex] = x else { return Need::default() };
        let u = if complex == 1.0 { 16.0 * n * n } else { 8.0 * n * n };
        Need { work: (2.0 + GAPS[2]) * u + small(n), largest: u, results: 40.0 * n }
    },
    run: |call| {
        let [n, is_complex] = call.numbers()?;
        let (n, s, t) = (n as usize, call.f64s(0)?, call.f64s(1)?);
        let (alpha, beta, w) = if is_complex != 0.0 { qz::zordeig(&complex(s), &complex(t), n, &stop) } else { qz::ordeig(&s, &t, n, &stop) }.map_err(code)?;
        give_pairs(call, &alpha, &beta, &w)
    },
};
