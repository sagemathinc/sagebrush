//! The partition function p(n) by the Hardy-Ramanujan-Rademacher formula,
//! following F. Johansson, "Efficient implementation of the
//! Hardy-Ramanujan-Rademacher formula", LMS J. Comput. Math. 15 (2012)
//! (arXiv:1205.5991), implemented from the paper alone:
//!
//! p(n) = sum_{k=1}^{N} sqrt(3/k) 4/(24n-1) A_k(n) U(C/k) + R(n, N),
//! U(x) = cosh x - sinh(x)/x, C = (pi/6) sqrt(24n-1), |R(n, N)| < M(n, N)
//! (Rademacher's bound, the paper's (1.8)).
//!
//! - A_k(n) is factored (Whiteman's formulas, the paper's (2.2)-(2.9)) into
//!   sign * 2^twos * sqrt(num/den) * prod cos(p_i pi / q_i), with O(log k)
//!   cosines, from modular square roots of v = 1 - 24n.  One correction to
//!   the printed (2.8): with k = 4 k2 (k2 odd) the product is
//!   -A_4(n1) A_k2(n2).  Checked against Selberg's sum (2.1) for every n
//!   and k < 300, and for 2000 sampled (k, n) with 300 <= k < 6000 (tests
//!   below).
//! - Every term is a ball (sagebrush_ball): a midpoint and a proven radius.
//!   The terms are summed exactly in fixed point, their radii added, and
//!   M(n, N) added as a ball upper bound; the result is the one integer
//!   within 1/2 of the sum, certified by |sum - q| + radius < 1/2.  The
//!   working precisions follow the paper's Theorem 4 only to be fast: a
//!   radius that came out too large is never accepted, it is recomputed
//!   with more guard bits.

use num_traits::{Signed, Zero};
pub use sagebrush_ball::Ball;
use sagebrush_ball::Mag;
use sagebrush_bigint::BigInt;

mod bs;
mod f128;
mod fixn;
use f128::F;
use fixn::{Fx, G};

/// Timings and counts of a call, for the benchmarks only (feature
/// test-hooks: std::time is not available on the wasm production path).
#[cfg(feature = "test-hooks")]
pub mod prof {
    use std::cell::RefCell;
    use std::collections::BTreeMap;
    thread_local! {
        pub static T: RefCell<BTreeMap<&'static str, (f64, u64)>> = RefCell::new(BTreeMap::new());
    }
    pub fn time<R>(name: &'static str, f: impl FnOnce() -> R) -> R {
        let t = std::time::Instant::now();
        let r = f();
        let d = t.elapsed().as_secs_f64();
        T.with(|m| {
            let mut m = m.borrow_mut();
            let e = m.entry(name).or_insert((0.0, 0));
            e.0 += d;
            e.1 += 1;
        });
        r
    }
    pub fn take() -> BTreeMap<&'static str, (f64, u64)> {
        T.with(|m| std::mem::take(&mut *m.borrow_mut()))
    }
    thread_local! {
        /// per path: (count, sum of slack bits, least slack bits, the precision bits summed)
        pub static S: RefCell<BTreeMap<&'static str, (u64, f64, f64, f64)>> = RefCell::new(BTreeMap::new());
    }
    /// One term's slack: log2(budget / error used), and its working precision in bits.
    pub fn slack(name: &'static str, bits: f64, prec: f64) {
        S.with(|m| {
            let mut m = m.borrow_mut();
            let e = m.entry(name).or_insert((0, 0.0, f64::INFINITY, 0.0));
            e.0 += 1;
            e.1 += bits;
            e.2 = e.2.min(bits);
            e.3 += prec;
        });
    }
    pub fn take_slack() -> BTreeMap<&'static str, (u64, f64, f64, f64)> {
        S.with(|m| std::mem::take(&mut *m.borrow_mut()))
    }
}

#[cfg(feature = "test-hooks")]
fn slack(name: &'static str, used_units: f64, budget_units: f64, prec: u64) {
    prof::slack(name, (budget_units / used_units.max(1e-300)).log2(), prec as f64);
}
#[cfg(not(feature = "test-hooks"))]
#[inline(always)]
fn slack(_: &'static str, _: f64, _: f64, _: u64) {}

#[cfg(feature = "test-hooks")]
use prof::time as timed;

#[cfg(feature = "test-hooks")]
fn sagebrush_bigint_to_f64(m: &BigInt) -> f64 {
    use num_traits::ToPrimitive;
    m.to_f64().unwrap_or(f64::INFINITY)
}
#[cfg(not(feature = "test-hooks"))]
#[inline(always)]
fn timed<R>(_: &'static str, f: impl FnOnce() -> R) -> R {
    f()
}

/// The largest n this route takes: the ball arithmetic keeps a radius
/// within 2^20 bits of its midpoint (sagebrush_ball::GAP), and the first
/// term of p(n) has about 3.7 sqrt(n) bits, so every term is certified up
/// to about n = 7.6e10; 5e10 leaves room for the guard bits.
pub const N_MAX: u64 = 50_000_000_000;

/// The smallest n: below it the formula is not used (Euler's recurrence
/// answers), so that the remainder bound and the sizes are far from any
/// small-n corner.
pub const N_MIN: u64 = 100;

/// How a call ended without a value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HrrError {
    /// n outside [N_MIN, N_MAX].
    OutOfRange,
    /// The sum did not certify (a radius too large even after the retries):
    /// an internal error, never a wrong value.
    Uncertified,
}

// ------------------------------------------------------------------ integers

fn mulmod(a: u64, b: u64, m: u64) -> u64 {
    ((a as u128 * b as u128) % m as u128) as u64
}

fn powmod(mut a: u64, mut e: u64, m: u64) -> u64 {
    let mut r = 1 % m;
    a %= m;
    while e > 0 {
        if e & 1 == 1 {
            r = mulmod(r, a, m);
        }
        a = mulmod(a, a, m);
        e >>= 1;
    }
    r
}

/// a^-1 mod m (gcd(a, m) = 1, m >= 1).
fn invmod(a: u64, m: u64) -> u64 {
    if m == 1 {
        return 0;
    }
    let (mut r0, mut r1) = (m as i128, (a % m) as i128);
    let (mut s0, mut s1) = (0i128, 1i128);
    while r1 != 0 {
        let q = r0 / r1;
        (r0, r1) = (r1, r0 - q * r1);
        (s0, s1) = (s1, s0 - q * s1);
    }
    debug_assert_eq!(r0, 1, "invmod: not invertible");
    s0.rem_euclid(m as i128) as u64
}

/// The Jacobi symbol (a | m), m odd and positive.
fn jacobi(a: i64, m: u64) -> i32 {
    debug_assert!(m % 2 == 1);
    let mut a = a.rem_euclid(m as i64) as u64;
    let mut m = m;
    let mut t = 1;
    while a != 0 {
        while a % 2 == 0 {
            a /= 2;
            if m % 8 == 3 || m % 8 == 5 {
                t = -t;
            }
        }
        std::mem::swap(&mut a, &mut m);
        if a % 4 == 3 && m % 4 == 3 {
            t = -t;
        }
        a %= m;
    }
    if m == 1 {
        t
    } else {
        0
    }
}

/// x with x^2 = a mod p (p an odd prime, p not dividing a), or None.
fn sqrt_mod_prime(a: u64, p: u64) -> Option<u64> {
    let a = a % p;
    if powmod(a, (p - 1) / 2, p) != 1 {
        return None;
    }
    if p % 4 == 3 {
        return Some(powmod(a, (p + 1) / 4, p));
    }
    let (mut q, mut s) = (p - 1, 0u32);
    while q % 2 == 0 {
        q /= 2;
        s += 1;
    }
    let mut z = 2;
    while powmod(z, (p - 1) / 2, p) != p - 1 {
        z += 1;
    }
    let (mut m, mut c, mut t, mut r) = (s, powmod(z, q, p), powmod(a, q, p), powmod(a, (q + 1) / 2, p));
    while t != 1 {
        let (mut i, mut t2) = (0u32, t);
        while t2 != 1 {
            t2 = mulmod(t2, t2, p);
            i += 1;
        }
        let b = powmod(c, 1u64 << (m - i - 1), p);
        m = i;
        c = mulmod(b, b, p);
        t = mulmod(t, c, p);
        r = mulmod(r, b, p);
    }
    Some(r)
}

/// x with x^2 = a mod p^e (p odd prime, p not dividing a), or None.
fn sqrt_mod_prime_power(a: u64, p: u64, e: u32) -> Option<u64> {
    let mut x = sqrt_mod_prime(a, p)?;
    let mut pk = p;
    for _ in 1..e {
        let pk2 = pk * p;
        // Hensel: x - (x^2 - a) / (2x) mod p^(j+1)
        let f = (mulmod(x, x, pk2) as i128 - (a % pk2) as i128).rem_euclid(pk2 as i128) as u64;
        x = (x as i128 - mulmod(f, invmod(2 * x % pk2, pk2), pk2) as i128).rem_euclid(pk2 as i128) as u64;
        pk = pk2;
    }
    Some(x)
}

/// x with x^2 = a mod 2^e, a = 1 mod 8, e >= 3.
fn sqrt_mod_2power(a: u64, e: u32) -> u64 {
    debug_assert!(a % 8 == 1 && e >= 3);
    let mut x: u64 = 1;
    for j in 3..e {
        let m = 1u64 << (j + 1);
        if mulmod(x, x, m) != a % m {
            x += 1 << (j - 1);
        }
    }
    x % (1u64 << e)
}

/// (1 - 24 n) mod m.
fn v_mod(n: u64, m: u64) -> u64 {
    (1i128 - 24 * n as i128).rem_euclid(m as i128) as u64
}

// ------------------------------------------------------------------ A_k(n)

/// A_k(n) = sign 2^twos sqrt(num/den) prod cos(pi p_i / q_i).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Factored {
    pub sign: i32,
    pub twos: u32,
    pub num: u64,
    pub den: u64,
    /// the cosine factors cos(pi p / q), reduced, 0 < p/q < 1/2
    pub cos: Vec<(u64, u64)>,
}

impl Factored {
    fn one() -> Factored {
        Factored { sign: 1, twos: 0, num: 1, den: 1, cos: Vec::new() }
    }

    /// Multiply by cos(pi p / q) for any integer p; false if it is 0.
    fn push_cos(&mut self, p: i128, q: u64) -> bool {
        let q2 = 2 * q as i128;
        let mut p = p.rem_euclid(q2) as u64; // cos is 2pi-periodic: p mod 2q
        let q = q;
        if p > q {
            p = 2 * q - p; // cos(-x) = cos x
        }
        // now 0 <= p <= q: cos(pi p/q) = -cos(pi (q - p)/q)
        if 2 * p > q {
            p = q - p;
            self.sign = -self.sign;
        }
        if 2 * p == q {
            return false;
        }
        if p == 0 {
            return true;
        }
        let g = gcd(p, q);
        self.cos.push((p / g, q / g));
        true
    }

    /// Multiply by sin(pi p / q) = cos(pi (q - 2p) / (2q)).
    fn push_sin(&mut self, p: i128, q: u64) -> bool {
        self.push_cos(q as i128 - 2 * p, 2 * q)
    }
}

fn gcd(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// Multiply f by A_{p^lam}(n) (the paper's (2.2)-(2.6)); false if it is 0.
fn prime_power(f: &mut Factored, p: u64, lam: u32, n: u64) -> bool {
    let k = p.pow(lam);
    if k == 1 {
        return true;
    }
    if k == 2 {
        if n % 2 == 1 {
            f.sign = -f.sign;
        }
        return true;
    }
    if p == 2 {
        let m = 8 * k;
        let r = sqrt_mod_2power(v_mod(n, m), lam + 3);
        // (3 m2)^2 = v mod 8k
        let m2 = mulmod(r, invmod(3, m), m);
        if lam % 2 == 1 {
            f.sign = -f.sign;
        }
        // (-1 | m2), m2 odd
        if m2 % 4 == 3 {
            f.sign = -f.sign;
        }
        f.num *= k;
        return f.push_sin(4 * m2 as i128, 8 * k);
    }
    if p == 3 {
        let m = 3 * k;
        let r = match sqrt_mod_prime_power(v_mod(n, m), 3, lam + 1) {
            Some(r) => r,
            None => unreachable!("1 - 24n is a square mod 3^(lam+1)"),
        };
        // (8 m3)^2 = v mod 3k
        let m3 = mulmod(r, invmod(8, m), m);
        if lam % 2 == 0 {
            f.sign = -f.sign; // (-1)^(lam + 1)
        }
        f.sign *= jacobi(m3 as i64, 3);
        f.twos += 1;
        f.num *= k;
        f.den *= 3;
        return f.push_sin(4 * m3 as i128, 3 * k);
    }
    let v = v_mod(n, k);
    if v % p == 0 {
        if lam == 1 {
            f.sign *= jacobi(3, k);
            f.num *= k;
            return true;
        }
        return false;
    }
    let r = match sqrt_mod_prime_power(v, p, lam) {
        Some(r) => r,
        None => return false,
    };
    // (24 mp)^2 = v mod k
    let mp = mulmod(r, invmod(24, k), k);
    f.sign *= jacobi(3, k);
    f.twos += 1;
    f.num *= k;
    f.push_cos(4 * mp as i128, k)
}

/// The prime factorization of k (ascending) from a smallest-prime-factor table.
fn factor(mut k: u64, spf: &[u32]) -> Vec<(u64, u32)> {
    let mut out: Vec<(u64, u32)> = Vec::new();
    while k > 1 {
        let p = spf[k as usize] as u64;
        let mut e = 0;
        while k % p == 0 {
            k /= p;
            e += 1;
        }
        out.push((p, e));
    }
    out
}

/// spf[i] = the smallest prime factor of i (i >= 2), for i <= n.
pub fn spf_table(n: usize) -> Vec<u32> {
    let mut spf = vec![0u32; n + 1];
    for i in 2..=n {
        if spf[i] == 0 {
            let mut j = i;
            while j <= n {
                if spf[j] == 0 {
                    spf[j] = i as u32;
                }
                j += i;
            }
        }
    }
    spf
}

/// A_k(n) factored, or None when it is 0 (the paper's Algorithm 2).
pub fn a_factored(k: u64, n: u64, spf: &[u32]) -> Option<Factored> {
    let mut f = Factored::one();
    if k == 1 {
        return Some(f);
    }
    let fs = factor(k, spf);
    let (mut k, mut n) = (k, n % k);
    for (i, &(p, lam)) in fs.iter().enumerate() {
        let k1 = p.pow(lam);
        if i == fs.len() - 1 {
            return prime_power(&mut f, p, lam, n).then_some(f);
        }
        let k2 = k / k1;
        let (n1, n2);
        if k1 == 2 {
            n2 = mulmod((8 * n + 1) % k2, invmod(32 % k2, k2), k2);
            n1 = (n as i128 - ((k2 as i128 * k2 as i128 - 1) / 8)).rem_euclid(2) as u64;
        } else if k1 == 4 {
            n2 = mulmod((8 * n + 5) % k2, invmod(128 % k2, k2), k2);
            let rhs = (n as i128 - 2 - (k2 as i128 * k2 as i128 - 1) / 8).rem_euclid(4) as u64;
            n1 = mulmod(rhs, invmod(mulmod(k2, k2, 4), 4), 4);
            // the printed (2.8) gives -A_k(n) for every k = 4 k2
            f.sign = -f.sign;
        } else {
            let (d1, d2) = (gcd(24, k1), gcd(24, k2));
            let e = 24 / (d1 * d2);
            let k1s = k1 as u128 * k1 as u128;
            let k2s = k2 as u128 * k2 as u128;
            let r1 = ((d2 * e) as u128 * n as u128 + (k2s - 1) / d1 as u128) % k1 as u128;
            let c1 = (k2s * (d2 * e) as u128 % k1 as u128) as u64;
            n1 = mulmod(r1 as u64, invmod(c1, k1), k1);
            let r2 = ((d1 * e) as u128 * n as u128 + (k1s - 1) / d2 as u128) % k2 as u128;
            let c2 = (k1s * (d1 * e) as u128 % k2 as u128) as u64;
            n2 = mulmod(r2 as u64, invmod(c2, k2), k2);
        }
        if !prime_power(&mut f, p, lam, n1) {
            return None;
        }
        k = k2;
        n = n2;
    }
    unreachable!("k > 1 has a last prime factor")
}

// ------------------------------------------------------------------ numerics

/// M(n, N), the paper's (1.8), as a proven upper bound.
fn remainder_bound(n: u64, nn: u64) -> Mag {
    let wp = 96;
    let pi = sagebrush_ball::pi(wp);
    let three = Ball::from_i64(3);
    let nb = Ball::from_i64(nn as i64);
    // 44 pi^2 / (225 sqrt 3) N^(-1/2)
    let a = pi.sqr(wp).mul_i64(44, wp).div(&three.sqrt(wp).expect("3 > 0").mul_i64(225, wp), wp).expect("nonzero");
    let a = a.div(&nb.sqrt(wp).expect("N > 0"), wp).expect("nonzero");
    // pi sqrt 2 / 75 (N/(n-1))^(1/2) sinh(pi/N sqrt(2n/3))
    let two = Ball::from_i64(2);
    let b = pi.mul(&two.sqrt(wp).expect("2 > 0"), wp).div_i64(75, wp);
    let ratio = Ball::from_rational(&BigInt::from(nn), &BigInt::from(n - 1), wp);
    let b = b.mul(&ratio.sqrt(wp).expect("positive"), wp);
    let y = pi.div_i64(nn as i64, wp).mul(&Ball::from_rational(&BigInt::from(2 * n), &BigInt::from(3), wp).sqrt(wp).expect("positive"), wp);
    let ey = y.exp(wp).expect("y < 2^40");
    let sinh = ey.sub(&ey.recip(wp).expect("nonzero"), wp).mul_2exp(-1);
    a.add(&b.mul(&sinh, wp), wp).upper_abs()
}

/// The number of terms: the least N with M(n, N) < 1/8 (proven).
fn terms_needed(n: u64) -> (u64, Mag) {
    // an f64 estimate first (the bisection), then the proven bound decides
    let est = |nn: f64| -> f64 {
        let nf = n as f64;
        let pi = std::f64::consts::PI;
        44.0 * pi * pi / (225.0 * 3f64.sqrt()) / nn.sqrt()
            + pi * 2f64.sqrt() / 75.0 * (nn / (nf - 1.0)).sqrt() * (pi / nn * (2.0 * nf / 3.0).sqrt()).sinh()
    };
    let (mut lo, mut hi) = (1u64, 4 * (n as f64).sqrt() as u64 + 16);
    while lo < hi {
        let m = (lo + hi) / 2;
        if est(m as f64) < 0.1 {
            hi = m;
        } else {
            lo = m + 1;
        }
    }
    let mut nn = lo;
    loop {
        let m = remainder_bound(n, nn);
        if m < Mag::pow2(-3) {
            return (nn, m);
        }
        nn += 1;
    }
}

/// log2 of an upper bound for |t_k| (only a precision choice: the balls
/// certify whatever comes out).
fn term_bits(c_f64: f64, k: u64, twos: u32, n: u64) -> f64 {
    let x = c_f64 / k as f64;
    x / std::f64::consts::LN_2 + twos as f64 + 4.0 - (24.0 * n as f64).log2()
}

/// The k-th term t_k as a ball: sqrt(3/k) 4/(24n-1) A_k(n) U(C/k).
fn term(f: &Factored, k: u64, c: &Ball, pi_top: &Ball, e1: Option<&Ball>, n: u64, wp: u64) -> Ball {
    let w2 = wp + 16;
    let x = c.rounded(w2).div_i64(k as i64, w2);
    // e^(C/k): for small k a k-th root of e^C (the paper's 3.5), else binary splitting
    let e = match e1 {
        Some(e1) if k == 1 => e1.rounded(w2),
        Some(e1) if k <= ROOT_MAX => timed("ball root", || {
            let y0 = x.rounded(80).exp(64).expect("x < 2^40");
            bs::root(&e1.rounded(w2 + 64), k, &y0, w2).unwrap_or_else(|| bs::exp(&x, w2))
        }),
        _ => timed("ball exp", || bs::exp(&x, w2)),
    };
    let ei = e.recip(w2).expect("e^x > 0");
    let ch = e.add(&ei, w2).mul_2exp(-1);
    let sh = e.sub(&ei, w2).mul_2exp(-1);
    let u = ch.sub(&sh.div(&x, w2).expect("x > 0"), w2);
    // sqrt(3 num / (den k))
    let s = Ball::from_rational(&BigInt::from(3 * f.num), &BigInt::from(f.den * k), w2).sqrt(w2).expect("positive");
    let mut t = u.mul(&s, w2);
    if !f.cos.is_empty() {
        let pi = pi_top.rounded(w2);
        for &(p, q) in &f.cos {
            let c = timed("ball cos", || {
                bs::cos_pi_fast(p, q, pi_top, w2).unwrap_or_else(|| bs::cos(&pi.mul_i64(p as i64, w2).div_i64(q as i64, w2), w2))
            });
            t = t.mul(&c, w2);
        }
    }
    let t = t.mul_2exp(f.twos as i64 + 2);
    let t = t.div(&Ball::from_int(&BigInt::from(24 * n - 1)), wp).expect("24n - 1 > 0");
    if f.sign < 0 {
        t.neg()
    } else {
        t
    }
}

/// The largest k whose e^(C/k) is a k-th root of e^C rather than its own
/// series (the root costs about log k products at the term's precision).
const ROOT_MAX: u64 = 64;

/// The constants of the 128-bit path, from balls computed once.
struct Fast {
    c: F,
    inv_c: F,
    inv_24n: F,
    one: F,
    ln2: (u128, u128),
    pi: (u128, u128),
    /// sqrt(3 num / (den k)) for (den, num/k) = (1, 1), (3, 1), (1, 1/2), (3, 1/2)
    sq: [F; 4],
}

impl Fast {
    fn new(c: &Ball, pi: &Ball, n: u64) -> Option<Fast> {
        let wp = 320;
        let cb = c.rounded(wp);
        let ln2 = bs::ln2(wp);
        let sq = |a: i64, b: i64| F::from_ball(&Ball::from_rational(&BigInt::from(a), &BigInt::from(b), wp).sqrt(wp)?);
        Some(Fast {
            c: F::from_ball(&cb)?,
            inv_c: F::from_ball(&cb.recip(wp)?)?,
            inv_24n: F::from_ball(&Ball::from_int(&BigInt::from(24 * n - 1)).recip(wp)?)?,
            one: F::from_u64(1),
            ln2: f128::fixed_from_ball(&ln2)?,
            pi: f128::fixed_from_ball(&pi.rounded(wp))?,
            sq: [sq(3, 1)?, sq(1, 1)?, sq(3, 2)?, sq(1, 2)?],
        })
    }

    /// e^(+-x) for x = m 2^e > 1, as 2^j e^r with 0.35 < r < 1.05.
    fn exp(&self, x: F, negate: bool) -> Option<F> {
        let xf = x.m as f64 * 2f64.powi(x.e as i32);
        let q = xf / std::f64::consts::LN_2;
        let j = if negate { (q + 0.5).ceil() } else { (q - 0.5).floor() } as i64;
        if j < 1 {
            return None;
        }
        let ln2 = f128::from_fixed(self.ln2.0, self.ln2.1)?;
        let jl = ln2.mul(F::from_u64(j as u64));
        let r = if negate { jl.sub(x)? } else { x.sub(jl)? };
        let (rv, re) = r.to_fixed(f128::FIXED_BITS as i64)?;
        if rv > f128::FIXED_ONE + f128::FIXED_ONE / 10 {
            return None;
        }
        let (v, ev) = f128::exp_fixed(rv, re);
        Some(f128::from_fixed(v, ev)?.mul_2exp(if negate { -j } else { j }))
    }

    /// cos(pi p / q), 0 < p/q < 1/2.
    fn cos(&self, p: u64, q: u64) -> Option<F> {
        let (pv, pe) = self.pi;
        if 4 * p <= q {
            let (t, et) = f128::mul_div(pv, pe, p, q);
            let (c, ec) = f128::sincos_fixed1(t, et, false);
            f128::from_fixed(c, ec)
        } else {
            // cos(pi p/q) = sin(pi (q - 2p) / (2q)), the angle at most pi/4
            let (t, et) = f128::mul_div(pv, pe, q - 2 * p, 2 * q);
            let (s, es) = f128::sincos_fixed1(t, et, true);
            f128::from_fixed(s, es)
        }
    }

    /// |t_k| 2^gf in fixed point with its error (units 2^-gf), or None to
    /// leave the term to the balls.
    fn term(&self, f: &Factored, k: u64, gf: i64) -> Option<(u128, u128)> {
        let idx = match (f.den, f.num == k, 2 * f.num == k) {
            (1, true, _) => 0,
            (3, true, _) => 1,
            (1, _, true) => 2,
            (3, _, true) => 3,
            _ => return None,
        };
        let x = self.c.div_u64(k);
        let xf = x.m as f64 * 2f64.powi(x.e as i32);
        if xf < 1.9 {
            // small x (small n, large k): U by its positive series
            let (xv, xe) = x.to_fixed(f128::FIXED_BITS as i64)?;
            let (uv, ue) = f128::u_small(xv, xe);
            let mut t = f128::from_fixed(uv, ue)?.mul(self.sq[idx]).mul(self.inv_24n);
            for &(p, q) in &f.cos {
                t = t.mul(self.cos(p, q)?);
            }
            return t.mul_2exp(f.twos as i64 + 2).to_fixed(gf);
        }
        let e = self.exp(x, false)?;
        let y = self.inv_c.mul(F::from_u64(k));
        let a = e.mul(self.one.sub(y)?);
        // U = (e^x (1 - y) + e^-x (1 + y)) / 2; for x >= 45 the second part is
        // below e^(-2x) (1 + y)/(1 - y) < 1.3 e^-90 < 2^-128 of the first: one unit
        let u = if xf >= 45.5 {
            F { err: a.err.saturating_add(1), ..a }
        } else {
            let ei = self.exp(x, true)?;
            a.add(ei.mul(self.one.add(y)))
        }
        .mul_2exp(-1);
        let mut t = u.mul(self.sq[idx]).mul(self.inv_24n);
        for &(p, q) in &f.cos {
            t = t.mul(self.cos(p, q)?);
        }
        t.mul_2exp(f.twos as i64 + 2).to_fixed(gf)
    }
}

/// The most bits of relative precision the middle path takes; above it,
/// binary splitting in balls.
const MID_MAX: u64 = 3000;

/// The constants of the middle path, on lmax limbs, from balls computed once.
struct Mid {
    lmax: usize,
    c: Fx,
    inv_c: Fx,
    ln2: Fx,
    pi: Fx,
    inv_24n: Fx,
    /// the four sqrt(3 num / (den k)) (as in Fast)
    sq: [Fx; 4],
}

impl Mid {
    fn new(c: &Ball, pi: &Ball, n: u64, lmax: usize) -> Option<Mid> {
        let wp = 64 * lmax as u64 + 64;
        let cb = c.rounded(wp + 32);
        // 1/(24n - 1) and 1/C scaled up so that the fixed point keeps the bits: kept as
        // fixed values below 1 (they are tiny, so stored times 2^shift: see `term`)
        let sq = |a: i64, b: i64| Fx::from_ball(&Ball::from_rational(&BigInt::from(a), &BigInt::from(b), wp).sqrt(wp)?, lmax);
        Some(Mid {
            lmax,
            c: Fx::from_ball(&cb, lmax)?,
            inv_c: Fx::from_ball(&cb.recip(wp)?.mul_2exp(INV_SHIFT), lmax)?,
            ln2: Fx::from_ball(&bs::ln2(wp), lmax)?,
            pi: Fx::from_ball(&pi.rounded(wp), lmax)?,
            inv_24n: Fx::from_ball(&Ball::from_int(&BigInt::from(24 * n - 1)).recip(wp)?.mul_2exp(INV_SHIFT), lmax)?,
            sq: [sq(3, 1)?, sq(1, 1)?, sq(3, 2)?, sq(1, 2)?],
        })
    }

    /// e^r as a float for x - j log 2 = r (negate: j log 2 - x), 2^(+-j) e^r.
    fn exp(&self, x: &Fx, ln2: &Fx, negate: bool, l: usize) -> Option<G> {
        let xf = x.x[l] as f64 + x.x[l - 1] as f64 / 18446744073709551616.0;
        let q = xf / std::f64::consts::LN_2;
        let j = if negate { (q + 0.5).ceil() } else { (q - 0.5).floor() } as i64;
        if j < 1 {
            return None;
        }
        let jl = ln2.mul_u64(j as u64);
        let r = if negate { jl.sub(x)? } else { x.sub(&jl)? };
        if r.x[l] > 1 || (r.x[l] == 1 && r.x[l - 1] > u64::MAX / 10) {
            return None;
        }
        let e = fixn::exp(&r);
        Some(G::from_fx(&e)?.mul_2exp(if negate { -j } else { j }))
    }

    /// |t_k| 2^gf as a BigInt with its error (units 2^-gf), on l limbs; None
    /// to leave the term to the balls.
    fn term(&self, f: &Factored, k: u64, gf: i64, l: usize) -> Option<(BigInt, u128)> {
        let idx = match (f.den, f.num == k, 2 * f.num == k) {
            (1, true, _) => 0,
            (3, true, _) => 1,
            (1, _, true) => 2,
            (3, _, true) => 3,
            _ => return None,
        };
        let ln2 = self.ln2.narrow(l);
        let x = self.c.narrow(l).div_u64(k);
        let e = self.exp(&x, &ln2, false, l)?;
        // w = e^(-2x) in fixed point (tiny; only its absolute error matters)
        let x2 = x.mul_u64(2);
        let xf = x2.x[l] as f64;
        let j3 = ((xf / std::f64::consts::LN_2) + 0.5).ceil() as u64;
        // w (1 + y) < 2 e^(-2x) < 2^(1 - (j3 - 2)) (j3 log 2 < 2x + 1.04): below
        // one unit when j3 > 64 l + 3, and then left out (one unit of error)
        let w = if j3 > 64 * l as u64 + 3 {
            Fx { x: vec![0; l + 1], err: 1 }
        } else {
            let r3 = ln2.mul_u64(j3).sub(&x2)?;
            if r3.x[l] > 1 {
                return None;
            }
            fixn::exp(&r3).shr(j3.min(u32::MAX as u64) as u32)
        };
        // y = 1/x = k / C (inv_c holds 2^INV_SHIFT / C)
        let y = self.inv_c.narrow(l).mul_u64(k).shr(INV_SHIFT as u32);
        let one = Fx::int(1, l);
        // U = (e^x (1 - y) + e^-x (1 + y)) / 2 = e^x ((1 - y) + w (1 + y)) / 2
        let inner = one.sub(&y)?.add(&w.mul(&one.add(&y)));
        let mut t = e.mul(&G::from_fx(&inner)?).mul_2exp(-1);
        t = t.mul(&G::from_fx(&self.sq[idx].narrow(l))?);
        t = t.mul(&G::from_fx(&self.inv_24n.narrow(l))?.mul_2exp(-INV_SHIFT));
        let pi = self.pi.narrow(l);
        for &(p, q) in &f.cos {
            let c = if 4 * p <= q {
                fixn::sincos(&pi.mul_u64(p).div_u64(q)).0
            } else {
                fixn::sincos(&pi.mul_u64(q - 2 * p).div_u64(2 * q)).1
            };
            t = t.mul(&G::from_fx(&c)?);
        }
        t.mul_2exp(f.twos as i64 + 2).to_fixed(gf)
    }
}

/// 1/C and 1/(24n-1) are stored times 2^INV_SHIFT (so the fixed point keeps
/// their leading bits); 24n - 1 < 2^63 and C < 2^40.
const INV_SHIFT: i64 = 63;

/// The certificate: the sum S = acc 2^-gf of the first N terms, err their
/// proven error (units 2^-gf) and rem a bound for the rest (M(n, N)) give
/// p(n) = q, the integer nearest S, when |S - q| + err 2^-gf + rem < 1/2:
/// p(n) is an integer within err 2^-gf + rem of S, and q is the only one.
/// None otherwise (the caller retries with more guard bits).
fn certify(acc: &BigInt, gf: i64, err: Mag, rem: Mag) -> Option<BigInt> {
    if acc.is_negative() {
        return None;
    }
    let total = err.mul_2exp(-gf).add(rem);
    let half = BigInt::from(1) << (gf - 1) as u64;
    let q = (acc + &half) >> gf as u64;
    let d = Mag::from_bigint_up(&(acc - (&q << gf as u64)).abs(), -gf);
    (d.add(total) < Mag::pow2(-1)).then_some(q)
}

#[cfg(test)]
thread_local! {
    /// Tests only: an error added to every certificate on this thread (to
    /// force a refusal through the whole call).
    static EXTRA_ERROR: std::cell::Cell<Mag> = const { std::cell::Cell::new(Mag::ZERO) };
}

#[cfg(test)]
fn extra_error() -> Mag {
    EXTRA_ERROR.with(|e| e.get())
}

#[cfg(not(test))]
#[inline(always)]
fn extra_error() -> Mag {
    Mag::ZERO
}

/// An upper bound for the bytes a call holds at once, from n alone (None
/// outside [N_MIN, N_MAX]): PEAK_PER_BYTE times the first term's bytes (its
/// binary-splitting trees, balls and roots: measured in the web crate's
/// series_alloc test), the sieve, and a fixed slack.
pub fn peak_bytes(n: u64) -> Option<u64> {
    if !(N_MIN..=N_MAX).contains(&n) {
        return None;
    }
    // the first term's bits: C / log 2 plus the guard bits, C = (pi/6) sqrt(24n - 1)
    let c = std::f64::consts::PI / 6.0 * ((24 * n - 1) as f64).sqrt();
    let bits = (c / std::f64::consts::LN_2) as u64 + 256;
    // N <= 4 sqrt(n) + 16 (the bisection's range), 4 bytes a sieve entry
    let nn = 4 * (n as f64).sqrt() as u64 + 16;
    bits.checked_div(8)?.checked_mul(PEAK_PER_BYTE)?.checked_add(nn.checked_mul(4)?)?.checked_add(PEAK_SLACK)
}

/// The peak's factor on the first term's bytes, and its fixed part: measured
/// at most 36 below the NTT's sizes (n = 10^9) and 141 above (n = 2.5e10;
/// its transforms' buffers), so 192.  The fixed part covers the small calls,
/// whose whole peak (the reply included) measured 2.8-4.8 KB at n = 100,
/// 400 and 10^4 (series_alloc), so 32 KiB: the route's first n (350)
/// reserves about 40 KB.
const PEAK_PER_BYTE: u64 = 192;
const PEAK_SLACK: u64 = 32 << 10;

/// p(n) for N_MIN <= n <= N_MAX, certified.  Polls Stop between terms.
pub fn partitions_hrr(n: u64) -> Result<BigInt, HrrError> {
    partitions_hrr_with(n, true)
}

/// The precision of pi a call at n starts with (None outside the range): a
/// cached pi of at least these bits serves it (see [`partitions_hrr_pi`]).
pub fn pi_precision(n: u64) -> Option<u64> {
    if !(N_MIN..=N_MAX).contains(&n) {
        return None;
    }
    let (nn, _) = terms_needed(n);
    let lg = 64 - nn.leading_zeros() as i64;
    let c_f64 = std::f64::consts::PI / 6.0 * ((24 * n - 1) as f64).sqrt();
    let top = (term_bits(c_f64, 1, 0, n) + 2.0).max(0.0) as u64;
    Some(first_pi_precision(top, lg + 4))
}

/// The precision of C and pi at the guard g: the first term's, and at least
/// the middle path's constants' (their radii must fit its error counts).
fn first_pi_precision(top: u64, g: i64) -> u64 {
    let mid_top = (top + g as u64 + 8).min(MID_MAX);
    let lmax = ((mid_top + 64 + 2 * (mid_top as f64).sqrt() as u64) / 64 + 1) as usize;
    (top + g as u64 + 64).max(64 * lmax as u64 + 192)
}

#[cfg(any(test, feature = "test-hooks"))]
thread_local! {
    static PI_COMPUTED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// Tests only: how many times this thread's calls computed pi (rather than
/// used the one they were given).
#[cfg(any(test, feature = "test-hooks"))]
pub fn pi_computations() -> u64 {
    PI_COMPUTED.with(|c| c.get())
}

#[cfg(any(test, feature = "test-hooks"))]
fn count_pi() {
    PI_COMPUTED.with(|c| c.set(c.get() + 1));
}

#[cfg(not(any(test, feature = "test-hooks")))]
#[inline(always)]
fn count_pi() {}

/// p(n) with a pi computed earlier: `cached` = (its precision, the ball) is
/// used, rounded, when it has at least the bits this call needs; otherwise pi
/// is computed.  Returns p(n) and the pi of at least `pi_precision(n)` bits
/// the call used, for the caller to keep.  Any valid enclosure of pi gives the
/// same certified p(n), so a cached pi never changes the answer.
pub fn partitions_hrr_pi(n: u64, cached: Option<(u64, &Ball)>) -> Result<(BigInt, (u64, Ball)), HrrError> {
    let mut kept = None;
    let v = partitions_hrr_inner(n, true, cached, &mut kept)?;
    Ok((v, kept.expect("a certified call computed or used pi")))
}

/// The same, with the 128-bit path for the small terms or (fast = false)
/// balls for every term (the tests compare the two).
pub fn partitions_hrr_with(n: u64, fast: bool) -> Result<BigInt, HrrError> {
    partitions_hrr_inner(n, fast, None, &mut None)
}

fn partitions_hrr_inner(n: u64, fast: bool, cached: Option<(u64, &Ball)>, kept: &mut Option<(u64, Ball)>) -> Result<BigInt, HrrError> {
    if !(N_MIN..=N_MAX).contains(&n) {
        return Err(HrrError::OutOfRange);
    }
    let (nn, rem) = terms_needed(n);
    let spf = spf_table(nn as usize);
    // every term within 2^-g: N terms within N 2^-g <= 1/16
    let lg = 64 - nn.leading_zeros() as i64;
    let mut guard = 0i64;
    let c_f64 = std::f64::consts::PI / 6.0 * ((24 * n - 1) as f64).sqrt();
    let top = (term_bits(c_f64, 1, 0, n) + 2.0).max(0.0) as u64;
    for _ in 0..3 {
        let g = lg + 4 + guard;
        let gf = g + 8; // fixed-point bits of the sum
        let mid_top = (top + g as u64 + 8).min(MID_MAX);
        let lmax = ((mid_top + 64 + 2 * (mid_top as f64).sqrt() as u64) / 64 + 1) as usize;
        let cprec = first_pi_precision(top, g);
        // a cached pi is used when it has the bits and its radius is that
        // precision's (pi < 4: radius <= 2^(2 - p)); any other is ignored
        let usable = cached.filter(|&(p, b)| p >= cprec && i64::try_from(p).is_ok_and(|p| b.rad() <= Mag::pow2(2 - p)));
        let pi = match usable {
            Some((_, b)) => b.rounded(cprec),
            None => {
                count_pi();
                timed("pi", || bs::pi(cprec))
            }
        };
        if kept.is_none() {
            *kept = Some(match usable {
                Some((p, b)) => (p, b.clone()),
                None => (cprec, pi.clone()),
            });
        }
        let c = pi.mul(&Ball::from_int(&BigInt::from(24 * n - 1)).sqrt(cprec).expect("positive"), cprec).div_i64(6, cprec);
        let fastc = if fast { timed("fast consts", || Fast::new(&c, &pi, n)) } else { None };
        let midc = if fast && top + g as u64 + 8 > 100 { timed("mid consts", || Mid::new(&c, &pi, n, lmax)) } else { None };
        let mut acc = BigInt::zero();
        let mut err = Mag::ZERO;
        // the 128-bit terms: an i128 sum (flushed into acc) and a u128 error
        let (mut acc_s, mut err_s) = (0i128, 0u128);
        let budget = 1u128 << 8; // 2^-g in units of 2^-gf
        let mut e1: Option<Ball> = None;
        for k in (1..=nn).rev() {
            if k % 64 == 0 {
                sagebrush_interrupt::check_coarse();
            }
            let f = match timed("A_k", || a_factored(k, n, &spf)) {
                Some(f) => f,
                None => continue,
            };
            let bits = term_bits(c_f64, k, f.twos, n).max(0.0) as u64;
            if let Some(fc) = &fastc {
                if bits + g as u64 + 8 <= 100 {
                    if let Some((v, e)) = timed("f128 term", || fc.term(&f, k, gf)) {
                        slack("f128", e as f64, budget as f64, 128);
                        if e <= budget && v < 1u128 << 125 {
                            if acc_s.unsigned_abs() >= 1u128 << 125 {
                                acc += BigInt::from(acc_s);
                                acc_s = 0;
                            }
                            acc_s += if f.sign < 0 { -(v as i128) } else { v as i128 };
                            err_s = err_s.saturating_add(e);
                            continue;
                        }
                    }
                }
            }
            let rho = bits + g as u64 + 8;
            if let Some(md) = &midc {
                if rho <= MID_MAX {
                    let l = ((rho + 64 + 2 * (rho as f64).sqrt() as u64) / 64 + 1) as usize;
                    if l <= md.lmax {
                        if let Some((v, e)) = timed("mid term", || md.term(&f, k, gf, l)) {
                            slack("mid", e as f64, budget as f64, 64 * l as u64);
                            if e <= budget {
                                acc += if f.sign < 0 { -v } else { v };
                                err_s = err_s.saturating_add(e);
                                continue;
                            }
                        }
                    }
                }
            }
            let wp = (bits + g as u64 + 24).max(64);
            let bucket = match k { 1 => "ball k=1", 2..=9 => "ball k=2..9", 10..=99 => "ball k=10..99", 100..=999 => "ball k=100..999", _ => "ball k>=1000" };
            if e1.is_none() {
                // e^C once, at the first term's precision (with the root's guard bits)
                let w1 = (term_bits(c_f64, 1, 0, n).max(0.0) as u64 + g as u64 + 24) + 16 + 64;
                e1 = Some(timed("ball exp C", || bs::exp(&c.rounded(w1), w1)));
            }
            let t = timed(bucket, || term(&f, k, &c, &pi, e1.as_ref(), n, wp));
            let (m, r) = t.to_fixed(gf).ok_or(HrrError::Uncertified)?;
            acc += m;
            #[cfg(feature = "test-hooks")]
            {
                let used = r.to_dyadic().map(|(m, e)| sagebrush_bigint_to_f64(&m) * 2f64.powi(e as i32)).unwrap_or(0.0);
                slack(bucket, used, budget as f64, wp);
            }
            err = err.add(r);
        }
        acc += BigInt::from(acc_s);
        err = err.add(Mag::from_u128_up(err_s, 0));
        // p(n) in acc 2^-gf +- (err 2^-gf + rem)
        if let Some(q) = certify(&acc, gf, err, rem.add(extra_error())) {
            #[cfg(feature = "test-hooks")]
            {
                let f = |m: Mag| m.to_dyadic().map(|(a, e)| sagebrush_bigint_to_f64(&a) * 2f64.powi(e as i32)).unwrap_or(0.0);
                let d = Mag::from_bigint_up(&(&acc - (&q << gf as u64)).abs(), -gf);
                prof::slack("certificate: |S-q|", (0.5 / f(d).max(1e-300)).log2(), 0.0);
                prof::slack("certificate: term errors", (0.5 / f(err.mul_2exp(-gf)).max(1e-300)).log2(), 0.0);
                prof::slack("certificate: remainder M", (0.5 / f(rem).max(1e-300)).log2(), nn as f64);
            }
            return Ok(q);
        }
        guard += 32;
    }
    Err(HrrError::Uncertified)
}

#[cfg(test)]
mod tests {
    use super::*;
    use num_traits::ToPrimitive;

    /// Selberg's sum (2.1), in f64, Algorithm 1.
    fn selberg(k: u64, n: u64) -> f64 {
        if k <= 1 {
            return k as f64;
        }
        if k == 2 {
            return if n % 2 == 0 { 1.0 } else { -1.0 };
        }
        let mut s = 0.0;
        for l in 0..2 * k {
            if ((3 * l * l + l) / 2 + n) % k == 0 {
                let sg = if l % 2 == 0 { 1.0 } else { -1.0 };
                s += sg * (std::f64::consts::PI * (6 * l + 1) as f64 / (6 * k) as f64).cos();
            }
        }
        (k as f64 / 3.0).sqrt() * s
    }

    fn value(f: &Option<Factored>) -> f64 {
        let Some(f) = f else { return 0.0 };
        let mut v = f.sign as f64 * 2f64.powi(f.twos as i32) * (f.num as f64 / f.den as f64).sqrt();
        for &(p, q) in &f.cos {
            v *= (std::f64::consts::PI * p as f64 / q as f64).cos();
        }
        v
    }

    #[test]
    fn a_k_against_selberg() {
        let spf = spf_table(6000);
        for k in 1..300u64 {
            for n in 0..k {
                let (a, b) = (selberg(k, n), value(&a_factored(k, n, &spf)));
                assert!((a - b).abs() < 1e-8 * (k as f64).sqrt().max(1.0), "k={k} n={n}: {a} vs {b}");
            }
        }
        let mut x: u64 = 12345;
        for _ in 0..2000 {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let k = 300 + (x >> 33) % 5700;
            let n = (x >> 7) % 1_000_000_000_000;
            let (a, b) = (selberg(k, n % k), value(&a_factored(k, n, &spf)));
            assert!((a - b).abs() < 1e-7 * (k as f64).sqrt(), "k={k} n={n}: {a} vs {b}");
        }
    }

    fn euler(m: usize) -> Vec<BigInt> {
        let mut p = vec![BigInt::zero(); m + 1];
        p[0] = BigInt::from(1);
        for i in 1..=m {
            let mut s = BigInt::zero();
            let mut j = 1usize;
            loop {
                let g1 = j * (3 * j - 1) / 2;
                if g1 > i {
                    break;
                }
                let plus = j % 2 == 1;
                let g2 = j * (3 * j + 1) / 2;
                if plus {
                    s += &p[i - g1];
                    if g2 <= i {
                        s += &p[i - g2];
                    }
                } else {
                    s -= &p[i - g1];
                    if g2 <= i {
                        s -= &p[i - g2];
                    }
                }
                j += 1;
            }
            p[i] = s;
        }
        p
    }

    #[test]
    fn p_against_euler() {
        let p = euler(4000);
        for n in (N_MIN..=4000).step_by(13).chain([N_MIN, 2000, 4000]) {
            assert_eq!(partitions_hrr(n).unwrap(), p[n as usize], "n={n}");
        }
    }

    #[test]
    fn middle_path_is_built() {
        // the middle path's constants exist wherever its terms occur (a ball
        // C too narrow for them once sent every middle term to the balls)
        for n in [1000u64, 10_000, 100_000, 1_000_000] {
            let c_f64 = std::f64::consts::PI / 6.0 * ((24 * n - 1) as f64).sqrt();
            let (nn, _) = terms_needed(n);
            let g = (64 - nn.leading_zeros() as i64) + 4;
            let top = (term_bits(c_f64, 1, 0, n) + 2.0).max(0.0) as u64;
            let mid_top = (top + g as u64 + 8).min(MID_MAX);
            let lmax = ((mid_top + 64 + 2 * (mid_top as f64).sqrt() as u64) / 64 + 1) as usize;
            let cprec = (top + g as u64 + 64).max(64 * lmax as u64 + 192);
            let pi = bs::pi(cprec);
            let c = pi.mul(&Ball::from_int(&BigInt::from(24 * n - 1)).sqrt(cprec).unwrap(), cprec).div_i64(6, cprec);
            assert!(Mid::new(&c, &pi, n, lmax).is_some(), "n={n}");
        }
    }

    #[test]
    fn cached_pi_gives_the_same_values() {
        // cold (pi computed) and warm (pi from a larger call, rounded) agree
        let (_, (pp, big)) = partitions_hrr_pi(2_000_000, None).unwrap();
        assert!(pp >= pi_precision(2_000_000).unwrap());
        for n in [400u64, 12_345, 1_000_003, 2_000_000] {
            let c0 = pi_computations();
            let cold = partitions_hrr_pi(n, None).unwrap();
            let c1 = pi_computations();
            let warm = partitions_hrr_pi(n, Some((pp, &big))).unwrap();
            // the cold call computes pi, the warm one only uses the cached one
            assert!(c1 > c0, "n={n}: the cold call computed no pi");
            assert_eq!(pi_computations(), c1, "n={n}: the warm call computed pi");
            assert_eq!(cold.0, warm.0, "n={n}");
            assert_eq!(cold.0, partitions_hrr(n).unwrap(), "n={n}");
            // a cold call keeps the pi it computed, at its own precision
            assert_eq!(cold.1 .0, pi_precision(n).unwrap(), "n={n}");
        }
        // a cached pi with too few bits is not used: the call computes its own
        let (_, (p_small, small)) = partitions_hrr_pi(400, None).unwrap();
        let (v, (p2, _)) = partitions_hrr_pi(2_000_000, Some((p_small, &small))).unwrap();
        assert_eq!(p2, pi_precision(2_000_000).unwrap());
        assert_eq!(v, partitions_hrr(2_000_000).unwrap());
        // nor one whose radius is wider than its precision's (still an
        // enclosure of pi): ignored, the call computes its own
        let (_, (p1000, b1000)) = partitions_hrr_pi(1000, None).unwrap();
        for wide in [b1000.add_error(Mag::pow2(2)), b1000.add_error(Mag::pow2(-40))] {
            let c0 = pi_computations();
            let (v, (p3, _)) = partitions_hrr_pi(100, Some((p1000, &wide))).unwrap();
            assert_eq!(v, partitions_hrr(100).unwrap());
            assert_eq!(p3, pi_precision(100).unwrap());
            assert!(pi_computations() > c0, "a wide cached pi was used");
        }
    }

    #[test]
    fn fast_path_agrees() {
        for n in [100u64, 1000, 12345, 100_000, 1_000_003] {
            assert_eq!(partitions_hrr_with(n, true).unwrap(), partitions_hrr_with(n, false).unwrap(), "n={n}");
        }
    }

    #[test]
    fn known_values() {
        // p(10^4) (Euler's recurrence)
        let v = partitions_hrr(10_000).unwrap();
        assert_eq!(v.to_string(), "36167251325636293988820471890953695495016030339315650422081868605887952568754066420592310556052906916435144");
    }

    #[test]
    fn range() {
        assert_eq!(partitions_hrr(N_MIN - 1), Err(HrrError::OutOfRange));
        assert_eq!(partitions_hrr(N_MAX + 1), Err(HrrError::OutOfRange));
    }

    /// The certificate's predicate on its own: |S - q| + err + rem < 1/2,
    /// each part able to tip it (the sum's distance, the terms' radii, the
    /// remainder), and an integer is never accepted farther than 1/2.
    #[test]
    fn certificate_predicate() {
        let gf = 20i64;
        let unit = |num: u64, log2_den: i64| Mag::from_u64(num).mul_2exp(-log2_den);
        // S = 7 + 1/4 (acc in units of 2^-gf)
        let acc = (BigInt::from(29) << (gf - 2) as u64).clone();
        let err = |num: u64, log2_den: i64| unit(num, log2_den).mul_2exp(gf); // in units of 2^-gf
        let q7 = Some(BigInt::from(7));
        assert_eq!(certify(&acc, gf, Mag::ZERO, Mag::ZERO), q7);
        // the terms' error: 1/4 + 15/64 < 1/2 accepted, 1/4 + 17/64 > 1/2 not
        assert_eq!(certify(&acc, gf, err(15, 6), Mag::ZERO), q7);
        assert_eq!(certify(&acc, gf, err(17, 6), Mag::ZERO), None);
        // the remainder alike
        assert_eq!(certify(&acc, gf, Mag::ZERO, unit(15, 6)), q7);
        assert_eq!(certify(&acc, gf, Mag::ZERO, unit(17, 6)), None);
        // the two together: 1/4 + 1/8 + 1/8 = 1/2 is not below 1/2
        assert_eq!(certify(&acc, gf, err(1, 3), unit(1, 3)), None);
        // an error of 1 never certifies, wherever S is
        for (num, sh) in [(28u64, 2i64), (29, 2), (57, 3), (3, 0)] {
            let a = BigInt::from(num) << (gf - sh) as u64;
            assert_eq!(certify(&a, gf, err(1, 0), Mag::ZERO), None, "S = {num}/2^{sh}");
            assert_eq!(certify(&a, gf, Mag::ZERO, unit(1, 0)), None, "S = {num}/2^{sh}");
        }
        // S = 7 + 1/2 - 2^-gf: q = 7, |S - q| just below 1/2
        let a = (BigInt::from(15) << (gf - 1) as u64) - BigInt::from(1);
        assert_eq!(certify(&a, gf, Mag::ZERO, Mag::ZERO), q7);
        assert_eq!(certify(&a, gf, Mag::from_u64(2), Mag::ZERO), None);
        // a negative sum never certifies
        assert_eq!(certify(&-acc, gf, Mag::ZERO, Mag::ZERO), None);
    }

    /// Rademacher's bound M(n, N) (the paper's 1.8) covers the true tail
    /// |p(n) - sum_{k <= N} t_k|, the terms as balls at a precision far
    /// past the tail's size, p(n) by Euler's recurrence: for small N (a
    /// large tail) up to the N the routine uses.
    #[test]
    fn remainder_bound_covers_the_tail() {
        let p = euler(3000);
        for n in [N_MIN, 400, 1234, 3000] {
            let (terms, m_used) = terms_needed(n);
            assert!(m_used < Mag::pow2(-3));
            let spf = spf_table(terms as usize + 1);
            let c_f64 = std::f64::consts::PI / 6.0 * ((24 * n - 1) as f64).sqrt();
            let wp = term_bits(c_f64, 1, 0, n) as u64 + 128;
            let pi = bs::pi(wp + 64);
            let c = pi.mul(&Ball::from_int(&BigInt::from(24 * n - 1)).sqrt(wp + 64).unwrap(), wp + 64).div_i64(6, wp + 64);
            let mut sum = Ball::zero();
            for nn in 1..=terms {
                if let Some(f) = a_factored(nn, n, &spf) {
                    sum = sum.add(&term(&f, nn, &c, &pi, None, n, wp), wp);
                }
                let tail = Ball::from_int(&p[n as usize]).sub(&sum, wp);
                let bound = remainder_bound(n, nn);
                assert!(tail.lower_abs() <= bound, "n={n} N={nn}: the tail is beyond M(n, N)");
            }
        }
    }

    /// A call whose certificate can't close returns Uncertified, never a
    /// number: an extra error of 1/2 on every certificate (through all the
    /// retries), while 1/16 still certifies the right value.
    #[test]
    fn an_uncertified_sum_is_refused() {
        let p = euler(1000);
        for n in [N_MIN, 1000] {
            EXTRA_ERROR.with(|e| e.set(Mag::pow2(-1)));
            assert_eq!(partitions_hrr(n), Err(HrrError::Uncertified), "n={n}");
            assert_eq!(partitions_hrr_with(n, false), Err(HrrError::Uncertified), "n={n}");
            EXTRA_ERROR.with(|e| e.set(Mag::pow2(-4)));
            assert_eq!(partitions_hrr(n).unwrap(), p[n as usize], "n={n}");
            EXTRA_ERROR.with(|e| e.set(Mag::ZERO));
        }
    }

    /// The k-th roots of e^C: the ball contains the true root (its k-th
    /// power meets a), for exact and inexact a; and for a wide a, the root
    /// of every point of a (its k-th power contains all of a).
    #[test]
    fn root_encloses() {
        for k in [2u64, 3, 5, 7, 31, 64] {
            for prec in [100u64, 400, 2000] {
                for a in [Ball::from_i64(2), Ball::from_i64(3).exp(prec + 64).unwrap(), bs::exp(&Ball::from_i64(170), prec + 64)] {
                    let (am, ae) = a.mid();
                    let sh = am.bits().saturating_sub(60);
                    let af = (&am >> sh).to_f64().unwrap() * 2f64.powi(ae as i32 + sh as i32);
                    let y0 = Ball::from_f64_exact(af.powf(1.0 / k as f64)).unwrap();
                    let y = bs::root(&a, k, &y0, prec).expect("a close start certifies");
                    assert!(y.pow_i64(k as i64, prec + 128).unwrap().overlaps(&a), "k={k} prec={prec}");
                    assert!(y.rad() <= y.upper_abs().mul_2exp(-(prec as i64) + 2), "k={k} prec={prec}: too wide");
                }
                let a = Ball::from_i64(2).add_error(Mag::pow2(-50));
                let y0 = Ball::from_f64_exact(2f64.powf(1.0 / k as f64)).unwrap();
                let y = bs::root(&a, k, &y0, prec).expect("a close start certifies");
                assert!(y.pow_i64(k as i64, prec + 128).unwrap().contains(&a), "k={k} prec={prec}: 2 +- 2^-50");
            }
        }
    }
}
