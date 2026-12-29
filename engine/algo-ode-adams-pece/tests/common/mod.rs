#![allow(dead_code)]
use adams_check::{trajectory, Claim, Found, Refusal};
use ode_adams_pece::*;

/// xorshift64* (tests only)
pub struct Random(pub u64);
impl Random {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

pub fn options(rtol: f64, atol: f64) -> Options {
    Options { rtol, atol: Tol::Scalar(atol), ..Options::default() }
}

pub fn run(f: &dyn Fn(f64, &[f64], &mut [f64]), t0: f64, tf: f64, y0: &[f64], o: &Options) -> Result<Solution, Error<()>> {
    solve(|t, y, d| { f(t, y, d); Ok(()) }, t0, tf, y0, o)
}

/// the check on a solution with output at every step
pub fn checked(f: &dyn Fn(f64, &[f64], &mut [f64]), y0: &[f64], s: &Solution, o: &Options) -> Result<Found, Refusal> {
    let n = y0.len();
    let atol = match &o.atol { Tol::Scalar(a) => vec![*a; n], Tol::Vector(v) => v.clone() };
    let norm = match o.norm { Norm::Max => adams_check::Norm::Max, Norm::Whole => adams_check::Norm::Whole, Norm::Rms => adams_check::Norm::Rms };
    let orders: Vec<usize> = s.steps.iter().map(|i| i.order).collect();
    let mut g = |t: f64, y: &[f64]| { let mut d = vec![0.0; n]; f(t, y, &mut d); d };
    trajectory(&mut g, &Claim { start: (s.t[0], y0), end: s.t_end, t: &s.t, y: &s.y, orders: &orders, rtol: s.rtol, atol: &atol, norm })
}

/// position and velocity on the ellipse a = 1, mu = 1 at time t from the pericentre
pub fn kepler(e: f64, t: f64) -> [f64; 4] {
    let m = t.rem_euclid(2.0 * std::f64::consts::PI);
    let mut u = m + e * m.sin();
    for _ in 0..60 {
        u -= (u - e * u.sin() - m) / (1.0 - e * u.cos());
    }
    let (s, c) = u.sin_cos();
    let b = (1.0 - e * e).sqrt();
    let v = 1.0 / (1.0 - e * c);
    [c - e, b * s, -s * v, b * c * v]
}
pub fn kepler_rhs(_: f64, y: &[f64], d: &mut [f64]) {
    let r = y[0].hypot(y[1]).powi(3);
    (d[0], d[1], d[2], d[3]) = (y[2], y[3], -y[0] / r, -y[1] / r);
}
