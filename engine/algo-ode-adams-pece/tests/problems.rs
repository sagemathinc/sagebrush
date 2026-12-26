//! Problems with known solutions, every step looked at by check/.
mod common;
use common::*;
use ode_adams_pece::*;

type Rhs = Box<dyn Fn(f64, &[f64], &mut [f64])>;
type Exact = Box<dyn Fn(f64) -> Vec<f64>>;
struct Problem { name: &'static str, f: Rhs, y: Exact, t0: f64, tf: f64, worst: f64 }

/// `worst`: accepted global error at any step in tolerances, max(rtol |y|, atol) with |y|
/// at t, or 1.5 where y passes through 0
fn problems() -> Vec<Problem> {
    let mut v: Vec<Problem> = vec![];
    let mut add = |name, f: Rhs, y: Exact, t0, tf, worst| v.push(Problem { name, f, y, t0, tf, worst });
    let grow = || -> (Rhs, Exact) { (Box::new(|t, y, d| d[0] = y[0] * t.cos()), Box::new(|t| vec![t.sin().exp()])) };
    add("y cos t", grow().0, grow().1, 0.0, 20.0, 30.0);
    add("y cos t, backwards", grow().0, grow().1, 20.0, 0.0, 30.0);
    add("y cos t, over 0", grow().0, grow().1, -3.0, 4.0, 30.0);
    add("oscillator", Box::new(|_, y, d| (d[0], d[1]) = (y[1], -y[0])), Box::new(|t| vec![t.cos(), -t.sin()]), 0.0, 30.0, 300.0);
    add("logistic", Box::new(|_, y, d| d[0] = y[0] * (1.0 - y[0])), Box::new(|t| vec![1.0 / (1.0 + 99.0 * (-t).exp())]), 0.0, 30.0, 50.0);
    add("quadrature", Box::new(|t, _, d| d[0] = 1.0 / (1.0 + t * t)), Box::new(|t| vec![t.atan()]), -10.0, 10.0, 30.0);
    add("decay", Box::new(|_, y, d| d[0] = -y[0]), Box::new(|t| vec![(-t).exp()]), 0.0, 40.0, 30.0);
    add("1/t", Box::new(|_, y, d| d[0] = -y[0] * y[0]), Box::new(|t| vec![1.0 / t]), 0.01, 100.0, 50.0);
    add("Bessel J0", Box::new(|t, y, d| (d[0], d[1]) = (y[1], -y[1] / t - y[0])), Box::new(|t| { let (a, b) = bessel(t); vec![a, -b] }), 0.5, 10.0, 200.0);
    v
}
/// J0 and J1 by their power series
fn bessel(t: f64) -> (f64, f64) {
    let q = -0.25 * t * t;
    let (mut a, mut b, mut term) = (0.0, 0.0, 1.0);
    for m in 0..60 {
        a += term;
        b += term / (m + 1) as f64;
        term *= q / ((m + 1) * (m + 1)) as f64;
    }
    (a, 0.5 * t * b)
}

#[test]
fn known_solutions() {
    for norm in [Norm::Max, Norm::Whole, Norm::Rms] {
        let (mut steps, mut value, mut error) = (0, 0.0f64, 0.0f64);
        for p in problems() {
            for q in 1..=13 {
                let rtol = 10f64.powi(-q);
                let atol = 1e-2 * rtol;
                let y0 = (p.y)(p.t0);
                let o = Options { norm, dense: true, ..options(rtol, atol) };
                let s = run(&p.f, p.t0, p.tf, &y0, &o).unwrap();
                assert_eq!(s.t_end.to_bits(), p.tf.to_bits());
                let c = checked(&p.f, &y0, &s, &o).unwrap_or_else(|e| panic!("{} {q}: {e:?}", p.name));
                if q <= 8 {
                    // the estimates given are those of the definition, in this norm
                    assert!(c.errors.iter().zip(&s.steps).all(|(e, i)| (e - i.error).abs() < 1e-3), "{} {q} {norm:?}", p.name);
                }
                (steps, value, error) = (steps + s.steps.len(), value.max(c.value), error.max(c.error));
                assert_eq!(s.stats.steps, s.steps.len() as u64);
                assert_eq!(s.stats.rhs, 2 + 2 * s.stats.steps + s.stats.rejected);
                let off = |t: f64, y: &[f64]| {
                    let e = (p.y)(t);
                    let big = e.iter().fold(0.0f64, |a, b| a.max(b.abs()));
                    let tol = |v: f64| match norm { Norm::Max if e.len() == 1 && p.name != "quadrature" => (rtol * v.abs()).max(atol), Norm::Max => 1.5 * rtol, Norm::Whole => rtol * big, Norm::Rms => rtol * v.abs() + atol };
                    y.iter().zip(&e).map(|(a, b)| (a - b).abs() / tol(*b)).fold(0.0, f64::max)
                };
                let at_steps = s.t.iter().zip(&s.y).map(|(t, y)| off(*t, y)).fold(0.0, f64::max);
                // between the steps the error is that of the steps and at most a few tolerances more
                let d = s.dense.as_ref().unwrap();
                let between = (0..2000).map(|i| { let t = p.t0 + (p.tf - p.t0) * i as f64 / 1999.0; off(t, &d.eval(t).unwrap().0) }).fold(0.0, f64::max);
                println!("{norm:?} {:20} 1e-{q:<2} calls {:5} error in tolerances: at steps {at_steps:8.2} between {between:8.2}", p.name, s.stats.rhs);
                if norm == Norm::Max {
                    assert!(at_steps < p.worst && between < 1.5 * at_steps + 5.0, "{} 1e-{q}: {at_steps} {between}", p.name);
                }
                assert_eq!(s.stiff, None);
            }
        }
        println!("{norm:?}: {steps} steps; off the formula by at most {value:.1e}, error estimate at most {error:.4} tolerances");
    }
}

/// The norms where they differ much: 12 unknowns of sizes 1e-6 to 1e6, one of them active.
#[test]
fn norms() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| {
        d[0] = y[0] * t.cos();
        for l in 1..12 {
            d[l] = 0.1 * y[l] * (t * l as f64).sin();
        }
    };
    let y0: Vec<f64> = (0..12).map(|l| 10f64.powi(l - 5)).collect();
    let mut calls = vec![];
    for norm in [Norm::Max, Norm::Whole, Norm::Rms] {
        let o = Options { norm, atol: Tol::Vector((0..12).map(|l| 10f64.powi(l % 4 - 6)).collect()), ..options(1e-5, 0.0) };
        let s = run(&f, 0.0, 20.0, &y0, &o).unwrap();
        let c = checked(&f, &y0, &s, &o).unwrap();
        assert!(c.errors.iter().zip(&s.steps).all(|(e, i)| (e - i.error).abs() < 1e-3), "{norm:?}");
        calls.push(s.stats.rhs);
    }
    println!("calls {calls:?}");
}

#[test]
fn kepler_orbits() {
    for e in [0.1, 0.5, 0.9] {
        for q in [3, 6, 9, 12] {
            let rtol = 10f64.powi(-q);
            let y0 = kepler(e, 0.0);
            let tf = 20.0 * std::f64::consts::PI;
            let o = options(rtol, 1e-3 * rtol);
            let s = run(&kepler_rhs, 0.0, tf, &y0, &o).unwrap();
            checked(&kepler_rhs, &y0, &s, &o).unwrap();
            let end = kepler(e, tf);
            let err = s.y_end.iter().zip(end).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
            println!("e {e} rtol 1e-{q}: error {err:.1e}, {} calls", s.stats.rhs);
            if q >= 9 {
                assert!(err < rtol * if e > 0.8 { 3e6 } else { 1e5 });
            }
        }
    }
}

#[test]
fn arenstorf_closes() {
    // the orbit and its period as published (Gander and Hairer 2008; PROVENANCE.md)
    let m = 0.012277471;
    let f = move |_: f64, y: &[f64], d: &mut [f64]| {
        let n = 1.0 - m;
        let (a, b) = (((y[0] + m).powi(2) + y[1] * y[1]).powf(1.5), ((y[0] - n).powi(2) + y[1] * y[1]).powf(1.5));
        (d[0], d[1]) = (y[2], y[3]);
        d[2] = y[0] + 2.0 * y[3] - n * (y[0] + m) / a - m * (y[0] - n) / b;
        d[3] = y[1] - 2.0 * y[2] - n * y[1] / a - m * y[1] / b;
    };
    let y0 = [0.994, 0.0, 0.0, -2.00158510637908252240537862224];
    for (rtol, most) in [(1e-9, 1e-4), (1e-12, 1e-7)] {
        let s = run(&f, 0.0, 17.0652165601579625588917206249, &y0, &options(rtol, rtol)).unwrap();
        let gap = (s.y_end[0] - y0[0]).hypot(s.y_end[1]);
        println!("rtol {rtol:e}: gap {gap:.1e}, {} calls", s.stats.rhs);
        assert!(gap < most);
    }
}

#[test]
fn max_order_is_kept_and_costs() {
    let f = |t: f64, y: &[f64], d: &mut [f64]| d[0] = y[0] * t.cos();
    let mut calls = vec![];
    for k in 1..=12 {
        let o = Options { max_order: k, ..options(1e-6, 1e-8) };
        let s = run(&f, 0.0, 20.0, &[1.0], &o).unwrap();
        assert!(s.steps.iter().all(|i| i.order <= k));
        checked(&f, &[1.0], &s, &o).unwrap();
        assert!((s.y_end[0] - 20f64.sin().exp()).abs() < 1e-4);
        calls.push(s.stats.rhs);
    }
    println!("{calls:?}");
    assert!(calls[0] > 10 * calls[11]);
}
