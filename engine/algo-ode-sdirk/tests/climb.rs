//! A search by hill climbing for the worst local error on a damped oscillator about a large constant,
//! where the exact solution of each step is known.
mod common;
use common::Rng;
use ode_sdirk::*;

/// x: log10 |lambda|, angle from the negative real axis, log10 amplitude, log10 rtol, log10 (|lambda| span)
fn local_error(pair: Pair, norm: Norm, x: &[f64; 5]) -> Option<f64> {
    let (l, amplitude, tol) = (10f64.powf(x[0]), 10f64.powf(x[2]), 10f64.powf(x[3]));
    let (a, b) = (-l * x[1].cos(), l * x[1].sin());
    let tf = 10f64.powf(x[4]) / l;
    let mut p = Problem::new(|_: f64, y: &[f64], o: &mut [f64]| {
        let (u, v) = (y[0] - 1.0, y[1] - 1.0);
        o.copy_from_slice(&[a * u - b * v, b * u + a * v]);
        Ok::<(), ()>(())
    });
    let o = Options { pair, norm, rtol: Tol::Scalar(tol), atol: Tol::Scalar(tol), max_steps: Some(3000), ..Options::default() };
    let s = solve(&mut p, &[1.0 + amplitude, 1.0], &Output::Steps(0.0, tf), &o).ok()?;
    if s.status != Status::Done && s.status != Status::MaxSteps {
        return None;
    }
    let mut worst = 0.0f64;
    for k in 1..s.t.len() {
        let h = s.t[k] - s.t[k - 1];
        let (y, z) = (&s.y[2 * k - 2..2 * k], &s.y[2 * k..2 * k + 2]);
        let (u, v) = (y[0] - 1.0, y[1] - 1.0);
        let (e, c, d) = ((a * h).exp(), (b * h).cos(), (b * h).sin());
        let exact = [1.0 + e * (c * u - d * v), 1.0 + e * (d * u + c * v)];
        for i in 0..2 {
            worst = worst.max((exact[i] - z[i]).abs() / (tol * y[i].abs().max(z[i].abs()) + tol));
        }
    }
    Some(worst)
}

fn climb(g: &mut Rng, pair: Pair, moves: usize) {
    let ends = [(-2.0, 8.0), (0.0, std::f64::consts::FRAC_PI_2), (-3.0, 0.5), (-7.0, -1.0), (-1.0, 4.0)];
    let mut top = (0.0, [0.0; 5]);
    for _ in 0..12 {
        let mut x: [f64; 5] = std::array::from_fn(|i| ends[i].0 + g.u() * (ends[i].1 - ends[i].0));
        let mut best = local_error(pair, Norm::Max, &x).unwrap_or(0.0);
        let mut width = 0.3;
        for _ in 0..moves {
            let y: [f64; 5] = std::array::from_fn(|i| (x[i] + g.s(width) * (ends[i].1 - ends[i].0)).clamp(ends[i].0, ends[i].1));
            match local_error(pair, Norm::Max, &y) {
                Some(e) if e > best => (x, best) = (y, e),
                _ => width = (width * 0.985f64).max(1e-3),
            }
        }
        if best > top.0 {
            top = (best, x);
        }
    }
    println!("{pair:?}: largest local error found {:.2} tolerances at {:.3?}", top.0, top.1);
    assert!(top.0 < 1.2);
}

/// A short search, part of every `cargo test`.
#[test]
fn worst_local_error() {
    let mut g = Rng(99);
    for pair in [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54] {
        climb(&mut g, pair, 40);
    }
}

/// The search of RESULTS.md, half a minute: cargo test --test climb -- --ignored
#[test]
#[ignore]
fn worst_local_error_long() {
    let mut g = Rng(99);
    for pair in [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54] {
        climb(&mut g, pair, 400);
    }
}
