//! Binary floating point with BITS bits, rounded down in modulus, on the engine's integers. Each operation has a
//! relative error below 2^(1 - BITS); the functions lose some 20 bits more, and what they lose is not bounded by
//! proof: the verdicts compare at 2^-200 or coarser.

use sagebrush_bigint::BigInt;

pub const BITS: i64 = 320;

#[derive(Clone, Debug)]
pub struct Float {
    m: BigInt,
    e: i64,
}

fn int(k: i64) -> BigInt {
    BigInt::from(k)
}

impl Float {
    fn cut(m: BigInt, e: i64) -> Float {
        if m == int(0) {
            return Float { m, e: 0 }; // or its exponent would grow from product to product
        }
        let s = m.bits() as i64 - BITS;
        if s <= 0 {
            return Float { m, e };
        }
        let neg = m < int(0);
        let a = if neg { -m } else { m } >> s as u64;
        Float { m: if neg { -a } else { a }, e: e + s }
    }

    pub fn int(k: i64) -> Float {
        Float { m: int(k), e: 0 }
    }

    pub fn from(x: f64) -> Option<Float> {
        if !x.is_finite() {
            return None;
        }
        let b = x.to_bits();
        let (f, ex) = ((b & ((1 << 52) - 1)) as i64, ((b >> 52) & 0x7ff) as i64);
        let (m, e) = if ex == 0 { (f, -1074) } else { (f | 1 << 52, ex - 1075) };
        Some(Float { m: int(if x < 0.0 { -m } else { m }), e })
    }

    pub fn is_zero(&self) -> bool {
        self.m == int(0)
    }

    pub fn negative(&self) -> bool {
        self.m < int(0)
    }

    /// |x| < 2^top, and |x| >= 2^(top - 1); very small for 0.
    pub fn top(&self) -> i64 {
        if self.is_zero() { i64::MIN / 4 } else { self.e + self.m.bits() as i64 }
    }

    pub fn neg(&self) -> Float {
        Float { m: -self.m.clone(), e: self.e }
    }

    pub fn abs(&self) -> Float {
        if self.negative() { self.neg() } else { self.clone() }
    }

    pub fn shift(&self, k: i64) -> Float {
        Float::cut(self.m.clone(), self.e + k)
    }

    pub fn add(&self, o: &Float) -> Float {
        if self.is_zero() {
            return o.clone();
        }
        if o.is_zero() {
            return self.clone();
        }
        // far apart: the smaller one doesn't count
        let d = self.top() - o.top();
        if d > 2 * BITS {
            return self.clone();
        }
        if d < -2 * BITS {
            return o.clone();
        }
        let e = self.e.min(o.e);
        Float::cut((&self.m << (self.e - e) as u64) + (&o.m << (o.e - e) as u64), e)
    }

    pub fn sub(&self, o: &Float) -> Float {
        self.add(&o.neg())
    }

    pub fn mul(&self, o: &Float) -> Float {
        Float::cut(&self.m * &o.m, self.e + o.e)
    }

    /// o != 0
    pub fn div(&self, o: &Float) -> Float {
        let s = (BITS + 2 + o.m.bits() as i64 - self.m.bits() as i64).max(0);
        Float::cut((&self.m << s as u64) / &o.m, self.e - o.e - s)
    }

    pub fn less(&self, o: &Float) -> bool {
        self.sub(o).negative()
    }

    /// x >= 0, by Newton's method for the inverse root
    pub fn sqrt(&self) -> Float {
        if self.is_zero() || self.negative() {
            return Float::int(0);
        }
        let k = self.top().div_euclid(2);
        let x = self.shift(-2 * k); // in [1/2, 2)
        let mut y = Float::int(1);
        for _ in 0..12 {
            y = y.add(&x.div(&y)).shift(-1);
        }
        y.shift(k)
    }

    /// The nearest integer below, for |x| < 2^62.
    pub fn floor(&self) -> i64 {
        let q = if self.e >= 0 { &self.m << self.e as u64 } else { &self.m >> (-self.e) as u64 };
        i64::try_from(&q).unwrap_or(i64::MAX)
    }

    /// |x| < 2^40
    pub fn exp(&self) -> Float {
        let k = self.div(&ln2()).add(&Float::int(1).shift(-1)).floor();
        let r = self.sub(&ln2().mul(&Float::int(k))).shift(-20);
        let (mut t, mut s) = (Float::int(1), Float::int(1));
        for j in 1..20 {
            t = t.mul(&r).div(&Float::int(j));
            s = s.add(&t);
        }
        for _ in 0..20 {
            s = s.mul(&s);
        }
        s.shift(k)
    }

    /// x > 0
    pub fn ln(&self) -> Float {
        let k = self.top();
        let mut x = self.shift(-k); // [1/2, 1)
        for _ in 0..12 {
            x = x.sqrt();
        }
        // 2 atanh((x - 1)/(x + 1)) 2^12
        let one = Float::int(1);
        let t = x.sub(&one).div(&x.add(&one));
        odd(&t, false).shift(13).add(&ln2().mul(&Float::int(k)))
    }

    /// The angle of (x, y) in (-pi, pi], y = 0 counted as above the axis; not both 0.
    pub fn angle(x: &Float, y: &Float) -> Float {
        let (ax, ay) = (x.abs(), y.abs());
        let swap = ax.less(&ay);
        let mut t = if swap { ax.div(&ay) } else { ay.div(&ax) };
        let one = Float::int(1);
        for _ in 0..8 {
            t = t.div(&one.add(&one.add(&t.mul(&t)).sqrt()));
        }
        let mut a = odd(&t, true).shift(8);
        if swap {
            a = pi().shift(-1).sub(&a);
        }
        if x.negative() {
            a = pi().sub(&a);
        }
        if y.negative() { a.neg() } else { a }
    }
}

/// atan t (alternating) or atanh t for |t| <= 1/4
fn odd(t: &Float, alternating: bool) -> Float {
    let t2 = t.mul(t);
    let (mut p, mut s) = (t.clone(), t.clone());
    for j in 1..100 {
        p = p.mul(&t2);
        let q = p.div(&Float::int(2 * j + 1));
        if q.top() < s.top() - BITS - 4 {
            break;
        }
        s = if alternating && j % 2 == 1 { s.sub(&q) } else { s.add(&q) };
    }
    s
}

/// 2 atanh(1/3) = 2 atanh(1/5) + 2 atanh(1/7), as (1 + 1/5)/(1 - 1/5) = 3/2 and (1 + 1/7)/(1 - 1/7) = 4/3
pub fn ln2() -> Float {
    thread_local!(static L: Float = {
        let f = |n| odd(&Float::int(1).div(&Float::int(n)), false).shift(1);
        f(5).add(&f(7))
    });
    L.with(Float::clone)
}

/// pi/4 = atan(1/4) + atan(3/5), from tan(a + b)
pub fn pi() -> Float {
    thread_local!(static P: Float = {
        let one = Float::int(1);
        // atan(3/5) = 2 atan(t), t = (3/5)/(1 + sqrt(1 + 9/25))
        let q = Float::int(3).div(&Float::int(5));
        let t = q.div(&one.add(&one.add(&q.mul(&q)).sqrt()));
        let u = t.div(&one.add(&one.add(&t.mul(&t)).sqrt()));
        odd(&one.shift(-2), true).add(&odd(&u, true).shift(2)).shift(2)
    });
    P.with(Float::clone)
}
