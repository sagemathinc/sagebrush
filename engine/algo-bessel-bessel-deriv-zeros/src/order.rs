//! C_(nu + s)(x) for an integer shift s, with the exact order nu + s also where it is no double, and with an exponent
//! of its own where the value is beyond the largest double. The values come from the pack spf.bessel-int.
use crate::scaled::{ldexp, T, U};
use spf_bessel_int as b;
use spf_bessel_int::Status as S;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    J,
    Y,
    I,
    K,
}
use Kind::*;

/// spf.bessel-int's error before its last rounding, relative to S (its SPEC.md), for orders up to 2^40
const D: f64 = 1.0 / 288230376151711744.0;
const TINY: f64 = 5e-324;
/// the longest way to an order whose value is a finite double
const LADDER: i64 = 1 << 15;

/// sin(pi v), cos(pi v), to about 2 ulp each
pub fn sincos_pi(v: f64) -> (f64, f64) {
    let n = v.round();
    let r = v - n;
    let a = r.abs();
    let (s, c) = if a <= 0.25 {
        ((std::f64::consts::PI * a).sin(), (std::f64::consts::PI * a).cos())
    } else {
        ((std::f64::consts::PI * (0.5 - a)).cos(), (std::f64::consts::PI * (0.5 - a)).sin())
    };
    let s = if r < 0.0 { -s } else { s };
    if n % 2.0 != 0.0 { (-s, -c) } else { (s, c) }
}

fn call(kind: Kind, v: f64, x: f64) -> b::Value {
    match kind {
        J => b::j(v, x),
        Y => b::y(v, x),
        I => b::i(v, x),
        K => b::k(v, x),
    }
}

/// An upper bound for M = sqrt(J^2 + Y^2) at order a >= 0 and x > a: SPEC.md, (B), or the two values
fn modulus(a: f64, x: f64, own: f64, kind: Kind) -> f64 {
    if x > 1.0 && x - a > a.cbrt() {
        return 0.8 / ((x - a).sqrt() * (x + a).sqrt()).sqrt();
    }
    own.abs() + call(if kind == J { Y } else { J }, a, x).value.abs()
}

/// Order a >= 0 (a double)
fn plain(kind: Kind, a: f64, x: f64, most: i64) -> T {
    let v = call(kind, a, x);
    match v.status {
        S::Ok | S::Underflow => {}
        S::Overflow => return ladder(kind, a, x, most),
        _ => return T { m: f64::NAN, err: f64::NAN, e: 0 },
    }
    let v = v.value;
    let s = if x > a && matches!(kind, J | Y) { modulus(a, x, v, kind) } else { v.abs() };
    T::new(v, U * v.abs() + D * s + TINY)
}

/// The value at order a is no double: recurrence from orders where it is, at most `most` away, in the direction in which the function
/// grows (Y, K: upward, DLMF 10.6.1, 10.29.1; I: downward)
fn ladder(kind: Kind, a: f64, x: f64, most: i64) -> T {
    let beyond = T { m: if kind == Y { f64::NEG_INFINITY } else { f64::INFINITY }, err: f64::INFINITY, e: 0 };
    let down = kind != I;
    if down && a < 1.0 {
        // here x < 1e-300 and a > 0.9, and C_a(x) is const x^-a to 2^-900 (DLMF 10.7.4, 10.30.2): from x 2^64
        let p = 64.0 * a;
        let v = call(kind, a, x * 18446744073709551616.0).value;
        let mut t = T::new(v, 2.0 * U * v.abs()).mul((p - p.floor()).exp2(), 2.0);
        t.e += p.floor() as i64;
        return t;
    }
    if kind == Y && a > LADDER as f64 {
        // (a finite value may be too far away, and Y^(k) may be finite all the same)
        return crate::debye::y(a, x).unwrap_or(beyond);
    }
    let at = |j: i64| if down { a - j as f64 } else { a + j as f64 };
    let good = |j: i64| at(j) >= 0.0 && (down && at(j) < 1.0 || call(kind, at(j), x).value.is_finite());
    let limit = if down { most.min(a as i64) } else { most };
    let mut hi = 1;
    while !good(hi) {
        if hi >= limit {
            return beyond;
        }
        hi = (2 * hi).min(limit);
    }
    let mut lo = hi / 2;
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        if good(mid) { hi = mid } else { lo = mid }
    }
    let q0 = part(kind, at(hi), a, hi, x);
    let (mut p, mut q, mut j) = if down && at(hi + 1) < 0.0 {
        // at(hi) = c is in [0, 1): the next order from the Wronskians DLMF 10.5.2,
        // Y_(c+1) = (J_(c+1) Y_c - 2/(pi x))/J_c, and 10.28.2, K_(c+1) = (1/x - I_(c+1) K_c)/I_c
        let c = at(hi);
        let (f, w) = if kind == Y { (J, -std::f64::consts::FRAC_2_PI) } else { (I, 1.0) };
        let (f0, f1) = (plain(f, c, x, LADDER), plain(f, at(hi - 1), x, LADDER));
        let g = q0.mul(f1.to_f64(), 4.0);
        let n = T::new(w, U).div(x).add(if kind == Y { g } else { g.neg() });
        (q0, n.div(f0.to_f64()).mul(1.0, 2.0), hi - 1)
    } else {
        (part(kind, at(hi + 1), a, hi + 1, x), q0, hi)
    };
    if !p.fine() || !q.fine() {
        return beyond;
    }
    let start = p.rel().max(q.rel());
    // An error made on the way goes on as a solution of the recurrence. For Y these grow, relative to Y itself, by at
    // most 1/(1 - r^2), r the ratio of the first two values (it falls with the order); for K, I all terms are positive.
    let ratio = ldexp((p.m / q.m).abs(), p.e - q.e);
    let g = if kind == Y { 1.0 / (1.0 - ratio * ratio).max(1e-6) } else { 1.0 };
    while j > 0 {
        let t = q.mul(2.0 * at(j), 0.0).div(x);
        let mut n = if kind == Y { t.sub(p) } else { t.add(p) };
        // (the sum of absolute errors would grow faster than Y and in the end push its digits out)
        n.err = 0.0;
        p = q;
        q = n;
        j -= 1;
    }
    q.err = q.m.abs() * (start + 4.0 * U * hi as f64) * g;
    q
}

/// The value at the double nearest to the order a - j (Y, K) or a + j (I), corrected to that order
fn part(kind: Kind, near_order: f64, a: f64, j: i64, x: f64) -> T {
    let eps = if kind == I { (a - near_order) + j as f64 } else { (a - near_order) - j as f64 };
    near(kind, near_order, eps, x, LADDER)
}

/// Order a + eps >= 0, eps the rounding error of a: Taylor's series in the order with central differences
fn near(kind: Kind, a: f64, eps: f64, x: f64, most: i64) -> T {
    let c = plain(kind, a, x, most);
    if eps == 0.0 || !c.fine() {
        return c;
    }
    // (2^-17, or the distance of doubles at a if that is larger; dp, dm below are the steps as they came out)
    let h = 2f64.powi(-17).max(f64::from_bits(a.to_bits() + 1) - a);
    let (ap, am) = (a + h, a - h);
    let am = if am < 0.0 { a } else { am };
    let (p, m) = (plain(kind, ap, x, most), plain(kind, am, x, most));
    if !p.fine() || !m.fine() {
        return c;
    }
    let (dp, dm) = (ap - a, a - am);
    let f = p.sub(c).div(dp);
    let g = if dm > 0.0 { c.sub(m).div(dm) } else { f };
    let d1 = f.mul(dm, 0.0).add(g.mul(dp, 0.0)).div(dp + dm);
    let d2 = f.sub(g).div((dp + dm) / 2.0);
    let r = c.add(d1.mul(eps, 0.0)).add(if a > 1048576.0 { d2.mul(eps * eps / 2.0, 1.0) } else { T::ZERO });
    // what the series leaves out
    let l = if matches!(kind, J | Y) { 1.6 } else { 0.0 } + ldexp((d1.m / c.m).abs(), d1.e - c.e).min(800.0);
    let s = if x > a && matches!(kind, J | Y) { ldexp(modulus(a, x, c.to_f64(), kind), -c.e) } else { c.m.abs() };
    let left = T { m: 0.0, err: s * ((eps * l).powi(3).abs() + 0.2 * eps.abs() * l * h * h * l * l), e: c.e };
    r.add(left)
}

/// C_(nu + s)(x) for 0 < x < infinity, |nu| <= 2^40, |s| <= 1001
pub fn shifted(kind: Kind, nu: f64, s: i64, x: f64) -> T {
    within(kind, nu, s, x, LADDER)
}
/// The same, but a value beyond the doubles is infinite if no order at most `most` away has a finite one
pub fn within(kind: Kind, nu: f64, s: i64, x: f64, most: i64) -> T {
    let sf = s as f64;
    let a = nu + sf;
    let t = a - nu;
    let eps = (nu - (a - t)) + (sf - t);
    if a >= 0.0 {
        return near(kind, a, eps, x, most);
    }
    if kind == K {
        return near(K, -a, -eps, x, most);
    }
    let odd = s % 2 != 0;
    if eps == 0.0 && a == a.trunc() {
        return plain(kind, -a, x, most).sign(kind != I && a % 2.0 != 0.0);
    }
    if eps == 0.0 {
        let v = call(kind, a, x);
        if v.value.is_finite() {
            // the size of the two products that the value is the sum of. (Y or K may be beyond the doubles and its product
            // with a small sin or cos not: then the other one, below 1, is nothing beside it, and it is the value)
            let (s, c) = sincos_pi(a);
            let size = |k: Kind, f: f64| {
                let w = if f == 0.0 { 0.0 } else { f.abs() * call(k, -a, x).value.abs() };
                if w.is_finite() { w } else { v.value.abs() }
            };
            let s = match kind {
                I => size(I, 1.0) + size(K, s),
                _ if x > -a => 1.5 * modulus(-a, x, v.value, kind),
                J => size(J, c) + size(Y, s),
                _ => size(J, s) + size(Y, c),
            };
            return T::new(v.value, U * v.value.abs() + D * s + TINY);
        }
    }
    // DLMF 10.2.3, 10.27.2 with sin and cos of pi |nu + s| from nu: exact also where nu + s is no double
    let (sn, cs) = sincos_pi(nu);
    let (sn, cs) = (if odd { sn } else { -sn }, if odd { -cs } else { cs });
    let r = nu - nu.round();
    let sn = if r.abs() < 1e-9 {
        // (pi r with an exponent of its own: it may be subnormal)
        T::new(r.abs(), 0.0).mul(std::f64::consts::PI, 1.0).sign(sn < 0.0)
    } else {
        T::new(sn, 4.0 * U * sn.abs())
    };
    let cs = T::new(cs, 4.0 * U * cs.abs());
    let w = |k: Kind| near(k, -a, -eps, x, most);
    match kind {
        J => two(w(J), cs, w(Y), sn.neg()),
        Y => two(w(J), sn, w(Y), cs),
        _ => two(w(I), T::new(1.0, 0.0), w(K), sn.mul(std::f64::consts::FRAC_2_PI, 1.0)),
    }
}
/// p f + q g; a term with the factor 0 (cos at half-integers) is left out
fn two(p: T, f: T, q: T, g: T) -> T {
    let a = if f.m == 0.0 { T::ZERO } else { p.times(f) };
    let b = if g.m == 0.0 { T::ZERO } else { q.times(g) };
    a.add(b)
}
