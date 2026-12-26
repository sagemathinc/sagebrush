//! Real arguments: binomials, permutations and multifactorials through Beta and Gamma, with sines of
//! exactly reduced arguments where an argument is below 1/2.

use crate::elem::{beta, exp, ln, log_gamma, rising, sin_pi};
use crate::tables::PI;
use crate::x::X;
use std::ops::{Add, Sub};

/// A real number as i + f: i an integer, |f| <= 1/2. Near an integer f keeps its relative accuracy.
#[derive(Clone, Copy)]
pub struct Q {
    i: X,
    odd: bool,
    f: X,
}
impl Q {
    pub fn new(x: f64) -> Q {
        let i = x.round();
        // (exact: a double and the integer next to it)
        Q { i: X::from_f64(i), odd: i % 2.0 != 0.0, f: X::from_f64(x - i) }
    }
    fn value(self) -> X {
        self.i.add(self.f)
    }
    /// 0, -1, -2, ...
    fn is_pole(self) -> bool {
        self.f.is_zero() && (self.i.neg || self.i.is_zero())
    }
    fn neg(self) -> Q {
        Q { i: self.i.neg(), odd: self.odd, f: self.f.neg() }
    }
    fn sin_pi(self) -> X {
        let s = sin_pi(self.f);
        if self.odd { s.neg() } else { s }
    }
    /// Whether it is below 1/2.
    fn small(self) -> bool {
        let v = self.value();
        v.is_zero() || v.neg || v.top() < -1
    }
}
impl Add for Q {
    type Output = Q;
    fn add(self, o: Q) -> Q {
        let (mut i, mut odd, mut f) = (self.i.add(o.i), self.odd != o.odd, self.f.add(o.f));
        if f.above_half() {
            let one = X { neg: f.neg, ..X::ONE };
            (i, odd, f) = (i.add(one), !odd, f.sub(one));
        }
        Q { i, odd, f }
    }
}
impl Sub for Q {
    type Output = Q;
    fn sub(self, o: Q) -> Q {
        self + o.neg()
    }
}

/// Gamma(a)/(Gamma(b) Gamma(c)) where a = b + c - 1; None at a pole of Gamma(a).
fn gammas(a: Q, b: Q, c: Q) -> Option<X> {
    if a.is_pole() {
        return None;
    }
    if b.is_pole() || c.is_pole() {
        return Some(X::ZERO);
    }
    let (b, c) = if c.small() && !b.small() { (c, b) } else { (b, c) };
    let (va, vb, vc) = (a.value(), b.value(), c.value());
    let less = |q: Q| (Q::new(1.0) - q).value();
    Some(if !b.small() {
        // (a > 0: b, c >= 1/2 and a is not 0)
        va.mul(beta(vb, vc)).recip()
    } else if !c.small() {
        if va.neg {
            b.sin_pi().div(a.sin_pi()).div(less(b).mul(beta(less(a), vc)))
        } else {
            // Beta(a, 1-b) = Beta(a+1, 1-b) (a+1-b)/a, and a+1-b = c
            b.sin_pi().div(PI).mul(beta(va.add(X::ONE), less(b))).mul(vc).div(va)
        }
    } else {
        b.sin_pi().mul(c.sin_pi()).div(PI.mul(a.sin_pi())).mul(beta(less(b), less(c)))
    })
}

const ONE: f64 = 1.0;
/// Products with at most this many factors are taken where one argument is an integer.
const FEW: f64 = 40.0;

/// Gamma(n+1)/(Gamma(k+1) Gamma(n-k+1)) for finite n, k; NaN for n = -1, -2, ...
pub fn binom(n: f64, k: f64) -> f64 {
    if n < 0.0 && n.fract() == 0.0 {
        return f64::NAN;
    }
    if k.fract() == 0.0 && k <= FEW {
        return if k < 0.0 { 0.0 } else { falling_over_factorial(n, k as u64).to_f64() };
    }
    let (n, k, one) = (Q::new(n), Q::new(k), Q::new(ONE));
    gammas(n + one, k + one, n - k + one).map_or(f64::NAN, X::to_f64)
}
/// n(n-1)...(n-k+1)/k!, a product of k <= 40 factors, each with one rounding.
pub fn falling_over_factorial(n: f64, k: u64) -> X {
    let n = X::from_f64(n);
    let (mut p, mut q) = (X::ONE, X::ONE);
    for i in 0..k {
        p = p.mul(n.sub(X::from_u64(i)));
        q = q.mul(X::from_u64(i + 1));
    }
    p.div(q)
}
/// Gamma(n+k)/(Gamma(k+1) Gamma(n)), that is binom(n+k-1, k) with n+k-1 not rounded.
pub fn binom_repetition(n: f64, k: f64) -> f64 {
    let (n, k) = (Q::new(n), Q::new(k));
    gammas(n + k, k + Q::new(ONE), n).map_or(f64::NAN, X::to_f64)
}
/// Gamma(n+1)/Gamma(n-k+1) for finite 0 <= k <= n.
pub fn perm(n: f64, k: f64) -> f64 {
    let c = Q::new(n) - Q::new(k) + Q::new(ONE);
    rising(c.value(), X::from_f64(k)).to_f64()
}
/// k^((n-1)/k) Gamma(n/k + 1)/Gamma(1/k + 1) for finite n and k > 0; NaN at the poles.
pub fn multifactorial(n: f64, k: f64) -> f64 {
    // n/k = j + r/k with r exact
    let r = n % k;
    if n < 0.0 && r == 0.0 {
        return f64::NAN;
    }
    let (xn, xk) = (X::from_f64(n), X::from_f64(k));
    let x = xn.div(xk);
    let power = xn.sub(X::ONE).div(xk).mul(ln(xk));
    let (e1, p1) = log_gamma(xk.recip().add(X::ONE));
    let e = power.sub(e1);
    if !x.neg || !x.above_half() {
        let (e2, p2) = log_gamma(x.add(X::ONE));
        return exp(e.add(e2)).mul(p1).div(p2).to_f64();
    }
    // x < -1/2: Gamma(x+1) = pi/(sin(pi(x+1)) Gamma(-x)), and sin(pi(x+1)) = -(-1)^j sin(pi r/k)
    // (from 2^1023 on 2k is not a double, but there |n/k| < 2)
    let odd = if k < 2f64.powi(1023) { (n % (2.0 * k)).abs() >= k } else { n.abs() >= k };
    let f = X::from_f64(r).div(xk);
    // (r is not above 0; |f| > 1/2: sin(pi f) = -sin(pi (f + 1)) with r + k exact)
    let s = if f.above_half() { sin_pi(X::from_f64(r).add(xk).div(xk)).neg() } else { sin_pi(f) };
    let s = if odd { s } else { s.neg() };
    let (e2, p2) = log_gamma(x.neg());
    exp(e.sub(e2)).mul(PI).mul(p1).mul(p2).div(s).to_f64()
}
