//! Index of the pencil (B, C) = (F_y', F_y), by numerical ranks: SPEC.md,
//! "The index test". The same file is in nu.implicit-consistent-ic and nu.implicit-dae-bdf.

use crate::qr::Qr;
use crate::{poll, Cancel, Cancelled, LocalIndex};

/// Relative error of a central difference with step 2^-17: about 4 u / 2^-17.
pub(crate) const ETA_DIFF: f64 = 6e-11;

/// 2^-17, near the cube root of the rounding unit
const STEP: f64 = 7.62939453125e-6;

/// F_y' (dense, `fp`) by differences again, with steps that F feels: SPEC.md, "The step for y'".
/// `fp` holds differences made with the steps `h`, `r` is F at (y, y'); `eval` puts F at another y'
/// into its second argument and tells whether that is finite. A column whose new values differ
/// from the old ones by more than rounding explains keeps the old ones: F is curved there.
#[allow(clippy::too_many_arguments)]
pub(crate) fn feel<X: From<Cancelled>>(fy: &[f64], fp: &mut [f64], y: &[f64], yp: &[f64], r: &[f64], h: &mut [f64], eval: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<bool, X>, cancel: &Cancel) -> Result<(), X> {
    let n = y.len();
    let (mut at, mut hi, mut lo) = (yp.to_vec(), vec![0.0; n], vec![0.0; n]);
    for _ in 0..2 {
        // the size of the terms of each equation
        let size: Vec<f64> = (0..n).map(|i| r[i].abs() + (0..n).map(|k| (fy[i * n + k] * y[k]).abs() + (fp[i * n + k] * yp[k]).abs()).sum::<f64>()).collect();
        for j in 0..n {
            poll(cancel)?;
            // the y'_j at which its term is as large as the others, in the equation that needs most
            let p = (0..n).filter(|i| fp[i * n + j] != 0.0).map(|i| size[i] / fp[i * n + j].abs()).fold(0.0, f64::max);
            let mut step = (STEP * p).min(f64::MAX / 4.0);
            while step > 8.0 * h[j] {
                let (up, dn) = (yp[j] + step, yp[j] - step);
                at[j] = up;
                let mut fine = up.is_finite() && dn.is_finite() && eval(&at, &mut hi)?;
                at[j] = dn;
                fine = fine && eval(&at, &mut lo)?;
                at[j] = yp[j];
                if !fine {
                    // (outside the domain of F: a smaller step)
                    step /= 1024.0;
                    continue;
                }
                let new: Vec<f64> = hi.iter().zip(&lo).map(|(a, b)| if (a - b).abs() <= 4.0 * f64::EPSILON * a.abs().max(b.abs()) { 0.0 } else { (a - b) / (up - dn) }).collect();
                let same = |i: usize| (new[i] - fp[i * n + j]).abs() <= 4.0 * (n + 4) as f64 * f64::EPSILON * size[i] / h[j] + 1e-6 * new[i].abs();
                if (0..n).all(same) {
                    new.iter().enumerate().for_each(|(i, x)| fp[i * n + j] = *x);
                    h[j] = step;
                }
                break;
            }
        }
    }
    Ok(())
}

/// The steps of the first differences for y', from the sizes of its components.
pub(crate) fn first_steps(yp: &[f64], size: impl Fn(usize) -> f64) -> Vec<f64> {
    yp.iter().enumerate().map(|(j, x)| STEP * x.abs().max(size(j))).collect()
}

/// About log2 |x|, x not 0: the exponent plus the fraction (at most 0.09 off; the same on
/// every machine, and exact for a change of units by a power of 2).
fn log(x: f64) -> f64 {
    // (subnormal numbers first made normal)
    let (x, less) = if x.abs() < f64::MIN_POSITIVE { (x * 18446744073709551616.0, 64.0) } else { (x, 0.0) };
    let bits = x.abs().to_bits();
    (bits >> 52) as f64 - 1023.0 - less + (bits & ((1 << 52) - 1)) as f64 / 4503599627370496.0
}

/// The power of 2 nearest to 2^x, kept in the range of normal numbers.
fn power(x: f64) -> f64 {
    f64::from_bits(((x.round().clamp(-1022.0, 1023.0) + 1023.0) as u64) << 52)
}

/// The largest entry of each row and column of m brought near 1, in place; d and w take the
/// factors. Rows and columns of zeros keep theirs.
fn sweep(m: &mut [f64], n: usize, d: &mut [f64], w: &mut [f64], cancel: &Cancel) -> Result<(), Cancelled> {
    for _ in 0..3 {
        poll(cancel)?;
        for i in 0..n {
            let big = m[i * n..(i + 1) * n].iter().fold(0.0f64, |x, y| x.max(y.abs()));
            if big > 0.0 {
                m[i * n..(i + 1) * n].iter_mut().for_each(|x| *x /= big);
                d[i] /= big;
            }
        }
        let mut big = vec![0.0f64; n];
        for row in m.chunks_exact(n) {
            for (b, x) in big.iter_mut().zip(row) {
                *b = b.max(x.abs());
            }
        }
        for row in m.chunks_exact_mut(n) {
            for (x, b) in row.iter_mut().zip(&big) {
                if *b > 0.0 {
                    *x /= b;
                }
            }
        }
        for (w, b) in w.iter_mut().zip(&big) {
            if *b > 0.0 {
                *w /= b;
            }
        }
    }
    Ok(())
}

/// Rows and columns of m scaled in place: if `fitted`, so that its entries come as near to 1 as
/// they can (SPEC.md, "Scaling"); then, or only, the largest of each row and column near 1; the row and
/// column factors. Rows and columns of zeros keep the factor 1.
fn balance(m: &mut [f64], n: usize, fitted: bool, cancel: &Cancel) -> Result<(Vec<f64>, Vec<f64>), Cancelled> {
    if !fitted {
        let (mut d, mut w) = (vec![1.0; n], vec![1.0; n]);
        sweep(m, n, &mut d, &mut w, cancel)?;
        return Ok((d, w));
    }
    // the least sum of (log |m_ij| + r_i + c_j)^2: means of rows and columns in turn
    let logs: Vec<f64> = m.iter().map(|x| if *x == 0.0 { f64::NAN } else { log(*x) }).collect();
    let (mut r, mut c) = (vec![0.0f64; n], vec![0.0f64; n]);
    for _ in 0..200 {
        poll(cancel)?;
        let mut moved = 0.0f64;
        let (mut sum, mut count) = (vec![0.0; n], vec![0.0; n]);
        for (row, r) in logs.chunks_exact(n).zip(&mut r) {
            let (mut s, mut k) = (0.0, 0.0);
            for (x, c) in row.iter().zip(&c).filter(|q| !q.0.is_nan()) {
                s += x + c;
                k += 1.0;
            }
            if k > 0.0 {
                moved = moved.max((*r + s / k).abs());
                *r = -s / k;
            }
            for ((x, s), k) in row.iter().zip(&mut sum).zip(&mut count).filter(|q| !q.0 .0.is_nan()) {
                *s += x + *r;
                *k += 1.0;
            }
        }
        for ((c, s), k) in c.iter_mut().zip(&sum).zip(&count) {
            if *k > 0.0 {
                *c = -s / k;
            }
        }
        if moved < 1e-3 {
            break;
        }
    }
    let (mut d, mut w): (Vec<f64>, Vec<f64>) = (r.iter().map(|x| power(*x)).collect(), c.iter().map(|x| power(*x)).collect());
    for (row, d) in m.chunks_exact_mut(n).zip(&d) {
        row.iter_mut().zip(&w).for_each(|(x, w)| *x = *x * d * w);
    }
    sweep(m, n, &mut d, &mut w, cancel)?;
    Ok((d, w))
}

/// The blocks of b: rows and columns joined by its nonzero entries. A row or a column of
/// zeros is a block of its own, without columns or without rows.
fn blocks(b: &[f64], n: usize, cancel: &Cancel) -> Result<Vec<(Vec<usize>, Vec<usize>)>, Cancelled> {
    let mut seen = vec![false; 2 * n];
    let mut out = vec![];
    for start in 0..2 * n {
        if seen[start] {
            continue;
        }
        // (k < n: row k; else column k - n)
        seen[start] = true;
        let mut todo = vec![start];
        let (mut rows, mut cols) = (vec![], vec![]);
        while let Some(k) = todo.pop() {
            poll(cancel)?;
            for l in 0..n {
                let (at, next) = if k < n { (k * n + l, n + l) } else { (l * n + k - n, l) };
                if b[at] != 0.0 && !seen[next] {
                    seen[next] = true;
                    todo.push(next);
                }
            }
            if k < n { rows.push(k) } else { cols.push(k - n) }
        }
        rows.sort_unstable();
        cols.sort_unstable();
        out.push((rows, cols));
    }
    Ok(out)
}

/// Vectors that are 0 outside the places `at`.
struct Part {
    at: Vec<usize>,
    /// one vector for each at.len() entries
    v: Vec<f64>,
    /// entries up to this size may be nothing but rounding
    level: f64,
}

/// An orthonormal basis of {x: x^T a = 0}, a given by columns of length at.len();
/// and the rank of a.
fn kernel(a: Vec<f64>, at: &[usize], tol: f64, n: usize, eta: f64, cancel: &Cancel) -> Result<(Part, usize), Cancelled> {
    let m = at.len();
    let columns = a.len() / m;
    let q = Qr::new(a, m, columns, tol, cancel)?;
    // the error of these entries: 2e-17 times anything could pass for a term of its own
    let level = (8.0 * n as f64 * eta / q.last_pivot()).min(1e-3);
    let mut v = vec![0.0; m * (m - q.rank)];
    for (k, x) in v.chunks_exact_mut(m).enumerate() {
        poll(cancel)?;
        x[q.rank + k] = 1.0;
        q.q(x);
    }
    Ok((Part { at: at.to_vec(), v, level }, q.rank))
}

/// The index is at most 1 exactly if U^T C T is nonsingular, the columns of
/// U spanning {u: u^T B = 0} and those of T spanning {q: B q = 0}. `eta` is the relative
/// error of the entries of the matrices.
pub(crate) fn local_index(fy: &[f64], fyp: &[f64], n: usize, tol: f64, eta: f64, cancel: &Cancel) -> Result<LocalIndex, Cancelled> {
    // Two scalings: plain sweeps can fail when units are spread widely over rows and columns, the
    // fitted one when rounding stands in F_y' for zeros. It is a warning: no hidden constraints
    // only where neither sees one.
    Ok(match (scaled(fy, fyp, n, tol, eta, false, cancel)?, scaled(fy, fyp, n, tol, eta, true, cancel)?) {
        (LocalIndex::Higher, _) | (_, LocalIndex::Higher) => LocalIndex::Higher,
        (p, q) if p == q => p,
        _ => LocalIndex::NotTested,
    })
}

fn scaled(fy: &[f64], fyp: &[f64], n: usize, tol: f64, eta: f64, fitted: bool, cancel: &Cancel) -> Result<LocalIndex, Cancelled> {
    let mut b = fyp.to_vec();
    if fitted {
        // what is rounding beside the other entries of its row and column is no entry, and must
        // not be scaled up to one
        let mut rough = b.clone();
        sweep(&mut rough, n, &mut vec![1.0; n], &mut vec![1.0; n], cancel)?;
        b.iter_mut().zip(&rough).filter(|q| q.1.abs() <= 4.0 * f64::EPSILON).for_each(|q| *q.0 = 0.0);
    }
    let (d, w) = balance(&mut b, n, fitted, cancel)?;
    // the same factors for both matrices: another pair would be another pencil
    let c: Vec<f64> = (0..n * n).map(|k| fy[k] * d[k / n] * w[k % n]).collect();
    if b.iter().chain(&c).any(|x| !x.is_finite()) {
        return Ok(LocalIndex::NotTested);
    }
    // The kernels block by block: the factors d, w of one block against another's are
    // arbitrary, so vectors of two blocks must not be mixed.
    let (mut t, mut u) = (vec![], vec![]);
    let entry = |i: usize, j: usize| b[i * n + j];
    for (rows, cols) in blocks(&b, n, cancel)? {
        if cols.is_empty() {
            u.push(Part { at: rows, v: vec![1.0], level: 0.0 });
            continue;
        }
        if rows.is_empty() {
            t.push(Part { at: cols, v: vec![1.0], level: 0.0 });
            continue;
        }
        // (of their size at once: collecting would take up to three times that)
        let mut by_rows = Vec::with_capacity(rows.len() * cols.len());
        by_rows.extend(rows.iter().flat_map(|&i| cols.iter().map(move |&j| entry(i, j))));
        let (right, r) = kernel(by_rows, &cols, tol, n, eta, cancel)?;
        let mut by_cols = Vec::with_capacity(rows.len() * cols.len());
        by_cols.extend(cols.iter().flat_map(|&j| rows.iter().map(move |&i| entry(i, j))));
        let (left, l) = kernel(by_cols, &rows, tol, n, eta, cancel)?;
        if r != l {
            return Ok(LocalIndex::NotTested);
        }
        t.push(right);
        u.push(left);
    }
    if t.iter().all(|p| p.v.is_empty()) {
        return Ok(LocalIndex::Zero);
    }
    // With exact matrices once with the kernels as they are, once without their entries that may be
    // rounding: `One` must not hang on them. (By differences most of these are rounding.)
    if eta <= f64::EPSILON && coupling(&c, n, &t, &u, tol, fitted, cancel)? == LocalIndex::Higher {
        return Ok(LocalIndex::Higher);
    }
    for p in t.iter_mut().chain(&mut u) {
        let level = p.level;
        p.v.iter_mut().filter(|x| x.abs() <= level).for_each(|x| *x = 0.0);
    }
    coupling(&c, n, &t, &u, tol, fitted, cancel)
}

/// `One` if S = U^T C T is nonsingular, for the kernels in blocks t and u.
fn coupling(c: &[f64], n: usize, t: &[Part], u: &[Part], tol: f64, fitted: bool, cancel: &Cancel) -> Result<LocalIndex, Cancelled> {
    let m: usize = t.iter().map(|p| p.v.len() / p.at.len()).sum();
    // s = U^T C T, and the same with absolute values: the size of the terms
    let (mut s, mut size) = (vec![0.0; m * m], vec![0.0; m * m]);
    for (j, (at, tj)) in t.iter().flat_map(|p| p.v.chunks_exact(p.at.len()).map(move |v| (&p.at, v))).enumerate() {
        poll(cancel)?;
        let ct: Vec<(f64, f64)> = c.chunks_exact(n).map(|row| at.iter().zip(tj).fold((0.0, 0.0), |(p, q), (&k, y)| (p + row[k] * y, q + (row[k] * y).abs()))).collect();
        for (i, (at, ui)) in u.iter().flat_map(|p| p.v.chunks_exact(p.at.len()).map(move |v| (&p.at, v))).enumerate() {
            for (x, &k) in ui.iter().zip(at) {
                s[i * m + j] += x * ct[k].0;
                size[i * m + j] += x.abs() * ct[k].1;
            }
        }
    }
    for (x, q) in s.iter_mut().zip(&size) {
        if x.abs() <= tol * q {
            *x = 0.0;
        }
    }
    // scaled by the size of its terms, not by its own entries, which may be rounding errors
    let (d, w) = balance(&mut size, m, fitted, cancel)?;
    for (k, x) in s.iter_mut().enumerate() {
        *x *= d[k / m] * w[k % m];
    }
    if s.iter().any(|x| !x.is_finite()) {
        return Ok(LocalIndex::NotTested);
    }
    // (rank against 1, the size of the terms: Qr measures against its largest column)
    let big = s.chunks_exact(m).map(crate::qr::norm2).fold(0.0, f64::max);
    Ok(if big > tol && Qr::new(s, m, m, tol / big.min(1.0), cancel)?.rank == m { LocalIndex::One } else { LocalIndex::Higher })
}

#[cfg(test)]
mod tests {
    use super::*;
    struct E;
    impl From<Cancelled> for E {
        fn from(_: Cancelled) -> E {
            E
        }
    }
    fn never() -> bool {
        false
    }
    fn local_index(fy: &[f64], fyp: &[f64], n: usize, tol: f64, eta: f64) -> LocalIndex {
        super::local_index(fy, fyp, n, tol, eta, &never).ok().unwrap()
    }

    /// F = B y' + C y - g for 1 kOhm and c farad in line, and a source: F_y' found from y' = 0.
    #[test]
    fn small_terms_are_felt() {
        for c in [1e-9, 1e-12, 1e-13] {
            let g = 1e-3;
            let fy = [g, -g, 0.0, 1.0, -g, 2.0 * g, -g, 0.0, 0.0, -g, 2.0 * g, 0.0, 1.0, 0.0, 0.0, 0.0];
            let want = [c, -c, 0.0, 0.0, -c, 2.0 * c, -c, 0.0, 0.0, -c, c, 0.0, 0.0, 0.0, 0.0, 0.0];
            let y = [5.0, 10.0 / 3.0, 5.0 / 3.0, -g * 5.0 / 3.0];
            let off = [0.0, 0.0, 0.0, 5.0];
            let mut calls = 0;
            let mut f = |p: &[f64], r: &mut [f64]| -> Result<bool, E> {
                calls += 1;
                for i in 0..4 {
                    r[i] = (0..4).map(|k| fy[i * 4 + k] * y[k] + want[i * 4 + k] * p[k]).sum::<f64>() - off[i];
                }
                Ok(true)
            };
            // the first differences, as a caller makes them
            let mut h = first_steps(&[0.0; 4], |_| 1.0);
            let mut fp = vec![0.0; 16];
            let (mut a, mut b) = ([0.0; 4], [0.0; 4]);
            for j in 0..4 {
                let mut p = [0.0; 4];
                p[j] = h[j];
                f(&p, &mut a).ok().unwrap();
                p[j] = -h[j];
                f(&p, &mut b).ok().unwrap();
                (0..4).for_each(|i| fp[i * 4 + j] = (a[i] - b[i]) / (2.0 * h[j]));
            }
            let far = |m: &[f64]| m.iter().zip(&want).map(|(x, w)| (x - w).abs()).fold(0.0, f64::max) / c;
            let before = far(&fp);
            feel(&fy, &mut fp, &y, &[0.0; 4], &[0.0; 4], &mut h, &mut f, &never).ok().unwrap();
            assert!(far(&fp) < 1e-10, "{c}: {before:e} {:e}", far(&fp));
            assert!(c > 1e-10 || before > 1e-5, "{c}: {before:e}");
            // (at most two rounds of three columns; the source's current has none)
            assert!(calls <= 8 + 12, "{calls}");
        }
    }

    /// A term that shows only at the step found from another equation: this takes the second round.
    #[test]
    fn a_term_found_by_another() {
        // 1e-9 p + y1 = 1, 1e-14 p + y2 = 1
        let (fy, mut fp, mut h) = ([1.0, 0.0, 0.0, 1.0], vec![1.0000001e-9, 0.0, 0.0, 0.0], vec![STEP; 2]);
        feel(&fy, &mut fp, &[1.0; 2], &[0.0; 2], &[0.0; 2], &mut h, &mut |p: &[f64], r: &mut [f64]| -> Result<bool, E> { r[0] = 1e-9 * p[0] + 1.0 - 1.0; r[1] = 1e-14 * p[0] + 1.0; Ok(true) }, &never).ok().unwrap();
        assert!((fp[0] / 1e-9 - 1.0).abs() < 1e-10 && (fp[2] / 1e-14 - 1.0).abs() < 1e-10, "{fp:?}");
        assert_eq!((fp[1], fp[3], h[1]), (0.0, 0.0, STEP));
    }

    /// A curved F keeps the first difference; where F ends, a smaller step is taken; no step is infinite.
    #[test]
    fn felt_with_care() {
        let run = |f: &dyn Fn(f64) -> f64, slope: f64, fy: f64| -> (f64, f64) {
            let (mut fp, mut h) = (vec![slope], vec![STEP]);
            feel(&[fy], &mut fp, &[1.0], &[0.0], &[0.0], &mut h, &mut |p: &[f64], r: &mut [f64]| -> Result<bool, E> { r[0] = f(p[0]); Ok(r[0].is_finite()) }, &never).ok().unwrap();
            (fp[0], h[0])
        };
        // 1e-3 p + p^3 + y: the scale 1000 of the linear term is not that of F
        assert_eq!(run(&|p| 1e-3 * p + p * p * p + 1.0, 1e-3, 1.0), (1e-3, STEP));
        // 1e-9 p + y for |p| < 1 only: 2^-17 1e9 is outside, 1024 times less twice is inside
        let (a, h) = run(&|p| if p.abs() < 1.0 { 1e-9 * p + 1.0 } else { f64::NAN }, 1.0000001e-9, 1.0);
        assert!((a / 1e-9 - 1.0).abs() < 1e-6 && h > 8.0 * STEP && h < 1.0, "{a} {h}");
        // sizes that overflow
        run(&|p| 1e-300 * p + 1e300, 1e-300, 1e300);
        run(&|_| f64::NAN, 1e-300, 1e300);
    }

    /// Index 2 that the sweeps alone take for 1, and index 1 with 2^-67 in place of a zero of F_y', which the
    /// fitted scaling alone would scale up (integers times powers of 2; the index by exact elimination).
    #[test]
    fn what_each_scaling_needs() {
        let b = [-4.0, -1.5, -25165824.0, 0.0, -1.1920928955078125e-07, -2.0, -0.0009765625, 0.0, 0.0];
        let c = [12.0, -1.0, 16777216.0, 7.152557373046875e-07, 0.0, 2.0, -0.000244140625, -0.0001220703125, 0.0];
        assert_eq!(local_index(&c, &b, 3, 1e-10, f64::EPSILON), LocalIndex::Higher);
        let b = [-6.776263578034403e-21, -0.0078125, 0.0, -1.9073486328125e-06, -0.000244140625, 0.000244140625, 0.0, 128.0, 0.0];
        let c = [0.0001220703125, 0.0078125, 0.0, -1.9073486328125e-06, -0.0001220703125, -0.000244140625, -0.5, 0.0, 0.0];
        assert_eq!(local_index(&c, &b, 3, 1e-10, f64::EPSILON), LocalIndex::One);
    }

    /// An S_ij below tol Z_ij is rounding, also where a column of them together is larger than tol: S has a first
    /// column of 9 entries 0.9 tol Z, and e_j - e_(j+1) beside it, whose only common normal is (1, ..., 1).
    #[test]
    fn a_column_of_rounding() {
        for (part, want) in [(0.9, LocalIndex::Higher), (1.1, LocalIndex::One)] {
            let (n, m, tol) = (10, 9, 1e-10);
            let mut c = vec![0.0; n * n];
            for i in 0..m {
                // (the first vector of T is (1, 1, 0, ...): the terms 1 and -1 cancel, Z = 2)
                (c[i * n], c[i * n + 1]) = (1.0, -1.0 + 2.0 * part * tol);
                if i > 0 { c[i * n + i + 1] = -1.0 }
                if i + 1 < m { c[i * n + i + 2] = 1.0 }
            }
            let unit = |k: usize| Part { at: vec![k], v: vec![1.0], level: 0.0 };
            let t: Vec<Part> = std::iter::once(Part { at: vec![0, 1], v: vec![1.0; 2], level: 0.0 }).chain((2..n).map(unit)).collect();
            let u: Vec<Part> = (0..m).map(unit).collect();
            assert_eq!(coupling(&c, n, &t, &u, tol, false, &never).ok(), Some(want));
        }
    }

    /// Kernels with small entries that are real (integers times powers of 2; index 2 by exact elimination).
    #[test]
    fn small_entries_of_the_kernels() {
        let b = [-1.862645149230957e-09, 0.00390625, 100663296.0, -1.4551915228366852e-11, -3.637978807091713e-12, 0.0, 0.0, 0.0, 0.0, 0.0, -32.0, 0.0, 0.0, 0.0625, 0.125, -12.0, 12582912.0, 3.602879701896397e+17, -0.03125, 0.015625, 1.7763568394002505e-15, -1.862645149230957e-09, -40.0, 6.071532165918825e-18, -8.673617379884035e-19];
        let c = [-6.51925802230835e-09, 0.001953125, -16777216.0, 3.637978807091713e-12, 3.637978807091713e-12, 5.587935447692871e-09, -0.0029296875, 0.0, 3.637978807091713e-12, 3.637978807091713e-12, 0.0, -92274688.0, -1.4411518807585587e+18, 0.15625, -0.09375, -8.0, -6291456.0, 1.4411518807585587e+17, -0.046875, 0.0078125, 3.9968028886505635e-15, -1.1641532182693481e-09, -16.0, 3.469446951953614e-18, -3.469446951953614e-18];
        assert_eq!(local_index(&c, &b, 5, 1e-10, f64::EPSILON), LocalIndex::Higher);
    }
}
