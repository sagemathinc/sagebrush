#![allow(dead_code)]
use ode_rosenbrock::*;
use rosenbrock_check::Coefficients;

pub const METHODS: [Method; 3] = [Method::Ode23s, Method::Ros3p, Method::Rodas5p];

pub fn coefficients(m: Method) -> Coefficients {
    let t = m.tableau();
    let cut = |r: &[f64; 8]| r[..t.stages].to_vec();
    let rows = |r: &[[f64; 8]]| r.iter().map(cut).collect();
    Coefficients {
        gamma: t.gamma,
        a: rows(t.a),
        c: rows(t.c),
        d: cut(&t.d),
        alpha: cut(&t.alpha),
        m: cut(&t.m),
        e: rows(t.e),
        dense: rows(t.dense),
        order: t.order,
        estimate_order: t.estimate_order as usize,
        dense_order: [2, 3, 4][m as usize],
        companion_order: if m == Method::Ode23s { 3 } else { 0 },
        last: t.last,
        embedded: if m == Method::Rodas5p { Some(7) } else { None },
    }
}

/// splitmix64, for the tests only
#[derive(Clone)]
pub struct Rng(pub u64);
impl Rng {
    pub fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn s(&mut self, a: f64) -> f64 {
        a * (2.0 * self.u() - 1.0)
    }
}

/// The system behind a `dyn`, so that the solver is compiled once for each test file and not for every closure.
struct Any<'a, E>(&'a mut dyn System<Error = E>);
impl<E> System for Any<'_, E> {
    type Error = E;
    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), E> {
        self.0.rhs(t, y, out)
    }
    fn jacobian(&mut self, t: f64, y: &[f64], jac: &mut [f64]) -> Result<bool, E> {
        self.0.jacobian(t, y, jac)
    }
    fn time_derivative(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<bool, E> {
        self.0.time_derivative(t, y, out)
    }
}
pub fn solve<S: System>(s: &mut S, m: Method, t0: f64, tf: f64, y0: &[f64], o: &Options) -> Result<Solution, Error<S::Error>> {
    ode_rosenbrock::solve(&mut Any(s), m, t0, tf, y0, o)
}
pub fn solve_fixed<S: System>(s: &mut S, m: Method, t0: f64, tf: f64, y0: &[f64], steps: usize, o: &Options) -> Result<Solution, Error<S::Error>> {
    ode_rosenbrock::solve_fixed(&mut Any(s), m, t0, tf, y0, steps, o)
}
