//! Double-double numbers: hi + lo with |lo| <= ulp(hi)/2. Sums and products after Shewchuk (Theorems 6, 7, 17, 18);
//! exp, log, sin, cos and log Gamma are made from them. No fused operation is used, so + - * / give the same bits
//! everywhere. Relative errors are about 2^-100; that is measured (dd_tests.rs), not proved.

use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dd {
    pub hi: f64,
    pub lo: f64,
}

pub const fn dd(hi: f64, lo: f64) -> Dd {
    Dd { hi, lo }
}

/// a + b exactly.
pub fn two_sum(a: f64, b: f64) -> Dd {
    let s = a + b;
    let t = s - a;
    dd(s, (a - (s - t)) + (b - t))
}

/// The same for |a| >= |b| or a = 0.
fn quick(a: f64, b: f64) -> Dd {
    let s = a + b;
    dd(s, b - (s - a))
}

fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a; // 2^27 + 1
    let h = c - (c - a);
    (h, a - h)
}

/// a b exactly, for |a|, |b| < 2^990 and |a b| in [2^-960, 2^1020].
pub fn two_prod(a: f64, b: f64) -> Dd {
    let p = a * b;
    let ((ah, al), (bh, bl)) = (split(a), split(b));
    dd(p, al * bl - (((p - ah * bh) - al * bh) - ah * bl))
}

impl From<f64> for Dd {
    fn from(x: f64) -> Dd {
        dd(x, 0.0)
    }
}

impl std::ops::Neg for Dd {
    type Output = Dd;
    fn neg(self) -> Dd {
        dd(-self.hi, -self.lo)
    }
}

impl std::ops::Add for Dd {
    type Output = Dd;
    fn add(self, o: Dd) -> Dd {
        let s = two_sum(self.hi, o.hi);
        let t = two_sum(self.lo, o.lo);
        let v = quick(s.hi, s.lo + t.hi);
        quick(v.hi, v.lo + t.lo)
    }
}

impl std::ops::Sub for Dd {
    type Output = Dd;
    fn sub(self, o: Dd) -> Dd {
        self + -o
    }
}

impl std::ops::Mul for Dd {
    type Output = Dd;
    fn mul(self, o: Dd) -> Dd {
        let p = two_prod(self.hi, o.hi);
        quick(p.hi, p.lo + (self.hi * o.lo + self.lo * o.hi))
    }
}

impl std::ops::Div for Dd {
    type Output = Dd;
    fn div(self, o: Dd) -> Dd {
        let q = self.hi / o.hi;
        let r = self - o * Dd::from(q);
        let q2 = r.hi / o.hi;
        let r = r - o * Dd::from(q2);
        quick(q, q2) + Dd::from(r.hi / o.hi)
    }
}

/// x 2^k, rounded once.
pub fn ldexp(mut x: f64, mut k: i64) -> f64 {
    let pow = |k: i64| f64::from_bits(((k + 1023) as u64) << 52);
    while k > 1023 && x.is_finite() && x != 0.0 {
        x *= pow(1023);
        k -= 1023;
    }
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    if k < -1022 {
        // bring x near 1 first, so that only the last product rounds
        let (m, e) = frexp(x);
        let t = e.saturating_add(k);
        if t < -1080 {
            return 0.0 * x;
        }
        // m 2^-60 and 2^(t + 60) are normal
        return if t >= -1021 { m * pow(t) } else { m * pow(-60) * pow(t + 60) };
    }
    x * pow(k)
}

/// x = m 2^e with 1/2 <= |m| < 1, for a finite x other than 0.
pub fn frexp(x: f64) -> (f64, i64) {
    let (y, s) = if x.abs() < f64::MIN_POSITIVE { (x * 18014398509481984.0, 54) } else { (x, 0) };
    let b = y.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    (f64::from_bits((b & !(0x7ff << 52)) | (1022 << 52)), e - 1022 - s)
}

pub const LN2: [f64; 3] = [
    f64::from_bits(0x3fe62e42fefa39ef),
    f64::from_bits(0x3c7abc9e3b39803f),
    f64::from_bits(0x3907b57a079a1934),
];
pub const PI: [f64; 3] = [
    f64::from_bits(0x400921fb54442d18),
    f64::from_bits(0x3ca1a62633145c07),
    f64::from_bits(0xb92f1976b7ed8fbc),
];

pub fn inverse_factorials() -> &'static [Dd; 32] {
    static T: OnceLock<[Dd; 32]> = OnceLock::new();
    T.get_or_init(|| {
        let mut t = [Dd::from(1.0); 32];
        for i in 1..32 {
            t[i] = t[i - 1] / Dd::from(i as f64);
        }
        t
    })
}

impl Dd {
    /// x 2^k for results that stay normal.
    pub fn scale(self, k: i64) -> Dd {
        dd(ldexp(self.hi, k), ldexp(self.lo, k))
    }

    /// e^x = m 2^k for |x| <= 2^40, 1/2 < m < 2.
    pub fn exp_split(self) -> (Dd, i64) {
        let k = (self.hi / LN2[0]).round();
        // k has at most 41 bits: the three products are exact
        let r = self - two_prod(k, LN2[0]) - two_prod(k, LN2[1]) - Dd::from(k * LN2[2]);
        let r = dd(r.hi / 512.0, r.lo / 512.0);
        let f = inverse_factorials();
        // e^r - 1, |r| < 0.00068: the ninth term is below 2^-112 of the first
        let mut p = f[8];
        for j in (1..8).rev() {
            p = p * r + f[j];
        }
        p = p * r;
        for _ in 0..9 {
            p = dd(2.0 * p.hi, 2.0 * p.lo) + p * p;
        }
        (Dd::from(1.0) + p, k as i64)
    }

    /// log x for x > 0, also for subnormal x.
    pub fn ln(self) -> Dd {
        if self.hi == 1.0 && self.lo == 0.0 {
            return Dd::from(0.0);
        }
        let (_, e) = frexp(self.hi);
        let m = self.scale(-e);
        let y = m.hi.ln();
        let (p, k) = Dd::from(-y).exp_split();
        let r = m * p.scale(k) - Dd::from(1.0); // about 2^-52
        let c = r - dd(0.5 * r.hi * r.hi, 0.0);
        let l = Dd::from(y) + c;
        if e == 0 {
            return l;
        }
        let e = e as f64;
        two_prod(e, LN2[0]) + (two_prod(e, LN2[1]) + Dd::from(e * LN2[2]) + l)
    }

    /// log(1 + x) for x >= -1/2, with a small relative error also near 0.
    pub fn ln_1p(self) -> Dd {
        if self.hi.abs() > 0.05 {
            return (Dd::from(1.0) + self).ln();
        }
        if self.hi.abs() < 1e-34 {
            return self;
        }
        // 2 atanh(t), t = x/(2 + x)
        let t = self / (Dd::from(2.0) + self);
        let t2 = t * t;
        let mut s = Dd::from(0.0);
        for j in (0..12).rev() {
            s = s * t2 + Dd::from(1.0) / Dd::from((2 * j + 1) as f64);
        }
        s * t * Dd::from(2.0)
    }

    /// atan x for a double x.
    pub fn atan(x: Dd) -> Dd {
        let g = x.hi.atan();
        let (s, c) = Dd::from(g).sin_cos();
        // tan(atan x - g), about 2^-53 at most: its cube doesn't count
        Dd::from(g) + (x * c - s) / (c + x * s)
    }

    /// (sin x, cos x) for |x| <= 2^20 (absolute error; also a small relative one of sin for |x| <= 0.7).
    pub fn sin_cos(self) -> (Dd, Dd) {
        let n = (self.hi / (0.5 * PI[0])).round();
        let h = 0.5 * n;
        let r = self - two_prod(h, PI[0]) - two_prod(h, PI[1]) - Dd::from(h * PI[2]);
        let f = inverse_factorials();
        let r2 = -(r * r);
        let (mut s, mut c) = (f[27], f[28]);
        for j in (0..13).rev() {
            s = s * r2 + f[2 * j + 1];
            c = c * r2 + f[2 * j + 2];
        }
        let s = s * r;
        let c = c * r2 + Dd::from(1.0);
        match (n as i64).rem_euclid(4) {
            0 => (s, c),
            1 => (c, -s),
            2 => (-s, -c),
            _ => (-c, s),
        }
    }

    pub fn sqrt(self) -> Dd {
        if self.hi <= 0.0 {
            return Dd::from(0.0);
        }
        let y = self.hi.sqrt();
        let r = self - two_prod(y, y);
        quick(y, r.hi / (2.0 * y))
    }
}

/// B_2k = N/D, k = 1..16 (dd_tests.rs compares them with the engine's).
pub const BERNOULLI: [(f64, f64); 16] = [
    (1.0, 6.0),
    (-1.0, 30.0),
    (1.0, 42.0),
    (-1.0, 30.0),
    (5.0, 66.0),
    (-691.0, 2730.0),
    (7.0, 6.0),
    (-3617.0, 510.0),
    (43867.0, 798.0),
    (-174611.0, 330.0),
    (854513.0, 138.0),
    (-236364091.0, 2730.0),
    (8553103.0, 6.0),
    (-23749461029.0, 870.0),
    (8615841276005.0, 14322.0),
    (-7709321041217.0, 510.0),
];

struct Stirling {
    c: [Dd; 16],
    half_ln_2pi: Dd,
}

fn stirling() -> &'static Stirling {
    static T: OnceLock<Stirling> = OnceLock::new();
    T.get_or_init(|| {
        let mut c = [Dd::from(0.0); 16];
        for (j, (n, d)) in BERNOULLI.iter().enumerate() {
            let k = 2.0 * (j as f64 + 1.0);
            c[j] = Dd::from(*n) / Dd::from(d * k * (k - 1.0));
        }
        let l = dd(2.0 * PI[0], 2.0 * PI[1]).ln();
        Stirling { c, half_ln_2pi: dd(0.5 * l.hi, 0.5 * l.lo) }
    })
}

/// log Gamma(z) for z > 0 (DLMF 5.11.1 after shifting z to 24 or more). Infinite if it is above the doubles,
/// NaN for z <= 0.
pub fn ln_gamma(z: Dd) -> Dd {
    if z.hi.is_nan() || z.hi <= 0.0 {
        return Dd::from(f64::NAN);
    }
    if z.hi > 2f64.powi(900) {
        // z (log z - 1); the rest is below 2^-880 of it
        let t = dd(z.hi * 2f64.powi(-200), z.lo * 2f64.powi(-200)) * (z.ln() - Dd::from(1.0));
        let hi = t.hi * 2f64.powi(200);
        return if hi.is_finite() { dd(hi, t.lo * 2f64.powi(200)) } else { dd(f64::INFINITY, 0.0) };
    }
    if z.hi < 1.0 {
        return ln_gamma(z + Dd::from(1.0)) - z.ln();
    }
    let s = stirling();
    let (mut y, mut p) = (z, Dd::from(1.0));
    while y.hi < 24.0 {
        p = p * y;
        y = y + Dd::from(1.0);
    }
    let l = y.ln();
    let mut r = (y - Dd::from(0.5)) * l - y + s.half_ln_2pi;
    if y.hi < 1e33 {
        let i = Dd::from(1.0) / y;
        let i2 = i * i;
        let terms = if y.hi < 1000.0 { 16 } else { 5 };
        let mut t = s.c[terms - 1];
        for j in (0..terms - 1).rev() {
            t = t * i2 + s.c[j];
        }
        r = r + t * i;
    }
    if p.hi == 1.0 {
        r
    } else {
        r - p.ln()
    }
}
