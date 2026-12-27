//! Wigner 3j, 6j and 9j symbols, Clebsch-Gordan, Racah W and Gaunt coefficients: exact values s sqrt(n) / q, their
//! correctly rounded doubles, and whole families of 3j symbols in double precision. See SPEC.md.
//!
//! Every angular momentum and projection is passed doubled: 2j, 2m.
#[allow(dead_code)]
mod dd;
mod exact;
mod family;
mod nat;

pub use exact::Exact;
pub use family::{family_3j, Family};
pub use nat::Nat;

use exact::Powers;
use std::fmt;

/// The largest 2j for a family: up to here all products of whole numbers in family.rs and `Racah::vanishes` fit
/// their types (SPEC.md, 4.6). The exact functions take every 2j that an i32 holds.
pub const MAX_TWO_J_FAMILY: i32 = 1_000_000;

/// Asked again and again during the work; true ends it with `Error::Cancelled`.
pub type Stop<'a> = &'a mut dyn FnMut() -> bool;

/// Asks `stop` after every so many steps of work with single words, however they are spread over the loops.
pub(crate) struct Poll<'a> {
    stop: Stop<'a>,
    done: usize,
}

impl<'a> Poll<'a> {
    /// Some milliseconds.
    const EVERY: usize = 1 << 21;

    pub(crate) fn new(stop: Stop<'a>) -> Poll<'a> {
        Poll { stop, done: 0 }
    }

    pub(crate) fn ask(&mut self) -> Result<(), Error> {
        self.done = 0;
        if (self.stop)() { Err(Error::Cancelled) } else { Ok(()) }
    }

    /// Before `steps` more steps.
    pub(crate) fn work(&mut self, steps: usize) -> Result<(), Error> {
        self.done += steps;
        if self.done > Self::EVERY { self.ask() } else { Ok(()) }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// An angular momentum is negative.
    Negative,
    /// An angular momentum of a family is above `MAX_TWO_J_FAMILY`.
    TooLarge,
    /// j - m isn't an integer.
    Parity,
    /// `stop` said true.
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Error::Negative => "an angular momentum is negative",
            Error::TooLarge => "an angular momentum is above the limit",
            Error::Parity => "j - m is not an integer",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}

/// Checks every angular momentum.
fn momenta<const K: usize>(two_j: [i32; K], max: i32) -> Result<[i64; K], Error> {
    for j in two_j {
        if j < 0 {
            return Err(Error::Negative);
        }
        if j > max {
            return Err(Error::TooLarge);
        }
    }
    Ok(two_j.map(i64::from))
}

fn projections(two_j: &[i64], two_m: &[i64]) -> Result<(), Error> {
    if two_j.iter().zip(two_m).any(|(j, m)| (j + m) % 2 != 0) { Err(Error::Parity) } else { Ok(()) }
}

/// Whether a, b, c (doubled) can be the sides of a triangle with an integer sum.
fn triangle([a, b, c]: [i64; 3]) -> bool {
    (a + b + c) % 2 == 0 && c <= a + b && a <= b + c && b <= c + a
}

fn odd(x: i64) -> bool {
    x % 2 != 0
}

/// Adds the factorials of Delta(a b c)^2 = (a+b-c)! (a-b+c)! (-a+b+c)! / (a+b+c+1)!, arguments doubled.
fn delta(p: &mut Powers, [a, b, c]: [i64; 3], poll: &mut Poll) -> Result<(), Error> {
    for x in [a + b - c, a - b + c, b + c - a] {
        p.factorial(x / 2, 1, poll)?;
    }
    p.factorial((a + b + c) / 2 + 1, -1, poll)
}

/// A factor from one term to the next: a numerator and a denominator, each as two numbers below 2^63.
type Step = ([i64; 2], [i64; 2]);

/// first - second + third - ..., where term k+1 is term k times ratio(k), and `last` is the number of the last term,
/// from 0. All terms are integers. Returns (the sum is negative, its size).
fn alternating(first: Nat, last: i64, ratio: impl Fn(i64) -> Step, poll: &mut Poll) -> Result<(bool, Nat), Error> {
    let (mut t, mut even, mut odd) = (first, Nat::default(), Nat::default());
    for k in 0..=last {
        if k % 32 == 0 {
            poll.ask()?;
        }
        poll.work(3 * t.len())?;
        if k % 2 == 0 { even.add_assign(&t) } else { odd.add_assign(&t) }
        if k < last {
            let (num, den) = ratio(k);
            let ([n1, n2], [d1, d2]) = (num.map(|x| x as u64), den.map(|x| x as u64));
            // one pass for both numbers if their product is a word: so for all 2j up to 40000
            match n1.checked_mul(n2) {
                Some(n) => t.mul_word(n),
                None => {
                    t.mul_word(n1);
                    t.mul_word(n2);
                }
            }
            match d1.checked_mul(d2) {
                Some(d) => t.div_exact(d),
                None => {
                    t.div_exact(d1);
                    t.div_exact(d2);
                }
            }
        }
    }
    let (size, less) = even.distance(odd);
    Ok((less, size))
}

/// The sum of a 3j symbol: over s from `from` to `to` of (-1)^s C(a, s) C(b, x-s) C(c, y-s), SPEC.md, 3.1.
struct Racah {
    a: i64,
    b: i64,
    c: i64,
    x: i64,
    y: i64,
    from: i64,
    to: i64,
}

impl Racah {
    fn new(j: [i64; 3], m: [i64; 3]) -> Racah {
        let (a, b, c) = ((j[0] + j[1] - j[2]) / 2, (j[0] - j[1] + j[2]) / 2, (j[1] + j[2] - j[0]) / 2);
        let (x, y) = ((j[0] - m[0]) / 2, (j[1] + m[1]) / 2);
        Racah { a, b, c, x, y, from: 0.max(x - b).max(y - c), to: a.min(x).min(y) }
    }

    /// Term number k+1 (from 0) over term number k, without the sign.
    fn step(&self, k: i64) -> Step {
        let s = self.from + k;
        ([self.a - s, (self.x - s) * (self.y - s)], [s + 1, (self.b - self.x + s + 1) * (self.c - self.y + s + 1)])
    }

    /// The same as two numbers; for families, where these products are below 2^61 (SPEC.md, 4.6).
    fn ratio(&self, k: i64) -> (i64, i64) {
        let ([n1, n2], [d1, d2]) = self.step(k);
        (n1 * n2, d1 * d2)
    }

    /// Whether the sum is 0 modulo the two numbers of `MODULI`. If not, it isn't 0: that is certain. SPEC.md, 4.4.
    fn vanishes(&self, stop: Stop) -> Result<bool, Error> {
        // sum = first * n/d with n/d = 1 - r(0) (1 - r(1) (1 - ...)); first and d are products of numbers below the moduli
        let mut nd = MODULI.map(|_| (1, 1));
        for k in (0..self.to - self.from).rev() {
            if k % 4096 == 0 && stop() {
                return Err(Error::Cancelled);
            }
            let (num, den) = self.ratio(k);
            for ((n, d), m) in nd.iter_mut().zip(MODULI) {
                *d = m.mul(*d, den as u64);
                *n = m.sub(*d, m.mul(*n, num as u64));
            }
        }
        Ok(nd.iter().all(|x| x.0 == 0))
    }
}

/// 2^bits - less, a prime
#[derive(Clone, Copy)]
struct Modulus {
    bits: u32,
    less: u64,
}

const MODULI: [Modulus; 2] = [Modulus { bits: 61, less: 1 }, Modulus { bits: 62, less: 57 }];

impl Modulus {
    fn value(self) -> u64 {
        (1 << self.bits) - self.less
    }

    /// a b modulo this number, for a, b < 2^62.
    fn mul(self, a: u64, b: u64) -> u64 {
        // 2^bits = less: twice, then the rest is below twice the modulus
        let fold = |t: u128| (t >> self.bits) * u128::from(self.less) + (t & ((1 << self.bits) - 1));
        let t = fold(fold(u128::from(a) * u128::from(b))) as u64;
        if t >= self.value() { t - self.value() } else { t }
    }

    fn sub(self, a: u64, b: u64) -> u64 {
        if a >= b { a - b } else { a + self.value() - b }
    }
}

/// Whether the selection rules allow a 3j symbol other than 0.
fn allowed(j: [i64; 3], m: [i64; 3]) -> bool {
    triangle(j) && m[0] + m[1] + m[2] == 0 && (0..3).all(|i| m[i].abs() <= j[i])
}

/// The largest number whose factorial a triangle needs: a + b + c + 1. No prime above it divides anything here
/// (2j + 1 for one of its sides isn't larger).
fn limit([a, b, c]: [i64; 3]) -> i64 {
    (a + b + c) / 2 + 1
}

/// A 3j symbol that the selection rules allow, as (negative, integer, square), its value being integer * sqrt(square).
/// The arguments are checked; `primes` are those up to `limit(j)`.
fn three<'a>(j: [i64; 3], m: [i64; 3], primes: &'a [u32], poll: &mut Poll) -> Result<(bool, Nat, Powers<'a>), Error> {
    let r = Racah::new(j, m);
    let Racah { a, b, c, x, y, from, to } = r;
    let (mut p, mut first) = (Powers::one(primes), Nat::from_u64(1));
    p.binomial(a, from, poll)?;
    p.binomial(b, x - from, poll)?;
    p.binomial(c, y - from, poll)?;
    p.multiply(&mut first, poll)?;
    drop(p);
    let (negative, sum) = alternating(first, to - from, |k| r.step(k), poll)?;
    let mut square = Powers::one(primes);
    for i in 0..3 {
        square.factorial((j[i] + m[i]) / 2, 1, poll)?;
        square.factorial((j[i] - m[i]) / 2, 1, poll)?;
    }
    for n in [a, b, c, a + b + c + 1] {
        square.factorial(n, -1, poll)?;
    }
    Ok((negative ^ odd((j[0] - j[1] - m[2]) / 2 + from), sum, square))
}

/// The four triangles of the 6j symbol {j1 j2 j3; l1 l2 l3}.
fn faces([j1, j2, j3, l1, l2, l3]: [i64; 6]) -> [[i64; 3]; 4] {
    [[j1, j2, j3], [j1, l2, l3], [l1, j2, l3], [l1, l2, j3]]
}

/// A 6j symbol without its four factors Delta, as (negative, integer), the value being integer * rational; the rational
/// number is multiplied into `outer`. All four triangles must be right.
fn six(j: [i64; 6], outer: &mut Powers, primes: &[u32], poll: &mut Poll) -> Result<(bool, Nat), Error> {
    // SPEC.md, 3.2: a, the half sums over the triangles, with the largest first; b, those over the three quadrilaterals
    let mut a = faces(j).map(|t| (t[0] + t[1] + t[2]) / 2);
    a.sort_unstable_by(|x, y| y.cmp(x));
    let [j1, j2, j3, l1, l2, l3] = j;
    let b = [(j1 + j2 + l1 + l2) / 2, (j2 + j3 + l2 + l3) / 2, (j3 + j1 + l3 + l1) / 2];
    let to = b[0].min(b[1]).min(b[2]);
    let (mut p, mut first) = (Powers::one(primes), Nat::from_u64(1));
    outer.factorial(a[0] + 1, 1, poll)?;
    for i in 0..3 {
        p.binomial(b[i] - a[i + 1], a[0] - a[i + 1], poll)?;
        outer.factorial(b[i] - a[i + 1], -1, poll)?;
    }
    p.multiply(&mut first, poll)?;
    drop(p);
    let ratio = |k| {
        let t = a[0] + k;
        ([(t + 2) * (b[0] - t), (b[1] - t) * (b[2] - t)], [(k + 1) * (t + 1 - a[1]), (t + 1 - a[2]) * (t + 1 - a[3])])
    };
    let (negative, sum) = alternating(first, to - a[0], ratio, poll)?;
    Ok((negative ^ odd(a[0]), sum))
}

/// The 3j symbol (j1 j2 j3; m1 m2 m3).
pub fn wigner_3j(two_j: [i32; 3], two_m: [i32; 3], stop: Stop) -> Result<Exact, Error> {
    let (j, m) = (momenta(two_j, i32::MAX)?, two_m.map(i64::from));
    projections(&j, &m)?;
    if !allowed(j, m) {
        return Ok(Exact::zero());
    }
    let poll = &mut Poll::new(stop);
    let primes = exact::primes(limit(j), poll)?;
    let (neg, s, square) = three(j, m, &primes, poll)?;
    Exact::new(neg, s, &square, false, poll)
}

/// The Clebsch-Gordan coefficient <j1 m1 j2 m2 | j3 m3> = (-1)^(j1-j2+m3) sqrt(2 j3+1) (j1 j2 j3; m1 m2 -m3).
pub fn clebsch_gordan(two_j: [i32; 3], two_m: [i32; 3], stop: Stop) -> Result<Exact, Error> {
    let (j, [m1, m2, m3]) = (momenta(two_j, i32::MAX)?, two_m.map(i64::from));
    projections(&j, &[m1, m2, m3])?;
    if !allowed(j, [m1, m2, -m3]) {
        return Ok(Exact::zero());
    }
    let poll = &mut Poll::new(stop);
    let primes = exact::primes(limit(j), poll)?;
    let (neg, s, mut square) = three(j, [m1, m2, -m3], &primes, poll)?;
    square.number(j[2] + 1, 1);
    Exact::new(neg ^ odd((j[0] - j[1] + m3) / 2), s, &square, false, poll)
}

fn six_j(j: [i64; 6], negate: bool, stop: Stop) -> Result<Exact, Error> {
    if !faces(j).into_iter().all(triangle) {
        return Ok(Exact::zero());
    }
    let poll = &mut Poll::new(stop);
    let primes = exact::primes(faces(j).map(limit).into_iter().fold(0, i64::max), poll)?;
    let (mut outer, mut square) = (Powers::one(&primes), Powers::one(&primes));
    let (negative, s) = six(j, &mut outer, &primes, poll)?;
    square.times(&outer, 2);
    drop(outer);
    for t in faces(j) {
        delta(&mut square, t, poll)?;
    }
    Exact::new(negative ^ negate, s, &square, false, poll)
}

/// The 6j symbol {j1 j2 j3; l1 l2 l3}.
pub fn wigner_6j(two_j: [i32; 3], two_l: [i32; 3], stop: Stop) -> Result<Exact, Error> {
    let ([j1, j2, j3], [l1, l2, l3]) = (two_j, two_l);
    six_j(momenta([j1, j2, j3, l1, l2, l3], i32::MAX)?, false, stop)
}

/// Racah's W(a b c d; e f) = (-1)^(a+b+c+d) {a b e; d c f}; the argument is [2a, 2b, 2c, 2d, 2e, 2f].
pub fn racah_w(two_abcdef: [i32; 6], stop: Stop) -> Result<Exact, Error> {
    let [a, b, c, d, e, f] = momenta(two_abcdef, i32::MAX)?;
    six_j([a, b, e, d, c, f], odd((a + b + c + d) / 2), stop)
}

/// The 9j symbol with the given rows.
pub fn wigner_9j(two_j: [[i32; 3]; 3], stop: Stop) -> Result<Exact, Error> {
    let [r1, r2, r3] = two_j;
    let [a, b, c, d, e, f, g, h, i] =
        momenta([r1[0], r1[1], r1[2], r2[0], r2[1], r2[2], r3[0], r3[1], r3[2]], i32::MAX)?;
    let lines = [[a, b, c], [d, e, f], [g, h, i], [a, d, g], [b, e, h], [c, f, i]];
    if !lines.into_iter().all(triangle) {
        return Ok(Exact::zero());
    }
    // SPEC.md, 3.3: the sum over x of (-1)^(2x) (2x+1) {a d g; h i x} {b e h; d x f} {c f i; x a b}
    let from = (a - i).abs().max((d - h).abs()).max((b - f).abs());
    let to = (a + i).min(d + h).min(b + f);
    let poll = &mut Poll::new(stop);
    let highest = lines.into_iter().chain([[a, i, to], [d, h, to], [b, f, to]]).map(limit).fold(0, i64::max);
    let primes = exact::primes(highest, poll)?;
    // so far: (-1)^negative sum * common
    let (mut negative, mut sum, mut common) = (false, Nat::default(), Powers::one(&primes));
    for x in (from..=to).step_by(2) {
        let mut p = Powers::one(&primes);
        let (n1, mut t) = six([a, d, g, h, i, x], &mut p, &primes, poll)?;
        let (n2, t2) = six([b, e, h, d, x, f], &mut p, &primes, poll)?;
        let (n3, t3) = six([c, f, i, x, a, b], &mut p, &primes, poll)?;
        // each of these is a face of two of the three 6j symbols
        for t in [[a, i, x], [d, h, x], [b, f, x]] {
            delta(&mut p, t, poll)?;
        }
        p.number(x + 1, 1);
        t = t.mul(&t2, poll)?.mul(&t3, poll)?;
        if t.is_zero() {
            continue;
        }
        let old = common.clone();
        common.common(&p);
        for (y, z) in [(old, &mut sum), (p, &mut t)] {
            let mut up = y;
            up.times(&common, -1);
            up.multiply(z, poll)?;
        }
        let minus = n1 ^ n2 ^ n3 ^ odd(x);
        if minus == negative {
            sum.add_assign(&t);
        } else {
            let (size, less) = sum.distance(t);
            (sum, negative) = (size, negative ^ less);
        }
    }
    let mut square = Powers::one(&primes);
    square.times(&common, 2);
    drop(common);
    for t in lines {
        delta(&mut square, t, poll)?;
    }
    poll.ask()?;
    Exact::new(negative, sum, &square, false, poll)
}

/// The Gaunt coefficient: the integral of Y_l1,m1 Y_l2,m2 Y_l3,m3 over the unit sphere, no factor conjugated.
pub fn gaunt(two_l: [i32; 3], two_m: [i32; 3], stop: Stop) -> Result<Exact, Error> {
    let (l, m) = (momenta(two_l, i32::MAX)?, two_m.map(i64::from));
    // l must be an integer: it stands above 0 in one of the two 3j symbols
    projections(&l, &[0; 3])?;
    projections(&l, &m)?;
    // m = 0 gives 0 if the sum of the l is odd (DLMF 34.3.5)
    if odd((l[0] + l[1] + l[2]) / 2) || !allowed(l, m) {
        return Ok(Exact::zero());
    }
    let poll = &mut Poll::new(stop);
    let primes = exact::primes(limit(l), poll)?;
    let (n1, s1, mut square) = three(l, m, &primes, poll)?;
    let (n2, s2, other) = three(l, [0; 3], &primes, poll)?;
    square.times(&other, 1);
    drop(other);
    for l in l {
        square.number(l + 1, 1);
    }
    square.number(4, -1);
    Exact::new(n1 ^ n2, s1.mul(&s2, poll)?, &square, true, poll)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The residues against the exact sums, for all 2j <= 9 and some sums with hundreds of terms.
    #[test]
    fn vanishing_sums() {
        let (mut zeros, mut others) = (0, 0);
        let mut test = |j: [i64; 3], m: [i64; 3]| {
            if allowed(j, m) {
                let mut never = || false;
                let poll = &mut Poll::new(&mut never);
                let primes = exact::primes(limit(j), poll).unwrap();
                let (_, s, _) = three(j, m, &primes, poll).unwrap();
                assert_eq!(Racah::new(j, m).vanishes(&mut || false), Ok(s.is_zero()), "{j:?} {m:?}");
                if s.is_zero() { zeros += 1 } else { others += 1 }
            }
        };
        for a in 0..=9 {
            for b in 0..=9 {
                for c in ((a - b as i64).abs()..=(a + b).min(9)).step_by(2) {
                    for x in (-a..=a).step_by(2) {
                        for y in (-b..=b).step_by(2) {
                            test([a, b, c], [x, y, -x - y]);
                        }
                    }
                }
            }
        }
        for k in 0..40 {
            test([1000 + 2 * k, 1200, 1400], [0; 3]);
            test([1000 + 2 * k, 1200, 1400], [2 * k, 6, -6 - 2 * k]);
        }
        assert!(zeros > 150 && others > 3000, "{zeros} {others}");
    }

    /// A question for every 4096 terms, and each is obeyed.
    #[test]
    fn stopped_sums() {
        let r = Racah::new([200000, 199998, 200000], [1000, -2000, 1000]); // 99000 terms
        let ask = |at: usize| {
            let mut n = 0;
            let v = r.vanishes(&mut || {
                n += 1;
                n == at
            });
            (n, v)
        };
        assert_eq!(ask(0), (25, Ok(true)));
        for at in [1, 2, 25] {
            assert_eq!(ask(at), (at, Err(Error::Cancelled)));
        }
    }

    /// A sum that only one of the two moduli divides isn't 0. Two terms, 1 - r with r = a x y / 1: r = 2^61 gives
    /// 1 - 2^61 = -p1, r = 2^62 - 56 gives -p2. (No symbol within the limits is known to have such a sum.)
    #[test]
    fn both_moduli_count() {
        for (a, zeros) in [(1 << 61, [true, false]), ((1 << 62) - 56, [false, true])] {
            for (m, zero) in MODULI.into_iter().zip(zeros) {
                assert_eq!(m.sub(1, m.mul(1, a as u64)) == 0, zero);
            }
            let r = Racah { a, b: 1, c: 1, x: 1, y: 1, from: 0, to: 1 };
            assert_eq!(r.ratio(0), (a, 1));
            assert_eq!(r.vanishes(&mut || false), Ok(false));
        }
    }

    #[test]
    fn moduli() {
        for m in MODULI {
            let p = m.value();
            let big = |a: u64, b: u64| (u128::from(a) * u128::from(b) % u128::from(p)) as u64;
            for a in [0, 1, 2, 3, p / 2, p - 2, p - 1, p, (1 << 54) - 1, (1 << 62) - 1] {
                for b in [0, 1, 7, p / 3, p - 1, (1 << 62) - 1] {
                    assert_eq!(m.mul(a, b), big(a, b));
                }
            }
            assert_eq!((m.sub(5, 7), m.sub(7, 7), m.sub(7, 5)), (p - 2, 0, 2));
            // prime: Miller and Rabin's test with the first 12 primes
            let power = |mut b: u64, mut e: u64| {
                let mut r = 1;
                while e > 0 {
                    if e % 2 == 1 {
                        r = big(r, b);
                    }
                    b = big(b, b);
                    e /= 2;
                }
                r
            };
            let k = (p - 1).trailing_zeros();
            for b in [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
                let mut x = power(b, (p - 1) >> k);
                let mut good = x == 1 || x == p - 1;
                for _ in 1..k {
                    x = big(x, x);
                    good |= x == p - 1;
                }
                assert!(good, "{p} {b}");
            }
        }
    }
}
