//! e^(tA) b for a sparse A (engine/algo-dynamics-exponential), for
//! lib/_packs/dynamics_exponential.py.

use algohost::*;
use nu_ode_exponential as exp;
use exp::{Csr, Error, KrylovOptions, LinearPart};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::BadInput(_) => own(0),
        Error::TooLarge => own(1),
        Error::Overflow => own(2),
        Error::NonFinite { .. } => own(3),
        _ => own(4),
    }
}

const SCRATCH: f64 = 8.0 * exp::PACKING as f64;

/// Bytes of a Krylov evaluation with vectors of n numbers: the basis; the vectors b_k, scaled and as they are, the
/// start, the product and the values (16 more); and for the small matrix up to 24 of its size (a pair of phi functions,
/// SPEC.md section 2, with its copies) and the engine's packing.
fn krylov(n: f64, max_dim: f64) -> f64 {
    let m = max_dim.min(n + 4.0) + 1.0;
    8.0 * ((m + 16.0) * (n + 4.0) + 26.0 * m * m) + SCRATCH
}

/// An upper bound of the largest eigenvalue of (A + A^T)/2, so |e^(tA)| <= e^(t bound) for t >= 0; `sign` -1: for -A.
///
/// With M = the diagonal and the moduli of the other entries of that matrix, its eigenvalues are at most those of M, and
/// the largest of M is at most the largest (M x)_i / x_i, for any positive x (Collatz and Wielandt).  x = 1 gives
/// Gershgorin's circles; x_i := sqrt(x_i (M x)_i) a few times gives a better x, which matters where a few rows are much
/// heavier than the rest.  (The mean with the old x, since the power method alone alternates on a bipartite graph.)
///
/// Where that lets vectors grow by more than e^3 in the time `span`, the signs of the entries may matter: `largest` then.
fn growth_rate(n: usize, val: &[f64], start: &[u32], col: &[u32], sign: f64, span: f64) -> Option<f64> {
    // A^T by counting
    let mut at = vec![0u32; n + 1];
    col.iter().for_each(|&j| at[j as usize + 1] += 1);
    for i in 0..n {
        at[i + 1] += at[i];
    }
    let mut place = at.clone();
    let (mut tcol, mut tval) = (vec![0u32; col.len()], vec![0.0; col.len()]);
    for i in 0..n {
        for k in start[i] as usize..start[i + 1] as usize {
            let p = &mut place[col[k] as usize];
            (tcol[*p as usize], tval[*p as usize]) = (i as u32, val[k]);
            *p += 1;
        }
    }
    drop(place);
    // a row of the symmetric part is gathered in `row`, its columns in `seen`
    let (mut row, mut seen) = (vec![0.0; n], Vec::with_capacity(64));
    let (mut x, mut y) = (vec![1.0f64; n], vec![0.0f64; n]);
    // the diagonal made >= 0
    let low = (0..n).map(|i| (start[i] as usize..start[i + 1] as usize).filter(|&k| col[k] as usize == i).map(|k| sign * val[k]).sum::<f64>());
    let shift = low.fold(0.0f64, |m, v| m.max(-v));
    let mut best = f64::INFINITY;
    for turn in 0..24 {
        if stop() {
            return None;
        }
        for i in 0..n {
            for (r, c, v) in [(start, col, val), (&at[..], &tcol[..], &tval[..])] {
                for k in r[i] as usize..r[i + 1] as usize {
                    let j = c[k] as usize;
                    row[j] += 0.5 * v[k];
                    seen.push(j);
                }
            }
            let mut s = sign * row[i] * x[i];
            row[i] = 0.0;
            for &j in &seen {
                s += row[j].abs() * x[j];
                row[j] = 0.0;
            }
            seen.clear();
            y[i] = s;
        }
        let ratio = x.iter().zip(&y).fold(f64::NEG_INFINITY, |m, (x, y)| m.max(y / x));
        let done = turn > 3 && ratio >= best - 1e-3 * best.abs();
        best = best.min(ratio);
        if done {
            break;
        }
        for (x, y) in x.iter_mut().zip(&y) {
            // (any positive x will do)
            *x = (*x * (y + shift * *x)).max(0.0).sqrt().clamp(1e-100, 1e100);
        }
    }
    if best * span > 3.0 && best.is_finite() {
        drop((row, seen));
        let mut times = |x: &[f64], y: &mut [f64]| {
            y.fill(0.0);
            for (r, c, v) in [(start, col, val), (&at[..], &tcol[..], &tval[..])] {
                for i in 0..n {
                    y[i] += 0.5 * sign * (r[i] as usize..r[i + 1] as usize).map(|k| v[k] * x[c[k] as usize]).sum::<f64>();
                }
            }
        };
        best = best.min(largest(n, &mut times)?);
    }
    Some(best)
}

/// An upper bound of the largest eigenvalue of a symmetric matrix S given by its products, from Lanczos's method.
///
/// After k steps from a start of random direction, the largest eigenvalue l_1 exceeds the largest Ritz value by more than
/// e (l_1 - l_n) with a probability below 1.648 sqrt(n) exp(-sqrt(e) (2 k - 1)) (Kuczynski and Wozniakowski, SIAM J. Matrix
/// Anal. Appl. 13 (1992) 1094-1122, theorem 4.2); the same holds for -S and so for the smallest.  Here k = 120 and
/// e = 0.04: below 1e-15 for any n that fits.  So l_1 - l_n is at most the Ritz values' distance over 1 - 2 e.
fn largest(n: usize, times: &mut dyn FnMut(&[f64], &mut [f64])) -> Option<f64> {
    const E: f64 = 0.04;
    // (normally distributed numbers, always the same ones)
    let mut seed = 0x9E37_79B9_7F4A_7C15u64;
    let mut uniform = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        ((seed >> 11) as f64 + 0.5) / 9007199254740992.0
    };
    let mut v: Vec<f64> = (0..n).map(|_| (-2.0 * uniform().ln()).sqrt() * (std::f64::consts::TAU * uniform()).cos()).collect();
    let (mut before, mut w) = (vec![0.0; n], vec![0.0; n]);
    let size = |x: &[f64]| x.iter().map(|x| x * x).sum::<f64>().sqrt();
    let (mut a, mut b) = (Vec::with_capacity(120), Vec::with_capacity(120));
    let mut beta = size(&v);
    v.iter_mut().for_each(|x| *x /= beta);
    beta = 0.0;
    for _ in 0..120 {
        if stop() {
            return None;
        }
        times(&v, &mut w);
        let alpha: f64 = v.iter().zip(&w).map(|(x, y)| x * y).sum();
        w.iter_mut().zip(&v).zip(&before).for_each(|((w, v), u)| *w -= alpha * v + beta * u);
        beta = size(&w);
        a.push(alpha);
        if !beta.is_finite() {
            return Some(f64::INFINITY);
        }
        // the space is invariant: from a random start it holds all eigenvalues
        if beta <= 1e-14 * a.iter().fold(0.0f64, |m, x: &f64| m.max(x.abs())) {
            break;
        }
        b.push(beta);
        w.iter_mut().for_each(|x| *x /= beta);
        std::mem::swap(&mut before, &mut v);
        std::mem::swap(&mut v, &mut w);
    }
    // the ends of the tridiagonal matrix's spectrum, by bisection on the signs of its pivots
    let k = a.len();
    let radius = (0..k).map(|i| a[i].abs() + if i > 0 { b[i - 1] } else { 0.0 } + if i + 1 < k { b[i] } else { 0.0 }).fold(0.0, f64::max);
    let end = |sign: f64| {
        let (mut lo, mut hi) = (-radius, radius);
        for _ in 0..60 {
            let x = 0.5 * (lo + hi);
            // x I - sign T positive definite: x is above all its eigenvalues
            let mut d = 1.0;
            let above = (0..k).all(|i| {
                d = x - sign * a[i] - if i > 0 { b[i - 1] * b[i - 1] / d } else { 0.0 };
                d > 0.0
            });
            if above { hi = x } else { lo = x }
        }
        hi
    };
    let (top, bottom) = (end(1.0), end(-1.0));
    Some(top + E * (top + bottom) / (1.0 - 2.0 * E))
}

/// e^(tA) b for a sparse real A.  Arrays: the values, row starts and columns of A, the vectors b one after the other, the
/// times.  Numbers: the order n, the vectors k, the largest dimension of a Krylov space, the most products with A (0: no
/// bound).  The times go away from 0 in one direction, and each result starts from the one before it.
/// Results: the values (times x k x n), and a bound of the 2-norm of each one's error (times x k): what the Krylov spaces
/// say of each piece, carried on by the growth that A allows at most, not only by the growth seen; the products used.
pub const ACTION: Kernel = Kernel {
    name: "exponential-action",
    what: "The matrix exponential times a vector",
    // (the transpose, 12 bytes an entry and 4 a row, with the row, its columns twice and x, y and three more vectors; its indices; or the evaluation, the state twice, the vector b; the results once)
    need: |x, len| {
        let (&[n, k, max_dim, _], &[entries, .., times]) = (x, len) else { return Need::default() };
        Need {
            work: 20.0 * entries + 16.0 * n + (krylov(n, max_dim) + 24.0 * n).max(64.0 * n + 12.0 * entries + 8192.0) + 8.0 * times * k * (n + 1.0),
            largest: 8.0 * (times * k * n).max(entries),
            results: 8.0 * times * k * (n + 1.0),
        }
    },
    run: |call| {
        let [n, k, max_dim, most] = call.numbers()?;
        let (n, k) = (n as usize, k as usize);
        let (val, start, col) = (call.f64s(0)?, call.u32s(1)?, call.u32s(2)?);
        let (b, times) = (call.f64s(3)?, call.f64s(4)?);
        let sign = if times.iter().any(|&t| t < 0.0) { -1.0 } else { 1.0 };
        let fits = start.len() == n + 1 && start[0] == 0 && start[n] as usize == col.len() && start.windows(2).all(|w| w[0] <= w[1]);
        if n == 0 || b.len() != n * k || !fits || val.len() != col.len() || col.iter().any(|&j| j as usize >= n) || times.windows(2).any(|w| sign * (w[1] - w[0]) < 0.0) {
            return Err(HOST);
        }
        let rate = growth_rate(n, &val, &start, &col, sign, times.last().map_or(0.0, |t| t.abs())).ok_or(STOPPED)?;
        let a = Csr::new(n, start.into_iter().map(|x| x as usize).collect(), col.into_iter().map(|x| x as usize).collect(), val).map_err(code)?;
        // e^(tA) = e^(ct) e^(t(A - c I)): with c the largest growth, the second factor makes no vector longer.  So its
        // errors stay as small as they are made, and what is left of a decaying b keeps its digits
        let c = if rate.is_finite() { sign * rate } else { return Err(own(2)) };
        let mut mv = |x: &[f64], y: &mut [f64]| {
            a.mul(x, y);
            y.iter_mut().zip(x).for_each(|(y, x)| *y -= c * x);
        };
        let (mut out, mut off) = (vec![0.0; times.len() * k * n], vec![0.0; times.len() * k]);
        let mut left = if most > 0.0 { most as u64 } else { u64::MAX };
        let all = left;
        for (column, b) in b.chunks_exact(n).enumerate() {
            let (mut w, mut t, mut bound) = (b.to_vec(), 0.0, 0.0);
            for (i, &next) in times.iter().enumerate() {
                while next != t {
                    // (e^(ct) in pieces that neither overflow nor vanish)
                    let piece = if (c * (next - t)).abs() > 100.0 { t + sign * 100.0 / c.abs() } else { next };
                    // (no further than the times themselves can tell)
                    let to = if piece == t { next } else { piece };
                    let step = to - t;
                    let opt = KrylovOptions { max_dim: max_dim as usize, max_products: left };
                    // as exactly as rounding lets it: the tolerance is nothing beside the allowance for rounding
                    let mut r = exp::phi_action(&mut mv, n, step, &[&w], f64::MIN_POSITIVE, &opt, Some(&stop)).map_err(code)?;
                    left = left.saturating_sub(r.products).max(1);
                    let most = (c * step).exp();
                    r.value.iter_mut().for_each(|x| *x *= most);
                    // (and the rounding of c t, which e^(ct) enlarges)
                    let rounding = 2.0 * f64::EPSILON * (1.0 + (c * next).abs()) * r.value.iter().map(|x| x * x).sum::<f64>().sqrt();
                    bound = (bound + r.error_estimate) * most + rounding;
                    (w, t) = (r.value, to);
                }
                out[(i * k + column) * n..][..n].copy_from_slice(&w);
                off[i * k + column] = bound;
            }
        }
        call.give(Array::F64(out), &[times.len(), k, n])?;
        call.give(Array::F64(off), &[times.len(), k])?;
        call.give_f64s(vec![(all - left) as f64])
    },
};
