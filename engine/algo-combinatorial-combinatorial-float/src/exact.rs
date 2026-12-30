//! Exact integers (SciPy's exact=True), of any size that memory holds.

use crate::{Error, MAX_FACTORS};
use sagebrush_bigint::{div_exact, BigInt};
use sagebrush_interrupt::check;

fn is_neg(n: &BigInt) -> bool {
    n.sign() == sagebrush_bigint::Sign::Minus
}
fn small(n: &BigInt) -> Option<u64> {
    let d = n.to_u64_digits();
    if is_neg(n) || d.1.len() > 1 { None } else { Some(d.1.first().copied().unwrap_or(0)) }
}
/// A number of factors, which are kept in a list.
fn count(n: &BigInt) -> Result<u64, Error> {
    small(n).filter(|&c| c <= MAX_FACTORS).ok_or(Error::TooLarge)
}

/// The product, by pairs of neighbours.
fn product(mut v: Vec<BigInt>) -> BigInt {
    while v.len() > 1 {
        let mut next = Vec::with_capacity(v.len().div_ceil(2));
        let mut it = v.into_iter();
        while let Some(a) = it.next() {
            check();
            next.push(match it.next() {
                Some(b) => a * b,
                None => a,
            });
        }
        v = next;
    }
    v.pop().unwrap_or_else(|| BigInt::from(1))
}
/// Collects small factors into words.
struct Words(Vec<BigInt>, u64);
impl Words {
    fn new() -> Words {
        Words(Vec::new(), 1)
    }
    fn push(&mut self, f: u64) {
        match self.1.checked_mul(f) {
            Some(p) => self.1 = p,
            None => {
                self.0.push(BigInt::from(self.1));
                self.1 = f;
                if self.0.len() % 1024 == 0 {
                    check();
                }
            }
        }
    }
    fn product(mut self) -> BigInt {
        self.0.push(BigInt::from(self.1));
        product(self.0)
    }
}
/// a (a-k) (a-2k) ..., c factors, all positive.
fn descending(a: &BigInt, k: &BigInt, c: u64) -> BigInt {
    if let (Some(a), Some(k)) = (small(a), small(k)) {
        let mut w = Words::new();
        for i in 0..c {
            w.push(a - i * k);
        }
        return w.product();
    }
    let mut v = Vec::new();
    for i in 0..c {
        if i % 1024 == 0 {
            check();
        }
        v.push(a - k * i);
    }
    product(v)
}

/// n(n-1)...(n-k+1); 0 where n < 0, k < 0 or k > n.
pub fn perm_exact(n: &BigInt, k: &BigInt) -> Result<BigInt, Error> {
    if is_neg(n) || is_neg(k) || k > n {
        return Ok(BigInt::from(0));
    }
    let c = count(k)?;
    if c == 0 {
        return Ok(BigInt::from(1));
    }
    Ok(descending(n, &BigInt::from(1), c))
}
/// n(n-k)(n-2k)... over the positive factors; 0 for n < 0. k must be at least 1.
pub fn factorialk_exact(n: &BigInt, k: &BigInt) -> Result<BigInt, Error> {
    if is_neg(k) || k.bits() == 0 {
        return Err(Error::Order);
    }
    if is_neg(n) {
        return Ok(BigInt::from(0));
    }
    if n.bits() == 0 {
        return Ok(BigInt::from(1));
    }
    let c = count(&((n - 1) / k + 1))?;
    Ok(descending(n, k, c))
}
/// n!; 0 for n < 0.
pub fn factorial_exact(n: &BigInt) -> Result<BigInt, Error> {
    factorialk_exact(n, &BigInt::from(1))
}
/// n!!; 0 for n < 0.
pub fn factorial2_exact(n: &BigInt) -> Result<BigInt, Error> {
    factorialk_exact(n, &BigInt::from(2))
}

/// Up to this n, and if j >= n/256, the binomial is built from its prime factors.
const SIEVE: u64 = 1 << 27;

/// C(n, k); 0 where n < 0, k < 0 or k > n.
pub fn comb_exact(n: &BigInt, k: &BigInt) -> Result<BigInt, Error> {
    if is_neg(n) || is_neg(k) || k > n {
        return Ok(BigInt::from(0));
    }
    let other = n - k;
    let j = count(if *k < other { k } else { &other })?;
    if j == 0 {
        return Ok(BigInt::from(1));
    }
    if let Some(n) = small(n).filter(|&n| n <= SIEVE && j >= 64 && j >= n / 256) {
        return Ok(by_primes(n, j));
    }
    if n.bits() <= 64 {
        let v = (0..j).map(|i| small(n).unwrap_or(0) - i).collect();
        return Ok(product(cancel_factorial(v, |p| small(&(n % p)).unwrap_or(0))));
    }
    let v = (0..j).map(|i| n - i).collect();
    Ok(product(cancel_factorial(v, |p| small(&(n % p)).unwrap_or(0))))
}
/// A factor whose small primes can be taken out.
trait Factor: Into<BigInt> {
    /// Divides by p as often as it goes, at most `most` times, and counts.
    fn strip(&mut self, p: u64, most: u64) -> u64;
}
impl Factor for u64 {
    fn strip(&mut self, p: u64, most: u64) -> u64 {
        let mut c = 0;
        while c < most && *self % p == 0 {
            *self /= p;
            c += 1;
        }
        c
    }
}
impl Factor for BigInt {
    fn strip(&mut self, p: u64, most: u64) -> u64 {
        let mut c = 0;
        while c < most && (&*self % p).bits() == 0 {
            *self = &*self / p;
            c += 1;
        }
        c
    }
}
/// Factors whose product is v[0] v[1] ... v[j-1]/j! for v[i] = n - i. Each prime p <= j is taken out of the
/// v[i] that it divides, i = n mod p, p + n mod p, ..., until j! is used up. The quotient is an integer, so
/// there is always enough. No large number is divided.
fn cancel_factorial<T: Factor>(mut v: Vec<T>, residue: impl Fn(u64) -> u64) -> Vec<BigInt> {
    let j = v.len() as u64;
    let mut work = 0;
    each_prime(j, |p| {
        // the exponent of p in j!: j/p + j/p^2 + ...
        let (mut need, mut q) = (0, j / p);
        while q > 0 {
            need += q;
            q /= p;
        }
        for x in v.iter_mut().skip(residue(p) as usize).step_by(p as usize) {
            if need == 0 {
                break;
            }
            need -= x.strip(p, need);
            work += 1;
            if work % 4096 == 0 {
                check();
            }
        }
    });
    let mut out = Vec::with_capacity(v.len());
    for (i, x) in v.into_iter().enumerate() {
        if i % 4096 == 0 {
            check();
        }
        out.push(x.into());
    }
    out
}
/// C(n + k - 1, k), combinations with repetition; 1 for k = 0 and n >= 0, 0 where n <= 0 or k < 0.
pub fn comb_repetition_exact(n: &BigInt, k: &BigInt) -> Result<BigInt, Error> {
    if k.bits() == 0 && !is_neg(n) {
        return Ok(BigInt::from(1));
    }
    comb_exact(&(n + k - 1), k)
}
/// Calls f with each prime up to n, in order: the sieve of Eratosthenes on odd numbers.
fn each_prime(n: u64, mut f: impl FnMut(u64)) {
    if n >= 2 {
        f(2);
    }
    // composite[i]: whether 2i + 1 is composite
    let half = n.div_ceil(2) as usize;
    let mut composite = vec![0u64; half / 64 + 1];
    for i in 1..half {
        if i % 65536 == 0 {
            check();
        }
        if (composite[i / 64] >> (i % 64)) & 1 == 1 {
            continue;
        }
        let p = 2 * i + 1;
        if p <= 2 * half / p {
            let mut q = p * p / 2;
            while q < half {
                composite[q / 64] |= 1 << (q % 64);
                q += p;
            }
        }
        f(p as u64);
    }
}
/// The exponent of p in C(n, j) is the number of carries when j and n-j are added in base p (Kummer).
fn by_primes(n: u64, j: u64) -> BigInt {
    let mut w = Words::new();
    each_prime(n, |p| {
        let (mut a, mut b, mut carry) = (j, n - j, 0);
        while a + b + carry >= p {
            carry = (a % p + b % p + carry >= p) as u64;
            if carry == 1 {
                w.push(p);
            }
            a /= p;
            b /= p;
        }
    });
    w.product()
}

/// Partitions of n things into k blocks; 0 where n < 0, k < 0 or k > n.
pub fn stirling2_exact(n: &BigInt, k: &BigInt) -> Result<BigInt, Error> {
    if is_neg(n) || is_neg(k) || k > n {
        return Ok(BigInt::from(0));
    }
    if k.bits() <= 1 || k == n {
        // (S(n, 0) = 0 for n > 0)
        return Ok(BigInt::from((k.bits() == 1 || k == n) as u32));
    }
    count(&(n - k))?;
    Ok(stirling2_unbounded(n, k))
}
/// The same for 1 <= k <= n: the caller knows that d = n-k is a possible length.
pub(crate) fn stirling2_unbounded(n: &BigInt, k: &BigInt) -> BigInt {
    let Some(d) = small(&(n - k)) else { return BigInt::from(0) };
    if d == 0 {
        return BigInt::from(1);
    }
    if let Some(k) = small(k).filter(|&k| k <= 2 * d) {
        // DLMF 26.8.22
        let mut t = vec![BigInt::from(1); k as usize];
        for _ in 0..d {
            check();
            let mut left = BigInt::from(0);
            for (i, v) in t.iter_mut().enumerate() {
                left += &*v * (i as u64 + 1);
                v.clone_from(&left);
            }
        }
        return t.pop().unwrap_or_default();
    }
    // sum over j < d of E(d, j) C(n+d-1-j, 2d) (SPEC.md, Stirling numbers)
    let mut row = vec![BigInt::from(1)];
    for m in 2..=d {
        check();
        let mut next = Vec::with_capacity(m as usize);
        for j in 0..m {
            let mut e = row.get(j as usize).map_or(BigInt::from(0), |e| e * (j + 1));
            if j > 0 {
                e += &row[j as usize - 1] * (2 * m - 1 - j);
            }
            next.push(e);
        }
        row = next;
    }
    // With N = n+d-1, C(N-j, 2d) = C(N, 2d) (q_0 ... q_(j-1))/(p_0 ... p_(j-1)), p_i = N - i, q_i = N - 2d - i.
    // The p_i, i < d, are among the factors of C(N, 2d), so that only (2d)! has to be divided out.
    let top = n + (d - 1);
    let (_, _, t) = split(&row, 0, &top, &(&top - 2 * d));
    check();
    let one = BigInt::from(1);
    let rest = descending(&(&top - d), &one, d);
    check();
    let all = t * rest;
    check();
    div_exact(all, &descending(&BigInt::from(2 * d), &one, 2 * d))
}
/// For the terms e_l, ..., e_(r-1), given with l: the products P of p_i and Q of q_i for l <= i < r, and
/// T = sum over j of e_j q_l ... q_(j-1) p_j ... p_(r-1). Halves combine as T = T1 P2 + Q1 T2.
fn split(e: &[BigInt], l: u64, p: &BigInt, q: &BigInt) -> (BigInt, BigInt, BigInt) {
    if let [e] = e {
        let (p, q) = (p - l, q - l);
        let t = e * &p;
        return (p, q, t);
    }
    let (a, b) = e.split_at(e.len() / 2);
    let (p1, q1, t1) = split(a, l, p, q);
    let (p2, q2, t2) = split(b, l + a.len() as u64, p, q);
    check();
    let t = t1 * &p2;
    check();
    let t = t + &q1 * t2;
    check();
    let p = p1 * p2;
    check();
    (p, q1 * q2, t)
}
