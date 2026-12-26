//! An independent certificate for quadrature rules, in 256-bit arithmetic on the engine's integers. It shares no code with src/.
//! Two tests, for a rule given as numbers:
//! * [`moments`]: the sums of w (x - c)^k against the moments of the measure, for all k up to the degree of exactness;
//! * [`certify`]: from the recurrence coefficients alone: node i has exactly i zeros of q_N below it and i + 1 a hair further on, and
//!   weight i is 1 / sum of the squared orthonormal polynomials at the zero. This finds errors in tiny weights that no moment shows.
//!
//! For a fixed set of N distinct zeros, `certify` proves the rule: sum_j p_j(x_i)^2 = 1 / w_i for the N zeros of p_N is the
//! Gauss rule's weight formula (Golub and Welsch 1969, (2.3)).

use sagebrush_bigint::{BigInt, Sign};
use std::cmp::Ordering;
use std::ops::{Add, Div, Mul, Neg, Sub};

const P: i64 = 256;

/// m 2^e, m cut to P bits after every operation (relative error below 2^-255)
#[derive(Clone, Debug)]
pub struct Big {
    m: BigInt,
    e: i64,
}

impl Big {
    fn cut(m: BigInt, e: i64) -> Big {
        let over = m.bits() as i64 - P;
        if over > 0 {
            Big { m: m >> over as usize, e: e + over }
        } else {
            Big { m, e }
        }
    }
    pub fn new(x: f64) -> Big {
        assert!(x.is_finite());
        let b = x.to_bits();
        let (ex, f) = ((b >> 52 & 0x7ff) as i64, (b & ((1 << 52) - 1)) as i64);
        let (m, e) = if ex == 0 { (f, -1074) } else { (f | 1 << 52, ex - 1075) };
        Big { m: BigInt::from(if x < 0.0 { -m } else { m }), e }
    }
    pub fn int(x: usize) -> Big {
        Big { m: BigInt::from(x as i64), e: 0 }
    }
    pub fn sign(&self) -> i32 {
        match self.m.sign() {
            Sign::Minus => -1,
            Sign::NoSign => 0,
            Sign::Plus => 1,
        }
    }
    pub fn abs(&self) -> Big {
        if self.sign() < 0 { -self } else { self.clone() }
    }
    /// (f, k): about f 2^k with 1/2 <= |f| <= 1
    pub fn parts(&self) -> (f64, i64) {
        let n = self.m.bits() as i64;
        if n == 0 {
            return (0.0, 0);
        }
        let top: BigInt = if n > 62 { self.m.clone() >> (n - 62) as usize } else { self.m.clone() << (62 - n) as usize };
        let (s, d) = top.to_u64_digits();
        let f = d[0] as f64 / 2f64.powi(62);
        (if s == Sign::Minus { -f } else { f }, self.e + n)
    }
    pub fn to_f64(&self) -> f64 {
        let (f, k) = self.parts();
        if k < -1100 { 0.0 } else if k > 1100 { f * f64::INFINITY } else { f * 2f64.powi((k / 2) as i32) * 2f64.powi((k - k / 2) as i32) }
    }
    fn ln(&self) -> f64 {
        let (f, k) = self.parts();
        f.ln() + k as f64 * std::f64::consts::LN_2
    }
}

impl Add for &Big {
    type Output = Big;
    fn add(self, y: &Big) -> Big {
        let (hi, lo) = if self.e >= y.e { (self, y) } else { (y, self) };
        if hi.sign() == 0 {
            return lo.clone();
        }
        let d = hi.e - lo.e;
        if d > 4 * P && lo.m.bits() as i64 <= P {
            return hi.clone(); // lo is below hi's last bit by more than P places
        }
        Big::cut((hi.m.clone() << d as usize) + &lo.m, lo.e)
    }
}
impl Neg for &Big {
    type Output = Big;
    fn neg(self) -> Big {
        Big { m: -&self.m, e: self.e }
    }
}
impl Sub for &Big {
    type Output = Big;
    fn sub(self, y: &Big) -> Big {
        self + &-y
    }
}
impl Mul for &Big {
    type Output = Big;
    fn mul(self, y: &Big) -> Big {
        Big::cut(&self.m * &y.m, self.e + y.e)
    }
}
impl Div for &Big {
    type Output = Big;
    fn div(self, y: &Big) -> Big {
        assert!(y.sign() != 0);
        Big::cut((self.m.clone() << (2 * P) as usize) / &y.m, self.e - y.e - 2 * P)
    }
}
impl PartialEq for Big {
    fn eq(&self, y: &Big) -> bool {
        (self - y).sign() == 0
    }
}
impl PartialOrd for Big {
    fn partial_cmp(&self, y: &Big) -> Option<Ordering> {
        Some((self - y).sign().cmp(&0))
    }
}

/// A measure of total mass 1 by the moments of the distance from the point c: E |x - c|^k, all positive.
/// Laguerre: x; Hermite: x^2; Jacobi: 1 + x or 1 - x.
pub enum Moments {
    /// E y^(k+1) / E y^k = u + k
    Gamma(Big),
    /// E y^(k+1) / E y^k = 2 (u + k) / (v + k)
    Beta(Big, Big),
}

impl Moments {
    /// x^s e^-x, y = x
    pub fn laguerre(s: f64) -> Moments {
        Moments::Gamma(&Big::new(s) + &Big::int(1))
    }
    /// |x|^(2s) e^(-x^2), y = x^2
    pub fn hermite(s: f64) -> Moments {
        Moments::Gamma(&Big::new(s) + &Big::new(0.5))
    }
    /// (1-x)^s (1+x)^t, y = 1 + x
    pub fn jacobi(s: f64, t: f64) -> Moments {
        let t = &Big::new(t) + &Big::int(1);
        Moments::Beta(t.clone(), &(&Big::new(s) + &Big::int(1)) + &t)
    }
    fn ratio(&self, k: usize) -> Big {
        let k = Big::int(k);
        match self {
            Moments::Gamma(u) => u + &k,
            Moments::Beta(u, v) => &(&Big::int(2) * &(u + &k)) / &(v + &k),
        }
    }
}

/// Largest relative error of sum w_i y_i^k against the moments for k = 0..=degree; the y_i >= 0 are given, the weights for mass 1.
pub fn moments(y: &[Big], w: &[f64], m: &Moments, degree: usize) -> f64 {
    let mut p: Vec<Big> = w.iter().map(|&x| Big::new(x)).collect();
    let mut e = Big::int(1);
    let mut worst = 0.0f64;
    for k in 0..=degree {
        let s = p.iter().fold(Big::int(0), |s, x| &s + x);
        worst = worst.max((&(&s - &e) / &e).to_f64().abs());
        for (x, y) in p.iter_mut().zip(y) {
            *x = &*x * y;
        }
        e = &e * &m.ratio(k);
    }
    worst
}

/// What the certificate is about: a rule, with total mass 1. `tails` may be empty: then the nodes are the numbers in `nodes`.
#[derive(Clone, Debug)]
pub struct Claim {
    pub nodes: Vec<f64>,
    pub tails: Vec<f64>,
    pub weights: Vec<f64>,
    pub log_weights: Vec<f64>,
}

/// The matrix of a rule: a_j, b_j (b_0 unused) and the prescribed ends; the changed entries from the definition,
/// c q_{N-1}(c) = A q_{N-1}(c) + B q_{N-2}(c), with the polynomials themselves.
pub fn matrix(a: &[Big], b: &[Big], ends: &[f64]) -> (Vec<Big>, Vec<Big>) {
    let (mut a, mut b) = (a.to_vec(), b.to_vec());
    let n = a.len();
    let q = |c: &Big| {
        let (mut p, mut o) = (Big::int(1), Big::int(0));
        for j in 0..n - 1 {
            let t = &(&(c - &a[j]) * &p) - &(&b[j] * &o);
            o = std::mem::replace(&mut p, t);
        }
        (p, o) // q_{N-1}, q_{N-2}
    };
    match ends {
        [] => {}
        [c] => {
            let c = Big::new(*c);
            let (p, o) = q(&c);
            let v = &c - &(&(&b[n - 1] * &o) / &p);
            a[n - 1] = if n == 1 { c } else { v };
        }
        [c, d] => {
            let (c, d) = (Big::new(*c), Big::new(*d));
            let ((p, o), (r, s)) = (q(&c), q(&d));
            let det = &(&p * &s) - &(&r * &o);
            let (cp, dr) = (&c * &p, &d * &r);
            let x = &(&(&cp * &s) - &(&dr * &o)) / &det;
            let y = &(&(&p * &dr) - &(&r * &cp)) / &det;
            a[n - 1] = x;
            b[n - 1] = y;
        }
        _ => panic!("at most two ends"),
    }
    (a, b)
}

/// (number of eigenvalues below x, sum of the squared orthonormal polynomials of degree < N at x)
fn walk(a: &[Big], b: &[Big], x: &Big) -> (usize, Big) {
    let n = a.len();
    let (mut p, mut o, mut h, mut s) = (Big::int(1), Big::int(0), Big::int(1), Big::int(1));
    let mut below = 0;
    for j in 0..n {
        let t = &(&(x - &a[j]) * &p) - &(&b[j] * &o);
        o = std::mem::replace(&mut p, t);
        // Sturm: the zeros below x are the places where the sign stays; a zero value counts like the sign opposite to the one before
        below += usize::from(p.sign() * o.sign() > 0 || (o.sign() == 0));
        if j + 1 < n {
            h = &h * &b[j + 1];
            s = &s + &(&(&p * &p) / &h);
        }
    }
    (below, s)
}

/// q_N(x) / q_N'(x)
fn newton(a: &[Big], b: &[Big], x: &Big) -> Big {
    let (mut p, mut o) = (Big::int(1), Big::int(0));
    let (mut d, mut e) = (Big::int(0), Big::int(0));
    for j in 0..a.len() {
        let y = x - &a[j];
        let t = &(&p + &(&y * &d)) - &(&b[j] * &e);
        e = std::mem::replace(&mut d, t);
        let t = &(&y * &p) - &(&b[j] * &o);
        o = std::mem::replace(&mut p, t);
    }
    if d.sign() == 0 { Big::int(0) } else { &p / &d }
}

/// Relative errors allowed: `node` for the nodes (of the size of the matrix: `size`, of the node itself: `rel`), `weight` for the weights.
#[derive(Clone, Copy, Debug)]
pub struct Tolerance {
    pub size: f64,
    pub rel: f64,
    pub weight: f64,
}

/// Is `r` the rule of this matrix? Only the nodes in `which` are looked at (all: 0..N).
pub fn certify(a: &[Big], b: &[Big], ends: &[f64], r: &Claim, which: impl Iterator<Item = usize>, tol: Tolerance) -> Result<(), String> {
    let n = a.len();
    if b.len() != n || r.nodes.len() != n || r.weights.len() != n || r.log_weights.len() != n || !(r.tails.is_empty() || r.tails.len() == n) {
        return Err("lengths".into());
    }
    let numbers = r.nodes.iter().chain(&r.tails).chain(&r.log_weights);
    if numbers.clone().any(|x| !x.is_finite()) || r.weights.iter().any(|w| w.is_nan() || *w < 0.0) {
        return Err("not finite, or negative".into());
    }
    if let Some(i) = (1..n).find(|&i| r.nodes[i - 1] >= r.nodes[i]) {
        return Err(format!("nodes {} and {i} not ascending", i - 1));
    }
    if ends.first().is_some_and(|c| !(r.nodes[0] == *c || ends.len() == 1 && r.nodes[n - 1] == *c)) || ends.len() == 2 && r.nodes[n - 1] != ends[1] {
        return Err("a prescribed end isn't there".into());
    }
    let (a, b) = matrix(a, b, ends);
    let size = a.iter().map(|x| x.to_f64().abs()).chain(b.iter().skip(1).map(|x| x.to_f64().sqrt())).fold(0.0, f64::max);
    for i in which {
        let x = &Big::new(r.nodes[i]) + &Big::new(r.tails.get(i).copied().unwrap_or(0.0));
        let h = Big::new((size * tol.size + r.nodes[i].abs() * tol.rel).max(1e-300));
        let ((lo, _), (hi, _)) = (walk(&a, &b, &(&x - &h)), walk(&a, &b, &(&x + &h)));
        if lo != i || hi != i + 1 {
            return Err(format!("node {i}: {lo} zeros below it, {hi} up to it"));
        }
        // the weight belongs to the zero itself, not to the number that stands for it
        let mut z = x.clone();
        for _ in 0..3 {
            z = &z - &newton(&a, &b, &z);
        }
        if (&z - &x).abs() > h {
            return Err(format!("node {i}: the zero isn't within the tolerance"));
        }
        let s = walk(&a, &b, &z).1;
        let (w, lw) = (r.weights[i], r.log_weights[i]);
        let l = -s.ln();
        if (lw - l).abs() > tol.weight * l.abs().max(1.0) + 1e-15 * l.abs() {
            return Err(format!("log weight {i}: {lw} for {l}"));
        }
        if (f64::MIN_POSITIVE..f64::INFINITY).contains(&w) {
            let e = (&(&Big::new(w) * &s) - &Big::int(1)).to_f64();
            if e.abs() > tol.weight {
                return Err(format!("weight {i}: relative error {e:e}"));
            }
        } else if l.abs() < 708.0 {
            return Err(format!("weight {i} is {w}, its logarithm {l}"));
        }
    }
    Ok(())
}

/// a_j, b_j of the named weights in the textbook form (DLMF 18.9.2 with 18.9.1 made monic; Table 18.9.1; 18.22.8)
pub fn jacobi(s: f64, t: f64, n: usize) -> (Vec<Big>, Vec<Big>) {
    let (s, t, one) = (Big::new(s), Big::new(t), Big::int(1));
    let q = &s + &t;
    let two = Big::int(2);
    let d = |j: usize| &q + &Big::int(2 * j); // 2j + s + t
    let a = (0..n).map(|j| if j == 0 { &(&t - &s) / &(&q + &two) } else { &(&(&t * &t) - &(&s * &s)) / &(&d(j) * &(&d(j) + &two)) });
    let b = (0..n).map(|j| {
        let x = Big::int(j);
        match j {
            0 => Big::int(0),
            1 => &(&Big::int(4) * &(&(&s + &one) * &(&t + &one))) / &(&(&d(1) * &d(1)) * &(&d(1) + &one)),
            _ => &(&(&Big::int(4) * &x) * &(&(&(&x + &s) * &(&x + &t)) * &(&x + &q))) / &(&(&d(j) * &d(j)) * &(&(&d(j) + &one) * &(&d(j) - &one))),
        }
    });
    (a.collect(), b.collect())
}
pub fn laguerre(s: f64, n: usize) -> (Vec<Big>, Vec<Big>) {
    let s = Big::new(s);
    ((0..n).map(|j| &Big::int(2 * j + 1) + &s).collect(), (0..n).map(|j| &Big::int(j) * &(&Big::int(j) + &s)).collect())
}
pub fn hermite(s: f64, n: usize) -> (Vec<Big>, Vec<Big>) {
    let h = Big::new(0.5);
    let b = (0..n).map(|j| &(&Big::int(j) * &h) + &(if j % 2 == 1 { Big::new(s) } else { Big::int(0) }));
    (vec![Big::int(0); n], b.collect())
}
/// given coefficients as they are
pub fn given(a: &[f64], b: &[f64]) -> (Vec<Big>, Vec<Big>) {
    (a.iter().map(|&x| Big::new(x)).collect(), b.iter().enumerate().map(|(i, &x)| if i == 0 { Big::int(0) } else { Big::new(x) }).collect())
}
