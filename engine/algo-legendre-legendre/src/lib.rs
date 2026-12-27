// SPDX-License-Identifier: MIT OR Apache-2.0
//! Associated Legendre functions P_n^m and Q_n^m of integer degree and order for real x, with two derivatives and the usual
//! normalisations, and the spherical harmonics with gradient and Hessian. Definitions, limits, accuracy: SPEC.md.

#[allow(dead_code)]
#[path = "shared/dd.rs"]
mod dd;
mod elem;
mod ext;
mod rec;
mod tables;

use ext::{product, Ext};
use rec::{Arg, Column, Down, Kind, Up};

/// The largest degree and order: up to here every whole number the recurrences and `product` multiply by is an exact double
/// (a factor up to 2 n + 1 times a product below 2^28). Accuracy was measured to 10^6 (SPEC.md).
pub const N_MAX: i64 = (1 << 24) - 1;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Error {
    /// The degree is negative (`q`, the harmonics) or not an integer.
    Degree,
    /// The order is not one the normalisation or the function has.
    Order,
    /// x lies outside the interval of the branch asked for.
    Domain,
    /// The function has no finite value for this degree and order at any x (Q_n^-m, m > n).
    Undefined,
    /// Defined, but not covered by this crate.
    NotCovered,
    /// Beyond N_MAX.
    TooLarge,
    /// No memory for an array.
    Memory,
    /// `stop` said so.
    Cancelled,
}

/// Asked in every long loop, at least every 4096 steps; true ends the call with `Error::Cancelled`.
pub type Stop<'a> = &'a mut dyn FnMut() -> bool;

fn ask(stop: Stop) -> Result<(), Error> {
    if stop() { Err(Error::Cancelled) } else { Ok(()) }
}

/// Which functions: Ferrers' on [-1, 1], or those of |x| >= 1. They differ in (1-x^2)^(m/2) or (x^2-1)^(m/2), and in the phase.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Branch {
    /// |x| <= 1, with the Condon-Shortley phase (-1)^m
    Inside,
    /// |x| >= 1, no phase
    Outside,
    /// `Inside` for |x| <= 1, else `Outside`
    Auto,
}

/// What P_n^m is multiplied by. h = (n-m)!/(n+m)!.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Norm {
    /// 1
    None,
    /// sqrt((2n+1)/2 h): SciPy's norm=True
    Full,
    /// sqrt((2n+1)/(4 pi) h): SciPy's sph_legendre_p
    Spherical,
    /// Schmidt's semi-normalised functions, MATLAB's 'sch': sqrt((2 - [m=0]) h), without the phase; m >= 0
    Schmidt,
    /// MATLAB's 'norm': sqrt((2n+1)/2 h) without the phase; m >= 0
    FullNoPhase,
    /// Geodesy's 4 pi normalisation: sqrt((2 - [m=0]) (2n+1) h) without the phase; m >= 0
    Geodetic,
}

impl Norm {
    fn has_phase(self) -> bool {
        matches!(self, Norm::None | Norm::Full | Norm::Spherical)
    }
    /// The square of the multiplier divided by h, for the order m >= 0.
    fn square(self, n: u64, m: u64) -> Ext {
        let (d, two) = ((2 * n + 1) as f64, if m == 0 { 1.0 } else { 2.0 });
        match self {
            Norm::None => Ext::ONE,
            Norm::Full | Norm::FullNoPhase => Ext::from_f64(d * 0.5),
            Norm::Spherical => Ext::from_dw(tables::INV_2PI).mul_f64(d * 0.5),
            Norm::Schmidt => Ext::from_f64(two),
            Norm::Geodetic => Ext::from_f64(two * d),
        }
    }
    /// The multiplier of D^m P_n at the order +-m (neg), without signs, from h1 = (n+m)!/(n-m)!.
    fn factor(self, n: u64, m: u64, neg: bool, h1: Ext) -> Ext {
        match self {
            Norm::None if neg => Ext::ONE.div(h1),
            Norm::None => Ext::ONE,
            _ => self.square(n, m).div(h1).sqrt(),
        }
    }
}

const NAN3: [f64; 3] = [f64::NAN; 3];

fn odd(k: u64) -> bool {
    k & 1 == 1
}
/// The value, first and second derivative at x from those at |x|, for f(-x) = f(x), or -f(x) if `minus`.
fn reflect(f: [Ext; 3], x: f64, minus: bool) -> [Ext; 3] {
    if x < 0.0 { [f[0].neg_if(minus), f[1].neg_if(!minus), f[2].neg_if(minus)] } else { f }
}
fn out(f: [Ext; 3]) -> [f64; 3] {
    f.map(Ext::to_f64)
}
/// The branch for x (true: inside).
fn inside(b: Branch, x: f64) -> Result<bool, Error> {
    let a = x.abs();
    match b {
        Branch::Inside if a > 1.0 => Err(Error::Domain),
        Branch::Outside if a < 1.0 => Err(Error::Domain),
        Branch::Auto => Ok(a <= 1.0),
        _ => Ok(b == Branch::Inside),
    }
}
/// Degree and |order|. P_(-n-1) = P_n (DLMF 14.9.5, 14.9.11).
fn degree(n: i64) -> Result<u64, Error> {
    let n = if n < 0 { -(n + 1) } else { n };
    if n > N_MAX { Err(Error::TooLarge) } else { Ok(n as u64) }
}
fn order(m: i64, norm: Norm) -> Result<(u64, bool), Error> {
    if m < 0 && !norm.has_phase() {
        return Err(Error::Order);
    }
    if m.unsigned_abs() > N_MAX as u64 { Err(Error::TooLarge) } else { Ok((m.unsigned_abs(), m < 0)) }
}
/// The sign of the order +-m: the phase, and DLMF 14.9.3 (inside) or 14.9.13 (outside) for -m.
fn phase(m: u64, neg: bool, cut: bool, norm: Norm) -> bool {
    // inside: (-1)^m for +m, and (-1)^m (-1)^m = 1 for -m
    odd(m) && cut && norm.has_phase() && !neg
}

/// r^m D and derivatives in x, for 0 <= x < infinity.
fn assemble(m: u64, a: &Arg, cut: bool, rm: Ext, d: [Ext; 3]) -> [Ext; 3] {
    if a.we.is_zero() { rec::p_at_one(m, cut, d) } else { rec::p_in_x(m, a, rm, d) }
}

/// The limits at x = infinity of a function with the leading term c x^n.
fn at_infinity(n: u64, c: Ext) -> [Ext; 3] {
    let i = Ext::inf(c.m.hi);
    match n {
        0 => [c, Ext::ZERO, Ext::ZERO],
        1 => [i, c, Ext::ZERO],
        2 => [i, i, c.mul_f64(2.0)],
        _ => [i, i, i],
    }
}

/// P_n^m(x), times the multiplier of `norm`, and its first and second derivative in x.
/// For 0 <= n < m: 0. For m < -n: `NotCovered` (that function isn't 0; the harmonics and `assoc_legendre_p` have 0 there).
pub fn p(branch: Branch, n: i64, m: i64, x: f64, norm: Norm, stop: Stop) -> Result<[f64; 3], Error> {
    let n = degree(n)?;
    let (m, neg) = order(m, norm)?;
    if x.is_nan() {
        return Ok(NAN3);
    }
    let cut = inside(branch, x)?;
    if m > n {
        return if neg { Err(Error::NotCovered) } else { Ok([0.0; 3]) };
    }
    let infinite = x.is_infinite();
    let a = Arg::real(if infinite { ext::pow2(500) } else { x.abs() });
    let mut g = Down::new(n, &a);
    while g.k > m {
        g.step(stop)?;
    }
    let c = down_factor(n, m, neg, norm, stop)?;
    let d = g.derivatives(true).map(|v| v.mul(c));
    let mut f = assemble(m, &a, cut, a.r.powi(m), d);
    if infinite {
        f = at_infinity(n, f[0].div(a.x.powi(n)));
    }
    let f = f.map(|v| v.neg_if(phase(m, neg, cut, norm)));
    Ok(out(reflect(f, x, odd(n - m))))
}

/// `factor` times (n+m)!/((n-m)! 2^n n!), which turns `Down`'s g_m into D^m P_n.
fn down_factor(n: u64, m: u64, neg: bool, norm: Norm, stop: Stop) -> Result<Ext, Error> {
    let h1 = product(n - m + 1, n + m, stop)?;
    let c = norm.factor(n, m, neg, h1).mul(h1).div(product(1, n, stop)?);
    Ok(Ext { m: c.m, e: c.e - n as i64 })
}

/// All orders 0..=n of one degree at one x, values only: MATLAB's legendre(n, x, norm), |x| <= 1.
pub fn legendre(n: i64, x: f64, norm: Norm, stop: Stop) -> Result<Vec<f64>, Error> {
    if n < 0 {
        return Err(Error::Degree);
    }
    let n = degree(n)?;
    if x.is_nan() {
        return filled(n as usize + 1, f64::NAN, stop);
    }
    inside(Branch::Inside, x)?;
    let a = Arg::real(x.abs());
    let mut rm = filled(n as usize + 1, Ext::ONE, stop)?;
    for k in 1..=n as usize {
        rec::poll(k as u64, stop)?;
        rm[k] = rm[k - 1].mul(a.r);
    }
    let mut v = filled(n as usize + 1, 0.0, stop)?;
    let mut g = Down::new(n, &a);
    let mut h1 = product(1, 2 * n, stop)?;
    let f = product(1, n, stop)?;
    loop {
        let k = g.k;
        let c = norm.factor(n, k, false, h1).mul(h1).div(f);
        let t = g.derivatives(false)[0].mul(c).mul(rm[k as usize]);
        let t = Ext { m: t.m, e: t.e - n as i64 };
        v[k as usize] = t.neg_if((odd(k) && norm.has_phase()) != (x < 0.0 && odd(n - k))).to_f64();
        if k == 0 {
            return Ok(v);
        }
        h1 = h1.div_f64(((n + k) * (n - k + 1)) as f64);
        g.step(stop)?;
    }
}

/// An array over degrees 0..=n and orders 0, 1, ..., m, -m, ..., -1 (SciPy's order), of three values each.
#[derive(Clone, Debug, PartialEq)]
pub struct Table<T> {
    pub n: usize,
    pub m: usize,
    data: Vec<T>,
}

/// vec![value; len] with a check for a stop every 2^16 elements.
fn filled<T: Clone>(len: usize, value: T, stop: Stop) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::Memory)?;
    while v.len() < len {
        ask(stop)?;
        v.resize(len.min(v.len() + (1 << 16)), value.clone());
    }
    Ok(v)
}

impl<T: Clone> Table<T> {
    fn new(n: u64, m: u64, zero: T, stop: Stop) -> Result<Table<T>, Error> {
        let (n, m) = (n as usize, m as usize);
        let len = (n + 1).checked_mul(2 * m + 1).ok_or(Error::Memory)?;
        Ok(Table { n, m, data: filled(len, zero, stop)? })
    }
    /// Every entry the same.
    fn all(mut self, value: T, stop: Stop) -> Result<Table<T>, Error> {
        for part in self.data.chunks_mut(1 << 16) {
            ask(stop)?;
            part.fill(value.clone());
        }
        Ok(self)
    }
    fn index(&self, n: usize, m: i64) -> Option<usize> {
        if n > self.n || m.unsigned_abs() > self.m as u64 {
            return None;
        }
        let j = if m < 0 { self.m + self.m + 1 - m.unsigned_abs() as usize } else { m as usize };
        Some(n * (2 * self.m + 1) + j)
    }
    /// The entry of degree n and order m; None outside the table.
    pub fn get(&self, n: usize, m: i64) -> Option<&T> {
        self.index(n, m).and_then(|i| self.data.get(i))
    }
    /// Row by row: degree first, then the order 0, 1, ..., m, -m, ..., -1.
    pub fn as_slice(&self) -> &[T] {
        &self.data
    }
    fn set(&mut self, n: u64, m: i64, v: T) {
        if let Some(i) = self.index(n as usize, m) {
            self.data[i] = v;
        }
    }
}

/// Runs over all 0 <= k <= m, k <= j <= n: `f(j, k, h1, d)` with h1 = (j+k)!/(j-k)! and d = (D^k, D^(k+1), D^(k+2)) P_j.
/// Every column D^k P_j, j = 0..=n, is computed once and used three times.
fn columns(n: u64, m: u64, a: &Arg, stop: Stop, mut f: impl FnMut(u64, u64, Ext, [Ext; 3])) -> Result<(), Error> {
    // c = (2i-1)!! and the column D^i P_j
    let mut c = Ext::ONE;
    let mut column = |i: u64, stop: Stop| {
        let mut v = filled(n as usize + 1, Ext::ZERO, stop)?;
        let mut col = Column::new(i, a);
        for t in v.iter_mut().skip(i as usize) {
            *t = col.next(stop)?.mul(c);
        }
        c = c.mul_f64((2 * i + 1) as f64);
        Ok(v)
    };
    let mut d = [column(0, stop)?, column(1, stop)?, column(2, stop)?];
    let mut h0 = Ext::ONE; // (2k)!
    for k in 0..=m.min(n) {
        let mut h1 = h0;
        for j in k..=n {
            rec::poll(j, stop)?;
            f(j, k, h1, [0, 1, 2].map(|i| d[i][j as usize]));
            h1 = h1.mul_f64((j + k + 1) as f64).div_f64((j + 1 - k) as f64);
        }
        h0 = h0.mul_f64(((2 * k + 1) * (2 * k + 2)) as f64);
        if k < m.min(n) {
            d.rotate_left(1);
            d[2] = column(k + 3, stop)?;
        }
    }
    Ok(())
}

/// P_j^k, k = -m..=m, j = 0..=n, with two derivatives in x; 0 where |k| > j, also for k < -j, where the function itself is not 0.
pub fn p_all(branch: Branch, n: i64, m: i64, x: f64, norm: Norm, stop: Stop) -> Result<Table<[f64; 3]>, Error> {
    let (n, m) = sizes(n, m)?;
    let mut t = Table::new(n, m, [0.0; 3], stop)?;
    if x.is_nan() {
        return t.all(NAN3, stop);
    }
    let cut = inside(branch, x)?;
    let infinite = x.is_infinite();
    let a = Arg::real(if infinite { ext::pow2(500) } else { x.abs() });
    let mut rm = (0, Ext::ONE);
    let (mut start, mut xj) = (Ext::ONE, Ext::ONE); // |x|^k and |x|^j, for an infinite x
    columns(n, m, &a, stop, |j, k, h1, d| {
        if rm.0 != k {
            rm = (k, rm.1.mul(a.r));
        }
        let mut f = assemble(k, &a, cut, rm.1, d);
        if infinite {
            if j == k {
                xj = start;
                start = start.mul(a.x);
            }
            f = at_infinity(j, f[0].div(xj));
            xj = xj.mul(a.x);
        }
        let f = reflect(f, x, odd(j - k));
        for neg in [false, true] {
            if neg && (k == 0 || !norm.has_phase()) {
                continue;
            }
            let c = norm.factor(j, k, neg, h1);
            let v = out(f.map(|v| v.mul(c).neg_if(phase(k, neg, cut, norm))));
            t.set(j, if neg { -(k as i64) } else { k as i64 }, v);
        }
    })?;
    Ok(t)
}
fn sizes(n: i64, m: i64) -> Result<(u64, u64), Error> {
    if n < 0 {
        return Err(Error::Degree);
    }
    if m < 0 {
        return Err(Error::Order);
    }
    if n > N_MAX || m > N_MAX { Err(Error::TooLarge) } else { Ok((n as u64, m as u64)) }
}

/// SciPy's assoc_legendre_p(n, m, x, branch_cut=, norm=, diff_n=2) for real x: `cut3` for branch_cut=3, `norm` for norm=True.
/// 0 for |m| > n. Where x is not on the branch: NaN, but the value for m = 0, which has no branch. An error is a shell's NaN.
pub fn assoc_legendre_p(n: i64, m: i64, x: f64, cut3: bool, norm: bool, stop: Stop) -> Result<[f64; 3], Error> {
    if n < 0 {
        return Err(Error::Degree);
    }
    let b = scipy_branch(cut3, x);
    let nm = if norm { Norm::Full } else { Norm::None };
    match b {
        _ if x.is_nan() => Ok(NAN3),
        _ if m.unsigned_abs() > n as u64 => Ok([0.0; 3]),
        Some(b) => p(b, n, m, x, nm, stop),
        None if m == 0 => p(Branch::Auto, n, 0, x, nm, stop),
        None => Ok(NAN3),
    }
}
/// The branch asked for if x lies on it.
fn scipy_branch(cut3: bool, x: f64) -> Option<Branch> {
    let b = if cut3 { Branch::Outside } else { Branch::Inside };
    inside(b, x).is_ok().then_some(b)
}

/// SciPy's assoc_legendre_p_all(n, m, x, branch_cut=, norm=, diff_n=2) for real x: the same values as `assoc_legendre_p`.
pub fn assoc_legendre_p_all(n: i64, m: i64, x: f64, cut3: bool, norm: bool, stop: Stop) -> Result<Table<[f64; 3]>, Error> {
    let nm = if norm { Norm::Full } else { Norm::None };
    let b = scipy_branch(cut3, x);
    if let Some(b) = b {
        return p_all(b, n, m, x, nm, stop);
    }
    let (dn, dm) = sizes(n, m)?;
    let mut t = Table::new(dn, dm, [0.0; 3], stop)?;
    let zero = p_all(Branch::Auto, n, 0, x, nm, stop)?;
    let mut done = 0;
    for j in 0..=dn {
        rec::poll(j, stop)?;
        t.set(j, 0, *zero.get(j as usize, 0).unwrap_or(&NAN3));
        for k in 1..=j.min(dm) as i64 {
            done += 1;
            rec::poll(done, stop)?;
            t.set(j, k, NAN3);
            t.set(j, -k, NAN3);
        }
    }
    Ok(t)
}

/// SciPy's lpmv(m, v, x) for integers v. v = -1, -2, ...: P_(-v-1). |x| > 1: NaN for m != 0, as SciPy.
pub fn lpmv(m: f64, v: f64, x: f64, stop: Stop) -> Result<f64, Error> {
    if m.is_nan() || v.is_nan() || x.is_nan() {
        return Ok(f64::NAN);
    }
    if m.fract() != 0.0 || m.is_infinite() {
        return Err(Error::Order);
    }
    if v.is_infinite() {
        return Err(Error::Degree);
    }
    if v.fract() != 0.0 {
        return Err(Error::NotCovered);
    }
    if m != 0.0 && x.abs() > 1.0 {
        return Ok(f64::NAN);
    }
    // (a saturating cast: what is out of range is refused as TooLarge)
    p(Branch::Auto, v as i64, m as i64, x, Norm::None, stop).map(|f| f[0])
}

/// Q_n^m(x) and its first and second derivative in x, n >= 0. m < 0: DLMF 14.9.4 and 14.9.14, for -m <= n.
/// At x = +-1 the infinite limits from the side of the branch. For x < -1: (x^2-1)^(m/2) D^m Q_n with the positive root.
pub fn q(branch: Branch, n: i64, m: i64, x: f64, stop: Stop) -> Result<[f64; 3], Error> {
    if n < 0 {
        return Err(Error::Degree);
    }
    let n = degree(n)?;
    let (m, neg) = order(m, Norm::None)?;
    if neg && m > n {
        return Err(Error::Undefined);
    }
    if x.is_nan() {
        return Ok(NAN3);
    }
    let cut = inside(branch, x)?;
    if x.is_infinite() {
        return Ok([0.0; 3]);
    }
    let y = x.abs();
    let f = if y == 1.0 {
        q_at_one(m, cut)
    } else {
        let a = Arg::real(y);
        if a.kind == Kind::Huge {
            rec::q_huge(n, m, a.x, rec::q_huge_factor(n, m, product(1, n, stop)?, stop)?.div(a.x.powi(n + 1)))
        } else {
            let mut u = if m > n { Up::from_top(n, product(1, n, stop)?, &a) } else { Up::from_pair(n, rec::q_pair(n, y, &a, stop)?, &a) };
            while u.k < m {
                u.step(stop)?;
            }
            rec::q_in_x(n, m, &a, Ext::ONE.div(a.r.powi(m)), u.values())
        }
    };
    let f = if neg {
        let h1 = product(n - m + 1, n + m, stop)?;
        f.map(|v| v.div(h1).neg_if(cut && odd(m)))
    } else {
        f
    };
    Ok(out(reflect(f, x, !odd(n + m))))
}
/// Q_n^m near 1 is a positive multiple of (-1)^m r^-m, or of -log r.
fn q_at_one(m: u64, cut: bool) -> [Ext; 3] {
    let i = Ext::inf(if odd(m) { -1.0 } else { 1.0 });
    [i, i.neg_if(!cut), i]
}

/// Q_j^k for k = 0..=m, j = 0..=n with two derivatives, as SciPy's lqmn(m, n, x): element [k (n+1) + j].
pub fn q_all(branch: Branch, m: i64, n: i64, x: f64, stop: Stop) -> Result<Vec<[f64; 3]>, Error> {
    let (n, m) = sizes(n, m)?;
    let w = n as usize + 1;
    let len = (m as usize + 1).checked_mul(w).ok_or(Error::Memory)?;
    if x.is_nan() {
        return filled(len, NAN3, stop);
    }
    let cut = inside(branch, x)?;
    let mut v = filled(len, [0.0; 3], stop)?;
    if x.is_infinite() {
        return Ok(v);
    }
    let y = x.abs();
    let mut put = |j: u64, k: u64, f: [Ext; 3]| v[k as usize * w + j as usize] = out(reflect(f, x, !odd(j + k)));
    if y == 1.0 {
        for j in 0..=n {
            for k in 0..=m {
                rec::poll(j * (m + 1) + k, stop)?;
                put(j, k, q_at_one(k, cut));
            }
        }
        return Ok(v);
    }
    let a = Arg::real(y);
    if a.kind == Kind::Huge {
        // Q_j = j!/(2j+1)!! x^(-j-1), and each order more is a factor -(j+k+1)
        let mut c0 = Ext::ONE.div(a.x);
        for j in 0..=n {
            if j > 0 {
                c0 = c0.mul_f64(j as f64).div_f64((2 * j + 1) as f64).div(a.x);
            }
            let mut c = c0;
            for k in 0..=m {
                rec::poll(j * (m + 1) + k, stop)?;
                put(j, k, rec::q_huge(j, k, a.x, c));
                c = c.mul_f64((j + k + 1) as f64);
            }
        }
        return Ok(v);
    }
    let q0 = rec::q_all(n, y, &a, stop)?;
    let ri = Ext::ONE.div(a.r);
    for j in 0..=n {
        rec::poll(j, stop)?;
        let mut u = Up::from_pair(j, q0[j as usize], &a);
        let mut r = Ext::ONE;
        for k in 0..=m {
            put(j, k, rec::q_in_x(j, k, &a, r, u.values()));
            if k < m {
                r = r.mul(ri);
                u.step(stop)?;
            }
        }
    }
    Ok(v)
}

/// t folded to u in [0, pi/2] with sin u = |sin t|, cos u = |cos t|, so that u is t, -t, pi - t or t - pi up to multiples of 2 pi.
struct Fold {
    a: Arg,
    /// cos t < 0: P_n^m(-c) = (-1)^(n-m) P_n^m(c)
    back: bool,
    /// du/dt = -1: where just one of sin t, cos t is negative
    down: bool,
}
fn angle(theta: f64) -> Option<Fold> {
    let (s, c) = elem::sin_cos(1, theta)?;
    let (minus, back) = (s.m.hi < 0.0, c.m.hi < 0.0);
    Some(Fold { a: Arg::angle(c.neg_if(back), s.neg_if(minus)), back, down: minus != back })
}
/// N(t) = multiplier * P_n^m(cos t) (order +-m) and two derivatives in t, from d = the derivatives of P_n at |cos t|.
fn in_angle(n: u64, m: u64, t: &Fold, sm: Ext, d: [Ext; 3]) -> [Ext; 3] {
    let f = rec::p_in_angle(m, &t.a, sm, d);
    [f[0], f[1].neg_if(t.down), f[2]].map(|v| v.neg_if(t.back && odd(n - m)))
}

/// N_n^m(t) in Ext, order +-m; m <= n.
fn sph(n: u64, m: u64, neg: bool, t: &Fold, stop: Stop) -> Result<[Ext; 3], Error> {
    let mut g = Down::new(n, &t.a);
    while g.k > m {
        g.step(stop)?;
    }
    let c = down_factor(n, m, neg, Norm::Spherical, stop)?.neg_if(odd(m) && !neg);
    Ok(in_angle(n, m, t, t.a.r.powi(m.saturating_sub(2)), g.derivatives(true).map(|v| v.mul(c))))
}

fn harmonic(n: i64, m: i64) -> Result<(u64, u64, bool), Error> {
    if n < 0 {
        return Err(Error::Degree);
    }
    let (k, neg) = order(m, Norm::Spherical)?;
    Ok((degree(n)?, k, neg))
}

/// SciPy's sph_legendre_p(n, m, theta, diff_n=2): sqrt((2n+1)/(4 pi) (n-m)!/(n+m)!) P_n^m(cos theta) and two derivatives in
/// theta. 0 for |m| > n. P_n^m(cos theta) has |sin theta|^m, so at theta = 0 the derivatives are those from the right.
pub fn sph_legendre_p(n: i64, m: i64, theta: f64, stop: Stop) -> Result<[f64; 3], Error> {
    let (n, m, neg) = harmonic(n, m)?;
    let Some(t) = angle(theta) else { return Ok(NAN3) };
    if m > n {
        return Ok([0.0; 3]);
    }
    Ok(out(sph(n, m, neg, &t, stop)?))
}

/// A complex number (re, im).
pub type C = (f64, f64);

/// Y_n^m(theta, phi) with its derivatives.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Harmonic {
    pub y: C,
    /// d/dtheta, d/dphi
    pub grad: [C; 2],
    /// theta theta, theta phi, phi phi
    pub hess: [C; 3],
}

fn times_wave(f: [Ext; 3], m: i64, wave: (Ext, Ext)) -> Harmonic {
    let (s, c) = wave;
    let k = m as f64;
    // v e^(i m phi), and i m times that
    let z = |v: Ext| (v.mul(c).to_f64(), v.mul(s).to_f64());
    let iz = |v: Ext| (v.mul_f64(-k).mul(s).to_f64(), v.mul_f64(k).mul(c).to_f64());
    Harmonic { y: z(f[0]), grad: [z(f[1]), iz(f[0])], hess: [z(f[2]), iz(f[1]), z(f[0].mul_f64(-k * k))] }
}

/// SciPy's sph_harm_y(n, m, theta, phi, diff_n=2): theta is the polar angle, phi the azimuth. 0 for |m| > n.
pub fn sph_harm_y(n: i64, m: i64, theta: f64, phi: f64, stop: Stop) -> Result<Harmonic, Error> {
    let (dn, k, neg) = harmonic(n, m)?;
    let (Some(t), Some(wave)) = (angle(theta), elem::sin_cos(m, phi)) else {
        return Ok(Harmonic { y: (f64::NAN, f64::NAN), grad: [(f64::NAN, f64::NAN); 2], hess: [(f64::NAN, f64::NAN); 3] });
    };
    let f = if k > dn { [Ext::ZERO; 3] } else { sph(dn, k, neg, &t, stop)? };
    Ok(times_wave(f, m, wave))
}

fn sph_columns(n: u64, m: u64, t: &Fold, stop: Stop, mut f: impl FnMut(u64, u64, bool, [Ext; 3])) -> Result<(), Error> {
    let mut sm = (0, Ext::ONE);
    columns(n, m, &t.a, stop, |j, k, h1, d| {
        if sm.0 != k {
            sm = (k, if k > 2 { sm.1.mul(t.a.r) } else { Ext::ONE });
        }
        let c = Norm::Spherical.factor(j, k, false, h1);
        let v = in_angle(j, k, t, sm.1, d).map(|v| v.mul(c));
        f(j, k, false, v.map(|v| v.neg_if(odd(k))));
        if k > 0 {
            f(j, k, true, v);
        }
    })
}

/// SciPy's sph_legendre_p_all(n, m, theta, diff_n=2).
pub fn sph_legendre_p_all(n: i64, m: i64, theta: f64, stop: Stop) -> Result<Table<[f64; 3]>, Error> {
    let (n, m) = sizes(n, m)?;
    let mut t = Table::new(n, m, [0.0; 3], stop)?;
    let Some(fold) = angle(theta) else {
        return t.all(NAN3, stop);
    };
    sph_columns(n, m, &fold, stop, |j, k, neg, v| t.set(j, if neg { -(k as i64) } else { k as i64 }, out(v)))?;
    Ok(t)
}

/// SciPy's sph_harm_y_all(n, m, theta, phi, diff_n=2).
pub fn sph_harm_y_all(n: i64, m: i64, theta: f64, phi: f64, stop: Stop) -> Result<Table<Harmonic>, Error> {
    let (n, m) = sizes(n, m)?;
    let zero = Harmonic { y: (0.0, 0.0), grad: [(0.0, 0.0); 2], hess: [(0.0, 0.0); 3] };
    let mut t = Table::new(n, m, zero, stop)?;
    let nan = (f64::NAN, f64::NAN);
    let (Some(fold), true) = (angle(theta), phi.is_finite()) else {
        return t.all(Harmonic { y: nan, grad: [nan; 2], hess: [nan; 3] }, stop);
    };
    let mut waves = filled(m.min(n) as usize + 1, (Ext::ZERO, Ext::ONE), stop)?;
    for (k, w) in waves.iter_mut().enumerate() {
        rec::poll((k as u64) << 6, stop)?;
        *w = elem::sin_cos(k as i64, phi).unwrap_or(*w);
    }
    sph_columns(n, m, &fold, stop, |j, k, neg, v| {
        let (s, c) = waves[k as usize];
        let (o, w) = if neg { (-(k as i64), (s.neg(), c)) } else { (k as i64, (s, c)) };
        t.set(j, o, times_wave(v, o, w));
    })?;
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use dd::Dw;

    fn go() -> bool {
        false
    }

    /// The numbers before their last rounding, against true values to 106 bits (tools/make_unrounded.py): this sees errors that
    /// reach the doubles only next to a tie or a zero. The bound is 2^-87 S to degree and order 100000, 2^-84 S beyond.
    #[test]
    fn before_the_last_rounding() {
        // on four threads (LOG is one thread's own), to be done sooner
        let lines: Vec<&str> = include_str!("../tests/unrounded.txt").lines().collect();
        let bad: Vec<String> = std::thread::scope(|s| {
            let parts: Vec<_> = (0..4).map(|i| { let l = lines.iter().skip(i).step_by(4).copied(); s.spawn(move || beyond_the_bound(l)) }).collect();
            parts.into_iter().flat_map(|p| p.join().unwrap()).collect()
        });
        assert!(bad.is_empty(), "{} beyond the bound:\n{}", bad.len(), bad.join("\n"));
    }
    fn beyond_the_bound<'a>(lines: impl Iterator<Item = &'a str>) -> Vec<String> {
        let bits = |s: &str| f64::from_bits(u64::from_str_radix(s, 16).unwrap());
        let mut bad = Vec::new();
        for l in lines {
            let (a, b) = l.split_once(" = ").unwrap();
            let (a, b): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
            let (n, m, x): (i64, i64, f64) = (a[1].parse().unwrap(), a[2].parse().unwrap(), bits(a[3]));
            let want = [0, 3, 6].map(|i| Ext { m: Dw::new(bits(b[i]), bits(b[i + 1])), e: b[i + 2].parse().unwrap() });
            let size = [9, 11, 13].map(|i| Ext { m: Dw::from_f64(bits(b[i])), e: b[i + 1].parse().unwrap() });
            let norm = match a[0] {
                "pn" => Norm::Full,
                "ps" | "gs" => Norm::Schmidt,
                "pm" | "gm" => Norm::FullNoPhase,
                "pg" => Norm::Geodetic,
                _ => Norm::None,
            };
            let run = |f: &dyn Fn()| {
                ext::LOG.with(|l| l.borrow_mut().clear());
                f();
                ext::LOG.with(|l| l.borrow().clone())
            };
            let (k, small) = (m.abs(), (n + 1) * (2 * m.abs() + 1) < 250_000);
            let auto = Branch::Auto;
            // the numbers of (n, m) are the last three of a single call; of an array, whose last entry is (n, -|m|) or, without negative orders, (n, m)
            let mut runs = Vec::new();
            match &a[0][..1] {
                "g" => {
                    let v = run(&|| { let _ = legendre(n, x, norm, &mut go).unwrap(); });
                    runs.push(("legendre", vec![v[(n - m) as usize]]));
                }
                "p" => {
                    runs.push(("single", run(&|| { let _ = p(auto, n, m, x, norm, &mut go).unwrap(); })));
                    if small && (m <= 0 || !norm.has_phase()) {
                        runs.push(("array", run(&|| { let _ = p_all(auto, n, k, x, norm, &mut go).unwrap(); })));
                    }
                }
                "l" => {
                    runs.push(("single", run(&|| { let _ = sph_legendre_p(n, m, x, &mut go).unwrap(); })));
                    if small && m <= 0 {
                        runs.push(("array", run(&|| { let _ = sph_legendre_p_all(n, k, x, &mut go).unwrap(); })));
                        let v = run(&|| { let _ = sph_harm_y_all(n, k, x, 0.0, &mut go).unwrap(); });
                        let v = &v[v.len() - 12..]; // y, y_t, y_p, y_tt, y_tp, y_pp, each (re, im)
                        runs.push(("harmonics", vec![v[0], v[2], v[6]]));
                    }
                }
                _ => {
                    runs.push(("single", run(&|| { let _ = q(auto, n, m, x, &mut go).unwrap(); })));
                    if small && x.abs() != 1.0 {
                        runs.push(("array", run(&|| { let _ = q_all(auto, m, n, x, &mut go).unwrap(); })));
                    }
                }
            }
            // (Q on differences is far better than that, and has to stay so)
            let differences = a[0] == "q" && k <= 2 && (0.5..1.0).contains(&x.abs());
            let bound = if n.max(k) > 100_000 { -84 } else if differences { -94 } else { -87 };
            for (what, v) in runs {
                let v = if v.len() > 3 { &v[v.len() - 3..] } else { &v[..] };
                for (i, v) in v.iter().enumerate() {
                    let e = v.sub(want[i]).div(size[i]).to_f64().abs();
                    if !(e <= ext::pow2(bound)) {
                        bad.push(format!("{what} {} {n} {m} {x:?} [{i}]: 2^{:.1} S", a[0], e.log2()));
                    }
                }
            }
        }
        bad
    }
}
