//! Error-free transformations, pairs of doubles, powers of two.
//! TwoSum (Knuth), Split and TwoProduct (Dekker, Veltkamp): Ogita, Rump and Oishi, Algorithms 3.1 to 3.3.

/// a + b = s + e exactly (no overflow).
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let z = s - a;
    (s, (a - (s - z)) + (b - z))
}

#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}

/// a b = p + e exactly, for factors and products far from the ends of the range.
#[inline(always)]
pub fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    (p, a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2))
}

/// An unevaluated sum h + l, |l| small.
#[derive(Clone, Copy, Debug, Default)]
pub struct Dd {
    pub h: f64,
    pub l: f64,
}

impl Dd {
    #[inline]
    pub fn new(a: f64, b: f64) -> Dd {
        let (h, l) = two_sum(a, b);
        Dd { h, l }
    }
    #[inline]
    pub fn add(self, o: Dd) -> Dd {
        let (s, e) = two_sum(self.h, o.h);
        let (t, f) = two_sum(self.l, o.l);
        let a = Dd::new(s, e + t);
        Dd::new(a.h, a.l + f)
    }
    #[inline]
    pub fn neg(self) -> Dd {
        Dd { h: -self.h, l: -self.l }
    }
    #[inline]
    pub fn mul(self, o: Dd) -> Dd {
        let (p, e) = two_prod(self.h, o.h);
        Dd::new(p, e + (self.h * o.l + self.l * o.h))
    }
    #[inline]
    pub fn div(self, d: f64) -> Dd {
        let q = self.h / d;
        let (p, e) = two_prod(q, d);
        Dd::new(q, (((self.h - p) - e) + self.l) / d)
    }
    #[inline]
    pub fn value(self) -> f64 {
        self.h + self.l
    }
}

/// Neumaier's algorithm IV: the running sum and the collected errors.
#[derive(Clone, Copy, Debug, Default)]
pub struct Acc {
    pub s: f64,
    pub w: f64,
}

impl Acc {
    #[inline(always)]
    pub fn add(&mut self, a: f64) {
        let t = a + self.s;
        self.w += if a.abs() <= self.s.abs() { a + (self.s - t) } else { self.s + (a - t) };
        self.s = t;
    }
    /// Adds a + b with b far smaller than a.
    #[inline(always)]
    pub fn add2(&mut self, a: f64, b: f64) {
        self.add(a);
        self.w += b;
    }
    pub fn dd(self) -> Dd {
        Dd::new(self.s, self.w)
    }
    pub fn value(self) -> f64 {
        self.s + self.w
    }
}

/// 2^e for -1022 <= e <= 1023.
#[inline]
pub fn pow2(e: i32) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// v 2^e, rounded once, for |v| between 2^-250 and 2^250 (or 0).
pub fn ldexp(v: f64, e: i64) -> f64 {
    let e = e.clamp(-2000, 2000) as i32;
    let a = e / 2;
    v * pow2(a) * pow2(e - a)
}

/// x = m 2^e with 1 <= |m| < 2, for finite x other than 0.
pub fn frexp(x: f64) -> (f64, i64) {
    let (x, k) = if x.abs() < f64::MIN_POSITIVE { (x * pow2(60), -60) } else { (x, 0) };
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64 - 1023;
    (f64::from_bits((b & !(0x7ff << 52)) | (1023 << 52)), e + k)
}

/// num/den correctly rounded (den > 0; |num| < 2^127).
pub fn ratio(num: i128, den: u64) -> f64 {
    if num == 0 || den == 0 {
        return 0.0;
    }
    let a = num.unsigned_abs();
    let s = a.leading_zeros();
    let a = a << s;
    let d = den as u128;
    let q = (a / d) | (a % d != 0) as u128;
    let r = q as f64 * pow2(-(s as i32));
    if num < 0 {
        -r
    } else {
        r
    }
}

/// a + g (b - a), 0 <= g < 1, a <= b, with one rounding in all but rare cases; in [a, b].
pub fn lerp(a: f64, b: f64, g: f64) -> f64 {
    if g == 0.0 || a == b {
        return a;
    }
    if a.is_infinite() || b.is_infinite() {
        return a + b; // the infinite one, or NaN for -inf and +inf
    }
    let m = a.abs().max(b.abs());
    let f = if m > pow2(900) {
        pow2(-200)
    } else if m < pow2(-700) {
        pow2(300)
    } else {
        1.0
    };
    let (x, y) = (a * f, b * f);
    let (d, e) = two_sum(y, -x);
    let (p, q) = two_prod(d, g);
    let (s, t) = two_sum(x, p);
    ((s + (t + (q + e * g))) / f).clamp(a, b)
}

/// An integer below 2^65 in size as a sum of two doubles, exactly.
#[inline(always)]
pub fn split_int(d: i128) -> (f64, f64) {
    let h = d as f64;
    (h, (d - h as i128) as f64)
}
