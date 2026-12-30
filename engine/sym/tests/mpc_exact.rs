//! Random cases against exact rational numbers.  A result isn't rounded a second
//! time here: `nearest` checks the distance, and the ties, by its definition.
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::BigInt;
use std::panic::{catch_unwind, set_hook, take_hook, AssertUnwindSafe};
use sagebrush_sym::mpc::{pow_big, pow_int, Mpc};
use sagebrush_sym::mpnum::{Mp, Sp, MAX_EXP};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // splitmix64
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: i64) -> i64 {
        (self.next() % n as u64) as i64
    }
    fn mantissa(&mut self, p: u32) -> BigInt {
        let top = BigInt::one() << (p - 1) as usize;
        let mut m = BigInt::zero();
        for _ in 0..p / 64 + 1 {
            m = (m << 64usize) + BigInt::from(self.next());
        }
        let m = match self.below(6) {
            0 => top,
            1 => top * 2 - 1,
            2 => top + 1,
            3 => {
                let k = self.below(p as i64) as usize;
                (((m % &top) + top) >> k) << k
            }
            _ => m % &top + top,
        };
        if self.below(2) == 0 { m } else { -m }
    }
    fn mpc(&mut self, p: u32, scale: i64) -> Mpc {
        let mut x = || {
            let e = self.below(2 * scale + 1) - scale - p as i64;
            if self.below(20) == 0 { Mp::zero(p, self.below(2) == 0) } else { Mp::fin(&self.mantissa(p), e, p) }
        };
        let (x, y) = (x(), x());
        let y = if self.below(12) == 0 { x.neg() } else { y };
        Mpc::new(x, y)
    }
}

/// n/d 2^e, d > 0
type Q = (BigInt, BigInt, i64);
fn shl(x: &BigInt, k: i64) -> BigInt {
    x << k as usize
}
fn sum(a: (BigInt, i64), b: (BigInt, i64)) -> (BigInt, i64) {
    let e = a.1.min(b.1);
    (shl(&a.0, a.1 - e) + shl(&b.0, b.1 - e), e)
}
fn prod(a: &Mp, b: &Mp) -> (BigInt, i64) {
    (&a.m * &b.m, a.e + b.e)
}

/// Is x the number of p bits nearest to q, the even one at a tie?
fn nearest(x: &Mp, (n, d, e): &Q) -> bool {
    if n.is_zero() || x.is_zero() || x.sp != Sp::Fin {
        return n.is_zero() && x.is_zero();
    }
    // |n/d 2^e - m 2^f| against 2^f/2, all times d 2^-g
    let g = x.e.min(*e) - 2;
    let (v, w, ulp) = (shl(n, e - g), shl(&(&x.m * d), x.e - g), shl(d, x.e - g));
    let gap = (&v - &w).abs();
    let low = x.m.abs() == BigInt::one() << (x.prec - 1) as usize && v.abs() < w.abs();
    let c = (gap * BigInt::from(if low { 4 } else { 2 })).cmp(&ulp);
    x.m.bits() == x.prec as u64 && x.top().abs() <= MAX_EXP && (c.is_lt() || c.is_eq() && !x.m.bit(0))
}

/// Is the refusal right: a part whose rounding is past the range? (to within a last place)
fn outside(q: &Q, p: u32) -> bool {
    if q.0.is_zero() {
        return false;
    }
    let (m, e) = sagebrush_sym::mpnum::round_q(&q.0, &q.1, p, q.2);
    (m.bits() as i64 + e).abs() > MAX_EXP
}

fn check(what: &str, z: &Mpc, w: &Mpc, f: impl FnOnce() -> Mpc, re: Q, im: Q) {
    let p = z.prec();
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(r) => assert!(nearest(&r.re, &re) && nearest(&r.im, &im), "{what} {} {} gives {}", z.wire(), w.wire(), r.wire()),
        Err(_) => assert!(outside(&re, p) || outside(&im, p), "{what} {} {} is refused", z.wire(), w.wire()),
    }
}

/// (x + iy)^k as integers times 2^(ke)
fn gauss(z: &Mpc, k: u64) -> (BigInt, BigInt, i64) {
    let e = match (z.re.is_zero(), z.im.is_zero()) {
        (true, _) => z.im.e,
        (_, true) => z.re.e,
        _ => z.re.e.min(z.im.e),
    };
    let int = |x: &Mp| if x.is_zero() { BigInt::zero() } else { shl(&x.m, x.e - e) };
    let (a, b) = (int(&z.re), int(&z.im));
    let (mut u, mut v) = (BigInt::one(), BigInt::zero());
    for _ in 0..k {
        (u, v) = (&u * &a - &v * &b, &u * &b + &v * &a);
    }
    (u, v, e * k as i64)
}

const PRECS: [u32; 11] = [2, 3, 4, 10, 24, 54, 64, 100, 200, 1000, 3000];

#[test]
fn random_cases() {
    let old = take_hook();
    set_hook(Box::new(|i| if i.payload().is::<&str>() || i.to_string().contains("mpc_exact") { eprintln!("{i}") }));
    let one = BigInt::one;
    let mut r = Rng(1);
    for i in 0..60_000usize {
        let p = if i % 20 == 0 { PRECS[r.below(11) as usize] } else { PRECS[r.below(9) as usize] };
        let scale = [2, 60, 300, 4090][r.below(4) as usize];
        let (mut z, w) = (r.mpc(p, scale), r.mpc(p, scale));
        if r.below(4) == 0 && scale < 4090 {
            // beside a cancellation, a tie or a short quotient
            let k = Mpc::new(Mp::fin(&BigInt::from(r.below(9) + 1), 0, p), Mp::fin(&BigInt::from(r.below(3)), 0, p));
            z = if r.below(2) == 0 { w.mul(&k) } else { w.conjugate().mul(&k) };
        }
        let (a, b, c, d) = (&z.re, &z.im, &w.re, &w.im);
        let neg = |(m, e): (BigInt, i64)| (-m, e);
        let int = |(m, e): (BigInt, i64)| (m, one(), e);
        let of = |x: &Mp| (x.m.clone(), x.e);
        check("+", &z, &w, || z.add(&w, '+'), int(sum(of(a), of(c))), int(sum(of(b), of(d))));
        check("-", &z, &w, || z.add(&w, '-'), int(sum(of(a), neg(of(c)))), int(sum(of(b), neg(of(d)))));
        check("*", &z, &w, || z.mul(&w), int(sum(prod(a, c), neg(prod(b, d)))), int(sum(prod(a, d), prod(b, c))));
        if !w.is_zero() {
            let (n, f) = sum(prod(c, c), prod(d, d));
            let over = |(m, e): (BigInt, i64)| (m, n.clone(), e - f);
            check("/", &z, &w, || z.div(&w), over(sum(prod(a, c), prod(b, d))), over(sum(prod(b, c), neg(prod(a, d)))));
            check("inv", &w, &w, || w.inv(), over(of(c)), over(neg(of(d))));
        }
        if i % 4 == 0 && p < 1000 && !z.is_zero() {
            let k = r.below(if i % 80 == 0 { 300 } else { 24 }) as u64 + 1;
            let (u, v, e) = gauss(&z, k);
            let n = BigInt::from(k);
            check(&format!("^{k}"), &z, &z, || z.pow_big(&n), (u.clone(), one(), e), (v.clone(), one(), e));
            let q = &u * &u + &v * &v;
            check(&format!("^-{k}"), &z, &z, || z.pow_big(&-&n), (u, q.clone(), -e), (-v, q, -e));
            if !a.is_zero() {
                let x = Mpc::from_real(a);
                let (u, _, e) = gauss(&x, k);
                let zero = || (BigInt::zero(), one(), 0);
                check(&format!("real ^{k}"), &x, &x, || Mpc::from_real(&pow_big(a, &n)), (u.clone(), one(), e), zero());
                let inv = (if u.is_negative() { -one() } else { one() }, u.abs(), -e);
                check(&format!("real ^-{k}"), &x, &x, || Mpc::from_real(&pow_big(a, &-&n)), inv, zero());
            }
        }
    }
    set_hook(old);
}

/// Long powers: z^n rounded at p bits is what the result at p + 200 bits rounds to,
/// and z^(j + k) = z^j z^k to all but a few of those bits.
#[test]
fn long_powers() {
    let mut r = Rng(2);
    for _ in 0..1500 {
        let p = PRECS[r.below(8) as usize];
        let k = r.below(p as i64) + 1;
        let x = Mp::fin(&(BigInt::one() << (p - 1) as usize), 1 - p as i64, p);
        let x = if r.below(2) == 0 { x } else { Mp::fin(&((BigInt::one() << p as usize) - 1), -(p as i64), p) };
        let z = Mpc::new(x, Mp::fin(&r.mantissa(p), -k - p as i64, p));
        let n = (BigInt::from(r.next()) << r.below(k + 1) as usize) >> 63usize;
        let n = if r.below(2) == 0 { n + 2 } else { -n - 2 };
        let q = p + 200;
        let wide = Mpc::new(z.re.round_to(q), z.im.round_to(q));
        let a = wide.pow_big(&n);
        assert!(z.pow_big(&n).same_value(&a.round_to(p)), "{} ^ {n}", z.wire());
        let j = &n >> 2usize;
        let b = wide.pow_big(&j).mul(&wide.pow_big(&(&n - &j)));
        let gap = a.add(&b, '-');
        assert!(gap.is_zero() || gap.log2_abs().1.exp2() * gap.log2_abs().0 < a.log2_abs().1.exp2() * a.log2_abs().0 - q as f64 + 3.0, "{} ^ {n}", z.wire());
    }
}

/// Sage's printed answers (obs/print.sage: every pair of nine parts, p = 2, 24, 100).
#[test]
fn sage_text() {
    let mut n = 0;
    for line in include_str!("mpc_sage_print.txt").lines() {
        let t: Vec<&str> = line.split('|').collect();
        let p: u32 = t[0].parse().unwrap();
        let part = |i: &str| match i.parse::<u32>().unwrap() {
            0 => Mp::zero(p, false),
            1 => Mp::zero(p, true),
            2 => Mp::from_f64(1.5, p),
            3 => Mp::from_f64(-2.25, p),
            4 => pow_int(&Mp::from_f64(10.0, p), 10),
            5 => pow_int(&Mp::from_f64(10.0, p), -10).neg(),
            6 => Mp::special(p, Sp::PosInf),
            7 => Mp::special(p, Sp::NegInf),
            _ => Mp::special(p, Sp::NaN),
        };
        let z = Mpc::new(part(t[1]), part(t[2]));
        assert_eq!((z.sage_str().as_str(), z.latex().as_str()), (t[4], t[6]), "{line}");
        n += 1;
    }
    assert_eq!(n, 243);
}

/// complexfield.md 9.3: z | 1/z | z^2 | z^3 | z^4 | z^-2 | z^-3 for the parts 0, 2, infinity,
/// NaN with their signs; x stands for any finite number.
#[test]
fn special_table() {
    let mut n = 0;
    for line in include_str!("mpc_special.txt").lines() {
        let row: Vec<(&str, &str)> = line.split('|').map(|t| t.trim().split_once(", ").unwrap()).collect();
        let part = |s: &str| Mp::from_f64(s.parse().unwrap(), 24);
        let z = Mpc::new(part(row[0].0), part(row[0].1));
        for (k, want) in [-1i64, 2, 3, 4, -2, -3].into_iter().zip(&row[1..]) {
            let r = z.pow_int(k);
            for (x, s) in [(&r.re, want.0), (&r.im, want.1)] {
                let ok = match s {
                    "x" | "-x" => x.sp == Sp::Fin && x.sign() == if s == "x" { 1 } else { -1 },
                    _ => x.same_value(&part(s)),
                };
                assert!(ok, "({})^{k} = {}", line, r.wire());
            }
            n += 1;
        }
    }
    assert_eq!(n, 49 * 6);
}
