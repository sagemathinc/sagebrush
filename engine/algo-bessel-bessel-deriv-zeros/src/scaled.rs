//! Numbers m 2^e with a running error estimate, so that intermediate values can leave the range of a double.

/// 2^-53
pub const U: f64 = 1.0 / 9007199254740992.0;

/// m 2^e, with |error| <= err 2^e
#[derive(Clone, Copy, Debug)]
pub struct T {
    pub m: f64,
    pub err: f64,
    pub e: i64,
}

/// x = f 2^e, 1/2 <= |f| < 1 (x finite and not 0; otherwise (x, 0))
pub fn frexp(x: f64) -> (f64, i64) {
    if x == 0.0 || !x.is_finite() {
        return (x, 0);
    }
    let (y, d) = if x.abs() < f64::MIN_POSITIVE { (x * 18014398509481984.0, 54) } else { (x, 0) };
    let b = y.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64 - 1022;
    (f64::from_bits(b & !(0x7ff << 52) | 1022 << 52), e - d)
}

/// f 2^e, rounded once
pub fn ldexp(f: f64, e: i64) -> f64 {
    let (m, d) = frexp(f);
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    let e = e.saturating_add(d);
    let p = |k: i64| f64::from_bits(((k + 1023) as u64) << 52);
    if e > 1024 {
        m * f64::INFINITY
    } else if e < -1080 {
        m * 0.0
    } else if e > 1000 {
        m * p(1000) * p(e - 1000)
    } else if e < -1000 {
        // (the first product is exact, the second rounds)
        m * p(-900) * p(e + 900)
    } else {
        m * p(e)
    }
}

impl T {
    pub const ZERO: T = T { m: 0.0, err: 0.0, e: 0 };
    pub fn new(m: f64, err: f64) -> T {
        T { m, err, e: 0 }.norm()
    }
    /// the larger of |m| and err to [1/2, 1)
    fn norm(self) -> T {
        let big = if self.err > self.m.abs() && self.err.is_finite() { self.err } else { self.m };
        let (_, d) = frexp(big);
        T { m: ldexp(self.m, -d), err: ldexp(self.err, -d), e: self.e.saturating_add(d) }
    }
    pub fn neg(self) -> T {
        T { m: -self.m, ..self }
    }
    pub fn sign(self, negative: bool) -> T {
        if negative { self.neg() } else { self }
    }
    /// times f, a double known to `ulps` units of 2^-53 (relative)
    pub fn mul(self, f: f64, ulps: f64) -> T {
        let (g, d) = frexp(f);
        let m = self.m * g;
        T { m, err: self.err * g.abs() + (ulps + 1.0) * U * m.abs(), e: self.e.saturating_add(d) }.norm()
    }
    /// divided by a double
    pub fn div(self, f: f64) -> T {
        let (g, d) = frexp(f);
        let m = self.m / g;
        T { m, err: self.err / g.abs() + U * m.abs(), e: self.e.saturating_sub(d) }.norm()
    }
    pub fn add(self, o: T) -> T {
        if self.m == 0.0 && self.err == 0.0 {
            return o;
        }
        if o.m == 0.0 && o.err == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = b.e - a.e;
        let m = a.m + ldexp(b.m, d);
        T { m, err: a.err + ldexp(b.err, d) + U * m.abs(), e: a.e }.norm()
    }
    pub fn sub(self, o: T) -> T {
        self.add(o.neg())
    }
    /// The error estimate relative to the value
    pub fn rel(self) -> f64 {
        if self.m == 0.0 { f64::INFINITY } else { self.err / self.m.abs() }
    }
    /// self has the smaller error estimate
    pub fn better(self, o: T) -> bool {
        let e = self.e.max(o.e);
        let (a, b) = (ldexp(self.err, self.e - e), ldexp(o.err, o.e - e));
        !b.is_finite() || a <= b
    }
    pub fn fine(self) -> bool {
        self.m.is_finite() && self.err.is_finite()
    }
    pub fn to_f64(self) -> f64 {
        ldexp(self.m, self.e)
    }
}
impl T {
    pub fn times(self, o: T) -> T {
        let m = self.m * o.m;
        T { m, err: self.err * o.m.abs() + o.err * (self.m.abs() + self.err) + U * m.abs(), e: self.e.saturating_add(o.e) }.norm()
    }
}
