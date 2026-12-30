//! Y_a(x) beyond the largest double at large orders, by Debye's expansion DLMF 10.19.3, with an exponent of its own.
use crate::scaled::{T, U};

/// A number as an unrounded sum of two doubles
#[derive(Clone, Copy)]
struct D2(f64, f64);
fn sum(a: f64, b: f64) -> D2 {
    let s = a + b;
    let v = s - a;
    D2(s, (a - (s - v)) + (b - v))
}
fn product(a: f64, b: f64) -> D2 {
    let p = a * b;
    D2(p, a.mul_add(b, -p))
}
impl D2 {
    fn add(self, o: D2) -> D2 {
        let s = sum(self.0, o.0);
        sum(s.0, s.1 + (self.1 + o.1))
    }
    fn mul(self, o: D2) -> D2 {
        let p = product(self.0, o.0);
        sum(p.0, p.1 + (self.0 * o.1 + self.1 * o.0))
    }
    fn div(self, b: f64) -> D2 {
        let q = self.0 / b;
        sum(q, ((-q).mul_add(b, self.0) + self.1) / b)
    }
    fn sqrt(self) -> D2 {
        let r = self.0.sqrt();
        sum(r, ((-r).mul_add(r, self.0) + self.1) / (2.0 * r))
    }
}

/// ln 2 - (the double next to it)
const LN2_LOW: f64 = 2.3190468138462996e-17;
/// Larger exponents are not computed: SPEC.md, Orders nu + s
const LARGEST: f64 = 8192.0;

/// Y_a(x) for a > 2^15 and 0 < x < a where Y is beyond the largest double; None if the exponent is above LARGEST.
/// With t = sqrt(a^2 - x^2) = a tanh(alpha), w = (t/a)^2:
/// Y = -sqrt(2/(pi t)) e^L sum (-1)^k U_k(a/t)/a^k, L = a (alpha - tanh alpha) = t w (1/3 + w/5 + w^2/7 + ..)
pub fn y(a: f64, x: f64) -> Option<T> {
    let tt = sum(a, -x).mul(sum(a, x));
    let (t, w) = (tt.sqrt(), tt.div(a).div(a));
    // (the first two terms are less than L)
    if t.0 * w.0 * (1.0 / 3.0 + w.0 / 5.0) > LARGEST {
        return None;
    }
    // w < 0.7 here: w^n < 2^-70
    let n = (-49.0 / w.0.ln()) as i32 + 1;
    let mut s = D2(0.0, 0.0);
    for k in (0..=n).rev() {
        s = s.mul(w).add(D2(1.0, 0.0).div((2 * k + 3) as f64));
    }
    let l = t.mul(w).mul(s);
    if !(l.0 <= LARGEST) {
        return None;
    }
    let e = (l.0 / std::f64::consts::LN_2).round();
    let r = l.add(product(-e, std::f64::consts::LN_2)).add(D2(-e * LN2_LOW, 0.0));
    let (sum, last) = correction(1.0 / t.0, 1.0 / w.0);
    // (the low part of r is below 2^-54)
    let m = -r.0.exp() * (std::f64::consts::FRAC_2_PI / t.0).sqrt() * sum;
    let mut v = T::new(m, m.abs() * (8.0 * U + last.abs()));
    v.e += e as i64;
    Some(v)
}

/// sum over k <= 6 of (-1)^k U_k(p)/a^k and its last term, for q = p/a and p^2. U_k(p) = p^k (c_0 + c_1 p^2 + .. + c_k p^2k), the
/// coefficients by DLMF 10.41.9: U_(k+1) = p^2 (1 - p^2) U_k'/2 + (1/8) int_0^p (1 - 5 v^2) U_k(v) dv
fn correction(q: f64, pp: f64) -> (f64, f64) {
    let mut c = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
    let (mut s, mut last, mut f) = (1.0, 1.0, 1.0);
    for k in 0..6 {
        let mut d = [0.0; 7];
        for i in 0..=k {
            let j = (k + 2 * i) as f64;
            d[i] += c[i] * (j / 2.0 + 0.125 / (j + 1.0));
            d[i + 1] -= c[i] * (j / 2.0 + 0.625 / (j + 3.0));
        }
        c = d;
        f *= -q;
        last = f * c.iter().rev().fold(0.0, |s, c| s * pp + c);
        s += last;
    }
    (s, last)
}
