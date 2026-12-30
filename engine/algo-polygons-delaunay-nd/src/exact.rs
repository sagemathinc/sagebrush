//! Exact determinants of integer matrices: residues modulo primes below 2^31, put together in mixed radix (Garner).
//!
//! All coordinates of a call are integers times one power of two (`Frame`).  With a bound 2^b on what is asked and primes
//! whose product is above 2^(b+1), the residues determine it.  Nothing here rounds until `Digits::value`.

use crate::round::exponent;
use crate::Error;

/// Arithmetic modulo a prime 2^30 < p < 2^31 in Montgomery's form (a stands for a 2^32).
#[derive(Clone, Copy)]
pub(crate) struct Prime {
    pub p: u32,
    neg_inv: u32,
    r2: u32,
}

impl Prime {
    fn new(p: u32) -> Prime {
        // (Newton: each step doubles the number of right bits of the inverse of the odd p, from 3)
        let mut inv = p;
        for _ in 0..4 {
            inv = inv.wrapping_mul(2u32.wrapping_sub(p.wrapping_mul(inv)));
        }
        let r = (1u64 << 32) % p as u64;
        Prime { p, neg_inv: inv.wrapping_neg(), r2: (r * r % p as u64) as u32 }
    }
    /// t / 2^32 mod p, for t < 2^32 p.
    #[inline(always)]
    fn reduce(&self, t: u64) -> u32 {
        let m = (t as u32).wrapping_mul(self.neg_inv);
        // (t + m p < 2^63 + 2^63)
        let u = ((t + m as u64 * self.p as u64) >> 32) as u32;
        if u >= self.p { u - self.p } else { u }
    }
    #[inline(always)]
    pub fn mul(&self, a: u32, b: u32) -> u32 {
        self.reduce(a as u64 * b as u64)
    }
    /// a b - c e
    #[inline(always)]
    fn cross(&self, a: u32, b: u32, c: u32, e: u32) -> u32 {
        // (both products are below p^2, and 2 p^2 < 2^32 p)
        self.reduce(a as u64 * b as u64 + self.neg(c) as u64 * e as u64)
    }
    #[inline(always)]
    pub fn neg(&self, a: u32) -> u32 {
        if a == 0 { 0 } else { self.p - a }
    }
    #[inline(always)]
    pub fn add(&self, a: u32, b: u32) -> u32 {
        // (a + b < 2^32)
        let s = a + b;
        if s >= self.p { s - self.p } else { s }
    }
    #[inline(always)]
    pub fn sub(&self, a: u32, b: u32) -> u32 {
        if a >= b { a - b } else { a + self.p - b }
    }
    /// Montgomery's form of an integer.
    #[inline(always)]
    pub fn enter(&self, a: i64) -> u32 {
        let r = self.mul((a.unsigned_abs() % self.p as u64) as u32, self.r2);
        if a < 0 { self.neg(r) } else { r }
    }
    fn pow(&self, mut a: u32, mut k: u32) -> u32 {
        let mut r = self.enter(1);
        while k > 0 {
            if k & 1 == 1 {
                r = self.mul(r, a);
            }
            a = self.mul(a, a);
            k >>= 1;
        }
        r
    }
    pub fn inverse(&self, a: u32) -> u32 {
        self.pow(a, self.p - 2)
    }
}

/// Is the odd number n < 2^31 a prime?  (Trial division: a few thousand steps, once for each prime.)
fn is_prime(n: u32) -> bool {
    let mut k = 3u32;
    while (k as u64) * (k as u64) <= n as u64 {
        if n % k == 0 {
            return false;
        }
        k += 2;
    }
    true
}

/// The primes in use, from 2^31 - 1 downwards, and what Garner's method needs of them.
pub(crate) struct Primes {
    list: Vec<Prime>,
    /// row i: the inverses of the primes before i modulo prime i, in Montgomery's form
    inverses: Vec<Vec<u32>>,
}

/// How many primes determine an integer below 2^bits in absolute value: each is above 2^30.9 (`Primes::extend` sees to it).
pub(crate) fn count(bits: u64) -> usize {
    ((bits + 2) * 10 / 309 + 1) as usize
}

impl Primes {
    pub fn new() -> Primes {
        Primes { list: Vec::new(), inverses: Vec::new() }
    }
    pub fn extend(&mut self, k: usize) -> Result<(), Error> {
        while self.list.len() < k {
            let mut n = self.list.last().map_or(0x7fff_ffff, |q| q.p - 2);
            while !is_prime(n) {
                n -= 2;
            }
            // (2^30.9 = 2003673092.4; there are over 6 * 10^6 primes between it and 2^31, for determinants of 10^8 bits)
            if n < 2_003_673_093 {
                return Err(Error::TooMany);
            }
            let q = Prime::new(n);
            let mut row = crate::room(self.list.len())?;
            row.extend(self.list.iter().map(|o| q.inverse(q.enter(o.p as i64))));
            crate::push(&mut self.inverses, row)?;
            crate::push(&mut self.list, q)?;
        }
        Ok(())
    }
    pub fn get(&self, k: usize) -> &[Prime] {
        &self.list[..k]
    }
}

/// An integer in mixed radix: c_0 + p_0 (c_1 + p_1 (c_2 + ...)) with |c_i| <= (p_i - 1) / 2.
///
/// The part below digit k is at most (p_0 ... p_{k-1} - 1) / 2 in absolute value, so the last digit that isn't 0 has the
/// sign of the number.
pub(crate) struct Digits(Vec<i32>);

impl Digits {
    /// From the residues modulo the first primes, in Montgomery's form.
    pub fn new(primes: &Primes, residues: &[u32]) -> Digits {
        let mut c: Vec<i32> = Vec::with_capacity(residues.len());
        for (i, (&r, q)) in residues.iter().zip(&primes.list).enumerate() {
            let mut t = q.mul(r, 1);
            for (&cj, &inv) in c.iter().zip(&primes.inverses[i]) {
                // (|c_j| < 2^30 < p)
                t = if cj >= 0 { q.sub(t, cj as u32) } else { q.add(t, cj.unsigned_abs()) };
                t = q.mul(t, inv);
            }
            c.push(if t > q.p / 2 { (t as i64 - q.p as i64) as i32 } else { t as i32 });
        }
        Digits(c)
    }
    pub fn sign(&self) -> i32 {
        self.0.iter().rev().find(|&&c| c != 0).map_or(0, |c| c.signum())
    }
    /// The number as m 2^e, m a sum of two doubles.
    pub fn value(&self, primes: &Primes) -> (Dd, i64) {
        let (mut v, mut e) = (Dd(0.0, 0.0), 0);
        for (&c, q) in self.0.iter().zip(&primes.list).rev() {
            v = v.times(q.p as f64).plus(if e == 0 { c as f64 } else { c as f64 * power(-e) });
            if v.0.abs() > TWO_300 {
                v = Dd(v.0 / TWO_300, v.1 / TWO_300);
                e += 300;
            }
        }
        (v, e)
    }
}
const TWO_300: f64 = f64::from_bits((1023 + 300) << 52);

/// x 2^e, rounded once, for a normal number x.
pub(crate) fn scale(x: f64, e: i64) -> f64 {
    if x == 0.0 {
        return x;
    }
    // x = m 2^k, 1/2 <= |m| < 1
    let k = exponent(x);
    let m = f64::from_bits(x.to_bits() & !(0x7ff << 52) | 1022 << 52);
    match e.saturating_add(k) {
        t if t > 1024 => m * f64::INFINITY,
        t if t > 0 => 2.0 * m * power(t - 1),
        t => m * power(t),
    }
}

/// A sum of two doubles that don't overlap.
#[derive(Clone, Copy)]
pub(crate) struct Dd(pub f64, pub f64);

pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}
pub(crate) fn two_product(a: f64, b: f64) -> (f64, f64) {
    let split = |a: f64| {
        let c = 134_217_729.0 * a;
        let hi = c - (c - a);
        (hi, a - hi)
    };
    let (p, (ah, al), (bh, bl)) = (a * b, split(a), split(b));
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}
impl Dd {
    fn times(self, b: f64) -> Dd {
        let (p, e) = two_product(self.0, b);
        let (s, t) = two_sum(p, e + self.1 * b);
        Dd(s, t)
    }
    pub fn plus(self, b: f64) -> Dd {
        let (s, e) = two_sum(self.0, b);
        let (s, t) = two_sum(s, e + self.1);
        Dd(s, t)
    }
    /// The quotient, rounded to a double.
    pub fn over(self, b: Dd) -> f64 {
        let q = self.0 / b.0;
        let r = self.minus(b.times(q));
        q + r / b.0
    }
    fn minus(self, b: Dd) -> f64 {
        let (s, e) = two_sum(self.0, -b.0);
        s + (e + (self.1 - b.1))
    }
}

/// Coordinates as integers times 2^low, with the differences of any two below 2^bits.
pub(crate) struct Frame {
    d: usize,
    pub low: i64,
    pub bits: u64,
    /// all of them as integers, if they are below 2^62
    small: Vec<i64>,
    /// else sign, bits and exponent above `low`
    parts: Vec<(bool, u64, u32)>,
}

/// |x| = m 2^e, m odd (0 for 0).
fn split(x: f64) -> (u64, i64) {
    let b = x.to_bits() & !(1 << 63);
    if b == 0 {
        return (0, 0);
    }
    let (m, e) = match b >> 52 {
        0 => (b, -1074),
        k => (b & ((1 << 52) - 1) | 1 << 52, k as i64 - 1075),
    };
    let z = m.trailing_zeros();
    (m >> z, e + z as i64)
}

impl Frame {
    pub fn new() -> Frame {
        Frame { d: 0, low: 0, bits: 0, small: Vec::new(), parts: Vec::new() }
    }
    /// Take these points; they are finite.
    pub fn load<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<(), Error> {
        self.d = d;
        self.small.clear();
        self.parts.clear();
        let (mut low, mut high) = (i64::MAX, i64::MIN);
        let mut count = 0;
        for &x in points.clone().flatten() {
            count += 1;
            let (m, e) = split(x);
            if m != 0 {
                low = low.min(e);
                high = high.max(e + 64 - m.leading_zeros() as i64);
            }
        }
        if low > high {
            (low, high) = (0, 0);
        }
        self.low = low;
        // |a - b| < 2^(high - low + 1)
        self.bits = (high - low + 1) as u64;
        if high - low <= 62 {
            self.small.try_reserve(count)?;
            self.small.extend(points.flatten().map(|&x| {
                let (m, e) = split(x);
                // (m 2^(e - low) < 2^62)
                let v = if m == 0 { 0 } else { (m << (e - low)) as i64 };
                if x < 0.0 { -v } else { v }
            }));
            // tighter: the size of the differences from the first point
            let first = &self.small[..d.min(self.small.len())];
            let most = self.small.chunks(d).flat_map(|p| p.iter().zip(first).map(|(a, b)| (a - b).unsigned_abs())).max().unwrap_or(0);
            self.bits = 64 - most.leading_zeros() as u64;
        } else {
            self.parts.try_reserve(count)?;
            self.parts.extend(points.flatten().map(|&x| {
                let (m, e) = split(x);
                (x < 0.0, m, if m == 0 { 0 } else { (e - low) as u32 })
            }));
        }
        Ok(())
    }
    /// Coordinate j of point i minus that of the first point, modulo a prime.  (|difference| < 2^bits.)
    fn difference(&self, q: &Prime, i: usize, j: usize) -> u32 {
        if !self.small.is_empty() {
            // (both below 2^62)
            return q.enter(self.small[i * self.d + j] - self.small[j]);
        }
        let one = |k: usize| {
            let (neg, m, mut e) = self.parts[k];
            let mut r = q.enter((m % q.p as u64) as i64);
            if e > 300 {
                r = q.mul(r, q.pow(q.enter(2), e));
                e = 0;
            }
            while e >= 30 {
                r = q.mul(r, q.enter(1 << 30));
                e -= 30;
            }
            r = q.mul(r, q.enter(1 << e));
            if neg { q.neg(r) } else { r }
        };
        q.sub(one(i * self.d + j), one(j))
    }
}

/// log2 of k!, rounded up.
fn log_factorial(k: usize) -> u64 {
    (2..=k).map(|i| 64 - (i as u64 - 1).leading_zeros() as u64).sum()
}
fn log2_up(k: usize) -> u64 {
    if k <= 1 { 0 } else { 64 - (k as u64 - 1).leading_zeros() as u64 }
}

/// The determinant of the k x k matrix a modulo a prime; a is used up.
fn determinant(q: &Prime, a: &mut [u32], k: usize) -> u32 {
    let one = q.enter(1);
    // each row below a pivot is multiplied by it, so the product of the pivots is the determinant times `extra`
    let (mut det, mut extra, mut odd) = (one, one, false);
    let mut pivots = one;
    for c in 0..k {
        let Some(r) = (c..k).find(|&r| a[r * k + c] != 0) else { return 0 };
        if r != c {
            for j in c..k {
                a.swap(r * k + j, c * k + j);
            }
            odd = !odd;
        }
        let v = a[c * k + c];
        det = q.mul(det, v);
        // the rows from c on carry the factor `pivots` (the product of the pivots before c)
        if c > 0 {
            extra = q.mul(extra, pivots);
        }
        pivots = q.mul(pivots, v);
        let (top, below) = a.split_at_mut((c + 1) * k);
        let top = &top[c * k..];
        for row in below.chunks_exact_mut(k) {
            let f = row[c];
            for j in c + 1..k {
                row[j] = q.cross(row[j], v, top[j], f);
            }
        }
    }
    let r = q.mul(det, q.inverse(extra));
    if odd { q.neg(r) } else { r }
}

/// Row reduction of the r x k matrix a modulo a prime: a gets the reduced form.  Returns the pivots' columns, and the product
/// of the pivots with the sign of the exchanges of rows.
fn reduce(q: &Prime, a: &mut [u32], r: usize, k: usize) -> (Vec<usize>, u32) {
    let (mut found, mut product) = (Vec::with_capacity(r.min(k)), q.enter(1));
    for c in 0..k {
        let i = found.len();
        if i == r {
            break;
        }
        let Some(s) = (i..r).find(|&s| a[s * k + c] != 0) else { continue };
        if s != i {
            for j in 0..k {
                a.swap(s * k + j, i * k + j);
            }
            product = q.neg(product);
        }
        let v = a[i * k + c];
        product = q.mul(product, v);
        let inv = q.inverse(v);
        for j in c..k {
            a[i * k + j] = q.mul(a[i * k + j], inv);
        }
        let one = q.enter(1);
        for t in 0..r {
            let f = a[t * k + c];
            if t != i && f != 0 {
                for j in c..k {
                    a[t * k + j] = q.cross(a[t * k + j], one, a[i * k + j], f);
                }
            }
        }
        found.push(c);
    }
    (found, product)
}

/// The signed minors n_j of a k x (k+1) matrix: det(a over a row x) = sum n_j x_j.
fn minors(q: &Prime, a: &mut [u32], k: usize) -> Vec<u32> {
    let (found, product) = reduce(q, a, k, k + 1);
    let mut n = vec![0; k + 1];
    if found.len() < k {
        return n; // (the rank modulo p is below k: all minors are 0 modulo p)
    }
    let free = (0..=k).find(|j| found.get(*j) != Some(j)).unwrap_or(k);
    // the minor without column `free` is `product`; its sign in the last row is (-1)^(k + free)
    n[free] = if (k + free) % 2 == 1 { q.neg(product) } else { product };
    for (i, &c) in found.iter().enumerate() {
        n[c] = q.neg(q.mul(a[i * (k + 1) + free], n[free]));
    }
    n
}

/// Everything for exact signs, kept from call to call.
pub(crate) struct Exact {
    pub primes: Primes,
    pub frame: Frame,
    residues: Vec<u32>,
    a: Vec<u32>,
    /// work done, in units of about 10^-7 s, for the question whether to stop
    pub work: u64,
}

impl Exact {
    pub fn new() -> Exact {
        Exact { primes: Primes::new(), frame: Frame::new(), residues: Vec::new(), a: Vec::new(), work: 0 }
    }
    fn start(&mut self, bits: u64, size: usize) -> Result<usize, Error> {
        let k = count(bits);
        self.primes.extend(k)?;
        self.residues.clear();
        self.work += (k * (size * size * size + k)) as u64 / 64 + 1;
        Ok(k)
    }
    /// The sign of det(p_1 - p_0, ..., p_d - p_0).
    pub fn orientation<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<i32, Error> {
        self.frame.load(d, points)?;
        let k = self.start(d as u64 * self.frame.bits + log_factorial(d), d)?;
        for q in self.primes.get(k) {
            self.a.clear();
            self.a.extend((1..=d).flat_map(|i| (0..d).map(move |j| (i, j))).map(|(i, j)| self.frame.difference(q, i, j)));
            self.residues.push(determinant(q, &mut self.a, d));
        }
        Ok(Digits::new(&self.primes, &self.residues).sign())
    }
    /// The sign of the determinant with the rows (p_i - p_0, |p_i - p_0|^2), i = 1, ..., d + 1.
    pub fn lifted<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<i32, Error> {
        self.frame.load(d, points)?;
        // (a term is a product of d differences and one sum of d squares)
        let k = self.start((d as u64 + 2) * self.frame.bits + log2_up(d) + log_factorial(d + 1), d + 1)?;
        for q in self.primes.get(k) {
            self.a.clear();
            for i in 1..=d + 1 {
                let mut s = 0;
                for j in 0..d {
                    let x = self.frame.difference(q, i, j);
                    s = q.add(s, q.mul(x, x));
                    self.a.push(x);
                }
                self.a.push(s);
            }
            self.residues.push(determinant(q, &mut self.a, d + 1));
        }
        Ok(Digits::new(&self.primes, &self.residues).sign())
    }
    /// The signed minors and their sum, as numbers m 2^e, of k rows of k + 1 made by `row(frame, prime, i, out)`; all are
    /// below 2^bits.
    fn all_minors(&mut self, k: usize, bits: u64, row: impl Fn(&Frame, &Prime, usize, &mut Vec<u32>)) -> Result<Vec<(Dd, i64)>, Error> {
        let count = self.start(bits, k + 1)?;
        let mut all = Vec::with_capacity(count);
        for q in self.primes.get(count) {
            self.a.clear();
            for i in 1..=k {
                row(&self.frame, q, i, &mut self.a);
            }
            let mut n = minors(q, &mut self.a, k);
            n.push(n.iter().fold(0, |s, &x| q.add(s, x)));
            all.push(n);
        }
        let mut out = Vec::with_capacity(k + 2);
        for j in 0..k + 2 {
            self.residues.clear();
            self.residues.extend(all.iter().map(|m| m[j]));
            out.push(Digits::new(&self.primes, &self.residues).value(&self.primes));
        }
        Ok(out)
    }
    /// The centre of the sphere through d + 1 points, minus the first of them, each coordinate rounded from its exact value.
    pub fn centre<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<Vec<f64>, Error> {
        self.frame.load(d, points)?;
        let bits = (d as u64 + 1) * self.frame.bits + log2_up(d) + log_factorial(d) + log2_up(d + 1);
        // the rows (y, |y|^2): the null vector is (-2 x, 1) times the last minor, as 2 x.y = |y|^2
        let n = self.all_minors(d, bits, |f, q, i, a| {
            let mut s = 0;
            for j in 0..d {
                let x = f.difference(q, i, j);
                s = q.add(s, q.mul(x, x));
                a.push(x);
            }
            a.push(s);
        })?;
        let (last, low) = (n[d], self.frame.low);
        // (in units of 2^low: x_j = -n_j / (2 n_d))
        Ok(n[..d].iter().map(|m| if m.0 .0 == 0.0 { 0.0 } else { -scale(m.0.over(last.0), m.1 - last.1 + low - 1) }).collect())
    }
    /// The normal of the hyperplane through d points, with length 1: n.(q - p_0) has the sign of det(p_1 - p_0, ..., q - p_0); and
    /// (d - 1)! times the volume of their simplex, as m 2^e.
    pub fn normal<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<(Vec<f64>, f64, i64), Error> {
        self.frame.load(d, points)?;
        let bits = (d as u64 - 1) * self.frame.bits + log_factorial(d - 1) + log2_up(d);
        let n = self.all_minors(d - 1, bits, |f, q, i, a| a.extend((0..d).map(|j| f.difference(q, i, j))))?;
        let n = &n[..d];
        let top = n.iter().filter(|m| m.0 .0 != 0.0).map(|m| m.1 + exponent(m.0 .0)).max().unwrap_or(0);
        let mut v: Vec<f64> = n.iter().map(|m| scale(m.0 .0, m.1 - top)).collect();
        let len = v.iter().map(|x| x * x).sum::<f64>().sqrt();
        v.iter_mut().for_each(|x| *x /= len);
        Ok((v, len, top + (d as i64 - 1) * self.frame.low))
    }
    /// The barycentric coordinates of the last of d + 2 points in the simplex of the others, each rounded from its exact value.
    pub fn weights<'a>(&mut self, d: usize, points: impl Iterator<Item = &'a [f64]> + Clone) -> Result<Vec<f64>, Error> {
        self.frame.load(d, points)?;
        let bits = d as u64 * self.frame.bits + log_factorial(d) + log2_up(d + 1);
        // a row for each coordinate: y_1j ... y_dj q_j; the null vector is (w_1, ..., w_d, -1) times minus the last minor,
        // so w_0 = 1 - w_1 - ... - w_d is the sum of all minors over the last
        let n = self.all_minors(d, bits, |f, q, j, a| a.extend((1..=d + 1).map(|i| f.difference(q, i, j - 1))))?;
        let over = |m: &(Dd, i64)| if m.0 .0 == 0.0 { 0.0 } else { scale(m.0.over(n[d].0), m.1 - n[d].1) };
        Ok(std::iter::once(over(&n[d + 1])).chain(n[..d].iter().map(|m| -over(m))).collect())
    }
    /// The rank of the points' differences from the first, and points that show it: the first d + 1 of them that are affinely
    /// independent, if there are so many.
    ///
    /// Modulo a prime the rank is never larger than the true one.  If it is r modulo so many primes that their product exceeds
    /// every minor of size r + 1, all those minors are 0.
    pub fn basis(&mut self, d: usize, points: &[f64], stop: &mut dyn FnMut(u64) -> Result<(), Error>) -> Result<Vec<u32>, Error> {
        let n = points.len() / d;
        self.frame.load(d, points.chunks_exact(d))?;
        let (mut best, mut k): (Vec<u32>, usize) = (Vec::new(), 0);
        loop {
            // (the minors that must vanish have r + 1 = best.len() rows, best.len() - 1 being the rank found)
            let size = best.len().max(1);
            if best.len() == d + 1 || k >= count(size as u64 * self.frame.bits + log_factorial(size)) && k > 0 {
                return Ok(best);
            }
            self.primes.extend(k + 1)?;
            let q = self.primes.get(k + 1)[k];
            let mut rows: Vec<(usize, Vec<u32>)> = Vec::new(); // (pivot column, row with 1 there)
            let mut found = vec![0u32];
            for i in 1..n {
                if rows.len() == d {
                    break;
                }
                stop(1 + d as u64 * d as u64 / 16)?;
                let mut x: Vec<u32> = (0..d).map(|j| self.frame.difference(&q, i, j)).collect();
                for (c, r) in &rows {
                    let f = x[*c];
                    if f != 0 {
                        for j in 0..d {
                            x[j] = q.sub(x[j], q.mul(r[j], f));
                        }
                    }
                }
                if let Some(c) = x.iter().position(|&v| v != 0) {
                    let inv = q.inverse(x[c]);
                    x.iter_mut().for_each(|v| *v = q.mul(*v, inv));
                    rows.push((c, x));
                    found.push(i as u32);
                }
            }
            if found.len() > best.len() {
                best = found;
            }
            k += 1;
        }
    }
    /// Do the normals of these facets, d points each, span the space?
    pub fn normals_span(&mut self, d: usize, coords: &[f64], facets: &[u32], stop: &mut dyn FnMut(u64) -> Result<(), Error>) -> Result<bool, Error> {
        self.frame.load(d, facets.iter().map(|&v| &coords[v as usize * d..][..d]))?;
        let facets = facets.len() / d;
        // a minor of size d of the matrix of normals, each a minor of size d - 1
        let bits = d as u64 * ((d as u64 - 1) * (self.frame.bits + 1) + log_factorial(d - 1)) + log_factorial(d);
        let k = count(bits);
        let mut best = 0;
        for t in 0..k {
            self.primes.extend(t + 1)?;
            let q = self.primes.get(t + 1)[t];
            let mut rows: Vec<(usize, Vec<u32>)> = Vec::new();
            for f in 0..facets {
                stop((d * d * d) as u64 / 32 + 1)?;
                self.a.clear();
                for i in 1..d {
                    for j in 0..d {
                        let x = q.sub(self.frame.difference(&q, f * d + i, j), self.frame.difference(&q, f * d, j));
                        self.a.push(x);
                    }
                }
                let mut x = minors(&q, &mut self.a, d - 1);
                for (c, r) in &rows {
                    let f = x[*c];
                    for j in 0..d {
                        x[j] = q.sub(x[j], q.mul(r[j], f));
                    }
                }
                if let Some(c) = x.iter().position(|&v| v != 0) {
                    let inv = q.inverse(x[c]);
                    x.iter_mut().for_each(|v| *v = q.mul(*v, inv));
                    rows.push((c, x));
                    if rows.len() == d {
                        return Ok(true);
                    }
                }
            }
            best = best.max(rows.len());
        }
        debug_assert!(best < d);
        Ok(false)
    }
    /// The sum of det(p_1 - c, ..., p_d - c) over simplices of d points, as m 2^e, c the point `apex`.
    pub fn volume(&mut self, d: usize, coords: &[f64], apex: usize, simplices: &[u32], stop: &mut dyn FnMut(u64) -> Result<(), Error>) -> Result<(Dd, i64), Error> {
        self.frame.load(d, std::iter::once(&coords[apex * d..][..d]).chain(coords.chunks_exact(d)))?;
        let facets = simplices.len() / d;
        let k = count(d as u64 * self.frame.bits + log_factorial(d) + log2_up(facets.max(1)) + 1);
        self.primes.extend(k)?;
        self.residues.clear();
        let mut used = crate::filled(coords.len() / d, false)?;
        simplices.iter().for_each(|&v| used[v as usize] = true);
        let mut y = crate::filled(coords.len(), 0u32)?;
        for q in self.primes.get(k) {
            for (i, y) in y.chunks_exact_mut(d).enumerate().filter(|(i, _)| used[*i]) {
                stop(1 + d as u64 / 16)?;
                y.iter_mut().enumerate().for_each(|(j, y)| *y = self.frame.difference(q, i + 1, j));
            }
            let mut sum = 0;
            for s in simplices.chunks_exact(d) {
                stop(1 + (d * d * d) as u64 / 64)?;
                self.a.clear();
                s.iter().for_each(|&v| self.a.extend_from_slice(&y[v as usize * d..][..d]));
                sum = q.add(sum, determinant(q, &mut self.a, d));
            }
            self.residues.push(sum);
        }
        let (v, e) = Digits::new(&self.primes, &self.residues).value(&self.primes);
        Ok((v, e + d as i64 * self.frame.low))
    }
}

/// m 2^e / k!, as such a pair.
pub(crate) fn over_factorial(mut m: f64, mut e: i64, k: usize) -> (f64, i64) {
    // (divided by products that are exact)
    let mut f = 1.0;
    for i in 2..=k {
        if f * i as f64 > 9e15 {
            m /= f;
            f = 1.0;
            if m.abs() < 1.0 / TWO_300 {
                (m, e) = (m * TWO_300, e - 300);
            }
        }
        f *= i as f64;
    }
    (m / f, e)
}

/// 2^e; 0 below the smallest double, infinity above the largest.
pub(crate) fn power(e: i64) -> f64 {
    match e {
        -1022..=1023 => f64::from_bits(((e + 1023) as u64) << 52),
        -1074..=-1023 => f64::from_bits(1 << (e + 1074)),
        i64::MIN..=-1075 => 0.0,
        _ => f64::INFINITY,
    }
}
