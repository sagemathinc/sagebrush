//! Mass matrices: regular, singular, of index 1 and above, and starts that violate the algebraic equations.
mod common;
use common::Rng;
use ode_sdirk::*;
use sdirk_check::path::{examine, Task};

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn run(f: impl FnMut(f64, &[f64], &mut [f64]), mass: &[f64], y0: &[f64], out: &Output, o: &Options) -> Solution<()> {
    let mut f = f;
    let mut p = Problem::new(move |t: f64, y: &[f64], d: &mut [f64]| {
        f(t, y, d);
        Ok::<(), ()>(())
    });
    p.mass = Some(mass.to_vec());
    solve(&mut p, y0, out, o).unwrap()
}

/// Kronecker form with random factors: M = P diag(I, N) Q, f = P diag(C, I) Q y + P g, N nilpotent of index nu
/// with a known solution y = Q^-1 x. Returns M, A, P, Q, the number of differential unknowns.
struct Pencil {
    n: usize,
    m: Vec<f64>,
    a: Vec<f64>,
    p: Vec<f64>,
}

fn product(n: usize, a: &[f64], b: &[f64]) -> Vec<f64> {
    (0..n * n).map(|k| (0..n).map(|l| a[k / n * n + l] * b[l * n + k % n]).sum()).collect()
}

fn pencil(g: &mut Rng, index: usize) -> Pencil {
    let n = 3 + g.below(4);
    let diff = n - index.max(1) - g.below(n - index.max(1));
    let any = |g: &mut Rng| -> Vec<f64> { (0..n * n).map(|k| g.s(0.5) + if k % (n + 1) == 0 { 2.0 } else { 0.0 }).collect() };
    let (p, q) = (any(g), any(g));
    let (mut m, mut a) = (vec![0.0; n * n], vec![0.0; n * n]);
    for i in 0..n {
        if i < diff {
            m[i * n + i] = 1.0;
            a[i * n + i] = -(10f64.powf(3.0 * g.u()));
        } else {
            a[i * n + i] = 1.0;
        }
    }
    for i in 1..index {
        m[(diff + i - 1) * n + diff + i] = 1.0;
    }
    Pencil { n, m: product(n, &p, &product(n, &m, &q)), a: product(n, &p, &product(n, &a, &q)), p }
}

/// Random full M of rank < n. Index 1: right to the end, with y as phi(t); index 2 and 3: refused at the start.
#[test]
fn kronecker() {
    let mut g = Rng(77);
    let mut worst = [0.0f64; 3];
    let mut counts = [0usize; 4];
    let mut missed = 0;
    for round in 0..600 {
        let index = 1 + round % 3;
        let Pencil { n, m, a, p } = pencil(&mut g, index);
        let w: Vec<f64> = (0..n).map(|_| 2.0 * g.u()).collect();
        let phi = move |t: f64| -> Vec<f64> { w.iter().enumerate().map(|(i, w)| (w * t + i as f64).sin() + 0.3).collect() };
        let slope = {
            let phi = phi.clone();
            move |t: f64| -> Vec<f64> { phi(t + 1e-5).iter().zip(phi(t - 1e-5)).map(|(a, b)| (a - b) / 2e-5).collect() }
        };
        let _ = &p;
        // f = A (y - phi) + M phi'
        let f = {
            let (phi, m, a) = (phi.clone(), m.clone(), a.clone());
            move |t: f64, y: &[f64], o: &mut [f64]| {
                let (v, d) = (phi(t), slope(t));
                for i in 0..n {
                    o[i] = (0..n).map(|j| a[i * n + j] * (y[j] - v[j]) + m[i * n + j] * d[j]).sum();
                }
            }
        };
        for (k, pair) in PAIRS.into_iter().enumerate() {
            let tol = 1e-4;
            let o = Options { pair, rtol: Tol::Scalar(tol), atol: Tol::Scalar(tol), ..Options::default() };
            let s = run(f.clone(), &m, &phi(0.0), &Output::Times((0..=20).map(|k| k as f64 / 10.0).collect()), &o);
            if index == 1 {
                assert_eq!(s.status, Status::Done, "{round}");
                for (t, y) in s.t.iter().zip(s.y.chunks(n)) {
                    for (a, b) in y.iter().zip(phi(*t)) {
                        worst[k] = worst[k].max((a - b).abs() / (tol * b.abs() + tol));
                    }
                }
                counts[0] += 1;
            } else if s.status == Status::HigherIndex {
                counts[index] += 1;
            } else {
                println!("not refused: {round}, index {index}: {:?}", s.status);
                missed += 1;
            }
        }
        if index == 1 {
            // off the constraint
            let mut y = phi(0.0);
            y.iter_mut().for_each(|y| *y += 0.5);
            let s = run(f, &m, &y, &Output::Steps(0.0, 2.0), &Options::default());
            assert!(matches!(s.status, Status::Inconsistent), "{round} {:?}", s.status);
            counts[1] += 1;
        }
    }
    println!("index 1: {} runs, largest error in tolerances {worst:?}; refused: {} bad starts, {} of index 2, {} of index 3", counts[0], counts[1], counts[2], counts[3]);
    assert!(worst.iter().all(|x| *x < 30.0));
    assert!(missed <= 12);
}

/// A pendulum with its length as the constraint has index 3, with the velocity 2, with the acceleration 1.
#[test]
fn pendulum() {
    let mut m = vec![0.0; 25];
    (0..4).for_each(|i| m[i * 6] = 1.0);
    let make = |which: usize| {
        move |_: f64, y: &[f64], o: &mut [f64]| {
            let (x, z, u, v, l) = (y[0], y[1], y[2], y[3], y[4]);
            let last = match which {
                3 => x * x + z * z - 1.0,
                2 => x * u + z * v,
                _ => u * u + v * v - l * (x * x + z * z) - 9.81 * z,
            };
            o.copy_from_slice(&[u, v, -l * x, -l * z - 9.81, last]);
        }
    };
    for pair in PAIRS {
        let o = Options { pair, rtol: Tol::Scalar(1e-7), atol: Tol::Scalar(1e-9), ..Options::default() };
        for which in [2, 3] {
            assert_eq!(run(make(which), &m, &[1.0, 0.0, 0.0, 0.0, 0.0], &Output::Steps(0.0, 1.0), &o).status, Status::HigherIndex);
        }
        let s = run(make(1), &m, &[1.0, 0.0, 0.0, 0.0, 0.0], &Output::Steps(0.0, 1.0), &o);
        assert_eq!(s.status, Status::Done);
        for y in s.y.chunks(5) {
            assert!((y[0] * y[0] + y[1] * y[1] - 1.0).abs() < 1e-4 && (0.5 * (y[2] * y[2] + y[3] * y[3]) + 9.81 * y[1]).abs() < 1e-3);
        }
    }
}

/// The unit matrix as M: the same within a tolerance (the stages are solved more closely). Equations multiplied by
/// powers of 2: the same bits. A diagonal of 1e-14 is regular.
#[test]
fn regular() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[-100.0 * (y[0] - t.cos()) + y[1], -y[1] * y[1]]);
    for pair in PAIRS {
        let o = Options { pair, ..Options::default() };
        let s = run(f, &[1.0, 0.0, 0.0, 1.0], &[1.0, 1.0], &Output::Steps(0.0, 3.0), &o);
        let mut p = Problem::new(move |t: f64, y: &[f64], d: &mut [f64]| {
            f(t, y, d);
            Ok::<(), ()>(())
        });
        let u = solve(&mut p, &[1.0, 1.0], &Output::Steps(0.0, 3.0), &o).unwrap();
        assert!(s.stats.steps.abs_diff(u.stats.steps) <= 2);
        assert!(s.y[s.y.len() - 2..].iter().zip(&u.y[u.y.len() - 2..]).all(|(a, b)| (a - b).abs() < 1e-3 * b.abs() + 1e-6));
        let scaled = |t: f64, y: &[f64], o: &mut [f64]| {
            f(t, y, o);
            o[0] *= 1024.0;
            o[1] /= 4096.0;
        };
        let v = run(scaled, &[1024.0, 0.0, 0.0, 1.0 / 4096.0], &[1.0, 1.0], &Output::Steps(0.0, 3.0), &o);
        assert_eq!((&v.t, &v.y), (&s.t, &s.y));
        // 1e-14 y2' = y1 - y2
        let s = run(|_, y, o| o.copy_from_slice(&[-y[1], y[0] - y[1]]), &[1.0, 0.0, 0.0, 1e-14], &[1.0, 1.0], &Output::Steps(0.0, 3.0), &o);
        assert_eq!(s.status, Status::Done);
        let e = (-3f64).exp();
        assert!(s.y[s.y.len() - 2..].iter().all(|y| (y - e).abs() < 5e-3 * e));
    }
}

/// The limit of `Inconsistent` is one tolerance; a start off by less is taken, and the first step repairs it.
/// The slope of the algebraic unknown inside the first step comes from the parabola (SPEC.md, "Method").
#[test]
fn start_off_the_constraint() {
    let f = |t: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[-y[0], y[1] - 1.0 - t.sin()]);
    let m = [1.0, 0.0, 0.0, 0.0];
    for pair in PAIRS {
        let o = Options { pair, atol: Tol::Scalar(1e-3), first_step: Some(0.05), dense: true, ..Options::default() };
        for (off, status) in [(0.9, Status::Done), (-0.9, Status::Done), (1.1, Status::Inconsistent), (-1.1, Status::Inconsistent)] {
            let s = run(f, &m, &[1.0, 1.0 + off * 2e-3], &Output::Steps(0.0, 1.0), &o);
            assert_eq!(s.status, status, "{pair:?} {off}");
        }
        let s = run(f, &m, &[1.0, 1.0], &Output::Steps(0.0, 1.0), &o);
        assert!(s.status == Status::Done && s.t[1] == 0.05);
        let d = s.dense.unwrap();
        for k in 1..20 {
            let t = 0.05 * k as f64 / 20.0;
            let e = d.eval(t).unwrap()[1] - 1.0 - t.sin();
            assert!(e.abs() < 5e-5, "{pair:?} {t} {e:e}");
        }
    }
}

/// Robertson with y1 + y2 + y3 = 1: at atol 1e-14 the increments of differences are lost in the constraint, and the
/// index can't be found (SPEC.md, "Singular M"). With J, or a larger atol for the algebraic unknown, it can.
#[test]
fn atol_too_small_for_differences() {
    for pair in PAIRS {
        let small = Tol::Scalar(1e-14);
        let one = Tol::Vector(vec![1e-6, 1e-16, 1e-6]);
        for (atol, exact, status) in [(small.clone(), false, Status::HigherIndex), (small, true, Status::Done), (one, false, Status::Done)] {
            let mut p: Problem<()> = Problem::new(|_: f64, y: &[f64], o: &mut [f64]| {
                let (a, b, c) = (0.04 * y[0], 1e4 * y[1] * y[2], 3e7 * y[1] * y[1]);
                o.copy_from_slice(&[b - a, a - b - c, y[0] + y[1] + y[2] - 1.0]);
                Ok(())
            });
            p.mass = Some(vec![1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0]);
            if exact {
                p.jacobian = Some(Box::new(|_, y, j| {
                    j.copy_from_slice(&[-0.04, 1e4 * y[2], 1e4 * y[1], 0.04, -1e4 * y[2] - 6e7 * y[1], -1e4 * y[1], 1.0, 1.0, 1.0]);
                    Ok(())
                }));
            }
            let o = Options { pair, atol, ..Options::default() };
            assert_eq!(solve(&mut p, &[1.0, 0.0, 0.0], &Output::Steps(0.0, 40.0), &o).unwrap().status, status, "{pair:?} {exact}");
        }
    }
}

/// An algebraic unknown that moves faster than the others: the interpolant and the mesh follow it.
#[test]
fn fast_algebraic() {
    for pair in PAIRS {
        let o = Options { pair, atol: Tol::Scalar(1e-4), ..Options::default() };
        let times: Vec<f64> = (0..=2000).map(|k| k as f64 / 1000.0).collect();
        let s = run(|t, y, o| o.copy_from_slice(&[-y[0], y[1] - (60.0 * t).sin()]), &[1.0, 0.0, 0.0, 0.0], &[1.0, 0.0], &Output::Times(times), &o);
        assert_eq!(s.status, Status::Done);
        let e = s.t.iter().zip(s.y.chunks(2)).map(|(t, y)| (y[1] - (60.0 * t).sin()).abs()).fold(0.0, f64::max);
        println!("{pair:?} algebraic sin 60 t: largest error {e:.1e}, {} steps", s.stats.steps);
        assert!(e < 3e-3);
    }
}

/// Steps of a run with full regular M, against Radau IIA.
#[test]
fn full_mass_against_radau() {
    let m = vec![2.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 1e-4];
    let f = |t: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[-y[0] + y[2], -2.0 * y[1] * y[1] + t.cos(), -100.0 * (y[2] - y[0] * y[1])]);
    for pair in PAIRS {
        let o = Options { pair, ..Options::default() };
        let s = run(f, &m, &[1.0; 3], &Output::Steps(0.0, 5.0), &o);
        assert_eq!(s.status, Status::Done);
        let mut g = f;
        let mut task = Task { f: &mut g, mass: Some(m.clone()), y0: vec![1.0; 3], t0: 0.0, tf: 5.0, rtol: 1e-3, atol: 1e-6 };
        let e = examine(&mut task, &s.t, &s.y, 10.0).unwrap();
        println!("{pair:?} largest local error {e:.2}");
        assert!(e < 3.0);
    }
}
