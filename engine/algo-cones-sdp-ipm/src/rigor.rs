//! Verified bounds: every number returned here is proved for the exact input, rounding included.
//!
//! The eigenvalue bound follows S. M. Rump, "Verification of positive definiteness", BIT 46 (2006), Theorem 2.3; the
//! bound for the optimal value follows C. Jansson, D. Chaykin, C. Keil, "Rigorous error bounds for the optimal value
//! in semidefinite programming", SIAM J. Numer. Anal. 46 (2007), Theorem 3.2 (with traces in place of n lambda_max).
//! The proofs are in SPEC.md, section 6.

use crate::dense::{lanczos_min, matvec, poll, zeros, Cancel};
use crate::problem::{Block, Item, Problem};
use crate::Error;

const EPS: f64 = f64::EPSILON / 2.0;
const ETA: f64 = 5e-324;

/// The next double above / below. NaN stays. An infinity that would move inwards becomes the largest finite double
/// of its sign: right for a bound, since an operation that overflowed has an exact result beyond that double.
fn up(v: f64) -> f64 {
    v.next_up()
}
fn down(v: f64) -> f64 {
    v.next_down()
}

/// An interval holding a real number.
#[derive(Clone, Copy)]
struct Iv {
    lo: f64,
    hi: f64,
}

impl Iv {
    fn point(v: f64) -> Iv {
        Iv { lo: v, hi: v }
    }
    /// adds a * b
    fn add_product(&mut self, a: f64, b: f64) {
        let p = a * b;
        let (l, h) = if a == 0.0 || b == 0.0 { (0.0, 0.0) } else { (down(p), up(p)) };
        if l != 0.0 || h != 0.0 {
            self.lo = down(self.lo + l);
            self.hi = up(self.hi + h);
        }
    }
}

/// Plain Cholesky of the upper triangle of `a` (column-major n x n) in ordinary double arithmetic, no fused
/// operations. True if every pivot was positive. `a` is overwritten.
fn completes(a: &mut [f64], n: usize, cancel: Cancel) -> Result<bool, Error> {
    // rows of the factor are kept as columns of the lower triangle: a[i + j n], i >= j
    for j in 0..n {
        for i in 0..j {
            a[j + i * n] = a[i + j * n];
        }
    }
    const NB: usize = 48;
    for j0 in (0..n).step_by(NB) {
        poll(cancel)?;
        let j1 = (j0 + NB).min(n);
        // the block column minus the contribution of the finished columns
        let (done, rest) = a.split_at_mut(j0 * n);
        for (c0, group) in (0..j0).step_by(4).map(|c| (c, c..(c + 4).min(j0))) {
            for j in j0..j1 {
                let col = &mut rest[(j - j0) * n + j..(j - j0 + 1) * n];
                if group.len() == 4 {
                    let k = |c: usize| &done[(c0 + c) * n + j..(c0 + c + 1) * n];
                    let (p, q, r, s) = (k(0), k(1), k(2), k(3));
                    let (tp, tq, tr, ts) = (p[0], q[0], r[0], s[0]);
                    for ((((v, p), q), r), s) in col.iter_mut().zip(p).zip(q).zip(r).zip(s) {
                        *v = (((*v - tp * p) - tq * q) - tr * r) - ts * s;
                    }
                } else {
                    for c in group.clone() {
                        let p = &done[c * n + j..(c + 1) * n];
                        let t = p[0];
                        for (v, p) in col.iter_mut().zip(p) {
                            *v -= t * p;
                        }
                    }
                }
            }
        }
        for j in j0..j1 {
            for c in j0..j {
                let (l, r) = rest.split_at_mut((j - j0) * n);
                let p = &l[(c - j0) * n + j..(c - j0 + 1) * n];
                let t = p[0];
                for (v, p) in r[j..n].iter_mut().zip(p) {
                    *v -= t * p;
                }
            }
            let col = &mut rest[(j - j0) * n + j..(j - j0 + 1) * n];
            if !(col[0] > 0.0 && col[0] < f64::INFINITY) {
                return Ok(false);
            }
            let d = col[0].sqrt();
            col[0] = d;
            for v in &mut col[1..] {
                *v /= d;
            }
        }
    }
    Ok(true)
}

/// c with: if the Cholesky factorization of A (order n, positive diagonal) completes, then lambda_min(A) >= -c.
/// `trace` >= trace A, `top` >= every diagonal element.
fn rump(n: usize, trace: f64, top: f64) -> f64 {
    let k = (n + 1) as f64;
    // gamma = k eps / (1 - k eps), gamma / (1 - gamma) = k eps / (1 - 2 k eps)
    let ke = up(k * EPS);
    let den = down(1.0 - up(2.0 * ke));
    if !(den > 0.0) {
        return f64::INFINITY;
    }
    let first = up(up(ke / den) * trace);
    let second = up(up(up(up(2.0 * n as f64 + top) * 3.0) * n as f64) * ETA);
    up(first + second)
}

/// A verified lower bound for the least eigenvalue of every symmetric matrix within `rad` of the symmetric `mid`
/// (elementwise; upper triangles are read). -infinity if none was found. Without `sharp`, some positive number is
/// enough when the matrix is positive definite.
fn least(mid: &[f64], rad: Option<&[f64]>, n: usize, sharp: bool, cancel: Cancel) -> Result<f64, Error> {
    if !(0..n).all(|j| mid[j * n..j * n + j + 1].iter().all(|v| v.is_finite())) {
        return Ok(f64::NEG_INFINITY);
    }
    // the norm of the radius matrix is at most its largest row sum
    let mut spread = 0.0f64;
    if let Some(r) = rad {
        let mut sums = vec![0.0f64; n];
        for j in 0..n {
            for i in 0..=j {
                let v = r[i + j * n];
                sums[i] = up(sums[i] + v);
                if i != j {
                    sums[j] = up(sums[j] + v);
                }
            }
        }
        for s in sums {
            if !s.is_finite() {
                return Ok(f64::NEG_INFINITY);
            }
            spread = spread.max(s);
        }
    }
    let mut work = zeros(n * n)?;
    // tries to show lambda_min(mid) >= about s; returns the bound proved
    let mut attempt = |s: f64| -> Result<Option<f64>, Error> {
        work.copy_from_slice(mid);
        let (mut trace, mut top, mut low) = (0.0f64, 0.0f64, f64::INFINITY);
        for i in 0..n {
            let f = mid[i * (n + 1)];
            let v = f - s;
            if !(v > 0.0 && v.is_finite()) {
                return Ok(None);
            }
            work[i * (n + 1)] = v;
            // mid = work + E with E diagonal: lambda_min(mid) >= lambda_min(work) + min E
            low = low.min(down(f - v));
            trace = up(trace + v);
            top = top.max(v);
        }
        if !completes(&mut work, n, cancel)? {
            return Ok(None);
        }
        let b = down(down(low - rump(n, trace, top)) - spread);
        Ok(if b.is_nan() { None } else { Some(b) })
    };
    // first: is it positive definite with room to spare?
    let (mut trace, mut top) = (0.0f64, 0.0f64);
    for i in 0..n {
        trace = up(trace + mid[i * (n + 1)].abs());
        top = top.max(mid[i * (n + 1)].abs());
    }
    let unit = rump(n, trace, top);
    if !unit.is_finite() {
        return Ok(f64::NEG_INFINITY);
    }
    if !sharp {
        if let Some(b) = attempt(2.0 * unit + 4.0 * EPS * top + 1.01 * spread)? {
            return Ok(b);
        }
    }
    // then below the estimate of the least eigenvalue
    let mut full = mid.to_vec();
    for j in 0..n {
        for i in 0..j {
            full[j + i * n] = full[i + j * n];
        }
    }
    let size = (0..n).map(|j| full[j * n..(j + 1) * n].iter().map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max);
    let est = lanczos_min(n, 300, 1e-10, cancel, |v, w| matvec(&full, n, v, w))?;
    let est = if est.is_finite() { est } else { -size };
    // the shift makes the trace grow by n |est|: count that in
    let mut margin = rump(n, trace + n as f64 * est.abs(), top + est.abs()) * 1.01 + 1e-9 * est.abs();
    for _ in 0..40 {
        if let Some(b) = attempt(est - margin)? {
            return Ok(b);
        }
        margin *= 4.0;
        if margin > 8.0 * size {
            break;
        }
    }
    attempt(-2.0 * size).map(|b| b.unwrap_or(f64::NEG_INFINITY))
}

/// A verified lower bound for the least eigenvalue of a symmetric matrix (column-major, n x n; only the elements with
/// row <= column are read). -infinity when nothing could be proved (for example with NaN or overflow).
pub fn least_eigenvalue_bound(a: &[f64], n: usize, cancel: &dyn Fn() -> bool) -> Result<f64, Error> {
    if n == 0 || n.checked_mul(n) != Some(a.len()) {
        return Err(Error::BadArgument("the matrix must have n * n elements, n > 0"));
    }
    least(a, None, n, true, cancel)
}

/// Verified lower bounds, one per block, for the least eigenvalue of c C - sum y_i A_i (c = 0 or 1).
fn slack(p: &Problem, with_c: bool, y: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    // the items of each block, with their multiplier
    let mut lists: Vec<Vec<(f64, &Item)>> = vec![Vec::new(); p.blocks.len()];
    let first = usize::from(!with_c);
    for (k, l) in p.mats.iter().enumerate().skip(first) {
        let t = if k == 0 { 1.0 } else { -y[k - 1] };
        for i in l {
            lists[i.block].push((t, i));
        }
    }
    let mut out = Vec::with_capacity(p.blocks.len());
    for (b, l) in p.blocks.iter().zip(&lists) {
        poll(cancel)?;
        let len = b.len().ok_or(Error::OutOfMemory)?;
        let (mut lo, mut hi) = (zeros(len)?, zeros(len)?);
        for (t, i) in l {
            let at = match *b {
                Block::Dense(n) => i.row + i.col * n,
                Block::Diag(_) => i.row,
            };
            let mut v = Iv { lo: lo[at], hi: hi[at] };
            if *t == 1.0 {
                // exact product
                v = if v.lo == 0.0 && v.hi == 0.0 { Iv::point(i.v) } else { Iv { lo: down(v.lo + i.v), hi: up(v.hi + i.v) } };
            } else {
                v.add_product(*t, i.v);
            }
            lo[at] = v.lo;
            hi[at] = v.hi;
        }
        out.push(match *b {
            // NaN (from infinities) must not get lost in a minimum
            Block::Diag(_) => lo.iter().fold(f64::INFINITY, |m, v| if v.is_nan() || m.is_nan() { f64::NAN } else { m.min(*v) }),
            Block::Dense(n) => {
                for (l, h) in lo.iter_mut().zip(hi.iter_mut()) {
                    let mid = *l + 0.5 * (*h - *l);
                    let rad = if l == h { 0.0 } else { up((*h - mid).max(mid - *l)) };
                    // a NaN here is found by the test for finite numbers in `least`
                    *h = if mid.is_finite() { rad } else { f64::INFINITY };
                    *l = mid;
                }
                // a row of zeros gives the eigenvalue 0 and no more; what is left may be positive definite
                let keep: Vec<usize> = (0..n).filter(|&i| (0..n).any(|j| { let at = i.min(j) + i.max(j) * n; lo[at] != 0.0 || hi[at] != 0.0 })).collect();
                let k = keep.len();
                if k == n {
                    least(&lo, Some(&hi), n, false, cancel)?
                } else if k == 0 {
                    0.0
                } else {
                    let (mut a, mut r) = (zeros(k * k)?, zeros(k * k)?);
                    for (t, &j) in keep.iter().enumerate() {
                        for (s, &i) in keep[..=t].iter().enumerate() {
                            a[s + t * k] = lo[i + j * n];
                            r[s + t * k] = hi[i + j * n];
                        }
                    }
                    least(&a, Some(&r), k, false, cancel)?.min(0.0)
                }
            }
        });
    }
    Ok(out.into_iter().map(|v| if v.is_nan() { f64::NEG_INFINITY } else { v }).collect())
}

/// b'y as an interval
fn value(b: &[f64], y: &[f64]) -> Iv {
    let mut s = Iv::point(0.0);
    for (b, y) in b.iter().zip(y) {
        s.add_product(*b, *y);
    }
    s
}

/// The result of [`lower_bound`].
#[derive(Debug, Clone, PartialEq)]
pub struct LowerBound {
    /// no feasible X that keeps the trace bounds has <C, X> below this; -infinity if nothing was proved
    pub bound: f64,
    /// verified lower bounds for the least eigenvalue of C - sum y_i A_i, one per block; for a positive definite
    /// block only some positive number
    pub least_eigenvalues: Vec<f64>,
}

/// A proved lower bound for the optimal value of the problem, from any y (best: the y of [`crate::solve`]) and
/// upper bounds `trace[k]` >= trace X_k that hold for some optimal X, or for all feasible X, and that the caller
/// vouches for (infinity where none is known). For a `Diag` block the trace is the sum of its variables.
pub fn lower_bound(p: &Problem, y: &[f64], trace: &[f64], cancel: &dyn Fn() -> bool) -> Result<LowerBound, Error> {
    check_arguments(p, y)?;
    if trace.len() != p.blocks.len() || trace.iter().any(|t| t.is_nan() || *t < 0.0) {
        return Err(Error::BadArgument("one trace bound >= 0 per block"));
    }
    let d = slack(p, true, y, cancel)?;
    let mut s = value(&p.b, y).lo;
    for (d, t) in d.iter().zip(trace) {
        if *d < 0.0 && *t > 0.0 {
            s = down(s + down(d * t));
        }
    }
    let bound = if s.is_nan() || s == f64::INFINITY { f64::NEG_INFINITY } else { s };
    Ok(LowerBound { bound, least_eigenvalues: d })
}

/// A proved lower bound for the optimal value that needs no trace bounds: b'z for z = (1 - t) y + t inner with a small
/// t for which C - sum z_i A_i is proved to be psd. `inner` is a strictly feasible point of (D), such as
/// `dual_interior` of [`crate::Solution`]. The bound is -infinity if no t was found. Returns the bound and z.
pub fn lower_bound_from_interior(p: &Problem, y: &[f64], inner: &[f64], cancel: &dyn Fn() -> bool) -> Result<(f64, Vec<f64>), Error> {
    check_arguments(p, y)?;
    check_arguments(p, inner)?;
    Ok(search(p, y, inner, f64::NEG_INFINITY, cancel)?.unwrap_or_else(|| (f64::NEG_INFINITY, inner.to_vec())))
}

/// The search of [`lower_bound_from_interior`], given up as soon as the bound falls below `floor`.
pub(crate) fn search(p: &Problem, y: &[f64], inner: &[f64], floor: f64, cancel: Cancel) -> Result<Option<(f64, Vec<f64>)>, Error> {
    let mut t = 0.0f64;
    loop {
        // any rounding here is harmless: what is proved is proved for the z computed
        let z: Vec<f64> = y.iter().zip(inner).map(|(a, b)| if t >= 1.0 { *b } else { (1.0 - t) * a + t * b }).collect();
        let v = value(&p.b, &z).lo;
        let v = if v.is_nan() || v == f64::INFINITY { f64::NEG_INFINITY } else { v };
        if v < floor {
            return Ok(None);
        }
        if z.iter().all(|v| v.is_finite()) && slack(p, true, &z, cancel)?.iter().all(|d| *d >= 0.0) {
            return Ok(Some((v, z)));
        }
        if t >= 1.0 {
            return Ok(None);
        }
        t = if t == 0.0 { 1e-14 } else { (t * 6.0).min(1.0) };
    }
}

/// True if it is proved, rounding included, that b'y > 0 and -sum y_i A_i is psd: then no X is feasible.
/// False says nothing.
pub fn prove_primal_infeasible(p: &Problem, y: &[f64], cancel: &dyn Fn() -> bool) -> Result<bool, Error> {
    check_arguments(p, y)?;
    if !(value(&p.b, y).lo > 0.0) {
        return Ok(false);
    }
    Ok(slack(p, false, y, cancel)?.iter().all(|d| *d >= 0.0))
}

/// Is C - sum y_i A_i proved to be positive definite?
pub(crate) fn strictly_feasible(p: &Problem, y: &[f64], cancel: Cancel) -> Result<bool, Error> {
    if check_arguments(p, y).is_err() {
        return Ok(false);
    }
    Ok(slack(p, true, y, cancel)?.iter().all(|d| *d > 0.0))
}

fn check_arguments(p: &Problem, y: &[f64]) -> Result<(), Error> {
    if y.len() != p.b.len() || !y.iter().all(|v| v.is_finite()) {
        return Err(Error::BadArgument("y must have one finite number per constraint"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constants_of_the_eigenvalue_bound() {
        // Rump 2006, Theorem 2.3: 4u / (1 - 8u) * 4 for n = 3 and trace 4; 3 n (2n + top) 2^-1074 for trace 0
        for (got, exact) in [(rump(3, 4.0, 0.0), 1.776_356_839_400_252e-15), (rump(999, 1.0, 0.0), 1.110_223_024_625_403e-13), (rump(3, 0.0, 1e300), 4.446_590_812_571_219e-23)] {
            assert!(got >= exact * (1.0 - 1e-15) && got <= exact * (1.0 + 1e-14), "{got:e} {exact:e}");
        }
        assert_eq!(rump(1 << 53, 1.0, 1.0), f64::INFINITY);
    }

    #[test]
    fn intervals_hold_the_exact_result() {
        // 0.1 * 0.1 (the doubles) is 0.01000000000000000111022..., between two doubles; 3 times that
        let mut s = Iv::point(0.0);
        s.add_product(0.1, 0.1);
        assert!(s.lo < 0.010000000000000002 && s.hi >= 0.010000000000000002 && s.hi - s.lo < 1e-17);
        s.add_product(1.0, 1e-30);
        s.add_product(-1.0, 0.01);
        // the exact value is 9.0205...e-19
        assert!(s.lo < 9.02e-19 && s.hi > 9.03e-19 && s.hi - s.lo < 3e-17, "{} {}", s.lo, s.hi);
        assert_eq!((up(1.0), down(1.0)), (1.0 + 2.0 * EPS, 1.0 - EPS));
        // the rounding of the product alone: a sum that is exact (exact - rounded, from rationals, for each product)
        for (a, b, error) in [(0.1, 0.1, -8.326_672_684_688_674e-19), (0.1, 0.3, 1.665_334_536_937_734_7e-18)] {
            let mut s = Iv::point(-(a * b));
            s.add_product(a, b);
            assert!(s.lo <= error && s.hi >= error, "{a} {b}");
        }
        // the rounding of the sum alone: 1 + 3 2^-54 is rounded up, 1 + 2^-54 down
        for (t, k) in [(3.0, 1.0), (1.0, 1.0)] {
            let mut s = Iv::point(1.0);
            s.add_product(t * EPS / 2.0, k);
            assert!(s.lo <= 1.0 && s.hi >= 1.0 + 2.0 * EPS);
        }
    }

    #[test]
    fn the_error_term_is_subtracted() {
        // I of order 2: shifted by s = 2 c + 4u with c = 6u / (1 - 6u); shown is s - c = 10u (u = 2^-53), up to O(u^2)
        let got = least(&[1.0, 0.0, 0.0, 1.0], None, 2, false, &|| false).unwrap();
        assert!((got / (10.0 * EPS) - 1.0).abs() < 1e-3, "{}", got / EPS);
    }

    #[test]
    fn strictly_means_above_zero() {
        // C = diag(2, 1), A = I: C - y A is positive definite for y < 1
        let e = |mat, row, value| crate::problem::Entry { mat, block: 0, row, col: row, value };
        for block in [Block::Diag(2), Block::Dense(2)] {
            let p = Problem::new(&[block], &[1.0], &[e(0, 0, 2.0), e(0, 1, 1.0), e(1, 0, 1.0), e(1, 1, 1.0)]).unwrap();
            for (y, want) in [(0.999, true), (1.0, false), (1.001, false), (1.5, false), (3.0, false)] {
                assert_eq!(strictly_feasible(&p, &[y], &|| false), Ok(want), "{y}");
            }
        }
    }

    #[test]
    fn the_radius_counts() {
        // I with a radius: the least eigenvalue of a matrix within it is 1 - (the largest row sum) at least
        for (r, want) in [([0.0, 0.0, 0.25, 0.0], 0.75), ([0.25, 0.0, 0.25, 0.0], 0.5), ([0.0, 0.0, 0.25, 0.25], 0.5), ([0.5, 0.0, 1.0, 0.0], -0.5)] {
            for sharp in [true, false] {
                let got = least(&[1.0, 0.0, 0.0, 1.0], Some(&r), 2, sharp, &|| false).unwrap();
                assert!(got <= want && (got > want - 1e-8 || !sharp && want > 0.0 && got > 0.0), "{r:?} {got}");
            }
        }
    }
}
