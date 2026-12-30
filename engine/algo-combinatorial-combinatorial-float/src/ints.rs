//! Integer arguments, results as doubles: a product in 128 bits whose error is below 2^-GUARD, rounded
//! once. Where that leaves the rounding open, the exact integer decides.

use crate::exact;
use crate::x::{X, GUARD};
use sagebrush_bigint::BigInt;

/// The largest n with n! in the table: C(1029, 514) is the largest central binomial below 2^1024.
const TABLE: usize = 1100;
/// n!, each at most 2^-127 n off, relatively.
static FACTORIAL: [X; TABLE + 1] = {
    let mut t = [X::ONE; TABLE + 1];
    let mut i = 2;
    while i <= TABLE {
        t[i] = t[i - 1].mul(X::from_u64(i as u64));
        i += 1;
    }
    t
};

/// The exact integer x (a double without a fraction).
pub fn big(x: f64) -> BigInt {
    let v = X::from_f64(x);
    let m = BigInt::from(v.m);
    let m = if v.e >= 0 { m << v.e } else { m >> -v.e };
    if v.neg { -m } else { m }
}
/// The nearest double to n >= 0, halves to even.
pub fn big_to_f64(n: &BigInt) -> f64 {
    let bits = n.bits();
    if bits <= 128 {
        return top_bits(n, 0).to_f64();
    }
    let cut = bits - 128;
    let mut x = top_bits(&(n >> cut), cut as i64);
    // a bit for "something below" is enough: a tie or not is all that's asked
    if n.trailing_zeros().is_some_and(|z| z < cut) {
        x.m |= 1;
    }
    x.to_f64()
}
fn top_bits(n: &BigInt, e: i64) -> X {
    let d = n.to_u64_digits().1;
    let at = |i: usize| d.get(i).copied().unwrap_or(0);
    X::from_u64(at(1)).scale(64).add(X::from_u64(at(0))).scale(e)
}
/// num/den to the nearest double, for positive integers.
pub fn ratio_to_f64(num: &BigInt, den: &BigInt) -> f64 {
    let s = 130 + den.bits() as i64 - num.bits() as i64;
    let (a, b) = if s >= 0 { (num << s, den.clone()) } else { (num.clone(), den << -s) };
    let q = &a / &b;
    let rest = a - &q * &b;
    // q has 130 or 131 bits; the last says whether there was a rest
    let q = (q << 1u32) + BigInt::from((rest.bits() > 0) as u32);
    let cut = q.bits() - 128;
    let mut x = top_bits(&(&q >> cut), cut as i64 - s - 1);
    if q.trailing_zeros().is_some_and(|z| z < cut) {
        x.m |= 1;
    }
    x.to_f64()
}

/// Rounds x, which is within 2^-GUARD of an integer >= 0 (relatively), as that integer.
fn finish(x: X, exact: impl FnOnce() -> BigInt) -> f64 {
    if !x.is_zero() && x.top() < GUARD as i64 - 2 {
        // the integer is the nearest one
        return x.nearest_integer().to_f64();
    }
    if x.decided() { x.to_f64() } else { big_to_f64(&exact()) }
}

/// (n choose j) for 2j <= n; None if it is 2^1024 or more.
fn choose(n: X, j: u64) -> Option<X> {
    if j == 0 {
        return Some(X::ONE);
    }
    // C(n, j) >= (n/j)^j
    let log = n.top() - (64 - j.leading_zeros()) as i64;
    if j >= 1024 || j as i64 * log >= 1024 {
        return None;
    }
    if n.top() <= 10 {
        let m = (n.m >> (127 - n.top())) as usize;
        if m <= TABLE {
            let j = j as usize;
            return Some(FACTORIAL[m].div(FACTORIAL[j].mul(FACTORIAL[m - j])));
        }
    }
    let p = (1..j).fold(n, |p, i| p.mul(n.sub(X::from_u64(i))));
    Some(p.div(FACTORIAL[j as usize]))
}
fn choose_exact(n: BigInt, j: u64) -> BigInt {
    let mut c = BigInt::from(1);
    for i in 0..j {
        c = c * (&n - i) / (i + 1);
    }
    c
}

/// C(n, k) for integers 0 <= k <= n.
pub fn comb(n: f64, k: f64) -> f64 {
    // (n - k is exact where it is the smaller one)
    let j = k.min(n - k);
    if j >= 1024.0 {
        return f64::INFINITY;
    }
    let j = j as u64;
    choose(X::from_f64(n), j).map_or(f64::INFINITY, |c| finish(c, || choose_exact(big(n), j)))
}
/// C(n + k - 1, k) for integers n >= 1, k >= 0. (n - 1 is not a double from 2^53 on.)
pub fn repetition(n: f64, k: f64) -> f64 {
    let j = k.min(n - 1.0);
    if j >= 1024.0 {
        return f64::INFINITY;
    }
    let j = j as u64;
    let top = X::from_f64(n).add(X::from_f64(k)).sub(X::ONE);
    choose(top, j).map_or(f64::INFINITY, |c| finish(c, || choose_exact(big(n) + big(k) - 1, j)))
}
/// n(n-k)(n-2k)..., as many factors as are positive but at most `most`; n, k >= 1.
fn descending(n: f64, k: f64, most: f64) -> f64 {
    let (step, mut t) = (X::from_f64(k), X::from_f64(n));
    let (mut p, mut i) = (X::ONE, 0u64);
    // m factors have a product of at least m!, so at most 171 are taken
    while !t.is_zero() && !t.neg && (i as f64) < most {
        p = p.mul(t);
        if p.top() > 1024 {
            return f64::INFINITY;
        }
        t = t.sub(step);
        i += 1;
    }
    finish(p, || (0..i).fold(BigInt::from(1), |p, j| p * (big(n) - big(k) * j)))
}
/// n(n-1)...(n-k+1) for integers 0 <= k <= n.
pub fn perm(n: f64, k: f64) -> f64 {
    if k >= 171.0 {
        // at least k!
        return f64::INFINITY;
    }
    descending(n, 1.0, k)
}
/// n(n-k)(n-2k)... for integers n >= 0, k >= 1.
pub fn multifactorial(n: f64, k: f64) -> f64 {
    descending(n, k, f64::INFINITY)
}

/// Partitions of n things into k blocks, for integers 0 <= k <= n.
pub fn stirling2(n: f64, k: f64) -> f64 {
    if k == 0.0 {
        return if n == 0.0 { 1.0 } else { 0.0 };
    }
    if k == 1.0 || k == n {
        return 1.0;
    }
    // S(n, k) >= k^(n-k). (Where n-k is rounded, it is above 2^52.)
    let (d, xk) = (n - k, X::from_f64(k));
    if d * xk.top() as f64 >= 1024.0 {
        return f64::INFINITY;
    }
    let d = d as usize;
    let s = if k <= 2.0 * d as f64 { few_blocks(k as usize, d) } else { many_blocks(n, k, d) };
    if s.top() > 1024 {
        return f64::INFINITY;
    }
    finish(s, || exact::stirling2_unbounded(&big(n), &big(k)))
}
/// S(k+d, k) by DLMF 26.8.22, d passes over the row of k numbers.
fn few_blocks(k: usize, d: usize) -> X {
    let mut t = vec![X::ONE; k];
    for _ in 0..d {
        let mut left = X::ZERO;
        for (i, v) in t.iter_mut().enumerate() {
            left = v.mul(X::from_u64(i as u64 + 1)).add(left);
            *v = left;
        }
    }
    t[k - 1]
}
/// S(n, n-d) = sum over j < d of E(d, j) C(n+d-1-j, 2d) (SPEC.md, Stirling numbers), n - d > 2d.
fn many_blocks(n: f64, k: f64, d: usize) -> X {
    let mut row = vec![X::ONE];
    for m in 2..=d as u64 {
        let old = |j: u64| row.get(j as usize).copied().unwrap_or(X::ZERO);
        row = (0..m)
            .map(|j| {
                let a = old(j).mul(X::from_u64(j + 1));
                if j == 0 { a } else { a.add(old(j - 1).mul(X::from_u64(2 * m - 1 - j))) }
            })
            .collect();
    }
    let two_d = 2 * d as u64;
    let top = X::from_f64(n).add(X::from_u64(d as u64 - 1));
    let mut c = (0..two_d).fold(X::ONE, |p, i| p.mul(top.sub(X::from_u64(i)))).div(FACTORIAL[two_d as usize]);
    let (mut s, low) = (X::ZERO, X::from_f64(k).sub(X::ONE));
    for (j, &e) in row.iter().enumerate() {
        s = s.add(e.mul(c));
        // C(N-1, 2d) = C(N, 2d) (N-2d)/N with N = top - j, N - 2d = k - 1 - j
        let less = X::from_u64(j as u64);
        c = c.mul(low.sub(less)).div(top.sub(less));
    }
    s
}
