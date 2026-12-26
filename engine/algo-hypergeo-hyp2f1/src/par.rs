//! `Par`: a parameter such as c - a - b, exactly: a sum of doubles kept as a
//! nonoverlapping expansion (J. R. Shewchuk, "Adaptive precision
//! floating-point arithmetic and fast robust geometric predicates", Discrete
//! Comput. Geom. 18 (1997), Grow-Expansion with zero elimination, Theorem 10).
//! So "c - a - b is an integer" is decided, not guessed with a tolerance.

use crate::shared_dd::two_sum;

const CAP: usize = 24;

/// Components in increasing magnitude, none 0; the value 0 has none.
#[derive(Clone, Copy, Debug)]
pub struct Par {
    e: [f64; CAP],
    n: usize,
}

impl Par {
    pub fn new(x: f64) -> Par {
        let mut p = Par { e: [0.0; CAP], n: 0 };
        if x != 0.0 {
            p.e[0] = x;
            p.n = 1;
        }
        p
    }
    /// self + x, exactly (|values| <= 1e300, so nothing overflows; at most
    /// a dozen terms are ever added up here, below CAP).
    pub fn plus(&self, x: f64) -> Par {
        let mut q = x;
        let mut r = Par { e: [0.0; CAP], n: 0 };
        for &c in self.parts() {
            let (s, t) = two_sum(q, c);
            if t != 0.0 {
                r.e[r.n] = t;
                r.n += 1;
            }
            q = s;
        }
        if q != 0.0 && r.n < CAP {
            r.e[r.n] = q;
            r.n += 1;
        }
        r
    }
    pub fn add(&self, o: &Par) -> Par {
        o.parts().iter().fold(*self, |r, &x| r.plus(x))
    }
    pub fn neg(&self) -> Par {
        let mut r = *self;
        r.e.iter_mut().for_each(|x| *x = -*x);
        r
    }
    pub fn sub(&self, o: &Par) -> Par {
        self.add(&o.neg())
    }
    pub fn parts(&self) -> &[f64] {
        &self.e[..self.n]
    }
    /// The value to about an ulp (exactly signed: the largest component
    /// exceeds the sum of the others).
    pub fn f(&self) -> f64 {
        self.parts().iter().sum()
    }
    pub fn is_zero(&self) -> bool {
        self.n == 0
    }
    /// (nonoverlapping: the lowest set bit of the sum is that of a component)
    pub fn is_int(&self) -> bool {
        self.parts().iter().all(|x| x.trunc() == *x)
    }
    /// The integer value, when it is one below 2^53.
    pub fn int(&self) -> Option<i64> {
        let v = self.f();
        (self.is_int() && v.abs() < 9e15).then_some(v as i64)
    }
    /// -k for an integer k >= 0 (any size: capped at 2^62).
    pub fn neg_int(&self) -> Option<u64> {
        let v = self.f();
        (self.is_int() && v <= 0.0).then(|| if v < -4e18 { 1 << 62 } else { (-v) as u64 })
    }
    /// (parity of m, self - m) for m an integer nearest to self.
    pub fn near_int(&self) -> (bool, Par) {
        let mut d = *self;
        let mut odd = false;
        // (each pass removes the integer part of the sum's leading part)
        for _ in 0..CAP {
            let m = d.f().round();
            if m == 0.0 {
                break;
            }
            odd ^= m % 2.0 != 0.0;
            d = d.plus(-m);
        }
        (odd, d)
    }
}
