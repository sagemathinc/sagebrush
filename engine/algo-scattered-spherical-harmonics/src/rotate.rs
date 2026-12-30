//! Rotation of expansions through Wigner's d functions.
use crate::conv::{ComplexCoeffs, Convention, Norm, Pair, RealCoeffs};
use crate::fft::C;
use crate::scaled::{ldexp, Sc, DOWN, STEP};
use crate::{poll, wrap, zeros, Cancel, Error, Pace, MAX_SINGLE_DEGREE};
use std::f64::consts::PI;

/// The rotation R = R_z(alpha) R_y(beta) R_z(gamma) (active, right-handed, radians).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rotation {
    alpha: f64,
    beta: f64,
    gamma: f64,
}

type Matrix = [[f64; 3]; 3];

impl Rotation {
    /// Any finite angles.
    pub fn new(alpha: f64, beta: f64, gamma: f64) -> Result<Rotation, Error> {
        if !(alpha.is_finite() && beta.is_finite() && gamma.is_finite()) {
            return Err(Error::Parameter("the Euler angles must be finite"));
        }
        Ok(Rotation { alpha, beta, gamma })
    }

    /// (alpha, beta, gamma)
    pub fn angles(&self) -> (f64, f64, f64) {
        (self.alpha, self.beta, self.gamma)
    }

    /// The matrix R; the rotated function is g(x) = f(R^T x).
    pub fn matrix(&self) -> Matrix {
        let ((sa, ca), (sb, cb), (sg, cg)) = (self.alpha.sin_cos(), self.beta.sin_cos(), self.gamma.sin_cos());
        [
            [ca * cb * cg - sa * sg, -ca * cb * sg - sa * cg, ca * sb],
            [sa * cb * cg + ca * sg, -sa * cb * sg + ca * cg, sa * sb],
            [-sb * cg, sb * sg, cb],
        ]
    }

    /// Euler angles of a matrix; an error unless it is orthogonal with determinant 1 up to 1e-6.
    pub fn from_matrix(m: &Matrix) -> Result<Rotation, Error> {
        let bad = Err(Error::Parameter("the matrix is not a rotation"));
        if m.iter().flatten().any(|x| !x.is_finite() || x.abs() > 2.0) {
            return bad;
        }
        for i in 0..3 {
            for j in 0..3 {
                let d: f64 = (0..3).map(|k| m[i][k] * m[j][k]).sum();
                if (d - f64::from(u8::from(i == j))).abs() > 1e-6 {
                    return bad;
                }
            }
        }
        let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        if det < 0.0 {
            return bad;
        }
        let sb = m[0][2].hypot(m[1][2]);
        let beta = sb.atan2(m[2][2]);
        // alpha has an error of eps/sin(beta). So gamma is not taken from the last row, with another such error, but, for this alpha,
        // from the second row of R_y(-beta) R_z(-alpha) R = R_z(gamma): then alpha + gamma (beta near 0) and alpha - gamma (near pi)
        // are right, and an error of alpha moves the matrix by sin(beta) times as much
        let alpha = if sb == 0.0 { 0.0 } else { m[1][2].atan2(m[0][2]) };
        let (sa, ca) = alpha.sin_cos();
        Rotation::new(alpha, beta, (m[1][0] * ca - m[0][0] * sa).atan2(m[1][1] * ca - m[0][1] * sa))
    }

    /// The rotation "first `first`, then `self`".
    pub fn after(&self, first: &Rotation) -> Result<Rotation, Error> {
        let (a, b) = (self.matrix(), first.matrix());
        let mut m = [[0.0; 3]; 3];
        for (i, row) in m.iter_mut().enumerate() {
            for (j, x) in row.iter_mut().enumerate() {
                *x = (0..3).map(|k| a[i][k] * b[k][j]).sum();
            }
        }
        Rotation::from_matrix(&m)
    }

    pub fn inverse(&self) -> Rotation {
        Rotation { alpha: -self.gamma, beta: -self.beta, gamma: -self.alpha }
    }

    /// The same rotation with beta in [0, pi/2] and whether the axis flip (beta -> pi - beta) was split off:
    /// (alpha, sin beta/2, cos beta/2, 1 - cos beta, flip, gamma).
    fn reduce(&self) -> (f64, HalfAngle, bool, f64) {
        let (mut a, mut g) = (wrap(self.alpha), wrap(self.gamma));
        let mut b = wrap(self.beta);
        if b < 0.0 {
            // R_y(-b) = R_z(pi) R_y(b) R_z(-pi)
            b = -b;
            a += PI;
            g -= PI;
        }
        if b > PI {
            b = (2.0 * PI - b) + 2.4492935982947065e-16;
            a += PI;
            g -= PI;
        }
        let flip = b > 0.5 * PI;
        if flip {
            b = (PI - b) + 1.2246467991473532e-16;
        }
        (a, HalfAngle::new(b), flip, g)
    }
}

/// sin and cos of beta/2 and t = 1 - cos beta for beta in [0, pi/2].
#[derive(Clone, Copy)]
struct HalfAngle {
    s: f64,
    c: f64,
    t: f64,
}

impl HalfAngle {
    fn new(b: f64) -> HalfAngle {
        let (s, c) = (0.5 * b).sin_cos();
        HalfAngle { s, c, t: 2.0 * s * s }
    }
}

/// sqrt(k) and 1/sqrt(k) for the recursion.
struct Roots {
    s: Vec<f64>,
    i: Vec<f64>,
}

impl Roots {
    fn new(lmax: usize, pace: &mut Pace) -> Result<Roots, Error> {
        let mut s = zeros::<f64>(2 * lmax + 2)?;
        let mut i = zeros::<f64>(2 * lmax + 2)?;
        for k in 1..s.len() {
            pace.step(8)?;
            s[k] = (k as f64).sqrt();
            i[k] = 1.0 / s[k];
        }
        Ok(Roots { s, i })
    }
}

/// d^l_(a,b)(beta) for l = a..=lmax into out[l - a], for |b| <= a; `seed` is the value at l = a. `tiny`: also values below 2^-STEP,
/// which are 0 otherwise.
#[allow(clippy::too_many_arguments)]
///   e_(l+1) = u e_l - p t d_l,  d_(l+1) = r d_l + e_(l+1)   (SPEC.md, section 6)
fn d_column(lmax: usize, a: usize, b: isize, seed: Sc, negative: bool, t: f64, q: &Roots, tiny: bool, out: &mut [f64], pace: &mut Pace) -> Result<(), Error> {
    let (mut p, mut k) = seed.stepped();
    if negative {
        p = -p;
    }
    let mut e = 0.0;
    let at = |l: usize, b: isize| (l as isize + b) as usize;
    for l in a..=lmax {
        if (l - a) % 1024 == 0 {
            pace.step(16 * 1024.min(lmax + 1 - l))?;
        }
        out[l - a] = match (k, tiny) {
            (0, _) => p,
            (_, true) => ldexp(p, STEP * i64::from(k)),
            _ => 0.0,
        };
        if l == lmax {
            break;
        }
        let n = l + 1;
        let h = q.i[n - a] * q.i[n + a] * q.i[at(n, -b)] * q.i[at(n, b)];
        let r = q.s[n + a] * q.i[n - a] * q.s[at(n, -b)] * q.i[at(n, b)];
        let u = if l == a { 0.0 } else { n as f64 / l as f64 * (l - a) as f64 * at(l, b) as f64 * h };
        e = u * e - n as f64 * (2 * l + 1) as f64 * h * t * p;
        p = r * p + e;
        if k < 0 && p.abs() > 1.0 {
            p *= DOWN;
            e *= DOWN;
            k += 1;
        }
    }
    Ok(())
}

/// |d^a_(a,b)| = sqrt(binomial(2a, a-b)) cos^(a+b) sin^(a-b) (beta/2), for b = a, a-1, ..., -a; the sign is (-1)^(a-b).
fn seeds(a: usize, h: &HalfAngle, pace: &mut Pace) -> Result<Vec<Sc>, Error> {
    let mut v: Vec<Sc> = Vec::new();
    v.try_reserve_exact(2 * a + 1).map_err(|_| Error::Memory)?;
    let mut binom = Sc::ONE;
    let (sn, cs) = (Sc::new(h.s), Sc::new(h.c));
    let mut powers: Vec<Sc> = Vec::new();
    powers.try_reserve_exact(2 * a + 1).map_err(|_| Error::Memory)?;
    let mut x = Sc::ONE;
    for _ in 0..=2 * a {
        pace.step(8)?;
        powers.push(x);
        x = x.mul(cs);
    }
    let mut x = Sc::ONE;
    for k in 0..=2 * a {
        pace.step(32)?;
        v.push(binom.mul(x).mul(powers[2 * a - k]));
        binom = binom.times(((2 * a - k) as f64 / (k + 1) as f64).sqrt());
        x = x.mul(sn);
    }
    Ok(v)
}

/// (A value below the range of f64 is rounded to 0 or a subnormal number.)
/// Wigner's d^l_(m,k)(beta) in the convention of Varshalovich et al.: D^l_(m,k) = e^(-i m alpha) d^l_(m,k)(beta) e^(-i k gamma).
pub fn wigner_d(l: usize, m: isize, k: isize, beta: f64, cancel: Cancel) -> Result<f64, Error> {
    if l > MAX_SINGLE_DEGREE {
        return Err(Error::Degree { max: MAX_SINGLE_DEGREE, got: l });
    }
    if m.unsigned_abs() > l || k.unsigned_abs() > l {
        return Err(Error::Order);
    }
    // R_y(-b) and R_y(2 pi - b) are R_z(pi) R_y(b) R_z(-pi): a sign (-1)^(m-k)
    let mut b = wrap(Rotation::new(0.0, beta, 0.0)?.beta);
    let mut sign = 1.0;
    let odd = |n: isize| if n % 2 != 0 { -1.0 } else { 1.0 };
    if b < 0.0 {
        b = -b;
        sign *= odd(m - k);
    }
    if b > PI {
        // 2 pi = 2 PI + 2.4492...e-16
        b = (2.0 * PI - b) + 2.4492935982947065e-16;
        sign *= odd(m - k);
    }
    let mut k = k;
    if b > 0.5 * PI {
        // d_(m,k)(pi - b) = (-1)^(l+m) d_(m,-k)(b)
        b = (PI - b) + 1.2246467991473532e-16;
        sign *= odd(l as isize + m);
        k = -k;
    }
    // to |k| <= m
    let (mut x, mut y) = (m, k);
    if y.abs() > x.abs() {
        sign *= odd(m - k);
        (x, y) = (y, x);
    }
    if x < 0 {
        sign *= odd(m - k);
        (x, y) = (-x, -y);
    }
    let a = x as usize;
    let h = HalfAngle::new(b);
    let pace = &mut Pace::new(cancel);
    let seed = seeds(a, &h, pace)?[(x - y) as usize];
    let mut out = zeros::<f64>(l + 1 - a)?;
    d_column(l, a, y, seed, (x - y) % 2 != 0, h.t, &Roots::new(l, pace)?, true, &mut out, pace)?;
    Ok(sign * out[l - a])
}

/// Orthonormal coefficients with phase, column by column: entry (m + lmax)(lmax + 1) + l is c_lm.
struct Columns {
    lmax: usize,
    v: Vec<C>,
}

impl Columns {
    fn new(lmax: usize) -> Result<Columns, Error> {
        Ok(Columns { lmax, v: zeros((2 * lmax + 1) * (lmax + 1))? })
    }
    fn at(&self, m: isize) -> usize {
        (m + self.lmax as isize) as usize * (self.lmax + 1)
    }
}

/// g_(l,m) = sum_k D^l_(m,k) c_(l,k). With `half`, only the orders m >= 0 of the result are right.
fn rotate(mut c: Columns, r: &Rotation, half: bool, cancel: Cancel) -> Result<Columns, Error> {
    let lmax = c.lmax;
    let n = lmax + 1;
    let (alpha, h, flip, gamma) = r.reduce();
    let lm = lmax as isize;
    for m in -lm..=lm {
        let f = C::cis(-(m as f64 * gamma));
        let i = c.at(m);
        c.v[i..i + n].iter_mut().for_each(|z| *z = *z * f);
    }
    let mut g = Columns::new(lmax)?;
    let mut pace = Pace::new(cancel);
    let roots = Roots::new(lmax, &mut pace)?;
    let mut d = zeros::<f64>(n)?;
    // sum_k d_(m,k)(pi - b) c_k = (-1)^(l+m) sum_k d_(m,k)(b) c_(-k)
    let input = |k: isize| if flip { -k } else { k };
    for a in 0..=lmax {
        poll(cancel)?;
        let ai = a as isize;
        for (j, seed) in seeds(a, &h, &mut pace)?.into_iter().enumerate() {
            let b = ai - j as isize;
            d_column(lmax, a, b, seed, j % 2 == 1, h.t, &roots, false, &mut d, &mut pace)?;
            let odd = j % 2 == 1; // (-1)^(a-b)
            // d_(a,b) = (-1)^(a-b) d_(b,a) = (-1)^(a-b) d_(-a,-b) = d_(-b,-a)
            let all = [(ai, b, false), (-ai, -b, odd), (b, ai, odd), (-b, -ai, false)];
            let count = if a == 0 {
                1
            } else if b.unsigned_abs() == a {
                2
            } else {
                4
            };
            for &(m, k, minus) in &all[..count] {
                if half && m < 0 {
                    continue;
                }
                let (to, from) = (g.at(m), c.at(input(k)));
                let src = &c.v[from + a..from + n];
                let dst = &mut g.v[to + a..to + n];
                let sg = if minus { -1.0 } else { 1.0 };
                for ((x, y), d) in dst.iter_mut().zip(src).zip(&d) {
                    let w = sg * d;
                    x.re += w * y.re;
                    x.im += w * y.im;
                }
            }
        }
    }
    for m in -lm..=lm {
        let f = C::cis(-(m as f64 * alpha));
        let i = g.at(m);
        for (l, z) in g.v[i..i + n].iter_mut().enumerate() {
            *z = *z * f;
            if flip && (l as isize + m) % 2 != 0 {
                *z = z.scale(-1.0);
            }
        }
    }
    Ok(g)
}

const PHYSICS: Convention = Convention { norm: Norm::Orthonormal, cs_phase: true };

/// The complex coefficients in `PHYSICS` in columns, each degree scaled to a largest number in [1, 2), and the exponents. (A rotation
/// doesn't mix degrees; with one exponent for all, a small degree beside a large one would be lost.) `degree(l, out)` writes degree l.
fn columns(lmax: usize, degree: &mut dyn FnMut(usize, &mut [Pair]), cancel: Cancel) -> Result<(Columns, Vec<i64>), Error> {
    let mut c = Columns::new(lmax)?;
    let mut e = zeros::<i64>(lmax + 1)?;
    let mut z = zeros::<Pair>(2 * lmax + 1)?;
    for l in 0..=lmax {
        poll(cancel)?;
        let z = &mut z[..=2 * l];
        degree(l, z);
        e[l] = z.iter().flatten().filter_map(|x| x.exponent()).max().unwrap_or(0);
        for (j, z) in z.iter().enumerate() {
            let i = c.at(j as isize - l as isize) + l;
            c.v[i] = C::new(z[0].at(e[l]), z[1].at(e[l]));
        }
    }
    Ok((c, e))
}

impl ComplexCoeffs {
    /// The coefficients of g(x) = f(R^-1 x).
    pub fn rotated(&self, r: &Rotation, cancel: Cancel) -> Result<ComplexCoeffs, Error> {
        let (c, e) = columns(self.lmax, &mut |l, z| self.wide(l, PHYSICS, z), cancel)?;
        let g = rotate(c, r, false, cancel)?;
        let mut a = ComplexCoeffs::zeros(self.lmax, self.conv)?;
        let mut p = zeros::<Pair>(2 * self.lmax + 1)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            for (j, p) in p[..=2 * l].iter_mut().enumerate() {
                let z = g.v[g.at(j as isize - l as isize) + l];
                *p = [Sc::new(z.re).shift(e[l]), Sc::new(z.im).shift(e[l])];
            }
            a.store(l, PHYSICS, &p)?;
        }
        Ok(a)
    }
}

impl RealCoeffs {
    /// The coefficients of g(x) = f(R^-1 x).
    pub fn rotated(&self, r: &Rotation, cancel: Cancel) -> Result<RealCoeffs, Error> {
        let mut p = zeros::<Pair>(self.lmax + 1)?;
        let (c, e) = columns(self.lmax, &mut |l, z| self.wide_complex(l, PHYSICS.cs_phase, &mut p, z), cancel)?;
        let g = rotate(c, r, true, cancel)?;
        let mut a = RealCoeffs::zeros(self.lmax, self.conv)?;
        for l in 0..=self.lmax {
            poll(cancel)?;
            for (m, p) in p[..=l].iter_mut().enumerate() {
                let z = g.v[g.at(m as isize) + l];
                let h = if m == 0 { 1.0 } else { std::f64::consts::SQRT_2 };
                *p = [Sc::new(h * z.re).shift(e[l]), if m == 0 { Sc::default() } else { Sc::new(-h * z.im).shift(e[l]) }];
            }
            a.store(l, PHYSICS, &p)?;
        }
        Ok(a)
    }
}
