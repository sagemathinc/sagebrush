//! Error-free transformations and the two expansion algorithms (Shewchuk 1997, sections 2.3 to 2.6),
//! with zero elimination.  Exactness needs the exponent windows of SPEC.md section 5; the callers check them.

/// `x + y = a + b` exactly, `x = fl(a + b)` (Shewchuk Theorem 7, TWO-SUM).
#[inline(always)]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let bv = x - a;
    let av = x - bv;
    (x, (a - av) + (b - bv))
}

/// `x + y = a - b` exactly.
#[inline(always)]
pub(crate) fn two_diff(a: f64, b: f64) -> (f64, f64) {
    two_sum(a, -b)
}

/// Theorem 17 (SPLIT) for p = 53, s = 27: `hi + lo = a`, each half has at most 26 bits.
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    const SPLITTER: f64 = 134_217_729.0; // 2^27 + 1
    let c = SPLITTER * a;
    let big = c - a;
    let hi = c - big;
    (hi, a - hi)
}

#[inline(always)]
fn two_product_split(a: f64, b: f64, bh: f64, bl: f64) -> (f64, f64) {
    let x = a * b;
    let (ah, al) = split(a);
    let e1 = x - ah * bh;
    let e2 = e1 - al * bh;
    let e3 = e2 - ah * bl;
    (x, al * bl - e3)
}

/// `x + y = a * b` exactly, `x = fl(a * b)` (Theorem 18, TWO-PRODUCT).
#[inline(always)]
pub(crate) fn two_product(a: f64, b: f64) -> (f64, f64) {
    let (bh, bl) = split(b);
    two_product_split(a, b, bh, bl)
}

struct Out<'a> {
    h: &'a mut [f64],
    n: usize,
}

impl Out<'_> {
    #[inline(always)]
    fn push(&mut self, v: f64) {
        if v != 0.0 {
            debug_assert!(self.n < self.h.len());
            if let Some(s) = self.h.get_mut(self.n) {
                *s = v;
                self.n += 1;
            }
        }
    }
}

/// `h = e + sf * f` with `sf` = 1 or -1 (LINEAR-EXPANSION-SUM, Theorem 24: nonoverlapping if `e` and `f` are).
/// `h` must hold `e.len() + f.len()`.  Returns the number of components written.  TWO-SUM stands where the paper
/// has FAST-TWO-SUM: the values are the same, and the sum is exact without any condition on the order.
/// Not FAST-EXPANSION-SUM: Theorem 13 has a counterexample (SPEC.md section 5).
pub(crate) fn sum_into(e: &[f64], f: &[f64], sf: f64, h: &mut [f64]) -> usize {
    debug_assert!(h.len() >= e.len() + f.len());
    let mut out = Out { h, n: 0 };
    let (mut i, mut j) = (0, 0);
    // running total s + q
    let (mut s, mut q) = (0.0, 0.0);
    loop {
        let g = match (e.get(i), f.get(j)) {
            (Some(&x), Some(&y)) => {
                if x.abs() <= y.abs() {
                    i += 1;
                    x
                } else {
                    j += 1;
                    sf * y
                }
            }
            (Some(&x), None) => {
                i += 1;
                x
            }
            (None, Some(&y)) => {
                j += 1;
                sf * y
            }
            (None, None) => break,
        };
        let (r, t) = two_sum(g, q);
        out.push(t);
        (s, q) = two_sum(s, r);
    }
    out.push(q);
    out.push(s);
    out.n
}

/// `h = b * e` (SCALE-EXPANSION, Theorem 19: nonoverlapping if `e` is).  `h` must hold `2 * e.len()`.
pub(crate) fn scale_into(e: &[f64], b: f64, h: &mut [f64]) -> usize {
    debug_assert!(h.len() >= 2 * e.len());
    let mut out = Out { h, n: 0 };
    let (bh, bl) = split(b);
    let mut q = 0.0;
    for &x in e {
        let (t1, t0) = two_product_split(x, b, bh, bl);
        let (s, y) = two_sum(q, t0);
        out.push(y);
        let (s, y) = two_sum(t1, s);
        out.push(y);
        q = s;
    }
    out.push(q);
    out.n
}

/// Sign of a nonoverlapping expansion without zero components: that of its last component.
#[inline]
pub(crate) fn sign_of(e: &[f64]) -> i8 {
    e.last().map_or(0, |&v| sign(v))
}

/// Sign of the exact sum of `e`, if the last component provably outweighs all others: no property of `e` is
/// assumed.  At most 5760 rounded additions lose less than the factor allows for.
pub(crate) fn dominant_sign(e: &[f64]) -> Option<i8> {
    let Some((&last, rest)) = e.split_last() else { return Some(0) };
    let others: f64 = rest.iter().map(|x| x.abs()).sum();
    (last.abs() > others * (1.0 + 1e-10)).then_some(sign(last))
}

#[inline(always)]
pub(crate) fn sign(v: f64) -> i8 {
    i8::from(v > 0.0) - i8::from(v < 0.0)
}

/// Exponent of the lowest set bit of a finite nonzero `v`: `v` is an odd multiple of `2^low_bit(v)`.
#[inline]
pub(crate) fn low_bit(v: f64) -> i32 {
    let (_, m, e) = decompose(v);
    e + m.trailing_zeros() as i32
}

/// `v = (-1)^neg * m * 2^e` with `m < 2^53`, for finite `v`.
#[inline]
pub(crate) fn decompose(v: f64) -> (bool, u64, i32) {
    let b = v.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let fr = b & ((1u64 << 52) - 1);
    if ex == 0 {
        (b >> 63 != 0, fr, -1074)
    } else {
        (b >> 63 != 0, fr | (1u64 << 52), ex - 1075)
    }
}

/// `2^k` for `-1022 <= k <= 1023`.
pub(crate) const fn pow2(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}
