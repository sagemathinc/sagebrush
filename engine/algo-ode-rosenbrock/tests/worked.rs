//! Worked problems: orders, known solutions, and every step made again by check/.
mod common;
use common::*;
use common::{solve, solve_fixed};
use ode_rosenbrock::*;
use rosenbrock_check::{recheck, Problem, Run};

type F<'a> = &'a dyn Fn(f64, &[f64]) -> Vec<f64>;

/// f, f_y and f_t given, M optional
struct Exact<'a> {
    f: F<'a>,
    fy: &'a dyn Fn(f64, &[f64]) -> Vec<Vec<f64>>,
    ft: F<'a>,
}
impl System for Exact<'_> {
    type Error = ();
    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), ()> {
        out.copy_from_slice(&(self.f)(t, y));
        Ok(())
    }
    fn jacobian(&mut self, t: f64, y: &[f64], jac: &mut [f64]) -> Result<bool, ()> {
        jac.copy_from_slice(&(self.fy)(t, y).concat());
        Ok(true)
    }
    fn time_derivative(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<bool, ()> {
        out.copy_from_slice(&(self.ft)(t, y));
        Ok(true)
    }
}

fn vdp(t: f64, y: &[f64]) -> Vec<f64> {
    vec![y[1], (1.0 - y[0] * y[0]) * y[1] - y[0] + t.sin()]
}
fn vdp_y(_: f64, y: &[f64]) -> Vec<Vec<f64>> {
    vec![vec![0.0, 1.0], vec![-2.0 * y[0] * y[1] - 1.0, 1.0 - y[0] * y[0]]]
}
fn vdp_t(t: f64, _: &[f64]) -> Vec<f64> {
    vec![0.0, t.cos()]
}
fn robertson(_: f64, y: &[f64]) -> Vec<f64> {
    let (a, b) = (-0.04 * y[0] + 1e4 * y[1] * y[2], 3e7 * y[1] * y[1]);
    vec![a, -a - b, b]
}
fn robertson_y(_: f64, y: &[f64]) -> Vec<Vec<f64>> {
    let (a, b, c) = (1e4 * y[2], 1e4 * y[1], 6e7 * y[1]);
    vec![vec![-0.04, a, b], vec![0.04, -a - c, -b], vec![0.0, c, 0.0]]
}
fn zero(_: f64, y: &[f64]) -> Vec<f64> {
    vec![0.0; y.len()]
}
const ROB: Exact = Exact { f: &robertson, fy: &robertson_y, ft: &zero };
const VDP: Exact = Exact { f: &vdp, fy: &vdp_y, ft: &vdp_t };

fn far(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).fold(0.0, |m, (a, b)| m.max((a - b).abs()))
}
fn tol(r: f64) -> Options {
    Options { rtol: r, atol: Tol::Scalar(r), max_steps: Some(1_000_000), ..Options::default() }
}

/// The problem of the queue's entry. Errors must fall by 2^p, those of the estimate and of the interpolant too.
#[test]
fn orders() {
    let o = Options { dense: true, ..tol(1e-6) };
    let best = solve_fixed(&mut { VDP }, Method::Rodas5p, 0.0, 1.0, &[2.0, 0.0], 2000, &o).unwrap();
    let truth = best.dense.unwrap();
    for (m, p, steps) in [(Method::Ode23s, 2, 100), (Method::Ros3p, 3, 100), (Method::Rodas5p, 5, 20)] {
        let run = |n: usize| {
            let r = solve_fixed(&mut { VDP }, m, 0.0, 1.0, &[2.0, 0.0], n, &o).unwrap();
            let d = r.dense.as_ref().unwrap();
            let mid = (1..200).map(|i| i as f64 / 200.0).map(|t| far(&d.eval(t).unwrap(), &truth.eval(t).unwrap())).fold(0.0, f64::max);
            let est = r.steps.iter().fold(0.0f64, |a, s| a.max(s.error));
            [far(&r.y_end, &best.y_end), mid, est]
        };
        let (a, b, c) = (run(steps), run(2 * steps), run(4 * steps));
        println!("{m:?} {a:?} {b:?} {c:?}");
        // the interpolant of Rodas5P has order 4, so its error in one step is O(h^5) as well
        let want = [p, p, m.tableau().estimate_order];
        for i in 0..3 {
            let (q, r) = ((a[i] / b[i]).log2(), (b[i] / c[i]).log2());
            println!("  observed {q:.3} {r:.3}, expected {}", want[i]);
            assert!((r - want[i] as f64).abs() < 0.2, "{m:?} {i}");
        }
    }
}

/// The interpolant inside one step has error O(h^(order + 1)).
#[test]
fn interpolant_in_one_step() {
    for (m, p) in [(Method::Ode23s, 3), (Method::Ros3p, 4), (Method::Rodas5p, 5)] {
        let o = Options { dense: true, ..tol(1e-6) };
        let e = |h: f64| {
            let fine = solve_fixed(&mut { VDP }, Method::Rodas5p, 0.3, 0.3 + h, &[1.5, -0.5], 40, &o).unwrap().dense.unwrap();
            let one = solve_fixed(&mut { VDP }, m, 0.3, 0.3 + h, &[1.5, -0.5], 1, &o).unwrap().dense.unwrap();
            (1..20).map(|i| 0.3 + h * i as f64 / 20.0).map(|t| far(&one.eval(t).unwrap(), &fine.eval(t).unwrap())).fold(0.0, f64::max)
        };
        let r = (e(0.1) / e(0.05)).log2();
        println!("{m:?} {r}");
        assert!((r - p as f64).abs() < 0.35);
    }
}

#[test]
fn robertson_at_40() {
    // the values of the queue's entry
    let y40 = [0.715827069, 9.18553476e-6, 0.284163746];
    for m in METHODS {
        for given in [true, false] {
            let o = Options { atol: Tol::Vector(vec![1e-9, 1e-12, 1e-9]), rtol: 1e-6, ..Options::default() };
            let s = if given {
                solve(&mut { ROB }, m, 0.0, 40.0, &[1.0, 0.0, 0.0], &o).unwrap()
            } else {
                solve(&mut Fun(|t, y: &[f64], o: &mut [f64]| o.copy_from_slice(&robertson(t, y))), m, 0.0, 40.0, &[1.0, 0.0, 0.0], &o).unwrap()
            };
            println!("{m:?} given {given}: {:e} {:?}", far(&s.y_end, &y40), s.stats);
            assert!(far(&s.y_end, &y40) < 1e-7);
            assert!((s.y_end[1] - y40[1]).abs() < 1e-11);
            assert!(s.y.iter().all(|y| (y[0] + y[1] + y[2] - 1.0).abs() < 1e-13));
        }
    }
}

/// Every step of controlled runs is made again in the k form with other linear algebra.
#[test]
fn steps_made_again() {
    let mass = vec![vec![2.0, 1.0], vec![0.5, -3.0]];
    let decay = Exact { f: &|t, y| vec![-1e4 * (y[0] - t.cos())], fy: &|_, _| vec![vec![-1e4]], ft: &|t, _| vec![-1e4 * t.sin()] };
    let mut cases = 0;
    for m in METHODS {
        for (s, y0, t0, tf, mass, slack) in [
            (&VDP, vec![2.0, 0.0], 0.0, 6.0, None, 1e-7),
            (&VDP, vec![0.3, 0.1], 1.0, -1.0, None, 1e-7),
            (&VDP, vec![1.0, 0.5], 0.0, 1.0, Some(mass.clone()), 1e-7),
            (&ROB, vec![1.0, 0.0, 0.0], 0.0, 1e4, None, 1e-7),
            (&decay, vec![0.0], 0.0, 2.0, None, 1e-7),
        ] {
            let (rtol, atol) = (1e-4, vec![1e-7; y0.len()]);
            let o = Options { rtol, atol: Tol::Vector(atol.clone()), mass: mass.as_ref().map(|m| m.concat()), ..Options::default() };
            let r = solve(&mut Exact { f: s.f, fy: s.fy, ft: s.ft }, m, t0, tf, &y0, &o).unwrap();
            let e: Vec<f64> = r.steps.iter().map(|s| s.error).collect();
            let p = Problem { f: s.f, fy: s.fy, ft: s.ft, mass, rtol, atol };
            let q = coefficients(m);
            let run = Run { t: &r.t, y: &r.y, error: &e };
            let off = recheck(&q, &p, t0, tf, &y0, &run, slack).unwrap();
            println!("{m:?} {} steps, largest deviation {off:e} tolerances", e.len());
            // the same run judged for a tolerance ten times as tight must be refused
            let strict = Problem { rtol: rtol / 10.0, atol: vec![1e-8; y0.len()], ..p };
            assert!(recheck(&q, &strict, t0, tf, &y0, &run, slack).is_err());
            cases += e.len();
        }
    }
    println!("{cases} steps");
}

/// ode23s against the formulas as printed in the paper.
#[test]
fn ode23s_as_printed() {
    let p = Problem { f: &vdp, fy: &vdp_y, ft: &vdp_t, mass: None, rtol: 1.0, atol: vec![1.0; 2] };
    let mut rng = Rng(5);
    for _ in 0..200 {
        let (t, y, h) = (rng.s(3.0), [rng.s(2.0), rng.s(2.0)], rng.s(0.5));
        let q = rng.u();
        let o = Options { dense: true, rtol: 1.0, atol: Tol::Scalar(1.0), ..Options::default() };
        let r = solve_fixed(&mut { VDP }, Method::Ode23s, t, t + h, &y, 1, &o).unwrap();
        let (y1, e, mid) = rosenbrock_check::ode23s_step(&p, t, &y, (t + h) - t, q).unwrap();
        assert!(far(&y1, &r.y_end) < 1e-13);
        let e = (0..2).map(|i| e[i].abs() / (1.0 + y[i].abs().max(y1[i].abs()))).fold(0.0, f64::max);
        assert!((e - r.steps[0].error).abs() < 1e-13);
        assert!(far(&mid, &r.dense.unwrap().eval(t + q * ((t + h) - t)).unwrap()) < 1e-13);
    }
}

/// t as a component of y: the same steps.
#[test]
fn autonomous_form() {
    let auto = Exact {
        f: &|_, y| {
            let v = vdp(y[2], y);
            vec![v[0], v[1], 1.0]
        },
        fy: &|_, y| {
            let j = vdp_y(y[2], y);
            vec![vec![j[0][0], j[0][1], 0.0], vec![j[1][0], j[1][1], y[2].cos()], vec![0.0; 3]]
        },
        ft: &zero,
    };
    for m in METHODS {
        let o = Options { first_step: Some(1e-3), ..tol(1e-6) };
        let a = solve(&mut { VDP }, m, 0.0, 5.0, &[2.0, 0.0], &o).unwrap();
        let o = Options { atol: Tol::Vector(vec![1e-6, 1e-6, 1e6]), ..o };
        let mut auto = Exact { ..auto };
        let b = solve(&mut auto, m, 0.0, 5.0, &[2.0, 0.0, 0.0], &o).unwrap();
        assert_eq!(a.t.len(), b.t.len());
        let off = (0..a.t.len()).fold((0.0f64, 0.0f64), |m, i| (m.0.max((a.t[i] - b.t[i]).abs()), m.1.max(far(&a.y[i], &b.y[i][..2]))));
        println!("{m:?} {} steps, off by {off:?}", a.steps.len());
        assert!(off.0 < 1e-8 && off.1 < 1e-8);
    }
}

/// M y' = f and y' = M^-1 f: the same steps.
#[test]
fn mass_matrix() {
    let (m, mi) = ([4.0, 1.0, 2.0, 1.0], [0.5, -0.5, -1.0, 2.0]);
    for method in METHODS {
        let o = tol(1e-6);
        let a = solve(&mut Exact { f: &vdp, fy: &vdp_y, ft: &vdp_t }, method, 0.0, 1.0, &[1.0, 0.0], &Options { mass: Some(m.to_vec()), ..o.clone() }).unwrap();
        let ap = |v: Vec<f64>| vec![mi[0] * v[0] + mi[1] * v[1], mi[2] * v[0] + mi[3] * v[1]];
        let b = solve(
            &mut Exact {
                f: &|t, y| ap(vdp(t, y)),
                fy: &|t, y| {
                    let j = vdp_y(t, y);
                    let (c, d) = (ap(vec![j[0][0], j[1][0]]), ap(vec![j[0][1], j[1][1]]));
                    vec![vec![c[0], d[0]], vec![c[1], d[1]]]
                },
                ft: &|t, y| ap(vdp_t(t, y)),
            },
            method, 0.0, 1.0, &[1.0, 0.0], &o,
        )
        .unwrap();
        assert_eq!(a.steps.len(), b.steps.len());
        assert!(far(&a.y_end, &b.y_end) < 1e-11, "{method:?}");
        // and without derivatives, in tiny units of the equations
        let small: Vec<f64> = m.iter().map(|x| x * 1e-200).collect();
        let c = solve(
            &mut Fun(|t, y: &[f64], o: &mut [f64]| (0..2).for_each(|i| o[i] = 1e-200 * vdp(t, y)[i])),
            method, 0.0, 1.0, &[1.0, 0.0], &Options { mass: Some(small), ..o },
        )
        .unwrap();
        assert!(far(&a.y_end, &c.y_end) < 1e-7, "{method:?} {:e}", far(&a.y_end, &c.y_end));
    }
}

/// Prothero and Robinson's problem and a jump at the start, L from 1 to 1e12: the error stays near the tolerance.
#[test]
fn stiff_scalar_problems() {
    let mut largest = 0.0f64;
    for m in METHODS {
        for e in 0..=12 {
            let l = 10f64.powi(e);
            for r in [1e-3, 1e-6] {
                let o = Options { dense: true, ..tol(r) };
                for y0 in [0.0, 5.0] {
                    let mut f = Fun(|t: f64, y: &[f64], o: &mut [f64]| o[0] = -l * (y[0] - t.sin()) + t.cos());
                    let s = solve(&mut f, m, 0.0, 10.0, &[y0], &o).unwrap();
                    let d = s.dense.unwrap();
                    let worst = (0..=1000).map(|i| i as f64 / 100.0).map(|t| (d.eval(t).unwrap()[0] - t.sin() - y0 * (-l * t).exp()).abs()).fold(0.0, f64::max);
                    // order 2 with an estimate of order 3: error like tolerance^(2/3)
                    let limit = if m == Method::Ode23s { 2.0 * r.powf(2.0 / 3.0) } else { 12.0 * r };
                    largest = largest.max(worst / limit);
                    assert!(worst < limit, "{m:?} L {l:e} tol {r:e} y0 {y0}: {:.1} tol", worst / r);
                }
            }
        }
    }
    println!("largest error / limit: {largest}");
}
