//! Real and complex points and values
use crate::path::{complex_path, real_path, Path};
use crate::Error;

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}

/// A point of the path of integration: f64 or C64
pub trait Point: Copy + Default + PartialEq + std::fmt::Debug {
    #[doc(hidden)]
    fn path(a: Self, b: Self, ways: &[Self], cancel: &dyn Fn() -> bool) -> Result<Path<Self>, Error>;
    /// o + d * phi, finite, and not o or `far` itself if there is a double between them. (An interval of 2 or 3 units in the last
    /// place has its middle on an end or next to it, so points of the legs from the middle can still fall on an end)
    #[doc(hidden)]
    fn along(o: Self, d: Self, phi: f64, far: Self) -> Self;
    #[doc(hidden)]
    fn size(self) -> f64;
    #[doc(hidden)]
    fn parts(self) -> [f64; 2];
}

/// The neighbour of o in the direction of d, unless that is `far` or beyond
fn beside(o: f64, d: f64, far: f64) -> f64 {
    let n = if d > 0.0 { o.next_up() } else { o.next_down() };
    if (d > 0.0 && n < far) || (d < 0.0 && n > far) {
        n
    } else {
        o
    }
}
impl Point for f64 {
    fn path(a: f64, b: f64, ways: &[f64], cancel: &dyn Fn() -> bool) -> Result<Path<f64>, Error> {
        real_path(a, b, ways, cancel)
    }
    fn along(o: f64, d: f64, phi: f64, far: f64) -> f64 {
        let x = o + d * phi;
        if x == o {
            beside(o, d, far)
        } else if x == far && far.is_finite() {
            beside(far, -d, o)
        } else {
            x.clamp(-f64::MAX, f64::MAX)
        }
    }
    fn size(self) -> f64 {
        self.abs()
    }
    fn parts(self) -> [f64; 2] {
        [self, 0.0]
    }
}
impl Point for C64 {
    fn path(a: C64, b: C64, ways: &[C64], cancel: &dyn Fn() -> bool) -> Result<Path<C64>, Error> {
        complex_path(a, b, ways, cancel)
    }
    fn along(o: C64, d: C64, phi: f64, far: C64) -> C64 {
        let mut x = C64::new(o.re + d.re * phi, o.im + d.im * phi);
        for (e, d, other) in [(o, d, far), (far, C64::new(-d.re, -d.im), o)] {
            if x == e {
                if d.re.abs() >= d.im.abs() {
                    x.re = beside(e.re, d.re, other.re);
                } else {
                    x.im = beside(e.im, d.im, other.im);
                }
                break;
            }
        }
        x
    }
    fn size(self) -> f64 {
        self.re.hypot(self.im)
    }
    fn parts(self) -> [f64; 2] {
        [self.re, self.im]
    }
}

/// A value of an integrand along points P: f64 or C64 for real points, C64 for complex ones
pub trait Value<P>: Copy + Default + PartialEq + std::fmt::Debug {
    fn plus(self, o: Self) -> Self;
    fn minus(self, o: Self) -> Self;
    fn scale(self, s: f64) -> Self;
    fn times(self, p: P) -> Self;
    fn abs(self) -> f64;
    fn finite(self) -> bool;
    fn is_zero(self) -> bool;
    /// s + x and the rounding error of it (Knuth's two-sum, for each part)
    #[doc(hidden)]
    fn two_sum(self, x: Self) -> (Self, Self);
    fn from_re(x: f64) -> Self;
    fn re(self) -> f64;
}
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}
impl Value<f64> for f64 {
    fn plus(self, o: f64) -> f64 {
        self + o
    }
    fn minus(self, o: f64) -> f64 {
        self - o
    }
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    fn times(self, p: f64) -> f64 {
        self * p
    }
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
    fn is_zero(self) -> bool {
        self == 0.0
    }
    fn two_sum(self, x: f64) -> (f64, f64) {
        two_sum(self, x)
    }
    fn from_re(x: f64) -> f64 {
        x
    }
    fn re(self) -> f64 {
        self
    }
}
macro_rules! complex_value {
    ($p:ty, $times:expr) => {
        impl Value<$p> for C64 {
            fn plus(self, o: C64) -> C64 {
                C64::new(self.re + o.re, self.im + o.im)
            }
            fn minus(self, o: C64) -> C64 {
                C64::new(self.re - o.re, self.im - o.im)
            }
            fn scale(self, s: f64) -> C64 {
                C64::new(self.re * s, self.im * s)
            }
            fn times(self, p: $p) -> C64 {
                let f: fn(C64, $p) -> C64 = $times;
                f(self, p)
            }
            fn abs(self) -> f64 {
                self.re.hypot(self.im)
            }
            fn finite(self) -> bool {
                self.re.is_finite() && self.im.is_finite()
            }
            fn is_zero(self) -> bool {
                self.re == 0.0 && self.im == 0.0
            }
            fn two_sum(self, x: C64) -> (C64, C64) {
                let (a, b) = (two_sum(self.re, x.re), two_sum(self.im, x.im));
                (C64::new(a.0, b.0), C64::new(a.1, b.1))
            }
            fn from_re(x: f64) -> C64 {
                C64::new(x, 0.0)
            }
            fn re(self) -> f64 {
                self.re
            }
        }
    };
}
complex_value!(f64, |v, p| C64::new(v.re * p, v.im * p));
complex_value!(C64, |v, p| C64::new(v.re * p.re - v.im * p.im, v.re * p.im + v.im * p.re));
