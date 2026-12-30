//! Eigenvalues of a companion matrix in O(n^2) time and O(n) storage: Francis's algorithm on
//! A = Q_1..Q_{n-1} D C_n*..C_1* (B_1..B_n + e_1 y^T), every factor a rotator, y never stored
//! (Aurentz, Mach, Vandebril, Watkins, SIAM J. Matrix Anal. Appl. 36 (2015) and 39 (2018)).
//!
//! A rotator (c, s) with s real acts on rows i, i+1 as [c -s; s conj(c)].
use crate::dense::eig2;
use crate::types::{poll, C64, Cancel, Error};
use core::ops::{Add, Mul, Neg, Sub};

pub(crate) trait Scalar:
    Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self>
{
    const ONE: Self;
    fn conj(self) -> Self;
    fn scale(self, s: f64) -> Self;
    fn norm2(self) -> f64;
    fn abs(self) -> f64;
    fn re(self) -> f64;
    /// self = |self| phase
    fn phase(self) -> Self;
}
impl Scalar for f64 {
    const ONE: f64 = 1.0;
    #[inline(always)]
    fn conj(self) -> f64 {
        self
    }
    #[inline(always)]
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    #[inline(always)]
    fn norm2(self) -> f64 {
        self * self
    }
    #[inline(always)]
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self
    }
    #[inline(always)]
    fn phase(self) -> f64 {
        1f64.copysign(self)
    }
}
impl Scalar for C64 {
    const ONE: C64 = C64::ONE;
    #[inline(always)]
    fn conj(self) -> C64 {
        C64::conj(self)
    }
    #[inline(always)]
    fn scale(self, s: f64) -> C64 {
        C64::scale(self, s)
    }
    #[inline(always)]
    fn norm2(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    #[inline(always)]
    fn abs(self) -> f64 {
        C64::abs(self)
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self.re
    }
    #[inline(always)]
    fn phase(self) -> C64 {
        let a = self.abs();
        if a == 0.0 {
            C64::ONE
        } else {
            self.scale(1.0 / a)
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct Rot<T> {
    c: T,
    s: f64,
}
impl<T: Scalar> Rot<T> {
    const ID: Rot<T> = Rot { c: T::ONE, s: 0.0 };
    #[inline(always)]
    fn adj(self) -> Rot<T> {
        Rot { c: self.c.conj(), s: -self.s }
    }
    /// Back to |c|^2 + s^2 = 1 when that is off by rounding only (first-order formula), or in general.
    #[inline(always)]
    fn unit(self) -> Rot<T> {
        let w = self.c.norm2() + self.s * self.s - 1.0;
        let f = if w.abs() < 1e-8 { 1.0 - 0.5 * w } else { 1.0 / (1.0 + w).sqrt() };
        Rot { c: self.c.scale(f), s: self.s * f }
    }
    /// The rotator with first column proportional to (a, b), b real, and the length.
    #[inline(always)]
    fn from(a: T, b: f64) -> (Rot<T>, f64) {
        let h2 = a.norm2() + b * b;
        let h = if h2 > 1e-280 && h2 < 1e280 { h2.sqrt() } else { a.abs().hypot(b) };
        if h == 0.0 {
            return (Rot::ID, 0.0);
        }
        let f = 1.0 / h;
        if f.is_finite() {
            (Rot { c: a.scale(f), s: b * f }.unit(), h)
        } else {
            (Rot::ID, h)
        }
    }
}

/// s a conserved product / s: the stable value `t`, replaced by the quotient when they agree (Part II, (5.3)).
#[inline(always)]
fn conserve(prod: f64, by: f64, t: f64) -> f64 {
    let q = prod / by;
    if (q - t).abs() <= 1e-10 {
        q
    } else {
        t
    }
}

/// a@i b@i+1 g@i = g'@i+1 a'@i b'@i+1: passes g from right to left through a descending pair.
#[inline(always)]
fn turn_down<T: Scalar>(a: &mut Rot<T>, b: &mut Rot<T>, g: Rot<T>) -> Rot<T> {
    let (r1, r2, r3) = (*a, *b, g);
    let m11 = r1.c * r3.c - r2.c.scale(r1.s * r3.s);
    let m21 = r3.c.scale(r1.s) + (r1.c.conj() * r2.c).scale(r3.s);
    let m31 = r2.s * r3.s;
    let m13 = r1.s * r2.s;
    let m23 = -r1.c.conj().scale(r2.s);
    let m33 = r2.c.conj();
    let (g4, h) = Rot::from(m21, m31);
    let g5 = Rot { c: m11, s: h }.unit();
    let v2 = g4.c.conj() * m23 + m33.scale(g4.s);
    let v3 = g4.c * m33 - m23.scale(g4.s);
    let t = g5.s * m13 - (g5.c * v2).re();
    let s6 = conserve(m13, g5.s, t);
    *a = g5;
    *b = Rot { c: v3.conj(), s: s6 }.unit();
    g4
}
/// g@i+1 a@i b@i+1 = a'@i b'@i+1 g'@i: passes g from left to right through a descending pair.
#[inline(always)]
fn turn_up<T: Scalar>(g: Rot<T>, a: &mut Rot<T>, b: &mut Rot<T>) -> Rot<T> {
    let (r4, r5, r6) = (g, *a, *b);
    let m11 = r5.c;
    let m21 = r4.c.scale(r5.s);
    let m13 = r5.s * r6.s;
    let m12 = -r6.c.scale(r5.s);
    let c56 = r5.c.conj() * r6.c;
    let m22 = r4.c * c56 - T::ONE.scale(r4.s * r6.s);
    let m23 = -(r4.c * r5.c.conj()).scale(r6.s) - r6.c.conj().scale(r4.s);
    let m33 = r4.c.conj() * r6.c.conj() - r5.c.conj().scale(r4.s * r6.s);
    // s2 (s1, -conj(c1)) = (m13, m23)
    let (q, h) = Rot::from(-m23.conj(), m13);
    let g1 = Rot { c: q.c, s: conserve(m13, h, q.s) }.unit();
    let g2 = Rot { c: m33.conj(), s: h }.unit();
    let c3 = g1.c.conj() * m11 + m21.scale(g1.s);
    let s3 = -(g1.c.conj() * m12 + m22.scale(g1.s)).re();
    *a = g1;
    *b = g2;
    Rot { c: c3, s: s3 }.unit()
}
/// a b = r diag(phi, conj(phi)) for rotators at the same place.
#[inline(always)]
fn fuse<T: Scalar>(a: Rot<T>, b: Rot<T>) -> (Rot<T>, T) {
    let c = a.c * b.c - T::ONE.scale(a.s * b.s);
    let s = b.c.scale(a.s) + a.c.conj().scale(b.s);
    let f = s.phase();
    (Rot { c: c * f.conj(), s: s.abs() }.unit(), f)
}

/// Indices are 0-based: q[i] acts on rows i, i+1 (i < n-1); b[i], c[i] likewise with i < n (row n is the extra one).
struct Fact<T> {
    q: Vec<Rot<T>>,
    d: Vec<T>,
    b: Vec<Rot<T>>,
    c: Vec<Rot<T>>,
}

impl<T: Scalar> Fact<T> {
    /// The companion matrix of x^n + a[n-1] x^(n-1) + ... + a[0].
    fn new(a: &[T]) -> Option<Fact<T>> {
        let n = a.len();
        let q = vec![Rot { c: T::ONE.scale(0.0), s: 1.0 }; n - 1];
        // R = Z + x e_n^T, x = (-a_1, .., -a_{n-1}, (-1)^n a_0, -1)
        let x = |i: usize| if i + 1 < n { -a[i + 1] } else if n % 2 == 0 { a[0] } else { -a[0] };
        let mut c = vec![Rot::ID; n];
        let mut tail = -1.0f64;
        for i in (0..n).rev() {
            let p = x(i);
            let h = p.abs().hypot(tail);
            if !(h > 0.0 && h < 1e120) {
                return None;
            }
            c[i] = Rot { c: p.conj().scale(1.0 / h), s: -tail / h }.unit();
            tail = h;
        }
        let mut b = c.clone();
        let mut d = vec![T::ONE; n];
        // B_n = C_n [0 -1; 1 0] = r diag(f, conj f); the diagonal moves to D by a similarity
        let last = c[n - 1];
        let f = last.c.conj().phase();
        b[n - 1] = Rot { c: f.conj().scale(-last.s), s: last.c.abs() }.unit();
        d[n - 1] = d[n - 1] * f;
        let mut me = Fact { q, d, b, c };
        // (D on the left of Q: diag(1,..,1,f) Q_{n-1} = Q_{n-1}' diag(.., f at n-1, 1 at n))
        if n >= 2 {
            let r = &mut me.q[n - 2];
            r.c = r.c * f.conj();
            me.d[n - 1] = T::ONE;
            me.d[n - 2] = me.d[n - 2] * f;
        }
        Some(me)
    }
    fn n(&self) -> usize {
        self.d.len()
    }
    /// r_kk of the triangular factor (without D)
    #[inline(always)]
    fn r0(&self, k: usize) -> T {
        T::ONE.scale(self.b[k].s / self.c[k].s)
    }
    /// r_{k-1,k}
    #[inline(always)]
    fn r1(&self, k: usize) -> T {
        let (b1, b, c1, c) = (self.b[k - 1], self.b[k], self.c[k - 1], self.c[k]);
        let wk = b1.c.conj() * b.c;
        let t2 = c.c.scale(b.s / c.s);
        (wk - c1.c.conj() * t2).scale(1.0 / c1.s)
    }
    /// r_{k-2,k}
    #[inline(always)]
    fn r2(&self, k: usize) -> T {
        let (b2, b1, b) = (self.b[k - 2], self.b[k - 1], self.b[k]);
        let (c2, c1, c) = (self.c[k - 2], self.c[k - 1], self.c[k]);
        // B_{k-2} B_{k-1} B_k e_k: entries k-1, k (and k+1 = b.s)
        let w1 = -(b2.c.conj() * b.c).scale(b1.s);
        let w = b1.c.conj() * b.c;
        // C_k^* ( . , t, b.s) = (r_kk, 0): t; then C_{k-1}^* ( . , u, w) has second entry t; then C_{k-2}^* (r, ., w1)
        let t = c.c.scale(b.s / c.s);
        let u = (c1.c * w - t).scale(1.0 / c1.s);
        (w1 - c2.c.conj() * u).scale(1.0 / c2.s)
    }
    /// The block rows/columns k-1, k of A, given that column k-1 or the block's top is at l.
    fn corner(&self, l: usize, k: usize) -> [T; 4] {
        let n = self.n();
        let qk = if k < n - 1 { self.q[k] } else { Rot::ID };
        let q1 = self.q[k - 1];
        let (d1, d) = (self.d[k - 1], self.d[k]);
        let (r11, r12, r22) = (d1 * self.r0(k - 1), d1 * self.r1(k), d * self.r0(k));
        // (q[k] is the identity at the bottom of an active block; its c is kept for generality)
        let mut a11 = q1.c * r11;
        let mut a12 = q1.c * r12 - (qk.c * r22).scale(q1.s);
        let a21 = r11.scale(q1.s);
        let a22 = r12.scale(q1.s) + q1.c.conj() * qk.c * r22;
        if k - 1 > l {
            let q2 = self.q[k - 2];
            let d2 = self.d[k - 2];
            a11 = q2.c.conj() * a11 + (d2 * self.r1(k - 1)).scale(q2.s);
            a12 = q2.c.conj() * a12 + (d2 * self.r2(k)).scale(q2.s);
        }
        [a11, a12, a21, a22]
    }
    /// R G_i = G_i' R (G through B, then through C*)
    #[inline(always)]
    fn through_r(&mut self, i: usize, g: Rot<T>) -> Rot<T> {
        let (x, y) = self.b.split_at_mut(i + 1);
        let g = turn_down(&mut x[i], &mut y[0], g);
        let (x, y) = self.c.split_at_mut(i + 1);
        turn_up(g.adj(), &mut x[i], &mut y[0]).adj()
    }
    #[inline(always)]
    fn through_d(&mut self, i: usize, g: Rot<T>) -> Rot<T> {
        let c = g.c * self.d[i] * self.d[i + 1].conj();
        self.d.swap(i, i + 1);
        Rot { c, s: g.s }
    }
    #[inline(always)]
    fn through_q(&mut self, i: usize, g: Rot<T>) -> Rot<T> {
        let (x, y) = self.q.split_at_mut(i + 1);
        turn_down(&mut x[i], &mut y[0], g)
    }
    /// diag(f at position j) standing left of Q_j Q_{j+1}...: moved right into D.
    fn phase_right(&mut self, mut j: usize, f: T) {
        let n = self.n();
        while j < n - 1 {
            if self.q[j].s == 0.0 {
                break;
            }
            self.q[j].c = self.q[j].c * f;
            j += 1;
        }
        self.d[j] = (self.d[j] * f).phase();
    }
    /// Q_i <- Q_i G with G followed by D
    fn fuse_right(&mut self, i: usize, g: Rot<T>) {
        let (r, f) = fuse(self.q[i], g);
        self.q[i] = r;
        self.d[i] = (self.d[i] * f).phase();
        self.d[i + 1] = (self.d[i + 1] * f.conj()).phase();
    }
    /// Sets negligible Q_j to the identity; returns the top of the active block that ends at h.
    fn deflate(&mut self, h: usize) -> usize {
        for j in (0..h).rev() {
            if self.q[j].s.abs() <= f64::EPSILON / 2.0 {
                if self.q[j].s != 0.0 || self.q[j].c.re() != 1.0 {
                    let f = self.q[j].c.phase();
                    self.q[j] = Rot::ID;
                    self.d[j] = (self.d[j] * f).phase();
                    self.phase_right(j + 1, f.conj());
                }
                return j + 1;
            }
        }
        0
    }
    fn diag(&self, k: usize) -> T {
        self.d[k] * self.r0(k)
    }
}

const MAX_SWEEPS_PER_ROOT: usize = 30;
/// `cancel` is polled once a sweep, and after this many steps of a long one.
const POLL_STEP: usize = 1024;

/// a22 + (0.75 + 0.31 i) |a21|
#[inline(always)]
fn exceptional_single(a21: C64, a22: C64) -> C64 {
    a22 + C64::new(a21.abs() * 0.75, a21.abs() * 0.31)
}
/// Trace and determinant of [x, -0.4375 s; s, x], x = 0.75 s + a22.
#[inline(always)]
fn exceptional_double(s: f64, a22: f64) -> (f64, f64) {
    let x = 0.75 * s + a22;
    (2.0 * x, x * x + 0.4375 * s * s)
}

/// Roots of x^n + sum a_k x^k, complex single shift. a_0 should have modulus near 1. None: out of range.
pub(crate) fn complex_roots(a: &[C64], cancel: Cancel) -> Result<Option<Vec<C64>>, Error> {
    let n = a.len();
    let Some(mut f) = Fact::new(a) else { return Ok(None) };
    let mut w = vec![C64::ZERO; n];
    let mut left = MAX_SWEEPS_PER_ROOT * n.max(10);
    let mut h = n - 1;
    let mut its = 0usize;
    loop {
        poll(cancel)?;
        let l = if h == 0 { 0 } else { f.deflate(h) };
        if l == h {
            w[h] = f.diag(h);
            if h == 0 {
                break;
            }
            h -= 1;
            its = 0;
            continue;
        }
        if left == 0 {
            return Err(Error::NoConvergence);
        }
        left -= 1;
        its += 1;
        let [a11, a12, a21, a22] = f.corner(l, h);
        // Wilkinson: the eigenvalue of the corner nearest its last entry. Every 10th iteration an exceptional shift: 0.75 |a21|
        // as zlahqr (LAPACK 3.12.1); the imaginary part 0.31 |a21| is our own, to leave the real axis
        let mu = if its % 10 == 0 {
            exceptional_single(a21, a22)
        } else {
            let x = (a11 - a22).scale(0.5);
            let bc = a12 * a21;
            let y = (x * x + bc).sqrt();
            let (p, q) = (x + y, x - y);
            let big = if p.abs1() >= q.abs1() { p } else { q };
            if big.is_zero() {
                a22
            } else {
                a22 - bc.div(big)
            }
        };
        let r = f.d[l] * f.r0(l);
        let (v1, v2) = (f.q[l].c * r - mu, r.scale(f.q[l].s));
        if !v1.is_finite() || !v2.is_finite() {
            return Ok(None);
        }
        let (mut g, _) = Rot::from(v1 * v2.phase().conj(), v2.abs());
        // similarity by U_l: fuse U_l* into Q_l from the left
        let (q, p) = fuse(g.adj(), f.q[l]);
        f.q[l] = q;
        f.phase_from_left(l, p);
        for i in l..h {
            if i % POLL_STEP == POLL_STEP - 1 {
                poll(cancel)?;
            }
            g = f.through_r(i, g);
            g = f.through_d(i, g);
            if i + 1 < h {
                g = f.through_q(i, g);
            } else {
                f.fuse_right(i, g);
            }
        }
    }
    Ok(w.iter().all(|x| x.is_finite()).then_some(w))
}
impl<T: Scalar> Fact<T> {
    /// Q_l was replaced by Q_l diag(p, conj p): moves the diagonal through the rest of Q into D.
    fn phase_from_left(&mut self, l: usize, p: T) {
        self.d[l] = (self.d[l] * p).phase();
        self.phase_right(l + 1, p.conj());
    }
}

/// The same for real coefficients, double shift, real arithmetic; conjugate pairs are exact and adjacent, +im first.
pub(crate) fn real_roots(a: &[f64], cancel: Cancel) -> Result<Option<Vec<C64>>, Error> {
    let n = a.len();
    let Some(mut f) = Fact::new(a) else { return Ok(None) };
    let mut w = vec![C64::ZERO; n];
    let mut left = MAX_SWEEPS_PER_ROOT * n.max(10);
    let mut h = n - 1;
    let mut its = 0usize;
    loop {
        poll(cancel)?;
        let l = if h == 0 { 0 } else { f.deflate(h) };
        if l == h {
            w[h] = C64::new(f.diag(h), 0.0);
            if h == 0 {
                break;
            }
            h -= 1;
            its = 0;
            continue;
        }
        let [a11, a12, a21, a22] = f.corner(l, h);
        if l + 1 == h {
            let (x, y) = eig2(a11, a12, a21, a22);
            w[l] = x;
            w[h] = y;
            if l == 0 {
                break;
            }
            h = l - 1;
            its = 0;
            continue;
        }
        if left == 0 {
            return Err(Error::NoConvergence);
        }
        left -= 1;
        its += 1;
        let (tr, det);
        if its % 10 == 0 {
            // (the exceptional shift of dlahqr, LAPACK 3.12.1: DAT1 = 0.75, DAT2 = -0.4375)
            let s = a21.abs() + (f.d[h - 2] * f.r0(h - 2) * f.q[h - 2].s).abs();
            (tr, det) = exceptional_double(s, a22);
        } else {
            let (x, y) = eig2(a11, a12, a21, a22);
            if x.im != 0.0 {
                tr = 2.0 * x.re;
                det = x.re * x.re + x.im * x.im;
            } else {
                // (as dlahqr, LAPACK 3.12.1: the nearer of two real shifts, twice)
                let s = if (x.re - a22).abs() <= (y.re - a22).abs() { x.re } else { y.re };
                tr = 2.0 * s;
                det = s * s;
            }
        }
        // the first column of A^2 - tr A + det
        let (q0, q1) = (f.q[l], f.q[l + 1]);
        let (r00, r01, r11) = (f.d[l] * f.r0(l), f.d[l] * f.r1(l + 1), f.d[l + 1] * f.r0(l + 1));
        let (b11, b21) = (q0.c * r00, q0.s * r00);
        let b12 = q0.c * r01 - q0.s * q1.c * r11;
        let b22 = q0.s * r01 + q0.c * q1.c * r11;
        let b32 = q1.s * r11;
        let v1 = b11 * (b11 - tr) + det + b12 * b21;
        let v2 = b21 * (b11 + b22 - tr);
        let v3 = b21 * b32;
        let m = v1.abs().max(v2.abs()).max(v3.abs());
        if !m.is_finite() {
            return Ok(None);
        }
        let m = if m > 0.0 { 1.0 / m } else { 1.0 };
        let m = if m.is_finite() { m } else { 1.0 };
        let (mut v, len) = Rot::from(v2 * m, v3 * m);
        let (mut u, _) = Rot::from(v1 * m, len);
        // U* V* Q_l = W Q_l' X, and X is fused into Q_{l+1}
        let (mut q, mut x) = (u.adj(), v.adj());
        let mut wm = turn_down(&mut q, &mut x, f.q[l]);
        f.q[l] = q;
        let (r, p) = fuse(x, f.q[l + 1]);
        f.q[l + 1] = r;
        f.phase_from_left(l + 1, p);
        for i in l..h - 1 {
            if i % POLL_STEP == POLL_STEP - 1 {
                poll(cancel)?;
            }
            // misfits: W at i+1 on the left, V at i+1 and U at i on the right
            let g = f.through_r(i + 1, v);
            let g = f.through_d(i + 1, g);
            if i + 2 < h {
                let vv = f.through_q(i + 1, g);
                let g = f.through_r(i, u);
                let g = f.through_d(i, g);
                let uu = f.through_q(i, g);
                let (mut p, mut r) = (wm, vv);
                v = turn_down(&mut p, &mut r, uu);
                u = p;
                wm = r;
            } else {
                f.fuse_right(i + 1, g);
                let g = f.through_r(i, u);
                let g = f.through_d(i, g);
                let uu = f.through_q(i, g);
                // both real rotators at h-1: the product is one, with its sign
                let last = Rot { c: wm.c * uu.c - wm.s * uu.s, s: wm.s * uu.c + wm.c * uu.s }.unit();
                let g = f.through_r(h - 1, last);
                let g = f.through_d(h - 1, g);
                f.fuse_right(h - 1, g);
            }
        }
    }
    Ok(w.iter().all(|x| x.is_finite()).then_some(w))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The exceptional shifts at |a21| = 5, a22 = 1 + 2i, and at s = 4, a22 = 1: x = 4, trace 8, determinant 16 + 7.
    #[test]
    fn fixed_exceptional_shifts() {
        let z = exceptional_single(C64::new(3.0, -4.0), C64::new(1.0, 2.0));
        assert!((z - C64::new(4.75, 3.55)).abs() < 1e-15, "{z:?}");
        assert_eq!(exceptional_double(4.0, 1.0), (8.0, 23.0));
    }
    /// Only a rotator with |s| <= u is taken for the identity.
    #[test]
    fn fixed_deflation() {
        for (s, top) in [(1e-9, 0), (1.2e-16, 0), (1.1e-16, 2), (0.0, 2)] {
            let mut f = Fact::new(&[-1.0, 0.0, 0.0, 0.0]).unwrap();
            f.q[1] = Rot { c: 1.0, s };
            assert_eq!(f.deflate(3), top, "{s:e}");
        }
    }
    type M = [[C64; 3]; 3];
    fn mul(a: M, b: M) -> M {
        let mut r = [[C64::ZERO; 3]; 3];
        for i in 0..3 {
            for j in 0..3 {
                for k in 0..3 {
                    r[i][j] = r[i][j] + a[i][k] * b[k][j];
                }
            }
        }
        r
    }
    fn at(r: Rot<C64>, i: usize) -> M {
        let mut m = [[C64::ZERO; 3]; 3];
        for k in 0..3 {
            m[k][k] = C64::ONE;
        }
        m[i][i] = r.c;
        m[i][i + 1] = C64::new(-r.s, 0.0);
        m[i + 1][i] = C64::new(r.s, 0.0);
        m[i + 1][i + 1] = r.c.conj();
        m
    }
    fn dist(a: M, b: M) -> f64 {
        let mut d = 0.0f64;
        for i in 0..3 {
            for j in 0..3 {
                d = d.max((a[i][j] - b[i][j]).abs());
            }
        }
        d
    }
    #[test]
    fn turnovers() {
        let mut x = 0.3f64;
        let mut rnd = || {
            x = (x * 997.13 + 0.271).fract();
            x * 2.0 - 1.0
        };
        for k in 0..2000 {
            let mut r = || {
                let t = if k % 5 == 0 { 1e-9 } else { 1.0 };
                Rot::from(C64::new(rnd(), rnd()), rnd() * t).0
            };
            let (a, b, g) = (r(), r(), r());
            let (mut a1, mut b1) = (a, b);
            let g1 = turn_down(&mut a1, &mut b1, g);
            let l = mul(mul(at(a, 0), at(b, 1)), at(g, 0));
            let e = dist(l, mul(mul(at(g1, 1), at(a1, 0)), at(b1, 1)));
            assert!(e < 3e-14, "down {k} {e:e}");
            assert!((a1.s * b1.s - a.s * b.s).abs() < 1e-15);
            let (mut a1, mut b1) = (a, b);
            let g1 = turn_up(g, &mut a1, &mut b1);
            let l = mul(mul(at(g, 1), at(a, 0)), at(b, 1));
            let e = dist(l, mul(mul(at(a1, 0), at(b1, 1)), at(g1, 0)));
            assert!(e < 3e-14, "up {k} {e:e}");
            assert!((a1.s * b1.s - a.s * b.s).abs() < 1e-15);
        }
    }
}
