//! Outward-rounded interval arithmetic on doubles, with exp, log, sin and
//! cos of our own whose error bounds are proved in SPEC.md ("Interval
//! kernels").  An `Iv` is never empty; infinite ends mean "no bound".

/// The reals x with lo <= x <= hi.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Iv {
    pub lo: f64,
    pub hi: f64,
}

/// A lower bound from a value rounded to nearest: one double down.
pub(crate) fn dn(x: f64) -> f64 {
    if x.is_nan() {
        f64::NEG_INFINITY
    } else {
        x.next_down()
    }
}
/// An upper bound from a value rounded to nearest: one double up.
pub(crate) fn up(x: f64) -> f64 {
    if x.is_nan() {
        f64::INFINITY
    } else {
        x.next_up()
    }
}

/// a + b and its exact rounding error (Knuth's TwoSum; NaN on overflow).
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let bb = s - a;
    (s, (a - (s - bb)) + (b - bb))
}
fn add_dn(a: f64, b: f64) -> f64 {
    let (s, e) = two_sum(a, b);
    if e >= 0.0 && s.is_finite() {
        s
    } else {
        dn(s)
    }
}
fn add_up(a: f64, b: f64) -> f64 {
    -add_dn(-a, -b)
}
fn mul_dn(a: f64, b: f64) -> f64 {
    if a == 0.0 || b == 0.0 {
        0.0
    } else if a.abs() == 1.0 || b.abs() == 1.0 {
        let p = a * b;
        if p == f64::INFINITY {
            f64::MAX
        } else {
            p
        }
    } else {
        dn(a * b)
    }
}
fn mul_up(a: f64, b: f64) -> f64 {
    -mul_dn(-a, b)
}

/// 2^k for -1022 <= k <= 1023.
fn pow2(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

const LN2_HI: f64 = 0.6931471805592082; // ln 2 cut to 40 bits (check/constants.py)
const LN2_LO: f64 = 7.371002565167799e-13;
const PIO2_1: f64 = 1.5707963267341256; // pi/2 cut to 33 bits, the next 33, the rest
const PIO2_2: f64 = 6.077100506303966e-11;
const PIO2_3: f64 = 2.0222662487959506e-21;
/// The bound proved for the kernels' relative error: 2^-50.
const REL: f64 = 8.881784197001252e-16;
/// The absolute error added for sin near its zeros: 2^-90.
const TINY: f64 = 8.077935669463161e-28;
/// Beyond this sin and cos go to the ball arithmetic of the engine.
const TRIG_FAST: f64 = 1048576.0;
/// Beyond this they are only known to lie in [-1, 1].
const TRIG_MAX: f64 = 35184372088832.0;

/// (m, k) with e^x = m 2^k (1 + d), |d| <= 2^-50, for |x| <= 750.
fn exp_kernel(x: f64) -> (f64, i32) {
    let k = (x * std::f64::consts::LOG2_E).round_ties_even();
    let (s, e) = two_sum(x, -k * LN2_HI);
    let r = s + (e - k * LN2_LO);
    let mut p = 1.0 / 87178291200.0;
    for d in [6227020800.0, 479001600.0, 39916800.0, 3628800.0, 362880.0, 40320.0, 5040.0, 720.0, 120.0, 24.0, 6.0, 2.0] {
        p = p * r + 1.0 / d;
    }
    (1.0 + (r + r * r * p), k as i32)
}
fn scale(m: f64, k: i32) -> f64 {
    let a = k / 2;
    m * pow2(a) * pow2(k - a)
}
fn exp_dn(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else if x < -750.0 {
        0.0
    } else if x > 750.0 {
        f64::MAX
    } else {
        let (m, k) = exp_kernel(x);
        dn(scale(m - m * REL, k)).max(0.0)
    }
}
fn exp_up(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else if x < -750.0 {
        f64::from_bits(1)
    } else if x > 750.0 {
        f64::INFINITY
    } else {
        let (m, k) = exp_kernel(x);
        up(scale(m + m * REL, k))
    }
}

/// log x to relative error 2^-50, for finite x > 0.
fn log_kernel(x: f64) -> f64 {
    let (x, shift) = if x < f64::MIN_POSITIVE { (x * 18014398509481984.0, -54) } else { (x, 0) };
    let bits = x.to_bits();
    let mut e = ((bits >> 52) & 0x7ff) as i32 - 1023;
    let mut m = f64::from_bits((bits & ((1u64 << 52) - 1)) | (1023u64 << 52));
    if m > std::f64::consts::SQRT_2 {
        m *= 0.5;
        e += 1;
    }
    let k = (e + shift) as f64;
    let s = (m - 1.0) / (m + 1.0);
    let z = s * s;
    let mut p = 1.0 / 23.0;
    for d in [21.0, 19.0, 17.0, 15.0, 13.0, 11.0, 9.0, 7.0, 5.0, 3.0] {
        p = p * z + 1.0 / d;
    }
    let l = 2.0 * (s + s * z * p);
    if k == 0.0 {
        l
    } else {
        k * LN2_HI + (l + k * LN2_LO)
    }
}
fn log_dn(x: f64) -> f64 {
    if x <= 0.0 {
        f64::NEG_INFINITY
    } else if x == 1.0 {
        0.0
    } else if x == f64::INFINITY {
        f64::MAX
    } else {
        let v = log_kernel(x);
        dn(v - v.abs() * REL)
    }
}
fn log_up(x: f64) -> f64 {
    if x == f64::INFINITY {
        x
    } else if x == 1.0 {
        0.0
    } else {
        let v = log_kernel(x);
        up(v + v.abs() * REL)
    }
}

/// sin x (shift 0) or cos x (shift 1): a value within REL |v| + TINY, for |x| <= TRIG_FAST.
fn trig_kernel(x: f64, shift: i64) -> f64 {
    let k = (x * std::f64::consts::FRAC_2_PI).round_ties_even();
    let (s1, e1) = two_sum(x, -k * PIO2_1);
    let (s2, e2) = two_sum(s1, -k * PIO2_2);
    let (r, t) = two_sum(s2, (e1 + e2) - k * PIO2_3);
    let z = r * r;
    let q = (k as i64 + shift).rem_euclid(4);
    let v = if q % 2 == 0 {
        let mut p = 1.0 / 355687428096000.0; // 1/17!
        for (d, sg) in [
            (1307674368000.0, -1.0),
            (6227020800.0, 1.0),
            (39916800.0, -1.0),
            (362880.0, 1.0),
            (5040.0, -1.0),
            (120.0, 1.0),
            (6.0, -1.0),
        ] {
            p = p * z + sg / d;
        }
        r + (r * z * p + t * (1.0 - 0.5 * z))
    } else {
        let mut p = -1.0 / 6402373705728000.0; // -1/18!
        for (d, sg) in [
            (20922789888000.0, 1.0),
            (87178291200.0, -1.0),
            (479001600.0, 1.0),
            (3628800.0, -1.0),
            (40320.0, 1.0),
            (720.0, -1.0),
            (24.0, 1.0),
        ] {
            p = p * z + sg / d;
        }
        1.0 + (-0.5 * z + (z * z * p - r * t))
    };
    if q >= 2 {
        -v
    } else {
        v
    }
}

/// An enclosure of sin x or cos x at one double.
fn trig_point(x: f64, shift: i64) -> Iv {
    if x == 0.0 {
        let v = shift as f64;
        return Iv { lo: v, hi: v };
    }
    if x.abs() <= TRIG_FAST {
        let v = trig_kernel(x, shift);
        let w = v.abs() * REL + TINY;
        return Iv { lo: dn(v - w).max(-1.0), hi: up(v + w).min(1.0) };
    }
    if x.abs() <= TRIG_MAX {
        if let Some(b) = sagebrush_ball::Ball::from_f64_exact(x) {
            let v = if shift == 0 { b.sin(64) } else { b.cos(64) };
            if let Some(v) = v.filter(|v| v.is_finite()) {
                // the midpoint to one part in 2^48 and the radius, both far below 2^-40
                let (m, r) = (v.to_f64_approx(), v.rad_f64_approx());
                if m.is_finite() && r.is_finite() {
                    let w = 9.094947017729282e-13 + 2.0 * r.abs();
                    return Iv { lo: dn(m - w).max(-1.0), hi: up(m + w).min(1.0) };
                }
            }
        }
    }
    Iv { lo: -1.0, hi: 1.0 }
}

fn trig(x: Iv, shift: i64) -> Iv {
    if !(x.lo.abs() <= TRIG_MAX && x.hi.abs() <= TRIG_MAX) || x.hi - x.lo > 6.5 {
        return Iv { lo: -1.0, hi: 1.0 };
    }
    let (a, b) = (trig_point(x.lo, shift), trig_point(x.hi, shift));
    let mut r = Iv { lo: a.lo.min(b.lo), hi: a.hi.max(b.hi) };
    if x.lo == x.hi {
        return a;
    }
    // every multiple k pi/2 that may lie in x: quotients with a margin beyond their rounding
    let tol = |q: f64| q.abs() * REL * 4.0 + REL;
    let (q0, q1) = (x.lo * std::f64::consts::FRAC_2_PI, x.hi * std::f64::consts::FRAC_2_PI);
    let (k0, k1) = ((q0 - tol(q0)).ceil() as i64, (q1 + tol(q1)).floor() as i64);
    let mut k = k0;
    while k <= k1 && k - k0 < 8 {
        match (k + shift).rem_euclid(4) {
            1 => r.hi = 1.0,
            3 => r.lo = -1.0,
            _ => {}
        }
        k += 1;
    }
    r
}

impl Iv {
    pub const ALL: Iv = Iv { lo: f64::NEG_INFINITY, hi: f64::INFINITY };
    pub const ZERO: Iv = Iv { lo: 0.0, hi: 0.0 };
    pub const ONE: Iv = Iv { lo: 1.0, hi: 1.0 };

    /// [lo, hi]; the whole line if an end is NaN or the ends are crossed.
    pub fn new(lo: f64, hi: f64) -> Iv {
        if lo <= hi && lo < f64::INFINITY && hi > f64::NEG_INFINITY {
            Iv { lo, hi }
        } else {
            Iv::ALL
        }
    }
    pub fn point(x: f64) -> Iv {
        Iv::new(x, x)
    }
    /// An enclosure of pi (the double below it and the next one).
    pub fn pi() -> Iv {
        Iv { lo: std::f64::consts::PI, hi: std::f64::consts::PI.next_up() }
    }
    /// The number a decimal literal such as "0.1" or "-3.5e-7" stands for.
    pub fn decimal(s: &str) -> Option<Iv> {
        let ok = s.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'+' | b'-' | b'.' | b'e' | b'E'));
        let v: f64 = if ok { s.parse().ok()? } else { return None };
        if !v.is_finite() {
            return None;
        }
        // an integer below 2^53 written without point or exponent is exact
        if v.abs() < 9007199254740992.0 && !s.contains(['.', 'e', 'E']) {
            return Some(Iv { lo: v, hi: v });
        }
        Some(Iv { lo: dn(v), hi: up(v) })
    }
    pub fn contains(self, x: f64) -> bool {
        self.lo <= x && x <= self.hi
    }
    /// hi - lo, rounded up.
    pub fn width(self) -> f64 {
        add_up(self.hi, -self.lo)
    }
    /// A double inside, near the middle.
    pub fn mid(self) -> f64 {
        let m = 0.5 * self.lo + 0.5 * self.hi;
        if m.is_nan() {
            0.0
        } else {
            m.max(self.lo).min(self.hi).clamp(f64::MIN, f64::MAX)
        }
    }
    /// max |x|.
    pub fn mag(self) -> f64 {
        self.lo.abs().max(self.hi.abs())
    }
    pub fn neg(self) -> Iv {
        Iv { lo: -self.hi, hi: -self.lo }
    }
    pub fn add(self, o: Iv) -> Iv {
        Iv { lo: add_dn(self.lo, o.lo), hi: add_up(self.hi, o.hi) }
    }
    pub fn sub(self, o: Iv) -> Iv {
        self.add(o.neg())
    }
    pub fn mul(self, o: Iv) -> Iv {
        let c = [(self.lo, o.lo), (self.lo, o.hi), (self.hi, o.lo), (self.hi, o.hi)];
        let mut r = Iv { lo: f64::INFINITY, hi: f64::NEG_INFINITY };
        for (a, b) in c {
            r.lo = r.lo.min(mul_dn(a, b));
            r.hi = r.hi.max(mul_up(a, b));
        }
        r
    }
    /// The quotients a/b with b != 0 (None if o is only the number 0).
    pub fn div(self, o: Iv) -> Option<Iv> {
        if !(self.lo <= self.hi && o.lo <= o.hi) {
            return Some(Iv::ALL); // not intervals
        }
        if o.lo == 0.0 && o.hi == 0.0 {
            return None;
        }
        if o.lo < 0.0 && o.hi > 0.0 {
            return Some(if self == Iv::ZERO { Iv::ZERO } else { Iv::ALL });
        }
        if self == Iv::ZERO {
            return Some(Iv::ZERO);
        }
        if o.hi <= 0.0 {
            return self.neg().div(o.neg());
        }
        // 0 <= o.lo, 0 < o.hi
        let q = |a: f64, b: f64| if b == f64::INFINITY { 0.0 } else { a / b };
        let lo = if self.lo >= 0.0 {
            dn(q(self.lo, o.hi)).max(0.0)
        } else if o.lo == 0.0 {
            f64::NEG_INFINITY
        } else {
            dn(q(self.lo, o.lo))
        };
        let hi = if self.hi <= 0.0 {
            up(q(self.hi, o.hi)).min(0.0)
        } else if o.lo == 0.0 {
            f64::INFINITY
        } else {
            up(q(self.hi, o.lo))
        };
        Some(Iv { lo, hi })
    }
    /// x^n; for n < 0 only the x != 0 count (None if there are none).  x^0 = 1.
    pub fn powi(self, n: i32) -> Option<Iv> {
        if n < 0 {
            // 1/x first: x^|n| may underflow where x^n is finite
            let r = Iv::ONE.div(self)?;
            return Some(r.powu(n.unsigned_abs()));
        }
        Some(self.powu(n as u32))
    }
    fn powu(self, n: u32) -> Iv {
        fn pw(x: f64, mut n: u32, m: fn(f64, f64) -> f64) -> f64 {
            // x >= 0
            let (mut r, mut b) = (1.0, x);
            loop {
                if n & 1 == 1 {
                    r = m(r, b);
                }
                n >>= 1;
                if n == 0 {
                    return r;
                }
                b = m(b, b);
            }
        }
        let low = |x: f64| pw(x, n, |a, b| mul_dn(a, b).max(0.0));
        let high = |x: f64| pw(x, n, mul_up);
        if n == 0 {
            Iv::ONE
        } else if self.lo >= 0.0 {
            Iv { lo: low(self.lo), hi: high(self.hi) }
        } else if n % 2 == 0 {
            if self.hi <= 0.0 {
                Iv { lo: low(-self.hi), hi: high(-self.lo) }
            } else {
                Iv { lo: 0.0, hi: high(self.mag()) }
            }
        } else if self.hi <= 0.0 {
            Iv { lo: -high(-self.lo), hi: -low(-self.hi) }
        } else {
            Iv { lo: -high(-self.lo), hi: high(self.hi) }
        }
    }
    /// The square roots of the x >= 0 (None if there are none).
    pub fn sqrt(self) -> Option<Iv> {
        if self.hi < 0.0 {
            return None;
        }
        let lo = if self.lo <= 0.0 { 0.0 } else { dn(self.lo.sqrt()) };
        let hi = if self.hi == 0.0 { 0.0 } else { up(self.hi.sqrt()) };
        Some(Iv { lo, hi })
    }
    pub fn exp(self) -> Iv {
        Iv { lo: exp_dn(self.lo), hi: exp_up(self.hi) }
    }
    /// The logarithms of the x > 0 (None if there are none).
    pub fn log(self) -> Option<Iv> {
        if self.hi <= 0.0 {
            return None;
        }
        Some(Iv { lo: log_dn(self.lo), hi: log_up(self.hi) })
    }
    /// x^a = exp(a log x) for x > 0, and 0^a = 0 for a > 0 (None if no x qualifies).
    pub fn powf(self, a: f64) -> Option<Iv> {
        if !a.is_finite() {
            return None;
        }
        if self.hi < 0.0 || (self.hi == 0.0 && a <= 0.0) {
            return None;
        }
        if self.hi == 0.0 {
            return Some(Iv::ZERO);
        }
        if a == 0.5 {
            return self.sqrt();
        }
        let l = Iv { lo: log_dn(self.lo), hi: log_up(self.hi) };
        let mut r = l.mul(Iv::point(a)).exp();
        if a > 0.0 && self.lo <= 0.0 {
            r.lo = 0.0;
        }
        Some(r)
    }
    pub fn sin(self) -> Iv {
        trig(self, 0)
    }
    pub fn cos(self) -> Iv {
        trig(self, 1)
    }
    pub fn abs(self) -> Iv {
        if self.lo >= 0.0 {
            self
        } else if self.hi <= 0.0 {
            self.neg()
        } else {
            Iv { lo: 0.0, hi: self.mag() }
        }
    }
}
