//! Arbitrary input: no panic, no endless run, and `Ok` keeps its promise.
mod common;
use common::*;
use common::{solve, solve_fixed};
use ode_rosenbrock::*;

#[test]
fn arbitrary_problems() {
    problems(6_000);
}

/// cargo test --test fuzz -- --ignored: about 15 s
#[test]
#[ignore]
fn arbitrary_problems_in_full() {
    problems(60_000);
}

fn problems(count: u64) {
    let (mut ok, mut stopped, mut refused) = (0, 0, 0);
    for seed in 0..count {
        let mut r = Rng(seed ^ 0xABCD);
        let any = |r: &mut Rng| match (r.u() * 14.0) as usize {
            0 => 0.0,
            1 => -0.0,
            2 => 10f64.powf(r.s(320.0)) * r.s(1.0),
            3 => f64::from_bits((r.u() * 4096.0) as u64),
            4 => [f64::MAX, f64::MIN_POSITIVE, 1.0 + f64::EPSILON, 1.7e9][(r.u() * 4.0) as usize],
            5 if r.u() < 0.1 => [f64::NAN, f64::INFINITY, f64::NEG_INFINITY][(r.u() * 3.0) as usize],
            6 | 7 => 10f64.powf(r.s(9.0)) * r.s(1.0),
            _ => r.s(2.0),
        };
        let n = 1 + (r.u() * 3.0) as usize;
        let m = METHODS[(seed % 3) as usize];
        let y0: Vec<f64> = (0..n).map(|_| any(&mut r)).collect();
        let (t0, tf) = (if r.u() < 0.6 { 0.0 } else { any(&mut r) }, any(&mut r));
        let a: Vec<f64> = (0..n * n + 2 * n).map(|_| any(&mut r)).collect();
        let kind = (r.u() * 5.0) as usize;
        let f = |t: f64, y: &[f64], o: &mut [f64]| {
            for i in 0..n {
                o[i] = (0..n).map(|j| a[i * n + j] * y[j]).sum::<f64>() + a[n * n + i] * t;
                match kind {
                    0 => o[i] += y[i] * y[i] * a[n * n + n + i],
                    1 => o[i] = o[i].sqrt(),
                    2 => o[i] = if t > 0.5 * tf { f64::NAN } else { o[i] },
                    3 => o[i] = 1.0 / o[i],
                    _ => {}
                }
            }
        };
        let maybe = |r: &mut Rng, p: f64| if r.u() < p { Some(any(r).abs()) } else { None };
        let o = Options {
            weight: Weight::Sum,
            first_step_most: None,
            rtol: if r.u() < 0.8 { 10f64.powf(-1.0 - 8.0 * r.u()) } else { any(&mut r).abs() },
            atol: if r.u() < 0.8 { Tol::Scalar(10f64.powf(-9.0 * r.u())) } else { Tol::Vector((0..n).map(|_| any(&mut r).abs()).collect()) },
            mass: if r.u() < 0.3 { Some((0..n * n).map(|_| any(&mut r)).collect()) } else { None },
            first_step: maybe(&mut r, 0.2),
            max_step: maybe(&mut r, 0.2),
            max_steps: Some(300),
            output: if r.u() < 0.5 { Output::Steps { refine: 1 + (r.u() * 3.0) as usize } } else { Output::Times((0..=4).map(|i| if i == 4 { tf } else { t0 + (tf - t0) * i as f64 / 4.0 }).collect()) },
            dense: r.u() < 0.3,
            autonomous: r.u() < 0.2,
            central: [None, Some(true), Some(false)][(r.u() * 3.0) as usize],
            growth_check: r.u() < 0.8,
            jacobian_check: r.u() < 0.7,
        };
        let wrong = r.u() < 0.2;
        let run = if wrong {
            // a Jacobian that has nothing to do with f
            solve(&mut FunJac(f, |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&a[..n * n])), m, t0, tf, &y0, &o)
        } else {
            solve(&mut Fun(f), m, t0, tf, &y0, &o)
        };
        let s = match run {
            Ok(s) => {
                assert_eq!(s.t_end, tf, "seed {seed}");
                if let Output::Times(v) = &o.output {
                    assert_eq!(&s.t, v, "seed {seed}");
                }
                ok += 1;
                s
            }
            Err(Error::Stopped(_, s)) => {
                stopped += 1;
                *s
            }
            Err(_) => {
                refused += 1;
                continue;
            }
        };
        assert!(s.y_end.iter().chain(s.y.iter().flatten()).all(|x| x.is_finite()), "seed {seed} {m:?}");
        assert!(s.steps.iter().all(|q| q.error <= 1.0 && q.from != q.to), "seed {seed}");
        assert!(s.steps.windows(2).all(|w| w[0].to == w[1].from), "seed {seed}");
        assert_eq!(s.steps.last().map_or(t0, |q| q.to), s.t_end, "seed {seed}");
        if let Some((a, b)) = s.dense.as_ref().and_then(|d| d.range()) {
            assert_eq!((a, b), (t0, s.t_end), "seed {seed}");
        }
        let _ = solve_fixed(&mut Fun(f), m, t0, tf, &y0, 3, &o);
    }
    println!("{ok} reached tf, {stopped} stopped, {refused} refused");
    assert!(ok > count / 12 && stopped > count / 12);
}
