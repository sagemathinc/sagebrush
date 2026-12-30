//! Polynomials over F_q, constant term first, no zero at the end (the zero polynomial is empty).
//!
//! Over F_p, sums of products are reduced once at their end, and long products are split (Karatsuba, P7).  For q = p^f a
//! product is one product over F_p: with an element written as a
//! polynomial of degree < f in u, every coefficient of the product has degree <= 2f - 2 in u, so at x = u^(2f-1)
//! the coefficients don't overlap (Kronecker's substitution); then each is reduced modulo the field's polynomial.
//!
//! Proofs of what is used here, P1 to P7, are in POLY-SPEC.md.  Long loops ask for Stop; nothing bounds the degree.

use crate::{Fq, ResidueField};
use sagebrush_bigint::nmod::Modulus;

pub type Poly = Vec<Fq>;

/// Divisions with divisor and quotient both longer than this use Newton's iteration: over F_p, and for other q.
const NEWTON: [usize; 2] = [200, 48];
/// Products over F_p whose shorter factor is longer than this are split.
const SPLIT: usize = 32;

/// Over a field with at most so many elements, linear factors are found by trying each element.
const TRY_ROOTS: u64 = 32;

/// The polynomial ring F_q[x].
#[derive(Clone, Debug)]
pub struct Polys {
    k: ResidueField,
    m: Modulus,
    p: u64,
    f: usize,
    /// how many products of residues, and a residue, are below 2^64 and below 2^128
    room: (usize, usize),
}

/// Arithmetic modulo a fixed polynomial of degree >= 1.
pub struct Modular<'a> {
    ring: &'a Polys,
    f: Poly,
}

fn trim(mut a: Poly) -> Poly {
    while a.last() == Some(&0) {
        a.pop();
    }
    a
}

/// A generator of numbers for the splitting of factors: the answer doesn't depend on them, the time does.
struct Numbers(u64);
impl Numbers {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// Uniform below q: what lies above the last multiple of q is drawn again.
    fn below(&mut self, q: u64) -> u64 {
        let top = u64::MAX - (u64::MAX % q + 1) % q;
        loop {
            let n = self.next();
            if n <= top {
                return n % q;
            }
        }
    }
}

impl Polys {
    pub fn new(k: ResidueField) -> Polys {
        let (p, f) = (k.p(), k.f() as usize);
        // (a residue is at most one product (p - 1)^2, but for one product alone it is counted exactly:
        // (p - 1)^2 + p - 1 = p (p - 1) < 2^128)
        let square = (p as u128 - 1) * (p as u128 - 1);
        let small = usize::try_from(u64::MAX as u128 / square - u128::from(square <= u64::MAX as u128)).unwrap_or(usize::MAX);
        let large = usize::try_from(u128::MAX / square).unwrap_or(usize::MAX);
        Polys { k, m: Modulus::new(p), p, f, room: (small, (large - 1).max(1)) }
    }

    pub fn field(&self) -> &ResidueField {
        &self.k
    }

    pub fn trim(&self, a: Poly) -> Poly {
        trim(a)
    }

    pub fn x(&self) -> Poly {
        vec![0, 1]
    }

    pub fn add(&self, a: &[Fq], b: &[Fq]) -> Poly {
        let (a, b) = if a.len() >= b.len() { (a, b) } else { (b, a) };
        let mut c = a.to_vec();
        for (s, t) in c.iter_mut().zip(b) {
            *s = self.k.add(*s, *t);
        }
        trim(c)
    }

    pub fn neg(&self, a: &[Fq]) -> Poly {
        a.iter().map(|&s| self.k.neg(s)).collect()
    }

    pub fn sub(&self, a: &[Fq], b: &[Fq]) -> Poly {
        let mut c = a.to_vec();
        c.resize(a.len().max(b.len()), 0);
        for (s, t) in c.iter_mut().zip(b) {
            *s = self.k.sub(*s, *t);
        }
        trim(c)
    }

    pub fn scale(&self, a: &[Fq], c: Fq) -> Poly {
        match c {
            0 => vec![],
            1 => a.to_vec(),
            _ => a.iter().map(|&s| self.k.mul(s, c)).collect(),
        }
    }

    pub fn monic(&self, a: &[Fq]) -> Poly {
        match a.last() {
            None | Some(1) => a.to_vec(),
            Some(&l) => self.scale(a, self.k.inv(l).expect("a leading coefficient isn't 0")),
        }
    }

    /// a[0] b[n - 1] + a[1] b[n - 2] + ... + a[n - 1] b[0] over F_p.
    #[inline]
    fn cross(&self, a: &[u64], b: &[u64]) -> u64 {
        debug_assert_eq!(a.len(), b.len());
        if a.len() <= self.room.0 {
            let s = a.iter().zip(b.iter().rev()).fold(0u64, |s, (x, y)| s + x * y);
            return self.m.reduce_wide(0, s);
        }
        let mut s = 0u128;
        let n = a.len();
        for (i, part) in a.chunks(self.room.1).enumerate() {
            let at = n - i * self.room.1;
            for (x, y) in part.iter().zip(b[..at].iter().rev()) {
                s += *x as u128 * *y as u128;
            }
            s = self.m.reduce_wide(self.m.reduce_wide(0, (s >> 64) as u64), s as u64) as u128;
        }
        s as u64
    }

    /// a b over F_p, a.len() + b.len() - 1 coefficients; neither is empty.
    fn product(&self, a: &[u64], b: &[u64]) -> Vec<u64> {
        let (a, b) = if a.len() >= b.len() { (a, b) } else { (b, a) };
        let (la, lb) = (a.len(), b.len());
        if lb <= SPLIT {
            return (0..la + lb - 1)
                .map(|k| {
                    let (lo, hi) = (k.saturating_sub(lb - 1), k.min(la - 1));
                    self.cross(&a[lo..=hi], &b[k - hi..=k - lo])
                })
                .collect();
        }
        sagebrush_interrupt::check();
        let mut c = vec![0; la + lb - 1];
        let add = |c: &mut [u64], x: &[u64]| c.iter_mut().zip(x).for_each(|(s, t)| *s = self.m.add(*s, *t));
        if la > lb {
            // pieces of the longer one
            for (i, part) in a.chunks(lb).enumerate() {
                add(&mut c[i * lb..], &self.product(part, b));
            }
            return c;
        }
        let h = la.div_ceil(2);
        let ((a0, a1), (b0, b1)) = (a.split_at(h), b.split_at(h));
        let (low, high) = (self.product(a0, b0), self.product(a1, b1));
        let sum = |x: &[u64], y: &[u64]| {
            let mut s = x.to_vec();
            add(&mut s, y);
            s
        };
        let mut mid = self.product(&sum(a0, a1), &sum(b0, b1));
        for part in [&low, &high] {
            mid.iter_mut().zip(part).for_each(|(s, t)| *s = self.m.sub(*s, *t));
        }
        add(&mut c, &low);
        add(&mut c[h..], &mid);
        add(&mut c[2 * h..], &high);
        c
    }

    /// Quotient and remainder over F_p, a.len() >= b.len(): each coefficient is one sum of products.
    fn divrem_prime(&self, a: &[u64], b: &[u64]) -> (Poly, Poly) {
        let (lb, lq) = (b.len(), a.len() - b.len() + 1);
        let lead = self.m.inv(b[lb - 1]).expect("a leading coefficient isn't 0");
        let mut q = vec![0; lq];
        // a_n - sum of q_j b_(n - j), over the j > n - lb + 1 already known
        let left = |q: &[u64], n: usize, from: usize| {
            let to = n.min(lq - 1);
            if from > to { a[n] } else { self.m.sub(a[n], self.cross(&q[from..=to], &b[n - to..=n - from])) }
        };
        for i in (0..lq).rev() {
            if i % 64 == 0 {
                sagebrush_interrupt::check();
            }
            let c = left(&q, i + lb - 1, i + 1);
            q[i] = if lead == 1 { c } else { self.m.mul(c, lead) };
        }
        let r = (0..lb - 1).map(|n| left(&q, n, 0)).collect();
        (trim(q), trim(r))
    }

    /// The coordinates of the coefficients, 2f - 1 places for each.
    fn spread(&self, a: &[Fq]) -> Vec<u64> {
        let w = 2 * self.f - 1;
        let mut out = vec![0; a.len() * w];
        for (block, &c) in out.chunks_exact_mut(w).zip(a) {
            let mut c = c;
            for d in block.iter_mut().take(self.f) {
                *d = c % self.p;
                c /= self.p;
            }
        }
        out
    }

    /// The element c_0 + c_1 u + ... of at most 2f - 1 coordinates; the block is used up.
    fn reduce(&self, block: &mut [u64]) -> Fq {
        let g = self.k.modulus_poly();
        for d in (self.f..block.len()).rev() {
            let c = std::mem::take(&mut block[d]);
            if c != 0 {
                for i in 0..self.f {
                    let at = d - self.f + i;
                    block[at] = self.m.sub(block[at], self.m.mul(c, g[i]));
                }
            }
        }
        block.iter().take(self.f).rev().fold(0, |acc, &d| acc * self.p + d)
    }

    pub fn mul(&self, a: &[Fq], b: &[Fq]) -> Poly {
        match (a, b) {
            ([], _) | (_, []) => return vec![],
            ([c], x) | (x, [c]) => return self.scale(x, *c),
            _ => {}
        }
        if self.f == 1 {
            return trim(self.product(a, b));
        }
        let w = 2 * self.f - 1;
        let mut c = self.product(&self.spread(a), &self.spread(b));
        c.truncate((a.len() + b.len() - 1) * w); // (beyond it there are zeros)
        trim(c.chunks_exact_mut(w).map(|block| self.reduce(block)).collect())
    }

    /// Quotient and remainder, b != 0.
    pub fn divrem(&self, a: &[Fq], b: &[Fq]) -> (Poly, Poly) {
        assert!(!b.is_empty(), "division by the zero polynomial");
        if a.len() < b.len() {
            return (vec![], a.to_vec());
        }
        let lq = a.len() - b.len() + 1;
        if lq.min(b.len()) > NEWTON[usize::from(self.f > 1)] {
            return self.divrem_newton(a, b);
        }
        if self.f == 1 {
            return self.divrem_prime(a, b);
        }
        // by rows, over F_p; the coordinates of the remainder stay unreduced until they lead
        let w = 2 * self.f - 1;
        let lead = self.k.inv(b[b.len() - 1]).expect("a leading coefficient isn't 0");
        let bs = self.spread(&b[..b.len() - 1]);
        let mut r = self.spread(a);
        let mut q = vec![0; lq];
        for i in (0..lq).rev() {
            sagebrush_interrupt::check();
            let top = i + b.len() - 1;
            let c = self.k.mul(self.reduce(&mut r[top * w..(top + 1) * w]), lead);
            r[top * w..(top + 1) * w].fill(0);
            q[i] = c;
            if c == 0 {
                continue;
            }
            let cs = self.spread(&[c]);
            for (row, bj) in r[i * w..top * w].chunks_exact_mut(w).zip(bs.chunks_exact(w)) {
                for (s, &cs) in cs.iter().take(self.f).enumerate() {
                    if cs != 0 {
                        for (d, &t) in row[s..].iter_mut().zip(&bj[..self.f]) {
                            *d = self.m.sub(*d, self.m.mul(cs, t));
                        }
                    }
                }
            }
        }
        let rest = r[..(b.len() - 1) * w].chunks_exact_mut(w).map(|block| self.reduce(block)).collect();
        (trim(q), trim(rest))
    }

    /// The quotient from the reversed polynomials: rev(q) = rev(a) / rev(b) modulo x^(deg q + 1) (P1).
    fn divrem_newton(&self, a: &[Fq], b: &[Fq]) -> (Poly, Poly) {
        let lq = a.len() - b.len() + 1;
        let rev = |v: &[Fq]| trim(v.iter().rev().take(lq).copied().collect());
        let (ra, rb) = (rev(a), rev(b));
        let mut y = vec![self.k.inv(rb[0]).expect("a leading coefficient isn't 0")];
        let mut n = 1;
        while n < lq {
            sagebrush_interrupt::check_coarse();
            n = (2 * n).min(lq);
            // y (2 - b y)
            let mut e = self.neg(&self.mul(&rb[..rb.len().min(n)], &y));
            e.resize(e.len().max(1), 0);
            e[0] = self.k.add(e[0], self.k.from_int(2));
            e.truncate(n);
            y = self.mul(&y, &trim(e));
            y.truncate(n);
            y = trim(y);
        }
        let mut q = self.mul(&ra, &y);
        q.resize(lq, 0);
        q.reverse();
        let q = trim(q);
        let r = self.sub(a, &self.mul(&q, b));
        debug_assert!(r.len() < b.len());
        (q, r)
    }

    pub fn rem(&self, a: &[Fq], b: &[Fq]) -> Poly {
        self.divrem(a, b).1
    }

    /// a / b if b divides a.
    pub fn exact(&self, a: &[Fq], b: &[Fq]) -> Option<Poly> {
        let (q, r) = self.divrem(a, b);
        r.is_empty().then_some(q)
    }

    /// The monic greatest common divisor; gcd(0, 0) = 0.
    pub fn gcd(&self, a: &[Fq], b: &[Fq]) -> Poly {
        let (mut a, mut b) = (a.to_vec(), b.to_vec());
        while !b.is_empty() {
            let r = self.rem(&a, &b);
            a = std::mem::replace(&mut b, r);
        }
        self.monic(&a)
    }

    /// (g, s, t) with g = s a + t b the monic greatest common divisor.
    pub fn xgcd(&self, a: &[Fq], b: &[Fq]) -> (Poly, Poly, Poly) {
        let (mut r0, mut r1) = (a.to_vec(), b.to_vec());
        let (mut s0, mut s1) = (vec![1], vec![]);
        let (mut t0, mut t1) = (vec![], vec![1]);
        while !r1.is_empty() {
            let (q, r) = self.divrem(&r0, &r1);
            let s = self.sub(&s0, &self.mul(&q, &s1));
            let t = self.sub(&t0, &self.mul(&q, &t1));
            (r0, r1) = (r1, r);
            (s0, s1) = (s1, s);
            (t0, t1) = (t1, t);
        }
        match r0.last() {
            None => (vec![], vec![], vec![]),
            Some(&l) => {
                let c = self.k.inv(l).expect("a leading coefficient isn't 0");
                (self.scale(&r0, c), self.scale(&s0, c), self.scale(&t0, c))
            }
        }
    }

    /// 1/a modulo f, None if they aren't coprime.
    pub fn inv_mod(&self, a: &[Fq], f: &[Fq]) -> Option<Poly> {
        let (g, s, _) = self.xgcd(&self.rem(a, f), f);
        (g == [1]).then(|| self.rem(&s, f))
    }

    pub fn eval(&self, a: &[Fq], x: Fq) -> Fq {
        a.iter().rev().fold(0, |acc, &c| self.k.add(self.k.mul(acc, x), c))
    }

    pub fn derivative(&self, a: &[Fq]) -> Poly {
        let n = |i: usize| self.k.from_int((i as u64 % self.p) as i64);
        trim(a.iter().enumerate().skip(1).map(|(i, &c)| self.k.mul(c, n(i))).collect())
    }

    /// The exponent of b in a, and a / b^e; a != 0, deg b >= 1 (F4: up by squares, then down).
    pub fn remove(&self, a: &[Fq], b: &[Fq]) -> (usize, Poly) {
        assert!(!a.is_empty() && b.len() > 1, "the exponent of a polynomial of degree >= 1 in one that isn't 0");
        let Some(q) = self.exact(a, b) else { return (0, a.to_vec()) };
        // a = b q; how often b^2 divides what is left, and b at most once more
        if q.len() < b.len() {
            return (1, q);
        }
        let (e, rest) = self.remove(&q, &self.mul(b, b));
        match self.exact(&rest, b) {
            Some(last) => (2 * e + 2, last),
            None => (2 * e + 1, rest),
        }
    }

    pub fn modulo(&self, f: &[Fq]) -> Modular<'_> {
        assert!(f.len() > 1, "a modulus of degree >= 1");
        Modular { ring: self, f: f.to_vec() }
    }

    /// Whether a is irreducible (P2, Rabin's test).
    pub fn is_irreducible(&self, a: &[Fq]) -> bool {
        let n = match a.len() {
            0 | 1 => return false,
            2 => return true,
            l => l - 1,
        };
        let a = self.monic(a);
        let r = self.modulo(&a);
        let x = self.x();
        let mut stops: Vec<usize> = (2..=n).filter(|l| n % l == 0 && (2..*l).all(|d| l % d != 0)).map(|l| n / l).collect();
        stops.sort_unstable();
        let mut h = x.clone();
        for i in 1..=n {
            h = r.pow(&h, self.k.q());
            if stops.contains(&i) && self.gcd(&self.sub(&h, &x), &a) != [1] {
                return false;
            }
        }
        h == x
    }

    /// The square-free parts of a monic polynomial: (g, e), g the product of the irreducible factors of exponent e (P3).
    fn squarefree(&self, a: &[Fq]) -> Vec<(Poly, usize)> {
        let mut out = vec![];
        let (mut a, mut times) = (a.to_vec(), 1);
        while a.len() > 1 {
            let mut c = self.gcd(&a, &self.derivative(&a));
            let mut w = self.divrem(&a, &c).0;
            let mut i = 1;
            while w.len() > 1 {
                let y = self.gcd(&w, &c);
                let g = self.divrem(&w, &y).0;
                if g.len() > 1 {
                    out.push((g, i * times));
                }
                c = self.divrem(&c, &y).0;
                w = y;
                i += 1;
            }
            if c.len() <= 1 {
                break;
            }
            // c is a p-th power
            let p = self.p as usize;
            a = c.iter().step_by(p).map(|&s| self.k.frobenius_root(s)).collect();
            times *= p;
        }
        out
    }

    /// The monic irreducible factors with their exponents, by degree and then by coefficients; a != 0 (P3 to P5).
    pub fn factor(&self, a: &[Fq]) -> Vec<(Poly, usize)> {
        assert!(!a.is_empty(), "factoring 0");
        let mut out = vec![];
        let mut numbers = Numbers(a.len() as u64);
        let mut a = self.monic(a);
        let no_roots = self.k.q() <= TRY_ROOTS;
        if no_roots {
            for c in self.k.elements() {
                if a.len() > 1 && self.eval(&a, c) == 0 {
                    let g = vec![self.k.neg(c), 1];
                    let (e, rest) = self.remove(&a, &g);
                    out.push((g, e));
                    a = rest;
                }
            }
        }
        for (g, e) in self.squarefree(&a) {
            for (h, d) in self.by_degree(&g, no_roots) {
                self.split(h, d, &mut numbers, &mut |f| out.push((f, e)));
            }
        }
        out.sort_by(|(f, _), (g, _)| f.len().cmp(&g.len()).then_with(|| f.iter().rev().cmp(g.iter().rev())));
        out
    }

    /// (h, d): h the product of the irreducible factors of degree d of a, which is monic and square-free (P4);
    /// `no_roots`: it is known to have no linear factor.
    fn by_degree(&self, a: &[Fq], no_roots: bool) -> Vec<(Poly, usize)> {
        let mut out = vec![];
        let mut a = a.to_vec();
        let x = self.x();
        let mut h = x.clone();
        let mut d = 0;
        while a.len() > 1 {
            d += 1;
            // (no factor has degree < d, and with no_roots none has degree 1)
            if 2 * d.max(1 + usize::from(no_roots)) > a.len() - 1 {
                let n = a.len() - 1;
                out.push((a, n));
                break;
            }
            h = self.modulo(&a).pow(&h, self.k.q());
            if d == 1 && no_roots {
                continue;
            }
            let g = self.gcd(&self.sub(&h, &x), &a);
            if g.len() > 1 {
                a = self.divrem(&a, &g).0;
                if a.len() > 1 {
                    h = self.rem(&h, &a);
                }
                out.push((g, d));
            }
        }
        out
    }

    /// Splits a, a monic product of different irreducible factors of degree d (P5).
    fn split(&self, a: Poly, d: usize, numbers: &mut Numbers, found: &mut dyn FnMut(Poly)) {
        let mut todo = vec![a];
        while let Some(a) = todo.pop() {
            if a.len() - 1 == d {
                found(a);
                continue;
            }
            let r = self.modulo(&a);
            loop {
                sagebrush_interrupt::check_coarse();
                let s = trim((1..a.len()).map(|_| numbers.below(self.k.q())).collect());
                if s.is_empty() {
                    continue;
                }
                let t = if self.p == 2 {
                    // the trace to F_2
                    let (mut y, mut t) = (s.clone(), s);
                    for _ in 1..d * self.f {
                        y = r.mul(&y, &y);
                        t = self.add(&t, &y);
                    }
                    t
                } else {
                    // the norm to F_q, then its quadratic character
                    let (mut y, mut t) = (s.clone(), s);
                    for _ in 1..d {
                        y = r.pow(&y, self.k.q());
                        t = r.mul(&t, &y);
                    }
                    self.sub(&r.pow(&t, (self.k.q() - 1) / 2), &[1])
                };
                let g = self.gcd(&t, &a);
                if g.len() > 1 && g.len() < a.len() {
                    todo.push(self.divrem(&a, &g).0);
                    todo.push(g);
                    break;
                }
            }
        }
    }
}

impl Modular<'_> {
    pub fn modulus(&self) -> &[Fq] {
        &self.f
    }

    pub fn reduce(&self, a: &[Fq]) -> Poly {
        self.ring.rem(a, &self.f)
    }

    pub fn mul(&self, a: &[Fq], b: &[Fq]) -> Poly {
        self.ring.rem(&self.ring.mul(a, b), &self.f)
    }

    pub fn pow(&self, a: &[Fq], mut e: u64) -> Poly {
        let mut b = self.reduce(a);
        let mut r = self.reduce(&[1]);
        while e > 0 {
            sagebrush_interrupt::check();
            if e & 1 == 1 {
                r = self.mul(&r, &b);
            }
            e >>= 1;
            if e > 0 {
                b = self.mul(&b, &b);
            }
        }
        r
    }
}
