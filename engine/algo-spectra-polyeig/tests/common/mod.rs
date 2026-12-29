//! Random polynomials of many kinds, and the call of the checker.
#![allow(dead_code)]
use polyeig::{Polyeig, C64};
use polyeig_check::{verify, Claim, Report};

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 ^ (self.0 >> 29)).wrapping_mul(0x9E3779B97F4A7C15) >> 11
    }
    pub fn unit(&mut self) -> f64 {
        self.next() as f64 / (1u64 << 53) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() >> 10) as usize % n
    }
    pub fn normal(&mut self) -> f64 {
        (-2.0 * (1.0 - self.unit()).ln()).sqrt() * (std::f64::consts::TAU * self.unit()).cos()
    }
}

pub type M = Vec<C64>;
pub fn times(a: &M, b: &M, n: usize) -> M {
    let mut c = vec![C64::ZERO; n * n];
    for j in 0..n {
        for k in 0..n {
            for i in 0..n {
                c[i + j * n] += a[i + k * n] * b[k + j * n];
            }
        }
    }
    c
}
pub fn random(r: &mut Rng, n: usize, real: bool) -> M {
    (0..n * n).map(|_| C64::new(r.normal(), if real { 0.0 } else { r.normal() })).collect()
}
/// Rank k.
pub fn low_rank(r: &mut Rng, n: usize, k: usize, real: bool) -> M {
    let (mut a, b) = (random(r, n, real), random(r, n, real));
    a[k * n..].iter_mut().for_each(|x| *x = C64::ZERO);
    times(&a, &b, n)
}
pub const KINDS: usize = 15;
pub const NAMES: [&str; KINDS] = [
    "normal", "A0 singular", "Ad singular", "both singular", "damped", "very damped", "norms differ", "integers", "graded", "small A_i between", "zero ends", "triangular", "known solvent", "tiny n", "extreme sizes",
];
/// d + 1 matrices n x n.
pub fn polynomial(r: &mut Rng, n: usize, d: usize, kind: usize, real: bool) -> Vec<M> {
    let mut a: Vec<M> = (0..=d).map(|_| random(r, n, real)).collect();
    let k = r.below(n.max(1));
    let ten = |x: f64| 10f64.powf(x);
    match kind {
        1 => a[0] = low_rank(r, n, k, real),
        2 => a[d] = low_rank(r, n, k, real),
        3 => {
            a[0] = low_rank(r, n, k, real);
            let k = r.below(n);
            a[d] = low_rank(r, n, k, real);
        }
        4 | 5 => {
            let f = ten(r.unit() * if kind == 4 { 4.0 } else { 12.0 });
            for x in a.iter_mut().take(d).skip(1) {
                x.iter_mut().for_each(|x| *x = x.scale(f));
            }
        }
        6 => a.iter_mut().for_each(|a| {
            let f = ten(20.0 * r.unit() - 10.0);
            a.iter_mut().for_each(|x| *x = x.scale(f));
        }),
        7 => a.iter_mut().flatten().for_each(|x| *x = C64::new((r.below(5) as f64) - 2.0, if real { 0.0 } else { r.below(3) as f64 - 1.0 })),
        8 => {
            let w = 8.0 * r.unit();
            a.iter_mut().for_each(|a| (0..n * n).for_each(|i| a[i] = a[i].scale(ten(-w * (i % n) as f64 / n as f64))));
        }
        9 => {
            for x in a.iter_mut().take(d).skip(1) {
                x.iter_mut().for_each(|x| *x = x.scale(1e-9));
            }
        }
        10 => {
            let z = vec![C64::ZERO; n * n];
            if r.below(3) > 0 {
                a[0] = z.clone();
            }
            if r.below(3) > 0 {
                a[d] = z;
            }
        }
        11 => a.iter_mut().for_each(|a| (0..n * n).filter(|i| i % n > i / n).for_each(|i| a[i] = C64::ZERO)),
        12 if d == 2 => {
            // (z - S)(z - T)
            let s: Vec<M> = (0..2).map(|_| random(r, n, real)).collect();
            a[2] = (0..n * n).map(|i| if i % (n + 1) == 0 { C64::ONE } else { C64::ZERO }).collect();
            a[1] = s[0].iter().zip(&s[1]).map(|(a, b)| -(*a + *b)).collect();
            a[0] = times(&s[0], &s[1], n);
        }
        14 => {
            let all = 400.0 * r.unit() - 200.0;
            for a in a.iter_mut() {
                let f = ten((all + 200.0 * r.unit() - 100.0).clamp(-290.0, 290.0));
                a.iter_mut().for_each(|x| *x = x.scale(f));
            }
        }
        _ => {}
    }
    a
}
pub fn reals(a: &[M]) -> Vec<Vec<f64>> {
    a.iter().map(|a| a.iter().map(|z| z.re).collect()).collect()
}
pub fn refs<T>(a: &[Vec<T>]) -> Vec<&[T]> {
    a.iter().map(|a| a.as_slice()).collect()
}
pub fn pairs(a: &[C64]) -> Vec<(f64, f64)> {
    a.iter().map(|z| (z.re, z.im)).collect()
}
pub fn judge(a: &[M], n: usize, r: &Polyeig, real: bool, limit: f64) -> Result<Report, String> {
    let a: Vec<_> = a.iter().map(|a| pairs(a)).collect();
    let c = Claim { alpha: &pairs(&r.alpha), beta: &r.beta, x: &pairs(&r.x), eta: &r.eta, y: &pairs(&r.y), eta_left: &r.eta_left, real };
    verify(&a, n, &c, limit)
}
