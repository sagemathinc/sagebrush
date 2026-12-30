//! The Horner phase by halves, for a value of many words: where the plain
//! rule multiplies a growing sum by the point n times (quadratic in the
//! value's length), this multiplies numbers of about the same length, by the
//! fast product.
//!
//! - **Blocks.** U = the 2^j terms A_i p^i q^(2^j - i), 0 <= i < 2^j, of
//!   consecutive coefficients.  A block of 2^l terms is the plain rule's (S from
//!   0, Q from 1); a longer one is U = U_hi p^(2^(j - 1)) + U_lo q^(2^(j - 1))
//!   of its halves, the upper half's tokens read first.
//! - **The sum.** S = A_n and Q = 1 at the top.  The n coefficients below it
//!   are taken from the top down in one block for each binary digit of n, the
//!   lowest digit's first: S = S p^(2^j) + U Q, Q = Q q^(2^j).  So S and Q end
//!   as the plain rule's, S_0 and q^n.
//! - The powers p^(2^j), q^(2^j) are made by squaring as j grows.

use super::{step, Horner};
use crate::coprime::Meter;
use crate::ledger::{Coef, DivFault, Words};
use crate::pscale::{hold, Ints};
use crate::qpoly::{bits, norm};
use crate::zmul::SCHOOLBOOK_WORDS;
use sagebrush_bigint::ntt::{mul_words_local_peak64, mul_words_local_work64, try_mul_words_local};

/// The least n max(bits p, bits q), about the value's bits, for the split.
const SPLIT_BITS: u64 = 1 << 16;
/// A plain block's terms times the point's bits, at most (a longer point's
/// blocks are single terms).
const BLOCK_BITS: u64 = 1 << 10;

#[cfg(test)]
thread_local! {
    /// (tests) the plain blocks' log instead of the measured choice:
    /// Some(None) for the plain rules alone
    pub(crate) static FORCE: std::cell::Cell<Option<Option<u32>>> = const { std::cell::Cell::new(None) };
}

/// (tests) whether only the plain rules are to run.
pub(super) fn plain_only() -> bool {
    #[cfg(test)]
    return FORCE.with(|f| f.get()) == Some(None);
    #[cfg(not(test))]
    false
}

/// l, the log of a plain block's terms, or None: the plain rule for all n.
pub(super) fn block_log(n: u64, p: &Coef, q: &Coef) -> Option<u32> {
    #[cfg(test)]
    if let Some(l) = FORCE.with(|f| f.get()) {
        return l.filter(|&l| n >> l > 0);
    }
    // (|v| = 1: the powers don't grow)
    let b = bits(p.mag()).max(bits(q.mag()));
    if b < 2 || n.saturating_mul(b) < SPLIT_BITS {
        return None;
    }
    Some((BLOCK_BITS / b).max(1).ilog2())
}

/// x y into s.p, its normalized length: the schoolbook for a short factor,
/// else transforms, the longer factor in pieces that fill them (their bytes
/// held by the ledger and their work charged before they run).  Where the
/// memory for them is refused, the shorter factor is halved until it is lent
/// (twice the time for half the memory), at last the schoolbook.
pub(super) fn product(s: &mut Ints, x: &[u64], y: &[u64], led: &Words, m: &mut Meter) -> Result<usize, DivFault> {
    let (long, short) = if x.len() >= y.len() { (x, y) } else { (y, x) };
    let w = short.len();
    if w as u64 <= SCHOOLBOOK_WORDS {
        return s.mul(x, y, m);
    }
    let n = long.len().checked_add(w).ok_or(DivFault::Memory)?;
    s.p.grow(n, 0, m)?;
    let mut cut = w;
    while cut as u64 > SCHOOLBOOK_WORDS {
        if by_pieces(&mut s.p.v[..n], long, short, cut, led, m)? {
            return Ok(norm(&s.p.v, n));
        }
        cut = cut.div_ceil(2);
    }
    s.mul(x, y, m)
}

/// out = long short, the shorter one in pieces of `cut` words, or false where
/// a transform's memory is refused, by the ledger or by the allocator.
fn by_pieces(out: &mut [u64], long: &[u64], short: &[u64], cut: usize, led: &Words, m: &mut Meter) -> Result<bool, DivFault> {
    let points = cut.checked_mul(4).and_then(usize::checked_next_power_of_two).ok_or(DivFault::Memory)?;
    let piece = long.len().min(points + 1 - cut);
    let _held = match hold(mul_words_local_peak64(piece as u64, cut as u64).ok_or(DivFault::Memory)?.div_ceil(8), led) {
        Err(DivFault::Memory) => return Ok(false),
        held => held?,
    };
    m.add(out.len())?;
    out.fill(0);
    for (j, y) in short.chunks(cut).enumerate() {
        for (i, x) in long.chunks(piece).enumerate() {
            m.add_u64(mul_words_local_work64(x.len() as u64, y.len() as u64).ok_or(DivFault::Work)?)?;
            let Some(z) = try_mul_words_local(x, y) else { return Ok(false) };
            m.add(z.len())?;
            add_at(&mut out[j * cut + i * piece..], &z)?;
        }
    }
    Ok(true)
}

/// out += z (a carry past out is an invariant failure).
fn add_at(out: &mut [u64], z: &[u64]) -> Result<(), DivFault> {
    if z.len() > out.len() {
        return Err(DivFault::Invariant);
    }
    let (low, high) = out.split_at_mut(z.len());
    let mut carry = false;
    for (o, &w) in low.iter_mut().zip(z) {
        let (t, c1) = o.overflowing_add(w);
        let (t, c2) = t.overflowing_add(u64::from(carry));
        *o = t;
        carry = c1 | c2;
    }
    for o in high {
        if !carry {
            break;
        }
        (*o, carry) = o.overflowing_add(1);
    }
    if carry {
        return Err(DivFault::Invariant);
    }
    Ok(())
}

/// c *= y, the product's buffer taken, not copied.
pub(super) fn mul_by(c: &mut Coef, y: &Coef, s: &mut Ints, led: &Words, m: &mut Meter) -> Result<(), DivFault> {
    if y.is_one() {
        c.neg = c.neg != y.neg;
        return Ok(());
    }
    let n = product(s, c.mag(), y.mag(), led, m)?;
    // (an empty product leaves s.p as it was)
    std::mem::swap(&mut c.buf.v, &mut s.p.v);
    c.len = n;
    c.neg = n > 0 && c.neg != y.neg;
    Ok(())
}

/// c^2, a new number.
fn square<'l>(c: &Coef, s: &mut Ints, led: &'l Words, m: &mut Meter) -> Result<Coef<'l>, DivFault> {
    let mut r = Coef::tagged(led, 0, "scratch", m)?;
    let n = product(s, c.mag(), c.mag(), led, m)?;
    std::mem::swap(&mut r.buf.v, &mut s.p.v);
    r.len = n;
    Ok(r)
}

/// v^(2^j) for j from l up, each made when it is first needed.
struct Powers<'l>([Option<Coef<'l>>; 64]);

impl<'l> Powers<'l> {
    fn new(v: &Coef, l: u32, s: &mut Ints, led: &'l Words, m: &mut Meter) -> Result<Powers<'l>, DivFault> {
        let mut x = Coef::tagged(led, 0, "scratch", m)?;
        x.set(v.mag(), v.neg, m)?;
        for _ in 0..l {
            x = square(&x, s, led, m)?;
        }
        let mut t = std::array::from_fn(|_| None);
        t[l as usize] = Some(x);
        Ok(Powers(t))
    }
    fn get(&self, j: u32) -> Result<&Coef<'l>, DivFault> {
        self.0[j as usize].as_ref().ok_or(DivFault::Invariant)
    }
    /// v^(2^j) from v^(2^(j - 1)), if it isn't there.
    fn make(&mut self, j: u32, s: &mut Ints, led: &'l Words, m: &mut Meter) -> Result<(), DivFault> {
        if self.0[j as usize].is_none() {
            self.0[j as usize] = Some(square(self.get(j - 1)?, s, led, m)?);
        }
        Ok(())
    }
}

/// One call's operands.
pub(super) struct Split<'c, 'l, I> {
    /// the tokens from the top degree down, the top one read
    pub(super) toks: I,
    pub(super) h: &'c mut Horner<'l>,
    pub(super) d: &'c [u64],
    pub(super) unit_q: bool,
    pub(super) s: &'c mut Ints<'l>,
    pub(super) led: &'l Words,
}

impl<'a, 'l, I: Iterator<Item = &'a str>> Split<'_, 'l, I> {
    /// `count` steps of the plain rule on S and Q.
    fn plain(&mut self, count: u64, sum: &mut Coef<'l>, q_pow: &mut Coef<'l>, m: &mut Meter) -> Result<(), DivFault> {
        for _ in 0..count {
            let tok = self.toks.next().ok_or(DivFault::Invariant)?;
            step(tok, sum, q_pow, self.h, self.d, self.unit_q, self.s, m)?;
        }
        Ok(())
    }

    /// The next 2^j terms' block.
    fn block(&mut self, j: u32, l: u32, pp: &Powers<'l>, qq: &Powers<'l>, m: &mut Meter) -> Result<Coef<'l>, DivFault> {
        if j == l {
            let (mut u, mut q) = (Coef::tagged(self.led, 0, "scratch", m)?, Coef::tagged(self.led, 0, "scratch", m)?);
            q.set(&[1], false, m)?;
            self.plain(1 << l, &mut u, &mut q, m)?;
            return Ok(u);
        }
        let mut hi = self.block(j - 1, l, pp, qq, m)?;
        let mut lo = self.block(j - 1, l, pp, qq, m)?;
        self.join(&mut hi, pp.get(j - 1)?, &mut lo, qq.get(j - 1)?, m)?;
        Ok(hi)
    }

    /// hi = hi p' + lo q'.
    fn join(&mut self, hi: &mut Coef<'l>, p: &Coef, lo: &mut Coef<'l>, q: &Coef, m: &mut Meter) -> Result<(), DivFault> {
        mul_by(hi, p, self.s, self.led, m)?;
        mul_by(lo, q, self.s, self.led, m)?;
        hi.sub_signed(lo.mag(), !lo.neg, m)
    }

    /// S = S_0 and Q = q^n from S = A_n and Q = 1, plain blocks of 2^l <= n
    /// terms.
    pub(super) fn run(&mut self, n: u64, l: u32, sum: &mut Coef<'l>, q_pow: &mut Coef<'l>, m: &mut Meter) -> Result<(), DivFault> {
        self.plain(n & ((1 << l) - 1), sum, q_pow, m)?;
        let mut pp = Powers::new(&self.h.p, l, self.s, self.led, m)?;
        let mut qq = Powers::new(&self.h.q, l, self.s, self.led, m)?;
        for j in l..=n.ilog2() {
            let u = if n >> j & 1 == 1 { Some(self.block(j, l, &pp, &qq, m)?) } else { None };
            pp.make(j, self.s, self.led, m)?;
            qq.make(j, self.s, self.led, m)?;
            if let Some(mut u) = u {
                self.join(sum, pp.get(j)?, &mut u, q_pow, m)?;
                mul_by(q_pow, qq.get(j)?, self.s, self.led, m)?;
            }
        }
        Ok(())
    }
}

/// g = gcd(S, E) for E = D q^n when every prime of it divides r = c D, c =
/// gcd(A_n, q): w = gcd(S, E, R) for R = r, then R = w^2 until w stays.  (With
/// w' the next w, each prime's exponent in w' is min(its exponent in g, twice
/// its in w); where that is its exponent in w, w has all of g's.)  A long S
/// and E are divided by numbers about as long as g, not by each other.
pub(super) fn smooth_gcd<'l>(sum: &Coef, den: &Coef, c: &Coef, d: &[u64], s: &mut Ints<'l>, led: &'l Words, m: &mut Meter) -> Result<Coef<'l>, DivFault> {
    let t = |m: &mut Meter| Coef::tagged(led, 0, "scratch", m);
    let (mut w, mut r, mut x, mut next) = (t(m)?, t(m)?, t(m)?, t(m)?);
    w.set(&[1], false, m)?;
    let n = product(s, c.mag(), d, led, m)?;
    r.set(&s.p.v[..n], false, m)?;
    loop {
        s.gcd(sum.mag(), r.mag(), &mut x, m)?;
        s.gcd(den.mag(), x.mag(), &mut next, m)?;
        m.add(w.len + 1)?;
        if next.mag() == w.mag() {
            return Ok(w);
        }
        std::mem::swap(&mut w, &mut next);
        r = square(&w, s, led, m)?;
    }
}
