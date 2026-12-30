//! Fixed-width 256-bit unsigned integers (`U256`) and 192/256-bit Montgomery
//! contexts (`Mont192`, `Mont256`), enabling discrete logarithms well past 192
//! bits without heap allocation in hot loops.
//!
//! On 64-bit native targets, CIOS Montgomery multiplication uses 64-bit limbs
//! (`u64 * u64 -> u128`). On `wasm32`, CIOS uses 32-bit limbs (`u32 * u32 -> u64`),
//! matching WebAssembly's native `i64.mul` without 128-bit emulation overhead.

use super::descent::SplitMix64;
use super::modarith::{inv_mod_big, kronecker, ModRing, Mont128, Mont64};
use sagebrush_bigint::BigUint;
use std::cmp::Ordering;
use std::fmt;

/// Little-endian 256-bit unsigned integer (`limbs[0]` is least significant).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct U256(pub [u64; 4]);

impl U256 {
    pub const ZERO: U256 = U256([0, 0, 0, 0]);
    pub const ONE: U256 = U256([1, 0, 0, 0]);
    pub const MAX: U256 = U256([u64::MAX; 4]);

    #[inline]
    pub const fn from_u64(v: u64) -> Self {
        U256([v, 0, 0, 0])
    }

    #[inline]
    pub const fn from_u128(v: u128) -> Self {
        U256([v as u64, (v >> 64) as u64, 0, 0])
    }

    #[inline]
    pub const fn to_u64(self) -> Option<u64> {
        if self.0[1] == 0 && self.0[2] == 0 && self.0[3] == 0 {
            Some(self.0[0])
        } else {
            None
        }
    }

    #[inline]
    pub const fn to_u128(self) -> Option<u128> {
        if self.0[2] == 0 && self.0[3] == 0 {
            Some((self.0[0] as u128) | ((self.0[1] as u128) << 64))
        } else {
            None
        }
    }

    #[inline]
    pub const fn fits_192(self) -> bool {
        self.0[3] == 0
    }

    pub fn from_biguint(b: &BigUint) -> Option<Self> {
        if b.bits() > 256 {
            return None;
        }
        let mut limbs = [0u64; 4];
        for (slot, d) in limbs.iter_mut().zip(b.to_u64_digits()) {
            *slot = d;
        }
        Some(U256(limbs))
    }

    pub fn to_biguint(self) -> BigUint {
        BigUint::from_slice_u64(&self.0)
    }

    #[inline]
    pub const fn is_zero(self) -> bool {
        (self.0[0] | self.0[1] | self.0[2] | self.0[3]) == 0
    }

    #[inline]
    pub const fn is_one(self) -> bool {
        self.0[0] == 1 && (self.0[1] | self.0[2] | self.0[3]) == 0
    }

    #[inline]
    pub const fn is_even(self) -> bool {
        (self.0[0] & 1) == 0
    }

    #[inline]
    pub const fn is_odd(self) -> bool {
        (self.0[0] & 1) == 1
    }

    #[inline]
    pub const fn bits(self) -> u32 {
        if self.0[3] != 0 {
            256 - self.0[3].leading_zeros()
        } else if self.0[2] != 0 {
            192 - self.0[2].leading_zeros()
        } else if self.0[1] != 0 {
            128 - self.0[1].leading_zeros()
        } else {
            64 - self.0[0].leading_zeros()
        }
    }

    #[inline]
    pub const fn bit(self, i: u32) -> bool {
        if i >= 256 {
            return false;
        }
        let limb = (i >> 6) as usize;
        ((self.0[limb] >> (i & 63)) & 1) != 0
    }

    #[inline]
    pub const fn trailing_zeros(self) -> u32 {
        if self.0[0] != 0 {
            self.0[0].trailing_zeros()
        } else if self.0[1] != 0 {
            64 + self.0[1].trailing_zeros()
        } else if self.0[2] != 0 {
            128 + self.0[2].trailing_zeros()
        } else if self.0[3] != 0 {
            192 + self.0[3].trailing_zeros()
        } else {
            256
        }
    }

    #[inline]
    pub const fn add_carry(self, rhs: U256) -> (U256, bool) {
        let (l0, c0) = self.0[0].overflowing_add(rhs.0[0]);
        let (t1, c1a) = self.0[1].overflowing_add(rhs.0[1]);
        let (l1, c1b) = t1.overflowing_add(c0 as u64);
        let c1 = c1a | c1b;
        let (t2, c2a) = self.0[2].overflowing_add(rhs.0[2]);
        let (l2, c2b) = t2.overflowing_add(c1 as u64);
        let c2 = c2a | c2b;
        let (t3, c3a) = self.0[3].overflowing_add(rhs.0[3]);
        let (l3, c3b) = t3.overflowing_add(c2 as u64);
        (U256([l0, l1, l2, l3]), c3a | c3b)
    }

    #[inline]
    pub const fn wrapping_add(self, rhs: U256) -> U256 {
        self.add_carry(rhs).0
    }

    #[inline]
    pub const fn checked_add(self, rhs: U256) -> Option<U256> {
        let (v, c) = self.add_carry(rhs);
        if c { None } else { Some(v) }
    }

    #[inline]
    pub const fn sub_borrow(self, rhs: U256) -> (U256, bool) {
        let (l0, b0) = self.0[0].overflowing_sub(rhs.0[0]);
        let (t1, b1a) = self.0[1].overflowing_sub(rhs.0[1]);
        let (l1, b1b) = t1.overflowing_sub(b0 as u64);
        let b1 = b1a | b1b;
        let (t2, b2a) = self.0[2].overflowing_sub(rhs.0[2]);
        let (l2, b2b) = t2.overflowing_sub(b1 as u64);
        let b2 = b2a | b2b;
        let (t3, b3a) = self.0[3].overflowing_sub(rhs.0[3]);
        let (l3, b3b) = t3.overflowing_sub(b2 as u64);
        (U256([l0, l1, l2, l3]), b3a | b3b)
    }

    #[inline]
    pub const fn wrapping_sub(self, rhs: U256) -> U256 {
        self.sub_borrow(rhs).0
    }

    #[inline]
    pub fn abs_diff(self, rhs: U256) -> U256 {
        if self >= rhs {
            self.wrapping_sub(rhs)
        } else {
            rhs.wrapping_sub(self)
        }
    }

    #[inline]
    pub const fn shl1(self) -> (U256, bool) {
        let carry = (self.0[3] >> 63) != 0;
        let l3 = (self.0[3] << 1) | (self.0[2] >> 63);
        let l2 = (self.0[2] << 1) | (self.0[1] >> 63);
        let l1 = (self.0[1] << 1) | (self.0[0] >> 63);
        let l0 = self.0[0] << 1;
        (U256([l0, l1, l2, l3]), carry)
    }

    #[inline]
    pub const fn shr1(self) -> U256 {
        let l0 = (self.0[0] >> 1) | (self.0[1] << 63);
        let l1 = (self.0[1] >> 1) | (self.0[2] << 63);
        let l2 = (self.0[2] >> 1) | (self.0[3] << 63);
        let l3 = self.0[3] >> 1;
        U256([l0, l1, l2, l3])
    }

    #[inline]
    pub const fn shl(self, k: u32) -> U256 {
        if k == 0 {
            return self;
        }
        if k >= 256 {
            return U256::ZERO;
        }
        let ws = (k >> 6) as usize;
        let bs = k & 63;
        let mut out = [0u64; 4];
        if bs == 0 {
            let mut i = ws;
            while i < 4 {
                out[i] = self.0[i - ws];
                i += 1;
            }
        } else {
            let mut i = ws;
            while i < 4 {
                out[i] = self.0[i - ws] << bs;
                if i > ws {
                    out[i] |= self.0[i - ws - 1] >> (64 - bs);
                }
                i += 1;
            }
        }
        U256(out)
    }

    #[inline]
    pub const fn shr(self, k: u32) -> U256 {
        if k == 0 {
            return self;
        }
        if k >= 256 {
            return U256::ZERO;
        }
        let ws = (k >> 6) as usize;
        let bs = k & 63;
        let mut out = [0u64; 4];
        if bs == 0 {
            let mut i = 0;
            while i + ws < 4 {
                out[i] = self.0[i + ws];
                i += 1;
            }
        } else {
            let mut i = 0;
            while i + ws < 4 {
                out[i] = self.0[i + ws] >> bs;
                if i + ws + 1 < 4 {
                    out[i] |= self.0[i + ws + 1] << (64 - bs);
                }
                i += 1;
            }
        }
        U256(out)
    }

    /// `self * rhs` returning `(low_256, carry_u64)`.
    #[inline]
    pub const fn mul_u64(self, rhs: u64) -> (U256, u64) {
        let r = rhs as u128;
        let p0 = (self.0[0] as u128) * r;
        let p1 = (self.0[1] as u128) * r + (p0 >> 64);
        let p2 = (self.0[2] as u128) * r + (p1 >> 64);
        let p3 = (self.0[3] as u128) * r + (p2 >> 64);
        (
            U256([p0 as u64, p1 as u64, p2 as u64, p3 as u64]),
            (p3 >> 64) as u64,
        )
    }

    /// Checked 256×256 -> 256 multiplication.
    pub fn checked_mul(self, rhs: U256) -> Option<U256> {
        let mut out = [0u64; 4];
        for i in 0..4 {
            let ai = self.0[i] as u128;
            if ai == 0 {
                continue;
            }
            let mut carry = 0u128;
            for j in 0..4 {
                let bj = rhs.0[j] as u128;
                if i + j < 4 {
                    let p = ai * bj + (out[i + j] as u128) + carry;
                    out[i + j] = p as u64;
                    carry = p >> 64;
                } else if bj != 0 || carry != 0 {
                    return None;
                }
            }
            if carry != 0 {
                return None;
            }
        }
        Some(U256(out))
    }

    pub fn checked_pow_u32(self, mut exp: u32) -> Option<U256> {
        let mut acc = U256::ONE;
        let mut base = self;
        while exp > 0 {
            if exp & 1 == 1 {
                acc = acc.checked_mul(base)?;
            }
            exp >>= 1;
            if exp > 0 {
                base = base.checked_mul(base)?;
            }
        }
        Some(acc)
    }

    /// Remainder `self % d` for `d > 0` in 4 `u128` reductions.
    #[inline]
    pub const fn rem_u64(self, d: u64) -> u64 {
        let d128 = d as u128;
        let mut rem = (self.0[3] as u128) % d128;
        rem = ((rem << 64) | (self.0[2] as u128)) % d128;
        rem = ((rem << 64) | (self.0[1] as u128)) % d128;
        rem = ((rem << 64) | (self.0[0] as u128)) % d128;
        rem as u64
    }

    /// `(self / d, self % d)` for `d > 0`.
    #[inline]
    pub const fn div_rem_u64(self, d: u64) -> (U256, u64) {
        let d128 = d as u128;
        let mut rem = 0u128;
        let mut q = [0u64; 4];
        let mut i = 4usize;
        while i > 0 {
            i -= 1;
            let cur = (rem << 64) | (self.0[i] as u128);
            q[i] = (cur / d128) as u64;
            rem = cur % d128;
        }
        (U256(q), rem as u64)
    }

    /// `(self / d, self % d)` for any nonzero `d: U256`.
    pub fn div_rem(self, d: U256) -> (U256, U256) {
        assert!(!d.is_zero(), "U256 division by zero");
        if self < d {
            return (U256::ZERO, self);
        }
        if let Some(d64) = d.to_u64() {
            let (q, r) = self.div_rem_u64(d64);
            return (q, U256::from_u64(r));
        }
        if let (Some(a128), Some(d128)) = (self.to_u128(), d.to_u128()) {
            return (U256::from_u128(a128 / d128), U256::from_u128(a128 % d128));
        }
        let shift = self.bits() - d.bits();
        let mut rem = self;
        let mut div = d.shl(shift);
        let mut q = U256::ZERO;
        let mut i = shift + 1;
        while i > 0 {
            i -= 1;
            if rem >= div {
                rem = rem.wrapping_sub(div);
                q.0[(i >> 6) as usize] |= 1u64 << (i & 63);
            }
            div = div.shr1();
        }
        (q, rem)
    }

    #[allow(clippy::should_implement_trait)]
    #[inline]
    pub fn rem(self, d: U256) -> U256 {
        self.div_rem(d).1
    }

    #[allow(clippy::should_implement_trait)]
    #[inline]
    pub fn div(self, d: U256) -> U256 {
        self.div_rem(d).0
    }

    /// Binary GCD (Stein's algorithm), division-free.
    pub fn gcd(mut self, mut rhs: U256) -> U256 {
        if self.is_zero() {
            return rhs;
        }
        if rhs.is_zero() {
            return self;
        }
        let tz = self.trailing_zeros().min(rhs.trailing_zeros());
        self = self.shr(self.trailing_zeros());
        loop {
            rhs = rhs.shr(rhs.trailing_zeros());
            if self > rhs {
                std::mem::swap(&mut self, &mut rhs);
            }
            rhs = rhs.wrapping_sub(self);
            if rhs.is_zero() {
                return self.shl(tz);
            }
        }
    }

    /// Floor integer square root.
    pub fn isqrt(self) -> U256 {
        if let Some(v) = self.to_u128() {
            return U256::from_u128(super::modarith::isqrt_u128(v));
        }
        let b = self.bits();
        let mut x = U256::ONE.shl(b.div_ceil(2));
        loop {
            let q = self.div(x);
            let (sum, carry) = x.add_carry(q);
            let mut y = sum.shr1();
            if carry {
                y.0[3] |= 1u64 << 63;
            }
            if y >= x {
                break;
            }
            x = y;
        }
        while x.checked_mul(x).is_none_or(|v| v > self) {
            x = x.wrapping_sub(U256::ONE);
        }
        while x
            .checked_add(U256::ONE)
            .and_then(|xp| xp.checked_mul(xp))
            .is_some_and(|v| v <= self)
        {
            x = x.wrapping_add(U256::ONE);
        }
        x
    }

    #[inline]
    pub fn add_mod(self, rhs: U256, m: U256) -> U256 {
        let a = if self >= m { self.rem(m) } else { self };
        let b = if rhs >= m { rhs.rem(m) } else { rhs };
        let (s, c) = a.add_carry(b);
        if c || s >= m {
            s.wrapping_sub(m)
        } else {
            s
        }
    }

    #[inline]
    pub fn sub_mod(self, rhs: U256, m: U256) -> U256 {
        let a = if self >= m { self.rem(m) } else { self };
        let b = if rhs >= m { rhs.rem(m) } else { rhs };
        if a >= b {
            a.wrapping_sub(b)
        } else {
            a.wrapping_sub(b).wrapping_add(m)
        }
    }

    /// `self * rhs mod m` for any `m >= 1`.
    pub fn mul_mod(self, rhs: U256, m: U256) -> U256 {
        if m.is_one() {
            return U256::ZERO;
        }
        if let Some(m64) = m.to_u64() {
            return U256::from_u64(super::modarith::mulmod_u64(
                self.rem_u64(m64),
                rhs.rem_u64(m64),
                m64,
            ));
        }
        if let Some(m128) = m.to_u128() {
            return U256::from_u128(super::modarith::mulmod_u128(
                self.rem(m).to_u128().unwrap(),
                rhs.rem(m).to_u128().unwrap(),
                m128,
            ));
        }
        if m.is_odd() {
            if m.fits_192() {
                let mont = Mont192::new(m);
                return mont.from_mont(mont.mul(mont.to_mont(self), mont.to_mont(rhs)));
            } else {
                let mont = Mont256::new(m);
                return mont.from_mont(mont.mul(mont.to_mont(self), mont.to_mont(rhs)));
            }
        }
        // Even modulus fallback: shift-add.
        let mut a = self.rem(m);
        let b = rhs.rem(m);
        let mut acc = U256::ZERO;
        let nb = b.bits();
        for i in 0..nb {
            if b.bit(i) {
                acc = acc.add_mod(a, m);
            }
            a = a.add_mod(a, m);
        }
        acc
    }

    /// `self^exp mod m` for any `m >= 1`, dispatching to the narrowest Montgomery ring.
    pub fn pow_mod(self, exp: U256, m: U256) -> U256 {
        if m.is_one() {
            return U256::ZERO;
        }
        if m.is_odd() {
            if let Some(m64) = m.to_u64() {
                let mont = Mont64::new(m64);
                let mut acc = mont.one;
                let mut b = mont.to_mont(self.rem_u64(m64));
                let nb = exp.bits();
                for i in 0..nb {
                    if exp.bit(i) {
                        acc = mont.mul(acc, b);
                    }
                    b = mont.mul(b, b);
                }
                return U256::from_u64(mont.from_mont(acc));
            }
            if let Some(m128) = m.to_u128() {
                let mont = Mont128::new(m128);
                let mut acc = mont.one;
                let mut b = mont.to_mont(self.rem(m).to_u128().unwrap());
                let nb = exp.bits();
                for i in 0..nb {
                    if exp.bit(i) {
                        acc = mont.mul(acc, b);
                    }
                    b = mont.mul(b, b);
                }
                return U256::from_u128(mont.from_mont(acc));
            }
            if m.fits_192() {
                let mont = Mont192::new(m);
                return mont.from_mont(mont.pow(mont.to_mont(self), exp));
            } else {
                let mont = Mont256::new(m);
                return mont.from_mont(mont.pow(mont.to_mont(self), exp));
            }
        }
        let mut acc = U256::ONE;
        let mut b = self.rem(m);
        let nb = exp.bits();
        for i in 0..nb {
            if exp.bit(i) {
                acc = acc.mul_mod(b, m);
            }
            b = b.mul_mod(b, m);
        }
        acc
    }

    /// Modular inverse `self^{-1} mod m`, or `None` if `gcd(self, m) != 1`.
    pub fn inv_mod(self, m: U256) -> Option<U256> {
        if m.is_zero() {
            return None;
        }
        if m.is_one() {
            return Some(U256::ZERO);
        }
        let a = self.rem(m);
        if a.is_zero() {
            return None;
        }
        if let Some(m64) = m.to_u64() {
            return super::modarith::inv_mod_u64(a.0[0], m64).map(U256::from_u64);
        }
        if let Some(m128) = m.to_u128() {
            if m128 < (1u128 << 127) {
                return super::modarith::inv_mod_u128(a.to_u128().unwrap(), m128)
                    .map(U256::from_u128);
            }
        }
        if m.is_odd() {
            // Binary extended GCD for odd m (division-free).
            let mut u = a;
            let mut v = m;
            let mut x1 = U256::ONE;
            let mut x2 = U256::ZERO;
            let div2_mod = |x: U256, m: U256| -> U256 {
                if x.is_even() {
                    x.shr1()
                } else {
                    let (s, c) = x.add_carry(m);
                    let mut r = s.shr1();
                    if c {
                        r.0[3] |= 1u64 << 63;
                    }
                    r
                }
            };
            while !u.is_one() && !v.is_one() {
                while u.is_even() {
                    u = u.shr1();
                    x1 = div2_mod(x1, m);
                }
                while v.is_even() {
                    v = v.shr1();
                    x2 = div2_mod(x2, m);
                }
                if u >= v {
                    u = u.wrapping_sub(v);
                    x1 = x1.sub_mod(x2, m);
                } else {
                    v = v.wrapping_sub(u);
                    x2 = x2.sub_mod(x1, m);
                }
                if u.is_zero() || v.is_zero() {
                    return None;
                }
            }
            return if u.is_one() { Some(x1) } else { Some(x2) };
        }
        // Even m fallback via BigUint EEA.
        inv_mod_big(&a.to_biguint(), &m.to_biguint()).and_then(|v| U256::from_biguint(&v))
    }

    /// Random uniform value in `[0, self)` from `SplitMix64`.
    pub fn random_below(self, rng: &mut SplitMix64) -> U256 {
        let bits = self.bits();
        if bits <= 64 {
            return U256::from_u64(rng.next_u64() % self.0[0]);
        }
        if bits <= 128 {
            return U256::from_u128(rng.next_u128() % self.to_u128().unwrap());
        }
        let nlimbs = bits.div_ceil(64) as usize;
        let top_bits = bits - ((nlimbs as u32 - 1) * 64);
        let top_mask = if top_bits == 64 {
            u64::MAX
        } else {
            (1u64 << top_bits) - 1
        };
        loop {
            let mut limbs = [0u64; 4];
            for slot in limbs.iter_mut().take(nlimbs) {
                *slot = rng.next_u64();
            }
            limbs[nlimbs - 1] &= top_mask;
            let cand = U256(limbs);
            if cand < self {
                return cand;
            }
        }
    }
}

impl Ord for U256 {
    #[inline]
    fn cmp(&self, other: &Self) -> Ordering {
        self.0[3]
            .cmp(&other.0[3])
            .then_with(|| self.0[2].cmp(&other.0[2]))
            .then_with(|| self.0[1].cmp(&other.0[1]))
            .then_with(|| self.0[0].cmp(&other.0[0]))
    }
}

impl PartialOrd for U256 {
    #[inline]
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl From<u64> for U256 {
    #[inline]
    fn from(v: u64) -> Self {
        U256::from_u64(v)
    }
}

impl From<u128> for U256 {
    #[inline]
    fn from(v: u128) -> Self {
        U256::from_u128(v)
    }
}

impl From<U256> for BigUint {
    #[inline]
    fn from(v: U256) -> Self {
        v.to_biguint()
    }
}

impl fmt::Display for U256 {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.to_biguint())
    }
}

/// Kronecker symbol `(a | n)` for small signed `a` (`|a| < 2^62`) and odd `n: U256`.
pub fn kronecker_i64_u256(mut a: i64, n: U256) -> i32 {
    if n.is_zero() {
        return if a == 1 || a == -1 { 1 } else { 0 };
    }
    if n.is_one() {
        return 1;
    }
    if n.is_even() {
        // Fallback for even n (only odd primes are passed in practice).
        if let Some(n64) = n.to_u64() {
            return kronecker(a, n64);
        }
        return 0;
    }
    if a == 0 {
        return 0;
    }
    const TAB2: [i32; 8] = [0, 1, 0, -1, 0, -1, 0, 1];
    let n_lo = n.0[0];
    let mut k = 1i32;
    if a < 0 {
        if (n_lo & 3) == 3 {
            k = -k;
        }
        a = -a;
    }
    let mut au = a as u64;
    while (au & 1) == 0 {
        au >>= 1;
        k *= TAB2[(n_lo & 7) as usize];
    }
    if au == 1 {
        return k;
    }
    if (au & 3) == 3 && (n_lo & 3) == 3 {
        k = -k;
    }
    let n_mod_a = n.rem_u64(au);
    k * kronecker(n_mod_a as i64, au)
}

/// Square root of `n` modulo odd prime `p: U256` via Tonelli–Shanks.
pub fn tonelli_shanks_u256(n: U256, p: U256) -> Option<U256> {
    if let Some(p128) = p.to_u128() {
        if p128 < (1u128 << 127) {
            return super::modarith::tonelli_shanks_u128(n.rem(p).to_u128().unwrap(), p128)
                .map(U256::from_u128);
        }
    }
    let n = n.rem(p);
    if n.is_zero() {
        return Some(U256::ZERO);
    }
    let pm1 = p.wrapping_sub(U256::ONE);
    let half = pm1.shr1();
    if n.pow_mod(half, p) != U256::ONE {
        return None;
    }
    if (p.0[0] & 3) == 3 {
        // (p + 1) / 4
        let (p1, c) = p.add_carry(U256::ONE);
        let mut exp = p1.shr(2);
        if c {
            exp.0[3] |= 1u64 << 62;
        }
        return Some(n.pow_mod(exp, p));
    }
    let s = pm1.trailing_zeros();
    let q = pm1.shr(s);
    // Find non-residue z
    let mut z = U256::from_u64(2);
    while z.pow_mod(half, p) != pm1 {
        z = z.wrapping_add(U256::ONE);
    }
    let mut m = s;
    let mut c = z.pow_mod(q, p);
    let mut t = n.pow_mod(q, p);
    let q_plus1_div2 = q.wrapping_add(U256::ONE).shr1();
    let mut r = n.pow_mod(q_plus1_div2, p);
    loop {
        if t.is_one() {
            return Some(r);
        }
        let mut i = 0u32;
        let mut t2 = t;
        while !t2.is_one() {
            t2 = t2.mul_mod(t2, p);
            i += 1;
            if i == m {
                return None;
            }
        }
        let b = c.pow_mod(U256::ONE.shl(m - i - 1), p);
        m = i;
        c = b.mul_mod(b, p);
        t = t.mul_mod(c, p);
        r = r.mul_mod(b, p);
    }
}

// --- Const-generic CIOS Montgomery multiplication (64-bit native, 32-bit wasm32) ---

#[inline]
fn sub_limbs_assign<const N: usize>(a: &mut [u64; N], b: &[u64; N]) {
    let mut borrow = 0u64;
    let mut i = 0;
    while i < N {
        let (t, b1) = a[i].overflowing_sub(b[i]);
        let (r, b2) = t.overflowing_sub(borrow);
        a[i] = r;
        borrow = (b1 | b2) as u64;
        i += 1;
    }
}

/// Branchless modular addition on `N` 64-bit limbs: computes `sum = a + b` and
/// `diff = sum - m` unconditionally, then selects via bitmask (eliminates 50%
/// unpredictable branch mispredictions in sparse CG matvecs).
#[inline]
fn add_mod_limbs<const N: usize>(a: [u64; N], b: [u64; N], m: [u64; N]) -> [u64; N] {
    let mut sum = [0u64; N];
    let mut carry = 0u64;
    let mut i = 0;
    while i < N {
        let (t, c1) = a[i].overflowing_add(b[i]);
        let (r, c2) = t.overflowing_add(carry);
        sum[i] = r;
        carry = (c1 | c2) as u64;
        i += 1;
    }
    let mut diff = [0u64; N];
    let mut borrow = 0u64;
    let mut i = 0;
    while i < N {
        let (t, b1) = sum[i].overflowing_sub(m[i]);
        let (r, b2) = t.overflowing_sub(borrow);
        diff[i] = r;
        borrow = (b1 | b2) as u64;
        i += 1;
    }
    // Use diff iff carry == 1 or borrow == 0 (i.e. a + b >= m).
    let use_diff = (carry | (borrow ^ 1)) & 1;
    let mask = 0u64.wrapping_sub(use_diff);
    let mut out = [0u64; N];
    let mut i = 0;
    while i < N {
        out[i] = (diff[i] & mask) | (sum[i] & !mask);
        i += 1;
    }
    out
}

/// Branchless modular subtraction on `N` 64-bit limbs.
#[inline]
fn sub_mod_limbs<const N: usize>(a: [u64; N], b: [u64; N], m: [u64; N]) -> [u64; N] {
    let mut out = [0u64; N];
    let mut borrow = 0u64;
    let mut i = 0;
    while i < N {
        let (t, b1) = a[i].overflowing_sub(b[i]);
        let (r, b2) = t.overflowing_sub(borrow);
        out[i] = r;
        borrow = (b1 | b2) as u64;
        i += 1;
    }
    let mask = 0u64.wrapping_sub(borrow);
    let mut carry = 0u64;
    let mut i = 0;
    while i < N {
        let (t, c1) = out[i].overflowing_add(m[i] & mask);
        let (r, c2) = t.overflowing_add(carry);
        out[i] = r;
        carry = (c1 | c2) as u64;
        i += 1;
    }
    out
}

#[inline]
fn neg_mod_limbs<const N: usize>(a: [u64; N], m: [u64; N]) -> [u64; N] {
    let mut z = 0u64;
    let mut i = 0;
    while i < N {
        z |= a[i];
        i += 1;
    }
    if z == 0 {
        return [0u64; N];
    }
    let mut out = m;
    sub_limbs_assign(&mut out, &a);
    out
}

#[cfg(not(target_arch = "wasm32"))]
#[inline]
fn cios_mul<const N: usize>(a: [u64; N], b: [u64; N], m: [u64; N], n0inv: u64) -> [u64; N] {
    let mut t = [0u64; N];
    let mut t_hi = 0u64;
    let mut i = 0;
    while i < N {
        let ai = a[i] as u128;
        let mut carry = 0u128;
        let mut j = 0;
        while j < N {
            let p = ai * (b[j] as u128) + (t[j] as u128) + carry;
            t[j] = p as u64;
            carry = p >> 64;
            j += 1;
        }
        let sum_hi = (t_hi as u128) + carry;
        t_hi = sum_hi as u64;
        let t_hi2 = (sum_hi >> 64) as u64;

        let k = t[0].wrapping_mul(n0inv) as u128;
        let mut carry = (k * (m[0] as u128) + (t[0] as u128)) >> 64;
        let mut j = 1;
        while j < N {
            let p = k * (m[j] as u128) + (t[j] as u128) + carry;
            t[j - 1] = p as u64;
            carry = p >> 64;
            j += 1;
        }
        let sum_hi = (t_hi as u128) + carry;
        t[N - 1] = sum_hi as u64;
        t_hi = t_hi2 + (sum_hi >> 64) as u64;
        i += 1;
    }
    let mut diff = [0u64; N];
    let mut borrow = 0u64;
    let mut j = 0;
    while j < N {
        let (d, b1) = t[j].overflowing_sub(m[j]);
        let (r, b2) = d.overflowing_sub(borrow);
        diff[j] = r;
        borrow = (b1 | b2) as u64;
        j += 1;
    }
    let use_diff = ((t_hi != 0) as u64) | (borrow ^ 1);
    let mask = 0u64.wrapping_sub(use_diff);
    let mut j = 0;
    while j < N {
        t[j] = (diff[j] & mask) | (t[j] & !mask);
        j += 1;
    }
    t
}

/// 32-bit-limb CIOS for `wasm32`, using native 32×32→64 `i64.mul` without
/// software 128-bit emulation.
#[cfg(target_arch = "wasm32")]
#[inline]
fn cios_mul_u32<const N32: usize>(
    a: [u32; N32],
    b: [u32; N32],
    m: [u32; N32],
    n0inv32: u32,
) -> [u32; N32] {
    let mut t = [0u32; N32];
    let mut t_hi = 0u32;
    let mut i = 0;
    while i < N32 {
        let ai = a[i] as u64;
        let mut carry = 0u64;
        let mut j = 0;
        while j < N32 {
            let p = ai * (b[j] as u64) + (t[j] as u64) + carry;
            t[j] = p as u32;
            carry = p >> 32;
            j += 1;
        }
        let sum_hi = (t_hi as u64) + carry;
        t_hi = sum_hi as u32;
        let t_hi2 = (sum_hi >> 32) as u32;

        let k = t[0].wrapping_mul(n0inv32) as u64;
        let mut carry = (k * (m[0] as u64) + (t[0] as u64)) >> 32;
        let mut j = 1;
        while j < N32 {
            let p = k * (m[j] as u64) + (t[j] as u64) + carry;
            t[j - 1] = p as u32;
            carry = p >> 32;
            j += 1;
        }
        let sum_hi = (t_hi as u64) + carry;
        t[N32 - 1] = sum_hi as u32;
        t_hi = t_hi2 + (sum_hi >> 32) as u32;
        i += 1;
    }
    let mut diff = [0u32; N32];
    let mut borrow = 0u32;
    let mut j = 0;
    while j < N32 {
        let (d, b1) = t[j].overflowing_sub(m[j]);
        let (r, b2) = d.overflowing_sub(borrow);
        diff[j] = r;
        borrow = (b1 | b2) as u32;
        j += 1;
    }
    let use_diff = ((t_hi != 0) as u32) | (borrow ^ 1);
    let mask = 0u32.wrapping_sub(use_diff);
    let mut j = 0;
    while j < N32 {
        t[j] = (diff[j] & mask) | (t[j] & !mask);
        j += 1;
    }
    t
}

/// Compute `2^k mod m` by repeated doubling.
fn pow2_mod_u256(k: u32, m: U256) -> U256 {
    let mut r = U256::ONE;
    for _ in 0..k {
        r = r.add_mod(r, m);
    }
    r
}

fn neg_inv64(m0: u64) -> u64 {
    let mut inv = 1u64;
    for _ in 0..6 {
        inv = inv.wrapping_mul(2u64.wrapping_sub(m0.wrapping_mul(inv)));
    }
    inv.wrapping_neg()
}

/// Montgomery context for odd moduli `m < 2^192`, `R = 2^192`.
#[derive(Clone, Copy, Debug)]
pub struct Mont192 {
    pub m: [u64; 3],
    n0inv: u64,
    r2: [u64; 3],
    pub one: [u64; 3],
}

impl Mont192 {
    pub fn new(m_full: U256) -> Self {
        assert!(m_full.is_odd() && m_full.fits_192());
        let m = [m_full.0[0], m_full.0[1], m_full.0[2]];
        let n0inv = neg_inv64(m[0]);
        let r1 = pow2_mod_u256(192, m_full);
        let r2 = pow2_mod_u256(384, m_full);
        Mont192 {
            m,
            n0inv,
            r2: [r2.0[0], r2.0[1], r2.0[2]],
            one: [r1.0[0], r1.0[1], r1.0[2]],
        }
    }

    #[inline]
    pub fn modulus(&self) -> U256 {
        U256([self.m[0], self.m[1], self.m[2], 0])
    }

    #[inline]
    pub fn mul(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] {
        #[cfg(not(target_arch = "wasm32"))]
        {
            cios_mul::<3>(a, b, self.m, self.n0inv)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let a32 = [
                a[0] as u32, (a[0] >> 32) as u32,
                a[1] as u32, (a[1] >> 32) as u32,
                a[2] as u32, (a[2] >> 32) as u32,
            ];
            let b32 = [
                b[0] as u32, (b[0] >> 32) as u32,
                b[1] as u32, (b[1] >> 32) as u32,
                b[2] as u32, (b[2] >> 32) as u32,
            ];
            let m32 = [
                self.m[0] as u32, (self.m[0] >> 32) as u32,
                self.m[1] as u32, (self.m[1] >> 32) as u32,
                self.m[2] as u32, (self.m[2] >> 32) as u32,
            ];
            let r = cios_mul_u32::<6>(a32, b32, m32, self.n0inv as u32);
            [
                (r[0] as u64) | ((r[1] as u64) << 32),
                (r[2] as u64) | ((r[3] as u64) << 32),
                (r[4] as u64) | ((r[5] as u64) << 32),
            ]
        }
    }

    #[inline]
    pub fn add(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] {
        add_mod_limbs::<3>(a, b, self.m)
    }

    #[inline]
    pub fn sub(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] {
        sub_mod_limbs::<3>(a, b, self.m)
    }

    #[inline]
    pub fn neg(&self, a: [u64; 3]) -> [u64; 3] {
        neg_mod_limbs::<3>(a, self.m)
    }

    #[inline]
    pub fn to_mont(&self, a: U256) -> [u64; 3] {
        let a = if a >= self.modulus() {
            a.rem(self.modulus())
        } else {
            a
        };
        self.mul([a.0[0], a.0[1], a.0[2]], self.r2)
    }

    #[inline]
    pub fn from_mont(&self, a: [u64; 3]) -> U256 {
        let r = self.mul(a, [1, 0, 0]);
        U256([r[0], r[1], r[2], 0])
    }

    pub fn pow(&self, mut base_m: [u64; 3], exp: U256) -> [u64; 3] {
        let mut acc = self.one;
        let nb = exp.bits();
        for i in 0..nb {
            if exp.bit(i) {
                acc = self.mul(acc, base_m);
            }
            base_m = self.mul(base_m, base_m);
        }
        acc
    }
}

#[inline]
fn acc_add_limbs<const N: usize, const N1: usize>(acc: &mut [u64; N1], v: [u64; N]) {
    let mut carry = 0u64;
    let mut i = 0;
    while i < N {
        let (t, c1) = acc[i].overflowing_add(v[i]);
        let (r, c2) = t.overflowing_add(carry);
        acc[i] = r;
        carry = (c1 | c2) as u64;
        i += 1;
    }
    acc[N] = acc[N].wrapping_add(carry);
}

#[inline]
fn acc_add_scaled_limbs<const N: usize, const N1: usize>(
    acc: &mut [u64; N1],
    v: [u64; N],
    k: u32,
) {
    let k128 = k as u128;
    let mut carry = 0u128;
    let mut i = 0;
    while i < N {
        let p = (v[i] as u128) * k128 + (acc[i] as u128) + carry;
        acc[i] = p as u64;
        carry = p >> 64;
        i += 1;
    }
    acc[N] = acc[N].wrapping_add(carry as u64);
}

#[inline]
fn acc_diff_limbs<const N1: usize>(pos: [u64; N1], neg: [u64; N1]) -> ([u64; N1], bool) {
    let mut pos_ge = true;
    let mut i = N1;
    while i > 0 {
        i -= 1;
        if pos[i] != neg[i] {
            pos_ge = pos[i] > neg[i];
            break;
        }
    }
    let (hi, lo, negate) = if pos_ge {
        (pos, neg, false)
    } else {
        (neg, pos, true)
    };
    let mut out = [0u64; N1];
    let mut borrow = 0u64;
    let mut j = 0;
    while j < N1 {
        let (t, b1) = hi[j].overflowing_sub(lo[j]);
        let (r, b2) = t.overflowing_sub(borrow);
        out[j] = r;
        borrow = (b1 | b2) as u64;
        j += 1;
    }
    (out, negate)
}

impl ModRing for Mont192 {
    type Elem = [u64; 3];
    type Acc = [u64; 4];
    #[inline]
    fn zero(&self) -> [u64; 3] { [0; 3] }
    #[inline]
    fn one(&self) -> [u64; 3] { self.one }
    #[inline]
    fn acc_add(&self, acc: &mut [u64; 4], v: [u64; 3]) {
        acc_add_limbs::<3, 4>(acc, v);
    }
    #[inline]
    fn acc_add_scaled(&self, acc: &mut [u64; 4], v: [u64; 3], k: u32) {
        acc_add_scaled_limbs::<3, 4>(acc, v, k);
    }
    #[inline]
    fn acc_finish(&self, pos: [u64; 4], neg: [u64; 4]) -> [u64; 3] {
        let (d, negate) = acc_diff_limbs::<4>(pos, neg);
        let mut r = self.mul([d[0], d[1], d[2]], self.one);
        if d[3] != 0 {
            r = self.add(r, self.mul([d[3], 0, 0], self.r2));
        }
        if negate { self.neg(r) } else { r }
    }
    #[inline]
    fn to_mont_u64(&self, a: u64) -> [u64; 3] {
        self.to_mont(U256::from_u64(a))
    }
    #[inline]
    fn add(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] { Mont192::add(self, a, b) }
    #[inline]
    fn sub(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] { Mont192::sub(self, a, b) }
    #[inline]
    fn neg(&self, a: [u64; 3]) -> [u64; 3] { Mont192::neg(self, a) }
    #[inline]
    fn mul(&self, a: [u64; 3], b: [u64; 3]) -> [u64; 3] { Mont192::mul(self, a, b) }
    #[inline]
    fn inv(&self, a: [u64; 3]) -> Option<[u64; 3]> {
        let normal = self.from_mont(a);
        normal.inv_mod(self.modulus()).map(|v| self.to_mont(v))
    }
    #[inline]
    fn random_nonzero(&self, rng: &mut SplitMix64) -> [u64; 3] {
        let m = self.modulus();
        loop {
            let v = m.random_below(rng);
            if !v.is_zero() {
                return [v.0[0], v.0[1], v.0[2]];
            }
        }
    }
}

/// Montgomery context for odd moduli `m < 2^256`, `R = 2^256`.
#[derive(Clone, Copy, Debug)]
pub struct Mont256 {
    pub m: [u64; 4],
    n0inv: u64,
    r2: [u64; 4],
    pub one: [u64; 4],
}

impl Mont256 {
    pub fn new(m_full: U256) -> Self {
        assert!(m_full.is_odd());
        let m = m_full.0;
        let n0inv = neg_inv64(m[0]);
        let r1 = pow2_mod_u256(256, m_full);
        let r2 = pow2_mod_u256(512, m_full);
        Mont256 {
            m,
            n0inv,
            r2: r2.0,
            one: r1.0,
        }
    }

    #[inline]
    pub fn modulus(&self) -> U256 {
        U256(self.m)
    }

    #[inline]
    pub fn mul(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] {
        #[cfg(not(target_arch = "wasm32"))]
        {
            cios_mul::<4>(a, b, self.m, self.n0inv)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let a32 = [
                a[0] as u32, (a[0] >> 32) as u32,
                a[1] as u32, (a[1] >> 32) as u32,
                a[2] as u32, (a[2] >> 32) as u32,
                a[3] as u32, (a[3] >> 32) as u32,
            ];
            let b32 = [
                b[0] as u32, (b[0] >> 32) as u32,
                b[1] as u32, (b[1] >> 32) as u32,
                b[2] as u32, (b[2] >> 32) as u32,
                b[3] as u32, (b[3] >> 32) as u32,
            ];
            let m32 = [
                self.m[0] as u32, (self.m[0] >> 32) as u32,
                self.m[1] as u32, (self.m[1] >> 32) as u32,
                self.m[2] as u32, (self.m[2] >> 32) as u32,
                self.m[3] as u32, (self.m[3] >> 32) as u32,
            ];
            let r = cios_mul_u32::<8>(a32, b32, m32, self.n0inv as u32);
            [
                (r[0] as u64) | ((r[1] as u64) << 32),
                (r[2] as u64) | ((r[3] as u64) << 32),
                (r[4] as u64) | ((r[5] as u64) << 32),
                (r[6] as u64) | ((r[7] as u64) << 32),
            ]
        }
    }

    #[inline]
    pub fn add(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] {
        add_mod_limbs::<4>(a, b, self.m)
    }

    #[inline]
    pub fn sub(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] {
        sub_mod_limbs::<4>(a, b, self.m)
    }

    #[inline]
    pub fn neg(&self, a: [u64; 4]) -> [u64; 4] {
        neg_mod_limbs::<4>(a, self.m)
    }

    #[inline]
    pub fn to_mont(&self, a: U256) -> [u64; 4] {
        let a = if a >= self.modulus() {
            a.rem(self.modulus())
        } else {
            a
        };
        self.mul(a.0, self.r2)
    }

    #[inline]
    pub fn from_mont(&self, a: [u64; 4]) -> U256 {
        U256(self.mul(a, [1, 0, 0, 0]))
    }

    pub fn pow(&self, mut base_m: [u64; 4], exp: U256) -> [u64; 4] {
        let mut acc = self.one;
        let nb = exp.bits();
        for i in 0..nb {
            if exp.bit(i) {
                acc = self.mul(acc, base_m);
            }
            base_m = self.mul(base_m, base_m);
        }
        acc
    }
}

impl ModRing for Mont256 {
    type Elem = [u64; 4];
    type Acc = [u64; 5];
    #[inline]
    fn zero(&self) -> [u64; 4] { [0; 4] }
    #[inline]
    fn one(&self) -> [u64; 4] { self.one }
    #[inline]
    fn acc_add(&self, acc: &mut [u64; 5], v: [u64; 4]) {
        acc_add_limbs::<4, 5>(acc, v);
    }
    #[inline]
    fn acc_add_scaled(&self, acc: &mut [u64; 5], v: [u64; 4], k: u32) {
        acc_add_scaled_limbs::<4, 5>(acc, v, k);
    }
    #[inline]
    fn acc_finish(&self, pos: [u64; 5], neg: [u64; 5]) -> [u64; 4] {
        let (d, negate) = acc_diff_limbs::<5>(pos, neg);
        let mut r = self.mul([d[0], d[1], d[2], d[3]], self.one);
        if d[4] != 0 {
            r = self.add(r, self.mul([d[4], 0, 0, 0], self.r2));
        }
        if negate { self.neg(r) } else { r }
    }
    #[inline]
    fn to_mont_u64(&self, a: u64) -> [u64; 4] {
        self.to_mont(U256::from_u64(a))
    }
    #[inline]
    fn add(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] { Mont256::add(self, a, b) }
    #[inline]
    fn sub(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] { Mont256::sub(self, a, b) }
    #[inline]
    fn neg(&self, a: [u64; 4]) -> [u64; 4] { Mont256::neg(self, a) }
    #[inline]
    fn mul(&self, a: [u64; 4], b: [u64; 4]) -> [u64; 4] { Mont256::mul(self, a, b) }
    #[inline]
    fn inv(&self, a: [u64; 4]) -> Option<[u64; 4]> {
        let normal = self.from_mont(a);
        normal.inv_mod(self.modulus()).map(|v| self.to_mont(v))
    }
    #[inline]
    fn random_nonzero(&self, rng: &mut SplitMix64) -> [u64; 4] {
        let m = self.modulus();
        loop {
            let v = m.random_below(rng);
            if !v.is_zero() {
                return v.0;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rand_u256(rng: &mut SplitMix64, max_bits: u32) -> U256 {
        let mut limbs = [rng.next_u64(), rng.next_u64(), rng.next_u64(), rng.next_u64()];
        for (i, slot) in limbs.iter_mut().enumerate() {
            let lo = (i as u32) * 64;
            if lo >= max_bits {
                *slot = 0;
            } else if lo + 64 > max_bits {
                *slot &= (1u64 << (max_bits - lo)) - 1;
            }
        }
        U256(limbs)
    }

    #[test]
    fn mont192_and_mont256_match_biguint() {
        let mut rng = SplitMix64::new(12345);
        for _ in 0..500 {
            let m = U256([rng.next_u64() | 1, rng.next_u64(), rng.next_u64() | (1 << 60), 0]);
            let mont = Mont192::new(m);
            let a = rand_u256(&mut rng, 190).rem(m);
            let b = rand_u256(&mut rng, 190).rem(m);
            let got = mont.from_mont(mont.mul(mont.to_mont(a), mont.to_mont(b)));
            let want = (a.to_biguint() * b.to_biguint()) % m.to_biguint();
            assert_eq!(got.to_biguint(), want);
        }
        for _ in 0..500 {
            let m = U256([rng.next_u64() | 1, rng.next_u64(), rng.next_u64(), rng.next_u64() | (1 << 63)]);
            let mont = Mont256::new(m);
            let a = rand_u256(&mut rng, 255).rem(m);
            let b = rand_u256(&mut rng, 255).rem(m);
            let got = mont.from_mont(mont.mul(mont.to_mont(a), mont.to_mont(b)));
            let want = (a.to_biguint() * b.to_biguint()) % m.to_biguint();
            assert_eq!(got.to_biguint(), want);
        }
    }

    #[test]
    fn div_rem_gcd_inv_isqrt_pow_match_biguint() {
        let mut rng = SplitMix64::new(67890);
        for _ in 0..300 {
            let a = rand_u256(&mut rng, 240);
            let b = rand_u256(&mut rng, 180).wrapping_add(U256::ONE);
            let (q, r) = a.div_rem(b);
            assert_eq!(q.to_biguint(), a.to_biguint() / b.to_biguint());
            assert_eq!(r.to_biguint(), a.to_biguint() % b.to_biguint());

            let s = a.isqrt();
            let sb = s.to_biguint();
            assert!(&sb * &sb <= a.to_biguint());
            let sb1 = &sb + 1u32;
            assert!(&sb1 * &sb1 > a.to_biguint());
        }
        for _ in 0..200 {
            let m = U256([rng.next_u64() | 1, rng.next_u64(), rng.next_u64() | 1, 0]);
            let a = rand_u256(&mut rng, 190).rem(m);
            if let Some(inv) = a.inv_mod(m) {
                assert_eq!(a.mul_mod(inv, m), U256::ONE);
            }
            let e = rand_u256(&mut rng, 192);
            assert_eq!(
                a.pow_mod(e, m).to_biguint(),
                a.to_biguint().modpow(&e.to_biguint(), &m.to_biguint())
            );
        }
    }

    #[test]
    fn lazy_acc_matches_exact_across_rings() {
        let mut rng = SplitMix64::new(999);
        // Mont64, Mont128, Mont192, Mont256
        let m64 = Mont64::new((1u64 << 63) + 12345);
        let m128 = Mont128::new((1u128 << 127) + 9876543);
        let m192 = Mont192::new(U256([rng.next_u64() | 1, rng.next_u64(), rng.next_u64() | (1 << 62), 0]));
        let m256 = Mont256::new(U256([rng.next_u64() | 1, rng.next_u64(), rng.next_u64(), rng.next_u64() | (1 << 62)]));

        fn check_ring<R: ModRing>(ring: R, rng: &mut SplitMix64)
        where
            R::Elem: fmt::Debug,
        {
            for _ in 0..100 {
                let mut pos = ring.acc_zero();
                let mut neg = ring.acc_zero();
                let mut exact = ring.zero();
                for _ in 0..35 {
                    let v = ring.random_nonzero(rng);
                    let kind = rng.next_u64() % 4;
                    match kind {
                        0 => {
                            ring.acc_add(&mut pos, v);
                            exact = ring.add(exact, v);
                        }
                        1 => {
                            ring.acc_add(&mut neg, v);
                            exact = ring.sub(exact, v);
                        }
                        2 => {
                            let k = (rng.next_u64() % 5000 + 2) as u32;
                            ring.acc_add_scaled(&mut pos, v, k);
                            exact = ring.add(exact, ring.mul_i32(v, k as i32));
                        }
                        _ => {
                            let k = (rng.next_u64() % 5000 + 2) as u32;
                            ring.acc_add_scaled(&mut neg, v, k);
                            exact = ring.sub(exact, ring.mul_i32(v, k as i32));
                        }
                    }
                }
                assert_eq!(ring.acc_finish(pos, neg), exact);
            }
        }
        check_ring(m64, &mut rng);
        check_ring(m128, &mut rng);
        check_ring(m192, &mut rng);
        check_ring(m256, &mut rng);
    }
}
