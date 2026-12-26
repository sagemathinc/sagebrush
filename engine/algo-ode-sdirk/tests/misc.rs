//! Input that is refused, how runs end, options, odd numbers.
mod common;
use common::Rng;
use ode_sdirk::*;

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn decay() -> Problem<'static, u32> {
    Problem::new(|_: f64, y: &[f64], o: &mut [f64]| {
        o.iter_mut().zip(y).for_each(|(o, y)| *o = -y);
        Ok(())
    })
}
fn steps() -> Output {
    Output::Steps(0.0, 1.0)
}

#[test]
fn refused() {
    let o = Options::default();
    let go = |y: &[f64], out: Output, o: &Options| solve(&mut decay(), y, &out, o).map(|_| ());
    assert_eq!(go(&[], steps(), &o), Err(Error::Size));
    assert_eq!(go(&[f64::NAN], steps(), &o), Err(Error::NotFinite));
    assert_eq!(go(&[1.0], Output::Times(vec![]), &o), Err(Error::Times));
    assert_eq!(go(&[1.0], Output::Times(vec![0.0, 1.0, 0.5]), &o), Err(Error::Times));
    assert_eq!(go(&[1.0], Output::Times(vec![0.0, 1.0, 0.0]), &o), Err(Error::Times));
    assert_eq!(go(&[1.0], Output::Steps(0.0, f64::INFINITY), &o), Err(Error::Times));
    assert_eq!(go(&[1.0], Output::Steps(-1e308, 1e308), &o), Err(Error::Times));
    assert_eq!(go(&[1.0], Output::Steps(f64::NAN, 1.0), &o), Err(Error::Times));
    for (r, a) in [(-1.0, 1.0), (f64::NAN, 1.0), (1.5, 1.0), (1e-3, -1.0), (1e-3, f64::NAN), (1e-3, f64::INFINITY), (0.0, 0.0), (1e-15, 0.0)] {
        assert_eq!(go(&[1.0], steps(), &Options { rtol: Tol::Scalar(r), atol: Tol::Scalar(a), ..o.clone() }), Err(Error::Tolerance));
    }
    assert_eq!(go(&[1.0], steps(), &Options { rtol: Tol::Vector(vec![1e-3; 2]), ..o.clone() }), Err(Error::Size));
    for x in [0.0, -1.0, f64::NAN] {
        assert_eq!(go(&[1.0], steps(), &Options { first_step: Some(x), ..o.clone() }), Err(Error::Options));
        assert_eq!(go(&[1.0], steps(), &Options { first_limit: Some(x), ..o.clone() }), Err(Error::Options));
        assert_eq!(go(&[1.0], steps(), &Options { max_step: Some(x), ..o.clone() }), Err(Error::Options));
    }
    assert_eq!(go(&[1.0], steps(), &Options { fixed_steps: Some(0), ..o.clone() }), Err(Error::Options));
    let mut p = decay();
    p.mass = Some(vec![1.0; 3]);
    assert_eq!(solve(&mut p, &[1.0, 1.0], &steps(), &o).map(|_| ()), Err(Error::Size));
    p.mass = Some(vec![1.0, 0.0, 0.0, f64::INFINITY]);
    assert_eq!(solve(&mut p, &[1.0, 1.0], &steps(), &o).map(|_| ()), Err(Error::NotFinite));
}

#[test]
fn endings() {
    // the caller's error at every possible call
    for pair in PAIRS {
        for stop in 0..60 {
            let mut left = stop;
            let mut p = Problem::new(move |_: f64, y: &[f64], o: &mut [f64]| {
                o[0] = -y[0];
                left -= 1;
                if left < 0 {
                    Err(7u32)
                } else {
                    Ok(())
                }
            });
            let s = solve(&mut p, &[1.0], &steps(), &Options { pair, max_step: Some(0.01), ..Options::default() }).unwrap();
            assert_eq!(s.status, Status::User(7));
            assert_eq!(s.stats.f_calls, stop as usize + 1);
            assert_eq!(s.t.len(), s.y.len());
        }
    }
    let s = solve(&mut decay(), &[1.0], &steps(), &Options { max_steps: Some(3), ..Options::default() }).unwrap();
    assert_eq!((s.status, s.t.len()), (Status::MaxSteps, 4));
    assert_eq!(s.reached, s.t[3]);
    // atol = 0 and y through 0: no accuracy there
    let o = Options { atol: Tol::Scalar(0.0), ..Options::default() };
    let mut p = Problem::new(|_: f64, _: &[f64], o: &mut [f64]| {
        o[0] = 1.0;
        Ok::<(), u32>(())
    });
    let s = solve(&mut p, &[-1.0], &Output::Steps(0.0, 2.0), &o).unwrap();
    assert_eq!(s.status, Status::Done);
    assert!((s.y[s.y.len() - 1] - 1.0).abs() < 1e-3);
}

/// Stop at each of its questions, on a regular and a singular M: the run ends there, and says so.
#[test]
fn cancelled() {
    for mass in [None, Some(vec![1.0, 0.0, 0.0, 2.0]), Some(vec![1.0, 0.0, 0.0, 0.0])] {
        for output in [steps(), Output::Times((0..=50).map(|k| k as f64 / 50.0).collect())] {
            let asked = std::cell::Cell::new(0);
            let go = |stop: usize| {
                asked.set(0);
                let mut p = decay();
                p.mass = mass.clone();
                p.cancel = Box::new(|| {
                    asked.set(asked.get() + 1);
                    asked.get() == stop
                });
                solve(&mut p, &[1.0, 0.0], &output, &Options::default()).unwrap()
            };
            let whole = go(0);
            assert_eq!(whole.status, Status::Done);
            let all = asked.get();
            assert!(all >= whole.stats.steps && all > 10);
            for stop in 1..=all {
                let s = go(stop);
                assert_eq!((s.status, asked.get()), (Status::Cancelled, stop));
                assert!(s.t.len() * 2 == s.y.len() && s.t[..] == whole.t[..s.t.len()] && s.y[..] == whole.y[..s.y.len()]);
            }
        }
    }
}

/// A factorization asks too, whatever its size: some milliseconds of multiplications between two questions. And n has no bound of ours.
#[test]
fn large() {
    let n = 2100;
    let asked = std::cell::Cell::new(0);
    let mut p = decay();
    p.jacobian = Some(Box::new(move |_, _, j| {
        j.iter_mut().step_by(n + 1).for_each(|x| *x = -1.0);
        Ok(())
    }));
    p.cancel = Box::new(|| {
        asked.set(asked.get() + 1);
        false
    });
    let s = solve(&mut p, &vec![1.0; n], &steps(), &Options { rtol: Tol::Scalar(0.1), atol: Tol::Scalar(0.1), ..Options::default() }).unwrap();
    drop(p);
    assert_eq!(s.status, Status::Done);
    assert!(asked.get() > s.stats.factorizations * 500, "{} {}", asked.get(), s.stats.factorizations);
}

/// Watched: the same steps, each with its end and its interpolant, nothing kept, and an end where the watcher wants it.
#[test]
fn watched() {
    for pair in PAIRS {
        for (a, b) in [(0.0, 1.0), (1.0, -0.5)] {
            let (out, o) = (Output::Steps(a, b), Options { pair, dense: true, ..Options::default() });
            let kept = solve(&mut decay(), &[1.0, 3.0], &out, &o).unwrap();
            let dense = kept.dense.as_ref().unwrap();
            for last in [usize::MAX, 4] {
                let mut k = 0;
                let mut p = decay();
                p.watch = Some(Box::new(|s: &Step| {
                    let y = &kept.y[2 * k..2 * k + 2];
                    assert_eq!((s.start, s.end, s.y), (kept.t[k], kept.t[k + 1], &kept.y[2 * k + 2..2 * k + 4]));
                    for x in [0.25, 0.5] {
                        let t = s.start + x * (s.end - s.start);
                        let want = dense.eval(t).unwrap();
                        for j in 0..2 {
                            let got = y[j] + s.piece.chunks(2).rev().fold(0.0, |v, c| (v + c[j]) * x);
                            assert!((got - want[j]).abs() < 1e-13);
                        }
                    }
                    k += 1;
                    Ok(k == last)
                }));
                let s = solve(&mut p, &[1.0, 3.0], &out, &o).unwrap();
                drop(p);
                assert!(s.t.is_empty() && s.y.is_empty() && s.errors.is_empty() && s.dense.is_none());
                if last == 4 {
                    assert_eq!((s.status, s.reached, k), (Status::Ended, kept.t[4], 4));
                } else {
                    assert_eq!((s.status, s.stats, k), (Status::Done, kept.stats, kept.t.len() - 1));
                }
            }
            let mut p = decay();
            p.watch = Some(Box::new(|_| Err(9)));
            assert_eq!(solve(&mut p, &[1.0, 3.0], &out, &o).unwrap().status, Status::User(9));
        }
    }
}

/// `first_limit` only makes the first step smaller.
#[test]
fn first_limit() {
    let first = |first_limit| {
        let s = solve(&mut decay(), &[1.0], &steps(), &Options { first_limit, ..Options::default() }).unwrap();
        s.t[1]
    };
    let own = first(None);
    assert_eq!((first(Some(1.0)), first(Some(own / 8.0))), (own, own / 8.0));
}

/// Vector tolerances and the two norms: one bad unknown among 1000 is not hidden in the maximum.
#[test]
fn norms() {
    let error = |norm| {
        let mut p = Problem::new(|t: f64, y: &[f64], o: &mut [f64]| {
            o.iter_mut().zip(y).for_each(|(o, y)| *o = -y);
            o[0] = -10.0 * (y[0] - (5.0 * t).sin());
            Ok::<(), ()>(())
        });
        let mut y0 = vec![0.0; 300];
        y0[0] = 1.0;
        let s = solve(&mut p, &y0, &Output::Steps(0.0, 3.0), &Options { norm, atol: Tol::Scalar(1e-3), ..Options::default() }).unwrap();
        assert_eq!(s.status, Status::Done);
        // y = c e^(-10 t) + (100 sin 5t - 50 cos 5t) / 125
        let exact = |t: f64| 1.4 * (-10.0 * t).exp() + (100.0 * (5.0 * t).sin() - 50.0 * (5.0 * t).cos()) / 125.0;
        s.t.iter().zip(s.y.chunks(300)).map(|(t, y)| (y[0] - exact(*t)).abs()).fold(0.0, f64::max)
    };
    let (max, rms) = (error(Norm::Max), error(Norm::Rms));
    println!("n = 300, one active unknown, tolerance 1e-3: largest error {max:.1e} (Max), {rms:.1e} (Rms)");
    assert!(max < 3e-3);
    let o = Options { rtol: Tol::Vector(vec![1e-3, 1e-8]), atol: Tol::Vector(vec![1e-6, 1e-10]), pair: Pair::Esdirk54, ..Options::default() };
    let s = solve(&mut decay(), &[1.0, 1.0], &steps(), &o).unwrap();
    assert!((s.y[s.y.len() - 1] - (-1f64).exp()).abs() < 1e-7);
}

/// No panic, finite outputs in order, whatever the numbers.
#[test]
fn odd_numbers() {
    let mut g = Rng(2026);
    const ODD: [f64; 16] =
        [0.0, -0.0, 1.0, -1.0, 1e-320, -1e-320, 2.3e-308, 1e-200, 1e200, -1e200, 1.7e308, -1.7e308, f64::NAN, f64::INFINITY, 1e-16, 1e16];
    let mut ends = std::collections::BTreeMap::new();
    for _ in 0..30_000 {
        let n = 1 + g.below(3);
        let mut odd = |p: f64| if g.u() < p { ODD[g.below(16)] } else { g.s(2.0) };
        let y0: Vec<f64> = (0..n).map(|_| odd(0.2)).collect();
        let a: Vec<f64> = (0..n * n + n).map(|_| odd(0.2)).collect();
        let m: Vec<f64> = (0..n * n).map(|_| odd(0.2)).collect();
        let jac: Vec<f64> = (0..n * n).map(|_| odd(0.3)).collect();
        let (t0, tf) = (odd(0.3), odd(0.3));
        let (r, at) = (odd(0.2).abs() * 1e-3, odd(0.2).abs() * 1e-3);
        let (h, hm) = (odd(0.3).abs(), odd(0.3).abs());
        let shape = g.below(3);
        let mut p = Problem::new(move |t: f64, y: &[f64], o: &mut [f64]| {
            for i in 0..n {
                let l: f64 = (0..n).map(|j| a[i * n + j] * y[j]).sum();
                o[i] = match shape {
                    0 => l + a[n * n + i],
                    1 => l * y[i] + t,
                    _ => a[n * n + i] / l,
                };
            }
            Ok::<(), ()>(())
        });
        if g.u() < 0.4 {
            p.mass = Some(m);
        }
        if g.u() < 0.3 {
            p.jacobian = Some(Box::new(move |_, _, j| {
                j.copy_from_slice(&jac);
                Ok(())
            }));
        }
        let o = Options {
            pair: PAIRS[g.below(3)],
            rtol: Tol::Scalar(r),
            atol: Tol::Scalar(at),
            norm: if g.u() < 0.5 { Norm::Max } else { Norm::Rms },
            first_step: (g.u() < 0.3).then_some(h),
            first_limit: None,
            max_step: (g.u() < 0.3).then_some(hm),
            max_steps: Some(200),
            dense: g.u() < 0.5,
            fixed_steps: (g.u() < 0.1).then_some(5),
        };
        let out = if g.u() < 0.5 { Output::Steps(t0, tf) } else { Output::Times(vec![t0, t0 + 0.3 * (tf - t0), tf]) };
        let name = match solve(&mut p, &y0, &out, &o) {
            Err(e) => format!("Err {e:?}"),
            Ok(s) => {
                assert!(s.y.iter().chain(&s.t).all(|x| x.is_finite()));
                assert_eq!(s.y.len(), n * s.t.len());
                assert!(s.t.windows(2).all(|w| if tf >= t0 { w[0] <= w[1] } else { w[0] >= w[1] }));
                assert!((s.status == Status::Done) == (s.reached == tf));
                if s.status == Status::Done {
                    assert_eq!(s.t[s.t.len() - 1], tf);
                }
                if let Some(d) = s.dense {
                    for t in &s.t {
                        assert!(d.eval(*t).is_some());
                    }
                }
                format!("{:?}", s.status)
            }
        };
        *ends.entry(name).or_insert(0) += 1;
    }
    println!("{ends:?}");
}

/// Units of y and t from 2^-500 to 2^500: the same steps, and values equal but for the unit.
#[test]
fn units() {
    let base = |pair, norm, y: f64, t: f64| {
        let mut p = Problem::new(move |x: f64, v: &[f64], o: &mut [f64]| {
            let (a, b, s) = (v[0] / y, v[1] / y, x / t);
            o[0] = (-1e3 * (a - b * b) + s.cos()) * (y / t);
            o[1] = (a - 2.0 * b) * (y / t);
            Ok::<(), ()>(())
        });
        let o = Options { pair, norm, rtol: Tol::Scalar(1e-5), atol: Tol::Scalar(1e-8 * y), ..Options::default() };
        solve(&mut p, &[y, 2.0 * y], &Output::Steps(0.0, 3.0 * t), &o).unwrap()
    };
    for pair in PAIRS {
        for norm in [Norm::Max, Norm::Rms] {
            let a = base(pair, norm, 1.0, 1.0);
            assert_eq!(a.status, Status::Done);
            for e in [-500, -100, 100, 500] {
                let unit = 2f64.powi(e);
                for (y, t) in [(unit, 1.0), (1.0, unit), (unit, unit)] {
                    let b = base(pair, norm, y, t);
                    assert_eq!(b.status, Status::Done);
                    assert_eq!(a.stats, b.stats, "{pair:?} {y:e} {t:e}");
                    assert!(a.y.iter().zip(&b.y).all(|(a, b)| (a - b / y).abs() <= 1e-12 * a.abs()));
                }
            }
        }
    }
}
