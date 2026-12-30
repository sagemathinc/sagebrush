//! Double-double arithmetic, without fused multiply-add so that every machine gives the same bits.
//! Written with these papers open; "JMP" and "ORO" numbers are theirs, u = 2^-53:
//! - JMP: Joldes, Muller, Popescu, Tight and rigorous error bounds for basic building blocks of double-word arithmetic,
//!   ACM TOMS 44(2), 2017, article 15res (HAL hal-01351529v3);
//! - ORO: Ogita, Rump, Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988.
//!
//! Operands must be finite with magnitudes in about [2^-900, 2^900] (or 0): the callers scale.

/// The number hi + lo, |lo| <= u |hi|.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dd {
    pub hi: f64,
    pub lo: f64,
}

/// ORO Algorithm 3.1 (TwoSum): hi + lo = a + b exactly.
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> Dd {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    Dd { hi: x, lo: y }
}

/// ORO Algorithm 1.1 (JMP Algorithm 1, Fast2Sum): the same when |a| >= |b| or a = 0.
#[inline(always)]
fn fast_two_sum(a: f64, b: f64) -> Dd {
    let x = a + b;
    let y = (a - x) + b;
    Dd { hi: x, lo: y }
}

/// ORO Algorithm 3.2 (Split): a = x + y, each part short enough for exact products.
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    const FACTOR: f64 = ((1u64 << 27) + 1) as f64;
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// ORO Algorithm 3.3 (TwoProduct): hi + lo = a b exactly, without underflow or overflow.
#[inline(always)]
fn two_product(a: f64, b: f64) -> Dd {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    Dd { hi: x, lo: y }
}

impl Dd {
    pub const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    pub const ONE: Dd = Dd { hi: 1.0, lo: 0.0 };

    #[inline(always)]
    pub fn new(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
    /// JMP Algorithm 6 (AccurateDWPlusDW); relative error at most 3u^2/(1 - 4u) (Theorem 3.1).
    #[inline(always)]
    pub fn add(self, y: Dd) -> Dd {
        let s = two_sum(self.hi, y.hi); // line 1
        let t = two_sum(self.lo, y.lo); // 2
        let c = s.lo + t.hi; // 3
        let v = fast_two_sum(s.hi, c); // 4
        let w = t.lo + v.lo; // 5
        fast_two_sum(v.hi, w) // 6
    }
    #[inline(always)]
    pub fn neg(self) -> Dd {
        Dd { hi: -self.hi, lo: -self.lo }
    }
    #[inline(always)]
    pub fn sub(self, y: Dd) -> Dd {
        self.add(y.neg())
    }
    /// JMP Algorithm 10 (DWTimesDW1); relative error below 7u^2 (Theorem 5.1).
    #[inline(always)]
    pub fn mul(self, y: Dd) -> Dd {
        let c = two_product(self.hi, y.hi); // line 1
        let t1 = self.hi * y.lo; // 2
        let t2 = self.lo * y.hi; // 3
        let c2 = t1 + t2; // 4
        let c3 = c.lo + c2; // 5
        fast_two_sum(c.hi, c3) // 6
    }
    /// times a power of two (exact while nothing underflows)
    #[inline(always)]
    pub fn scale(self, s: f64) -> Dd {
        Dd { hi: self.hi * s, lo: self.lo * s }
    }
    /// JMP Algorithm 7 (DWTimesFP1), times a double; relative error at most 1.5u^2 + 4u^3 (Theorem 4.1).
    #[inline(always)]
    fn times(self, y: f64) -> Dd {
        let c = two_product(self.hi, y); // line 1
        let c2 = self.lo * y; // 2
        let t = fast_two_sum(c.hi, c2); // 3
        let t2 = t.lo + c.lo; // 4
        fast_two_sum(t.hi, t2) // 5
    }
    /// JMP Algorithm 17 (DWDivDW2), y.hi != 0; relative error at most 15u^2 + 56u^3 < 2^-102 (Theorem 7.1).
    pub fn div(self, y: Dd) -> Dd {
        let th = self.hi / y.hi; // line 1
        let r = y.times(th); // 2, with Algorithm 7
        let ph = self.hi - r.hi; // 3 (exact)
        let dl = self.lo - r.lo; // 4
        let d = ph + dl; // 5
        let tl = d / y.hi; // 6
        fast_two_sum(th, tl) // 7
    }
    pub fn is_zero(self) -> bool {
        self.hi == 0.0
    }
}

/// 2^k for |k| <= 1000.
#[inline(always)]
pub fn pow2(k: i64) -> f64 {
    f64::from_bits(((1023 + k.clamp(-1000, 1000)) as u64) << 52)
}

/// v 2^e: a double-double with its own exponent; hi is 0 or in [1, 2) in size.
#[derive(Clone, Copy, Debug)]
pub struct Sd {
    pub v: Dd,
    pub e: i64,
}

impl Sd {
    pub fn new(v: Dd, e: i64) -> Sd {
        if v.hi == 0.0 {
            return Sd { v: Dd::ZERO, e: 0 };
        }
        // (the callers' values are normal doubles)
        let k = ((v.hi.to_bits() >> 52) & 0x7ff) as i64 - 1023;
        let h = pow2(-k / 2);
        let g = pow2(-k - (-k / 2));
        Sd { v: v.scale(h).scale(g), e: e.saturating_add(k) }
    }
    pub fn mul(self, o: Sd) -> Sd {
        Sd::new(self.v.mul(o.v), self.e.saturating_add(o.e))
    }
    pub fn neg(self) -> Sd {
        Sd { v: self.v.neg(), e: self.e }
    }
    pub fn add(self, o: Sd) -> Sd {
        if self.v.is_zero() {
            return o;
        }
        if o.v.is_zero() {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e.saturating_sub(b.e);
        if d > 250 {
            return a; // (below 2^-249 of the sum)
        }
        Sd::new(a.v.add(b.v.scale(pow2(-d))), a.e)
    }
    pub fn twice(self) -> Sd {
        Sd { v: self.v, e: self.e.saturating_add(1) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::{addx, fl};

    /// The bounds in the comments, against exact arithmetic: products 7u^2, quotients 15u^2 (+ 56u^3).
    #[test]
    fn bounds_of_products_and_quotients() {
        let mut z = 5u64;
        let mut next = || {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            z >> 11
        };
        let u2 = pow2(-106);
        let (mut mul, mut div) = (0.0f64, 0.0f64);
        for i in 0..60_000 {
            let mut one = || {
                // significands next to 1 and 2 are the hard ones
                let m = match next() % 4 {
                    0 => 1.0 + (next() % 4096) as f64 * f64::EPSILON,
                    1 => 2.0 - (1 + next() % 4096) as f64 * f64::EPSILON,
                    _ => 1.0 + next() as f64 * f64::EPSILON / 2.0,
                };
                let l = (next() as f64 * pow2(-52) - 1.0) * pow2(if next() % 3 == 0 { -60 } else { -53 });
                let d = fast_two_sum(m, l);
                d.scale(if next() % 2 == 0 { pow2(40) } else { -1.0 })
            };
            let (a, b) = (one(), one());
            let ball = |d: Dd| addx(&fl(d.hi), &fl(d.lo));
            let rel = |x: Dd, y: sagebrush_ball::Ball| ball(x).sub(&y, 300).div(&y, 60).unwrap().to_f64_approx().abs();
            mul = mul.max(rel(a.mul(b), ball(a).mul(&ball(b), 300)));
            div = div.max(rel(a.div(b), ball(a).div(&ball(b), 300).unwrap()));
            if i % 8 == 0 {
                // an exact quotient comes back
                let c = Dd::new(b.hi);
                assert_eq!(Dd::new(3.0).mul(c).div(c), Dd::new(3.0));
            }
        }
        println!("product {:.2} u^2, quotient {:.2} u^2", mul / u2, div / u2);
        assert!(mul < 7.0 * u2 && div < 15.0 * u2);
    }
}
