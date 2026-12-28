//! Terms with a common exponent, and their compensated sum.

use super::num::{join, lower, split, Xf};

/// (re + i im) 2^e.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Term {
    pub re: f64,
    pub im: f64,
    pub e: i64,
}

impl Term {
    pub const ZERO: Term = Term { re: 0.0, im: 0.0, e: 0 };

    /// The larger part gets a size in [1, 2).
    pub fn new(re: f64, im: f64) -> Term {
        let (a, b) = (split(re), split(im));
        if a.0 == 0.0 && b.0 == 0.0 {
            Term::ZERO
        } else if b.0 == 0.0 || (a.0 != 0.0 && a.1 >= b.1) {
            Term { re: a.0, im: lower(b.0, if b.0 == 0.0 { 0 } else { a.1 - b.1 }), e: a.1 }
        } else {
            Term { re: lower(a.0, if a.0 == 0.0 { 0 } else { b.1 - a.1 }), im: b.0, e: b.1 }
        }
    }

    pub fn times(self, x: Xf) -> Term {
        Term { re: self.re * x.m, im: self.im * x.m, e: self.e + x.e }
    }

    pub fn abs(self) -> Xf {
        let m = if self.im == 0.0 { self.re.abs() } else if self.re == 0.0 { self.im.abs() } else { (self.re * self.re + self.im * self.im).sqrt() };
        Xf::new(m, self.e)
    }

    pub fn minus(self, o: Term) -> Term {
        let e = if self.is_zero() { o.e } else if o.is_zero() { self.e } else { self.e.max(o.e) };
        let at = |x: f64, k: i64| if x == 0.0 { 0.0 } else { lower(x, e - k) };
        Term { re: at(self.re, self.e) - at(o.re, o.e), im: at(self.im, self.e) - at(o.im, o.e), e }
    }

    /// self + factor o, 0 < |factor| < 2^20.
    pub fn plus(self, factor: f64, o: Term) -> Term {
        self.minus(Term { re: -factor * o.re, im: -factor * o.im, e: o.e })
    }

    pub fn halved(self) -> Term {
        Term { e: self.e - 1, ..self }
    }

    pub fn is_zero(self) -> bool {
        self.re == 0.0 && self.im == 0.0
    }

    pub fn value(self) -> (f64, f64) {
        (join(self.re, self.e), join(self.im, self.e))
    }
}

/// s + c with the rounding error of every addition to s collected in c; all in units of 2^e, e the largest exponent seen.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Sum {
    s: [f64; 2],
    c: [f64; 2],
    size: f64,
    e: i64,
    used: bool,
}

impl Sum {
    /// Makes room for terms with the exponent e.
    fn raise(&mut self, e: i64) {
        if !self.used {
            self.used = true;
            self.e = e;
        }
        if e > self.e {
            let down = e - self.e;
            self.s = self.s.map(|x| lower(x, down));
            self.c = self.c.map(|x| lower(x, down));
            self.size = lower(self.size, down);
            self.e = e;
        }
    }

    /// Adds another sum, with the same care as a term.
    pub fn merge(&mut self, o: &Sum) {
        if !o.used {
            return;
        }
        self.raise(o.e);
        let down = self.e - o.e;
        for i in 0..2 {
            let (s, err) = super::dd::two_sum(self.s[i], lower(o.s[i], down));
            self.s[i] = s;
            self.c[i] += err + lower(o.c[i], down);
        }
        self.size += lower(o.size, down);
    }

    pub fn add(&mut self, t: Term) {
        if t.is_zero() {
            return;
        }
        self.raise(t.e);
        let down = self.e - t.e;
        for (i, x) in [t.re, t.im].into_iter().enumerate() {
            let x = lower(x, down);
            let (s, err) = super::dd::two_sum(self.s[i], x);
            self.s[i] = s;
            self.c[i] += err;
        }
        let a = t.abs();
        self.size += lower(a.m, self.e - a.e);
    }

    /// The sum times 2^-level.
    pub fn value(&self, level: u32) -> Term {
        Term { re: self.s[0] + self.c[0], im: self.s[1] + self.c[1], e: self.e - level as i64 }
    }

    /// The sum of the terms' sizes times 2^-level.
    pub fn size(&self, level: u32) -> Xf {
        Xf::new(self.size, self.e - level as i64)
    }
}
