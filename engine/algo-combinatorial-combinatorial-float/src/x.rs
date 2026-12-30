//! Numbers with a 128-bit integer mantissa and an exponent that never overflows. Integer operations
//! only, so every machine gives the same bits. One operation cuts its result off at 128 bits.

/// (-1)^neg m 2^e, with m's top bit set, or m = 0.
#[derive(Clone, Copy, Debug)]
pub struct X {
    pub neg: bool,
    pub m: u128,
    pub e: i64,
}

/// The top 256 bits: a b = hi 2^128 + lo.
const fn wide(a: u128, b: u128) -> (u128, u128) {
    const LOW: u128 = u64::MAX as u128;
    let (a1, a0, b1, b0) = (a >> 64, a & LOW, b >> 64, b & LOW);
    let (p, q, r) = (a0 * b0, a1 * b0, a0 * b1);
    let mid = (p >> 64) + (q & LOW) + (r & LOW);
    (a1 * b1 + (q >> 64) + (r >> 64) + (mid >> 64), (mid << 64) | (p & LOW))
}

impl X {
    pub const ZERO: X = X { neg: false, m: 0, e: 0 };
    pub const ONE: X = X { neg: false, m: 1 << 127, e: -127 };
    pub const HALF: X = X { neg: false, m: 1 << 127, e: -128 };

    pub const fn raw(neg: bool, m: u128, e: i64) -> X {
        X { neg, m, e }
    }
    /// (-1)^neg (hi 2^128 + lo) 2^e, cut off. The error is below 2^-127 of the value.
    const fn norm(neg: bool, hi: u128, lo: u128, e: i64) -> X {
        if hi == 0 {
            if lo == 0 {
                return X::ZERO;
            }
            let z = lo.leading_zeros();
            return X { neg, m: lo << z, e: e - z as i64 };
        }
        let z = hi.leading_zeros();
        let m = if z == 0 { hi } else { (hi << z) | (lo >> (128 - z)) };
        X { neg, m, e: e + 128 - z as i64 }
    }
    pub const fn from_u64(n: u64) -> X {
        X::norm(false, 0, n as u128, 0)
    }
    /// Exactly x, which must be finite.
    pub fn from_f64(x: f64) -> X {
        let b = x.to_bits();
        let (e, f) = (((b >> 52) & 0x7ff) as i64, b & ((1 << 52) - 1));
        let (m, e) = if e == 0 { (f, -1074) } else { (f | (1 << 52), e - 1075) };
        X::norm(x.is_sign_negative(), 0, m as u128, e)
    }
    pub const fn is_zero(self) -> bool {
        self.m == 0
    }
    /// floor(log2 |x|), x not 0.
    pub const fn top(self) -> i64 {
        self.e + 127
    }
    pub const fn neg(self) -> X {
        X { neg: !self.neg, ..self }
    }
    pub const fn scale(self, k: i64) -> X {
        if self.m == 0 { self } else { X { e: self.e + k, ..self } }
    }
    pub const fn mul(self, o: X) -> X {
        if self.m == 0 || o.m == 0 {
            return X::ZERO;
        }
        let (hi, lo) = wide(self.m, o.m);
        X::norm(self.neg != o.neg, hi, lo, self.e + o.e)
    }
    /// The sum. It is exact if it fits 128 bits and the exponents differ by at most 128; otherwise cut off.
    pub fn add(self, o: X) -> X {
        if self.m == 0 {
            return o;
        }
        if o.m == 0 {
            return self;
        }
        let (a, b) = if (self.e, self.m) >= (o.e, o.m) { (self, o) } else { (o, self) };
        let gap = a.e - b.e;
        if gap >= 256 {
            return a;
        }
        let (hi, lo) = match gap {
            0 => (b.m, 0),
            1..=127 => (b.m >> gap, b.m << (128 - gap)),
            _ => (0, b.m >> (gap - 128)),
        };
        if a.neg == b.neg {
            let (s, c) = a.m.overflowing_add(hi);
            if c {
                return X { neg: a.neg, m: (s >> 1) | (1 << 127), e: a.e + 1 };
            }
            X { neg: a.neg, m: s, e: a.e }
        } else {
            let (l, c) = 0u128.overflowing_sub(lo);
            X::norm(a.neg, a.m - hi - c as u128, l, a.e - 128)
        }
    }
    pub fn sub(self, o: X) -> X {
        self.add(o.neg())
    }
    /// 1/x for x not 0, within 2^-124 of it: two steps r + r(1 - xr) from a double's 1/x.
    pub fn recip(self) -> X {
        let d = X { neg: false, m: self.m, e: -127 };
        let mut r = X::from_f64(1.0 / d.to_f64());
        for _ in 0..2 {
            r = r.add(r.mul(X::ONE.sub(d.mul(r))));
        }
        X { neg: self.neg, m: r.m, e: r.e - self.top() }
    }
    pub fn div(self, o: X) -> X {
        self.mul(o.recip())
    }
    /// |x| > 1/2
    pub fn above_half(self) -> bool {
        self.m != 0 && (self.top() >= 0 || (self.top() == -1 && self.m > 1 << 127))
    }

    /// The bits below the last place of the double: their number, up to 129 (all of them and more).
    fn cut(self) -> u32 {
        let t = self.top();
        if t >= -1022 { 75 } else { (75 + (-1022 - t)).min(129) as u32 }
    }
    /// The nearest double, halves to even: an infinity from 2^1024 - 2^970 on, subnormals and zeros
    /// rounded once like the rest.
    pub fn to_f64(self) -> f64 {
        let v = f64::from_bits(self.magnitude());
        if self.neg { -v } else { v }
    }
    fn magnitude(self) -> u64 {
        if self.m == 0 {
            return 0;
        }
        let t = self.top();
        if t > 1023 {
            return f64::INFINITY.to_bits();
        }
        let s = self.cut();
        if s > 128 {
            return 0;
        }
        let (q, rest) = if s == 128 { (0, self.m) } else { (self.m >> s, self.m << (128 - s)) };
        let up = rest > 1 << 127 || (rest == 1 << 127 && q & 1 == 1);
        // (a carry runs on into the exponent, as it should)
        let q = q as u64 + up as u64;
        if t >= -1022 { q - (1 << 52) + (((t + 1023) as u64) << 52) } else { q }
    }
    /// Whether every number within 2^-GUARD of this one, relatively, rounds to the same double.
    pub fn decided(self) -> bool {
        if self.m == 0 || self.top() > 1024 {
            return true;
        }
        let s = self.cut();
        if s > 127 {
            return false;
        }
        (self.m << (128 - s)).abs_diff(1 << 127) >> (128 - s) > self.m >> GUARD
    }
    /// The nearest integer, for |x| < 2^120.
    pub fn nearest_integer(self) -> X {
        if self.e >= 0 || self.m == 0 {
            return self;
        }
        let s = -self.e;
        if s > 128 {
            return X::ZERO;
        }
        let q = if s == 128 { 0 } else { self.m >> s };
        X::norm(self.neg, 0, q + ((self.m >> (s - 1)) & 1), 0)
    }
}

/// The relative error that the integer functions allow for (SPEC.md, Integer arguments).
pub const GUARD: u32 = 110;
