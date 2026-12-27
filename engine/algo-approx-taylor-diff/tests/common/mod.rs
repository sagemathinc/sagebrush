//! Test functions, real and complex. tools/reference.py has the same list for mpmath: change both.
#![allow(dead_code)]
use std::f64::consts::TAU;
use taylor_diff::Complex as C;

pub fn c(x: f64) -> C {
    C::new(x, 0.0)
}
pub fn exp(z: C) -> C {
    let r = z.re.exp();
    if z.im == 0.0 { C::new(r, 0.0) } else { C::new(r * z.im.cos(), r * z.im.sin()) }
}
pub fn sin(z: C) -> C {
    C::new(z.re.sin() * z.im.cosh(), z.re.cos() * z.im.sinh())
}
pub fn cos(z: C) -> C {
    C::new(z.re.cos() * z.im.cosh(), -z.re.sin() * z.im.sinh())
}
pub fn log(z: C) -> C {
    let r = if (0.5..2.0).contains(&z.abs()) { 0.5 * ((z.re - 1.0) * (z.re + 1.0) + z.im * z.im).ln_1p() } else { z.abs().ln() };
    C::new(r, z.im.atan2(z.re))
}
pub fn sqrt(z: C) -> C {
    let m = z.abs();
    if m == 0.0 {
        return c(0.0);
    }
    if z.re >= 0.0 {
        let t = ((m + z.re) / 2.0).sqrt();
        C::new(t, z.im / (2.0 * t))
    } else {
        let t = ((m - z.re) / 2.0).sqrt();
        C::new(z.im.abs() / (2.0 * t), t.copysign(z.im))
    }
}
pub fn powi(z: C, n: u32) -> C {
    (0..n).fold(c(1.0), |a, _| a * z)
}

pub struct F {
    pub name: &'static str,
    pub f: fn(f64) -> f64,
}
macro_rules! f { ($($n:literal $f:expr),* $(,)?) => { vec![$(F { name: $n, f: $f }),*] } }
pub fn real() -> Vec<F> {
    f![
        "exp" |x| x.exp(),
        "sin" |x| x.sin(),
        "cos" |x| x.cos(),
        "log" |x| if x <= 0.0 { f64::NAN } else { x.ln() },
        "sqrt" |x| x.sqrt(),
        "recip" |x| 1.0 / x,
        "tanh" |x| x.tanh(),
        "atan" |x| x.atan(),
        "gauss" |x| (-x * x).exp(),
        "runge" |x| 1.0 / (1.0 + 25.0 * x * x),
        "poly5" |x| ((((x - 3.0) * x + 0.5) * x + 7.0) * x - 1.0) * x + 2.0,
        "cube" |x| x * x * x,
        "lm" |x| x.exp() / (x.sin().powi(3) + x.cos().powi(3)),
        "sin64" |x| (64.0 * x).sin(),
        "exp-20" |x| (-20.0 * x).exp(),
        "xsinx" |x| x * x.sin(),
        "cosh" |x| x.cosh(),
        "x^1.5" |x| x.powf(1.5),
        "asinh" |x| x.asinh(),
        "cancel" |x| (1.0 - x.cos()) / (x * x),
        // a second set; its failures at the fixed points were seen while the constants were chosen
        "h:erfish" |x| (-x * x / 2.0).exp() * x,
        "h:logistic" |x| 1.0 / (1.0 + (-x).exp()),
        "h:beat" |x| (3.0 * x).sin() * (0.125 * x).cos(),
        "h:pole" |x| 1.0 / (x - 1.0625),
        "h:x^x" |x| if x <= 0.0 { f64::NAN } else { x.powf(x) },
        "h:expsin" |x| (4.0 * x.sin()).exp(),
        "h:ratio" |x| (x * x * x - 1.0) / (x * x + 0.25),
        "h:cbrt" |x| x.cbrt(),
        "h:shift" |x| (x + 1000.0).ln(),
        "h:wiggle" |x| x + (200.0 * x).sin() / 1024.0,
        "h:sech" |x| 1.0 / (5.0 * x).cosh(),
        "h:diff" |x| (x + 1.0).sqrt() - x.sqrt(),
        // added later; first used for a count, not for the choice of constants
        "n:sinc" |x| x.sin() / x,
        "n:gamma3" |x| x * x * x * (-x).exp(),
        "n:log1p2" |x| (x * x).ln_1p(),
        "n:tanh2" |x| (x * x - 2.0).tanh(),
        "n:hyp" |x| (1.0 + x * x).sqrt(),
        "n:chirp" |x| (x / 4.0).exp().cos(),
        "n:rat" |x| (x + 2.0) / (x * x + x + 1.0),
        "n:atan2" |x| (3.0 * x - 1.0).atan() * x,
        // the same, after the last change
        "v:logcosh" |x| x.cosh().ln(),
        "v:planck" |x| x * x * x / x.exp_m1(),
        // parts with a period of 1, a day, a year, seen from far away; peaks on a background (tools/reference.py families)
        "u:sq" |x| x * x + (TAU * x).sin(),
        "u:lin" |x| x + 1e-3 * (TAU * x).sin(),
        "u:mains" |x| 0.1 * x + (50.0 * TAU * x).sin(),
        "d:day" |x| 15.0 + 1e-4 * x + 5.0 * (TAU * x).sin() + 8.0 * (TAU / 365.25 * x).cos(),
        "d:year" |x| 0.02 * (x - 2000.0) + 3.0 * (TAU * x).sin(),
        "d:hour" |x| 2.0 + 1e-3 * x + (TAU / 24.0 * x).sin() + 0.2 * (TAU / 168.0 * x).sin(),
        "d:unix" |x| 15.0 + 5.0 * (TAU / 86400.0 * x).sin() + 8.0 * (TAU / 31557600.0 * x).cos(),
        "b:gauss3" |x| 5.0 + (-((x - 1.0) * 1e3) * ((x - 1.0) * 1e3)).exp(),
        "b:gauss5" |x| 5.0 + (-((x - 1.0) * 1e5) * ((x - 1.0) * 1e5)).exp(),
        "b:lorentz" |x| x + 1.0 / (1.0 + ((x - 3.0) * 1e3) * ((x - 3.0) * 1e3)),
        "b:step" |x| x * x + 1.0 / (1.0 + (-(x - 2.0) * 1e3).exp()),
        "b:near" |x| x.exp() + (-((x - 1.0) * 1e4) * ((x - 1.0) * 1e4)).exp(),
        "v:mix" |x| x.sin() * (2.0 * x).cos() + x * x,
        "v:sig5" |x| 1.0 / (1.0 + (-5.0 * (x - 1.0)).exp()),
        "v:x2exp" |x| x * x * (-x / 3.0).exp(),
        "v:acosh" |x| (x + 2.0).acosh(),
    ]
}
pub struct G {
    pub name: &'static str,
    pub f: fn(C) -> C,
    pub z0: f64,
}
macro_rules! g { ($($n:literal $z:literal $f:expr),* $(,)?) => { vec![$(G { name: $n, z0: $z, f: $f }),*] } }
pub fn complex() -> Vec<G> {
    g![
        "exp" 0.0 exp,
        "exp" 3.0 exp,
        "sin" 0.0 sin,
        "sin" 1.0 sin,
        "geom" 0.0 |z| c(1.0) / (c(1.0) - z),
        "log1p" 0.0 |z| log(c(1.0) + z),
        "sqrt" 2.0 sqrt,
        "bern" 1.0 |z| z / (exp(z) - c(1.0)),
        "near" 0.0 |z| c(1.0) / (z - c(0.0009765625)),
        "far" 0.0 |z| c(1.0) / (c(1e6) - z),
        "poly" 0.0 |z| c(1.0) + z,
        "poly5" 0.5 |z| ((((z - c(3.0)) * z + c(0.5)) * z + c(7.0)) * z - c(1.0)) * z + c(2.0),
        "big+geom" 0.0 |z| c(1e6) + c(1.0) / (c(1.0) - z),
        "branch10" 0.0 |z| powi(c(1.0) + z, 10) * log(c(1.0) + z),
        "gauss" 0.0 |z| exp(-(z * z)),
        "lm" 0.0 |z| exp(z) / (powi(sin(z), 3) + powi(cos(z), 3)),
        // held out
        "h:sec" 0.0 |z| c(1.0) / cos(z),
        "h:expexp" 0.0 |z| exp(exp(z) - c(1.0)),
        "h:runge" 0.5 |z| c(1.0) / (c(1.0) + c(25.0) * z * z),
        "h:logfar" 1000.0 log,
        "h:two" 0.0 |z| c(1.0) / ((c(1.0) - z) * (c(3.0) + z)),
        "h:sinexp" 0.25 |z| sin(exp(z)),
    ]
}
/// xorshift64*
pub struct Random(pub u64);
impl Random {
    /// in [0, 1)
    pub fn unit(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / 9007199254740992.0
    }
}
