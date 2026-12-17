//! Middle-precision terms (a few hundred to a few thousand bits): the same
//! scheme as `f128` on L 64-bit limbs.  `Fx` is fixed point (L fractional
//! limbs and one integer limb, little endian) for the argument reductions
//! and the Taylor series; `G` is a float (an L-limb mantissa, top bit set,
//! and an exponent) for the products.  Each carries a proven error bound in
//! units of its last place; every operation counts its own rounding.  Only
//! nonnegative values occur.

use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_ball::Ball;
use sagebrush_bigint::BigInt;

/// a b, full (len a + len b limbs).
fn mul_full(a: &[u64], b: &[u64]) -> Vec<u64> {
    let mut out = vec![0u64; a.len() + b.len()];
    for (i, &x) in a.iter().enumerate() {
        if x == 0 {
            continue;
        }
        let mut carry: u128 = 0;
        for (j, &y) in b.iter().enumerate() {
            let t = x as u128 * y as u128 + out[i + j] as u128 + carry;
            out[i + j] = t as u64;
            carry = t >> 64;
        }
        let mut k = i + b.len();
        while carry != 0 {
            let t = out[k] as u128 + carry;
            out[k] = t as u64;
            carry = t >> 64;
            k += 1;
        }
    }
    out
}

fn is_zero(a: &[u64]) -> bool {
    a.iter().all(|&x| x == 0)
}

fn add_in(a: &mut [u64], b: &[u64]) {
    let mut c = 0u128;
    for i in 0..a.len() {
        let t = a[i] as u128 + *b.get(i).unwrap_or(&0) as u128 + c;
        a[i] = t as u64;
        c = t >> 64;
    }
    debug_assert!(c == 0, "fixed-point overflow");
}

/// a - b (a >= b).
fn sub_in(a: &mut [u64], b: &[u64]) -> bool {
    let mut borrow = 0i128;
    for i in 0..a.len() {
        let t = a[i] as i128 - *b.get(i).unwrap_or(&0) as i128 - borrow;
        if t < 0 {
            a[i] = (t + (1i128 << 64)) as u64;
            borrow = 1;
        } else {
            a[i] = t as u64;
            borrow = 0;
        }
    }
    borrow == 0
}

fn cmp(a: &[u64], b: &[u64]) -> std::cmp::Ordering {
    for i in (0..a.len().max(b.len())).rev() {
        let (x, y) = (*a.get(i).unwrap_or(&0), *b.get(i).unwrap_or(&0));
        if x != y {
            return x.cmp(&y);
        }
    }
    std::cmp::Ordering::Equal
}

/// The 256-bit product a b as (hi, lo).
fn mul_wide(a: u128, b: u128) -> (u128, u128) {
    let (a1, a0) = (a >> 64, a & u64::MAX as u128);
    let (b1, b0) = (b >> 64, b & u64::MAX as u128);
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 64) + (p01 & u64::MAX as u128) + (p10 & u64::MAX as u128);
    ((p11 + (p01 >> 64) + (p10 >> 64) + (mid >> 64)), (p00 & u64::MAX as u128) | (mid << 64))
}

/// ceil(e x / 2^shift), saturating (any shift).
fn scale_err(e: u128, x: u128, shift: u32) -> u128 {
    let (hi, lo) = mul_wide(e, x);
    if shift >= 256 {
        // e x < 2^256 <= 2^shift: the ceiling is 1 unless the product is 0
        return ((hi | lo) != 0) as u128;
    }
    if shift >= 128 {
        let k = shift - 128;
        let q = if k == 0 { hi } else { hi >> k };
        q.saturating_add(((lo != 0) || (k > 0 && hi & ((1u128 << k) - 1) != 0)) as u128)
    } else {
        if shift > 0 && hi >> shift != 0 {
            return u128::MAX;
        }
        if shift == 0 {
            return if hi != 0 { u128::MAX } else { lo };
        }
        let q = (hi << (128 - shift)) | (lo >> shift);
        q.saturating_add((lo & ((1u128 << shift) - 1) != 0) as u128)
    }
}

// ------------------------------------------------------------------ fixed point

/// A fixed-point value x / 2^(64 L) (x on L + 1 limbs) within err units.
#[derive(Clone, Debug)]
pub struct Fx {
    pub x: Vec<u64>,
    pub err: u128,
}

impl Fx {
    pub fn zero(l: usize) -> Fx {
        Fx { x: vec![0; l + 1], err: 0 }
    }

    pub fn int(v: u64, l: usize) -> Fx {
        let mut x = vec![0; l + 1];
        x[l] = v;
        Fx { x, err: 0 }
    }

    fn l(&self) -> usize {
        self.x.len() - 1
    }

    /// An upper bound for the value in units of 2^-64: the top two limbs
    /// plus one.
    fn top_bound(&self) -> u128 {
        let l = self.l();
        ((self.x[l] as u128) << 64 | self.x[l - 1] as u128) + 1
    }

    /// a b, truncated (values below 2^63).
    pub fn mul(&self, o: &Fx) -> Fx {
        let l = self.l();
        let p = mul_full(&self.x, &o.x);
        let x = p[l..2 * l + 1].to_vec();
        debug_assert!(is_zero(&p[2 * l + 1..]), "fixed-point overflow");
        // ea b + eb a + ea eb, the values bounded by their integer parts + 1
        let err = scale_err(self.err, o.top_bound(), 64)
            .saturating_add(scale_err(o.err, self.top_bound(), 64))
            .saturating_add(scale_err(self.err, o.err, 64 * l as u32))
            .saturating_add(1);
        Fx { x, err }
    }

    /// a / d (d >= 1), truncated.
    pub fn div_u64(&self, d: u64) -> Fx {
        let mut x = self.x.clone();
        let mut rem: u128 = 0;
        for i in (0..x.len()).rev() {
            let cur = (rem << 64) | x[i] as u128;
            x[i] = (cur / d as u128) as u64;
            rem = cur % d as u128;
        }
        Fx { x, err: self.err.div_ceil(d as u128) + 1 }
    }

    /// a d (exact).
    pub fn mul_u64(&self, d: u64) -> Fx {
        let mut x = self.x.clone();
        let mut c: u128 = 0;
        for v in x.iter_mut() {
            let t = *v as u128 * d as u128 + c;
            *v = t as u64;
            c = t >> 64;
        }
        debug_assert!(c == 0, "fixed-point overflow");
        Fx { x, err: self.err.saturating_mul(d as u128) }
    }

    pub fn add(&self, o: &Fx) -> Fx {
        let mut x = self.x.clone();
        add_in(&mut x, &o.x);
        Fx { x, err: self.err.saturating_add(o.err) }
    }

    /// a - b, None unless a > b by more than the errors.
    pub fn sub(&self, o: &Fx) -> Option<Fx> {
        if cmp(&self.x, &o.x) != std::cmp::Ordering::Greater {
            return None;
        }
        let mut x = self.x.clone();
        sub_in(&mut x, &o.x);
        let err = self.err.saturating_add(o.err);
        Some(Fx { x, err })
    }

    /// a / 2^s (truncated).
    pub fn shr(&self, s: u32) -> Fx {
        let (q, r) = ((s / 64) as usize, s % 64);
        let n = self.x.len();
        let mut x = vec![0u64; n];
        for i in 0..n {
            let lo = self.x.get(i + q).copied().unwrap_or(0);
            let hi = self.x.get(i + q + 1).copied().unwrap_or(0);
            x[i] = if r == 0 { lo } else { (lo >> r) | (hi << (64 - r)) };
        }
        Fx { x, err: (self.err >> s.min(127)) + 2 }
    }

    /// A ball's value (0 <= v < 2^63) at L limbs.
    pub fn from_ball(b: &Ball, l: usize) -> Option<Fx> {
        let (v, r) = b.to_fixed(64 * l as i64)?;
        if v.is_negative() {
            return None;
        }
        let mut x = vec![0u64; l + 1];
        let mut t = v;
        for limb in x.iter_mut() {
            *limb = (&t & BigInt::from(u64::MAX)).to_u64()?;
            t >>= 64u32;
        }
        if !t.is_zero() {
            return None;
        }
        let (rm, re) = r.to_dyadic()?;
        let ru = if re >= 0 { rm << re as u64 } else { (rm + ((BigInt::from(1) << (-re) as u64) - 1)) >> (-re) as u64 };
        Some(Fx { x, err: ru.to_u128()?.checked_add(1)? })
    }

    /// The same value on fewer limbs (truncated).
    pub fn narrow(&self, l: usize) -> Fx {
        let drop = self.l() - l;
        if drop == 0 {
            return self.clone();
        }
        let x = self.x[drop..].to_vec();
        Fx { x, err: (self.err >> (64 * drop).min(127)) + 2 }
    }
}

/// e^r for 0 <= r < 1.1 (Fx on L limbs): Taylor on r / 2^s, then s squarings.
pub fn exp(r: &Fx) -> Fx {
    let l = r.l();
    let s = ((64 * l) as f64).sqrt() as u32 / 2 + 1;
    let rs = r.shr(s);
    let mut sum = Fx::int(1, l);
    let mut term = Fx::int(1, l);
    let mut j = 1u64;
    loop {
        term = term.mul(&rs).div_u64(j);
        if is_zero(&term.x) {
            // the rest: at most twice the first omitted term
            sum.err = sum.err.saturating_add(term.err.saturating_mul(2) + 2);
            break;
        }
        sum = sum.add(&term);
        j += 1;
    }
    for _ in 0..s {
        sum = sum.mul(&sum);
    }
    sum
}

/// (cos t, sin t) for 0 <= t <= 0.8: Taylor on t / 2^s, then s doublings
/// (sin 2a = 2 sin a cos a, cos 2a = 1 - 2 sin^2 a).
pub fn sincos(t: &Fx) -> (Fx, Fx) {
    let l = t.l();
    let s = ((64 * l) as f64).sqrt() as u32 / 2 + 1;
    let ts = t.shr(s);
    let t2 = ts.mul(&ts);
    // positive and negative parts kept apart (no signed arithmetic)
    let (mut cp, mut cn) = (Fx::int(1, l), Fx::zero(l));
    let (mut sp, mut sn) = (ts.clone(), Fx::zero(l));
    let (mut tc, mut tsn) = (Fx::int(1, l), ts.clone());
    let mut j = 1u64;
    loop {
        tc = tc.mul(&t2).div_u64((2 * j - 1) * (2 * j));
        tsn = tsn.mul(&t2).div_u64((2 * j) * (2 * j + 1));
        if is_zero(&tc.x) && is_zero(&tsn.x) {
            // alternating, decreasing: the rest is below the first omitted term
            cp.err = cp.err.saturating_add(tc.err + 1);
            sp.err = sp.err.saturating_add(tsn.err + 1);
            break;
        }
        if j % 2 == 1 {
            cn = cn.add(&tc);
            sn = sn.add(&tsn);
        } else {
            cp = cp.add(&tc);
            sp = sp.add(&tsn);
        }
        j += 1;
    }
    let mut c = cp.sub(&cn).expect("cos t > 0 for t < 1");
    // sin t > 0; if the parts don't separate, 0 within their errors
    let mut sv = sp.sub(&sn).unwrap_or(Fx { x: vec![0; l + 1], err: sp.err.saturating_add(sn.err) });
    for _ in 0..s {
        let ns = sv.mul(&c).mul_u64(2);
        let s2 = sv.mul(&sv).mul_u64(2);
        let mut nc = Fx::int(1, l);
        sub_in(&mut nc.x, &s2.x);
        nc.err = s2.err;
        sv = ns;
        c = nc;
    }
    (c, sv)
}

// ------------------------------------------------------------------ float

/// A float m 2^e (m on L limbs, top bit set) within err 2^e.
#[derive(Clone, Debug)]
pub struct G {
    pub m: Vec<u64>,
    pub e: i64,
    pub err: u128,
}

impl G {
    /// From a fixed-point value (nonzero, above its error).
    pub fn from_fx(f: &Fx) -> Option<G> {
        let l = f.l();
        let n = f.x.len();
        let top = (0..n).rev().find(|&i| f.x[i] != 0)?;
        let lz = f.x[top].leading_zeros();
        // the bit position of the top bit, counted from the bottom of x
        let topbit = 64 * top as i64 + 63 - lz as i64;
        // keep L limbs: shift so that topbit lands at 64 L - 1
        let shift = topbit - (64 * l as i64 - 1); // right shift if positive
        let mut m = vec![0u64; l];
        let mut err = f.err;
        if shift >= 0 {
            let fs = Fx { x: f.x.clone(), err: 0 }.shr(shift as u32);
            m.copy_from_slice(&fs.x[..l]);
            err = (err >> (shift as u32).min(127)) + 2;
        } else {
            let sh = (-shift) as u32;
            // left shift by sh (< 64 L)
            let (q, r) = ((sh / 64) as usize, sh % 64);
            for i in (0..l).rev() {
                let lo = if i >= q { f.x[i - q] } else { 0 };
                let lo2 = if i > q { f.x[i - q - 1] } else { 0 };
                m[i] = if r == 0 { lo } else { (lo << r) | (lo2 >> (64 - r)) };
            }
            if sh > 100 {
                return None;
            }
            err = err.checked_mul(1u128 << sh)?;
        }
        let e = -(64 * l as i64) + shift;
        if err >= 1u128 << 100 {
            return None;
        }
        Some(G { m, e, err })
    }

    fn l(&self) -> usize {
        self.m.len()
    }

    pub fn mul(&self, o: &G) -> G {
        let l = self.l();
        let p = mul_full(&self.m, &o.m);
        let topset = p[2 * l - 1] >> 63 == 1;
        let s: u32 = if topset { 64 * l as u32 } else { 64 * l as u32 - 1 };
        let mut m = vec![0u64; l];
        if topset {
            m.copy_from_slice(&p[l..]);
        } else {
            for i in 0..l {
                m[i] = (p[l + i] << 1) | (p[l + i - 1] >> 63);
            }
        }
        // (ea Mb + eb Ma + ea eb) / 2^s: M < (top limb + 1) 2^(64 (L-1))
        let sh = s - 64 * (l as u32 - 1);
        let ea = scale_err(self.err, o.m[l - 1] as u128 + 1, sh);
        let eb = scale_err(o.err, self.m[l - 1] as u128 + 1, sh);
        let err = ea.saturating_add(eb).saturating_add(1).saturating_add(1);
        G { m, e: self.e + o.e + s as i64, err }
    }

    pub fn mul_2exp(&self, k: i64) -> G {
        G { e: self.e + k, ..self.clone() }
    }

    /// The value in fixed point at scale 2^-g as a BigInt, with its error
    /// in units of 2^-g (rounded up).
    pub fn to_fixed(&self, g: i64) -> Option<(BigInt, u128)> {
        let mut v = BigInt::zero();
        for &limb in self.m.iter().rev() {
            v = (v << 64u32) + BigInt::from(limb);
        }
        let s = self.e + g;
        if s >= 0 {
            return Some((v << s as u64, self.err.checked_mul(1u128.checked_shl(s as u32)?)?));
        }
        let t = (-s) as u64;
        let q = &v >> t;
        let exact = v.trailing_zeros().unwrap_or(0) >= t;
        let err = (self.err >> (t.min(127) as u32)) + 1 + (!exact) as u128;
        Some((q, err))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exp_sincos_enclose() {
        for l in [3usize, 8, 20] {
            let prec = 64 * l as u64;
            for (p, q) in [(1i64, 3i64), (7, 10), (11, 10), (1, 1000), (4, 5)] {
                let x = Ball::from_rational(&BigInt::from(p), &BigInt::from(q), prec + 64);
                let r = Fx::from_ball(&x, l).unwrap();
                let check = |got: &Fx, want: Ball, what: &str| {
                    let (w, _) = want.to_fixed(64 * l as i64).unwrap();
                    let mut g = BigInt::zero();
                    for &limb in got.x.iter().rev() {
                        g = (g << 64u32) + BigInt::from(limb);
                    }
                    let d = (g - w).abs();
                    assert!(d <= BigInt::from(got.err) + BigInt::from(1), "{what} {p}/{q} l={l}: {d} > {}", got.err);
                    assert!(got.err < 1 << 40, "{what}: loose {}", got.err);
                };
                if 10 * p < 11 * q {
                    check(&exp(&r), x.exp(prec + 64).unwrap(), "exp");
                }
                if 10 * p <= 8 * q {
                    let (c, s) = sincos(&r);
                    check(&c, x.cos(prec + 64).unwrap(), "cos");
                    check(&s, x.sin(prec + 64).unwrap(), "sin");
                }
            }
        }
    }

    #[test]
    fn float_mul_encloses() {
        let l = 4;
        let a = Fx::from_ball(&Ball::from_rational(&BigInt::from(5), &BigInt::from(3), 400), l).unwrap();
        let b = Fx::from_ball(&Ball::from_rational(&BigInt::from(7), &BigInt::from(9), 400), l).unwrap();
        let p = G::from_fx(&a).unwrap().mul(&G::from_fx(&b).unwrap());
        let (v, e) = p.to_fixed(64 * l as i64).unwrap();
        let want = Ball::from_rational(&BigInt::from(35), &BigInt::from(27), 400).to_fixed(64 * l as i64).unwrap().0;
        assert!((v - want).abs() <= BigInt::from(e) + BigInt::from(1));
    }
}
