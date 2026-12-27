//! Judges doubles given as values of combinatorial functions. Integer arguments: against an exact
//! rational number found another way than in the pack, so that the one right double is accepted and no
//! other. Real arguments: against an enclosure from the engine's ball arithmetic (log Gamma), with
//! arguments below 1 raised by the recurrence, never reflected.

use sagebrush_ball::Ball;
use sagebrush_bigint::{BigInt, Sign};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Right,
    Wrong,
    /// The enclosure is too wide, or the case is too large for this check.
    Undecided,
}
use Verdict::*;

fn int(n: u64) -> BigInt {
    BigInt::from(n)
}
/// |v| = m 2^e for finite v.
fn split(v: f64) -> (u64, i64) {
    let b = v.to_bits() & !(1 << 63);
    if b >> 52 == 0 { (b, -1074) } else { ((b & ((1 << 52) - 1)) | (1 << 52), (b >> 52) as i64 - 1075) }
}
/// The integer x.
fn whole(x: f64) -> BigInt {
    let (m, e) = split(x);
    let a = if e >= 0 { int(m) << e } else { int(m) >> -e };
    if x < 0.0 { -a } else { a }
}
/// p/q against a 2^e; q > 0.
fn cmp(p: &BigInt, q: &BigInt, a: &BigInt, e: i64) -> Ordering {
    if e >= 0 { p.cmp(&((a * q) << e)) } else { (p << -e).cmp(&(a * q)) }
}
/// Where p/q >= 0 lies: below (Less), in, or above the numbers that may be rounded to |v|. `slack` widens
/// the half ulp on either side, in units of 2^-40 ulp; with 0 ties go to the even neighbour only.
fn place(p: &BigInt, q: &BigInt, v: f64, slack: u64) -> Ordering {
    let ulp = |m: u64| int(m) << 40u32;
    if v.is_infinite() {
        let c = cmp(p, q, &(ulp((1 << 53) - 1) + (1u64 << 39) - slack), 971 - 40);
        return if c == Ordering::Less { c } else { Ordering::Equal };
    }
    let (m, e) = split(v);
    let odd = m % 2 == 1 && slack == 0;
    let up = cmp(p, q, &(ulp(m) + (1u64 << 39) + slack), e - 40);
    if up == Ordering::Greater || (up == Ordering::Equal && odd) {
        return Ordering::Greater;
    }
    if m == 0 {
        return Ordering::Equal;
    }
    // (the double below a power of two is half as far away)
    let half = if m == 1 << 52 && e > -1074 { 1u64 << 38 } else { 1 << 39 };
    let down = cmp(p, q, &(ulp(m) - half - slack), e - 40);
    if down == Ordering::Less || (down == Ordering::Equal && odd) { Ordering::Less } else { Ordering::Equal }
}
/// Whether v is p/q (q > 0) correctly rounded.
pub fn rounded(p: &BigInt, q: &BigInt, v: f64) -> Verdict {
    let neg = p.sign() == Sign::Minus;
    let zero = p.bits() == 0;
    if v.is_nan() || (!zero && v.is_sign_negative() != neg) {
        return Wrong;
    }
    let p = if neg { -p.clone() } else { p.clone() };
    if place(&p, q, v, 0) == Ordering::Equal { Right } else { Wrong }
}

/// n(n-k)(n-2k)..., c factors.
fn product(n: &BigInt, k: &BigInt, c: u64) -> BigInt {
    (0..c).fold(int(1), |p, i| p * (n - k * i))
}
const MOST: f64 = 2000.0;

/// C(n, k) for integers 0 <= k <= n: falling product over a factorial.
pub fn comb(n: f64, k: f64, v: f64) -> Verdict {
    let (n, k) = (whole(n), whole(k));
    match comb_ratio(&n, &k) {
        Some((p, q)) => rounded(&p, &q, v),
        None => if v == f64::INFINITY { Right } else { Wrong },
    }
}
/// None: above 2^1024, as C(n, j) >= 2^j.
fn comb_ratio(n: &BigInt, k: &BigInt) -> Option<(BigInt, BigInt)> {
    let o = n - k;
    let j = if *k < o { k.clone() } else { o };
    if j > int(1100) {
        return None;
    }
    let c = j.to_u64_digits().1.first().copied().unwrap_or(0);
    Some((product(n, &int(1), c), product(&j, &int(1), c)))
}
/// C(n+k-1, k) for integers n >= 1, k >= 0.
pub fn repetition(n: f64, k: f64, v: f64) -> Verdict {
    let k = whole(k);
    match comb_ratio(&(whole(n) + &k - 1), &k) {
        Some((p, q)) => rounded(&p, &q, v),
        None => if v == f64::INFINITY { Right } else { Wrong },
    }
}
/// n(n-1)...(n-k+1), integers 0 <= k <= n.
pub fn perm(n: f64, k: f64, v: f64) -> Verdict {
    if k > 200.0 {
        return if v == f64::INFINITY { Right } else { Wrong };
    }
    rounded(&product(&whole(n), &int(1), k as u64), &int(1), v)
}
/// n(n-k)(n-2k)... for integers n >= 0, k >= 1.
pub fn multifactorial(n: f64, k: f64, v: f64) -> Verdict {
    if n == 0.0 {
        return if v == 1.0 { Right } else { Wrong };
    }
    let (n, k) = (whole(n), whole(k));
    let c: BigInt = (&n - 1) / &k + 1;
    if c > int(200) {
        return if v == f64::INFINITY { Right } else { Wrong };
    }
    let c = c.to_u64_digits().1.first().copied().unwrap_or(0);
    rounded(&product(&n, &k, c), &int(1), v)
}
/// S(k+d, k) = h_d(1, 2, ..., k), the complete symmetric function (DLMF 26.8.5), by Newton's identity
/// d h_d = sum of p_i h_(d-i) with the power sums p_i = 1^i + ... + k^i, and those from
/// (k+1)^(i+1) - 1 = sum over j <= i of C(i+1, j) p_j.
pub fn stirling2_exact(k: &BigInt, d: usize) -> BigInt {
    let mut p: Vec<BigInt> = Vec::new();
    let mut power = k + 1;
    for i in 0..=d {
        let mut s = &power - 1;
        let mut c = int(1);
        for (j, pj) in p.iter().enumerate() {
            s -= &c * pj;
            c = c * (i + 1 - j) as u64 / (j + 1) as u64;
        }
        p.push(s / (i + 1) as u64);
        power *= k + 1;
    }
    let mut h = vec![int(1)];
    for m in 1..=d {
        let s = (1..=m).fold(int(0), |s, i| s + &p[i] * &h[m - i]);
        h.push(s / m as u64);
    }
    h.pop().unwrap_or_default()
}
/// Partitions of n things into k blocks, integers 1 <= k <= n.
pub fn stirling2(n: f64, k: f64, v: f64) -> Verdict {
    let (n, k) = (whole(n), whole(k));
    let d = &n - &k;
    // S >= k^d
    if k > int(1) && d > int(1100) {
        return if v == f64::INFINITY { Right } else { Wrong };
    }
    if k == int(1) {
        return if v == 1.0 { Right } else { Wrong };
    }
    let d = d.to_u64_digits().1.first().copied().unwrap_or(0);
    if d * (k.bits() - 1) > 1024 {
        return if v == f64::INFINITY { Right } else { Wrong };
    }
    rounded(&stirling2_exact(&k, d as usize), &int(1), v)
}
/// B_0, B_1, ...: sum over j <= m of C(m+1, j) B_j = 0 (DLMF 24.5.3), times the product of the primes
/// that can be in a denominator (von Staudt and Clausen, 24.10.1).
pub fn bernoulli(v: &[f64]) -> Verdict {
    let d = (2..=v.len() as u64 + 1).filter(|&p| (2..p).all(|q| p % q != 0)).fold(int(1), |d, p| d * p);
    let mut b: Vec<BigInt> = vec![d.clone()];
    for m in 1..v.len() as u64 {
        let (mut c, mut s) = (int(1), int(0));
        for (j, bj) in b.iter().enumerate() {
            s += &c * bj;
            c = c * (m + 1 - j as u64) / (j as u64 + 1);
        }
        b.push(-s / (m + 1));
    }
    if b.iter().zip(v).all(|(b, &v)| rounded(b, &d, v) == Right) { Right } else { Wrong }
}
/// E_0, E_1, ...: the sum over even j <= m of C(m, j) E_j is 0 for even m > 0 (DLMF 24.5.4).
pub fn euler(v: &[f64]) -> Verdict {
    let mut e: Vec<BigInt> = Vec::new();
    for m in 0..v.len() as u64 {
        if m % 2 == 1 {
            e.push(int(0));
            continue;
        }
        let (mut c, mut s) = (int(1), int((m == 0) as u64));
        for (j, ej) in e.iter().enumerate() {
            s -= &c * ej;
            c = c * (m - j as u64) / (j as u64 + 1);
        }
        e.push(s);
    }
    if e.iter().zip(v).all(|(e, &v)| rounded(e, &int(1), v) == Right) { Right } else { Wrong }
}

const FULL: u64 = u64::MAX;
/// log |Gamma(x)| and whether Gamma(x) < 0; None at a pole, or if x is too far below 0.
fn log_gamma(x: &Ball, prec: u64) -> Option<(Ball, bool)> {
    let (mut y, mut p, mut i) = (x.clone(), Ball::one(), 0);
    while !y.is_positive() {
        p = p.mul(&y, prec);
        i += 1;
        if i > MOST as i64 || !p.is_nonzero() {
            return None;
        }
        y = x.add(&Ball::from_i64(i), FULL);
    }
    Some((sagebrush_ball::lgamma(&y, prec)?.sub(&p.abs().log(prec)?, prec), p.is_negative()))
}
/// Whether v is within half an ulp, and 2^-20 ulp more, of (-1)^neg e^x.
fn near_exp(x: &Ball, neg: bool, v: f64, prec: u64) -> Verdict {
    if v.is_nan() || v.is_sign_negative() != neg {
        return Wrong;
    }
    let far = Ball::from_i64(2000);
    if x.sub(&far, 64).is_positive() {
        return if v.is_infinite() { Right } else { Wrong };
    }
    if x.add(&far, 64).is_negative() {
        return if v == 0.0 { Right } else { Wrong };
    }
    let Some(b) = x.exp(prec) else { return Undecided };
    let at = |(m, e): (BigInt, i64)| {
        let (p, q) = if e >= 0 { (m << e, int(1)) } else { (m, int(1) << -e) };
        place(&p, &q, v, 1 << 20)
    };
    match (at(b.lower()), at(b.upper())) {
        (Ordering::Equal, Ordering::Equal) => Right,
        (a, b) if a == b => Wrong,
        _ => Undecided,
    }
}
fn ball(x: f64) -> Option<Ball> {
    Ball::from_f64_exact(x)
}
fn precision(x: &[f64]) -> u64 {
    let top = x.iter().map(|x| split(*x)).map(|(m, e)| (e + 64 - m.leading_zeros() as i64).unsigned_abs()).max();
    (300 + 2 * top.unwrap_or(0)).min(3500)
}
/// The product of Gammas over the product of Gammas; the arguments are sums of doubles.
fn quotient(num: &[&[f64]], den: &[&[f64]], v: f64) -> Verdict {
    let all: Vec<f64> = num.iter().chain(den).flat_map(|a| a.iter().copied()).collect();
    let prec = precision(&all);
    let run = || {
        let (mut x, mut neg) = (Ball::zero(), false);
        for (i, a) in num.iter().chain(den).enumerate() {
            let mut s = Ball::zero();
            for t in *a {
                s = s.add(&ball(*t)?, FULL);
            }
            let (l, n) = log_gamma(&s, prec)?;
            x = if i < num.len() { x.add(&l, prec) } else { x.sub(&l, prec) };
            neg ^= n;
        }
        Some((x, neg))
    };
    match run() {
        Some((x, neg)) => near_exp(&x, neg, v, prec),
        None => Undecided,
    }
}
/// Gamma(n+1)/(Gamma(k+1) Gamma(n-k+1)), real n and k, away from the poles.
pub fn binom_real(n: f64, k: f64, v: f64) -> Verdict {
    quotient(&[&[n, 1.0]], &[&[k, 1.0], &[n, -k, 1.0]], v)
}
/// Gamma(n+k)/(Gamma(k+1) Gamma(n)), away from the poles.
pub fn repetition_real(n: f64, k: f64, v: f64) -> Verdict {
    quotient(&[&[n, k]], &[&[k, 1.0], &[n]], v)
}
/// Gamma(n+1)/Gamma(n-k+1).
pub fn perm_real(n: f64, k: f64, v: f64) -> Verdict {
    quotient(&[&[n, 1.0]], &[&[n, -k, 1.0]], v)
}
/// k^((n-1)/k) Gamma(n/k+1)/Gamma(1/k+1), k > 0, away from the poles.
pub fn multifactorial_real(n: f64, k: f64, v: f64) -> Verdict {
    let prec = precision(&[n, k]).max(precision(&[n]) + precision(&[k]) - 300).min(3500);
    let run = || {
        let (bn, bk, one) = (ball(n)?, ball(k)?, Ball::one());
        let (a, neg) = log_gamma(&bn.div(&bk, prec)?.add(&one, FULL), prec)?;
        let (b, _) = log_gamma(&bk.recip(prec)?.add(&one, FULL), prec)?;
        let p = bn.sub(&one, FULL).div(&bk, prec)?.mul(&bk.log(prec)?, prec);
        Some((p.add(&a, prec).sub(&b, prec), neg))
    };
    match run() {
        Some((x, neg)) => near_exp(&x, neg, v, prec),
        None => Undecided,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn others(v: f64) -> Vec<f64> {
        let mut o = vec![f64::NAN, -v, v.next_up(), v.next_down(), v * (1.0 + 1e-13)];
        o.extend(if v == 0.0 { vec![1.0] } else { vec![0.0] });
        o.extend(if v.is_infinite() { vec![f64::MAX] } else { vec![f64::INFINITY] });
        if v.is_infinite() {
            o.retain(|x| *x != v);
        }
        o
    }
    fn only(v: f64, f: impl Fn(f64) -> Verdict) {
        assert_eq!(f(v), Right, "{v}");
        for w in others(v) {
            assert_eq!(f(w), Wrong, "{w} for {v}");
        }
    }
    #[test]
    fn integers() {
        only(118264581564861424.0, |v| comb(60.0, 30.0, v));
        only(f64::INFINITY, |v| comb(1030.0, 515.0, v));
        only(6.0, |v| repetition(3.0, 2.0, v));
        only(720.0, |v| perm(10.0, 3.0, v));
        only(9.332621544394415268e157, |v| multifactorial(100.0, 1.0, v));
        only(105.0, |v| multifactorial(7.0, 2.0, v));
        only(9330.0, |v| stirling2(10.0, 3.0, v));
        only(f64::INFINITY, |v| stirling2(1025.0, 2.0, v));
        // ties go to the even neighbour
        only(9007199254740992.0, |v| rounded(&int((1 << 53) + 1), &int(1), v));
        only(9007199254740996.0, |v| rounded(&int((1 << 53) + 3), &int(1), v));
    }
    #[test]
    fn sequences() {
        let b = [1.0, -0.5, 1.0 / 6.0, 0.0, -1.0 / 30.0, 0.0, 1.0 / 42.0, 0.0, -1.0 / 30.0, 0.0, 5.0 / 66.0];
        assert_eq!(bernoulli(&b), Right);
        let e = [1.0, 0.0, -1.0, 0.0, 5.0, 0.0, -61.0, 0.0, 1385.0];
        assert_eq!(euler(&e), Right);
        for i in 0..b.len() {
            let mut c = b;
            c[i] = if c[i] == 0.0 { 1e-300 } else { c[i].next_up() };
            assert_eq!(bernoulli(&c), Wrong, "{i}");
        }
        for i in 0..e.len() {
            let mut c = e;
            c[i] += 1.0;
            assert_eq!(euler(&c), Wrong, "{i}");
        }
    }
    #[test]
    fn reals() {
        // 2/pi, 4/pi, -8/(3 pi)... from Gamma(1/2) = sqrt(pi)
        only(std::f64::consts::FRAC_2_PI, |v| binom_real(0.0, 0.5, v));
        only(4.0 * std::f64::consts::FRAC_1_PI, |v| binom_real(1.0, 0.5, v));
        only(2.0 * std::f64::consts::FRAC_1_PI, |v| repetition_real(0.5, 0.5, v));
        only(15.0, |v| multifactorial_real(5.0, 2.0, v));
        // Gamma(3/2) = sqrt(pi)/2
        only(0.886226925452758, |v| perm_real(0.5, 0.5, v));
        only(f64::INFINITY, |v| binom_real(1e6 + 0.5, 5e5, v));
        assert_eq!(binom_real(-3.0, 0.5, 1.0), Undecided);
    }
}
