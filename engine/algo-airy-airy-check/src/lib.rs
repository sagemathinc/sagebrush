//! An independent check of values of the Airy functions: everything is summed from the power series about 0 in fixed point (integers
//! times 2^-P), so nothing of the pack's methods (asymptotic series, trapezoidal rule, connection formulas, double-double, balls) is used.
//! With f'' = z f: f = sum f_k, f_k = f_(k-1) z^3/((3k-1)(3k)), g = sum g_k, g_0 = z, g_k = g_(k-1) z^3/((3k)(3k+1)),
//! Ai = c1 f - c2 g, Bi = sqrt 3 (c1 f + c2 g) (DLMF 9.4.1-9.4.4). The two constants come from the Wronskian and one integral of the
//! same series, not from a Gamma function: see `constants`.
//! `verify` and the others compare claimed values and bounds with the sums; |z| <= 60. `verify_zero` finds the zero by itself.
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

#[derive(Clone, Debug, PartialEq)]
pub enum Refusal {
    /// The argument is outside what this check can do.
    Range,
    /// A claimed value or bound is NaN, or a bound is negative or infinite.
    NotANumber,
    /// The value of this number (0, 1, ...: Ai, Ai', Bi, Bi'; complex: two parts each) is further from the truth than its bound.
    Wrong(usize),
    /// A claimed zero has another index.
    Index,
}

type Z = (BigInt, BigInt);

fn isqrt(n: &BigInt) -> BigInt {
    // Newton's iteration from above: x -> (x + n/x)/2 decreases until floor(sqrt n)
    if n.is_zero() {
        return n.clone();
    }
    let mut x = BigInt::one() << (n.bits() / 2 + 1);
    loop {
        let y = (&x + n / &x) >> 1u64;
        if y >= x {
            return x;
        }
        x = y;
    }
}
fn big(n: i64) -> BigInt {
    BigInt::from(n)
}

/// x 2^p, rounded towards 0
fn dyadic(x: f64, p: i64) -> BigInt {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let m = (b & ((1 << 52) - 1)) | if e > 0 { 1 << 52 } else { 0 };
    let s = e.max(1) - 1075 + p;
    let m = BigInt::from(m);
    let m = if s >= 0 { m << s as u64 } else { m >> (-s) as u64 };
    if x < 0.0 { -m } else { m }
}

/// Fixed-point numbers with p fractional bits; every product and quotient is rounded down, an error below one unit.
struct Fix {
    p: u64,
}

/// f, f', g, g', int f, int g
type Sums = [Z; 6];

impl Fix {
    /// 1200 bits hold every double (at least 2^-1074) exactly; the rest covers the growth of rounding errors by at most e^(2 zeta + 3 |z|) <= 2^(...),
    /// with zeta = (2/3) |z|^(3/2), and by fewer than 2^40 of them. What is left is below 2^-1100.
    fn new(r: f64) -> Fix {
        Fix { p: 1240 + (2.0 * r * r.sqrt() + 5.0 * r) as u64 }
    }
    fn mul(&self, a: &BigInt, b: &BigInt) -> BigInt {
        (a * b) >> self.p
    }
    fn cmul(&self, a: &Z, b: &Z) -> Z {
        (((&a.0 * &b.0) - (&a.1 * &b.1)) >> self.p, ((&a.0 * &b.1) + (&a.1 * &b.0)) >> self.p)
    }
    fn sums(&self, z: &Z) -> Sums {
        let over = |t: &Z, n: i64| (&t.0 / big(n), &t.1 / big(n));
        let times = |t: &Z, n: i64| (&t.0 * big(n), &t.1 * big(n));
        let z2 = self.cmul(z, z);
        let z3 = self.cmul(&z2, z);
        let one = (BigInt::one() << self.p, BigInt::zero());
        // a = f_k, b = g_k/z; the six sums are formed from a, a z^2, b, b z at the end
        let (mut a, mut b) = (one.clone(), one);
        let zero = || (BigInt::zero(), BigInt::zero());
        let mut s: [Z; 6] = [zero(), zero(), zero(), zero(), zero(), zero()];
        let size = ((z3.0.abs() + z3.1.abs()) >> self.p).to_i64().unwrap_or(i64::MAX / 4);
        let mut k = 0i64;
        loop {
            for (s, t) in s.iter_mut().zip([a.clone(), over(&a, 3 * k + 2), b.clone(), times(&b, 3 * k + 1), over(&a, 3 * k + 1), over(&b, 3 * k + 2)]) {
                s.0 = &s.0 + &t.0;
                s.1 = &s.1 + &t.1;
            }
            k += 1;
            a = over(&self.cmul(&a, &z3), (3 * k - 1) * (3 * k));
            b = over(&self.cmul(&b, &z3), (3 * k) * (3 * k + 1));
            // (from 9 k^2 > 2 |z|^3 + 9 on the terms fall by nearly a half at least, down to 0 or -1 units)
            if 9 * k * k > 2 * size + 30 && a.0.bits() + a.1.bits() + b.0.bits() + b.1.bits() <= 4 {
                break;
            }
        }
        [s[0].clone(), self.cmul(&s[1], &z2), self.cmul(&s[2], z), s[3].clone(), self.cmul(&s[4], z), self.cmul(&s[5], &z2)]
    }
    /// pi = 48 arctan(1/18) + 32 arctan(1/57) - 20 arctan(1/239) (Gauss)
    fn pi(&self) -> BigInt {
        let atan = |n: i64| {
            let mut t = (BigInt::one() << self.p) / big(n);
            let (mut s, mut k) = (t.clone(), 1i64);
            while !t.is_zero() {
                t = t / big(-n * n);
                s = s + &t / big(2 * k + 1);
                k += 1;
            }
            s
        };
        atan(18) * big(48) + atan(57) * big(32) - atan(239) * big(20)
    }
    fn sqrt3(&self) -> BigInt {
        isqrt(&(big(3) << (2 * self.p)))
    }
    /// c1 = Ai(0), c2 = -Ai'(0): from c1 c2 = 1/(2 pi sqrt 3) (the Wronskian at 0, DLMF 9.2.7) and c1/c2 = lim g/f on the positive axis,
    /// since Ai = c1 f - c2 g tends to 0 there: 0 < g/f - c1/c2 = -Ai/(c2 f) at X, below e^(-2 zeta) up to a small factor.
    fn constants(&self) -> (BigInt, BigInt) {
        // zeta(X) > 0.35 p
        let x = (0.55 * self.p as f64).powf(2.0 / 3.0).ceil() as i64 + 2;
        let q = Fix { p: self.p + 40 + (1.0 * self.p as f64) as u64 };
        let s = q.sums(&(big(x) << q.p, BigInt::zero()));
        let ratio = ((&s[2].0 << q.p) / &s[0].0) >> (q.p - self.p); // c1/c2
        let product = (BigInt::one() << (3 * self.p)) / (self.pi() * big(2) * self.sqrt3() >> self.p) >> self.p; // c1 c2
        let c1 = isqrt(&(&product * &ratio));
        let c2 = (product << self.p) / &c1;
        (c1, c2)
    }
}

/// Ai, Ai', Bi, Bi' at z = x + iy (|z| <= 60), then int_0^z Ai and int_0^z Bi, times 2^p, and p.
fn values(x: f64, y: f64) -> Option<([Z; 6], u64)> {
    let r = x.hypot(y);
    if !(r <= 60.0) {
        return None;
    }
    let q = Fix::new(r);
    Some((at(&q, &(dyadic(x, q.p as i64), dyadic(y, q.p as i64))), q.p))
}

/// The same six at a fixed-point z of at most the size q was made for.
fn at(q: &Fix, z: &Z) -> [Z; 6] {
    let s = q.sums(z);
    let (c1, c2) = cached(q);
    let r3 = q.sqrt3();
    let mix = |f: &Z, g: &Z| -> (Z, Z) {
        let (a, b) = ((q.mul(&f.0, &c1), q.mul(&f.1, &c1)), (q.mul(&g.0, &c2), q.mul(&g.1, &c2)));
        ((&a.0 - &b.0, &a.1 - &b.1), (q.mul(&(&a.0 + &b.0), &r3), q.mul(&(&a.1 + &b.1), &r3)))
    };
    let ((ai, bi), (aip, bip), (ia, ib)) = (mix(&s[0], &s[2]), mix(&s[1], &s[3]), mix(&s[4], &s[5]));
    [ai, aip, bi, bip, ia, ib]
}

/// The constants to 2^-2500, once per thread, cut to q's bits.
fn cached(q: &Fix) -> (BigInt, BigInt) {
    thread_local!(static C: std::cell::OnceCell<(BigInt, BigInt)> = const { std::cell::OnceCell::new() });
    const P: u64 = 2700;
    C.with(|c| {
        let (a, b) = c.get_or_init(|| Fix { p: P }.constants());
        (a >> (P - q.p), b >> (P - q.p))
    })
}

/// |v 2^p - t| <= e 2^p, with 2^-1090 for the errors made here
fn within(v: f64, e: f64, t: &BigInt, p: u64) -> Result<bool, Refusal> {
    if v.is_nan() || !(e >= 0.0) {
        return Err(Refusal::NotANumber);
    }
    let slack = BigInt::one() << (p - 1090);
    if v.is_infinite() {
        return Ok(t.is_negative() == (v < 0.0) && t.abs() + slack >= dyadic(f64::MAX, p as i64));
    }
    if e.is_infinite() {
        return Err(Refusal::NotANumber); // (a finite value with no bound says nothing)
    }
    Ok((dyadic(v, p as i64) - t).abs() <= dyadic(e, p as i64) + slack)
}

/// Do Ai, Ai', Bi, Bi' at the real x lie within e of v?
pub fn verify_real(x: f64, v: [f64; 4], e: [f64; 4]) -> Result<(), Refusal> {
    let (t, p) = values(x, 0.0).ok_or(Refusal::Range)?;
    for j in 0..4 {
        if !within(v[j], e[j], &t[j].0, p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}

/// The same at x + iy, real and imaginary parts in turn.
pub fn verify(x: f64, y: f64, v: [f64; 8], e: [f64; 8]) -> Result<(), Refusal> {
    let (t, p) = values(x, y).ok_or(Refusal::Range)?;
    for j in 0..8 {
        let w = if j % 2 == 0 { &t[j / 2].0 } else { &t[j / 2].1 };
        if !within(v[j], e[j], w, p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}

/// (int_0^x Ai, int_0^x Bi, int_0^x Ai(-t), int_0^x Bi(-t))
pub fn verify_integrals(x: f64, v: [f64; 4], e: [f64; 4]) -> Result<(), Refusal> {
    let ((a, p), (b, _)) = (values(x, 0.0).ok_or(Refusal::Range)?, values(-x, 0.0).ok_or(Refusal::Range)?);
    for (j, t) in [a[4].0.clone(), a[5].0.clone(), -&b[4].0, -&b[5].0].iter().enumerate() {
        if !within(v[j], e[j], t, p)? {
            return Err(Refusal::Wrong(j));
        }
    }
    Ok(())
}

/// Does the k-th zero of function `which` (0..3: Ai, Ai', Bi, Bi') lie within e of x, and the other function of the pair there within ve of v?
/// The zero is calculated here without the claim: by its index, counting changes of sign from 0 on a grid finer than the zeros' gaps, then
/// bisection and Newton's steps, and proved by the signs beside the result. So any finite e and ve can be asked. Zeros down to -60.
pub fn verify_zero(which: usize, k: u64, x: f64, e: f64, v: f64, ve: f64) -> Result<(), Refusal> {
    if which > 3 || k == 0 || !(x.abs() <= 60.0) {
        return Err(Refusal::Range);
    }
    if !(e >= 0.0 && e < f64::INFINITY && ve >= 0.0 && ve < f64::INFINITY) || !v.is_finite() {
        return Err(Refusal::NotANumber);
    }
    // (as far as the claim reaches, in whole numbers, so that several claims about one zero share its calculation)
    let reach = (x.abs() + e).ceil().min(59.0) + 1.0;
    let q = Fix::new(reach + 0.5);
    let p = q.p as i64;
    let known = kth_zero(&q, which, k, reach)?;
    // (root is good to 2^-1000, the value there to the square of that)
    let slack = || BigInt::one() << (q.p - 990);
    let (x, e) = (dyadic(x, p), dyadic(e, p) + slack());
    let Some((_, value)) = known.filter(|(root, _)| (&x - root).abs() <= e) else {
        // another zero there? (a claim with the wrong index), else none
        let sign = |x: BigInt| at(&q, &(x, BigInt::zero()))[which].0.is_negative();
        let inside = |x: &BigInt| x.abs() <= dyadic(reach + 0.5, p);
        let (a, b) = (&x - &e, &x + &e);
        return Err(if inside(&a) && inside(&b) && sign(a) != sign(b) { Refusal::Index } else { Refusal::Wrong(0) });
    };
    if (dyadic(v, p) - value).abs() > dyadic(ve, p) + slack() { Err(Refusal::Wrong(1)) } else { Ok(()) }
}

type Known = Option<(BigInt, BigInt)>;

/// The k-th zero and the other function's value there; None if it is below -reach.
fn kth_zero(q: &Fix, which: usize, k: u64, reach: f64) -> Result<Known, Refusal> {
    use std::{cell::RefCell, collections::BTreeMap};
    thread_local!(static SEEN: RefCell<BTreeMap<(usize, u64, u64), Known>> = const { RefCell::new(BTreeMap::new()) });
    let key = (which, k, reach as u64);
    if let Some(v) = SEEN.with(|s| s.borrow().get(&key).cloned()) {
        return Ok(v);
    }
    let v = find_zero(q, which, k, reach)?;
    SEEN.with(|s| s.borrow_mut().insert(key, v.clone()));
    Ok(v)
}

fn find_zero(q: &Fix, which: usize, k: u64, reach: f64) -> Result<Known, Refusal> {
    let p = q.p as i64;
    let both = |x: &BigInt| -> (BigInt, BigInt) {
        let t = at(q, &(x.clone(), BigInt::zero()));
        (t[which].0.clone(), t[which ^ 1].0.clone())
    };
    // gaps between zeros are above pi/(2 sqrt|x|) (Sturm; the first zero is at least 1 away from 0): steps of 1/8 to 1/10 of that
    let (mut n, mut y) = (0u64, -1e-3f64);
    let mut s = both(&dyadic(y, p)).0.is_negative();
    let (mut a, mut b) = loop {
        let next = (y - 0.35 / (1.0 - y).sqrt()).max(-reach);
        if y <= -reach {
            return Ok(None);
        }
        let t = both(&dyadic(next, p)).0.is_negative();
        n += (t != s) as u64;
        if n == k {
            break (dyadic(next, p), dyadic(y, p)); // a < zero < b, of the signs t and s
        }
        (s, y) = (t, next);
    };
    for _ in 0..10 {
        let m = (&a + &b) >> 1u64;
        if both(&m).0.is_negative() == s { b = m } else { a = m }
    }
    // from within 4e-4 the error is about cubed (f'' = 0 at a zero of Ai, Bi) or squared by each step: x - f/f', x - f'/(x f)
    let mut x = (&a + &b) >> 1u64;
    for _ in 0..9 {
        let (f, g) = both(&x);
        let d = if which % 2 == 0 { g } else { q.mul(&x, &g) };
        if d.is_zero() {
            return Err(Refusal::Range);
        }
        x = x - (f << q.p) / d;
    }
    // proved: the sign changes within 2^-1000
    let h = BigInt::one() << (q.p - 1000);
    if !(a <= x && x <= b) || both(&(&x + &h)).0.is_negative() != s || both(&(&x - &h)).0.is_negative() == s {
        return Err(Refusal::Range);
    }
    let v = both(&x).1;
    Ok(Some((x, v)))
}

/// The Wronskian Ai Bi' - Ai' Bi = 1/pi (DLMF 9.2.7) from the claimed values alone, for any z where they are finite doubles of ordinary
/// size: the remainder relative to the sum of the products' sizes.
pub fn wronskian(v: [f64; 8]) -> f64 {
    let m = |a: (f64, f64), b: (f64, f64)| (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0);
    let c = |i: usize| (v[2 * i], v[2 * i + 1]);
    let (p, q) = (m(c(0), c(3)), m(c(1), c(2)));
    let n = |a: (f64, f64)| a.0.hypot(a.1);
    (p.0 - q.0 - std::f64::consts::FRAC_1_PI).hypot(p.1 - q.1) / (n(c(0)) * n(c(3)) + n(c(1)) * n(c(2)))
}
