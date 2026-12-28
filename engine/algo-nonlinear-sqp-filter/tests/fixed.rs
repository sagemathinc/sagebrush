//! Fixed numbers. HS n: Hock and Schittkowski's problem n. Where not said otherwise, the digits are those of check/fixed_values.py (Newton's
//! method with 40 digits on the equations of the active set); closed forms are given beside the test.
use nu_nlp_sqp_filter::*;

const INF: f64 = f64::INFINITY;

type Scalar = fn(&[f64]) -> f64;
type Vector = fn(&[f64], &mut [f64]);
type Curve = fn(&[f64], f64, &[f64], &mut [f64]);

/// f, f', c, c', and the lower triangle of the Hessian
#[derive(Clone, Copy)]
struct P(Scalar, Vector, Vector, Vector, Curve);

impl Nlp for P {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        Ok((self.0)(x))
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        (self.1)(x, g);
        Ok(())
    }
    fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
        (self.2)(x, c);
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), Fail> {
        (self.3)(x, j);
        Ok(())
    }
    fn hessian(&mut self, x: &[f64], sigma: f64, y: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        (self.4)(x, sigma, y, w);
        for i in 0..x.len() {
            for j in 0..i {
                w[j * x.len() + i] = w[i * x.len() + j];
            }
        }
        Ok(())
    }
}

fn run(mut p: P, b: (&[f64], &[f64], &[f64], &[f64]), x0: &[f64], warm: Option<&Warm>, opt: &Options) -> Solution {
    solve(&mut p, &Bounds { cl: b.0, cu: b.1, xl: b.2, xu: b.3 }, x0, warm, opt, &|| false).unwrap()
}

fn near(a: &[f64], b: &[f64], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(u, v)| (u - v).abs() <= tol), "{a:?} instead of {b:?}");
}

fn bfgs() -> Options {
    Options { hessian: Hessian::Bfgs, ..Options::default() }
}

const HS71: P = P(
    |x| x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2],
    |x, g| g.copy_from_slice(&[x[3] * (2.0 * x[0] + x[1] + x[2]), x[0] * x[3], x[0] * x[3] + 1.0, x[0] * (x[0] + x[1] + x[2])]),
    |x, c| c.copy_from_slice(&[x[0] * x[1] * x[2] * x[3], x.iter().map(|v| v * v).sum()]),
    |x, j| j.copy_from_slice(&[x[1] * x[2] * x[3], x[0] * x[2] * x[3], x[0] * x[1] * x[3], x[0] * x[1] * x[2], 2.0 * x[0], 2.0 * x[1], 2.0 * x[2], 2.0 * x[3]]),
    |x, s, y, w| {
        w[0] = s * 2.0 * x[3] - 2.0 * y[1];
        w[4] = s * x[3] - y[0] * x[2] * x[3];
        w[8] = s * x[3] - y[0] * x[1] * x[3];
        w[12] = s * (2.0 * x[0] + x[1] + x[2]) - y[0] * x[1] * x[2];
        w[5] = -2.0 * y[1];
        w[9] = -y[0] * x[0] * x[3];
        w[13] = s * x[0] - y[0] * x[0] * x[2];
        w[10] = -2.0 * y[1];
        w[14] = s * x[0] - y[0] * x[0] * x[1];
        w[15] = -2.0 * y[1];
    },
);
type Four<'a> = (&'a [f64], &'a [f64], &'a [f64], &'a [f64]);
const B71: Four = (&[25.0, 40.0], &[INF, 40.0], &[1.0; 4], &[5.0; 4]);
const X71: [f64; 4] = [1.0, 4.7429996372644171158, 3.8211499841848739282, 1.3794082931726724218];
const Y71: [f64; 2] = [0.55229366012072682642, -0.16146856677050583627];

#[test]
fn hs71() {
    let s = run(HS71, B71, &[1.0, 5.0, 5.0, 1.0], None, &Options::default());
    assert_eq!(s.status, Status::Converged);
    near(&s.x, &X71, 1e-9);
    near(&s.y, &Y71, 1e-9);
    near(&s.z, &[1.0878712286669410567, 0.0, 0.0, 0.0], 1e-9);
    near(&s.c, &[25.0, 40.0], 1e-9);
    assert!((s.objective - 17.014017289156301551).abs() < 1e-9);
    assert_eq!(s.z[1..], [0.0; 3]);
    assert!(s.strict);
    let mut a = s.active.clone();
    a.sort_by_key(|t| t.0);
    assert_eq!(a, [(0, Side::Lower), (4, Side::Lower), (5, Side::Equal)]);
    // six Newton steps
    let k = s.counts;
    assert_eq!((k.objective, k.gradient, k.constraints, k.jacobian, k.hessian, k.iterations), (7, 7, 7, 7, 7, 6));
    assert_eq!((k.qp + k.reused, k.corrections, k.restorations), (6, 0, 0));
    assert!(k.reused >= 1);
    // the start: h = 12, f = 16; the first step is limited by nothing (radius 5)
    let r = &s.history;
    assert_eq!((r.len(), r[0].kind, r[0].h, r[0].f, r[0].radius, r[0].entries), (7, Kind::Start, 12.0, 16.0, 5.0, 0));
    // f is 16 + 4 d1 + d2 + 2 d3 + 11 d4 and more: the quadratic model at the start says 0.0625 less, h falls to 3.1875
    assert_eq!(r[1].kind, Kind::Descent);
    near(&[r[1].h, r[1].f, r[1].predicted], &[3.1875, 15.9375, 0.0625], 1e-9);
    assert!(r[2..].iter().all(|r| r.kind == Kind::Feasibility && !r.corrected));
    assert_eq!(r.last().map(|r| r.entries), Some(s.filter.len()));
    assert!(s.radius == 5.0 && r.iter().all(|r| r.step <= r.radius));
    // the same with BFGS, and with the exact Hessian from the solution: nothing to do
    let q = run(HS71, B71, &[1.0, 5.0, 5.0, 1.0], None, &bfgs());
    assert_eq!((&q.status, q.counts.hessian, q.strict), (&Status::Converged, 0, false));
    near(&q.x, &X71, 1e-7);
    near(&q.y, &Y71, 1e-6);
    let t = run(HS71, B71, &s.x, Some(&s.warm()), &Options::default());
    assert_eq!((&t.status, t.counts.iterations, t.counts.qp, t.counts.objective), (&Status::Converged, 0, 0, 1));
}

#[test]
fn hs71_warm_start() {
    // c1 >= 25.1: with the old active set one factorisation for each step and no quadratic program
    let b: Four = (&[25.1, 40.0], &[INF, 40.0], &[1.0; 4], &[5.0; 4]);
    let s = run(HS71, B71, &[1.0, 5.0, 5.0, 1.0], None, &Options::default());
    let t = run(HS71, b, &s.x, Some(&s.warm()), &Options::default());
    assert_eq!((&t.status, t.counts.qp), (&Status::Converged, 0));
    assert!(t.counts.iterations <= 3 && t.counts.reused == t.counts.iterations, "{:?}", t.counts);
    // f grows by y1 times 0.1, up to second order
    let d = t.objective - s.objective;
    assert!((d - 0.1 * Y71[0]).abs() < 1e-3 && d > 0.05);
}

const HS43: P = P(
    |x| x[0] * x[0] + x[1] * x[1] + 2.0 * x[2] * x[2] + x[3] * x[3] - 5.0 * x[0] - 5.0 * x[1] - 21.0 * x[2] + 7.0 * x[3],
    |x, g| g.copy_from_slice(&[2.0 * x[0] - 5.0, 2.0 * x[1] - 5.0, 4.0 * x[2] - 21.0, 2.0 * x[3] + 7.0]),
    |x, c| {
        let q = |a: [f64; 4]| x.iter().zip(a).map(|(v, a)| a * v * v).sum::<f64>();
        c[0] = q([1.0; 4]) + x[0] - x[1] + x[2] - x[3];
        c[1] = q([1.0, 2.0, 1.0, 2.0]) - x[0] - x[3];
        c[2] = q([2.0, 1.0, 1.0, 0.0]) + 2.0 * x[0] - x[1] - x[3];
    },
    |x, j| {
        j.copy_from_slice(&[
            2.0 * x[0] + 1.0, 2.0 * x[1] - 1.0, 2.0 * x[2] + 1.0, 2.0 * x[3] - 1.0,
            2.0 * x[0] - 1.0, 4.0 * x[1], 2.0 * x[2], 4.0 * x[3] - 1.0,
            4.0 * x[0] + 2.0, 2.0 * x[1] - 1.0, 2.0 * x[2], -1.0,
        ])
    },
    |_, s, y, w| {
        w[0] = 2.0 * s - 2.0 * y[0] - 2.0 * y[1] - 4.0 * y[2];
        w[5] = 2.0 * s - 2.0 * y[0] - 4.0 * y[1] - 2.0 * y[2];
        w[10] = 4.0 * s - 2.0 * (y[0] + y[1] + y[2]);
        w[15] = 2.0 * s - 2.0 * y[0] - 4.0 * y[1];
    },
);

#[test]
fn hs43() {
    // published: f = -44 at (0, 1, 2, -1)
    let b: Four = (&[-INF; 3], &[8.0, 10.0, 5.0], &[-INF; 4], &[INF; 4]);
    for opt in [Options::default(), bfgs()] {
        let s = run(HS43, b, &[0.0; 4], None, &opt);
        assert_eq!(s.status, Status::Converged);
        near(&s.x, &[0.0, 1.0, 2.0, -1.0], 1e-6);
        near(&s.y, &[-1.0, 0.0, -2.0], 1e-6);
        near(&s.c, &[8.0, 9.0, 5.0], 1e-6);
        assert!((s.objective + 44.0).abs() < 1e-7 && s.y[1] == 0.0);
    }
}

const HS100: P = P(
    |x| (x[0] - 10.0).powi(2) + 5.0 * (x[1] - 12.0).powi(2) + x[2].powi(4) + 3.0 * (x[3] - 11.0).powi(2) + 10.0 * x[4].powi(6) + 7.0 * x[5] * x[5] + x[6].powi(4) - 4.0 * x[5] * x[6] - 10.0 * x[5] - 8.0 * x[6],
    |x, g| {
        g.copy_from_slice(&[
            2.0 * (x[0] - 10.0), 10.0 * (x[1] - 12.0), 4.0 * x[2].powi(3), 6.0 * (x[3] - 11.0), 60.0 * x[4].powi(5),
            14.0 * x[5] - 4.0 * x[6] - 10.0, 4.0 * x[6].powi(3) - 4.0 * x[5] - 8.0,
        ])
    },
    |x, c| {
        c[0] = 2.0 * x[0] * x[0] + 3.0 * x[1].powi(4) + x[2] + 4.0 * x[3] * x[3] + 5.0 * x[4];
        c[1] = 7.0 * x[0] + 3.0 * x[1] + 10.0 * x[2] * x[2] + x[3] - x[4];
        c[2] = 23.0 * x[0] + x[1] * x[1] + 6.0 * x[5] * x[5] - 8.0 * x[6];
        c[3] = -4.0 * x[0] * x[0] - x[1] * x[1] + 3.0 * x[0] * x[1] - 2.0 * x[2] * x[2] - 5.0 * x[5] + 11.0 * x[6];
    },
    |x, j| {
        j[..5].copy_from_slice(&[4.0 * x[0], 12.0 * x[1].powi(3), 1.0, 8.0 * x[3], 5.0]);
        j[7..12].copy_from_slice(&[7.0, 3.0, 20.0 * x[2], 1.0, -1.0]);
        (j[14], j[15], j[19], j[20]) = (23.0, 2.0 * x[1], 12.0 * x[5], -8.0);
        (j[21], j[22], j[23], j[26], j[27]) = (3.0 * x[1] - 8.0 * x[0], 3.0 * x[0] - 2.0 * x[1], -4.0 * x[2], -5.0, 11.0);
    },
    |x, s, y, w| {
        w[0] = 2.0 * s - 4.0 * y[0] + 8.0 * y[3];
        w[7] = -3.0 * y[3];
        w[8] = 10.0 * s - 36.0 * x[1] * x[1] * y[0] - 2.0 * y[2] + 2.0 * y[3];
        w[16] = 12.0 * s * x[2] * x[2] - 20.0 * y[1] + 4.0 * y[3];
        w[24] = 6.0 * s - 8.0 * y[0];
        w[32] = 300.0 * s * x[4].powi(4);
        w[40] = 14.0 * s - 12.0 * y[2];
        w[47] = -4.0 * s;
        w[48] = 12.0 * s * x[6] * x[6];
    },
);

#[test]
fn hs100() {
    let b: Four = (&[-INF, -INF, -INF, 0.0], &[127.0, 282.0, 196.0, INF], &[-INF; 7], &[INF; 7]);
    let want = [2.3304993728795699952, 1.9513723728968889707, -0.47754139238887162785, 4.3657262336558101548, -0.6244869705268174104, 1.0381310186079583389, 1.5942267116118684511];
    let s = run(HS100, b, &[1.0, 2.0, 0.0, 4.0, 0.0, 1.0, 1.0], None, &Options::default());
    assert_eq!(s.status, Status::Converged);
    near(&s.x, &want, 1e-8);
    near(&s.y, &[-1.1397199591673760504, 0.0, 0.0, 0.36861451718721141185], 1e-8);
    near(&s.c, &[127.0, 29.438283747477307055, 51.12182209181638024, 0.0], 1e-7);
    assert!((s.objective - 680.63005737440214895).abs() < 1e-7 && s.strict);
    assert!(s.counts.iterations <= 15);
    let q = run(HS100, b, &[1.0, 2.0, 0.0, 4.0, 0.0, 1.0, 1.0], None, &bfgs());
    assert_eq!(q.status, Status::Converged);
    near(&q.x, &want, 1e-6);
}

#[test]
fn hs35_and_hs6() {
    // convex quadratic program, x = (4/3, 7/9, 4/9), f = 1/9, y = -2/9: one step
    let p = P(
        |x| 9.0 - 8.0 * x[0] - 6.0 * x[1] - 4.0 * x[2] + 2.0 * x[0] * x[0] + 2.0 * x[1] * x[1] + x[2] * x[2] + 2.0 * x[0] * x[1] + 2.0 * x[0] * x[2],
        |x, g| g.copy_from_slice(&[4.0 * x[0] + 2.0 * x[1] + 2.0 * x[2] - 8.0, 4.0 * x[1] + 2.0 * x[0] - 6.0, 2.0 * x[2] + 2.0 * x[0] - 4.0]),
        |x, c| c[0] = x[0] + x[1] + 2.0 * x[2],
        |_, j| j.copy_from_slice(&[1.0, 1.0, 2.0]),
        |_, s, _, w| (w[0], w[3], w[4], w[6], w[8]) = (4.0 * s, 2.0 * s, 4.0 * s, 2.0 * s, 2.0 * s),
    );
    let s = run(p, (&[-INF], &[3.0], &[0.0; 3], &[INF; 3]), &[0.5; 3], None, &Options::default());
    near(&s.x, &[4.0 / 3.0, 7.0 / 9.0, 4.0 / 9.0], 1e-13);
    near(&s.y, &[-2.0 / 9.0], 1e-13);
    assert!((s.objective - 1.0 / 9.0).abs() < 1e-13);
    assert_eq!((s.counts.iterations, s.active.clone()), (1, vec![(3, Side::Upper)]));
    // HS6: x = (1, 1), f = 0
    let p = P(
        |x| (1.0 - x[0]).powi(2),
        |x, g| g[0] = 2.0 * (x[0] - 1.0),
        |x, c| c[0] = 10.0 * (x[1] - x[0] * x[0]),
        |x, j| j.copy_from_slice(&[-20.0 * x[0], 10.0]),
        |_, s, y, w| w[0] = 2.0 * s + 20.0 * y[0],
    );
    let s = run(p, (&[0.0], &[0.0], &[-INF; 2], &[INF; 2]), &[-1.2, 1.0], None, &Options::default());
    assert_eq!((&s.status, s.strict), (&Status::Converged, true));
    near(&s.x, &[1.0, 1.0], 1e-8);
}

/// Maratos: min 2(x1^2 + x2^2 - 1) - x1 on the unit circle; solution (1, 0), y = 3/2 (Fletcher, Leyffer, Toint 2006, section 2.1.4)
const MARATOS: P = P(
    |x| 2.0 * (x[0] * x[0] + x[1] * x[1] - 1.0) - x[0],
    |x, g| g.copy_from_slice(&[4.0 * x[0] - 1.0, 4.0 * x[1]]),
    |x, c| c[0] = x[0] * x[0] + x[1] * x[1] - 1.0,
    |x, j| j.copy_from_slice(&[2.0 * x[0], 2.0 * x[1]]),
    |_, s, y, w| (w[0], w[3]) = (4.0 * s - 2.0 * y[0], 4.0 * s - 2.0 * y[0]),
);

#[test]
fn maratos() {
    let b: Four = (&[0.0], &[0.0], &[-INF; 2], &[INF; 2]);
    let warm = Warm { y: vec![1.5], active: vec![(2, Side::Equal)] };
    let x0 = [0.1f64.cos(), 0.1f64.sin()];
    let s = run(MARATOS, b, &x0, Some(&warm), &Options::default());
    assert_eq!((&s.status, s.counts.iterations, s.counts.corrections, s.history.len()), (&Status::Converged, 3, 1, 3));
    near(&s.x, &[1.0, 0.0], 1e-8);
    near(&s.y, &[1.5], 1e-8);
    // the first step has the full length, by the correction
    assert!(s.history[1].corrected && !s.history[2].corrected && (s.history[1].step - 0.1).abs() < 1e-3);
    // without it the trust region has to become smaller first
    let t = run(MARATOS, b, &x0, Some(&warm), &Options { second_order_correction: false, ..Options::default() });
    assert_eq!((&t.status, t.counts.corrections, t.counts.iterations), (&Status::Converged, 0, 10));
    assert!((t.history[1].step - 0.1 / 4.0).abs() < 1e-3);
}

/// min x1 with |x|^2 <= 1, x1 + x2 >= 3
const CLASH: P = P(
    |x| x[0],
    |_, g| g[0] = 1.0,
    |x, c| c.copy_from_slice(&[x[0] * x[0] + x[1] * x[1], x[0] + x[1]]),
    |x, j| j.copy_from_slice(&[2.0 * x[0], 2.0 * x[1], 1.0, 1.0]),
    |_, _, y, w| (w[0], w[3]) = (-2.0 * y[0], -2.0 * y[0]),
);

#[test]
fn locally_infeasible() {
    // h is least on the circle at x1 = x2 = 1/sqrt 2: h = 3 - sqrt 2, nu = (-1/sqrt 2, 1)
    let t = 0.5f64.sqrt();
    for opt in [Options::default(), bfgs()] {
        let s = run(CLASH, (&[-INF, 3.0], &[1.0, INF], &[-INF; 2], &[INF; 2]), &[0.2, 0.1], None, &opt);
        let Status::LocallyInfeasible(i) = &s.status else { panic!("{:?}", s.status) };
        near(&s.x, &[t, t], 1e-7);
        near(&i.nu, &[-t, 1.0], 1e-7);
        near(&i.z, &[0.0, 0.0], 0.0);
        assert!(i.stationarity <= 1e-8 * 2.0 && i.complementarity <= 1e-8);
        assert!((s.residuals.violation - (3.0 - 2.0 * t)).abs() < 1e-7 && s.counts.restorations >= 1 && !s.strict);
        assert!(s.residuals.stationarity.is_nan() && s.active.is_empty() && s.y == [0.0; 2] && s.z == [0.0; 2]);
        assert!(s.history.last().is_some_and(|r| r.kind == Kind::Restoring && (r.h - (3.0 - 2.0 * t)).abs() < 1e-7));
    }
    // with x1 <= 1/2: x2 = sqrt(3/4), nu1 = -1/(2 x2) = -1/sqrt 3, z1 = -(1 - 1/sqrt 3)
    let s = run(CLASH, (&[-INF, 3.0], &[1.0, INF], &[-INF; 2], &[0.5, INF]), &[0.2, 0.1], None, &Options::default());
    let Status::LocallyInfeasible(i) = &s.status else { panic!("{:?}", s.status) };
    near(&s.x, &[0.5, 0.75f64.sqrt()], 1e-7);
    let u = 1.0 / 3f64.sqrt();
    near(&i.nu, &[-u, 1.0], 1e-7);
    near(&i.z, &[u - 1.0, 0.0], 1e-7);
}

#[test]
fn limits_and_saddles() {
    // unbounded: f = x1; the radius doubles until f <= -1e20
    let line = P(|x| x[0], |_, g| g[0] = 1.0, |_, _| (), |_, _| (), |_, _, _, _| ());
    let free: Four = (&[], &[], &[-INF], &[INF]);
    let s = run(line, free, &[0.0], None, &Options::default());
    assert_eq!(s.status, Status::Limit(Limit::Objective));
    // -(1 + 2 + 4 + .. + 2^66)
    assert_eq!((s.counts.iterations, s.x[0]), (67, 1.0 - 2f64.powi(67)));
    let s = run(line, free, &[0.0], None, &Options { max_iter: 5, delta0: Some(0.5), ..Options::default() });
    assert_eq!((&s.status, s.x[0], s.radius), (&Status::Limit(Limit::Iterations), -15.5, 16.0));
    // bounded: one active bound, z = 1, no Hessian: strict all the same
    let s = run(line, (&[], &[], &[-7.0], &[INF]), &[0.0], None, &Options::default());
    assert_eq!((&s.status, s.x[0], s.z[0], s.objective, s.strict), (&Status::Converged, -7.0, 1.0, -7.0, true));
    assert_eq!(s.active, [(0, Side::Lower)]);
    // max: the other sign
    let up = P(|x| -2.0 * x[0], |_, g| g[0] = -2.0, |_, _| (), |_, _| (), |_, _, _, _| ());
    let s = run(up, (&[], &[], &[-7.0], &[4.0]), &[0.0], None, &Options::default());
    assert_eq!((s.x[0], s.z[0], s.objective), (4.0, -2.0, -8.0));
    // f = x1^2 - x2^2 started at its saddle point: a KKT point, not strict
    let saddle = P(|x| x[0] * x[0] - x[1] * x[1], |x, g| g.copy_from_slice(&[2.0 * x[0], -2.0 * x[1]]), |_, _| (), |_, _| (), |_, s, _, w| (w[0], w[3]) = (2.0 * s, -2.0 * s));
    let b: Four = (&[], &[], &[-3.0; 2], &[3.0; 2]);
    let s = run(saddle, b, &[0.0, 0.0], None, &Options::default());
    assert_eq!((&s.status, s.strict, s.counts.iterations), (&Status::Converged, false, 0));
    let s = run(saddle, b, &[1.0, 0.1], None, &Options::default());
    near(&s.x, &[0.0, 3.0], 1e-9);
    assert_eq!((&s.status, s.strict, s.z[1], s.objective), (&Status::Converged, true, -6.0, -9.0));
}

#[test]
fn tolerances_and_options() {
    // f = x^4 from 1: Newton's method multiplies x by 2/3; it stops when 4 x^3 <= tol (1 + 4 x^3)
    let quartic = P(|x| x[0].powi(4), |x, g| g[0] = 4.0 * x[0].powi(3), |_, _| (), |_, _| (), |x, s, _, w| w[0] = 12.0 * s * x[0] * x[0]);
    let free: Four = (&[], &[], &[-INF], &[INF]);
    for (tol, steps) in [(1e-8, 17), (1e-4, 9), (1e-2, 5)] {
        let s = run(quartic, free, &[1.0], None, &Options { tol_stat: tol, ..Options::default() });
        assert_eq!((&s.status, s.counts.iterations), (&Status::Converged, steps));
        near(&s.x, &[(2f64 / 3.0).powi(steps as i32)], 1e-12);
        assert!((s.residuals.stationarity - 4.0 * s.x[0].powi(3)).abs() < 1e-15);
    }
    // min x with x^2 = 2 from 1.5: the violations of Newton's method for the root are 1/4, 1/144, 6e-6, 4.5e-12
    let root = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c[0] = x[0] * x[0], |x, j| j[0] = 2.0 * x[0], |_, _, y, w| w[0] = -2.0 * y[0]);
    for (tol, steps, v) in [(1e-2, 1, 1.0 / 144.0), (1e-4, 2, (1.0f64 / 144.0 / 2.0 / (17.0 / 12.0)).powi(2)), (1e-8, 3, 4.5e-12)] {
        let s = run(root, (&[2.0], &[2.0], &[1.0], &[INF]), &[1.5], None, &Options { tol_feas: tol, tol_stat: 1.0, ..Options::default() });
        assert_eq!((&s.status, s.counts.iterations), (&Status::Converged, steps));
        assert!((s.residuals.violation - v).abs() < 0.01 * v, "{:e}", s.residuals.violation);
        near(&s.y, &[1.0 / (2.0 * 2f64.sqrt())], 0.05);
    }
    // min x with x >= 0 from 1e-3 where |z| (x - 0) = 1e-3 <= tol_comp ends it at once
    let line = P(|x| x[0], |_, g| g[0] = 1.0, |_, _| (), |_, _| (), |_, _, _, _| ());
    let s = run(line, (&[], &[], &[0.0], &[INF]), &[1e-3], None, &Options { tol_comp: 1e-2, ..Options::default() });
    assert_eq!((&s.status, s.counts.iterations, s.x[0], s.z[0], s.residuals.complementarity), (&Status::Converged, 0, 1e-3, 1.0, 1e-3));
    let s = run(line, (&[], &[], &[0.0], &[INF]), &[1e-3], None, &Options::default());
    assert_eq!((s.counts.iterations, s.x[0]), (1, 0.0));
    assert_eq!((BETA, GAMMA, UPPER, SIGMA, SWITCH, DELTA_MIN, OBJECTIVE_LIMIT), (0.999, 1e-3, 10.0, 0.1, 1e-4, 1e-20, -1e20));
}

#[test]
fn wrong_derivatives_stall() {
    // the gradient has the wrong sign: no step lowers f, except by rounding errors
    let p = P(|x| x[0] * x[0], |x, g| g[0] = -2.0 * x[0], |_, _| (), |_, _| (), |_, s, _, w| w[0] = 2.0 * s);
    let s = run(p, (&[], &[], &[-INF], &[INF]), &[1.0], None, &Options::default());
    assert_eq!(s.status, Status::Stalled);
    near(&s.x, &[1.0], 1e-12);
}

#[test]
fn enough_decrease() {
    // f = log cosh x from 1.08: Newton's step is -sinh(2.16)/2 = -2.139 and lowers f by 0.017, but the model says 0.848:
    // refused, and the radius becomes half of that step
    let p = P(|x| x[0].cosh().ln(), |x, g| g[0] = x[0].tanh(), |_, _| (), |_, _| (), |x, s, _, w| w[0] = s / x[0].cosh().powi(2));
    let s = run(p, (&[], &[], &[-INF], &[INF]), &[1.08], None, &Options { delta0: Some(10.0), ..Options::default() });
    assert_eq!(s.status, Status::Converged);
    let d = 2.16f64.sinh() / 4.0;
    near(&[s.history[1].step, s.history[1].radius, s.history[1].f], &[d, d, (1.08 - d).cosh().ln()], 1e-14);
    // model: g d - W d^2/2
    near(&[s.history[1].predicted], &[1.08f64.tanh() * d - 0.5 * d * d / 1.08f64.cosh().powi(2)], 1e-14);
}

#[test]
fn bfgs_steps() {
    // min exp(x1) + x2^2 with x1^2 + x2 = 1 from (1/2, 1/2); numbers of check/fixed_values.py
    let p = P(
        |x| x[0].exp() + x[1] * x[1],
        |x, g| g.copy_from_slice(&[x[0].exp(), 2.0 * x[1]]),
        |x, c| c[0] = x[0] * x[0] + x[1],
        |x, j| j.copy_from_slice(&[2.0 * x[0], 1.0]),
        |_, _, _, _| (),
    );
    let b: Four = (&[1.0], &[1.0], &[-INF; 2], &[INF; 2]);
    let s = run(p, b, &[0.5, 0.5], None, &bfgs());
    let r = &s.history;
    assert_eq!((r[1].kind, r[2].kind), (Kind::Feasibility, Kind::Descent));
    near(&[r[1].predicted, r[1].h, r[2].predicted, r[2].h], &[-0.24150533707281878, 0.03974466293, 0.089506931419955029, 0.02421493195], 1e-11);
    let s = run(p, b, &[0.5, 0.5], None, &Options { max_iter: 2, ..bfgs() });
    near(&s.x, &[0.14502788709427624, 1.0031818439120254], 1e-13);
    near(&s.y, &[1.7868429077559229], 1e-13);
}

#[test]
fn corrections() {
    // Maratos's problem from 1.02 (cos 0.3, sin 0.3), off the circle; numbers of check/fixed_values.py
    let warm = Warm { y: vec![1.5], active: vec![] };
    let s = run(MARATOS, (&[0.0], &[0.0], &[-INF; 2], &[INF; 2]), &[1.02 * 0.3f64.cos(), 1.02 * 0.3f64.sin()], Some(&warm), &Options::default());
    let r = &s.history[1];
    assert!(r.corrected);
    near(&[r.h, r.f], &[0.0035524074305869432, -0.99466966381542096], 1e-13);
    // In the restoration phase: 6 (x2 - x1^2) = 0 and x1 >= 5 from (1, 0.9), radius 1. With BFGS the first model is linear;
    // it is least at d = (0.45, 1), where
    // h rises from 4.6 to 4.765; with the constraint's values there, 6 (d2 - 2 d1) = 0.6 + 1.215, d = (0.34875, 1)
    let p = P(
        |x| x[0],
        |_, g| g[0] = 1.0,
        |x, c| c.copy_from_slice(&[6.0 * (x[1] - x[0] * x[0]), x[0]]),
        |x, j| j.copy_from_slice(&[-12.0 * x[0], 6.0, 1.0, 0.0]),
        |_, _, _, _| (),
    );
    let b: Four = (&[0.0, 5.0], &[0.0, INF], &[-INF; 2], &[INF; 2]);
    let s = run(p, b, &[1.0, 0.9], None, &Options { max_iter: 2, ..bfgs() });
    let r = &s.history[1];
    assert!(r.corrected && matches!(r.kind, Kind::Restoring | Kind::Restored) && s.counts.corrections == 1);
    near(&s.x, &[1.34875, 1.9], 1e-12);
    near(&[r.h, r.predicted, r.f], &[3.65125 + 6.0 * (1.9 - 1.34875f64.powi(2)), 0.6 + 0.45, 1.34875], 1e-12);
    let s = run(p, b, &[1.0, 0.9], None, &Options { max_iter: 2, second_order_correction: false, ..bfgs() });
    assert_eq!((s.history.len(), s.radius, s.counts.corrections), (1, 0.5, 0));
}

#[test]
fn restoration_model() {
    // -x^2 >= 1 from 1/2, radius 1: least of (1.25 + d) + d^2 at d = -1/2, x = 0, predicted decrease 1/2 - 1/4
    let p = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c[0] = -x[0] * x[0], |x, j| j[0] = -2.0 * x[0], |_, _, y, w| w[0] = 2.0 * y[0]);
    let s = run(p, (&[1.0], &[INF], &[-INF], &[INF]), &[0.5], None, &Options::default());
    near(&[s.x[0], s.history[1].h, s.history[1].predicted, s.history[1].step], &[0.0, 1.0, 0.25, 0.5], 1e-12);
    assert_eq!((s.history.len(), s.history[1].kind), (2, Kind::Restoring));
    let Status::LocallyInfeasible(i) = &s.status else { panic!("{:?}", s.status) };
    assert_eq!((i.nu[0], i.z[0], s.filter.clone()), (1.0, 0.0, vec![(1.25, 0.5)]));
}

/// f = g'x, constraints A x with constant A, for any size
struct Linear<'a>(&'a [f64], &'a [f64]);

impl Nlp for Linear<'_> {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        Ok(x.iter().zip(self.0).map(|(a, b)| a * b).sum())
    }
    fn gradient(&mut self, _: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        g.copy_from_slice(self.0);
        Ok(())
    }
    fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
        c.iter_mut().zip(self.1.chunks(x.len())).for_each(|(c, r)| *c = r.iter().zip(x).map(|(a, b)| a * b).sum());
        Ok(())
    }
    fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), Fail> {
        j.copy_from_slice(self.1);
        Ok(())
    }
    fn hessian(&mut self, _: &[f64], _: f64, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
        Ok(())
    }
}

fn linear(g: &[f64], a: &[f64], b: Four, x0: &[f64], y: Option<&[f64]>, opt: &Options) -> Solution {
    let warm = y.map(|y| Warm { y: y.to_vec(), active: vec![] });
    solve(&mut Linear(g, a), &Bounds { cl: b.0, cu: b.1, xl: b.2, xu: b.3 }, x0, warm.as_ref(), opt, &|| false).unwrap()
}

#[test]
fn repeated_equation() {
    // The third row is 0.1 times the first in double precision, so they contradict each other by a rounding error; numbers of check/fixed_values.py
    let p = P(
        |x| (x[0] - 3.0).powi(2) + (x[1] - 1.0).powi(2) + (x[2] - 2.0).powi(2) + x[0].powi(4) / 4.0,
        |x, g| g.copy_from_slice(&[2.0 * (x[0] - 3.0) + x[0].powi(3), 2.0 * (x[1] - 1.0), 2.0 * (x[2] - 2.0)]),
        |x, c| {
            c[0] = 2.0 * x[0] + 5.0 * x[1] + 3.0 * x[2];
            c[1] = x[0] - 2.0 * x[1] + 2.0 * x[2];
            c[2] = 0.1 * 2.0 * x[0] + 0.1 * 5.0 * x[1] + 0.1 * 3.0 * x[2];
        },
        |_, j| j.copy_from_slice(&[2.0, 5.0, 3.0, 1.0, -2.0, 2.0, 0.1 * 2.0, 0.1 * 5.0, 0.1 * 3.0]),
        |x, s, _, w| (w[0], w[4], w[8]) = (s * (2.0 + 3.0 * x[0] * x[0]), 2.0 * s, 2.0 * s),
    );
    let r = [2.0, -3.0, 0.1 * 2.0];
    for opt in [Options::default(), bfgs()] {
        let s = run(p, (&r, &r, &[-INF; 3], &[INF; 3]), &[2.0, -2.0, 0.0], None, &opt);
        assert_eq!(s.status, Status::Converged);
        near(&s.x, &[0.86944565837759680096, 0.75815964635140019994, -1.1765631828373982005], 1e-7);
        // only y1 + 0.1 y3 is determined
        near(&[s.y[0] + 0.1 * s.y[2], s.y[1], s.objective], &[-0.85460088412149950015, -1.8946618566551489503, 14.831161929434421604], 1e-7);
        // two of the three are in the active set, as equations
        assert!(s.active.len() == 2 && s.active.iter().all(|a| a.1 == Side::Equal), "{:?}", s.active);
    }
}

#[test]
fn vertices() {
    // Linear programs with minimum at (1, -1/2) and (1/2, 1/2), where the right sides of the last subproblem are rounding errors.
    // 2.6 y1 + 2.4 y3 = -7, 2.9 y1 + 2.8 y3 = 2; and 1.5 y1 + 1.7 y3 = -2, -2.7 y1 - 0.2 y3 = 1
    let b: [f64; 2] = [-5.0; 2];
    for opt in [Options::default(), bfgs()] {
        let s = linear(&[-7.0, 2.0], &[2.6, 2.9, -2.5, 2.8, 2.4, 2.8], (&[-INF, -INF, 1.0], &[1.15, -3.9, 1.0], &b, &[5.0; 2]), &[0.0; 2], None, &opt);
        assert_eq!(s.status, Status::Converged);
        near(&s.x, &[1.0, -0.5], 1e-12);
        near(&s.y, &[-76.25, 0.0, 79.6875], 1e-9);
        let s = linear(&[-2.0, 1.0], &[1.5, -2.7, -1.9, 1.6, 1.7, -0.2], (&[-INF, -INF, 0.75], &[-0.6, -0.15, 0.75], &b, &[5.0; 2]), &[0.0; 2], None, &opt);
        assert_eq!(s.status, Status::Converged);
        near(&s.x, &[0.5, 0.5], 1e-12);
        near(&s.y, &[-10.0 / 33.0, 0.0, -10.0 / 11.0], 1e-12);
    }
}

#[test]
fn restoration_ends_with_dependent_rows() {
    // x1^2 = 2 x3^2, x4 = 4 and the sum of both. With x1 = sqrt 2 t, x3 = t: f = (sqrt 2 t + 2)^2 + (t - 3)^2 + 4 t^2 and terms in x2 and x4;
    // t = (3 - 2 sqrt 2)/7, x2 = -3/2, 4 t (y1 + y3) = 2 (3 - t), -(y2 + y3) = 10. The rows of the restoration phase disagree by 1e-17
    let p = P(
        |x| (x[0] + 2.0).powi(2) + (x[1] + 3.0).powi(2) + (x[2] - 3.0).powi(2) + (x[3] + 1.0).powi(2) + 2.0 * x[0] * x[0] + x[1] * x[1],
        |x, g| g.copy_from_slice(&[6.0 * x[0] + 4.0, 4.0 * x[1] + 6.0, 2.0 * (x[2] - 3.0), 2.0 * (x[3] + 1.0)]),
        |x, c| {
            c[0] = -2.0 * x[2] * x[2] + x[0] * x[0];
            c[1] = -x[3];
            c[2] = -2.0 * x[2] * x[2] + x[0] * x[0] - x[3];
        },
        |x, j| j.copy_from_slice(&[2.0 * x[0], 0.0, -4.0 * x[2], 0.0, 0.0, 0.0, 0.0, -1.0, 2.0 * x[0], 0.0, -4.0 * x[2], -1.0]),
        |_, s, y, w| (w[0], w[5], w[10], w[15]) = (6.0 * s - 2.0 * (y[0] + y[2]), 4.0 * s, 2.0 * s + 4.0 * (y[0] + y[2]), 2.0 * s),
    );
    let r = [0.0, -4.0, -4.0];
    let s = run(p, (&r, &r, &[-INF; 4], &[INF; 4]), &[-1.0, 3.0, -2.0, 2.0], None, &Options::default());
    assert_eq!(s.status, Status::Converged);
    assert!(s.counts.restorations >= 1 && s.history.iter().any(|r| r.kind == Kind::Restored));
    let t = (3.0 - 2.0 * 2f64.sqrt()) / 7.0;
    near(&s.x, &[2f64.sqrt() * t, -1.5, t, 4.0], 1e-7);
    near(&[s.y[0] + s.y[2], s.y[1] + s.y[2]], &[(3.0 - t) / (2.0 * t), -10.0], 1e-3);
}

#[test]
fn multipliers_that_overflow() {
    // J'y is inf, NaN, NaN, and inf at a fixed variable: these y say nothing, and one subproblem finds the right ones
    let t = 1e200;
    for opt in [Options::default(), bfgs()] {
        for (s, x, z) in [
            (linear(&[1.0], &[-t], (&[0.0], &[INF], &[0.0], &[INF]), &[0.0], Some(&[t]), &opt), vec![0.0], vec![1.0]),
            (linear(&[-1.0], &[t, -t], (&[t, -t], &[INF; 2], &[-INF], &[1.0]), &[1.0], Some(&[t; 2]), &opt), vec![1.0], vec![0.0]),
            (linear(&[1.0; 2], &[t, 0.0, -t, 0.0], (&[t, -t], &[t, -t], &[0.0; 2], &[1.0; 2]), &[1.0, 0.0], Some(&[t; 2]), &opt), vec![1.0, 0.0], vec![0.0, 1.0]),
            (linear(&[1.0], &[t], (&[t], &[t], &[1.0], &[1.0]), &[1.0], Some(&[t]), &opt), vec![1.0], vec![0.0]),
        ] {
            assert_eq!((&s.status, s.counts.iterations, &s.x, &s.z), (&Status::Converged, 1, &x, &z));
            assert!(s.y.iter().all(|y| y.abs() <= 1e-199) && s.residuals.stationarity == 0.0);
        }
    }
}

#[test]
fn how_much_is_loosened() {
    // x >= 1 + e, x <= 1: up to 0.1 tol_feas for each row it is a problem with the solution 1, above tol_feas it is infeasible
    let free: [f64; 1] = [-INF];
    let go = |e: f64| linear(&[1.0], &[1.0, 1.0], (&[1.0 + e, -INF], &[INF, 1.0], &free, &[INF]), &[3.0], None, &Options::default());
    for e in [1e-15, 1.5e-9] {
        let s = go(e);
        assert_eq!((&s.status, s.active.len()), (&Status::Converged, 1));
        near(&s.x, &[1.0], 2e-9);
        near(&s.y, &[1.0, 0.0], 1e-12);
    }
    // x >= 1 + 1e-7 from 1, where no step helps: one program for the step, two of the restoration phase (W is formed again), none with loosened rows
    let s = linear(&[1.0], &[1.0, 1.0], (&[1.0 + 1e-7, -INF], &[INF, 1.0], &free, &[INF]), &[1.0], None, &Options::default());
    assert!(matches!(s.status, Status::LocallyInfeasible(_)) && s.counts.qp == 3, "{:?}", s.counts);
    let s = go(3e-8);
    assert!(matches!(s.status, Status::LocallyInfeasible(_)), "{:?}", s.status);
}

#[test]
fn numbers_of_the_infeasible_status() {
    // -x^2 >= 1 at x = 0.1 with wide tolerances: nu = 1, so |J'nu| = 0.2 <= 0.5 (1 + 0.2), and nothing moves
    let p = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c[0] = -x[0] * x[0], |x, j| j[0] = -2.0 * x[0], |_, _, _, _| ());
    let opt = Options { tol_stat: 0.5, tol_comp: 0.1, ..bfgs() };
    let s = run(p, (&[1.0], &[INF], &[-INF], &[INF]), &[0.1], None, &opt);
    let Status::LocallyInfeasible(i) = &s.status else { panic!("{:?}", s.status) };
    near(&[i.nu[0], i.z[0], i.stationarity, i.complementarity], &[1.0, 0.0, 0.2, 0.0], 1e-15);
    // two subproblems, one of each phase, and no step: the KKT numbers are still those at x: f' = 1, violation 1.01
    near(&[s.residuals.stationarity, s.residuals.violation, s.x[0]], &[1.0, 1.01, 0.1], 1e-15);
    assert_eq!((s.counts.restorations, s.counts.iterations, s.history.len()), (1, 2, 1));
    // and x >= 0.05, which holds the step back: nu2 = 0.2, times the distance 0.05
    let p = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c.copy_from_slice(&[-x[0] * x[0], x[0]]), |x, j| j.copy_from_slice(&[-2.0 * x[0], 1.0]), |_, _, _, _| ());
    let s = run(p, (&[1.0, 0.05], &[INF; 2], &[-INF], &[INF]), &[0.1], None, &opt);
    let Status::LocallyInfeasible(i) = &s.status else { panic!("{:?}", s.status) };
    near(&[i.nu[0], i.nu[1], i.stationarity, i.complementarity], &[1.0, 0.2, 0.0, 0.01], 1e-15);
}

// The numbers of the tests from here on are worked out by hand.

#[test]
fn restoration_by_hand() {
    // min x + x^2 with x^2 >= 25 from 1, radius 1. W = -2 in the restoration phase, so its model of h is exact.
    let p = P(|x| x[0] + x[0] * x[0], |x, g| g[0] = 1.0 + 2.0 * x[0], |x, c| c[0] = x[0] * x[0], |x, j| j[0] = 2.0 * x[0], |_, s, y, w| w[0] = 2.0 * s - 2.0 * y[0]);
    let s = run(p, (&[25.0], &[INF], &[-INF], &[INF]), &[1.0], None, &Options { delta0: Some(1.0), ..Options::default() });
    assert_eq!(s.status, Status::Converged);
    // 1 -> 2 -> 4; there 16 + 8 d >= 25 has a solution, d = 9/8, with y = 0 and W = 2: g d + d^2 = 9 (9/8) + (9/8)^2
    let want = [
        (Kind::Start, 24.0, 2.0, 0.0, 0.0, 1.0, 0),
        (Kind::Restoring, 21.0, 6.0, 3.0, 1.0, 1.0, 1),
        (Kind::Restored, 9.0, 20.0, 12.0, 2.0, 2.0, 1),
        (Kind::Feasibility, 0.0, 5.125 + 5.125 * 5.125, -11.390625, 1.125, 4.0, 2),
    ];
    for (r, w) in s.history.iter().zip(want) {
        assert_eq!((r.kind, r.entries, r.corrected), (w.0, w.6, false));
        near(&[r.h, r.f, r.predicted, r.step, r.radius], &[w.1, w.2, w.3, w.4, w.5], 1e-12);
    }
    assert_eq!((s.filter[0], s.filter[1], s.counts.restorations), ((24.0, 2.0), (9.0, 20.0), 1));
    // 2 x + 1 = 2 x y
    near(&[s.x[0], s.y[0], s.objective], &[5.0, 1.1, 30.0], 1e-8);
    // linear: min x with x >= 5 from 0: 1, 3, 5; one subproblem without a point, two steps of h, one of f. The look that ends the phase does not count
    let s = linear(&[1.0], &[1.0], (&[5.0], &[INF], &[-INF], &[INF]), &[0.0], None, &Options { delta0: Some(1.0), ..Options::default() });
    assert_eq!((&s.status, s.counts.iterations, s.history.len(), s.x[0], s.y[0]), (&Status::Converged, 4, 4, 5.0, 1.0));
}

#[test]
fn restoration_keeps_what_it_can_reach() {
    // -x >= 5 and 2 x >= -1 from 0 with x <= 0.1, radius 1: the second row stops the step at -1/2, though it has room at 0
    let s = linear(&[1.0], &[-1.0, 2.0], (&[5.0, -1.0], &[INF; 2], &[-INF], &[0.1]), &[0.0], None, &Options { delta0: Some(1.0), max_iter: 2, ..Options::default() });
    near(&[s.x[0], s.history[1].h, s.history[1].predicted], &[-0.5, 4.5, 0.5], 1e-12);
}

#[test]
fn restoration_forms_its_hessian_again() {
    // x1 >= 1, x1 <= x2^2 from 0: a stationary point of h, nu = (1, -1). Only the second multiplier, not known at first, shows that h falls along x2
    let p = P(
        |x| x[0] + (x[1] - 3.0).powi(2),
        |x, g| g.copy_from_slice(&[1.0, 2.0 * (x[1] - 3.0)]),
        |x, c| c.copy_from_slice(&[x[0], x[0] - x[1] * x[1]]),
        |x, j| j.copy_from_slice(&[1.0, 0.0, 1.0, -2.0 * x[1]]),
        |_, s, y, w| w[3] = 2.0 * s + 2.0 * y[1],
    );
    let s = run(p, (&[1.0, -INF], &[INF, 0.0], &[-INF; 2], &[INF; 2]), &[0.0; 2], None, &Options::default());
    assert_eq!(s.status, Status::Converged);
    assert!(s.x[0] >= 1.0 - 1e-8 && s.counts.restorations >= 1);
}

#[test]
fn restoration_does_not_end_before_a_step() {
    // x1 - 1e-8 (x2^2 + 1) >= 100 with x1 <= 100, x2 >= 0, and x3^2 = 61. The first step is compatible and leaves h = 900; then the rows differ by 1e-8,
    // less than 1e-10 h. f is so large that its rounding errors let the point pass the filter it has just entered
    let mut p = P(
        |x| 1e16 - x[0],
        |_, g| g[0] = -1.0,
        |x, c| c.copy_from_slice(&[x[0] - 1e-8 * (x[1] * x[1] + 1.0), x[0], x[2] * x[2]]),
        |x, j| (j[0], j[1], j[3], j[8]) = (1.0, -2e-8 * x[1], 1.0, 2.0 * x[2]),
        |_, _, y, w| (w[4], w[8]) = (2e-8 * y[0], -2.0 * y[2]),
    );
    let asked = std::cell::Cell::new(0);
    let b = Bounds { cl: &[100.0, -INF, 61.0], cu: &[INF, 100.0, 61.0], xl: &[-INF, 0.0, -INF], xu: &[INF; 3] };
    let r = solve(&mut p, &b, &[0.0, 1.0, 1.0], None, &Options { delta0: Some(1000.0), ..Options::default() }, &|| {
        asked.set(asked.get() + 1);
        asked.get() > 100_000
    });
    let s = r.expect("an endless loop");
    let r = &s.history;
    assert_eq!((r[1].kind, r[2].kind), (Kind::Descent, Kind::Restored));
    near(&[r[1].h, r[1].step], &[900.0 + 1e-8, 100.0], 1e-9);
    assert!(r[2].h < r[1].h);
}

#[test]
fn radius() {
    let one = |f: Scalar, g: Vector, x0: f64, l: f64, u: f64, delta: Option<f64>| {
        run(P(f, g, |_, _| (), |_, _| (), |_, _, _, _| ()), (&[], &[], &[l], &[u]), &[x0], None, &Options { delta0: delta, max_iter: 1, ..Options::default() })
    };
    let (f, g): (Scalar, Vector) = (|x| x[0], |_, g| g[0] = 1.0);
    // after a step at least 1e-6 max(1, |x|); first max(1, |x0|), at most 1e20
    assert_eq!(one(f, g, 0.0, -INF, INF, Some(1e-10)).radius, 1e-6);
    near(&[one(f, g, 1000.0, -INF, INF, Some(1e-10)).radius], &[1e-3], 1e-12);
    for (x0, r) in [(0.5, 1.0), (-7.0, 7.0), (1e150, 1e20)] {
        assert_eq!(one(f, g, x0, -INF, INF, None).history[0].radius, r);
    }
    // the bound at -3/2 is out of reach of the first step: the trust region holds it, and no constraint is active
    let s = one(f, g, 0.0, -1.5, INF, Some(1.0));
    assert_eq!((s.x[0], s.radius, s.active.len()), (-1.0, 2.0, 0));
    // the bound at 0.7 is not: the step is shorter than the radius, which stays
    let s = one(|x| -x[0], |_, g| g[0] = -1.0, 0.0, -INF, 0.7, Some(1.0));
    assert_eq!((s.x[0], s.radius, s.active), (0.7, 1.0, vec![(0, Side::Upper)]));
}

#[test]
fn hessian_with_two_triangles() {
    // f = x1^2 + x2^2 + x1 x2/4 + 5e9 x3^2; the entries 1/2 and 0 differ by less than 1e-10 of the largest, and their mean is right: one step
    struct Two(f64);
    impl Nlp for Two {
        fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
            Ok(x[0] * x[0] + x[1] * x[1] + 0.25 * x[0] * x[1] + 5e9 * x[2] * x[2])
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
            g.copy_from_slice(&[2.0 * x[0] + 0.25 * x[1], 2.0 * x[1] + 0.25 * x[0], 1e10 * x[2]]);
            Ok(())
        }
        fn constraints(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
            Ok(())
        }
        fn hessian(&mut self, _: &[f64], _: f64, _: &[f64], w: &mut [f64]) -> Result<(), Fail> {
            w.copy_from_slice(&[2.0, 0.25 + self.0, 0.0, 0.25 - self.0, 2.0, 0.0, 0.0, 0.0, 1e10]);
            Ok(())
        }
    }
    let b = Bounds { cl: &[], cu: &[], xl: &[-INF; 3], xu: &[INF; 3] };
    let s = solve(&mut Two(0.25), &b, &[1.0, 1.0, 0.0], None, &Options::default(), &|| false).unwrap();
    assert_eq!((&s.status, s.counts.iterations), (&Status::Converged, 1));
    near(&s.x, &[0.0; 3], 1e-12);
    // a difference of 2 is more than 1e-10 of 1e10
    let s = solve(&mut Two(1.0), &b, &[1.0, 1.0, 0.0], None, &Options::default(), &|| false).unwrap();
    assert_eq!(s.status, Status::CallbackError(Callback::Hessian));
}

#[test]
fn corrections_at_an_upper_side() {
    // Maratos's problem with -1/1000 <= 1 - |x|^2 <= 0: the full step leaves by the lower side, the correction goes back to the upper one, as with the equation
    let p = P(MARATOS.0, MARATOS.1, |x, c| c[0] = 1.0 - x[0] * x[0] - x[1] * x[1], |x, j| j.copy_from_slice(&[-2.0 * x[0], -2.0 * x[1]]), |_, s, y, w| (w[0], w[3]) = (4.0 * s + 2.0 * y[0], 4.0 * s + 2.0 * y[0]));
    let warm = Warm { y: vec![-1.5], active: vec![(2, Side::Upper)] };
    let s = run(p, (&[-1e-3], &[0.0], &[-INF; 2], &[INF; 2]), &[0.1f64.cos(), 0.1f64.sin()], Some(&warm), &Options::default());
    assert_eq!((&s.status, s.counts.iterations, s.counts.corrections), (&Status::Converged, 3, 1));
    assert!(s.history[1].corrected);
    near(&s.y, &[-1.5], 1e-8);
    let e = run(MARATOS, (&[0.0], &[0.0], &[-INF; 2], &[INF; 2]), &[0.1f64.cos(), 0.1f64.sin()], Some(&Warm { y: vec![1.5], active: vec![(2, Side::Equal)] }), &Options::default());
    near(&[s.history[1].f, s.history[1].step], &[e.history[1].f, e.history[1].step], 1e-14);
}

#[test]
fn rounding_errors_in_the_tests_of_decrease() {
    // f = 1e10 + x^2 from 1e-4: the decrease 1e-8 is lost in f, and the step is taken all the same
    let p = P(|x| 1e10 + x[0] * x[0], |x, g| g[0] = 2.0 * x[0], |_, _| (), |_, _| (), |_, s, _, w| w[0] = 2.0 * s);
    let s = run(p, (&[], &[], &[-INF], &[INF]), &[1e-4], None, &Options::default());
    assert_eq!((&s.status, s.counts.iterations), (&Status::Converged, 1));
    near(&s.x, &[0.0], 1e-18);
    // -1 - 1e-7 x >= 0 with a derivative of the wrong sign: h rises by 1e-7, far more than its rounding error, unless
    // the step is below 1e-7
    let p = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c[0] = -1.0 - 1e-7 * x[0], |_, j| j[0] = 1e-7, |_, _, _, _| ());
    let s = run(p, (&[0.0], &[INF], &[-INF], &[INF]), &[0.0], None, &Options::default());
    assert_eq!(s.status, Status::Stalled);
    assert!(s.x[0].abs() < 1e-5 && s.history.iter().all(|r| r.step < 1e-7), "{:?}", s.history);
}

#[test]
fn objective_limit_and_complementarity_of_a_row() {
    // f = -1e21 at the start, but x2 = 5 is violated by 1 there: one step first
    let s = linear(&[1.0, 0.0], &[0.0, 1.0], (&[5.0], &[5.0], &[-INF; 2], &[INF; 2]), &[-1e21, 4.0], None, &Options { delta0: Some(10.0), ..Options::default() });
    assert_eq!((&s.status, s.history.len(), s.x[1], s.residuals.violation), (&Status::Limit(Limit::Objective), 2, 5.0, 0.0));
    // min x with the row x >= 0 at 1/1024, y = 1
    let s = linear(&[1.0], &[1.0], (&[0.0], &[INF], &[-INF], &[INF]), &[1.0 / 1024.0], Some(&[1.0]), &Options { tol_comp: 1e-2, ..Options::default() });
    assert_eq!((&s.status, s.counts.iterations, s.residuals.complementarity), (&Status::Converged, 0, 1.0 / 1024.0));
}

/// No multipliers exist at the solution, but the KKT test holds for the numbers returned: `Converged` with a very large y (SPEC.md, KKT test).
#[test]
fn converged_without_exact_multipliers() {
    // min x with x^2 <= 0: 1 - 2 x y = 0 gives y = 1/(2x), without bound as x goes to 0
    const SQUARE: P = P(|x| x[0], |_, g| g[0] = 1.0, |x, c| c[0] = x[0] * x[0], |x, j| j[0] = 2.0 * x[0], |_, _, y, w| w[0] = -2.0 * y[0]);
    let s = run(SQUARE, (&[-INF], &[0.0], &[-INF], &[INF]), &[1.0], None, &Options::default());
    assert_eq!((&s.status, s.strict), (&Status::Converged, true));
    assert!(s.x[0].abs() < 1e-150 && s.y[0] < -1e150 && (2.0 * s.x[0] * s.y[0] - 1.0).abs() <= 2e-8, "{:?} {:?}", s.x, s.y);
    // min x1 + x2 on the unit circle and the tangent x1 = 1: only (1, 0), where both gradients are multiples of (1, 0)
    const TANGENT: P = P(
        |x| x[0] + x[1],
        |_, g| g.fill(1.0),
        |x, c| c.copy_from_slice(&[x[0] * x[0] + x[1] * x[1], x[0]]),
        |x, j| j.copy_from_slice(&[2.0 * x[0], 2.0 * x[1], 1.0, 0.0]),
        |_, _, y, w| w.copy_from_slice(&[-2.0 * y[0], 0.0, 0.0, -2.0 * y[0]]),
    );
    let b: Four = (&[1.0; 2], &[1.0; 2], &[-INF; 2], &[INF; 2]);
    for o in [Options::default(), bfgs()] {
        let s = run(TANGENT, b, &[0.3, 0.4], None, &o);
        assert_eq!(s.status, Status::Converged);
        near(&s.x, &[1.0, 0.0], 1e-4);
        // 1 - 2 x2 y1 = 0
        assert!(s.y[0].abs() > 1e3 && (2.0 * s.x[1] * s.y[0] - 1.0).abs() <= 2e-8, "{:?} {:?}", s.x, s.y);
    }
}

const LINE: P = P(|x| x[0], |_, g| g[0] = 1.0, |_, _| (), |_, _| (), |_, _, _, _| ());

#[test]
fn feasible_step_that_raises_f() {
    // f = 4 (x - 1) - (x - 1)^2 on [0, 4] from 1 with the upper bound in the warm active set: d = 3 is a strict local minimiser of the subproblem, but
    // f rises by 3 there (predicted decrease -3). With h = 0 the filter alone would take it; f has to fall. Then d = -1: f = -5, z = f'(0) = 6
    let p = P(|x| 4.0 * (x[0] - 1.0) - (x[0] - 1.0).powi(2), |x, g| g[0] = 4.0 - 2.0 * (x[0] - 1.0), |_, _| (), |_, _| (), |_, s, _, w| w[0] = -2.0 * s);
    let warm = Warm { y: vec![], active: vec![(0, Side::Upper)] };
    let s = run(p, (&[], &[], &[0.0], &[4.0]), &[1.0], Some(&warm), &Options { delta0: Some(10.0), ..Options::default() });
    assert_eq!((&s.status, s.x[0], s.objective, s.z[0], s.counts.objective), (&Status::Converged, 0.0, -5.0, 6.0, 3));
    assert_eq!((s.history.len(), s.history[1].kind, s.history[1].radius, s.history[1].predicted), (2, Kind::Descent, 1.5, 5.0));
}

#[test]
fn doubtful_answers_that_do_not_move() {
    // one line three times, as x1 + x2 <= -1/2, = -1/2 and >= -1/2 with other factors: min -2 x1 + 3 x2 in the box. The solver does not vouch for its first answer, which stays
    // where it is; with the diagonal matrix in place of W the run goes on to the vertex (9/2, -5), f = -24
    let b: [f64; 2] = [-5.0; 2];
    let s = linear(&[-2.0, 3.0], &[1.0, 1.0, -1.0, -1.0, -0.1, -0.1], (&[-INF, 0.5, 0.05], &[-0.5, 0.5, INF], &b, &[5.0; 2]), &[-1.0, 1.0], None, &bfgs());
    assert_eq!(s.status, Status::Converged);
    near(&s.x, &[4.5, -5.0], 1e-8);
    // f' - J'y - z = 0: y1 - y2 - y3/10 = -2, z2 = 5
    near(&[s.y[0] - s.y[1] - 0.1 * s.y[2], s.z[0], s.z[1], s.objective], &[-2.0, 0.0, 5.0, -24.0], 1e-7);
}

#[test]
fn corrections_by_the_quadratic_program() {
    // max x2 with 100 x2 + 20 x2^2 <= 100; x1 is in no function, so the equations of the active set have no single solution and the correction is a
    // whole subproblem. The first step (0, 1) has h = 20, above the limit 10: 100 d2 <= 100 - 20 gives 0.8. Then the same with the signs of the row changed
    let up = P(|x| -x[1], |_, g| g[1] = -1.0, |x, c| c[0] = 100.0 * x[1] + 20.0 * x[1] * x[1], |x, j| j[1] = 100.0 + 40.0 * x[1], |_, _, y, w| w[3] = -40.0 * y[0]);
    let down = P(up.0, up.1, |x, c| c[0] = -100.0 * x[1] - 20.0 * x[1] * x[1], |x, j| j[1] = -100.0 - 40.0 * x[1], |_, _, y, w| w[3] = 40.0 * y[0]);
    let o = Options { delta0: Some(2.0), max_iter: 1, ..Options::default() };
    for (p, l, u) in [(up, -INF, 100.0), (down, -100.0, INF)] {
        let s = run(p, (&[l], &[u], &[-INF; 2], &[INF; 2]), &[0.0; 2], None, &o);
        assert_eq!((&s.status, s.counts.corrections, s.history.len()), (&Status::Limit(Limit::Iterations), 1, 2));
        near(&s.x, &[0.0, 0.8], 1e-12);
        let r = s.history[1];
        assert!(r.corrected && r.kind == Kind::Descent);
        near(&[r.h, r.f, r.predicted, r.step, r.radius], &[0.0, -0.8, 1.0, 0.8, 2.0], 1e-12);
    }
}

#[test]
fn corrections_stay_in_the_trust_region() {
    // max x1 with 10 (x2 - 1.5 x1^2) = 0 from 0, radius 1: d = (1, 0) has h = 15 > 10, so f is not asked for there; the correction d2 = 1.5 is cut to 1
    let p = P(|x| -x[0], |_, g| g[0] = -1.0, |x, c| c[0] = 10.0 * (x[1] - 1.5 * x[0] * x[0]), |x, j| j.copy_from_slice(&[-30.0 * x[0], 10.0]), |_, _, y, w| w[0] = 30.0 * y[0]);
    let s = run(p, (&[0.0], &[0.0], &[-INF; 2], &[INF; 2]), &[0.0; 2], None, &Options { delta0: Some(1.0), max_iter: 1, ..Options::default() });
    near(&s.x, &[1.0, 1.0], 1e-14);
    let r = s.history[1];
    near(&[r.h, r.f, r.predicted, r.step], &[5.0, -1.0, 1.0, 1.0], 1e-13);
    assert!(r.corrected);
    assert_eq!((s.counts.objective, s.counts.constraints, s.counts.corrections), (2, 3, 1));
}

#[test]
fn first_scale_of_bfgs() {
    // f = 500 |x|^2 from (0.9, 0.3), radius 1: B = I, d = (-1, -1), q = 1000 d, so B becomes 1000 I and the second step ends it
    let p = P(|x| 500.0 * (x[0] * x[0] + x[1] * x[1]), |x, g| g.copy_from_slice(&[1000.0 * x[0], 1000.0 * x[1]]), |_, _| (), |_, _| (), |_, _, _, _| ());
    let s = run(p, (&[], &[], &[-INF; 2], &[INF; 2]), &[0.9, 0.3], None, &Options { delta0: Some(1.0), ..bfgs() });
    assert_eq!((&s.status, s.counts.iterations), (&Status::Converged, 2));
    near(&s.x, &[0.0; 2], 1e-12);
    near(&[s.history[1].f, s.history[1].predicted], &[250.0, 1199.0], 1e-10);
}

#[test]
fn more_than_a_block_of_variables() {
    // the point of sum i x_i = 11070 next to (1, 2, .., 40): x_i = i/2, y = -1/2, f = sum i^2/8 = 22140/8
    struct Near;
    impl Nlp for Near {
        fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
            Ok(x.iter().enumerate().map(|(i, x)| 0.5 * (x - 1.0 - i as f64).powi(2)).sum())
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
            g.iter_mut().zip(x).enumerate().for_each(|(i, (g, x))| *g = x - 1.0 - i as f64);
            Ok(())
        }
        fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
            c[0] = x.iter().enumerate().map(|(i, x)| (i as f64 + 1.0) * x).sum();
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), Fail> {
            j.iter_mut().enumerate().for_each(|(i, j)| *j = i as f64 + 1.0);
            Ok(())
        }
        fn hessian(&mut self, x: &[f64], s: f64, _: &[f64], w: &mut [f64]) -> Result<(), Fail> {
            w.iter_mut().step_by(x.len() + 1).for_each(|w| *w = s);
            Ok(())
        }
    }
    let b = Bounds { cl: &[11070.0], cu: &[11070.0], xl: &[-INF; 40], xu: &[INF; 40] };
    let want: Vec<f64> = (1..=40).map(|i| 0.5 * i as f64).collect();
    for opt in [Options::default(), bfgs()] {
        let warm = Warm { y: vec![0.0], active: vec![(40, Side::Equal)] };
        let s = solve(&mut Near, &b, &[0.0; 40], Some(&warm), &Options { delta0: Some(100.0), ..opt }, &|| false).unwrap();
        assert_eq!((&s.status, s.counts.iterations, s.counts.reused, s.strict), (&Status::Converged, 1, 1, opt.hessian == Hessian::Exact));
        near(&s.x, &want, 1e-12);
        near(&[s.y[0], s.objective], &[-0.5, 2767.5], 1e-9);
    }
}

#[test]
fn numbers_without_a_step() {
    // max_iter = 0: what is measured at the start. x = 0, x >= 1 and x >= 3: the largest violation is 3, h = 4
    let s = linear(&[2.0], &[1.0, 1.0], (&[1.0, 3.0], &[INF; 2], &[-INF], &[INF]), &[0.0], None, &Options { max_iter: 0, ..Options::default() });
    assert_eq!((&s.status, s.residuals.violation, s.residuals.stationarity, s.history[0].h), (&Status::Limit(Limit::Iterations), 3.0, 2.0, 4.0));
    // x at its bound: z is the whole of f' = 1, also if that is less than the tolerance 1 (1 + 1)
    let s = run(LINE, (&[], &[], &[0.0], &[INF]), &[0.0], None, &Options { tol_stat: 1.0, ..Options::default() });
    assert_eq!((&s.status, s.z[0], s.residuals), (&Status::Converged, 1.0, Residuals::default()));
}

#[test]
fn strict_and_what_holds_a_variable() {
    // f = x/10^4 - x^2/2 at 0 with the row 10^4 x >= 0: y = 1e-8 is small, but its term in the gradient is 1e-4, so the row holds x
    let p = P(|x| 1e-4 * x[0] - 0.5 * x[0] * x[0], |x, g| g[0] = 1e-4 - x[0], |x, c| c[0] = 1e4 * x[0], |_, j| j[0] = 1e4, |_, s, _, w| w[0] = -s);
    let warm = |y: f64| Warm { y: vec![y], active: vec![] };
    let s = run(p, (&[0.0], &[INF], &[-INF], &[INF]), &[0.0], Some(&warm(1e-8)), &Options::default());
    assert_eq!((&s.status, s.counts.iterations, s.strict), (&Status::Converged, 0, true));
    // f = -x^2 with x fixed at 0: no direction is left, though z = 0; with room for x it is a maximum
    let p = P(|x| -x[0] * x[0], |x, g| g[0] = -2.0 * x[0], |_, _| (), |_, _| (), |_, s, _, w| w[0] = -2.0 * s);
    for (u, strict) in [(0.0, true), (1.0, false)] {
        let s = run(p, (&[], &[], &[0.0], &[u]), &[0.0], None, &Options::default());
        assert_eq!((&s.status, s.z[0], s.strict), (&Status::Converged, 0.0, strict));
    }
}

#[test]
fn restoring_where_f_is_not_defined() {
    // f = sqrt(1/2 - x) with x >= 5 from 0, radius 1: the first step of the restoration phase goes to 1, where f is NaN
    let p = P(|x| (0.5 - x[0]).sqrt(), |x, g| g[0] = -0.5 / (0.5 - x[0]).sqrt(), |x, c| c[0] = x[0], |_, j| j[0] = 1.0, |_, _, _, _| ());
    let s = run(p, (&[5.0], &[INF], &[-INF], &[INF]), &[0.0], None, &Options { delta0: Some(1.0), max_iter: 2, ..Options::default() });
    assert_eq!((&s.status, s.x[0], s.c[0], s.residuals.violation, s.counts.restorations), (&Status::Limit(Limit::Iterations), 1.0, 1.0, 4.0, 1));
    let r = s.history[1];
    assert_eq!((r.kind, r.h, r.predicted, r.step, r.radius, r.entries, s.radius), (Kind::Restoring, 4.0, 1.0, 1.0, 1.0, 1, 2.0));
    assert!(r.f.is_nan() && s.objective.is_nan() && s.residuals.stationarity.is_nan());
    assert_eq!(s.filter, [(5.0, 0.5f64.sqrt())]);
}

#[test]
fn ends_of_the_ranges() {
    // above n = 1000 and n + m = 2000, once the limits: sum x at its minimum 0 on x >= 0, with rows 0 >= 0
    for (n, m) in [(1500, 0), (2, 3000)] {
        let (g, a, z) = (vec![1.0; n], vec![0.0; n * m], vec![0.0; n + m]);
        let s = linear(&g, &a, (&z[..m], &vec![INF; m], &z[..n], &vec![INF; n]), &z[..n], None, &Options::default());
        assert_eq!((&s.status, s.objective, s.counts.iterations, s.strict), (&Status::Converged, 0.0, 0, true));
        assert_eq!((s.z, s.y.len()), (g, m));
    }
    for (tol, delta) in [(1e-14, 1e-10), (1.0, 1e10)] {
        let o = Options { tol_stat: tol, tol_feas: tol, tol_comp: tol, delta0: Some(delta), ..Options::default() };
        let s = run(LINE, (&[], &[], &[-1.0], &[INF]), &[-1.0], None, &o);
        assert_eq!((&s.status, s.x[0], s.z[0], s.radius), (&Status::Converged, -1.0, 1.0, delta));
    }
}
