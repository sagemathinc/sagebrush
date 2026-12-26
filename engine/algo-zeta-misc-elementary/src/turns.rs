//! sin(n x/2) for doubles n and x of any size, with a small relative error: the product n x is an
//! exact integer times a power of two, and its number of turns is reduced modulo 1 in fixed point.

use crate::elem::*;
use crate::tables::{INV_TWO_PI_BITS, TWO_PI};

/// x = m 2^e for a finite x >= 0
pub(crate) fn split(x: f64) -> (u64, i32) {
    let b = x.to_bits();
    let (e, f) = ((b >> 52 & 0x7ff) as i32, b & ((1 << 52) - 1));
    if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) }
}
const W: usize = 6;
/// The fraction of m 2^e/(2 pi) as W words after the binary point, the most significant one first;
/// m < 2^107, -128 < e < 2100. At most 2^-256 too small.
fn turns(m: u128, e: i32) -> [u64; W] {
    // the bits of 1/(2 pi) that are worth less than 1 after multiplication by 2^e
    let skip = e.max(0) as usize;
    let word = |i: usize| INV_TWO_PI_BITS.get(i).copied().unwrap_or(0);
    let (q, s) = (skip / 64, skip % 64);
    let bits = |i: usize| if s == 0 { word(q + i) } else { word(q + i) << s | word(q + i + 1) >> (64 - s) };
    // times m, schoolbook; a[0], a[1] are the integer part
    let (m0, m1) = (m as u64, (m >> 64) as u64);
    let mut a = [0u64; W + 2];
    for (mk, shift) in [(m0, 2), (m1, 1)] {
        let mut carry = 0u128;
        for i in (0..W).rev() {
            let t = bits(i) as u128 * mk as u128 + a[i + shift] as u128 + carry;
            a[i + shift] = t as u64;
            carry = t >> 64;
        }
        for i in (0..shift).rev() {
            let t = a[i] as u128 + carry;
            a[i] = t as u64;
            carry = t >> 64;
        }
    }
    // a negative e: shift to the right, so that bits of the integer part come in
    let r = (-e).max(0) as usize;
    let (q, s) = (r / 64, r % 64);
    let get = |i: usize| if i >= q { a.get(i - q).copied().unwrap_or(0) } else { 0 };
    let mut f = [0u64; W];
    for (i, w) in f.iter_mut().enumerate() {
        let j = i + 2;
        *w = if s == 0 { get(j) } else { get(j) >> s | get(j - 1) << (64 - s) };
    }
    f
}
/// sin(2 pi f)
fn sin_turns(mut f: [u64; W]) -> f64 {
    // f = q/4 + d with |d| <= 1/8
    let q = ((f[0] >> 61) + 1) >> 1;
    f[0] = f[0].wrapping_sub(q << 62);
    let negative = f[0] >> 63 == 1;
    if negative {
        let mut carry = true;
        for w in f.iter_mut().rev() {
            let (v, c) = (!*w).overflowing_add(carry as u64);
            *w = v;
            carry = c;
        }
    }
    let z = f.iter().take_while(|&&w| w == 0).count();
    let (hi, lo) = if z >= W - 1 {
        (0.0, 0.0)
    } else {
        // the 106 bits from the leading one, in two doubles
        let s = f[z].leading_zeros();
        let at = |i: usize| f.get(i).copied().unwrap_or(0) as u128;
        let t = (at(z) << 64 | at(z + 1)) << s | if s > 0 { at(z + 2) >> (64 - s) } else { 0 };
        let e = -(64 * z as i32 + s as i32);
        ((t >> 75) as f64 * scale(1.0, e - 53), (t >> 22 & ((1 << 53) - 1)) as f64 * scale(1.0, e - 106))
    };
    // (J Algorithm 10 in dd.rs; hi is 0 or above 2^-321)
    let t = Dw::from_sum(hi, lo).mul(Dw::new(TWO_PI.0, TWO_PI.1));
    let v = if q % 2 == 0 { sin_small(t.hi, t.lo) } else { cos_small(t.hi, t.lo) };
    if (q % 4 >= 2) != (negative && q % 2 == 0) { -v } else { v }
}
/// sin(n x/2) for finite n >= 1, x >= 0 (n = 1: x >= 2^-1000)
pub(crate) fn sin_half(n: f64, x: f64) -> f64 {
    // (exact for n = 1; the callers send no other product below 1e-10)
    let t = Dw::from_product(0.5 * n, x);
    if t.hi < 0.78 {
        return sin_small(t.hi, t.lo);
    }
    let ((mn, en), (mx, ex)) = (split(n), split(x));
    sin_turns(turns(mn as u128 * mx as u128, en + ex - 1))
}
