//! The canonical form s sqrt(n) / q, and its correctly rounded double.
use crate::nat::Nat;
use crate::{Error, Poll, Stop};
use std::cmp::Ordering;
use std::fmt;

/// How much of the sieve is looked at between two questions to `Poll`.
const PART: usize = 1 << 20;

/// 2 and the odd primes up to n, by the sieve of Eratosthenes over the odd numbers.
pub(crate) fn primes(n: i64, poll: &mut Poll) -> Result<Vec<u32>, Error> {
    let half = (n as usize).div_ceil(2); // place i stands for 2 i + 1; place 0 for 2, the prime that isn't odd
    let mut composite = vec![false; half];
    let mut i = 1;
    while 2 * i * (i + 1) < half {
        if !composite[i] {
            // from p^2 on, a part at a time: one prime can take long
            let mut at = 2 * i * (i + 1);
            while at < half {
                let end = half.min(at.saturating_add((2 * i + 1) * 65536));
                composite[at..end].iter_mut().step_by(2 * i + 1).for_each(|c| *c = true);
                at = at.saturating_add((2 * i + 1) * 65536);
                poll.work(65536)?;
            }
        }
        i += 1;
    }
    let mut count = 0;
    for part in composite.chunks(PART) {
        poll.work(part.len())?;
        count += part.iter().filter(|c| !**c).count();
    }
    let mut p = Vec::with_capacity(count);
    for (k, part) in composite.chunks(PART).enumerate() {
        poll.work(part.len())?;
        p.extend((k * PART..).zip(part).filter(|(_, c)| !**c).map(|(i, _)| if i == 0 { 2 } else { 2 * i as u32 + 1 }));
    }
    Ok(p)
}

/// A positive rational number as the exponents of its primes, in the order of `primes`, which must hold every prime
/// that divides it.
#[derive(Clone)]
pub(crate) struct Powers<'a> {
    primes: &'a [u32],
    e: Vec<i64>,
}

impl<'a> Powers<'a> {
    /// 1
    pub(crate) fn one(primes: &'a [u32]) -> Powers<'a> {
        Powers { primes, e: vec![0; primes.len()] }
    }

    /// Times (n!)^k, 0 <= n < 2^32.
    pub(crate) fn factorial(&mut self, n: i64, k: i64, poll: &mut Poll) -> Result<(), Error> {
        let n = n as u32;
        for (primes, exponents) in self.primes.chunks(4096).zip(self.e.chunks_mut(4096)) {
            for (&p, e) in primes.iter().zip(exponents) {
                if p > n {
                    return Ok(());
                }
                // the exponent of p in n! is n/p + n/p^2 + ... (rounded down)
                let (mut q, mut v) = (n / p, 0);
                while q > 0 {
                    v += i64::from(q);
                    q /= p;
                }
                *e += v * k;
            }
            poll.work(4096)?;
        }
        Ok(())
    }

    /// Times n^k, 0 < n < 2^32.
    pub(crate) fn number(&mut self, n: i64, k: i64) {
        let mut n = n as u32;
        for (&p, e) in self.primes.iter().zip(&mut self.e) {
            if u64::from(p) * u64::from(p) > u64::from(n) {
                break;
            }
            while n % p == 0 {
                n /= p;
                *e += k;
            }
        }
        // what is left is 1 or a prime
        if let Ok(i) = self.primes.binary_search(&n) {
            self.e[i] += k;
        }
    }

    /// Times binomial(n, r).
    pub(crate) fn binomial(&mut self, n: i64, r: i64, poll: &mut Poll) -> Result<(), Error> {
        self.factorial(n, 1, poll)?;
        self.factorial(r, -1, poll)?;
        self.factorial(n - r, -1, poll)
    }

    /// Times other^k.
    pub(crate) fn times(&mut self, other: &Powers, k: i64) {
        for (e, o) in self.e.iter_mut().zip(&other.e) {
            *e += o * k;
        }
    }

    /// Replaces self by the exponents min(self, other): the largest number that divides both.
    pub(crate) fn common(&mut self, other: &Powers) {
        for (e, o) in self.e.iter_mut().zip(&other.e) {
            *e = (*e).min(*o);
        }
    }

    /// x times this number, which must be an integer.
    pub(crate) fn multiply(&self, x: &mut Nat, poll: &mut Poll) -> Result<(), Error> {
        let mut f = Factor(1);
        for (&p, &e) in self.primes.iter().zip(&self.e) {
            debug_assert!(e >= 0);
            for _ in 0..e {
                f.push(u64::from(p), x, poll)?;
            }
        }
        x.mul_word(f.0);
        Ok(())
    }
}

/// Small factors, gathered into one word before a long number is touched.
struct Factor(u64);

impl Factor {
    fn push(&mut self, p: u64, x: &mut Nat, poll: &mut Poll) -> Result<(), Error> {
        self.0 = match self.0.checked_mul(p) {
            Some(f) => f,
            None => {
                poll.work(x.len())?;
                x.mul_word(self.0);
                p
            }
        };
        Ok(())
    }
}

/// An exact value s sqrt(n) / q in lowest terms, for Gaunt coefficients s sqrt(n) / (q sqrt(pi)).
///
/// q >= 1, s and q have no common factor, n >= 1 is squarefree; 0 is 0 sqrt(1) / 1, for Gaunt coefficients too. So equal values have equal fields.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Exact {
    negative: bool,
    s: Nat,
    n: Nat,
    q: Nat,
    over_sqrt_pi: bool,
}

impl Exact {
    pub(crate) fn zero() -> Exact {
        Exact { negative: false, s: Nat::default(), n: Nat::from_u64(1), q: Nat::from_u64(1), over_sqrt_pi: false }
    }

    /// The canonical form of (-1)^negative s sqrt(square).
    pub(crate) fn new(negative: bool, mut s: Nat, square: &Powers, over_sqrt_pi: bool, poll: &mut Poll) -> Result<Exact, Error> {
        if s.is_zero() {
            return Ok(Exact::zero());
        }
        let (mut n, mut q) = (Nat::from_u64(1), Nat::from_u64(1));
        let (mut fn_, mut fq, mut fs) = (Factor(1), Factor(1), Factor(1));
        let primes = || square.primes.iter().map(|&p| u64::from(p)).zip(square.e.iter().copied());
        // Primes of the denominator first. Which of them divide s is asked for as many at a time as fit into a word.
        let mut below: Vec<(u64, i64)> = primes().map(|(p, e)| (p, -e.div_euclid(2))).filter(|&(_, k)| k > 0).collect();
        let mut i = 0;
        while i < below.len() {
            let (mut d, from) = (1u64, i);
            while let Some(t) = below.get(i).and_then(|&(p, _)| d.checked_mul(if p == 2 { 1 } else { p })) {
                d = t;
                i += 1;
            }
            poll.work(s.len())?;
            let r = s.borrow(d);
            for (p, k) in &mut below[from..i] {
                if *p == 2 || r % *p == 0 {
                    while *k > 0 && s.divisible(*p) {
                        poll.work(s.len())?;
                        s.div_exact(*p);
                        *k -= 1;
                    }
                }
                for _ in 0..*k {
                    fq.push(*p, &mut q, poll)?;
                }
            }
        }
        for (p, e) in primes() {
            if e.rem_euclid(2) == 1 {
                fn_.push(p, &mut n, poll)?;
            }
            for _ in 0..e.div_euclid(2) {
                fs.push(p, &mut s, poll)?;
            }
        }
        n.mul_word(fn_.0);
        q.mul_word(fq.0);
        s.mul_word(fs.0);
        Ok(Exact { negative, s, n, q, over_sqrt_pi })
    }

    pub fn is_zero(&self) -> bool {
        self.s.is_zero()
    }

    /// Whether the value is below 0.
    pub fn is_negative(&self) -> bool {
        self.negative
    }

    /// |s|.
    pub fn s(&self) -> &Nat {
        &self.s
    }

    /// The squarefree number under the root.
    pub fn n(&self) -> &Nat {
        &self.n
    }

    /// The denominator.
    pub fn q(&self) -> &Nat {
        &self.q
    }

    /// Whether the value is s sqrt(n) / (q sqrt(pi)): so for all Gaunt coefficients except 0, and for nothing else.
    pub fn over_sqrt_pi(&self) -> bool {
        self.over_sqrt_pi
    }

    /// The nearest double, to even if two are equally near. A value of size at most 2^-1075 gives 0 with its sign.
    pub fn to_f64(&self, stop: Stop) -> Result<f64, Error> {
        if self.is_zero() {
            return Ok(0.0);
        }
        let poll = &mut Poll::new(stop);
        let (a, b) = (self.s.mul(&self.s, poll)?.mul(&self.n, poll)?, self.q.mul(&self.q, poll)?);
        let x = Rounder { a, b, pi: self.over_sqrt_pi.then(|| pi(64)) }.nearest(poll)?;
        Ok(if self.negative { -x } else { x })
    }
}

impl fmt::Display for Exact {
    /// For example -3*sqrt(35)/70, 0, 1/2, sqrt(3)/(2*sqrt(pi)).
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.is_zero() {
            return f.write_str("0");
        }
        let sign = if self.negative { "-" } else { "" };
        let top = match (self.s.is_one(), self.n.is_one()) {
            (_, true) => self.s.to_string(),
            (true, _) => format!("sqrt({})", self.n),
            _ => format!("{}*sqrt({})", self.s, self.n),
        };
        match (self.q.is_one(), self.over_sqrt_pi) {
            (true, false) => write!(f, "{sign}{top}"),
            (false, false) => write!(f, "{sign}{top}/{}", self.q),
            (true, true) => write!(f, "{sign}{top}/sqrt(pi)"),
            (false, true) => write!(f, "{sign}{top}/({}*sqrt(pi))", self.q),
        }
    }
}

/// 2^e, -1022 <= e <= 1023.
pub(crate) fn pow2(e: i32) -> f64 {
    f64::from_bits(((e + 1023) as u64) << 52)
}

/// (k, l, h) with l < pi 2^k < h.
fn pi(k: u64) -> (u64, Nat, Nat) {
    // Machin: (5+i)^4 = 2 (1+i) (239+i), so pi/4 = 4 atan(1/5) - atan(1/239).
    let g = k + 8;
    let atan = |m: u64, factor: u64| {
        let mut p = Nat::from_u64(factor).shl(g);
        p.div_word(m);
        let (mut up, mut down) = (Nat::default(), Nat::default());
        for i in 0.. {
            let mut t = p.clone();
            t.div_word(2 * i + 1);
            if t.is_zero() {
                break;
            }
            if i % 2 == 0 { up.add_assign(&t) } else { down.add_assign(&t) }
            p.div_word(m * m);
        }
        up.distance(down).0
    };
    let p = atan(5, 16).distance(atan(239, 4)).0;
    // Every power is rounded down twice at most (error below 2 with what it inherits), every quotient once: below 3 for
    // each of the fewer than g terms of both series together, and the terms left out are below 1.
    let margin = Nat::from_u64(3 * g + 2);
    let mut low = p.clone().distance(margin.clone()).0;
    low.shr(8);
    let mut high = p;
    high.add_assign(&margin);
    high.shr(8);
    high.add_assign(&Nat::from_u64(1));
    (k, low, high)
}

/// Rounds v = sqrt(a/b), or sqrt(a/(b pi)); a, b > 0.
struct Rounder {
    a: Nat,
    b: Nat,
    pi: Option<(u64, Nat, Nat)>,
}

impl Rounder {
    /// v compared with m 2^e, exactly: v^2 against its square.
    fn cmp(&mut self, m: u64, e: i64, poll: &mut Poll) -> Result<Ordering, Error> {
        let mut right = self.b.clone();
        right.mul_word(m);
        right.mul_word(m);
        let shift = 2 * e.unsigned_abs();
        let left = if e < 0 { self.a.shl(shift) } else { self.a.clone() };
        if e > 0 {
            right = right.shl(shift);
        }
        while let Some((k, low, high)) = &self.pi {
            let left = left.shl(*k);
            if left >= right.mul(high, poll)? {
                return Ok(Ordering::Greater);
            }
            if left <= right.mul(low, poll)? {
                return Ok(Ordering::Less);
            }
            // Never equal, as pi isn't rational: more digits decide.
            self.pi = Some(pi(2 * k));
        }
        Ok(left.cmp(&right))
    }

    fn nearest(&mut self, poll: &mut Poll) -> Result<f64, Error> {
        // A first value from the leading digits, then the exact m and e with m 2^e <= v < (m+1) 2^e, where e = -1074 or
        // 2^52 <= m < 2^53.
        let ((ma, ea), (mb, eb)) = (self.a.leading(), self.b.leading());
        let d = ea - eb;
        let mut r = ma / mb * if d.rem_euclid(2) == 1 { 2.0 } else { 1.0 };
        if self.pi.is_some() {
            r /= std::f64::consts::PI;
        }
        // a < 2^(53 + ea) and b >= 2^(52 + eb), so v < 2^(1 + (d rounded down to even) / 2): m stays below 2^53
        let r = r.sqrt();
        let d = d.div_euclid(2);
        let mut e = (d - 52).max(-1074);
        let mut m = (r * pow2((d - e).max(-1000) as i32)) as u64;
        loop {
            while self.cmp(m, e, poll)? == Ordering::Less {
                m -= 1;
            }
            while self.cmp(m + 1, e, poll)? != Ordering::Less {
                m += 1;
            }
            if m < 1 << 52 && e > -1074 {
                e -= 1;
                m *= 2;
            } else {
                break;
            }
        }
        match self.cmp(2 * m + 1, e - 1, poll)? {
            Ordering::Less => {}
            Ordering::Equal => m += m & 1,
            Ordering::Greater => m += 1,
        }
        // Also right for m = 2^53, the next power of two, and for the subnormal numbers, e = -1074 and m < 2^52.
        // (No value here is above 2^32: no overflow.)
        Ok(f64::from_bits(((e + 1074) as u64) * (1 << 52) + m))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// for calls that nobody stops
    macro_rules! free {
        () => {
            &mut Poll::new(&mut || false)
        };
    }

    fn table() -> Vec<u32> {
        super::primes(3001, free!()).unwrap()
    }

    fn nat(x: u64) -> Nat {
        Nat::from_u64(x)
    }

    /// sqrt(a/b) for a = (m 2^e)^2 as a fraction
    fn square(m: u64, e: i64) -> Rounder {
        let k = 2 * e.unsigned_abs();
        let a = nat(m).mul(&nat(m), free!()).unwrap();
        if e < 0 { Rounder { a, b: nat(1).shl(k), pi: None } } else { Rounder { a: a.shl(k), b: nat(1), pi: None } }
    }

    #[test]
    fn primes() {
        for n in 2..400 {
            let want: Vec<u32> = (2..=n as u32).filter(|p| (2..*p).all(|d| p % d != 0)).collect();
            assert_eq!(super::primes(n, free!()).unwrap(), want, "{n}");
        }
        assert_eq!((table().len(), table()[430]), (431, 3001));
        // pi(10^6) = 78498, the largest 999983 (3 marks more than one part of the sieve)
        let p = super::primes(1_000_000, free!()).unwrap();
        assert_eq!((p.len(), p.last()), (78498, Some(&999_983)));
        assert_eq!(super::primes(1_000_000_000, &mut Poll::new(&mut || true)), Err(Error::Cancelled));
    }

    /// Exponents of n and of n!, also where n is a prime, and above 2^31.
    #[test]
    fn exponents() {
        let table = table();
        for n in 1..=3001 {
            let (mut p, mut q) = (Powers::one(&table), Powers::one(&table));
            p.number(n, 1);
            q.factorial(n, 1, free!()).unwrap();
            q.factorial(n - 1, -1, free!()).unwrap();
            assert_eq!(p.e, q.e, "{n}");
            assert_eq!(p.primes.iter().zip(&p.e).map(|(p, &e)| i64::from(*p).pow(e as u32)).product::<i64>(), n);
        }
        let mut p = Powers::one(&table);
        p.factorial(3_221_225_471, 1, free!()).unwrap(); // 2^31 + 2^30 - 1, with 31 ones in base 2
        assert_eq!(p.e[0], 3_221_225_471 - 31);
    }

    #[test]
    fn canonical() {
        // 7! 6^3 / 5!^2 = 75.6
        let table = table();
        let mut p = Powers::one(&table);
        p.factorial(7, 1, free!()).unwrap();
        p.number(6, 3);
        p.factorial(5, -2, free!()).unwrap();
        // 10 sqrt(75.6) = 6 sqrt(210)
        let x = Exact::new(true, nat(10), &p, false, free!()).unwrap();
        assert_eq!(x.to_string(), "-6*sqrt(210)");
        let x = Exact::new(false, nat(1), &p, false, free!()).unwrap();
        assert_eq!(x.to_string(), "3*sqrt(210)/5");
        assert_eq!(x.to_f64(&mut || false).unwrap(), 75.6f64.sqrt());
        assert_eq!(Exact::new(false, nat(5), &p, true, free!()).unwrap().to_string(), "3*sqrt(210)/sqrt(pi)");
        assert_eq!(Exact::new(true, nat(0), &p, true, free!()).unwrap(), Exact::zero());
    }

    /// The reduction takes out all of a common power and no more, for 2 and odd primes.
    #[test]
    fn reduction() {
        let table = table();
        for (p, k, s, want) in [(2, 3, 8, (1, 1)), (2, 3, 4, (1, 2)), (2, 3, 48, (6, 1)), (3, 2, 5, (5, 9)), (3, 2, 27, (3, 1)), (3001, 1, 3001 * 3001, (3001, 1)), (3001, 1, 2999, (2999, 3001))] {
            let mut sq = Powers::one(&table);
            sq.number(p, -2 * k);
            let x = Exact::new(false, nat(s), &sq, false, free!()).unwrap();
            assert_eq!((x.s.to_u64(), x.q.to_u64(), x.n.to_u64()), (Some(want.0), Some(want.1), Some(1)), "{p} {k} {s}");
        }
    }

    #[test]
    fn every_double_and_its_ties() {
        let mut x = 0x0123_4567_89ab_cdefu64;
        for k in 0..3000 {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let mut bits = x >> 1; // any exponent
            if k % 3 == 0 {
                bits = bits >> 52 << 52; // a power of two
            }
            if k % 5 == 0 {
                bits &= (1 << 53) - 1; // subnormal and the smallest normal numbers
            }
            let f = f64::from_bits(bits);
            if f == 0.0 || f > 2f64.powi(900) {
                continue;
            }
            let (e, m) = ((bits >> 52) as i64, bits & ((1 << 52) - 1));
            let (m, e) = if e == 0 { (m, -1074) } else { (m + (1 << 52), e - 1075) };
            assert_eq!(square(m, e).nearest(free!()).unwrap().to_bits(), bits);
            // the middle up to the next double: to even; a little more or less: the nearer one
            let up = f64::from_bits(bits + 1);
            let even = if m % 2 == 0 { f } else { up };
            assert_eq!(square(2 * m + 1, e - 1).nearest(free!()).unwrap(), even);
            for (add, want) in [(false, f), (true, up)] {
                let mut r = square(2 * m + 1, e - 1);
                (r.a, r.b) = (r.a.shl(300), r.b.shl(300));
                r.a = if add { let mut a = r.a; a.add_assign(&nat(1)); a } else { r.a.distance(nat(1)).0 };
                assert_eq!(r.nearest(free!()).unwrap(), want, "{f:?}");
            }
        }
        // 2^-1075 is a tie, everything below is 0
        assert_eq!(square(1, -1075).nearest(free!()).unwrap(), 0.0);
        assert_eq!(square(3, -1076).nearest(free!()).unwrap(), 5e-324);
        assert_eq!(square(1, -1500).nearest(free!()).unwrap(), 0.0);
        assert_eq!(square(1, -9000).nearest(free!()).unwrap(), 0.0);
        assert_eq!(square(3, -1075).nearest(free!()).unwrap(), 1e-323);
    }

    #[test]
    fn digits_of_pi() {
        // pi = 3.243f6a8885a308d3 13198a2e03707344... in base 16
        let digits = |last: u64| {
            let mut x = nat(3).shl(128);
            x.add_assign(&nat(0x243f_6a88_85a3_08d3).shl(64));
            x.add_assign(&nat(last));
            x
        };
        let (_, low, high) = pi(128);
        assert!(low <= digits(0x1319_8a2e_0370_7344) && digits(0x1319_8a2e_0370_7345) <= high);
        assert!(high.distance(low).0 <= nat(8));
    }

    /// The enclosure is right for every k, which needs the margin for the truncations, and narrow.
    #[test]
    fn enclosures_of_pi() {
        let (_, low, high) = pi(2000);
        for k in 1..600 {
            let (_, l, h) = pi(k);
            assert!(l.shl(2000 - k) <= low && high <= h.shl(2000 - k), "{k}");
            assert!(h.distance(l).0 <= nat(3 + k / 32));
        }
    }

    /// With few digits of pi at the start: more are fetched when they are needed.
    #[test]
    fn pi_with_more_digits() {
        for k in [1, 5, 64] {
            let mut r = Rounder { a: nat(1), b: nat(1), pi: Some(pi(k)) };
            assert_eq!(r.nearest(free!()).unwrap(), 0.564_189_583_547_756_3);
            assert!(r.pi.is_some_and(|p| p.0 >= 40));
            // the middle between two doubles is 1 + 2^-53; a/b = pi (1 + 2^-53)^2 rounded down or up to 200 digits
            for up in [false, true] {
                let (_, low, high) = pi(400);
                let mut a = if up { high } else { low };
                a.mul_word((1 << 53) + 1);
                a.mul_word((1 << 53) + 1);
                let mut r = Rounder { a, b: nat(1).shl(506), pi: Some(pi(k)) };
                assert_eq!(r.nearest(free!()).unwrap(), if up { 1.0 + f64::EPSILON } else { 1.0 });
                assert!(r.pi.is_some_and(|p| p.0 > 380));
            }
        }
    }
}
