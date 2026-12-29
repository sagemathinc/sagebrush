//! P(z) = L diag(p_1, ..., p_n) R, n = 2 or 3, with integer unimodular L, R and quadratic p_j, whose roots are known (the family in which the
//! check review of round 2 found eigenvalues lost without a mark).
#![allow(dead_code)]
use super::common::Rng;
use polyeig::C64;

fn product(n: usize, a: &[f64], b: &[f64]) -> Vec<f64> {
    (0..n * n).map(|i| (0..n).map(|k| a[i % n + k * n] * b[k + i / n * n]).sum()).collect()
}
/// A product of a lower and an upper unit triangle with entries -1, 0, 1, and its inverse.
fn unimodular(r: &mut Rng, n: usize, upper: bool) -> (Vec<f64>, Vec<f64>) {
    let mut m: Vec<f64> = (0..n * n).map(|i| if i % n == i / n { 1.0 } else if (i % n < i / n) == upper { r.below(3) as f64 - 1.0 } else { 0.0 }).collect();
    let mut inv = vec![0.0; n * n];
    (0..n).for_each(|i| inv[i * (n + 1)] = 1.0);
    let mut w = m.clone();
    for c in 0..n {
        for i in (0..n).filter(|i| *i != c) {
            let f = w[i + c * n];
            for j in 0..n {
                let (a, b) = (w[c + j * n], inv[c + j * n]);
                w[i + j * n] -= f * a;
                inv[i + j * n] -= f * b;
            }
        }
    }
    m.iter_mut().for_each(|x| *x += 0.0);
    (m, inv)
}
fn norm(a: &[f64]) -> f64 {
    a.iter().map(|x| x * x).sum::<f64>().sqrt()
}

pub struct Known {
    pub n: usize,
    /// the coefficients by columns
    pub a: Vec<Vec<f64>>,
    /// The roots other than 0 and infinity, their condition numbers, and c = the smallest ||P(w)^-1|| sum |w|^i ||A_i|| at four w with
    /// |w - z| = |z| / 100: if c is beyond 2^52, changes of the A_i by an ulp of their norms can make any of these w an eigenvalue. (Frobenius norms.)
    pub roots: Vec<(C64, f64, f64)>,
}
/// Coefficients of the p_j: k 2^e, |k| <= 3, |e| <= s; none of the p_j is 0.
pub fn known(r: &mut Rng, s: usize) -> Known {
    let n = 2 + r.below(2);
    let ((l, li), (q, qi)) = (unimodular(r, n, false), unimodular(r, n, true));
    let mut p: Vec<[f64; 3]> = Vec::new();
    while p.len() < n {
        let c = [0; 3].map(|_| (r.below(7) as f64 - 3.0) * 2f64.powi(r.below(2 * s + 1) as i32 - s as i32));
        if c != [0.0; 3] {
            p.push(c);
        }
    }
    let diagonal = |k: usize| (0..n * n).map(|i| if i % n == i / n { p[i / n][k] } else { 0.0 }).collect::<Vec<_>>();
    let a: Vec<Vec<f64>> = (0..3).map(|k| product(n, &l, &product(n, &diagonal(k), &q))).collect();
    let mut roots = Vec::new();
    for (j, [a0, a1, a2]) in p.iter().enumerate() {
        let disc = a1 * a1 - 4.0 * a0 * a2;
        let mut z = Vec::new();
        if *a2 == 0.0 {
            z.extend((*a1 != 0.0).then(|| C64::new(-a0 / a1, 0.0)));
        } else if disc >= 0.0 {
            let b = -0.5 * (a1 + if *a1 < 0.0 { -disc.sqrt() } else { disc.sqrt() });
            z.extend([b / a2, if b == 0.0 { 0.0 } else { a0 / b }].map(|x| C64::new(x, 0.0)));
        } else {
            z.extend([1.0, -1.0].map(|s| C64::new(-0.5 * a1 / a2, s * 0.5 * (-disc).sqrt() / a2)));
        }
        let weight = |r: f64| (0..3).map(|k| r.powi(k as i32) * norm(&a[k])).sum::<f64>();
        for z in z.into_iter().filter(|z| *z != C64::ZERO) {
            // the vectors are the columns of R^-1 and the rows of L^-1
            let slope = (C64::new(*a1, 0.0) + z.scale(2.0 * a2)).abs() * z.abs();
            let y: Vec<f64> = (0..n).map(|k| li[j + k * n]).collect();
            let kappa = weight(z.abs()) * norm(&qi[j * n..(j + 1) * n]) * norm(&y) / slope;
            let near = [(1.01, 0.0), (0.99, 0.0), (1.0, 0.01), (1.0, -0.01)].map(|(a, b)| {
                let w = z * C64::new(a, b);
                let f: Vec<C64> = p.iter().map(|p| C64::ONE.div((w.scale(p[2]) + C64::new(p[1], 0.0)) * w + C64::new(p[0], 0.0))).collect();
                let inverse = |i: usize| (0..n).fold(C64::ZERO, |s, k| s + f[k].scale(qi[i % n + k * n] * li[k + i / n * n])).abs().powi(2);
                (0..n * n).map(inverse).sum::<f64>().sqrt() * weight(w.abs())
            });
            roots.push((z, kappa, near.iter().fold(f64::INFINITY, |m, x| m.min(*x))));
        }
    }
    Known { n, a, roots }
}
/// The roots with kappa < 1e9 that have none of `z` within 1e-3 of them.
pub fn lost(k: &Known, z: &[C64]) -> Vec<(C64, f64, f64)> {
    k.roots.iter().filter(|(x, kappa, _)| *kappa < 1e9 && !z.iter().any(|w| (*w - *x).abs() < 1e-3 * x.abs())).copied().collect()
}

/// Roots b/a of the p_j below: (a z - b).
const ROOTS: [(f64, f64); 9] = [(1., 0.), (1., 1.), (1., -1.), (1., 2.), (1., -2.), (1., 3.), (1., -3.), (2., 1.), (3., 1.)];
/// The same with p_j of degree at most d that are +-1 times products of factors a z - b: small integer matrices, n = 2..5, d = 2..4, for which 0 and
/// infinity are often eigenvalues with Jordan chains. The coefficients, and (z, condition number) for the simple roots other than 0.
pub fn rational(r: &mut Rng) -> (usize, Vec<Vec<f64>>, Vec<(f64, f64)>) {
    apart(r, 0)
}
/// The same with each row and each column of P multiplied by a power of 2 from 1 to 2^s: the same roots, entries far apart within the matrices.
pub fn apart(r: &mut Rng, s: usize) -> (usize, Vec<Vec<f64>>, Vec<(f64, f64)>) {
    let (n, d) = (2 + r.below(4), 2 + r.below(3));
    let ((l, li), (q, qi)) = (unimodular(r, n, false), unimodular(r, n, true));
    let mut p = vec![vec![0.0; d + 1]; n];
    let mut roots: Vec<(usize, f64)> = Vec::new();
    for (j, p) in p.iter_mut().enumerate() {
        p[0] = if r.below(2) == 0 { 1.0 } else { -1.0 };
        for _ in 0..r.below(d + 1) {
            let (a, b) = ROOTS[if r.below(3) == 0 { 0 } else { r.below(9) }];
            (0..=d).rev().for_each(|k| p[k] = a * if k > 0 { p[k - 1] } else { 0.0 } - b * p[k]);
            roots.push((j, b / a));
        }
    }
    let a: Vec<Vec<f64>> = (0..=d).map(|k| product(n, &l, &product(n, &(0..n * n).map(|i| if i % n == i / n { p[i / n][k] } else { 0.0 }).collect::<Vec<_>>(), &q))).collect();
    // (s = 0 draws no numbers)
    let f: Vec<f64> = (0..2 * n).map(|_| if s > 0 { 2f64.powi(r.below(s + 1) as i32) } else { 1.0 }).collect();
    let a: Vec<Vec<f64>> = a.iter().map(|a| (0..n * n).map(|i| a[i] * f[i % n] * f[n + i / n]).collect()).collect();
    let simple = roots.iter().filter(|(_, z)| *z != 0.0 && roots.iter().filter(|x| x.1 == *z).count() == 1);
    let known = simple.map(|&(j, z)| {
        let weight: f64 = (0..=d).map(|k| z.abs().powi(k as i32) * norm(&a[k])).sum();
        let slope: f64 = (1..=d).map(|k| k as f64 * z.powi(k as i32 - 1) * p[j][k]).sum();
        let y: Vec<f64> = (0..n).map(|k| li[j + k * n] / f[k]).collect();
        let x: Vec<f64> = (0..n).map(|k| qi[k + j * n] / f[n + k]).collect();
        (z, weight * norm(&x) * norm(&y) / (slope * z).abs())
    });
    let known = known.collect();
    (n, a, known)
}
