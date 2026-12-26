//! The four symmetric tridiagonal eigenproblems behind the Fourier coefficients (DLMF 28.4.5-8), for q = t >= 0
use crate::dd::{two_product, Dw};
use crate::elem::{f, pow2, X};
use crate::{ask, Cancel, Error};

/// The four families. The rows k = 0, 1, .. belong to cos 2kz, cos (2k+1)z, sin (2k+1)z, sin (2k+2)z
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    CosEven,
    CosOdd,
    SinOdd,
    SinEven,
}
use Class::*;
impl Class {
    /// frequency of row k = 2k + off
    pub fn off(self) -> usize {
        match self {
            CosEven => 0,
            CosOdd | SinOdd => 1,
            SinEven => 2,
        }
    }
    pub fn is_cos(self) -> bool {
        matches!(self, CosEven | CosOdd)
    }
}

/// An eigenvalue with its eigenvector
pub struct Solved {
    pub class: Class,
    /// the order n, in row m: n = 2m + off
    pub m: usize,
    pub t: f64,
    pub lambda: Dw,
    /// the Fourier coefficients, normalised (DLMF 28.4.9-12), with the sign of 28.4.13-16 continued to t
    pub c: Vec<X>,
    /// S = sum (-1)^k w_k c_k with w = 1, 2k+1, 1, 2k+2: +-w(pi/2) or +-w'(pi/2), the joining factor's part
    pub s: Dw,
    /// the row with the largest |c|
    pub top: usize,
    /// rows 0..good have full relative accuracy. (The matrix cut off after the last row changes c_k by a relative
    /// (c_last/c_k)^2 or so: these are 2^60 times the last or more)
    pub good: usize,
}

struct Mat {
    class: Class,
    t: f64,
}
impl Mat {
    /// the diagonal entry minus lambda
    fn d(&self, k: usize, l: Dw) -> Dw {
        let w = (2 * k + self.class.off()) as f64;
        let v = l.neg().add_f64(w * w);
        match self.class {
            CosOdd if k == 0 => v.add_f64(self.t),
            SinOdd if k == 0 => v.add_f64(-self.t),
            _ => v,
        }
    }
    /// the square of the entry between rows k-1 and k
    fn b2(&self, k: usize) -> Dw {
        let (h, l) = two_product(self.t, self.t);
        if k == 1 && self.class == CosEven { Dw::new(2.0 * h, 2.0 * l) } else { Dw::new(h, l) }
    }
    /// how many eigenvalues of the first n rows are below l (Sturm's sequence as pivots, in doubles)
    fn count(&self, n: usize, l: f64, cancel: Cancel) -> Result<usize, Error> {
        let (b1, b) = (self.b2(1).hi, self.b2(2).hi);
        let mut c = 0;
        let mut p = f64::INFINITY;
        for k in 0..n {
            ask(k, cancel)?;
            let w = (2 * k + self.class.off()) as f64;
            let mut d = w * w - l;
            if k == 0 {
                match self.class {
                    CosOdd => d += self.t,
                    SinOdd => d -= self.t,
                    _ => {}
                }
            }
            p = d - if k == 1 { b1 } else { b } / p;
            if p == 0.0 {
                p = -1e-300;
            }
            c += (p < 0.0) as usize;
        }
        Ok(c)
    }
    /// rows so that the coefficients left out, for an eigenvalue <= a, are below 2^-bits of the largest
    fn rows(&self, a: f64, m: usize, bits: f64) -> usize {
        // (row k with w^2 > a + 2t: |c_k| <= |c_(k-1)| t/(w^2 - a - t), by induction from the far end)
        let w0 = (a + 2.0 * self.t).max(0.0).sqrt();
        let mut k = ((w0 / 2.0) as usize).max(m) + 1;
        let mut s = 0.0;
        while s < bits {
            let w = (2 * k + self.class.off()) as f64;
            let r = self.t / (w * w - a - self.t);
            if r > 0.0 && r < 1.0 {
                s -= r.log2();
            } else if r <= 0.0 && w * w > a + self.t {
                break; // (t = 0)
            }
            k += 1;
        }
        k + 2
    }
}

const TAIL: f64 = 125.0;

/// The pivots of the elimination from the top (`up`) and from the bottom (`dn`)
fn pivots(a: &Mat, n: usize, l: Dw, up: &mut Vec<Dw>, dn: &mut Vec<Dw>, cancel: Cancel) -> Result<(), Error> {
    let (b1, b) = (a.b2(1), a.b2(2));
    up.clear();
    dn.clear();
    up.push(a.d(0, l));
    for k in 1..n {
        ask(k, cancel)?;
        let p = nonzero(up[k - 1], a.t);
        up.push(a.d(k, l).sub(if k == 1 { b1 } else { b }.div(p)));
    }
    dn.resize(n, Dw::ZERO);
    dn[n - 1] = a.d(n - 1, l);
    for k in (0..n - 1).rev() {
        ask(k, cancel)?;
        let p = nonzero(dn[k + 1], a.t);
        dn[k] = a.d(k, l).sub(if k == 0 { b1 } else { b }.div(p));
    }
    Ok(())
}
/// A pivot as a divisor: an exact 0 is replaced by something small. (Not in the lists: at the solution up + dn - d is 0 in the row r,
/// and one of them may be)
fn nonzero(p: Dw, t: f64) -> Dw {
    if p.hi == 0.0 { f(1e-50 * (t + 1.0)) } else { p }
}

pub fn solve(class: Class, m: usize, t: f64, rows: usize, cancel: Cancel) -> Result<Solved, Error> {
    let a = Mat { class, t };
    let n = (2 * m + class.off()) as f64;
    // |d lambda/dt| <= 2 (the mean of 2 cos 2z), so n^2 - 2t <= lambda <= n^2 + 2t; for large t the oscillator's value
    // -2t + 2 (2j + 1) sqrt t, j = n or n - 1, is less, and is taken if the count confirms it
    let mut hi = n * n + 2.0 * t;
    let slack = |x: f64| 1e-13 * (x.abs() + t);
    let mut lo = (n * n - 2.0 * t) - slack(n * n);
    if class == CosEven && m == 0 && t < 1e-20 {
        hi = 0.0; // (the eigenvalue is -t^2/2)
    } else {
        hi += slack(hi);
        let j = if class.is_cos() { n } else { n - 1.0 };
        let g = -2.0 * t + 2.0 * (2.0 * j + 1.0) * t.sqrt() + 1e-3 * t.sqrt();
        if g < hi && g > lo && a.count(a.rows(g, m, 60.0), g, cancel)? > m {
            hi = g;
        }
    }
    let mut size = a.rows(hi, m, TAIL);
    if cancel() {
        return Err(Error::Cancelled);
    }
    let lambda = if class == CosEven && m == 0 && t < 1e-20 {
        let (h, l) = two_product(t, -0.5 * t);
        Dw::new(h, l)
    } else {
        let tol = 1e-9 * (n * n + t);
        while hi - lo > tol {
            let mid = 0.5 * (lo + hi);
            if mid <= lo || mid >= hi {
                break;
            }
            if a.count(size, mid, cancel)? > m { hi = mid } else { lo = mid }
        }
        f(0.5 * (lo + hi))
    };
    // the size for the eigenvalue now known is less for low orders and large t
    size = a.rows(hi, m, TAIL).max(rows.saturating_add(8));
    if rows > 0 {
        // (all the coefficients asked for have full relative accuracy: eight rows more, and those until the pivots settle)
        size = size.max(a.rows(hi, rows, 60.0));
    }
    let (mut up, mut dn) = (Vec::with_capacity(size), Vec::with_capacity(size));
    let mut l = lambda;
    let mut r = 0;
    let mut done = class == CosEven && m == 0 && t < 1e-20;
    for it in 0..16 {
        if cancel() {
            return Err(Error::Cancelled);
        }
        pivots(&a, size, l, &mut up, &mut dn, cancel)?;
        if done {
            break;
        }
        // pivots from both ends (Parlett, Dhillon 1997, Theorem 2): gamma_r = 1/((T - l)^-1)_rr; the Rayleigh quotient of its vector is
        // l + gamma_r/|y|^2 with y_r = 1
        let gam = |k: usize| up[k].add(dn[k]).sub(a.d(k, l));
        let mut best = f64::INFINITY;
        for k in 0..size {
            ask(k, cancel)?;
            let g = gam(k).hi.abs();
            if g < best {
                best = g;
                r = k;
            }
        }
        let w = |k: usize| if k == 0 && class == CosEven { 2.0 } else { 1.0 };
        let mut sum = 1.0f64;
        let mut y = 1.0f64;
        for k in (0..r).rev() {
            ask(k, cancel)?;
            y *= -t / nonzero(up[k], t).hi;
            sum += w(k) / w(r) * y * y;
        }
        y = 1.0;
        for k in r + 1..size {
            ask(k, cancel)?;
            y *= -t * if k == 1 && class == CosEven { 2.0 } else { 1.0 } / nonzero(dn[k], t).hi;
            sum += w(k) / w(r) * y * y;
        }
        let g = gam(r);
        let step = g.div_f64(sum);
        l = l.add(step);
        // what rounding leaves in gamma
        let dr = a.d(r, l);
        let noise = l.hi.abs() + dr.hi.abs() + dr.sub(up[r]).hi.abs() + dr.sub(dn[r]).hi.abs();
        if !step.hi.is_finite() {
            return Err(Error::NoConvergence);
        }
        if step.hi.abs() <= pow2(-98) * noise {
            done = true;
        } else if it == 14 {
            return Err(Error::NoConvergence);
        }
    }
    // (the bracket is at most as wide as this, and the next eigenvalue of the class ten times as far or more: SPEC.md)
    if !done || l.hi < lo - 1e-9 * (n * n + t) || l.hi > hi + 1e-9 * (n * n + t) {
        return Err(Error::NoConvergence);
    }
    // the coefficients, from row r outwards
    let mut r = r;
    if class == CosEven && m == 0 && t < 1e-20 {
        r = 0;
    }
    let tx = X::new(f(t)).neg();
    let mut c = vec![X::ZERO; size];
    c[r] = X::ONE;
    for k in (0..r).rev() {
        ask(k, cancel)?;
        c[k] = c[k + 1].mul(tx).div(X::new(nonzero(up[k], t)));
    }
    for k in r + 1..size {
        ask(k, cancel)?;
        let v = c[k - 1].mul(tx).div(X::new(nonzero(dn[k], t)));
        c[k] = if k == 1 && class == CosEven { v.mulf(2.0) } else { v };
    }
    let mut norm = X::ZERO;
    let mut s = X::ZERO;
    let mut top = 0;
    let (mut top_e, mut top_v) = (i64::MIN, 0.0);
    for (k, &v) in c.iter().enumerate() {
        ask(k, cancel)?;
        let q = v.mul(v);
        norm = norm.add(if k == 0 && class == CosEven { q.mulf(2.0) } else { q });
        let w = match class {
            CosEven | SinOdd => 1.0,
            _ => (2 * k + class.off()) as f64,
        };
        s = s.add(v.mulf(if k % 2 == 0 { w } else { -w }));
        let av = v.m.hi.abs();
        if !v.is_zero() && (v.e > top_e || v.e == top_e && av > top_v) {
            (top, top_e, top_v) = (k, v.e, av);
        }
    }
    let last = c.last().map_or(0.0, |x| x.log2());
    let good = c.iter().rposition(|x| x.log2() >= last + 60.0).map_or(0, |k| k + 1);
    // (t = 0, or underflow to exact zeros: nothing depends on the last row)
    let good = if last == f64::NEG_INFINITY { size } else { good };
    let mut g = X::ONE.div(X::new(norm.to_dw().sqrt()));
    if (s.m.hi < 0.0) != (m % 2 == 1) {
        g = g.neg();
    }
    for (k, v) in c.iter_mut().enumerate() {
        ask(k, cancel)?;
        *v = v.mul(g);
    }
    Ok(Solved { class, m, t, lambda: l, c, s: s.mul(g).to_dw(), top, good })
}
