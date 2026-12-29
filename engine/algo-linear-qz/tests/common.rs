#![allow(dead_code)]
//! Shared by the tests: a generator, matrix families, and the calls of the checker.
use qz::{Eig, EigOpts, Schur, C64};
use qz_check::{Mat, Z};

/// SplitMix64 (Steele, Lea, Flood 2014)
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    /// uniform in [0, 1)
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 * 2f64.powi(-53)
    }
    pub fn normal(&mut self) -> f64 {
        let (u, v) = (1.0 - self.unit(), self.unit());
        (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * v).cos()
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    pub fn int(&mut self, m: i64) -> f64 {
        (self.below((2 * m + 1) as usize) as i64 - m) as f64
    }
}

pub fn tol(n: usize) -> f64 {
    30.0 * n.max(4) as f64 * f64::EPSILON
}

pub fn cz(x: &[C64]) -> Vec<Z> {
    x.iter().map(|z| [z.re, z.im]).collect()
}
pub fn zmat(n: usize, x: &[C64]) -> Mat {
    Mat::complex(n, &cz(x))
}

pub fn check_real(a: &[f64], b: &[f64], r: &Schur<f64>) -> Result<(), String> {
    check_real_to(a, b, r, tol(r.n))
}
pub fn check_real_to(a: &[f64], b: &[f64], r: &Schur<f64>, tol: f64) -> Result<(), String> {
    let n = r.n;
    let m = |x: &[f64]| Mat::real(n, x);
    let s = qz_check::schur(&m(a), &m(b), &m(&r.s), &m(&r.t), &m(&r.q), &m(&r.z), &cz(&r.alpha), &r.beta, true, tol)?;
    claimed(&s, r)
}
pub fn check_complex(a: &[C64], b: &[C64], r: &Schur<C64>) -> Result<(), String> {
    check_complex_to(a, b, r, tol(r.n))
}
pub fn check_complex_to(a: &[C64], b: &[C64], r: &Schur<C64>, tol: f64) -> Result<(), String> {
    let n = r.n;
    let m = |x: &[C64]| zmat(n, x);
    let s = qz_check::schur(&m(a), &m(b), &m(&r.s), &m(&r.t), &m(&r.q), &m(&r.z), &cz(&r.alpha), &r.beta, false, tol)?;
    claimed(&s, r)
}
/// the residuals that src/ reports, against the checker's
fn claimed<F>(s: &qz_check::Measured, r: &Schur<F>) -> Result<(), String> {
    let n = r.n as f64;
    for (x, y) in [(s.a, r.backward.a), (s.b, r.backward.b), (s.q, r.backward.q), (s.z, r.backward.z)] {
        if !((x - y).abs() <= 4.0 * (n + 2.0) * f64::EPSILON) {
            return Err(format!("reported residual {y:e}, measured {x:e}"));
        }
    }
    Ok(())
}
pub fn check_eig(a: &Mat, b: &Mat, e: &Eig, o: EigOpts) -> Result<(), String> {
    let n = e.n;
    let al = cz(&e.alpha);
    qz_check::quotients(&al, &e.beta, &cz(&e.w))?;
    let max = o.normalize == qz::Normalize::Max;
    if o.right {
        qz_check::vectors(a, b, &al, &e.beta, &zmat(n, &e.vr), false, max, tol(n))?;
    }
    if o.left {
        qz_check::vectors(a, b, &al, &e.beta, &zmat(n, &e.vl), true, max, tol(n))?;
    }
    Ok(())
}

pub fn mul(n: usize, a: &[f64], b: &[f64]) -> Vec<f64> {
    let mut c = vec![0.0; n * n];
    for j in 0..n {
        for k in 0..n {
            for i in 0..n {
                c[i + j * n] += a[i + k * n] * b[k + j * n];
            }
        }
    }
    c
}

pub const FAMILIES: usize = 24;
/// Pencils of many kinds; the last ones are singular or close to it.
pub fn family(k: usize, n: usize, r: &mut Rng) -> (Vec<f64>, Vec<f64>) {
    let nn = n * n;
    let mut a: Vec<f64> = (0..nn).map(|_| r.normal()).collect();
    let mut b: Vec<f64> = (0..nn).map(|_| r.normal()).collect();
    let grade = |m: &mut [f64], rows: f64, cols: f64| {
        for j in 0..n {
            for i in 0..n {
                m[i + j * n] *= (-(i as f64) * rows - (j as f64) * cols).exp();
            }
        }
    };
    match k {
        0 => {}
        1 => {
            // B = I
            b = (0..nn).map(|i| f64::from(u8::from(i % (n + 1) == 0))).collect();
        }
        2 => {
            // small integers
            a = (0..nn).map(|_| r.int(3)).collect();
            b = (0..nn).map(|_| r.int(3)).collect();
        }
        3 => {
            // B of half rank: infinite eigenvalues
            let h = n / 2;
            for j in h..n {
                for i in 0..n {
                    b[i + j * n] = if h > 0 { b[i + (j % h) * n] } else { 0.0 };
                }
            }
        }
        4 => {
            // sparse
            for x in a.iter_mut().chain(b.iter_mut()) {
                if r.unit() < 0.6 {
                    *x = 0.0;
                }
            }
        }
        5 => {
            // triangular in a hidden order
            for j in 0..n {
                for i in j + 1..n {
                    a[i + j * n] = 0.0;
                    b[i + j * n] = 0.0;
                }
            }
            for _ in 0..n {
                let (i, j) = (r.below(n), r.below(n));
                for m in [&mut a, &mut b] {
                    (0..n).for_each(|c| m.swap(i + c * n, j + c * n));
                }
                let (i, j) = (r.below(n), r.below(n));
                for m in [&mut a, &mut b] {
                    (0..n).for_each(|c| m.swap(c + i * n, c + j * n));
                }
            }
        }
        6 => {
            grade(&mut a, 3.0, 0.0);
            grade(&mut b, 3.0, 0.0);
        }
        7 => {
            grade(&mut a, 0.0, 3.0);
            grade(&mut b, 0.0, 3.0);
        }
        8 => {
            grade(&mut a, 2.0, 2.0);
            grade(&mut b, -1.0, 1.0);
        }
        9 => {
            // entries of very different size
            for x in a.iter_mut().chain(b.iter_mut()) {
                *x *= 10f64.powf(r.unit() * 40.0 - 20.0);
            }
        }
        10 => {
            // cyclic shift, B = I: unit roots
            a = vec![0.0; nn];
            b = vec![0.0; nn];
            for i in 0..n {
                a[(i + 1) % n + i * n] = 1.0;
                b[i + i * n] = 1.0;
            }
        }
        11 => {
            // Jordan blocks, transformed: a defective pencil
            let (p, q) = (a.clone(), b.clone());
            let mut j = vec![0.0; nn];
            for i in 0..n {
                j[i + i * n] = 1.0 + (i / 3) as f64;
                if i + 1 < n && i % 3 != 2 {
                    j[i + (i + 1) * n] = 1.0;
                }
            }
            a = mul(n, &mul(n, &p, &j), &q);
            b = mul(n, &p, &q);
        }
        12 => {
            // nilpotent part at infinity
            let (p, q) = (a.clone(), b.clone());
            let (mut j, mut e) = (vec![0.0; nn], vec![0.0; nn]);
            for i in 0..n {
                j[i + i * n] = 1.0 + i as f64;
                if i < n / 2 {
                    e[i + i * n] = 1.0;
                } else if i + 1 < n {
                    e[i + (i + 1) * n] = 1.0;
                }
            }
            a = mul(n, &mul(n, &p, &j), &q);
            b = mul(n, &mul(n, &p, &e), &q);
        }
        13 => {
            // symmetric, positive definite
            for j in 0..n {
                for i in 0..j {
                    a[i + j * n] = a[j + i * n];
                }
            }
            let t: Vec<f64> = (0..nn).map(|k| b[k / n + (k % n) * n]).collect();
            b = mul(n, &t, &b);
        }
        14 => {
            // skew A: imaginary eigenvalues
            for j in 0..n {
                for i in 0..=j {
                    a[i + j * n] = if i == j { 0.0 } else { -a[j + i * n] };
                }
            }
            let t: Vec<f64> = (0..nn).map(|k| b[k / n + (k % n) * n]).collect();
            b = mul(n, &t, &b);
        }
        15 => {
            // companion pencil with random coefficients
            let c: Vec<f64> = (0..n).map(|_| r.normal()).collect();
            a = vec![0.0; nn];
            b = vec![0.0; nn];
            for i in 0..n {
                a[i * n] = c[i];
                if i + 1 < n {
                    a[i + 1 + i * n] = 1.0;
                }
                b[i + i * n] = if i == 0 { r.normal() } else { 1.0 };
            }
        }
        16 => a = b.iter().map(|x| 3.0 * x).collect(),
        17 => a = vec![0.0; nn],
        18 => b = vec![0.0; nn],
        19 => {
            // B nearly singular
            if n > 1 {
                for i in 0..n {
                    b[i + (n - 1) * n] = b[i] * (1.0 + 1e-13 * r.normal());
                }
            }
        }
        20 => {
            // the same zero column in both: singular
            for i in 0..n {
                a[i] = 0.0;
                b[i] = 0.0;
            }
            let q: Vec<f64> = (0..nn).map(|_| r.normal()).collect();
            a = mul(n, &a, &q);
            b = mul(n, &b, &q);
        }
        21 => {
            // singular by Kronecker blocks (an L_k and an L_k^T), transformed
            let (p, q) = (a.clone(), b.clone());
            (a, b) = (vec![0.0; nn], vec![0.0; nn]);
            let k = n / 2;
            for i in 0..n {
                // rows 0..k: k x (k+1) block; the rest (n-k) x (n-k-1)
                if i < k {
                    a[i + i * n] = 1.0;
                    b[i + (i + 1) * n] = 1.0;
                } else {
                    if i + 1 < n {
                        a[i + (i + 1) * n] = 1.0;
                    }
                    if i > k {
                        b[i + i * n] = 1.0;
                    }
                }
            }
            a = mul(n, &mul(n, &p, &a), &q);
            b = mul(n, &mul(n, &p, &b), &q);
        }
        22 => {
            // rank one each
            let (p, q) = (a.clone(), b.clone());
            for j in 0..n {
                for i in 0..n {
                    a[i + j * n] = p[i] * p[j * n + 1 % n];
                    b[i + j * n] = q[i] * q[j * n + 1 % n];
                }
            }
        }
        _ => {
            // graded singular values: norms 1, 1e-3, ...
            grade(&mut a, 0.0, 7.0);
            let q: Vec<f64> = (0..nn).map(|_| r.normal()).collect();
            a = mul(n, &a, &q);
        }
    }
    (a, b)
}

pub fn complexify(n: usize, a: &[f64], r: &mut Rng) -> Vec<C64> {
    // each entry times a random unit number, zeros stay
    let _ = n;
    a.iter()
        .map(|&x| {
            let t = r.unit() * 6.3;
            C64::new(x * t.cos(), x * t.sin())
        })
        .collect()
}
