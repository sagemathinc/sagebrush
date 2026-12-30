#![allow(dead_code)]
use choose_k::*;

/// A small generator for tests (splitmix64 step).
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    /// Sum of 12 uniforms minus 6: close to normal.
    pub fn bell(&mut self) -> f64 {
        (0..12).map(|_| self.unit()).sum::<f64>() - 6.0
    }
}
pub fn go() -> bool {
    false
}
pub fn uniform(r: &mut Rng, n: usize, p: usize) -> Matrix {
    Matrix::new(n, p, (0..n * p).map(|_| r.unit()).collect()).unwrap()
}
/// `c` blobs of `m` points, centres far apart.
pub fn blobs(r: &mut Rng, c: usize, m: usize, p: usize, gap: f64) -> Matrix {
    let mut x = vec![];
    for b in 0..c {
        for _ in 0..m {
            for j in 0..p {
                let centre = if j == b % p { gap * (1 + b / p) as f64 } else { 0.0 };
                x.push(centre + r.bell());
            }
        }
    }
    Matrix::new(c * m, p, x).unwrap()
}
pub fn km(x: &Matrix, k: usize) -> Result<Vec<u32>, String> {
    let s = maximin_starts(x, k, 0, &go).map_err(|e| e.to_string())?;
    let m = lloyd(x, &s, 1000, &go).map_err(|e| e.to_string())?;
    if m.converged { Ok(m.labels) } else { Err(format!("k-means did not converge for k = {k}")) }
}
pub fn gap_km(x: &Matrix, k: usize, b: usize, scheme: Scheme, seed: u64) -> Result<GapResult, Error> {
    gap_statistic(
        x,
        k,
        b,
        scheme,
        &mut |_, m, k| km(m, k),
        &mut |b, u| {
            let mut r = Rng(seed * 1000 + b as u64);
            u.iter_mut().for_each(|v| *v = r.unit());
            Ok(())
        },
        &go,
    )
}
/// A random orthogonal p x p matrix, row-major, by Gram-Schmidt.
pub fn orthogonal(r: &mut Rng, p: usize) -> Vec<f64> {
    let mut q: Vec<Vec<f64>> = vec![];
    while q.len() < p {
        let mut v: Vec<f64> = (0..p).map(|_| r.bell()).collect();
        for _ in 0..3 {
            for u in &q {
                let d: f64 = u.iter().zip(&v).map(|(a, b)| a * b).sum();
                v.iter_mut().zip(u).for_each(|(a, b)| *a -= d * b);
            }
            let l = v.iter().map(|a| a * a).sum::<f64>().sqrt();
            v.iter_mut().for_each(|a| *a /= l);
        }
        q.push(v);
    }
    q.concat()
}
pub fn times(x: &Matrix, q: &[f64]) -> Matrix {
    let p = x.cols();
    let y = x.data().chunks(p).flat_map(|r| (0..p).map(move |j| (0..p).map(|t| r[t] * q[t * p + j]).sum())).collect();
    Matrix::new(x.rows(), p, y).unwrap()
}
