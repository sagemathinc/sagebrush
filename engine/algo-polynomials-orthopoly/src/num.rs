//! Helpers over the ball crate: exact input, rounding to double, gamma.
use crate::dd::{pow2, Dd, Sd};
use crate::poll::{stopping, stride};
use sagebrush_ball::{lgamma, pi, Ball, CBall};
use sagebrush_bigint::BigInt;

/// "no rounding"
pub const EXACT: u64 = u64::MAX;

pub fn int(k: i64) -> Ball {
    Ball::from_i64(k)
}
/// A finite double exactly (callers have checked; 0 otherwise).
pub fn fl(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::zero)
}
pub fn addx(a: &Ball, b: &Ball) -> Ball {
    a.add(b, EXACT)
}
pub fn subx(a: &Ball, b: &Ball) -> Ball {
    a.sub(b, EXACT)
}
pub fn addi(a: &Ball, k: i64) -> Ball {
    a.add(&int(k), EXACT)
}
pub fn is_zero(a: &Ball) -> bool {
    a.is_exact() && !a.is_nonzero()
}
/// An exact ball that is an integer.
pub fn is_int(a: &Ball) -> bool {
    let (m, e) = a.mid();
    e >= 0 || is_zero(a) || m.trailing_zeros().unwrap_or(0) as i64 >= -e
}
pub fn is_nonpos_int(a: &Ball) -> bool {
    is_int(a) && !a.is_positive()
}
/// The value of an exact integer of moderate size.
pub fn to_i64(a: &Ball) -> Option<i64> {
    let v = a.to_f64_approx();
    if is_int(a) && v.abs() <= 9007199254740992.0 {
        Some(v as i64)
    } else {
        None
    }
}

/// m 2^e to the nearest double, ties to even; overflow to infinity.
pub fn round_dyadic(m: &BigInt, e: i64) -> f64 {
    let b = m.bits() as i64;
    if b == 0 {
        return 0.0;
    }
    let neg = m < &BigInt::from(0);
    let sg = if neg { -1.0 } else { 1.0 };
    let top = b.saturating_add(e); // 2^(top-1) <= |v| < 2^top
    if top > 1024 {
        return sg * f64::INFINITY;
    }
    if top < -1074 {
        return sg * 0.0;
    }
    let p = (top + 1074).min(53); // bits kept, 0..=53
    let a = if neg { -m } else { m.clone() };
    let s = b - p;
    let low = |x: &BigInt| x.to_u64_digits().1.first().copied().unwrap_or(0);
    let (mut q, ex) = if s <= 0 { (low(&a), e) } else { (low(&(&a >> s as u64)), e + s) };
    if s > 0 && a.bit(s as u64 - 1) {
        let sticky = (a.trailing_zeros().unwrap_or(0) as i64) < s - 1;
        if sticky || q & 1 == 1 {
            q += 1;
        }
    }
    // (q 2^ex is a double or overflows: both products are exact)
    let e1 = ex.max(-1000);
    let mut r = q as f64;
    let mut k = e1;
    while k > 1000 {
        r *= pow2(1000);
        k -= 1000;
    }
    sg * (r * pow2(k) * pow2(ex - e1))
}

/// The double nearest to the value, when the ball decides it, or when its
/// relative radius is below 2^-120 (a value that is, or is next to, a tie).
pub fn decide(b: &Ball) -> Option<f64> {
    if !b.is_finite() {
        return None;
    }
    let (lm, le) = b.lower();
    let (um, ue) = b.upper();
    let (l, u) = (round_dyadic(&lm, le), round_dyadic(&um, ue));
    if l == u {
        return Some(if l == 0.0 { 0.0 } else { l });
    }
    if b.rel_accuracy_bits() >= 121 {
        let (m, e) = b.mid();
        return Some(round_dyadic(&m, e));
    }
    None
}

/// The midpoint as a double-double.
pub fn to_dd(b: &Ball) -> Dd {
    let (m, e) = b.mid();
    let hi = round_dyadic(&m, e);
    if !hi.is_finite() {
        return Dd::new(hi);
    }
    let (m, e) = subx(&Ball::exact(m, e), &fl(hi)).mid();
    Dd { hi, lo: round_dyadic(&m, e) }
}

/// The midpoint with its own exponent.
pub fn to_sd(b: &Ball) -> Sd {
    let (m, e) = b.mid();
    let t = m.bits() as i64 + e;
    Sd::new(to_dd(&Ball::exact(m, e).mul_2exp(-t)), t)
}

/// v 2^e to the nearest double.
pub fn sd_round(s: Sd) -> f64 {
    if s.e > -1000 && s.e < 1000 {
        return s.v.hi * pow2(s.e);
    }
    let e = s.e.clamp(-3000, 3000);
    let (m, e) = addx(&fl(s.v.hi), &fl(s.v.lo)).mul_2exp(e).mid();
    round_dyadic(&m, e)
}

/// Real or complex balls.
pub trait Elt: Clone {
    fn real(b: Ball) -> Self;
    fn times(&self, o: &Self, p: u64) -> Self;
    fn plus(&self, o: &Self, p: u64) -> Self;
    fn minus(&self, o: &Self, p: u64) -> Self;
    fn by(&self, k: &Ball, p: u64) -> Self;
}
impl Elt for Ball {
    fn real(b: Ball) -> Ball {
        b
    }
    fn times(&self, o: &Ball, p: u64) -> Ball {
        self.mul(o, p)
    }
    fn plus(&self, o: &Ball, p: u64) -> Ball {
        self.add(o, p)
    }
    fn minus(&self, o: &Ball, p: u64) -> Ball {
        self.sub(o, p)
    }
    fn by(&self, k: &Ball, p: u64) -> Ball {
        self.mul(k, p)
    }
}
impl Elt for CBall {
    fn real(b: Ball) -> CBall {
        CBall::real(b)
    }
    fn times(&self, o: &CBall, p: u64) -> CBall {
        self.mul(o, p)
    }
    fn plus(&self, o: &CBall, p: u64) -> CBall {
        self.add(o, p)
    }
    fn minus(&self, o: &CBall, p: u64) -> CBall {
        self.sub(o, p)
    }
    fn by(&self, k: &Ball, p: u64) -> CBall {
        self.scale(k, p)
    }
}

/// x (x+1) ... (x+k-1), x exact.
pub fn rising(x: &Ball, k: u64, p: u64) -> Ball {
    let mut r = Ball::one();
    let ask = stride(p, 1024);
    for i in 0..k {
        if i % ask == 0 && stopping() {
            return Ball::indeterminate();
        }
        r = r.mul(&addi(x, i as i64), p);
    }
    r
}

/// The most factors by which a negative gamma argument is shifted; beyond, the reflection formula.
const SHIFT_MAX: i64 = 20000;

/// (sign, log |Gamma(x)|) for an exact x that is not a pole.
pub fn lgam(x: &Ball, p: u64) -> Option<(i32, Ball)> {
    let p = p.min(4000);
    if x.is_positive() {
        return Some((1, lgamma(x, p)?));
    }
    let v = x.to_f64_approx();
    if is_int(x) {
        return None;
    }
    if v < -(SHIFT_MAX as f64) {
        // log |Gamma(x)| = log(pi / |sin(pi x)|) - log Gamma(1-x) (DLMF 5.5.3), with sin(pi x) = +-sin(pi t), t = x - floor(x)
        let (m, e) = x.mid(); // (e < 0: x isn't whole)
        let whole = &m >> (-e) as u64;
        let t = subx(x, &Ball::exact(whole.clone(), 0));
        let s = pi(p + 64).mul(&t, p + 64).sin(p + 64)?;
        // negative in (-1, 0), positive in (-2, -1), ...
        let sign = if whole.bit(0) { -1 } else { 1 };
        return Some((sign, pi(p + 64).div(&s, p + 64)?.log(p + 64)?.sub(&lgamma(&addi(&x.neg(), 1), p)?, p)));
    }
    // Gamma(x) = Gamma(x + n) / (x (x+1) ... (x+n-1))
    let n = (-v) as i64 + 2;
    let r = rising(x, n as u64, p + 64);
    let s = if r.is_negative() { -1 } else { 1 };
    Some((s, lgamma(&addi(x, n), p)?.sub(&r.abs().log(p)?, p)))
}

/// Gamma(num_1) .../(Gamma(den_1) ...) 2^two, all arguments exact.
pub enum GammaRatio {
    Value(Ball),
    Zero,
    Pole,
    Fail,
}
/// The limit as t -> 0 when each argument is x + s t (x, s given, s = 0, 1, 2): Gamma(-j + s t) ~ (-1)^j / (j! s t).
pub fn gamma_limit(num: &[(Ball, i64)], den: &[(Ball, i64)], p: u64) -> GammaRatio {
    let (mut up, mut down) = (vec![], vec![]);
    let (mut order, mut k, mut d, mut neg) = (0, 1i64, 1i64, false);
    for (list, over) in [(num, false), (den, true)] {
        for (x, s) in list {
            let (same, other) = if over { (&mut down, &mut up) } else { (&mut up, &mut down) };
            if !is_nonpos_int(x) {
                same.push(x.clone());
                continue;
            }
            if *s == 0 {
                return if over { GammaRatio::Zero } else { GammaRatio::Pole };
            }
            order += if over { -1 } else { 1 };
            neg ^= is_int(x) && !is_int(&x.mul_2exp(-1));
            other.push(addi(&x.neg(), 1));
            *(if over { &mut k } else { &mut d }) *= s;
        }
    }
    match order {
        0 => match gamma_ratio(&up, &down, &Ball::zero(), p + 8) {
            GammaRatio::Value(v) => match v.mul_i64(if neg { -k } else { k }, p).div(&int(d), p) {
                Some(v) => GammaRatio::Value(v),
                None => GammaRatio::Fail,
            },
            o => o,
        },
        1.. => GammaRatio::Pole,
        _ => GammaRatio::Zero,
    }
}
pub fn gamma_ratio(num: &[Ball], den: &[Ball], two: &Ball, p: u64) -> GammaRatio {
    let (a, b) = (num.iter().filter(|x| is_nonpos_int(x)).count(), den.iter().filter(|x| is_nonpos_int(x)).count());
    if a > 0 {
        return GammaRatio::Pole;
    }
    if b > 0 {
        return GammaRatio::Zero;
    }
    let mut s = 1;
    let mut l = two.mul(&sagebrush_ball::ln2(p + 16), p + 16);
    for (list, sub) in [(num, false), (den, true)] {
        for x in list {
            let Some((t, v)) = lgam(x, p + 16) else { return GammaRatio::Fail };
            s *= t;
            l = if sub { l.sub(&v, p + 16) } else { l.add(&v, p + 16) };
        }
    }
    match l.exp(p) {
        Some(v) => GammaRatio::Value(if s < 0 { v.neg() } else { v }),
        None => GammaRatio::Fail,
    }
}

pub fn pi_ball(p: u64) -> Ball {
    pi(p)
}

/// b^y for an exact y and b > 0 (b = 0: 0, 1 or None).
pub fn pow(b: &Ball, y: &Ball, p: u64) -> Option<Ball> {
    if is_zero(y) {
        return Some(Ball::one());
    }
    if is_zero(b) {
        return if y.is_positive() { Some(Ball::zero()) } else { None };
    }
    if let Some(k) = to_i64(y) {
        if k.abs() < 1 << 20 {
            return b.pow_i64(k, p);
        }
    }
    b.log(p + 16)?.mul(y, p + 16).exp(p)
}
