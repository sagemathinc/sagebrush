//! Floating-point decisions with a proved error bound (SPEC.md, section 4): the inverse of a cell's matrix, verified.

use crate::exact::{two_product, two_sum, Dd};

const U: f64 = 1.0 / (1u64 << 53) as f64;
/// more than all that is lost by underflow in a sum of products of numbers below 2 (d < 2^20)
const TINY: f64 = 1e-290;

/// The larger one; a NaN stays, wherever it is.
#[inline(always)]
fn larger(a: f64, b: f64) -> f64 {
    if a.is_nan() || a >= b { a } else { b }
}

/// (2 d + 12) u: more than the relative errors of the sums of products here, to first order and beyond, for d < 2^20.
#[inline(always)]
pub(crate) fn unit(d: usize) -> f64 {
    (2 * d + 12) as f64 * U
}

/// A d x d matrix M whose entries are known to a relative error u, an approximate inverse R, and what is proved about them.
#[derive(Default)]
pub(crate) struct Inverse {
    d: usize,
    pub m: Vec<f64>,
    pub r: Vec<f64>,
    work: Vec<f64>,
    /// bound of the largest row sum of |I - R M|; below 1/2 if `set` says yes
    pub alpha: f64,
    /// |det M|, only computed, not proved
    pub det: f64,
}

impl Inverse {
    /// Room for a matrix of size d, to be filled in.
    pub fn matrix(&mut self, d: usize) -> &mut [f64] {
        self.d = d;
        self.m.clear();
        self.m.resize(d * d, 0.0);
        &mut self.m
    }
    /// Invert `m`; true if the bound proves that every matrix with M's entries is regular.
    pub fn set(&mut self) -> bool {
        let d = self.d;
        self.r.clear();
        self.r.resize(d * d, 0.0);
        let (m, r) = (&self.m[..], &mut self.r[..]);
        // (the same steps for all; with the size known the small ones are several times faster)
        let done = match d {
            2 => invert(&mut [[0.0; 2]; 2], m.as_chunks::<2>().0, r.as_chunks_mut::<2>().0, 2),
            3 => invert(&mut [[0.0; 3]; 3], m.as_chunks::<3>().0, r.as_chunks_mut::<3>().0, 3),
            4 => invert(&mut [[0.0; 4]; 4], m.as_chunks::<4>().0, r.as_chunks_mut::<4>().0, 4),
            5 => invert(&mut [[0.0; 5]; 5], m.as_chunks::<5>().0, r.as_chunks_mut::<5>().0, 5),
            6 => invert(&mut [[0.0; 6]; 6], m.as_chunks::<6>().0, r.as_chunks_mut::<6>().0, 6),
            7 => invert(&mut [[0.0; 7]; 7], m.as_chunks::<7>().0, r.as_chunks_mut::<7>().0, 7),
            _ => {
                self.work.clear();
                self.work.resize(d * d, 0.0);
                let mut w: Vec<&mut [f64]> = self.work.chunks_exact_mut(d).collect();
                let m: Vec<&[f64]> = m.chunks_exact(d).collect();
                let mut r: Vec<&mut [f64]> = r.chunks_exact_mut(d).collect();
                invert(&mut w, &m, &mut r, d)
            }
        };
        let Some((alpha, det)) = done else { return false };
        (self.alpha, self.det) = (alpha, det);
        alpha < 0.5
    }
    /// x with M x = b for a b known to an error `error` b_j in each entry; returns a bound of every |x_j - exact|.
    pub fn solve(&self, b: &[f64], error: f64, x: &mut [f64]) -> f64 {
        let d = self.d;
        for i in 0..d {
            x[i] = (0..d).map(|k| self.r[i * d + k] * b[k]).sum();
        }
        let g = unit(d);
        let mut beta = 0.0;
        // |x - x~| <= |R| |b - M x~| / (1 - alpha)
        let s: Vec<f64> = (0..d)
            .map(|k| {
                let (mut e, mut s) = (b[k], b[k].abs());
                for j in 0..d {
                    let t = self.m[k * d + j] * x[j];
                    e -= t;
                    s += t.abs();
                }
                e.abs() + g * s + error * b[k].abs() + TINY
            })
            .collect();
        for i in 0..d {
            let v: f64 = (0..d).map(|k| self.r[i * d + k].abs() * s[k]).sum();
            beta = larger(beta, v);
        }
        beta / (1.0 - self.alpha) * (1.0 + 4.0 * g)
    }
    /// From an approximation x of a solution: y with x + y better, and a bound of |x + y - exact| in each entry.  One step of refinement,
    /// its residual in twice the precision.  The rows of the matrix are the exact differences of the points `corner(i)` from
    /// `corner(0)`.  For `free` = None the equations are M x = |rows|^2 / 2 (a centre); else the last row is that unit vector, and
    /// M x = (0, ..., 0, 1) (a normal, whose component `free` is 1).
    pub fn refine<'a>(&self, corner: impl Fn(usize) -> &'a [f64], free: Option<usize>, x: &[f64], y: &mut [f64]) -> f64 {
        let half = if free.is_none() { 0.5 } else { 0.0 };
        let d = self.d;
        let first = corner(0);
        let mut lost = Vec::with_capacity(d);
        let residual: Vec<f64> = (1..=d)
            .map(|i| {
                if let (Some(j), true) = (free, i == d) {
                    // (x_j is 1 up to a few u, so the difference is exact)
                    lost.push(0.0);
                    return 1.0 - x[j];
                }
                // sum_j m_j (half m_j - x_j), m_j = h + l exactly
                let (mut s, mut size) = (Dd(0.0, 0.0), 0.0);
                for ((a, b), &x) in corner(i).iter().zip(first).zip(x) {
                    let (h, l) = two_sum(*a, -b);
                    let (t, e) = two_sum(half * h, -x);
                    let (p, q) = two_product(h, t);
                    // (left out: products with l, e of the order u^2)
                    s = s.plus(p).plus(q + (h * (e + half * l) + l * t));
                    size += h.abs() * (h.abs() + 2.0 * x.abs());
                }
                lost.push(size * (8 * d + 40) as f64 * U * U + TINY);
                s.0
            })
            .collect();
        let g = unit(d);
        let (mut bound, mut most) = (0.0, 0.0);
        for i in 0..d {
            let row = &self.r[i * d..][..d];
            let (mut s, mut size, mut far) = (0.0, 0.0, 0.0);
            for ((r, v), l) in row.iter().zip(&residual).zip(&lost) {
                s += r * v;
                size += (r * v).abs();
                far += r.abs() * l;
            }
            y[i] = s;
            // the exact correction is (I - E)^-1 R (residual), |E| <= alpha in the norm of row sums
            let v = size * g + far;
            bound = larger(bound, v);
            most = larger(most, size);
        }
        (bound + most * self.alpha) / (1.0 - self.alpha) * (1.0 + 4.0 * g)
    }
    /// The barycentric coordinates w_1, ..., w_d of y in the simplex with corners 0 and the rows of M (y known to a relative
    /// error u), into w[1..], w_0 into w[0]; returns a bound of all their errors.
    pub fn weights(&self, y: &[f64], w: &mut [f64]) -> f64 {
        // w M = y, w = y M^-1, |M^-1 - R| <= |I - R M| |M^-1|: with the row sums a of |I - R M|, the largest entry of column i of
        // |M^-1| is at most c_i / (1 - a), c_i that of |R|, so the error of w_i is at most |y|_1 c_i a / (1 - a), and rounding
        let d = self.d;
        let g = unit(d);
        let size: f64 = y.iter().map(|v| v.abs()).sum();
        let (mut sum, mut total, mut bound) = (1.0, 1.0, 0.0);
        for i in 0..d {
            let (mut s, mut a, mut c) = (0.0, 0.0, 0.0f64);
            for k in 0..d {
                let r = self.r[k * d + i];
                let t = y[k] * r;
                s += t;
                a += t.abs();
                c = c.max(r.abs());
            }
            w[i + 1] = s;
            sum -= s;
            total += s.abs();
            // (max passes over a NaN, the sum doesn't)
            bound += size * c * (self.alpha / (1.0 - self.alpha)) + g * a + TINY * c;
        }
        w[0] = sum;
        (bound + g * total) * (1.0 + 4.0 * g)
    }
}

/// The inverse r of the d x d matrix m by elimination (w is room for it): a bound of the largest row sum of |I - r m|, and |det m| as
/// computed.  None if a pivot is 0 or not a number.
#[inline(always)]
fn invert<W, M, R>(w: &mut [W], m: &[M], r: &mut [R], d: usize) -> Option<(f64, f64)>
where
    W: AsMut<[f64]> + AsRef<[f64]>,
    M: AsRef<[f64]>,
    R: AsMut<[f64]> + AsRef<[f64]>,
{
    for i in 0..d {
        w[i].as_mut().copy_from_slice(m[i].as_ref());
        r[i].as_mut().fill(0.0);
        r[i].as_mut()[i] = 1.0;
    }
    let mut det = 1.0;
    for c in 0..d {
        let mut s = c;
        for t in c + 1..d {
            if w[t].as_ref()[c].abs() > w[s].as_ref()[c].abs() {
                s = t;
            }
        }
        if s != c {
            // (the contents: a row may be a reference)
            let [a, b] = w.get_disjoint_mut([s, c]).ok()?;
            a.as_mut().swap_with_slice(b.as_mut());
            let [a, b] = r.get_disjoint_mut([s, c]).ok()?;
            a.as_mut().swap_with_slice(b.as_mut());
        }
        let v = w[c].as_ref()[c];
        if !(v.abs() > 0.0) {
            return None;
        }
        det *= v.abs();
        let v = 1.0 / v;
        w[c].as_mut().iter_mut().for_each(|x| *x *= v);
        r[c].as_mut().iter_mut().for_each(|x| *x *= v);
        for t in 0..d {
            if t == c {
                continue;
            }
            let [wt, wc] = w.get_disjoint_mut([t, c]).ok()?;
            let [rt, rc] = r.get_disjoint_mut([t, c]).ok()?;
            let f = wt.as_ref()[c];
            wt.as_mut().iter_mut().zip(wc.as_ref()).for_each(|(a, b)| *a -= f * b);
            rt.as_mut().iter_mut().zip(rc.as_ref()).for_each(|(a, b)| *a -= f * b);
        }
    }
    let g = unit(d);
    let mut alpha = 0.0;
    for (i, (r, w)) in r.iter().zip(w).enumerate() {
        // row i of r m - I, and of |r| |m| + I (in the first row's room of w)
        let e = w.as_mut();
        e.fill(0.0);
        let mut size = 1.0;
        for (&r, m) in r.as_ref().iter().zip(m) {
            for (e, &m) in e.iter_mut().zip(m.as_ref()) {
                *e += r * m;
                size += (r * m).abs();
            }
        }
        e[i] -= 1.0;
        let row = e.iter().map(|e| e.abs()).sum::<f64>() + 2.0 * g * size;
        alpha = larger(alpha, row);
    }
    Some((alpha * (1.0 + g), det))
}

/// The sign of |y|^2 - 2 x.y for y = q - p rounded, x known up to `beta` in each entry; None if the bound doesn't tell.
#[inline(always)]
pub(crate) fn sphere(p: &[f64], q: &[f64], x: &[f64], beta: f64) -> Option<bool> {
    let (mut s, mut size, mut one) = (0.0, 0.0, 0.0);
    for j in 0..x.len() {
        let y = q[j] - p[j];
        let t = y - 2.0 * x[j];
        s += y * t;
        size += y.abs() * (y.abs() + 2.0 * x[j].abs());
        one += y.abs();
    }
    let bound = (unit(x.len()) * size + 2.0 * beta * one) * (1.0 + 1e-10) + TINY;
    if s.abs() > bound { Some(s < 0.0) } else { None }
}

/// The sign of n.(q - p) with n known up to `beta` in each entry; None if the bound doesn't tell.
#[inline(always)]
pub(crate) fn side(p: &[f64], q: &[f64], n: &[f64], beta: f64) -> (Option<bool>, f64) {
    let (mut s, mut size, mut one) = (0.0, 0.0, 0.0);
    for j in 0..n.len() {
        let y = q[j] - p[j];
        s += y * n[j];
        size += (y * n[j]).abs();
        one += y.abs();
    }
    let bound = (unit(n.len()) * size + beta * one) * (1.0 + 1e-10) + TINY;
    (if s.abs() > bound { Some(s > 0.0) } else { None }, s)
}
