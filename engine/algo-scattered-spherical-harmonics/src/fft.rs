//! Complex FFT of any length: mixed radix (Stockham's self-sorting form) for factors up to 13, Bluestein's chirp transform otherwise.
use crate::{zeros, Error, Pace};
use std::ops::{Add, Mul, Sub};

/// A complex number.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
}

pub(crate) type C = Complex;

impl Complex {
    pub fn new(re: f64, im: f64) -> Complex {
        Complex { re, im }
    }
    pub fn conj(self) -> Complex {
        Complex { re: self.re, im: -self.im }
    }
    pub(crate) fn scale(self, x: f64) -> Complex {
        Complex { re: self.re * x, im: self.im * x }
    }
    /// e^(ix)
    pub(crate) fn cis(x: f64) -> Complex {
        let (s, c) = x.sin_cos();
        Complex { re: c, im: s }
    }
}
impl Add for Complex {
    type Output = Complex;
    #[inline(always)]
    fn add(self, o: Complex) -> Complex {
        Complex { re: self.re + o.re, im: self.im + o.im }
    }
}
impl Sub for Complex {
    type Output = Complex;
    #[inline(always)]
    fn sub(self, o: Complex) -> Complex {
        Complex { re: self.re - o.re, im: self.im - o.im }
    }
}
impl Mul for Complex {
    type Output = Complex;
    #[inline(always)]
    fn mul(self, o: Complex) -> Complex {
        Complex { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
}

/// e^(-2 pi i k/n) for 0 <= k < n, by reduction to the first octant.
pub(crate) fn root(k: usize, n: usize) -> C {
    let (k8, n8) = (8 * k as u64, n as u64);
    let o = k8 / n8; // the octant
    let r = |num: u64| std::f64::consts::FRAC_PI_4 * (num as f64 / n8 as f64);
    let (a, b) = (k8 - o * n8, (o + 1) * n8 - k8);
    let (c, s) = match o {
        0 => (r(a).cos(), r(a).sin()),
        1 => (r(b).sin(), r(b).cos()),
        2 => (-r(a).sin(), r(a).cos()),
        3 => (-r(b).cos(), r(b).sin()),
        4 => (-r(a).cos(), -r(a).sin()),
        5 => (-r(b).sin(), -r(b).cos()),
        6 => (r(a).sin(), -r(a).cos()),
        _ => (r(b).cos(), -r(b).sin()),
    };
    C::new(c, -s)
}

/// One step: a radix r and the factors e^(-2 pi i j k/(r s)), entry (r-1) k + j - 1 for 0 <= k < s, 1 <= j < r, where s is the
/// product of the radices before.
struct Stage {
    r: usize,
    w: Vec<C>,
    /// e^(-2 pi i j/r)
    unit: Vec<C>,
}

struct Smooth {
    n: usize,
    stages: Vec<Stage>,
}

fn factor(mut n: usize) -> Option<Vec<usize>> {
    let mut f = Vec::new();
    for p in [4, 2, 3, 5, 7, 11, 13] {
        while n % p == 0 && n > 1 {
            f.push(p);
            n /= p;
        }
    }
    (n == 1).then_some(f)
}

impl Smooth {
    fn new(n: usize, factors: Vec<usize>, pace: &mut Pace) -> Result<Smooth, Error> {
        let mut stages = Vec::new();
        let mut s = 1;
        for r in factors {
            let mut w = zeros::<C>((r - 1) * s)?;
            for (k, row) in w.chunks_exact_mut(r - 1).enumerate() {
                pace.step(16 * r)?;
                for (j, x) in row.iter_mut().enumerate() {
                    *x = root((j + 1) * k, r * s);
                }
            }
            stages.push(Stage { r, w, unit: (0..r).map(|j| root(j, r)).collect() });
            s *= r;
        }
        Ok(Smooth { n, stages })
    }

    /// x := its forward transform; y is work space of the same length. SPEC.md, section 4: before the step with radix r, entry
    /// b s + k holds term k of the transform (length s) of the elements b, b + n/s, b + 2 n/s, ... of the input.
    fn run(&self, x: &mut Vec<C>, y: &mut Vec<C>, pace: &mut Pace) -> Result<(), Error> {
        let mut s = 1;
        for Stage { r, w, unit } in &self.stages {
            let (r, part) = (*r, self.n / *r);
            for (from, to) in (0..part).step_by(s).zip(y.chunks_exact_mut(r * s)) {
                for (k, w) in w.chunks_exact(r - 1).enumerate() {
                    if k % 1024 == 0 {
                        pace.step(1024.min(s) * r * if r > 4 { r } else { 2 })?;
                    }
                    let v = |j: usize| x[from + k + j * part];
                    match (r, w) {
                        (2, [w1]) => {
                            let (a, b) = (v(0), v(1) * *w1);
                            to[k] = a + b;
                            to[k + s] = a - b;
                        }
                        (4, [w1, w2, w3]) => {
                            let (a, b, c, d) = (v(0), v(1) * *w1, v(2) * *w2, v(3) * *w3);
                            let (even, odd) = ((a + c, b + d), (a - c, b - d));
                            let turned = C::new(odd.1.im, -odd.1.re); // -i (b - d)
                            to[k] = even.0 + even.1;
                            to[k + s] = odd.0 + turned;
                            to[k + 2 * s] = even.0 - even.1;
                            to[k + 3 * s] = odd.0 - turned;
                        }
                        _ => {
                            let mut a = [C::default(); 13];
                            a[0] = v(0);
                            for (j, w) in w.iter().enumerate() {
                                a[j + 1] = v(j + 1) * *w;
                            }
                            for q in 0..r {
                                let mut sum = a[0];
                                for (j, z) in a.iter().enumerate().take(r).skip(1) {
                                    sum = sum + *z * unit[j * q % r];
                                }
                                to[k + q * s] = sum;
                            }
                        }
                    }
                }
            }
            std::mem::swap(x, y);
            s *= r;
        }
        Ok(())
    }
}

struct Chirp {
    inner: Smooth,
    w: Vec<C>,
    kernel: Vec<C>,
}

/// A plan for transforms of one length.
pub(crate) struct Plan {
    n: usize,
    smooth: Option<Smooth>,
    chirp: Option<Chirp>,
    work: Vec<C>,
    pad: Vec<C>,
}

impl Plan {
    pub(crate) fn new(n: usize, pace: &mut Pace) -> Result<Plan, Error> {
        if n == 0 {
            return Err(Error::GridShape);
        }
        if let Some(f) = factor(n) {
            return Ok(Plan { n, smooth: Some(Smooth::new(n, f, pace)?), chirp: None, work: zeros(n)?, pad: Vec::new() });
        }
        let size = (2 * n - 1).next_power_of_two();
        let inner = Smooth::new(size, factor(size).ok_or(Error::GridShape)?, pace)?;
        let mut w = zeros::<C>(n)?;
        let n2 = 2 * n as u64;
        for (k, x) in w.iter_mut().enumerate() {
            pace.step(16)?;
            *x = root(((k as u64 * k as u64) % n2) as usize, 2 * n);
        }
        let mut kernel = zeros::<C>(size)?;
        for k in 0..n {
            kernel[k] = w[k].conj();
            kernel[(size - k) % size] = w[k].conj();
        }
        let mut work = zeros(size)?;
        inner.run(&mut kernel, &mut work, pace)?;
        Ok(Plan { n, smooth: None, chirp: Some(Chirp { inner, w, kernel }), work, pad: zeros(size)? })
    }

    /// x_j := sum_k x_k e^(-2 pi i jk/n). `x` must have the length of the plan; otherwise nothing happens.
    pub(crate) fn forward(&mut self, x: &mut Vec<C>, pace: &mut Pace) -> Result<(), Error> {
        if x.len() != self.n {
            return Ok(());
        }
        if let Some(s) = &self.smooth {
            s.run(x, &mut self.work, pace)?;
        } else if let Some(c) = &self.chirp {
            let pad = &mut self.pad;
            pad.iter_mut().for_each(|z| *z = C::default());
            for ((p, a), w) in pad.iter_mut().zip(x.iter()).zip(&c.w) {
                *p = *a * *w;
            }
            c.inner.run(pad, &mut self.work, pace)?;
            // the inverse transform as the conjugate of the forward transform of the conjugate
            for (p, k) in pad.iter_mut().zip(&c.kernel) {
                *p = (*p * *k).conj();
            }
            c.inner.run(pad, &mut self.work, pace)?;
            let f = 1.0 / pad.len() as f64;
            for ((a, p), w) in x.iter_mut().zip(pad.iter()).zip(&c.w) {
                *a = (p.conj() * *w).scale(f);
            }
        }
        Ok(())
    }

    /// x_j := sum_k x_k e^(+2 pi i jk/n).
    pub(crate) fn backward(&mut self, x: &mut Vec<C>, pace: &mut Pace) -> Result<(), Error> {
        x.iter_mut().for_each(|z| *z = z.conj());
        self.forward(x, pace)?;
        x.iter_mut().for_each(|z| *z = z.conj());
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn against_the_sum() {
        let pace = &mut Pace::new(&crate::never);
        for n in (1..70).chain([96, 121, 127, 169, 210, 257, 1001]) {
            let mut x: Vec<C> = (0..n).map(|k| C::new(((k * k + 3) % 17) as f64 - 8.0, ((5 * k + 1) % 11) as f64 - 5.0)).collect();
            let y = x.clone();
            let mut p = Plan::new(n, pace).unwrap();
            p.forward(&mut x, pace).unwrap();
            for j in 0..n {
                let mut s = C::default();
                for (k, v) in y.iter().enumerate() {
                    let a = -2.0 * std::f64::consts::PI * ((j * k) % n) as f64 / n as f64;
                    s = s + *v * C::cis(a);
                }
                assert!((s.re - x[j].re).abs() + (s.im - x[j].im).abs() < 2e-12 * n as f64, "n = {n}, j = {j}");
            }
            p.backward(&mut x, pace).unwrap();
            for (a, b) in x.iter().zip(&y) {
                assert!((a.re / n as f64 - b.re).abs() + (a.im / n as f64 - b.im).abs() < 1e-13 * 50.0);
            }
        }
    }
}
