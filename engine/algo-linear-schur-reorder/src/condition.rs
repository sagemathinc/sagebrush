//! How sensitive the leading cluster of a Schur form is, and its invariant subspace.
use crate::reorder::{check_form, poll, Error};
use crate::scalar::{add_product, adjoint, exponent, finite, largest, plain, shift, shifted, times, Scalar};
use crate::small::{order, sylvester_small, tiny, Blocks};
use crate::Field;
use eig_dense::{Cancel, C64};
use std::cell::Cell;

/// Condition numbers of the leading m eigenvalues of a Schur form T = [T11 T12; 0 T22], T11 of order m.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Condition {
    /// The mean of the eigenvalues of T11.
    pub mean: C64,
    /// 1 / sqrt(1 + ||X||_F^2) with T11 X - X T22 = T12, computed: a lower bound, up to rounding, of 1 / ||P||_2 for the
    /// spectral projector P = [I -X; 0 0] (its sign doesn't matter), too small by a factor of sqrt(min(m, n - m)) at most.
    /// Not if a pivot below 2^-52 max |t_ij| was replaced: then the two parts have a common eigenvalue as far as rounding
    /// can tell, `sep` is at most 2^-52 max |t_ij|, and s may be far too large. 1 if m = 0 or m = n. 0 if X can't be
    /// represented.
    pub s: f64,
    /// An estimate of 1 / ||K^-1||_1 for the map K X = T11 X - X T22. The norm is estimated from below, so this is not
    /// smaller than the true value (up to rounding) and may be too large. It is at most the smallest distance between a
    /// diagonal entry of T11 and one of T22 that are blocks of order 1, or 2^-52 max |t_ij| if that is larger.
    /// ||T||_1 if m = 0 or m = n. 0 if the estimate can't be represented.
    pub sep: f64,
    /// ||T||_1.
    pub norm: f64,
}

/// T11 and T22 in the scaled matrix.
struct Equation<'a, T> {
    t: &'a [T],
    n: usize,
    smin: f64,
    /// The smallest bound of sep_1 that the small solves met (`solve_small`).
    bound: Cell<f64>,
    cancel: Cancel<'a>,
}
impl<T: Blocks> Equation<'_, T> {
    /// Splits the blocks a..b in the middle; None if there is only one block.
    fn half(&self, a: usize, b: usize) -> Option<usize> {
        let k = b - a;
        if k <= order(self.t, self.n, a) {
            return None;
        }
        let mut c = a + k / 2;
        if self.t[c + (c - 1) * self.n] != T::default() {
            // inside a pair, so k > 2 and c + 1 < b
            c += 1;
        }
        Some(c)
    }
    /// C := X with A X - X B = C, or A^H X - X B^H = C, for the diagonal parts A = T(a0..a1, a0..a1) and B = T(b0..b1, b0..b1).
    fn solve(&self, adj: bool, (a0, a1): (usize, usize), (b0, b1): (usize, usize), c: &mut [T], ld: usize) -> Result<(), Error> {
        let (n, t) = (self.n, self.t);
        let (p, q) = (a1 - a0, b1 - b0);
        if p * q > 1024 {
            poll(self.cancel)?;
        }
        let (a, b) = (self.half(a0, a1), self.half(b0, b1));
        if let Some(h) = a.filter(|_| p >= q || b.is_none()) {
            // rows a0..h and h..a1, coupled by E = T(a0..h, h..a1)
            let r = h - a0;
            let e = &t[a0 + h * n..];
            let mut save: Vec<T> = Vec::with_capacity(p * q);
            let (first, second) = if adj { ((a0, h, 0), (h, a1, r)) } else { ((h, a1, r), (a0, h, 0)) };
            self.solve(adj, (first.0, first.1), (b0, b1), &mut c[first.2..], ld)?;
            let k = first.1 - first.0;
            for j in 0..q {
                save.extend_from_slice(&c[first.2 + j * ld..first.2 + j * ld + k]);
            }
            let e = if adj { adjoint(e, n) } else { plain(e, n) };
            add_product(p - k, q, k, -1.0, e, plain(&save, k), &mut c[second.2..], ld, self.cancel)?;
            return self.solve(adj, (second.0, second.1), (b0, b1), &mut c[second.2..], ld);
        }
        if let Some(h) = b {
            // columns b0..h and h..b1, coupled by F = T(b0..h, h..b1)
            let r = h - b0;
            let f = &t[b0 + h * n..];
            let (left, right) = c.split_at_mut(r * ld);
            if adj {
                self.solve(adj, (a0, a1), (h, b1), right, ld)?;
                add_product(p, r, q - r, 1.0, plain(right, ld), adjoint(f, n), left, ld, self.cancel)?;
                return self.solve(adj, (a0, a1), (b0, h), left, ld);
            }
            self.solve(adj, (a0, a1), (b0, h), left, ld)?;
            add_product(p, q - r, r, 1.0, plain(left, ld), plain(f, n), right, ld, self.cancel)?;
            return self.solve(adj, (a0, a1), (h, b1), right, ld);
        }
        let mut x = [T::default(); 4];
        for j in 0..q {
            x[j * p..j * p + p].copy_from_slice(&c[j * ld..j * ld + p]);
        }
        let bound = sylvester_small(p, q, adj, |i, j| t[a0 + i + (a0 + j) * n], |i, j| t[b0 + i + (b0 + j) * n], &mut x, self.smin);
        self.bound.set(self.bound.get().min(bound));
        for j in 0..q {
            c[j * ld..j * ld + p].copy_from_slice(&x[j * p..j * p + p]);
        }
        Ok(())
    }
}

/// Condition numbers of the leading cluster of order m of a Schur form. If T has the backward error d (in the 2-norm, small),
/// the mean of the cluster is off by about d / s, and its invariant subspace by an angle of about d / sep.
pub fn cluster_condition<T: Field>(t: &[T], n: usize, m: usize, cancel: Cancel) -> Result<Condition, Error> {
    check_form(t, n)?;
    if m > n || (m > 0 && m < n && t[m + (m - 1) * n] != T::default()) {
        return Err(Error::CutsBlock);
    }
    let e = exponent(largest(t));
    let t = shifted(t, -e);
    let norm = t.chunks_exact(n.max(1)).fold(0.0f64, |m, c| m.max(c.iter().map(|x| x.size()).sum()));
    let mut mean = C64::ZERO;
    for j in 0..m {
        let (a, b) = t[j + j * n].parts();
        mean += C64::new(a / m as f64, b / m as f64);
    }
    let (mean, norm1) = (shift(mean, e), shift(norm, e));
    if !norm1.is_finite() || !finite(&[mean]) {
        return Err(Error::Overflow);
    }
    if m == 0 || m == n {
        return Ok(Condition { mean, s: 1.0, sep: norm1, norm: norm1 });
    }
    let eq = Equation { t: &t, n, smin: f64::EPSILON * largest(&t).max(f64::MIN_POSITIVE), bound: Cell::new(f64::INFINITY), cancel };
    let k = n - m;
    // X, times a tiny number: X itself may be beyond the range
    let mut x: Vec<T> = (m..n).flat_map(|j| t[j * n..j * n + m].iter().map(|x| times(*x, tiny()))).collect();
    eq.solve(false, (0, m), (m, n), &mut x, m)?;
    let s = if finite(&x) {
        let e = exponent(largest(&x));
        let f = crate::scalar::frobenius(&shifted(&x, -e));
        // ||X|| = f 2^e / tiny = f 2^(e + 400)
        1.0 / shift(f, e + 400).hypot(1.0)
    } else {
        0.0
    };
    // the inverse of K, times a tiny number
    let inverse = |adj: bool, x: &mut [T]| {
        x.iter_mut().for_each(|x| *x = times(*x, tiny()));
        eq.solve(adj, (0, m), (m, n), x, m)
    };
    let sep = match one_norm(m * k, &inverse, cancel)? {
        // (the inverse of a diagonal block of K is a block of K^-1, so its bound holds for K)
        Some(est) if est > 0.0 => shift(1.0 / est, e - 400).min(shift(eq.bound.get(), e)),
        _ => 0.0,
    };
    if sep.is_finite() { Ok(Condition { mean, s, sep, norm: norm1 }) } else { Err(Error::Overflow) }
}

/// x / |x|, and 1 for 0.
fn sign<T: Scalar>(x: T) -> T {
    let (a, b) = x.parts();
    let big = a.abs().max(b.abs());
    if big == 0.0 || !big.is_finite() {
        return T::of(1.0);
    }
    // (brought near 1 first: a subnormal number has few bits)
    let x = shift(x, -exponent(big));
    let (size, (a, b)) = (x.size(), x.parts());
    T::new(a / size, b / size)
}

/// A lower bound of the 1-norm of the linear map `apply(false, x)` of vectors of n > 0 numbers, `apply(true, x)` being its adjoint, both in
/// place, by Hager and Higham's method: LAPACK's dlacn2 and zlacn2, but for two things: it returns the largest value seen, not the
/// last, and signs opposite to the ones before end it as equal ones do.  None if a number leaves the range.
fn one_norm<T: Scalar>(n: usize, apply: &dyn Fn(bool, &mut [T]) -> Result<(), Error>, cancel: Cancel) -> Result<Option<f64>, Error> {
    // (y = A x, in x's place, and its norm)
    let forward = |x: &mut Vec<T>| -> Result<f64, Error> {
        poll(cancel)?;
        apply(false, x)?;
        Ok(x.iter().map(|x| x.size()).sum())
    };
    let mut x: Vec<T> = vec![T::of(1.0 / n as f64); n];
    let mut best = forward(&mut x)?;
    if !best.is_finite() {
        return Ok(None);
    }
    if n == 1 {
        return Ok(Some(best));
    }
    let mut xi: Vec<T> = x.iter().map(|y| sign(*y)).collect();
    let (mut old, mut last) = (best, None);
    for step in 0..4 {
        // the place of the largest entry of A^H xi
        poll(cancel)?;
        x.copy_from_slice(&xi);
        apply(true, &mut x)?;
        if !finite(&x) {
            return Ok(None);
        }
        let mut j = (0, -1.0);
        for (i, z) in x.iter().enumerate() {
            if z.size() > j.1 {
                j = (i, z.size());
            }
        }
        if last.is_some_and(|l: usize| x[l].size() == j.1) {
            break;
        }
        last = Some(j.0);
        x.fill(T::default());
        x[j.0] = T::of(1.0);
        let est = forward(&mut x)?;
        if !est.is_finite() {
            return Ok(None);
        }
        let (mut same, mut opposite) = (true, true);
        for (s, y) in xi.iter_mut().zip(&x) {
            let u = sign(*y);
            same &= u == *s;
            opposite &= u == -*s;
            *s = u;
        }
        best = best.max(est);
        if same || opposite || est <= old || step == 3 {
            break;
        }
        old = est;
    }
    // the extra vector of alternating signs, here with 1-norm 1
    let d = 1.5 * n as f64;
    for (i, x) in x.iter_mut().enumerate() {
        let b = (1.0 + i as f64 / (n - 1) as f64) / d;
        *x = T::of(if i % 2 == 0 { b } else { -b });
    }
    let est = forward(&mut x)?;
    Ok(est.is_finite().then(|| best.max(est)))
}
