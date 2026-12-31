//! Sparse multivariate polynomials over Z (and Q, as an integer polynomial
//! over a positive denominator) for Sagebrush.
//!
//! A polynomial is a list of terms in decreasing lex order of the exponent
//! vectors (the first variable most significant).  Each exponent vector is
//! packed into one 64-bit word, `bits` bits per variable, the first variable
//! in the highest field; the words compare as the monomials do, and the
//! word of a product is the sum of the words.  Coefficients are machine
//! words while they fit, else big integers.
//!
//! Multiplication (the heart of the matter, cf. Fateman's benchmark
//! f*(f + 1) with f = (1 + x + y + z + t)^n):
//! - dense chunks: the terms are grouped by their exponents in the leading
//!   variables; every pair of groups is multiplied into a small dense array
//!   indexed by the exponents of the trailing variables (sized to stay in
//!   cache), with 192-bit accumulators (i128 plus a carry word) when the
//!   coefficients are words.  Output comes out sorted: no hashing, heap or
//!   sorting in the inner loop.
//! - otherwise, a heap merge of the rows (Johnson; Monagan and Pearce's
//!   order of row insertions).
//!
//! The front end (lib/_sage_mpoly.py) keeps a polynomial as the bytes of
//! [`QPoly::to_bytes`] and calls [`call`] for each operation: the engine
//! keeps no state, so a trapped WebAssembly instance loses nothing.

pub mod divide;
pub mod f4;
pub mod f4q;
pub mod fglm;
pub(crate) mod certify;
mod gfp;
pub mod factor;
pub mod factor_p;
pub mod gcd;
pub mod hensel;
pub mod order;
pub mod rdense;
pub mod sigf4;
pub mod sparse;
mod squarefree;

use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// The coefficients of a polynomial: words while they fit.
#[derive(Clone, Debug, PartialEq)]
pub enum Coeffs {
    Small(Vec<i64>),
    Big(Vec<BigInt>),
}

impl Coeffs {
    pub fn len(&self) -> usize {
        match self {
            Coeffs::Small(v) => v.len(),
            Coeffs::Big(v) => v.len(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn big(&self, i: usize) -> BigInt {
        match self {
            Coeffs::Small(v) => BigInt::from(v[i]),
            Coeffs::Big(v) => v[i].clone(),
        }
    }

    pub fn to_big_vec(&self) -> Vec<BigInt> {
        self.to_big()
    }

    fn to_big(&self) -> Vec<BigInt> {
        match self {
            Coeffs::Small(v) => v.iter().map(|&c| BigInt::from(c)).collect(),
            Coeffs::Big(v) => v.clone(),
        }
    }

    /// Words if every coefficient fits in one.
    fn shrink(v: Vec<BigInt>) -> Coeffs {
        let mut s = Vec::with_capacity(v.len());
        for c in &v {
            match c.to_i64() {
                Some(x) => s.push(x),
                None => return Coeffs::Big(v),
            }
        }
        Coeffs::Small(s)
    }
}

/// A polynomial over Z in n variables.
#[derive(Clone, Debug)]
pub struct ZPoly {
    pub n: usize,
    /// bits per variable in the packed exponent words (n * bits <= 64)
    pub bits: u32,
    pub exps: Vec<u64>,
    pub coeffs: Coeffs,
}

/// The number of bits for exponents up to d.
pub fn bits_for(d: u64) -> u32 {
    (64 - d.leading_zeros()).max(1)
}

/// The dense slots of the exponent words in every variable: for each
/// variable j, the words grouped by their other exponents, each group's
/// largest exponent of j plus one (the vectors gcd's split makes), summed
/// over the variables (its recursion holds one split per variable), with
/// saturating arithmetic.  A factorization's images dense in one variable
/// are no longer than that variable's group.
pub(crate) fn dense_slots(pk: &order::Packing, words: &[u64]) -> u64 {
    let mut s = 0u64;
    for j in 0..pk.n {
        let m = pk.mask() << pk.shift(j);
        let mut top: std::collections::HashMap<u64, u64> = std::collections::HashMap::new();
        for &w in words {
            let e = top.entry(w & !m).or_insert(0);
            *e = (*e).max(pk.exp(w, j));
        }
        for d in top.into_values() {
            s = s.saturating_add(d.saturating_add(1));
        }
    }
    s
}

/// The memory ledger's admission of `slots` dense slots of `bytes` each,
/// before any is made, held for the call; a refusal is the error (Codex
/// EN11d C6/C7: gcd(x^(2^31) - 1, x - 2) asked for 16 GiB, an abort natively
/// and a trap in wasm32, where an exponent `as usize` truncates;
/// factor(x^(10^8)*y + y) grew past 3 GiB under a 1 GiB total).  Once
/// admitted, every exponent is below the allowance (a quarter of the total:
/// under 2^30 in wasm32), so the dense indices are exact.
pub(crate) fn reserve_dense(what: &str, slots: u64, bytes: u64) -> Result<sagebrush_ledger::Reservation, String> {
    sagebrush_ledger::reserve(what, slots.saturating_mul(bytes)).map_err(|e| e.to_string())
}

impl ZPoly {
    pub fn zero(n: usize) -> ZPoly {
        ZPoly { n, bits: 1, exps: vec![], coeffs: Coeffs::Small(vec![]) }
    }

    pub fn len(&self) -> usize {
        self.exps.len()
    }

    pub fn is_zero(&self) -> bool {
        self.exps.is_empty()
    }

    fn shift(&self, i: usize) -> u32 {
        (self.n - 1 - i) as u32 * self.bits
    }

    fn mask(&self) -> u64 {
        if self.bits >= 64 {
            !0
        } else {
            (1u64 << self.bits) - 1
        }
    }

    /// The exponent of variable i in a packed word.
    pub fn exp(&self, w: u64, i: usize) -> u64 {
        (w >> self.shift(i)) & self.mask()
    }

    pub fn unpack(&self, w: u64) -> Vec<u64> {
        (0..self.n).map(|i| self.exp(w, i)).collect()
    }

    /// The largest exponent of each variable.
    pub fn degrees(&self) -> Vec<u64> {
        let mut d = vec![0u64; self.n];
        for &w in &self.exps {
            for (i, di) in d.iter_mut().enumerate() {
                let e = self.exp(w, i);
                if e > *di {
                    *di = e;
                }
            }
        }
        d
    }

    /// The same polynomial with b bits per variable (the order is kept).
    pub fn repack(&self, b: u32) -> ZPoly {
        if b == self.bits {
            return self.clone();
        }
        let exps = self
            .exps
            .iter()
            .map(|&w| {
                let mut r = 0u64;
                for i in 0..self.n {
                    r |= self.exp(w, i) << ((self.n - 1 - i) as u32 * b);
                }
                r
            })
            .collect();
        ZPoly { n: self.n, bits: b, exps, coeffs: self.coeffs.clone() }
    }

    /// From (exponents, coefficient) terms in any order (repeated monomials
    /// are added, zeros dropped).
    pub fn from_terms(n: usize, terms: Vec<(Vec<u64>, BigInt)>) -> Result<ZPoly, String> {
        let maxd = terms.iter().flat_map(|(e, _)| e.iter().copied()).max().unwrap_or(0);
        let b = bits_for(maxd);
        if n == 0 {
            let c: BigInt = terms.into_iter().map(|t| t.1).sum();
            let mut p = ZPoly::zero(0);
            if !c.is_zero() {
                p.exps.push(0);
                p.coeffs = Coeffs::shrink(vec![c]);
            }
            return Ok(p);
        }
        if (n as u64) * (b as u64) > 64 {
            return Err(format!("exponents too large to pack ({} variables of {} bits)", n, b));
        }
        let mut t: Vec<(u64, BigInt)> = terms
            .into_iter()
            .map(|(e, c)| {
                let mut w = 0u64;
                for (i, x) in e.iter().enumerate() {
                    w |= x << ((n - 1 - i) as u32 * b);
                }
                (w, c)
            })
            .collect();
        t.sort_by(|a, b| b.0.cmp(&a.0));
        let mut exps: Vec<u64> = Vec::with_capacity(t.len());
        let mut cs: Vec<BigInt> = Vec::with_capacity(t.len());
        for (w, c) in t {
            if exps.last() == Some(&w) {
                let l = cs.len() - 1;
                cs[l] += c;
            } else {
                exps.push(w);
                cs.push(c);
            }
        }
        let mut p = ZPoly { n, bits: b, exps, coeffs: Coeffs::Big(cs) };
        p.drop_zeros();
        Ok(p)
    }

    fn drop_zeros(&mut self) {
        let cs = self.coeffs.to_big();
        let mut exps = Vec::with_capacity(cs.len());
        let mut out = Vec::with_capacity(cs.len());
        for (w, c) in self.exps.iter().zip(cs) {
            if !c.is_zero() {
                exps.push(*w);
                out.push(c);
            }
        }
        self.exps = exps;
        self.coeffs = Coeffs::shrink(out);
    }

    /// Word coefficients where they fit.
    pub fn shrunk(self) -> ZPoly {
        let c = Coeffs::shrink(self.coeffs.to_big());
        ZPoly { n: self.n, bits: self.bits, exps: self.exps, coeffs: c }
    }

    pub fn neg(&self) -> ZPoly {
        let coeffs = match &self.coeffs {
            Coeffs::Small(v) if v.iter().all(|&c| c != i64::MIN) => Coeffs::Small(v.iter().map(|&c| -c).collect()),
            _ => Coeffs::shrink(self.coeffs.to_big().into_iter().map(|c| -c).collect()),
        };
        ZPoly { n: self.n, bits: self.bits, exps: self.exps.clone(), coeffs }
    }

    /// c * self.
    pub fn scale(&self, c: &BigInt) -> ZPoly {
        if c.is_zero() {
            return ZPoly::zero(self.n);
        }
        if let (Coeffs::Small(v), Some(k)) = (&self.coeffs, c.to_i64()) {
            let out: Option<Vec<i64>> = v.iter().map(|&x| x.checked_mul(k)).collect();
            if let Some(out) = out {
                return ZPoly { n: self.n, bits: self.bits, exps: self.exps.clone(), coeffs: Coeffs::Small(out) };
            }
        }
        let out = self.coeffs.to_big().into_iter().map(|x| x * c).collect();
        ZPoly { n: self.n, bits: self.bits, exps: self.exps.clone(), coeffs: Coeffs::shrink(out) }
    }

    /// The gcd of the coefficients (0 for the zero polynomial).
    pub fn content(&self) -> BigInt {
        match &self.coeffs {
            Coeffs::Small(v) => {
                let mut s: u64 = 0;
                for &c in v {
                    s = s.gcd(&c.unsigned_abs());
                    if s == 1 {
                        break;
                    }
                }
                BigInt::from(s)
            }
            Coeffs::Big(v) => {
                let mut g = BigInt::zero();
                for c in v {
                    g = g.gcd(c);
                    if g.is_one() {
                        break;
                    }
                }
                g
            }
        }
    }

    /// self / c, for c dividing every coefficient.
    pub fn divexact_scalar(&self, c: &BigInt) -> ZPoly {
        let out = self.coeffs.to_big().into_iter().map(|x| x / c).collect();
        ZPoly { n: self.n, bits: self.bits, exps: self.exps.clone(), coeffs: Coeffs::shrink(out) }
    }

    pub fn equals(&self, o: &ZPoly) -> bool {
        if self.len() != o.len() || self.n != o.n {
            return false;
        }
        let b = self.bits.max(o.bits);
        let (a, c) = (self.repack(b), o.repack(b));
        a.exps == c.exps && a.coeffs.to_big() == c.coeffs.to_big()
    }

    /// self + o, or self - o.
    pub fn add_signed(&self, o: &ZPoly, sub: bool) -> ZPoly {
        let b = self.bits.max(o.bits);
        let (a, c) = (self.repack(b), o.repack(b));
        if let (Coeffs::Small(x), Coeffs::Small(y)) = (&a.coeffs, &c.coeffs) {
            if let Some(p) = merge_small(&a.exps, x, &c.exps, y, sub) {
                return ZPoly { n: a.n, bits: b, exps: p.0, coeffs: Coeffs::Small(p.1) };
            }
        }
        let (x, y) = (a.coeffs.to_big(), c.coeffs.to_big());
        let (mut i, mut j) = (0, 0);
        let mut exps = Vec::with_capacity(x.len() + y.len());
        let mut cs: Vec<BigInt> = Vec::with_capacity(x.len() + y.len());
        while i < x.len() || j < y.len() {
            let ord = if i == x.len() {
                Ordering::Less
            } else if j == y.len() {
                Ordering::Greater
            } else {
                a.exps[i].cmp(&c.exps[j])
            };
            match ord {
                Ordering::Greater => {
                    exps.push(a.exps[i]);
                    cs.push(x[i].clone());
                    i += 1;
                }
                Ordering::Less => {
                    exps.push(c.exps[j]);
                    cs.push(if sub { -y[j].clone() } else { y[j].clone() });
                    j += 1;
                }
                Ordering::Equal => {
                    let s = if sub { &x[i] - &y[j] } else { &x[i] + &y[j] };
                    if !s.is_zero() {
                        exps.push(a.exps[i]);
                        cs.push(s);
                    }
                    i += 1;
                    j += 1;
                }
            }
        }
        ZPoly { n: a.n, bits: b, exps, coeffs: Coeffs::shrink(cs) }
    }

    pub fn mul(&self, o: &ZPoly) -> Result<ZPoly, String> {
        mul(self, o)
    }

    pub fn pow(&self, e: u64) -> Result<ZPoly, String> {
        let mut r = ZPoly { n: self.n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) };
        if e == 0 {
            return Ok(r);
        }
        if self.is_zero() {
            return Ok(ZPoly::zero(self.n));
        }
        if self.len() == 1 {
            // a monomial: directly
            // (exponents checked, not narrowed or wrapped: x^(2^31) to the
            // 2^33 was 1, (1/2)^(2^32) too, the systematic review's MUL-F6)
            let d = self.degrees();
            let ee = u32::try_from(e).map_err(|_| "exponent too large".to_string())?;
            let degs: Vec<u64> = d.iter().map(|x| x.checked_mul(e).ok_or_else(|| "exponent too large".to_string())).collect::<Result<_, _>>()?;
            let c = sagebrush_bigint::checked_pow(&self.coeffs.big(0), ee)?;
            return ZPoly::from_terms(self.n, vec![(degs, c)]);
        }
        let mut b = self.clone();
        let mut k = e;
        loop {
            if k & 1 == 1 {
                r = mul(&r, &b)?;
            }
            k >>= 1;
            if k == 0 {
                break;
            }
            b = mul(&b, &b)?;
        }
        Ok(r)
    }
}

fn merge_small(ae: &[u64], a: &[i64], be: &[u64], b: &[i64], sub: bool) -> Option<(Vec<u64>, Vec<i64>)> {
    let (mut i, mut j) = (0, 0);
    let mut exps = Vec::with_capacity(a.len() + b.len());
    let mut cs = Vec::with_capacity(a.len() + b.len());
    while i < a.len() || j < b.len() {
        let ord = if i == a.len() {
            Ordering::Less
        } else if j == b.len() {
            Ordering::Greater
        } else {
            ae[i].cmp(&be[j])
        };
        match ord {
            Ordering::Greater => {
                exps.push(ae[i]);
                cs.push(a[i]);
                i += 1;
            }
            Ordering::Less => {
                exps.push(be[j]);
                cs.push(if sub { b[j].checked_neg()? } else { b[j] });
                j += 1;
            }
            Ordering::Equal => {
                let s = if sub { a[i].checked_sub(b[j])? } else { a[i].checked_add(b[j])? };
                if s != 0 {
                    exps.push(ae[i]);
                    cs.push(s);
                }
                i += 1;
                j += 1;
            }
        }
    }
    Some((exps, cs))
}

// ------------------------------------------------------------ multiplication

/// The size of the dense accumulator (slots of 32 bytes).
const BOX: u64 = 1 << 13;

/// A 192-bit accumulator: v + h * 2^128.
#[derive(Clone, Copy, Default)]
struct Acc {
    v: i128,
    h: i64,
}

impl Acc {
    #[inline(always)]
    fn add(&mut self, p: i128) {
        let (r, o) = self.v.overflowing_add(p);
        self.v = r;
        if o {
            self.h += if p < 0 { -1 } else { 1 };
        }
    }

    fn is_zero(&self) -> bool {
        self.v == 0 && self.h == 0
    }

    fn to_big(self) -> BigInt {
        let v = BigInt::from(self.v);
        if self.h == 0 {
            v
        } else {
            (BigInt::from(self.h) << 128usize) + v
        }
    }

    fn small(&self) -> Option<i64> {
        if self.h == 0 {
            i64::try_from(self.v).ok()
        } else {
            None
        }
    }
}

/// An accumulator of products of word coefficients.
trait Accum: Copy + Default + Send {
    fn addmul(&mut self, a: i64, b: i64);
    fn nonzero(&self) -> bool;
    fn widen(self) -> Acc;
}

/// The 128-bit product of two words (by 32-bit halves in WebAssembly,
/// which has no widening multiply: faster than the generic i128 routine).
#[inline(always)]
fn wmul(a: i64, b: i64) -> i128 {
    #[cfg(not(target_arch = "wasm32"))]
    {
        a as i128 * b as i128
    }
    #[cfg(target_arch = "wasm32")]
    {
        let neg = (a < 0) != (b < 0);
        let (x, y) = (a.unsigned_abs(), b.unsigned_abs());
        let (x0, x1, y0, y1) = (x & 0xffff_ffff, x >> 32, y & 0xffff_ffff, y >> 32);
        let p00 = x0 * y0;
        let p01 = x0 * y1;
        let p10 = x1 * y0;
        let p11 = x1 * y1;
        let mid = (p00 >> 32) + (p01 & 0xffff_ffff) + (p10 & 0xffff_ffff);
        let lo = (p00 & 0xffff_ffff) | (mid << 32);
        let hi = p11 + (p01 >> 32) + (p10 >> 32) + (mid >> 32);
        let m = ((hi as u128) << 64 | lo as u128) as i128;
        if neg {
            -m
        } else {
            m
        }
    }
}

impl Accum for i64 {
    #[inline(always)]
    fn addmul(&mut self, a: i64, b: i64) {
        *self = self.wrapping_add(a.wrapping_mul(b));
    }
    fn nonzero(&self) -> bool {
        *self != 0
    }
    fn widen(self) -> Acc {
        Acc { v: self as i128, h: 0 }
    }
}

impl Accum for i128 {
    #[inline(always)]
    fn addmul(&mut self, a: i64, b: i64) {
        *self = self.wrapping_add(wmul(a, b));
    }
    fn nonzero(&self) -> bool {
        *self != 0
    }
    fn widen(self) -> Acc {
        Acc { v: self, h: 0 }
    }
}

impl Accum for Acc {
    #[inline(always)]
    fn addmul(&mut self, a: i64, b: i64) {
        self.add(wmul(a, b));
    }
    fn nonzero(&self) -> bool {
        !self.is_zero()
    }
    fn widen(self) -> Acc {
        self
    }
}

/// A 192-bit two's complement accumulator in three words (WebAssembly).
#[derive(Clone, Copy, Default)]
struct W3(u64, u64, u64);

impl W3 {
    /// row[ib[j]] += (or -=) c * y[j] for the magnitudes c = c1*2^32 + c0
    /// and y[j] = y1[j]*2^32 + y0[j].
    #[inline(always)]
    // SAFETY: see the block below.
    #[allow(unsafe_code)]
    fn addmul(row: &mut [W3], ib: &[u32], y0: &[u64], y1: &[u64], c0: u64, c1: u64, sub: bool) {
        for j in 0..ib.len() {
            // SAFETY: the indices are in the box, j < the common length
            unsafe {
                let (a0, a1) = (*y0.get_unchecked(j), *y1.get_unchecked(j));
                let p00 = c0 * a0;
                let p01 = c0 * a1;
                let p10 = c1 * a0;
                let m = (p00 >> 32) + (p01 & 0xffff_ffff) + (p10 & 0xffff_ffff);
                let plo = (p00 & 0xffff_ffff) | (m << 32);
                let phi = c1 * a1 + (p01 >> 32) + (p10 >> 32) + (m >> 32);
                let s = row.get_unchecked_mut(*ib.get_unchecked(j) as usize);
                if sub {
                    let (l, b1) = s.0.overflowing_sub(plo);
                    let (h1, b2) = s.1.overflowing_sub(phi);
                    let (h2, b3) = h1.overflowing_sub(b1 as u64);
                    s.0 = l;
                    s.1 = h2;
                    s.2 = s.2.wrapping_sub((b2 | b3) as u64);
                } else {
                    let (l, c1_) = s.0.overflowing_add(plo);
                    let (h1, c2) = s.1.overflowing_add(phi);
                    let (h2, c3) = h1.overflowing_add(c1_ as u64);
                    s.0 = l;
                    s.1 = h2;
                    s.2 = s.2.wrapping_add((c2 | c3) as u64);
                }
            }
        }
    }

    fn to_acc(self) -> Acc {
        let v = (self.1 as u128) << 64 | self.0 as u128;
        Acc { v: v as i128, h: (self.2 as i64).wrapping_add((v >> 127) as i64) }
    }
}

/// The bits of the largest coefficient.
fn max_bits(c: &[i64]) -> u64 {
    c.iter().map(|&x| 64 - x.unsigned_abs().leading_zeros() as u64).max().unwrap_or(0)
}

/// Output terms, word coefficients until one does not fit.
struct Out {
    exps: Vec<u64>,
    small: Vec<i64>,
    big: Option<Vec<BigInt>>,
}

impl Out {
    fn new(cap: usize) -> Out {
        Out { exps: Vec::with_capacity(cap), small: Vec::with_capacity(cap), big: None }
    }

    fn push(&mut self, w: u64, a: Acc) {
        self.exps.push(w);
        match (&mut self.big, a.small()) {
            (None, Some(s)) => self.small.push(s),
            (None, None) => {
                let mut b: Vec<BigInt> = self.small.drain(..).map(BigInt::from).collect();
                b.push(a.to_big());
                self.big = Some(b);
            }
            (Some(b), _) => b.push(a.to_big()),
        }
    }

    fn push_big(&mut self, w: u64, c: BigInt) {
        self.exps.push(w);
        if self.big.is_none() {
            self.big = Some(self.small.drain(..).map(BigInt::from).collect());
        }
        self.big.as_mut().unwrap().push(c);
    }

    fn concat(parts: Vec<Out>) -> Out {
        let len = parts.iter().map(|o| o.exps.len()).sum();
        let mut out = Out::new(len);
        if parts.iter().any(|o| o.big.is_some()) {
            let mut big = Vec::with_capacity(len);
            for o in parts {
                out.exps.extend_from_slice(&o.exps);
                match o.big {
                    Some(b) => big.extend(b),
                    None => big.extend(o.small.into_iter().map(BigInt::from)),
                }
            }
            out.big = Some(big);
        } else {
            for o in parts {
                out.exps.extend_from_slice(&o.exps);
                out.small.extend_from_slice(&o.small);
            }
        }
        out
    }

    fn finish(self, n: usize, bits: u32) -> ZPoly {
        let coeffs = match self.big {
            None => Coeffs::Small(self.small),
            Some(b) => Coeffs::shrink(b),
        };
        ZPoly { n, bits, exps: self.exps, coeffs }
    }
}

pub fn mul(a: &ZPoly, b: &ZPoly) -> Result<ZPoly, String> {
    let n = a.n;
    if a.is_zero() || b.is_zero() {
        return Ok(ZPoly::zero(n));
    }
    if n == 0 {
        return ZPoly::from_terms(0, vec![(vec![], a.coeffs.big(0) * b.coeffs.big(0))]);
    }
    let (da, db) = (a.degrees(), b.degrees());
    // (checked: x^(2^63) squared wrapped to x^0 = 1, the systematic review's R2-MUL-F3)
    let dims: Vec<u64> = (0..n)
        .map(|i| da[i].checked_add(db[i]).and_then(|d| d.checked_add(1)).ok_or_else(|| "exponents too large to pack".to_string()))
        .collect::<Result<_, _>>()?;
    let bits = bits_for(*dims.iter().max().unwrap() - 1);
    if (n as u64) * (bits as u64) > 64 {
        return Err(format!("exponents too large to pack ({} variables of {} bits)", n, bits));
    }
    let (a, b) = (a.repack(bits), b.repack(bits));
    // the longer polynomial in the inner loop
    let (a, b) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    // the trailing variables of the dense box
    let mut k = 0;
    let mut boxsize = 1u64;
    while k < n && boxsize.checked_mul(dims[n - 1 - k]).is_some_and(|s| s <= BOX) {
        boxsize *= dims[n - 1 - k];
        k += 1;
    }
    let small = matches!((&a.coeffs, &b.coeffs), (Coeffs::Small(_), Coeffs::Small(_)));
    if k > 0 {
        if let Some(p) = mul_dense(&a, &b, &dims, k, small) {
            return Ok(p);
        }
    }
    Ok(mul_heap(&a, &b, small))
}

struct Chunk {
    lead: u64,
    start: usize,
    end: usize,
    lo: u32,
    hi: u32,
}

fn chunks(p: &ZPoly, lead_mask: u64, idx: &[u32]) -> Vec<Chunk> {
    let mut out: Vec<Chunk> = vec![];
    for (i, &w) in p.exps.iter().enumerate() {
        let l = w & lead_mask;
        match out.last_mut() {
            Some(c) if c.lead == l => {
                c.end = i + 1;
                c.lo = c.lo.min(idx[i]);
                c.hi = c.hi.max(idx[i]);
            }
            _ => out.push(Chunk { lead: l, start: i, end: i + 1, lo: idx[i], hi: idx[i] }),
        }
    }
    out
}

/// The product by dense chunks; None if the boxes would be too empty.
fn mul_dense(a: &ZPoly, b: &ZPoly, dims: &[u64], k: usize, small: bool) -> Option<ZPoly> {
    let n = a.n;
    let bits = a.bits;
    let lead = n - k;
    let total_bits = n as u32 * bits;
    let all = if total_bits >= 64 { !0u64 } else { (1u64 << total_bits) - 1 };
    let lead_mask = if lead == 0 { 0 } else { all & (!0u64 << (k as u32 * bits)) };
    // mixed-radix strides of the trailing variables (last variable fastest)
    let mut strides = vec![0u64; n];
    let mut s = 1u64;
    for i in (lead..n).rev() {
        strides[i] = s;
        s *= dims[i];
    }
    let boxsize = s as usize;
    let index = |p: &ZPoly| -> Vec<u32> {
        p.exps.iter().map(|&w| (lead..n).map(|i| p.exp(w, i) * strides[i]).sum::<u64>() as u32).collect()
    };
    let (ia, ib) = (index(a), index(b));
    let (ca, cb) = (chunks(a, lead_mask, &ia), chunks(b, lead_mask, &ib));
    let npairs = ca.len() * cb.len();
    if npairs > 50_000_000 {
        return None;
    }
    let mut pairs: Vec<(u64, u32, u32)> = Vec::with_capacity(npairs);
    for (x, p) in ca.iter().enumerate() {
        for (y, q) in cb.iter().enumerate() {
            pairs.push((p.lead + q.lead, x as u32, y as u32));
        }
    }
    pairs.sort_unstable_by(|u, v| v.0.cmp(&u.0));
    // worth it: the box space scanned against the products
    let ops = a.len() as u64 * b.len() as u64;
    let mut scan = 0u64;
    {
        let mut i = 0;
        while i < pairs.len() {
            let key = pairs[i].0;
            let (mut lo, mut hi) = (u32::MAX, 0u32);
            while i < pairs.len() && pairs[i].0 == key {
                let (p, q) = (&ca[pairs[i].1 as usize], &cb[pairs[i].2 as usize]);
                lo = lo.min(p.lo + q.lo);
                hi = hi.max(p.hi + q.hi);
                i += 1;
            }
            scan += (hi - lo + 1) as u64;
        }
    }
    if scan > 4 * ops + (1 << 16) {
        return None;
    }
    // a box index as the packed trailing exponents
    let tail = |mut idx: u64| -> u64 {
        let mut w = 0u64;
        for i in (lead..n).rev() {
            w |= (idx % dims[i]) << ((n - 1 - i) as u32 * bits);
            idx /= dims[i];
        }
        w
    };
    let mut out = Out::new(a.len() + b.len());
    if small {
        let (Coeffs::Small(xa), Coeffs::Small(xb)) = (&a.coeffs, &b.coeffs) else { unreachable!() };
        // the groups of pairs with one output key, and their work
        let mut groups: Vec<(usize, usize, u64)> = vec![];
        let mut g = 0;
        while g < pairs.len() {
            let (key, s0) = (pairs[g].0, g);
            let mut w = 0u64;
            while g < pairs.len() && pairs[g].0 == key {
                let (p, q) = (&ca[pairs[g].1 as usize], &cb[pairs[g].2 as usize]);
                w += ((p.end - p.start) * (q.end - q.start)) as u64;
                g += 1;
            }
            groups.push((s0, g, w));
        }
        let job = DenseJob { pairs: &pairs, ca: &ca, cb: &cb, ia: &ia, ib: &ib, xa, xb, boxsize, tail: &tail };
        let threads = threads_for(ops);
        if threads <= 1 {
            let out = job.run(&groups);
            // (run leaves its loops when a Stop is requested: what it has then is not the product)
            sagebrush_interrupt::check();
            return Some(out.finish(n, bits));
        }
        // contiguous ranges of groups of about equal work, one per thread
        let total: u64 = groups.iter().map(|g| g.2).sum();
        let parts = threads * 4;
        let mut ranges: Vec<&[(usize, usize, u64)]> = vec![];
        let (mut from, mut acc) = (0usize, 0u64);
        for (j, gr) in groups.iter().enumerate() {
            acc += gr.2;
            if acc * parts as u64 >= total * (ranges.len() as u64 + 1) || j + 1 == groups.len() {
                ranges.push(&groups[from..=j]);
                from = j + 1;
            }
        }
        let outs = run_parallel(threads, &ranges, |r| job.run(r));
        sagebrush_interrupt::check();
        return Some(Out::concat(outs).finish(n, bits));
    }
    let mut i = 0;
    {
        let (xa, xb) = (a.coeffs.to_big(), b.coeffs.to_big());
        let mut acc: Vec<BigInt> = vec![BigInt::zero(); boxsize];
        while i < pairs.len() {
            sagebrush_interrupt::check();
            let key = pairs[i].0;
            let (mut lo, mut hi) = (u32::MAX, 0u32);
            while i < pairs.len() && pairs[i].0 == key {
                let (p, q) = (&ca[pairs[i].1 as usize], &cb[pairs[i].2 as usize]);
                lo = lo.min(p.lo + q.lo);
                hi = hi.max(p.hi + q.hi);
                for t in p.start..p.end {
                    let base = ia[t] as usize;
                    for j in q.start..q.end {
                        acc[base + ib[j] as usize] += &xa[t] * &xb[j];
                    }
                }
                i += 1;
            }
            for idx in (lo..=hi).rev() {
                let s = &mut acc[idx as usize];
                if !s.is_zero() {
                    out.push_big(key | tail(idx as u64), std::mem::take(s));
                }
            }
        }
    }
    Some(out.finish(n, bits))
}

/// The data of a dense product with word coefficients.
struct DenseJob<'a, F: Fn(u64) -> u64 + Sync> {
    pairs: &'a [(u64, u32, u32)],
    ca: &'a [Chunk],
    cb: &'a [Chunk],
    ia: &'a [u32],
    ib: &'a [u32],
    xa: &'a [i64],
    xb: &'a [i64],
    boxsize: usize,
    tail: &'a F,
}

impl<'a, F: Fn(u64) -> u64 + Sync> DenseJob<'a, F> {
    /// The terms of the given groups of pairs (each one output key), with
    /// accumulators wide enough for the coefficient bounds.
    fn run(&self, groups: &[(usize, usize, u64)]) -> Out {
        let bound = max_bits(self.xa) + max_bits(self.xb) + 64 - (self.xa.len().min(self.xb.len()) as u64).leading_zeros() as u64;
        if bound <= 62 {
            self.run_with::<i64>(groups)
        } else if cfg!(target_arch = "wasm32") {
            // no widening multiply there: 32-bit halves, explicit carries
            self.run_split(groups)
        } else if bound <= 126 {
            self.run_with::<i128>(groups)
        } else {
            self.run_with::<Acc>(groups)
        }
    }

    /// The kernel for WebAssembly: magnitudes by 32-bit halves, added to or
    /// subtracted from 3-word accumulators (the terms of each chunk of b
    /// sorted by sign, so that the inner loops do not branch).
    fn run_split(&self, groups: &[(usize, usize, u64)]) -> Out {
        let nb = self.xb.len();
        let (mut ib, mut y0, mut y1) = (vec![0u32; nb], vec![0u64; nb], vec![0u64; nb]);
        let mut mid = vec![0usize; self.cb.len()];
        for (qi, q) in self.cb.iter().enumerate() {
            let mut k = q.start;
            for pass in 0..2 {
                if pass == 1 {
                    mid[qi] = k;
                }
                for j in q.start..q.end {
                    if (self.xb[j] < 0) == (pass == 1) {
                        let m = self.xb[j].unsigned_abs();
                        ib[k] = self.ib[j];
                        y0[k] = m & 0xffff_ffff;
                        y1[k] = m >> 32;
                        k += 1;
                    }
                }
            }
        }
        let mut out = Out::new(groups.iter().map(|g| g.1 - g.0).sum::<usize>() * 4);
        let mut acc = vec![W3::default(); self.boxsize];
        for &(g0, g1, _) in groups {
            if sagebrush_interrupt::requested() {
                break;
            }
            let key = self.pairs[g0].0;
            let (mut lo, mut hi) = (u32::MAX, 0u32);
            for &(_, x, y) in &self.pairs[g0..g1] {
                let (p, q) = (&self.ca[x as usize], &self.cb[y as usize]);
                lo = lo.min(p.lo + q.lo);
                hi = hi.max(p.hi + q.hi);
                let m = mid[y as usize];
                for t in p.start..p.end {
                    let c = self.xa[t];
                    let cm = c.unsigned_abs();
                    let (c0, c1) = (cm & 0xffff_ffff, cm >> 32);
                    let row = &mut acc[self.ia[t] as usize..];
                    let (pos, neg) = (q.start..m, m..q.end);
                    let (add, sub) = if c >= 0 { (pos, neg) } else { (neg, pos) };
                    W3::addmul(row, &ib[add.clone()], &y0[add.clone()], &y1[add], c0, c1, false);
                    W3::addmul(row, &ib[sub.clone()], &y0[sub.clone()], &y1[sub], c0, c1, true);
                }
            }
            for idx in (lo..=hi).rev() {
                let s = &mut acc[idx as usize];
                if s.0 != 0 || s.1 != 0 || s.2 != 0 {
                    out.push(key | (self.tail)(idx as u64), s.to_acc());
                    *s = W3::default();
                }
            }
        }
        out
    }

    // SAFETY: see the block below.
    #[allow(unsafe_code)]
    fn run_with<A: Accum>(&self, groups: &[(usize, usize, u64)]) -> Out {
        let mut out = Out::new(groups.iter().map(|g| g.1 - g.0).sum::<usize>() * 4);
        let mut acc = vec![A::default(); self.boxsize];
        for &(g0, g1, _) in groups {
            if sagebrush_interrupt::requested() {
                break;
            }
            let key = self.pairs[g0].0;
            let (mut lo, mut hi) = (u32::MAX, 0u32);
            for &(_, x, y) in &self.pairs[g0..g1] {
                let (p, q) = (&self.ca[x as usize], &self.cb[y as usize]);
                lo = lo.min(p.lo + q.lo);
                hi = hi.max(p.hi + q.hi);
                let bi = &self.ib[q.start..q.end];
                let bc = &self.xb[q.start..q.end];
                for t in p.start..p.end {
                    let c = self.xa[t];
                    let row = &mut acc[self.ia[t] as usize..];
                    for (j, &x) in bi.iter().enumerate() {
                        // SAFETY: ia[t] + ib[j] < boxsize by the choice of the strides
                        unsafe {
                            row.get_unchecked_mut(x as usize).addmul(c, *bc.get_unchecked(j));
                        }
                    }
                }
            }
            for idx in (lo..=hi).rev() {
                let s = &mut acc[idx as usize];
                if s.nonzero() {
                    out.push(key | (self.tail)(idx as u64), s.widen());
                    *s = A::default();
                }
            }
        }
        out
    }
}

/// The number of threads for a product of `ops` term products.
fn threads_for(ops: u64) -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        let _ = ops;
        1
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        if ops < 20_000_000 {
            return 1;
        }
        let t = std::env::var("SAGEBRUSH_THREADS").ok().and_then(|v| v.parse().ok());
        t.unwrap_or_else(|| std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)).max(1)
    }
}

/// The number of threads for independent jobs (1 in WebAssembly).
pub(crate) fn threads() -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        1
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let t = std::env::var("SAGEBRUSH_THREADS").ok().and_then(|v| v.parse().ok());
        t.unwrap_or_else(|| std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1)).max(1)
    }
}

/// f on each item, on up to `threads` threads; the results in order.  With one
/// thread (or at most one item) every item runs here, on the calling thread.
pub(crate) fn run_parallel<T: Sync, R: Send>(threads: usize, items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    #[cfg(target_arch = "wasm32")]
    {
        let _ = threads;
        items.iter().map(f).collect()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        if threads <= 1 || items.len() <= 1 {
            return items.iter().map(f).collect();
        }
        use std::sync::atomic::{AtomicUsize, Ordering as AO};
        let next = AtomicUsize::new(0);
        let mut slots: Vec<Option<R>> = (0..items.len()).map(|_| None).collect();
        let results = std::sync::Mutex::new(&mut slots);
        sagebrush_par::thread_scope(|sc| {
            for _ in 0..threads.min(items.len()) {
                sc.spawn(|| loop {
                    let i = next.fetch_add(1, AO::Relaxed);
                    if i >= items.len() {
                        break;
                    }
                    let r = f(&items[i]);
                    results.lock().unwrap()[i] = Some(r);
                });
            }
        });
        slots.into_iter().map(|r| r.unwrap()).collect()
    }
}

/// The number of a term in the heaps of the product and of the exact
/// division: as wide as a length.
pub(crate) type Index = usize;

/// The product by a heap merge of the rows a[i]*b (a the shorter).
fn mul_heap(a: &ZPoly, b: &ZPoly, small: bool) -> ZPoly {
    #[derive(PartialEq, Eq, PartialOrd, Ord)]
    struct Item(u64, std::cmp::Reverse<Index>);
    let (la, lb) = (a.len(), b.len());
    let mut cur = vec![0 as Index; la];
    let mut heap: BinaryHeap<Item> = BinaryHeap::with_capacity(la);
    heap.push(Item(a.exps[0] + b.exps[0], std::cmp::Reverse(0)));
    let mut out = Out::new(la + lb);
    let words = match (&a.coeffs, &b.coeffs) {
        (Coeffs::Small(x), Coeffs::Small(y)) if small => Some((x, y)),
        _ => None,
    };
    let (ba, bb) = if words.is_none() { (a.coeffs.to_big(), b.coeffs.to_big()) } else { (vec![], vec![]) };
    let mut steps = 0u64;
    while let Some(top) = heap.peek() {
        let w = top.0;
        let mut acc = Acc::default();
        let mut bacc = BigInt::zero();
        while let Some(t) = heap.peek() {
            if t.0 != w {
                break;
            }
            let Item(_, std::cmp::Reverse(i)) = heap.pop().unwrap();
            let i = i as usize;
            let j = cur[i] as usize;
            match words {
                Some((x, y)) => acc.add(x[i] as i128 * y[j] as i128),
                None => bacc += &ba[i] * &bb[j],
            }
            cur[i] += 1;
            if j + 1 < lb {
                heap.push(Item(a.exps[i] + b.exps[j + 1], std::cmp::Reverse(i as Index)));
            }
            if j == 0 && i + 1 < la {
                heap.push(Item(a.exps[i + 1] + b.exps[0], std::cmp::Reverse((i + 1) as Index)));
            }
            steps += 1;
            if steps & 0xffff == 0 {
                sagebrush_interrupt::check();
            }
        }
        if words.is_some() {
            if !acc.is_zero() {
                out.push(w, acc);
            }
        } else if !bacc.is_zero() {
            out.push_big(w, bacc);
        }
    }
    out.finish(a.n, a.bits)
}

// ------------------------------------------------------------- over Q

/// A polynomial over Q: num / den with den > 0 and gcd(content, den) = 1;
/// or, with p > 0, over GF(p): coefficients in [0, p) and den = 1.
#[derive(Clone, Debug)]
pub struct QPoly {
    pub num: ZPoly,
    pub den: BigInt,
    pub p: u64,
}

impl ZPoly {
    /// The coefficients reduced to [0, p), zeros dropped.
    pub fn reduce_mod(&self, p: u64) -> ZPoly {
        let mut exps = Vec::with_capacity(self.len());
        let mut cs = Vec::with_capacity(self.len());
        match &self.coeffs {
            Coeffs::Small(v) => {
                for (w, &c) in self.exps.iter().zip(v) {
                    let r = c.rem_euclid(p as i64);
                    if r != 0 {
                        exps.push(*w);
                        cs.push(r);
                    }
                }
            }
            Coeffs::Big(v) => {
                let bp = BigInt::from(p);
                for (w, c) in self.exps.iter().zip(v) {
                    let r = c.mod_floor(&bp).to_i64().unwrap();
                    if r != 0 {
                        exps.push(*w);
                        cs.push(r);
                    }
                }
            }
        }
        ZPoly { n: self.n, bits: self.bits, exps, coeffs: Coeffs::Small(cs) }
    }

    /// Over GF(p): the last variable reduced modulo the monic m (its
    /// coefficients, constant first): GF(p^k) as GF(p)[a]/(m).
    pub fn reduce_last(&self, m: &[u64], p: u64) -> ZPoly {
        let k = m.len() - 1;
        let n = self.n;
        let Coeffs::Small(cv) = &self.coeffs else { return self.reduce_mod(p).reduce_last(m, p) };
        let lastmask = self.mask();
        let mut exps = Vec::with_capacity(self.len());
        let mut cs: Vec<i64> = Vec::with_capacity(self.len());
        let mut i = 0;
        let mut c: Vec<u64> = vec![];
        while i < self.len() {
            let lead = self.exps[i] & !lastmask;
            let top = (self.exps[i] & lastmask) as usize;
            if top < k {
                // already reduced: copy the group
                while i < self.len() && self.exps[i] & !lastmask == lead {
                    exps.push(self.exps[i]);
                    cs.push(cv[i]);
                    i += 1;
                }
                continue;
            }
            c.clear();
            c.resize(top + 1, 0);
            while i < self.len() && self.exps[i] & !lastmask == lead {
                c[(self.exps[i] & lastmask) as usize] = cv[i].rem_euclid(p as i64) as u64;
                i += 1;
            }
            for j in (k..=top).rev() {
                let t = c[j];
                if t == 0 {
                    continue;
                }
                c[j] = 0;
                let nt = p - t;
                for (l, &ml) in m[..k].iter().enumerate() {
                    let x = &mut c[j - k + l];
                    *x = ((*x as u128 + nt as u128 * ml as u128) % p as u128) as u64;
                }
            }
            for j in (0..k.min(c.len())).rev() {
                if c[j] != 0 {
                    exps.push(lead | j as u64);
                    cs.push(c[j] as i64);
                }
            }
        }
        let _ = n;
        ZPoly { n: self.n, bits: self.bits, exps, coeffs: Coeffs::Small(cs) }
    }
}

impl ZPoly {
    /// Over Z: the last variable reduced modulo the monic integer m
    /// (constant first): K[x...] as Q[x..., a]/(m(a)) for a number field.
    pub fn reduce_last_z(&self, m: &[BigInt]) -> ZPoly {
        let k = m.len() - 1;
        let lastmask = self.mask();
        let cv = self.coeffs.to_big();
        let mut exps = Vec::with_capacity(self.len());
        let mut cs: Vec<BigInt> = Vec::with_capacity(self.len());
        let mut i = 0;
        let mut c: Vec<BigInt> = vec![];
        while i < self.len() {
            let lead = self.exps[i] & !lastmask;
            let top = (self.exps[i] & lastmask) as usize;
            if top < k {
                while i < self.len() && self.exps[i] & !lastmask == lead {
                    exps.push(self.exps[i]);
                    cs.push(cv[i].clone());
                    i += 1;
                }
                continue;
            }
            c.clear();
            c.resize(top + 1, BigInt::zero());
            while i < self.len() && self.exps[i] & !lastmask == lead {
                c[(self.exps[i] & lastmask) as usize] = cv[i].clone();
                i += 1;
            }
            for j in (k..=top).rev() {
                if c[j].is_zero() {
                    continue;
                }
                let t = std::mem::take(&mut c[j]);
                for (l, ml) in m[..k].iter().enumerate() {
                    if !ml.is_zero() {
                        c[j - k + l] -= &t * ml;
                    }
                }
            }
            for j in (0..k.min(c.len())).rev() {
                if !c[j].is_zero() {
                    exps.push(lead | j as u64);
                    cs.push(std::mem::take(&mut c[j]));
                }
            }
        }
        ZPoly { n: self.n, bits: self.bits, exps, coeffs: Coeffs::shrink(cs) }
    }
}

impl QPoly {
    pub fn from_z(num: ZPoly) -> QPoly {
        QPoly { num, den: BigInt::one(), p: 0 }
    }

    fn modp(num: ZPoly, p: u64) -> QPoly {
        QPoly { num: num.reduce_mod(p), den: BigInt::one(), p }
    }

    pub fn normalized(self) -> QPoly {
        self.normalize()
    }

    fn normalize(mut self) -> QPoly {
        if self.p > 0 {
            return QPoly::modp(self.num, self.p);
        }
        if self.den.is_negative() {
            self.num = self.num.neg();
            self.den = -self.den;
        }
        if self.num.is_zero() {
            self.den = BigInt::one();
            return self;
        }
        if !self.den.is_one() {
            let g = self.num.content().gcd(&self.den);
            if !g.is_one() {
                self.num = self.num.divexact_scalar(&g);
                self.den = &self.den / &g;
            }
        }
        self
    }

    pub fn add_signed(&self, o: &QPoly, sub: bool) -> QPoly {
        if self.p > 0 {
            return QPoly::modp(self.num.add_signed(&o.num, sub), self.p);
        }
        if self.den == o.den {
            return QPoly { num: self.num.add_signed(&o.num, sub), den: self.den.clone(), p: 0 }.normalize();
        }
        let num = self.num.scale(&o.den).add_signed(&o.num.scale(&self.den), sub);
        QPoly { num, den: &self.den * &o.den, p: 0 }.normalize()
    }

    pub fn mul(&self, o: &QPoly) -> Result<QPoly, String> {
        if self.p > 0 {
            return Ok(QPoly::modp(mul(&self.num, &o.num)?, self.p));
        }
        Ok(QPoly { num: mul(&self.num, &o.num)?, den: &self.den * &o.den, p: 0 }.normalize())
    }

    /// The product, then the last variable reduced modulo m (over GF(p)).
    pub fn mul_reduce(&self, o: &QPoly, m: &[u64]) -> Result<QPoly, String> {
        let r = mul(&self.num, &o.num)?.reduce_mod(self.p).reduce_last(m, self.p);
        Ok(QPoly { num: r, den: BigInt::one(), p: self.p })
    }

    /// The product, then the last variable reduced modulo the monic
    /// integer m (over Q: a number field).
    pub fn mul_reduce_z(&self, o: &QPoly, m: &[BigInt]) -> Result<QPoly, String> {
        let r = mul(&self.num, &o.num)?.reduce_last_z(m);
        Ok(QPoly { num: r, den: &self.den * &o.den, p: 0 }.normalize())
    }

    pub fn pow_reduce_z(&self, e: u64, m: &[BigInt]) -> Result<QPoly, String> {
        let mut r = QPoly { num: ZPoly { n: self.num.n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) }, den: BigInt::one(), p: 0 };
        let (mut b, mut k) = (self.clone(), e);
        while k > 0 {
            if k & 1 == 1 {
                r = r.mul_reduce_z(&b, m)?;
            }
            k >>= 1;
            if k > 0 {
                b = b.mul_reduce_z(&b, m)?;
            }
        }
        Ok(r)
    }

    pub fn pow(&self, e: u64) -> Result<QPoly, String> {
        if self.p > 0 {
            // squarings reduced as they go
            let mut r = QPoly { num: ZPoly { n: self.num.n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) }, den: BigInt::one(), p: self.p };
            let (mut b, mut k) = (self.clone(), e);
            while k > 0 {
                if k & 1 == 1 {
                    r = r.mul(&b)?;
                }
                k >>= 1;
                if k > 0 {
                    b = b.mul(&b)?;
                }
            }
            return Ok(r);
        }
        let ee = u32::try_from(e).map_err(|_| "exponent too large".to_string())?;
        Ok(QPoly { den: sagebrush_bigint::checked_pow(&self.den, ee)?, num: self.num.pow(e)?, p: 0 })
    }

    /// The power over GF(p)[a]/(m) (the last variable a).
    pub fn pow_reduce(&self, e: u64, m: &[u64]) -> Result<QPoly, String> {
        let mut r = QPoly { num: ZPoly { n: self.num.n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) }, den: BigInt::one(), p: self.p };
        let (mut b, mut k) = (self.clone(), e);
        while k > 0 {
            if k & 1 == 1 {
                r = r.mul_reduce(&b, m)?;
            }
            k >>= 1;
            if k > 0 {
                b = b.mul_reduce(&b, m)?;
            }
        }
        Ok(r)
    }

    pub fn equals(&self, o: &QPoly) -> bool {
        self.p == o.p && self.den == o.den && self.num.equals(&o.num)
    }

    // ---- the bytes the front end keeps (little endian):
    //   "MP1" kind(u8: 0 word coefficients, 1 big) n(u32) bits(u32) len(u64)
    //   den(big) exps(len u64) coefficients(len i64 | len big)
    //   big: u32 (number of u64 words << 1 | sign), then the words
    pub fn to_bytes(&self) -> Vec<u8> {
        let p = &self.num;
        let mut v = Vec::with_capacity(32 + 16 * p.len());
        v.extend_from_slice(b"MP1");
        v.push(matches!(p.coeffs, Coeffs::Big(_)) as u8 | if self.p > 0 { 2 } else { 0 });
        v.extend_from_slice(&(p.n as u32).to_le_bytes());
        v.extend_from_slice(&p.bits.to_le_bytes());
        v.extend_from_slice(&(p.len() as u64).to_le_bytes());
        put_big(&mut v, &self.den);
        if self.p > 0 {
            v.extend_from_slice(&self.p.to_le_bytes());
        }
        for w in &p.exps {
            v.extend_from_slice(&w.to_le_bytes());
        }
        match &p.coeffs {
            Coeffs::Small(c) => {
                for x in c {
                    v.extend_from_slice(&x.to_le_bytes());
                }
            }
            Coeffs::Big(c) => {
                for x in c {
                    put_big(&mut v, x);
                }
            }
        }
        v
    }

    /// The polynomial of [`to_bytes`](QPoly::to_bytes)' bytes, from any
    /// bytes: every count is checked against the bytes present before
    /// anything is allocated for it (so what is allocated is bounded by
    /// the bytes given), and the record must be one the representation
    /// allows (refused otherwise): flags, packing (1 <= bits, n bits <=
    /// 64), exponents within it, terms decreasing (no repeats), no zero
    /// coefficient, a positive denominator, a modulus in [2, 2^63) with
    /// denominator 1, nothing after the record.  Word coefficients sent as
    /// big integers, and over Q a content shared with the denominator or
    /// coefficients over GF(p) out of [0, p), are made canonical.
    pub fn from_bytes(b: &[u8]) -> Result<QPoly, String> {
        let mut r = Reader { b, i: 0 };
        if r.take(3)? != b"MP1" {
            return Err("not a Sagebrush polynomial".into());
        }
        let flags = r.take(1)?[0];
        if flags & !3 != 0 {
            return Err("a polynomial record with unknown flags".into());
        }
        let n = usize::try_from(r.u32()?).map_err(|_| "too many variables")?;
        let bits = r.u32()?;
        if bits == 0 || bits > 64 || n as u64 * bits as u64 > 64 {
            return Err("a polynomial record with an impossible packing".into());
        }
        let len = r.u64()?;
        let den = r.big()?;
        if !den.is_positive() {
            return Err("a polynomial record with a denominator not positive".into());
        }
        let pm = if flags & 2 != 0 { r.u64()? } else { 0 };
        if flags & 2 != 0 && (pm < 2 || pm >= 1 << 63 || !den.is_one()) {
            return Err("a polynomial record with an impossible modulus".into());
        }
        let big = flags & 1 != 0;
        // (the terms' bytes present: 8 an exponent, then 8 a word
        // coefficient or at least 4 a big one)
        let per = if big { 12 } else { 16 };
        let len = usize::try_from(len).ok().filter(|&l| l.checked_mul(per).is_some_and(|need| need <= r.left())).ok_or("truncated polynomial")?;
        let mut exps = Vec::with_capacity(len);
        let used = if n == 0 { 0 } else { n as u32 * bits };
        for t in 0..len {
            let w = r.u64()?;
            if used < 64 && w >> used != 0 {
                return Err("a polynomial record with an exponent outside its packing".into());
            }
            if t > 0 && w >= exps[t - 1] {
                return Err("a polynomial record with terms not decreasing".into());
            }
            exps.push(w);
        }
        let coeffs = if big {
            let mut c = Vec::with_capacity(len);
            for _ in 0..len {
                let x = r.big()?;
                if x.is_zero() {
                    return Err("a polynomial record with a zero coefficient".into());
                }
                c.push(x);
            }
            Coeffs::shrink(c)
        } else {
            let mut c = Vec::with_capacity(len);
            for _ in 0..len {
                let x = r.u64()? as i64;
                if x == 0 {
                    return Err("a polynomial record with a zero coefficient".into());
                }
                c.push(x);
            }
            Coeffs::Small(c)
        };
        if r.left() != 0 {
            return Err("bytes after a polynomial record".into());
        }
        Ok(QPoly { num: ZPoly { n, bits, exps, coeffs }, den, p: pm }.normalize())
    }

    /// The terms as text: "e0,e1,...:c;..." with c an integer or p/q
    /// (decreasing lex order).
    pub fn to_text(&self) -> String {
        let p = &self.num;
        let mut s = String::with_capacity(24 * p.len());
        for (t, &w) in p.exps.iter().enumerate() {
            if t > 0 {
                s.push(';');
            }
            for i in 0..p.n {
                if i > 0 {
                    s.push(',');
                }
                s.push_str(&p.exp(w, i).to_string());
            }
            s.push(':');
            let c = p.coeffs.big(t);
            if self.den.is_one() {
                s.push_str(&c.to_string());
            } else {
                let g = c.gcd(&self.den);
                s.push_str(&(&c / &g).to_string());
                let d = &self.den / &g;
                if !d.is_one() {
                    s.push('/');
                    s.push_str(&d.to_string());
                }
            }
        }
        s
    }

    pub fn from_text(n: usize, s: &str) -> Result<QPoly, String> {
        let mut terms: Vec<(Vec<u64>, BigInt, BigInt)> = vec![];
        for t in s.split(';') {
            if t.is_empty() {
                continue;
            }
            let (e, c) = t.split_once(':').ok_or("bad term")?;
            let exps: Vec<u64> = if e.is_empty() {
                vec![]
            } else {
                e.split(',').map(|x| x.parse::<u64>().map_err(|_| "bad exponent".to_string())).collect::<Result<_, _>>()?
            };
            if exps.len() != n {
                return Err("wrong number of exponents".into());
            }
            let (p, q) = c.split_once('/').unwrap_or((c, "1"));
            let p: BigInt = p.parse().map_err(|_| "bad coefficient".to_string())?;
            let q: BigInt = q.parse().map_err(|_| "bad coefficient".to_string())?;
            if q.is_zero() {
                return Err("zero denominator".into());
            }
            terms.push((exps, p, q));
        }
        let mut den = BigInt::one();
        for (_, _, q) in &terms {
            den = den.lcm(q);
        }
        let zt = terms.into_iter().map(|(e, p, q)| (e, p * (&den / &q))).collect();
        Ok(QPoly { num: ZPoly::from_terms(n, zt)?, den, p: 0 }.normalize())
    }
}

/// (its header holds up to 2^31 - 1 words, 16 GiB: a record with a larger number is far past what [`framed`] gives back)
fn put_big(v: &mut Vec<u8>, x: &BigInt) {
    let (sign, words) = x.to_u64_digits();
    let neg = sign == sagebrush_bigint::Sign::Minus;
    v.extend_from_slice(&(((words.len() as u32) << 1) | neg as u32).to_le_bytes());
    for w in words {
        v.extend_from_slice(&w.to_le_bytes());
    }
}

struct Reader<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, k: usize) -> Result<&'a [u8], String> {
        let end = self.i.checked_add(k).filter(|&e| e <= self.b.len()).ok_or("truncated polynomial")?;
        let s = &self.b[self.i..end];
        self.i = end;
        Ok(s)
    }

    /// The bytes not yet read.
    fn left(&self) -> usize {
        self.b.len() - self.i
    }

    fn u32(&mut self) -> Result<u32, String> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }

    fn u64(&mut self) -> Result<u64, String> {
        Ok(u64::from_le_bytes(self.take(8)?.try_into().unwrap()))
    }

    fn big(&mut self) -> Result<BigInt, String> {
        let h = self.u32()?;
        let (k, neg) = ((h >> 1) as usize, h & 1 == 1);
        // (the words present before they are allocated)
        if k.checked_mul(8).is_none_or(|need| need > self.left()) {
            return Err("truncated polynomial".into());
        }
        let mut words = Vec::with_capacity(k);
        for _ in 0..k {
            words.push(self.u64()?);
        }
        let m = sagebrush_bigint::BigUint::from_slice_u64(&words).to_bigint();
        Ok(if neg { -m } else { m })
    }
}

// ------------------------------------------------------------- the calls

/// One call from the front end: an operation on polynomials given as bytes
/// (and text arguments); the results as bytes.
///   new n text -> p        text p -> text        add/sub/mul p q -> p
///   neg p -> p             pow p e -> p          eq p q -> "1"/"0"
///   scale p c -> p (c an integer or p/q)         len p -> number of terms
pub fn call(op: &str, args: &[&[u8]]) -> Result<Vec<Vec<u8>>, String> {
    let arg = |i: usize| -> Result<&[u8], String> { args.get(i).copied().ok_or_else(|| format!("{}: missing argument", op)) };
    let text = |i: usize| -> Result<&str, String> { std::str::from_utf8(arg(i)?).map_err(|_| "bad text".to_string()) };
    // (the polynomials of one call: one ring, the same variables and modulus)
    let ring: std::cell::Cell<Option<(usize, u64)>> = std::cell::Cell::new(None);
    let poly = |i: usize| -> Result<QPoly, String> {
        let q = QPoly::from_bytes(arg(i)?)?;
        match ring.get() {
            None => ring.set(Some((q.num.n, q.p))),
            Some(r) if r != (q.num.n, q.p) => return Err(format!("{}: polynomials of different rings", op)),
            Some(_) => {}
        }
        Ok(q)
    };
    let one = |p: QPoly| -> Result<Vec<Vec<u8>>, String> { Ok(vec![p.to_bytes()]) };
    match op {
        "new" => {
            let n: usize = text(0)?.parse().map_err(|_| "bad n")?;
            one(QPoly::from_text(n, text(1)?)?)
        }
        "text" => Ok(vec![poly(0)?.to_text().into_bytes()]),
        "newp" => {
            // over GF(p): n p text (integer coefficients)
            let n: usize = text(0)?.parse().map_err(|_| "bad n")?;
            let pm: u64 = text(1)?.parse().map_err(|_| "bad modulus")?;
            if pm < 2 || pm >= 1 << 62 {
                return Err("the modulus must be in [2, 2^62)".into());
            }
            let q = QPoly::from_text(n, text(2)?)?;
            if !q.den.is_one() {
                return Err("coefficients over GF(p) must be integers".into());
            }
            one(QPoly::modp(q.num, pm))
        }
        "mulred" | "powred" => {
            // over GF(p)[a]/(m), a the last variable: m = "m0,m1,...,1"
            let a = poly(0)?;
            if a.p == 0 {
                // over Q: m monic with integer coefficients
                let m: Vec<BigInt> = text(2)?.split(',').map(|x| x.parse::<BigInt>().map_err(|_| "bad modulus".to_string())).collect::<Result<_, _>>()?;
                if m.len() < 2 || !m.last().unwrap().is_one() {
                    return Err("the defining polynomial must be monic".into());
                }
                return if op == "mulred" {
                    one(a.mul_reduce_z(&poly(1)?, &m)?)
                } else {
                    let e: u64 = text(1)?.parse().map_err(|_| "bad exponent")?;
                    one(a.pow_reduce_z(e, &m)?)
                };
            }
            let m: Vec<u64> = text(2)?.split(',').map(|x| x.parse::<u64>().map_err(|_| "bad modulus".to_string())).collect::<Result<_, _>>()?;
            if m.len() < 2 || *m.last().unwrap() != 1 {
                return Err("the defining polynomial must be monic".into());
            }
            if op == "mulred" {
                let b = poly(1)?;
                one(a.mul_reduce(&b, &m)?)
            } else {
                let e: u64 = text(1)?.parse().map_err(|_| "bad exponent")?;
                one(a.pow_reduce(e, &m)?)
            }
        }
        "add" => one(poly(0)?.add_signed(&poly(1)?, false)),
        "sub" => one(poly(0)?.add_signed(&poly(1)?, true)),
        "mul" => one(poly(0)?.mul(&poly(1)?)?),
        "neg" => {
            let p = poly(0)?;
            if p.p > 0 {
                return one(QPoly::modp(p.num.neg(), p.p));
            }
            one(QPoly { num: p.num.neg(), den: p.den, p: 0 })
        }
        "pow" => {
            let e: u64 = text(1)?.parse().map_err(|_| "bad exponent")?;
            one(poly(0)?.pow(e)?)
        }
        "eq" => Ok(vec![if poly(0)?.equals(&poly(1)?) { b"1".to_vec() } else { b"0".to_vec() }]),
        "len" => Ok(vec![poly(0)?.num.len().to_string().into_bytes()]),
        "scale" => {
            let p = poly(0)?;
            let s = text(1)?;
            let (a, b) = s.split_once('/').unwrap_or((s, "1"));
            let a: BigInt = a.parse().map_err(|_| "bad scalar")?;
            let b: BigInt = b.parse().map_err(|_| "bad scalar")?;
            if b.is_zero() {
                return Err("division by zero".into());
            }
            if p.p > 0 {
                let bp = BigInt::from(p.p);
                let binv = b.mod_floor(&bp).modinv(&bp).ok_or("division by zero")?;
                return one(QPoly::modp(p.num.scale(&(a * binv).mod_floor(&bp)), p.p));
            }
            one(QPoly { num: p.num.scale(&a), den: p.den * b, p: 0 }.normalize())
        }
        "divrem" => {
            // order a g1 g2 ... -> q1 q2 ... r
            let o = order::Order::parse(text(0)?).ok_or("unsupported term order")?;
            let a = poly(1)?;
            let gs: Vec<QPoly> = (2..args.len()).map(poly).collect::<Result<_, _>>()?;
            if gs.iter().any(|g| g.num.is_zero()) {
                return Err("division by zero".into());
            }
            let (qs, r) = divrem_q(&a, &gs, o)?;
            let mut out: Vec<Vec<u8>> = qs.iter().map(|q| q.to_bytes()).collect();
            out.push(r.to_bytes());
            Ok(out)
        }
        "gcd" => {
            let (a, b) = (poly(0)?, poly(1)?);
            if a.p > 0 {
                let (g, _) = prime_gcd(&a, &b)?;
                let order = if args.len() > 2 { text(2)? } else { "lex" };
                one(prime_monic(g, order))
            } else {
                one(QPoly::from_z(gcd::gcd_z(&a.num, &b.num)?))
            }
        }
        "lcmp" => {
            let (a, b) = (poly(0)?, poly(1)?);
            if a.p == 0 {
                return Err("lcmp requires a prime field".into());
            }
            if a.num.is_zero() || b.num.is_zero() {
                return one(QPoly::modp(ZPoly::zero(a.num.n), a.p));
            }
            let (g, c) = prime_gcd(&a, &b)?;
            let c = match c {
                Some(c) => c,
                None if g.num.len() == 1 && g.num.exps[0] == 0 => b,
                None => exact_prime_cofactor(&b, &g)?.ok_or("polynomial gcd does not divide the input")?,
            };
            one(prime_monic(a.mul(&c)?, text(2)?))
        }
        "divexact" => match divexact_q(&poly(0)?, &poly(1)?)? {
            Some(q) => one(q),
            None => Ok(vec![]),
        },
        "is_squarefree" => {
            let f = poly(0)?;
            let result = if f.num.is_zero() {
                b"z"
            } else if f.p == 0 && f.num.exps[0] == 0 {
                b"c"
            } else if squarefree::is_squarefree(&f)? {
                b"1"
            } else {
                b"0"
            };
            Ok(vec![result.to_vec()])
        }
        "squarefree" => squarefree::decomposition(poly(0)?),
        "groebner" => {
            // order, f1, f2, ... -> the reduced Groebner basis (F4), by
            // decreasing leading monomial
            // ("order/noproof": over Q, without the final check, as with
            // Sage's proof.polynomial(False))
            let spec = text(0)?;
            let (name, proof) = match spec.strip_suffix("/noproof") {
                Some(s) => (s, false),
                None => (spec, true),
            };
            let o = order::Order::parse(name).ok_or("unsupported term order")?;
            let fs: Vec<QPoly> = (1..args.len()).map(poly).collect::<Result<_, _>>()?;
            let p = fs.first().map(|f| f.p).unwrap_or(0);
            // lex orders, zero-dimensional ideals: FGLM from degrevlex; the
            // elements whose exponents do not pack in a word as text
            if matches!(o, order::Order::Lex | order::Order::InvLex) && std::env::var("SB_FGLM").as_deref() != Ok("0") && fs.iter().any(|f| !f.num.is_zero()) {
                let nz: Vec<QPoly> = fs.iter().filter(|f| !f.num.is_zero()).cloned().collect();
                if let Some(b) = fglm::groebner_fglm(&nz, o, p, proof)? {
                    return Ok(b.iter().map(|f| fglm_out(f, nz[0].num.n, p)).collect());
                }
            }
            let g = if p > 0 { f4::groebner_p(&fs, o, p)? } else { f4::groebner_q_opt(&fs, o, proof)? };
            Ok(g.iter().map(|f| f.to_bytes()).collect())
        }
        "factor" => {
            // a -> unit, f1, e1, f2, e2, ... (over Q: the f_i primitive in Z)
            let a = poly(0)?;
            if a.p > 0 {
                let (u, fs) = factor_p::factor_p(&a.num, a.p)?;
                let n = a.num.n;
                let unit = QPoly { num: ZPoly::from_terms(n, vec![(vec![0; n], BigInt::from(u))])?, den: BigInt::one(), p: a.p };
                let mut out = vec![unit.to_bytes()];
                for (f, e) in fs {
                    out.push(QPoly { num: f, den: BigInt::one(), p: a.p }.to_bytes());
                    out.push(e.to_string().into_bytes());
                }
                return Ok(out);
            }
            let (c, fs) = factor::factor_z(&a.num)?;
            let n = a.num.n;
            let unit = QPoly { num: ZPoly::from_terms(n, vec![(vec![0; n], c)])?, den: a.den.clone(), p: 0 }.normalized();
            let mut out = vec![unit.to_bytes()];
            for (f, e) in fs {
                out.push(QPoly::from_z(f).to_bytes());
                out.push(e.to_string().into_bytes());
            }
            Ok(out)
        }
        _ => Err(format!("unknown polynomial operation {}", op)),
    }
}

fn prime_gcd(a: &QPoly, b: &QPoly) -> Result<(QPoly, Option<QPoly>), String> {
    let p = a.p;
    if !gcd::is_prime_u64(p) {
        return Err("polynomial gcd requires a prime modulus".into());
    }
    let num = if a.num.is_zero() {
        b.num.clone()
    } else if b.num.is_zero() {
        a.num.clone()
    } else if [&a.num, &b.num].iter().any(|f| f.len() == 1 && f.exps[0] == 0) {
        ZPoly { n: a.num.n, bits: 1, exps: vec![0], coeffs: Coeffs::Small(vec![1]) }
    } else {
        match gcd::gcd_p(&a.num, &b.num, p) {
            Ok(g) => g,
            Err(e) if e == "gcd over small prime fields: not in the engine"
                || e == "gcd: no lucky evaluation points"
                || e == "exponents too large to pack" => {
                if let Some((g, c)) = gfp::hensel_gcd(a, b)? {
                    return Ok((g, Some(c)));
                }
                rdense::gcd_p(&a.num, &b.num, p)?
            }
            Err(e) => return Err(e),
        }
    };
    Ok((QPoly { num, den: BigInt::one(), p }, None))
}

fn prime_monic(mut f: QPoly, order: &str) -> QPoly {
    let Some(order) = order::Order::parse(order) else { return f };
    if let Coeffs::Small(cs) = &mut f.num.coeffs {
        let pk = order::Packing { n: f.num.n, bits: f.num.bits };
        let lead = if order == order::Order::Lex {
            cs.first()
        } else {
            f.num.exps.iter().zip(cs.iter()).max_by_key(|&(&w, _)| pk.key(order, w)).map(|(_, c)| c)
        };
        if let Some(&c) = lead.filter(|&&c| c != 1) {
            let md = sagebrush_bigint::nmod::Modulus::new(f.p);
            let inv = md.inv(c as u64).expect("nonzero coefficient over a prime field");
            for c in cs {
                *c = md.mul(*c as u64, inv) as i64;
            }
        }
    }
    f
}

/// In an exact division, the product of any quotient term with the divisor
/// fits in the dividend's individual degrees. Only one guard bit is needed.
fn exact_prime_cofactor(f: &QPoly, g: &QPoly) -> Result<Option<QPoly>, String> {
    use sparse::*;
    let n = f.num.n;
    let bits = bits_for(max_exp(&[f, g])) + 1;
    if (n as u64) * (bits as u64) > 64 {
        return Err("exponents too large to pack".into());
    }
    let pk = order::Packing { n, bits };
    let to_lex = |f: &QPoly| {
        let t = gcd::reduce(&f.num.repack(bits), f.p).into_iter()
            .map(|(w, c)| Term { key: w as u128, w, c }).collect();
        Poly { pk, o: order::Order::Lex, t }
    };
    let (a, b) = (to_lex(f), to_lex(g));
    let Ok((q, r)) = a.divrem(&Fp { p: f.p }, &[&b], true, false) else {
        return Ok(None);
    };
    Ok(r.is_zero().then(|| from_p(&q[0], n, f.p)))
}

/// The largest exponent in the given polynomials.
fn max_exp(ps: &[&QPoly]) -> u64 {
    ps.iter().map(|p| p.num.degrees().into_iter().max().unwrap_or(0)).max().unwrap_or(0)
}

/// Division with remainder in the order o, over Q or GF(p), with packings
/// widened until no exponent overflows.
pub fn divrem_q(a: &QPoly, gs: &[QPoly], o: order::Order) -> Result<(Vec<QPoly>, QPoly), String> {
    use sparse::*;
    let n = a.num.n;
    let all: Vec<&QPoly> = std::iter::once(a).chain(gs.iter()).collect();
    let mut bits = (bits_for(max_exp(&all)) + 2).max(8);
    loop {
        if (n as u64) * (bits as u64) > 64 {
            return Err("exponents too large to pack".into());
        }
        let res = if a.p > 0 {
            let f = to_p(a, o).repack(bits);
            let g: Vec<Poly<Fp>> = gs.iter().map(|g| to_p(g, o).repack(bits)).collect();
            let gr: Vec<&Poly<Fp>> = g.iter().collect();
            f.divrem(&Fp { p: a.p }, &gr, true, true).map(|(q, r)| (q.iter().map(|x| from_p(x, n, a.p)).collect(), from_p(&r, n, a.p)))
        } else {
            let f = to_q(a, o).repack(bits);
            let g: Vec<Poly<QQ>> = gs.iter().map(|g| to_q(g, o).repack(bits)).collect();
            let gr: Vec<&Poly<QQ>> = g.iter().collect();
            f.divrem(&QQ, &gr, true, true).map(|(q, r)| (q.iter().map(|x| from_q(x, n)).collect(), from_q(&r, n)))
        };
        match res {
            Ok(v) => return Ok(v),
            Err(_) => bits *= 2,
        }
    }
}

/// a / b if b divides a (over Q: by Gauss's lemma on the primitive parts;
/// over GF(p): the remainder of the lex division is zero).
pub fn divexact_q(a: &QPoly, b: &QPoly) -> Result<Option<QPoly>, String> {
    if b.num.is_zero() {
        return Err("division by zero".into());
    }
    if a.p > 0 {
        let (q, r) = divrem_q(a, std::slice::from_ref(b), order::Order::Lex)?;
        return Ok(if r.num.is_zero() { Some(q.into_iter().next().unwrap()) } else { None });
    }
    let (ca, cb) = (a.num.content(), b.num.content());
    if a.num.is_zero() {
        return Ok(Some(a.clone()));
    }
    let (pa, pb) = (a.num.divexact_scalar(&ca), b.num.divexact_scalar(&cb));
    Ok(divide::divexact(&pa, &pb).map(|q| {
        // a/b = (ca/den_a) / (cb/den_b) * q
        QPoly { num: q.scale(&(&ca * &b.den)), den: &cb * &a.den, p: 0 }.normalized()
    }))
}

/// The framing of [`call`] over one byte buffer (the WebAssembly and Python
/// entry points): request = op (u32 length + bytes), the number of
/// arguments (u32), each (u32 length + bytes); reply = "ok" + the same
/// framing of the results, or "er" + the message.
pub fn call_framed(req: &[u8]) -> Vec<u8> {
    fn parse(req: &[u8]) -> Result<(String, Vec<&[u8]>), String> {
        let mut r = Reader { b: req, i: 0 };
        let k = r.u32()? as usize;
        let op = std::str::from_utf8(r.take(k)?).map_err(|_| "bad op")?.to_string();
        let m = r.u32()? as usize;
        // (each argument's length word present before the table is
        // allocated: at most a quarter of the request's bytes)
        if m.checked_mul(4).is_none_or(|need| need > r.left()) {
            return Err("truncated polynomial".into());
        }
        let mut args = Vec::with_capacity(m);
        for _ in 0..m {
            let l = r.u32()? as usize;
            args.push(r.take(l)?);
        }
        Ok((op, args))
    }
    let res = parse(req).and_then(|(op, args)| call(&op, &args));
    res.and_then(|parts| framed(parts, u32::MAX)).unwrap_or_else(|e| [b"er", e.as_bytes()].concat())
}

/// The reply "ok" with the results: refused in words where one of them is over `most` bytes (the frame has four bytes for
/// a length).  Every length is looked at before anything is copied, and each result freed once it is.
fn framed(parts: Vec<Vec<u8>>, most: u32) -> Result<Vec<u8>, String> {
    let count = length(parts.len(), most, "results")?;
    let lengths = parts.iter().map(|p| length(p.len(), most, "bytes")).collect::<Result<Vec<_>, _>>()?;
    let mut out = Vec::new();
    out.extend_from_slice(b"ok");
    out.extend_from_slice(&count);
    for (n, p) in lengths.iter().zip(parts) {
        out.extend_from_slice(n);
        out.extend_from_slice(&p);
    }
    Ok(out)
}

/// A length as the frame writes it.
fn length(n: usize, most: u32, of: &str) -> Result<[u8; 4], String> {
    match u32::try_from(n) {
        Ok(k) if k <= most => Ok(k.to_le_bytes()),
        _ => Err(format!("the answer is too large to be given back: {n} {of} in one piece, and at most {most} can be")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A framed request for op on polynomial (and text) arguments.
    fn frame(op: &str, args: &[&[u8]]) -> Vec<u8> {
        let mut v = (op.len() as u32).to_le_bytes().to_vec();
        v.extend_from_slice(op.as_bytes());
        v.extend_from_slice(&(args.len() as u32).to_le_bytes());
        for a in args {
            v.extend_from_slice(&(a.len() as u32).to_le_bytes());
            v.extend_from_slice(a);
        }
        v
    }

    #[test]
    fn run_parallel_with_one_thread_stays_on_the_calling_thread() {
        // (#3567: SAGEBRUSH_THREADS=1 must keep every job on the caller, where per-thread counts see it)
        let me = std::thread::current().id();
        let here = |_: &u32| std::thread::current().id() == me;
        assert_eq!(run_parallel(1, &[1, 2, 3], here), [true; 3]);
        assert_eq!(run_parallel(0, &[1, 2, 3], here), [true; 3]);
        assert_eq!(run_parallel(4, &[1], here), [true]);
        assert_eq!(run_parallel(4, &[] as &[u32], here), [] as [bool; 0]);
        // (more threads and items: still every result, in order)
        assert_eq!(run_parallel(3, &[1u32, 2, 3, 4, 5], |&x| x * 10), [10, 20, 30, 40, 50]);
    }

    /// The message of an "er" reply (panics on "ok").
    fn refusal(reply: &[u8]) -> String {
        assert_eq!(&reply[..2], b"er", "accepted: {:?}", reply);
        String::from_utf8_lossy(&reply[2..]).into_owned()
    }

    #[test]
    fn a_result_too_long_for_the_frame_is_refused_in_words() {
        // the length by itself: the largest there is, and (where a usize holds more) the next
        assert_eq!(length(0xfffffffe, u32::MAX, "bytes"), Ok([0xfe, 0xff, 0xff, 0xff]));
        assert_eq!(length(u32::MAX as usize, u32::MAX, "bytes"), Ok([0xff; 4]));
        #[cfg(target_pointer_width = "64")]
        for n in [1usize << 32, (1 << 32) + 4194344, 1 << 40] {
            let said = format!("the answer is too large to be given back: {n} bytes in one piece, and at most 4294967295 can be");
            assert_eq!(length(n, u32::MAX, "bytes"), Err(said));
        }
        // a real answer of two results (quotient and remainder), given back whole or not at all: with room for the longer
        // one, and with a byte less
        let p = |s| QPoly::from_text(2, s).unwrap().to_bytes();
        let (f, g) = (p("2,0:1;1,1:3;0,1:5;0,0:7"), p("1,0:1;0,0:2"));
        let parts = call("divrem", &[b"lex", &f, &g]).unwrap();
        assert_eq!(parts.len(), 2);
        let longest = parts.iter().map(Vec::len).max().unwrap() as u32;
        let whole = framed(parts.clone(), longest).unwrap();
        assert_eq!(whole, call_framed(&frame("divrem", &[b"lex", &f, &g])));
        assert_eq!(framed(parts, longest - 1).unwrap_err(),
            format!("the answer is too large to be given back: {longest} bytes in one piece, and at most {} can be", longest - 1));
    }

    #[test]
    fn prime_gcd_lcm_use_the_ring_order_and_cofactor() {
        // GF(7)[x,y], degrevlex. Same pair as the Sage 10.10 corpus.
        let p = |s| QPoly::modp(QPoly::from_text(2, s).unwrap().num, 7);
        let h = p("1,0:2;0,2:3;0,0:1");
        let u = p("1,0:1;0,0:1");
        let v = p("0,1:1;0,0:1");
        let f = h.mul(&u).unwrap().to_bytes();
        let g = h.mul(&v).unwrap().to_bytes();
        let result = |op| {
            let bytes = call(op, &[&f, &g, b"degrevlex"]).unwrap();
            QPoly::from_bytes(&bytes[0]).unwrap()
        };
        let monic = p("1,0:3;0,2:1;0,0:5");
        assert!(result("gcd").equals(&monic));
        assert!(result("lcmp").equals(&monic.mul(&u).unwrap().mul(&v).unwrap()));
    }

    /// A record's header: flags, n, bits, len, den (a big), then the rest.
    fn record(flags: u8, n: u32, bits: u32, len: u64, den: &[u8], rest: &[u8]) -> Vec<u8> {
        let mut v = b"MP1".to_vec();
        v.push(flags);
        v.extend_from_slice(&n.to_le_bytes());
        v.extend_from_slice(&bits.to_le_bytes());
        v.extend_from_slice(&len.to_le_bytes());
        v.extend_from_slice(den);
        v.extend_from_slice(rest);
        v
    }

    fn words(ws: &[u64]) -> Vec<u8> {
        ws.iter().flat_map(|w| w.to_le_bytes()).collect()
    }

    #[test]
    fn frames_declaring_more_than_they_hold_are_refused_before_allocating() {
        // counts far past the bytes present (the table, the terms, a big
        // integer's words): refused as truncated, nothing allocated for them
        // (each would ask for gigabytes to terabytes)
        let one = big_one();
        let mut huge_args = frame("len", &[]);
        let k = huge_args.len();
        huge_args[k - 4..].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(refusal(&call_framed(&huge_args)).contains("truncated"));
        for (flags, len) in [(0u8, u64::MAX), (1, u64::MAX), (0, 1 << 40), (1, (1 << 61) + 1)] {
            let r = record(flags, 2, 8, len, &one, &words(&[1, 1]));
            assert!(refusal(&call_framed(&frame("len", &[&r]))).contains("truncated"), "flags {} len {}", flags, len);
        }
        // a denominator declaring 2^31 - 1 words, holding none
        let r = record(0, 1, 8, 0, &u32::MAX.to_le_bytes(), &[]);
        assert!(refusal(&call_framed(&frame("len", &[&r]))).contains("truncated"));
        // an argument length past the request
        let mut f = frame("len", &[b"MP1"]);
        let at = f.len() - 7;
        f[at..at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(refusal(&call_framed(&f)).contains("truncated"));
    }

    fn big_one() -> Vec<u8> {
        let mut v = 2u32.to_le_bytes().to_vec();
        v.extend_from_slice(&1u64.to_le_bytes());
        v
    }

    #[test]
    fn records_the_representation_does_not_allow_are_refused() {
        let one = big_one();
        let zero_den = 0u32.to_le_bytes().to_vec();
        let mut minus_one = 3u32.to_le_bytes().to_vec();
        minus_one.extend_from_slice(&1u64.to_le_bytes());
        // x^2 y + 3 in 2 variables of 8 bits: words 0x0201, 0; coefficients 1, 3
        let terms = |ws: &[u64], cs: &[u64]| [words(ws), words(cs)].concat();
        let good = record(0, 2, 8, 2, &one, &terms(&[0x0201, 0], &[1, 3]));
        assert_eq!(&call_framed(&frame("text", &[&good]))[..2], b"ok");
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("unknown flags", record(4, 2, 8, 2, &one, &terms(&[0x0201, 0], &[1, 3]))),
            ("impossible packing", record(0, 2, 0, 0, &one, &[])),
            ("impossible packing", record(0, 2, 33, 0, &one, &[])),
            ("impossible packing", record(0, 9, 8, 0, &one, &[])),
            ("outside its packing", record(0, 2, 8, 1, &one, &terms(&[1 << 16], &[1]))),
            ("not decreasing", record(0, 2, 8, 2, &one, &terms(&[0, 0x0201], &[3, 1]))),
            ("not decreasing", record(0, 2, 8, 2, &one, &terms(&[0x0201, 0x0201], &[1, 3]))),
            ("zero coefficient", record(0, 2, 8, 2, &one, &terms(&[0x0201, 0], &[1, 0]))),
            ("zero coefficient", record(1, 2, 8, 1, &one, &[words(&[0x0201]), 0u32.to_le_bytes().to_vec()].concat())),
            ("denominator not positive", record(0, 2, 8, 0, &zero_den, &[])),
            ("denominator not positive", record(0, 2, 8, 0, &minus_one, &[])),
            ("impossible modulus", record(2, 2, 8, 0, &one, &words(&[1]))),
            ("impossible modulus", record(2, 2, 8, 0, &one, &words(&[1 << 63]))),
            ("impossible modulus", record(2, 2, 8, 0, &[2u32.to_le_bytes().to_vec(), words(&[3])].concat(), &words(&[7]))),
            ("bytes after", [good.clone(), vec![0]].concat()),
        ];
        for (want, r) in cases {
            let e = refusal(&call_framed(&frame("text", &[&r])));
            assert!(e.contains(want), "{}: {}", want, e);
        }
        // made canonical, not refused: a word coefficient sent big, over Q a
        // content shared with the denominator (2x/2 = x), over GF(7) 9 = 2
        let mut nine_big = 2u32.to_le_bytes().to_vec();
        nine_big.extend_from_slice(&2u64.to_le_bytes());
        let half = record(1, 1, 8, 1, &nine_big, &[words(&[1]), nine_big.clone()].concat());
        assert_eq!(QPoly::from_bytes(&half).unwrap().to_text(), "1:1");
        let r = record(2, 1, 8, 1, &one, &[words(&[7]), words(&[1]), words(&[9])].concat());
        assert_eq!(QPoly::from_bytes(&r).unwrap().to_text(), "1:2");
    }

    #[test]
    fn one_call_one_ring() {
        // the polynomials of a call share their variables and modulus
        let a = QPoly::from_text(2, "1,0:1").unwrap().to_bytes();
        let b = QPoly::from_text(3, "1,0,0:1").unwrap().to_bytes();
        let c = QPoly { num: QPoly::from_text(2, "1,0:1").unwrap().num, den: BigInt::one(), p: 7 }.to_bytes();
        for (x, y) in [(&a, &b), (&a, &c)] {
            for op in ["add", "sub", "mul", "eq"] {
                assert!(refusal(&call_framed(&frame(op, &[x, y]))).contains("different rings"), "{}", op);
            }
        }
        assert_eq!(&call_framed(&frame("add", &[&a, &a]))[..2], b"ok");
    }

    #[test]
    fn malformed_frames_never_panic() {
        // every truncation of a few valid requests, and 20000 random byte
        // mutations of them (flips, overwrites with 0, 0xff and counts):
        // each reply is "ok" or "er", never a panic
        let p = QPoly::from_text(3, "3,1,0:5;1,2,1:-7/3;0,0,4:123456789012345678901234567890;0,0,0:1").unwrap().to_bytes();
        let q = QPoly::from_text(3, "1,0,0:1;0,1,0:2").unwrap().to_bytes();
        let m = QPoly { num: QPoly::from_text(2, "2,1:3;0,1:5;0,0:1").unwrap().num.reduce_mod(101), den: BigInt::one(), p: 101 }.to_bytes();
        let reqs = [frame("mul", &[&p, &q]), frame("add", &[&p, &p]), frame("text", &[&m]), frame("divrem", &[&p, &q]), frame("pow", &[&q, b"3"])];
        let accepted = std::cell::Cell::new(0);
        let refused = std::cell::Cell::new(0);
        let run = |f: &[u8]| {
            let r = std::panic::catch_unwind(|| call_framed(f));
            let r = r.unwrap_or_else(|_| panic!("panicked on {:?}", f));
            assert!(r.starts_with(b"ok") || r.starts_with(b"er"));
            let c = if r.starts_with(b"ok") { &accepted } else { &refused };
            c.set(c.get() + 1);
        };
        for f in &reqs {
            for k in 0..f.len() {
                run(&f[..k]);
            }
        }
        let mut x = 0x2545F4914F6CDD1Du64;
        let mut next = |m: usize| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x % m as u64) as usize
        };
        for _ in 0..20000 {
            let mut f = reqs[next(reqs.len())].clone();
            for _ in 0..1 + next(3) {
                let at = next(f.len());
                match next(4) {
                    0 => f[at] ^= 1 << next(8),
                    1 => f[at] = 0,
                    2 => f[at] = 0xff,
                    _ => {
                        let v = [0u32, 1, 2, 0x7fff_ffff, u32::MAX][next(5)].to_le_bytes();
                        for (k, b) in v.iter().enumerate() {
                            if at + k < f.len() {
                                f[at + k] = *b;
                            }
                        }
                    }
                }
            }
            run(&f);
        }
        // (both kinds of reply reached: the mutations aren't all refused at
        // the first byte, nor all harmless)
        eprintln!("malformed frames: {} accepted, {} refused", accepted.get(), refused.get());
        assert!(accepted.get() > 1000 && refused.get() > 1000);
    }

    fn lin(n: usize) -> ZPoly {
        // 1 + x1 + ... + xn
        let mut t = vec![(vec![0u64; n], BigInt::one())];
        for i in 0..n {
            let mut e = vec![0u64; n];
            e[i] = 1;
            t.push((e, BigInt::one()));
        }
        ZPoly::from_terms(n, t).unwrap()
    }

    fn naive(a: &ZPoly, b: &ZPoly) -> ZPoly {
        let mut t = vec![];
        for i in 0..a.len() {
            for j in 0..b.len() {
                let e: Vec<u64> = a.unpack(a.exps[i]).iter().zip(b.unpack(b.exps[j])).map(|(x, y)| x + y).collect();
                t.push((e, a.coeffs.big(i) * b.coeffs.big(j)));
            }
        }
        ZPoly::from_terms(a.n, t).unwrap()
    }

    #[test]
    fn fateman_small() {
        let f = lin(4).pow(8).unwrap();
        assert_eq!(f.len(), 495);
        let one = ZPoly::from_terms(4, vec![(vec![0; 4], BigInt::one())]).unwrap();
        let g = f.add_signed(&one, false);
        let p = mul(&f, &g).unwrap();
        assert!(p.equals(&naive(&f, &g)));
        assert_eq!(p.len(), 4845);
    }

    #[test]
    fn products_with_a_long_factor() {
        // The heap product, with a factor of 256, of 257 and of 65537 terms.
        let p = |t: u64, d: u64| ZPoly::from_terms(1, (0..t).map(|i| (vec![i * d], BigInt::from(1))).collect()).unwrap().repack(32);
        for t in [256, 257, 65537] {
            // (1 + x^(2t)) (1 + x + ... + x^(t-1)), no two terms alike
            // both ways round: the long factor is counted by row and by place
            let want: Vec<u64> = (0..t).rev().map(|i| 2 * t + i).chain((0..t).rev()).collect();
            for q in [mul_heap(&p(2, 2 * t), &p(t, 1), true), mul_heap(&p(t, 1), &p(2, 2 * t), true)] {
                assert_eq!(q.exps, want);
                assert!((0..q.len()).all(|i| q.coeffs.big(i) == BigInt::from(1)));
            }
        }
    }

    #[test]
    fn the_power_of_one_term() {
        // on a 64-bit target only the memory bounds these: here some that fit (test/mpoly-power-wasm.test.ts has the refusals)
        let x = |c: BigInt, den: BigInt| QPoly { num: ZPoly::from_terms(2, vec![(vec![1, 0], c)]).unwrap(), den, p: 0 };
        let (one, two) = (BigInt::one(), |k: usize| BigInt::one() << k);
        for (c, den, e, cc, dd) in [
            (two(2), one.clone(), 1u64 << 20, two(1 << 21), one.clone()),
            (-two(2), one.clone(), (1 << 20) + 1, -two((1 << 21) + 2), one.clone()),
            (one.clone(), two(2), 1 << 20, one.clone(), two(1 << 21)),
            (two(1 << 20), one.clone(), 16, two(1 << 24), one.clone()),
            (one.clone(), one.clone(), 1 << 31, one.clone(), one.clone()),
        ] {
            let p = x(c, den).pow(e).unwrap();
            assert!(p.num.degrees() == [e, 0] && p.num.coeffs.big(0) == cc && p.den == dd);
        }
    }

    #[test]
    fn heap_and_big() {
        // sparse: the heap
        let a = ZPoly::from_terms(2, vec![(vec![0, 1000], BigInt::from(3)), (vec![500, 7], BigInt::from(-2)), (vec![1, 1], BigInt::from(5))]).unwrap();
        let b = ZPoly::from_terms(2, vec![(vec![999, 0], BigInt::from(7)), (vec![3, 2], BigInt::from(1) << 80usize), (vec![0, 0], BigInt::from(-1))]).unwrap();
        assert!(mul(&a, &b).unwrap().equals(&naive(&a, &b)));
        // big coefficients in the dense path
        let f = lin(3).scale(&(BigInt::from(1) << 70usize)).pow(3).unwrap();
        assert!(mul(&f, &f).unwrap().equals(&naive(&f, &f)));
    }

    #[test]
    fn overflow_192() {
        // coefficients near 2^63: sums past 2^127
        let c = BigInt::from(i64::MAX);
        let a = ZPoly::from_terms(2, (0..200u64).map(|i| (vec![i, 199 - i], c.clone())).collect()).unwrap();
        let b = ZPoly::from_terms(2, (0..200u64).map(|i| (vec![199 - i, i], c.clone())).collect()).unwrap();
        assert!(mul(&a, &b).unwrap().equals(&naive(&a, &b)));
        let nb = b.neg();
        assert!(mul(&a, &nb).unwrap().equals(&naive(&a, &nb)));
    }

    #[test]
    fn threaded_matches_heap() {
        // 4845^2 > 2e7 products: the dense product runs on threads
        let f = lin(4).pow(16).unwrap();
        let one = ZPoly::from_terms(4, vec![(vec![0; 4], BigInt::one())]).unwrap();
        let g = f.add_signed(&one, false).neg();
        let p = mul(&f, &g).unwrap();
        let q = mul_heap(&f.repack(p.bits), &g.repack(p.bits), true);
        assert!(p.equals(&q));
    }

    #[test]
    fn mod_p() {
        let f = lin(4).pow(9).unwrap();
        let one = ZPoly::from_terms(4, vec![(vec![0; 4], BigInt::one())]).unwrap();
        let g = f.add_signed(&one, false);
        let (qf, qg) = (QPoly::modp(f.clone(), 7), QPoly::modp(g.clone(), 7));
        let r = qf.mul(&qg).unwrap();
        assert!(r.num.equals(&naive(&f, &g).reduce_mod(7)));
        assert!(QPoly::from_bytes(&r.to_bytes()).unwrap().equals(&r));
        // (1 + x)^7 = 1 + x^7 over GF(7)
        let q = QPoly::modp(lin(1), 7).pow(7).unwrap();
        assert_eq!(q.to_text(), "7:1;0:1");
        // a big prime: sums past 2^64
        let pr = (1u64 << 61) - 1;
        let h = QPoly::modp(lin(4).pow(5).unwrap().scale(&BigInt::from(pr - 3)), pr);
        let hh = h.mul(&h).unwrap();
        assert!(hh.num.equals(&naive(&h.num, &h.num).reduce_mod(pr)));
    }

    #[test]
    fn gf_extension() {
        // GF(9) = GF(3)[a]/(a^2 + 1): (x + a)*(x - a) = x^2 + 1, a^4 = 1
        let m = [1u64, 0, 1];
        let u = QPoly { num: ZPoly::from_terms(2, vec![(vec![1, 0], BigInt::one()), (vec![0, 1], BigInt::one())]).unwrap(), den: BigInt::one(), p: 3 };
        let v = QPoly { num: ZPoly::from_terms(2, vec![(vec![1, 0], BigInt::one()), (vec![0, 1], BigInt::from(2))]).unwrap(), den: BigInt::one(), p: 3 };
        assert_eq!(u.mul_reduce(&v, &m).unwrap().to_text(), "2,0:1;0,0:1");
        let a = QPoly { num: ZPoly::from_terms(2, vec![(vec![0, 1], BigInt::one())]).unwrap(), den: BigInt::one(), p: 3 };
        assert_eq!(a.pow_reduce(4, &m).unwrap().to_text(), "0,0:1");
    }

    #[test]
    fn number_field() {
        // Q(i): (x + i)*(x - i) = x^2 + 1, i^2 = -1
        let m = [BigInt::one(), BigInt::zero(), BigInt::one()];
        let u = QPoly::from_text(2, "1,0:1;0,1:1").unwrap();
        let v = QPoly::from_text(2, "1,0:1;0,1:-1").unwrap();
        assert_eq!(u.mul_reduce_z(&v, &m).unwrap().to_text(), "2,0:1;0,0:1");
        let i = QPoly::from_text(2, "0,1:1/2").unwrap();
        assert_eq!(i.pow_reduce_z(2, &m).unwrap().to_text(), "0,0:-1/4");
    }

    #[test]
    fn bytes_and_text() {
        let q = QPoly::from_text(3, "1,0,2:3/4;0,0,0:-5;0,1,0:1/2").unwrap();
        let r = QPoly::from_bytes(&q.to_bytes()).unwrap();
        assert!(q.equals(&r));
        assert_eq!(r.to_text(), "1,0,2:3/4;0,1,0:1/2;0,0,0:-5");
        let s = r.mul(&r).unwrap();
        assert_eq!(s.den, BigInt::from(16));
    }
}

/// An element of a basis from FGLM as the engine's bytes, or as text
/// (b"TXT" and the terms "e1,...,en:c;...") when its exponents do not pack.
fn fglm_out(f: &fglm::QEP, n: usize, p: u64) -> Vec<u8> {
    let mut den = BigInt::one();
    for (_, c) in f {
        den = den.lcm(c.denom());
    }
    let terms: Vec<(Vec<u64>, BigInt)> = f.iter().map(|(e, c)| (e.iter().map(|&x| x as u64).collect(), c.numer() * (&den / c.denom()))).collect();
    match ZPoly::from_terms(n, terms) {
        Ok(num) => QPoly { num, den: if p > 0 { BigInt::one() } else { den }, p }.normalized().to_bytes(),
        Err(_) => {
            let mut s = String::from("TXT");
            for (k, (e, c)) in f.iter().enumerate() {
                if k > 0 {
                    s.push(';');
                }
                s.push_str(&e.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","));
                s.push(':');
                s.push_str(&c.numer().to_string());
                if !c.denom().is_one() {
                    s.push('/');
                    s.push_str(&c.denom().to_string());
                }
            }
            s.into_bytes()
        }
    }
}
