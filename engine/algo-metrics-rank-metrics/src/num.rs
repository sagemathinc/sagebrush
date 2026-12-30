//! Double-double arithmetic and exact quotients.

/// `a + b = s + e` exactly.
#[inline]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

#[inline]
fn halves(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let h = c - (c - a);
    (h, a - h)
}

/// `a * b = p + e` exactly, for sizes far from overflow and underflow.
#[inline]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let (ah, al) = halves(a);
    let (bh, bl) = halves(b);
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

/// The number `.0 + .1`, `.0` being its rounded value.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Dd(pub f64, pub f64);

impl Dd {
    pub const ZERO: Dd = Dd(0.0, 0.0);
    #[inline]
    fn renorm(a: f64, b: f64) -> Dd {
        let s = a + b;
        Dd(s, b - (s - a))
    }
    #[inline]
    pub fn prod(a: f64, b: f64) -> Dd {
        let (p, e) = two_prod(a, b);
        Dd(p, e)
    }
    /// Adds one number. Adding a positive number never makes the sum smaller.
    #[inline]
    pub fn plus(self, x: f64) -> Dd {
        let (s, e) = two_sum(self.0, x);
        Dd::renorm(s, e + self.1)
    }
    #[inline]
    pub fn add(self, o: Dd) -> Dd {
        let (s, e) = two_sum(self.0, o.0);
        let (t, f) = two_sum(self.1, o.1);
        let v = Dd::renorm(s, e + t);
        Dd::renorm(v.0, v.1 + f)
    }
    #[inline]
    pub fn sub(self, o: Dd) -> Dd {
        self.add(Dd(-o.0, -o.1))
    }
    #[inline]
    pub fn mul(self, o: Dd) -> Dd {
        let (p, e) = two_prod(self.0, o.0);
        Dd::renorm(p, e + (self.0 * o.1 + self.1 * o.0))
    }
    #[inline]
    pub fn div(self, o: Dd) -> Dd {
        let q = self.0 / o.0;
        let (p, e) = two_prod(q, o.0);
        let r = ((self.0 - p) - e) + self.1 - q * o.1;
        Dd::renorm(q, r / o.0)
    }
}

/// `a / b` correctly rounded (to even), for `a <= b < 2^127` and b > 0.
pub(crate) fn ratio(a: u128, b: u128) -> f64 {
    if a == 0 {
        return 0.0;
    }
    if a >= b {
        return 1.0;
    }
    // Quotient bits after the point: skip zeros, then take 54 and a sticky bit.
    let (mut rest, mut q, mut shift) = (a, 0u64, 0i32);
    while q < 1 << 53 {
        rest <<= 1;
        q <<= 1;
        if rest >= b {
            rest -= b;
            q |= 1;
        }
        shift += 1;
    }
    let q = q << 1 | u64::from(rest > 0);
    // 55 bits to 53 is one rounding, done by the conversion; the scaling is exact.
    q as f64 * 2f64.powi(-shift - 1)
}

/// Weighted mean of values: sums of `w v` and `w`.
#[derive(Clone, Copy, Default)]
pub(crate) struct Mean {
    top: Dd,
    all: Dd,
}

impl Mean {
    #[inline]
    pub fn add(&mut self, w: f64, v: Dd) {
        self.top = self.top.add(if w == 1.0 { v } else { v.mul(Dd(w, 0.0)) });
        self.all = self.all.plus(w);
    }
    /// The sum of `w v`.
    pub fn sum(self) -> f64 {
        self.top.0
    }
    /// NaN when all weights were 0.
    pub fn get(self) -> f64 {
        if self.all.0 > 0.0 {
            self.top.div(self.all).0
        } else {
            f64::NAN
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Low parts by hand: (1 + a)(1 + b) = 1 + a + b + ab, (1 + a)/(1 + b) = 1 + a - b + ..., with ab and b^2 far below the last bit kept.
    #[test]
    fn low_parts() {
        let (a, b) = (2f64.powi(-60), 2f64.powi(-62));
        let (x, y) = (Dd(1.0, a), Dd(1.0, b));
        assert_eq!(x.mul(y), Dd(1.0, a + b));
        assert_eq!(x.div(y), Dd(1.0, a - b));
        assert_eq!(x.add(y), Dd(2.0, a + b));
        assert_eq!(x.sub(y), Dd(a - b, 0.0));
        assert_eq!(x.plus(b), Dd(1.0, a + b));
        // (1 + 2^-52)(1 - 2^-53) = 1 + 2^-53 - 2^-105, which rounds to 1
        assert_eq!(Dd::prod(1.0 + 2f64.powi(-52), 1.0 - 2f64.powi(-53)), Dd(1.0, 2f64.powi(-53) - 2f64.powi(-105)));
    }
    #[test]
    fn quotients_are_correctly_rounded() {
        let mut s = 7u64;
        let mut rnd = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            s >> 11
        };
        // Where both fit in 53 bits the hardware's division is the reference.
        for i in 0..20_000 {
            let (a, b) = (rnd() >> (i % 40), (rnd() >> (i % 31)).max(1));
            let (a, b) = (a.min(b), a.max(b).max(1));
            assert_eq!(ratio(a.into(), b.into()), a as f64 / b as f64, "{a}/{b}");
            // The same quotient with large terms.
            assert_eq!(ratio(u128::from(a) << 54, u128::from(b) << 54), a as f64 / b as f64);
        }
        // Halfway between 1/2 and its successor, and a little above.
        let b = 1u128 << 100;
        assert_eq!(ratio((b >> 1) + (b >> 54), b), 0.5);
        assert_eq!(ratio((b >> 1) + (b >> 54) + 1, b), 0.5 + 2f64.powi(-53));
    }
}
