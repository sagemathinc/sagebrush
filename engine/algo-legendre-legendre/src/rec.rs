// SPDX-License-Identifier: MIT OR Apache-2.0
//! The recurrences (SPEC.md, Method). D^k f is the k-th derivative, w = 1 - x^2, r = |w|^(1/2).
use crate::dd::Dw;
use crate::elem::{large, q0, small};
use crate::ext::{product, Ext};
use crate::{ask, Error, Stop};

/// The argument. A recurrence multiplies by `ax[p]` where the exact one multiplies by x and gives an element of parity p
/// (1: odd in x), and by `w` for 1 - x^2; `Kind` says what was taken out.
pub struct Arg {
    pub kind: Kind,
    /// x and 1 - x^2
    pub x: Ext,
    pub we: Ext,
    /// |1 - x^2|^(1/2)
    pub r: Ext,
    ax: [Dw; 2],
    w: Dw,
    /// 1 - x
    d: Dw,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Plain,
    /// 0 <= x < 2^-100: odd elements are divided by x, and x^2 is dropped against 1
    Tiny,
    /// x > 2^100: an element of degree d is divided by x^d, and 1 is dropped against x^2
    Huge,
}

impl Arg {
    /// 0 <= x < infinity
    pub fn real(x: f64) -> Arg {
        let xe = Ext::from_f64(x);
        if x < small() {
            return Arg { kind: Kind::Tiny, x: xe, we: Ext::ONE, r: Ext::ONE, ax: [Dw::ZERO, Dw::ONE], w: Dw::ONE, d: Dw::ONE };
        }
        if x > large() {
            return Arg { kind: Kind::Huge, x: xe, we: xe.mul(xe).neg(), r: xe, ax: [Dw::ONE; 2], w: Dw::from_f64(-1.0), d: Dw::from_f64(-1.0) };
        }
        let w = Dw::from_sum(1.0, -x).mul(Dw::from_sum(1.0, x));
        let we = Ext::from_dw(w);
        Arg { kind: Kind::Plain, x: xe, we, r: Ext::from_dw(w.abs()).sqrt(), ax: [xe.at(0); 2], w, d: Dw::from_sum(1.0, -x) }
    }
    /// x = c = |cos t|, r = s = |sin t|; |c| >= 2^-100 (true for the cosine of every double: SPEC.md)
    pub fn angle(c: Ext, s: Ext) -> Arg {
        let we = s.mul(s);
        // below 2^-160 its term is less than 2^-119 of the other one
        let w = if we.e < -160 { Dw::ZERO } else { we.at(0) };
        // 1 - c = s^2/(1 + c), without cancellation; s has its full relative accuracy next to every multiple of pi (SPEC.md)
        let d = we.div(Ext::ONE.add(c)).at(0);
        Arg { kind: Kind::Plain, x: c, we, r: s, ax: [c.at(0); 2], w, d }
    }
    /// Whether the recurrences in the degree run on differences (`Column`, `degrees`).
    fn near(&self) -> bool {
        self.kind == Kind::Plain && self.x.e >= -1 && self.x.e <= 0
    }
    /// Puts back what was taken out of an element of degree d.
    fn restore(&self, v: Ext, d: u64) -> Ext {
        match self.kind {
            Kind::Plain => v,
            Kind::Tiny => if d & 1 == 1 { v.mul(self.x) } else { v },
            Kind::Huge => v.mul(self.x.powi(d)),
        }
    }
}

const TOP: f64 = pow2_const(300);
const DOWN: f64 = pow2_const(-300);
const fn pow2_const(k: i64) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}
/// Asks for a stop at every 4096th k.
pub fn poll(k: u64, stop: Stop) -> Result<(), Error> {
    if k & 0xfff == 0 { ask(stop) } else { Ok(()) }
}

/// Downwards in the order at fixed degree n, by DLMF 14.10.1 written for derivatives and cleared of divisions:
/// g_k = A_k D^k P_n / (2n-1)!!, A_k = (2n)! (n-k)!/(n+k)!, so g_n = 1 and
/// g_k = 2 (k+1) x g_(k+1) - (n-k-1)(n+k+2) w g_(k+2).
pub struct Down<'a> {
    n: u64,
    pub k: u64,
    g: [Dw; 3],
    e: i64,
    a: &'a Arg,
}

impl<'a> Down<'a> {
    pub fn new(n: u64, a: &'a Arg) -> Down<'a> {
        Down { n, k: n, g: [Dw::ONE, Dw::ZERO, Dw::ZERO], e: 0, a }
    }
    /// From k to k - 1, k >= 1.
    pub fn step(&mut self, stop: Stop) -> Result<(), Error> {
        let k = self.k - 1;
        poll(k, stop)?;
        let p = ((self.n - k) & 1) as usize;
        let t = self.a.ax[p].mul_f64((2 * (k + 1)) as f64).mul(self.g[0]);
        let c = ((self.n - k - 1) * (self.n + k + 2)) as f64;
        let g = t.sub(self.a.w.mul_f64(c).mul(self.g[1]));
        self.g = [g, self.g[0], self.g[1]];
        self.k = k;
        if g.hi.abs() > TOP {
            self.g = self.g.map(|v| Dw::new(v.hi * DOWN, v.lo * DOWN));
            self.e += 300;
        }
        Ok(())
    }
    /// A_k/(2n-1)!! times (D^k P_n, D^(k+1) P_n, D^(k+2) P_n); `all`: else only the first.
    pub fn derivatives(&self, all: bool) -> [Ext; 3] {
        let (n, k) = (self.n, self.k);
        let v = |i: usize| self.a.restore(Ext::new(self.g[i], self.e), (n - k).saturating_sub(i as u64));
        let mut d = [v(0), Ext::ZERO, Ext::ZERO];
        if all && n > k {
            let c = ((n - k) * (n + k + 1)) as f64;
            d[1] = v(1).mul_f64(c);
            if n > k + 1 {
                d[2] = v(2).mul_f64(c).mul_f64(((n - k - 1) * (n + k + 2)) as f64);
            }
        }
        d
    }
}

/// Upwards in the degree at fixed order m, p_n = D^m P_n / (2m-1)!!, by DLMF 14.10.3: (n-m) p_n = (2n-1) x p_(n-1) - (n+m-1) p_(n-2).
/// For 1/2 <= x < 2 the same in terms of G_n = (n-m) p_n - (n+m) p_(n-1) (own derivation, SPEC.md, Method): G_m = 0,
/// G_n = G_(n-1) - (2n-1) (1-x) p_(n-1), (n-m) p_n = (n+m) p_(n-1) + G_n.
pub struct Column<'a> {
    m: u64,
    n: u64,
    /// p_n and p_(n-1), or p_n and G_n
    p: [Dw; 2],
    e: i64,
    xp: Ext,
    near: bool,
    a: &'a Arg,
}

impl<'a> Column<'a> {
    pub fn new(m: u64, a: &'a Arg) -> Column<'a> {
        Column { m, n: m, p: [Dw::ONE, Dw::ZERO], e: 0, xp: Ext::ONE, near: a.near(), a }
    }
    /// p_n for the present n >= m; then n + 1.
    pub fn next(&mut self, stop: Stop) -> Result<Ext, Error> {
        let v = Ext::new(self.p[0], self.e);
        let out = match self.a.kind {
            Kind::Plain => v,
            Kind::Tiny => self.a.restore(v, self.n - self.m),
            Kind::Huge => {
                let u = v.mul(self.xp);
                self.xp = self.xp.mul(self.a.x);
                u
            }
        };
        let n = self.n + 1;
        poll(n, stop)?;
        if self.near {
            let g = self.p[1].sub(self.a.d.mul_f64((2 * n - 1) as f64).mul(self.p[0]));
            self.p = [self.p[0].mul_f64((n + self.m) as f64).add(g).div_f64((n - self.m) as f64), g];
        } else {
            let p = ((n - self.m) & 1) as usize;
            let t = self.a.ax[p].mul_f64((2 * n - 1) as f64).mul(self.p[0]);
            let t = if self.a.kind == Kind::Huge { t } else { t.sub(self.p[1].mul_f64((n + self.m - 1) as f64)) };
            self.p = [t.div_f64((n - self.m) as f64), self.p[0]];
        }
        self.n = n;
        if self.p[0].hi.abs() > TOP {
            self.p = self.p.map(|v| Dw::new(v.hi * DOWN, v.lo * DOWN));
            self.e += 300;
        }
        Ok(out)
    }
}

/// Q_j and z_j = (1-x^2) Q_j' for j <= n, x >= 0, x != 1, not Huge. Calls `out(j, h, z, e)` with Q_j = q h 2^e, z_j = q z 2^e for every j <= n,
/// in some order, and returns q. Where Tiny the odd one of h and z lacks the factor x.
/// From DLMF 14.10.3 and 14.10.5 at m = 0; for x >= 1/2 with G_j = j (Q_j - Q_(j-1)) (own derivation, SPEC.md, Method):
/// G_0 = -1, G_j = G_(j-1) - (2j-1) (1-x) Q_(j-1), z_j = j (1-x) Q_j - G_j.
fn degrees(n: u64, x: f64, a: &Arg, stop: Stop, mut out: impl FnMut(u64, Dw, Dw, i64)) -> Result<Ext, Error> {
    let l = if a.kind == Kind::Tiny { Dw::ONE } else { q0(x) };
    if x < 0.5 {
        let mut y = [l, Dw::ZERO];
        out(0, l, Dw::ONE, 0);
        for j in 1..=n {
            poll(j, stop)?;
            let f = j as f64;
            let t = a.ax[(j + 1 & 1) as usize].mul_f64((2 * j - 1) as f64).mul(y[0]);
            // (Q_(-1) stands for 1 at j = 1: Q_1 = x Q_0 - 1)
            let t = if j == 1 { t.sub_f64(1.0) } else { t.sub(y[1].mul_f64((j - 1) as f64)) };
            y = [t.div_f64(f), y[0]];
            out(j, y[0], y[1].sub(a.ax[(j & 1) as usize].mul(y[0])).mul_f64(f), 0);
        }
        return Ok(Ext::ONE);
    }
    // eta = arcosh x. With d = x - 1: eta <= (2d)^(1/2), and eta >= 0.93 (2d)^(1/2) for d <= 1, >= 1.31 beyond.
    let b = if x > 1.0 { (2.0 * (x - 1.0)).sqrt() } else { 0.0 };
    if (n as f64) * b <= 3.0 {
        let (mut y, mut g) = (l, Dw::ONE.neg());
        out(0, y, Dw::ONE, 0);
        for j in 1..=n {
            poll(j, stop)?;
            g = g.sub(a.d.mul_f64((2 * j - 1) as f64).mul(y));
            y = y.add(g.div_f64(j as f64));
            out(j, y, a.d.mul_f64(j as f64).mul(y).sub(g), 0);
        }
        return Ok(Ext::ONE);
    }
    // backwards from an N with exp(-2 (N-n) eta) < 2^-115, all terms positive: B_j = j (h_(j-1) - h_j) = -G_j,
    // B_j = B_(j+1) + (2j+1) (x-1) h_j
    let eta = if x <= 2.0 { 0.93 * b } else { 1.31 };
    let top = n + (40.0 / eta) as u64 + 2;
    let (mut h, mut g, mut e) = (Dw::ONE, Dw::from_f64((top + 1) as f64), 0);
    let d = a.d.neg();
    for j in (0..=top).rev() {
        poll(j, stop)?;
        g = g.add(d.mul_f64((2 * j + 1) as f64).mul(h));
        if g.hi.abs() > TOP {
            (h, g) = (Dw::new(h.hi * DOWN, h.lo * DOWN), Dw::new(g.hi * DOWN, g.lo * DOWN));
            e += 300;
        }
        if j <= n {
            out(j, h, g.sub(d.mul_f64(j as f64).mul(h)), e);
        }
        if j > 0 {
            h = h.add(g.div_f64(j as f64));
        }
    }
    Ok(Ext::from_dw(l).div(Ext::new(h, e)))
}

/// (Q_n, z_n) as `degrees` gives them.
pub fn q_pair(n: u64, x: f64, a: &Arg, stop: Stop) -> Result<[Ext; 2], Error> {
    let mut v = [Ext::ZERO; 2];
    let q = degrees(n, x, a, stop, |j, h, z, e| {
        if j == n {
            v = [Ext::new(h, e), Ext::new(z, e)];
        }
    })?;
    Ok(v.map(|t| t.mul(q)))
}

/// The same for 0, ..., n.
pub fn q_all(n: u64, x: f64, a: &Arg, stop: Stop) -> Result<Vec<[Ext; 2]>, Error> {
    let mut v = crate::filled(n as usize + 1, [Ext::ZERO; 2], stop)?;
    let q = degrees(n, x, a, stop, |j, h, z, e| v[j as usize] = [Ext::new(h, e), Ext::new(z, e)])?;
    for (j, t) in v.iter_mut().enumerate() {
        poll(j as u64, stop)?;
        *t = t.map(|t| t.mul(q));
    }
    Ok(v)
}

/// Upwards in the order at fixed degree n, by the same equation 14.10.1: z_k = w^k D^k Q_n,
/// z_(k+2) = 2 (k+1) x z_(k+1) - (n-k)(n+k+1) w z_k. Not for Huge.
/// For x > 1 and k > n the same in terms of g_k = z_(k+1) - (k+n+1) x z_k (own derivation, SPEC.md, Method): g_(n+1) = 0,
/// g_(k+1) = (k-n) (x g_k + (k+n+1) z_k), nothing is subtracted.
pub struct Up<'a> {
    n: u64,
    pub k: u64,
    /// z_k, z_(k+1)
    z: [Dw; 2],
    g: Dw,
    e: i64,
    a: &'a Arg,
}

impl<'a> Up<'a> {
    fn start(n: u64, k: u64, z0: Ext, z1: Ext, a: &'a Arg) -> Up<'a> {
        Up { n, k, z: [z0.at(z1.e), z1.m], g: Dw::ZERO, e: z1.e, a }
    }
    /// From `q_pair` or `q_all`.
    pub fn from_pair(n: u64, z: [Ext; 2], a: &'a Arg) -> Up<'a> {
        Up::start(n, 0, z[0], z[1], a)
    }
    /// From k = n + 1: z_(n+1) = 2^n n!, z_(n+2) = 2 (n+1) x z_(n+1). `f` = n!.
    pub fn from_top(n: u64, f: Ext, a: &'a Arg) -> Up<'a> {
        let z0 = Ext { m: f.m, e: f.e + n as i64 };
        let x = if a.kind == Kind::Tiny { Ext::ONE } else { a.x };
        let z1 = z0.mul(x).mul_f64((2 * n + 2) as f64);
        Up::start(n, n + 1, z0, z1, a)
    }
    /// x > 1 and k > n: no subtraction
    fn plus(&self) -> bool {
        self.k > self.n && self.a.w.hi < 0.0
    }
    pub fn step(&mut self, stop: Stop) -> Result<(), Error> {
        let (n, k, [z0, z1]) = (self.n, self.k, self.z);
        poll(k, stop)?;
        let z2 = if self.plus() {
            let x = self.a.ax[0];
            self.g = x.mul(self.g).add(z0.mul_f64((k + n + 1) as f64)).mul_f64((k - n) as f64);
            x.mul_f64((k + n + 2) as f64).mul(z1).add(self.g)
        } else {
            let t = self.a.ax[((n + 1 + k) & 1) as usize].mul_f64((2 * (k + 1)) as f64).mul(z1);
            let c = (n as f64 - k as f64) * (n + k + 1) as f64;
            t.sub(self.a.w.mul_f64(c).mul(z0))
        };
        self.z = [z1, z2];
        self.k += 1;
        if z2.hi.abs() > TOP {
            [self.z[0], self.z[1], self.g] = [z1, z2, self.g].map(|v| Dw::new(v.hi * DOWN, v.lo * DOWN));
            self.e += 300;
        }
        Ok(())
    }
    /// z_k and z_(k+1) - k x z_k, which is (-1)^k r^k w times the derivative of Q_n^k
    pub fn values(&self) -> [Ext; 2] {
        let k = self.k;
        let [z0, z1] = [0, 1].map(|i| self.a.restore(Ext::new(self.z[i], self.e), self.n + 1 + k + i as u64));
        let xz = self.a.x.mul(z0);
        let d = if self.plus() { Ext::new(self.g, self.e).add(xz.mul_f64((self.n + 1) as f64)) } else { z1.sub(xz.mul_f64(k as f64)) };
        [z0, d]
    }
}

/// T = (m-2) x^2 - w, without cancellation for m = 1, 2.
fn t_term(m: u64, a: &Arg) -> Ext {
    match m {
        1 => Ext::ONE.neg(),
        2 => a.we.neg(),
        _ => a.x.mul(a.x).mul_f64(m as f64 - 2.0).sub(a.we),
    }
}

/// f = r^m D and its first two derivatives in x; d = (D, D', D''), rm = r^m, r > 0. (r^m)' = -m x r^m/w.
pub fn p_in_x(m: u64, a: &Arg, rm: Ext, d: [Ext; 3]) -> [Ext; 3] {
    if m == 0 {
        return d;
    }
    let mf = m as f64;
    let u = d[0].div(a.we);
    let f1 = d[1].sub(a.x.mul(u).mul_f64(mf));
    let v = d[1].mul(a.x).mul_f64(-2.0).add(t_term(m, a).mul(u)).div(a.we).mul_f64(mf);
    [d[0].mul(rm), f1.mul(rm), d[2].add(v).mul(rm)]
}

/// The limits of the same three at x = 1, where r = 0 (`cut`: from below, else from above).
pub fn p_at_one(m: u64, cut: bool, d: [Ext; 3]) -> [Ext; 3] {
    let (z, inf) = (Ext::ZERO, |v: Ext| Ext::inf(v.m.hi));
    match m {
        0 => d,
        1 => [z, inf(d[0].neg_if(cut)), inf(d[0].neg())],
        2 => {
            let f2 = d[1].mul_f64(-4.0).sub(d[0].mul_f64(2.0));
            [z, d[0].mul_f64(-2.0).neg_if(!cut), f2.neg_if(!cut)]
        }
        3 => [z, z, inf(d[0])],
        4 => [z, z, d[0].mul_f64(8.0)],
        _ => [z, z, z],
    }
}

/// f = s^m D(c) and its first two derivatives in t, c = cos t, s = sin t >= 0; sm = s^max(m-2, 0).
pub fn p_in_angle(m: u64, a: &Arg, sm: Ext, d: [Ext; 3]) -> [Ext; 3] {
    let (c, s, s2) = (a.x, a.r, a.we);
    let d2 = d[2].mul(s2);
    match m {
        0 => [d[0], s.mul(d[1]).neg(), d2.sub(c.mul(d[1]))],
        1 => [
            s.mul(d[0]),
            c.mul(d[0]).sub(s2.mul(d[1])),
            s.mul(d2.sub(d[0]).sub(c.mul(d[1]).mul_f64(3.0))),
        ],
        _ => {
            let mf = m as f64;
            let u = d2.sub(d[0].mul_f64(mf)).sub(c.mul(d[1]).mul_f64(2.0 * mf + 1.0)).mul(s2);
            let f1 = c.mul(d[0]).mul_f64(mf).sub(s2.mul(d[1])).mul(s);
            let f2 = c.mul(c).mul(d[0]).mul_f64(mf * (mf - 1.0)).add(u);
            [d[0].mul(s2).mul(sm), f1.mul(sm), f2.mul(sm)]
        }
    }
}

/// Q_n^m = r^m D^m Q_n (for |x| < 1: (-1)^m times that, DLMF 14.7.9, 14.7.12; both are (-1)^m r^-m z_m) and two derivatives.
/// z from `Up::values`, ri = r^-m. The second derivative is taken from the differential equation 14.2.2: for x > 1 its three terms have one sign.
pub fn q_in_x(n: u64, m: u64, a: &Arg, ri: Ext, z: [Ext; 2]) -> [Ext; 3] {
    let f1 = z[1].div(a.we);
    let g = z[0].mul_f64((m * m) as f64).div(a.we).sub(z[0].mul_f64((n * (n + 1)) as f64));
    let f2 = a.x.mul(f1).mul_f64(2.0).add(g).div(a.we);
    if n == 2 && m == 2 && a.x.e < -16 {
        // Q_2^2 = 8 x + (8/5) x^5 + ...: here alone the terms in x cancel (SPEC.md, Method), f'' = 32 x^3 + (384/5) x^5 + O(x^7)
        let y = a.x.mul(a.x);
        return [z[0].mul(ri), f1.mul(ri), y.mul_f64(2.4).add(Ext::ONE).mul(y).mul(a.x).mul_f64(32.0)];
    }
    [z[0], f1, f2].map(|v| v.mul(ri).neg_if(m & 1 == 1))
}

/// The same for x > 2^100: Q_n^m = (-1)^m f, f = (n+m)!/(2n+1)!! x^(-n-1).
pub fn q_huge(n: u64, m: u64, x: Ext, f: Ext) -> [Ext; 3] {
    let f = f.neg_if(m & 1 == 1);
    let f1 = f.mul_f64((n + 1) as f64).div(x).neg();
    [f, f1, f1.mul_f64((n + 2) as f64).div(x).neg()]
}
/// (2n+1)!! = (2n+1)!/(2^n n!); so this is (n+m)! 2^n n!/(2n+1)!.
pub fn q_huge_factor(n: u64, m: u64, f: Ext, stop: Stop) -> Result<Ext, Error> {
    let c = product(1, n + m, stop)?.mul(f).div(product(1, 2 * n + 1, stop)?);
    Ok(Ext { m: c.m, e: c.e + n as i64 })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn large_orders_beyond_one() {
        // D^k Q_0 by hand: z_k = (k-1)!/2 ((x+1)^k - (x-1)^k) = k! x^(k-1) (1 + (k-1)(k-2)/(3! x^2) (1 + (k-3)(k-4)/(4 5 x^2) (1 + ...))).
        let a = Arg::real(1e8);
        let mut u = Up::from_top(0, Ext::ONE, &a);
        let k = 300_001u64;
        while u.k < k {
            u.step(&mut || false).unwrap();
        }
        let x2 = Ext::from_f64(1e16);
        let mut s = Ext::ONE;
        for i in (1..8u64).rev() {
            let c = Ext::from_f64(((k + 1 - 2 * i) * (k - 2 * i)) as f64).div(x2).div(Ext::from_f64((2 * i * (2 * i + 1)) as f64));
            s = s.mul(c).add(Ext::ONE);
        }
        let want = product(1, k, &mut || false).unwrap().mul(a.x.powi(k - 1)).mul(s);
        let e = u.values()[0].sub(want).div(want).to_f64().abs();
        assert!(e < 2f64.powi(-84), "{e:e}");
    }
}
