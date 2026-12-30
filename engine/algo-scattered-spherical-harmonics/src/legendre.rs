//! Orthonormal associated Legendre functions
//!   p_lm(q) = sqrt((2l+1)/(4 pi) (l-m)!/(l+m)!) P_lm(cos q),  without the Condon-Shortley sign,
//! by a recursion over l at fixed m, eight colatitudes at a time.
//!
//! The recursion is the usual three term one, rewritten for the difference to its solution at the pole (SPEC.md, section 2):
//! with t = 1 - cos q = 2 sin^2(q/2),
//!   e_(l+1) = u_l e_l - v_l t p_l,   p_(l+1) = r_l p_l + e_(l+1).
use crate::conv::{function_factor, Convention, Norm};
use crate::scaled::{Sc, DOWN};
use crate::{zeros, Cancel, Error, Pace, MAX_SINGLE_DEGREE};
use std::f64::consts::{FRAC_PI_2, PI};

pub(crate) const W: usize = 8;
pub(crate) type Lane = [f64; W];

/// sqrt(1/(4 pi) prod_{k<=m} (2k+1)/(2k)) for m = 0..=lmax: p_mm = this times sin^m q.
pub(crate) fn sectoral(lmax: usize) -> Result<Vec<f64>, Error> {
    let mut v = zeros(lmax + 1)?;
    let mut a = 1.0 / (4.0 * PI);
    for (m, x) in v.iter_mut().enumerate() {
        if m > 0 {
            a *= (2 * m + 1) as f64 / (2 * m) as f64;
        }
        *x = a.sqrt();
    }
    Ok(v)
}

/// The coefficients (r, u, v) of the step from degree l to l + 1.
#[inline(always)]
fn coefficients(l: usize, m: usize) -> [f64; 3] {
    let i = l - m;
    let r = ((2 * l + 3) as f64 * (l + 1 + m) as f64 / ((2 * l + 1) as f64 * (i + 1) as f64)).sqrt();
    let d = (l + m + 1) as f64;
    [r, r * i as f64 / d, r * (2 * l + 1) as f64 / d]
}

/// The coefficients of the steps l = m..lmax.
pub(crate) struct Column {
    pub m: usize,
    pub seed: f64,
    pub ruv: Vec<[f64; 3]>,
}

impl Column {
    pub(crate) fn new(lmax: usize, seed: f64, m: usize) -> Result<Column, Error> {
        let mut ruv = zeros::<[f64; 3]>(lmax.saturating_sub(m))?;
        for (i, c) in ruv.iter_mut().enumerate() {
            *c = coefficients(m + i, m);
        }
        Ok(Column { m, seed, ruv })
    }

    /// p_mm at eight colatitudes, as p 2^(STEP k).
    pub(crate) fn start(&self, s: &Lane) -> (Lane, [i32; W]) {
        let (mut p, mut k) = ([0.0; W], [0; W]);
        for i in 0..W {
            (p[i], k[i]) = Sc::new(s[i]).powi(self.m).times(self.seed).stepped();
        }
        (p, k)
    }

    /// The part of the recursion where some value is scaled: calls f(l - m, p_lm), with 0 for values below 2^-STEP, and gives
    /// the first index where nothing is scaled any more with p and e there; `None` if the degrees end before.
    #[inline(always)]
    fn scaled_part(&self, s: &Lane, t: &Lane, f: &mut impl FnMut(usize, &Lane)) -> Option<(usize, Lane, Lane)> {
        let (mut p, mut k) = self.start(s);
        let mut e = [0.0; W];
        let mut i = 0;
        while k.iter().any(|&k| k < 0) {
            if k.contains(&0) {
                let mut q = p;
                for j in 0..W {
                    if k[j] < 0 {
                        q[j] = 0.0;
                    }
                }
                f(i, &q);
            }
            step(self.ruv.get(i)?, t, &mut p, &mut e);
            for j in 0..W {
                if k[j] < 0 && p[j].abs() > 1.0 {
                    p[j] *= DOWN;
                    e[j] *= DOWN;
                    k[j] += 1;
                }
            }
            i += 1;
        }
        Some((i, p, e))
    }

    /// Calls f(l - m, p_lm) for every degree; values below 2^-STEP may be given as 0 or left out.
    pub(crate) fn run(&self, s: &Lane, t: &Lane, mut f: impl FnMut(usize, &Lane)) {
        let Some((mut i, mut p, mut e)) = self.scaled_part(s, t, &mut f) else { return };
        f(i, &p);
        for c in &self.ruv[i..] {
            step(c, t, &mut p, &mut e);
            i += 1;
            f(i, &p);
        }
    }

    /// Sums over l of coef[l - m][j] p_lm, split into even and odd l - m; `coef` has lmax + 1 - m entries.
    /// The coefficients are at most about 2^930, so that terms with p_lm far below 2^-STEP count too: a sum is kept in the
    /// unit 2^(STEP k) of its colatitude as long as p_lm is scaled.
    pub(crate) fn synth<const K: usize>(&self, s: &Lane, t: &Lane, coef: &[[f64; K]]) -> [[Lane; K]; 2] {
        let mut acc = [[[0.0; W]; K]; 2];
        let lower = |acc: &mut [[Lane; K]; 2], j: usize| acc.iter_mut().flatten().for_each(|a| a[j] *= DOWN);
        let (mut p, mut k) = self.start(s);
        let mut e = [0.0; W];
        let mut i = 0;
        while k.iter().any(|&k| k < 0) {
            // below 2^(-4 STEP) even the largest coefficient gives less than the smallest f64
            if k.iter().any(|&k| k > -4) {
                if let Some(c) = coef.get(i) {
                    add_to(&mut acc[i & 1], c, &p);
                }
            }
            let Some(r) = self.ruv.get(i) else {
                for j in 0..W {
                    (0..(-k[j]).min(5)).for_each(|_| lower(&mut acc, j));
                }
                return acc;
            };
            step(r, t, &mut p, &mut e);
            for j in 0..W {
                if k[j] < 0 && p[j].abs() > 1.0 {
                    p[j] *= DOWN;
                    e[j] *= DOWN;
                    lower(&mut acc, j);
                    k[j] += 1;
                }
            }
            i += 1;
        }
        let mut two = [[[0.0; W]; K]; 2];
        let [a, b] = &mut two;
        let (Some(steps), Some(coef)) = (self.ruv.get(i..), coef.get(i..)) else { return acc };
        // the coefficients of degree l go with the step from l to l + 1; the last degree has no step
        let (mut cs, mut rs) = (coef.chunks_exact(2), steps.chunks_exact(2));
        for (c, r) in (&mut cs).zip(&mut rs) {
            add_to(a, &c[0], &p);
            step(&r[0], t, &mut p, &mut e);
            add_to(b, &c[1], &p);
            step(&r[1], t, &mut p, &mut e);
        }
        // one or two degrees are left
        let done = steps.len() / 2 * 2;
        for (n, c) in coef[done..].iter().enumerate() {
            add_to(if n % 2 == 0 { &mut *a } else { &mut *b }, c, &p);
            if let Some(r) = steps.get(done + n) {
                step(r, t, &mut p, &mut e);
            }
        }
        for (n, x) in two.iter().enumerate() {
            for (u, v) in acc[(i + n) & 1].iter_mut().zip(x) {
                for w in 0..W {
                    u[w] += v[w];
                }
            }
        }
        acc
    }

    /// out[l - m][j] += sum over the eight colatitudes of p_lm x[parity of l - m][j]; `out` has lmax + 1 - m entries.
    pub(crate) fn anal<const K: usize>(&self, s: &Lane, t: &Lane, x: &[[Lane; K]; 2], out: &mut [[f64; K]]) {
        let begin = self.scaled_part(s, t, &mut |i, p| {
            if let Some(o) = out.get_mut(i) {
                add_dots(o, &x[i & 1], p);
            }
        });
        let Some((i, mut p, mut e)) = begin else { return };
        let (Some(steps), Some(out)) = (self.ruv.get(i..), out.get_mut(i..)) else { return };
        let Some((first, rest)) = out.split_first_mut() else { return };
        add_dots(first, &x[i & 1], &p);
        for (n, (o, r)) in rest.iter_mut().zip(steps).enumerate() {
            step(r, t, &mut p, &mut e);
            add_dots(o, &x[(i + n + 1) & 1], &p);
        }
    }
}

#[inline(always)]
fn add_to<const K: usize>(a: &mut [Lane; K], c: &[f64; K], p: &Lane) {
    for (a, c) in a.iter_mut().zip(c) {
        for w in 0..W {
            a[w] += c * p[w];
        }
    }
}

#[inline(always)]
fn add_dots<const K: usize>(o: &mut [f64; K], x: &[Lane; K], p: &Lane) {
    for (o, x) in o.iter_mut().zip(x) {
        let mut q = [0.0; W];
        for w in 0..W {
            q[w] = p[w] * x[w];
        }
        let g = [(q[0] + q[2]) + (q[4] + q[6]), (q[1] + q[3]) + (q[5] + q[7])];
        *o += g[0] + g[1];
    }
}

#[inline(always)]
pub(crate) fn step(c: &[f64; 3], t: &Lane, p: &mut Lane, e: &mut Lane) {
    for j in 0..W {
        e[j] = c[1] * e[j] - c[2] * t[j] * p[j];
        p[j] = c[0] * p[j] + e[j];
    }
}

/// A colatitude in [0, pi] as (in the southern half, sin, 1 - |cos|).
pub(crate) fn ring(theta: f64) -> (bool, f64, f64) {
    let south = theta > FRAC_PI_2;
    // pi = PI + 1.2246...e-16
    let q = if south { (PI - theta) + 1.2246467991473532e-16 } else { theta };
    let h = (0.5 * q).sin();
    (south, q.sin(), 2.0 * h * h)
}

/// p_lm for l = m..=lmax at one colatitude, without any underflow.
fn column(lmax: usize, m: usize, theta: f64, pace: &mut Pace) -> Result<Vec<Sc>, Error> {
    let mut out = zeros(lmax + 1 - m)?;
    let (south, s, t) = ring(theta);
    let (mut p, mut k) = Sc::new(s).powi(m).times(sectoral(m)?[m]).stepped();
    let mut e = 0.0;
    for (i, o) in out.iter_mut().enumerate() {
        *o = Sc::unstepped(if south && i % 2 == 1 { -p } else { p }, k);
        pace.step(8)?;
        if m + i < lmax {
            let c = coefficients(m + i, m);
            e = c[1] * e - c[2] * t * p;
            p = c[0] * p + e;
            if k < 0 && p.abs() > 1.0 {
                p *= DOWN;
                e *= DOWN;
                k += 1;
            }
        }
    }
    Ok(out)
}

/// The Legendre part N_lm P_lm(cos q) of the complex harmonics of order m >= 0, for l = m..=lmax.
#[derive(Debug, Clone, PartialEq)]
pub struct Legendre {
    /// N_lm P_lm(cos q); entry l - m.
    pub value: Vec<f64>,
    /// Its derivative with respect to q.
    pub d_theta: Vec<f64>,
    /// m N_lm P_lm(cos q)/sin q, at the poles its limit.
    pub m_over_sin: Vec<f64>,
}

/// alpha(l, m) = sqrt((l+m)(l-m+1)), the factor between the orders m and m - 1.
#[inline]
pub(crate) fn alpha(l: usize, m: usize) -> f64 {
    ((l + m) as f64 * (l + 1 - m) as f64).sqrt()
}

/// (A number below the range of f64 is rounded to 0 or a subnormal number; one above it is `Error::Range`.)
/// Values, q-derivatives and m/sin q quotients for one order at the colatitude `theta` (radians, in [0, pi]).
pub fn legendre(lmax: usize, m: usize, theta: f64, conv: Convention, cancel: Cancel) -> Result<Legendre, Error> {
    if lmax > MAX_SINGLE_DEGREE {
        return Err(Error::Degree { max: MAX_SINGLE_DEGREE, got: lmax });
    }
    if m > lmax {
        return Err(Error::Order);
    }
    if !(0.0..=PI).contains(&theta) {
        return Err(Error::Colatitude { index: 0 });
    }
    let pace = &mut Pace::new(cancel);
    let p = column(lmax, m, theta, pace)?;
    let n = p.len();
    let (mut d, mut q) = (zeros::<Sc>(n)?, zeros::<Sc>(n)?);
    let up = if m < lmax { column(lmax, m + 1, theta, pace)? } else { Vec::new() };
    if m == 0 {
        for l in 1..=lmax {
            pace.step(8)?;
            d[l] = up[l - 1].times(-alpha(l, 1));
        }
    } else {
        let down = column(lmax, m - 1, theta, pace)?;
        for i in 0..n {
            pace.step(24)?;
            let l = m + i;
            let f = 0.5 * ((2 * l + 1) as f64 / (2 * l - 1) as f64).sqrt();
            d[i] = down[i + 1].times(0.5 * alpha(l, m));
            q[i] = down[i].times(f * ((l + m) as f64 * (l + m - 1) as f64).sqrt());
            if i >= 1 {
                d[i] = d[i].add(up[i - 1].times(-0.5 * alpha(l, m + 1)));
            }
            if i >= 2 {
                q[i] = q[i].add(up[i - 2].times(f * (i as f64 * (i - 1) as f64).sqrt()));
            }
        }
    }
    let mut r = Legendre { value: zeros(n)?, d_theta: zeros(n)?, m_over_sin: zeros(n)? };
    for i in 0..n {
        // (the factor of the unnormalised functions is a product of m numbers)
        pace.step(if conv.norm == Norm::Unnormalized { 16 + 8 * m } else { 16 })?;
        let f = function_factor(conv, m + i, m);
        for (v, x) in [(&mut r.value[i], p[i]), (&mut r.d_theta[i], d[i]), (&mut r.m_over_sin[i], q[i])] {
            *v = f.mul(x).apply(1.0);
            if !v.is_finite() {
                return Err(Error::Range);
            }
        }
    }
    Ok(r)
}
