//! Double-double steps for several nodes at a time. Joldes, Muller, Popescu 2017 (as in dd.rs): Algorithm 6 for differences, 10 for
//! products, with Dekker's product (Ogita, Rump, Oishi 2005, Algorithms 3.1 to 3.3); no branches, and one array per component, so that
//! the compiler can use vector registers.

use crate::dd::Dw;

pub(crate) const L: usize = 8;
/// rescaling border
pub(crate) const BIG: f64 = 1.2676506002282294e30; // 2^100

#[derive(Clone, Copy)]
pub(crate) struct V(pub [f64; L]);

macro_rules! op {
    ($t:ident, $f:ident, $o:tt) => {
        impl std::ops::$t for V {
            type Output = V;
            #[inline(always)]
            fn $f(self, y: V) -> V {
                let mut r = [0.0; L];
                for l in 0..L {
                    r[l] = self.0[l] $o y.0[l];
                }
                V(r)
            }
        }
    };
}
op!(Add, add, +);
op!(Sub, sub, -);
op!(Mul, mul, *);

/// L double-doubles
#[derive(Clone, Copy)]
pub(crate) struct W {
    pub h: V,
    pub l: V,
}

/// one double-double for all lanes, with Dekker's split of the high part done
#[derive(Clone, Copy)]
pub(crate) struct C {
    h: f64,
    l: f64,
    x: f64,
    y: f64,
}

#[inline(always)]
pub(crate) fn all(x: f64) -> V {
    V([x; L])
}

impl C {
    pub(crate) fn new(x: Dw) -> C {
        let c = 134217729.0 * x.hi;
        let h = c - (c - x.hi);
        C { h: x.hi, l: x.lo, x: h, y: x.hi - h }
    }
}

/// L double-doubles with their splits
#[derive(Clone, Copy)]
pub(crate) struct S {
    w: W,
    x: V,
    y: V,
}

impl W {
    pub(crate) fn from(f: impl Fn(usize) -> Dw) -> W {
        W { h: V(std::array::from_fn(|l| f(l).hi)), l: V(std::array::from_fn(|l| f(l).lo)) }
    }
    pub(crate) fn one() -> W {
        W { h: all(1.0), l: all(0.0) }
    }
    pub(crate) fn zero() -> W {
        W { h: all(0.0), l: all(0.0) }
    }
    pub(crate) fn get(&self, l: usize) -> Dw {
        Dw::new(self.h.0[l], self.l.0[l])
    }
    pub(crate) fn scale(&mut self, l: usize, c: f64) {
        self.h.0[l] *= c;
        self.l.0[l] *= c;
    }
    #[inline(always)]
    pub(crate) fn times(self, t: f64) -> W {
        W { h: self.h * all(t), l: self.l * all(t) }
    }
    #[inline(always)]
    pub(crate) fn split(self) -> S {
        let c = all(134217729.0) * self.h;
        let x = c - (c - self.h);
        S { w: self, x, y: self.h - x }
    }
    #[inline(always)]
    pub(crate) fn sub(self, b: W) -> W {
        let sh = self.h - b.h;
        let t = sh - self.h;
        let sl = (self.h - (sh - t)) - (b.h + t);
        let th = self.l - b.l;
        let t = th - self.l;
        let tl = (self.l - (th - t)) - (b.l + t);
        let c = sl + th;
        let vh = sh + c;
        let vl = c - (vh - sh);
        let w = tl + vl;
        let h = vh + w;
        W { h, l: w - (h - vh) }
    }
}

impl S {
    pub(crate) fn high(&self, l: usize) -> f64 {
        self.w.h.0[l]
    }
    #[inline(always)]
    pub(crate) fn mul(self, b: S) -> W {
        let h = self.w.h * b.w.h;
        let e = self.y * b.y - (((h - self.x * b.x) - self.y * b.x) - self.x * b.y);
        let e = e + (self.w.h * b.w.l + self.w.l * b.w.h);
        let s = h + e;
        W { h: s, l: e - (s - h) }
    }
    #[inline(always)]
    pub(crate) fn mul_c(self, b: C) -> W {
        self.mul(S { w: W { h: all(b.h), l: all(b.l) }, x: all(b.x), y: all(b.y) })
    }
}

/// adds t to the compensated sums s
#[inline(always)]
pub(crate) fn acc(s: W, t: V) -> W {
    let h = s.h + t;
    let u = h - s.h;
    W { h, l: s.l + ((s.h - (h - u)) + (t - u)) }
}

/// the same for one sum
#[inline(always)]
pub(crate) fn acc1(s: (f64, f64), t: f64) -> (f64, f64) {
    let h = s.0 + t;
    let u = h - s.0;
    (h, s.1 + ((s.0 - (h - u)) + (t - u)))
}
