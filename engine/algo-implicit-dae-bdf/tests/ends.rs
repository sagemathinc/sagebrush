//! A solution that ends inside the interval: SPEC.md, "A solution that ends". And runs that are slow, or whose Newton iteration
//! often fails, but that get there.
use implicit_dae_bdf::{solve_to, Error, Jacobian, Norm, Options, Output, Sink, Step, Stop, Tol};
use std::cell::Cell;

struct Last(f64, usize);
impl Sink<()> for Last {
    fn row(&mut self, _: f64, _: &[f64], _: &[f64]) -> Result<(), ()> {
        Ok(())
    }
    fn event(&mut self, _: usize, _: f64, _: &[f64], _: &[f64]) -> Result<(), ()> {
        Ok(())
    }
    fn step(&mut self, s: Step) -> Result<bool, ()> {
        (self.0, self.1) = (s.info.t, self.1 + 1);
        Ok(false)
    }
}
type F = fn(f64, &[f64], &[f64], &mut [f64]);
struct Case(&'static str, F, &'static [f64], &'static [f64], f64, f64);

/// Why it stopped (None: it arrived), where, and after how many steps. None at all: not after `most` values of F.
fn run(c: &Case, rtol: f64, atol: f64, most: u64) -> Option<(Option<Stop>, f64, usize)> {
    let &Case(_, f, y0, z0, t0, end) = c;
    let calls = Cell::new(0u64);
    let g = |t: f64, y: &[f64], z: &[f64], r: &mut [f64]| {
        calls.set(calls.get() + 1);
        f(t, y, z, r);
        Ok::<(), ()>(())
    };
    // (as ode15i gives them)
    let opt = Options { rtol: Tol::Scalar(rtol), atol: Tol::Scalar(atol), norm: Norm::Max, max_step: Some((end - t0).abs() / 10.0), first_step_ends: false, ..Options::default() };
    let mut last = Last(t0, 0);
    match solve_to(g, Jacobian::Differences, None, y0, z0, &Output::Steps { t0, end, refine: 1 }, &opt, &mut last, &|| calls.get() > most) {
        Ok(r) => Some((r.end.err(), last.0, last.1)),
        Err(Error::Cancelled) => None,
        Err(e) => panic!("{}: {e:?}", c.0),
    }
}

/// Nothing real follows after |t| = 1 (or t = 0): every run says so, soon, at nearly the right place.
#[test]
fn a_solution_that_ends() {
    let cases = [
        Case("y y' = -1/2", |_, y, z, r| r[0] = y[0] * z[0] + 0.5, &[1.0], &[-0.5], 0.0, 2.0),
        Case("the same, to 1e6", |_, y, z, r| r[0] = y[0] * z[0] + 0.5, &[1.0], &[-0.5], 0.0, 1e6),
        Case("the same, from -1", |_, y, z, r| r[0] = y[0] * z[0] + 0.5, &[1.0], &[-0.5], -1.0, 1.0),
        Case("the same, to 1.001", |_, y, z, r| r[0] = y[0] * z[0] + 0.5, &[1.0], &[-0.5], 0.0, 1.001),
        Case("backwards", |_, y, z, r| r[0] = y[0] * z[0] - 0.5, &[1.0], &[0.5], 0.0, -2.0),
        Case("y y' = -t", |t, y, z, r| r[0] = y[0] * z[0] + t, &[1.0], &[0.0], 0.0, 2.0),
        Case("beside one that goes on", |t, y, z, r| (r[0], r[1]) = (y[0] * z[0] + 0.5, z[1] + y[1] - t), &[1.0, 0.0], &[-0.5, 0.0], 0.0, 2.0),
        Case("x' = 1, x + y^2 = 1", |_, y, z, r| (r[0], r[1]) = (z[0] - 1.0, y[0] + y[1] * y[1] - 1.0), &[0.0, 1.0], &[1.0, -0.5], 0.0, 2.0),
    ];
    for c in &cases {
        for (rtol, atol) in [(1e-2, 1e-3), (1e-2, 1e-6), (1e-3, 1e-3), (1e-3, 1e-4), (1e-3, 1e-6), (1e-4, 1e-6), (1e-6, 1e-6), (1e-6, 1e-9), (1e-8, 1e-6), (1e-9, 1e-12)] {
            let got = run(c, rtol, atol, 200_000);
            let ends = if c.4 == -1.0 { 0.0 } else { 1.0 };
            assert!(matches!(got, Some((Some(_), t, _)) if (t.abs() - ends).abs() < 0.03), "{} {rtol:e} {atol:e}: {got:?}", c.0);
        }
    }
}

/// Dry friction that sticks, then lets go: at rest y' jumps between -1 and 1, Newton's method fails in every second step and a step is as
/// short as the tolerance for y, up to hundreds of thousands of them, though the end is far. They arrive, so nothing may stop them.
#[test]
fn a_slow_run_that_arrives() {
    let cases = [
        Case("sticks, lets go", |t, y, z, r| r[0] = z[0] + y[0].signum() - 2.0 * t.sin(), &[0.1], &[-1.0], 0.0, 100.0),
        Case("the same, longer", |t, y, z, r| r[0] = z[0] + y[0].signum() - 2.0 * t.sin(), &[0.1], &[-1.0], 0.0, 1000.0),
        Case("with a mass", |t, y, z, r| (r[0], r[1]) = (z[0] - y[1], z[1] + y[1].signum() + y[0] - 4.0 * t.sin()), &[0.0, 0.1], &[0.1, -1.0], 0.0, 100.0),
    ];
    for c in &cases {
        for (rtol, atol) in [(1e-2, 1e-3), (1e-3, 1e-3)] {
            let got = run(c, rtol, atol, 4_000_000);
            assert!(matches!(got, Some((None, _, steps)) if steps > 50_000), "{} {rtol:e} {atol:e}: {got:?}", c.0);
        }
    }
    // very stiff starts and a layer: the first steps are 1e-12 and less of the interval
    let stiff = [
        // (the reactions of H. H. Robertson, "The solution of a set of reaction rate equations", 1966)
        Case("robertson", |_, y, z, r| {
            r[0] = z[0] + 0.04 * y[0] - 1e4 * y[1] * y[2];
            r[1] = z[1] - 0.04 * y[0] + 1e4 * y[1] * y[2] + 3e7 * y[1] * y[1];
            r[2] = y[0] + y[1] + y[2] - 1.0;
        }, &[1.0, 0.0, 0.0], &[-0.04, 0.04, 0.0], 0.0, 1e11),
        Case("y' = -1e12 (y - cos t)", |t, y, z, r| r[0] = z[0] + 1e12 * (y[0] - t.cos()), &[0.0], &[1e12], 0.0, 10.0),
        // (ours: slow along y = 2x - x^3, then a jump, after 1.4 and 1.9 in turn)
        Case("relaxation", |_, y, z, r| (r[0], r[1]) = (2e-4 * z[0] - 2.0 * y[0] + y[0].powi(3) + y[1], z[1] - y[0] - 0.2), &[1.0, 1.0], &[0.0, 1.2], 0.0, 2e3),
    ];
    for c in &stiff {
        for (rtol, atol) in [(1e-3, 1e-6), (1e-6, 1e-9)] {
            let got = run(c, rtol, atol, 4_000_000);
            assert!(matches!(got, Some((None, ..))), "{} {rtol:e} {atol:e}: {got:?}", c.0);
        }
    }
}
