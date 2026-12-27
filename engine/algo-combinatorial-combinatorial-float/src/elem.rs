//! exp, log, sin(pi x), Stirling's series and Beta(u, v) in 128 bits.

use crate::tables::*;
use crate::x::X;

fn horner(c: &[X], t: X) -> X {
    c.iter().rev().fold(X::ZERO, |s, &a| s.mul(t).add(a))
}
/// 2 atanh(s) for |s| <= 2^-8: DLMF 4.38.5's series; the first term left out is below 2^-160 of it.
fn two_atanh(s: X) -> X {
    s.scale(1).mul(horner(&ODD, s.mul(s)))
}
/// log x, x > 0. x = 2^e c with c in [1, 2), C = 1 + i/64 next to c, and log(c/C) = 2 atanh((c-C)/(c+C)).
pub fn ln(x: X) -> X {
    let c = X { neg: false, m: x.m, e: -127 };
    let i = ((x.m >> 120) - 127) / 2; // 0..=64
    let near = X::from_u64(64 + i as u64).scale(-6);
    let s = c.sub(near).div(c.add(near));
    let e = X { neg: x.top() < 0, ..X::from_u64(x.top().unsigned_abs()) };
    // (for x just below 1 the first two terms cancel exactly)
    e.mul(LN2).add(LN_TAB[i as usize]).add(two_atanh(s))
}
/// log(1 + t) for 0 <= t <= 1, relatively accurate.
pub fn ln1p(t: X) -> X {
    if t.is_zero() {
        return t;
    }
    if t.top() < -7 {
        return two_atanh(t.div(t.add(X::from_u64(2))));
    }
    ln(t.add(X::ONE))
}
/// e^x: x = n log(2)/64 + r, then Taylor's series. Past |x| = 2^21, far outside the doubles, a power of
/// two that is as far outside.
pub fn exp(x: X) -> X {
    if x.is_zero() {
        return X::ONE;
    }
    if x.top() >= 21 {
        return X::ONE.scale(if x.neg { -(1 << 21) } else { 1 << 21 });
    }
    let n = x.mul(INV_LN2_64).nearest_integer();
    let r = x.sub(n.mul(LN2_64));
    let k = if n.is_zero() { 0 } else { (n.m >> (-n.e).clamp(0, 127)) as i64 * if n.neg { -1 } else { 1 } };
    // |r| < 0.0055, and 0.0055^15/15! < 2^-150
    EXP_TAB[(k & 63) as usize].mul(horner(&INV_FACT[..15], r)).scale(k >> 6)
}
/// sin(pi f) for |f| <= 1/2: Taylor's series, DLMF 4.19.1, to (pi/2)^37/37! < 2^-118 of the sine.
pub fn sin_pi(f: X) -> X {
    let y = PI.mul(f);
    let y2 = y.mul(y).neg();
    let mut s = X::ZERO;
    for k in (1..38).step_by(2).rev() {
        s = s.mul(y2).add(INV_FACT[k]);
    }
    s.mul(y)
}

/// Where Stirling's series begins.
const FAR: u64 = 20;
/// The sum of B_2k/(2k(2k-1) z^(2k-1)), k <= 20, for z >= 20: DLMF 5.11.1. What is left out is below 2^-126.
fn stirling(z: X) -> X {
    if z.top() > 130 {
        return X::ZERO;
    }
    let w = z.recip();
    horner(&STIRLING, w.mul(w)).mul(w)
}
/// (u + n, u (u+1) ... (u+n-1)) with the least n that makes u + n >= FAR; u > 0.
fn climb(u: X) -> (X, X, u64) {
    let (mut z, mut p, mut n) = (u, X::ONE, 0);
    while z.top() < 4 || (z.top() == 4 && z.m < FAR as u128 * (1 << 123)) {
        p = p.mul(z);
        n += 1;
        z = u.add(X::from_u64(n));
    }
    (z, p, n)
}
fn half_less(z: X) -> X {
    z.sub(X::HALF)
}

/// Beta(u, v) = Gamma(u) Gamma(v)/Gamma(u+v) for u, v >= 1/2. With U = u+m, V = v+n >= 20 and W = U+V,
/// log Beta(U, V) = -(U-1/2) log(W/U) - (V-1/2) log(W/V) - log(W)/2 + log(2 pi)/2 + corrections,
/// where the large terms all have one sign (SPEC.md, Beta).
pub fn beta(u: X, v: X) -> X {
    let (uu, pu, m) = climb(u);
    let (vv, pv, n) = climb(v);
    let w = uu.add(vv);
    let sum = u.add(v);
    let mut pw = X::ONE;
    for i in 0..m + n {
        pw = pw.mul(sum.add(X::from_u64(i)));
    }
    let (a, b) = if (uu.e, uu.m) >= (vv.e, vv.m) { (uu, vv) } else { (vv, uu) };
    let t = b.div(a);
    // log(W/A) = log(1+t), log(W/B) = log(1+t) - log t
    let l = ln1p(t);
    let main = half_less(a).mul(l).add(half_less(b).mul(l.sub(ln(t)))).add(ln(w).scale(-1));
    let c = stirling(a).add(stirling(b)).sub(stirling(w)).add(HALF_LN_2PI);
    exp(c.sub(main)).mul(pw).div(pu.mul(pv))
}
/// (E, P) with Gamma(z) = e^E/P, for z >= 1/2: Stirling's formula at z + n >= 20.
pub fn log_gamma(z: X) -> (X, X) {
    let (y, p, _) = climb(z);
    // (y - 1/2)(log y - 1) - 1/2 + log(2 pi)/2 + ...
    let main = half_less(y).mul(ln(y).sub(X::ONE)).sub(X::HALF);
    (main.add(HALF_LN_2PI).add(stirling(y)), p)
}
/// Gamma(c + k)/Gamma(c) for c >= 1/2, k >= 0.
pub fn rising(c: X, k: X) -> X {
    let a = c.add(k);
    let (cc, pc, n) = climb(c);
    let mut pa = X::ONE;
    for i in 0..n {
        pa = pa.mul(a.add(X::from_u64(i)));
    }
    let aa = cc.add(k);
    // log Gamma(A) - log Gamma(C) = k (log A - 1) + (C - 1/2) log(A/C) + corrections
    let l = if (k.e, k.m) <= (cc.e, cc.m) { ln1p(k.div(cc)) } else { ln(aa.div(cc)) };
    let main = k.mul(ln(aa).sub(X::ONE)).add(half_less(cc).mul(l));
    exp(main.add(stirling(aa)).sub(stirling(cc))).mul(pc).div(pa)
}

#[cfg(test)]
mod tests {
    //! The 128-bit functions against ball arithmetic: the relative error in bits, which a double does not show.
    use super::*;
    use sagebrush_ball::{lgamma, pi, Ball};
    use sagebrush_bigint::BigInt;
    const P: u64 = 2400;
    fn ball(x: X) -> Ball {
        let b = Ball::exact(BigInt::from(x.m), x.e);
        if x.neg { b.neg() } else { b }
    }
    fn lg(x: X) -> Ball {
        lgamma(&ball(x), P).unwrap()
    }
    /// The largest |x e^-l - 1|, as the exponent of a power of two above it.
    struct Worst(i64);
    impl Worst {
        fn log(&mut self, x: X, l: Ball) {
            self.near(&ball(x).mul(&l.neg().exp(400).unwrap(), 400), &Ball::one());
        }
        fn near(&mut self, a: &Ball, b: &Ball) {
            let d = a.sub(b, 400).div(b, 400).unwrap().upper_abs();
            self.0 = self.0.max(d.top() + 1);
        }
        fn below(&self, bits: i64, what: &str) {
            println!("{what}: below 2^{}", self.0);
            assert!(self.0 <= bits, "{what}: 2^{}", self.0);
        }
    }
    /// Doubles spread over [1/2, 2^e), some next to integers.
    fn points(n: u64, e: f64) -> impl Iterator<Item = X> {
        (0..n).map(move |i| {
            let t = |m: u64| (i.wrapping_mul(m) >> 11) as f64 * 2f64.powi(-53);
            let x = (t(0x9e3779b97f4a7c15) * (e + 1.0) - 1.0).exp2();
            let x = if i % 5 == 0 { x.ceil() + (t(0x5aa66d2c7ddf7441) * 40.0 - 45.0).exp2() } else { x };
            X::from_f64(x.max(0.5))
        })
    }
    #[test]
    fn elementary() {
        let (mut l, mut l1, mut e, mut s, mut r) = (Worst(-999), Worst(-999), Worst(-999), Worst(-999), Worst(-999));
        for (i, x) in points(4000, 1000.0).enumerate() {
            let x = if i % 2 == 0 { x } else { x.recip() };
            r.near(&ball(x.recip()).mul(&ball(x), 400), &Ball::one());
            l.near(&ball(ln(x)), &ball(x).log(400).unwrap());
            let t = x.scale(-x.top().max(-1) - 1);
            l1.near(&ball(ln1p(t)), &ball(t).add(&Ball::one(), u64::MAX).log(1600).unwrap());
            let f = t.scale(-1);
            s.near(&ball(sin_pi(f)), &pi(400).mul(&ball(f), 400).sin(400).unwrap());
            let y = X::from_u64(i as u64).scale(-1).sub(f).sub(X::from_u64(1000));
            e.log(exp(y), ball(y));
        }
        for i in 1..200 {
            // next to 1
            let x = X::ONE.add(X { neg: i % 2 == 0, ..X::ONE.scale(-i / 2) }.scale(-1));
            l.near(&ball(ln(x)), &ball(x).log(400).unwrap());
        }
        r.below(-123, "1/x");
        l.below(-117, "log x");
        l1.below(-117, "log(1+t)");
        s.below(-120, "sin(pi f)");
        e.below(-113, "e^x, |x| <= 1000");
    }
    #[test]
    fn beta_and_gamma() {
        gammas_at(35);
    }
    #[test]
    #[ignore = "long: cargo test --release -- --ignored"]
    fn beta_and_gamma_full() {
        gammas_at(350);
    }
    fn gammas_at(n: u64) {
        let (mut b, mut g, mut r) = (Worst(-999), Worst(-999), Worst(-999));
        let mut other: Vec<X> = points(n, 10.0).collect();
        other.reverse();
        for (i, u) in points(n, 1020.0).chain(points(n, 9.0)).enumerate() {
            let v = other[i % n as usize];
            let l = lg(u).add(&lg(v), P).sub(&lgamma(&ball(u).add(&ball(v), u64::MAX), P).unwrap(), P);
            // (where the result can be a double, with room to spare)
            if l.add(&Ball::from_i64(1500), P).is_positive() {
                b.log(beta(u, v), l.clone());
                b.log(beta(v, u), l);
            }
            let l = lgamma(&ball(u).add(&ball(v), u64::MAX), P).unwrap().sub(&lg(u), P);
            if l.sub(&Ball::from_i64(1500), P).is_negative() {
                r.log(rising(u, v), l);
            }
            if u.top() < 8 {
                let (e, p) = log_gamma(u);
                g.log(exp(e).div(p), lg(u));
            }
        }
        b.below(-108, "Beta");
        r.below(-108, "Gamma(c+k)/Gamma(c)");
        g.below(-108, "Gamma");
    }
}
