//! Complex numbers for the callbacks, and the complex-step derivative (SPEC.md, section 3).

use crate::float::{exponent, pow2, ulp};
use crate::line::{derivative, Options};
use crate::Error;
use std::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
}
impl Complex {
    pub const fn new(re: f64, im: f64) -> Complex {
        Complex { re, im }
    }
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    pub fn conj(self) -> Complex {
        Complex::new(self.re, -self.im)
    }
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
}
impl Add for Complex {
    type Output = Complex;
    fn add(self, o: Complex) -> Complex {
        Complex::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for Complex {
    type Output = Complex;
    fn sub(self, o: Complex) -> Complex {
        Complex::new(self.re - o.re, self.im - o.im)
    }
}
impl Neg for Complex {
    type Output = Complex;
    fn neg(self) -> Complex {
        Complex::new(-self.re, -self.im)
    }
}
impl Mul for Complex {
    type Output = Complex;
    fn mul(self, o: Complex) -> Complex {
        Complex::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Div for Complex {
    type Output = Complex;
    /// Smith's method
    fn div(self, o: Complex) -> Complex {
        if o.re.abs() >= o.im.abs() {
            let r = o.im / o.re;
            let d = o.re + o.im * r;
            Complex::new((self.re + self.im * r) / d, (self.im - self.re * r) / d)
        } else {
            let r = o.re / o.im;
            let d = o.re * r + o.im;
            Complex::new((self.re * r + self.im) / d, (self.im * r - self.re) / d)
        }
    }
}
impl From<f64> for Complex {
    fn from(x: f64) -> Complex {
        Complex::new(x, 0.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ComplexStep {
    /// NaN if a value wasn't finite
    pub value: f64,
    /// an estimate of |value - f'(x)|; without `check` it can miss digits lost by cancellation inside f (SPEC.md, section 3)
    pub error: f64,
    /// only set by `check`: the real axis doesn't confirm the value. It contradicts it (then `error` covers the difference), or it can't tell, or f isn't real there
    pub suspect: bool,
    pub nfev: usize,
}

/// Where the derivative is compared with itself, in units of a distance. Unequal steps: at equal ones roundings of an inner value may drift slowly from point to point, like a slope.
const SPOTS: [f64; 7] = [-3.137, -1.718, -0.768, 0.0, 1.292, 2.236, 3.624];
/// The size of random errors in 7 values at SPOTS: their divided differences of order 5 and 6, over what these are for errors of size 1. Those of a smooth function vanish.
fn roughness(v: &[f64; 7]) -> f64 {
    [0..6, 1..7, 0..7].into_iter().map(|r| {
        let (mut a, mut b) = (0.0, 0.0f64);
        for i in r.clone() {
            let w: f64 = r.clone().filter(|j| *j != i).map(|j| 1.0 / (SPOTS[i] - SPOTS[j])).product();
            a += w * (v[i] - v[3]);
            b = b.hypot(w);
        }
        (a / b).abs()
    }).fold(0.0, f64::max)
}

/// f'(x) = Im f(x + ih) / h for an analytic f that is real on the real axis. `check` also computes the derivative from real values, and compares.
pub fn complex_step<E>(f: &mut dyn FnMut(Complex) -> Result<Complex, E>, x: f64, check: bool, cancel: &dyn Fn() -> bool) -> Result<ComplexStep, Error<E>> {
    if !x.is_finite() {
        return Err(Error::NotFinite);
    }
    let e = if x == 0.0 { 0 } else { exponent(x) };
    let h = pow2(if x == 0.0 { -200 } else if e - 70 >= -1000 { e - 70 } else { (e - 30).max(-1000) });
    let mut nfev = 0;
    let mut at = |z: Complex| -> Result<Complex, Error<E>> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        nfev += 1;
        f(z).map_err(Error::Callback)
    };
    // Four evaluations. On one vertical line the roundings of the real parts are the same, and so is their effect on both; so the others stand one, two and three doubles aside.
    let g = if x == 0.0 { h } else { ulp(x) };
    let mut four = |h: f64| -> Result<(Complex, f64, f64), Error<E>> {
        let a = at(Complex::new(x, h))?;
        let d = a.im / h;
        let mut off = 0.0f64;
        for (s, t) in [(1.0, 4.0 / 3.0), (-2.0, 1.25), (3.0, 1.5)] {
            let y = x + s * g;
            let b = at(Complex::new(if y.is_finite() { y } else { x }, h * t))?;
            off = if b.is_finite() { off.max((b.im / (h * t) - d).abs()) } else { f64::NAN };
            if off.is_nan() {
                break;
            }
        }
        // (an imaginary part that is subnormal has lost digits)
        Ok((a, d, 4.0 * off + 8.0 * f64::EPSILON / 2.0 * d.abs() + 8.0 * f64::from_bits(1) / h))
    };
    let mut h = h;
    let (mut a, mut d, mut error) = four(h)?;
    if a.is_finite() && a.im.abs() < pow2(-960) && a.abs() > 0.0 && x != 0.0 && e - 40 >= -1000 {
        // f' is near the end of the range: a larger step, whose truncation error (h/|x|)^2 = 2^-80 is still nothing
        let h1 = pow2(e - 40);
        if h1 > h {
            h = h1;
            (a, d, error) = four(h)?;
        }
    }
    let mut r = ComplexStep { value: d, error, suspect: false, nfev: 0 };
    if !(a.is_finite() && r.error.is_finite()) {
        (r.value, r.error) = (f64::NAN, f64::INFINITY);
        r.nfev = nfev;
        return Ok(r);
    }
    // A rounding inside f that is the same at these four neighbours, like that of e^z in (e^z - 1)/z near 0: it changes over longer distances. The roughness of the derivative there, as `derivative` measures noise.
    // (at each distance 7 values; a smooth function has nothing left in differences of order 5)
    let near = r.error;
    if x != 0.0 {
        // (alone the first one must do: small against 1 too, for sin z at 1e8 turns within 1e-8 |z|, but not under some ulp)
        let first = (e.min(0) - 28).max(e - 46);
        let all = [first, e - 32, e - 20, e - 14];
        for s in if check { &all[..] } else { &all[..1] } {
            let t = pow2((*s).max(-1070)).max(ulp(x));
            let mut v = [d; 7];
            for (j, v) in v.iter_mut().enumerate().filter(|(j, _)| *j != 3) {
                let y = x + SPOTS[j] * t;
                *v = if y.is_finite() { at(Complex::new(y, h))?.im / h } else { f64::NAN };
            }
            if v.iter().all(|v| v.is_finite()) {
                r.error = r.error.max(8.0 * roughness(&v));
            }
        }
    }
    if check {
        // On the real axis: is f real next to x, and what is its derivative there, from real values? (0 imaginary parts further away aren't asked for: sqrt and log end somewhere)
        let real = |y: Complex| if y.im.abs() <= 64.0 * f64::EPSILON * y.re.abs() { y.re } else { f64::NAN };
        let mut worst: Option<Error<E>> = None;
        let mut g = |y: f64| -> Result<f64, ()> {
            match at(Complex::new(y, 0.0)) {
                Ok(v) => Ok(real(v)),
                Err(e) => {
                    worst = Some(e);
                    Err(())
                }
            }
        };
        let o = Options { rtol: 0.0, ..Options::default() };
        let mut s = derivative(&mut g, x, 1, &o, &|| false);
        // what the real values can't resolve: a cancellation in f shows there as noise
        let size = r.error.max(d.abs() * pow2(-16) + if x == 0.0 { a.abs() } else { (a.re / x).abs() } * pow2(-40));
        // once more with the size over which f changes, as far as f and f' tell, if that is much smaller than x: sin(1e5 x)
        let scale = a.abs() / d.abs();
        if s.as_ref().is_ok_and(|s| !(s.reliable() && s.error <= size)) && scale > 0.0 && scale < x.abs().max(1.0) / 16.0 {
            let t = derivative(&mut g, x, 1, &Options { scale: Some(scale.max(x.abs() * pow2(-30))), ..o }, &|| false);
            if t.as_ref().is_ok_and(|t| t.reliable()) {
                s = t;
            }
        }
        if let Some(e) = worst {
            return Err(e);
        }
        match s {
            Ok(s) if s.reliable() => {
                let gap = (s.value - d).abs();
                if !(gap <= s.error + r.error) {
                    r.suspect = true;
                    r.error = r.error.max(gap + s.error);
                } else {
                    // (over the longer distances f itself may turn, as sin(1e5 z): the real values bound the error too)
                    r.error = near.max(r.error.min(4.0 * (gap + s.error)));
                    // (or the slope is another one on the other side of x)
                    r.suspect = !(s.error <= size) || (near > s.value.abs() * pow2(-10) && s.error < near * pow2(-10));
                }
            }
            _ => r.suspect = true,
        }
    }
    r.nfev = nfev;
    Ok(r)
}
