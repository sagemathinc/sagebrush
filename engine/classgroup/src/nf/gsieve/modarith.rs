//! Modular arithmetic.
//!
//! The engine runs on `u128` moduli (`p`, `ell`, prime-power factors of `p-1`),
//! all below `2^127`. Products are formed in 256 bits from four `u64 * u64`
//! partial products and reduced either by shift-subtract (any modulus) or by
//! Montgomery multiplication (odd modulus, hot paths). A `u64` layer is kept
//! for the small factor-base primes used by the sieve and relation builder.
//! BigUint wrappers are provided for the public surface.

use sagebrush_bigint::BigUint;

const MASK64: u128 = u64::MAX as u128;

/// `a * b mod m`, for `m < 2^64`.
#[inline]
pub fn mulmod_u64(a: u64, b: u64, m: u64) -> u64 {
    ((a as u128 * b as u128) % m as u128) as u64
}

/// `base^exp mod m`, for `m < 2^64`.
pub fn modpow_u64(mut base: u64, mut exp: u64, m: u64) -> u64 {
    if m == 1 {
        return 0;
    }
    let mut acc: u64 = 1;
    base %= m;
    while exp > 0 {
        if exp & 1 == 1 {
            acc = mulmod_u64(acc, base, m);
        }
        base = mulmod_u64(base, base, m);
        exp >>= 1;
    }
    acc
}

/// Inverse of `a` modulo `m` via the extended Euclidean algorithm.
/// Returns `None` when `gcd(a, m) != 1`.
pub fn inv_mod_u64(a: u64, m: u64) -> Option<u64> {
    if m == 0 {
        return None;
    }
    let (mut old_r, mut r) = (a as i128 % m as i128, m as i128);
    let (mut old_s, mut s) = (1i128, 0i128);
    while r != 0 {
        let q = old_r / r;
        let t = old_r - q * r;
        old_r = r;
        r = t;
        let t = old_s - q * s;
        old_s = s;
        s = t;
    }
    if old_r != 1 {
        return None;
    }
    let mut res = old_s % m as i128;
    if res < 0 {
        res += m as i128;
    }
    Some(res as u64)
}

/// Integer square root of `n` (floor).
pub fn isqrt_u64(n: u64) -> u64 {
    if n < 2 {
        return n;
    }
    let mut x = (n as f64).sqrt() as u64;
    // correct possible float error
    while x.saturating_mul(x) > n {
        x -= 1;
    }
    while (x + 1).checked_mul(x + 1).is_some_and(|v| v <= n) {
        x += 1;
    }
    x
}

/// Kronecker symbol `(a | n)`, `a` possibly negative, `n >= 1`.
/// For an odd prime `n` not dividing `a` this equals the Legendre symbol.
pub fn kronecker(a: i64, n: u64) -> i32 {
    if n == 0 {
        return if a == 1 || a == -1 { 1 } else { 0 };
    }
    // (2|m) by m mod 8
    const TAB2: [i32; 8] = [0, 1, 0, -1, 0, -1, 0, 1];
    let mut a: i128 = a as i128;
    let mut n: i128 = n as i128;
    let mut k: i32 = 1;
    // strip factors of 2 from n (our n is an odd prime, so usually a no-op)
    if n % 2 == 0 {
        if a % 2 == 0 {
            return 0;
        }
        while n % 2 == 0 {
            n /= 2;
            k *= TAB2[a.rem_euclid(8) as usize];
        }
    }
    // n is now odd positive; the Jacobi symbol (a|n) is periodic in a mod n
    a = a.rem_euclid(n);
    while a != 0 {
        while a % 2 == 0 {
            a /= 2;
            k *= TAB2[n.rem_euclid(8) as usize];
        }
        std::mem::swap(&mut a, &mut n);
        if a % 4 == 3 && n % 4 == 3 {
            k = -k;
        }
        a = a.rem_euclid(n);
    }
    if n == 1 {
        k
    } else {
        0
    }
}

/// Square root of `n` modulo odd prime `p` via Tonelli–Shanks.
/// Returns `None` if `n` is a non-residue. `n` is taken modulo `p`.
pub fn tonelli_shanks(n: u64, p: u64) -> Option<u64> {
    let n = n % p;
    if n == 0 {
        return Some(0);
    }
    if p == 2 {
        return Some(n % 2);
    }
    // Euler's criterion
    if modpow_u64(n, (p - 1) / 2, p) != 1 {
        return None;
    }
    if p % 4 == 3 {
        return Some(modpow_u64(n, (p + 1) / 4, p));
    }
    // write p-1 = q * 2^s with q odd
    let mut q = p - 1;
    let mut s = 0u32;
    while q.is_multiple_of(2) {
        q /= 2;
        s += 1;
    }
    // find a non-residue z
    let mut z = 2u64;
    while modpow_u64(z, (p - 1) / 2, p) != p - 1 {
        z += 1;
    }
    let mut m = s;
    let mut c = modpow_u64(z, q, p);
    let mut t = modpow_u64(n, q, p);
    let mut r = modpow_u64(n, q.div_ceil(2), p);
    loop {
        if t == 1 {
            return Some(r);
        }
        // find least i, 0 < i < m, with t^(2^i) == 1
        let mut i = 0u32;
        let mut t2 = t;
        while t2 != 1 {
            t2 = mulmod_u64(t2, t2, p);
            i += 1;
            if i == m {
                return None; // not a residue (shouldn't happen)
            }
        }
        let b = modpow_u64(c, 1u64 << (m - i - 1), p);
        m = i;
        c = mulmod_u64(b, b, p);
        t = mulmod_u64(t, c, p);
        r = mulmod_u64(r, b, p);
    }
}

// --- u128 modular arithmetic (moduli below 2^127) ---

/// 256-bit product of two `u128`, returned as `(high, low)` 128-bit halves.
/// Built from four `u64 * u64 -> u128` partial products; safe and stable.
#[inline]
pub fn wide_mul_u128(a: u128, b: u128) -> (u128, u128) {
    let a_lo = a & MASK64;
    let a_hi = a >> 64;
    let b_lo = b & MASK64;
    let b_hi = b >> 64;

    let ll = a_lo * b_lo;
    let lh = a_lo * b_hi;
    let hl = a_hi * b_lo;
    let hh = a_hi * b_hi;

    // column at 2^64: carry out of ll, plus low halves of the two cross terms
    let cross = (ll >> 64) + (lh & MASK64) + (hl & MASK64);
    let lo = (ll & MASK64) | ((cross & MASK64) << 64);
    let hi = hh + (lh >> 64) + (hl >> 64) + (cross >> 64);
    (hi, lo)
}

/// `(hi:lo) mod m` for a 256-bit value whose high half `hi` is `< m`.
/// Shift-subtract over the 128 low bits; correct for any `m >= 1`.
#[inline]
fn reduce_256(hi: u128, lo: u128, m: u128) -> u128 {
    let mut r = hi % m;
    let mut bit = 127i32;
    while bit >= 0 {
        let b = (lo >> bit) & 1;
        // r = (2*r + b) mod m, with r < m < 2^128 so 2*r + b < 2*m
        let hibit = r >> 127;
        let low = (r << 1) | b;
        r = if hibit == 1 {
            low.wrapping_sub(m)
        } else if low >= m {
            low - m
        } else {
            low
        };
        bit -= 1;
    }
    r
}

/// `a * b mod m`, any modulus `m >= 1` below `2^128`.
#[inline]
pub fn mulmod_u128(a: u128, b: u128, m: u128) -> u128 {
    if m == 1 {
        return 0;
    }
    let a = a % m;
    let b = b % m;
    let (hi, lo) = wide_mul_u128(a, b);
    reduce_256(hi, lo, m)
}

/// Montgomery context for an odd modulus `m < 2^64`, `R = 2^64`.
#[derive(Clone, Copy, Debug)]
pub struct Mont64 {
    pub m: u64,
    /// `-m^{-1} mod 2^64`
    n0inv: u64,
    /// `R^2 mod m`
    r2: u64,
    /// `R mod m` (Montgomery form of 1)
    pub one: u64,
}

impl Mont64 {
    pub fn new(m: u64) -> Mont64 {
        assert!(m & 1 == 1, "Montgomery modulus must be odd");
        let mut inv: u64 = 1;
        for _ in 0..6 {
            inv = inv.wrapping_mul(2u64.wrapping_sub(m.wrapping_mul(inv)));
        }
        let n0inv = inv.wrapping_neg();
        let one = (((u64::MAX % m) as u128 + 1) % m as u128) as u64;
        let r2 = mulmod_u64(one, one, m);
        Mont64 { m, n0inv, r2, one }
    }

    #[inline]
    fn redc(&self, t: u128) -> u64 {
        let k = (t as u64).wrapping_mul(self.n0inv);
        let (sum, carry) = t.overflowing_add((k as u128) * (self.m as u128));
        let mut res = (sum >> 64) as u64;
        if carry || res >= self.m {
            res = res.wrapping_sub(self.m);
        }
        res
    }

    #[inline]
    pub fn mul(&self, a: u64, b: u64) -> u64 {
        self.redc((a as u128) * (b as u128))
    }

    #[inline]
    pub fn add(&self, a: u64, b: u64) -> u64 {
        let (s, c) = a.overflowing_add(b);
        if c || s >= self.m {
            s.wrapping_sub(self.m)
        } else {
            s
        }
    }

    #[inline]
    pub fn sub(&self, a: u64, b: u64) -> u64 {
        if a >= b {
            a - b
        } else {
            a.wrapping_sub(b).wrapping_add(self.m)
        }
    }

    #[inline]
    pub fn neg(&self, a: u64) -> u64 {
        if a == 0 { 0 } else { self.m - a }
    }

    #[inline]
    pub fn to_mont(&self, a: u64) -> u64 {
        self.mul(a % self.m, self.r2)
    }

    #[inline]
    pub fn from_mont(&self, a: u64) -> u64 {
        self.redc(a as u128)
    }
}

/// Montgomery context for an odd modulus `m < 2^128`, `R = 2^128`.
/// Elements are held in Montgomery form `x*R mod m`. Used on the hot paths
/// (mod-`ell` linear algebra, repeated `modpow` modulo `p`).
#[derive(Clone, Copy, Debug)]
pub struct Mont128 {
    pub m: u128,
    /// `-m^{-1} mod 2^64` on the low limb
    n0inv: u64,
    /// `R^2 mod m`
    r2: u128,
    /// `R mod m` (Montgomery form of 1)
    pub one: u128,
}

impl Mont128 {
    /// Build a context for odd `m`. Panics if `m` is even.
    pub fn new(m: u128) -> Mont128 {
        assert!(m & 1 == 1, "Montgomery modulus must be odd");
        let m0 = m as u64;
        let mut inv: u64 = 1;
        for _ in 0..6 {
            inv = inv.wrapping_mul(2u64.wrapping_sub(m0.wrapping_mul(inv)));
        }
        let n0inv = inv.wrapping_neg();
        let one = ((u128::MAX % m) + 1) % m; // 2^128 mod m
        let r2 = mulmod_u128(one, one, m); // (2^128)^2 mod m
        Mont128 { m, n0inv, r2, one }
    }

    /// Branchless unrolled 2-limb Montgomery reduction of `T = t_hi*2^128 + t_lo`,
    /// `T < m*R`. Returns `T * R^{-1} mod m`.
    #[inline]
    fn redc(&self, t_hi: u128, t_lo: u128) -> u128 {
        let m0 = (self.m as u64) as u128;
        let m1 = ((self.m >> 64) as u64) as u128;
        let t0 = (t_lo as u64) as u128;
        let t1 = ((t_lo >> 64) as u64) as u128;
        let t2 = (t_hi as u64) as u128;
        let t3 = ((t_hi >> 64) as u64) as u128;

        // Pass 0: clear t0
        let k0 = (t0 as u64).wrapping_mul(self.n0inv) as u128;
        let c = (k0 * m0 + t0) >> 64;
        let p = k0 * m1 + t1 + c;
        let t1 = p & MASK64;
        let c = p >> 64;
        let s = t2 + c;
        let t2 = s & MASK64;
        let c = s >> 64;
        let s = t3 + c;
        let t3 = s & MASK64;
        let t4 = s >> 64;

        // Pass 1: clear t1
        let k1 = (t1 as u64).wrapping_mul(self.n0inv) as u128;
        let c = (k1 * m0 + t1) >> 64;
        let p = k1 * m1 + t2 + c;
        let r0 = p & MASK64;
        let c = p >> 64;
        let s = t3 + c;
        let r1 = s & MASK64;
        let r2 = t4 + (s >> 64);

        let res = r0 | (r1 << 64);
        if r2 != 0 || res >= self.m {
            res.wrapping_sub(self.m)
        } else {
            res
        }
    }

    /// Product of two Montgomery-form values.
    /// On `wasm32`, uses 4-limb `u32` CIOS where every `u32 * u32 -> u64` is a
    /// single native `i64.mul` instruction with overflow-free `u64` accumulation.
    #[cfg(target_arch = "wasm32")]
    #[inline]
    pub fn mul(&self, a: u128, b: u128) -> u128 {
        let a0 = a as u32 as u64;
        let a1 = (a >> 32) as u32 as u64;
        let a2 = (a >> 64) as u32 as u64;
        let a3 = (a >> 96) as u32 as u64;
        let b0 = b as u32 as u64;
        let b1 = (b >> 32) as u32 as u64;
        let b2 = (b >> 64) as u32 as u64;
        let b3 = (b >> 96) as u32 as u64;
        let m0 = self.m as u32 as u64;
        let m1 = (self.m >> 32) as u32 as u64;
        let m2 = (self.m >> 64) as u32 as u64;
        let m3 = (self.m >> 96) as u32 as u64;
        let n0inv32 = self.n0inv as u32;

        let mut t0 = 0u64;
        let mut t1 = 0u64;
        let mut t2 = 0u64;
        let mut t3 = 0u64;
        let mut t4 = 0u64;

        for ai in [a0, a1, a2, a3] {
            let p = ai * b0 + t0;
            t0 = p as u32 as u64;
            let p = ai * b1 + t1 + (p >> 32);
            t1 = p as u32 as u64;
            let p = ai * b2 + t2 + (p >> 32);
            t2 = p as u32 as u64;
            let p = ai * b3 + t3 + (p >> 32);
            t3 = p as u32 as u64;
            let p = t4 + (p >> 32);
            t4 = p as u32 as u64;
            let t5 = p >> 32;

            let k = (t0 as u32).wrapping_mul(n0inv32) as u64;
            let p = k * m0 + t0;
            let p = k * m1 + t1 + (p >> 32);
            t0 = p as u32 as u64;
            let p = k * m2 + t2 + (p >> 32);
            t1 = p as u32 as u64;
            let p = k * m3 + t3 + (p >> 32);
            t2 = p as u32 as u64;
            let p = t4 + (p >> 32);
            t3 = p as u32 as u64;
            t4 = t5 + (p >> 32);
        }

        let res = (t0 as u128) | ((t1 as u128) << 32) | ((t2 as u128) << 64) | ((t3 as u128) << 96);
        if t4 != 0 || res >= self.m {
            res.wrapping_sub(self.m)
        } else {
            res
        }
    }

    /// Product of two Montgomery-form values (native 64-bit limbs).
    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub fn mul(&self, a: u128, b: u128) -> u128 {
        let (hi, lo) = wide_mul_u128(a, b);
        self.redc(hi, lo)
    }

    #[inline]
    pub fn add(&self, a: u128, b: u128) -> u128 {
        let (s, c) = a.overflowing_add(b);
        if c || s >= self.m {
            s.wrapping_sub(self.m)
        } else {
            s
        }
    }

    #[inline]
    pub fn sub(&self, a: u128, b: u128) -> u128 {
        if a >= b {
            a - b
        } else {
            a.wrapping_sub(b).wrapping_add(self.m)
        }
    }

    #[inline]
    pub fn neg(&self, a: u128) -> u128 {
        if a == 0 { 0 } else { self.m - a }
    }

    /// Convert `a` (normal form) to Montgomery form.
    #[inline]
    pub fn to_mont(&self, a: u128) -> u128 {
        self.mul(a % self.m, self.r2)
    }

    /// Convert a Montgomery-form value back to normal form.
    #[inline]
    pub fn from_mont(&self, a: u128) -> u128 {
        self.redc(0, a)
    }
}

/// Generic odd-modulus Montgomery ring trait used by sparse and dense linear
/// algebra across `Mont64`, `Mont128`, `Mont192`, and `Mont256`.
pub trait ModRing: Copy {
    type Elem: Copy + Eq + Default;
    /// Wide unreduced accumulator for lazy sparse matvec summation.
    type Acc: Copy + Default;

    fn zero(&self) -> Self::Elem;
    fn one(&self) -> Self::Elem;
    #[inline]
    fn acc_zero(&self) -> Self::Acc {
        Self::Acc::default()
    }
    fn acc_add(&self, acc: &mut Self::Acc, v: Self::Elem);
    fn acc_add_scaled(&self, acc: &mut Self::Acc, v: Self::Elem, k: u32);
    fn acc_finish(&self, pos: Self::Acc, neg: Self::Acc) -> Self::Elem;
    fn to_mont_u64(&self, a: u64) -> Self::Elem;
    #[inline]
    fn to_mont_i64(&self, a: i64) -> Self::Elem {
        if a >= 0 {
            self.to_mont_u64(a as u64)
        } else {
            self.neg(self.to_mont_u64(a.unsigned_abs()))
        }
    }
    fn add(&self, a: Self::Elem, b: Self::Elem) -> Self::Elem;
    fn sub(&self, a: Self::Elem, b: Self::Elem) -> Self::Elem;
    fn neg(&self, a: Self::Elem) -> Self::Elem;
    fn mul(&self, a: Self::Elem, b: Self::Elem) -> Self::Elem;
    /// Multiply Montgomery-form `a` by a small signed `i32` scalar.
    #[inline]
    fn mul_i32(&self, a: Self::Elem, k: i32) -> Self::Elem {
        if k == 0 {
            return self.zero();
        }
        let neg = k < 0;
        let ak = k.unsigned_abs();
        let res = match ak {
            1 => a,
            2 => self.add(a, a),
            3 => self.add(self.add(a, a), a),
            4 => {
                let d = self.add(a, a);
                self.add(d, d)
            }
            5..=64 => {
                // Binary double-and-add avoids full Montgomery multiplication.
                let mut acc = self.zero();
                let mut cur = a;
                let mut e = ak;
                while e > 0 {
                    if e & 1 == 1 {
                        acc = self.add(acc, cur);
                    }
                    e >>= 1;
                    if e > 0 {
                        cur = self.add(cur, cur);
                    }
                }
                acc
            }
            _ => self.mul(a, self.to_mont_u64(ak as u64)),
        };
        if neg { self.neg(res) } else { res }
    }
    /// Inverse of a Montgomery-form element (returns Montgomery-form inverse).
    fn inv(&self, a: Self::Elem) -> Option<Self::Elem>;
    /// Random nonzero Montgomery-form element.
    fn random_nonzero(&self, rng: &mut super::descent::SplitMix64) -> Self::Elem;
}

impl ModRing for Mont64 {
    type Elem = u64;
    type Acc = u128;
    #[inline]
    fn zero(&self) -> u64 { 0 }
    #[inline]
    fn one(&self) -> u64 { self.one }
    #[inline]
    fn acc_add(&self, acc: &mut u128, v: u64) {
        *acc += v as u128;
    }
    #[inline]
    fn acc_add_scaled(&self, acc: &mut u128, v: u64, k: u32) {
        *acc += (v as u128) * (k as u128);
    }
    #[inline]
    fn acc_finish(&self, pos: u128, neg: u128) -> u64 {
        let (diff, negate) = if pos >= neg {
            (pos - neg, false)
        } else {
            (neg - pos, true)
        };
        let lo = diff as u64;
        let hi = (diff >> 64) as u64;
        let mut r = self.mul(lo, self.one);
        if hi != 0 {
            r = self.add(r, self.mul(hi, self.r2));
        }
        if negate { self.neg(r) } else { r }
    }
    #[inline]
    fn to_mont_u64(&self, a: u64) -> u64 { self.to_mont(a) }
    #[inline]
    fn add(&self, a: u64, b: u64) -> u64 { Mont64::add(self, a, b) }
    #[inline]
    fn sub(&self, a: u64, b: u64) -> u64 { Mont64::sub(self, a, b) }
    #[inline]
    fn neg(&self, a: u64) -> u64 { Mont64::neg(self, a) }
    #[inline]
    fn mul(&self, a: u64, b: u64) -> u64 { Mont64::mul(self, a, b) }
    #[inline]
    fn inv(&self, a: u64) -> Option<u64> {
        let normal = self.from_mont(a);
        inv_mod_u64(normal, self.m).map(|v| self.to_mont(v))
    }
    #[inline]
    fn random_nonzero(&self, rng: &mut super::descent::SplitMix64) -> u64 {
        loop {
            let v = rng.next_u64() % self.m;
            if v != 0 {
                return v;
            }
        }
    }
}

impl ModRing for Mont128 {
    type Elem = u128;
    type Acc = (u128, u64);
    #[inline]
    fn zero(&self) -> u128 { 0 }
    #[inline]
    fn one(&self) -> u128 { self.one }
    #[inline]
    fn acc_add(&self, acc: &mut (u128, u64), v: u128) {
        let (lo, c) = acc.0.overflowing_add(v);
        acc.0 = lo;
        acc.1 = acc.1.wrapping_add(c as u64);
    }
    #[inline]
    fn acc_add_scaled(&self, acc: &mut (u128, u64), v: u128, k: u32) {
        let k128 = k as u128;
        let p0 = (v as u64 as u128) * k128;
        let p1 = (v >> 64) * k128 + (p0 >> 64);
        let prod_lo = (p0 & MASK64) | ((p1 & MASK64) << 64);
        let prod_hi = (p1 >> 64) as u64;
        let (lo, c) = acc.0.overflowing_add(prod_lo);
        acc.0 = lo;
        acc.1 = acc.1.wrapping_add(prod_hi + c as u64);
    }
    #[inline]
    fn acc_finish(&self, pos: (u128, u64), neg: (u128, u64)) -> u128 {
        let (d_lo, d_hi, negate) = if (pos.1, pos.0) >= (neg.1, neg.0) {
            let (lo, b) = pos.0.overflowing_sub(neg.0);
            (lo, pos.1 - neg.1 - b as u64, false)
        } else {
            let (lo, b) = neg.0.overflowing_sub(pos.0);
            (lo, neg.1 - pos.1 - b as u64, true)
        };
        let mut r = self.mul(d_lo, self.one);
        if d_hi != 0 {
            r = self.add(r, self.mul(d_hi as u128, self.r2));
        }
        if negate { self.neg(r) } else { r }
    }
    #[inline]
    fn to_mont_u64(&self, a: u64) -> u128 { self.to_mont(a as u128) }
    #[inline]
    fn add(&self, a: u128, b: u128) -> u128 { Mont128::add(self, a, b) }
    #[inline]
    fn sub(&self, a: u128, b: u128) -> u128 { Mont128::sub(self, a, b) }
    #[inline]
    fn neg(&self, a: u128) -> u128 { Mont128::neg(self, a) }
    #[inline]
    fn mul(&self, a: u128, b: u128) -> u128 { Mont128::mul(self, a, b) }
    #[inline]
    fn inv(&self, a: u128) -> Option<u128> {
        let normal = self.from_mont(a);
        inv_mod_u128(normal, self.m).map(|v| self.to_mont(v))
    }
    #[inline]
    fn random_nonzero(&self, rng: &mut super::descent::SplitMix64) -> u128 {
        loop {
            let v = rng.next_u128() % self.m;
            if v != 0 {
                return v;
            }
        }
    }
}

/// `base^exp mod m`, any modulus `m >= 1` below `2^128`. Odd moduli use
/// Montgomery multiplication; even moduli use shift-subtract reduction.
pub fn modpow_u128(base: u128, exp: u128, m: u128) -> u128 {
    if m == 1 {
        return 0;
    }
    if m & 1 == 1 {
        let mont = Mont128::new(m);
        let mut acc = mont.one;
        let mut b = mont.to_mont(base % m);
        let mut e = exp;
        while e > 0 {
            if e & 1 == 1 {
                acc = mont.mul(acc, b);
            }
            b = mont.mul(b, b);
            e >>= 1;
        }
        mont.from_mont(acc)
    } else {
        let mut acc: u128 = 1 % m;
        let mut b = base % m;
        let mut e = exp;
        while e > 0 {
            if e & 1 == 1 {
                acc = mulmod_u128(acc, b, m);
            }
            b = mulmod_u128(b, b, m);
            e >>= 1;
        }
        acc
    }
}

/// Inverse of `a` modulo `m` by the extended Euclidean algorithm. Returns
/// `None` when `gcd(a, m) != 1`.
pub fn inv_mod_u128(a: u128, m: u128) -> Option<u128> {
    if m == 0 {
        return None;
    }
    if m > i128::MAX as u128 {
        // The signed cofactors below need m < 2^127.
        let (a, m) = (super::u256::U256::from_u128(a % m), super::u256::U256::from_u128(m));
        return a.inv_mod(m).and_then(|v| v.to_u128());
    }
    let mi = m as i128;
    let (mut old_r, mut r) = ((a % m) as i128, mi);
    let (mut old_s, mut s) = (1i128, 0i128);
    while r != 0 {
        let q = old_r / r;
        let nr = old_r - q * r;
        old_r = r;
        r = nr;
        let ns = old_s - q * s;
        old_s = s;
        s = ns;
    }
    if old_r != 1 {
        return None;
    }
    let mut res = old_s % mi;
    if res < 0 {
        res += mi;
    }
    Some(res as u128)
}

/// Integer square root of `n` (floor).
pub fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let bits = 128 - n.leading_zeros();
    let mut x = 1u128 << bits.div_ceil(2); // >= sqrt(n)
    loop {
        let y = (x + n / x) >> 1;
        if y >= x {
            break;
        }
        x = y;
    }
    while x.checked_mul(x).is_none_or(|v| v > n) {
        x -= 1;
    }
    while (x + 1).checked_mul(x + 1).is_some_and(|v| v <= n) {
        x += 1;
    }
    x
}

/// Kronecker symbol `(a | n)`, `a` possibly negative, `n >= 1` and `n < 2^127`.
/// For an odd prime `n` not dividing `a` this equals the Legendre symbol.
pub fn kronecker_u128(a: i128, n: u128) -> i32 {
    if n == 0 {
        return if a == 1 || a == -1 { 1 } else { 0 };
    }
    const TAB2: [i32; 8] = [0, 1, 0, -1, 0, -1, 0, 1];
    let mut a: i128 = a;
    let mut n: i128 = n as i128; // n < 2^127
    let mut k: i32 = 1;
    if n % 2 == 0 {
        if a % 2 == 0 {
            return 0;
        }
        while n % 2 == 0 {
            n /= 2;
            k *= TAB2[a.rem_euclid(8) as usize];
        }
    }
    a = a.rem_euclid(n);
    while a != 0 {
        while a % 2 == 0 {
            a /= 2;
            k *= TAB2[n.rem_euclid(8) as usize];
        }
        std::mem::swap(&mut a, &mut n);
        if a % 4 == 3 && n % 4 == 3 {
            k = -k;
        }
        a = a.rem_euclid(n);
    }
    if n == 1 {
        k
    } else {
        0
    }
}

/// Square root of `n` modulo odd prime `p` (`p < 2^127`) via Tonelli–Shanks.
/// Returns `None` if `n` is a non-residue. `n` is taken modulo `p`.
pub fn tonelli_shanks_u128(n: u128, p: u128) -> Option<u128> {
    let n = n % p;
    if n == 0 {
        return Some(0);
    }
    if p == 2 {
        return Some(n % 2);
    }
    if modpow_u128(n, (p - 1) / 2, p) != 1 {
        return None;
    }
    if p % 4 == 3 {
        return Some(modpow_u128(n, (p + 1) / 4, p));
    }
    // write p-1 = q * 2^s with q odd
    let mut q = p - 1;
    let mut s = 0u32;
    while q & 1 == 0 {
        q >>= 1;
        s += 1;
    }
    // find a non-residue z
    let mut z = 2u128;
    while modpow_u128(z, (p - 1) / 2, p) != p - 1 {
        z += 1;
    }
    let mut m = s;
    let mut c = modpow_u128(z, q, p);
    let mut t = modpow_u128(n, q, p);
    let mut r = modpow_u128(n, q.div_ceil(2), p);
    loop {
        if t == 1 {
            return Some(r);
        }
        let mut i = 0u32;
        let mut t2 = t;
        while t2 != 1 {
            t2 = mulmod_u128(t2, t2, p);
            i += 1;
            if i == m {
                return None;
            }
        }
        let b = modpow_u128(c, 1u128 << (m - i - 1), p);
        m = i;
        c = mulmod_u128(b, b, p);
        t = mulmod_u128(t, c, p);
        r = mulmod_u128(r, b, p);
    }
}

// --- BigUint convenience wrappers for the public surface ---

/// Inverse of `a` modulo `m` on BigUint, or `None` if not invertible.
pub fn inv_mod_big(a: &BigUint, m: &BigUint) -> Option<BigUint> {
    use sagebrush_bigint::BigInt;
    BigInt::from(a.clone()).modinv(&BigInt::from(m.clone())).and_then(|x| x.to_biguint())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tonelli() {
        let p = 4294967387u64;
        // sqrt(-2) mod p
        let n = p - 2;
        let r = tonelli_shanks(n, p).unwrap();
        assert_eq!(mulmod_u64(r, r, p), n % p);
    }

    #[test]
    fn kron() {
        // (-8 | p) == 1 for both acceptance primes
        assert_eq!(kronecker(-8, 4294967387), 1);
        assert_eq!(kronecker(-8, 281474976711563), 1);
        // (-1 | p): p = 4294967387 ≡ 3 mod 4 -> -1
        assert_eq!(kronecker(-1, 4294967387), -1);
    }

    #[test]
    fn inv() {
        assert_eq!(inv_mod_u64(3, 7), Some(5));
        assert_eq!(mulmod_u64(3, 5, 7), 1);
    }

    // --- u128 arithmetic, checked against BigUint on 120-bit inputs ---

    fn big(x: u128) -> BigUint {
        BigUint::from(x)
    }

    // SplitMix64, local to the test so the module stays dependency-free.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^ (z >> 31)
        }
        fn next_u128(&mut self) -> u128 {
            ((self.next() as u128) << 64) | self.next() as u128
        }
        /// A value in `[2, 2^120)`, odd for use as a modulus.
        fn modulus_120(&mut self) -> u128 {
            let m = (self.next_u128() >> 8) | 1;
            m.max(3)
        }
    }

    #[test]
    fn wide_mul_matches_big() {
        let mut rng = Rng(1);
        for _ in 0..2000 {
            let a = rng.next_u128();
            let b = rng.next_u128();
            let (hi, lo) = wide_mul_u128(a, b);
            let got = (big(hi) << 128) + big(lo);
            let want = big(a) * big(b);
            assert_eq!(got, want);
        }
    }

    #[test]
    fn mulmod_matches_big() {
        let mut rng = Rng(2);
        for _ in 0..5000 {
            let m = rng.modulus_120();
            let a = rng.next_u128() % m;
            let b = rng.next_u128() % m;
            let got = big(mulmod_u128(a, b, m));
            let want = (big(a) * big(b)) % big(m);
            assert_eq!(got, want, "a={a} b={b} m={m}");
        }
        // also exercise even moduli
        let mut rng = Rng(22);
        for _ in 0..2000 {
            let m = (rng.next_u128() >> 8).max(2) & !1; // even
            let a = rng.next_u128() % m;
            let b = rng.next_u128() % m;
            assert_eq!(big(mulmod_u128(a, b, m)), (big(a) * big(b)) % big(m));
        }
    }

    #[test]
    fn modpow_matches_big() {
        let mut rng = Rng(3);
        for _ in 0..3000 {
            let m = rng.modulus_120();
            let base = rng.next_u128() % m;
            let exp = rng.next_u128();
            let got = big(modpow_u128(base, exp, m));
            let want = big(base).modpow(&big(exp), &big(m));
            assert_eq!(got, want, "base={base} exp={exp} m={m}");
        }
    }

    #[test]
    fn montgomery_roundtrip_and_mul() {
        let mut rng = Rng(4);
        for _ in 0..3000 {
            let m = rng.modulus_120();
            let mont = Mont128::new(m);
            let a = rng.next_u128() % m;
            let b = rng.next_u128() % m;
            assert_eq!(mont.from_mont(mont.to_mont(a)), a);
            let prod = mont.from_mont(mont.mul(mont.to_mont(a), mont.to_mont(b)));
            assert_eq!(big(prod), (big(a) * big(b)) % big(m));
            assert_eq!(mont.from_mont(mont.one), 1 % m);
        }
        // Moduli above 2^127 where t[4] carry can be 1.
        for &m in &[u128::MAX - 2, u128::MAX, (1u128 << 127) + 1] {
            let mont = Mont128::new(m);
            for i in 1..200u128 {
                let a = m - i;
                let b = m - (i * 7) % m;
                let prod = mont.from_mont(mont.mul(mont.to_mont(a), mont.to_mont(b)));
                assert_eq!(big(prod), (big(a) * big(b)) % big(m), "m={m} i={i}");
            }
        }
    }

    #[test]
    fn inv_mod_u128_matches_big() {
        let mut rng = Rng(5);
        let mut tested = 0;
        for _ in 0..5000 {
            let m = rng.modulus_120();
            let a = rng.next_u128() % m;
            if let Some(inv) = inv_mod_u128(a, m) {
                assert_eq!(mulmod_u128(a, inv, m), 1 % m, "a={a} m={m}");
                tested += 1;
            }
        }
        assert!(tested > 100);
    }

    // Moduli from 2^127 up, odd and even, and Mont128's inverse there.
    #[test]
    fn inv_mod_u128_with_the_top_bit_set() {
        let mut rng = Rng(7);
        let mut tested = 0;
        for i in 0..2000 {
            let m = rng.next_u128() | (1u128 << 127) | (i & 1);
            let a = rng.next_u128() % m;
            if let Some(inv) = inv_mod_u128(a, m) {
                assert_eq!(mulmod_u128(a, inv, m), 1, "a={a} m={m}");
                tested += 1;
                if m & 1 == 1 {
                    let mont = Mont128::new(m);
                    let am = mont.to_mont(a);
                    assert_eq!(mont.mul(am, ModRing::inv(&mont, am).unwrap()), mont.one, "a={a} m={m}");
                }
            }
        }
        assert!(tested > 500);
        assert_eq!(inv_mod_u128(2, u128::MAX - 1), None);
    }

    #[test]
    fn isqrt_u128_exact() {
        let mut rng = Rng(6);
        for _ in 0..5000 {
            let n = rng.next_u128() >> (rng.next() % 100) as u128;
            let s = isqrt_u128(n);
            assert!(s * s <= n || s == 0, "n={n} s={s}");
            assert!((s + 1).checked_mul(s + 1).is_none_or(|v| v > n), "n={n} s={s}");
        }
        assert_eq!(isqrt_u128((1u128 << 126) - 1), (1u128 << 63) - 1);
        assert_eq!(isqrt_u128(0), 0);
        assert_eq!(isqrt_u128(1), 1);
    }

    #[test]
    fn tonelli_u128_roundtrip() {
        // a 100-bit prime p ≡ 1 mod 4 to exercise the general branch
        let p: u128 = 1267650600228229401496703205653; // 2^100 + 85 (prime)
        assert!(super::super::factorization::is_prime_u128(p));
        let mut rng = Rng(7);
        for _ in 0..200 {
            let n = rng.next_u128() % p;
            if let Some(r) = tonelli_shanks_u128(n, p) {
                assert_eq!(mulmod_u128(r, r, p), n % p, "n={n}");
            }
        }
    }

    #[test]
    fn kronecker_u128_matches_u64() {
        assert_eq!(kronecker_u128(-8, 4294967387), 1);
        assert_eq!(kronecker_u128(-8, 281474976711563), 1);
        assert_eq!(kronecker_u128(-1, 4294967387), -1);
        assert_eq!(kronecker_u128(-7, 18446744073709554719), 1);
    }
}
