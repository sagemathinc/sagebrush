//! Independent checks of values of U, V, W, D and V_v and their derivatives, in integers: fixed point with a
//! few hundred fractional bits and more.  Nothing here is shared with the pack's src/.
//!
//! - `check`: the power series of the equation's even and odd solution about 0, summed again, with the values at 0
//!   (DLMF 12.2.6 - 12.2.9, 12.14.1, 12.14.2) from this crate's own Gamma function.  Computed at two precisions,
//!   which must agree.  Range: |x| <= 60, |a| <= 2000.  Where f or f' is 0 at an x other than 0 the two never agree in
//!   any digit, and the right value 0 is refused, too: D_2(+-1) = 0 (`hermite` takes it).
//! - `wronskian`: U V' - U' V = sqrt(2/pi) (12.2.10), W W_-' - W' W_- (12.14.3: 1 for W(a, x), W(a, -x)), from the
//!   values alone.
//! - `hermite`: D_n(x) as e^(-x^2/4) times a Hermite polynomial in exact integers.

use sagebrush_bigint::{BigInt, Sign};

/// The few things that BigInt itself lacks.
pub trait Int: Sized {
    fn zero() -> Self;
    fn is_zero(&self) -> bool;
    fn is_negative(&self) -> bool;
    fn abs(&self) -> Self;
    fn to_i64(&self) -> Option<i64>;
    /// (towards 0, to 2^-63 relative before the conversion)
    fn to_f64(&self) -> f64;
}
impl Int for BigInt {
    fn zero() -> Self {
        BigInt::from(0)
    }
    fn is_zero(&self) -> bool {
        self.sign() == Sign::NoSign
    }
    fn is_negative(&self) -> bool {
        self.sign() == Sign::Minus
    }
    fn abs(&self) -> Self {
        if self.is_negative() { -self } else { self.clone() }
    }
    fn to_i64(&self) -> Option<i64> {
        match (self.sign(), &self.to_u64_digits().1[..]) {
            (_, []) => Some(0),
            (s, [a]) => i64::try_from(*a).ok().map(|a| if s == Sign::Minus { -a } else { a }),
            _ => None,
        }
    }
    fn to_f64(&self) -> f64 {
        let k = bits(self).max(64) - 64;
        let v = (self.abs() >> k as u64).to_u64_digits().1.first().map_or(0.0, |&a| a as f64) * 2f64.powi(k.min(2000) as i32);
        if self.is_negative() { -v } else { v }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fun {
    U,
    V,
    W,
    D,
    Vv,
}

/// m 2^e for a double
fn dyadic(x: f64) -> (BigInt, i64) {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i64;
    let (m, e) = if ex == 0 { (b & ((1 << 52) - 1), -1074) } else { ((b & ((1 << 52) - 1)) | (1 << 52), ex - 1075) };
    (BigInt::from(if x < 0.0 { -(m as i64) } else { m as i64 }), e)
}
/// v 2^k, towards 0
fn sh(v: &BigInt, k: i64) -> BigInt {
    if k >= 0 {
        v << k as u64
    } else if v.is_negative() {
        -((-v) >> (-k) as u64)
    } else {
        v >> (-k) as u64
    }
}
fn bits(v: &BigInt) -> i64 {
    v.bits() as i64
}

/// Numbers with f fractional bits.
struct Fx {
    f: i64,
    ln2: BigInt,
    pi: BigInt,
}
type Z = (BigInt, BigInt);
impl Fx {
    fn new(f: i64) -> Fx {
        let mut s = Fx { f, ln2: BigInt::zero(), pi: BigInt::zero() };
        // log 2 = 2 atanh(1/3); pi = 16 atan(1/5) - 4 atan(1/239)
        let inv = |n: i64, alt: bool| {
            let mut t = (BigInt::from(1) << (f + 20) as u64) / BigInt::from(n);
            let (mut r, mut k) = (BigInt::zero(), 0i64);
            while !t.is_zero() {
                let u = &t / BigInt::from(2 * k + 1);
                r = if alt && k % 2 == 1 { r - u } else { r + u };
                t /= BigInt::from(n * n);
                k += 1;
            }
            r
        };
        s.ln2 = sh(&(inv(3, false) * BigInt::from(2)), -20);
        s.pi = sh(&(inv(5, true) * BigInt::from(16) - inv(239, true) * BigInt::from(4)), -20);
        s
    }
    fn of(&self, x: f64) -> BigInt {
        let (m, e) = dyadic(x);
        sh(&m, e + self.f)
    }
    fn mul(&self, a: &BigInt, b: &BigInt) -> BigInt {
        sh(&(a * b), -self.f)
    }
    fn div(&self, a: &BigInt, b: &BigInt) -> BigInt {
        (a << self.f as u64) / b
    }
    fn one(&self) -> BigInt {
        BigInt::from(1) << self.f as u64
    }
    /// log v, v > 0
    fn ln(&self, v: &BigInt) -> BigInt {
        // v = 2^k m, m in [1/2, 1), then square roots by halving: 2 atanh((m-1)/(m+1))
        let k = bits(v) - self.f;
        let m = sh(v, -k);
        // (m^(1/16) by four square roots)
        let mut r = m;
        for _ in 0..4 {
            r = sqrt(&(r << self.f as u64));
        }
        let s = self.div(&(&r - self.one()), &(&r + self.one()));
        let q = self.mul(&s, &s);
        let (mut t, mut a, mut j) = (s, BigInt::zero(), 1i64);
        while !t.is_zero() {
            a += &t / BigInt::from(j);
            t = self.mul(&t, &q);
            j += 2;
        }
        a * BigInt::from(32) + &self.ln2 * BigInt::from(k)
    }
    /// e^v = m 2^k
    fn exp(&self, v: &BigInt) -> (BigInt, i64) {
        let k = (v / &self.ln2).to_i64().unwrap_or(0);
        let r = sh(&(v - &self.ln2 * BigInt::from(k)), -8);
        let (mut t, mut s, mut j) = (self.one(), self.one(), 1i64);
        while !t.is_zero() {
            t = self.mul(&t, &r) / BigInt::from(j);
            s += &t;
            j += 1;
        }
        for _ in 0..8 {
            s = self.mul(&s, &s);
        }
        (s, k)
    }
    /// atan(y/x) for x > 0, y >= 0
    fn arg(&self, x: &BigInt, y: &BigInt) -> BigInt {
        // three times the half angle: tan(t/2) = y / (x + |z|)
        let (mut x, y) = (x.clone(), y.clone());
        for _ in 0..4 {
            let n = sqrt(&(&x * &x + &y * &y));
            x += n;
        }
        let t = self.div(&y, &x);
        let q = self.mul(&t, &t);
        let (mut u, mut a, mut j) = (t, BigInt::zero(), 0i64);
        while !u.is_zero() {
            let w = &u / BigInt::from(2 * j + 1);
            a = if j % 2 == 0 { a + w } else { a - w };
            u = self.mul(&u, &q);
            j += 1;
        }
        a * BigInt::from(16)
    }
    fn zmul(&self, a: &Z, b: &Z) -> Z {
        (sh(&(&a.0 * &b.0 - &a.1 * &b.1), -self.f), sh(&(&a.0 * &b.1 + &a.1 * &b.0), -self.f))
    }
    /// log |Gamma(x + iy)|, x > 0, y >= 0, by 5.5.1 and 5.11.1
    fn lgamma(&self, x: &BigInt, y: &BigInt) -> BigInt {
        let far = BigInt::from(self.f / 5 + 10) << self.f as u64;
        let (mut z, mut n2) = ((x.clone(), y.clone()), self.one());
        let mut l = BigInt::zero();
        while z.0 < far && z.1 < far {
            // |z|^2, multiplied up; its logarithm at the end
            n2 = self.mul(&n2, &(self.mul(&z.0, &z.0) + self.mul(&z.1, &z.1)));
            z.0 += self.one();
        }
        l -= sh(&self.ln(&n2), -1);
        let m2 = self.mul(&z.0, &z.0) + self.mul(&z.1, &z.1);
        let lz = (sh(&self.ln(&m2), -1), self.arg(&z.0, &z.1));
        let h = (&z.0 - sh(&self.one(), -1), z.1.clone());
        l += self.zmul(&h, &lz).0 - &z.0 + sh(&self.ln(&(&self.pi * BigInt::from(2))), -1);
        let iz = (self.div(&z.0, &m2), -self.div(&z.1, &m2));
        let i2 = self.zmul(&iz, &iz);
        let mut p = iz;
        for (k, (a, b)) in bernoulli().iter().enumerate() {
            let k = k as i64 + 1;
            let t = &p.0 * a / (b * BigInt::from(2 * k * (2 * k - 1)));
            l += &t;
            if p.0.abs().max(p.1.abs()) * a.abs() / (b * BigInt::from(2 * k)) < BigInt::from(1) {
                break;
            }
            p = self.zmul(&p, &i2);
        }
        l
    }
    /// 1/Gamma(v) = m 2^k
    fn rgamma(&self, v: &BigInt) -> (BigInt, i64) {
        // up to v + n >= 1
        let (mut v, mut q, mut k) = (v.clone(), self.one(), 0i64);
        while v < self.one() {
            q = self.mul(&q, &v);
            if q.is_zero() {
                return (q, 0);
            }
            let b = bits(&q) - self.f;
            q = sh(&q, -b);
            k += b;
            v += self.one();
        }
        let (m, e) = self.exp(&-self.lgamma(&v, &BigInt::zero()));
        (self.mul(&m, &q), k + e)
    }
}
fn sqrt(v: &BigInt) -> BigInt {
    if v.is_zero() {
        return v.clone();
    }
    let mut x = BigInt::from(1) << (bits(v) as u64).div_ceil(2);
    loop {
        let y = (&x + v / &x) >> 1u32;
        if y >= x {
            return x;
        }
        x = y;
    }
}
/// B_2, B_4, ... as fractions, from sum_j C(n + 1, j) B_j = 0
fn bernoulli() -> &'static [(BigInt, BigInt)] {
    static T: std::sync::OnceLock<Vec<(BigInt, BigInt)>> = std::sync::OnceLock::new();
    T.get_or_init(|| {
        let gcd = |mut a: BigInt, mut b: BigInt| {
            while !b.is_zero() {
                let r = &a % &b;
                a = b;
                b = r;
            }
            a.abs()
        };
        let mut b: Vec<(BigInt, BigInt)> = vec![(BigInt::from(1), BigInt::from(1))];
        for n in 1..=320i64 {
            if n > 1 && n % 2 == 1 {
                b.push((BigInt::zero(), BigInt::from(1)));
                continue;
            }
            let (mut p, mut q, mut c) = (BigInt::zero(), BigInt::from(1), BigInt::from(1));
            for (j, (x, y)) in b.iter().enumerate() {
                if !x.is_zero() {
                    p = &p * y + &c * x * &q;
                    q *= y;
                    let g = gcd(p.clone(), q.clone());
                    p /= &g;
                    q /= &g;
                }
                c = c * BigInt::from(n + 1 - j as i64) / BigInt::from(j as i64 + 1);
            }
            p = -p;
            q *= BigInt::from(n + 1);
            let g = gcd(p.clone(), q.clone());
            b.push((p / &g, q / &g));
        }
        b.into_iter().skip(2).step_by(2).collect()
    })
}

/// (f, f') = (m 2^e, n 2^e), and about how many bits of each are right (-1: 0 to within them)
type Two = (BigInt, BigInt, i64);

fn values(g: Fun, a: f64, x: f64, f: i64) -> Two {
    let s = Fx::new(f);
    let half = sh(&s.one(), -1);
    let mut av = s.of(a);
    if matches!(g, Fun::D | Fun::Vv) {
        av = -av - &half;
    }
    // the series: c_(k+1) (2k+2+o)(2k+1+o) = a c_k + s c_(k-1) / 4
    let xv = s.of(x);
    let (mx, ex) = dyadic(x);
    let x2 = sh(&(&mx * &mx), 2 * ex + f);
    let sum = |o: i64| {
        let (mut t0, mut t, mut y, mut d, mut k) = (BigInt::zero(), s.one(), s.one(), if o == 1 { s.one() } else { BigInt::zero() }, 0i64);
        let least = ((a.abs() + 1.0) * x * x + x.powi(4)).sqrt() as i64 + 2;
        loop {
            let q = sh(&(&x2 * &t0), -2);
            let q = if g == Fun::W { &av * &t - q } else { &av * &t + q };
            let u = sh(&q, -f) / BigInt::from((2 * k + 2 + o) * (2 * k + 1 + o));
            let next = s.mul(&u, &x2);
            y += &next;
            d += BigInt::from(2 * k + 2 + o) * if o == 1 { &next } else { &u };
            t0 = t;
            t = next;
            k += 1;
            if t.is_zero() && t0.is_zero() && u.is_zero() || k > least && bits(&t).max(bits(&t0)).max(bits(&u)) < 3 {
                return (y, d);
            }
        }
    };
    let ((e, e1), (o, o1)) = (sum(0), sum(1));
    let (e1, o) = (s.mul(&e1, &xv), s.mul(&o, &xv));
    // the values at 0: y0 = p 2^i, d0 = q 2^j
    let h = sh(&av, -1);
    let quarter = sh(&s.one(), -2);
    let pow2 = |v: &BigInt| s.exp(&s.mul(v, &s.ln2));
    let root = |v: &BigInt| sqrt(&(v << f as u64));
    let ((p, i), (q, j)) = match g {
        Fun::U | Fun::D => {
            let r = root(&s.pi);
            let ((a, i), (b, j)) = (s.rgamma(&(&h + &quarter * BigInt::from(3))), pow2(&-(&h + &quarter)));
            let ((c, k), (d, l)) = (s.rgamma(&(&h + &quarter)), pow2(&(&quarter - &h)));
            ((s.mul(&s.mul(&a, &b), &r), i + j), (-s.mul(&s.mul(&c, &d), &r), k + l))
        }
        Fun::V | Fun::Vv => {
            let three = &quarter * BigInt::from(3);
            let ((a, i), (b, j), (c, k)) = (s.rgamma(&(&three - &h)), s.rgamma(&(&h + &quarter)), pow2(&(&h + &quarter)));
            let y = (s.mul(&s.mul(&s.mul(&a, &a), &b), &s.mul(&c, &s.pi)), 2 * i + j + k);
            let ((a, i), (b, j), (c, k)) = (s.rgamma(&(&quarter - &h)), s.rgamma(&(&h + &three)), pow2(&(&h + &three)));
            (y, (s.mul(&s.mul(&s.mul(&a, &a), &b), &s.mul(&c, &s.pi)), 2 * i + j + k))
        }
        Fun::W => {
            let y = h.abs();
            // log W(a, 0) = (log |Gamma(1/4 + iy)| - log |Gamma(3/4 + iy)|) / 2 - 3/4 log 2
            let l = sh(&(s.lgamma(&quarter, &y) - s.lgamma(&(&quarter * BigInt::from(3)), &y)), -1) - &s.ln2 * BigInt::from(3) / BigInt::from(4);
            let ((a, i), (b, j)) = (s.exp(&l), s.exp(&-l));
            ((a, i), (-b, j - 1))
        }
    };
    let top = i.max(j);
    let (p, q) = (sh(&p, i - top), sh(&q, j - top));
    let y = &p * &e + &q * &o;
    let d = &p * &e1 + &q * &o1;
    // (errors: a few units in the last place of each factor, times the largest numbers met)
    let _ = bits(&e);
    (y, d, top - 2 * f)
}

fn near(v: f64, m: &BigInt, e: i64, ulps: u64) -> Result<(), String> {
    // |v - m 2^e| <= ulps 2^-53 |m 2^e|; an exact 0 is only 0
    if m.is_zero() {
        return if v == 0.0 { Ok(()) } else { Err("not 0".into()) };
    }
    let (n, k) = dyadic(v);
    let lo = e.min(k);
    if (e - lo).max(k - lo) > 200_000 {
        return Err("far off".into());
    }
    let (n, m) = (n << (k - lo) as u64, m << (e - lo) as u64);
    let d = (&n - &m).abs();
    // (a subnormal value: right to its last unit)
    let sub = if v.abs() < f64::MIN_POSITIVE && lo <= -1074 { BigInt::from(1) << (-1074 - lo) as u64 } else { BigInt::zero() };
    if (d.clone() << 53u32) <= m.abs() * BigInt::from(ulps) + (sub << 53u32) {
        Ok(())
    } else {
        Err("wrong value".into())
    }
}

/// f and f' at (a, x) as integers times 2^e, found the same at two precisions to 90 bits.
pub fn reference(g: Fun, a: f64, x: f64) -> Result<(BigInt, BigInt, i64), String> {
    if !(x.abs() <= 60.0 && a.abs() <= 2000.0) {
        return Err("outside the check's range".into());
    }
    let mut f = 256i64;
    // (arguments far below 1 need their own bits)
    for t in [a, x] {
        if t != 0.0 && t.abs() < 1e-8 {
            f += 64 - 2 * dyadic(t).1.max(-1100).min(0) / if t.abs() > 1e-30 { 2 } else { 1 };
        }
    }
    let mut last: Option<Two> = None;
    while f < 40_000 {
        let v = values(g, a, x, f);
        if let Some(w) = &last {
            let same = |p: &BigInt, q: &BigInt| {
                let lo = v.2.min(w.2);
                let (p, q) = (p << (v.2 - lo) as u64, q << (w.2 - lo) as u64);
                ((&p - &q).abs() << 90u32) <= p.abs()
            };
            if same(&v.0, &w.0) && same(&v.1, &w.1) {
                return Ok(v);
            }
        }
        last = Some(v);
        f = f * 3 / 2;
    }
    Err("no two precisions agree".into())
}

/// |v - m 2^e| <= err ?   and |v - m 2^e| in units of 2^-53 |m 2^e|
/// (false for a v or an err that is not finite.)
pub fn distance(v: f64, err: f64, m: &BigInt, e: i64) -> (bool, f64) {
    if !v.is_finite() || !err.is_finite() {
        return (false, f64::INFINITY);
    }
    let ((n, k), (r, j)) = (dyadic(v), dyadic(err));
    let lo = e.min(k).min(j);
    if e.max(k).max(j) - lo > 200_000 {
        return (false, f64::INFINITY);
    }
    let (n, m, r) = (n << (k - lo) as u64, m << (e - lo) as u64, r << (j - lo) as u64);
    let d = (&n - &m).abs();
    let u = if m.is_zero() { if d.is_zero() { 0.0 } else { f64::INFINITY } } else { ((d.clone() << 83u32) / m.abs()).to_f64() / 1073741824.0 };
    (d <= r, u)
}

/// The doubles y, d as f and f' at (a, x), each to `ulps` units of 2^-53 relative.
pub fn check(g: Fun, a: f64, x: f64, y: f64, d: f64, ulps: u64) -> Result<(), String> {
    if !y.is_finite() || !d.is_finite() {
        return Err("not finite".into());
    }
    let (p, q, e) = reference(g, a, x)?;
    near(y, &p, e, ulps).map_err(|m| format!("f: {m}"))?;
    near(d, &q, e, ulps).map_err(|m| format!("f': {m}"))
}

/// f1 f2' - f1' f2 against sqrt(2/pi) (`uv`) or -1 (W(a, x) with W(a, -x): the second pair is W and W' at -x):
/// the difference is at most `ulps` 2^-53 times the larger product.  (It cannot see a factor that one function has
/// too much and the other one too little.)
pub fn wronskian(uv: bool, f1: (f64, f64), f2: (f64, f64), ulps: u64) -> Result<(), String> {
    if ![f1.0, f1.1, f2.0, f2.1].iter().all(|v| v.is_finite()) {
        return Err("not finite".into());
    }
    let prod = |a: f64, b: f64| {
        let ((m, e), (n, k)) = (dyadic(a), dyadic(b));
        sh(&(m * n), e + k + 2200)
    };
    // (d/dx W(a, -x) = -W'(a, -x))
    let (p, q) = (prod(f1.0, f2.1), prod(f1.1, f2.0));
    let w = if uv { &p - &q } else { -&p - &q };
    let want = if uv {
        let s = Fx::new(2200);
        sqrt(&((s.div(&(s.one() * BigInt::from(2)), &s.pi)) << 2200u32))
    } else {
        BigInt::from(1) << 2200u32
    };
    let big = p.abs().max(q.abs());
    if ((w - want).abs() << 53u32) <= big * BigInt::from(ulps) { Ok(()) } else { Err("wrong Wronskian".into()) }
}

/// D_n(x) = e^(-x^2/4) He_n(x) and its derivative (n He_(n-1) - x He_n / 2) e^(-x^2/4), the polynomials exactly.
pub fn hermite(n: u32, x: f64, y: f64, d: f64, ulps: u64) -> Result<(), String> {
    if n > 1000 || !(x.abs() <= 40.0) || x != 0.0 && x.abs() < 1e-10 || !y.is_finite() || !d.is_finite() {
        return Err("outside the check's range".into());
    }
    // (0 without the exponent -1074 of its double, which would make the numbers below needlessly long)
    let (m, e) = if x == 0.0 { (BigInt::zero(), 0) } else { dyadic(x) };
    // x = m 2^-t; h_k = He_k(x) 2^(k t)
    let t = -e;
    let (m, t) = if t < 0 { (m << (-t) as u64, 0) } else { (m, t) };
    let (mut a, mut b) = (BigInt::zero(), BigInt::from(1));
    for k in 0..n as i64 {
        let c = &m * &b - ((BigInt::from(k) * &a) << (2 * t) as u64);
        a = b;
        b = c;
    }
    // 2^(n t) and 2^((n+1) t + 1) times
    let n = n as i64;
    let q = (BigInt::from(2 * n) * &a << (2 * t) as u64) - &m * &b;
    let s = Fx::new(400);
    let (g, k) = s.exp(&-sh(&(&m * &m), 400 - 2 * t - 2));
    near(y, &(&b * &g), k - 400 - n * t, ulps).map_err(|m| format!("f: {m}"))?;
    near(d, &(&q * &g), k - 400 - (n + 1) * t - 1, ulps).map_err(|m| format!("f': {m}"))
}
